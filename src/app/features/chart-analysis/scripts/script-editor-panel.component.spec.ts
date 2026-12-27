import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';

import { ScriptingApiError } from '@core/services/scripting.service';
import { NotificationService } from '@core/notifications/notification.service';
import { ScriptDialogService } from '@features/scripting/shared/script-dialog.service';
import { draftKey, readDraft, writeDraft } from '@features/scripting/shared/draft-store';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { ChartScriptService, type SavedChartScript } from './chart-script.service';
import { ScriptEditorPanelComponent } from './script-editor-panel.component';
import { NOT_IN_RUN } from './diagnostics/bar-jump';
import { H, T0, run } from './diagnostics/diagnostics.fixtures';

// What a new editor panel starts from. The page mounts the panel only while the editor is the
// dock's front tab, so every open is a new panel: once the page has nothing to load into it (the
// script it showed was removed), it must come up on the starter template. Signal inputs are swapped
// for writable ones before the first render (JIT harness — see the inputs-form spec); the panel's
// children, whose signal inputs JIT cannot bind, are stood in for by decorator-input stubs.

@Component({ selector: 'app-pine-editor', template: '' })
class PineEditorStubComponent {
  @Input() value = '';
  @Input() diagnostics: unknown = [];
  @Input() height = '';
  @Output() valueChange = new EventEmitter<string>();
  @Output() saveRequested = new EventEmitter<void>();
}

@Component({ selector: 'app-chart-icon', template: '' })
class ChartIconStubComponent {
  @Input() name = '';
  @Input() size = 0;
}

const SAVED: SavedChartScript = {
  id: '7',
  name: 'Saved EMA',
  source: '//@version=6\nindicator("EMA pair")\nplot(close)\n',
  kind: 'indicator',
  updatedAt: Date.now() - 60_000,
  inputs: { len: 9 },
  revision: 'r1',
  visibility: 'Private',
  ownedByMe: true,
  latestVersion: 3,
};

describe('ScriptEditorPanelComponent', () => {
  let fixture: ComponentFixture<ScriptEditorPanelComponent>;
  let scripts: Record<string, any>;
  let grants: string[];
  let notice: {
    warning: ReturnType<typeof vi.fn>;
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  let dialogs: { ask: ReturnType<typeof vi.fn>; confirm: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    notice = { warning: vi.fn(), success: vi.fn(), error: vi.fn() };
    grants = ['access.viewer', 'access.operator', 'strategies.read'];
    localStorage.clear();
    scripts = {
      editorAccess: () => undefined,
      compile: () => of(null),
      savedScripts: signal<SavedChartScript[]>([SAVED]),
      saveScript: vi.fn((req: { name: string; source: string }) =>
        of({ ...SAVED, id: '99', name: req.name, source: req.source, revision: 'n1' }),
      ),
      findOwnByName: vi.fn(() => null),
      freeName: vi.fn((n: string) => `${n} (2)`),
      latest: vi.fn(() => of({ ...SAVED, source: 'theirs src', revision: 'r9' })),
      versions: vi.fn(() => of([])),
      version: vi.fn(),
      restore: vi.fn(),
      setVisibility: vi.fn(),
      importFromTradingView: vi.fn(),
    };
    dialogs = {
      ask: vi.fn(async () => ({ choice: null, text: '' })),
      confirm: vi.fn(async () => true),
    };
  });
  afterEach(() => {
    fixture?.destroy();
    localStorage.clear();
  });

  function render(
    initialSource: string | null,
    externalSource: { text: string; seq: number } | null = null,
    initialName: string | null = initialSource === null ? null : 'Smart Algo v2',
    jumps: { barJumps?: boolean; chartResult?: unknown; replayHeadMs?: number | null } = {},
  ) {
    TestBed.configureTestingModule({
      imports: [ScriptEditorPanelComponent],
      providers: [
        { provide: ChartScriptService, useValue: scripts },
        { provide: ScriptDialogService, useValue: dialogs },
        { provide: NotificationService, useValue: notice },
        provideAuthWithPermissions(...grants),
      ],
    });
    TestBed.overrideComponent(ScriptEditorPanelComponent, {
      set: { imports: [PineEditorStubComponent, ChartIconStubComponent] },
    });
    fixture = TestBed.createComponent(ScriptEditorPanelComponent);
    const cmp = fixture.componentInstance as any;
    cmp.initialSource = signal(initialSource);
    cmp.initialName = signal(initialName);
    cmp.externalSource = signal(externalSource);
    cmp.scriptKey = signal(null);
    cmp.editorSavedId = signal(null);
    cmp.editorSavedRevision = signal(null);
    cmp.barJumps = signal(jumps.barJumps ?? false);
    cmp.chartResult = signal(jumps.chartResult ?? null);
    cmp.replayHeadMs = signal(jumps.replayHeadMs ?? null);
    const emitted: string[] = [];
    cmp.sourceChange.subscribe((t: string) => emitted.push(t));
    fixture.detectChanges();
    return { cmp, emitted, host: fixture.nativeElement as HTMLElement };
  }

  // The same reader, with an editor that stays mounted across script changes.
  function mounted(sameText = false, enabled = true) {
    if (enabled) scripts['editorAccess'] = () => () => true;
    const second = {
      ...SAVED,
      id: '8',
      name: 'Second',
      source: sameText ? SAVED.source : 'plot(high)',
      revision: 'r8',
    };
    scripts['savedScripts'].set([SAVED, second]);
    const { cmp } = render(SAVED.source);
    const select = (script: SavedChartScript) => {
      cmp.scriptKey.set('mine:' + script.id);
      cmp.initialName.set(script.name);
      cmp.initialSource.set(script.source);
      fixture.detectChanges();
    };
    select(SAVED);
    return { cmp, second, select };
  }

  const version = { id: 2, versionNumber: 2, createdAt: '2026-11-01T00:00:00Z', action: 'Saved' };

  it.each(['detail', 'refusal', 'reader', 'reader refusal'])(
    'reports the first conflict if its comparison read finishes after a switch (%s)',
    async (stage) => {
      let owned = true;
      scripts['editorAccess'] = () => () => owned;
      const { cmp, select, second } = mounted(false, false);
      const detail = new Subject<SavedChartScript>();
      scripts['saveScript'].mockReturnValueOnce(
        throwError(() => new ScriptingApiError('changed', '-409')),
      );
      scripts['latest'].mockReturnValueOnce(detail);
      cmp.onEdit('first unsaved text');
      fixture.detectChanges();
      const save = cmp.save();
      await vi.waitFor(() => expect(detail.observed).toBe(true));
      select(second);
      cmp.onEdit('later text');
      if (stage.startsWith('reader')) owned = false;
      if (stage.includes('refusal')) detail.error(new Error('unavailable'));
      else detail.next({ ...SAVED, revision: 'r2', source: 'saved elsewhere' });
      await save;
      expect(scripts['saveScript']).toHaveBeenCalledOnce();
      expect(scripts['latest']).toHaveBeenCalledExactlyOnceWith(SAVED.id);
      expect(dialogs.ask).not.toHaveBeenCalled();
      expect(cmp.source()).toBe('later text');
      expect(cmp.bound()).toEqual(second);
      expect(cmp.error()).toBeNull();
      expect(readDraft(draftKey('chart', SAVED.id))?.source).toBe('first unsaved text');
      if (owned) {
        expect(notice.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(SAVED.name));
        expect(notice.error.mock.calls[0][0]).toContain('changed');
      } else expect(notice.error).not.toHaveBeenCalled();
    },
  );

  describe.each(['first', 'version'])('%s Save with operator access lost in flight', (action) => {
    it.each(['success', 'refusal', 'conflict', 'reader'])(
      'keeps the real outcome (%s)',
      async (stage) => {
        let owned = true;
        scripts['editorAccess'] = () => () => owned;
        const { cmp } = mounted(false, false);
        cmp.canWrite = signal(true);
        if (action === 'first') {
          cmp.scriptKey.set('editor:new');
          cmp.initialSource.set('new text');
          fixture.detectChanges();
          expect(cmp.bound()).toBeNull();
        }
        cmp.onEdit('plot(low)');
        const reply = new Subject<SavedChartScript>();
        scripts['saveScript'].mockReturnValueOnce(reply);
        const pending = cmp.save();
        cmp.canWrite.set(false);
        if (stage === 'reader') owned = false;
        if (stage === 'refusal' || stage === 'conflict')
          reply.error(new ScriptingApiError('save refused', stage === 'conflict' ? '-409' : '-11'));
        else reply.next({ ...SAVED, source: 'plot(low)', revision: 'r2', latestVersion: 4 });
        await pending;
        expect(scripts['saveScript']).toHaveBeenCalledOnce();
        expect(scripts['latest']).not.toHaveBeenCalled();
        expect(dialogs.ask).not.toHaveBeenCalled();
        if (stage === 'reader') {
          expect(cmp.savedNote()).toBeNull();
          expect(cmp.error()).toBeNull();
          expect(notice.success).not.toHaveBeenCalled();
          expect(notice.error).not.toHaveBeenCalled();
        } else if (stage === 'success') {
          expect(cmp.savedNote()).toContain('Saved');
          expect(cmp.bound()).toMatchObject({ id: '7', revision: 'r2' });
          cmp.canWrite.set(true);
          cmp.onEdit('next edit');
          await cmp.save();
          expect(scripts['saveScript']).toHaveBeenCalledTimes(2);
          expect(scripts['saveScript'].mock.calls[1][0].target).toMatchObject({
            id: '7',
            revision: 'r2',
          });
        } else {
          expect(cmp.error()).toContain('save refused');
          expect(cmp.source()).toBe('plot(low)');
        }
      },
    );
  });

  it('reports a successful restore to a continuing viewer without another request', async () => {
    const { cmp } = mounted();
    const reply = new Subject<SavedChartScript>();
    cmp.canWrite = signal(true);
    scripts['version'].mockReturnValue(of({ pineSource: 'restored' }));
    scripts['restore'].mockReturnValue(reply);
    dialogs.ask.mockResolvedValueOnce({ choice: 'restore', text: '' });
    await cmp.toggleHistory();
    const pending = cmp.viewVersion(version);
    await vi.waitFor(() => expect(reply.observed).toBe(true));
    cmp.canWrite.set(false);
    reply.next({ ...SAVED, source: 'restored', latestVersion: 4 });
    await pending;
    expect(cmp.source()).toBe('restored');
    expect(cmp.savedNote()).toContain('Restored v2');
    expect(cmp.error()).toBeNull();
    expect(notice.error).not.toHaveBeenCalled();
    expect(scripts['restore']).toHaveBeenCalledOnce();
    expect(scripts['versions']).toHaveBeenCalledOnce();
    expect(scripts['version']).toHaveBeenCalledOnce();
  });

  it.each(['refusal', 'conflict', 'create', 'other reader', 'lost viewer grant'])(
    'reports the first save after a switch only to its own reader (%s)',
    async (stage) => {
      let allowed = true;
      scripts['editorAccess'] = () => () => allowed;
      const { cmp, select, second } = mounted(false, false);
      const reply = new Subject<unknown>();
      scripts['saveScript'].mockReturnValueOnce(reply);
      if (stage === 'create') cmp.bound.set(null);
      cmp.onEdit('first unsaved text');
      fixture.detectChanges();
      const save = cmp.save();
      select(second);
      cmp.onEdit('second unsaved text');
      fixture.detectChanges();
      if (stage === 'other reader' || stage === 'lost viewer grant') allowed = false;
      reply.error(new ScriptingApiError('first refused', stage === 'conflict' ? '-409' : '-11'));
      await save;
      expect(scripts['saveScript']).toHaveBeenCalledOnce();
      expect(scripts['latest']).not.toHaveBeenCalled();
      expect(dialogs.ask).not.toHaveBeenCalled();
      expect(cmp.source()).toBe('second unsaved text');
      expect(cmp.bound()).toEqual(second);
      expect(cmp.error()).toBeNull();
      expect(cmp.savedNote()).toBeNull();
      expect(readDraft(draftKey('chart', stage === 'create' ? null : SAVED.id))?.source).toBe(
        'first unsaved text',
      );
      if (allowed) {
        expect(notice.error).toHaveBeenCalledOnce();
        expect(notice.error.mock.calls[0][0]).toContain(SAVED.name);
        expect(notice.error.mock.calls[0][0]).toContain(
          stage === 'conflict' ? 'changed' : 'first refused',
        );
      } else expect(notice.error).not.toHaveBeenCalled();
    },
  );

  it.each([
    'close',
    'refusal',
    'new comparison',
    'open version',
    'typing',
    'rename',
    'other script',
    'other refusal',
    'reader',
  ])('reports a sent restore after %s without overwriting a later edit', async (stage) => {
    let owned = true;
    scripts['editorAccess'] = () => () => owned;
    const { cmp, second, select } = mounted(false, false);
    const reply = new Subject<unknown>();
    scripts['version'].mockReturnValue(of({ pineSource: 'restored' }));
    scripts['restore'].mockReturnValue(reply);
    dialogs.ask.mockResolvedValueOnce({ choice: 'restore', text: '' });
    await cmp.toggleHistory();
    const pending = cmp.viewVersion(version);
    await vi.waitFor(() => expect(reply.observed).toBe(true));
    if (stage === 'open version') {
      scripts['version'].mockReturnValue(of({ pineSource: 'v1' }));
      dialogs.ask.mockResolvedValueOnce({ choice: 'open', text: '' });
    }
    if (stage === 'new comparison' || stage === 'open version')
      await cmp.viewVersion({ ...version, id: 1, versionNumber: 1 });
    if (stage === 'close' || stage === 'refusal') await cmp.toggleHistory();
    if (stage === 'typing') cmp.onEdit('my later edit');
    if (stage === 'rename') cmp.name.set('new name');
    if (stage.startsWith('other')) select(second);
    if (stage === 'reader') owned = false;
    const refused = stage.includes('refusal');
    if (refused) reply.error(new Error('restore refused'));
    else reply.next({ ...SAVED, source: 'restored', latestVersion: 4 });
    await pending;
    expect(scripts['restore']).toHaveBeenCalledOnce();
    const notices = [
      ...notice.warning.mock.calls,
      ...notice.success.mock.calls,
      ...notice.error.mock.calls,
    ]
      .flat()
      .join(' ');
    if (stage === 'reader') {
      expect(notices).toBe('');
      expect(cmp.source()).toBe(SAVED.source);
    } else if (stage.startsWith('other')) {
      expect(cmp.bound()).toEqual(second);
      expect(cmp.source()).toBe(second.source);
      expect(cmp.error()).toBeNull();
      expect(cmp.savedNote()).toBeNull();
      expect(notices).toContain(SAVED.name);
      expect(notices).toContain(refused ? 'refused' : 'Restored');
    } else if (stage === 'typing' || stage === 'rename' || stage === 'open version') {
      expect(cmp.source()).toBe(
        stage === 'typing' ? 'my later edit' : stage === 'open version' ? 'v1' : SAVED.source,
      );
      expect(cmp.name()).toBe(stage === 'rename' ? 'new name' : SAVED.name);
      expect(cmp.dirty()).toBe(true);
      expect(notices).toContain(SAVED.name);
    } else if (refused) expect(cmp.error()).toContain('restore refused');
    else {
      expect(cmp.source()).toBe('restored');
      expect(cmp.savedNote()).toContain('Restored v2');
      if (stage === 'close') expect(cmp.historyOpen()).toBe(false);
    }
  });

  it('never offers a strategy draft as a personal scratch script after a strategy grant is lost', () => {
    const { cmp } = mounted();
    cmp.scriptKey.set('strategy:13');
    cmp.initialSource.set('plot(high)');
    fixture.detectChanges();
    cmp.onEdit('strategy edit');
    fixture.detectChanges();
    cmp.scriptKey.set(null);
    cmp.initialSource.set(null);
    fixture.detectChanges();
    expect(cmp.restorable()).toBeNull();
    expect(readDraft(draftKey('chart', null))).toBeNull();
    cmp.scriptKey.set('strategy:13');
    cmp.initialSource.set('plot(high)');
    fixture.detectChanges();
    expect(cmp.restorable()?.source).toBe('strategy edit');
  });

  it('shows a viewer their draft and history but refuses Save, share, restore and import locally', async () => {
    grants = ['access.viewer'];
    writeDraft(draftKey('chart', SAVED.id), {
      source: 'plot(low)',
      savedAt: Date.now(),
      baseRevision: 'r1',
    });
    const { cmp } = mounted();
    expect(cmp.restorable()?.source).toBe('plot(low)');
    cmp.restoreLocalDraft();
    await cmp.save();
    expect.soft(cmp.error()).toContain('access.operator');
    expect.soft(scripts['saveScript']).not.toHaveBeenCalled();
    expect.soft(cmp.source()).toBe('plot(low)');
    await cmp.toggleShare();
    await cmp.importFromTradingView();
    expect.soft(dialogs.confirm).not.toHaveBeenCalled();
    expect.soft(dialogs.ask).not.toHaveBeenCalled();
    scripts['version'].mockReturnValue(of({ pineSource: 'older' }));
    await cmp.viewVersion(version);
    expect(dialogs.ask.mock.calls.at(-1)?.[0].choices.map((c: { id: string }) => c.id)).toEqual([
      'open',
    ]);
  });

  it.each([
    'save',
    'create',
    'refusal',
    'conflict',
    'share',
    'share refusal',
    'import',
    'import refusal',
    'return',
  ])('ignores the previous buffer’s pending %s after another script opens', async (stage) => {
    const { cmp, second, select } = mounted();
    const reply = new Subject<unknown>();
    const saved = vi.fn();
    cmp.saved.subscribe(saved);
    if (stage === 'create') cmp.bound.set(null);
    const share = stage.startsWith('share');
    const importing = stage.startsWith('import');
    scripts['saveScript'].mockReturnValueOnce(reply);
    scripts['setVisibility'].mockReturnValueOnce(reply);
    scripts['importFromTradingView'].mockReturnValueOnce(reply);
    dialogs.ask.mockResolvedValueOnce({ choice: 'import', text: 'address' });
    const pending = share
      ? cmp.toggleShare()
      : importing
        ? cmp.importFromTradingView()
        : cmp.save();
    await Promise.resolve();
    expect(reply.observed).toBe(true);
    select(second);
    if (stage === 'return') select(SAVED);
    const target = stage === 'return' ? SAVED : second;
    const draft = { source: 'unsaved second draft', savedAt: Date.now(), baseRevision: 'r8' };
    writeDraft(draftKey('chart', target.id), draft);
    expect.soft(cmp.saving()).toBe(false);
    expect.soft(cmp.sharing()).toBe(false);
    expect.soft(cmp.importing()).toBe(false);
    if (stage === 'conflict') reply.error(new ScriptingApiError('changed', '-409'));
    else if (stage.includes('refusal')) reply.error(new Error('old error'));
    else reply.next({ ...SAVED, revision: 'r9', visibility: 'Shared', pineSource: 'wrong text' });
    await pending;
    expect.soft(scripts['latest']).not.toHaveBeenCalled();
    expect.soft(cmp.bound()).toEqual(target);
    expect.soft(cmp.source()).toBe(target.source);
    expect.soft(cmp.error()).toBeNull();
    expect.soft(cmp.savedNote()).toBeNull();
    expect.soft(saved).not.toHaveBeenCalled();
    expect(readDraft(draftKey('chart', target.id))).toMatchObject(draft);
  });

  it.each(['overwrite', 'rename', 'share', 'import', 'reload', 'copy', 'retry'])(
    'cancels a pending %s decision on a script change',
    async (action) => {
      const { cmp, select, second } = mounted();
      const conflict = ['reload', 'copy', 'retry'].includes(action);
      const decide = async () => {
        select(second);
        return { choice: action === 'retry' ? 'overwrite' : action, text: 'new text' };
      };
      dialogs.ask.mockImplementationOnce(decide);
      dialogs.confirm.mockImplementationOnce(async () => {
        await decide();
        return true;
      });
      scripts['setVisibility'].mockReturnValue(of(SAVED));
      scripts['importFromTradingView'].mockReturnValue(of({ pineSource: 'imported', name: 'new' }));
      if (action === 'share') await cmp.toggleShare();
      else if (action === 'import') await cmp.importFromTradingView();
      else {
        if (conflict)
          scripts['saveScript'].mockReturnValueOnce(
            throwError(() => new ScriptingApiError('changed', '-409')),
          );
        else {
          cmp.bound.set(null);
          scripts['findOwnByName'].mockReturnValueOnce(SAVED);
        }
        await cmp.save();
      }
      const prompt = action === 'share' ? dialogs.confirm : dialogs.ask;
      expect.soft(scripts['saveScript']).toHaveBeenCalledTimes(conflict ? 1 : 0);
      expect.soft(scripts['setVisibility']).not.toHaveBeenCalled();
      expect.soft(scripts['importFromTradingView']).not.toHaveBeenCalled();
      expect.soft(scripts['latest']).toHaveBeenCalledTimes(conflict ? 1 : 0);
      expect.soft(cmp.bound()).toEqual(second);
      expect.soft(cmp.source()).toBe(second.source);
      expect(prompt.mock.calls[0][1].aborted).toBe(true);
    },
  );

  it('a first save completing cannot release the next script’s save lock', async () => {
    const { cmp, second, select } = mounted();
    const old = new Subject<unknown>();
    const current = new Subject<unknown>();
    scripts['saveScript'].mockReturnValueOnce(old).mockReturnValueOnce(current);
    const first = cmp.save();
    select(second);
    const next = cmp.save();
    expect(current.observed).toBe(true);
    old.next(SAVED);
    await first;
    expect(cmp.saving()).toBe(true);
    expect(cmp.bound()).toEqual(second);
    current.next({ ...second, revision: 'new revision' });
    await next;
    expect(cmp.saving()).toBe(false);
    expect(cmp.bound()?.revision).toBe('new revision');
  });

  it('retires compile diagnostics when a different script is loaded', () => {
    const { cmp, second, select } = mounted();
    const reply = new Subject<unknown>();
    scripts['compile'] = () => reply;
    cmp.compile();
    expect(reply.observed).toBe(true);
    select(second);
    expect(reply.observed).toBe(false);
    expect(cmp.compiling()).toBe(false);
    reply.next({ success: true });
    expect(cmp.result()).toBeNull();
  });

  it.each(['mine:93', 'mine:draft-example', 'strategy:9', 'example:ema'])(
    'never guesses a different saved id from the source of %s',
    async (key) => {
      const { cmp } = mounted();
      const list = new Subject<unknown>();
      scripts['versions'].mockReturnValueOnce(list);
      const old = cmp.toggleHistory();
      cmp.scriptKey.set(key);
      cmp.initialName.set('A different item');
      fixture.detectChanges();
      expect(cmp.bound()).toBeNull();
      expect(cmp.historyOpen()).toBe(false);
      expect(list.observed).toBe(false);
      await old;
      await cmp.toggleHistory();
      expect(scripts['versions']).toHaveBeenCalledExactlyOnceWith(SAVED.id);
      await cmp.save();
      if (key === 'mine:93') {
        // The default detail fixture returns 7. It must neither bind
        // nor create. A confirmed replacement after deletion may create.
        expect(scripts['latest']).toHaveBeenCalledExactlyOnceWith('93');
        expect(scripts['saveScript']).not.toHaveBeenCalled();
        expect(cmp.bound()).toBeNull();
        scripts['latest'].mockReturnValueOnce(
          throwError(() => new ScriptingApiError('gone', '-14')),
        );
        dialogs.confirm.mockResolvedValueOnce(true);
        await cmp.save();
        expect(dialogs.confirm).toHaveBeenCalledOnce();
        expect(scripts['saveScript']).toHaveBeenCalledOnce();
      }
      expect(scripts['saveScript'].mock.calls[0][0]).not.toHaveProperty('target');
    },
  );

  it('opens a separately keyed copy without borrowing a matching saved script', () => {
    const { cmp, second } = mounted();
    cmp.scriptKey.set('editor:separate');
    cmp.initialSource.set(second.source);
    fixture.detectChanges();
    expect(cmp.source()).toBe(second.source);
    expect(cmp.bound()).toBeNull();
  });

  it.each(['switch', 'tester', 'first add', 'reader'])(
    'binds the original chart copy after first Save and %s',
    async (stage) => {
      let allowed = true;
      scripts['editorAccess'] = () => () => allowed;
      const { cmp, select, second } = mounted(false, false);
      const saveCopy = vi.fn();
      cmp.saveCopy = signal(saveCopy);
      cmp.scriptKey.set(stage === 'first add' ? null : 'editor:original');
      cmp.initialSource.set('plot(low)');
      fixture.detectChanges();
      cmp.onEdit('plot(open)');
      if (stage === 'first add') cmp.trackChartKey('editor:original');
      const reply = new Subject<unknown>();
      scripts['saveScript'].mockReturnValueOnce(reply);
      const pending = cmp.save();
      if (stage === 'tester') fixture.destroy();
      if (stage === 'switch' || stage === 'reader') select(second);
      if (stage === 'reader') allowed = false;
      reply.next({ ...SAVED, source: 'plot(open)' });
      await pending;
      if (stage === 'reader') expect(saveCopy).not.toHaveBeenCalled();
      else {
        expect(saveCopy).toHaveBeenCalledOnce();
        expect(saveCopy.mock.calls[0][0]).toBe('editor:original');
        expect(saveCopy.mock.calls[0][1].id).toBe(SAVED.id);
      }
      if (stage === 'switch') expect(cmp.bound()).toEqual(second);
    },
  );

  it.each([
    'waiting',
    'list failed',
    'unavailable',
    'deleted',
    'confirm new',
    'switch',
    'viewer returned',
    'session returned',
    'older copy',
  ])('resolves a known id before Save (%s)', async (stage) => {
    let allowed = true;
    scripts['editorAccess'] = () => () => allowed;
    scripts['savedScripts'].set([]);
    if (stage === 'session returned' || stage === 'viewer returned') {
      const first = render(null).cmp;
      first.scriptKey.set('mine:7');
      first.initialSource.set(SAVED.source);
      fixture.detectChanges();
      first.onEdit('kept draft');
      fixture.detectChanges();
      allowed = false;
      fixture.destroy();
      TestBed.resetTestingModule();
      allowed = true;
    }
    const { cmp } = render(null);
    cmp.scriptKey.set(stage === 'older copy' ? 'editor:copy' : 'mine:7');
    cmp.editorSavedId.set(stage === 'older copy' ? '7' : null);
    cmp.initialSource.set(SAVED.source);
    cmp.initialName.set(SAVED.name);
    fixture.detectChanges();
    if (stage.endsWith('returned')) {
      expect(cmp.restorable()?.source).toBe('kept draft');
      expect(cmp.restorable()?.baseRevision).toBeNull();
      cmp.restoreLocalDraft();
      // The earlier session ended before the list arrived. Saving
      // this unversioned draft needs an explicit comparison first.
      dialogs.ask.mockImplementationOnce(async (options) => {
        expect(options.compare).toMatchObject({ before: SAVED.source, after: 'plot(open)' });
        expect(scripts['saveScript']).not.toHaveBeenCalled();
        return { choice: 'overwrite', text: '' };
      });
    }
    cmp.onEdit('plot(open)');
    fixture.detectChanges();
    const pending = new Subject<SavedChartScript>();
    scripts['latest'].mockReturnValueOnce(pending);
    if (stage === 'confirm new') dialogs.confirm.mockResolvedValueOnce(true);
    else dialogs.confirm.mockResolvedValueOnce(false);
    if (stage === 'list failed') scripts['savedScriptsError'] = signal('offline');
    const saving = cmp.save();
    expect(scripts['latest']).toHaveBeenCalledWith('7');
    expect(scripts['saveScript']).not.toHaveBeenCalled();
    if (stage === 'switch') {
      cmp.scriptKey.set('editor:other');
      cmp.initialSource.set('different');
      fixture.detectChanges();
    }
    if (stage === 'deleted' || stage === 'confirm new')
      pending.error(new ScriptingApiError('gone', '-14'));
    else if (stage === 'unavailable') pending.error(new Error('unavailable'));
    else
      pending.next(stage === 'older copy' ? { ...SAVED, source: 'newer', revision: 'r5' } : SAVED);
    await saving;
    expect(scripts['latest']).toHaveBeenCalledOnce();
    if (stage.endsWith('returned')) expect(dialogs.ask).toHaveBeenCalledOnce();
    if (stage === 'confirm new') {
      expect(dialogs.confirm).toHaveBeenCalledOnce();
      expect(scripts['saveScript']).toHaveBeenCalledOnce();
      expect(scripts['saveScript'].mock.calls[0][0].target).toBeUndefined();
    } else if (['unavailable', 'deleted', 'switch', 'older copy'].includes(stage)) {
      expect(scripts['saveScript']).not.toHaveBeenCalled();
      if (stage === 'deleted')
        expect(dialogs.confirm.mock.calls[0][0].message).toContain('deleted');
      if (stage === 'older copy') expect(dialogs.ask).toHaveBeenCalledOnce();
      if (stage === 'unavailable') expect(cmp.error()).toContain('unavailable');
      if (stage !== 'switch') expect(cmp.source()).toBe('plot(open)');
    } else {
      expect(scripts['saveScript']).toHaveBeenCalledOnce();
      expect(scripts['saveScript'].mock.calls[0][0].target).toMatchObject({
        id: '7',
        revision: 'r1',
      });
    }
  });

  it.each(['success', 'refusal', 'deleted', 'reader', 'reader refusal'])(
    'reports a known-id lookup that ends after switching scripts (%s)',
    async (stage) => {
      let owned = true;
      scripts['editorAccess'] = () => () => owned;
      scripts['savedScripts'].set([]);
      const { cmp } = render(null);
      cmp.scriptKey.set('mine:7');
      cmp.initialSource.set(SAVED.source);
      cmp.initialName.set(SAVED.name);
      fixture.detectChanges();
      cmp.onEdit('unsaved script seven');
      fixture.detectChanges();
      const detail = new Subject<SavedChartScript>();
      scripts['latest'].mockReturnValueOnce(detail);
      const save = cmp.save();
      expect(detail.observed).toBe(true);
      cmp.scriptKey.set('editor:next');
      cmp.initialSource.set('other chart');
      cmp.initialName.set('Second');
      fixture.detectChanges();
      cmp.onEdit('second edit');
      if (stage.startsWith('reader')) owned = false;
      if (stage.includes('refusal')) detail.error(new Error('unavailable'));
      else if (stage === 'deleted') detail.error(new ScriptingApiError('deleted', '-14'));
      else detail.next(SAVED);
      await save;
      expect(scripts['latest']).toHaveBeenCalledExactlyOnceWith('7');
      expect(scripts['saveScript']).not.toHaveBeenCalled();
      expect(dialogs.confirm).not.toHaveBeenCalled();
      expect(dialogs.ask).not.toHaveBeenCalled();
      expect(cmp.source()).toBe('second edit');
      expect(cmp.error()).toBeNull();
      expect(readDraft(draftKey('chart', '7'))?.source).toBe('unsaved script seven');
      if (owned) {
        expect(notice.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(SAVED.name));
        expect(notice.error.mock.calls[0][0]).toContain('not saved');
      } else expect(notice.error).not.toHaveBeenCalled();
    },
  );

  it.each(['accept', 'decline', 'switch', 'revoked'])(
    'offers an independent copy after reading a shared script by id (%s)',
    async (stage) => {
      scripts['editorAccess'] = () => () => true;
      scripts['savedScripts'].set([]);
      scripts['latest'].mockReturnValueOnce(
        of({ ...SAVED, ownedByMe: false, visibility: 'Shared' }),
      );
      const { cmp } = render(null);
      cmp.canWrite = signal(true);
      cmp.scriptKey.set('mine:7');
      cmp.initialSource.set(SAVED.source);
      cmp.initialName.set(SAVED.name);
      fixture.detectChanges();
      cmp.onEdit('edit for my copy');
      fixture.detectChanges();
      dialogs.confirm.mockImplementationOnce(async () => {
        expect(scripts['saveScript']).not.toHaveBeenCalled();
        if (stage === 'revoked') cmp.canWrite.set(false);
        if (stage === 'switch') {
          cmp.scriptKey.set('editor:next');
          cmp.initialSource.set('unrelated');
          fixture.detectChanges();
        }
        return stage !== 'decline';
      });
      await cmp.save();
      expect(dialogs.confirm).toHaveBeenCalledOnce();
      expect(dialogs.confirm.mock.calls[0][0].message).toContain(SAVED.name);
      expect(scripts['latest']).toHaveBeenCalledOnce();
      expect(scripts['saveScript']).toHaveBeenCalledTimes(stage === 'accept' ? 1 : 0);
      if (stage === 'accept') {
        const request = scripts['saveScript'].mock.calls[0][0];
        expect(request.target).toBeUndefined();
        expect(request.source).toBe('edit for my copy');
        expect(cmp.bound()?.id).toBe('99');
      } else expect(cmp.source()).toBe(stage === 'switch' ? 'unrelated' : 'edit for my copy');
    },
  );

  it('attaches the late first Save to a reopened copy without replacing new typing', async () => {
    const { cmp } = mounted();
    cmp.scriptKey.set('editor:original');
    cmp.initialSource.set('plot(low)');
    fixture.detectChanges();
    expect(cmp.bound()).toBeNull();
    cmp.onEdit('plot(open)');
    scripts['savedScripts'].set([{ ...SAVED, source: 'plot(low)' }]);
    cmp.editorSavedId.set(SAVED.id);
    fixture.detectChanges();
    expect(cmp.source()).toBe('plot(open)');
    expect(cmp.bound()?.id).toBe(SAVED.id);
    await cmp.save();
    expect(scripts['saveScript'].mock.calls[0][0].target.id).toBe(SAVED.id);
  });

  it.each(['loaded', 'failed', 'late', 'late with typing', 'matching original'])(
    'does not borrow a newer revision for inline mine text (%s)',
    async (stage) => {
      scripts['editorAccess'] = () => () => true;
      const saved = { ...SAVED, source: 'newest saved', revision: 'r2' };
      scripts['savedScripts'].set(stage === 'loaded' ? [saved] : []);
      scripts['latest'].mockReturnValue(of(saved));
      const { cmp } = render(null);
      cmp.scriptKey.set('mine:7');
      cmp.initialName.set(saved.name);
      cmp.initialSource.set(stage === 'matching original' ? saved.source : 'older layout');
      fixture.detectChanges();
      if (stage === 'late with typing' || stage === 'matching original') cmp.onEdit('my edit');
      if (stage.startsWith('late')) scripts['savedScripts'].set([saved]);
      if (stage === 'failed') scripts['savedScriptsError'] = signal('offline');
      fixture.detectChanges();
      await cmp.save();
      if (stage === 'matching original') {
        expect(dialogs.ask).not.toHaveBeenCalled();
        expect(scripts['saveScript']).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ target: expect.objectContaining({ id: '7', revision: 'r2' }) }),
        );
        return;
      }
      expect(scripts['saveScript']).not.toHaveBeenCalled();
      expect(dialogs.ask).toHaveBeenCalledOnce();
      expect(dialogs.ask.mock.calls[0][0].compare).toMatchObject({
        before: saved.source,
        after: stage === 'late with typing' ? 'my edit' : 'older layout',
      });
    },
  );

  it.each(['old', 'unknown', 'current', 'old before list', 'unknown late list', 'equal late list'])(
    'keeps the restored local draft on its own base revision (%s)',
    async (stage) => {
      scripts['editorAccess'] = () => () => true;
      const saved = { ...SAVED, source: 'newest saved', revision: 'r2' };
      const baseRevision = stage.startsWith('unknown') ? null : stage === 'current' ? 'r2' : 'r1';
      const source = stage.startsWith('equal') ? saved.source : 'my draft';
      writeDraft(draftKey('chart', '7'), { source, baseRevision, savedAt: Date.now() });
      scripts['savedScripts'].set(stage.includes('list') ? [] : [saved]);
      scripts['latest'].mockReturnValue(of(saved));
      scripts['saveScript'].mockImplementation((req: any) =>
        req.target?.revision === 'r1'
          ? throwError(() => new ScriptingApiError('changed', '-409'))
          : of(saved),
      );
      const { cmp } = render(null);
      cmp.scriptKey.set('mine:7');
      cmp.initialName.set(saved.name);
      cmp.initialSource.set(stage.includes('list') ? 'older layout' : saved.source);
      fixture.detectChanges();
      expect(cmp.restorable()?.source).toBe(source);
      cmp.restoreLocalDraft();
      if (stage.includes('late')) scripts['savedScripts'].set([saved]);
      fixture.detectChanges();
      expect(cmp.source()).toBe(source);
      await cmp.save();
      if (stage.startsWith('unknown')) expect(scripts['saveScript']).not.toHaveBeenCalled();
      else {
        expect(scripts['saveScript']).toHaveBeenCalledOnce();
        expect(scripts['saveScript'].mock.calls[0][0].target.revision).toBe(
          stage.startsWith('old') ? 'r1' : 'r2',
        );
      }
      if (stage === 'current' || stage.startsWith('equal'))
        expect(dialogs.ask).not.toHaveBeenCalled();
      else {
        expect(dialogs.ask).toHaveBeenCalledOnce();
        expect(dialogs.ask.mock.calls[0][0].compare).toMatchObject({
          before: saved.source,
          after: source,
        });
        expect(cmp.chartBinding()?.editorSavedRevision ?? null).toBe(baseRevision);
      }
    },
  );

  it('keeps an unknown mine base unknown through a visibility change', async () => {
    scripts['editorAccess'] = () => () => true;
    const { cmp } = render(null);
    cmp.scriptKey.set('mine:7');
    cmp.initialSource.set('earlier copy');
    fixture.detectChanges();
    scripts['setVisibility'].mockReturnValue(
      of({ ...SAVED, revision: 'r3', visibility: 'Shared' }),
    );
    await cmp.toggleShare();
    expect(cmp.bound().visibility).toBe('Shared');
    await cmp.save();
    expect(scripts['saveScript']).not.toHaveBeenCalled();
    expect(dialogs.ask).toHaveBeenCalledOnce();
  });

  it.each(['tester', 'reload', 'late list', 'unknown', 'equal'])(
    'checks the chart copy revision on Save after %s',
    async (stage) => {
      scripts['editorAccess'] = () => () => true;
      const latest = { ...SAVED, source: 'plot(high)', revision: 'r2' };
      scripts['savedScripts'].set(stage === 'late list' ? [] : [latest]);
      scripts['latest'].mockReturnValue(of(latest));
      const { cmp } = render(null);
      cmp.scriptKey.set('editor:copy');
      cmp.editorSavedId.set(SAVED.id);
      cmp.editorSavedRevision.set(stage === 'unknown' ? null : 'r1');
      cmp.initialSource.set(stage === 'equal' ? latest.source : SAVED.source);
      fixture.detectChanges();
      if (stage === 'late list') {
        cmp.onEdit('plot(open)');
        scripts['savedScripts'].set([latest]);
        fixture.detectChanges();
      }
      scripts['saveScript'].mockImplementation((req: any) =>
        req.target?.revision === 'r1'
          ? throwError(() => new ScriptingApiError('changed', '-409'))
          : of(latest),
      );
      await cmp.save();
      if (stage === 'equal') {
        expect(dialogs.ask).not.toHaveBeenCalled();
        expect(scripts['saveScript'].mock.calls[0][0].target.revision).toBe('r2');
        return;
      }
      if (stage === 'unknown') expect(scripts['saveScript']).not.toHaveBeenCalled();
      else
        expect(scripts['saveScript'].mock.calls[0][0].target).toMatchObject({
          id: SAVED.id,
          revision: 'r1',
        });
      expect(dialogs.ask).toHaveBeenCalledOnce();
      expect(dialogs.ask.mock.calls[0][0].compare.before).toBe(latest.source);
      expect(cmp.source()).toBe(stage === 'late list' ? 'plot(open)' : SAVED.source);
    },
  );

  it('keeps a dirty binding when Update on chart echoes the edited source under a fresh key', () => {
    const { cmp } = mounted();
    cmp.onEdit('plot(low)');
    const add = vi.fn();
    cmp.add.subscribe(add);
    cmp.addToChart();
    expect(add.mock.calls[0][0].editorSavedId).toBe(SAVED.id);
    expect(add.mock.calls[0][0].editorSavedRevision).toBe('r1');
    cmp.editorSavedId.set(add.mock.calls[0][0].editorSavedId);
    cmp.scriptKey.set('editor:copy');
    cmp.initialSource.set(cmp.source());
    fixture.detectChanges();
    expect(cmp.bound()?.id).toBe(SAVED.id);
    expect(cmp.dirty()).toBe(true);
  });

  it.each(['add', 'tester', 'reload', 'late list', 'equal text'])(
    'keeps the explicit saved id through %s',
    async (stage) => {
      const { cmp, second, select } = mounted(true);
      scripts['saveScript'].mockImplementation((req: { source: string }) =>
        of({ ...SAVED, source: req.source, revision: 'next' }),
      );
      if (stage === 'late list') {
        scripts['savedScripts'].set([]);
        select(second);
        expect(cmp.bound()).toBeNull();
        cmp.onEdit('plot(high)');
        fixture.detectChanges();
        scripts['savedScripts'].set([SAVED, second]);
        fixture.detectChanges();
        expect(cmp.source()).toBe('plot(high)');
        expect(cmp.dirty()).toBe(true);
        await cmp.save();
        expect(scripts['saveScript'].mock.calls[0][0].target).toMatchObject({
          id: second.id,
          revision: 'r8',
        });
        return;
      }
      if (stage === 'equal text') {
        cmp.onEdit('plot(high)');
        cmp.scriptKey.set('editor:other');
        cmp.initialSource.set('plot(high)');
        fixture.detectChanges();
        expect(cmp.bound()).toBeNull();
        return;
      }
      cmp.onEdit('plot(high)');
      if (stage === 'add') await cmp.save();
      const add = vi.fn();
      cmp.add.subscribe(add);
      cmp.addToChart();
      const submit = add.mock.calls[0][0];
      cmp.scriptKey.set('editor:a');
      cmp.initialSource.set(submit.source);
      cmp.editorSavedId.set(submit.editorSavedId);
      fixture.detectChanges();
      if (stage !== 'add') await cmp.save();
      expect(cmp.bound()?.id).toBe(SAVED.id);
      scripts['savedScripts'].set([second, cmp.bound()]);
      let active = cmp;
      if (stage !== 'add') {
        fixture.destroy();
        TestBed.resetTestingModule();
        active = render(null).cmp;
        active.scriptKey.set('editor:a');
        active.initialSource.set(submit.source);
        active.editorSavedId.set(
          stage === 'reload'
            ? JSON.parse(JSON.stringify(submit)).editorSavedId
            : submit.editorSavedId,
        );
        fixture.detectChanges();
      }
      active.onEdit('plot(open)');
      await active.save();
      const calls = scripts['saveScript'].mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls.map(([v]: any) => v.target?.id)).toEqual([SAVED.id, SAVED.id]);
      expect(calls[1][0].target.revision).toBe('next');
    },
  );

  it('does not publish the previous text as the next strategy draft while its source loads', () => {
    const { cmp } = mounted();
    const edit = vi.fn();
    cmp.sourceChange.subscribe(edit);
    cmp.scriptKey.set('strategy:9');
    cmp.initialName.set('Other');
    cmp.initialSource.set(null);
    fixture.detectChanges();
    expect(cmp.bound()).toBeNull();
    expect(cmp.source()).not.toBe(SAVED.source);
    expect(edit).not.toHaveBeenCalledWith(SAVED.source);
    cmp.initialSource.set(SAVED.source);
    fixture.detectChanges();
    expect(cmp.source()).toBe(SAVED.source);
    expect(cmp.bound()).toBeNull();
  });

  it.each([
    'list',
    'list error',
    'detail',
    'detail error',
    'return',
    'identical source',
    'reopen',
    'destroy',
    'flag off',
  ])(
    'binds outstanding history reads to the script and opening that requested them (%s)',
    async (stage) => {
      const { cmp, second, select } = mounted(stage === 'identical source', stage !== 'flag off');
      const old = new Subject<unknown>();
      const current = new Subject<unknown>();
      scripts['versions'].mockReturnValueOnce(old).mockReturnValueOnce(current);
      scripts['version'].mockReturnValueOnce(old);
      const detail = stage.startsWith('detail');
      const first = detail ? cmp.viewVersion(version) : cmp.toggleHistory();
      expect(old.observed).toBe(true);
      if (stage === 'destroy') fixture.destroy();
      else if (stage === 'reopen') await cmp.toggleHistory();
      else select(second);
      if (stage === 'flag off') {
        old.next([version]);
        await first;
        expect(cmp.versions()).toEqual([version]);
        return;
      }
      if (stage === 'return') select(SAVED);
      if (stage === 'identical source') expect.soft(cmp.bound()?.id).toBe(second.id);
      expect.soft(old.observed).toBe(false);
      const newer = detail || stage === 'destroy' ? null : cmp.toggleHistory();
      if (stage.endsWith('error')) old.error(new Error('old failure'));
      else old.next(detail ? { pineSource: 'old text' } : [version]);
      await first;
      expect.soft(cmp.versions()).toBeNull();
      expect.soft(cmp.historyError()).toBeNull();
      expect.soft(dialogs.ask).not.toHaveBeenCalled();
      if (newer) {
        expect.soft(cmp.historyLoading()).toBe(true);
        current.next([{ ...version, id: 5 }]);
        await newer;
        expect(cmp.versions()?.[0].id).toBe(5);
        expect(cmp.historyLoading()).toBe(false);
      }
    },
  );

  it.each(['open', 'restore', 'confirm', 'late success', 'late failure'])(
    'cannot open or restore a comparison into another script (%s)',
    async (stage) => {
      const { cmp, select, second } = mounted();
      scripts['version'].mockReturnValue(of({ pineSource: 'old version' }));
      scripts['restore'].mockImplementation(() => {
        select(second);
        return stage === 'late failure'
          ? throwError(() => new Error('old failure'))
          : of({ ...SAVED, source: 'old version' });
      });
      if (stage === 'confirm') cmp.onEdit('dirty');
      dialogs.ask.mockImplementationOnce(async () => {
        if (stage === 'open' || stage === 'restore') select(second);
        return { choice: stage === 'open' ? 'open' : 'restore', text: '' };
      });
      dialogs.confirm.mockImplementationOnce(async () => {
        select(second);
        return true;
      });
      await cmp.viewVersion(version);
      expect(dialogs.ask).toHaveBeenCalledOnce();
      expect.soft(scripts['restore']).toHaveBeenCalledTimes(stage.startsWith('late') ? 1 : 0);
      expect.soft(cmp.bound()?.id).toBe(second.id);
      expect.soft(cmp.error()).toBeNull();
      expect.soft(cmp.savedNote()).toBeNull();
      expect(cmp.source()).toBe(second.source);
    },
  );

  it('drops the superseded detail even when both versions belong to the same saved script', async () => {
    const { cmp } = mounted();
    const old = new Subject<unknown>();
    scripts['version'].mockReturnValueOnce(old).mockReturnValueOnce(of({ pineSource: 'new' }));
    const first = cmp.viewVersion(version);
    await cmp.viewVersion({ ...version, id: 3, versionNumber: 3 });
    old.next({ pineSource: 'old' });
    await first;
    expect(dialogs.ask).toHaveBeenCalledOnce();
    expect(dialogs.ask.mock.calls[0][0].compare.before).toBe('new');
  });

  it.each(['versions', 'refusal', 'detail'])(
    'keeps late history out of a revoked editor (%s)',
    async (stage) => {
      const allowed = signal(true);
      scripts['editorAccess'] = () => allowed;
      const response = new Subject<unknown>();
      scripts['versions'].mockReturnValue(response);
      scripts['version'].mockReturnValue(response);
      const { cmp } = render(SAVED.source);
      const request =
        stage === 'detail' ? cmp.viewVersion({ id: 2, versionNumber: 2 }) : cmp.toggleHistory();
      allowed.set(false);
      if (stage === 'refusal') response.error(new Error('private error'));
      else
        response.next(
          stage === 'detail'
            ? { pineSource: 'private source' }
            : [{ id: 2, note: 'private history' }],
        );
      await request;
      expect(cmp.versions()).toBeNull();
      expect(cmp.historyError()).toBeNull();
      expect(dialogs.ask).not.toHaveBeenCalled();
      expect(cmp.canOpenStrategyEditor()).toBe(false);
    },
  );

  it('neither clears nor flushes an old panel’s buffer into another reader’s draft', () => {
    let owned = true;
    scripts['editorAccess'] = () => () => owned;
    const { cmp } = render(SAVED.source);
    cmp.onEdit('// an unsaved edit');
    fixture.detectChanges();
    owned = false;
    const key = draftKey('chart', SAVED.id);
    const kept = { source: 'plot(high)', baseRevision: 'other', savedAt: Date.now() };
    writeDraft(key, kept);
    cmp.discardLocalDraft();
    fixture.destroy();
    expect(readDraft(key)).toMatchObject(kept);
  });

  it.each(['overwrite', 'rename', 'share', 'restore', 'import'])(
    'stops at a confirmation answered by a different reader (%s)',
    async (action) => {
      let owned = true;
      scripts['editorAccess'] = () => () => owned;
      const { cmp } = render(SAVED.source);
      dialogs.ask.mockImplementationOnce(async () => {
        owned = false;
        return { choice: action, text: 'Another name' };
      });
      dialogs.confirm.mockImplementationOnce(async () => {
        owned = false;
        return true;
      });
      if (action === 'share') await cmp.toggleShare();
      else if (action === 'import') await cmp.importFromTradingView();
      else if (action === 'restore') {
        scripts['version'].mockReturnValue(of({ pineSource: 'plot(low)' }));
        await cmp.viewVersion({ id: 2, versionNumber: 2 });
      } else {
        cmp.bound.set(null);
        scripts['findOwnByName'].mockReturnValue(SAVED);
        await cmp.save();
      }
      expect(owned).toBe(false);
      expect(scripts['latest']).not.toHaveBeenCalled();
      expect(scripts['saveScript']).not.toHaveBeenCalled();
      expect(scripts['setVisibility']).not.toHaveBeenCalled();
      expect(scripts['restore']).not.toHaveBeenCalled();
      expect(scripts['importFromTradingView']).not.toHaveBeenCalled();
    },
  );

  describe('what a new panel starts from', () => {
    it('with nothing to load — the editor was cleared — the starter template, as a new script', () => {
      const { cmp, emitted, host } = render(null);
      expect(cmp.source()).toContain('indicator("My script"');
      expect(emitted.at(-1)).toContain('indicator("My script"');
      expect((host.querySelector('.editor__name') as HTMLInputElement).value).toBe('My script');
      expect(cmp.bound()).toBeNull();
    });

    it('with a script on the chart, its source', () => {
      const { cmp, host } = render('//@version=6\nindicator("v2")');
      expect(cmp.source()).toBe('//@version=6\nindicator("v2")');
      expect((host.querySelector('.editor__name') as HTMLInputElement).value).toBe('Smart Algo v2');
    });

    it('text the assistant wrote replaces the buffer', () => {
      const { cmp } = render(null, { text: '// written by the assistant', seq: 4 });
      expect(cmp.source()).toBe('// written by the assistant');
    });
  });

  describe('PE-07 / C4 — saving', () => {
    it('binds to the saved script it was given (by source) and keeps its saved name', () => {
      const { cmp } = render(SAVED.source, null, 'EMA pair');
      expect(cmp.bound()?.id).toBe('7');
      expect(cmp.name()).toBe('Saved EMA');
      expect(cmp.dirty()).toBe(false);
    });

    it('Save updates the bound script from the revision the edit started on, inputs kept', async () => {
      const { cmp } = render(SAVED.source);
      cmp.onEdit(`${SAVED.source}// edit`);
      expect(cmp.dirty()).toBe(true);
      await cmp.save();
      expect(scripts['saveScript']).toHaveBeenCalledWith({
        name: 'Saved EMA',
        source: `${SAVED.source}// edit`,
        target: { id: '7', revision: 'r1', inputs: { len: 9 } },
      });
      expect(cmp.dirty()).toBe(false);
    });

    it('a new script whose name is taken asks: save under a new name, or replace that one', async () => {
      const { cmp } = render(null);
      scripts['findOwnByName'].mockReturnValue(SAVED);
      cmp.name.set('Saved EMA');
      dialogs.ask.mockResolvedValueOnce({ choice: 'rename', text: 'Saved EMA (2)' });
      await cmp.save();
      expect(dialogs.ask.mock.calls[0][0].field.value).toBe('Saved EMA (2)');
      const created = scripts['saveScript'].mock.calls.at(-1)[0];
      expect(created).toMatchObject({ name: 'Saved EMA (2)', origin: null });
      expect(created.target).toBeUndefined();

      // Replacing it updates that script from its current revision.
      cmp.bound.set(null);
      dialogs.ask.mockResolvedValueOnce({ choice: 'overwrite', text: '' });
      await cmp.save();
      expect(scripts['latest']).toHaveBeenCalledWith('7');
      expect(scripts['saveScript'].mock.calls.at(-1)[0].target).toEqual({
        id: '7',
        revision: 'r9',
        inputs: { len: 9 },
      });
    });

    it('cancelling the name question saves nothing', async () => {
      const { cmp } = render(null);
      scripts['findOwnByName'].mockReturnValue(SAVED);
      await cmp.save();
      expect(scripts['saveScript']).not.toHaveBeenCalled();
    });

    it('a stale save compares, then "load the saved one" replaces the buffer', async () => {
      const { cmp } = render(SAVED.source);
      cmp.onEdit('mine');
      scripts['saveScript'].mockReturnValueOnce(
        throwError(() => new ScriptingApiError('changed since it was loaded', '-409')),
      );
      dialogs.ask.mockResolvedValueOnce({ choice: 'reload', text: '' });
      await cmp.save();
      const opts = dialogs.ask.mock.calls[0][0];
      expect([opts.compare.before, opts.compare.after]).toEqual(['theirs src', 'mine']);
      expect(cmp.source()).toBe('theirs src');
      expect(cmp.bound()?.revision).toBe('r9');
      expect(cmp.dirty()).toBe(false);
    });

    it('…"save mine over it" resends on their revision; "save as a copy" creates', async () => {
      const { cmp } = render(SAVED.source);
      cmp.onEdit('mine');
      scripts['saveScript'].mockReturnValueOnce(
        throwError(() => new ScriptingApiError('changed', '-409')),
      );
      dialogs.ask.mockResolvedValueOnce({ choice: 'overwrite', text: '' });
      await cmp.save();
      expect(scripts['saveScript'].mock.calls[1][0].target.revision).toBe('r9');

      cmp.onEdit('mine again');
      scripts['saveScript'].mockReturnValueOnce(
        throwError(() => new ScriptingApiError('changed', '-409')),
      );
      dialogs.ask.mockResolvedValueOnce({ choice: 'copy', text: '' });
      await cmp.save();
      const copy = scripts['saveScript'].mock.calls.at(-1)[0];
      expect(copy.target).toBeUndefined();
      expect(copy.name).toMatch(/\(copy\) \(2\)$/);
    });

    it("another operator's shared script saves as the operator's own copy", async () => {
      scripts['savedScripts'].set([{ ...SAVED, ownedByMe: false, createdBy: 'bob' }]);
      const { cmp, host } = render(SAVED.source);
      expect(host.textContent).toContain('shared by bob');
      expect(cmp.saveLabel()).toBe('Save a copy');
      await cmp.save();
      expect(scripts['saveScript'].mock.calls[0][0].target).toBeUndefined();
    });
  });

  describe('PE-I3 — an unsaved edit is kept in this browser', () => {
    it('autosaves while edited and offers it back on the next open of that script', () => {
      const first = render(SAVED.source);
      first.cmp.onEdit(`${SAVED.source}// kept`);
      fixture.detectChanges();
      fixture.destroy(); // flushes the pending autosave
      TestBed.resetTestingModule();
      const second = render(SAVED.source);
      expect(second.cmp.restorable()?.source).toContain('// kept');
      second.cmp.restoreLocalDraft();
      expect(second.cmp.source()).toContain('// kept');
    });
  });
  describe('C25 — an error row offers its bar on the chart', () => {
    const RT = { code: 'R', message: 'Division by zero', line: 9, column: 3, barIndex: 2 };
    const goTo = (host: HTMLElement) =>
      [...host.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Go to bar');

    it('flag off: the footer offers no jump, even with a runtime error on the chart', () => {
      const { host } = render(null, null, null, { chartResult: run({ runtimeError: RT }) });
      expect(goTo(host)).toHaveLength(0);
      expect(host.querySelector('.editor__jump, .editor__jumpnote, .editor__rt')).toBeNull();
    });

    it('on: the runtime error row emits its bar open (UTC ms)', () => {
      const { cmp, host } = render(null, null, null, {
        barJumps: true,
        chartResult: run({ runtimeError: RT }),
      });
      const jump = vi.fn();
      cmp.barJump.subscribe(jump);
      expect(host.querySelector('.editor__rt')?.textContent).toContain('Division by zero');
      const [btn] = goTo(host);
      expect(btn.getAttribute('aria-label')).toBe('Go to the bar of the runtime error');
      btn.click();
      expect(jump).toHaveBeenCalledWith(T0 + 2 * H);
    });

    it('on: an error diagnostic at the runtime line gets the bar; the row it duplicates is dropped', () => {
      const { cmp, host } = render(null, null, null, {
        barJumps: true,
        chartResult: run({ runtimeError: RT }),
      });
      cmp.result.set({
        success: false,
        diagnostics: [{ severity: 'error', line: 9, column: 3, message: 'boom' }],
        inputs: [],
      });
      fixture.detectChanges();
      expect(host.querySelector('.editor__rt')).toBeNull();
      expect(
        host.querySelector('button[aria-label="Go to the bar of the error on line 9"]'),
      ).not.toBeNull();
    });

    it('on: a bar the run does not hold says so in words', () => {
      const { host } = render(null, null, null, {
        barJumps: true,
        chartResult: run({ runtimeError: { ...RT, barIndex: 50 } }),
      });
      expect(goTo(host)).toHaveLength(0);
      expect(host.querySelector('.editor__jumpnote')?.textContent).toContain(NOT_IN_RUN);
    });
  });
});
