import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';

import type { ChartWorkspaceState } from '../../workspace/workspace-state';
import {
  MAX_BYTES,
  SESSION_GAP_MS,
  listVersions,
  previousVersion,
  rememberVersion,
} from '../../workspace/layout-versions/previous-versions';
import { ChartLayoutActions, type ChartLayoutActionsDeps } from './chart-layout-actions';

const CURRENT: ChartWorkspaceState = {
  v: 2,
  symbol: 'EURUSD',
  resolution: '60',
  indicators: [{ defId: 'rsi' } as never],
  dock: { editorText: 'buffer' },
};

function make(over: Partial<ChartLayoutActionsDeps> = {}, confirm = true) {
  const applied: ChartWorkspaceState[] = [];
  let state = CURRENT;
  const deps = {
    layoutMenuOpen: signal(true),
    active: signal([]),
    isFullscreen: signal(false),
    title: () => 'EURUSD',
    fileStem: () => 'EURUSD-1h',
    closeContextMenu: vi.fn(),
    host: () => undefined,
    workspace: {
      active: signal({ id: 1 as number | null, name: 'Main', version: 4 }),
      layouts: signal([{ id: 2, name: 'Other' }]),
      remove: vi.fn(async () => true),
      newLayout: vi.fn(),
      rename: vi.fn(),
      duplicate: vi.fn(),
      switchTo: vi.fn(),
    },
    layoutStore: { saveTemplate: vi.fn(), instantiate: vi.fn(), removeTemplate: vi.fn() },
    dialogs: { ask: vi.fn(), confirm: vi.fn(async () => confirm) },
    notify: { success: vi.fn(), error: vi.fn() },
    layoutState: {
      capture: () => state,
      apply: (s: ChartWorkspaceState) => {
        applied.push(s);
        state = s;
      },
    },
    ...over,
  } as unknown as ChartLayoutActionsDeps;
  return { actions: new ChartLayoutActions(deps), deps, applied };
}

describe('ChartLayoutActions · C39/C40 export boundary', () => {
  it.each(['takeSnapshot', 'copySnapshot', 'exportChartData'] as const)(
    '%s opens review before touching the legacy host or any write surface',
    async (action) => {
      const host = vi.fn(() => undefined);
      const reviewExport = vi.fn(() => ({ ok: true, message: 'Review the preview.' }));
      const { actions, deps } = make({ host, reviewExport });
      const result = await actions[action]();
      expect(deps.closeContextMenu).toHaveBeenCalledOnce();
      expect(host).not.toHaveBeenCalled();
      expect(reviewExport).toHaveBeenCalledExactlyOnceWith(
        action === 'takeSnapshot' ? 'png' : action === 'copySnapshot' ? 'copy' : 'csv',
      );
      if (action === 'takeSnapshot')
        expect(result).toEqual({ ok: true, message: 'Review the preview.' });
    },
  );

  it('reports a refused snapshot to the assistant and never falls back to a screenshot', () => {
    const host = vi.fn(() => undefined);
    const refused = { ok: false, message: 'Access changed.' };
    const { actions } = make({ host, reviewExport: () => refused });
    expect(actions.takeSnapshot()).toEqual(refused);
    expect(host).not.toHaveBeenCalled();
  });

  it('keeps the flag-off screenshot, clipboard and CSV host calls', async () => {
    const snapshotCanvas = vi.fn(() => null);
    const exportRows = vi.fn(() => []);
    const { actions, deps } = make({ host: () => ({ snapshotCanvas, exportRows }) });
    expect(actions.takeSnapshot().ok).toBe(false);
    await actions.copySnapshot();
    actions.exportChartData();
    expect(snapshotCanvas).toHaveBeenCalledTimes(2);
    expect(snapshotCanvas).toHaveBeenCalledWith('EURUSD');
    expect(exportRows).toHaveBeenCalledOnce();
    expect(deps.notify.error).toHaveBeenCalledTimes(3);
  });
});

describe('ChartLayoutActions · C15 reset and restore', () => {
  afterEach(() => localStorage.clear());

  it('resets only the open layout, after a confirmation, keeping a previous version first', async () => {
    rememberVersion(2, 1, { v: 2, symbol: 'OTHER' }, 'reset', 1);
    const { actions, deps, applied } = make();
    expect(await actions.resetLayout()).toBe(true);
    expect(deps.layoutMenuOpen()).toBe(false);
    const ask = vi.mocked(deps.dialogs.confirm).mock.calls[0][0];
    expect(ask.title).toBe('Reset layout “Main”?');
    expect(ask.message).toContain('Your other layouts are not changed');
    expect(ask.cancelLabel).toBe('Keep it');
    expect(applied).toEqual([
      {
        v: 2,
        symbol: 'EURUSD',
        resolution: '60',
        dock: { editorText: 'buffer', editorKey: null, editorOpen: false },
      },
    ]);
    expect(previousVersion(1)).toMatchObject({ version: 4, reason: 'reset' });
    expect(previousVersion(1)!.state.indicators).toHaveLength(1);
    // Another layout's copies are untouched.
    expect(listVersions(2).map((c) => c.state.symbol)).toEqual(['OTHER']);
  });

  it('a declined reset changes nothing', async () => {
    const { actions, applied } = make({}, false);
    expect(await actions.resetLayout()).toBe(false);
    expect(applied).toEqual([]);
    expect(previousVersion(1)).toBeNull();
  });

  it.each(['renameLayout', 'duplicateLayout'] as const)(
    '%s checks the source again when the name dialog closes',
    async (action) => {
      for (const next of [
        { id: 2, version: 4 },
        { id: 1, version: 5 },
      ]) {
        const { actions, deps } = make();
        vi.mocked(deps.dialogs.ask).mockResolvedValue({ choice: 'ok', text: 'London' });
        const pending = actions[action]();
        deps.workspace.active.set({ ...next, name: 'Changed' });
        await pending;
        expect(deps.workspace.rename).not.toHaveBeenCalled();
        expect(deps.workspace.duplicate).not.toHaveBeenCalled();
        expect(deps.notify.error).toHaveBeenCalledWith(expect.stringContaining('layout changed'));
      }
    },
  );

  it.each(['renameLayout', 'duplicateLayout'] as const)(
    '%s survives an autosave and remembers a refused name only on its source',
    async (action) => {
      const { actions, deps } = make();
      const save = vi.mocked(
        action === 'renameLayout' ? deps.workspace.rename : deps.workspace.duplicate,
      );
      save.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
      const ask = vi.mocked(deps.dialogs.ask).mockResolvedValue({ choice: 'ok', text: 'London' });
      const pending = actions[action]();
      deps.workspace.active.update((current) => ({ ...current, version: 5 }));
      await pending;
      expect(save).toHaveBeenCalledExactlyOnceWith('London');
      await actions[action]();
      expect(ask.mock.calls[1][0].field?.value).toBe('London');
      ask.mockResolvedValue({ choice: null, text: '' });
      await actions[action]();
      expect(ask.mock.calls[2][0].field?.value).not.toBe('London');
    },
  );

  it.each(['reset', 'conflict-mine', 'conflict-theirs'] as const)(
    'can select the %s copy after a later session and undo the restore',
    async (reason) => {
      const mine = { ...CURRENT, dock: { editorText: 'kept before replacement' } };
      rememberVersion(1, 2, mine, reason, 1);
      rememberVersion(1, 3, { v: 3, symbol: 'LATER' }, 'session', SESSION_GAP_MS + 2);
      const { actions, deps, applied } = make();
      const [entry] = actions.olderVersions();
      expect(entry.copy.reason).toBe(reason);
      expect(entry.description).toContain('engine version 2');
      expect(await actions.restorePreviousVersion(entry)).toBe(true);
      expect(vi.mocked(deps.dialogs.confirm).mock.calls[0][0].details).toEqual([entry.description]);
      expect(applied).toEqual([mine]);
      expect(await actions.restorePreviousVersion()).toBe(true);
      expect(applied.at(-1)).toEqual(CURRENT);
    },
  );

  it('never evicts a recovery copy to make space for a session snapshot', () => {
    const mine = { ...CURRENT, dock: { editorText: 'p'.repeat(MAX_BYTES - 500) } };
    expect(rememberVersion(1, 2, mine, 'reset', 1)).toBe(true);
    const later = { ...CURRENT, dock: { editorText: 'r'.repeat(500) } };
    expect(rememberVersion(1, 3, later, 'session', SESSION_GAP_MS + 2)).toBe(false);
    expect(previousVersion(1)?.state).toEqual(mine);
  });

  it('restores the previous version, and keeps the replaced state so it can come back', async () => {
    const { actions, applied, deps } = make();
    await actions.resetLayout();
    expect(await actions.restorePreviousVersion()).toBe(true);
    expect(applied.at(-1)!.indicators).toHaveLength(1);
    expect(previousVersion(1)).toMatchObject({ reason: 'restore' });
    expect(previousVersion(1)!.state.indicators).toBeUndefined();
    expect(deps.notify.success).toHaveBeenLastCalledWith('Previous version of “Main” restored.');
  });

  it.each(['resetLayout', 'restorePreviousVersion'] as const)(
    '%s refuses a different layout or a newer revision after confirmation',
    async (action) => {
      rememberVersion(1, 3, { v: 3, symbol: 'OLD' }, 'reset', 1);
      const before = listVersions(1);
      for (const next of [
        { id: 2, version: 4 },
        { id: 1, version: 5 },
      ]) {
        const { actions, deps, applied } = make();
        const pending = actions[action]();
        deps.workspace.active.set({ ...next, name: 'Main' });
        expect(await pending).toBe(false);
        expect(applied).toEqual([]);
        expect(deps.notify.error).toHaveBeenCalledWith(expect.stringContaining('layout changed'));
        expect(listVersions(1)).toEqual(before);
        expect(listVersions(2)).toHaveLength(0);
      }
    },
  );

  it('refuses a restore that would discard the current editor buffer without a copy', async () => {
    rememberVersion(1, 3, { v: 3, symbol: 'OLD' }, 'reset', 1);
    const apply = vi.fn();
    const { actions, deps } = make({
      layoutState: {
        capture: () => ({ v: 3, dock: { editorText: 'x'.repeat(MAX_BYTES + 1) } }),
        apply,
      },
    });
    expect(await actions.restorePreviousVersion()).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    expect(deps.notify.error).toHaveBeenCalledWith(expect.stringContaining('Nothing was restored'));
    expect(deps.notify.success).not.toHaveBeenCalled();
    expect(previousVersion(1)?.version).toBe(3);
  });

  it('checks the layout again after the second reset confirmation and never promises a missing copy', async () => {
    const { actions, deps, applied } = make();
    deps.workspace.active.set({ id: null, version: 0, name: 'Draft' });
    const confirm = vi.mocked(deps.dialogs.confirm);
    confirm.mockResolvedValueOnce(true).mockImplementationOnce(async () => {
      deps.workspace.active.set({ id: 1, version: 1, name: 'Other' });
      return true;
    });
    expect(await actions.resetLayout()).toBe(false);
    expect(applied).toEqual([]);
    expect(deps.notify.success).not.toHaveBeenCalled();
    deps.workspace.active.set({ id: null, version: 0, name: 'Draft' });
    expect(await actions.resetLayout()).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(4);
    expect(applied).toHaveLength(1);
    expect(deps.notify.success).toHaveBeenCalledWith(
      'Layout “Draft” reset without a recovery copy.',
    );
  });

  it('says why nothing can be restored', async () => {
    const { actions, deps, applied } = make();
    expect(actions.previousVersionText()).toBe('No previous version is kept on this device.');
    expect(await actions.restorePreviousVersion()).toBe(false);
    expect(deps.notify.error).toHaveBeenCalledWith('No previous version is kept on this device.');
    expect(applied).toEqual([]);
  });

  it('without the page hook, reset says it is not available', async () => {
    const { actions, deps } = make({ layoutState: undefined });
    expect(await actions.resetLayout()).toBe(false);
    expect(deps.notify.error).toHaveBeenCalledWith('Reset is not available on this page yet.');
  });

  it('confirms deletion of just the chosen copy even with equal timestamps', async () => {
    rememberVersion(1, 1, { v: 2, symbol: 'FIRST' }, 'conflict-mine', 100);
    rememberVersion(1, 2, { v: 2, symbol: 'SECOND' }, 'conflict-theirs', 100);
    const { actions, deps } = make();
    const [entry] = actions.olderVersions();
    vi.mocked(deps.dialogs.confirm).mockResolvedValueOnce(false);
    expect(await actions.deleteVersion(entry)).toBe(false);
    expect(listVersions(1)).toHaveLength(2);
    expect(await actions.deleteVersion(entry)).toBe(true);
    expect(listVersions(1).map((c) => c.state.symbol)).toEqual(['SECOND']);
    expect(await actions.deleteVersion(entry)).toBe(false);
    expect(listVersions(1)).toHaveLength(1);
    expect(deps.workspace.remove).not.toHaveBeenCalled();
  });

  it.each(['resetLayout', 'restorePreviousVersion'] as const)(
    'asks before replacing one of five copies during %s',
    async (action) => {
      for (let i = 1; i <= 5; i++)
        rememberVersion(1, i, { v: 2, symbol: 'COPY' + i }, 'conflict-theirs', i);
      const before = listVersions(1);
      const { actions, deps, applied } = make();
      vi.mocked(deps.dialogs.ask)
        .mockResolvedValueOnce({ choice: null, text: '' })
        .mockResolvedValueOnce({ choice: '2', text: '' });
      expect(await actions[action]()).toBe(false);
      expect(applied).toEqual([]);
      expect(listVersions(1)).toEqual(before);
      expect(await actions[action]()).toBe(true);
      expect(listVersions(1).slice(1)).toEqual(before.filter((_, i) => i !== 1));
      expect(listVersions(1)[0].state).toEqual(CURRENT);
      expect(applied).toHaveLength(1);
    },
  );

  it('deleting a layout forgets only its copies and tells the page', async () => {
    rememberVersion(2, 1, { v: 2, symbol: 'OTHER' }, 'reset', 1);
    rememberVersion(1, 1, { v: 2, symbol: 'MAIN' }, 'reset', 1);
    const layoutRemoved = vi.fn();
    const { actions } = make({ layoutRemoved });
    actions.removeLayout(2, new Event('click'));
    await vi.waitFor(() => expect(layoutRemoved).toHaveBeenCalledWith(2));
    expect(listVersions(2)).toEqual([]);
    expect(listVersions(1)).toHaveLength(1);
  });

  it('a refused delete keeps the copies', async () => {
    rememberVersion(2, 1, { v: 2, symbol: 'OTHER' }, 'reset', 1);
    const layoutRemoved = vi.fn();
    const { actions, deps } = make({ layoutRemoved });
    vi.mocked(deps.workspace.remove).mockResolvedValueOnce(false);
    actions.removeLayout(2, new Event('click'));
    await vi.waitFor(() => expect(deps.workspace.remove).toHaveBeenCalled());
    await Promise.resolve();
    expect(layoutRemoved).not.toHaveBeenCalled();
    expect(listVersions(2)).toHaveLength(1);
  });
});

describe('ChartLayoutActions · C10 fullscreen keeps the Pine buffer', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('puts the editor buffer back if a fullscreen change lost it', async () => {
    const page = document.createElement('div');
    page.className = 'chart-page';
    page.requestFullscreen = vi.fn(async () => undefined);
    document.body.appendChild(page);
    let text: string | null = 'unsaved pine';
    const restore = vi.fn((t: string | null) => (text = t));
    const { actions, deps } = make({
      editorBuffer: {
        read: () => text,
        restore,
      },
    });
    vi.mocked(page.requestFullscreen).mockImplementationOnce(async () => {
      text = null; // the editor was rebuilt empty
    });
    await actions.toggleFullscreen();
    expect(deps.isFullscreen()).toBe(true);
    expect(restore).toHaveBeenCalledWith('unsaved pine');
    expect(text).toBe('unsaved pine');
  });

  it('keeps newer input typed during the browser transition', async () => {
    const page = document.createElement('div');
    page.className = 'chart-page';
    let draft = 'old';
    page.requestFullscreen = vi.fn(async () => {
      draft = 'newer';
    });
    document.body.appendChild(page);
    const restore = vi.fn();
    const { actions } = make({ editorBuffer: { read: () => draft, restore } });
    await actions.toggleFullscreen();
    expect(restore).not.toHaveBeenCalled();
  });

  it('leaves an intact buffer alone', async () => {
    const page = document.createElement('div');
    page.className = 'chart-page';
    page.requestFullscreen = vi.fn(async () => undefined);
    document.body.appendChild(page);
    const restore = vi.fn();
    const { actions } = make({ editorBuffer: { read: () => 'same', restore } });
    await actions.toggleFullscreen();
    expect(restore).not.toHaveBeenCalled();
  });
});
