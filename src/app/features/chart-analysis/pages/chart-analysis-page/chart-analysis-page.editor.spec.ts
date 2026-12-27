import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { of } from 'rxjs';

import type { ScriptInputValues } from '@core/api/scripting.types';
import type { ChartScriptItem } from '../../scripts/chart-script.service';
import { ScriptSettings } from '../../scripts/script-settings';
import { dockStateOf, restoredDock } from '../../workspace/workspace-state';
import { ChartAnalysisPageComponent, type ChartScriptRun } from './chart-analysis-page.component';
import { realtimePageState } from './chart-analysis-page.realtime.testing';
import { dockPageState } from './chart-analysis-page.dock.testing';
import { editorPageState } from './chart-analysis-page.editor.testing';
import { ChartEditorState } from './chart-editor-state';
import { attachScriptEngine } from './chart-analysis-page.engine.testing';

// The page's own methods, run against just the state they touch: the component's prototype with
// the editor's, the runs' and the settings' signals — no template, no chart, no engine. runScript
// is a spy: what matters here is what the editor shows and which script runs with which inputs.

const item = (key: string, pineSource = `// ${key}`): ChartScriptItem => ({
  key,
  source: 'mine',
  name: key,
  description: '',
  kind: 'indicator',
  pineSource,
});
const run = (it: ChartScriptItem, values: ScriptInputValues = {}): ChartScriptRun =>
  ({
    item: it,
    result: { title: it.name, kind: 'indicator', inputs: [] },
    values,
    symbol: 'EURUSD',
    resolution: '60',
    requestedBars: 1500,
  }) as unknown as ChartScriptRun;

type Page = ChartAnalysisPageComponent & Record<string, any>;

function page(runs: ChartScriptRun[]): Page {
  const p = Object.create(ChartAnalysisPageComponent.prototype) as Page;
  const scriptRuns = signal(runs);
  // The dock (U13 fu-ui: ChartDockState): the editor starts closed, the tester has no strategy to show.
  const dockState = dockPageState(scriptRuns);
  const pendingScripts = signal(new Map());
  // The Pine Editor's link to the chart (U13 fu-ui: ChartEditorState), as the page derives it.
  const editorState = editorPageState(scriptRuns, pendingScripts, dockState.dock);
  Object.assign(p, {
    // Warm sessions (PC-I1) and realtime truthfulness (PC-I9): no hub connected.
    ...realtimePageState(),
    // The dock, its Pine Logs (PC-I6) closed.
    ...dockState,
    scriptRuns,
    restoringScripts: signal([]),
    runsInFlight: new Map(),
    runningKeys: signal(new Map()),
    runScheduler: { cancel: vi.fn() },
    ...editorState,
    runScript: vi.fn(),
    pendingScripts,
    scriptFailures: signal(new Map()),
    waitingScripts: signal(new Map()),
    scriptUpdates: signal(new Map()),
    chartScripts: {
      itemForSource: (
        source: string,
        kind: 'indicator' | 'strategy',
        name: string,
        key: string,
      ) => ({
        key,
        source: 'mine',
        name,
        description: '',
        kind,
        pineSource: source,
      }),
      savedScripts: () => [],
      savedWriteAllowed: signal(true),
    },
  });
  Object.assign(p, {
    settings: new ScriptSettings(scriptRuns, {
      run: vi.fn(),
      storedInputs: () => of({}),
      saveDefault: () => of(),
      notify: vi.fn(),
    }),
  });
  // The script-run engine (U13 fu-ui: ChartScriptEngine) over this page and the run state above.
  attachScriptEngine(p);
  return p;
}

describe('explicit Pine editor binding', () => {
  it('keeps the revision of chart text A after saving B, including a tester round trip', () => {
    const p = page([]);
    Object.assign(p, {
      readability: true,
      scriptAccess: () => ({ reader: 'one', allowed: true }),
      scriptCatalog: signal(null),
      destroyRef: { destroyed: false, onDestroy: () => () => {} },
    });
    Object.assign(p['chartScripts'], {
      listItems: () => of({ mine: [], strategies: [], examples: [] }),
      savedScripts: () => [{ id: '7', source: 'B', revision: 'r2' }],
    });
    p.onEditorAdd({
      source: 'A',
      name: 'Copy',
      kind: 'indicator',
      editorSavedId: '7',
      editorSavedRevision: 'r1',
    });
    const it = vi.mocked(p.runScript).mock.calls[0][0];
    p.scriptRuns.set([run(it)]);
    p.openScriptSource(it.key);
    p.onEditorSaved('7');
    p.editorOpen.set(false);
    p.openScriptSource(it.key);
    expect(p.editorTarget()).toMatchObject({
      editorSavedId: '7',
      editorSavedRevision: 'r1',
      source: 'A',
    });
  });
  it('carries the saved id through Add to chart and back to the editor after a tab switch', () => {
    const p = page([]);
    Object.assign(p, { readability: true, scriptAccess: () => ({ reader: 'one', allowed: true }) });
    p.onEditorAdd({ source: 'plot(low)', kind: 'indicator', name: 'Saved', editorSavedId: '7' });
    const chartItem = vi.mocked(p.runScript).mock.calls[0][0];
    expect(chartItem.editorSavedId).toBe('7');
    p.scriptRuns.set([run(chartItem)]);
    p.openScriptSource(chartItem.key);
    p.editorOpen.set(false);
    p.openScriptSource(chartItem.key);
    expect(p.editorTarget()?.editorSavedId).toBe('7');
  });

  it('attaches a first save only to the open editor item', () => {
    const a = item('editor:a', 'plot(low)'),
      b = item('editor:b', 'plot(low)');
    const p = page([run(a), run(b)]);
    p.openScriptSource(a.key);
    Object.assign(p, {
      readability: true,
      scriptAccess: () => ({ reader: 'one', allowed: true }),
      scriptCatalog: signal(null),
      destroyRef: { destroyed: false, onDestroy: () => () => {} },
    });
    Object.assign(p['chartScripts'], {
      listItems: () => of({ mine: [], strategies: [], examples: [] }),
    });
    p.onEditorSaved('99');
    expect(p.editorTarget()?.editorSavedId).toBe('99');
    expect(p.scriptRuns()[1].item.editorSavedId).toBeUndefined();
  });
});

describe('Pine Settings chart picks', () => {
  const point = { price: 1.234567, time: 1754678999999 };
  function picking(readability = true, kind: 'price' | 'time' = 'price') {
    const a = item('mine:1');
    const b = item('mine:2');
    const p = page([run(a), run(b)]);
    const req = { inputId: 'at', kind };
    const first = {
      picking: signal(req),
      finishPick: vi.fn(),
      pickLifetime: new AbortController().signal,
    };
    const second = { ...first, finishPick: vi.fn() };
    const dialog = signal(first);
    let resolve!: (value: typeof point | null) => void;
    const result = new Promise<typeof point | null>((done) => (resolve = done));
    const reply = { resolve };
    const host = signal({ pickPoint: vi.fn(() => result), dataKey: signal('EURUSD|60') });
    const scope = signal({ reader: 'A', allowed: true });
    const key = signal('EURUSD|60');
    Object.assign(p, {
      readability,
      host,
      settingsDialog: dialog,
      scriptAccess: scope,
      dataKey: key,
      symbol: signal('EURUSD'),
      resolution: signal('60'),
    });
    p.settings.open(a.key);
    const start = () => p.onScriptPick(req, dialog() as any, p.settings.dialogId());
    return { p, a, b, req, first, second, dialog, reply, host, scope, key, start };
  }

  it.each(['replacement', 'closed', 'reopened', 'other script', 'round trip', 'next request'])(
    'ignores a late click after %s',
    async (change) => {
      const { p, a, b, req, first, second, dialog, reply, start } = picking();
      const pending = start();
      switch (change) {
        case 'replacement':
          dialog.set(second);
          break;
        case 'closed':
          p.settings.close();
          break;
        case 'reopened':
          p.settings.close();
          p.settings.open(a.key);
          break;
        case 'other script':
          p.settings.open(b.key);
          break;
        case 'round trip':
          p.settings.open(b.key);
          p.settings.open(a.key);
          break;
        case 'next request':
          first.picking.set({ ...req });
          break;
      }
      reply.resolve(point);
      await pending;
      expect(first.finishPick).not.toHaveBeenCalled();
      expect(second.finishPick).not.toHaveBeenCalled();
      expect(p.runScript).not.toHaveBeenCalled();
    },
  );

  it('never delivers the first Escape to the next dialog', async () => {
    const { first, second, dialog, reply, start } = picking();
    const pending = start();
    dialog.set(second);
    reply.resolve(null);
    await pending;
    expect(first.finishPick).not.toHaveBeenCalled();
    expect(second.finishPick).not.toHaveBeenCalled();
  });

  it.each(['host', 'chart', 'host candles', 'symbol', 'interval', 'grant', 'reader'])(
    'cancels a pick when its %s changes in the same dialog',
    async (change) => {
      const { p, first, reply, host, key, scope, start } = picking();
      const pending = start();
      if (change === 'chart') key.set('GBPUSD|60');
      if (change === 'host candles') host().dataKey.set('GBPUSD|60');
      if (change === 'symbol') p.symbol.set('GBPUSD');
      if (change === 'interval') p.resolution.set('15');
      if (change === 'host') host.set({ ...host() });
      if (change === 'grant') scope.set({ reader: 'A', allowed: false });
      if (change === 'reader') scope.set({ reader: 'B', allowed: true });
      reply.resolve(point);
      await pending;
      expect(first.finishPick).toHaveBeenCalledExactlyOnceWith(null);
    },
  );

  it.each(['price', 'time'] as const)(
    'keeps the exact %s across a live rerun of this item',
    async (kind) => {
      const { p, a, first, reply, start } = picking(true, kind);
      const pending = start();
      p.scriptRuns.set([run(a)]);
      reply.resolve(point);
      await pending;
      expect(first.finishPick).toHaveBeenCalledExactlyOnceWith(point[kind]);
    },
  );

  it('skips the click while the old candles are still on screen', async () => {
    const { p, host, reply, start, first } = picking();
    p.symbol.set('GBPUSD');
    reply.resolve(point);
    await start();
    expect(host().pickPoint).not.toHaveBeenCalled();
    expect(first.finishPick).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('keeps the original chart handoff with readability off', async () => {
    const { first, second, dialog, reply, host, start } = picking(false);
    const pending = start();
    dialog.set(second);
    reply.resolve(point);
    await pending;
    expect(host().pickPoint).toHaveBeenCalledExactlyOnceWith('price');
    expect(first.finishPick).not.toHaveBeenCalled();
    expect(second.finishPick).toHaveBeenCalledExactlyOnceWith(point.price);
  });
});

/** The editor showing a script, with unsaved edits and text the assistant wrote. */
function editing(p: Page, key: string, open = true): void {
  p.openScriptSource(key);
  p['editorDraft'].set({ key, text: 'edited, not saved' });
  p['assistSource'].set({ text: 'from the assistant', seq: 3 });
  if (!open) p.editorOpen.set(false);
}

describe('Pine editor across people and organisations', () => {
  function setup(guard = true, canRead?: () => boolean, canReadStrategy?: () => boolean) {
    const reader = signal<string | null>('u1@org1');
    const key = 'strategy:7';
    const strategy = () => ({
      ...run({ ...item(key), source: 'strategy' as const, strategyId: 7, pineSource: undefined }),
      reader: reader(),
    });
    const runs = signal([strategy()]);
    const pending = signal(new Map([[key, { item: runs()[0].item, reader: reader() }]]));
    const replies: ((source: string) => void)[] = [];
    const editor = new ChartEditorState({
      reader: guard ? reader : undefined,
      canRead: guard ? canRead : undefined,
      canReadStrategy,
      scriptRuns: runs,
      pendingScripts: pending,
      dock: dockPageState(runs).dock,
      fetchStrategySource: (_id, done) => replies.push(done),
    });
    editor.openScriptSource(key);
    return { reader, editor, replies, key, runs, strategy };
  }

  it('keeps a viewer’s personal draft but blocks strategy reads and discards late strategy replies', () => {
    const allowed = signal(false);
    const { editor, key, replies, runs } = setup(true, () => true, allowed);
    expect.soft(replies).toHaveLength(0);
    expect.soft(editor.editorTarget()).toBeNull();
    const mine = { ...run(item('mine:9')), reader: 'u1@org1' };
    runs.update((rows) => [...rows, mine]);
    editor.openScriptSource(mine.item.key);
    editor.writeDraft('personal edit');
    const first = editor.panels()[0];
    allowed.set(true);
    expect(editor.panels()[0]).toBe(first);
    allowed.set(false);
    expect(editor.draftText()).toBe('personal edit');
    allowed.set(true);
    editor.openScriptSource(key);
    editor.writeDraft('strategy edit');
    allowed.set(false);
    expect.soft(editor.editorTarget()).toBeNull();
    expect.soft(editor.draftText()).toBe('');
    expect.soft(editor.assistSource()).toBeNull();
    allowed.set(true);
    replies.at(-1)!('private');
    expect(editor.strategySources()).toEqual({});
  });

  it.each(['loaded', 'pending', 'late refusal', 'same grant', 'flag off'])(
    'rechecks the same person’s permission before opening or keeping a strategy source (%s)',
    (stage) => {
      const permissions = signal(['strategies.read']);
      const { editor, replies, key, runs } = setup(stage !== 'flag off', () =>
        permissions().includes('strategies.read'),
      );
      const first = editor.panels()[0];
      if (stage !== 'pending') replies[0]('plot(low)');
      editor.writeDraft('private edit');
      permissions.set(
        stage === 'same grant' ? ['strategies.read', 'marketdata.read'] : ['marketdata.read'],
      );
      if (stage === 'same grant' || stage === 'flag off') {
        expect(editor.panels()[0]).toBe(first);
        expect(editor.draftText()).toBe('private edit');
        return;
      }
      expect.soft(editor.panels()).toEqual([]);
      expect.soft(editor.editorTarget()).toBeNull();
      expect.soft(editor.assistSource()).toBeNull();
      expect.soft(editor.strategySources()).toEqual({});
      const row = runs();
      runs.set([]);
      editor.openScriptSource(key);
      editor.onEditorSource('late source change');
      editor.writeDraft('late assistant edit');
      expect.soft(editor.draftText()).toBe('');
      expect.soft(replies).toHaveLength(1);
      permissions.set(['strategies.read']);
      expect.soft(editor.panels()[0]).not.toBe(first);
      runs.set(row);
      editor.openScriptSource(key);
      expect.soft(replies).toHaveLength(2);
      replies[1]?.('plot(high)');
      replies[0](stage === 'late refusal' ? '' : 'plot(low)');
      expect(editor.draftText()).toBe('plot(high)');
    },
  );

  it.each(['loaded', 'late', 'late failure', 'second read failed', 'round trip'])(
    'does not reuse another reader’s strategy source or draft for the same id (%s)',
    (stage) => {
      const { reader, editor, replies, key, runs, strategy } = setup();
      const mounted = editor.panels()[0];
      if (stage === 'loaded') replies[0]('plot(low)');
      editor.writeDraft('private edits');
      reader.set('u1@org2');
      expect(editor.panels()[0]).not.toBe(mounted);
      expect.soft(editor.draftText()).toBe('');
      expect.soft(editor.assistSource()).toBeNull();
      expect.soft(editor.editorTarget()).toBeNull();
      expect.soft(editor.editorKey()).toBeNull();
      if (stage === 'round trip') reader.set('u1@org1');
      runs.set([strategy()]);
      editor.openScriptSource(key);
      expect.soft(editor.editorTarget()?.loading).toBe(true);
      expect.soft(replies).toHaveLength(2);
      const second = stage === 'second read failed' ? '' : 'plot(high)';
      replies[1]?.(second);
      if (stage !== 'loaded') replies[0](stage === 'late failure' ? '' : 'plot(low)');
      expect(editor.draftText()).toBe(second);
      expect(editor.editorTarget()?.source).toBe(second);
    },
  );

  it.each(['pending', 'running', 'signed out'])(
    'never reads a previous reader’s strategy while a row is being detached (%s)',
    (stage) => {
      const { reader, editor, replies, key, runs } = setup();
      if (stage === 'pending') runs.set([]);
      reader.set(stage === 'signed out' ? null : 'u2@org1');
      if (stage === 'signed out') expect(editor.panels()).toEqual([]);
      editor.openScriptSource(key);
      expect(replies).toHaveLength(1);
      expect(editor.editorTarget()).toBeNull();
      expect(editor.editorKey()).toBeNull();
    },
  );

  it.each(['same reader', 'flag off'])('retains the editor and its cached lookup (%s)', (stage) => {
    const { reader, editor, replies, key } = setup(stage !== 'flag off');
    const mounted = editor.panels()[0];
    replies[0]('plot(low)');
    editor.writeDraft('private edits');
    reader.set(stage === 'same reader' ? 'u1@org1' : 'u2@org1');
    expect(editor.panels()[0]).toBe(mounted);
    editor.openScriptSource(key);
    expect(replies).toHaveLength(1);
    expect(editor.editorTarget()?.source).toBe('plot(low)');
    expect(editor.draftText()).toBe('private edits');
    expect(editor.assistSource()?.text).toBe('private edits');
  });
});

describe('chart page — removing a Pine script from the chart clears the editor showing it', () => {
  it('removing the script the editor shows clears and closes the editor', () => {
    const p = page([run(item('mine:20')), run(item('mine:5'))]);
    editing(p, 'mine:20');
    expect(p.editorOpen()).toBe(true);

    p.removeScriptFromChart('mine:20');

    expect(p.scriptRuns().map((r) => r.item.key)).toEqual(['mine:5']);
    expect(p.editorOpen()).toBe(false);
    expect(p.editorKey()).toBeNull();
    expect(p['editorDraft']()).toBeNull();
    expect(p.assistSource()).toBeNull();
    // What the layout saves of the dock reads these: closed, unlinked, no buffer.
    expect(p.editorTarget()).toBeNull();
  });

  it('removing another script leaves the editor exactly as it is', () => {
    const p = page([run(item('mine:20')), run(item('mine:5'))]);
    editing(p, 'mine:20');
    const draft = p['editorDraft']();
    const assist = p.assistSource();

    p.removeScriptFromChart('mine:5');

    expect(p.editorOpen()).toBe(true);
    expect(p.editorKey()).toBe('mine:20');
    expect(p['editorDraft']()).toBe(draft);
    expect(p.assistSource()).toBe(assist);
  });

  it('a closed editor still linked to the removed script reopens blank, on the starter template', () => {
    const p = page([run(item('mine:20')), run(item('mine:5'))]);
    editing(p, 'mine:20', false);

    p.removeScriptFromChart('mine:20');
    expect(p.editorOpen()).toBe(false);
    p.toggleEditor(); // the toolbar's Pine Editor

    expect(p.editorOpen()).toBe(true);
    // Nothing to load into the new panel — not the removed code, not another script on the chart.
    expect(p.editorKey()).toBeNull();
    expect(p.editorTarget()).toBeNull();
    expect(p.assistSource()).toBeNull();
    expect(p['editorDraft']()).toBeNull();

    // Pointed at a script again, the editor shows it as before.
    p.openScriptSource('mine:5');
    expect(p.editorTarget()?.source).toBe('// mine:5');
  });

  it('an editor never linked still opens on the chart’s newest script', () => {
    const p = page([run(item('mine:20')), run(item('mine:5'))]);
    p.toggleEditor();
    expect(p.editorKey()).toBe('mine:5');
  });

  it('closes the removed script’s Settings too', () => {
    const p = page([run(item('mine:20'))]);
    p['settings'].open('mine:20');
    expect(p['settings'].run()).not.toBeNull();
    p.removeScriptFromChart('mine:20');
    expect(p['settings'].run()).toBeNull();
  });

  it('"Update on chart" runs the edit first, keeping the script on the chart until it lands (PC-06)', () => {
    const v2 = item('mine:20');
    const p = page([run(v2, { 'Display::Colour candles': false }), run(item('mine:5'))]);
    editing(p, 'mine:20');

    p.onEditorAdd({ source: '// v2 edited', kind: 'indicator', name: 'v2' });

    expect(p.editorOpen()).toBe(true);
    // Nothing is removed before the edit's run lands; the editor stays on the script it shows.
    expect(p.editorKey()).toBe('mine:20');
    expect(p.scriptRuns().map((r) => r.item.key)).toEqual(['mine:20', 'mine:5']);
    // The edit runs under a key of its own (PC-07), with the inputs, replacing mine:20 once it lands.
    expect(p['runScript']).toHaveBeenCalledWith(
      expect.objectContaining({
        key: expect.stringMatching(/^editor:/),
        pineSource: '// v2 edited',
      }),
      { 'Display::Colour candles': false },
      false,
      undefined,
      undefined,
      { replaces: 'mine:20' },
    );
  });

  it('the assistant’s run (runDraft) is an update too: the editor stays open on the script it shows', () => {
    const p = page([run(item('mine:20'), { 'Signals::Sensitivity': 2 })]);
    editing(p, 'mine:20');
    const done = vi.fn();

    p['runDraftOnChart']('// from the assistant', done);

    expect(p.editorOpen()).toBe(true);
    expect(p.editorKey()).toBe('mine:20');
    expect(p['editorDraft']()).toEqual({ key: 'mine:20', text: '// from the assistant' });
    expect(p['runScript']).toHaveBeenCalledWith(
      expect.objectContaining({ key: expect.stringMatching(/^editor:/) }),
      { 'Signals::Sensitivity': 2 },
      false,
      done,
      undefined,
      { replaces: 'mine:20' },
    );
  });

  it('stays cleared through a reload: the layout saves it, and the reopened editor is blank', () => {
    const before = page([run(item('mine:20')), run(item('mine:5'))]);
    editing(before, 'mine:20');
    before.removeScriptFromChart('mine:20');
    // What the engine stores with the layout, and a reload reads back.
    const saved = JSON.parse(JSON.stringify(dockStateOf(before['dockView']())));
    expect(saved.editorCleared).toBe(true);

    // The reload: the layout's scripts are back on the chart, then its dock is applied.
    const after = page([run(item('mine:5'))]);
    after['applyDock'](restoredDock(saved));
    after.toggleEditor();
    expect(after.editorOpen()).toBe(true);
    expect(after.editorKey()).toBeNull(); // the starter template — not mine:5
    expect(after.editorTarget()).toBeNull();

    // Pointed at a script again, it is linked — and the next save no longer says cleared.
    after.openScriptSource('mine:5');
    expect(after.editorTarget()?.source).toBe('// mine:5');
    expect(dockStateOf(after['dockView']())).not.toHaveProperty('editorCleared');
  });

  it('a layout saved before the flag existed opens the editor on the chart’s newest script, as before', () => {
    const p = page([run(item('mine:20')), run(item('mine:5'))]);
    p['applyDock'](
      restoredDock({ editorOpen: false, testerOpen: true, preference: 'tester', editorKey: null }),
    );
    p.toggleEditor();
    expect(p.editorKey()).toBe('mine:5');
  });

  it('a script added from the cleared editor links it again, so the layout no longer clears it', () => {
    const p = page([run(item('mine:20'))]);
    editing(p, 'mine:20');
    p.removeScriptFromChart('mine:20');
    p.toggleEditor(); // the starter template
    p.onEditorAdd({ source: '// new', kind: 'indicator', name: 'New' });
    // A new script: nothing to replace; the editor links to it when its run lands.
    expect(p['runScript']).toHaveBeenCalledWith(
      expect.objectContaining({ key: expect.stringMatching(/^editor:/), pineSource: '// new' }),
      {},
      false,
      undefined,
      undefined,
      { replaces: null },
    );
    expect(dockStateOf(p['dockView']())).not.toHaveProperty('editorCleared');
  });
});
