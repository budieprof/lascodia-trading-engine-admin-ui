import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { afterNextRender, computed, signal, Injector, runInInjectionContext } from '@angular/core';
import { HubConnectionState } from '@microsoft/signalr';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { NotificationService } from '@core/notifications/notification.service';
import { StrategiesService } from '@core/services/strategies.service';
import { appStorage } from '@core/storage/app-storage';
import { ThemeService } from '@core/theme/theme.service';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ScriptingRealtimeService } from '@core/realtime/scripting-realtime.service';
import { browserSchedulerEnv, ChartScheduler } from './chart-scheduler';
import { TestBed } from '@angular/core/testing';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { map, of, Subject, throwError, type Observable } from 'rxjs';

import { ScriptingApiError, ScriptingService } from '@core/services/scripting.service';
import type { ScriptInputValues } from '@core/api/scripting.types';
import {
  ChartScriptService,
  type ChartScriptItem,
  type SavedChartScript,
} from '../../scripts/chart-script.service';
import type { ChartScriptResult } from '../../scripts/chart-script.model';
import { LiveRerunScheduler } from '../../scripts/live-bar';
import { MAX_BUSY_RETRIES } from '../../scripts/script-run-state';
import { ScriptSettings } from '../../scripts/script-settings';
import { SplitPanelsController, type ComparePanel } from '../../compare/split-panels.controller';
import { EPOCH_GRID } from '../../datafeed/aggregate';
import { RequestSequencer } from '../../datafeed/quality/request-sequencer';
import { ChartSessionStore } from './chart-session-store';
import { ChartAnalysisPageComponent, type ChartScriptRun } from './chart-analysis-page.component';
import { realtimePageState } from './chart-analysis-page.realtime.testing';
import { dockPageState } from './chart-analysis-page.dock.testing';
import { editorPageState } from './chart-analysis-page.editor.testing';
import { seedScriptAttachments, attachScriptEngine } from './chart-analysis-page.engine.testing';
import { ReplayController } from '../../replay/replay-controller';
import { ReplayScriptSessions } from '../../replay/replay-script-sessions';
import { ChartUndoController } from './chart-undo-controller';
import { ChartLinkedCharts } from './chart-linked-charts';
import { FocusSession } from '../../workspace/modes/focus-session';
import { nextScriptAttachment } from '../../scripts/script-attachment';
import { normalizeOutputs } from '@shared/pine-chart/model/normalize';

// The page's runScript and the editor's "Add / Update on chart", run against just the state they
// touch (as the strategy and editor specs do): the component's prototype, its signals, a real
// scheduler, and an engine scripted per script key.

const item = (
  key: string,
  kind: 'indicator' | 'strategy' = 'indicator',
  pineSource = `// ${key}`,
): ChartScriptItem => ({ key, source: 'mine', name: key, description: '', kind, pineSource });

/** Every script here declares one input, `len` (int). */
const LEN = { id: 'len', kind: 'int', title: 'Length', defaultValue: 1 };

const ok = (it: ChartScriptItem, tag = ''): ChartScriptResult =>
  ({
    title: it.name + tag,
    kind: it.kind,
    overlay: true,
    compile: { success: true, diagnostics: [], declaration: null, inputs: [LEN] },
    inputs: [LEN],
    diagnostics: [],
    error: null,
    errorAt: null,
    errorUnit: null,
    errorStack: [],
    strategy: null,
    run: null,
  }) as unknown as ChartScriptResult;

const compileError = (it: ChartScriptItem, line = 3): ChartScriptResult => {
  const diag = {
    code: 'PS1001',
    severity: 'error' as const,
    message: 'Unexpected token',
    line,
    column: 7,
    endLine: line,
    endColumn: 8,
  };
  return {
    ...ok(it),
    compile: { success: false, diagnostics: [diag], declaration: null, inputs: [] },
    diagnostics: [diag],
    error: `Line ${line}: Unexpected token`,
    errorAt: { line, column: 7 },
  } as ChartScriptResult;
};

const runtimeError = (it: ChartScriptItem): ChartScriptResult =>
  ({
    ...ok(it),
    error: 'Stopped by runtime.error() (line 12)',
    errorAt: { line: 12, column: 5 },
    run: {
      bars: [],
      runtimeError: {
        code: 'PS5011',
        message: 'Stopped by runtime.error()',
        line: 12,
        column: 5,
        barIndex: 40,
        unit: null,
        callStack: [],
      },
    },
  }) as unknown as ChartScriptResult;

const busy = (ms = 1_500) =>
  throwError(() => new ScriptingApiError('Script runs are busy.', '-429', null, 200, ms));

const onChart = (it: ChartScriptItem, values: ScriptInputValues = {}): ChartScriptRun => ({
  item: it,
  result: ok(it),
  values,
  symbol: 'EURUSD',
  resolution: '60',
  requestedBars: 1500,
});

/**
 * The page as these specs drive it: its prototype's methods and the state they touch, private ones
 * included (the run machinery is private to the page) — so untyped.
 */
type Page = any;

function page(
  runs: ChartScriptRun[] = [],
  saved: Partial<SavedChartScript>[] = [],
  schedule = false,
) {
  const p = Object.create(ChartAnalysisPageComponent.prototype) as Page;
  /** How the engine answers each script key, in order; the last answer repeats. */
  const answers = new Map<string, (() => Observable<ChartScriptResult>)[]>();
  const runOnChart = vi.fn((it: ChartScriptItem): Observable<ChartScriptResult> => {
    const list = answers.get(it.key);
    const next = list && list.length > 1 ? list.shift()! : list?.[0];
    return next ? next() : of(ok(it, ' v2'));
  });
  const showCompile = vi.fn();
  const { scriptRuns, pendingScripts } = seedScriptAttachments(p, runs);
  // The dock (U13 fu-ui: ChartDockState): the editor open in front, Pine Logs (PC-I6) closed.
  const dockState = dockPageState(scriptRuns, { editorOpen: true, dockPreference: 'editor' });
  // The Pine Editor's link to the chart (U13 fu-ui: ChartEditorState): the run it shows, or a script whose first run
  // failed — as the page derives it.
  const editorState = editorPageState(scriptRuns, pendingScripts, dockState.dock);
  const runningKeys = signal<ReadonlyMap<string, number>>(new Map());
  // Bar Replay, as the page derives its head.
  const replayActive = signal(false);
  const displayBars = signal<{ time: number }[]>([]);
  Object.assign(p, {
    // Warm sessions (PC-I1) and realtime truthfulness (PC-I9): no hub connected.
    ...realtimePageState(),
    ...dockState,
    replayActive,
    displayBars,
    replayClosedHead: computed(() => (replayActive() ? (displayBars().at(-1) ?? null) : null)),
    replayHead: computed(() => (replayActive() ? (displayBars().at(-1)?.time ?? null) : null)),
    scriptRuns,
    readerIdentity: signal('first@org'),

    runsInFlight: new Map(),
    runningKeys,
    scriptRunning: computed(() => runningKeys().size > 0),
    runScheduler: new LiveRerunScheduler(
      schedule ? (key, ticket) => p.rerunQuietly(key, ticket) : vi.fn(),
    ),
    scriptError: signal(null),
    pendingScripts,
    waitingScripts: signal(new Map()),

    chartBasis: signal('standard'),
    symbol: signal('EURUSD'),
    resolution: signal('60'),
    bars: signal([]),
    barsFor: signal(null),
    serverClock: { now: () => Date.now() },
    chartScripts: {
      runOnChart,
      savedWriteAllowed: signal(true),
      latest: vi.fn((id: string) => {
        const key = 'mine:' + id;
        const it =
          scriptRuns().find((r) => r.item.key === key)?.item ?? pendingScripts().get(key)?.item;
        if (!it) throw new Error('Unknown fixture script ' + key);
        return of({ id, name: it.name, kind: it.kind, source: it.pineSource });
      }),
      savedScripts: () => saved,
      itemForSource: (source: string, kind: 'indicator' | 'strategy', name: string, key: string) =>
        ({
          key,
          source: 'mine',
          name,
          description: '',
          kind,
          pineSource: source,
        }) as ChartScriptItem,
    },
    destroyRef: { destroyed: false, onDestroy: () => () => undefined },
    settings: { loadStoredInputs: vi.fn(), run: () => null, close: vi.fn() },
    replacedNotice: signal(null),
    ...editorState,
    scriptEditor: () => ({ showCompile, revealLine: vi.fn() }),
    notify: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
  });
  // The script-run engine (U13 fu-ui: ChartScriptEngine) over this page and the run state above.
  attachScriptEngine(p);
  return { p, runOnChart, answers, showCompile };
}

const keys = (p: Page) => p.scriptRuns().map((r: ChartScriptRun) => r.item.key);

afterEach(() => vi.useRealTimers());

describe('chart page — "Update on chart" runs first, swaps on success (PC-06)', () => {
  it('the edit lands in the edited script’s place; that one leaves; the editor follows', () => {
    const { p } = page([onChart(item('mine:20'), { len: 3 }), onChart(item('mine:5'))]);
    p.editorKey.set('mine:20');

    p.onEditorAdd({ source: '// v2', kind: 'indicator', name: 'v2' });

    const [first, second] = keys(p);
    expect(first).toMatch(/^editor:/);
    expect(second).toBe('mine:5');
    expect(p.scriptRuns()[0].values).toEqual({ len: 3 });
    expect(p.editorKey()).toBe(first);
    expect(p.scriptFailures().size).toBe(0);
  });

  it('a compile error leaves the script on the chart as it was, and the editor shows why', () => {
    const { p, showCompile } = page([onChart(item('mine:20')), onChart(item('mine:5'))]);
    p.editorKey.set('mine:20');
    const before = p.scriptRuns();
    // Whatever key the edit runs under: answer it with a compile error.
    p.chartScripts.runOnChart.mockImplementationOnce((it: ChartScriptItem) => of(compileError(it)));

    p.onEditorAdd({ source: '// broken', kind: 'indicator', name: 'v2' });

    expect(p.scriptRuns()).toBe(before);
    expect(p.editorKey()).toBe('mine:20');
    expect(showCompile).toHaveBeenCalledWith(
      expect.objectContaining({
        diagnostics: [expect.objectContaining({ line: 3, message: 'Unexpected token' })],
      }),
    );
    // The edit's failure is the editor's: no chip error, no chip left behind for it.
    expect(p.scriptFailures().size).toBe(0);
    expect(p.pendingScripts().size).toBe(0);
  });

  it('a runtime error goes to the editor too, at its line', () => {
    const { p, showCompile } = page([onChart(item('mine:20'))]);
    p.editorKey.set('mine:20');
    p.chartScripts.runOnChart.mockImplementationOnce((it: ChartScriptItem) => of(runtimeError(it)));

    p.onEditorAdd({ source: '// throws', kind: 'indicator', name: 'v2' });

    expect(keys(p)).toEqual(['mine:20']);
    const report = showCompile.mock.calls[0][0];
    expect(report.diagnostics.at(-1)).toMatchObject({
      code: 'PS5011',
      severity: 'error',
      line: 12,
      message: expect.stringContaining('Runtime error on bar 40'),
    });
  });

  it('a strategy’s edit replaces it without the "replaced one strategy with another" notice', () => {
    const { p } = page([onChart(item('strategy:9', 'strategy'))]);
    p.editorKey.set('strategy:9');
    p.onEditorAdd({ source: '// edited', kind: 'strategy', name: 'S' });
    expect(keys(p)).toHaveLength(1);
    expect(keys(p)[0]).toMatch(/^editor:/);
    expect(p.replacedNotice()).toBeNull();
  });
});

describe('chart page — every editor script is its own (PC-07)', () => {
  it.each(['viewer', 'session', 'reader', 'unchanged'])(
    'refreshes My scripts on return to the original reader (%s)',
    (stage) => {
      ensureTestBed();
      try {
        const { p } = page();
        p.readability = true;
        const viewer = signal(true);
        p.chartScripts.savedReadAllowed = viewer;
        p.chartScripts.loadSaved = vi.fn(() => of([]));
        p.scriptAccess = p.createScriptAccess();
        TestBed.runInInjectionContext(() => p.watchSavedLibrary());
        TestBed.tick();
        if (stage === 'viewer') viewer.set(false);
        if (stage === 'session' || stage === 'reader') p.readerIdentity.set('');
        TestBed.tick();
        expect(p.chartScripts.loadSaved).not.toHaveBeenCalled();
        viewer.set(true);
        p.readerIdentity.set(stage === 'reader' ? 'second' : 'first@org');
        TestBed.tick();
        TestBed.tick();
        const reload = stage === 'session' || stage === 'viewer';
        expect(p.chartScripts.loadSaved).toHaveBeenCalledTimes(reload ? 1 : 0);
        if (reload) expect(p.chartScripts.loadSaved).toHaveBeenCalledWith(true);
      } finally {
        TestBed.resetTestingModule();
      }
    },
  );
  it('keeps the assistant copy on its own base revision', () => {
    const copy = { ...item('editor:1'), editorSavedId: '9', editorSavedRevision: 'r1' };
    const { p } = page([onChart(copy)]);
    p.readability = true;
    p.editorKey.set(copy.key);
    p.runDraftOnChart('plot(open)', vi.fn());
    expect(p.workspaceScripts()[0]).toMatchObject({
      editorSavedRevision: 'r1',
      pineSource: 'plot(open)',
    });
  });
  it.each([
    'saved',
    'editor',
    'scratch',
    'update',
    'first add',
    'other script',
    'different reader',
  ])('keeps the first saved id through the assistant or a delayed run (%s)', (stage) => {
    const original =
      stage === 'saved'
        ? item('mine:7')
        : { ...item('editor:one'), editorSavedId: stage === 'editor' ? '7' : undefined };
    const other = item('editor:other');
    const isNew = ['scratch', 'first add'].includes(stage);
    const { p, runOnChart } = page(
      isNew ? [] : [{ ...onChart(original), reader: 'first@org' }, onChart(other)],
    );
    p.readability = true;
    p.scriptAccess = () => ({ reader: p.readerIdentity(), allowed: true });
    p.chartScripts.listItems = () => of({ mine: [], strategies: [], examples: [] });
    p.scriptCatalog = signal(null);
    p.editorKey.set(isNew ? null : original.key);
    const trackChartKey = vi.fn();
    p.scriptEditor = () => ({
      trackChartKey,
      chartBinding: () => (stage === 'scratch' ? { editorSavedId: '7' } : undefined),
    });
    if (stage === 'other script' || stage === 'different reader') {
      p.editorKey.set(other.key);
      if (stage === 'different reader') p.readerIdentity.set('new reader');
      p.saveChartCopy(original.key, { id: '7' });
      expect(p.scriptRuns()[0].item.editorSavedId).toBe(stage === 'other script' ? '7' : undefined);
      expect(p.editorTarget().editorSavedId).toBeUndefined();
      return;
    }
    const reply = new Subject<ChartScriptResult>();
    runOnChart.mockReturnValueOnce(reply);
    if (stage === 'update' || stage === 'first add') {
      p.onEditorAdd({ source: 'plot(low)', kind: 'indicator', name: 'Test' });
      if (stage === 'update') p.onEditorSaved('7');
      else {
        const key = trackChartKey.mock.calls[0]?.[0];
        expect(key).toBe(runOnChart.mock.calls[0][0].key);
        p.saveChartCopy(key, { id: '7' });
      }
    } else p.runDraftOnChart('plot(low)', vi.fn());
    const submitted = runOnChart.mock.calls[0][0];
    reply.next(ok(submitted));
    expect(p.editorTarget()).toMatchObject({ editorSavedId: '7', source: 'plot(low)' });
    const w = p.workspaceScripts().find((s: ChartScriptItem) => s.key === submitted.key);
    expect(w.editorSavedId).toBe('7');
    expect(
      p.scriptRuns().find((r: ChartScriptRun) => r.item.key === other.key)?.item.editorSavedId,
    ).toBeUndefined();
  });
  it('keeps the returned id and revision without requesting another catalog after operator loss', () => {
    const it = item('editor:one');
    const { p } = page([onChart(it)], [{ id: '44', source: it.pineSource, revision: 'r2' }]);
    p.readability = true;
    p.scriptAccess = () => ({ allowed: true, reader: 'first@org' });
    p.chartScripts.savedWriteAllowed = signal(false);
    p.chartScripts.listItems = vi.fn(() => of({ mine: [], strategies: [], examples: [] }));
    p.scriptCatalog = signal(null);
    p.editorKey.set(it.key);
    p.onEditorSaved('44');
    expect(p.editorTarget()).toMatchObject({ editorSavedId: '44', editorSavedRevision: 'r2' });
    expect(p.chartScripts.listItems).not.toHaveBeenCalled();
  });

  it('keeps the id assigned by Save while an earlier run is on its way', () => {
    const it = item('editor:one');
    const { p, answers } = page([onChart(it)]);
    p.readability = true;
    p.scriptAccess = () => ({ allowed: true, reader: 'first@org' });
    p.chartScripts.listItems = () => of({ mine: [], strategies: [], examples: [] });
    p.scriptCatalog = signal(null);
    p.editorKey.set(it.key);
    const reply = new Subject<ChartScriptResult>();
    answers.set(it.key, [() => reply]);
    p.runScript(it, {}, true);
    p.onEditorSaved('44');
    expect(p.editorTarget().editorSavedId).toBe('44');
    reply.next(ok(it));
    expect(p.editorTarget().editorSavedId).toBe('44');
  });
  it('an edit of another script no longer replaces the editor script already on the chart', () => {
    // A was added from the editor earlier; now the editor shows saved script B, edited.
    const { p } = page([onChart(item('editor:a')), onChart(item('mine:7'))]);
    p.editorKey.set('mine:7');

    p.onEditorAdd({ source: '// B edited', kind: 'indicator', name: 'B' });

    const k = keys(p);
    expect(k[0]).toBe('editor:a');
    expect(k[1]).toMatch(/^editor:/);
    expect(k[1]).not.toBe('editor:a');
  });

  it('a saved script whose text is exactly what is saved stays itself (Save as default keeps working)', () => {
    const { p } = page([onChart(item('mine:7'))], [{ id: '7', source: '// B saved' }]);
    p.editorKey.set('mine:7');
    p.onEditorAdd({ source: '// B saved', kind: 'indicator', name: 'B' });
    expect(keys(p)).toEqual(['mine:7']);
    expect(p.scriptRuns()[0].item.pineSource).toBe('// B saved');
  });

  it('an editor script updated again keeps its key', () => {
    const { p } = page([onChart(item('editor:a'))]);
    p.editorKey.set('editor:a');
    p.onEditorAdd({ source: '// a v3', kind: 'indicator', name: 'A' });
    expect(keys(p)).toEqual(['editor:a']);
    expect(p.scriptRuns()[0].item.pineSource).toBe('// a v3');
  });
});

describe('chart page — failures are the script’s own (PC-05, PC-13, PC-I7)', () => {
  it('a quiet re-run that fails keeps the plots and marks the chip stale; the next good one clears it', () => {
    const m = item('mine:5');
    const { p, answers } = page([onChart(m)]);
    const before = p.scriptRuns()[0].result;
    answers.set('mine:5', [() => of(runtimeError(m))]);

    p.runScript(m, {}, true, undefined, p.runScheduler.begin('mine:5'));

    expect(p.scriptRuns()[0].result).toBe(before);
    expect(p.scriptFailures().get('mine:5')).toMatchObject({
      kind: 'stale',
      message: 'Stopped by runtime.error()',
      where: { line: 12, column: 5 },
    });

    answers.set('mine:5', [() => of(ok(m, ' v3'))]);
    p.runScript(m, {}, true, undefined, p.runScheduler.begin('mine:5'));
    expect(p.scriptFailures().has('mine:5')).toBe(false);
    expect(p.scriptRuns()[0].result.title).toBe('mine:5 v3');
  });

  it('a script picked from the dialog that fails stays as a chip with its error, until removed', () => {
    const bad = item('mine:9');
    const { p, answers } = page([onChart(item('mine:5'))]);
    answers.set('mine:9', [() => of(compileError(bad, 4))]);

    p.runScript(bad, {});

    expect(keys(p)).toEqual(['mine:5']);
    expect(p.pendingScripts().has('mine:9')).toBe(true);
    expect(p.scriptFailures().get('mine:9')).toMatchObject({
      kind: 'error',
      message: 'Unexpected token',
      where: { line: 4, column: 7 },
    });
    // Its source opens in the editor, though it is not on the chart.
    p.openScriptSource('mine:9');
    expect(p.editorTarget()?.source).toBe('// mine:9');

    p.removeScriptFromChart('mine:9');
    expect(p.pendingScripts().has('mine:9')).toBe(false);
    expect(p.scriptFailures().has('mine:9')).toBe(false);
  });

  it('new inputs that fail mark the chip with the error and keep the last run on the chart', () => {
    const m = item('mine:5');
    const { p, answers } = page([onChart(m)]);
    const before = p.scriptRuns()[0].result;
    answers.set('mine:5', [
      () => throwError(() => new ScriptingApiError('Input out of range', '-11')),
    ]);
    p.runScript(m, { len: 0 }, true);
    expect(p.scriptRuns()[0].result).toBe(before);
    expect(p.scriptFailures().get('mine:5')).toMatchObject({ kind: 'error', where: null });
  });

  it('drops the failure with the numbered row even when the next layout uses the identical item', () => {
    const script = item('mine:42');
    const { p, answers } = page([onChart(script)]);
    const first = p.attachments.find(script.key)!.attachment;
    answers.set(script.key, [() => of(runtimeError(script))]);
    p.runScript(script, {}, true);
    expect(p.scriptFailures().get(script.key)?.message).toBe('Stopped by runtime.error()');

    p.attachments.restore([]);
    seedScriptAttachments(p, [onChart(script)]);
    expect(p.attachments.find(script.key)!.attachment).not.toBe(first);
    expect(p.scriptFailures().has(script.key)).toBe(false);
  });

  it('two scripts fail on their own: one’s error never overwrites the other’s', () => {
    const a = item('mine:1');
    const b = item('mine:2');
    const { p, answers } = page([onChart(a), onChart(b)]);
    answers.set('mine:1', [() => of(compileError(a, 3))]);
    answers.set('mine:2', [() => of(compileError(b, 8))]);
    p.runScript(a, {}, true);
    p.runScript(b, {}, true);
    expect(p.scriptFailures().get('mine:1')?.where?.line).toBe(3);
    expect(p.scriptFailures().get('mine:2')?.where?.line).toBe(8);
  });
});

describe('chart page — a busy engine (contract C5)', () => {
  it('an explicit run waits on its chip and is sent again after the wait asked — no error', () => {
    vi.useFakeTimers();
    const m = item('mine:9');
    const { p, answers, runOnChart } = page();
    answers.set('mine:9', [() => busy(1_500), () => of(ok(m))]);

    p.runScript(m, {});
    expect(p.waitingScripts().has('mine:9')).toBe(true);
    expect(p.scriptRunning()).toBe(true);
    expect(p.scriptFailures().size).toBe(0);

    vi.advanceTimersByTime(1_499);
    expect(runOnChart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(runOnChart).toHaveBeenCalledTimes(2);
    expect(keys(p)).toEqual(['mine:9']);
    expect(p.waitingScripts().size).toBe(0);
    expect(p.scriptFailures().size).toBe(0);
  });

  it('a quiet re-run refused as busy backs off quietly: no chip error, the scheduler waits', () => {
    const m = item('mine:5');
    const { p, answers } = page([onChart(m)]);
    const backoff = vi.spyOn(p.runScheduler, 'backoff');
    answers.set('mine:5', [() => busy(7_000)]);

    p.runScript(m, {}, true, undefined, p.runScheduler.begin('mine:5'));

    expect(backoff).toHaveBeenCalledWith('mine:5', 7_000);
    expect(p.scriptFailures().size).toBe(0);
  });

  it('gives up after the retries and says the engine is busy', () => {
    vi.useFakeTimers();
    const m = item('mine:9');
    const { p, answers, runOnChart } = page();
    answers.set('mine:9', [() => busy(1_000)]);
    p.runScript(m, {});
    vi.advanceTimersByTime(1_000 * MAX_BUSY_RETRIES);
    expect(runOnChart).toHaveBeenCalledTimes(MAX_BUSY_RETRIES + 1);
    expect(p.scriptFailures().get('mine:9')).toMatchObject({
      kind: 'error',
      message: 'Script runs are busy.',
    });
    expect(p.waitingScripts().size).toBe(0);
  });

  it('removing a script while its run waits cancels the retry', () => {
    vi.useFakeTimers();
    const m = item('mine:9');
    const { p, answers, runOnChart } = page();
    answers.set('mine:9', [() => busy(1_000)]);
    p.runScript(m, {});
    p.removeScriptFromChart('mine:9');
    vi.advanceTimersByTime(10_000);
    expect(runOnChart).toHaveBeenCalledTimes(1);
    expect(p.waitingScripts().size).toBe(0);
    expect(p.pendingScripts().size).toBe(0);
  });
});

/** The options a run was asked with (`runOnChart`'s last argument). */
const optsOf = (runOnChart: ReturnType<typeof page>['runOnChart'], call = 0) =>
  (runOnChart.mock.calls[call] as unknown[])[5] as {
    liveBar: unknown;
    chartType: string;
    toMs: number | null;
  };

describe('chart page — runs on the bars the chart draws (PC-09)', () => {
  it.each(['push', 'layout', 'remove', 'reader', 'revoke', 'unreadable', 'editor copy'])(
    'the permission effect refreshes the source before resuming (%s)',
    (stage) => {
      ensureTestBed();
      try {
        const mine =
          stage === 'editor copy' ? { ...item('editor:copy'), editorSavedId: '9' } : item('mine:9');
        const initial = { ...onChart(mine, { len: 7 }), reader: 'first@org' };
        const { p, runOnChart } = page(stage === 'layout' ? [] : [initial]);
        const viewer = signal(stage !== 'layout');
        p.readability = true;
        p.runReader = p.navigationReader = () => p.readerIdentity();
        p.chartScripts.savedReadAllowed = viewer;
        p.chartScripts.strategyReadAllowed = signal(true);
        p.scriptAccess = p.createScriptAccess();
        const read = new Subject<SavedChartScript>();
        p.chartScripts.latest.mockReturnValue(read);
        TestBed.runInInjectionContext(() => p.watchPinePermissions());
        TestBed.tick();
        viewer.set(false);
        if (stage === 'layout') p.restorePine([{ ...mine, values: initial.values }]);
        TestBed.tick();
        if (stage === 'push') p.onChartScriptChanged({ chartScriptId: 9 });
        expect(p.chartScripts.latest).not.toHaveBeenCalled();
        viewer.set(true);
        TestBed.tick();
        TestBed.tick();
        if (stage === 'editor copy') {
          expect(p.chartScripts.latest).not.toHaveBeenCalled();
          expect(runOnChart).toHaveBeenCalledOnce();
          expect(runOnChart.mock.calls[0][0].pineSource).toBe(mine.pineSource);
          return;
        }
        expect(p.chartScripts.latest).toHaveBeenCalledExactlyOnceWith('9');
        expect(runOnChart).not.toHaveBeenCalled();
        if (stage === 'remove') p.removeScriptFromChart(mine.key);
        if (stage === 'reader') p.readerIdentity.set('other');
        if (stage === 'revoke') viewer.set(false);
        if (stage === 'unreadable') read.error(new Error('not shared'));
        else
          read.next({
            id: '9',
            name: 'Updated',
            source: 'plot(open)',
            kind: 'indicator',
            updatedAt: 1,
          });
        TestBed.tick();
        TestBed.tick();
        if (stage === 'push' || stage === 'layout') {
          expect(runOnChart).toHaveBeenCalledOnce();
          expect(p.scriptRuns()).toMatchObject([
            { item: { key: mine.key, pineSource: 'plot(open)' }, values: initial.values },
          ]);
        } else expect(runOnChart).not.toHaveBeenCalled();
        if (stage === 'unreadable')
          expect(p.pinePauseRows().join(' ')).toContain('could not be read');
      } finally {
        TestBed.resetTestingModule();
      }
    },
  );
  it.each([
    'saved',
    'strategy',
    'editor copy',
    'removed',
    'changed reader',
    'candles first',
    'quick grant',
  ])(
    'holds a layout script that starts without its grant and resumes it only once (%s)',
    (stage) => {
      const { p, runOnChart } = page();
      p.readability = true;
      p.runReader = () => p.readerIdentity();
      const candles = signal(stage !== 'candles first');
      p.navigationReader = () => (candles() ? p.readerIdentity() : null);
      const allowed = signal(false);
      const strategy = stage === 'strategy';
      p.chartScripts.savedReadAllowed = strategy ? signal(true) : allowed;
      p.chartScripts.strategyReadAllowed = strategy ? allowed : signal(true);
      p.scriptAccess = p.createScriptAccess();
      const held = strategy
        ? { ...item('strategy:3', 'strategy'), strategyId: 3, source: 'strategy' }
        : stage === 'editor copy'
          ? { ...item('editor:2'), editorSavedId: '9' }
          : item('mine:9');
      const row = { ...held, values: { len: 7 }, display: { visible: false } };
      const other = { ...item('example:1'), source: 'example', values: {} };
      p.restorePine([row, other]);
      if (!candles()) {
        expect(runOnChart).not.toHaveBeenCalled();
        candles.set(true);
        p.resumePine();
      }
      if (stage !== 'quick grant') p.syncPinePermissions();
      expect
        .soft(p.pinePauseRows().join(' '))
        .toContain(strategy ? 'strategies.read' : 'access.viewer');
      expect.soft(p.notify.error).not.toHaveBeenCalled();
      expect.soft(runOnChart.mock.calls.map(([it]) => it.key)).toEqual([other.key]);
      expect
        .soft(p.workspaceScripts().find((w: ChartScriptItem) => w.key === held.key))
        .toMatchObject(row);
      if (stage === 'removed') p.removeScriptFromChart(held.key);
      if (stage === 'changed reader') p.readerIdentity.set('second');
      allowed.set(true);
      p.syncPinePermissions();
      p.syncPinePermissions();
      const resume = stage !== 'changed reader' && stage !== 'removed';
      expect(runOnChart.mock.calls.map(([it]) => it.key)).toEqual(
        resume ? [other.key, held.key] : [other.key],
      );
      if (resume) {
        expect(p.scriptRuns().find((r: ChartScriptRun) => r.item.key === held.key)).toMatchObject({
          item: held,
          values: row.values,
          display: row.display,
        });
        expect(p.pinePauseRows()).toEqual([]);
      }
    },
  );

  it.each(['saved', 'strategy', 'other reader', 'in flight', 'removed', 'flag off'])(
    'pauses only the affected Pine run and drops open Logs on permission loss (%s)',
    (stage) => {
      const strategy = stage === 'strategy';
      const mine = item('mine:42');
      const engine = {
        ...item('strategy:3', 'strategy'),
        strategyId: 3,
        source: 'strategy' as const,
      };
      const target = strategy ? engine : mine;
      const rows = [mine, engine].map((it) => ({
        ...onChart(it, { len: 2 }),
        reader: 'first@org',
      }));
      const { p, runOnChart, answers } = page(rows);
      p.readability = stage !== 'flag off';
      p.runReader = () => p.readerIdentity();
      p.navigationReader = () => p.readerIdentity();
      p.knownRun = () => true;
      const viewer = signal(true),
        allowed = signal(true);
      p.chartScripts.savedReadAllowed = viewer;
      p.chartScripts.strategyReadAllowed = allowed;
      p.scriptAccess = p.createScriptAccess();
      p.dock = { logsRun: () => p.scriptRuns().find((r: ChartScriptRun) => r.item === target) };
      const logs = () => p.currentLogsRun();
      expect(logs().item.pineSource).toBe(target.pineSource);
      const inFlight = new Subject<ChartScriptResult>();
      if (stage === 'in flight') {
        answers.set(target.key, [() => inFlight, () => of(ok(target))]);
        p.runScript(target, { len: 2 }, true);
        expect(inFlight.observed).toBe(true);
        runOnChart.mockClear();
      }
      (strategy ? allowed : viewer).set(false);
      if (stage === 'flag off') {
        expect(logs().item.pineSource).toBe(mine.pineSource);
        return;
      }
      expect.soft(logs()).toBeNull();
      p.syncPinePermissions();
      expect.soft(inFlight.observed).toBe(false);
      const paused = p.pinePauseRows();
      expect.soft(paused).toHaveLength(1);
      expect.soft(paused.join(' ')).toContain(strategy ? 'strategies.read' : 'access.viewer');
      const tick = vi.spyOn(p.runScheduler, 'request');
      p.rerunScripts(() => true);
      expect.soft(tick).not.toHaveBeenCalledWith(target.key);
      expect.soft(tick).toHaveBeenCalledWith(strategy ? mine.key : engine.key);
      p.rerunQuietly(target.key, 1);
      expect.soft(runOnChart).not.toHaveBeenCalled();
      if (stage === 'other reader') p.readerIdentity.set('second');
      if (stage === 'removed') seedScriptAttachments(p, []);
      (strategy ? allowed : viewer).set(true);
      p.syncPinePermissions();
      p.syncPinePermissions();
      const resume = !['other reader', 'removed'].includes(stage);
      expect(runOnChart).toHaveBeenCalledTimes(resume ? 1 : 0);
      if (resume) {
        expect(runOnChart.mock.calls[0][0]).toBe(target);
        expect(p.pinePauseRows()).toEqual([]);
      }
    },
  );

  function refresh(readable = true, schedule = false) {
    const mine = item('mine:9');
    const { p, runOnChart } = page(
      [{ ...onChart(mine), ...(readable ? { reader: 'one' } : {}) }],
      [],
      schedule,
    );
    const requests: Subject<ChartScriptItem>[] = [];
    const reader = signal<string | null>('one');
    const panel = () => ({
      id: 'p',
      symbol: 'GBPUSD',
      resolution: '60',
      bars: [{ time: 1234 }],
      load: { kind: 'ready' },
      scripts: [
        {
          item: mine,
          ...(readable ? { reader: reader(), attachment: nextScriptAttachment() } : {}),
          values: {},
          result: null,
          error: null,
          ranTo: null,
        },
      ],
    });
    const panels = signal([panel()]);
    const linked = new ChartLinkedCharts({
      comparePanels: panels,
      scriptRuns: p.scriptRuns,
      attachments: p.attachments,
      panelHosts: () => [],
      readScope: readable ? () => p.secondaryReader() : undefined,
      replayActive: readable ? p.replayActive : undefined,
      scriptDenial: readable ? (it: ChartScriptItem) => p.scriptDenial(it) : undefined,
      returningSource: readable
        ? (script: ReturnType<typeof panel>['scripts'][number]) => p.returningPaneSource(script)
        : undefined,
      chartScripts: p.chartScripts,
      destroyRef: p.destroyRef,
    } as never);
    Object.assign(p, {
      readability: readable,
      secondaryReader: reader,
      comparePanels: panels,
      linked,
      scriptingApi: {
        getChartScript: () => {
          const request = new Subject<ChartScriptItem>();
          requests.push(request);
          return request;
        },
      },
    });
    const read = () => p.refreshSavedScript(9);
    const send = (i: number, text: string) => {
      requests[i].next({ ...mine, pineSource: text });
      requests[i].complete();
    };
    const permissions = signal<string[]>([Permission.AccessViewer]);
    p.displayAuth = { hasPermission: (key: string) => permissions().includes(key) };
    p.chartScripts.strategyReadAllowed = computed(() =>
      p.displayAuth.hasPermission(Permission.StrategiesRead),
    );
    p.chartScripts.savedReadAllowed = computed(() =>
      p.displayAuth.hasPermission(Permission.AccessViewer),
    );
    p.scriptAccess = p.createScriptAccess();
    return { p, panels, panel, reader, read, send, requests, runOnChart, permissions };
  }

  function recoveringSavedScript(
    where: 'main' | 'layout' | 'linked' | 'both' | 'shared' | 'shared layout',
    schedule = false,
    strategy = false,
  ) {
    ensureTestBed();
    onTestFinished(() => {
      TestBed.resetTestingModule();
    });
    const fixture = refresh(true, schedule);
    const { p, panels, reader, permissions, requests } = fixture;
    p.readerIdentity = p.runReader = p.navigationReader = reader;
    p.scriptCatalog = () => null;
    p.split = { currentReader: reader };
    p.scriptAccess = p.createScriptAccess();
    // Observe the same detail endpoint on both the push and recovery paths.
    p.chartScripts.latest.mockImplementation((id: string) =>
      p.scriptingApi.getChartScript(Number(id)).pipe(
        map((it: ChartScriptItem) => ({
          id,
          name: it.name,
          source: it.pineSource,
          kind: it.kind,
          updatedAt: 1,
        })),
      ),
    );
    const mine = item('mine:9', strategy ? 'strategy' : 'indicator');
    const values = { len: 14 };
    const display = { precision: 3 };
    const hasPanel = where === 'linked' || where === 'both' || where.startsWith('shared');
    if (!hasPanel) panels.set([]);
    else if (where.startsWith('shared')) {
      panels()[0].symbol = 'EURUSD';
      panels()[0].scripts[0].values = { ...values };
      p.replayLimited = () => false;
    } else panels()[0].scripts[0].values = { len: 8 };
    permissions.set([]);
    const layout = where === 'layout' || where === 'shared layout';
    if (layout || where === 'linked') seedScriptAttachments(p, []);
    else seedScriptAttachments(p, [{ ...onChart(mine, values), reader: reader(), display }]);
    if (layout) p.restorePine([{ ...mine, values, display }]);
    TestBed.runInInjectionContext(() => {
      p.watchPinePermissions();
      p.watchPanelScripts();
    });
    TestBed.tick();
    expect(requests).toHaveLength(0);
    permissions.set([Permission.AccessViewer]);
    TestBed.tick();
    expect(requests.length).toBeGreaterThan(0);
    const trigger = (event: string) => {
      if (event === 'push') p.onChartScriptChanged({ chartScriptId: 9 });
      else p.recheckSavedScripts();
      TestBed.tick();
    };
    return { ...fixture, trigger, values, display };
  }

  for (const where of ['main', 'shared', 'Reload'] as const)
    it.each(['failed', 'changed', 'unchanged', ...(where === 'Reload' ? [] : ['before paint'])])(
      `keeps a quiet landing behind the saved read on same-series Return (${where}, %s)`,
      (answer) => {
        const { p, requests, send, trigger, runOnChart, values } = recoveringSavedScript(
          where === 'main' ? 'main' : 'shared',
        );
        send(0, 'first');
        TestBed.tick();
        const key = 'mine:9';
        const number = p.attachments.find(key).attachment;
        const layers = () => p.linked.panelLayerMap().get('p');
        focusWithScripts(p, false);
        trigger('push');
        const reload = where === 'Reload';
        if (reload) {
          p.returnFromFocus();
          TestBed.tick();
          requests[1].error(new Error('First lookup failed'));
          TestBed.tick();
          expect(p.projectPanels()[0].scripts[0].error).toContain('Reload');
        }

        const quiet = new Subject<ChartScriptResult>();
        const original = p.scriptRuns()[0].item;
        runOnChart.mockClear();
        runOnChart.mockReturnValueOnce(quiet);
        p.runScript(original, values, true, undefined, p.runScheduler.begin(key));
        expect(quiet.observed).toBe(true);
        if (reload) p.resumePine();
        else p.returnFromFocus();
        if (answer !== 'before paint') TestBed.tick();
        const index = reload ? 2 : 1;
        expect(requests).toHaveLength(index + 1);
        expect(requests[index].observed).toBe(true);
        expect(quiet.observed).toBe(true);
        quiet.next(ok(original, ' quiet'));
        quiet.complete();
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledTimes(1);
        expect(p.scriptRuns()[0].result.title).toBe('mine:9 quiet');
        expect.soft(p.attachments.find(key)).toMatchObject({
          attachment: number,
          state: 'reading',
          retry: { kind: 'read' },
        });
        expect.soft(p.canRestartScript(p.scriptRuns()[0])).toBe(false);
        if (where !== 'main') expect.soft(layers()).toEqual([]);

        const failed = answer === 'failed';
        const text = answer === 'unchanged' ? 'first' : 'newest';
        if (failed) {
          requests[index].error(new Error('Offline'));
          TestBed.tick();
          expect.soft(p.pinePauseRows().join(' ')).toContain('Reload');
          expect.soft(p.canRestartScript(p.scriptRuns()[0])).toBe(false);
          if (where !== 'main') expect.soft(layers()).toEqual([]);
          const price = vi.spyOn(p.runScheduler, 'request');
          p.rerunScripts(() => true);
          expect.soft(price).not.toHaveBeenCalled();
          expect(requests).toHaveLength(index + 1);
          p.resumePine();
          TestBed.tick();
          expect(requests).toHaveLength(index + 2);
          expect(runOnChart).toHaveBeenCalledTimes(1);
        }
        send(failed ? index + 1 : index, text);
        TestBed.tick();
        expect(requests).toHaveLength(index + (failed ? 2 : 1));
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
          answer === 'unchanged' ? ['first'] : ['first', text],
        );
        expect(p.pinePauseRows()).toEqual([]);
        expect(p.attachments.find(key)).toMatchObject({
          attachment: number,
          state: 'current',
          run: { item: { pineSource: text }, values },
        });
        if (where !== 'main') expect(layers()[0].result).toBe(p.scriptRuns()[0].result);
      },
    );

  for (const when of ['before Return', 'after Return'] as const)
    it.each(['success', 'failure'])(
      `picking a saved script again in the dialog respects its open read (${when}, %s)`,
      (answer) => {
        const { p, requests, send, trigger, runOnChart, values } = recoveringSavedScript('shared');
        send(0, 'first');
        TestBed.tick();
        const key = 'mine:9';
        const number = p.attachments.find(key).attachment;
        focusWithScripts(p, false);
        trigger('push');
        runOnChart.mockClear();
        const pick = () => {
          p.indicatorMenuOpen = signal(true);
          p.scriptCatalog = () => ({
            mine: [item(key, 'indicator', 'catalog')],
            strategies: [],
            examples: [],
          });
          p.onDialogPick({ kind: 'script', id: key });
          expect(p.indicatorMenuOpen()).toBe(false);
        };
        if (when === 'before Return') pick();
        p.returnFromFocus();
        TestBed.tick();
        if (when === 'after Return') pick();
        TestBed.tick();
        expect.soft(runOnChart).not.toHaveBeenCalled();
        expect.soft(p.attachments.find(key).attachment).toBe(number);
        expect.soft(p.linked.panelLayerMap().get('p')).toEqual([]);
        expect(requests).toHaveLength(2);
        if (answer === 'failure') {
          requests[1].error(new Error('Unavailable'));
          TestBed.tick();
          expect.soft(p.pinePauseRows().join(' ')).toContain('Reload');
          p.resumePine();
          TestBed.tick();
          expect(requests).toHaveLength(3);
        }
        send(requests.length - 1, 'newest');
        TestBed.tick();
        expect(requests).toHaveLength(answer === 'failure' ? 3 : 2);
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['newest']);
        expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: 'newest' }, values }]);
        expect(p.pinePauseRows()).toEqual([]);
        expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
      },
    );

  it.each(['main', 'both'] as const)(
    'gives Reload sole ownership of the main calculation when save two is still being read (%s)',
    (where) => {
      const { p, panels, runOnChart, trigger, requests, send, values } =
        recoveringSavedScript(where);
      if (where === 'both') panels.update(([panel]) => [{ ...panel, symbol: 'EURUSD' }]);
      send(0, 'initial');
      TestBed.tick();
      const first = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(first);
      trigger('push');
      send(1, 'save one');
      TestBed.tick();
      expect(first.observed).toBe(true);
      const row = () => p.attachments.find('mine:9');
      const number = row().attachment;
      expect(row().state).toBe('calculating');
      trigger('push');
      expect(requests).toHaveLength(3);
      expect(requests[2].observed).toBe(true);
      const version = p.savedEntries.get(9).version;
      expect(row().requestedVersion).toBe(version);
      first.error(new Error('Calculation failed'));
      TestBed.tick();
      expect(p.scriptFailures().get('mine:9')?.message).toContain('Calculation failed');
      expect(row().state).toBe('failed');
      runOnChart.mockClear();
      const open: Subject<ChartScriptResult>[] = [];
      runOnChart.mockImplementation(() => {
        const response = new Subject<ChartScriptResult>();
        open.push(response);
        return response;
      });
      p.resumePine();
      TestBed.tick();
      expect(requests).toHaveLength(3);
      expect(requests[2].observed).toBe(true);
      expect(runOnChart).not.toHaveBeenCalled();
      expect(row().state).toBe('reading');
      expect(row().requestedVersion).toBeUndefined();
      send(2, 'newest');
      TestBed.tick();
      expect(row().state).toBe('calculating');
      const requested = runOnChart.mock.calls.map((c) => [c[0].pineSource, (c as unknown[])[3]]);
      expect
        .soft(requested.filter(([, v]) => (v as ScriptInputValues)['len'] === 14))
        .toEqual([['newest', values]]);
      expect
        .soft(requested.filter(([, v]) => (v as ScriptInputValues)['len'] === 8))
        .toEqual(where === 'both' ? [['newest', { len: 8 }]] : []);
      expect.soft(open.every((response) => response.observed)).toBe(true);
      expect(open).toHaveLength(where === 'both' ? 2 : 1);
      for (const [i, response] of open.entries()) {
        response.next(ok(runOnChart.mock.calls[i][0]));
        response.complete();
      }
      TestBed.tick();
      expect(requests).toHaveLength(3);
      expect(runOnChart).toHaveBeenCalledTimes(open.length);
      expect(row()).toMatchObject({
        attachment: number,
        state: 'current',
        run: { savedVersion: version },
      });
      expect(row().failure).toBeUndefined();
      expect(row().retry).toBeUndefined();
      expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: 'newest' }, values }]);
      if (where === 'both') {
        const pane = panels()[0].scripts[0];
        expect(pane).toMatchObject({ item: { pineSource: 'newest' }, values: { len: 8 } });
        expect(pane.result).toBeTruthy();
        expect(pane.result).not.toBe(p.scriptRuns()[0].result);
      }
    },
  );

  it.each(['main', 'linked', 'both'] as const)(
    'forgets verified text when its last attachment leaves and reads anew on re-addition (%s)',
    (where) => {
      const { p, reader, requests, send, runOnChart, panels } = recoveringSavedScript(where);
      send(0, 'private version');
      TestBed.tick();
      expect(requests).toHaveLength(1);
      const retained = p.savedEntries.get(9);
      expect(retained.latest.source).toBe('private version');
      if (where !== 'linked') p.removeScriptFromChart('mine:9');
      TestBed.tick();
      if (where === 'both') expect(p.savedEntries.get(9)).toBe(retained);
      if (where !== 'main') p.linked.removePanelScript('p', 'mine:9');
      TestBed.tick();
      expect(p.savedEntries.get(9)).toBeUndefined();
      expect(retained.latest).toBeUndefined();
      expect(panels().flatMap((panel) => panel.scripts)).toEqual([]);
      runOnChart.mockClear();
      const chosen = item('mine:9', 'indicator', 'chosen');
      seedScriptAttachments(p, [{ ...onChart(chosen), reader: reader() }]);
      p.attachments.read(chosen);
      p.syncPinePermissions();
      TestBed.tick();
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
      send(1, 'fresh');
      TestBed.tick();
      expect(runOnChart.mock.calls.map(([script]) => script.pineSource)).toEqual(['fresh']);
    },
  );

  it.each(['main', 'linked', 'both'] as const)(
    'cancels the open detail and ignores delivery after the last row leaves (%s)',
    (where) => {
      const { p, send, requests, runOnChart } = recoveringSavedScript(where);
      expect(requests[0].observed).toBe(true);
      if (where !== 'linked') p.removeScriptFromChart('mine:9');
      TestBed.tick();
      if (where === 'both') expect(requests[0].observed).toBe(true);
      if (where !== 'main') p.linked.removePanelScript('p', 'mine:9');
      TestBed.tick();
      expect(requests[0].observed).toBe(false);
      send(0, 'too late');
      TestBed.tick();
      expect(p.savedEntries.get(9)).toBeUndefined();
      expect(runOnChart).not.toHaveBeenCalled();
      expect(p.attachments.rows()).toEqual([]);
    },
  );

  it.each(['main', 'linked'] as const)(
    'keeps the entry for an open Focus return point until its final user leaves (%s)',
    (where) => {
      const { p, send, panels } = recoveringSavedScript(where);
      send(0, 'held');
      TestBed.tick();
      const entry = p.savedEntries.get(9);
      focusWithScripts(p);
      if (where === 'main') p.removeScriptFromChart('mine:9');
      TestBed.tick();
      expect(panels()).toEqual([]);
      expect(p.attachments.rows()).toEqual([]);
      expect(p.savedEntries.get(9)).toBe(entry);
      expect(entry.latest.source).toBe('held');
      p.returnFromFocus();
      TestBed.tick();
      if (where === 'linked') {
        expect(p.savedEntries.get(9)).toBe(entry);
        p.linked.removePanelScript('p', 'mine:9');
        TestBed.tick();
      }
      expect(p.savedEntries.get(9)).toBeUndefined();
      expect(entry.latest).toBeUndefined();
    },
  );

  it('releases the previous strategy revision when the last Undo notice is dismissed', () => {
    const { p, requests } = recoveringSavedScript('main', false, true);
    requests[0].next(item('mine:9', 'strategy', 'accepted'));
    requests[0].complete();
    TestBed.tick();
    const entry = p.savedEntries.get(9);
    p.runScript(item('mine:10', 'strategy'), {});
    TestBed.tick();
    expect(p.attachments.find('mine:9')).toBeUndefined();
    expect(p.replacedNotice().previous.item.key).toBe('mine:9');
    expect(p.savedEntries.get(9)).toBe(entry);
    expect(entry.latest.source).toBe('accepted');
    p.replacedNotice.set(null);
    TestBed.tick();
    expect(p.savedEntries.get(9)).toBeUndefined();
    expect(entry.latest).toBeUndefined();
  });

  function chartHistory(p: Page) {
    const undo = new ChartUndoController({
      restoreSavedScript: (w) => p.restoreUndoScript(w),
      captureState: () => ({ v: 1, scripts: p.workspaceScripts() }),
      symbol: p.symbol,
      drawings: { undo: vi.fn(), redo: vi.fn(), canUndo: signal(false), canRedo: signal(false) },
      restored: () => true,
      applyingState: () => false,
      labelFor: () => 'chart',
      applyChartSettings: vi.fn(),
      active: signal([]),
      workspaceScripts: () => p.workspaceScripts(),
      removeScriptFromChart: (key) => p.removeScriptFromChart(key),
      attachments: p.attachments,
      readerIdentity: () => p.readerIdentity(),
      runScript: p.runScript.bind(p),
      savedScripts: p.chartScripts.savedScripts,
    });
    p.chartUndo = undo;
    undo.rebase();
    return undo;
  }

  it.each(['Undo', 'Redo', 'pending', 'jump', 'open read', 'baseline'])(
    'retires private chart history across a reader change (%s)',
    async (stage) => {
      const { p, reader, send, trigger, requests, runOnChart } = recoveringSavedScript('main');
      send(0, 'private');
      TestBed.tick();
      const key = 'mine:9';
      const undo = chartHistory(p);
      const entry = p.savedEntries.get(9);
      const before = undo.undoableState();
      if (stage === 'open read') trigger('push');
      if (stage !== 'baseline') {
        p.removeScriptFromChart(key);
        undo.noteUndoable(undo.undoableState());
        if (stage !== 'pending') undo.commitUndoStep();
      }
      if (stage === 'Redo') {
        undo.undo();
        await Promise.resolve();
        TestBed.tick();
        expect(undo.canRedo()).toBe(true);
      }
      expect(undo.retainedScriptKeys()).toEqual(new Set([key]));
      expect(before.scripts).toHaveLength(1);
      const stageRow = vi.spyOn(p.attachments, 'stage');
      const remove = vi.spyOn(p, 'removeScriptFromChart');
      const count = requests.length;
      runOnChart.mockClear();
      reader.set('two');
      // Commands and toolbar projections can beat the reader effect.
      expect.soft(undo.canUndo()).toBe(false);
      expect.soft(undo.canRedo()).toBe(false);
      expect.soft(undo.undoList().rows.map((r) => r.kind)).toEqual(['start']);
      expect.soft(undo.retainedScriptKeys()).toEqual(new Set());
      expect.soft(undo.undoableState().scripts).toEqual([]);
      if (stage === 'jump') undo.jumpTo(0);
      if (stage === 'Redo') undo.redo();
      else undo.undo();
      await Promise.resolve();
      undo.redo();
      await Promise.resolve();
      TestBed.tick();
      expect.soft(stageRow).not.toHaveBeenCalled();
      expect.soft(remove).not.toHaveBeenCalled();
      expect.soft(runOnChart).not.toHaveBeenCalled();
      expect.soft(requests).toHaveLength(count);
      expect(entry.latest).toBeUndefined();
      expect(p.savedEntries.get(9)).toBeUndefined();
      if (stage === 'open read') {
        expect(requests[1].observed).toBe(false);
        send(1, 'late private');
      }
      reader.set('one');
      TestBed.tick();
      undo.undo();
      await Promise.resolve();
      expect(undo.retainedScriptKeys().size).toBe(0);
      expect(stageRow).not.toHaveBeenCalled();
      expect(remove).not.toHaveBeenCalled();
      expect(runOnChart).not.toHaveBeenCalled();
      expect(requests).toHaveLength(count);
      expect(p.savedEntries.get(9)).toBeUndefined();
    },
  );

  it('starts a new reader history without dropping the symbol drawing steps', async () => {
    const { p, reader, send, requests, runOnChart } = recoveringSavedScript('main');
    send(0, 'private');
    TestBed.tick();
    const undo = chartHistory(p);
    undo.undoHistory.record({ kind: 'drawing', symbol: p.symbol() });
    p.removeScriptFromChart('mine:9');
    undo.noteUndoable(undo.undoableState());
    undo.commitUndoStep();
    reader.set('two');
    TestBed.tick();
    undo.noteUndoable(undo.undoableState());
    expect(undo.undoList().rows.map((r) => r.kind)).toEqual(['start', 'drawing']);
    expect(undo.undoHistory.timeline().waiting).toBe(0);
    p.runScript(item('editor:b', 'indicator', 'reader two'), {});
    TestBed.tick();
    undo.noteUndoable(undo.undoableState());
    undo.commitUndoStep();
    expect(undo.undoTitle()).toContain('editor:b');
    expect(undo.retainedScriptKeys()).toEqual(new Set(['editor:b']));
    runOnChart.mockClear();
    undo.undo();
    await Promise.resolve();
    expect(p.workspaceScripts()).toEqual([]);
    expect(undo.undoTitle()).toContain('drawing');
    expect(runOnChart).not.toHaveBeenCalled();
    expect(requests).toHaveLength(1);
  });

  it.each([
    'answer first',
    'Undo first',
    'new save after Undo',
    'new save while removed',
    'same version',
    'another Undo during read',
    'another Undo during calculation',
    'another Undo changes inputs',
    'another Undo changes display',
    'Redo during read',
    'removed again',
    'permission loss',
    'changed reader',
  ] as const)('restores the saved revision retained by chart Undo across removal (%s)', (order) => {
    const { p, send, trigger, requests, runOnChart, reader, values, display, permissions } =
      recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    const key = 'mine:9';
    const original = p.attachments.find(key).attachment;
    const undo = chartHistory(p);
    const another = order.startsWith('another Undo');
    const restoredValues = order === 'another Undo changes inputs' ? { len: 22 } : values;
    const restoredDisplay = order === 'another Undo changes display' ? { precision: 5 } : display;
    if (another) {
      const after = undo.undoableState();
      undo.undoHistory.record({
        kind: 'chart',
        before: {
          ...after,
          settings: { ...after.settings, style: 'bars' },
          scripts: [{ ...after.scripts[0], values: restoredValues, display: restoredDisplay }],
        },
        after,
        label: 'chart style',
      });
    }
    const open = order !== 'same version' && order !== 'new save while removed';
    if (open) trigger('push');
    expect(requests).toHaveLength(open ? 2 : 1);
    const entry = p.savedEntries.get(9);
    p.removeScriptFromChart(key);
    undo.noteUndoable(undo.undoableState());
    undo.commitUndoStep();
    TestBed.tick();
    expect(p.savedEntries.get(9)).toBe(entry);
    if (open) expect(requests[1].observed).toBe(true);
    runOnChart.mockClear();
    if (order === 'answer first') send(1, 'newest');
    const calculation = new Subject<ChartScriptResult>();
    const calculating =
      order === 'another Undo during calculation' || order === 'another Undo changes display';
    if (calculating) runOnChart.mockReturnValueOnce(calculation);
    if (order === 'new save while removed') {
      trigger('push');
      expect(requests).toHaveLength(1);
    }
    undo.undo();
    TestBed.tick();
    expect(p.attachments.find(key).attachment).not.toBe(original);
    if (order !== 'answer first' && order !== 'same version') {
      expect.soft(runOnChart).not.toHaveBeenCalled();
      if (order === 'new save after Undo') trigger('push');
      if (order === 'permission loss') permissions.set([]);
      if (order === 'changed reader') reader.set('other');
      if (order === 'removed again') p.removeScriptFromChart(key);
      if (order === 'Redo during read') undo.redo();
      if (another && !calculating) {
        undo.undo();
        expect.soft(runOnChart).not.toHaveBeenCalled();
      }
      TestBed.tick();
      if (order === 'new save after Undo') {
        expect(requests[1].observed).toBe(false);
        send(1, 'late');
      }
      expect(requests).toHaveLength(order === 'new save after Undo' ? 3 : 2);
      send(requests.length - 1, 'newest');
      TestBed.tick();
      if (calculating) {
        expect(calculation.observed).toBe(true);
        undo.undo();
        expect.soft(calculation.observed).toBe(true);
        calculation.next(ok(item(key, 'indicator', 'newest')));
        calculation.complete();
        TestBed.tick();
      }
    }
    if (
      ['removed again', 'Redo during read', 'permission loss', 'changed reader'].includes(order)
    ) {
      expect(runOnChart).not.toHaveBeenCalled();
      expect(p.scriptRuns()).toEqual([]);
      return;
    }
    const text = order === 'same version' ? 'first' : 'newest';
    expect(requests).toHaveLength(
      order === 'same version' ? 1 : order === 'new save after Undo' ? 3 : 2,
    );
    expect(p.savedEntries.get(9).latest.source).toBe(text);
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([text]);
    expect(runOnChart.mock.calls[0].at(3)).toEqual(restoredValues);
    expect(p.scriptRuns()).toMatchObject([
      {
        item: { pineSource: text },
        reader: reader(),
        values: restoredValues,
        display: restoredDisplay,
      },
    ]);
  });

  for (const direction of ['Undo', 'Redo'] as const)
    it.each(['save', 'reconnect', 'grant', 'failure', 'linked', 'no candles', 'reverse'])(
      `verifies a removed saved script before chart ${direction} calculates it (%s)`,
      async (stage) => {
        const linked = stage === 'linked';
        const { p, send, requests, trigger, permissions, runOnChart, values, display } =
          recoveringSavedScript(linked ? 'shared' : 'main');
        send(0, 'first');
        TestBed.tick();
        const key = 'mine:9';
        const original = p.attachments.find(key).attachment;
        const undo = chartHistory(p);
        const before = undo.undoableState();
        if (direction === 'Undo') {
          p.removeScriptFromChart(key);
          undo.noteUndoable(undo.undoableState());
          undo.commitUndoStep();
        } else {
          undo.undoHistory.record({
            kind: 'chart',
            before: { ...before, scripts: [] },
            after: before,
            label: 'add script',
          });
          undo.undo();
          await Promise.resolve();
        }
        TestBed.tick();
        expect(p.workspaceScripts()).toEqual([]);
        expect(undo.retainedScriptKeys()).toEqual(new Set([key]));
        runOnChart.mockClear();
        if (stage === 'grant') {
          permissions.set([]);
          TestBed.tick();
          permissions.set([Permission.AccessViewer]);
          TestBed.tick();
        } else trigger(stage === 'reconnect' ? 'reconnect' : 'push');
        expect(requests).toHaveLength(linked ? 2 : 1);
        const back = stage === 'no candles' ? unavailableReturn(p) : null;
        if (direction === 'Undo') undo.undo();
        else undo.redo();
        await Promise.resolve();
        TestBed.tick();
        const number = p.attachments.find(key).attachment;
        expect(number).not.toBe(original);
        expect(p.workspaceScripts()).toEqual(before.scripts);
        expect.soft(runOnChart).not.toHaveBeenCalled();
        expect(requests).toHaveLength(2);
        expect(requests[1].observed).toBe(true);
        if (stage === 'reverse') {
          if (direction === 'Undo') undo.redo();
          else undo.undo();
          await Promise.resolve();
          send(1, 'late');
          TestBed.tick();
          expect(p.workspaceScripts()).toEqual([]);
          expect(runOnChart).not.toHaveBeenCalled();
          return;
        }
        if (stage === 'failure') {
          requests[1].error(new Error('Offline'));
          TestBed.tick();
          expect(p.workspaceScripts()).toEqual(before.scripts);
          expect(p.pinePauseRows().join(' ')).toContain('Reload');
          expect(requests).toHaveLength(2);
          p.resumePine();
          TestBed.tick();
          expect(requests).toHaveLength(3);
        }
        const reload = back?.();
        send(requests.length - 1, 'newest');
        TestBed.tick();
        if (reload) {
          expect(runOnChart).not.toHaveBeenCalled();
          expect(p.workspaceScripts()).toEqual(before.scripts);
          reload();
        }
        expect(requests).toHaveLength(stage === 'failure' ? 3 : 2);
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['newest']);
        expect(p.attachments.find(key)).toMatchObject({
          attachment: number,
          state: 'current',
          run: { item: { pineSource: 'newest' }, values, display, symbol: 'EURUSD' },
        });
        expect(p.pinePauseRows()).toEqual([]);
        if (linked)
          expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
      },
    );

  it('restores two saved scripts in one chart step even when the second answers first', () => {
    const { p, send, requests, trigger, runOnChart, values, display } =
      recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    p.runScript(item('mine:12'), { len: 8 });
    TestBed.tick();
    const undo = chartHistory(p);
    const before = undo.undoableState();
    const order = before.scripts.map((w) => w.key);
    expect(order).toEqual(['mine:12', 'mine:9']);
    for (const key of order) p.removeScriptFromChart(key);
    undo.noteUndoable(undo.undoableState());
    undo.commitUndoStep();
    TestBed.tick();
    trigger('reconnect');
    runOnChart.mockClear();
    const get = vi.spyOn(p.scriptingApi, 'getChartScript');
    undo.undo();
    TestBed.tick();
    expect.soft(runOnChart).not.toHaveBeenCalled();
    expect(get.mock.calls.map(([id]) => id)).toEqual([12, 9]);
    const numbers = p.attachments.rows().map((r: { attachment: number }) => r.attachment);
    send(2, 'latest nine');
    TestBed.tick();
    expect(p.workspaceScripts().map((w: { key: string }) => w.key)).toEqual(order);
    expect(p.scriptRuns()).toMatchObject([
      { item: { pineSource: 'latest nine' }, values, display },
    ]);
    requests[1].next(item('mine:12', 'indicator', 'latest twelve'));
    requests[1].complete();
    TestBed.tick();
    expect(requests).toHaveLength(3);
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([
      'latest nine',
      'latest twelve',
    ]);
    expect(p.scriptRuns()).toMatchObject([
      { item: { key: 'mine:12', pineSource: 'latest twelve' }, values: { len: 8 } },
      { item: { key: 'mine:9', pineSource: 'latest nine' }, values, display },
    ]);
    expect(p.attachments.rows().map((r: { attachment: number }) => r.attachment)).toEqual(numbers);
  });

  it.each(['editor', 'strategy'])('restores an %s copy without a saved-script lookup', (kind) => {
    const { p, send, runOnChart, requests, permissions } = recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    p.removeScriptFromChart('mine:9');
    permissions.set([Permission.AccessViewer, Permission.StrategiesRead]);
    TestBed.tick();
    const chosen =
      kind === 'editor'
        ? { ...item('editor:mine:9'), editorSavedId: '9' }
        : { ...item('strategy:3', 'strategy'), source: 'strategy' as const, strategyId: 3 };
    p.runScript(chosen, { len: 23 });
    TestBed.tick();
    const undo = chartHistory(p);
    p.removeScriptFromChart(chosen.key);
    undo.noteUndoable(undo.undoableState());
    undo.commitUndoStep();
    TestBed.tick();
    runOnChart.mockClear();
    undo.undo();
    expect(runOnChart).toHaveBeenCalledTimes(1);
    TestBed.tick();
    expect(p.scriptRuns()).toMatchObject([{ item: { key: chosen.key }, values: { len: 23 } }]);
    expect(requests).toHaveLength(1);
    expect(runOnChart).toHaveBeenCalledTimes(1);
  });

  it.each(['shared', 'both'] as const)(
    'keeps Redo after the verified Undo result lands alongside a %s pane',
    async (where) => {
      const { p, trigger, runOnChart, requests, send, panels } = recoveringSavedScript(where);
      send(0, 'first');
      TestBed.tick();
      const key = 'mine:9';
      const undo = chartHistory(p);
      p.removeScriptFromChart(key);
      undo.noteUndoable(undo.undoableState());
      undo.commitUndoStep();
      TestBed.tick();
      trigger('push');
      runOnChart.mockClear();
      undo.undo();
      await Promise.resolve();
      TestBed.tick();
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
      send(1, 'newest');
      TestBed.tick();
      expect(requests).toHaveLength(2);
      const sources = runOnChart.mock.calls.map((c) => [c[0].pineSource, c.at(1), c.at(3)]);
      const main = ['newest', 'EURUSD', { len: 14 }];
      const other = ['newest', 'GBPUSD', { len: 8 }];
      expect(sources).toHaveLength(where === 'shared' ? 1 : 2);
      expect(sources).toContainEqual(main);
      if (where === 'both') expect(sources).toContainEqual(other);
      expect(panels()[0].scripts[0].item.pineSource).toBe('newest');
      undo.noteUndoable(undo.undoableState());
      undo.commitUndoStep();
      expect(undo.canRedo()).toBe(true);
      undo.redo();
      await Promise.resolve();
      TestBed.tick();
      expect(p.workspaceScripts()).toEqual([]);
      expect(requests).toHaveLength(2);
    },
  );

  function focusWithScripts(
    p: Page,
    switchSeries = true,
    candlesAvailable = true,
    split?: SplitPanelsController,
  ) {
    let capture: () => void;
    let held: ComparePanel[] = [];
    const hold = { holdForFocus: () => vi.fn() };
    Object.assign(p, {
      restored: true,
      pageElement: { nativeElement: document.createElement('div') },
      pageInjector: TestBed.inject(Injector),
      focusSession: new FocusSession(),
      host: () => null,
      panelHosts: () => [],
      loading: () => false,
      drawings: {
        setScope: vi.fn(),
        selectedIds: () => [],
        selectedId: () => null,
        symbolDrawings: () => [],
        selectMany: vi.fn(),
      },
      chartPanels: { open: signal(null) },
      overlaySettings: { previousStrategyFilter: signal(null) },
      eventsState: hold,
      tradeLayers: hold,
      compareState: { ...hold, discardFocus: vi.fn() },
      fundamentalPanes: hold,
      split: split ?? {
        currentReader: p.readerIdentity,
        focusPanels: () => held,
        discardFocus: vi.fn(() => (held = [])),
        holdForFocus: () => {
          const charts = p.comparePanels();
          held = charts;
          return () => {
            held = [];
            p.comparePanels.set(charts);
          };
        },
      },
      captureState: () => ({}),
      activeMode: () => null,
      modeTarget: () => null,
      holdDisplayRanges: vi.fn(),
      holdCurrentRanges: vi.fn(),
      applyChartSettings: vi.fn(),
      applyModeTarget: vi.fn(),
      synthetic: () => null,
      holdSyntheticTicks: () => vi.fn(),
      holdCandleReader: () => () => true,
      session: {
        discardFocus: vi.fn(),
        holdForFocus: (remember: () => void) => {
          capture = remember;
          return () => {
            if (!candlesAvailable) return false;
            p.barsFor.set({ symbol: 'EURUSD', resolution: '60' });
            return true;
          };
        },
      },
      replay: hold,
      relearnSession: vi.fn(),
      candleRefusal: signal(null),
    });
    for (const [name, value] of Object.entries({
      layoutMenuOpen: false,
      splitLayout: '2',
      mainLink: 0,
      chartSync: {},
      watchlistOpen: false,
      focusMode: null,
      dockWidth: 300,
      calendarAll: false,
      calendarMinImpact: 'Low',
      sidePane: 'none',
      active: [],
      symbolMemory: {},
      rememberPerSymbol: false,
      viewSnapshot: null,
      syntheticNote: null,
    }))
      p[name] = signal(value);
    p.barsFor.set({ symbol: 'EURUSD', resolution: '60' });
    p.enterFocus();
    const depart = () => {
      capture();
      p.symbol.set('USDJPY');
      p.barsFor.set({ symbol: 'USDJPY', resolution: '60' });
      TestBed.tick();
    };
    if (switchSeries) depart();
    return depart;
  }

  it.each(['save after refusal', 'reconnect after refusal', 'save before refusal'])(
    'keeps a saved change on a refused pane across Focus (%s)',
    async (stage) => {
      const { p, panels, trigger, requests, send, runOnChart } = recoveringSavedScript('linked');
      send(0, 'first');
      TestBed.tick();
      expect(panels()[0].scripts[0].item.pineSource).toBe('first');
      const getBars = vi.fn(async () => ({
        bars: [{ time: 3600000, open: 1, high: 2, low: 1, close: 2, volume: 3 }],
      }));
      const split = Object.assign(
        new SplitPanelsController({
          readScope: p.secondaryReader,
          retirePanel: (id: string) => p.linked.retirePanel(id),
          calendarOf: () => null,
          isSessionResolution: () => true,
          feed: { getBars, gridOf: () => EPOCH_GRID },
        } as never),
        { panels },
      );
      split.syncScope();
      focusWithScripts(p, false, true, split);
      runOnChart.mockClear();
      if (stage === 'save before refusal') trigger('push');
      split.deny('GBPUSD');
      if (stage !== 'save before refusal') trigger(stage.startsWith('save') ? 'push' : 'reconnect');
      expect(requests).toHaveLength(1);
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
      TestBed.tick();
      expect(panels()[0].load.kind).toBe('error');
      expect(panels()[0].bars).toEqual([]);
      expect(getBars).not.toHaveBeenCalled();
      await split.load('p');
      TestBed.tick();
      expect(getBars).toHaveBeenCalledOnce();
      expect(panels()[0].load.kind).toBe('ready');
      expect.soft(runOnChart).not.toHaveBeenCalled();
      expect(requests).toHaveLength(2);
      send(1, 'newest');
      TestBed.tick();
      expect(requests).toHaveLength(2);
      expect(runOnChart.mock.calls.map((c) => [c[0].pineSource, ...c.slice(1, 4)])).toEqual([
        ['newest', 'GBPUSD', '60', { len: 8 }],
      ]);
      expect(panels()[0].scripts[0].item.pineSource).toBe('newest');
    },
  );

  for (const kind of ['indicator', 'strategy'] as const)
    it.each(['closed', 'before first close', 'failed'])(
      `starts a waiting ${kind} after replay reselects the loading original series at Return (%s)`,
      (stage) => {
        const { p, send, runOnChart, requests } = recoveringSavedScript('main');
        send(0, 'first');
        TestBed.tick();
        p.removeScriptFromChart('mine:9');
        const head = Date.UTC(2026, 8, 1);
        const closed = [{ time: head }];
        const before = stage === 'before first close';
        p.replayingTrade = signal(false);
        p.replayActive.set(true);
        p.displayBars.set(before ? [] : closed);
        const depart = focusWithScripts(p, false);
        TestBed.runInInjectionContext(() => {
          p.watchScriptSeries();
          p.watchReplayRuns();
        });
        TestBed.tick();
        depart();
        const added = item('mine:12', kind, 'chosen');
        const values = { len: 18 };
        if (stage === 'failed') {
          runOnChart.mockReturnValueOnce(of(compileError(added)));
          p.runScript(added, values);
          TestBed.tick();
          expect(p.engine.failedAddition(added.key)).toBe(true);
        }
        runOnChart.mockClear();
        p.symbol.set('EURUSD');
        p.loading = () => true;
        expect(p.barsFor().symbol).toBe('USDJPY');
        if (stage !== 'failed') {
          p.runScript(added, values);
          TestBed.tick();
          expect(p.attachments.find(added.key).close).toBeDefined();
        }
        expect(runOnChart).not.toHaveBeenCalled();
        p.returnFromFocus();
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.workspaceScripts()).toEqual([]);
        TestBed.tick();
        TestBed.tick();
        if (stage === 'failed') {
          expect(p.engine.failedAddition(added.key)).toBe(true);
          expect(runOnChart).not.toHaveBeenCalled();
          return;
        }
        if (before) {
          expect(runOnChart).not.toHaveBeenCalled();
          expect.soft(p.attachments.find(added.key).close).toBeDefined();
          p.displayBars.set(closed);
          TestBed.tick();
          TestBed.tick();
        }
        expect(requests).toHaveLength(1);
        expect(runOnChart.mock.calls.map((c) => [c[0].key, ...c.slice(1, 4)])).toEqual([
          [added.key, 'EURUSD', '60', values],
        ]);
        expect(optsOf(runOnChart)).toMatchObject({ toMs: head + 3_600_000, liveBar: null });
        expect(p.attachments.find(added.key)).toMatchObject({
          state: 'current',
          run: { item: added, values, until: head },
        });
        expect(p.workspaceScripts()).toMatchObject([{ key: added.key, values }]);
      },
    );

  it.each(['matching inputs', 'different inputs'])(
    'retains only the incumbent while the original strategy is being added again at Return (%s)',
    (stage) => {
      const { p, requests, runOnChart, values } = recoveringSavedScript('main', false, true);
      const first = item('mine:9', 'strategy', 'original');
      const second = item('mine:10', 'strategy', 'incumbent');
      requests[0].next(first);
      requests[0].complete();
      TestBed.tick();
      const depart = focusWithScripts(p, false);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      depart();
      p.runScript(second, { len: 37 });
      TestBed.tick();
      const selected = p.workspaceScripts();
      expect(selected).toMatchObject([{ key: second.key, values: { len: 37 } }]);
      const away = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(away);
      const again = stage === 'matching inputs' ? values : { len: 23 };
      p.runScript(first, again);
      TestBed.tick();
      expect(away.observed).toBe(true);
      expect(p.workspaceScripts()).toEqual(selected);
      const original = new Subject<ChartScriptResult>();
      const incumbent = new Subject<ChartScriptResult>();
      runOnChart.mockClear();
      runOnChart.mockImplementation((it: ChartScriptItem) =>
        it.key === first.key ? original : incumbent,
      );
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      expect.soft(p.workspaceScripts()).toEqual(selected);
      TestBed.tick();
      TestBed.tick();
      expect(away.observed).toBe(false);
      expect.soft(p.workspaceScripts()).toEqual(selected);
      expect
        .soft(runOnChart.mock.calls.map(([it]) => it.key).sort())
        .toEqual([first.key, second.key].sort());
      incumbent.next(ok(second, ' back'));
      incumbent.complete();
      TestBed.tick();
      expect(p.workspaceScripts()).toEqual(selected);
      original.next(ok(first, ' accepted'));
      original.complete();
      TestBed.tick();
      expect(keys(p)).toEqual([first.key]);
      expect(p.workspaceScripts()).toMatchObject([{ key: first.key, values: again }]);
    },
  );

  it.each(['matching inputs', 'different inputs', 'completed'])(
    'uses the new indicator display after removal and re-addition on another symbol (%s)',
    (stage) => {
      const { p, send, runOnChart, values } = recoveringSavedScript('main');
      send(0, 'first');
      TestBed.tick();
      const first = p.scriptRuns()[0];
      expect(first.display).toEqual({ precision: 3 });
      const depart = focusWithScripts(p, false);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      depart();
      p.removeScriptFromChart(first.item.key);
      const pending = new Subject<ChartScriptResult>();
      if (stage !== 'completed') runOnChart.mockReturnValueOnce(pending);
      const again = stage === 'different inputs' ? { len: 29 } : values;
      p.runScript(first.item, again);
      TestBed.tick();
      if (stage === 'completed') expect(p.scriptRuns()[0].display).toBeUndefined();
      else expect(p.workspaceScripts()).toEqual([]);
      runOnChart.mockClear();
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
      TestBed.tick();
      expect(pending.observed).toBe(false);
      expect(p.scriptRuns()).toMatchObject([{ item: { key: first.item.key }, values: again }]);
      expect.soft(p.scriptRuns()[0].display).toBeUndefined();
      expect(p.workspaceScripts()[0].display).toBeUndefined();
    },
  );

  it.each(['open', 'new save', 'removed', 'reader', 'layout'])(
    'reconciles a pending saved addition with the live list at Return (%s)',
    async (stage) => {
      const { p, send, requests, runOnChart, reader } = recoveringSavedScript('main');
      send(0, 'first');
      TestBed.tick();
      const depart = focusWithScripts(p, false);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      depart();
      const copy = item('mine:10', 'indicator', 'catalog');
      const foreign = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(foreign);
      p.runScript(copy, { len: 22 });
      TestBed.tick();
      const number = p.attachments.find(copy.key).attachment;
      const push = () => p.onChartScriptChanged({ chartScriptId: 10 });
      push();
      TestBed.tick();
      expect(requests).toHaveLength(2);
      expect(requests[1].observed).toBe(true);
      expect(foreign.observed).toBe(true);
      const saved = p.workspaceScripts();
      expect(saved.map((w: { key: string }) => w.key)).toEqual(['mine:9']);
      runOnChart.mockClear();
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      if (stage === 'removed') p.removeScriptFromChart(copy.key);
      if (stage === 'reader') reader.set('other');
      if (stage === 'layout') replaceFocusedLayout(p);
      if (stage === 'new save') push();
      await Promise.resolve();
      TestBed.tick();
      TestBed.tick();
      expect(foreign.observed).toBe(false);
      foreign.next(ok(copy, 'late foreign result'));
      foreign.complete();
      const answer = (i: number, text: string) => {
        requests[i].next({ ...copy, pineSource: text });
        requests[i].complete();
        TestBed.tick();
      };
      if (stage === 'layout' || stage === 'reader' || stage === 'removed') {
        expect(requests[1].observed).toBe(false);
        answer(1, 'late');
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
          stage === 'layout' ? ['other layout'] : [],
        );
        expect(keys(p)).not.toContain(copy.key);
        return;
      }
      const newest = stage === 'new save' ? 2 : 1;
      if (newest === 2) {
        expect(requests[1].observed).toBe(false);
        answer(1, 'obsolete');
      }
      expect(requests).toHaveLength(newest + 1);
      expect(requests[newest].observed).toBe(true);
      expect.soft(runOnChart).not.toHaveBeenCalled();
      expect.soft(p.workspaceScripts()).toEqual(saved);
      const result = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(result);
      answer(newest, 'newest');
      expect(runOnChart.mock.calls.map((c) => [c[0].pineSource, ...c.slice(1, 4)])).toEqual([
        ['newest', 'EURUSD', '60', { len: 22 }],
      ]);
      expect(p.workspaceScripts()).toEqual(saved);
      result.next(ok({ ...copy, pineSource: 'newest' }));
      result.complete();
      TestBed.tick();
      expect(p.attachments.find(copy.key)).toMatchObject({
        attachment: number,
        state: 'current',
        run: { item: { pineSource: 'newest' }, values: { len: 22 }, symbol: 'EURUSD' },
      });
      expect(p.workspaceScripts()).toContainEqual(
        expect.objectContaining({ key: copy.key, pineSource: 'newest' }),
      );
      expect(requests).toHaveLength(newest + 1);
      expect(runOnChart).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['echo', 'changed twice'])(
    'matches the effective saved revision across two Focus sessions (%s)',
    (stage) => {
      const { p, trigger, send, requests, runOnChart } = recoveringSavedScript('main');
      send(0, 'alpha');
      TestBed.tick();
      const first = p.scriptRuns()[0];
      const depart = focusWithScripts(p, false);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      depart();
      const changed = stage === 'changed twice';
      if (changed) {
        trigger('push');
        send(1, 'beta');
        TestBed.tick();
        expect(p.scriptRuns()[0].item.pineSource).toBe('beta');
      }
      trigger('push');
      send(changed ? 2 : 1, 'alpha');
      TestBed.tick();
      const version = p.savedEntries.get(9).version;
      if (changed) {
        expect(version).not.toBe(first.savedVersion);
        expect(p.scriptRuns()[0].savedVersion).toBe(version);
      }
      p.setScriptDisplay('mine:9', { precision: 5 });
      runOnChart.mockClear();
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
      TestBed.tick();
      const current = p.scriptRuns()[0];
      expect(requests).toHaveLength(changed ? 3 : 2);
      expect(current).toMatchObject({ symbol: 'EURUSD', display: { precision: 5 } });
      if (changed) {
        expect.soft(current.savedVersion).toBe(version);
        expect.soft(current.result).not.toBe(first.result);
        expect(runOnChart.mock.calls.map((c) => [c[0].pineSource, ...c.slice(1, 3)])).toEqual([
          ['alpha', 'EURUSD', '60'],
        ]);
      } else {
        expect(current.result).toBe(first.result);
        expect(runOnChart).not.toHaveBeenCalled();
      }
      p.enterFocus();
      depart();
      runOnChart.mockClear();
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
      TestBed.tick();
      expect(p.scriptRuns()[0].result).toBe(current.result);
      expect(runOnChart).not.toHaveBeenCalled();
      expect(requests).toHaveLength(changed ? 3 : 2);
    },
  );

  it.each(['same tick', 'rewound tick', 'earlier close'])(
    'matches the last closed candle on Focus Return during tick replay (%s)',
    (stage) => {
      const { p, send, requests, runOnChart } = recoveringSavedScript('main');
      const head = Date.UTC(2026, 8, 1);
      const cut = signal({ basis: 'tick', until: head + 3_609_000 });
      p.informationCut = cut;
      p.replayActive.set(true);
      p.displayBars.set([{ time: head }]);
      p.barsFor.set({ symbol: 'EURUSD', resolution: '60' });
      send(0, 'first');
      TestBed.tick();
      const first = p.scriptRuns()[0];
      expect(first.until).toBe(head);
      const depart = focusWithScripts(p, false);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      // Pine receives closed candles only, even when the chart shows ticks.
      if (stage === 'rewound tick') cut.set({ basis: 'tick', until: head + 3_601_000 });
      const earlier = stage === 'earlier close';
      const closed = earlier ? head - 3_600_000 : head;
      if (earlier) {
        cut.set({ basis: 'tick', until: head + 1_000 });
        p.displayBars.set([{ time: closed }]);
      }
      const expected = cut();
      depart();
      runOnChart.mockClear();
      const pending = new Subject<ChartScriptResult>();
      if (earlier) runOnChart.mockReturnValueOnce(pending);
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      if (earlier) expect(p.scriptRuns()).toEqual([]);
      TestBed.tick();
      TestBed.tick();
      expect(requests).toHaveLength(1);
      expect(cut()).toEqual(expected);
      expect(p.replayHead()).toBe(closed);
      if (!earlier) {
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.scriptRuns()[0].result).toBe(first.result);
      } else {
        expect(p.scriptRuns()).toEqual([]);
        expect(runOnChart).toHaveBeenCalledTimes(1);
        // A run stores the open of its last closed H1 bar. The request ends at its close.
        expect(optsOf(runOnChart)).toMatchObject({ toMs: closed + 3_600_000, liveBar: null });
        pending.next(ok(first.item, ' earlier'));
        pending.complete();
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledTimes(1);
        expect(p.scriptRuns()[0].result).not.toBe(first.result);
        expect(p.scriptRuns()[0].until).toBe(closed);
      }
    },
  );

  it('reuses the shorter result at Return and extends the restored history once', () => {
    vi.useFakeTimers();
    const { p, send, requests, runOnChart } = recoveringSavedScript('main');
    const bars = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ time: Date.UTC(2026, 8, 1, i - count) }));
    p.replayingTrade = signal(false);
    p.barsFor.set({ symbol: 'EURUSD', resolution: '60' });
    p.bars.set(bars(1500));
    send(0, 'first');
    TestBed.tick();
    const first = p.scriptRuns()[0];
    expect(first.requestedBars).toBe(1500);
    TestBed.runInInjectionContext(() => {
      p.watchScriptHistory();
      p.watchScriptSeries();
    });
    TestBed.tick();
    p.bars.set(bars(2100));
    TestBed.tick();
    focusWithScripts(p);
    runOnChart.mockClear();
    p.returnFromFocus();
    expect(runOnChart).not.toHaveBeenCalled();
    TestBed.tick();
    TestBed.tick();
    expect(p.scriptRuns()[0].result).toBe(first.result);
    expect(runOnChart).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    TestBed.tick();
    expect(runOnChart).toHaveBeenCalledTimes(1);
    expect(p.scriptRuns()[0]).toMatchObject({ symbol: 'EURUSD', requestedBars: 2100 });
    vi.advanceTimersByTime(1200);
    TestBed.tick();
    expect(runOnChart).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(1);
  });

  for (const focus of [false, true])
    it.each(['unchanged', 'save', 'reconnect'])(
      `remembers a possible save for replacement Undo without a detail (Focus=${focus}, %s)`,
      (stage) => {
        const { p, send, requests, runOnChart, candles, values, display } = candleGap();
        send(0, 'first');
        TestBed.tick();
        p.removeScriptFromChart('mine:9');
        const old = item('mine:11', 'strategy', 'accepted');
        p.runScript(old, values);
        p.setScriptDisplay(old.key, display);
        TestBed.tick();
        expect(p.savedEntries.get(11)).toBeUndefined();
        if (focus) {
          const depart = focusWithScripts(p, false);
          TestBed.runInInjectionContext(() => p.watchScriptSeries());
          TestBed.tick();
          depart();
        }
        p.runScript(item('editor:other', 'strategy', 'replacement'), {});
        TestBed.tick();
        expect(p.replacedNotice().previous.item.key).toBe(old.key);
        candles.set(false);
        if (stage === 'save') p.onChartScriptChanged({ chartScriptId: 11 });
        if (stage === 'reconnect') p.recheckSavedScripts();
        TestBed.tick();
        candles.set(true);
        if (focus) p.returnFromFocus();
        TestBed.tick();
        TestBed.tick();
        expect(requests).toHaveLength(1);
        runOnChart.mockClear();
        p.undoReplace();
        TestBed.tick();
        const changed = stage !== 'unchanged';
        if (changed) {
          expect(runOnChart).not.toHaveBeenCalled();
          expect(requests).toHaveLength(2);
          requests[1].next({ ...old, pineSource: 'newest' });
          requests[1].complete();
          TestBed.tick();
        }
        expect(requests).toHaveLength(changed ? 2 : 1);
        expect(runOnChart.mock.calls.map((c) => [c[0].pineSource, ...c.slice(1, 4)])).toEqual([
          [changed ? 'newest' : 'accepted', 'EURUSD', '60', values],
        ]);
        expect(p.scriptRuns()).toMatchObject([{ item: { key: old.key }, values, display }]);
      },
    );

  it.each(['echo', 'changed twice', 'superseded echo'])(
    'matches an initially unread saved result across Focus notifications (%s)',
    (stage) => {
      const { p, send, requests, runOnChart } = recoveringSavedScript('main');
      send(0, 'setup');
      TestBed.tick();
      p.removeScriptFromChart('mine:9');
      const old = item('mine:10', 'indicator', 'alpha');
      p.runScript(old, { len: 19 });
      TestBed.tick();
      const first = p.scriptRuns()[0];
      expect(first.savedVersion).toBeUndefined();
      const depart = focusWithScripts(p, false);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      depart();
      const push = () => p.onChartScriptChanged({ chartScriptId: 10 });
      const answer = (text: string) => {
        requests.at(-1)!.next({ ...old, pineSource: text });
        requests.at(-1)!.complete();
        TestBed.tick();
      };
      push();
      if (stage === 'changed twice') {
        answer('beta');
        expect(p.scriptRuns()[0].item.pineSource).toBe('beta');
        push();
      } else if (stage === 'superseded echo') {
        push();
        expect(requests[1].observed).toBe(false);
      }
      answer('alpha');
      runOnChart.mockClear();
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
      TestBed.tick();
      expect(requests).toHaveLength(stage === 'echo' ? 2 : 3);
      if (stage === 'changed twice') {
        expect(runOnChart.mock.calls.map((c) => [c[0].pineSource, ...c.slice(1, 4)])).toEqual([
          ['alpha', 'EURUSD', '60', { len: 19 }],
        ]);
        expect(p.scriptRuns()[0].result).not.toBe(first.result);
      } else {
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.scriptRuns()[0].result).toBe(first.result);
      }
    },
  );

  it('waits for a save before committing a pending re-addition matching a cached result', () => {
    const { p, send, requests, trigger, runOnChart, values } = recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    const first = p.scriptRuns()[0];
    const depart = focusWithScripts(p, false);
    TestBed.runInInjectionContext(() => p.watchScriptSeries());
    TestBed.tick();
    depart();
    p.removeScriptFromChart(first.item.key);
    const pending = new Subject<ChartScriptResult>();
    runOnChart.mockReturnValueOnce(pending);
    p.runScript(first.item, values);
    TestBed.tick();
    trigger('push');
    runOnChart.mockClear();
    p.returnFromFocus();
    expect(p.workspaceScripts()).toEqual([]);
    TestBed.tick();
    TestBed.tick();
    expect(pending.observed).toBe(false);
    expect(runOnChart).not.toHaveBeenCalled();
    expect(p.workspaceScripts()).toEqual([]);
    expect(requests).toHaveLength(2);
    send(1, 'second');
    TestBed.tick();
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['second']);
    expect(p.workspaceScripts()).toMatchObject([
      { key: first.item.key, pineSource: 'second', values },
    ]);
  });

  it('does not reuse a live result for replay before the first candle closes at Return', () => {
    const { p, send, runOnChart } = recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    const depart = focusWithScripts(p, false);
    TestBed.runInInjectionContext(() => p.watchScriptSeries());
    TestBed.tick();
    p.replayActive.set(true);
    p.displayBars.set([]);
    depart();
    runOnChart.mockClear();
    p.returnFromFocus();
    expect(p.scriptRuns()).toEqual([]);
    TestBed.tick();
    TestBed.tick();
    expect(p.scriptRuns()).toEqual([]);
    expect(runOnChart).not.toHaveBeenCalled();
    expect(p.workspaceScripts()).toMatchObject([{ key: 'mine:9' }]);
  });

  for (const where of ['main', 'shared', 'both', 'linked'] as const)
    it.each(['reading', 'running', 'landed', 'failed'])(
      `restores the latest saved script on Return from Focus (${where}, %s)`,
      (stage) => {
        const { p, runOnChart, requests, send, trigger, panels, values, display } =
          recoveringSavedScript(where);
        send(0, 'first');
        TestBed.tick();
        if (where === 'both') expect(requests).toHaveLength(1);
        const before = requests.length;
        focusWithScripts(p);
        runOnChart.mockClear();
        const result = new Subject<ChartScriptResult>();
        if (where !== 'linked' && (stage === 'running' || stage === 'failed'))
          runOnChart.mockReturnValueOnce(result);
        trigger('push');
        if (where !== 'linked' && stage !== 'reading') {
          send(before, 'second');
          if (stage === 'failed') result.error(new Error('Disconnected'));
          TestBed.tick();
        }
        runOnChart.mockClear();
        p.returnFromFocus();
        expect(runOnChart).not.toHaveBeenCalled();
        TestBed.tick();
        if (where === 'linked' || stage === 'reading') {
          expect(requests).toHaveLength(before + 1);
          send(before, 'second');
          TestBed.tick();
        }
        expect(requests).toHaveLength(before + 1);
        const expected = where === 'linked' ? [] : [['second', 'EURUSD', values]];
        if (where === 'both' || where === 'linked') expected.push(['second', 'GBPUSD', { len: 8 }]);
        expect(
          runOnChart.mock.calls.map((call) => [
            call[0].pineSource,
            (call as unknown[])[1],
            (call as unknown[])[3],
          ]),
        ).toEqual(expected);
        expect(p.pinePauseRows()).toEqual([]);
        if (where !== 'linked')
          expect(p.scriptRuns()[0]).toMatchObject({
            item: { pineSource: 'second' },
            values,
            display,
          });
        if (where !== 'main') expect(panels()[0].scripts[0].item.pineSource).toBe('second');
      },
    );

  it.each([
    'remove',
    'editor',
    'same series',
    'lost grant',
    'later push',
    'read failure',
    'reader change',
  ])('checks the held attachment and grant on Return (%s)', (stage) => {
    const { p, send, panels, reader, permissions, requests, trigger, runOnChart } =
      recoveringSavedScript(stage === 'same series' ? 'shared' : 'main');
    send(0, 'first');
    TestBed.tick();
    focusWithScripts(p, stage !== 'same series');
    trigger('push');
    send(1, 'second');
    TestBed.tick();
    if (stage === 'remove') p.removeScriptFromChart('mine:9');
    if (stage === 'editor') {
      p.editorKey.set('mine:9');
      p.onEditorAdd({ source: 'plot(close)', kind: 'indicator', name: 'edit' });
    }
    if (stage === 'lost grant') permissions.set([]);
    if (stage === 'reader change') reader.set('two');
    if (stage === 'later push' || stage === 'read failure') trigger('push');
    TestBed.tick();
    runOnChart.mockClear();
    p.returnFromFocus();
    TestBed.tick();
    if (stage === 'later push' || stage === 'read failure') {
      expect(runOnChart).not.toHaveBeenCalled();
      expect(requests).toHaveLength(3);
      if (stage === 'later push') {
        send(2, 'third');
        TestBed.tick();
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['third']);
      } else {
        requests[2].error(new Error('Offline'));
        TestBed.tick();
        expect(p.pinePauseRows().join(' ')).toContain('Reload');
      }
      return;
    }
    expect(runOnChart).not.toHaveBeenCalled();
    if (stage === 'remove' || stage === 'editor') expect(keys(p)).not.toContain('mine:9');
    if (stage === 'same series') {
      expect(panels()[0].scripts[0].item.pineSource).toBe('second');
      expect(p.linked.panelLayerMap().get('p')).toHaveLength(1);
    }
    if (stage === 'lost grant') {
      permissions.set([Permission.AccessViewer]);
      TestBed.tick();
      expect(requests).toHaveLength(3);
      send(2, 'third');
      TestBed.tick();
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['third']);
    }
  });

  for (const where of ['main', 'shared', 'both', 'linked'] as const)
    it.each([
      'push',
      'reconnect',
      'burst',
      'in flight',
      'no prior save',
      'reader',
      'denied',
      'removed',
    ])(`takes the newest notification between Return and first render (${where}, %s)`, (stage) => {
      const { p, requests, runOnChart, trigger, reader, permissions, send, panels } =
        recoveringSavedScript(where);
      send(0, 'first');
      TestBed.tick();
      if (where === 'both') expect(requests).toHaveLength(1);
      focusWithScripts(p);
      const start = requests.length;
      if (stage !== 'no prior save') {
        trigger('push');
        if (where !== 'linked' && stage !== 'in flight') {
          send(start, 'second');
          TestBed.tick();
        }
      }
      const prior = requests.length;
      runOnChart.mockClear();
      p.returnFromFocus();
      if (stage === 'reconnect') p.recheckSavedScripts();
      else p.onChartScriptChanged({ chartScriptId: 9 });
      if (stage === 'burst') p.onChartScriptChanged({ chartScriptId: 9 });
      if (stage === 'reader') reader.set('other');
      if (stage === 'denied') permissions.set([]);
      if (stage === 'removed') {
        p.removeScriptFromChart('mine:9');
        if (where !== 'main') p.linked.removePanelScript('p', 'mine:9');
      }
      if (stage === 'in flight' && where !== 'linked') send(start, 'late second');
      expect.soft(requests).toHaveLength(prior);
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
      expect(runOnChart).not.toHaveBeenCalled();
      if (stage === 'reader' || stage === 'removed' || stage === 'denied') {
        expect(requests).toHaveLength(prior);
        if (stage !== 'denied') return;
        permissions.set([Permission.AccessViewer]);
        TestBed.tick();
      }
      expect(requests).toHaveLength(prior + 1);
      send(prior, 'third');
      TestBed.tick();
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
        where === 'both' ? ['third', 'third'] : ['third'],
      );
      expect(p.pinePauseRows()).toEqual([]);
      if (where !== 'linked') expect(p.scriptRuns()[0].item.pineSource).toBe('third');
      if (where !== 'main') expect(panels()[0].scripts[0].item.pineSource).toBe('third');
    });

  it.each([
    'pending',
    'answered',
    'push',
    'reconnect',
    'while undoing',
    'remove',
    'different reader',
    'regrant',
    'outage',
    'interrupted',
    'replaced twice',
  ])('keeps one current saved lookup for the strategy restored by Undo (%s)', (stage) => {
    const {
      p,
      requests,
      reader,
      permissions,
      runOnChart,
      trigger,
      values,
      display,
      candles,
      suspend,
      resume,
    } = candleGap('main', true);
    const key = 'mine:9';
    const answer = (index: number, text: string) => {
      requests[index].next(item(key, 'strategy', text));
      requests[index].complete();
      TestBed.tick();
    };
    answer(0, 'first');
    const properties = { initialCapital: 9000, pyramiding: 3 };
    restartSettings(p).applyProperties(key, properties);
    trigger('push');
    expect(requests).toHaveLength(2);
    p.runScript(item('mine:10', 'strategy'), {});
    TestBed.tick();
    runOnChart.mockClear();
    if (stage === 'answered') answer(1, 'second');
    if (stage === 'push' || stage === 'reconnect') {
      trigger(stage);
      answer(1, 'late second');
    }
    if (stage === 'different reader') reader.set('other');
    if (stage === 'regrant') {
      permissions.set([]);
      TestBed.tick();
    }
    if (stage === 'outage') candles.set(false);
    p.undoReplace();
    TestBed.tick();
    if (stage === 'answered') {
      expect(requests).toHaveLength(2);
    } else {
      expect(runOnChart).not.toHaveBeenCalled();
      if (stage === 'different reader') {
        answer(1, 'late second');
        expect(runOnChart).not.toHaveBeenCalled();
        expect(requests).toHaveLength(2);
        return;
      }
      if (stage === 'remove' || stage === 'replaced twice') {
        p.removeScriptFromChart(key);
        if (stage === 'replaced twice') p.runScript(item(key, 'strategy', 'another'), { len: 20 });
        TestBed.tick();
        for (let n = 1; n < requests.length; n++) answer(n, 'late second');
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
          stage === 'remove' ? [] : ['another'],
        );
        return;
      }
      if (stage === 'while undoing') trigger('push');
      if (stage === 'interrupted') suspend();
      if (stage === 'outage' || stage === 'regrant' || stage === 'interrupted') {
        expect(requests).toHaveLength(2);
        answer(1, 'late second');
        expect(runOnChart).not.toHaveBeenCalled();
        if (stage === 'regrant') {
          permissions.set([Permission.AccessViewer]);
          TestBed.tick();
        } else resume();
      }
      const index = stage === 'reconnect' ? 3 : stage === 'pending' ? 1 : 2;
      expect(requests).toHaveLength(index + 1);
      if (stage === 'while undoing') answer(1, 'late second');
      expect(runOnChart).not.toHaveBeenCalled();
      answer(index, stage === 'pending' ? 'second' : 'third');
    }
    expect(runOnChart).toHaveBeenCalledTimes(1);
    expect(p.scriptRuns()).toMatchObject([
      {
        item: {
          key,
          pineSource: ['pending', 'answered'].includes(stage) ? 'second' : 'third',
          strategyProperties: properties,
        },
        values,
        display,
      },
    ]);
    expect(p.pinePauseRows()).toEqual([]);
  });

  it.each([
    'before render',
    'during read',
    'during calculation',
    'failed calculation',
    'main inputs',
    'third save',
    'replace',
    'remove',
    'reader',
    'permission',
    'outage',
  ])('uses the verified Focus revision if a matching pane changes inputs (%s)', (stage) => {
    const { p, send, reader, permissions, panels, requests, trigger, runOnChart, suspend, resume } =
      candleGap('shared');
    send(0, 'first');
    TestBed.tick();
    focusWithScripts(p);
    trigger('push');
    const reading = stage === 'during read' || stage === 'third save' || stage === 'outage';
    if (!reading) {
      send(1, 'second');
      TestBed.tick();
    }
    runOnChart.mockClear();
    const main = new Subject<ChartScriptResult>();
    runOnChart.mockReturnValueOnce(main);
    const independent = () => {
      panels.update(([panel]) => [
        { ...panel, scripts: [{ ...panel.scripts[0], values: { len: 24 } }] },
      ]);
    };
    p.returnFromFocus();
    if (stage === 'before render') independent();
    TestBed.tick();
    if (stage === 'failed calculation') {
      main.error(new Error('Failed'));
      TestBed.tick();
    }
    if (stage === 'remove') p.linked.removePanelScript('p', 'mine:9');
    if (stage === 'reader') reader.set('other');
    if (stage === 'permission') permissions.set([]);
    if (stage === 'third save') trigger('push');
    if (stage === 'outage') {
      suspend();
      send(1, 'late');
      expect(runOnChart).not.toHaveBeenCalled();
      resume();
    }
    if (stage === 'replace') {
      panels.update(([panel]) => [
        {
          ...panel,
          scripts: [
            {
              ...panel.scripts[0],
              item: item('mine:9', 'indicator', 'replacement'),
              attachment: nextScriptAttachment(),
              result: null,
              ranTo: null,
              values: { len: 24 },
            },
          ],
        },
      ]);
    } else if (stage === 'main inputs') restartSettings(p).apply('mine:9', { len: 24 });
    else if (stage !== 'remove' && stage !== 'before render') independent();
    TestBed.tick();
    if (stage === 'reader' || stage === 'permission' || stage === 'remove') {
      expect(runOnChart).toHaveBeenCalledOnce();
      if (stage !== 'remove') expect(p.linked.panelLayerMap().get('p')).toEqual([]);
      return;
    }
    const newer = stage === 'third save' || stage === 'outage';
    const expected = newer ? 'third' : 'second';
    if (reading) {
      expect(runOnChart).not.toHaveBeenCalled();
      send(newer ? 2 : 1, expected);
      TestBed.tick();
    }
    expect.soft(requests).toHaveLength(newer ? 3 : 2);
    if (stage === 'main inputs') {
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([
        'second',
        'second',
        'second',
      ]);
      expect(p.scriptRuns()[0].values).toEqual({ len: 24 });
      expect(panels()[0].scripts[0].values).toEqual({ len: 14 });
      return;
    }
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([
      expected,
      stage === 'replace' ? 'replacement' : expected,
    ]);
    expect((runOnChart.mock.calls[1] as unknown[])[3]).toEqual({ len: 24 });
    expect(panels()[0].scripts[0].item.pineSource).toBe(
      stage === 'replace' ? 'replacement' : expected,
    );
    if (stage !== 'failed calculation') {
      main.next(ok(item('mine:9', 'indicator', expected)));
      main.complete();
      TestBed.tick();
      expect(runOnChart).toHaveBeenCalledTimes(2);
      expect(p.scriptRuns()[0].values).toEqual({ len: 14 });
    }
  });

  it.each(['before render', 'waiting', 'calculation', 'newer save'])(
    'does not hand a Focus read to a new attachment reusing the panel item (%s)',
    (stage) => {
      const { p, send, trigger, panels, runOnChart, requests } = recoveringSavedScript('shared');
      send(0, 'first');
      TestBed.tick();
      focusWithScripts(p);
      trigger('push');
      if (stage === 'calculation') {
        send(1, 'second');
        TestBed.tick();
      }
      runOnChart.mockClear();
      const main = new Subject<ChartScriptResult>();
      p.returnFromFocus();
      if (stage === 'calculation') runOnChart.mockReturnValueOnce(main);
      if (stage !== 'before render') TestBed.tick();
      if (stage === 'newer save') trigger('push');
      const prior = requests.length;
      const priorScript = panels()[0].scripts[0];
      p.linked.removePanelScript('p', 'mine:9');
      panels.update(([panel]) => [
        {
          ...panel,
          scripts: [{ ...priorScript, attachment: nextScriptAttachment(), values: { len: 22 } }],
        },
      ]);
      TestBed.tick();
      expect.soft(requests).toHaveLength(prior + 1);
      expect(requests.filter((request) => request.observed)).toHaveLength(1);
      expect(requests[prior].observed).toBe(stage === 'calculation');
      if (stage !== 'calculation') send(prior - 1, 'second');
      TestBed.tick();
      expect(requests[prior - 1].observed).toBe(false);
      expect(requests[prior].observed).toBe(true);
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['second']);
      send(prior, 'third');
      TestBed.tick();
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['second', 'third']);
      expect(panels()[0].scripts[0].item.pineSource).toBe('third');
    },
  );

  for (const where of ['main', 'shared'] as const)
    it.each([
      'first close',
      'earlier head',
      'save before render',
      'save before close',
      'save after close',
      'outage',
      'revoked',
      'reader',
      'removed',
      'new inputs',
      'exit',
    ])(
      `keeps saved revisions behind the restored replay head after Focus (${where}, %s)`,
      (stage) => {
        vi.useFakeTimers();
        const { p, reader, permissions, trigger, send, requests, select, bars, runOnChart } =
          recoveringReplay(where);
        const candles = signal(true);
        p.secondaryReader = p.runReader = p.navigationReader = () => (candles() ? reader() : null);
        send(0, 'first');
        TestBed.tick();
        focusWithScripts(p);
        trigger('push');
        send(1, 'second');
        TestBed.tick();
        runOnChart.mockClear();
        const waiting = [
          'first close',
          'save before close',
          'outage',
          'revoked',
          'reader',
          'removed',
          'new inputs',
          'exit',
        ].includes(stage);
        const later = new Subject<ChartScriptResult>();
        if (stage === 'earlier head' || stage === 'save after close')
          runOnChart.mockReturnValueOnce(later);
        p.returnFromFocus();
        select(waiting ? 0 : 2);
        if (stage === 'save before render') p.onChartScriptChanged({ chartScriptId: 9 });
        expect(runOnChart).not.toHaveBeenCalled();
        TestBed.tick();
        if (waiting) expect(runOnChart).not.toHaveBeenCalled();
        if (stage === 'removed') p.removeScriptFromChart('mine:9');
        if (stage === 'reader') reader.set('other');
        if (stage === 'revoked') permissions.set([]);
        if (stage === 'new inputs') restartSettings(p).apply('mine:9', { len: 25 });
        if (stage === 'save before close' || stage === 'save after close') trigger('push');
        if (stage === 'outage') {
          candles.set(false);
          p.suspendPine();
          TestBed.tick();
          trigger('push');
          candles.set(true);
          p.resumePine();
          TestBed.tick();
        }
        if (stage === 'save before render' || stage === 'outage') {
          expect(requests).toHaveLength(3);
          send(2, 'third');
          TestBed.tick();
        }
        if (where === 'shared' && stage !== 'reader' && stage !== 'revoked')
          expect(p.linked.panelLayerMap().get('p')).toEqual([]);
        if (waiting) expect(runOnChart).not.toHaveBeenCalled();
        if (waiting || stage === 'earlier head' || stage === 'save after close') {
          select(stage === 'exit' ? null : 1);
          TestBed.tick();
        }
        if (stage === 'reader' || stage === 'removed') {
          expect(runOnChart).not.toHaveBeenCalled();
          return;
        }
        if (stage === 'revoked') {
          permissions.set([Permission.AccessViewer]);
          TestBed.tick();
        }
        if (stage === 'save before close' || stage === 'save after close' || stage === 'revoked') {
          expect(requests).toHaveLength(3);
          if (stage !== 'save after close') expect(runOnChart).not.toHaveBeenCalled();
          send(2, 'third');
          TestBed.tick();
        }
        later.next(ok(item('mine:9', 'indicator', 'second')));
        later.complete();
        TestBed.tick();
        vi.advanceTimersByTime(10000);
        TestBed.tick();
        const newest = stage.startsWith('save') || stage === 'outage' || stage === 'revoked';
        const text = newest ? 'third' : 'second';
        const expected =
          stage === 'earlier head' || stage === 'save after close' ? ['second', text] : [text];
        expect.soft(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(expected);
        const boundary =
          stage === 'exit' ? null : stage === 'save before render' ? bars[2].time : bars[1].time;
        const bounds = runOnChart.mock.calls.map((_, i) => optsOf(runOnChart, i).toMs);
        expect(bounds).toEqual(expected.length === 2 ? [bars[2].time, boundary] : [boundary]);
        expect(p.scriptRuns()[0].item.pineSource).toBe(text);
        expect(p.scriptRuns()[0].values).toEqual({ len: stage === 'new inputs' ? 25 : 14 });
        expect(p.pinePauseRows()).toEqual([]);
        expect(requests).toHaveLength(newest ? 3 : 2);
      },
    );

  for (const where of ['main', 'layout'] as const)
    it.each([
      'symbol',
      'style',
      'replay',
      'failure',
      'newer',
      'removed',
      'stale reply',
      'returned',
      'revoke',
      'reader',
    ])(`reuses a later pending save when the ${where} calculation moves (%s)`, (stage) => {
      vi.useFakeTimers();
      const { p, requests, runOnChart, trigger, send, select, reader, permissions, bars } =
        recoveringReplay(where);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      const second = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(second);
      send(0, 'second');
      TestBed.tick();
      trigger('push');
      if (stage === 'style') p.chartBasis.set('heikinashi');
      else if (stage === 'symbol' || stage === 'returned') {
        p.symbol.set('GBPUSD');
        p.barsFor.set({ symbol: 'GBPUSD', resolution: '60' });
      } else select(2);
      if (stage === 'stale reply') second.next(ok(item('mine:9', 'indicator', 'second')));
      TestBed.tick();
      if (stage === 'returned') {
        p.symbol.set('EURUSD');
        p.barsFor.set({ symbol: 'EURUSD', resolution: '60' });
        TestBed.tick();
      }
      expect.soft(runOnChart).toHaveBeenCalledTimes(1);
      expect(requests).toHaveLength(2);
      if (stage === 'newer') trigger('push');
      if (stage === 'removed') p.removeScriptFromChart('mine:9');
      if (stage === 'revoke') permissions.set([]);
      if (stage === 'reader') reader.set('other');
      TestBed.tick();
      if (stage === 'failure') requests[1].error(new Error('Disconnected'));
      else send(1, 'third');
      second.next(ok(item('mine:9', 'indicator', 'second')));
      second.complete();
      TestBed.tick();
      if (stage === 'removed' || stage === 'reader' || stage === 'revoke' || stage === 'failure') {
        if (stage === 'failure') expect(p.pinePauseRows().join(' ')).toContain('Reload');
        expect(runOnChart).toHaveBeenCalledTimes(1);
        return;
      }
      if (stage === 'newer') {
        send(2, 'fourth');
        TestBed.tick();
      }
      expect(requests).toHaveLength(stage === 'newer' ? 3 : 2);
      const text = stage === 'newer' ? 'fourth' : 'third';
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['second', text]);
      expect(optsOf(runOnChart, 1).toMs).toBe(p.replayActive() ? bars[2].time : null);
      expect(p.scriptRuns()[0]).toMatchObject({
        item: { pineSource: text },
        symbol: p.symbol(),
        chartType: p.chartBasis(),
      });
      expect(p.pinePauseRows()).toEqual([]);
    });

  it.each([
    'layout',
    'first run',
    'same key',
    'remove',
    'saved',
    'grant',
    'settings',
    'Focus',
    'layout switch',
    'fallback',
    'strategy',
    'Undo',
    'flag off',
  ])('keeps one main attachment number across a run and renews it on replacement (%s)', (stage) => {
    const { p, send, permissions, requests, runOnChart } = recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    p.removeScriptFromChart('mine:9');
    const strategy = stage === 'strategy' || stage === 'Undo';
    const key = ['saved', 'grant'].includes(stage) ? 'mine:9' : 'editor:main';
    const it = item(key, strategy ? 'strategy' : 'indicator', 'accepted');
    const values = { len: 18 };
    const w = { ...it, values, display: { precision: 3 } };
    if (stage === 'flag off') p.readability = false;
    const response = new Subject<ChartScriptResult>();
    runOnChart.mockReturnValueOnce(response);
    if (stage === 'first run' || stage === 'flag off') p.runScript(it, values);
    else p.restorePine([w]);
    TestBed.tick();
    const initial = p.attachments.find(key).attachment;
    if (stage === 'fallback') {
      p.editorKey.set(key);
      runOnChart.mockReturnValueOnce(of(compileError(it)));
      p.onEditorAdd({ source: 'bad', kind: it.kind, name: 'copy' });
    }
    response.next(ok(it));
    response.complete();
    TestBed.tick();
    const number = () => p.attachments.find(p.scriptRuns()[0]?.item.key)?.attachment;
    if (stage === 'flag off') {
      expect(p.scriptRuns()[0]).not.toHaveProperty('attachment');
      expect(number()).toBe(initial);
      return;
    }
    expect.soft(Number.isSafeInteger(initial)).toBe(true);
    expect(number()).toBe(initial);
    expect(JSON.stringify(p.workspaceScripts())).not.toContain('attachment');
    if (stage === 'remove') {
      p.removeScriptFromChart(key);
      p.runScript(it, values);
    }
    if (stage === 'same key') {
      p.editorKey.set(key);
      p.onEditorAdd({ source: 'updated', kind: it.kind, name: 'edited' });
    }
    if (stage === 'layout switch') {
      p.abortAllRuns('new layout');
      seedScriptAttachments(p, []);
      p.restorePine([{ ...w }]);
    }
    if (stage === 'Focus') {
      focusWithScripts(p);
      p.runScript(p.scriptRuns()[0].item, values, true);
      expect(number()).toBe(initial);
      p.returnFromFocus();
      TestBed.tick();
    }
    if (stage === 'saved') p.onChartScriptChanged({ chartScriptId: 9 });
    if (stage === 'grant') {
      permissions.set([]);
      TestBed.tick();
      permissions.set([Permission.AccessViewer]);
      TestBed.tick();
    }
    if (stage === 'saved' || stage === 'grant') {
      expect(requests).toHaveLength(2);
      send(1, 'changed');
    }
    if (stage === 'settings') restartSettings(p).apply(key, { len: 29 });
    if (strategy) {
      p.runScript(item('mine:11', 'strategy', 'next'), {});
      expect(number()).toBeGreaterThan(initial);
      if (stage === 'Undo') {
        const other = number();
        p.undoReplace();
        expect(number()).toBeGreaterThan(other);
      }
    }
    TestBed.tick();
    if (['remove', 'same key', 'layout switch', 'strategy', 'Undo'].includes(stage))
      expect(number()).toBeGreaterThan(initial);
    else expect(number()).toBe(initial);
    expect(p.scriptRuns()).toHaveLength(1);
    expect(p.workspaceScripts()).toHaveLength(1);
    expect(JSON.stringify(p.workspaceScripts())).not.toContain('attachment');
  });

  function unavailableReturn(p: Page) {
    focusWithScripts(p, true, false);
    p.exportReader = signal(p.readerIdentity());
    p.error = signal(null);
    p.session.resumeHeld = vi.fn();
    return () => {
      p.navigationReader = () => null;
      p.returnFromFocus();
      TestBed.tick();
      expect(p.error()).toMatch(/Reload/);
      expect(p.scriptRuns()).toEqual([]);
      return () => {
        p.navigationReader = p.readerIdentity;
        p.resumePine();
        TestBed.tick();
      };
    };
  }

  for (const where of ['main', 'both'] as const)
    it.each(['before Reload', 'after Reload'])(
      `keeps a save through a main-only candle refusal (${where}, %s)`,
      (stage) => {
        const { p, send, requests, trigger, runOnChart, panels, values, reader } =
          recoveringSavedScript(where);
        send(0, 'first');
        TestBed.tick();
        runOnChart.mockClear();
        trigger('push');
        expect(requests).toHaveLength(2);
        expect(requests[1].observed).toBe(true);
        p.navigationReader = p.runReader = () => null;
        p.exportReader = signal(reader());
        p.error = signal(null);
        p.candleRefusal = signal(null);
        p.session = { cancelRecovery: vi.fn() };
        p.loading = signal(false);
        p.suspendMainCandles(null);
        TestBed.tick();
        expect(p.secondaryReader()).toBe('one');
        expect(p.navigationReader()).toBeNull();
        expect(p.restoringScripts()).toMatchObject([{ key: 'mine:9', values }]);
        expect(p.scriptRuns()).toEqual([]);
        expect.soft(requests[1].observed).toBe(true);
        const runs = () => runOnChart.mock.calls.map((c) => [c[0].pineSource, (c as unknown[])[1]]);
        const pane = where === 'both' ? [['newest', 'GBPUSD']] : [];
        if (stage === 'before Reload') {
          send(1, 'newest');
          TestBed.tick();
          expect.soft(runs()).toEqual(pane);
          if (where === 'both') expect.soft(panels()[0].scripts[0].item.pineSource).toBe('newest');
        }
        p.navigationReader = p.runReader = reader;
        p.resumePine();
        TestBed.tick();
        if (stage === 'after Reload') {
          expect.soft(runs()).toEqual([]);
          send(1, 'newest');
          TestBed.tick();
        }
        expect(requests).toHaveLength(2);
        expect(runs().sort()).toEqual([['newest', 'EURUSD'], ...pane]);
        expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: 'newest' }, values }]);
        if (where === 'both') expect(panels()[0].scripts[0].item.pineSource).toBe('newest');
      },
    );

  it.each(['reader', 'grant'])(
    'retires a shared save when the %s changes during a main-only refusal',
    (lost) => {
      const { p, send, requests, reader, permissions, trigger, runOnChart } =
        recoveringSavedScript('both');
      send(0, 'first');
      TestBed.tick();
      runOnChart.mockClear();
      trigger('push');
      p.navigationReader = p.runReader = () => null;
      p.suspendPine();
      TestBed.tick();
      expect(requests[1].observed).toBe(true);
      if (lost === 'reader') reader.set('other');
      else permissions.set([]);
      TestBed.tick();
      expect(requests[1].observed).toBe(false);
      expect(p.savedEntries.get(9)).toBeUndefined();
      send(1, 'private');
      TestBed.tick();
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
      expect(p.linked.panelLayerMap().get('p')).toEqual([]);
    },
  );

  it.each(['pending', 'answered'])(
    'shares the next pane read with a later main Reload after a failed read (%s)',
    (stage) => {
      const { p, panels, requests, runOnChart, send } = recoveringSavedScript('both');
      expect(requests).toHaveLength(1);
      requests[0].error(new Error('Offline'));
      TestBed.tick();
      expect(p.pinePauseRows().join(' ')).toContain('Reload');
      expect(panels()[0].scripts[0].error).toContain('Offline');
      expect(requests).toHaveLength(1);
      expect(runOnChart).not.toHaveBeenCalled();
      panels.update(([panel]) => [{ ...panel, bars: [{ time: 2345 }] }]);
      TestBed.tick();
      expect(requests).toHaveLength(2);
      if (stage === 'answered') {
        send(1, 'newest');
        TestBed.tick();
        expect(panels()[0].scripts[0].item.pineSource).toBe('newest');
      }
      p.resumePine();
      TestBed.tick();
      expect(requests).toHaveLength(2);
      if (stage === 'pending') {
        expect(requests[1].observed).toBe(true);
        expect(runOnChart).not.toHaveBeenCalled();
        send(1, 'newest');
        TestBed.tick();
      }
      expect(requests).toHaveLength(2);
      expect(
        runOnChart.mock.calls.map((c) => [c[0].pineSource, (c as unknown[])[1]]).sort(),
      ).toEqual([
        ['newest', 'EURUSD'],
        ['newest', 'GBPUSD'],
      ]);
      expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: 'newest' } }]);
      expect(panels()[0].scripts[0].item.pineSource).toBe('newest');
      expect(p.pinePauseRows()).toEqual([]);
    },
  );

  it('retries one failed pane read only when the next bar arrives', () => {
    const { panels, runOnChart, requests, send } = recoveringSavedScript('linked');
    const tick = (time: number) => {
      panels.update(([panel]) => [{ ...panel, bars: [{ time }] }]);
      TestBed.tick();
    };
    requests[0].error(new Error('Unavailable'));
    TestBed.tick();
    expect(panels()[0].scripts[0].error).toContain('Unavailable');
    for (let i = 0; i < 3; i++) tick(1234);
    expect(requests).toHaveLength(1);
    expect(runOnChart).not.toHaveBeenCalled();
    tick(2345);
    expect(requests).toHaveLength(2);
    expect(requests[1].observed).toBe(true);
    send(1, 'newest');
    for (let i = 0; i < 3; i++) tick(2345);
    expect(requests).toHaveLength(2);
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['newest']);
    expect(panels()[0].scripts[0]).toMatchObject({
      error: null,
      ranTo: 2345,
      item: { pineSource: 'newest' },
    });
  });

  it.each([
    'Return',
    'failed before Return without candles',
    'failed after Return without candles',
  ])('retries a failed Focus save once on the first eligible recovery (%s)', (stage) => {
    const { p, requests, send, trigger, runOnChart, values } = recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    const noCandles = stage !== 'Return';
    const back = noCandles ? unavailableReturn(p) : undefined;
    if (!noCandles) focusWithScripts(p);
    runOnChart.mockClear();
    trigger('push');
    expect(requests).toHaveLength(2);
    const fail = () => {
      requests[1].error(new Error('Offline'));
      TestBed.tick();
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
    };
    if (!stage.startsWith('failed after')) fail();
    if (back) {
      const reload = back();
      if (stage.startsWith('failed after')) fail();
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
      reload();
    } else {
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
    }
    expect.soft(runOnChart).not.toHaveBeenCalled();
    expect(requests).toHaveLength(3);
    expect(requests[2].observed).toBe(true);
    send(2, 'newest');
    TestBed.tick();
    expect(requests).toHaveLength(3);
    expect(runOnChart.mock.calls.map((c) => [c[0].pineSource, (c as unknown[])[1]])).toEqual([
      ['newest', 'EURUSD'],
    ]);
    expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: 'newest' }, values }]);
    expect(p.pinePauseRows()).toEqual([]);
  });

  it.each([
    'read first',
    'calculation first',
    'read first after request retirement',
    'calculation first after request retirement',
  ])('does not retire an open layout save when an unrelated script is saved (%s)', (stage) => {
    const { p, requests, send, trigger, runOnChart } = recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    runOnChart.mockClear();
    const x = item('mine:8');
    const y = item('mine:9', 'indicator', 'original');
    const calculation = new Subject<ChartScriptResult>();
    runOnChart.mockReturnValueOnce(of(runtimeError(x))).mockReturnValueOnce(calculation);
    p.restorePine([x, y]);
    TestBed.tick();
    expect(p.scriptFailures().get(x.key)?.message).toBe('Stopped by runtime.error()');
    // A failed layout entry can still have a pending chip. Exercise the
    // waiting definition too, after its failed request has been retired.
    if (stage.endsWith('retirement')) {
      p.engine.dropPending(x.key);
      expect(p.attachments.waitingReader).toBe('one');
      expect(p.scriptFailures().has(x.key)).toBe(true);
    }
    expect(calculation.observed).toBe(true);
    expect(runOnChart.mock.calls.map(([it]) => it.key)).toEqual([x.key, y.key]);
    trigger('push');
    expect(requests).toHaveLength(2);
    expect(requests[1].observed).toBe(true);
    p.onChartScriptChanged({ chartScriptId: 11 });
    TestBed.tick();
    expect(requests).toHaveLength(2);
    expect(requests[1].observed).toBe(true);
    if (stage.startsWith('read first')) send(1, 'newest');
    calculation.next(ok(y));
    calculation.complete();
    if (stage.startsWith('calculation first')) send(1, 'newest');
    TestBed.tick();
    expect(requests).toHaveLength(2);
    expect(
      runOnChart.mock.calls.filter(([it]) => it.key === y.key).map(([it]) => it.pineSource),
    ).toEqual(['original', 'newest']);
    expect(p.scriptRuns()).toMatchObject([{ item: { key: y.key, pineSource: 'newest' } }]);
    expect(p.scriptFailures().has(x.key)).toBe(true);
  });

  it.each(['before Reload', 'after Reload'])(
    'carries the open save read through Return without candles (%s)',
    (stage) => {
      const { p, send, requests, trigger, runOnChart, values, display } =
        recoveringSavedScript('main');
      send(0, 'first');
      TestBed.tick();
      const back = unavailableReturn(p);
      trigger('push');
      expect(requests).toHaveLength(2);
      expect(requests[1].observed).toBe(true);
      runOnChart.mockClear();
      const reload = back();
      expect(p.restoringScripts()).toMatchObject([{ key: 'mine:9', values, display }]);
      expect(requests[1].observed).toBe(true);
      if (stage === 'before Reload') send(1, 'newest');
      TestBed.tick();
      expect(runOnChart).not.toHaveBeenCalled();
      reload();
      if (stage === 'after Reload') {
        expect.soft(runOnChart).not.toHaveBeenCalled();
        send(1, 'newest');
        TestBed.tick();
      }
      expect(requests).toHaveLength(2);
      expect(
        runOnChart.mock.calls.map((c) => [c[0].pineSource, ...(c as unknown[]).slice(1, 4)]),
      ).toEqual([['newest', 'EURUSD', '60', values]]);
      expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: 'newest' }, values, display }]);
      expect(p.pinePauseRows()).toEqual([]);
    },
  );

  it.each(['unchanged', 'open save'])(
    'keeps an unfinished chart Undo through Return without candles until Reload (%s)',
    (stage) => {
      const { p, send, runOnChart, reader, values, display, trigger, requests } =
        recoveringSavedScript('main');
      send(0, 'first');
      TestBed.tick();
      const back = unavailableReturn(p);
      const undo = new ChartUndoController({
        captureState: () => ({ v: 1, scripts: p.workspaceScripts() }),
        symbol: p.symbol,
        drawings: p.drawings,
        restored: () => true,
        applyingState: () => false,
        labelFor: () => 'chart',
        applyChartSettings: p.applyChartSettings,
        active: p.active,
        workspaceScripts: () => p.workspaceScripts(),
        removeScriptFromChart: (key: string) => p.removeScriptFromChart(key),
        attachments: p.attachments,
        readerIdentity: () => p.readerIdentity(),
        runScript: p.runScript.bind(p),
        savedScripts: p.chartScripts.savedScripts,
      });
      const before = undo.undoableState();
      p.removeScriptFromChart('mine:9');
      const after = undo.undoableState();
      expect(after.scripts).toEqual([]);
      undo.undoHistory.record({ kind: 'chart', before, after, label: 'remove' });
      const pending = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(pending);
      undo.undo();
      expect(pending.observed).toBe(true);
      if (stage === 'open save') trigger('push');
      const number = p.attachments.find('mine:9').attachment;
      runOnChart.mockClear();
      const reload = back();
      expect(pending.observed).toBe(false);
      expect.soft(p.attachments.find('mine:9')?.attachment).toBe(number);
      expect.soft(p.workspaceScripts()).toEqual(before.scripts);
      if (stage === 'open save') {
        expect(requests).toHaveLength(2);
        send(1, 'newest');
        TestBed.tick();
      }
      expect(runOnChart).not.toHaveBeenCalled();
      reload();
      expect(runOnChart).toHaveBeenCalledOnce();
      expect(runOnChart.mock.calls[0].slice(1, 4)).toEqual(['EURUSD', '60', values]);
      expect(p.attachments.find('mine:9').attachment).toBe(number);
      const source = stage === 'open save' ? 'newest' : 'first';
      expect(p.scriptRuns()).toMatchObject([
        { item: { pineSource: source }, reader: reader(), values, display },
      ]);
      expect(p.workspaceScripts()).toEqual([{ ...before.scripts[0], pineSource: source }]);
    },
  );

  it('retries a failed addition only when the user revisits its Focus symbol', () => {
    const { p, send, runOnChart } = recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    const depart = focusWithScripts(p, false);
    TestBed.runInInjectionContext(() => p.watchScriptSeries());
    TestBed.tick();
    depart();
    const failed = item('mine:12');
    runOnChart.mockReturnValueOnce(of(compileError(failed)));
    p.runScript(failed, { len: 7 });
    runOnChart.mockClear();
    p.returnFromFocus();
    TestBed.tick();
    TestBed.tick();
    expect(p.scriptFailures().get(failed.key)?.kind).toBe('error');
    expect(runOnChart.mock.calls.filter(([it]) => it.key === failed.key)).toHaveLength(0);
    p.symbol.set('USDJPY');
    TestBed.tick();
    const retries = runOnChart.mock.calls.filter(([it]) => it.key === failed.key);
    expect(retries).toHaveLength(1);
    expect(retries[0].slice(1, 4)).toEqual(['USDJPY', '60', { len: 7 }]);
    expect(p.scriptFailures().has(failed.key)).toBe(false);
  });

  it.each(['script error', 'connection error'])(
    'retries a failed first calculation once per new series without Focus (%s)',
    (failure) => {
      const { p, send, runOnChart } = recoveringSavedScript('main');
      send(0, 'first');
      p.removeScriptFromChart('mine:9');
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      const added = item('mine:11');
      runOnChart.mockClear();
      runOnChart.mockReturnValueOnce(
        failure === 'script error'
          ? of(compileError(added))
          : throwError(() => new Error('Offline')),
      );
      p.runScript(added, { len: 18 });
      expect(p.scriptFailures().get(added.key)?.kind).toBe('error');
      p.symbol.set('USDJPY');
      TestBed.tick();
      expect.soft(p.scriptFailures().has(added.key)).toBe(false);
      expect.soft(keys(p)).toEqual([added.key]);
      p.resolution.set('240');
      TestBed.tick();
      expect(runOnChart.mock.calls.map((call) => (call as unknown[]).slice(1, 4))).toEqual([
        ['EURUSD', '60', { len: 18 }],
        ['USDJPY', '60', { len: 18 }],
        ['USDJPY', '240', { len: 18 }],
      ]);
      expect(p.scriptFailures().size).toBe(0);
    },
  );

  for (const kind of ['indicator', 'strategy'] as const)
    it.each(['success', 'failure'])(
      `keeps a pending editor addition without an Update target on Return (${kind}, %s)`,
      (outcome) => {
        const { p, send, runOnChart } = recoveringSavedScript('main');
        send(0, 'first');
        TestBed.tick();
        const saved = p.workspaceScripts();
        focusWithScripts(p);
        TestBed.runInInjectionContext(() => p.watchScriptSeries());
        TestBed.tick();
        p.editorKey.set(null);
        const foreign = new Subject<ChartScriptResult>();
        runOnChart.mockReturnValueOnce(foreign);
        p.onEditorAdd({ source: 'new text', kind, name: 'new' });
        const proposed = runOnChart.mock.calls.at(-1)![0];
        const pending = p.pendingScripts().get(proposed.key);
        expect(pending.update.replaces).toBeNull();
        const number = p.attachments.find(proposed.key).attachment;
        const result = new Subject<ChartScriptResult>();
        runOnChart.mockClear();
        runOnChart.mockReturnValueOnce(result);
        p.returnFromFocus();
        expect(foreign.observed).toBe(false);
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.workspaceScripts()).toEqual(saved);
        TestBed.tick();
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledOnce();
        expect(runOnChart.mock.calls[0].slice(0, 3)).toEqual([proposed, 'EURUSD', '60']);
        expect(p.pendingScripts().get(proposed.key).update).toBe(pending.update);
        result.next(outcome === 'success' ? ok(proposed) : compileError(proposed));
        result.complete();
        TestBed.tick();
        expect(p.pendingScripts().size).toBe(0);
        expect(p.scriptFailures().size).toBe(0);
        if (outcome === 'success') {
          expect(p.editorKey()).toBe(proposed.key);
          expect(p.attachments.find(proposed.key).attachment).toBe(number);
          expect(keys(p)).toEqual(['mine:9', proposed.key]);
        } else {
          expect(p.scriptEditor().showCompile).toHaveBeenCalledOnce();
          expect(p.workspaceScripts()).toEqual(saved);
          expect(p.attachments.find(proposed.key)).toBeUndefined();
        }
      },
    );

  it.each(['strategy wins', 'target lost'])(
    'retires the Update of a first strategy before the next series (%s)',
    (stage) => {
      const { p, send, runOnChart } = recoveringSavedScript('main');
      send(0, 'first');
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      const first = item('mine:12', 'strategy');
      const last = item('mine:13', 'strategy');
      const adding = new Subject<ChartScriptResult>();
      const editing = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(adding).mockReturnValueOnce(editing);
      p.runScript(first, {});
      p.editorKey.set(first.key);
      p.onEditorAdd({ source: 'edited', kind: 'strategy', name: 'edit' });
      const update = runOnChart.mock.calls.at(-1)![0];
      expect(p.pendingScripts().get(update.key).update.replaces).toBe(first.key);
      if (stage === 'strategy wins') {
        p.runScript(last, {});
        expect.soft(editing.observed).toBe(false);
      } else {
        p.engine.abortRun(first.key, 'retired');
        p.engine.dropPending(first.key);
      }
      expect(adding.observed).toBe(false);
      editing.next(ok(update));
      editing.complete();
      expect.soft(p.pendingScripts().size).toBe(0);
      expect.soft(p.attachments.find(update.key)).toBeUndefined();
      if (stage === 'target lost') p.runScript(last, {});
      runOnChart.mockClear();
      p.symbol.set('USDJPY');
      TestBed.tick();
      expect(keys(p)).toEqual(['mine:9', last.key]);
      expect(runOnChart.mock.calls.map(([it]) => it.key)).toEqual(['mine:9', last.key]);
      expect(p.attachments.rows()).toHaveLength(2);
    },
  );

  it.each(['editor Update', 'strategy'])(
    'keeps the replacement in its slot while another layout row loads (%s)',
    (stage) => {
      const { p, send, runOnChart } = recoveringSavedScript('main');
      send(0, 'first');
      TestBed.tick();
      const first = item('mine:12', stage === 'strategy' ? 'strategy' : 'indicator');
      const second = item('mine:13');
      const loading = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(of(ok(first))).mockReturnValueOnce(loading);
      p.restorePine([first, second]);
      expect(keys(p)).toEqual([first.key]);
      expect(loading.observed).toBe(true);
      const prior = p.attachments.find(first.key).attachment;
      if (stage === 'strategy') p.runScript(item('mine:14', 'strategy'), {});
      else {
        p.editorKey.set(first.key);
        p.onEditorAdd({ source: 'new text', kind: 'indicator', name: 'edited' });
      }
      const replacement = runOnChart.mock.calls.at(-1)![0];
      expect(replacement.key).not.toBe(first.key);
      expect(p.attachments.find(replacement.key).attachment).not.toBe(prior);
      expect
        .soft(p.attachments.rows().map((r: { key: string }) => r.key))
        .toEqual([replacement.key, second.key]);
      loading.next(ok(second));
      loading.complete();
      expect(keys(p)).toEqual([replacement.key, second.key]);
    },
  );

  it.each(['inputs', 'properties', 'both pending', 'addition after failure'])(
    'matches the inputs and properties of the actual result when Focus leaves (%s)',
    (stage) => {
      const { p, requests, runOnChart } = recoveringSavedScript('main', false, true);
      p.diagnostics = true;
      const original = item('mine:9', 'strategy', 'original');
      requests[0].next(original);
      requests[0].complete();
      TestBed.tick();
      const first = p.scriptRuns()[0].result;
      const depart = focusWithScripts(p, false);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      const foreign = new Subject<ChartScriptResult>();
      const properties = { initialCapital: 1880, pyramiding: 1 };
      const settings = restartSettings(p);
      if (stage === 'addition after failure') {
        depart();
        const failed = item('mine:12', 'indicator', 'failed');
        runOnChart.mockReturnValueOnce(of(compileError(failed)));
        p.runScript(failed, {});
        p.runScript(item('mine:13', 'indicator', 'next'), {});
      } else {
        runOnChart.mockReturnValueOnce(foreign);
        if (stage === 'inputs') settings.apply(original.key, { len: 23 });
        else settings.applyProperties(original.key, properties);
        if (stage === 'both pending')
          runOnChart.mockReturnValueOnce(new Subject<ChartScriptResult>());
        depart();
      }
      const saved = p.workspaceScripts();
      runOnChart.mockClear();
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
      TestBed.tick();
      expect(runOnChart).toHaveBeenCalledTimes(1);
      expect(p.workspaceScripts()).toEqual(saved);
      if (stage === 'addition after failure') {
        expect(keys(p)).toEqual([original.key, 'mine:13']);
        expect(p.scriptFailures().get('mine:12')).toMatchObject({ kind: 'error' });
        expect(runOnChart.mock.calls[0][0].key).toBe('mine:13');
      } else {
        expect(p.scriptRuns()[0].result).not.toBe(first);
        if (stage !== 'inputs')
          expect(runOnChart.mock.calls[0][0].strategyProperties).toEqual(properties);
      }
    },
  );

  it.each(['first changed', 'both changed', 'different basis', 'reverse delivery', 'late answer'])(
    'keeps the indicator order and calculation owner through Return (%s)',
    (stage) => {
      const { p, send, runOnChart } = recoveringSavedScript('main');
      send(0, 'first');
      const first = 'mine:9';
      const second = item('mine:12', 'indicator', 'second');
      p.runScript(second, { len: 14 });
      TestBed.tick();
      const original = p.scriptRuns();
      const attachments = () =>
        p.attachments.rows().map((r: { attachment: number }) => r.attachment);
      const before = attachments();
      const depart = focusWithScripts(p, false);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      depart();
      const settings = restartSettings(p);
      if (stage === 'different basis') p.chartBasis.set('heikinashi');
      else settings.apply(first, { len: 24 });
      if (stage === 'both changed' || stage === 'reverse delivery')
        settings.apply(second.key, { len: 31 });
      TestBed.tick();
      const saved = p.workspaceScripts();
      const one = new Subject<ChartScriptResult>(),
        two = new Subject<ChartScriptResult>();
      runOnChart.mockClear();
      runOnChart.mockReturnValueOnce(one);
      const both = ['both changed', 'different basis', 'reverse delivery'].includes(stage);
      if (both) runOnChart.mockReturnValueOnce(two);
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      expect(attachments()).toEqual(before);
      expect(p.workspaceScripts()).toEqual(saved);
      TestBed.tick();
      TestBed.tick();
      expect(runOnChart).toHaveBeenCalledTimes(both ? 2 : 1);
      const finish = (reply: Subject<ChartScriptResult>, index: number) => {
        reply.next(ok(original[index].item, ' original'));
        reply.complete();
        TestBed.tick();
      };
      if (stage === 'reverse delivery') finish(two, 1);
      if (stage === 'late answer') {
        p.removeScriptFromChart(first);
        p.runScript(original[0].item, { len: 42 });
        expect(one.observed).toBe(false);
        finish(one, 0);
        expect(keys(p)).toEqual([second.key, first]);
        expect(p.scriptRuns()[1].values).toEqual({ len: 42 });
        expect(attachments()[1]).toBeGreaterThan(before[1]);
        return;
      }
      finish(one, 0);
      if (both && stage !== 'reverse delivery') finish(two, 1);
      expect(keys(p)).toEqual([first, second.key]);
      expect(attachments()).toEqual(before);
      expect(p.workspaceScripts()).toEqual(saved);
      if (!both) expect(p.scriptRuns()[1].result).toBe(original[1].result);
    },
  );

  it.each([
    'inputs',
    'properties',
    'display',
    'failed rerun',
    'failed addition',
    'remove and add',
    'reader before dispatch',
    'pending indicator',
  ])('uses the surviving definition and matching original result on Return (%s)', (stage) => {
    const { p, requests, runOnChart, values, reader } = recoveringSavedScript('main', false, true);
    const original = item('mine:9', 'strategy', 'original');
    requests[0].next(original);
    requests[0].complete();
    TestBed.tick();
    const first = p.scriptRuns()[0].result;
    const depart = focusWithScripts(p, false);
    TestBed.runInInjectionContext(() => p.watchScriptSeries());
    TestBed.tick();
    if (stage === 'failed rerun') runOnChart.mockReturnValueOnce(of(compileError(original)));
    depart();
    const next = item('mine:10', stage === 'pending indicator' ? 'indicator' : 'strategy', 'next');
    const pending = new Subject<ChartScriptResult>();
    const inputs = { len: 46 };
    const properties = { initialCapital: 2430, pyramiding: 2 };
    if (stage === 'inputs') restartSettings(p).apply(original.key, inputs);
    if (stage === 'properties') restartSettings(p).applyProperties(original.key, properties);
    if (stage === 'display') p.setScriptDisplay(original.key, { precision: 5 });
    if (stage === 'remove and add') {
      p.removeScriptFromChart(original.key);
      p.runScript(next, inputs);
    }
    if (stage === 'failed addition') {
      runOnChart.mockReturnValueOnce(of(compileError(next)));
      p.runScript(next, inputs);
    }
    if (stage === 'reader before dispatch' || stage === 'pending indicator') {
      runOnChart.mockReturnValueOnce(pending);
      p.runScript(next, inputs);
    }
    TestBed.tick();
    const saved = p.workspaceScripts();
    runOnChart.mockClear();
    p.returnFromFocus();
    expect(p.workspaceScripts()).toEqual(saved);
    expect(runOnChart).not.toHaveBeenCalled();
    if (stage === 'reader before dispatch') reader.set('other');
    pending.next(ok(next, 'late foreign reply'));
    pending.complete();
    TestBed.tick();
    TestBed.tick();
    const calculate = !['failed addition', 'display', 'reader before dispatch'].includes(stage);
    expect(runOnChart).toHaveBeenCalledTimes(calculate ? 1 : 0);
    if (calculate) expect(runOnChart.mock.calls[0].slice(1, 3)).toEqual(['EURUSD', '60']);
    if (stage === 'reader before dispatch') {
      expect(keys(p)).not.toContain(next.key);
      return;
    }
    if (stage === 'failed addition') {
      expect(p.scriptFailures().get(next.key)).toMatchObject({ kind: 'error', scriptError: true });
      expect(p.pendingScripts().get(next.key)).toMatchObject({ item: next, values: inputs });
      expect(p.workspaceScripts()).toEqual(saved);
      p.removeScriptFromChart(next.key);
      expect(p.scriptFailures().has(next.key)).toBe(false);
    }
    const changed = stage === 'remove and add';
    const rows = p.scriptRuns();
    const expected =
      stage === 'pending indicator'
        ? [original.key, next.key]
        : [changed ? next.key : original.key];
    expect(keys(p)).toEqual(expected);
    expect(
      p
        .workspaceScripts()
        .map((w: { key: string }) => w.key)
        .sort(),
    ).toEqual([...expected].sort());
    expect(rows.every((r: ChartScriptRun) => r.symbol === 'EURUSD')).toBe(true);
    expect(rows[0].values).toEqual(changed || stage === 'inputs' ? inputs : values);
    if (stage === 'properties') expect(rows[0].item.strategyProperties).toEqual(properties);
    if (stage === 'display') {
      expect(rows[0].display.precision).toBe(5);
      expect(rows[0].result).toBe(first);
    }
  });

  for (const switched of [false, true])
    it.each([
      'strategy',
      'editor',
      'remove',
      'remove replacement',
      'replace twice',
      'unrelated addition',
      'failure',
      'undo',
    ])(
      `retains the chosen script and its layout after Focus (switched=${switched}, %s)`,
      (stage) => {
        const { p, requests, runOnChart, values } = recoveringSavedScript('main', false, true);
        const first = item('mine:9', 'strategy', 'original');
        requests[0].next(first);
        requests[0].complete();
        TestBed.tick();
        focusWithScripts(p, switched);
        TestBed.runInInjectionContext(() => p.watchScriptSeries());
        TestBed.tick();
        const second = item('mine:10', 'strategy', 'chosen');
        const next = { len: 21 };
        if (stage === 'editor') {
          p.editorKey.set(first.key);
          p.onEditorAdd({ source: 'strategy("edited")', kind: 'strategy', name: 'edited' });
        } else if (stage === 'remove') p.removeScriptFromChart(first.key);
        else if (stage === 'unrelated addition')
          p.runScript(item('mine:11', 'indicator', 'temporary'), {});
        else {
          if (stage === 'failure') runOnChart.mockReturnValueOnce(of(compileError(second)));
          p.runScript(second, next);
          if (stage === 'remove replacement') p.removeScriptFromChart(second.key);
          if (stage === 'replace twice')
            p.runScript(item('mine:12', 'strategy', 'last'), { len: 8 });
          if (stage === 'undo') p.undoReplace();
        }
        TestBed.tick();
        const chosen = p.scriptRuns().find((r: ChartScriptRun) => r.item.kind === 'strategy') as
          ChartScriptRun | undefined;
        const empty = stage === 'remove' || stage === 'remove replacement';
        expect(!!chosen).toBe(!empty);
        if (stage === 'editor') expect(chosen?.item.pineSource).toBe('strategy("edited")');
        if (stage === 'strategy') expect(chosen).toMatchObject({ item: second, values: next });
        if (stage === 'undo') expect(chosen).toMatchObject({ item: { key: first.key }, values });
        const expected = p
          .workspaceScripts()
          .filter((w: { key: string }) => w.key === chosen?.item.key);
        runOnChart.mockClear();
        p.returnFromFocus();
        expect(runOnChart).not.toHaveBeenCalled();
        expect
          .soft(p.workspaceScripts().filter((w: { key: string }) => w.key !== 'mine:11'))
          .toEqual(expected);
        TestBed.tick();
        TestBed.tick();
        const rows = p.scriptRuns().filter((r: ChartScriptRun) => r.item.kind === 'strategy');
        if (empty) expect(rows).toEqual([]);
        else
          expect(rows).toMatchObject([
            { item: chosen!.item, values: chosen!.values, symbol: 'EURUSD', resolution: '60' },
          ]);
        expect(p.workspaceScripts().filter((w: { key: string }) => w.key !== 'mine:11')).toEqual(
          expected,
        );
        expect(
          p
            .workspaceScripts()
            .map((w: { key: string }) => w.key)
            .sort(),
        ).toEqual(keys(p).sort());
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
          switched && ['strategy', 'editor', 'replace twice'].includes(stage)
            ? [chosen!.item.pineSource]
            : switched && stage === 'unrelated addition'
              ? ['temporary']
              : [],
        );
        expect(requests).toHaveLength(1);
      },
    );

  for (const where of ['main', 'shared'] as const)
    it.each([
      'current',
      'same text',
      'different grant',
      'newer save',
      'different source',
      'failed',
    ])(
      `keeps the latest verified result captured before leaving the Focus series (${where}, %s)`,
      (stage) => {
        const { p, permissions, runOnChart, trigger, requests, send, panels } =
          recoveringSavedScript(where);
        send(0, 'first');
        TestBed.tick();
        const depart = focusWithScripts(p, false);
        const saved = stage === 'same text' ? 'first' : 'second';
        trigger('push');
        send(1, saved);
        TestBed.tick();
        const held = p.scriptRuns()[0];
        expect(held.item.pineSource).toBe(saved);
        depart();
        p.runScript(held.item, held.values, true);
        TestBed.tick();
        if (stage === 'different grant') {
          permissions.set([]);
          TestBed.tick();
          permissions.set([Permission.AccessViewer]);
          TestBed.tick();
          send(2, saved);
          TestBed.tick();
        }
        if (stage === 'newer save' || stage === 'different source' || stage === 'failed') {
          trigger('push');
          if (stage === 'failed')
            runOnChart.mockReturnValueOnce(throwError(() => new Error('Failed')));
          if (stage !== 'newer save') {
            send(2, 'third');
            TestBed.tick();
          }
        }
        const later = stage === 'newer save' || stage === 'different source' || stage === 'failed';
        runOnChart.mockClear();
        const recovery = new Subject<ChartScriptResult>();
        runOnChart.mockReturnValueOnce(recovery);
        p.returnFromFocus();
        expect(runOnChart).not.toHaveBeenCalled();
        TestBed.tick();
        expect(p.scriptRuns()[0]).toBe(held);
        expect.soft(p.beforeSave(held)).toBe(later);
        if (stage === 'different grant' || stage === 'newer save') {
          expect(runOnChart).not.toHaveBeenCalled();
          expect(requests).toHaveLength(stage === 'different grant' ? 4 : 3);
          if (stage === 'different grant') expect(p.canRestartScript(held)).toBe(false);
          send(requests.length - 1, later ? 'third' : saved);
          TestBed.tick();
        }
        if (later || stage === 'different grant') {
          expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([
            later ? 'third' : saved,
          ]);
          recovery.next(ok(item('mine:9', 'indicator', later ? 'third' : saved)));
          recovery.complete();
          TestBed.tick();
        } else {
          expect(runOnChart).not.toHaveBeenCalled();
          expect(p.canRestartScript(held)).toBe(true);
          expect(requests).toHaveLength(2);
        }
        expect(p.pinePauseRows()).toEqual([]);
        if (where === 'shared') {
          expect(panels()[0].scripts[0].item.pineSource).toBe(later ? 'third' : saved);
          expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
        }
      },
    );

  for (const kind of ['strategy', 'indicator'] as const)
    it.each([
      'same',
      'read before render',
      'failure',
      'empty',
      'changed',
      'denied',
      'removed',
      'newer',
      'hidden',
    ])(`settles a same-series Focus lookup in the linked ${kind} without a price (%s)`, (stage) => {
      const { p, panels, requests, trigger, runOnChart, permissions } = recoveringSavedScript(
        'shared',
        false,
        kind === 'strategy',
      );
      const answer = (n: number, text: string) => {
        requests[n].next(item('mine:9', kind, text));
        requests[n].complete();
      };
      answer(0, 'first');
      TestBed.tick();
      if (stage === 'hidden')
        seedScriptAttachments(p, ([r]: ChartScriptRun[]) => [
          { ...r, display: { visible: false } },
        ]);
      const current = p.scriptRuns()[0].result;
      expect(p.linked.panelLayerMap().get('p')[0].result).toBe(current);
      focusWithScripts(p, false);
      trigger('push');
      runOnChart.mockClear();
      p.returnFromFocus();
      if (stage === 'read before render') answer(1, 'first');
      TestBed.tick();
      const layers = () => p.linked.panelLayerMap().get('p');
      if (stage !== 'read before render') expect(layers()).toEqual([]);
      expect(runOnChart).not.toHaveBeenCalled();
      if (stage === 'removed') p.linked.removePanelScript('p', 'mine:9');
      if (stage === 'denied') {
        permissions.set([]);
        TestBed.tick();
      }
      if (stage === 'newer') trigger('push');
      const failed = stage === 'failure' || stage === 'empty';
      if (stage === 'failure') requests[1].error(new Error('Offline'));
      else if (stage === 'empty') requests[1].complete();
      else if (stage !== 'read before render') answer(1, stage === 'changed' ? 'second' : 'first');
      TestBed.tick();
      if (stage === 'removed') {
        expect(panels()[0].scripts).toEqual([]);
        return;
      }
      if (stage === 'denied' || stage === 'newer' || failed) {
        expect(layers()).toEqual([]);
        expect(runOnChart).not.toHaveBeenCalled();
        if (failed) {
          expect(p.projectPanels()[0].scripts[0].error).toContain('Reload');
          p.resumePine();
        }
        if (stage === 'denied') permissions.set([Permission.AccessViewer]);
        TestBed.tick();
        expect(requests).toHaveLength(3);
        answer(2, 'second');
        TestBed.tick();
      } else expect(requests).toHaveLength(2);
      if (stage === 'changed' || stage === 'newer' || stage === 'denied' || failed) {
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['second']);
        expect(p.scriptRuns()[0].result).not.toBe(current);
      } else {
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.scriptRuns()[0].result).toBe(current);
      }
      expect(p.pinePauseRows()).toEqual([]);
      expect(p.projectPanels()[0].scripts[0].error).toBeNull();
      expect(layers()).toHaveLength(1);
      expect(layers()[0].result).toBe(p.scriptRuns()[0].result);
    });

  it.each([
    'old reply',
    'push',
    'reconnect',
    'new grant',
    'same object',
    'removed twice',
    'later editor',
  ])('distinguishes a new main attachment during the Return render (%s)', (stage) => {
    const { p, send, runOnChart, trigger, requests, permissions } = recoveringSavedScript('main');
    send(0, 'first');
    TestBed.tick();
    const original = p.scriptRuns()[0].item;
    focusWithScripts(p);
    trigger('push');
    p.returnFromFocus();
    p.removeScriptFromChart('mine:9');
    const chosen = stage === 'same object' ? original : item('mine:9', 'indicator', 're-added');
    p.runScript(chosen, { len: 25 });
    runOnChart.mockClear();
    if (stage === 'reconnect') p.recheckSavedScripts();
    else if (stage !== 'old reply') p.onChartScriptChanged({ chartScriptId: 9 });
    if (stage === 'new grant') permissions.set([]);
    if (stage === 'removed twice') p.removeScriptFromChart(chosen.key);
    if (stage === 'later editor') {
      p.editorKey.set(chosen.key);
      p.onEditorAdd({ source: 'plot(close)', kind: 'indicator', name: 'edit' });
      runOnChart.mockClear();
    }
    send(1, 'old reply');
    TestBed.tick();
    expect(runOnChart).not.toHaveBeenCalled();
    if (stage === 'new grant') {
      expect(requests).toHaveLength(2);
      permissions.set([Permission.AccessViewer]);
      TestBed.tick();
    }
    if (stage === 'removed twice' || stage === 'later editor' || stage === 'old reply') {
      expect(requests).toHaveLength(2);
      expect(p.scriptRuns().map((r: ChartScriptRun) => r.item.pineSource)).toEqual(
        stage === 'removed twice' ? [] : [stage === 'later editor' ? 'plot(close)' : 're-added'],
      );
    } else {
      expect(requests).toHaveLength(3);
      send(2, 'third');
      TestBed.tick();
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['third']);
      expect(p.scriptRuns()).toMatchObject([
        { item: { pineSource: 'third' }, values: { len: 25 } },
      ]);
    }
    expect(p.pinePauseRows()).toEqual([]);
  });

  it.each([
    'pending',
    'early reply',
    'push',
    'reconnect',
    'grant',
    'remove',
    'first save',
    'after render',
    'after render again',
    'early then save',
    'after restart',
    'candle outage',
  ])('uses one current detail for a saved strategy replacing another in Focus (%s)', (stage) => {
    const { p, requests, permissions, runOnChart } = recoveringSavedScript('main', false, true);
    const answer = (i: number, key: string, source: string) => {
      requests[i].next(item(key, 'strategy', source));
      requests[i].complete();
    };
    answer(0, 'mine:9', 'original');
    TestBed.tick();
    focusWithScripts(p);
    TestBed.runInInjectionContext(() => p.watchScriptSeries());
    TestBed.tick();
    const key = 'mine:10';
    const push = () => p.onChartScriptChanged({ chartScriptId: 10 });
    const values = { len: 21 };
    p.runScript(item(key, 'strategy', 'chosen'), values);
    TestBed.tick();
    const pending = !['first save', 'after render'].includes(stage);
    if (pending) push();
    runOnChart.mockClear();
    p.returnFromFocus();
    expect(runOnChart).not.toHaveBeenCalled();
    if (stage === 'remove') p.removeScriptFromChart(key);
    if (stage === 'grant') permissions.set([]);
    if (stage === 'candle outage') p.navigationReader = () => null;
    if (stage === 'early reply' || stage === 'early then save') answer(1, key, 'second');
    // After Return has released Focus but before its series watcher restarts the replacement.
    if (stage.startsWith('after render'))
      TestBed.runInInjectionContext(() => afterNextRender(push));
    if (stage === 'after restart') {
      TestBed.tick();
      push();
    }
    if (stage === 'reconnect') p.recheckSavedScripts();
    if (['push', 'first save', 'early then save'].includes(stage)) push();
    TestBed.tick();
    TestBed.tick();
    if (stage === 'grant') {
      expect(requests).toHaveLength(2);
      permissions.set([Permission.AccessViewer]);
      TestBed.tick();
    }
    if (stage === 'candle outage') {
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
      answer(1, key, 'during outage');
      p.navigationReader = p.readerIdentity;
      p.resumePine();
      TestBed.tick();
    }
    const newer = !['pending', 'early reply', 'remove'].includes(stage);
    expect(requests).toHaveLength(pending && newer ? 3 : 2);
    if (stage !== 'early reply') expect(runOnChart).not.toHaveBeenCalled();
    if (pending) answer(1, key, 'second');
    if (newer) answer(pending ? 2 : 1, key, 'third');
    TestBed.tick();
    const source = newer ? 'third' : 'second';
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
      stage === 'remove' ? [] : [source],
    );
    if (stage === 'remove') {
      expect(p.scriptRuns()).toEqual([]);
      expect(p.workspaceScripts()).toEqual([]);
    } else {
      expect(p.scriptRuns()).toMatchObject([
        { item: { key, pineSource: source }, values, symbol: 'EURUSD' },
      ]);
      expect(p.workspaceScripts()).toMatchObject([{ key, values, pineSource: source }]);
    }
    expect(p.pinePauseRows()).toEqual([]);
  });

  function returnWithStrategy() {
    const fixture = recoveringSavedScript('main', false, true);
    const { p, requests, runOnChart } = fixture;
    requests[0].next(item('mine:9', 'strategy', 'original'));
    requests[0].complete();
    TestBed.tick();
    const depart = focusWithScripts(p);
    TestBed.runInInjectionContext(() => p.watchScriptSeries());
    TestBed.tick();
    const chosen = {
      ...item('mine:10', 'strategy', 'chosen'),
      strategyProperties: { initialCapital: 4578, pyramiding: 2 },
    };
    const values = { len: 21 };
    const display = { precision: 2 };
    p.runScript(chosen, values);
    seedScriptAttachments(p, (rows: ChartScriptRun[]) => rows.map((r) => ({ ...r, display })));
    TestBed.tick();
    runOnChart.mockClear();
    p.returnFromFocus();
    expect(runOnChart).not.toHaveBeenCalled();
    expect(p.workspaceScripts()).toMatchObject([{ key: chosen.key, values, display }]);
    return { ...fixture, chosen, values, display, depart };
  }

  it.each([
    'same series',
    'landed',
    'pending',
    'failed',
    'remove',
    're-add',
    'replace',
    'replace before landing',
    'edit',
    'push',
    'reader',
    'grant',
  ])(
    'preserves a returning strategy through a second Focus before its first result (%s)',
    (stage) => {
      const { p, chosen, values, display, depart, runOnChart, requests, reader, permissions } =
        returnWithStrategy();
      const first = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(first);
      TestBed.tick();
      TestBed.tick();
      expect(first.observed).toBe(true);
      p.enterFocus();
      const foreign = new Subject<ChartScriptResult>();
      const replacement = item('mine:11', 'strategy', 'later');
      const other = { len: 32 };
      if (['pending', 'replace before landing'].includes(stage))
        runOnChart.mockReturnValueOnce(foreign);
      if (stage === 'failed') runOnChart.mockReturnValueOnce(of(compileError(chosen)));
      if (stage !== 'same series') depart();
      if (stage === 'remove' || stage === 're-add') p.removeScriptFromChart(chosen.key);
      if (stage === 're-add') p.runScript({ ...chosen, pineSource: 'new attachment' }, other);
      if (stage.startsWith('replace')) p.runScript(replacement, other);
      if (stage === 'edit') {
        p.editorKey.set(chosen.key);
        p.onEditorAdd({ source: 'edited', kind: 'strategy', name: 'draft' });
      }
      if (stage === 'push') p.onChartScriptChanged({ chartScriptId: 10 });
      if (stage === 'reader') reader.set('two');
      if (stage === 'grant') permissions.set([]);
      TestBed.tick();
      runOnChart.mockClear();
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      TestBed.tick();
      TestBed.tick();
      if (stage === 'grant') {
        expect(runOnChart).not.toHaveBeenCalled();
        permissions.set([Permission.AccessViewer]);
        TestBed.tick();
      }
      first.next(ok(chosen, ' original'));
      first.complete();
      foreign.next(ok(chosen, ' foreign'));
      foreign.complete();
      if (stage === 'push' || stage === 'grant') {
        expect(requests).toHaveLength(2);
        requests[1].next({ ...chosen, pineSource: 'saved' });
        requests[1].complete();
      }
      TestBed.tick();
      if (stage === 'remove' || stage === 'reader') {
        expect(p.scriptRuns()).toEqual([]);
        expect(p.workspaceScripts()).toEqual([]);
        expect(runOnChart).not.toHaveBeenCalled();
        return;
      }
      const text =
        stage === 'edit'
          ? 'edited'
          : stage.startsWith('replace')
            ? 'later'
            : stage === 're-add'
              ? 'new attachment'
              : stage === 'push' || stage === 'grant'
                ? 'saved'
                : 'chosen';
      const changed = stage.startsWith('replace') || stage === 're-add';
      const target = {
        pineSource: text,
        values: changed ? other : values,
        ...(!changed ? { display } : {}),
      };
      expect(p.workspaceScripts()).toMatchObject([target]);
      expect(p.scriptRuns()).toMatchObject([
        {
          item: {
            pineSource: text,
            ...(!changed && stage !== 'edit'
              ? { strategyProperties: chosen.strategyProperties }
              : {}),
          },
          values: target.values,
          symbol: 'EURUSD',
        },
      ]);
      expect(p.scriptRuns()[0].result.title).not.toContain('foreign');
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
        stage === 'same series' ? [] : [text],
      );
      expect(p.pendingScripts().size).toBe(0);
      expect(p.pinePauseRows()).toEqual([]);
    },
  );

  // A layout arriving from the workspace and a confirmed restore both go through applyState.
  function replaceFocusedLayout(p: Page, edit = false) {
    const active = { id: 2 };
    Object.assign(p, {
      workspace: { active: () => active, rebase: vi.fn(), markDirty: vi.fn() },
      shell: { on: () => false },
      restoreSplit: () => p.comparePanels.set([]),
      chartUndo: { rebase: vi.fn() },
      applyDock: vi.fn(),
      flushPendingView: vi.fn(),
    });
    const next = {
      ...item('mine:9', 'indicator', 'other layout'),
      values: { len: 45 },
      display: { precision: 1 },
    };
    p.applyState(
      { v: 3, symbol: p.symbol(), resolution: p.resolution(), scripts: [next] },
      false,
      edit ? 'edit' : 'load',
    );
    return next;
  }

  it.each([
    'inside',
    'confirmed restore',
    'before paint',
    'after paint',
    'retry',
    'before switch',
    'editor draft',
    'flag off',
  ])(
    'retires the Focus return point and old lookups when applying the next layout (%s)',
    async (stage) => {
      const { p, runOnChart, requests, send, trigger, panels } = recoveringSavedScript('shared');
      send(0, 'first');
      TestBed.tick();
      if (stage === 'editor draft') {
        p.editorKey.set('mine:9');
        p.onEditorAdd({ source: 'draft', kind: 'indicator', name: 'mine' });
        TestBed.tick();
      }
      focusWithScripts(p, stage === 'inside' || stage === 'editor draft');
      if (stage === 'flag off') {
        p.returnFromFocus();
        TestBed.tick();
        p.readability = false;
        p.holdCurrentRanges.mockClear();
      } else if (stage !== 'editor draft') {
        trigger('push');
        if (!['inside', 'before switch', 'confirmed restore'].includes(stage)) p.returnFromFocus();
        if (stage === 'after paint' || stage === 'retry') TestBed.tick();
        if (stage === 'retry') {
          requests[1].error(new Error('unavailable'));
          TestBed.tick();
          p.resumePine();
          expect(requests).toHaveLength(3);
        }
      }
      const old = requests.at(-1)!;
      if (!['editor draft', 'flag off'].includes(stage)) expect(old.observed).toBe(true);
      runOnChart.mockClear();
      p.holdCurrentRanges.mockClear();
      const next = replaceFocusedLayout(p, stage === 'confirmed restore');
      p.returnFromFocus();
      await Promise.resolve();
      TestBed.tick();
      TestBed.tick();
      expect.soft(p.holdCurrentRanges).not.toHaveBeenCalled();
      expect.soft(p.focusSession.active()).toBe(false);
      expect.soft(panels()).toEqual([]);
      expect.soft(old.observed).toBe(false);
      if (stage !== 'flag off') {
        // A same-key notification or a second Focus in the new layout
        // cannot be satisfied by the old request.
        p.enterFocus();
        send(requests.length - 1, 'retired');
        p.returnFromFocus();
        TestBed.tick();
        TestBed.tick();
      }
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['other layout']);
      expect(p.scriptRuns()).toMatchObject([
        { item: { key: next.key, pineSource: next.pineSource }, values: next.values },
      ]);
      expect(p.workspaceScripts()).toMatchObject([
        { key: next.key, pineSource: next.pineSource, display: next.display, values: next.values },
      ]);
      expect(p.pinePauseRows()).toEqual([]);
      expect(p.workspace.markDirty).toHaveBeenCalledTimes(stage === 'confirmed restore' ? 1 : 0);
    },
  );

  for (const where of ['shared', 'both'] as const)
    it.each([
      'late same',
      'late newer',
      'early same',
      'early newer',
      'early failure',
      'late failure',
      'empty',
      'early empty',
      'before paint failure',
      'before paint same',
      'before paint newer',
      'new save',
      'new viewer',
      'removed pane',
      'new layout',
    ])(
      `checks one linked retry across a second Focus on the same series (${where}, %s)`,
      (stage) => {
        const { p, send, requests, runOnChart, trigger, reader, panels } =
          recoveringSavedScript(where);
        p.replayLimited = p.replayActive;
        send(0, 'first');
        if (where === 'both') expect(requests).toHaveLength(1);
        TestBed.tick();
        const n = requests.length;
        focusWithScripts(p, false);
        trigger('push');
        p.returnFromFocus();
        TestBed.tick();
        requests[n].error(new Error('unavailable'));
        TestBed.tick();
        const message = () => p.projectPanels()[0].scripts[0].error;
        expect(message()).toContain('Reload');
        p.resumePine();
        TestBed.tick();
        expect(requests).toHaveLength(n + 2);
        runOnChart.mockClear();
        // Detach the hosts and cancel their own reads as SplitPanelsController does.
        p.linked.pausePanelRuns();
        p.enterFocus();
        const failed = stage.includes('failure') || stage.includes('empty');
        const same = stage.endsWith('same');
        const reply = () => {
          if (stage.includes('empty')) requests[n + 1].complete();
          else if (failed) requests[n + 1].error(new Error('offline'));
          else send(n + 1, same ? 'first' : 'second');
          TestBed.tick();
        };
        if (stage.startsWith('early')) reply();
        if (stage === 'new viewer') reader.set('another');
        if (stage === 'new save') trigger('push');
        if (stage === 'new layout') replaceFocusedLayout(p);
        const count = runOnChart.mock.calls.length;
        p.returnFromFocus();
        expect(runOnChart).toHaveBeenCalledTimes(count);
        if (stage.startsWith('before paint')) reply();
        TestBed.tick();
        if (stage === 'removed pane') panels.set([]);
        if (!stage.startsWith('early') && !stage.startsWith('before paint')) reply();
        if (stage === 'new save') send(n + 2, 'newest');
        TestBed.tick();
        const calls = () =>
          runOnChart.mock.calls.map((c) => [c[0].pineSource, (c as unknown[])[1]]);
        if (stage === 'new layout' || stage === 'new viewer') {
          expect(calls()).toEqual(stage === 'new layout' ? [['other layout', 'EURUSD']] : []);
          expect(requests).toHaveLength(n + 2);
          return;
        }
        if (stage === 'removed pane') {
          expect(panels()).toEqual([]);
          expect(calls()).toEqual([['second', 'EURUSD']]);
          expect(requests).toHaveLength(n + 2);
          return;
        }
        if (failed) {
          expect.soft(p.pinePauseRows()).toEqual([]);
          expect.soft(message()).toContain('Reload');
          expect.soft(requests).toHaveLength(n + 2);
          expect(calls()).toEqual([]);
          p.resumePine();
          TestBed.tick();
          expect(requests).toHaveLength(n + 3);
          send(n + 2, 'newest');
          TestBed.tick();
        }
        const newer = failed || stage === 'new save';
        expect(requests).toHaveLength(n + (newer ? 3 : 2));
        const source = newer ? 'newest' : same ? 'first' : 'second';
        expect(message()).toBeNull();
        expect(p.scriptRuns()[0].item.pineSource).toBe(source);
        expect(panels()[0].scripts[0].item.pineSource).toBe(source);
        const expected = same ? [] : [[source, 'EURUSD']];
        if (where === 'both') expected.push([source, 'GBPUSD']);
        expect(calls().sort()).toEqual(expected);
        expect(p.pinePauseRows()).toEqual([]);
      },
    );

  for (const kind of ['indicator', 'strategy'] as const)
    it.each([
      'rejected',
      'connection',
      'accepted',
      'removed',
      'reader',
      'second rejected',
      'Focus pending',
      'Focus rejected',
      'Focus accepted',
      'Focus removed',
      'new layout',
    ])(`keeps the loaded ${kind} copy as fallback until Update succeeds (%s)`, (stage) => {
      const { p, runOnChart, send, reader } = recoveringSavedScript('main');
      send(0, 'first');
      TestBed.tick();
      p.removeScriptFromChart('mine:9');
      const key = 'editor:loaded';
      const original = item(key, kind, 'accepted');
      const values = { len: 24 },
        display = { precision: 4 };
      const first = new Subject<ChartScriptResult>();
      const update = new Subject<ChartScriptResult>();
      const foreign = new Subject<ChartScriptResult>();
      runOnChart.mockClear();
      runOnChart.mockReturnValueOnce(first);
      p.restorePine([{ ...original, values, display }]);
      p.editorKey.set(key);
      TestBed.tick();
      expect(first.observed).toBe(true);
      const submit = (source: string) => p.onEditorAdd({ source, kind, name: 'draft' });
      runOnChart.mockReturnValueOnce(update);
      submit('updated');
      expect(first.observed).toBe(false);
      expect(update.observed).toBe(true);
      expect(p.workspaceScripts()).toMatchObject([
        { key, pineSource: 'accepted', values, display },
      ]);
      const proposal = runOnChart.mock.calls.at(-1)![0];
      expect(proposal.key).toBe(key);
      if (stage === 'reader') reader.set('other');
      if (stage === 'removed') p.removeScriptFromChart(key);
      if (stage === 'new layout') {
        p.abortAllRuns('new layout');
        p.restorePine([{ ...item(key, kind, 'other layout'), values, display }]);
      }
      if (stage === 'second rejected') {
        runOnChart.mockReturnValueOnce(of(compileError(proposal)));
        submit('next proposal');
      }
      if (stage.startsWith('Focus')) {
        const depart = focusWithScripts(p, false);
        TestBed.runInInjectionContext(() => p.watchScriptSeries());
        TestBed.tick();
        runOnChart.mockReturnValueOnce(foreign);
        depart();
        expect(foreign.observed).toBe(true);
        if (stage === 'Focus accepted') foreign.next(ok(proposal));
        if (stage === 'Focus rejected') foreign.next(compileError(proposal));
        if (stage === 'Focus removed') p.removeScriptFromChart(key);
        TestBed.tick();
        const count = runOnChart.mock.calls.length;
        p.returnFromFocus();
        expect(runOnChart).toHaveBeenCalledTimes(count);
        TestBed.tick();
        TestBed.tick();
      }
      first.next(ok(original, ' retired'));
      first.complete();
      if (stage === 'connection') update.error(new Error('disconnected'));
      else {
        update.next(stage === 'rejected' ? compileError(proposal) : ok(proposal));
        update.complete();
      }
      foreign.next(ok(proposal, ' foreign'));
      foreign.complete();
      TestBed.tick();
      if (['reader', 'removed', 'Focus removed'].includes(stage)) {
        expect(p.scriptRuns()).toEqual([]);
        if (stage !== 'reader') expect(p.workspaceScripts()).toEqual([]);
        expect(runOnChart).toHaveBeenCalledTimes(stage === 'Focus removed' ? 3 : 2);
        return;
      }
      const text =
        stage === 'new layout'
          ? 'other layout'
          : stage === 'accepted' || stage === 'Focus accepted'
            ? 'updated'
            : 'accepted';
      expect(p.scriptRuns()).toMatchObject([
        { item: { key, pineSource: text }, values, display, symbol: 'EURUSD' },
      ]);
      expect(p.workspaceScripts()).toMatchObject([{ key, pineSource: text, values, display }]);
      expect(p.pendingScripts().size).toBe(0);
      expect(p.scriptRuns()[0].result.title).not.toMatch(/retired|foreign/);
      if (['rejected', 'connection', 'accepted'].includes(stage))
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
          stage === 'accepted' ? ['accepted', 'updated'] : ['accepted', 'updated', 'accepted'],
        );
    });

  it('keeps a returning pane confirmation with its number across an item copy and a layout load', () => {
    const { p, send, trigger, panels } = recoveringSavedScript('shared');
    send(0, 'first');
    TestBed.tick();
    Object.assign(p, {
      splitLayouts: [{ id: '2', panels: 1 }],
      setSplitLayout: vi.fn(),
      loadPanel: vi.fn(),
    });
    const definition = p.workspaceScripts();
    const load = () => {
      p.split.cancelReads = vi.fn();
      p.restoreSplit({ layout: '2' }, [
        { symbol: 'EURUSD', resolution: '60', scripts: definition },
      ]);
      panels.update(([panel]) => [{ ...panel, bars: [{ time: 1234 }], load: { kind: 'ready' } }]);
      return panels()[0].scripts[0];
    };
    const initial = load();
    focusWithScripts(p, false);
    trigger('push');
    p.returnFromFocus();
    TestBed.tick();
    const script = panels()[0].scripts[0];
    const copy = { ...script, item: { ...script.item } };
    const source = p.returningPaneSource(script);
    expect(source).toBeDefined();
    expect.soft(p.returningPaneSource(copy)).toBe(source);
    expect.soft(Number.isSafeInteger(initial.attachment)).toBe(true);
    expect(script.attachment).toBe(initial.attachment);
    const next = load();
    expect(p.returningPaneSource({ ...script, attachment: next.attachment })).toBeUndefined();
    expect(p.returningPaneSource(next)).toBeUndefined();
    expect(next.attachment).not.toBe(initial.attachment);
    send(1, 'later');
    TestBed.tick();
    expect(panels()[0].scripts[0].item.pineSource).toBe('first');
  });

  it.each(['changed inputs', 'failed main', 'current main'])(
    'never runs a superseded detached answer after the second Return (%s)',
    (stage) => {
      const { p, panels, send, requests, runOnChart, trigger } = recoveringSavedScript('shared');
      send(0, 'first');
      TestBed.tick();
      focusWithScripts(p, false);
      trigger('push');
      p.returnFromFocus();
      TestBed.tick();
      expect(requests).toHaveLength(2);
      p.linked.pausePanelRuns();
      p.enterFocus();
      TestBed.tick();
      expect(panels()).toEqual([]);
      send(1, 'earlier');
      TestBed.tick();
      expect(p.scriptRuns()[0].item.pineSource).toBe('earlier');
      const earlier = p.scriptRuns()[0].result;
      runOnChart.mockClear();
      const main = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(main);
      trigger('push');
      expect(requests).toHaveLength(3);
      send(2, 'newest');
      TestBed.tick();
      expect(main.observed).toBe(true);
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['newest']);
      p.returnFromFocus();
      expect(runOnChart).toHaveBeenCalledOnce();
      TestBed.tick();
      if (stage === 'changed inputs') {
        panels.update(([panel]) => [
          { ...panel, scripts: [{ ...panel.scripts[0], values: { len: 24 } }] },
        ]);
      } else if (stage === 'failed main') main.error(new Error('main unavailable'));
      else {
        main.next(ok(item('mine:9', 'indicator', 'newest')));
        main.complete();
      }
      TestBed.tick();
      TestBed.tick();
      const source = () => panels()[0].scripts[0].item.pineSource;
      const calls = () => runOnChart.mock.calls.map(([it]) => it.pineSource);
      expect.soft(calls()).not.toContain('earlier');
      const layers = () => p.linked.panelLayerMap().get('p') ?? [];
      expect
        .soft(layers().some((layer: { result: ChartScriptResult }) => layer.result === earlier))
        .toBe(false);
      expect.soft(requests).toHaveLength(3);
      expect.soft(source()).not.toBe('earlier');
      if (stage === 'failed main') {
        expect(p.scriptFailures().get('mine:9')?.message).toContain('main unavailable');
        expect.soft(source()).toBe('newest');
        expect.soft(layers()).toEqual([]);
        panels.update(([panel]) => [
          { ...panel, scripts: [{ ...panel.scripts[0], values: { len: 24 } }] },
        ]);
        TestBed.tick();
        TestBed.tick();
        expect.soft(calls()).toEqual(['newest', 'newest']);
        expect.soft(runOnChart.mock.calls.at(-1)?.at(3)).toEqual({ len: 24 });
        expect.soft(requests).toHaveLength(3);
        expect(source()).toBe('newest');
      }
      if (stage === 'changed inputs') {
        expect.soft(main.observed).toBe(true);
        expect.soft(calls()).toEqual(['newest', 'newest']);
        expect.soft(source()).toBe('newest');
        main.next(ok(item('mine:9', 'indicator', 'newest')));
        main.complete();
        TestBed.tick();
        expect(source()).toBe('newest');
      }
    },
  );

  it.each(['failure', 'success', 'new save'])(
    'keeps detached retry ownership on one numbered row without scheduling work (%s)',
    (stage) => {
      const { p, send, trigger, requests, panels, runOnChart } = recoveringSavedScript('shared');
      send(0, 'first');
      TestBed.tick();
      focusWithScripts(p, false);
      trigger('push');
      p.returnFromFocus();
      TestBed.tick();
      requests[1].error(new Error('unavailable'));
      TestBed.tick();
      const row = p.comparePanels()[0].scripts[0];
      const copied = { ...row, item: { ...row.item } };
      const other = { ...row, attachment: nextScriptAttachment() };
      expect(p.failedFocusMain(copied)).toBe(p.scriptRuns()[0]);
      expect(p.failedFocusMain(other)).toBeUndefined();
      const held = p.paneConfirmation(row);
      expect(held).toBe(p.paneConfirmation(copied));
      runOnChart.mockClear();
      delete row.confirmation;
      TestBed.tick();
      expect(p.paneConfirmation(row)).toBeUndefined();
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
      row.confirmation = held;
      TestBed.tick();
      expect(p.paneConfirmation(row)).toBe(held);
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
      const previous = held.retry;
      delete held.retry;
      TestBed.tick();
      expect(p.failedFocusMain(copied)).toBeUndefined();
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
      held.retry = previous;
      TestBed.tick();
      expect(p.failedFocusMain(copied)).toBe(p.scriptRuns()[0]);
      expect(p.failedFocusMain(other)).toBeUndefined();
      expect(requests).toHaveLength(2);
      expect(runOnChart).not.toHaveBeenCalled();
      p.resumePine();
      TestBed.tick();
      expect(requests).toHaveLength(3);
      p.enterFocus();
      TestBed.tick();
      expect(panels()).toEqual([]);
      if (stage === 'failure') requests[2].error(new Error('offline'));
      else if (stage === 'success') send(2, 'first');
      else {
        trigger('push');
        send(2, 'retired');
        send(3, 'first');
      }
      TestBed.tick();
      p.returnFromFocus();
      TestBed.tick();
      TestBed.tick();
      const returned = panels()[0].scripts[0];
      expect(returned.attachment).toBe(row.attachment);
      const retry = p.failedFocusMain({ ...returned, item: { ...returned.item } });
      expect(retry).toBe(stage === 'failure' ? p.scriptRuns()[0] : undefined);
      expect(p.failedFocusMain({ ...returned, attachment: other.attachment })).toBeUndefined();
      expect(runOnChart).not.toHaveBeenCalled();
      expect(requests).toHaveLength(stage === 'new save' ? 4 : 3);
    },
  );

  it.each([
    'before paint',
    'during run',
    'after error',
    'failed second',
    'undo before paint',
    'undo during run',
    'undo after error',
    'undo after save',
    'undo original',
    'remove',
  ])('keeps a later strategy when the returning replacement has no result yet (%s)', (stage) => {
    const { p, runOnChart, requests, chosen, values, display } = returnWithStrategy();
    const firstRun = new Subject<ChartScriptResult>();
    if (!stage.includes('before paint')) {
      runOnChart.mockReturnValueOnce(
        stage.includes('after error') ? of(compileError(chosen)) : firstRun,
      );
      TestBed.tick();
      TestBed.tick();
      expect(runOnChart.mock.calls.map(([it]) => it.key)).toEqual([chosen.key]);
      expect(p.scriptRuns()).toEqual([]);
    }
    const next = item('mine:11', 'strategy', 'last');
    if (stage === 'remove') p.removeScriptFromChart(chosen.key);
    else if (stage === 'undo original') p.undoReplace();
    else {
      if (stage === 'failed second') runOnChart.mockReturnValueOnce(of(compileError(next)));
      p.runScript(next, { len: 8 });
      if (stage === 'undo after save') p.onChartScriptChanged({ chartScriptId: 10 });
      if (stage.startsWith('undo')) p.undoReplace();
    }
    TestBed.tick();
    TestBed.tick();
    firstRun.next(ok(chosen, ' late'));
    firstRun.complete();
    TestBed.tick();
    if (stage === 'undo after save') {
      expect(requests).toHaveLength(2);
      requests[1].next({ ...chosen, pineSource: 'newest' });
      requests[1].complete();
      TestBed.tick();
    }
    if (stage === 'remove') {
      expect(p.workspaceScripts()).toEqual([]);
      expect(p.scriptRuns()).toEqual([]);
      return;
    }
    const restored = stage === 'failed second' || stage.startsWith('undo');
    const key = stage === 'undo original' ? 'mine:9' : restored ? chosen.key : next.key;
    expect(keys(p)).toEqual([key]);
    expect(p.workspaceScripts().map((s: { key: string }) => s.key)).toEqual([key]);
    expect(p.scriptRuns()[0].symbol).toBe('EURUSD');
    if (key === chosen.key) {
      expect(p.scriptRuns()[0]).toMatchObject({
        item: {
          key,
          pineSource: stage === 'undo after save' ? 'newest' : 'chosen',
          strategyProperties: chosen.strategyProperties,
        },
        values,
        display,
      });
      expect(p.workspaceScripts()).toMatchObject([{ key, values, display }]);
    }
    if (!restored) {
      expect(p.pendingScripts().has(chosen.key)).toBe(false);
      expect(p.scriptFailures().has(chosen.key)).toBe(false);
      expect(p.replacedNotice()?.previous.item.key).toBe(chosen.key);
    }
    expect(p.pinePauseRows()).toEqual([]);
  });

  it.each([
    'before paint',
    'pending',
    'landed',
    'first failed',
    'edit failed',
    'remove',
    'undo',
    'second strategy',
    'second Update',
    'reload',
  ])('keeps exactly one definition through Update on a returning strategy (%s)', (stage) => {
    const { p, chosen, values, display, runOnChart } = returnWithStrategy();
    const firstRun = new Subject<ChartScriptResult>();
    if (stage !== 'before paint') {
      runOnChart.mockReturnValueOnce(
        stage === 'first failed' ? of(compileError(chosen)) : firstRun,
      );
      TestBed.tick();
      TestBed.tick();
    }
    const reply = new Subject<ChartScriptResult>();
    p.editorKey.set(chosen.key);
    runOnChart.mockReturnValueOnce(reply);
    p.onEditorAdd({ source: 'strategy("edit")', kind: 'strategy', name: 'edit' });
    const edited = runOnChart.mock.calls.at(-1)![0];
    expect(edited.pineSource).toBe('strategy("edit")');
    expect(p.workspaceScripts()).toMatchObject([{ key: chosen.key, values, display }]);
    if (stage === 'remove') p.removeScriptFromChart(chosen.key);
    if (stage === 'undo') p.undoReplace();
    if (stage === 'landed' || stage === 'second strategy') firstRun.next(ok(chosen));
    if (stage === 'second strategy') p.runScript(item('mine:11', 'strategy', 'last'), { len: 8 });
    if (stage === 'second Update')
      p.onEditorAdd({ source: 'strategy("later")', kind: 'strategy', name: 'later' });
    reply.next(stage === 'edit failed' ? compileError(edited) : ok(edited));
    reply.complete();
    TestBed.tick();
    TestBed.tick();
    firstRun.next(ok(chosen, ' late'));
    firstRun.complete();
    TestBed.tick();
    if (stage === 'remove') {
      expect(p.workspaceScripts()).toEqual([]);
      expect(p.scriptRuns()).toEqual([]);
      return;
    }
    const [expected, text] =
      stage === 'undo'
        ? ['mine:9', 'original']
        : stage === 'second strategy'
          ? ['mine:11', 'last']
          : stage === 'edit failed'
            ? [chosen.key, 'chosen']
            : stage === 'second Update'
              ? [p.editorKey(), 'strategy("later")']
              : [edited.key, edited.pineSource];
    const layout = p.workspaceScripts();
    expect(keys(p)).toEqual([expected]);
    expect(layout).toMatchObject([{ key: expected, pineSource: text }]);
    expect(p.pendingScripts().size).toBe(0);
    if (stage === 'undo' || stage === 'second strategy') return;
    expect(p.scriptRuns()).toMatchObject([
      { item: { key: expected, pineSource: text }, symbol: 'EURUSD', values, display },
    ]);
    expect(layout).toMatchObject([{ values, display }]);
    if (stage === 'reload') {
      seedScriptAttachments(p, []);
      p.restorePine(JSON.parse(JSON.stringify(layout)));
      TestBed.tick();
      expect(p.scriptRuns()).toMatchObject([
        { item: { key: expected, pineSource: text }, values, display },
      ]);
      expect(p.workspaceScripts()).toEqual(layout);
    }
  });

  for (const before of [true, false])
    it.each([
      'accepted',
      'rejected',
      'connection',
      'removed',
      'new edit',
      'reject second',
      'strategy',
      'undo',
      'candle outage',
      'reader',
    ])(
      `keeps the last successful editor copy until its next Update succeeds (before paint=${before}, %s)`,
      (stage) => {
        const { p, requests, runOnChart, values, display, reader } = recoveringSavedScript(
          'main',
          false,
          true,
        );
        requests[0].next(item('mine:9', 'strategy', 'original'));
        requests[0].complete();
        TestBed.tick();
        focusWithScripts(p);
        TestBed.runInInjectionContext(() => p.watchScriptSeries());
        TestBed.tick();
        p.editorKey.set('mine:9');
        const submit = (source: string) =>
          p.onEditorAdd({ source, kind: 'strategy', name: 'copy' });
        submit('first copy');
        const chosen = p.scriptRuns()[0].item;
        expect(chosen.key).toMatch(/^editor:/);
        const stored = p.workspaceScripts();
        expect(stored).toMatchObject([
          { key: chosen.key, pineSource: 'first copy', values, display },
        ]);
        runOnChart.mockClear();
        p.returnFromFocus();
        const first = new Subject<ChartScriptResult>();
        if (!before) {
          runOnChart.mockReturnValueOnce(first);
          TestBed.tick();
          TestBed.tick();
          expect(first.observed).toBe(true);
        }
        const reply = new Subject<ChartScriptResult>();
        runOnChart.mockReturnValueOnce(reply);
        submit('proposed');
        const edit = runOnChart.mock.calls.at(-1)![0];
        expect(edit.key).toBe(chosen.key);
        expect(p.workspaceScripts()).toEqual(stored);
        if (stage === 'removed') p.removeScriptFromChart(edit.key);
        if (stage === 'reader') reader.set('other');
        if (stage === 'strategy' || stage === 'undo') {
          p.runScript(item('mine:11', 'strategy', 'last'), { len: 8 });
          if (stage === 'undo') p.undoReplace();
        }
        if (stage === 'new edit' || stage === 'reject second') {
          if (stage === 'reject second') runOnChart.mockReturnValueOnce(of(compileError(edit)));
          submit('final');
        }
        const candles = p.navigationReader;
        if (stage === 'candle outage') {
          p.navigationReader = () => null;
          p.suspendPine();
        }
        TestBed.tick();
        TestBed.tick();
        if (stage === 'candle outage') {
          p.navigationReader = candles;
          p.resumePine();
          TestBed.tick();
        }
        first.next(ok(chosen));
        first.complete();
        if (stage === 'connection') reply.error(new Error('failed'));
        else {
          reply.next(stage === 'rejected' ? compileError(edit) : ok(edit));
          reply.complete();
        }
        TestBed.tick();
        if (stage === 'reader' || stage === 'removed') {
          expect(p.scriptRuns()).toEqual([]);
          if (stage === 'removed') expect(p.workspaceScripts()).toEqual([]);
          return;
        }
        if (stage === 'strategy') {
          expect(keys(p)).toEqual(['mine:11']);
          return;
        }
        const source =
          stage === 'new edit'
            ? 'final'
            : ['accepted', 'candle outage'].includes(stage)
              ? 'proposed'
              : 'first copy';
        expect(p.scriptRuns()).toMatchObject([
          { item: { key: chosen.key, pineSource: source }, values, display, symbol: 'EURUSD' },
        ]);
        expect(p.workspaceScripts()).toMatchObject([
          { key: chosen.key, pineSource: source, values, display },
        ]);
        expect(p.pendingScripts().size).toBe(0);
        expect(p.pinePauseRows()).toEqual([]);
        if (stage === 'accepted')
          expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
            before ? ['proposed'] : ['first copy', 'proposed'],
          );
      },
    );

  for (const where of ['main', 'shared'] as const)
    it.each([
      'push',
      'reuse item',
      'reconnect',
      'early',
      'failure',
      'empty',
      'same text',
      'removed twice',
      'no new save',
    ])(`follows only the new attachment saved inside same-series Focus (${where}, %s)`, (stage) => {
      const { p, send, trigger, requests, runOnChart, values } = recoveringSavedScript(where);
      send(0, 'first');
      TestBed.tick();
      const original = p.scriptRuns()[0].item;
      focusWithScripts(p, false);
      if (stage === 'no new save') trigger('push');
      p.removeScriptFromChart(original.key);
      const chosen =
        stage === 'reuse item' || stage === 'no new save'
          ? original
          : item('mine:9', 'indicator', 're-added');
      p.runScript(chosen, values);
      if (stage !== 'no new save') trigger(stage === 'reconnect' ? 'reconnect' : 'push');
      if (stage === 'removed twice') p.removeScriptFromChart(chosen.key);
      expect(requests).toHaveLength(2);
      runOnChart.mockClear();
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      if (stage === 'early') send(1, 'newest');
      TestBed.tick();
      if (stage === 'failure') requests[1].error(new Error('offline'));
      else if (stage === 'empty') requests[1].complete();
      else if (stage !== 'early') send(1, stage === 'same text' ? chosen.pineSource! : 'newest');
      TestBed.tick();
      expect(requests).toHaveLength(2);
      const failed = ['failure', 'empty'].includes(stage);
      const unchanged = failed || stage === 'same text' || stage === 'no new save';
      const removed = stage === 'removed twice';
      const source = unchanged ? chosen.pineSource : 'newest';
      expect(p.scriptRuns().map((r: ChartScriptRun) => r.item.pineSource)).toEqual(
        removed ? [] : [source],
      );
      expect(p.workspaceScripts().map((r: { pineSource?: string }) => r.pineSource)).toEqual(
        removed ? [] : [source],
      );
      if (failed) {
        expect(p.pinePauseRows().join(' ')).not.toContain('reading the saved script');
        if (where === 'shared') expect(p.projectPanels()[0].scripts[0].error).toContain('Reload');
        return;
      }
      expect(p.pinePauseRows()).toEqual([]);
      if (where === 'shared' && (removed || stage === 'no new save')) {
        expect(p.comparePanels()[0].scripts[0].item.pineSource).toBe('newest');
      } else {
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
          unchanged || removed ? [] : ['newest'],
        );
        if (where === 'shared')
          expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
      }
    });

  it.each([
    'before switch',
    'after switch',
    'across switch',
    'same object',
    'remove twice',
    'new save',
    'late original',
    'temporary',
    'remove original',
    'replace then remove',
    'replace twice',
    'remove draft',
    'edit draft',
    'remove new draft',
    'Undo',
  ])(
    'returns the surviving script attachments and layout after a Focus symbol switch (%s)',
    (stage) => {
      const { p, runOnChart, requests, trigger } = recoveringSavedScript('main', false, true);
      const old = item('mine:9', 'strategy', 'old');
      const answer = (n: number, source: string) => {
        requests[n].next({ ...old, pineSource: source });
        requests[n].complete();
        TestBed.tick();
      };
      answer(0, 'old');
      const update = (source: string) => p.onEditorAdd({ source, kind: 'strategy', name: 'mine' });
      if (stage === 'remove draft' || stage === 'edit draft') {
        p.editorKey.set(old.key);
        update('draft');
      }
      const original = p.scriptRuns()[0].item;
      const depart = focusWithScripts(p, false);
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      const values = { len: 23 };
      const display = { precision: 4 };
      const reattach = () => {
        p.runScript(
          stage === 'same object' ? original : item(old.key, 'strategy', 'chosen'),
          values,
        );
        seedScriptAttachments(p, (rows: ChartScriptRun[]) => rows.map((r) => ({ ...r, display })));
      };
      const strategy = (key: string) => p.runScript(item(key, 'strategy', key), values);
      if (stage === 'before switch' || stage === 'across switch') p.removeScriptFromChart(old.key);
      if (stage === 'before switch') reattach();
      if (stage === 'replace then remove' || stage === 'replace twice') strategy('mine:10');
      if (stage === 'remove new draft') {
        p.editorKey.set(old.key);
        update('new draft');
      }
      TestBed.tick();
      depart();
      if (
        ['after switch', 'same object', 'remove twice', 'new save', 'late original'].includes(stage)
      ) {
        if (stage === 'late original') trigger('push');
        p.removeScriptFromChart(old.key);
        reattach();
        if (stage === 'new save') trigger('push');
        if (stage === 'remove twice') p.removeScriptFromChart(old.key);
      }
      if (stage === 'across switch') reattach();
      if (stage === 'remove original' || stage === 'remove draft')
        p.removeScriptFromChart(original.key);
      if (stage === 'replace then remove' || stage === 'remove new draft')
        p.removeScriptFromChart(p.scriptRuns()[0].item.key);
      if (stage === 'replace twice') strategy('mine:11');
      if (stage === 'edit draft') update('changed draft');
      if (stage === 'Undo') {
        strategy('mine:12');
        p.undoReplace();
      }
      if (stage === 'temporary') p.runScript(item('mine:13', 'indicator', 'other symbol'), {});
      const expected = p.workspaceScripts();
      if (stage === 'temporary')
        expect(expected).toContainEqual(expect.objectContaining({ key: 'mine:13' }));
      TestBed.tick();
      runOnChart.mockClear();
      p.returnFromFocus();
      expect(runOnChart).not.toHaveBeenCalled();
      expect.soft(p.workspaceScripts()).toEqual(expected);
      TestBed.tick();
      TestBed.tick();
      if (stage === 'new save' || stage === 'late original') {
        expect(requests).toHaveLength(2);
        answer(1, 'latest');
      }
      if (stage === 'new save') expected[0].pineSource = 'latest';
      expect(p.workspaceScripts()).toEqual(expected);
      expect(keys(p)).toEqual(
        stage === 'temporary' ? [old.key, 'mine:13'] : expected.map((w: { key: string }) => w.key),
      );
      expect(p.scriptRuns().every((r: ChartScriptRun) => r.symbol === 'EURUSD')).toBe(true);
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
        [
          'after switch',
          'across switch',
          'same object',
          'new save',
          'late original',
          'replace twice',
          'edit draft',
        ].includes(stage)
          ? [expected[0].pineSource]
          : stage === 'temporary'
            ? ['other symbol']
            : [],
      );
      expect(p.pinePauseRows()).toEqual([]);
    },
  );

  for (const where of ['main', 'shared'] as const)
    it.each([
      'failure before',
      'failure before paint',
      'failure after',
      'empty before',
      'empty after',
      'retry same',
      'later save',
      'revoked',
      'removed',
    ])(
      `keeps a live indicator running after an unread same-series Focus save (${where}, %s)`,
      (stage) => {
        vi.useFakeTimers();
        const { p, requests, runOnChart, trigger, send, permissions } = recoveringSavedScript(
          where,
          true,
        );
        send(0, 'first');
        TestBed.tick();
        TestBed.runInInjectionContext(() => p.watchLivePine());
        TestBed.tick();
        focusWithScripts(p, false);
        trigger('push');
        runOnChart.mockClear();
        const fail = () =>
          stage.startsWith('empty')
            ? requests[1].complete()
            : requests[1].error(new Error('offline'));
        if (stage.endsWith('before')) fail();
        p.returnFromFocus();
        if (stage === 'failure before paint') fail();
        TestBed.tick();
        if (!stage.includes('before')) fail();
        TestBed.tick();
        expect(runOnChart).not.toHaveBeenCalled();
        expect.soft(requests).toHaveLength(2);
        const error = () => p.projectPanels()[0].scripts[0].error;
        if (where === 'shared') expect.soft(error()).toContain('Reload');
        if (stage === 'removed') p.removeScriptFromChart('mine:9');
        if (stage === 'revoked') permissions.set([]);
        TestBed.tick();
        p.bars.set([{ time: 1000, open: 1, low: 1, high: 2, close: 2 }]);
        TestBed.tick();
        vi.advanceTimersByTime(6000);
        TestBed.tick();
        if (stage === 'removed' || stage === 'revoked') {
          expect(runOnChart).not.toHaveBeenCalled();
          return;
        }
        expect(p.pinePauseRows()).toEqual([]);
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['first']);
        expect(p.canRestartScript(p.scriptRuns()[0])).toBe(true);
        if (where === 'shared') {
          expect(error()).toContain('Reload');
          expect(p.linked.panelLayerMap().get('p')).toEqual([]);
        }
        if (stage === 'later save') trigger('push');
        else if (where === 'shared') p.resumePine();
        else return;
        TestBed.tick();
        expect(requests).toHaveLength(3);
        const same = stage === 'retry same';
        send(2, same ? 'first' : 'second');
        TestBed.tick();
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
          same ? ['first'] : ['first', 'second'],
        );
        if (where === 'shared') {
          expect(error()).toBeNull();
          expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
        }
      },
    );

  it.each(['early', 'late', 'empty', 'retry', 'second failure', 'changed inputs', 'push'])(
    'keeps the independent Focus pane retryable when its shared detail fails (%s)',
    (stage) => {
      vi.useFakeTimers();
      const { p, requests, send, trigger, runOnChart, panels } = recoveringSavedScript(
        'both',
        true,
      );
      p.replayLimited = p.replayActive;
      send(0, 'first');
      expect(requests).toHaveLength(1);
      TestBed.tick();
      TestBed.runInInjectionContext(() => p.watchLivePine());
      focusWithScripts(p, false);
      trigger('push');
      runOnChart.mockClear();
      if (stage === 'early') requests[1].error(new Error('offline'));
      p.returnFromFocus();
      TestBed.tick();
      if (stage === 'empty') requests[1].complete();
      else if (stage !== 'early') requests[1].error(new Error('offline'));
      TestBed.tick();
      if (stage === 'changed inputs')
        panels.update((list) =>
          list.map((panel) => ({
            ...panel,
            scripts: panel.scripts.map((s) => ({ ...s, values: { len: 7 } })),
          })),
        );
      p.bars.set([{ time: 1000, open: 1, high: 2, low: 1, close: 2 }]);
      TestBed.tick();
      vi.advanceTimersByTime(6000);
      TestBed.tick();
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['first']);
      expect(requests).toHaveLength(2);
      const error = () => p.projectPanels()[0].scripts[0].error;
      expect(error()).toContain('Reload');
      if (stage === 'push') trigger('push');
      else p.resumePine();
      expect(requests).toHaveLength(3);
      if (stage === 'second failure') {
        requests[2].error(new Error('offline'));
        TestBed.tick();
        expect(error()).toContain('Reload');
        expect(p.pinePauseRows()).toEqual([]);
        p.resumePine();
        expect(requests).toHaveLength(4);
      }
      send(requests.length - 1, 'latest');
      TestBed.tick();
      expect(error()).toBeNull();
      expect(
        runOnChart.mock.calls
          .slice(1)
          .map((c) => [c[0].pineSource, (c as unknown[])[1], (c as unknown[])[3]])
          .sort(),
      ).toEqual([
        ['latest', 'EURUSD', { len: 14 }],
        ['latest', 'GBPUSD', { len: stage === 'changed inputs' ? 7 : 8 }],
      ]);
    },
  );

  for (const where of ['main', 'shared'] as const)
    it.each([
      'save before paint',
      'save after paint',
      'reconnect after paint',
      'confirm newer',
      'first price',
      'changed grant',
    ])(
      `checks only the newest same-series save across the Return render (${where}, %s)`,
      (stage) => {
        vi.useFakeTimers();
        const { p, runOnChart, send, requests, permissions } = recoveringSavedScript(where, true);
        send(0, 'first');
        TestBed.tick();
        TestBed.runInInjectionContext(() => p.watchLivePine());
        focusWithScripts(p, false);
        const push = () => p.onChartScriptChanged({ chartScriptId: 9 });
        push();
        runOnChart.mockClear();
        p.returnFromFocus();
        if (stage !== 'save before paint') TestBed.tick();
        if (stage === 'reconnect after paint') p.recheckSavedScripts();
        else if (stage !== 'first price') push();
        TestBed.tick();
        const tick = () => {
          p.bars.set([{ time: 2000, open: 1, low: 1, high: 2, close: 2 }]);
          TestBed.tick();
          vi.advanceTimersByTime(6000);
          TestBed.tick();
        };
        if (stage === 'first price') {
          tick();
          if (where === 'main')
            expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['first']);
          send(1, 'second');
          TestBed.tick();
          expect(p.scriptRuns()[0].item.pineSource).toBe('second');
          return;
        }
        if (stage === 'changed grant') permissions.set([]);
        send(1, 'stale');
        TestBed.tick();
        expect(requests).toHaveLength(3);
        if (stage === 'confirm newer') send(2, 'first');
        else requests[2].error(new Error('offline'));
        TestBed.tick();
        expect(runOnChart).not.toHaveBeenCalled();
        tick();
        if (stage === 'changed grant') {
          expect(runOnChart).not.toHaveBeenCalled();
          return;
        }
        expect(p.pinePauseRows()).toEqual([]);
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['first']);
        if (where === 'shared') {
          const error = p.projectPanels()[0].scripts[0].error;
          if (stage === 'confirm newer') expect(error).toBeNull();
          else expect(error).toContain('Reload');
        }
      },
    );

  it.each([
    'first close',
    'exit',
    'replacement first',
    'original first',
    'failure',
    'Undo',
    'remove',
    'revoke',
    'viewer',
    'new save',
    'undo original',
  ])('honours a later strategy through the returning chart’s first replay close (%s)', (stage) => {
    vi.useFakeTimers();
    const { p, runOnChart, chosen, requests, values, display, reader, permissions } =
      returnWithStrategy();
    const open = Date.UTC(2026, 8, 1);
    p.replayingTrade = signal(false);
    p.replayActive.set(true);
    p.displayBars.set([]);
    TestBed.runInInjectionContext(() => p.watchReplayRuns());
    TestBed.tick();
    TestBed.tick();
    const next = item('mine:11', 'strategy', 'next');
    const replacing = ['replacement first', 'original first', 'failure', 'Undo'].includes(stage);
    if (replacing) p.runScript(next, { len: 11 });
    if (stage === 'remove') p.removeScriptFromChart(chosen.key);
    if (stage === 'revoke') permissions.set([]);
    if (stage === 'viewer') reader.set('other');
    if (stage === 'new save') p.onChartScriptChanged({ chartScriptId: 10 });
    if (stage === 'undo original') p.undoReplace();
    TestBed.tick();
    if (stage === 'new save') {
      requests[1].next({ ...chosen, pineSource: 'latest' });
      requests[1].complete();
      TestBed.tick();
    }
    expect(runOnChart).not.toHaveBeenCalled();
    const first = new Subject<ChartScriptResult>();
    const second = new Subject<ChartScriptResult>();
    if (replacing)
      runOnChart.mockImplementationOnce(() => first).mockImplementationOnce(() => second);
    if (stage === 'exit') p.replayActive.set(false);
    else p.displayBars.set([{ time: open }]);
    TestBed.tick();
    if (stage === 'remove' || stage === 'viewer' || stage === 'revoke') {
      expect(runOnChart).not.toHaveBeenCalled();
      return;
    }
    if (replacing) {
      expect(runOnChart.mock.calls.map(([it]) => it.key)).toEqual([chosen.key, next.key]);
      if (stage === 'original first') first.next(ok(chosen));
      second.next(stage === 'failure' ? compileError(next) : ok(next));
      second.complete();
      first.next(ok(chosen, ' late'));
      first.complete();
      TestBed.tick();
      if (stage !== 'failure') expect(p.replacedNotice()?.previous.item.key).toBe(chosen.key);
      if (stage === 'Undo') p.undoReplace();
    }
    TestBed.tick();
    vi.advanceTimersByTime(5000);
    TestBed.tick();
    const winner =
      replacing && !['failure', 'Undo'].includes(stage)
        ? next.key
        : stage === 'undo original'
          ? 'mine:9'
          : chosen.key;
    expect(keys(p)).toEqual([winner]);
    expect(p.workspaceScripts().map((w: { key: string }) => w.key)).toEqual([winner]);
    if (winner === chosen.key)
      expect(p.scriptRuns()[0]).toMatchObject({
        item: { pineSource: stage === 'new save' ? 'latest' : 'chosen' },
        values,
        display,
      });
    expect(runOnChart).toHaveBeenCalledTimes(replacing ? (stage === 'Undo' ? 3 : 2) : 1);
    for (let i = 0; i < runOnChart.mock.calls.length; i++) {
      expect(optsOf(runOnChart, i).toMs).toBe(stage === 'exit' ? null : open + 3600000);
    }
  });

  for (const switched of [false, true])
    it.each([
      'accepted',
      'rejected',
      'edit accepted',
      'edit rejected',
      'edit then remove',
      'later first',
      'earlier first',
      'later fails',
      'Undo',
      'later editor',
      'different viewer',
      'indicator',
      'busy',
      'second before Return',
    ])(
      `handles competing first runs still pending at Focus Return (switched=${switched}, %s)`,
      (stage) => {
        vi.useFakeTimers();
        const { p, requests, runOnChart, values, display, reader } = recoveringSavedScript(
          'main',
          false,
          true,
        );
        const initial = item('mine:9', 'strategy', 'original');
        requests[0].next(initial);
        requests[0].complete();
        TestBed.tick();
        const stored = p.workspaceScripts();
        focusWithScripts(p, switched);
        TestBed.runInInjectionContext(() => p.watchScriptSeries());
        TestBed.tick();
        const earlier = new Subject<ChartScriptResult>(),
          later = new Subject<ChartScriptResult>();
        const chosen = item('mine:10', 'strategy', 'chosen');
        const next = item('mine:11', 'strategy', 'last');
        runOnChart.mockReturnValueOnce(earlier);
        const edit = stage.startsWith('edit');
        p.editorKey.set(initial.key);
        if (edit) p.onEditorAdd({ source: 'edited', kind: 'strategy', name: 'draft' });
        else p.runScript(chosen, { len: 22 });
        const requested = runOnChart.mock.calls.at(-1)![0];
        if (stage === 'busy') earlier.error(new ScriptingApiError('busy', '-429', null, 200, 1500));
        if (stage === 'second before Return') p.runScript(next, { len: 8 });
        const restarted = switched && !edit && stage !== 'second before Return';
        const originalReply = restarted ? new Subject<ChartScriptResult>() : earlier;
        if (restarted) runOnChart.mockReturnValueOnce(originalReply);
        runOnChart.mockClear();
        p.returnFromFocus();
        expect(runOnChart).not.toHaveBeenCalled();
        if (stage !== 'second before Return') expect(p.workspaceScripts()).toEqual(stored);
        TestBed.tick();
        TestBed.tick();
        if (restarted) {
          expect(runOnChart).toHaveBeenCalledTimes(1);
          expect(runOnChart.mock.calls[0].slice(1, 3)).toEqual(['EURUSD', '60']);
          expect(earlier.observed).toBe(false);
          earlier.next(ok(requested, 'foreign'));
          earlier.complete();
          expect(p.workspaceScripts()).toEqual(stored);
        }
        const competing = ['later first', 'earlier first', 'later fails', 'Undo', 'busy'].includes(
          stage,
        );
        if (competing) {
          runOnChart.mockReturnValueOnce(later);
          p.runScript(next, { len: 8 });
        }
        if (stage === 'edit then remove') p.removeScriptFromChart(initial.key);
        if (stage === 'different viewer') reader.set('other');
        if (stage === 'later editor')
          p.onEditorAdd({ source: 'last edit', kind: 'strategy', name: 'draft' });
        if (stage === 'indicator') p.runScript(item('mine:12', 'indicator', 'extra'), {});
        if (stage === 'earlier first') originalReply.next(ok(requested));
        if (competing) {
          later.next(stage === 'later fails' ? compileError(next) : ok(next));
          later.complete();
        }
        if (stage === 'Undo') p.undoReplace();
        originalReply.next(
          stage.includes('rejected') ? compileError(requested) : ok(requested, ' first reply'),
        );
        originalReply.complete();
        TestBed.tick();
        vi.advanceTimersByTime(6000);
        TestBed.tick();
        if (stage === 'different viewer') {
          expect(p.scriptRuns().every((r: ChartScriptRun) => !p.canRestartScript(r))).toBe(true);
          expect(runOnChart).toHaveBeenCalledTimes(restarted ? 1 : 0);
          return;
        }
        const latest =
          stage === 'later editor'
            ? 'last edit'
            : stage === 'second before Return' ||
                (competing && stage !== 'later fails' && stage !== 'Undo')
              ? 'last'
              : stage === 'edit then remove'
                ? null
                : (switched && edit) || stage.includes('rejected') || stage === 'Undo'
                  ? 'original'
                  : edit
                    ? 'edited'
                    : 'chosen';
        const rows = p.scriptRuns().filter((r: ChartScriptRun) => r.item.kind === 'strategy');
        expect(rows.map((r: ChartScriptRun) => r.item.pineSource)).toEqual(latest ? [latest] : []);
        expect(
          p
            .workspaceScripts()
            .filter((w: { kind: string }) => w.kind === 'strategy')
            .map((w: { pineSource: string }) => w.pineSource),
        ).toEqual(latest ? [latest] : []);
        if (latest)
          expect(rows[0]).toMatchObject({
            symbol: 'EURUSD',
            values: latest === 'last' ? { len: 8 } : latest === 'chosen' ? { len: 22 } : values,
            ...(['original', 'edited', 'last edit'].includes(latest) ? { display } : {}),
          });
        if (stage === 'indicator') expect(keys(p)).toContain('mine:12');
        if (stage === 'rejected') {
          // PC-05 retains a failed first run on its own chip for correction.
          expect(p.pendingScripts().get(requested.key)).toMatchObject({
            item: requested,
            values: { len: 22 },
          });
          expect(p.scriptFailures().get(requested.key)).toMatchObject({
            kind: 'error',
            scriptError: true,
          });
          p.removeScriptFromChart(requested.key);
          expect(p.workspaceScripts()).toEqual(stored);
        }
        expect(p.pendingScripts().has(requested.key)).toBe(false);
        expect(p.pinePauseRows()).toEqual([]);
      },
    );

  it.each([
    'before leaving',
    'reading',
    'running',
    'landed',
    'failed',
    'echo',
    'removed',
    'new grant',
    'newer',
    'original pending',
    'no save',
  ])('remembers the saved strategy that joined the original series during Focus (%s)', (stage) => {
    const { p, requests, runOnChart, permissions } = recoveringSavedScript('main', false, true);
    const key = 'mine:10';
    const strategy = (s: string) => item(key, 'strategy', s);
    const answer = (index: number, text: string) => {
      requests[index].next(strategy(text));
      requests[index].complete();
      TestBed.tick();
    };
    requests[0].next(item('mine:9', 'strategy', 'original'));
    requests[0].complete();
    TestBed.tick();
    const depart = focusWithScripts(p, false);
    TestBed.runInInjectionContext(() => p.watchScriptSeries());
    TestBed.tick();
    const values = { len: 28 };
    p.runScript(strategy('choice'), values);
    TestBed.tick();
    const push = () => p.onChartScriptChanged({ chartScriptId: 10 });
    if (stage === 'before leaving' || stage === 'original pending') push();
    if (stage === 'before leaving') answer(1, 'second');
    depart();
    const later = new Subject<ChartScriptResult>();
    if (!['before leaving', 'original pending', 'no save'].includes(stage)) push();
    if (stage === 'running') runOnChart.mockReturnValueOnce(later);
    if (stage === 'failed') runOnChart.mockReturnValueOnce(of(compileError(strategy('second'))));
    if (['running', 'landed', 'failed', 'newer', 'removed', 'new grant', 'echo'].includes(stage))
      answer(1, stage === 'echo' ? 'choice' : 'second');
    if (stage === 'newer') push();
    if (stage === 'removed') p.removeScriptFromChart(key);
    if (stage === 'new grant') permissions.set([]);
    TestBed.tick();
    runOnChart.mockClear();
    p.returnFromFocus();
    expect(runOnChart).not.toHaveBeenCalled();
    TestBed.tick();
    TestBed.tick();
    if (stage === 'new grant') {
      expect(runOnChart).not.toHaveBeenCalled();
      permissions.set([Permission.AccessViewer]);
      TestBed.tick();
    }
    if (['reading', 'original pending'].includes(stage)) answer(1, 'second');
    if (stage === 'newer' || stage === 'new grant') {
      expect(requests).toHaveLength(3);
      answer(2, 'third');
    }
    later.next(ok(strategy('second'), ' foreign'));
    later.complete();
    TestBed.tick();
    if (stage === 'removed') {
      expect(p.workspaceScripts()).toEqual([]);
      expect(p.scriptRuns()).toEqual([]);
      return;
    }
    const text = ['echo', 'no save'].includes(stage)
      ? 'choice'
      : ['newer', 'new grant'].includes(stage)
        ? 'third'
        : 'second';
    expect(p.scriptRuns()).toMatchObject([
      { item: { key, pineSource: text }, symbol: 'EURUSD', values },
    ]);
    expect(p.workspaceScripts()).toMatchObject([{ key, pineSource: text, values }]);
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
      ['echo', 'no save', 'before leaving'].includes(stage) ? [] : [text],
    );
    expect(requests).toHaveLength(stage === 'no save' ? 1 : text === 'third' ? 3 : 2);
    expect(p.pinePauseRows()).toEqual([]);
  });

  for (const where of ['main', 'shared'] as const)
    it.each(['pending', 'already read', 'same item', 'new push', 'read failed', 'removed again'])(
      `leaves a pre-switch reattachment independent of a retired save (${where}, %s)`,
      (stage) => {
        const { p, send, requests, values, trigger, runOnChart } = recoveringSavedScript(where);
        send(0, 'first');
        TestBed.tick();
        const previous = p.scriptRuns()[0].item;
        const depart = focusWithScripts(p, false);
        TestBed.runInInjectionContext(() => p.watchScriptSeries());
        TestBed.tick();
        trigger('push');
        if (stage === 'already read') {
          send(1, 'old save');
          TestBed.tick();
        }
        p.removeScriptFromChart(previous.key);
        const chosen = stage === 'same item' ? previous : item('mine:9', 'indicator', 'chosen');
        p.runScript(chosen, values);
        TestBed.tick();
        const held = p.scriptRuns()[0].result;
        depart();
        if (stage === 'new push') trigger('push');
        if (stage === 'removed again') p.removeScriptFromChart(previous.key);
        runOnChart.mockClear();
        p.returnFromFocus();
        TestBed.tick();
        if (stage === 'read failed') requests[1].error(new Error('offline'));
        else if (stage !== 'already read') send(1, 'old save');
        if (stage === 'new push') send(2, 'new save');
        TestBed.tick();
        const source = stage === 'new push' ? 'new save' : chosen.pineSource;
        expect(p.pinePauseRows()).toEqual([]);
        expect(p.scriptRuns().map((r: ChartScriptRun) => r.item.pineSource)).toEqual(
          stage === 'removed again' ? [] : [source],
        );
        expect(p.workspaceScripts().map((w: { pineSource: string }) => w.pineSource)).toEqual(
          stage === 'removed again' ? [] : [source],
        );
        if (!['removed again', 'new push'].includes(stage))
          expect(p.scriptRuns()[0].result).toBe(held);
        if (where === 'shared' && stage !== 'read failed')
          expect(p.comparePanels()[0].scripts[0].item.pineSource).toBe(
            stage === 'new push' ? 'new save' : 'old save',
          );
        expect(requests).toHaveLength(stage === 'new push' ? 3 : 2);
      },
    );

  it('keeps a withheld result hidden on Return during a verified permission recovery', () => {
    const { p, send, runOnChart } = recoveringSavedScript('main');
    const withheld = p.scriptRuns()[0];
    runOnChart.mockReturnValueOnce(new Subject<ChartScriptResult>());
    send(0, 'second');
    TestBed.tick();
    expect(p.beforeSave(withheld)).toBe(false);
    focusWithScripts(p);
    runOnChart.mockReturnValueOnce(new Subject<ChartScriptResult>());
    p.returnFromFocus();
    TestBed.tick();
    expect(p.beforeSave(withheld)).toBe(false);
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['second', 'second']);
  });

  it.each(['running', 'failed', 'push while away', 'other reader', 'reconnect'])(
    'restores verified strategy text and settings on Undo (%s)',
    (stage) => {
      const { p, requests, runOnChart, trigger, reader, values, display } = recoveringSavedScript(
        'main',
        false,
        true,
      );
      const script = (text: string) => item('mine:9', 'strategy', text);
      const answer = (i: number, text: string) => {
        requests[i].next(script(text));
        requests[i].complete();
        TestBed.tick();
      };
      answer(0, 'first');
      const properties = { initialCapital: 24000, pyramiding: 2 };
      p.scriptRuns()[0].item.strategyProperties = properties;
      const result = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(result);
      trigger('push');
      answer(1, 'second');
      if (stage === 'failed') result.error(new Error('Disconnected'));
      p.runScript(item('mine:10', 'strategy'), {});
      TestBed.tick();
      expect(p.replacedNotice()).toBeTruthy();
      runOnChart.mockClear();
      const away = stage === 'push while away' || stage === 'reconnect';
      if (away) trigger(stage === 'reconnect' ? 'reconnect' : 'push');
      if (stage === 'other reader') reader.set('two');
      p.undoReplace();
      TestBed.tick();
      if (stage === 'other reader') {
        expect(runOnChart).not.toHaveBeenCalled();
        return;
      }
      if (away) {
        expect(runOnChart).not.toHaveBeenCalled();
        // Reconnect also checks the replacing strategy before Undo.
        const index = stage === 'reconnect' ? 3 : 2;
        expect(requests).toHaveLength(index + 1);
        answer(index, 'third');
      }
      expect(runOnChart).toHaveBeenCalledTimes(1);
      expect(p.scriptRuns()[0]).toMatchObject({
        item: { pineSource: away ? 'third' : 'second', strategyProperties: properties },
        display,
        values,
      });
    },
  );

  it.each(['changed', 'identical', 'push', 'removed', 'new inputs', 'refused', 'running'])(
    'shares only a fresh main result after the saved-script grant returns (%s)',
    (stage) => {
      const { p, requests, panels, send, trigger, runOnChart, values } =
        recoveringSavedScript('shared');
      const layers = () => p.linked.panelLayerMap().get('p');
      const visible = () => p.projectPanels()[0].scripts[0];
      const hidden = () => {
        expect.soft(layers()).toEqual([]);
        expect.soft(visible().item.pineSource).toBeUndefined();
        expect.soft(visible().values).toEqual({});
      };
      hidden();
      expect(requests).toHaveLength(1);
      if (stage === 'push') {
        trigger('push');
        expect(requests[0].observed).toBe(false);
        expect(requests).toHaveLength(2);
      }
      if (stage === 'refused') {
        requests[0].error(new ScriptingApiError('Missing', '-14'));
        TestBed.tick();
        hidden();
        expect(requests).toHaveLength(1);
        expect(runOnChart).not.toHaveBeenCalled();
        return;
      }
      if (stage === 'removed') {
        p.removeScriptFromChart('mine:9');
        expect(requests).toHaveLength(1);
        expect(requests[0].observed).toBe(false);
      }
      if (stage === 'new inputs') {
        panels.update(([panel]) => [
          { ...panel, scripts: [{ ...panel.scripts[0], values: { len: 8 } }] },
        ]);
      }
      TestBed.tick();
      const separate = stage === 'removed' || stage === 'new inputs';
      expect(requests).toHaveLength(stage === 'push' || stage === 'removed' ? 2 : 1);
      if (stage === 'new inputs') expect(requests[0].observed).toBe(true);
      if (stage === 'removed') expect(requests[0].observed).toBe(false);
      const text = stage === 'identical' ? '// mine:9' : 'plot(low)';
      const result = new Subject<ChartScriptResult>();
      if (stage === 'running') runOnChart.mockReturnValueOnce(result);
      send(stage === 'push' ? 1 : 0, text);
      if (stage === 'removed') send(1, text);
      TestBed.tick();
      if (stage === 'running') {
        hidden();
        result.next(ok(item('mine:9', 'indicator', text)));
        result.complete();
        TestBed.tick();
      }
      expect(requests).toHaveLength(stage === 'push' || stage === 'removed' ? 2 : 1);
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
        stage === 'new inputs' ? [text, text] : [text],
      );
      expect(visible()).toMatchObject({
        item: { pineSource: text },
        error: null,
        values: stage === 'new inputs' ? { len: 8 } : values,
      });
      expect(layers()).toHaveLength(1);
      if (separate) expect(layers()[0].result).toBe(visible().result);
      else expect(layers()[0].result).toBe(p.scriptRuns()[0].result);
    },
  );

  it.each(['granted', 'denied', 'running', 'failed', 'Reload', 'other reader', 'flag off'])(
    'keeps unverified saved results out of main plots, logs and quiet runs (%s)',
    (stage) => {
      const { p, reader, permissions, requests, send, runOnChart } = recoveringSavedScript('main');
      p.barsFor.set({ symbol: p.symbol(), resolution: p.resolution() });
      p.scriptsUnavailable = () => null;
      p.replayLimited = () => false;
      p.knownRun = () => true;
      p.dock = { logsRun: () => p.scriptRuns()[0] };
      const layers = computed(() => p.pineLayers());
      const logs = computed(() => p.currentLogsRun());
      const old = p.scriptRuns()[0];
      const first = new Subject<ChartScriptResult>();
      if (stage === 'denied') permissions.set([]);
      if (stage === 'other reader') reader.set('next');
      if (stage === 'flag off') p.readability = false;
      if (stage === 'running') {
        runOnChart.mockReturnValueOnce(first);
        send(0, 'plot(low)');
      }
      if (stage === 'failed' || stage === 'Reload') requests[0].error(new Error('unavailable'));
      if (stage === 'Reload') p.resumePine();
      TestBed.tick();
      if (stage === 'flag off') {
        expect(layers()[0].result).toBe(old.result);
        expect(logs()).toBe(old);
        return;
      }
      expect.soft(layers()).toEqual([]);
      expect.soft(logs()).toBeNull();
      if (stage !== 'running') {
        p.rerunQuietly('mine:9', p.runScheduler.begin('mine:9'));
        expect.soft(runOnChart).not.toHaveBeenCalled();
      }
      if (['denied', 'other reader', 'failed'].includes(stage)) return;
      if (stage === 'running') {
        first.next(ok(item('mine:9', 'indicator', 'plot(low)')));
        first.complete();
      } else send(requests.length - 1, 'plot(low)');
      TestBed.tick();
      expect(layers()).toHaveLength(1);
      expect(layers()[0].result).not.toBe(old.result);
      expect(logs()?.item.pineSource).toBe('plot(low)');
      expect(runOnChart).toHaveBeenCalledOnce();
    },
  );

  it.each([
    'changed',
    'identical',
    'reverted',
    'first finished',
    'failure',
    'different series',
    'new grant',
    'push after landing',
  ])('keeps matching panes in sync through a push during the first calculation (%s)', (stage) => {
    const { p, requests, panels, permissions, send, trigger, runOnChart, values, display } =
      recoveringSavedScript('shared');
    const first = new Subject<ChartScriptResult>();
    const original = 'plot(low)';
    const newest =
      stage === 'identical' ? original : stage === 'reverted' ? '// mine:9' : 'plot(high)';
    runOnChart.mockReturnValueOnce(first);
    send(0, original);
    TestBed.tick();
    expect(p.linked.panelLayerMap().get('p')).toEqual([]);
    const finish = () => {
      first.next(ok(item('mine:9', 'indicator', original)));
      first.complete();
      TestBed.tick();
    };
    if (stage === 'push after landing') finish();
    trigger('push');
    expect(requests).toHaveLength(2);
    if (stage === 'new grant') {
      permissions.set([]);
      TestBed.tick();
      expect(first.observed).toBe(false);
      permissions.set([Permission.AccessViewer]);
      TestBed.tick();
      expect(requests).toHaveLength(3);
      send(1, 'stale');
    }
    if (stage === 'failure') first.error(new Error('interrupted'));
    if (stage === 'first finished') finish();
    if (stage === 'different series') {
      panels.update(([panel]) => [{ ...panel, symbol: 'USDJPY' }]);
      TestBed.tick();
      expect(requests).toHaveLength(2);
      expect(requests[1].observed).toBe(true);
    }
    send(stage === 'new grant' ? 2 : 1, newest);
    TestBed.tick();
    if (stage === 'different series') {
      expect(requests).toHaveLength(2);
      expect(
        runOnChart.mock.calls
          .slice(1)
          .map((call) => (call as unknown[])[1])
          .sort(),
      ).toEqual(['EURUSD', 'USDJPY']);
    }
    expect(first.observed).toBe(stage === 'identical');
    finish();
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
      stage === 'identical'
        ? [original]
        : stage === 'different series'
          ? [original, newest, newest]
          : [original, newest],
    );
    expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: newest }, values, display }]);
    expect(p.projectPanels()[0].scripts[0]).toMatchObject({
      item: { pineSource: newest },
      error: null,
      values,
    });
    expect(p.pinePauseRows()).toEqual([]);
    const layer = p.linked.panelLayerMap().get('p')[0];
    if (stage === 'different series') expect(layer.result).not.toBe(p.scriptRuns()[0].result);
    else expect(layer.result).toBe(p.scriptRuns()[0].result);
  });

  it.each([
    'changed',
    'identical',
    'push',
    'retry',
    'reconnect',
    'moved',
    'inputs',
    'removed',
    'different reader',
  ])('waits for the matching first layout calculation after regrant (%s)', (stage) => {
    const { p, panels, requests, runOnChart, send, trigger, reader, values, display } =
      recoveringSavedScript('shared layout');
    const visible = () => p.projectPanels()[0].scripts[0];
    expect.soft(visible().item.pineSource).toBeUndefined();
    expect(requests).toHaveLength(1);
    const first = new Subject<ChartScriptResult>();
    runOnChart.mockReturnValueOnce(first);
    const source = stage === 'identical' ? '// mine:9' : 'plot(low)';
    send(0, source);
    TestBed.tick();
    expect(runOnChart).toHaveBeenCalledOnce();
    if (stage === 'moved') panels.update(([panel]) => [{ ...panel, symbol: 'GBPUSD' }]);
    if (stage === 'inputs')
      panels.update(([panel]) => [
        { ...panel, scripts: [{ ...panel.scripts[0], values: { len: 8 } }] },
      ]);
    if (stage === 'removed') p.removeScriptFromChart('mine:9');
    if (stage === 'different reader') reader.set('second');
    if (stage === 'push') trigger('push');
    if (stage === 'retry' || stage === 'reconnect') {
      first.error(new Error('Calculation interrupted'));
      TestBed.tick();
      expect(visible().item.pineSource).toBeUndefined();
      expect(p.linked.panelLayerMap().get('p')).toEqual([]);
      if (stage === 'retry') p.resumePine();
      else trigger('reconnect');
    }
    TestBed.tick();
    const separate = ['removed', 'inputs', 'moved'].includes(stage);
    const replaced = ['push', 'retry', 'reconnect'].includes(stage);
    expect(requests).toHaveLength(replaced ? 2 : 1);
    const latest = stage === 'push' || stage === 'reconnect' ? 'plot(open)' : source;
    if (replaced) send(1, latest);
    if (separate) {
      expect(visible().item.pineSource).toBe(source);
      expect(runOnChart).toHaveBeenCalledTimes(2);
      expect(runOnChart.mock.calls[1].slice(1, 4)).toEqual([
        stage === 'moved' ? 'GBPUSD' : 'EURUSD',
        '60',
        stage === 'inputs' ? { len: 8 } : values,
      ]);
      expect(first.observed).toBe(stage !== 'removed');
    }
    first.next(ok(item('mine:9', 'indicator', source)));
    first.complete();
    TestBed.tick();
    if (stage === 'different reader') {
      expect(p.scriptRuns()).toEqual([]);
      expect(p.linked.panelLayerMap().get('p')).toEqual([]);
      return;
    }
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
      separate || replaced ? [source, latest] : [source],
    );
    if (stage !== 'removed')
      expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: latest }, display, values }]);
    expect(visible()).toMatchObject({
      item: { pineSource: latest },
      values: stage === 'inputs' ? { len: 8 } : values,
      error: null,
    });
    const layer = p.linked.panelLayerMap().get('p')[0];
    if (separate) expect(layer.result).toBe(visible().result);
    else expect(layer.result).toBe(p.scriptRuns()[0].result);
  });

  it.each([
    'pending',
    'success',
    'compile',
    'runtime',
    'no line',
    'network',
    'revoked',
    'returned',
    'other reader',
    'replay',
    'flag off',
  ])('labels the previous save on the main plot and Strategy Tester only (%s)', (stage) => {
    const { p, requests, runOnChart, trigger, reader, permissions } = recoveringSavedScript(
      'shared',
      false,
      true,
    );
    const key = 'mine:9';
    const script = (source: string) => item(key, 'strategy', source);
    p.scriptsUnavailable = () => null;
    p.replayLimited = p.replayingTrade = signal(false);
    p.knownRun = () => !p.replayLimited();
    p.barsFor.set({ symbol: p.symbol(), resolution: p.resolution() });
    p.strategyRun = computed(() => p.scriptRuns()[0]);
    p.testerSuspended = computed(() => p.testerSuspension());
    const layers = computed(() => p.pineLayers());
    const report = () => p.testerResult();
    const note = () => p.testerVersionNote();
    requests[0].next(script('first'));
    requests[0].complete();
    TestBed.tick();
    const previous = p.strategyRun().result;
    expect(layers()[0].result).toBe(previous);
    const latest = new Subject<ChartScriptResult>();
    runOnChart.mockReturnValueOnce(latest);
    trigger('push');
    requests[1].next(script('second'));
    requests[1].complete();
    TestBed.tick();
    if (stage === 'flag off') p.readability = false;
    if (stage === 'success') latest.next(ok(script('second')));
    if (stage === 'network') latest.error(new Error('Connection lost'));
    if (stage === 'compile') latest.next(compileError(script('second')));
    if (stage === 'runtime') latest.next(runtimeError(script('second')));
    if (stage === 'no line') latest.next({ ...runtimeError(script('second')), errorAt: null });
    if (stage === 'other reader') reader.set('other');
    if (stage === 'replay') p.replayLimited.set(true);
    if (stage === 'revoked' || stage === 'returned') permissions.set([]);
    TestBed.tick();
    if (stage === 'returned') {
      permissions.set([Permission.AccessViewer]);
      TestBed.tick();
    }
    if (['revoked', 'returned', 'other reader', 'replay'].includes(stage)) {
      expect(layers().every((l: { suspended?: unknown }) => !!l.suspended)).toBe(true);
      expect(report()).toBeNull();
      expect(note()).toBeNull();
      return;
    }
    if (stage === 'success' || stage === 'flag off') {
      expect(note()).toBeNull();
      expect(layers()[0].note).toBeNull();
      expect(report()).toBe(layers()[0].result);
      expect(report() === previous).toBe(stage === 'flag off');
      return;
    }
    expect(layers()).toHaveLength(1);
    expect(layers()[0].result).toBe(previous);
    expect(layers()[0].suspended).toBeNull();
    expect(layers()[0].note).toContain('version before the last save');
    expect(report()).toBe(previous);
    expect(note()).toContain('version before the last save');
    expect(p.pinePauseRows().join(' ')).toContain('version before the last save');
    expect(p.linked.panelLayerMap().get('p')).toEqual([]);
    p.rerunQuietly(key, p.runScheduler.begin(key));
    expect(runOnChart).toHaveBeenCalledTimes(2);
    if (stage === 'pending') return;
    const failure = p.scriptFailures().get(key);
    expect(layers()[0].label.failure).toBe(failure);
    for (const warning of [note(), p.pinePauseRows().join(' ')]) {
      expect(warning).toContain(failure.message);
      if (stage === 'network') expect(warning).toContain('Reload');
      else {
        expect(warning).toContain('Correct and save');
        expect(warning).not.toContain('Reload');
      }
    }
  });

  function candleGap(
    where: 'main' | 'layout' | 'shared' | 'shared layout' = 'main',
    strategy = false,
  ) {
    const fixture = recoveringSavedScript(where, false, strategy);
    const { p, reader } = fixture;
    const candles = signal(true);
    p.navigationReader = p.runReader = p.secondaryReader = () => (candles() ? reader() : null);
    const suspend = () => {
      candles.set(false);
      p.suspendPine();
      TestBed.tick();
    };
    const resume = () => {
      candles.set(true);
      p.resumePine();
      TestBed.tick();
    };
    return { ...fixture, candles, suspend, resume };
  }

  it.each([
    'push',
    'reconnect',
    'burst',
    'in flight',
    'later push',
    'wrong id',
    'switched reader',
    'removed',
    'replacement layout',
    'no change',
    'different reader push',
    'new layout',
    'failed calculation',
    'failed lookup',
    'editor copy',
  ])('remembers saved changes across a candle outage (%s)', (stage) => {
    const { p, reader, trigger, requests, runOnChart, send, suspend, resume, values, display } =
      candleGap();
    send(0, 'first');
    TestBed.tick();
    const key = 'mine:9';
    const outstanding = stage === 'in flight' || stage === 'later push';
    const failed = stage === 'failed calculation';
    if (outstanding || failed) trigger('push');
    if (failed) {
      const run = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(run);
      send(1, 'second');
      run.error(new Error('Interrupted'));
      TestBed.tick();
      expect(p.pinePauseRows().join(' ')).toContain('Interrupted');
    }
    const prior = requests.length;
    runOnChart.mockClear();
    suspend();
    if (stage === 'new layout' || stage === 'editor copy') {
      const row =
        stage === 'editor copy' ? { ...item('editor:copy'), editorSavedId: '9' } : item(key);
      p.restorePine([{ ...row, values, display }]);
    }
    if (stage === 'different reader push') reader.set('other');
    if (stage === 'wrong id') p.onChartScriptChanged({ chartScriptId: 91 });
    else if (!['in flight', 'no change', 'failed calculation'].includes(stage))
      trigger(stage === 'reconnect' ? 'reconnect' : 'push');
    if (stage === 'burst') {
      trigger('push');
      trigger('reconnect');
    }
    if (stage === 'different reader push') reader.set('one');
    if (stage === 'switched reader') reader.set('other');
    if (stage === 'removed') p.removeScriptFromChart(key);
    if (stage === 'replacement layout') p.restorePine([{ ...item('mine:8'), values, display }]);
    if (outstanding) send(1, 'late');
    TestBed.tick();
    expect(requests).toHaveLength(prior);
    expect(runOnChart).not.toHaveBeenCalled();
    resume();
    if (stage === 'removed' || stage === 'switched reader') {
      expect(requests).toHaveLength(prior);
      expect(runOnChart).not.toHaveBeenCalled();
      return;
    }
    const expected =
      stage === 'replacement layout'
        ? '// mine:8'
        : stage === 'editor copy'
          ? '// editor:copy'
          : ['wrong id', 'no change', 'different reader push'].includes(stage)
            ? 'first'
            : 'latest';
    if (expected === 'latest') {
      expect.soft(runOnChart).not.toHaveBeenCalled();
      expect(requests).toHaveLength(prior + 1);
      if (stage === 'failed lookup') {
        requests[prior].error(new Error('Lookup interrupted'));
        TestBed.tick();
        expect(p.pinePauseRows().join(' ')).toContain('Reload');
        expect(runOnChart).not.toHaveBeenCalled();
        resume();
        expect(requests).toHaveLength(prior + 2);
      }
      send(requests.length - 1, expected);
      TestBed.tick();
    } else expect(requests).toHaveLength(prior);
    resume();
    expect(runOnChart.mock.calls.map(([s]) => s.pineSource)).toEqual([expected]);
    expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: expected }, values, display }]);
    expect(p.pinePauseRows()).toEqual([]);
  });

  it.each([
    'landed',
    'in flight',
    'failed',
    'editing inputs',
    'editing properties',
    'read pending',
    'changed by push',
    'new layout',
    'second outage',
    'denied',
    'reset',
    'removed',
    'other reader',
    'local copy',
  ])('keeps session-only strategy properties and inputs through a candle outage (%s)', (stage) => {
    const {
      p,
      reader,
      requests,
      runOnChart,
      suspend,
      resume,
      trigger,
      candles,
      display,
      permissions,
    } = candleGap('main', true);
    const key = 'mine:9';
    const properties = { initialCapital: 31000, pyramiding: 3 };
    const values = { len: 27 };
    const reply = (i: number, text: string) => {
      requests[i].next(item(key, 'strategy', text));
      requests[i].complete();
    };
    const settings = restartSettings(p);
    if (stage !== 'read pending') reply(0, 'first');
    TestBed.tick();
    settings.apply(key, values);
    if (stage === 'editing properties') candles.set(false);
    settings.applyProperties(key, properties);
    if (stage === 'reset') settings.applyProperties(key, {});
    if (stage === 'editing inputs') {
      candles.set(false);
      settings.apply(key, { len: 32 });
    }
    if (stage === 'local copy') {
      const run = p.scriptRuns()[0];
      seedScriptAttachments(p, [
        { ...run, item: { ...run.item, key: 'editor:copy', editorSavedId: '9' } },
      ]);
    }
    const later = ['in flight', 'failed', 'second outage'].includes(stage);
    const run = new Subject<ChartScriptResult>();
    if (later) {
      runOnChart.mockReturnValueOnce(run);
      trigger('push');
      reply(1, 'second');
      if (stage === 'failed') run.error(new Error('Interrupted'));
    }
    TestBed.tick();
    if (candles()) suspend();
    const before = requests.length;
    runOnChart.mockClear();
    expect(p.workspaceScripts()[0]).not.toHaveProperty('strategyProperties');
    expect(p.workspaceScripts()[0].values).toEqual(
      stage === 'editing inputs' ? { len: 32 } : values,
    );
    if (stage === 'other reader') reader.set('other');
    if (stage === 'removed') p.removeScriptFromChart(key);
    if (stage === 'new layout')
      p.restorePine([{ ...item(key, 'strategy', 'replacement'), values, display }]);
    if (stage === 'denied') permissions.set([]);
    if (stage === 'changed by push') trigger('push');
    resume();
    expect(run.observed).toBe(false);
    if (stage === 'other reader' || stage === 'removed') {
      expect(requests).toHaveLength(before);
      expect(runOnChart).not.toHaveBeenCalled();
      return;
    }
    if (stage === 'denied') {
      expect(runOnChart).not.toHaveBeenCalled();
      permissions.set([Permission.AccessViewer]);
      TestBed.tick();
    }
    const read = later || ['denied', 'read pending', 'changed by push'].includes(stage);
    expect(requests).toHaveLength(before + Number(read));
    if (read) {
      expect(runOnChart).not.toHaveBeenCalled();
      if (stage === 'second outage') {
        suspend();
        expect(requests[before].observed).toBe(false);
        resume();
        expect(requests).toHaveLength(before + 2);
      }
      reply(requests.length - 1, 'latest');
    }
    TestBed.tick();
    expect(runOnChart).toHaveBeenCalledOnce();
    const effective = stage === 'reset' || stage === 'new layout' ? undefined : properties;
    expect.soft(runOnChart.mock.calls[0][0].strategyProperties).toEqual(effective);
    expect(p.scriptRuns()[0].item.strategyProperties).toEqual(effective);
    expect(p.scriptRuns()[0]).toMatchObject({
      item: { pineSource: read ? 'latest' : stage === 'new layout' ? 'replacement' : 'first' },
      values: stage === 'editing inputs' ? { len: 32 } : values,
      display,
    });
    expect(p.workspaceScripts()[0]).not.toHaveProperty('strategyProperties');
  });

  it.each(['active', 'pending', 'selected', 'returned', 'organisation', 'signed out', 'mixed'])(
    'keeps the suspended definition with the reader that owns the Pine row (%s)',
    (stage) => {
      const { p, reader, requests, runOnChart, send, suspend, resume } = candleGap(
        stage === 'pending' ? 'layout' : 'main',
      );
      if (stage !== 'pending') send(0, 'first');
      TestBed.tick();
      if (stage === 'selected') p.selectedCandleReader = reader();
      if (stage === 'mixed')
        seedScriptAttachments(p, [
          ...p.scriptRuns(),
          { ...onChart(item('mine:10')), reader: 'other' },
        ]);
      runOnChart.mockClear();
      reader.set(
        stage === 'signed out' ? null : stage === 'organisation' ? 'one@another' : 'other',
      );
      suspend();
      if (stage === 'signed out') reader.set('other');
      expect.soft(p.pinePauseRows().join(' ')).not.toContain('mine:9');
      resume();
      expect(requests).toHaveLength(1);
      expect(runOnChart).not.toHaveBeenCalled();
      expect(p.scriptRuns()).toEqual([]);
      if (stage === 'mixed') {
        reader.set('one');
        resume();
        expect(runOnChart).not.toHaveBeenCalled();
      }
      if (stage === 'returned') {
        reader.set('one');
        resume();
        expect(runOnChart).toHaveBeenCalledOnce();
        expect(p.scriptRuns()[0]).toMatchObject({ reader: 'one', item: { pineSource: 'first' } });
      }
    },
  );

  function linkedCandleGap() {
    const fixture = candleGap('shared');
    const { p, panels, send, suspend, candles } = fixture;
    const split = Object.assign(
      new SplitPanelsController({
        readScope: p.secondaryReader,
        retirePanel: (id: string) => p.linked.retirePanel(id),
      } as never),
      { panels },
    );
    p.split = split;
    split.syncScope();
    send(0, 'first');
    TestBed.tick();
    expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
    const outage = () => {
      suspend();
      split.syncScope();
      TestBed.tick();
      expect(panels()[0].bars).toEqual([]);
    };
    const ready = (symbol = 'EURUSD') => {
      candles.set(true);
      split.syncScope();
      panels.update(([panel]) => [
        { ...panel, symbol, load: { kind: 'ready' }, bars: [{ time: 1234 }] },
      ]);
    };
    return { ...fixture, outage, ready };
  }

  it('uses only one further read when a new save follows a pane answer before main recovery', () => {
    const { p, requests, runOnChart, trigger, send, panels, outage, ready, resume } =
      linkedCandleGap();
    outage();
    runOnChart.mockClear();
    const prior = requests.length;
    trigger('push');
    ready();
    TestBed.tick();
    expect(requests).toHaveLength(prior + 1);
    send(prior, 'second');
    TestBed.tick();
    expect(panels()[0].scripts[0].item.pineSource).toBe('second');
    trigger('push');
    expect(requests).toHaveLength(prior + 2);
    resume();
    expect(requests).toHaveLength(prior + 2);
    expect(requests[prior + 1].observed).toBe(true);
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['second']);
    send(prior + 1, 'newest');
    TestBed.tick();
    expect(requests).toHaveLength(prior + 2);
    expect(p.scriptRuns()[0].item.pineSource).toBe('newest');
    expect(panels()[0].scripts[0].item.pineSource).toBe('newest');
    expect(p.pinePauseRows()).toEqual([]);
    expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
  });

  it.each([
    'same',
    'changed pane',
    'independent',
    'pane first',
    'main first',
    'reconnect',
    'burst',
    'in flight',
    'pane in flight',
    'removed',
    'reader',
    'no change',
    'other script',
  ])('keeps a saved notification with the surviving pane during a candle outage (%s)', (stage) => {
    const { p, reader, requests, runOnChart, trigger, send, panels, outage, ready, resume } =
      linkedCandleGap();
    const flight = stage === 'in flight' || stage === 'pane in flight';
    if (stage === 'pane in flight') {
      p.removeScriptFromChart('mine:9');
      TestBed.tick();
    }
    if (flight) trigger('push');
    outage();
    runOnChart.mockClear();
    const prior = requests.length;
    const key = 'mine:9';
    if (stage === 'independent') p.removeScriptFromChart(key);
    if (stage === 'other script') p.onChartScriptChanged({ chartScriptId: 13 });
    else if (!flight && stage !== 'no change')
      trigger(stage === 'reconnect' ? 'reconnect' : 'push');
    if (stage === 'burst') {
      trigger('push');
      trigger('reconnect');
    }
    if (stage === 'reader') reader.set('other');
    if (stage === 'removed') p.linked.removePanelScript('p', key);
    if (flight) send(1, 'late');
    TestBed.tick();
    expect(requests).toHaveLength(prior);
    expect(runOnChart).not.toHaveBeenCalled();
    const distinct = stage === 'changed pane' || stage === 'pane first';
    const unchanged = stage === 'no change' || stage === 'other script';
    if (stage === 'main first') {
      resume();
      send(prior, 'latest');
      TestBed.tick();
    }
    ready(stage === 'changed pane' ? 'USDJPY' : 'EURUSD');
    if (stage === 'pane first') {
      TestBed.tick();
      expect.soft(runOnChart).not.toHaveBeenCalled();
      expect(requests).toHaveLength(prior + 1);
      send(prior, 'latest');
      TestBed.tick();
      expect(panels()[0].scripts[0].item.pineSource).toBe('latest');
    }
    resume();
    if (stage === 'reader') {
      expect(requests).toHaveLength(prior);
      expect(runOnChart).not.toHaveBeenCalled();
      expect(p.linked.panelLayerMap().get('p')).toEqual([]);
      return;
    }
    if (!unchanged && stage !== 'main first') {
      if (stage !== 'pane first') expect.soft(runOnChart).not.toHaveBeenCalled();
      expect(requests).toHaveLength(prior + 1);
      if (stage !== 'pane first') send(prior, 'latest');
      expect(requests[prior].observed).toBe(false);
    }
    TestBed.tick();
    const source = unchanged ? 'first' : 'latest';
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
      distinct ? [source, source] : [source],
    );
    if (stage === 'removed') {
      expect(panels()[0].scripts).toEqual([]);
      return;
    }
    expect(panels()[0].scripts[0].item.pineSource).toBe(source);
    const layers = p.linked.panelLayerMap().get('p');
    expect(layers).toHaveLength(1);
    if (stage === 'independent' || stage === 'changed pane' || stage === 'pane in flight')
      expect(layers[0].result).toBe(panels()[0].scripts[0].result);
    else expect(layers[0].result).toBe(p.scriptRuns()[0].result);
  });

  it.each([
    'push',
    'reconnect',
    'reply',
    'refused',
    'removed',
    'reader',
    'other script',
    'replaced pane',
  ])('keeps only the original attachments when a save beats candle suspension (%s)', (stage) => {
    const {
      p,
      reader,
      requests,
      runOnChart,
      trigger,
      send,
      panels,
      outage,
      ready,
      resume,
      candles,
    } = linkedCandleGap();
    const key = 'mine:9';
    const early = ['reply', 'refused', 'removed', 'reader', 'replaced pane'].includes(stage);
    if (early) trigger('push');
    const prior = requests.length;
    runOnChart.mockClear();
    candles.set(false);
    if (stage === 'reader') reader.set('other');
    if (stage === 'removed') {
      p.removeScriptFromChart(key);
      p.linked.removePanelScript('p', key);
    }
    if (stage === 'replaced pane') {
      panels.update(([panel]) => [
        {
          ...panel,
          symbol: 'USDJPY',
          scripts: [
            {
              ...panel.scripts[0],
              attachment: nextScriptAttachment(),
              item: item(key, 'indicator', 'replacement'),
            },
          ],
        },
      ]);
    }
    if (stage === 'refused') requests[1].error(new Error('Disconnected'));
    else if (early) send(1, 'late');
    else if (stage === 'reconnect') p.recheckSavedScripts();
    else p.onChartScriptChanged({ chartScriptId: stage === 'other script' ? 8 : 9 });
    outage();
    expect(runOnChart).not.toHaveBeenCalled();
    expect(requests).toHaveLength(prior);
    ready(stage === 'replaced pane' ? 'USDJPY' : 'EURUSD');
    resume();
    if (stage === 'removed' || stage === 'reader') {
      expect(requests).toHaveLength(prior);
      expect(runOnChart).not.toHaveBeenCalled();
      return;
    }
    if (stage === 'other script') {
      expect(requests).toHaveLength(prior);
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['first']);
      return;
    }
    const independent = stage === 'replaced pane' ? ['replacement'] : [];
    expect.soft(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(independent);
    expect(requests).toHaveLength(prior + 1);
    send(prior, 'latest');
    TestBed.tick();
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([...independent, 'latest']);
    expect(panels()[0].scripts[0].item.pineSource).toBe(independent[0] ?? 'latest');
  });

  function recoveringReplay(where: 'main' | 'layout' | 'shared' | 'shared layout') {
    const fixture = recoveringSavedScript(where, true);
    const { p } = fixture;
    const series = { symbol: p.symbol(), resolution: p.resolution() };
    p.replayingTrade = signal(false);
    p.barsFor.set(series);
    TestBed.runInInjectionContext(() => {
      p.watchScriptBasis();
      p.watchReplayRuns();
    });
    TestBed.tick();
    const hour = 3_600_000;
    const start = Date.UTC(2026, 8, 1);
    const bars = Array.from({ length: 4 }, (_, i) => ({ time: start + i * hour }));
    const select = (count: number | null) => {
      p.replayActive.set(count !== null);
      p.displayBars.set(bars.slice(0, count ?? 0));
    };
    return { ...fixture, select, series, bars, start, hour };
  }

  describe.each(['shared', 'shared layout'] as const)(
    'linked pane during %s recovery in replay',
    (where) => {
      it.each([
        'live in flight',
        'before close',
        'bounded in flight',
        'bounded finished',
        'removed',
        'different inputs',
        'hidden',
        'reader',
      ])('shares only the matching live result on exit (%s)', (stage) => {
        vi.useFakeTimers();
        const { p, reader, panels, requests, send, select, runOnChart, bars } =
          recoveringReplay(where);
        Object.assign(p, {
          replayLimited: p.replayActive,
          informationCut: () => ({ basis: 'tick', until: bars[2].time + 1 }),
          feed: { gridOf: () => ({ kind: 'epoch' }) },
          visiblePanels: computed(() => p.projectPanels()),
        });
        const layers = () => p.projectPanelLayers().get('p');
        const old = new Subject<ChartScriptResult>();
        const bounded = new Subject<ChartScriptResult>();
        const live = new Subject<ChartScriptResult>();
        const waiting = stage === 'before close';
        if (stage === 'live in flight') {
          runOnChart.mockReturnValueOnce(old);
          send(0, 'second');
          TestBed.tick();
        }
        if (!waiting) runOnChart.mockReturnValueOnce(bounded);
        panels.update((list) => list.map((panel) => ({ ...panel, bars })));
        select(waiting ? 0 : 2);
        TestBed.tick();
        if (stage !== 'live in flight') send(0, 'second');
        old.next(ok(item('mine:9', 'indicator', 'second')));
        old.complete();
        TestBed.tick();
        expect(layers()).toEqual([]);
        expect(requests).toHaveLength(1);
        const count = waiting ? 0 : stage === 'live in flight' ? 2 : 1;
        expect(runOnChart).toHaveBeenCalledTimes(count);
        if (!waiting) expect(optsOf(runOnChart, count - 1).toMs).toBe(bars[2].time);
        if (!waiting && stage !== 'bounded in flight') {
          bounded.next(ok(item('mine:9', 'indicator', 'second')));
          bounded.complete();
          TestBed.tick();
          expect(p.scriptRuns()[0].until).toBe(bars[1].time);
          expect(layers()).toEqual([]);
        }
        const replayResult = p.scriptRuns()[0]?.result;
        if (stage === 'removed') p.removeScriptFromChart('mine:9');
        if (stage === 'different inputs')
          panels.update((list) =>
            list.map((panel) => ({
              ...panel,
              scripts: panel.scripts.map((s) => ({ ...s, values: { len: 13 } })),
            })),
          );
        if (stage === 'hidden')
          seedScriptAttachments(p, (rows: ChartScriptRun[]) =>
            rows.map((r) => ({ ...r, display: { visible: false } })),
          );
        if (stage === 'reader') reader.set('other');
        runOnChart.mockReturnValueOnce(live);
        select(null);
        TestBed.tick();
        vi.advanceTimersByTime(10000);
        TestBed.tick();
        if (stage === 'reader') {
          expect(requests).toHaveLength(1);
          expect(runOnChart).toHaveBeenCalledTimes(count);
          expect(layers()).toEqual([]);
          return;
        }
        const separate = ['removed', 'different inputs', 'hidden'].includes(stage);
        const hidesReplay = () => {
          if (!separate) return;
          expect(replayResult).toBeDefined();
          expect(
            layers().some((layer: { result: ChartScriptResult }) => layer.result === replayResult),
          ).toBe(false);
        };
        hidesReplay();
        expect(requests).toHaveLength(1);
        expect(requests[0].observed).toBe(false);
        expect(live.observed).toBe(true);
        expect(bounded.observed).toBe(false);
        if (!separate) {
          expect(layers()).toEqual([]);
          expect(optsOf(runOnChart, count).toMs).toBeNull();
        }
        live.next(ok(item('mine:9', 'indicator', 'second')));
        live.complete();
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledTimes(count + (stage === 'different inputs' ? 2 : 1));
        expect(requests).toHaveLength(1);
        for (const call of runOnChart.mock.calls.slice(count)) {
          expect(call[0].pineSource).toBe('second');
          const options = (call as unknown[])[5] as { toMs?: number | null };
          expect(options.toMs).toBeNull();
        }
        hidesReplay();
        expect(layers()).toHaveLength(1);
        if (!separate) expect(layers()[0].result).toBe(p.scriptRuns()[0].result);
      });
    },
  );

  describe.each(['main', 'layout'] as const)(
    'replay during the first recovered %s run',
    (where) => {
      it.each(['before close', 'entry', 'rewind', 'exit', 'style', 'trade', 'focus', 'revoked'])(
        'checks a response that beats the page effects (%s)',
        (stage) => {
          const { p, runOnChart, select, requests, permissions, send, bars } =
            recoveringReplay(where);
          if (stage === 'rewind' || stage === 'exit') {
            select(4);
            TestBed.tick();
          }
          const first = new Subject<ChartScriptResult>();
          const next = new Subject<ChartScriptResult>();
          runOnChart.mockReturnValueOnce(first).mockReturnValueOnce(next);
          send(0, 'plot(low)');
          TestBed.tick();
          if (stage === 'trade') p.replayingTrade.set(true);
          if (stage === 'focus') p.returningFocus = true;
          if (stage === 'revoked') permissions.set([]);
          if (stage === 'style') p.chartBasis.set('heikinashi');
          else select(stage === 'before close' ? 0 : stage === 'exit' ? null : 2);
          const stale = ok(item('mine:9', 'indicator', 'plot(low)'));
          first.next(stale);
          first.complete();
          TestBed.tick();
          if (stage === 'trade' || stage === 'focus') {
            expect(runOnChart).toHaveBeenCalledOnce();
            return;
          }
          expect.soft(p.pinePauseRows()).toHaveLength(1);
          expect
            .soft(p.scriptRuns().some((r: ChartScriptRun) => r.item.pineSource === 'plot(low)'))
            .toBe(false);
          if (stage === 'revoked') {
            expect(runOnChart).toHaveBeenCalledOnce();
            return;
          }
          if (stage === 'before close') {
            expect(runOnChart).toHaveBeenCalledOnce();
            select(2);
            TestBed.tick();
          }
          expect(next.observed).toBe(true);
          expect(optsOf(runOnChart, 1)).toMatchObject({
            chartType: p.chartBasis(),
            toMs: stage === 'exit' || stage === 'style' ? null : bars[2].time,
          });
          next.next(ok(item('mine:9', 'indicator', 'plot(low)')));
          next.complete();
          TestBed.tick();
          expect(requests).toHaveLength(1);
          expect(runOnChart).toHaveBeenCalledTimes(2);
          expect(p.pinePauseRows()).toEqual([]);
          expect(p.scriptRuns()[0].item.pineSource).toBe('plot(low)');
        },
      );

      it('lets forward playback finish the shorter run and queues one catch-up', () => {
        vi.useFakeTimers();
        const { p, select, send, runOnChart, requests, bars } = recoveringReplay(where);
        select(1);
        TestBed.tick();
        const first = new Subject<ChartScriptResult>();
        runOnChart.mockReturnValueOnce(first);
        send(0, 'plot(low)');
        const catchUp = vi.spyOn(p, 'rerunQuietly');
        select(2);
        TestBed.tick();
        select(3);
        TestBed.tick();
        expect(first.observed).toBe(true);
        first.next(ok(item('mine:9', 'indicator', 'plot(low)')));
        first.complete();
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledOnce();
        expect(requests).toHaveLength(1);
        expect(p.scriptRuns()[0].until).toBe(bars[0].time);
        vi.advanceTimersByTime(10_000);
        expect(catchUp).toHaveBeenCalledExactlyOnceWith('mine:9', expect.any(Number));
        expect(runOnChart).toHaveBeenCalledTimes(2);
        expect(optsOf(runOnChart, 1).toMs).toBe(bars[3].time);
        expect(p.scriptRuns()[0].until).toBe(bars[2].time);
      });

      it.each([
        'entry',
        'first close',
        'wrong series',
        'exit',
        'rewind',
        'back to live',
        'style',
        'reader',
        'revoke',
        'removed',
      ])('keeps verified text inside the selected cut (%s)', (stage) => {
        const {
          p,
          requests,
          reader,
          permissions,
          runOnChart,
          send,
          select,
          series,
          bars,
          start,
          hour,
          values,
          display,
        } = recoveringReplay(where);
        const fromReplay = stage === 'exit' || stage === 'rewind';
        const toLive = stage === 'exit' || stage === 'back to live';
        if (fromReplay) {
          select(4);
          TestBed.tick();
        }
        const first = new Subject<ChartScriptResult>();
        const second = new Subject<ChartScriptResult>();
        runOnChart.mockReturnValueOnce(first).mockReturnValueOnce(second);
        send(0, 'plot(low)');
        TestBed.tick();
        expect(optsOf(runOnChart).toMs).toBe(fromReplay ? start + 4 * hour : null);
        if (stage === 'wrong series') p.barsFor.set({ ...series, symbol: 'USDJPY' });
        if (stage === 'style') p.chartBasis.set('heikinashi');
        const wait = !['entry', 'exit', 'rewind', 'wrong series'].includes(stage);
        select(wait ? 0 : toLive ? null : 2);
        TestBed.tick();
        expect.soft(first.observed).toBe(false);
        first.next(ok(item('mine:9', 'indicator', 'plot(low)')));
        first.complete();
        TestBed.tick();
        expect.soft(p.pinePauseRows()).toHaveLength(1);
        if (wait || stage === 'wrong series') {
          expect(runOnChart).toHaveBeenCalledOnce();
          if (stage === 'reader') reader.set('other');
          if (stage === 'revoke') permissions.set([]);
          if (stage === 'removed') p.removeScriptFromChart('mine:9');
          p.barsFor.set(series);
          select(toLive ? null : 2);
          TestBed.tick();
        }
        expect(requests).toHaveLength(1);
        if (['reader', 'revoke', 'removed'].includes(stage)) {
          expect(runOnChart).toHaveBeenCalledOnce();
          expect(
            p.scriptRuns().some((r: ChartScriptRun) => r.item.pineSource === 'plot(low)'),
          ).toBe(false);
          return;
        }
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([
          'plot(low)',
          'plot(low)',
        ]);
        expect(optsOf(runOnChart, 1)).toMatchObject({
          liveBar: null,
          chartType: p.chartBasis(),
          toMs: toLive ? null : start + 2 * hour,
        });
        second.next(ok(item('mine:9', 'indicator', 'plot(low)')));
        second.complete();
        TestBed.tick();
        expect(p.scriptRuns()).toMatchObject([
          { item: { pineSource: 'plot(low)' }, values, display, chartType: p.chartBasis() },
        ]);
        expect(p.scriptRuns()[0].until).toBe(toLive ? undefined : bars[1].time);
        expect(p.pinePauseRows()).toEqual([]);
      });
    },
  );

  describe.each(['main', 'layout'] as const)(
    'candle basis during the first recovered %s run',
    (where) => {
      it.each([
        'changed',
        'return',
        'instant',
        'same basis',
        'reader',
        'revoke',
        'removed',
        'unavailable',
        'symbol',
      ])('runs the verified source only on the selected basis (%s)', (stage) => {
        const { p, requests, reader, permissions, send, runOnChart, values, display } =
          recoveringSavedScript(where);
        const first = new Subject<ChartScriptResult>();
        const second = new Subject<ChartScriptResult>();
        runOnChart.mockReturnValueOnce(first);
        if (stage !== 'instant') runOnChart.mockReturnValueOnce(second);
        TestBed.runInInjectionContext(() => {
          p.watchScriptSeries();
          p.watchScriptBasis();
        });
        TestBed.tick();
        send(0, 'plot(low)');
        TestBed.tick();
        expect(first.observed).toBe(true);
        if (stage === 'reader') reader.set('other');
        if (stage === 'revoke') permissions.set([]);
        if (stage === 'removed') p.removeScriptFromChart('mine:9');
        if (stage === 'symbol') p.symbol.set('USDJPY');
        if (stage === 'unavailable') {
          p.chartBasis.set(null);
          TestBed.tick();
          expect(runOnChart).toHaveBeenCalledOnce();
        }
        p.chartBasis.set(stage === 'same basis' ? 'standard' : 'heikinashi');
        TestBed.tick();
        if (
          stage === 'same basis' ||
          stage === 'reader' ||
          stage === 'revoke' ||
          stage === 'removed'
        ) {
          first.next(ok(item('mine:9', 'indicator', 'plot(low)')));
          first.complete();
          TestBed.tick();
          expect(runOnChart).toHaveBeenCalledOnce();
          expect(requests).toHaveLength(1);
          expect(
            p.scriptRuns().some((run: ChartScriptRun) => run.item.pineSource === 'plot(low)'),
          ).toBe(stage === 'same basis');
          return;
        }
        expect.soft(first.observed).toBe(false);
        if (stage === 'return') {
          p.chartBasis.set('standard');
          TestBed.tick();
          expect(second.observed).toBe(false);
        }
        second.next(ok(item('mine:9', 'indicator', 'plot(low)')));
        second.complete();
        first.next(ok(item('mine:9', 'indicator', 'plot(low)')));
        first.complete();
        TestBed.tick();
        expect(requests).toHaveLength(1);
        const expected =
          stage === 'return' ? ['standard', 'heikinashi', 'standard'] : ['standard', 'heikinashi'];
        expect(runOnChart.mock.calls.map((_, i) => optsOf(runOnChart, i).chartType)).toEqual(
          expected,
        );
        expect(runOnChart.mock.calls.every(([it]) => it.pineSource === 'plot(low)')).toBe(true);
        expect(p.scriptRuns()).toMatchObject([
          {
            item: { pineSource: 'plot(low)' },
            symbol: p.symbol(),
            chartType: p.chartBasis(),
            values,
            display,
          },
        ]);
        expect(p.pinePauseRows()).toEqual([]);
      });
    },
  );

  describe.each(['main', 'layout'] as const)(
    'series during the first recovered %s run',
    (where) => {
      it.each([
        'push',
        'reconnect',
        'repeated',
        'removed',
        'reader',
        'stale candles',
        'failed read',
        'no save',
      ])(
        'waits for accepted pair candles and checks the newest announced revision (%s)',
        (stage) => {
          const { p, requests, reader, send, trigger, runOnChart, values, display } =
            recoveringSavedScript(where);
          const second = new Subject<ChartScriptResult>();
          runOnChart.mockReturnValueOnce(second);
          TestBed.runInInjectionContext(() => {
            p.watchScriptSeries();
            p.watchLivePine();
          });
          TestBed.tick();
          send(0, 'second');
          TestBed.tick();
          expect(second.observed).toBe(true);
          const request = { symbol: 'EURUSD-GBPUSD', resolution: '60' };
          p.session = { requested: request };
          p.recoveryReader = p.navigationReader;
          p.waitingPine = { request, grant: p.navigationReader() };
          p.symbol.set(request.symbol);
          TestBed.tick();
          expect(second.observed).toBe(false);
          runOnChart.mockClear();
          if (stage !== 'no save') trigger(stage === 'reconnect' ? 'reconnect' : 'push');
          if (stage === 'repeated') trigger('push');
          if (stage === 'removed') p.removeScriptFromChart('mine:9');
          if (stage === 'reader') reader.set('other');
          if (stage === 'stale candles') p.session.requested = { ...request };
          TestBed.tick();
          expect(requests).toHaveLength(1);
          expect(runOnChart).not.toHaveBeenCalled();
          p.bars.set([{ time: 1000, open: 3, high: 4, low: 1, close: 2 }]);
          TestBed.tick();
          if (['reader', 'removed', 'stale candles'].includes(stage)) {
            expect(runOnChart).not.toHaveBeenCalled();
            expect(requests).toHaveLength(1);
            return;
          }
          if (stage !== 'no save') {
            expect(runOnChart).not.toHaveBeenCalled();
            expect(requests).toHaveLength(2);
            if (stage === 'failed read') {
              requests[1].error(new Error('Offline'));
              TestBed.tick();
              expect(runOnChart).not.toHaveBeenCalled();
              expect(p.pinePauseRows().join(' ')).toContain('Reload');
              return;
            }
            send(1, 'third');
            TestBed.tick();
          }
          const source = stage === 'no save' ? 'second' : 'third';
          expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([source]);
          expect(requests).toHaveLength(source === 'second' ? 1 : 2);
          expect(p.scriptRuns()).toMatchObject([
            { item: { pineSource: source }, symbol: request.symbol, values, display },
          ]);
          expect(p.pinePauseRows()).toEqual([]);
        },
      );

      it('does not schedule the old row again after an immediate result on the selected symbol', () => {
        const { p, runOnChart, send } = recoveringSavedScript(where);
        const first = new Subject<ChartScriptResult>();
        runOnChart.mockReturnValueOnce(first);
        TestBed.runInInjectionContext(() => p.watchScriptSeries());
        TestBed.tick();
        send(0, 'plot(low)');
        p.symbol.set('USDJPY');
        TestBed.tick();
        expect(first.observed).toBe(false);
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([
          'plot(low)',
          'plot(low)',
        ]);
        expect(p.scriptRuns()).toMatchObject([
          { item: { pineSource: 'plot(low)' }, symbol: 'USDJPY' },
        ]);
      });

      it.each(['symbol', 'interval', 'return', 'waiting', 'reader', 'permission', 'same series'])(
        'resumes verified text only on the selected series (%s)',
        (stage) => {
          const { p, requests, reader, permissions, send, runOnChart, values, display } =
            recoveringSavedScript(where);
          const first = new Subject<ChartScriptResult>();
          const second = new Subject<ChartScriptResult>();
          runOnChart.mockReturnValueOnce(first).mockReturnValueOnce(second);
          TestBed.runInInjectionContext(() => p.watchScriptSeries());
          TestBed.tick();
          send(0, 'plot(low)');
          TestBed.tick();
          expect(first.observed).toBe(true);
          let ready = stage !== 'waiting';
          p.navigationReader = () => (ready ? reader() : null);
          if (stage === 'reader') reader.set('other');
          if (stage === 'permission') permissions.set([]);
          if (stage === 'interval') p.resolution.set('240');
          else if (stage !== 'same series') p.symbol.set('USDJPY');
          TestBed.tick();
          if (stage === 'same series') {
            p.resumePine();
            expect(first.observed).toBe(true);
            expect(runOnChart).toHaveBeenCalledOnce();
            return;
          }
          if (stage === 'reader' || stage === 'permission') {
            first.next(ok(item('mine:9', 'indicator', 'plot(low)')));
            TestBed.tick();
            expect(runOnChart).toHaveBeenCalledOnce();
            expect(requests).toHaveLength(1);
            expect(p.scriptRuns().some((r: ChartScriptRun) => r.symbol === 'USDJPY')).toBe(false);
            return;
          }
          expect.soft(first.observed).toBe(false);
          if (stage === 'waiting') {
            expect(runOnChart).toHaveBeenCalledOnce();
            ready = true;
          }
          p.resumePine();
          TestBed.tick();
          expect(second.observed).toBe(true);
          if (stage === 'return') {
            p.symbol.set('EURUSD');
            TestBed.tick();
            expect(second.observed).toBe(false);
          }
          second.next(ok(item('mine:9', 'indicator', 'plot(low)')));
          second.complete();
          first.next(ok(item('mine:9', 'indicator', 'plot(low)')));
          first.complete();
          TestBed.tick();
          p.resumePine();
          expect(requests).toHaveLength(1);
          expect(runOnChart).toHaveBeenCalledTimes(stage === 'return' ? 3 : 2);
          expect(runOnChart.mock.calls.every(([it]) => it.pineSource === 'plot(low)')).toBe(true);
          expect(p.scriptRuns()).toMatchObject([
            {
              item: { pineSource: 'plot(low)' },
              symbol: p.symbol(),
              resolution: p.resolution(),
              values,
              display,
            },
          ]);
          expect(p.pinePauseRows()).toEqual([]);
        },
      );
    },
  );

  describe.each(['shared', 'layout'] as const)('failed first calculation on %s', (where) => {
    it.each([
      'Reload',
      'push',
      'same text',
      'revert',
      'removed',
      'other reader',
      'revoked',
      'compile',
    ])('keeps recovery until a fresh result arrives (%s)', (stage) => {
      const { p, requests, reader, permissions, send, trigger, runOnChart, values, display } =
        recoveringSavedScript(where);
      const source = stage === 'same text' ? '// mine:9' : 'plot(low)';
      const first = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(first);
      send(0, source);
      TestBed.tick();
      p.resumePine();
      expect(requests).toHaveLength(1);
      if (stage === 'compile') first.next(compileError(item('mine:9')));
      else first.error(new Error('Calculation interrupted'));
      TestBed.tick();
      const paused = p.pinePauseRows().join(' ');
      expect
        .soft(paused)
        .toContain(stage === 'compile' ? 'Unexpected token' : 'Calculation interrupted');
      expect.soft(paused).toContain('Reload');
      const quiet = vi.spyOn(p.runScheduler, 'request');
      p.rerunScripts(() => true);
      expect.soft(quiet).not.toHaveBeenCalledWith('mine:9');
      seedScriptAttachments(p, (rows: ChartScriptRun[]) => [...rows]);
      TestBed.tick();
      expect(requests).toHaveLength(1);
      if (where === 'shared') expect(p.linked.panelLayerMap().get('p')).toEqual([]);
      if (stage === 'removed') {
        p.comparePanels.set([]);
        p.removeScriptFromChart('mine:9');
      }
      if (stage === 'other reader') reader.set('two');
      if (stage === 'revoked') permissions.set([]);
      TestBed.tick();
      if (['push', 'same text', 'revert'].includes(stage)) trigger('push');
      else {
        p.resumePine();
        p.resumePine();
      }
      TestBed.tick();
      if (['removed', 'other reader', 'revoked'].includes(stage)) {
        expect(requests).toHaveLength(1);
        expect(runOnChart).toHaveBeenCalledOnce();
        return;
      }
      expect(requests).toHaveLength(2);
      const next = stage === 'revert' ? '// mine:9' : stage === 'push' ? 'plot(high)' : source;
      send(1, next);
      TestBed.tick();
      p.resumePine();
      expect(requests).toHaveLength(2);
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([source, next]);
      expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: next }, values, display }]);
      expect(p.pinePauseRows()).toEqual([]);
      expect(p.scriptFailures().size).toBe(0);
      if (where === 'shared') {
        expect(p.projectPanels()[0].scripts[0]).toMatchObject({
          item: { pineSource: next },
          values,
          error: null,
        });
        expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
      }
    });
  });

  describe.each(['main', 'layout'] as const)('recovering a paused %s row', (where) => {
    it.each(['failure', 'outage', 'empty', 'invalid', 'deleted', 'unshared', 'regrant'])(
      'retires the read after %s and waits for a reason to retry',
      (stage) => {
        const { p, requests, send, runOnChart, values, display, permissions } =
          recoveringSavedScript(where);
        let candles = stage !== 'outage';
        p.navigationReader = () => (candles ? p.readerIdentity() : null);
        if (stage === 'empty') requests[0].complete();
        else if (stage === 'invalid') send(0, '');
        else if (stage === 'deleted') requests[0].error(new ScriptingApiError('Missing', '-14'));
        else if (stage === 'unshared')
          requests[0].error(new ScriptingApiError('Forbidden', null, null, 403));
        else requests[0].error(new Error('Unavailable'));
        TestBed.tick();
        expect.soft(p.savedEntries.activeReads).toBe(0);
        expect(requests[0].observed).toBe(false);
        const message = p.pinePauseRows().join(' ');
        expect
          .soft(message)
          .toContain(
            stage === 'deleted'
              ? 'deleted'
              : stage === 'unshared'
                ? 'no longer shared'
                : 'Reload to retry',
          );
        // An unrelated run changing must not start a loop.
        seedScriptAttachments(p, (rows: ChartScriptRun[]) => [...rows]);
        TestBed.tick();
        p.syncPinePermissions();
        expect(requests).toHaveLength(1);
        expect(runOnChart).not.toHaveBeenCalled();
        if (stage === 'deleted' || stage === 'unshared') return;
        candles = true;
        if (stage === 'regrant') {
          permissions.set([]);
          TestBed.tick();
          permissions.set([Permission.AccessViewer]);
        } else {
          p.resumePine();
          p.resumePine();
        }
        TestBed.tick();
        expect(requests).toHaveLength(2);
        expect(p.pinePauseRows().join(' ')).toContain('reading the saved script');
        send(1, 'plot(low)');
        TestBed.tick();
        p.resumePine();
        expect(p.savedEntries.activeReads).toBe(0);
        expect(p.pinePauseRows()).toEqual([]);
        expect(requests).toHaveLength(2);
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['plot(low)']);
        expect(p.scriptRuns()).toMatchObject([
          { item: { pineSource: 'plot(low)' }, values, display },
        ]);
      },
    );
  });

  describe.each(['main', 'layout', 'linked', 'both'] as const)(
    'saved script on %s during permission recovery',
    (where) => {
      it.each([
        'push',
        'reconnect',
        'same text',
        'old reply first',
        'remove',
        'reader',
        'revoked',
        'repeated',
      ])('runs only the latest attached source (%s)', (stage) => {
        const {
          p,
          panels,
          reader,
          permissions,
          requests,
          trigger,
          send,
          runOnChart,
          values,
          display,
        } = recoveringSavedScript(where);
        const previous = requests.length;
        trigger(stage === 'reconnect' ? stage : 'push');
        if (stage === 'repeated') trigger('reconnect');
        expect(requests).toHaveLength(previous + (stage === 'repeated' ? 2 : 1));
        const newest = requests.length - 1;
        expect.soft(requests.slice(0, newest).some((r) => r.observed)).toBe(false);
        if (stage === 'old reply first') {
          for (let i = 0; i < newest; ++i) send(i, 'stale');
          TestBed.tick();
          expect(runOnChart).not.toHaveBeenCalled();
        }
        if (stage === 'remove') {
          if (where !== 'linked') p.removeScriptFromChart('mine:9');
          panels.set([]);
        }
        if (stage === 'reader') reader.set('other');
        if (stage === 'revoked') permissions.set([]);
        const text = stage === 'same text' ? '// mine:9' : 'plot(close)';
        send(newest, text);
        TestBed.tick();
        for (let i = 0; i < newest; ++i) send(i, 'stale');
        TestBed.tick();
        if (['remove', 'reader', 'revoked'].includes(stage)) {
          expect(runOnChart).not.toHaveBeenCalled();
          return;
        }
        expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
          where === 'both' ? [text, text] : [text],
        );
        if (where !== 'linked') {
          expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: text }, values, display }]);
          expect(p.pendingScripts().size).toBe(0);
          expect(p.pinePauseRows()).toEqual([]);
        }
        if (where === 'linked' || where === 'both') {
          expect(panels()[0].scripts[0]).toMatchObject({
            item: { pineSource: text },
            values: { len: 8 },
            ranTo: 1234,
            error: null,
          });
        }
      });
    },
  );

  it.each([
    'push',
    'reconnect',
    'same source',
    'landed',
    'removed',
    'reader',
    'revoked',
    'superseded',
  ])('checks saved changes during a layout’s first calculation after recovery (%s)', (stage) => {
    const { p, reader, permissions, requests, trigger, send, runOnChart, values, display } =
      recoveringSavedScript('layout');
    const calculation = new Subject<ChartScriptResult>();
    runOnChart.mockReturnValueOnce(calculation);
    send(0, 'first');
    TestBed.tick();
    expect(calculation.observed).toBe(true);
    expect(p.pendingScripts().get('mine:9').item.pineSource).toBe('first');
    trigger(stage === 'reconnect' ? stage : 'push');
    expect(requests).toHaveLength(2);
    const finish = () => {
      calculation.next(ok(item('mine:9', 'indicator', 'first')));
      calculation.complete();
      TestBed.tick();
    };
    if (stage === 'landed') finish();
    if (stage === 'removed') p.removeScriptFromChart('mine:9');
    if (stage === 'reader') reader.set('other');
    if (stage === 'revoked') permissions.set([]);
    if (stage === 'superseded') p.runScript(item('mine:9', 'indicator', 'manual'), values, true);
    send(1, stage === 'same source' ? 'first' : 'newest');
    TestBed.tick();
    if (stage === 'same source') expect(calculation.observed).toBe(true);
    if (stage === 'push' || stage === 'reconnect') expect(calculation.observed).toBe(false);
    finish();
    const ignored = ['removed', 'reader', 'revoked'].includes(stage);
    const source = stage === 'same source' ? 'first' : stage === 'superseded' ? 'manual' : 'newest';
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
      ignored || stage === 'same source' ? ['first'] : ['first', source],
    );
    if (ignored) expect(p.scriptRuns()).toEqual([]);
    else expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: source }, values, display }]);
  });

  it.each(['main finished', 'panel finished', 'refused', 'remove main', 'remove panel'])(
    'shares one replacement read across independently recovering panes (%s)',
    (stage) => {
      const { p, panels, requests, trigger, send, runOnChart } = recoveringSavedScript('both');
      expect(requests).toHaveLength(1);
      const unfinished = new Subject<ChartScriptResult>();
      if (stage.endsWith('finished')) {
        const finishedMain = stage === 'main finished';
        const answer = (it: ChartScriptItem, symbol?: string) =>
          (symbol === 'EURUSD') === finishedMain ? of(ok(it)) : unfinished;
        runOnChart.mockImplementationOnce(answer).mockImplementationOnce(answer);
        send(0, 'previous');
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledTimes(2);
        expect(unfinished.observed).toBe(true);
        expect(p.scriptRuns()[0].item.pineSource === 'previous').toBe(finishedMain);
        expect(panels()[0].scripts[0].item.pineSource === 'previous').toBe(!finishedMain);
        runOnChart.mockClear();
      }
      const before = requests.length;
      trigger('push');
      expect(requests).toHaveLength(before + 1);
      expect(requests.slice(0, before).some((r) => r.observed)).toBe(false);
      if (stage === 'remove main') p.removeScriptFromChart('mine:9');
      if (stage === 'remove panel') panels.set([]);
      if (stage === 'refused') {
        requests[before].error(new Error('no longer readable'));
        TestBed.tick();
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.pinePauseRows().join(' ')).toContain('could not be read');
        expect(panels()[0].scripts[0].error).toContain('no longer readable');
        trigger('reconnect');
        expect(requests).toHaveLength(before + 2);
      }
      send(requests.length - 1, 'newest');
      TestBed.tick();
      expect(unfinished.observed).toBe(false);
      unfinished.next(ok(item('mine:9', 'indicator', 'previous')));
      unfinished.complete();
      for (let i = 0; i < before; ++i) send(i, 'late');
      TestBed.tick();
      expect(runOnChart).toHaveBeenCalledTimes(stage.startsWith('remove') ? 1 : 2);
      expect(runOnChart.mock.calls.every(([it]) => it.pineSource === 'newest')).toBe(true);
      if (stage !== 'remove main') expect(p.scriptRuns()[0].item.pineSource).toBe('newest');
      if (stage !== 'remove panel') expect(panels()[0].scripts[0].item.pineSource).toBe('newest');
    },
  );

  it.each(['late history', 'cached fallback', 'same grant'])(
    'retires the idle service when only the page observes a grant change (%s)',
    (stage) => {
      const { p } = page();
      const id = { tenantId: 3, userKey: 'u24' };
      appStorage.setIdentity(id);
      onTestFinished(() => appStorage.setIdentity(null));
      const permissions = signal<string[]>([Permission.AccessViewer]);
      const auth = {
        storageIdentity: signal(id),
        hasPermission: (key: string) => permissions().includes(key),
      };
      const versions = new Subject<unknown>();
      const service = Injector.create({
        providers: [
          { provide: AuthService, useValue: auth },
          {
            provide: FeatureFlagsService,
            useValue: { isOn: (key: string) => key === 'chart-readability' },
          },
          { provide: NotificationService, useValue: { error: vi.fn() } },
          { provide: ThemeService, useValue: { theme: () => 'light' } },
          { provide: StrategiesService, useValue: {} },
          {
            provide: ScriptingService,
            useValue: {
              listChartScripts: () =>
                of([{ id: 7, name: 'Private', pineSource: 'plot(low)', kind: 'indicator' }]),
              listChartScriptVersions: () => versions,
            },
          },
          ChartScriptService,
        ],
      }).get(ChartScriptService);
      p.readability = true;
      p.displayAuth = auth;
      p.chartScripts = service;
      p.scriptAccess = p.createScriptAccess();
      expect(p.scriptAccess().allowed).toBe(true);
      expect(service.savedScripts()[0].source).toBe('plot(low)');
      const next = vi.fn(),
        error = vi.fn();
      service.versions('7').subscribe({ next, error });
      // No saved-scripts menu or editor is mounted while permission is absent.
      const kept = stage === 'same grant';
      permissions.set(
        kept ? [Permission.AccessViewer, Permission.MarketdataRead] : [Permission.MarketdataRead],
      );
      expect(p.scriptAccess().allowed).toBe(kept);
      permissions.set([Permission.AccessViewer]);
      expect(p.scriptAccess().allowed).toBe(true);
      versions.next([{ note: 'private' }]);
      versions.complete();
      if (kept) {
        expect(service.savedScripts()).toHaveLength(1);
        expect(next).toHaveBeenCalledOnce();
        expect(error).not.toHaveBeenCalled();
      } else if (stage === 'cached fallback') expect(service.savedScripts()).toHaveLength(0);
      else {
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledOnce();
      }
    },
  );

  it.each(['pending', 'reconnect', 'push', 'same grant', 'flag off'])(
    'checks access.viewer on a saved script refresh while candles remain readable (%s)',
    (stage) => {
      const { p, send, requests, permissions, runOnChart } = refresh(stage !== 'flag off');
      p.scriptCatalog = () => ({});
      p.onEditorSaved = vi.fn();
      if (stage === 'pending') p.recheckSavedScripts();
      permissions.set(
        stage === 'same grant'
          ? [Permission.AccessViewer, Permission.MarketdataRead]
          : [Permission.MarketdataRead],
      );
      if (stage === 'push') p.onChartScriptChanged({ chartScriptId: 9 });
      else if (stage !== 'pending') p.recheckSavedScripts();
      const allowed = stage === 'same grant' || stage === 'flag off';
      expect.soft(requests).toHaveLength(allowed || stage === 'pending' ? 1 : 0);
      if (requests.length) send(0, 'plot(private)');
      expect.soft(p.onEditorSaved).not.toHaveBeenCalled();
      expect(runOnChart).toHaveBeenCalledTimes(allowed ? 2 : 0);
    },
  );
  it.each(
    ['reconnect', 'push'].flatMap((trigger) =>
      ['linked', 'main', 'mixed', 'same reader', 'no permission', 'flag off'].map(
        (owner) => [trigger, owner] as const,
      ),
    ),
  )('checks the owner before a saved script lookup on %s (%s)', (trigger, owner) => {
    const { p, panels, reader, requests, runOnChart, send } = refresh(owner !== 'flag off');
    p.scriptCatalog = () => ({});
    p.onEditorSaved = vi.fn();
    if (owner === 'main') panels.set([]);
    if (owner === 'linked') seedScriptAttachments(p, []);
    if (owner !== 'same reader') reader.set(owner === 'no permission' ? null : 'two');
    if (owner === 'mixed')
      panels.update((list) =>
        list.map((row) => ({
          ...row,
          scripts: row.scripts.map((script) => ({ ...script, reader: 'two' })),
        })),
      );
    if (trigger === 'push') p.onChartScriptChanged({ chartScriptId: 9 });
    else p.recheckSavedScripts();
    const allowed = ['mixed', 'same reader', 'flag off'].includes(owner);
    expect.soft(requests).toHaveLength(Number(allowed));
    expect.soft(p.onEditorSaved).toHaveBeenCalledTimes(Number(allowed && trigger === 'push'));
    if (requests.length) send(0, 'plot(low)');
    expect(runOnChart).toHaveBeenCalledTimes(allowed ? (owner === 'mixed' ? 1 : 2) : 0);
    if (owner === 'mixed') {
      expect(p.scriptRuns()[0].item.pineSource).toBe('// mine:9');
      expect(panels()[0].scripts[0].item.pineSource).toBe('plot(low)');
    }
  });

  it.each(['initial load', 'retry'])(
    'applies the saved script when a panel finishes its %s before the source arrives',
    (reason) => {
      const { panels, read, send, runOnChart } = refresh();
      const copy = panels()[0];
      if (reason === 'retry') panels.set([{ ...copy, bars: [], load: { kind: 'error' } }]);
      panels.set([{ ...copy, bars: [], load: { kind: 'loading' } }]);
      read();
      panels.update((rows) =>
        rows.map((p) => ({ ...p, bars: [{ time: 6789 }], load: { kind: 'ready' } })),
      );
      send(0, '// saved while loading');
      const script = panels()[0].scripts[0];
      expect(script.item.pineSource).toBe('// saved while loading');
      expect(script.values).toBe(copy.scripts[0].values);
      expect(runOnChart).toHaveBeenCalledTimes(2);
    },
  );
  it.each(['loaded', 'pending', 'flag off', 'revoked', 'regrant', 'same grant'])(
    'does not offer a stale script catalog after a reader switch (%s)',
    (stage) => {
      const { p } = page();
      const identity = signal('first');
      const old = new Subject<unknown>();
      const catalog = { mine: [item('mine:9')] };
      const fresh = {
        mine: [item('mine:9', 'indicator', 'plot(high)')],
        strategies: [],
        examples: [],
      };
      p.readability = stage !== 'flag off';
      const permissions = signal<string[]>([Permission.AccessViewer]);
      p.displayAuth = { hasPermission: (key: string) => permissions().includes(key) };
      p.chartScripts.strategyReadAllowed = computed(() =>
        p.displayAuth.hasPermission(Permission.StrategiesRead),
      );
      p.chartScripts.savedReadAllowed = computed(() =>
        p.displayAuth.hasPermission(Permission.AccessViewer),
      );
      p.readerIdentity = identity;
      p.scriptAccess = p.createScriptAccess();
      p.scriptCatalog = p.createScriptCatalog();
      p.dialogTab = signal('indicators');
      p.indicatorMenuOpen = signal(false);
      p.chartScripts.listItems = vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(of(fresh));
      p.openStudiesDialog();
      if (stage !== 'pending') {
        old.next(catalog);
        expect(p.scriptCatalog()).toBe(catalog);
      }
      if (stage === 'revoked' || stage === 'regrant') permissions.set([Permission.MarketdataRead]);
      else if (stage === 'same grant')
        permissions.set([Permission.AccessViewer, Permission.MarketdataRead]);
      else identity.set('second');
      if (stage === 'flag off' || stage === 'same grant') {
        expect(p.scriptCatalog()).toBe(catalog);
        return;
      }
      expect(p.scriptCatalog()).toBeNull();
      expect(p.chartScripts.listItems).toHaveBeenCalledOnce();
      if (stage === 'revoked') {
        old.next(catalog);
        expect(p.scriptCatalog()).toBeNull();
        return;
      }
      if (stage === 'regrant') permissions.set([Permission.AccessViewer]);
      p.openStudiesDialog();
      old.next(catalog);
      expect(p.scriptCatalog()).toBe(fresh);
      expect(p.scriptItemByKey('mine:9').pineSource).toBe('plot(high)');
    },
  );

  it.each(['main inputs', 'pane inputs', 'symbol', 'removed', 'failed', 'third', 'during grant'])(
    'uses the latest saved text when a matching pane needs an independent run (%s)',
    (stage) => {
      const { p, trigger, panels, send, requests, runOnChart } = recoveringSavedScript('shared');
      const first = new Subject<ChartScriptResult>();
      if (stage === 'during grant') runOnChart.mockReturnValueOnce(first);
      send(0, 'first');
      TestBed.tick();
      trigger('push');
      if (stage === 'during grant') {
        first.next(ok(item('mine:9', 'indicator', 'first')));
        first.complete();
        TestBed.tick();
      }
      const pending = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(pending);
      send(1, 'second');
      TestBed.tick();
      expect(p.linked.panelLayerMap().get('p')).toEqual([]);
      if (stage === 'third') {
        trigger('push');
        runOnChart.mockReturnValueOnce(new Subject<ChartScriptResult>());
        send(2, 'third');
      }
      if (stage === 'failed') pending.error(new Error('Interrupted'));
      if (stage === 'main inputs') restartSettings(p).apply('mine:9', { len: 18 });
      else if (stage === 'removed') p.removeScriptFromChart('mine:9');
      else
        panels.update(([panel]) => [
          stage === 'symbol'
            ? { ...panel, symbol: 'GBPUSD' }
            : {
                ...panel,
                scripts: [{ ...panel.scripts[0], values: { len: 18 } }],
              },
        ]);
      TestBed.tick();
      const latest = stage === 'third' ? 'third' : 'second';
      const expected = ['first', 'second'];
      if (stage === 'third' || stage === 'main inputs') expected.push(latest);
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual([...expected, latest]);
      expect(requests).toHaveLength(stage === 'third' ? 3 : 2);
      const independent = panels()[0].scripts[0];
      expect(independent.item.pineSource).toBe(latest);
      expect(independent.result).toBeTruthy();
      expect(p.linked.panelLayerMap().get('p')[0].result).toBe(independent.result);
    },
  );

  it.each(['calculating', 'failed', 'restarted'])(
    'a previously shared pane never adopts superseded main plots (%s)',
    (stage) => {
      const { p, trigger, send, runOnChart, panels, requests } = recoveringSavedScript('shared');
      send(0, 'first');
      TestBed.tick();
      const layers = () => p.linked.panelLayerMap().get('p');
      expect(layers()[0].result).toBe(p.scriptRuns()[0].result);
      const next = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(next);
      trigger('push');
      send(1, 'second');
      TestBed.tick();
      expect.soft(layers()).toEqual([]);
      if (stage === 'failed') {
        next.error(new Error('Calculation failed'));
        p.rerunQuietly('mine:9', p.runScheduler.begin('mine:9'));
        TestBed.tick();
        expect(layers()).toEqual([]);
        expect(p.scriptFailures().get('mine:9')?.message).toContain('Calculation failed');
      } else {
        if (stage === 'restarted') {
          const values = { len: 36 };
          panels.update((list) =>
            list.map((panel) => ({
              ...panel,
              scripts: panel.scripts.map((s) => ({ ...s, values })),
            })),
          );
          restartSettings(p).apply('mine:9', values);
        }
        next.next(ok(item('mine:9', 'indicator', 'second')));
        next.complete();
        TestBed.tick();
        expect(layers()[0].result).toBe(p.scriptRuns()[0].result);
        expect(panels()[0].scripts[0].item.pineSource).toBe('second');
      }
      expect(requests).toHaveLength(2);
      expect(runOnChart.mock.calls.map(([s]) => s.pineSource)).toEqual(
        stage === 'restarted' ? ['first', 'second', 'second'] : ['first', 'second'],
      );
    },
  );

  it.each(['running', 'failed'])(
    'does not resync a warm session of superseded saved text (%s)',
    (stage) => {
      const { p, read, send, panels, reader, runOnChart } = refresh();
      panels.set([]);
      p.runReader = p.readerIdentity = p.navigationReader = reader;
      p.scriptAccess = p.createScriptAccess();
      const key = 'mine:9';
      p.warmSessions.attach(
        key,
        {
          id: 'prior',
          warm: true,
          seq: 3,
          barIndex: 30,
          fromBar: 0,
          lastBarForming: true,
          delta: false,
        },
        0,
        null,
        reader(),
      );
      p.scriptingApi.sessionFrame = vi.fn(() => of({ sessionId: 'prior', seq: 3 }));
      p.resyncWarm(key);
      expect(p.scriptingApi.sessionFrame).toHaveBeenCalledExactlyOnceWith('prior', 3);
      const second = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(second);
      read();
      send(0, 'second');
      if (stage === 'failed') second.error(new Error('Failed'));
      p.resyncWarm(key);
      expect(p.scriptingApi.sessionFrame).toHaveBeenCalledOnce();
    },
  );

  function pickSavedIndicator(p: Page, text: string) {
    p.indicatorMenuOpen = signal(true);
    p.scriptCatalog = () => ({
      mine: [item('mine:9', 'indicator', text)],
      strategies: [],
      examples: [],
    });
    p.onDialogPick({ kind: 'script', id: 'mine:9' });
    expect(p.indicatorMenuOpen()).toBe(false);
  }

  for (const where of ['main', 'shared', 'layout', 'push', 'shared push'] as const) {
    for (const catalog of ['older', 'verified'])
      it.each(['open', 'failed'])(
        `keeps the verified calculation on a dialog pick (${where}, ${catalog} catalog, %s)`,
        (stage) => {
          vi.useFakeTimers();
          const shared = where.startsWith('shared');
          const push = where.endsWith('push');
          const { p, runOnChart, trigger, requests, send, values, display } = recoveringSavedScript(
            shared ? 'shared' : where === 'layout' ? 'layout' : 'main',
            true,
          );
          const key = 'mine:9';
          const number = p.attachments.find(key).attachment;
          if (push) {
            send(0, 'older');
            TestBed.tick();
            trigger('push');
            runOnChart.mockClear();
          }
          const count = push ? 2 : 1;
          const first = new Subject<ChartScriptResult>();
          runOnChart.mockReturnValueOnce(first);
          send(count - 1, 'verified');
          TestBed.tick();
          expect(first.observed).toBe(true);
          const verified = runOnChart.mock.calls[0][0];
          const retry = new Subject<ChartScriptResult>();
          const failed = stage === 'failed';
          if (failed) {
            first.error(new Error('Calculation failed'));
            TestBed.tick();
            expect(p.attachments.find(key).state).toBe('failed');
            runOnChart.mockReturnValueOnce(retry);
          }
          pickSavedIndicator(p, catalog);
          TestBed.tick();
          const active = failed ? retry : first;
          expect.soft(active.observed).toBe(true);
          const expected = failed ? 2 : 1;
          expect.soft(runOnChart).toHaveBeenCalledTimes(expected);
          expect.soft(runOnChart.mock.calls.every(([it]) => it === verified)).toBe(true);
          expect
            .soft(runOnChart.mock.calls.map((call) => call.at(3)))
            .toEqual(Array(expected).fill(values));
          expect(requests).toHaveLength(count);
          if (shared) expect(p.linked.panelLayerMap().get('p')).toEqual([]);
          active.next(ok(verified, ' accepted'));
          active.complete();
          TestBed.tick();
          expect(p.attachments.find(key)).toMatchObject({
            attachment: number,
            state: 'current',
            run: {
              item: { pineSource: 'verified' },
              result: { title: key + ' accepted' },
              values,
              display,
            },
          });
          expect(p.pinePauseRows()).toEqual([]);
          expect(p.scriptFailures().has(key)).toBe(false);
          if (shared)
            expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
          TestBed.runInInjectionContext(() => p.watchLivePine());
          TestBed.tick();
          p.bars.set([{ time: 1000, open: 1, low: 1, high: 2, close: 2 }]);
          TestBed.tick();
          vi.advanceTimersByTime(6000);
          TestBed.tick();
          expect(runOnChart).toHaveBeenCalledTimes(expected + 1);
          expect(runOnChart.mock.calls.at(-1)![0]).toBe(verified);
          expect(requests).toHaveLength(count);
        },
      );

    if (where === 'push' || where === 'shared push') continue;
    it(`keeps the failed dialog read when the earlier quiet result lands (${where})`, () => {
      const { p, trigger, requests, send, runOnChart, values } = recoveringSavedScript(where);
      send(0, 'first');
      TestBed.tick();
      const key = 'mine:9';
      const current = p.scriptRuns()[0];
      const quiet = new Subject<ChartScriptResult>();
      runOnChart.mockClear();
      runOnChart.mockReturnValueOnce(quiet);
      p.runScript(current.item, values, true, undefined, p.runScheduler.begin(key));
      trigger('push');
      pickSavedIndicator(p, 'catalog');
      TestBed.tick();
      expect(quiet.observed).toBe(true);
      expect(requests).toHaveLength(2);
      requests[1].error(new Error('Offline'));
      TestBed.tick();
      const failure = p.scriptFailures().get(key);
      expect(failure.message).toContain('Reload to retry');
      quiet.next(ok(current.item, ' quiet'));
      quiet.complete();
      TestBed.tick();
      expect.soft(p.scriptFailures().get(key)).toBe(failure);
      expect.soft(p.attachments.find(key).state).toBe('failed');
      expect.soft(p.pinePauseRows().join(' ')).toContain('Reload to retry');
      expect.soft(requests).toHaveLength(2);
      if (where === 'shared') expect(p.linked.panelLayerMap().get('p')).toEqual([]);
      p.resumePine();
      TestBed.tick();
      expect(requests).toHaveLength(3);
      send(2, 'newest');
      TestBed.tick();
      expect(requests).toHaveLength(3);
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['first', 'newest']);
      expect(p.pinePauseRows()).toEqual([]);
      expect(p.scriptFailures().has(key)).toBe(false);
      if (where === 'shared')
        expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
    });
  }

  it.each(['verified', 'reading', 'editor', 'other reader'])(
    'restores the step over an unfinished addition of the same key (%s)',
    async (stage) => {
      const { p, trigger, requests, send, runOnChart, values, display } =
        recoveringSavedScript('main');
      send(0, 'first');
      TestBed.tick();
      const editor = stage === 'editor';
      const key = editor ? 'editor:local' : 'mine:9';
      if (editor) {
        p.removeScriptFromChart('mine:9');
        p.runScript(item(key, 'indicator', 'accepted copy'), values);
        p.setScriptDisplay(key, display);
        TestBed.tick();
      }
      const undo = chartHistory(p);
      const before = undo.undoableState();
      const original = p.attachments.find(key).attachment;
      if (!editor) trigger('push');
      p.removeScriptFromChart(key);
      undo.noteUndoable(undo.undoableState());
      undo.commitUndoStep();
      TestBed.tick();
      if (!editor && stage !== 'reading') {
        send(1, 'newest');
        TestBed.tick();
      }
      const pending = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(pending);
      const foreign = stage === 'other reader';
      if (foreign) p.runReader = () => 'other';
      const added = item(key, 'indicator', 'unfinished');
      p.runScript(
        added,
        { len: 55 },
        false,
        undefined,
        undefined,
        editor ? { replaces: null } : undefined,
      );
      TestBed.tick();
      const number = p.attachments.find(key).attachment;
      expect(number).not.toBe(original);
      expect(pending.observed).toBe(true);
      expect(p.workspaceScripts()).toEqual([]);
      runOnChart.mockClear();
      undo.undo();
      await Promise.resolve();
      TestBed.tick();
      if (foreign) {
        expect(pending.observed).toBe(true);
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.workspaceScripts()).toEqual([]);
        expect(p.attachments.find(key)).toMatchObject({
          attachment: number,
          pending: { reader: 'other', values: { len: 55 } },
        });
        expect(requests).toHaveLength(2);
        return;
      }
      expect.soft(pending.observed).toBe(false);
      expect.soft(p.workspaceScripts()[0]).toMatchObject({ key, values, display });
      pending.next(ok(added, ' obsolete'));
      pending.complete();
      TestBed.tick();
      if (stage === 'reading') {
        expect.soft(p.workspaceScripts()).toEqual(before.scripts);
        expect(runOnChart).not.toHaveBeenCalled();
        send(1, 'newest');
        TestBed.tick();
      }
      const source = editor ? 'accepted copy' : 'newest';
      expect(requests).toHaveLength(editor ? 1 : 2);
      expect(runOnChart.mock.calls.map((c) => [c[0].pineSource, c.at(3)])).toEqual([
        [source, values],
      ]);
      expect(p.attachments.find(key)).toMatchObject({
        attachment: number,
        state: 'current',
        run: { item: { pineSource: source }, values, display },
      });
      undo.noteUndoable(undo.undoableState());
      undo.commitUndoStep();
      expect(undo.canRedo()).toBe(true);
      undo.redo();
      await Promise.resolve();
      TestBed.tick();
      expect(p.workspaceScripts()).toEqual([]);
      expect(p.attachments.find(key)).toBeUndefined();
      expect(runOnChart).toHaveBeenCalledTimes(1);
      expect(requests).toHaveLength(editor ? 1 : 2);
    },
  );

  for (const direction of ['Undo', 'Redo'] as const)
    for (const stage of ['first calculation', 'completed', 'quiet', 'regrant'] as const)
      it.each(['answer', 'failure', 'echo'])(
        `applies ${direction} inputs before a saved read answers (${stage}, %s)`,
        async (answer) => {
          const { p, trigger, send, runOnChart, requests, permissions, values, display } =
            recoveringSavedScript('main');
          send(0, 'first');
          TestBed.tick();
          const key = 'mine:9';
          const undo = chartHistory(p);
          const before = undo.undoableState();
          const inputs = { len: 31 };
          const style = { precision: 5 };
          const redo = direction === 'Redo';
          if (redo)
            undo.undoHistory.record({
              kind: 'chart',
              label: 'add',
              before: { ...before, scripts: [] },
              after: before,
            });
          restartSettings(p).apply(key, inputs);
          p.setScriptDisplay(key, style);
          TestBed.tick();
          undo.noteUndoable(undo.undoableState());
          undo.commitUndoStep();
          if (redo) {
            undo.undo();
            await Promise.resolve();
            undo.undo();
            await Promise.resolve();
          } else {
            p.removeScriptFromChart(key);
            undo.noteUndoable(undo.undoableState());
            undo.commitUndoStep();
          }
          TestBed.tick();
          expect(p.workspaceScripts()).toEqual([]);
          trigger('push');
          const step = () => (redo ? undo.redo() : undo.undo());
          step();
          await Promise.resolve();
          TestBed.tick();
          expect(requests).toHaveLength(2);
          const number = p.attachments.find(key).attachment;
          const first = new Subject<ChartScriptResult>();
          if (stage === 'first calculation') runOnChart.mockReturnValueOnce(first);
          send(1, 'intermediate');
          TestBed.tick();
          expect(first.observed).toBe(stage === 'first calculation');
          if (stage === 'quiet') {
            runOnChart.mockReturnValueOnce(first);
            const active = p.scriptRuns()[0];
            p.runScript(active.item, active.values, true, undefined, p.runScheduler.begin(key));
            expect(first.observed).toBe(true);
          }
          if (stage === 'regrant') {
            permissions.set([]);
            TestBed.tick();
            permissions.set([Permission.AccessViewer]);
            TestBed.tick();
          } else trigger('push');
          expect(requests).toHaveLength(3);
          expect(requests[2].observed).toBe(true);
          runOnChart.mockClear();
          const expected = { values: redo ? inputs : values, display: redo ? style : display };
          step();
          expect.soft(p.workspaceScripts()).toMatchObject([{ key, ...expected }]);
          const row = p.attachments.find(key);
          expect.soft((row.run ?? row.pending).values).toEqual(expected.values);
          expect.soft(row.attachment).toBe(number);
          expect.soft(first.observed).toBe(false);
          first.next(ok(item(key, 'indicator', 'intermediate'), ' obsolete'));
          first.complete();
          await Promise.resolve();
          TestBed.tick();
          expect.soft(p.workspaceScripts()).toMatchObject([{ key, ...expected }]);
          if (stage === 'first calculation') expect.soft(p.scriptRuns()).toEqual([]);
          expect.soft(runOnChart).not.toHaveBeenCalled();
          expect(requests).toHaveLength(3);
          expect(requests[2].observed).toBe(true);
          const failed = answer === 'failure';
          if (failed) {
            requests[2].error(new Error('Offline'));
            TestBed.tick();
            expect.soft(p.pinePauseRows().join(' ')).toContain('Reload');
            expect.soft(p.workspaceScripts()).toMatchObject([{ key, ...expected }]);
            expect.soft(runOnChart).not.toHaveBeenCalled();
            expect(requests).toHaveLength(3);
            p.resumePine();
            TestBed.tick();
            expect(requests).toHaveLength(4);
          }
          const newest = answer === 'echo' ? 'intermediate' : 'newest';
          send(failed ? 3 : 2, newest);
          TestBed.tick();
          expect(requests).toHaveLength(failed ? 4 : 3);
          expect(runOnChart.mock.calls.map((c) => [c[0].pineSource, c.at(3)])).toEqual([
            [newest, expected.values],
          ]);
          expect(p.attachments.find(key)).toMatchObject({
            attachment: number,
            state: 'current',
            run: { item: { pineSource: newest }, ...expected },
          });
          expect(p.pinePauseRows()).toEqual([]);
          expect(p.scriptFailures().has(key)).toBe(false);
        },
      );

  for (const kind of ['editor copy', 'engine strategy'])
    it.each(['inputs', 'inputs and display'])(
      `keeps Redo after a late ${kind} result lands (%s)`,
      async (change) => {
        vi.useFakeTimers();
        const { p, send, runOnChart, requests, permissions } = recoveringSavedScript('main');
        send(0, 'first');
        TestBed.tick();
        p.removeScriptFromChart('mine:9');
        permissions.set([Permission.AccessViewer, Permission.StrategiesRead]);
        TestBed.tick();
        const chosen =
          kind === 'editor copy'
            ? { ...item('editor:mine:9'), editorSavedId: '9' }
            : { ...item('strategy:3', 'strategy'), source: 'strategy' as const, strategyId: 3 };
        const key = chosen.key;
        const values = { len: 14 };
        const display = { precision: 3 };
        p.runScript(chosen, values);
        p.setScriptDisplay(key, display);
        TestBed.tick();
        const undo = chartHistory(p);
        const before = p.workspaceScripts();
        const inputs = { len: 31 };
        restartSettings(p).apply(key, inputs);
        if (change === 'inputs and display') p.setScriptDisplay(key, { precision: 5 });
        TestBed.tick();
        const after = p.workspaceScripts();
        undo.noteUndoable(undo.undoableState());
        undo.commitUndoStep();

        const response = new Subject<ChartScriptResult>();
        runOnChart.mockClear();
        runOnChart.mockReturnValueOnce(response);
        undo.undo();
        expect.soft(p.workspaceScripts()).toEqual(before);
        expect.soft(p.scriptRuns()[0]).toMatchObject({ values, display });
        expect(response.observed).toBe(true);
        await Promise.resolve();
        TestBed.tick();
        const revision = undo.undoHistory.revision();
        response.next(ok(chosen, ' restored'));
        response.complete();
        TestBed.tick();
        undo.noteUndoable(undo.undoableState());
        vi.advanceTimersByTime(500);
        expect.soft(p.workspaceScripts()).toEqual(before);
        expect.soft(undo.undoHistory.revision()).toBe(revision);
        expect.soft(undo.canRedo()).toBe(true);
        undo.redo();
        await Promise.resolve();
        TestBed.tick();
        expect(p.workspaceScripts()).toEqual(after);
        expect(runOnChart.mock.calls.map((c) => c.at(3))).toEqual([values, inputs]);
        expect(requests).toHaveLength(1);
      },
    );

  function reloadSameSeries(p: Page, grant: boolean) {
    let answer!: () => void;
    const bars = [{ time: 3600000, open: 1, high: 2, low: 1, close: 2, volume: 3 }];
    const feed = {
      selectReader: vi.fn(),
      invalidate: vi.fn(),
      learnSession: vi.fn(),
      minuteBarsSince: vi.fn(async () => []),
      getBars: vi.fn(
        () =>
          new Promise((resolve) => {
            answer = () => resolve({ bars });
          }),
      ),
    };
    const session = new ChartSessionStore({ feed } as never);
    session.acceptBars(p.symbol(), p.resolution(), bars);
    Object.assign(p, {
      session,
      feed,
      loading: session.loading,
      error: session.error,
      bars: session.bars,
      barsFor: session.barsFor,
      candleAccessVersion: 1,
      candleRequests: new RequestSequencer(),
      canReadCandles: () => true,
      navigationReader: ChartAnalysisPageComponent.prototype['navigationReader'].bind(p),
      accountScope: { accountIdsKey: () => '7' },
      exportReader: signal(grant ? p.readerIdentity() : ''),
      candleScope: () => JSON.stringify([p.readerIdentity(), p.symbol(), p.resolution()]),
      candleRefusal: signal(null),
      host: () => null,
      drawings: { setScope: vi.fn() },
      loadTradingOverlays: vi.fn(),
      loadEvents: vi.fn(),
      syntheticTicks: { reset: vi.fn() },
      syntheticNote: signal(null),
    });
    const reload = p.reload();
    expect(session.awaitingHistory).toBe(true);
    expect(!!p.navigationReader()).toBe(grant);
    return async () => {
      answer();
      await reload;
      expect(feed.getBars).toHaveBeenCalledOnce();
      expect(session.error()).toBeNull();
      expect(session.awaitingHistory).toBe(false);
    };
  }

  for (const direction of ['Undo', 'Redo'])
    for (const wait of ['reload', 'refresh', 'waiting for candles'])
      for (const timing of ['before', 'after'])
        it.each(['first', 'changed'])(
          `joins a save on ${direction} during same-series ${wait} with the reply ${timing} candles (%s)`,
          async (answer) => {
            const { p, trigger, send, requests, reader, runOnChart, values, display } =
              recoveringSavedScript('main');
            send(0, 'first');
            TestBed.tick();
            const key = 'mine:9';
            const undo = chartHistory(p);
            const inputs = { len: 32 };
            const style = { precision: 5 };
            restartSettings(p).apply(key, inputs);
            p.setScriptDisplay(key, style);
            TestBed.tick();
            undo.noteUndoable(undo.undoableState());
            undo.commitUndoStep();
            const redo = direction === 'Redo';
            if (redo) {
              undo.undo();
              await Promise.resolve();
              TestBed.tick();
            }
            const expected = redo ? { values: inputs, display: style } : { values, display };
            const series = { symbol: p.symbol(), resolution: p.resolution() };
            p.barsFor.set(series);
            trigger('push');
            expect(requests).toHaveLength(2);
            expect(requests[1].observed).toBe(true);
            runOnChart.mockClear();
            // A reload can temporarily have no navigation grant, or have
            // accepted a synthetic page still waiting for its first bar.
            const finish =
              wait === 'waiting for candles' ? null : reloadSameSeries(p, wait === 'refresh');
            if (!finish) p.waitingPine = { request: series, grant: reader() };
            if (redo) undo.redo();
            else undo.undo();
            expect(p.workspaceScripts()).toMatchObject([{ key, ...expected }]);
            await Promise.resolve();
            TestBed.tick();
            expect(requests[1].observed).toBe(true);
            expect.soft(p.attachments.find(key).retry?.kind).toBe('read');
            if (timing === 'before') {
              send(1, answer);
              TestBed.tick();
            }
            expect.soft(runOnChart).not.toHaveBeenCalled();
            if (finish) await finish();
            else {
              p.waitingPine = undefined;
              p.resumePine();
            }
            TestBed.tick();
            if (timing === 'after') {
              expect(runOnChart).not.toHaveBeenCalled();
              send(1, answer);
              TestBed.tick();
            }
            expect(requests).toHaveLength(2);
            expect(runOnChart.mock.calls.map((c) => [c[0].pineSource, ...c.slice(1, 4)])).toEqual([
              [answer, series.symbol, series.resolution, expected.values],
            ]);
            expect(p.attachments.find(key)).toMatchObject({
              state: 'current',
              run: { item: { pineSource: answer }, ...expected },
            });
            expect(p.pinePauseRows()).toEqual([]);
            expect(undo.canRedo()).toBe(!redo);
          },
        );

  function restartSettings(p: Page) {
    return new ScriptSettings<ChartScriptRun>(p.attachments, {
      propertiesChanged: p.readability
        ? (previous, next) => p.savedPropertiesChanged(previous, next)
        : undefined,
      reader: p.readability ? p.readerIdentity : undefined,
      canRead: p.chartScripts.savedReadAllowed,
      run: (script, values) => p.runScript(script, values, true),
      storedInputs: vi.fn(),
      saveDefault: vi.fn(),
      notify: vi.fn(),
    });
  }

  it.each([
    'reading',
    'failed read',
    'calculating',
    'failed run',
    'reset',
    'newer save',
    'save after identical text',
    'removed',
    'editor',
  ])('keeps strategy property edits with a verified saved revision (%s)', (stage) => {
    const { p, runOnChart, requests, trigger, values } = recoveringSavedScript('main', false, true);
    const settings = restartSettings(p);
    const key = 'mine:9';
    const reply = (i: number, source: string) => {
      requests[i].next(item(key, 'strategy', source));
      requests[i].complete();
    };
    const first = new Subject<ChartScriptResult>();
    const newer = stage === 'newer save' || stage === 'save after identical text';
    const initial = stage === 'save after identical text' ? '// mine:9' : 'second';
    const calculating = stage === 'calculating' || stage === 'failed run' || newer;
    if (calculating) {
      runOnChart.mockReturnValueOnce(first);
      reply(0, initial);
      if (stage === 'failed run') first.error(new Error('Calculation failed'));
    }
    if (stage === 'failed read') requests[0].error(new Error('Offline'));
    if (newer) trigger('push');
    TestBed.tick();
    const properties = { initialCapital: 5000, pyramiding: 2 };
    settings.applyProperties(key, properties);
    TestBed.tick();
    if (!calculating) expect.soft(runOnChart).not.toHaveBeenCalled();
    if (stage === 'reset') settings.applyProperties(key, {});
    if (stage === 'removed') p.removeScriptFromChart(key);
    if (stage === 'editor')
      p.runScript(item(key, 'strategy', 'manual'), values, false, undefined, undefined, {
        replaces: key,
      });
    if (stage === 'failed read') p.resumePine();
    if (newer) reply(1, 'third');
    if (!calculating) reply(stage === 'failed read' ? 1 : 0, 'second');
    TestBed.tick();
    expect(requests).toHaveLength(stage === 'failed read' || newer ? 2 : 1);
    if (stage === 'removed') {
      expect(p.scriptRuns()).toEqual([]);
      expect(runOnChart).not.toHaveBeenCalled();
      return;
    }
    const text = stage === 'editor' ? 'manual' : initial;
    const expected = calculating ? [initial, text] : [text];
    if (newer) expected.push('third');
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(expected);
    expect(first.observed).toBe(false);
    const effective = stage === 'editor' || stage === 'reset' ? undefined : properties;
    expect(runOnChart.mock.calls.at(-1)?.[0].strategyProperties).toEqual(effective);
    expect(p.scriptRuns()[0].item.strategyProperties).toEqual(effective);
    expect(p.scriptRuns()[0].values).toEqual(values);
    expect(p.pinePauseRows()).toEqual([]);
  });

  it.each([
    'inputs',
    'symbol',
    'interval',
    'style',
    'return',
    'compile',
    'transport',
    'editor',
    'third',
    'off',
  ])('keeps the saved revision through a main chart restart (%s)', (stage) => {
    ensureTestBed();
    onTestFinished(() => {
      TestBed.resetTestingModule();
    });
    const { p, panels, read, send, requests, runOnChart, reader } = refresh(stage !== 'off');
    if (p.readability) {
      p.runReader = p.readerIdentity = p.navigationReader = reader;
      p.scriptAccess = p.createScriptAccess();
    }
    panels.set([]);
    const original = p.scriptRuns()[0];
    const settings = restartSettings(p);
    TestBed.runInInjectionContext(() => {
      p.watchScriptSeries();
      p.watchScriptBasis();
    });
    TestBed.tick();
    const second = new Subject<ChartScriptResult>();
    const third = new Subject<ChartScriptResult>();
    runOnChart.mockReturnValueOnce(second);
    if (stage === 'return') runOnChart.mockReturnValueOnce(third);
    read();
    send(0, 'second');
    TestBed.tick();
    expect(second.observed).toBe(true);
    if (stage === 'third') read();
    const values = { len: 26 };
    const failed = stage === 'compile' || stage === 'transport';
    if (failed) {
      if (stage === 'compile') second.next(compileError(item('mine:9')));
      else second.error(new Error('Out of memory'));
      TestBed.tick();
      const error = p.scriptFailures().get('mine:9');
      expect(error.message).toContain(stage === 'compile' ? 'Unexpected token' : 'Out of memory');
      const request = vi.spyOn(p.runScheduler, 'request');
      p.rerunScripts(() => true);
      p.rerunQuietly('mine:9', p.runScheduler.begin('mine:9'));
      expect.soft(request).not.toHaveBeenCalled();
      expect.soft(runOnChart).toHaveBeenCalledOnce();
      expect.soft(p.scriptFailures().get('mine:9')).toEqual(error);
    }
    if (stage === 'symbol') p.symbol.set('USDJPY');
    else if (stage === 'interval') p.resolution.set('240');
    else if (stage === 'style' || stage === 'return') p.chartBasis.set('heikinashi');
    else if (stage === 'editor')
      p.runScript(item('mine:9', 'indicator', 'manual'), values, false, undefined, undefined, {
        replaces: 'mine:9',
      });
    else settings.apply('mine:9', values);
    TestBed.tick();
    if (stage === 'return') {
      p.chartBasis.set('standard');
      TestBed.tick();
      expect(third.observed).toBe(false);
    }
    if (stage === 'third') send(1, 'third');
    second.next(ok(item('mine:9', 'indicator', 'second')));
    second.complete();
    TestBed.tick();
    const expected =
      stage === 'off' ? original.item.pineSource : stage === 'editor' ? 'manual' : 'second';
    const texts = ['second', expected];
    if (stage === 'return') texts.push('second');
    if (stage === 'third') texts.push('third');
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(texts);
    expect(p.scriptFailures().has('mine:9')).toBe(false);
    expect(requests).toHaveLength(stage === 'third' ? 2 : 1);
    expect(p.scriptRuns()).toMatchObject([
      {
        item: { pineSource: texts.at(-1) },
        chartType: p.chartBasis(),
        symbol: p.symbol(),
        resolution: p.resolution(),
        values: ['symbol', 'style', 'return', 'interval'].includes(stage)
          ? original.values
          : values,
      },
    ]);
  });

  it.each([
    'reading',
    'calculating',
    'read failed',
    'run failed',
    'same text',
    'two changes',
    'editor',
    'reader',
    'removed',
  ])('keeps Settings inputs behind saved-source verification on both charts (%s)', (stage) => {
    const { p, runOnChart, requests, send, panels, reader } = recoveringSavedScript('shared');
    const settings = restartSettings(p);
    const source = stage === 'same text' ? '// mine:9' : 'second';
    const first = new Subject<ChartScriptResult>();
    const answer = new Subject<ChartScriptResult>();
    const calculating = ['calculating', 'run failed', 'same text', 'two changes'].includes(stage);
    if (calculating) {
      runOnChart.mockReturnValueOnce(first);
      send(0, source);
      if (stage === 'run failed') first.error(new Error('Calculation failed'));
    } else if (stage === 'read failed') requests[0].error(new Error('Unavailable'));
    TestBed.tick();
    const values = { len: 42 };
    const edit = stage === 'editor';
    runOnChart.mockReturnValueOnce(answer);
    if (stage === 'two changes') settings.apply('mine:9', { len: 31 });
    panels.update((list) =>
      list.map((panel) => ({ ...panel, scripts: panel.scripts.map((s) => ({ ...s, values })) })),
    );
    if (edit)
      p.runScript(item('mine:9', 'indicator', 'manual'), values, false, undefined, undefined, {
        replaces: 'mine:9',
      });
    else settings.apply('mine:9', values);
    if (stage === 'reader') reader.set('other');
    if (stage === 'removed') {
      p.removeScriptFromChart('mine:9');
      panels.set([]);
    }
    TestBed.tick();
    if (!calculating && !edit) expect.soft(runOnChart).not.toHaveBeenCalled();
    if (stage === 'read failed') {
      expect.soft(p.pinePauseRows().join(' ')).toContain('Reload');
      p.resumePine();
    }
    if (!edit && !calculating) send(stage === 'read failed' ? 1 : 0, source);
    TestBed.tick();
    if (stage === 'reader' || stage === 'removed') {
      expect(runOnChart).not.toHaveBeenCalled();
      return;
    }
    const texts = runOnChart.mock.calls.map(([it]) => it.pineSource);
    expect(texts).toEqual(
      edit ? ['manual'] : Array(stage === 'two changes' ? 3 : calculating ? 2 : 1).fill(source),
    );
    expect(runOnChart.mock.calls.at(-1)?.at(3)).toEqual(values);
    expect(first.observed).toBe(false);
    if (stage !== 'two changes') {
      expect(p.linked.panelLayerMap().get('p')).toEqual([]);
      expect(p.pinePauseRows()).toHaveLength(1);
    }
    answer.next(ok(item('mine:9', 'indicator', edit ? 'manual' : source)));
    answer.complete();
    if (edit) send(0, source);
    TestBed.tick();
    expect(p.scriptRuns()).toMatchObject([
      { item: { pineSource: edit ? 'manual' : source }, values },
    ]);
    expect(p.pinePauseRows()).toEqual([]);
    if (!edit) {
      expect(requests).toHaveLength(stage === 'read failed' ? 2 : 1);
      expect(p.linked.panelLayerMap().get('p')[0].result).toBe(p.scriptRuns()[0].result);
    }
  });

  describe.each(['main', 'linked'])('successive saved revisions on %s', (where) => {
    it.each([
      'second first',
      'third first',
      'revert',
      'echo',
      'inputs',
      'remove',
      'reattach',
      'editor',
      'older reply',
    ])('applies the latest read only to the surviving attachment (%s)', (stage) => {
      const { p, panels, read, requests, runOnChart, send, reader, panel } = refresh();
      p.runReader = p.readerIdentity = reader;
      p.scriptAccess = p.createScriptAccess();
      const main = where === 'main';
      if (main) panels.set([]);
      else seedScriptAttachments(p, []);
      const row = () => (main ? p.scriptRuns()[0] : panels()[0].scripts[0]);
      const initial = row();
      const r2 = new Subject<ChartScriptResult>();
      runOnChart.mockReturnValueOnce(r2);
      read();
      send(0, 'second');
      expect(r2.observed).toBe(true);
      read();
      const finish = () => {
        r2.next(ok(item('mine:9', 'indicator', 'second')));
        r2.complete();
      };
      if (stage === 'second first' || stage === 'inputs') finish();
      if (stage === 'inputs') {
        if (main) seedScriptAttachments(p, [{ ...row(), values: { len: 8 } }]);
        else panels.set([{ ...panels()[0], scripts: [{ ...row(), values: { len: 8 } }] }]);
      }
      if (stage === 'editor') {
        if (main) p.runScript(item('mine:9', 'indicator', 'manual'), {}, true);
        else
          panels.set([
            {
              ...panels()[0],
              scripts: [{ ...row(), item: item('mine:9', 'indicator', 'manual') }],
            },
          ]);
      }
      if (stage === 'remove' || stage === 'reattach') {
        if (main) {
          p.removeScriptFromChart('mine:9');
          if (stage === 'reattach') p.runScript(initial.item, {});
        } else {
          p.linked.removePanelScript('p', 'mine:9');
          if (stage === 'reattach') panels.set([panel()]);
        }
      }
      if (stage === 'older reply') {
        read();
        expect(requests[1].observed).toBe(false);
        send(2, 'fourth');
      }
      const newest = stage === 'echo' ? 'second' : stage === 'revert' ? '// mine:9' : 'third';
      send(1, newest);
      if (stage === 'echo') expect(r2.observed).toBe(true);
      finish();
      const texts = runOnChart.mock.calls.map(([it]) => it.pineSource);
      if (stage === 'remove' || stage === 'reattach' || stage === 'editor') {
        expect(texts).not.toContain('third');
        if (stage !== 'remove')
          expect(row().item.pineSource).toBe(stage === 'editor' ? 'manual' : '// mine:9');
        return;
      }
      const expected = stage === 'older reply' ? 'fourth' : newest;
      expect(texts).toEqual(stage === 'echo' ? ['second'] : ['second', expected]);
      expect(row().item.pineSource).toBe(expected);
      if (stage === 'inputs') {
        expect(row().values).toEqual({ len: 8 });
        expect(runOnChart.mock.calls.at(-1)?.at(3)).toEqual({ len: 8 });
      }
    });
  });

  it.each(['success', 'refusal', 'person', 'organisation', 'late refusal', 'viewer'])(
    'keeps deletion feedback with the viewer who sent it (%s)',
    (stage) => {
      const { p } = page();
      const mine = item('mine:9');
      const reply = new Subject<void>();
      const access = signal(true);
      p.readability = true;
      p.chartScripts.editorAccess = () => access;
      p.chartScripts.deleteScript = vi.fn(() => reply);
      p.scriptCatalog = signal({ mine: [mine], examples: [], strategies: [] });
      p.onDialogDelete({ id: mine.key });
      p.chartScripts.savedWriteAllowed.set(false);
      if (!['success', 'refusal'].includes(stage)) access.set(false);
      if (stage.includes('refusal')) reply.error(new Error('Delete refused'));
      else reply.next();
      expect(p.chartScripts.deleteScript).toHaveBeenCalledExactlyOnceWith('9');
      expect(p.scriptCatalog().mine).toEqual(stage === 'success' ? [] : [mine]);
      expect(p.notify.success).toHaveBeenCalledTimes(stage === 'success' ? 1 : 0);
      expect(p.notify.error).toHaveBeenCalledTimes(stage === 'refusal' ? 1 : 0);
    },
  );

  it('rejects a detail for the wrong id on both the main and linked charts', () => {
    const { p, panels, read, requests, runOnChart } = refresh();
    read();
    const wrong = { ...item('mine:10', 'indicator', 'other private source'), id: 10 };
    requests[0].next(wrong);
    requests[0].complete();
    expect(p.savedEntries.activeReads).toBe(0);
    expect(p.savedEntries.get(9).latest).toBeUndefined();
    expect(p.scriptRuns()[0].item.pineSource).toBe('// mine:9');
    expect(panels()[0].scripts[0].item.pineSource).toBe('// mine:9');
    expect(runOnChart).not.toHaveBeenCalled();
  });

  it('retires an older source lookup so it cannot undo a newer saved script on either pane', () => {
    const { p, panels, read, send, requests, runOnChart } = refresh();
    read();
    read();
    expect.soft(requests[0].observed).toBe(false);
    send(1, '// current');
    send(0, '// stale');
    expect(p.scriptRuns()[0].item.pineSource).toBe('// current');
    expect(panels()[0].scripts[0].item.pineSource).toBe('// current');
    expect(runOnChart).toHaveBeenCalledTimes(2);
  });
  it.each(['reader', 'replacement', 'remove and add'])(
    'does not apply the saved source to a different %s',
    (change) => {
      const { p, panels, panel, reader, read, send, runOnChart } = refresh();
      read();
      if (change === 'reader') reader.set('other');
      else {
        seedScriptAttachments(p, [onChart(item('mine:9', 'indicator', '// edited'))]);
        if (change === 'replacement') panels.set([panel()]);
        else panels.set([{ ...panels()[0], scripts: panel().scripts }]);
      }
      send(0, '// stale');
      expect(runOnChart).not.toHaveBeenCalled();
    },
  );
  it('still refreshes both panes after a tick, and leaves unguarded requests independent', () => {
    for (const enabled of [true, false]) {
      const { panels, read, requests, send, runOnChart } = refresh(enabled);
      if (!enabled) read();
      read();
      if (!enabled) expect(requests[0].observed).toBe(true);
      panels.update((list) => list.map((panel) => ({ ...panel, bars: [{ time: 5678 }] })));
      send(requests.length - 1, '// current');
      expect(runOnChart).toHaveBeenCalledTimes(2);
      expect(panels()[0].scripts[0].item.pineSource).toBe('// current');
    }
  });

  it('captures the candle reader when a shareable run starts, before the reply lands', () => {
    const m = item('mine:9');
    const { p, answers } = page();
    const pending = new Subject<ChartScriptResult>();
    const reader = signal('first');
    p.runReader = reader;
    answers.set(m.key, [() => pending]);
    p.runScript(m, {});
    reader.set('second');
    pending.next(ok(m));
    pending.complete();
    expect(p.scriptRuns()[0].reader).toBe('first');
    const legacy = page().p;
    legacy.runScript(m, {});
    expect(legacy.scriptRuns()[0]).not.toHaveProperty('reader');
  });

  it.each([
    'different person',
    'different organisation',
    'permission lost',
    'no reader',
    'compile failure',
    'transport error',
    'busy response',
    'busy retry',
    'account list',
    'flag off',
  ])('keeps the original reader through a full Pine request and retry (%s)', (state) => {
    vi.useFakeTimers();
    const mine = item('mine:9');
    const { p, answers, runOnChart, showCompile } = page();
    const reader = signal<string | null>(state === 'no reader' ? null : 'first@org');
    p.readability = state !== 'flag off';
    if (p.readability) p.runReader = reader;
    const result = new Subject<ChartScriptResult>();
    const done = vi.fn();
    answers.set(mine.key, [() => result, () => of(ok(mine))]);
    p.runScript(mine, { len: 14 }, false, done);
    const busyError = new ScriptingApiError('Script runs are busy.', '-429', null, 200, 1500);
    const retry = ['busy retry', 'account list', 'flag off'].includes(state);
    if (retry) {
      result.error(busyError);
      expect(p.waitingScripts().size).toBe(1);
    }
    if (state === 'permission lost') reader.set(null);
    else if (state !== 'account list' && state !== 'no reader')
      reader.set(state === 'different organisation' ? 'first@other' : 'other@org');
    if (state === 'transport error') result.error(new Error('private error'));
    else if (state === 'busy response') result.error(busyError);
    else if (!retry) result.next(state === 'compile failure' ? compileError(mine) : ok(mine));
    result.complete();
    vi.advanceTimersByTime(10_000);
    const accepted = state === 'account list' || state === 'flag off';
    expect.soft(runOnChart).toHaveBeenCalledTimes(accepted ? 2 : state === 'no reader' ? 0 : 1);
    expect.soft(keys(p)).toEqual(accepted ? [mine.key] : []);
    expect.soft(p.runsInFlight.size).toBe(0);
    expect.soft(p.runningKeys().size).toBe(0);
    expect.soft(p.waitingScripts().size).toBe(0);
    expect.soft(p.pendingScripts().size).toBe(0);
    expect.soft(p.scriptFailures().size).toBe(0);
    expect.soft(showCompile).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalledOnce();
    if (accepted) {
      expect(done).toHaveBeenCalledWith(ok(mine));
      expect(p.scriptRuns()[0].reader).toBe(p.readability ? 'first@org' : undefined);
    } else expect(done).toHaveBeenCalledWith({ error: 'Candle access changed. Reload the chart.' });
  });

  describe('pending layout scripts across a series switch', () => {
    afterEach(() => TestBed.resetTestingModule());

    it.each(['reader', 'denied', 'valid', 'flag off'])(
      'checks the script owner when the candle style changes (%s)',
      (stage) => {
        ensureTestBed();
        const { p, runOnChart } = page([{ ...onChart(item('mine:9')), reader: 'first@org' }]);
        p.readability = stage !== 'flag off';
        p.runReader = p.navigationReader = () => p.readerIdentity();
        const viewer = signal(true);
        p.chartScripts.savedReadAllowed = viewer;
        p.scriptAccess = p.createScriptAccess();
        TestBed.runInInjectionContext(() => p.watchScriptBasis());
        TestBed.tick();
        if (stage === 'reader' || stage === 'flag off') p.readerIdentity.set('other@org');
        if (stage === 'denied') viewer.set(false);
        p.chartBasis.set('heikinashi');
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledTimes(stage === 'valid' || stage === 'flag off' ? 1 : 0);
        expect(p.notify.error).not.toHaveBeenCalled();
      },
    );

    it('keeps the original case-sensitive series change when readability is off', () => {
      ensureTestBed();
      const row = onChart(item('mine:9'));
      const { p, runOnChart } = page([row]);
      p.readability = false;
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      p.symbol.set(row.symbol.toLowerCase());
      TestBed.tick();
      expect(runOnChart).toHaveBeenCalledOnce();
    });

    it.each(['accepted', 'new reader', 'superseded', 'refused'])(
      'waits for the selected synthetic series after the grant returns (%s)',
      (stage) => {
        ensureTestBed();
        const { p, viewer, candles, runOnChart } = heldEditorUpdate();
        viewer.set(false);
        candles.set(true);
        p.resumePine();
        const request = { symbol: 'EURUSD-GBPUSD', resolution: '60' };
        p.symbol.set(request.symbol);
        p.session = { requested: request };
        p.waitingPine = { request, grant: p.navigationReader() };
        p.recoveryReader = p.navigationReader;
        TestBed.runInInjectionContext(() => {
          p.watchScriptSeries();
          p.watchLivePine();
        });
        TestBed.tick();
        viewer.set(true);
        p.syncPinePermissions();
        expect(runOnChart).not.toHaveBeenCalled();
        if (stage === 'new reader') p.readerIdentity.set('other@org');
        if (stage === 'superseded') p.session.requested = { ...request };
        if (stage === 'refused') candles.set(false);
        p.bars.set([{ time: 1000, open: 3, high: 4, low: 1, close: 2 }]);
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledTimes(stage === 'accepted' ? 1 : 0);
        if (stage === 'accepted') {
          expect(p.workspaceScripts()).toMatchObject([
            { pineSource: 'plot(high)', values: { len: 12 }, display: { precision: 4 } },
          ]);
          expect(p.scriptRuns()[0].symbol).toBe(request.symbol);
        }
      },
    );

    it.each(['saved', 'strategy', 'other reader', 'denied', 'remove'])(
      'carries a pending layout definition to the selected interval (%s)',
      (stage) => {
        ensureTestBed();
        const { p, runOnChart } = page();
        const reader = () => p.readerIdentity();
        p.readability = true;
        p.runReader = p.navigationReader = reader;
        const viewer = signal(stage !== 'denied');
        p.chartScripts.savedReadAllowed = viewer;
        p.chartScripts.strategyReadAllowed = signal(true);
        p.scriptAccess = p.createScriptAccess();
        const script =
          stage === 'strategy'
            ? { ...item('strategy:3', 'strategy'), source: 'strategy', strategyId: 3 }
            : item('mine:9');
        const row = { ...script, values: { len: 7 }, display: { precision: 3 } };
        const slow = new Subject<ChartScriptResult>();
        if (viewer()) runOnChart.mockImplementationOnce(() => slow);
        p.restorePine([row]);
        TestBed.runInInjectionContext(() => p.watchScriptSeries());
        TestBed.tick();
        expect(slow.observed).toBe(viewer());
        runOnChart.mockClear();
        if (stage === 'remove') p.removeScriptFromChart(row.key);
        if (stage === 'other reader') p.readerIdentity.set('second@org');
        p.resolution.set('240');
        TestBed.tick();
        if (stage === 'other reader' || stage === 'remove') {
          expect(runOnChart).not.toHaveBeenCalled();
          return;
        }
        if (!viewer()) {
          expect(p.notify.error).not.toHaveBeenCalled();
          expect(runOnChart).not.toHaveBeenCalled();
          expect(p.pinePauseRows().join(' ')).toContain('access.viewer');
          viewer.set(true);
          p.syncPinePermissions();
        }
        expect(slow.observed).toBe(false);
        expect(runOnChart).toHaveBeenCalledOnce();
        expect(p.scriptRuns()).toMatchObject([
          { item: script, values: row.values, display: row.display, resolution: '240' },
        ]);
        expect(p.workspaceScripts()).toHaveLength(1);
      },
    );

    it.each([
      'symbol',
      'interval',
      'refusal',
      'reader',
      'permission',
      'regrant and switch',
      'permission before candles',
      'removed',
    ])('keeps the Update on the selected series and with its original reader (%s)', (stage) => {
      ensureTestBed();
      const { p, runOnChart, original, run, candles, viewer, showCompile } = heldEditorUpdate();
      const slow = new Subject<ChartScriptResult>();
      const denied = ['permission', 'regrant and switch', 'permission before candles'].includes(
        stage,
      );
      if (denied) viewer.set(false);
      else runOnChart.mockImplementationOnce(() => slow);
      runOnChart.mockImplementation((it) =>
        of(stage === 'refusal' && it.pineSource === 'plot(high)' ? compileError(it) : ok(it)),
      );
      candles.set(true);
      p.resumePine();
      TestBed.runInInjectionContext(() => p.watchScriptSeries());
      TestBed.tick();
      expect(slow.observed).toBe(!denied);
      runOnChart.mockClear();
      if (stage === 'removed') p.removeScriptFromChart(original.key);
      if (stage === 'reader') p.readerIdentity.set('other@org');
      if (stage === 'regrant and switch') viewer.set(true);
      if (stage === 'interval') p.resolution.set('15');
      else p.symbol.set('USDJPY');
      TestBed.tick();
      if (stage === 'reader' || stage === 'removed') {
        expect(runOnChart).not.toHaveBeenCalled();
        return;
      }
      if (denied) {
        if (stage !== 'regrant and switch') expect(runOnChart).not.toHaveBeenCalled();
        if (stage === 'permission before candles') candles.set(false);
        viewer.set(true);
        p.syncPinePermissions();
        if (!candles()) {
          expect(runOnChart).not.toHaveBeenCalled();
          candles.set(true);
          p.resumePine();
        }
      }
      expect.soft(p.notify.error).not.toHaveBeenCalled();
      expect.soft(slow.observed).toBe(false);
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
        stage === 'refusal' ? ['plot(high)', original.pineSource] : ['plot(high)'],
      );
      const landed = p.scriptRuns()[0];
      expect(landed).toMatchObject({
        symbol: p.symbol(),
        resolution: p.resolution(),
        values: run.values,
        display: run.display,
        item: { pineSource: stage === 'refusal' ? original.pineSource : 'plot(high)' },
      });
      expect(p.editorDraft()).toEqual({ key: landed.item.key, text: 'plot(high)' });
      expect(p.editorKey()).toBe(landed.item.key);
      expect(p.workspaceScripts()).toHaveLength(1);
      expect(p.pendingScripts().size).toBe(0);
      expect(showCompile).toHaveBeenCalledTimes(stage === 'refusal' ? 1 : 0);
    });
  });

  function heldEditorUpdate(sameKey = false) {
    const original = sameKey ? { ...item('editor:copy'), editorSavedId: '9' } : item('mine:9');
    const run = {
      ...onChart(original, { len: 12 }),
      reader: 'first@org',
      display: { precision: 4 },
    };
    const fixture = page([run]);
    const { p } = fixture;
    const candles = signal(false),
      viewer = signal(true);
    p.readability = true;
    p.runReader = p.navigationReader = () => (candles() ? p.readerIdentity() : null);
    p.chartScripts.savedReadAllowed = viewer;
    p.chartScripts.strategyReadAllowed = signal(true);
    p.scriptAccess = p.createScriptAccess();
    p.editorKey.set(original.key);
    p.editorDraft.set({ key: original.key, text: 'plot(high)' });
    p.onEditorAdd({ source: 'plot(high)', name: 'Edit', kind: 'indicator', editorSavedId: '9' });
    expect(fixture.runOnChart).not.toHaveBeenCalled();
    expect(p.workspaceScripts()).toMatchObject([
      {
        key: original.key,
        values: run.values,
        display: run.display,
        pineSource: original.pineSource,
      },
    ]);
    p.notify.error.mockClear();
    return { ...fixture, candles, viewer, original, run };
  }

  it.each([
    'layout',
    'candles first',
    'viewer first',
    'during detail',
    'other reader',
    'editor copy',
    'rejected edit',
  ])('refreshes a saved source when viewer access returns before candles (%s)', (stage) => {
    ensureTestBed();
    try {
      const saved = item('mine:9');
      const original =
        stage === 'editor copy' ? { ...item('editor:copy'), editorSavedId: '9' } : saved;
      const values = { len: 12 };
      const display = { precision: 4 };
      const { p, runOnChart } = page(
        stage === 'layout' ? [] : [{ ...onChart(original, values), reader: 'first@org', display }],
      );
      p.readability = true;
      const candles = signal(stage !== 'layout');
      const viewer = signal(stage !== 'layout');
      p.runReader = p.navigationReader = () => (candles() ? p.readerIdentity() : null);
      p.chartScripts.savedReadAllowed = viewer;
      p.chartScripts.strategyReadAllowed = signal(true);
      p.scriptAccess = p.createScriptAccess();
      const late = new Subject<SavedChartScript>();
      if (stage === 'during detail') p.chartScripts.latest.mockReturnValueOnce(late);
      p.chartScripts.latest.mockReturnValue(
        of({
          id: '9',
          name: 'After gap',
          source: 'plot(low)',
          kind: 'indicator',
          updatedAt: 2,
        }),
      );
      TestBed.runInInjectionContext(() => p.watchPinePermissions());
      TestBed.tick();
      if (stage === 'layout') p.restorePine([{ ...saved, values, display }]);
      else {
        if (stage === 'viewer first' || stage === 'during detail') {
          viewer.set(false);
          TestBed.tick();
          if (stage === 'during detail') {
            viewer.set(true);
            TestBed.tick();
            expect(late.observed).toBe(true);
          }
        }
        candles.set(false);
        p.suspendPine();
        if (stage === 'rejected edit') {
          p.editorKey.set(saved.key);
          p.onEditorAdd({
            source: 'plot(high)',
            name: 'Edit',
            kind: 'indicator',
            editorSavedId: '9',
          });
          runOnChart.mockImplementationOnce((it) => of(compileError(it)));
        }
        TestBed.tick();
        if (stage !== 'during detail') viewer.set(false);
        TestBed.tick();
      }
      if (stage === 'other reader') p.readerIdentity.set('other');
      viewer.set(true);
      TestBed.tick();
      expect(late.observed).toBe(false);
      expect(runOnChart).not.toHaveBeenCalled();
      expect(p.chartScripts.latest).toHaveBeenCalledTimes(stage === 'during detail' ? 1 : 0);
      candles.set(true);
      p.resumePine();
      TestBed.tick();
      TestBed.tick();
      if (stage === 'other reader') {
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.chartScripts.latest).not.toHaveBeenCalled();
        return;
      }
      const source = stage === 'editor copy' ? original.pineSource : 'plot(low)';
      expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
        stage === 'rejected edit' ? ['plot(high)', source] : [source],
      );
      expect(p.chartScripts.latest).toHaveBeenCalledTimes(
        stage === 'editor copy' ? 0 : stage === 'during detail' ? 2 : 1,
      );
      expect(p.scriptRuns()).toMatchObject([{ item: { pineSource: source }, values, display }]);
    } finally {
      TestBed.resetTestingModule();
    }
  });

  it('reads the saved fallback after candles return before a denied Update can run', () => {
    const { p, runOnChart, viewer, candles, run } = heldEditorUpdate();
    p.chartScripts.latest.mockReturnValue(
      of({
        id: '9',
        name: 'Changed',
        source: 'plot(low)',
        kind: 'indicator',
        updatedAt: 2,
      }),
    );
    runOnChart.mockImplementationOnce((it) => of(compileError(it)));
    viewer.set(false);
    candles.set(true);
    p.resumePine();
    p.syncPinePermissions();
    expect(runOnChart).not.toHaveBeenCalled();
    expect(p.chartScripts.latest).not.toHaveBeenCalled();
    viewer.set(true);
    p.syncPinePermissions();
    p.syncPinePermissions();
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(['plot(high)', 'plot(low)']);
    expect(p.chartScripts.latest).toHaveBeenCalledExactlyOnceWith('9');
    expect(p.scriptRuns()).toMatchObject([
      { item: { key: 'mine:9' }, values: run.values, display: run.display },
    ]);
    expect(p.editorDraft()?.text).toBe('plot(high)');
  });

  it('checks the original strategy grant separately after rejecting a paused editor copy', () => {
    const { p, runOnChart } = page();
    const grant = signal(false);
    p.readability = true;
    p.runReader = p.navigationReader = () => p.readerIdentity();
    p.chartScripts.strategyReadAllowed = grant;
    p.chartScripts.savedReadAllowed = signal(true);
    p.scriptAccess = p.createScriptAccess();
    const original = {
      ...item('strategy:4', 'strategy'),
      strategyId: 4,
      source: 'strategy',
      values: { len: 3 },
      display: { precision: 2 },
    };
    const edit = { ...item('editor:4', 'strategy', 'plot(high)'), editorSavedId: '9' };
    runOnChart.mockReturnValueOnce(of(compileError(edit)));
    p.restorePine([original], new Map([[original.key, edit]]));
    expect(runOnChart).toHaveBeenCalledOnce();
    expect(p.pinePauseRows().join(' ')).toContain('strategies.read');
    expect(p.notify.error).not.toHaveBeenCalled();
    grant.set(true);
    p.syncPinePermissions();
    p.syncPinePermissions();
    expect(runOnChart.mock.calls.map(([it]) => it.key)).toEqual([edit.key, original.key]);
    expect(p.scriptRuns()).toMatchObject([
      { item: { key: original.key }, values: original.values, display: original.display },
    ]);
  });

  it.each([
    'accept',
    'reject',
    'same key',
    'same key rejected',
    'removed',
    'removed by edit key',
    'other reader',
    'second candle outage',
    'revoked in flight',
    'late refusal',
    'remove in flight',
  ])('keeps a held Update attached to its original through Pine grant loss (%s)', (stage) => {
    const { p, runOnChart, showCompile, original, run, viewer, candles } = heldEditorUpdate(
      stage.startsWith('same key'),
    );
    const slow = new Subject<ChartScriptResult>();
    const flight = stage.includes('flight') || stage === 'late refusal';
    const rejected = stage.includes('reject') || stage === 'late refusal';
    if (flight) runOnChart.mockImplementationOnce(() => slow);
    runOnChart.mockImplementation((it) =>
      of(rejected && it.pineSource === 'plot(high)' ? compileError(it) : ok(it)),
    );
    if (!flight) viewer.set(false);
    candles.set(true);
    p.resumePine();
    if (flight) {
      expect(slow.observed).toBe(true);
      viewer.set(false);
      runOnChart.mockClear();
      if (stage === 'late refusal') slow.error(new Error('reader changed'));
    }
    p.syncPinePermissions();
    expect.soft(slow.observed).toBe(false);
    expect.soft(p.pinePauseRows().join(' ')).toContain('access.viewer');
    expect.soft(p.notify.error).not.toHaveBeenCalled();
    expect(runOnChart).not.toHaveBeenCalled();
    expect(p.workspaceScripts().map((s: ChartScriptItem) => s.key)).toEqual([original.key]);
    if (stage === 'second candle outage') {
      candles.set(false);
      p.suspendPine();
      candles.set(true);
      p.resumePine();
    }
    const removed = stage.startsWith('remove');
    if (removed)
      p.removeScriptFromChart(
        stage === 'removed by edit key' ? [...p.pendingScripts().keys()][0] : original.key,
      );
    if (stage === 'other reader') p.readerIdentity.set('second@org');
    viewer.set(true);
    p.syncPinePermissions();
    p.syncPinePermissions();
    if (removed || stage === 'other reader') {
      expect(runOnChart).not.toHaveBeenCalled();
      if (removed) expect(p.workspaceScripts()).toEqual([]);
      return;
    }
    expect(runOnChart.mock.calls.map(([it]) => it.pineSource)).toEqual(
      rejected ? ['plot(high)', original.pineSource] : ['plot(high)'],
    );
    expect(p.scriptRuns()).toHaveLength(1);
    const landed = p.scriptRuns()[0];
    expect(landed).toMatchObject({
      values: run.values,
      display: run.display,
      item: { pineSource: rejected ? original.pineSource : 'plot(high)' },
    });
    expect(p.editorDraft()).toEqual({ key: landed.item.key, text: 'plot(high)' });
    expect(p.editorKey()).toBe(landed.item.key);
    expect(showCompile).toHaveBeenCalledTimes(rejected ? 1 : 0);
    expect(p.workspaceScripts()).toHaveLength(1);
    expect(p.pendingScripts().size).toBe(0);
    expect(p.pinePauseRows()).toEqual([]);
  });

  it.each([
    'add',
    'editor add',
    'inputs',
    'edit',
    'edit after refusal',
    'failed edit',
    'quiet',
    'other reader',
    'layout change',
  ])('keeps an explicit Pine request paused without candle access (%s)', (action) => {
    const original = item('mine:9');
    const edit = ['edit', 'edit after refusal', 'failed edit'].includes(action);
    const run = { ...onChart(original, { len: 3 }), reader: 'first', display: { precision: 4 } };
    const { p, runOnChart, showCompile } = page(edit || action === 'inputs' ? [run] : []);
    const identity = signal('first');
    const access = signal<string | null>(null);
    Object.assign(p, {
      readability: true,
      readerIdentity: identity,
      runReader: access,
      navigationReader: access,
    });
    const added = item('mine:10');
    if (edit) {
      p.editorKey.set(original.key);
      if (action === 'edit after refusal') p.suspendPine();
      p.onEditorAdd({ source: 'plot(high)', kind: 'indicator', name: 'Changed' });
    } else if (action === 'editor add') {
      p.onEditorAdd({ source: 'plot(low)', kind: 'indicator', name: 'New' });
    } else if (action === 'inputs') {
      p.settings = new ScriptSettings<ChartScriptRun>(p.attachments, {
        run: (script, values) => p.runScript(script, values, true),
        storedInputs: vi.fn(),
        saveDefault: vi.fn(),
        notify: vi.fn(),
      });
      p.settings.apply(original.key, { len: 27 });
    } else if (action === 'quiet') {
      p.runScript(added, {}, true, undefined, p.runScheduler.begin(added.key));
    } else p.runScript(added, { len: 14 });
    expect(runOnChart).not.toHaveBeenCalled();
    expect(p.pendingScripts().size).toBe(0);
    if (action === 'quiet') {
      expect(p.notify.error).not.toHaveBeenCalled();
      expect(p.workspaceScripts()).toEqual([]);
      return;
    }
    expect.soft(p.notify.error).toHaveBeenCalledWith('Candle access changed. Reload the chart.');
    expect.soft(p.scriptRuns()).toEqual([]);
    expect.soft(p.pinePauseRows()).toHaveLength(1);
    if (action === 'inputs')
      expect(p.workspaceScripts()[0]).toMatchObject({ values: { len: 27 }, display: run.display });
    if (action === 'add')
      expect(p.workspaceScripts()[0]).toMatchObject({ key: added.key, values: { len: 14 } });
    if (action === 'layout change') p.restorePine([]);
    if (action === 'other reader') identity.set('other');
    if (action === 'failed edit')
      runOnChart.mockImplementation((it) =>
        of(it.pineSource === 'plot(high)' ? compileError(it) : ok(it)),
      );
    access.set(identity());
    p.resumePine();
    p.resumePine();
    if (action === 'other reader' || action === 'layout change') {
      expect(runOnChart).not.toHaveBeenCalled();
      return;
    }
    expect(p.pinePauseRows()).toEqual([]);
    expect(p.scriptRuns()).toHaveLength(1);
    const landed = p.scriptRuns()[0];
    if (edit) {
      expect(landed).toMatchObject({ values: { len: 3 }, display: run.display });
      expect(landed.item.pineSource).toBe(
        action === 'failed edit' ? original.pineSource : 'plot(high)',
      );
      expect(p.editorKey()).toBe(landed.item.key);
      expect(showCompile).toHaveBeenCalledTimes(action === 'failed edit' ? 1 : 0);
    } else {
      expect(runOnChart).toHaveBeenCalledTimes(1);
      if (action === 'inputs') expect(landed.values).toEqual({ len: 27 });
      if (action === 'editor add') expect(landed.item.pineSource).toBe('plot(low)');
    }
  });

  it('under Heikin-Ashi candles a run is made on the Heikin-Ashi bars, and says so', () => {
    const m = item('mine:9');
    const { p, runOnChart } = page();
    p.chartBasis.set('heikinashi');
    p.runScript(m, {});
    expect(optsOf(runOnChart).chartType).toBe('heikinashi');
    expect(p.scriptRuns()[0].chartType).toBe('heikinashi');
  });

  it('on a price-based style a run is made on the standard bars (it is not drawn there)', () => {
    const m = item('mine:9');
    const { p, runOnChart } = page();
    p.chartBasis.set(null);
    p.runScript(m, {});
    expect(optsOf(runOnChart).chartType).toBe('standard');
    expect(p.scriptRuns()[0].chartType).toBe('standard');
  });
});

describe('chart page — Bar Replay runs the scripts to the head (PC-08, PC-I8)', () => {
  const H = 3_600_000;
  const T0 = Date.UTC(2026, 8, 1);
  const hours = (n: number) => Array.from({ length: n }, (_, i) => ({ time: T0 + i * H }));

  it('a run in replay ends on the head bar: to its close, no forming bar, and it says which head', () => {
    const m = item('mine:9');
    const { p, runOnChart } = page();
    p.replayActive.set(true);
    p.displayBars.set(hours(40));
    p.runScript(m, {});
    expect(optsOf(runOnChart)).toEqual({ liveBar: null, chartType: 'standard', toMs: T0 + 40 * H });
    expect(p.scriptRuns()[0].until).toBe(T0 + 39 * H);
  });

  it.each(['explicit', 'quiet', 'busy retry'])(
    'never sends a live Pine run before the first replay close (%s)',
    (kind) => {
      vi.useFakeTimers();
      const m = item('mine:9');
      const held = onChart(m);
      const { p, answers, runOnChart } = page([held]);
      p.readability = true;
      p.replayActive.set(true);
      const done = vi.fn();
      const settle = vi.spyOn(p.runScheduler, 'settle');
      if (kind === 'busy retry') {
        p.displayBars.set(hours(1));
        answers.set(m.key, [() => busy(1_500), () => of(ok(m))]);
        p.runScript(m, {}, true, done);
        expect(optsOf(runOnChart).toMs).toBe(T0 + H);
        p.displayBars.set([]);
        vi.advanceTimersByTime(1500);
      } else if (kind === 'quiet') {
        p.rerunQuietly(m.key, p.runScheduler.begin(m.key));
      } else p.runScript(m, {}, true, done);
      expect(runOnChart).toHaveBeenCalledTimes(kind === 'busy retry' ? 1 : 0);
      expect(p.scriptRuns()[0]).toBe(held);
      expect(settle).toHaveBeenCalledOnce();
      expect(p.scriptRunning()).toBe(false);
      expect(p.runsInFlight.size).toBe(0);
      expect(p.waitingScripts().size).toBe(0);
      if (kind === 'quiet') expect(p.scriptFailures().size).toBe(0);
      else expect(done).toHaveBeenCalledWith({ error: expect.stringMatching(/closed bar/i) });
      p.displayBars.set(hours(1));
      p.runScript(m, {}, true);
      expect(optsOf(runOnChart, kind === 'busy retry' ? 1 : 0)).toMatchObject({
        toMs: T0 + H,
        liveBar: null,
      });
      expect(p.scriptRuns()[0].until).toBe(T0);
      expect(p.scriptFailures().size).toBe(0);
    },
  );

  it('preserves the flag-off Pine request without a closed replay head', () => {
    const { p, runOnChart } = page();
    p.readability = false;
    p.replayActive.set(true);
    p.runScript(item('mine:9'), {});
    expect(optsOf(runOnChart).toMs).toBeNull();
  });

  it('outside replay a run goes to now and carries no head', () => {
    const m = item('mine:9');
    const { p, runOnChart } = page();
    p.runScript(m, {});
    expect(optsOf(runOnChart).toMs).toBeNull();
    expect('until' in p.scriptRuns()[0]).toBe(false);
  });

  it('settles a pending quiet re-run locally during selected-trade playback', () => {
    const m = item('mine:5');
    const { p, runOnChart } = page([onChart(m)]);
    p.replayActive.set(true);
    p.displayBars.set(hours(10));
    Object.assign(p, { replayingTrade: () => true });
    const settle = vi.spyOn(p.runScheduler, 'settle');
    const ticket = p.runScheduler.begin('mine:5');
    p.rerunQuietly('mine:5', ticket);
    expect(settle).toHaveBeenCalledWith('mine:5', ticket);
    expect(runOnChart).not.toHaveBeenCalled();
  });

  it('the quiet re-runs the head asks for run in replay — they used to be dropped there', () => {
    const m = item('mine:5');
    const { p, runOnChart } = page([onChart(m)]);
    p.replayActive.set(true);
    p.displayBars.set(hours(10));
    p.rerunQuietly('mine:5', p.runScheduler.begin('mine:5'));
    expect(optsOf(runOnChart).toMs).toBe(T0 + 10 * H);
    expect(p.scriptRuns()[0].until).toBe(T0 + 9 * H);
  });

  it('an indicator follows the head through its engine replay session — only the new bars run (CC-I4)', async () => {
    const m = item('mine:5');
    const pine = (k: number) => ({ t: T0 + k * H, o: 1, h: 1, l: 1, c: 1, v: 1 });
    const outs = (first: number, n: number) =>
      normalizeOutputs({
        bars: {
          firstIndex: first,
          times: Array.from({ length: n }, (_, k) => T0 + (first + k) * H),
        },
        plots: [{ id: 'p', values: Array.from({ length: n }, (_, k) => first + k) }],
      });
    const runBars = Array.from({ length: 10 }, (_, k) => pine(k));
    const atHead: ChartScriptRun = {
      ...onChart(m),
      until: T0 + 9 * H,
      result: {
        ...ok(m),
        run: { bars: runBars, outputs: outs(0, 10) },
      } as unknown as ChartScriptResult,
    };
    const { p, runOnChart } = page([atHead]);
    const bars = signal(
      hours(20).map((b) => ({ ...b, open: 1, high: 1, low: 1, close: 1, volume: 1 })),
    );
    const replay = new ReplayController({
      bars,
      resolution: () => '60',
      digits: () => 5,
      symbolFacts: () => ({ pipSize: 0.0001, unitLabel: 'pips', valuePerPrice: 100_000 }),
      fetchIntrabar: () => Promise.resolve([]),
    });
    const api = {
      startReplay: vi.fn(() =>
        of({ sessionId: 's', frame: { barIndex: 9, bars: runBars, outputsDelta: outs(0, 10) } }),
      ),
      stepReplay: vi.fn(() =>
        of({ barIndex: 11, bars: [pine(10), pine(11)], outputsDelta: outs(10, 2) }),
      ),
      stopReplay: vi.fn(() => of(true)),
    };
    Object.assign(p, {
      bars,
      replay,
      replayActive: replay.active,
      replayClosedHead: replay.closedHead,
      replayHead: computed(() => replay.closedHead()?.time ?? null),
      replayScripts: new ReplayScriptSessions(api),
    });
    replay.intrabar.set(false);
    replay.start(12); // the head is bar 11
    p.rerunQuietly('mine:5', p.runScheduler.begin('mine:5'));
    await new Promise((r) => setTimeout(r, 0));
    expect(api.startReplay).toHaveBeenCalledWith(
      expect.objectContaining({ startBar: 9, lastBars: 20 }),
    );
    expect(api.stepReplay).toHaveBeenCalledWith('s', { bars: 2 });
    expect(runOnChart).not.toHaveBeenCalled();
    expect(p.scriptRuns()[0].until).toBe(T0 + 11 * H);
    expect(p.scriptRuns()[0].result.run.outputs.plots[0].values).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
  });

  function incremental(m: ChartScriptItem, count = 20, schedule = false) {
    const bar = (k: number) => ({ t: T0 + k * H, o: 1, h: 1, l: 1, c: 1, v: 1 });
    const frame = (from: number, count: number, value = 1) => {
      const bars = Array.from({ length: count }, (_, i) => bar(i + from));
      return {
        bars,
        barIndex: from + count - 1,
        outputsDelta: normalizeOutputs({
          bars: { firstIndex: from, times: bars.map((b) => b.t) },
          plots: [{ id: 'p', values: bars.map(() => value) }],
        }),
      };
    };
    const prior = frame(0, 10);
    const result = {
      ...ok(m),
      run: { bars: prior.bars, outputs: prior.outputsDelta },
    } as unknown as ChartScriptResult;
    const { p, runOnChart, answers } = page(
      [{ ...onChart(m), until: T0 + 9 * H, result }],
      [],
      schedule,
    );
    const api = {
      startReplay: vi.fn((_req: { toUtc?: string }) => of({ sessionId: 's', frame: prior })),
      stepReplay: vi.fn(() => of(frame(10, 2))),
      stopReplay: vi.fn(() => of(true)),
    };
    const bars = hours(count);
    let index = 12;
    Object.assign(p, {
      readability: true,
      serverClock: { now: () => T0 + 24 * H },
      replay: { cursor: () => ({ index, sub: null }) },
      replayScripts: new ReplayScriptSessions(api),
    });
    p.bars.set(bars);
    p.barsFor.set({
      symbol: 'EURUSD',
      resolution: '60',
    });
    p.displayBars.set(bars.slice(0, 12));
    p.replayActive.set(true);

    const advance = async (n: number) => {
      index = n;
      p.displayBars.set(bars.slice(0, n));
      p.rerunQuietly(m.key, p.runScheduler.begin(m.key));
      await new Promise((r) => setTimeout(r, 0));
    };
    return { p, api, result, advance, runOnChart, frame, answers };
  }

  it.each([
    'older',
    'duplicate',
    'no change',
    'foreign',
    'foreign reset',
    'gap',
    'ended',
    'flag off',
  ])('reconciles a late warm read with a newer Pine push (%s)', (stage) => {
    const m = item('rolling', 'indicator', 'plot(close)');
    const { p, frame, runOnChart } = incremental(m);
    p.readability = p.diagnostics = stage !== 'flag off';
    p.replayActive.set(false);
    const prior = p.scriptRuns()[0];
    seedScriptAttachments(p, [{ ...prior, until: undefined }]);
    p.warmSessions.attach(
      m.key,
      {
        id: 'current',
        warm: true,
        seq: 3,
        barIndex: 9,
        lastBarForming: false,
        delta: false,
        fromBar: 0,
      },
      0,
    );
    const read = new Subject();
    p.scriptingApi.sessionFrame = vi.fn(() => read);
    const refresh = vi.spyOn(p.runScheduler, 'request');
    const end = vi.spyOn(p.scriptingApi, 'endSession');
    p.resyncWarm(m.key);
    expect(p.scriptingApi.sessionFrame).toHaveBeenCalledExactlyOnceWith('current', 3);
    const update = (seq: number, close: number) => {
      const f = frame(10, 1, close);
      return {
        ...f,
        bars: [{ ...f.bars[0], c: close, h: close }],
        sessionId: 'current',
        seq,
        fromBar: 10,
        lastBarForming: true,
        reset: false,
      };
    };
    p.onScriptFrame(update(4, 2));
    p.onScriptFrame(update(5, 3));
    const pushed = p.scriptRuns()[0];
    expect(pushed.result.run.bars.at(-1).c).toBe(3);
    expect(pushed.result.run.outputs.plots[0].values.at(-1)).toBe(3);
    const received =
      stage === 'gap' || stage.startsWith('foreign') ? 7 : stage === 'duplicate' ? 5 : 4;
    read.next({
      ...update(received, 9),
      sessionId: stage.startsWith('foreign') ? 'previous' : 'current',
      reset: stage.endsWith('reset') || stage === 'ended',
      ...(stage === 'no change' ? { seq: 5, bars: [], outputsDelta: null } : {}),
    });
    read.complete();
    expect(p.resyncing.size).toBe(0);
    expect(runOnChart).not.toHaveBeenCalled();
    if (stage === 'ended') {
      expect(end).toHaveBeenCalledExactlyOnceWith('current');
      expect(refresh).toHaveBeenCalledExactlyOnceWith(m.key);
      return;
    }
    expect(end).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    const current = p.scriptRuns()[0];
    if (stage === 'gap' || stage === 'flag off') {
      expect(current.result.run.bars.at(-1).c).toBe(9);
      expect(current.result.run.outputs.plots[0].values.at(-1)).toBe(9);
    } else expect(current).toBe(pushed);
    expect(p.warmSessions.get(m.key).seq).toBe(stage === 'gap' ? 7 : 5);
  });

  it.each([
    'push',
    'gap',
    'reset',
    'refresh',
    'permission',
    'late frame',
    'late reset',
    'late failure',
    'join gap',
    'join refused',
    'same reader',
    'flag off',
  ])('checks the warm Pine reader before the page can cancel the session (%s)', async (stage) => {
    const m = item('rolling', 'indicator', 'plot(close)');
    const { p, frame, runOnChart, result } = incremental(m);
    const reader = signal<string | null>('person@org');
    p.readability = p.diagnostics = stage !== 'flag off';
    if (p.readability) p.runReader = reader;
    p.replayActive.set(false);
    seedScriptAttachments(p, [{ ...p.scriptRuns()[0], until: undefined, reader: reader() }]);
    const join = stage.startsWith('join');
    p.scriptHub.subscribe = async () => (stage === 'join refused' ? null : { seq: join ? 7 : 3 });
    const unsubscribe = vi.spyOn(p.scriptHub, 'unsubscribe');
    const end = vi.spyOn(p.scriptingApi, 'endSession');
    const refresh = vi.spyOn(p.runScheduler, 'request');
    const read = new Subject();
    p.scriptingApi.sessionFrame = vi.fn(() => read);
    p.engine.attachWarm(m.key, {
      ...result,
      session: {
        id: 'original',
        warm: true,
        seq: 3,
        barIndex: 9,
        lastBarForming: false,
        delta: false,
        fromBar: 0,
      },
    });
    if (!join) await Promise.resolve();
    const late = stage.startsWith('late');
    if (late) {
      p.resyncWarm(m.key);
      expect(read.observed).toBe(true);
    }
    if (stage !== 'same reader') reader.set(stage === 'permission' ? null : 'person@other');
    const update = {
      ...frame(10, 1, 7),
      sessionId: 'original',
      seq: stage === 'gap' ? 7 : 4,
      fromBar: 10,
      lastBarForming: true,
      reset: stage.endsWith('reset'),
    };
    if (join) await Promise.resolve();
    else if (stage === 'late failure') read.error(new Error('ended'));
    else if (late) read.next(update);
    else if (stage === 'refresh') p.resyncWarm(m.key);
    else p.onScriptFrame(update);
    read.complete();
    const accepted = stage === 'same reader' || stage === 'flag off';
    expect.soft(p.scriptingApi.sessionFrame).toHaveBeenCalledTimes(Number(late));
    expect.soft(refresh).not.toHaveBeenCalled();
    expect.soft(runOnChart).not.toHaveBeenCalled();
    expect.soft(end).not.toHaveBeenCalled();
    expect.soft(unsubscribe).not.toHaveBeenCalled();
    expect(p.resyncing.size).toBe(0);
    const current = p.scriptRuns()[0];
    if (accepted) {
      expect(current.result.run.outputs.plots[0].values.at(-1)).toBe(7);
      expect(p.warmSessions.get(m.key).seq).toBe(4);
    } else {
      expect(current.result).toBe(result);
      expect(p.scriptRepaints().size).toBe(0);
    }
  });

  it.each([
    'refusal',
    'return',
    'reader',
    'access lost',
    'late open',
    'reader after detach',
    'hidden switch',
  ])('releases idle Pine sessions on the first settled maintenance tick (%s)', async (stage) => {
    vi.useFakeTimers();
    const hidden = stage === 'hidden switch';
    const scheduler = new ChartScheduler({ ...browserSchedulerEnv(), hidden: () => hidden });
    const injector = Injector.create({
      providers: [
        { provide: AuthService, useValue: { isAuthenticated: () => false } },
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: '' } },
      ],
    });
    onTestFinished(() => {
      scheduler.dispose();
      injector.destroy();
    });
    const hub = runInInjectionContext(injector, () => new ScriptingRealtimeService());
    const stop = vi.fn(async () => undefined);
    const invoke = vi.fn(async (_method: string, _id: string) => ({ seq: 3 }));
    Object.assign(hub, { connection: { state: HubConnectionState.Connected, invoke, stop } });
    const m = item('average', 'indicator', 'plot(close)');
    const { p, api, frame, result, runOnChart } = incremental(m);
    const reader = signal<string | null>('user@first');
    const runReader = signal<string | null>(reader());
    Object.assign(p, {
      scheduler,
      scriptHub: hub,
      runReader,
      sessionReader: reader,
      replayScripts: new ReplayScriptSessions(api, reader),
    });
    attachScriptEngine(p);
    const end = vi.spyOn(p.scriptingApi, 'endSession');
    const open = new Subject<{ sessionId: string; frame: ReturnType<typeof frame> }>();
    const step = new Subject<ReturnType<typeof frame>>();
    if (stage === 'late open') api.startReplay.mockReturnValueOnce(open);
    else api.stepReplay.mockReturnValueOnce(step);
    seedScriptAttachments(p, [{ ...p.scriptRuns()[0], reader: reader() }]);
    const original = p.scriptRuns();
    p.rerunQuietly(m.key, p.runScheduler.begin(m.key));
    await vi.advanceTimersByTimeAsync(0);
    expect(stage === 'late open' ? open.observed : step.observed).toBe(true);
    p.engine.attachWarm(m.key, {
      ...result,
      session: {
        id: 'live',
        warm: true,
        seq: 3,
        barIndex: 9,
        fromBar: 0,
        lastBarForming: true,
        delta: false,
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(invoke).toHaveBeenCalledWith('SubscribeScriptSessionPatches', 'live');
    invoke.mockClear();
    if (stage === 'reader' || hidden) reader.set('user@second');
    if (stage === 'access lost') reader.set(null);
    if (stage === 'return') {
      p.returningFocus = true;
      p.engine.retireForFocus(true, []);
      await vi.advanceTimersByTimeAsync(1000);
      p.returningFocus = false;
    } else {
      runReader.set(null);
      p.engine.suspendForAccess();
    }
    expect(end).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
    expect(api.stopReplay).not.toHaveBeenCalled();
    if (stage === 'reader after detach') reader.set('user@second');
    const same = reader() === 'user@first';
    const late = {
      ...frame(10, 1, 77),
      sessionId: 'live',
      seq: 4,
      fromBar: 10,
      lastBarForming: true,
    };
    p.onScriptFrame(late);
    step.next(frame(10, 2, 45));
    await vi.advanceTimersByTimeAsync(1000);
    expect.soft(stop).toHaveBeenCalledOnce();
    expect.soft(hub['standing'].size).toBe(0);
    expect.soft(invoke.mock.calls).toEqual(same ? [['UnsubscribeScriptSession', 'live']] : []);
    expect.soft(end.mock.calls).toEqual(same ? [['live']] : []);
    open.next({ sessionId: 's', frame: frame(0, 10) });
    await vi.advanceTimersByTimeAsync(0);
    expect.soft(api.stopReplay.mock.calls).toEqual(same ? [['s']] : []);
    p.onScriptFrame(late);
    await vi.advanceTimersByTimeAsync(2000);
    expect(p.scriptRuns()).toBe(original);
    expect(runOnChart).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalledOnce();
    expect(end).toHaveBeenCalledTimes(Number(same));
    expect(api.stopReplay).toHaveBeenCalledTimes(Number(same));
  });

  it.each([
    'before open',
    'no permission',
    'opening',
    'open refused',
    'stepping',
    'step refused',
    'permission lost',
    'after fold',
    'retired',
    'retired late open',
    'same reader',
    'flag off',
  ])('keeps a Pine replay session with its candle reader (%s)', async (stage) => {
    vi.useFakeTimers();
    const m = item('average', 'indicator', 'plot(close)');
    const { p, api, frame, result, runOnChart } = incremental(m, 20, true);
    const reader = signal<string | null>('user@first');
    p.readability = stage !== 'flag off';
    if (p.readability) p.runReader = reader;
    p.replayScripts = new ReplayScriptSessions(api, p.runReader);
    seedScriptAttachments(p, [{ ...p.scriptRuns()[0], reader: reader() }]);
    const open = new Subject<{ sessionId: string; frame: ReturnType<typeof frame> }>();
    const step = new Subject<ReturnType<typeof frame>>();
    const opening = ['opening', 'open refused', 'retired late open'].includes(stage);
    const before = stage === 'before open' || stage === 'no permission';
    const retired = stage.startsWith('retired');
    const loseReader = () => reader.set(stage.includes('permission') ? null : 'user@other');
    if (opening) api.startReplay.mockReturnValueOnce(open);
    else if (!before) api.stepReplay.mockReturnValueOnce(step);
    if (before) loseReader();
    const ticket = p.runScheduler.begin(m.key);
    p.rerunQuietly(m.key, ticket);
    await Promise.resolve();
    if (!before) {
      expect(opening ? open.observed : step.observed).toBe(true);
      if (retired) p.engine.suspendForAccess();
      if (stage === 'after fold') {
        step.next(frame(10, 2, 7));
        await Promise.resolve();
      }
      if (stage !== 'same reader') loseReader();
      if (stage === 'open refused') open.error(new Error('no access'));
      else if (opening) open.next({ sessionId: 'old', frame: frame(0, 10) });
      else if (stage === 'step refused') step.error(new Error('retired'));
      else if (stage !== 'after fold') step.next(frame(10, 2, 7));
    }
    await vi.advanceTimersByTimeAsync(10_000);
    expect.soft(api.startReplay).toHaveBeenCalledTimes(before ? 0 : 1);
    expect.soft(api.stepReplay).toHaveBeenCalledTimes(before || opening ? 0 : 1);
    expect.soft(runOnChart).not.toHaveBeenCalled();
    expect.soft(p.runScheduler.isCurrent(m.key, ticket)).toBe(false);
    const accepted = stage === 'same reader' || stage === 'flag off';
    const current = p.scriptRuns()[0];
    if (accepted) {
      expect(current.until).toBe(T0 + 11 * H);
      expect(current.result.run.outputs.plots[0].values.at(-1)).toBe(7);
    } else expect.soft(current.result).toBe(result);
    p.engine.replayRuns.stopAll();
    p.engine.disposeRuns();
    expect.soft(api.stopReplay).toHaveBeenCalledTimes(Number(accepted));
    expect(p.replayScripts.has(m.key)).toBe(false);
  });

  it.each(['open', 'step', 'step refusal', 'next trade', 'hidden', 'flag off'])(
    'releases the live script on exit without a late replay fallback (%s)',
    async (stage) => {
      vi.useFakeTimers();
      ensureTestBed();
      onTestFinished(() => {
        TestBed.resetTestingModule();
      });
      const m = item('rolling', 'indicator', 'plot(close)');
      const { p, api, frame, runOnChart, result } = incremental(m, 20, true);
      const opening = new Subject<{ sessionId: string; frame: ReturnType<typeof frame> }>();
      const stepping = new Subject<ReturnType<typeof frame>>();
      if (stage === 'open') api.startReplay.mockReturnValueOnce(opening);
      else api.stepReplay.mockReturnValueOnce(stepping);
      p.readability = stage !== 'flag off';
      p.replayingTrade = signal(false);
      TestBed.runInInjectionContext(() => p.watchReplayRuns());
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(0);
      expect(stage === 'open' ? opening.observed : stepping.observed).toBe(true);
      if (stage === 'hidden') p.toggleScriptVisible(m.key);
      // Same order as the page's exitReplay. A lost replay answer
      // must not keep the next live run behind a busy scheduler ticket.
      p.replayActive.set(false);
      p.engine.replayRuns.stopAll();
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(4000);
      if (stage === 'flag off') {
        expect(runOnChart).not.toHaveBeenCalled();
        p.abortAllRuns('finished');
        stepping.complete();
        return;
      }
      const expected = stage === 'hidden' ? 0 : 1;
      expect.soft(runOnChart).toHaveBeenCalledTimes(expected);
      const live = p.scriptRuns()[0].result;
      if (stage === 'next trade') {
        p.replayingTrade.set(true);
        p.replayActive.set(true);
        TestBed.tick();
      }
      if (stage === 'open') opening.next({ sessionId: 'late', frame: frame(0, 10) });
      else if (stage === 'step refusal') stepping.error(new Error('ended'));
      else stepping.next(frame(10, 2));
      await vi.advanceTimersByTimeAsync(30000);
      expect.soft(runOnChart).toHaveBeenCalledTimes(expected);
      if (expected) expect.soft(optsOf(runOnChart).toMs).toBeNull();
      expect(p.scriptRuns()[0].result).toBe(expected ? live : result);
      expect(api.stopReplay).toHaveBeenCalledExactlyOnceWith(stage === 'open' ? 'late' : 's');
      expect(api.stepReplay).toHaveBeenCalledTimes(stage === 'open' ? 0 : 1);
    },
  );

  it('forgets a step on layout replacement and leaves its reused key alone on exit', async () => {
    const m = item('rolling', 'indicator', 'plot(close)');
    const { p, api, frame, runOnChart, answers, advance } = incremental(m);
    const stepping = new Subject<ReturnType<typeof frame>>();
    api.stepReplay.mockReturnValueOnce(stepping);
    await advance(12);
    expect(stepping.observed).toBe(true);
    p.abortAllRuns('new layout');
    expect(p.engine.replayRuns.stepping.size).toBe(0);
    const newest = item(m.key, 'indicator', 'plot(high)');
    const reply = new Subject<ChartScriptResult>();
    answers.set(m.key, [() => reply]);
    p.runScript(newest, {}, true);
    p.replayActive.set(false);
    p.engine.replayRuns.stopAll();
    stepping.next(frame(10, 2));
    await new Promise((r) => setTimeout(r, 0));
    expect(reply.observed).toBe(true);
    reply.next(ok(newest));
    expect(p.scriptRuns()[0].item).toBe(newest);
    expect(runOnChart).toHaveBeenCalledOnce();
    p.abortAllRuns('finished');
  });

  it.each(['style', 'hide', 'flag off'])(
    'keeps a replay step and the latest display settings without a full run (%s)',
    async (change) => {
      const m = item('rolling', 'indicator', 'plot(close)');
      const { p, api, runOnChart, frame, advance } = incremental(m);
      const control = incremental(m);
      await control.advance(12);
      if (change === 'flag off') p.readability = false;
      api.stepReplay.mockImplementationOnce(() => {
        if (change === 'hide') p.toggleScriptVisible(m.key);
        else {
          p.setScriptDisplay(m.key, { precision: 5 });
          p.setScriptDisplay(m.key, { labelsOnScale: false });
        }
        return of(frame(10, 2));
      });
      await advance(12);
      const stepped = p.scriptRuns()[0];
      expect(stepped.display).toEqual(
        change === 'hide' ? { visible: false } : { precision: 5, labelsOnScale: false },
      );
      expect(api.stepReplay).toHaveBeenCalledExactlyOnceWith('s', { bars: 2 });
      if (change === 'flag off') {
        expect(runOnChart).toHaveBeenCalledOnce();
        return;
      }
      expect.soft(runOnChart).not.toHaveBeenCalled();
      expect(stepped.until).toBe(T0 + 11 * H);
      expect(stepped.result.run).toEqual(control.p.scriptRuns()[0].result.run);
      expect(stepped.result.run.bars).toHaveLength(12);
      expect(api.stopReplay).not.toHaveBeenCalled();
    },
  );

  it.each(['new length', 'reset', 'failed again', 'same inputs', 'flag off'])(
    'keeps a single set of inputs across the replay plot after an input failure (%s)',
    async (stage) => {
      const m = item('length', 'indicator', 'len = input.int(1)\nplot(len)');
      const { p, api, advance, runOnChart, frame, answers, result } = incremental(m);
      p.readability = p.diagnostics = stage !== 'flag off';
      p.displayBars.set(hours(10));
      const previous = { len: 1 };
      const value = stage === 'reset' || stage === 'same inputs' ? 1 : 14;
      const next: ScriptInputValues = stage === 'reset' ? {} : { len: value };
      const prior = p.scriptRuns()[0];
      seedScriptAttachments(p, [{ ...prior, values: previous, landedInputs: { ...previous } }]);
      const settings = new ScriptSettings<ChartScriptRun>(p.attachments, {
        run: (it, values) => p.runScript(it, values, true),
        storedInputs: vi.fn(),
        saveDefault: vi.fn(),
        notify: vi.fn(),
      });
      const fresh = frame(0, 12, value);
      const replacement = {
        ...result,
        run: { ...result.run!, bars: fresh.bars, outputs: fresh.outputsDelta },
      };
      answers.set(m.key, [
        () => of(runtimeError(m)),
        () => of(stage === 'failed again' ? runtimeError(m) : replacement),
      ]);
      settings.apply(m.key, next);
      expect(runOnChart).toHaveBeenCalledOnce();
      expect(p.scriptFailures().has(m.key)).toBe(true);
      expect(p.scriptRuns()[0].result).toBe(result);
      expect(p.scriptRuns()[0].values).toEqual(next);
      expect(p.scriptRuns()[0].landedInputs).toEqual(previous);
      runOnChart.mockClear();

      api.stepReplay.mockReturnValue(of(frame(10, 2, value)));
      await advance(12);
      const run = p.scriptRuns()[0];
      if (stage === 'same inputs' || stage === 'flag off') {
        expect(api.stepReplay).toHaveBeenCalledOnce();
        expect(runOnChart).not.toHaveBeenCalled();
        return;
      }
      expect.soft(api.startReplay).not.toHaveBeenCalled();
      expect.soft(api.stepReplay).not.toHaveBeenCalled();
      expect
        .soft(runOnChart)
        .toHaveBeenCalledExactlyOnceWith(
          m,
          'EURUSD',
          '60',
          next,
          1500,
          expect.objectContaining({ toMs: T0 + 12 * H }),
        );
      if (stage === 'failed again') {
        expect(run.result).toBe(result);
        expect(run.until).toBe(T0 + 9 * H);
        expect(run.landedInputs).toEqual(previous);
        expect(p.scriptFailures().has(m.key)).toBe(true);
        return;
      }
      expect(run.result.run.outputs.plots[0].values).toEqual(Array(12).fill(value));
      expect(run.landedInputs).toEqual(next);
      expect(run.until).toBe(T0 + 11 * H);
      expect(p.scriptFailures().size).toBe(0);
    },
  );

  const ordinary = 'indicator("Test")\nplot(close)';
  it.each([
    ['ordinary', ordinary, true],
    ['quoted', "indicator('lookahead_on')\nplot(close)", true],
    ['comment', ordinary + ' // barmerge.lookahead_on', true],
    ['lookahead name only', 'mode = barmerge.lookahead_on\nplot(close)', true],
    ['longer identifiers', 'requestCount = 1\nplot(requestCount)', true],
    ['comment with request', ordinary + ' // request another price later', false],
    ['quoted security', 'indicator("security")\nplot(close)', false],
    ['security without namespace', 'plot(security("GBPUSD", "60", close))', false],
    ['another symbol', 'plot(request.security("GBPUSD", "60", close))', false],
    [
      'lookahead',
      'plot(request.security("GBPUSD","60",high,lookahead=barmerge.lookahead_on))',
      false,
    ],
    [
      'lookahead variable',
      'mode = barmerge.lookahead_on\nplot(request.security("GBPUSD","60",high,lookahead=mode))',
      false,
    ],
    ['import', 'import example/OtherPrices/1 as prices\nplot(prices.last())', false],
    [
      'request after triple quotes',
      `string label = """She said "go"\nUSD at 3" today"""
plot(request.security('GBPUSD', '60', high, lookahead=barmerge.lookahead_on))
plot(close, "current")`,
      false,
    ],
    ['no source', null, false],
    ['blank', '  ', false],
    ['by id', ordinary, false],
  ] as const)(
    'chooses the Pine replay path for three steps with later history (%s)',
    async (kind, source, step) => {
      const m = item('rolling', 'indicator', source ?? '');
      if (source === null) delete m.pineSource;
      if (kind === 'by id') m.strategyId = 17;
      const { p, api, advance, runOnChart, frame, answers } = incremental(m);
      let next = 10;
      api.stepReplay.mockImplementation(() => of(frame(next++, 1)));
      // A full answer is eligible for stepping again, so the policy is
      // exercised on every move, even when the first step ran in full.
      answers.set(m.key, [
        () => {
          const f = frame(0, p.displayBars().length);
          return of({
            ...ok(m),
            run: { bars: f.bars, outputs: f.outputsDelta },
          } as unknown as ChartScriptResult);
        },
      ]);
      for (const n of [11, 12, 13]) {
        await advance(n);
        expect(p.scriptRuns()[0].until).toBe(T0 + (n - 1) * H);
        expect(p.scriptRuns()[0].result.run.bars).toHaveLength(n);
      }
      if (step) {
        expect
          .soft(api.startReplay)
          .toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ lastBars: 20, startBar: 9 }));
        expect
          .soft(api.stepReplay.mock.calls)
          .toEqual(Array.from({ length: 3 }, () => ['s', { bars: 1 }]));
        expect(runOnChart).not.toHaveBeenCalled();
      } else {
        expect(api.startReplay).not.toHaveBeenCalled();
        expect(api.stepReplay).not.toHaveBeenCalled();
        expect(runOnChart.mock.calls.map((_, i) => optsOf(runOnChart, i).toMs)).toEqual(
          [11, 12, 13].map((n) => T0 + n * H),
        );
      }
    },
  );

  it.each(['advance', 'held symbol', 'held interval', 'last closed bar'])(
    'bounds the incremental Pine window at the replay close (%s)',
    async (state) => {
      const m = item(
        'rolling',
        'indicator',
        state === 'advance'
          ? 'plot(request.security("GBPUSD","60",close,lookahead=barmerge.lookahead_on))'
          : 'plot(close)',
      );
      const { p, api, runOnChart, result } = incremental(m, state === 'last closed bar' ? 12 : 20);
      const end = T0 + 12 * H;
      p.barsFor.set({
        symbol: state === 'held symbol' ? 'USDJPY' : 'EURUSD',
        resolution: state === 'held interval' ? '15' : '60',
      });
      const settle = vi.spyOn(p.runScheduler, 'settle');
      const ticket = p.runScheduler.begin(m.key);
      p.rerunQuietly(m.key, ticket);
      await new Promise((r) => setTimeout(r, 0));
      expect(settle).toHaveBeenCalledExactlyOnceWith(m.key, ticket);
      if (state.startsWith('held')) {
        expect.soft(api.startReplay).not.toHaveBeenCalled();
        expect.soft(api.stepReplay).not.toHaveBeenCalled();
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.scriptRuns()[0].result).toBe(result);
        return;
      }
      const ends = [
        ...api.startReplay.mock.calls.map(([r]) => Date.parse(r.toUtc!)),
        ...runOnChart.mock.calls.map((_, i) => optsOf(runOnChart, i).toMs),
      ];
      expect.soft(ends).toEqual([end]);
      expect(p.scriptRuns()[0].until).toBe(T0 + 11 * H);
      if (state === 'last closed bar') {
        expect(api.startReplay).toHaveBeenCalledWith(
          expect.objectContaining({ lastBars: 12, startBar: 9 }),
        );
        expect(api.stepReplay).toHaveBeenCalledExactlyOnceWith('s', { bars: 2 });
        expect(runOnChart).not.toHaveBeenCalled();
      }
    },
  );

  it('a run that lands after the head moved on asks for another, to where the head is now', () => {
    const m = item('mine:5');
    const { p, answers } = page([onChart(m)]);
    p.replayActive.set(true);
    p.displayBars.set(hours(10));
    const request = vi.spyOn(p.runScheduler, 'request');
    answers.set('mine:5', [
      () => {
        // The operator steps on while the run is in flight.
        p.displayBars.set(hours(11));
        return of(ok(m, ' v2'));
      },
    ]);
    p.runScript(m, {}, true, undefined, p.runScheduler.begin('mine:5'));
    expect(p.scriptRuns()[0].until).toBe(T0 + 9 * H);
    expect(request).toHaveBeenCalledWith('mine:5');
  });

  it('one that lands at the head, or outside replay to now, asks for nothing more', () => {
    const m = item('mine:5');
    const { p } = page([onChart(m)]);
    const request = vi.spyOn(p.runScheduler, 'request');
    p.runScript(m, {}, true);
    p.replayActive.set(true);
    p.displayBars.set(hours(10));
    p.runScript(m, {}, true);
    expect(request).not.toHaveBeenCalled();
  });

  it('a run to a head that lands after replay ended runs again to now', () => {
    const m = item('mine:5');
    const { p, answers } = page([onChart(m)]);
    p.replayActive.set(true);
    p.displayBars.set(hours(10));
    const request = vi.spyOn(p.runScheduler, 'request');
    answers.set('mine:5', [
      () => {
        p.replayActive.set(false);
        return of(ok(m, ' v2'));
      },
    ]);
    p.runScript(m, {}, true);
    expect(p.scriptRuns()[0].until).toBe(T0 + 9 * H);
    expect(request).toHaveBeenCalledWith('mine:5');
  });
});

describe('C24 linked Pine through the page effect', () => {
  afterEach(() => TestBed.resetTestingModule());
  function splitScripts(replaying = true, readable = true) {
    ensureTestBed();
    const { p, answers, runOnChart } = page();
    const mine = item('panel-only');
    const reader = signal<string | null>('reader');
    const panels = signal([
      {
        id: 'p',
        symbol: 'GBPUSD',
        resolution: '60',
        bars: [{ time: 1000 }],
        load: { kind: 'ready' },
        scripts: [
          {
            item: mine,
            ...(readable ? { reader: reader() } : {}),
            values: { len: 5 },
            result: null,
            error: null,
            ranTo: null,
          },
        ],
      },
    ]);
    const replies: Subject<ChartScriptResult>[] = [];
    answers.set(mine.key, [
      () => {
        const reply = new Subject<ChartScriptResult>();
        replies.push(reply);
        return reply;
      },
    ]);
    p.replayActive.set(replaying);
    Object.assign(p, {
      readability: readable,
      replayLimited: () => readable && p.replayActive(),
      readerIdentity: reader,
      split: { currentReader: reader },
      comparePanels: panels,
    });
    const linked = new ChartLinkedCharts({
      comparePanels: panels,
      readScope: readable ? reader : undefined,
      replayActive: readable ? p.replayActive : undefined,
      chartScripts: p.chartScripts,
      destroyRef: p.destroyRef,
      scriptRuns: p.scriptRuns,
      attachments: p.attachments,
    } as never);
    p.linked = linked;
    p.chartScripts.savedReadAllowed = signal(true);
    p.chartScripts.strategyReadAllowed = signal(true);
    p.scriptAccess = p.createScriptAccess();
    TestBed.runInInjectionContext(() => p.watchPanelScripts());
    TestBed.tick();
    const script = () => panels()[0].scripts[0];
    const advance = () =>
      panels.update((list) =>
        list.map((panel) => ({ ...panel, bars: [...panel.bars, { time: 2000 }] })),
      );
    return { p, linked, reader, replies, runOnChart, mine, script, advance };
  }

  it('withholds a linked Pine result until its last bar closes at the replay clock', () => {
    const { p, mine, linked, runOnChart } = splitScripts();
    const start = Date.UTC(2026, 8, 18, 10);
    const hour = 3_600_000;
    const end = start + hour;
    const clock = signal(end - 1);
    const earlier = item('earlier');
    const result = (script: ChartScriptItem, t: number) => ({
      ...ok(script),
      run: { bars: [{ t, o: 1, h: 1, l: 1, c: 1, v: 1 }] },
    });
    const late = result(mine, start);
    const previous = result(earlier, start - hour);
    const panel = p.comparePanels()[0];
    p.comparePanels.set([
      {
        ...panel,
        bars: [start - hour, start].map((time) => ({ time })),
        scripts: [
          { ...panel.scripts[0], item: earlier, result: previous, ranTo: start - hour },
          { ...panel.scripts[0], result: late, ranTo: start },
        ],
      },
    ]);
    Object.assign(p, {
      informationCut: () => ({ basis: 'tick', until: clock() + 1 }),
      feed: { gridOf: () => ({ kind: 'epoch' }) },
      visiblePanels: computed(() => p.projectPanels()),
      visiblePanelLayers: computed(() => p.projectPanelLayers()),
    });
    TestBed.tick();
    const held = linked.panelLayerMap().get('p')!;
    expect(held.map((layer) => layer.result)).toEqual([previous, late]);
    expect(p.visiblePanels()[0].bars).toHaveLength(1);
    expect(p.visiblePanelLayers().get('p')).toEqual([held[0]]);
    clock.set(end);
    expect(p.visiblePanels()[0].bars).toHaveLength(2);
    expect(p.visiblePanelLayers().get('p')[1].result).toBe(late);
    clock.set(end - 1);
    expect(p.visiblePanelLayers().get('p')).toEqual([held[0]]);
    expect(linked.panelLayerMap().get('p')).toBe(held);
    expect(runOnChart).not.toHaveBeenCalled();
  });

  it.each(['loaded', 'changed source', 'removed', 'lost reader'])(
    'defers a live linked script during replay (%s)',
    (state) => {
      const { p, linked, reader, replies, runOnChart, mine, script, advance } = splitScripts();
      expect.soft(runOnChart).not.toHaveBeenCalled();
      advance();
      if (state === 'changed source')
        linked.rerunChangedScript(mine.key, (it) => ({ ...it, pineSource: 'new' }));
      if (state === 'removed') linked.removePanelScript('p', mine.key);
      if (state === 'lost reader') reader.set(null);
      TestBed.tick();
      expect.soft(runOnChart).not.toHaveBeenCalled();
      p.replayActive.set(false);
      TestBed.tick();
      if (state === 'removed' || state === 'lost reader') {
        expect(runOnChart).not.toHaveBeenCalled();
        return;
      }
      expect(runOnChart).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          pineSource: state === 'changed source' ? 'new' : mine.pineSource,
        }),
        'GBPUSD',
        '60',
        { len: 5 },
        1500,
        { chartType: 'standard' },
      );
      replies[0].next(ok(mine));
      TestBed.tick();
      expect(script().ranTo).toBe(2000);
      expect(runOnChart).toHaveBeenCalledOnce();
    },
  );

  it.each(['before', 'after'])('retires a live linked answer %s the replay effect runs', (when) => {
    const { p, replies, runOnChart, mine, script } = splitScripts(false);
    expect(replies[0].observed).toBe(true);
    p.replayActive.set(true);
    if (when === 'after') TestBed.tick();
    replies[0].next(ok(mine, ' late'));
    TestBed.tick();
    expect.soft(replies[0].observed).toBe(false);
    expect.soft(script()).toMatchObject({ result: null, ranTo: null });
    p.replayActive.set(false);
    TestBed.tick();
    expect(runOnChart).toHaveBeenCalledTimes(2);
    const current = ok(mine);
    replies[1].next(current);
    expect(script().result).toBe(current);
  });
  it('preserves the linked live run during flag-off replay', () => {
    const { runOnChart, replies, mine, script } = splitScripts(true, false);
    expect(runOnChart).toHaveBeenCalledOnce();
    replies[0].next(ok(mine));
    expect(script().ranTo).toBe(1000);
  });
});

describe('Pine history extensions on the chart page', () => {
  const start = Date.UTC(2026, 8, 18, 10);
  const hour = 3_600_000;
  const bars = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      time: start + (i + 2 - n) * hour,
      open: 1,
      high: 1,
      low: 1,
      close: 1,
      volume: 1,
    }));
  const m = item('average', 'indicator', 'plot(close)');
  const series = { symbol: 'EURUSD', resolution: '60' };
  function history(runs: ChartScriptRun[], readability = true) {
    vi.useFakeTimers();
    ensureTestBed();
    const fixture = page(runs);
    const { p } = fixture;
    Object.assign(p, { readability, diagnostics: readability, replayingTrade: () => false });
    p.barsFor.set(series);
    p.bars.set(bars(1500));
    p.displayBars.set([{ time: start }]);
    p.replayActive.set(true);
    TestBed.runInInjectionContext(() => p.watchScriptHistory());
    TestBed.tick();
    return fixture;
  }
  const prepend = (p: Page, n: number) => {
    p.bars.set(bars(n));
    TestBed.tick();
  };
  afterEach(() => TestBed.resetTestingModule());

  it.each(['reader', 'viewer', 'strategy', 'regrant', 'valid'])(
    'rechecks the reader before a queued Pine history extension (%s)',
    (stage) => {
      const script =
        stage === 'strategy'
          ? { ...item('strategy:4', 'strategy'), strategyId: 4, source: 'strategy' as const }
          : item('mine:9');
      const { p, runOnChart } = history([{ ...onChart(script), reader: 'first@org' }]);
      const viewer = signal(true),
        strategy = signal(true);
      p.runReader = p.navigationReader = () => p.readerIdentity();
      p.chartScripts.savedReadAllowed = viewer;
      p.chartScripts.strategyReadAllowed = strategy;
      p.scriptAccess = p.createScriptAccess();
      prepend(p, 2100);
      vi.advanceTimersByTime(599);
      if (stage === 'reader') p.readerIdentity.set('other@org');
      if (stage === 'viewer' || stage === 'regrant') viewer.set(false);
      if (stage === 'strategy') strategy.set(false);
      if (stage === 'regrant') {
        p.syncPinePermissions();
        viewer.set(true);
      }
      const quiet = vi.spyOn(p.runScheduler, 'request');
      p.rerunScripts(() => true);
      expect.soft(quiet).toHaveBeenCalledTimes(stage === 'valid' ? 1 : 0);
      vi.advanceTimersByTime(1);
      expect.soft(runOnChart).toHaveBeenCalledTimes(stage === 'valid' ? 1 : 0);
      expect.soft(p.notify.error).not.toHaveBeenCalled();
      if (stage === 'regrant') {
        p.syncPinePermissions();
        expect(runOnChart).toHaveBeenCalledOnce();
        expect(p.scriptRuns()[0].requestedBars).toBe(2100);
      }
    },
  );

  it.each(['first', 'switch', 'busy retry', 'failed', 'removed', 'flag off'])(
    'covers history prepended during a slow Pine run (%s)',
    (state) => {
      const runs = state === 'switch' ? [{ ...onChart(m), symbol: 'USDJPY' }] : [];
      const { p, answers, runOnChart } = history(runs, state !== 'flag off');
      const response = new Subject<ChartScriptResult>();
      answers.set(m.key, [
        ...(state === 'busy retry' ? [() => busy(2000)] : []),
        () => response,
        () => of(ok(m)),
      ]);
      p.runScript(m, { len: 14 }, true);
      const initial = state === 'busy retry' ? 2 : 1;
      prepend(p, 1800);
      vi.advanceTimersByTime(500);
      prepend(p, 2300);
      vi.advanceTimersByTime(3000);
      expect(runOnChart).toHaveBeenCalledTimes(initial);
      expect(response.observed).toBe(true);
      if (state === 'removed') p.removeScript(m.key);
      response.next(state === 'failed' ? runtimeError(m) : ok(m));
      TestBed.tick();
      vi.advanceTimersByTime(6000);
      TestBed.tick();
      if (['failed', 'removed', 'flag off'].includes(state)) {
        expect(runOnChart).toHaveBeenCalledTimes(initial);
        expect(p.scriptFailures().has(m.key)).toBe(state === 'failed');
        return;
      }
      expect(runOnChart).toHaveBeenCalledTimes(initial + 1);
      expect(runOnChart).toHaveBeenLastCalledWith(
        m,
        'EURUSD',
        '60',
        { len: 14 },
        2300,
        expect.objectContaining({ toMs: start + hour }),
      );
      expect(p.scriptRuns()[0]).toMatchObject({
        requestedBars: 2300,
        landedInputs: { len: 14 },
        until: start,
      });
    },
  );

  it('extends a late first result even if another script refused the same history size', () => {
    const { p, answers, runOnChart } = history([onChart(m)]);
    const added = item('first');
    const first = new Subject<ChartScriptResult>();
    answers.set(added.key, [() => first, () => of(ok(added))]);
    answers.set(m.key, [() => of(runtimeError(m))]);
    p.runScript(added, { len: 3 }, true);
    prepend(p, 2100);
    vi.advanceTimersByTime(3000);
    TestBed.tick();
    expect(p.scriptFailures().has(m.key)).toBe(true);
    expect(first.observed).toBe(true);
    expect(runOnChart.mock.calls.map(([it]) => it.key)).toEqual([added.key, m.key]);
    first.next(ok(added));
    TestBed.tick();
    vi.advanceTimersByTime(3000);
    TestBed.tick();
    expect(runOnChart.mock.calls.map(([it]) => it.key)).toEqual([added.key, m.key, added.key]);
    expect(p.scriptFailures().has(m.key)).toBe(true);
    expect(p.scriptRuns().find((r: ChartScriptRun) => r.item.key === added.key).requestedBars).toBe(
      2100,
    );
  });

  it('extends once during continuous last-bar updates without extending on a display edit', () => {
    const { p, runOnChart } = history([onChart(m)]);
    prepend(p, 1800);
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(100);
      const current = p.bars();
      p.bars.set([...current.slice(0, -1), { ...current.at(-1), close: 1 + i / 1000 }]);
      p.setScriptDisplay(m.key, { precision: i + 1 });
      TestBed.tick();
    }
    expect(runOnChart).toHaveBeenCalledOnce();
    expect(p.scriptRuns()[0].requestedBars).toBe(1800);
    expect(p.scriptRuns()[0].display).toEqual({ precision: 6 });
    vi.advanceTimersByTime(1800);
    expect(runOnChart).toHaveBeenCalledOnce();
  });
});

describe('C24 page effects when no replay candle has closed', () => {
  const at = (hour: number, minute = 0) => Date.UTC(2026, 8, 18, hour, minute);
  const candle = (time: number) => ({ time, open: 1, low: 1, high: 1, close: 1, volume: 1 });
  const existing = item('existing');
  const pending = item('first');
  async function beforeClose(switching = true) {
    vi.useFakeTimers();
    ensureTestBed();
    const fixture = page([onChart(existing, { len: 7 })], [], true);
    const { p, answers, runOnChart } = fixture;
    const replay = new ReplayController({
      readability: true,
      bars: p.bars,
      resolution: p.resolution,
      heldResolution: () => p.barsFor()?.resolution,
      digits: () => 5,
      symbolFacts: () => ({ pipSize: 0.0001, unitLabel: 'pips', valuePerPrice: 100_000 }),
      fetchIntrabar: async () => [],
      tickData: {
        history: async () => ({ sources: [], message: null, truncated: false }),
        now: () => at(14),
        symbol: p.symbol,
        sourceId: () => null,
      },
    });
    Object.assign(p, {
      readability: true,
      replay,
      replayActive: replay.active,
      replayClosedHead: replay.closedHead,
      replayHead: computed(() => replay.closedHead()?.time ?? null),
      replayingTrade: () => !!replay.tradeFocus(),
    });
    p.bars.set([candle(at(10)), candle(at(11))]);
    p.barsFor.set({ symbol: p.symbol(), resolution: p.resolution() });
    const late = new Subject<ChartScriptResult>();
    if (switching) {
      answers.set(pending.key, [() => late, () => of(ok(pending))]);
      p.runScript(pending, { len: 3 });
      expect(late.observed).toBe(true);
      runOnChart.mockClear();
    }
    replay.intrabar.set(false);
    replay.start(1);
    replay.setTickMode(true);
    await replay.tick!.seek(at(10, 40));
    TestBed.runInInjectionContext(() => {
      p.watchScriptSeries();
      p.watchReplayRuns();
    });
    TestBed.tick();
    expect(p.replayHead()).toBeNull();
    expect(runOnChart).not.toHaveBeenCalled();
    return { ...fixture, replay, late };
  }
  afterEach(() => TestBed.resetTestingModule());

  describe.each(['symbol', 'interval'])('%s switch', (change) => {
    it.each(['answer', 'busy', 'refused extension', 'flag off'])(
      'extends a first script while a separate input run waits (%s)',
      async (stage) => {
        const { p, replay, runOnChart, answers, late } = await beforeClose();
        p.diagnostics = true;
        const interval = change === 'interval';
        if (interval) p.resolution.set('15');
        else p.symbol.set('USDJPY');
        TestBed.tick();
        await replay.tick!.seek(at(11));
        TestBed.tick();
        vi.advanceTimersByTime(5000);
        expect(late.observed).toBe(false);
        expect(runOnChart).not.toHaveBeenCalled();
        const length = (interval ? 15 : 60) * 60_000;
        const end = at(11);
        const selected = [candle(end - length), candle(end)];
        p.bars.set(selected);
        p.barsFor.set({ symbol: p.symbol(), resolution: p.resolution() });
        replay.reanchorTick(end);
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledTimes(2);
        expect(p.pendingScripts().size).toBe(0);
        p.readability = stage !== 'flag off';
        TestBed.runInInjectionContext(() => p.watchScriptHistory());
        TestBed.tick();
        const slow = new Subject<ChartScriptResult>();
        answers.set(existing.key, [
          ...(stage === 'busy' ? [() => busy(2000)] : []),
          () => slow,
          () => of(ok(existing)),
        ]);
        if (stage === 'refused extension')
          answers.set(pending.key, [() => of(runtimeError(pending))]);
        new ScriptSettings<ChartScriptRun>(p.attachments, {
          run: (it, values) => p.runScript(it, values, true),
          storedInputs: vi.fn(),
          saveDefault: vi.fn(),
          notify: vi.fn(),
        }).apply(existing.key, { len: 14 });
        runOnChart.mockClear();
        const older = Array.from({ length: 1700 }, (_, i) => candle(end - (1701 - i) * length));
        p.bars.set([...older, ...selected]);
        replay.shift(older.length);
        TestBed.tick();
        vi.advanceTimersByTime(599);
        expect(runOnChart).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        TestBed.tick();
        if (stage === 'flag off') {
          expect(runOnChart).not.toHaveBeenCalled();
          p.abortAllRuns('done');
          return;
        }
        expect(runOnChart).toHaveBeenCalledExactlyOnceWith(
          pending,
          p.symbol(),
          p.resolution(),
          { len: 3 },
          1702,
          expect.objectContaining({ toMs: end }),
        );
        vi.advanceTimersByTime(5000);
        TestBed.tick();
        expect(slow.observed).toBe(true);
        const before = p.scriptRuns().find((r: ChartScriptRun) => r.item.key === existing.key);
        expect(before.landedInputs).toEqual({ len: 7 });
        expect(before.values).toEqual({ len: 14 });
        slow.next(ok(existing));
        TestBed.tick();
        vi.advanceTimersByTime(5000);
        TestBed.tick();
        expect(runOnChart.mock.calls.filter(([it]) => it.key === pending.key)).toHaveLength(1);
        expect(p.scriptFailures().has(pending.key)).toBe(stage === 'refused extension');
        expect(runOnChart).toHaveBeenLastCalledWith(
          existing,
          p.symbol(),
          p.resolution(),
          { len: 14 },
          1702,
          expect.objectContaining({ toMs: end }),
        );
        expect(
          p.scriptRuns().find((r: ChartScriptRun) => r.item.key === existing.key),
        ).toMatchObject({
          landedInputs: { len: 14 },
          requestedBars: 1702,
          until: end - length,
        });
      },
    );

    it.each(['on arrival', 'on first close', 'on exit'])(
      'resumes each stopped script once %s',
      async (when) => {
        const { p, replay, runOnChart, late } = await beforeClose();
        const interval = change === 'interval';
        if (interval) p.resolution.set('15');
        else p.symbol.set('USDJPY');
        TestBed.tick();
        expect(late.observed).toBe(false);
        expect(runOnChart).not.toHaveBeenCalled();
        const open = interval ? at(10, 30) : at(10);
        const previous = interval ? at(10, 15) : at(9);
        const end = interval ? at(10, 45) : at(11);
        const times = when === 'on arrival' ? [previous, open, end] : [open, end];
        p.bars.set(times.map(candle));
        p.barsFor.set({ symbol: p.symbol(), resolution: p.resolution() });
        replay.reanchorTick(at(10, 40));
        TestBed.tick();
        if (when !== 'on arrival') {
          vi.advanceTimersByTime(5000);
          expect(runOnChart).not.toHaveBeenCalled();
          if (when === 'on exit') replay.exit();
          else await replay.tick!.seek(end);
        }
        TestBed.tick();
        vi.advanceTimersByTime(10000);
        TestBed.tick();
        expect(runOnChart).toHaveBeenCalledTimes(2);
        const calls = runOnChart.mock.calls as unknown as [
          ChartScriptItem,
          string,
          string,
          ScriptInputValues,
        ][];
        expect(calls.map(([it]) => it.key).sort()).toEqual(['existing', 'first']);
        for (const [i, [it, symbol, res, values]] of calls.entries()) {
          expect([symbol, res, values]).toEqual([
            p.symbol(),
            p.resolution(),
            { len: it.key === 'first' ? 3 : 7 },
          ]);
          expect(optsOf(runOnChart, i).toMs).toBe(
            when === 'on exit' ? null : when === 'on arrival' ? open : end,
          );
        }
        expect(p.scriptFailures().size).toBe(0);
        expect(p.pendingScripts().size).toBe(0);
        expect(p.scriptRunning()).toBe(false);
      },
    );
  });

  it('waits for the selected candles even when the previous series closes during loading', async () => {
    const { p, replay, runOnChart } = await beforeClose();
    p.symbol.set('USDJPY');
    TestBed.tick();
    expect(p.scriptFailures().get(existing.key)?.message).toBe(
      'Pine needs a closed bar. Advance replay or exit replay to run the script.',
    );
    await replay.tick!.seek(at(11));
    TestBed.tick();
    vi.advanceTimersByTime(5000);
    expect(p.scriptFailures().get(existing.key)?.message).toBe(
      'Pine is waiting for the selected chart’s candles.',
    );
    expect(runOnChart).not.toHaveBeenCalled();
    p.bars.set([candle(at(9)), candle(at(10)), candle(at(11))]);
    p.barsFor.set({ symbol: 'USDJPY', resolution: '60' });
    TestBed.tick();
    vi.advanceTimersByTime(5000);
    expect(runOnChart).toHaveBeenCalledTimes(2);
    expect(optsOf(runOnChart, 0).toMs).toBe(at(11));
    expect(optsOf(runOnChart, 1).toMs).toBe(at(11));
    expect(p.scriptFailures().size).toBe(0);
  });

  it.each(['symbol', 'interval'])(
    'explains a pending %s switch on both script chips',
    async (kind) => {
      const { p, replay, runOnChart } = await beforeClose(false);
      await replay.tick!.seek(at(11));
      TestBed.tick();
      vi.advanceTimersByTime(5000);
      runOnChart.mockClear();
      if (kind === 'symbol') p.symbol.set('USDJPY');
      else p.resolution.set('15');
      TestBed.tick();
      p.runScript(pending, { len: 3 });
      vi.advanceTimersByTime(5000);
      for (const script of [existing, pending]) {
        expect
          .soft(p.scriptFailures().get(script.key)?.message)
          .toBe('Pine is waiting for the selected chart’s candles.');
      }
      expect(runOnChart).not.toHaveBeenCalled();
      // The new series arrived, but now even its first bar is in progress.
      p.bars.set([candle(at(11)), candle(at(12))]);
      p.barsFor.set({ symbol: p.symbol(), resolution: p.resolution() });
      replay.reanchorTick(at(11));
      TestBed.tick();
      expect(runOnChart).not.toHaveBeenCalled();
      for (const script of [existing, pending]) {
        expect(p.scriptFailures().get(script.key)?.message).toBe(
          'Pine needs a closed bar. Advance replay or exit replay to run the script.',
        );
      }
      replay.exit();
      TestBed.tick();
      expect(runOnChart).toHaveBeenCalledTimes(2);
      expect(p.scriptFailures().size).toBe(0);
    },
  );

  it('resumes the latest inputs once and leaves an unanswered run in flight', async () => {
    const { p, replay, answers, runOnChart } = await beforeClose(false);
    const result = new Subject<ChartScriptResult>();
    answers.set(existing.key, [() => result]);
    p.runScript(existing, { len: 12 }, true);
    p.runScript(existing, { len: 14 }, true);
    expect(runOnChart).not.toHaveBeenCalled();
    await replay.tick!.seek(at(11));
    TestBed.tick();
    expect(p.scriptFailures().size).toBe(0);
    expect(runOnChart).toHaveBeenCalledOnce();
    expect((runOnChart.mock.calls[0] as unknown[])[3]).toEqual({ len: 14 });
    result.next(ok(existing));
    vi.advanceTimersByTime(10000);
    expect(runOnChart).toHaveBeenCalledOnce();
    expect(p.scriptRuns()[0].values).toEqual({ len: 14 });
  });

  it('forgets scripts waiting for replay when a layout is replaced', async () => {
    const { p, replay, runOnChart } = await beforeClose(false);
    p.runScript(pending, { len: 3 });
    p.abortAllRuns('new layout');
    seedScriptAttachments(p, []);
    replay.exit();
    TestBed.tick();
    vi.advanceTimersByTime(10000);
    expect(runOnChart).not.toHaveBeenCalled();
    expect(p.scriptFailures().size).toBe(0);
  });

  it.each([
    ['15', '60'],
    ['60', '15'],
  ] as const)(
    'sends no strategy requests for a %sm to %sm switch while older candles are held',
    async (held, other) => {
      const { p, replay, runOnChart } = await beforeClose(false);
      const strategy = item('report', 'strategy');
      const until = held === '15' ? at(10) : at(9);
      p.resolution.set(held);
      p.barsFor.set({ symbol: 'EURUSD', resolution: held });
      p.bars.set([candle(at(9)), candle(at(10)), candle(at(11))]);
      seedScriptAttachments(p, [{ ...onChart(strategy), resolution: held, until }]);
      await replay.tick!.seek(at(10, 20));
      TestBed.tick();
      expect(p.replayHead()).toBe(until);
      p.resolution.set(other);
      TestBed.tick();
      vi.advanceTimersByTime(10000);
      expect(runOnChart).not.toHaveBeenCalled();
      p.bars.set([candle(at(9)), candle(at(10)), candle(at(11))]);
      p.barsFor.set({ symbol: 'EURUSD', resolution: other });
      replay.reanchor(other === '60' ? at(9) : until);
      TestBed.tick();
      expect(runOnChart).toHaveBeenCalledOnce();
      expect(optsOf(runOnChart).toMs).toBe(other === '60' ? at(10) : at(9, 15));
    },
  );

  describe.each(['first close', 'exit'])('reader change before replay %s', (when) => {
    it.each(['person', 'organisation', 'revoked', 'regranted', 'same reader'])(
      'keeps a deferred saved script with its original reader and permission (%s)',
      async (stage) => {
        const { p, replay, runOnChart } = await beforeClose(false);
        seedScriptAttachments(p, []);
        const viewer = signal(true);
        p.runReader = p.navigationReader = () => p.readerIdentity();
        p.chartScripts.savedReadAllowed = viewer;
        p.chartScripts.strategyReadAllowed = signal(true);
        p.scriptAccess = p.createScriptAccess();
        const fresh = new Subject<SavedChartScript>();
        p.chartScripts.latest.mockReturnValue(fresh);
        TestBed.runInInjectionContext(() => p.watchPinePermissions());
        const mine = item('mine:9');
        p.runScript(mine, { len: 3 });
        TestBed.tick();
        expect(runOnChart).not.toHaveBeenCalled();
        expect(p.pendingScripts().get(mine.key)?.reader).toBe('first@org');
        if (stage === 'regranted') {
          viewer.set(false);
          TestBed.tick();
        }
        if (when === 'exit') replay.exit();
        else await replay.tick!.seek(at(11));
        if (stage === 'person') p.readerIdentity.set('second@org');
        if (stage === 'organisation') p.readerIdentity.set('first@other');
        if (stage === 'revoked') viewer.set(false);
        if (stage === 'regranted') viewer.set(true);
        TestBed.tick();
        if (stage === 'regranted') {
          expect(p.chartScripts.latest).toHaveBeenCalledExactlyOnceWith('9');
          expect(runOnChart).not.toHaveBeenCalled();
          fresh.next({
            id: '9',
            name: 'Newest',
            source: 'plot(close)',
            kind: 'indicator',
            updatedAt: 1,
          });
        } else expect(p.chartScripts.latest).not.toHaveBeenCalled();
        TestBed.tick();
        vi.advanceTimersByTime(10000);
        const accepted = stage === 'same reader' || stage === 'regranted';
        expect(runOnChart).toHaveBeenCalledTimes(accepted ? 1 : 0);
        expect(p.notify.error).not.toHaveBeenCalled();
        if (accepted) {
          expect(runOnChart.mock.calls[0][0].pineSource).toBe(
            stage === 'regranted' ? 'plot(close)' : mine.pineSource,
          );
          expect(optsOf(runOnChart).toMs).toBe(when === 'exit' ? null : at(11));
          expect(p.scriptRuns()[0].values).toEqual({ len: 3 });
        }
      },
    );
  });

  it('reruns an existing script once at the first close without switching', async () => {
    const { p, replay, runOnChart } = await beforeClose(false);
    await replay.tick!.seek(at(11));
    TestBed.tick();
    vi.advanceTimersByTime(10000);
    expect(runOnChart).toHaveBeenCalledOnce();
    expect(optsOf(runOnChart).toMs).toBe(at(11));
    expect(p.scriptFailures().size).toBe(0);
  });

  it('resumes a first run without a switch and never restarts a removed script', async () => {
    const { p, replay, runOnChart } = await beforeClose(false);
    p.runScript(pending, { len: 3 });
    p.runScript(item('removed'), {});
    p.removeScript('removed');
    expect(runOnChart).not.toHaveBeenCalled();
    await replay.tick!.seek(at(11));
    TestBed.tick();
    vi.advanceTimersByTime(10000);
    expect(runOnChart.mock.calls.map(([it]) => it.key).sort()).toEqual(['existing', 'first']);
    expect(p.scriptFailures().size).toBe(0);
  });
});

describe('script lifetime across layouts', () => {
  const session = (id: string) => ({
    id,
    warm: true,
    seq: 3,
    barIndex: 30,
    fromBar: 0,
    lastBarForming: true,
    delta: false,
  });

  it.each([
    'active',
    'retired',
    'new script',
    'permission lost',
    'same reader',
    'destroyed',
    'flag off',
  ])('keeps warm session cleanup with the original reader (%s)', async (stage) => {
    const { p, answers, runOnChart } = page();
    const mine = item('mine:7');
    const reader = signal<string | null>('old@org');
    p.readability = stage !== 'flag off';
    if (p.readability) {
      p.runReader = () => (p.destroyRef.destroyed ? null : reader());
      p.sessionReader = reader;
    }
    const end = vi.spyOn(p.scriptingApi, 'endSession');
    const unsubscribe = vi.spyOn(p.scriptHub, 'unsubscribe');
    const forget = (p.scriptHub.forget = vi.fn());
    p.scriptHub.subscribe = async () => ({ seq: 3 });
    answers.set(mine.key, [() => of({ ...ok(mine), session: session('mine') })]);
    p.runScript(mine, { len: 14 });
    await Promise.resolve();
    expect(p.warmSessions.get(mine.key).sessionId).toBe('mine');
    if (stage !== 'same reader' && stage !== 'destroyed')
      reader.set(stage === 'permission lost' ? null : 'other@org');
    if (stage === 'active' || stage === 'flag off') p.abortAllRuns('changed layout');
    else {
      p.engine.suspendForAccess();
      expect(end).not.toHaveBeenCalled();
      expect(unsubscribe).not.toHaveBeenCalled();
      if (stage === 'new script' || stage === 'same reader') p.runScript(item('mine:8'), {});
    }
    p.destroyRef.destroyed = true;
    p.engine.disposeRuns();
    const authorised = ['flag off', 'same reader', 'destroyed'].includes(stage);
    expect.soft(end.mock.calls).toEqual(authorised ? [['mine']] : []);
    expect.soft(unsubscribe.mock.calls).toEqual(authorised ? [['mine']] : []);
    expect.soft(forget.mock.calls).toEqual(authorised ? [] : [['mine']]);
    expect(p.warmSessions.all()).toEqual([]);
    expect(runOnChart).toHaveBeenCalledTimes(['new script', 'same reader'].includes(stage) ? 2 : 1);
  });

  it.each(['reader', 'permission', 'detached', 'replacement', 'unchanged', 'flag off'])(
    'keeps a scripting hub join tied to its warm calculation (%s)',
    async (stage) => {
      const { p, answers } = page();
      const reader = signal<string | null>('user@tenant');
      const m = item('mine:7');
      p.readability = stage !== 'flag off';
      if (p.readability) p.runReader = reader;
      const subscribe = (p.scriptHub.subscribe = vi.fn(
        async (_id: string, _guard?: () => boolean) => ({ seq: 3 }),
      ));
      answers.set(m.key, [() => of({ ...ok(m), session: session('mine') })]);
      p.runScript(m, {});
      await Promise.resolve();
      const [id, guard] = subscribe.mock.calls[0];
      expect(id).toBe('mine');
      if (stage === 'flag off') {
        expect(subscribe.mock.calls[0]).toEqual(['mine']);
        return;
      }
      expect(guard?.()).toBe(true);
      if (stage === 'reader') reader.set('user@other');
      if (stage === 'permission') reader.set(null);
      if (stage === 'detached') p.engine.suspendForAccess();
      if (stage === 'replacement')
        p.engine.attachWarm(m.key, { ...ok(m), session: session('replacement') });
      expect(guard?.()).toBe(stage === 'unchanged');
    },
  );

  it('releases every layout key, session, resync and busy retry over 60 switches', () => {
    vi.useFakeTimers();
    const { p, answers, runOnChart } = page();
    const end = vi.spyOn(p.scriptingApi, 'endSession');
    const stop = vi.spyOn(p.replayScripts, 'stopAll');
    for (let i = 0; i < 60; i++) {
      const key = 'mine:' + i;
      const frame = new Subject();
      p.scriptingApi.sessionFrame = () => frame;
      p.formingByKey.set(key, i);
      p.scriptRepaints.set(new Map([[key, 'repaint']]));
      p.warmSessions.attach(key, session('warm:' + i), 0);
      p.engine.setWarmKey(key, true);
      p.engine.resyncWarm(key);
      expect(frame.observed).toBe(true);
      const other = item('busy:' + i);
      answers.set(other.key, [() => busy()]);
      p.runScript(other, {});
      p.abortAllRuns('replacing layout');
      expect(frame.observed).toBe(false);
      expect(p.resyncing.size).toBe(0);
      expect(p.warmSessions.all()).toEqual([]);
      expect(p.warmKeys().size).toBe(0);
      expect(p.formingByKey.size).toBe(0);
      expect(p.scriptRepaints().size).toBe(0);
      expect(p.runsInFlight.size).toBe(0);
    }
    vi.advanceTimersByTime(2000);
    expect(runOnChart).toHaveBeenCalledTimes(60);
    expect(stop).toHaveBeenCalledTimes(60);
    expect(end).toHaveBeenCalledTimes(60);
  });

  it('reuses the resync slot immediately on session replacement and on an empty completion', () => {
    const { p } = page();
    const key = 'mine:1';
    const old = new Subject();
    const fresh = new Subject();
    p.scriptingApi.sessionFrame = vi.fn().mockReturnValueOnce(old).mockReturnValue(fresh);
    p.warmSessions.attach(key, session('old'), 0);
    p.engine.resyncWarm(key);
    p.engine.resyncWarm(key);
    expect(p.scriptingApi.sessionFrame).toHaveBeenCalledTimes(1);
    p.engine.attachWarm(key, { ...ok(item(key)), session: session('new') });
    expect(old.observed).toBe(false);
    p.engine.resyncWarm(key);
    expect(p.scriptingApi.sessionFrame).toHaveBeenLastCalledWith('new', 3);
    expect(fresh.observed).toBe(true);
    fresh.complete();
    expect(p.resyncing.size).toBe(0);
  });

  it('retires a replaced script without clearing state belonging to the other script', () => {
    const { p } = page([onChart(item('mine:1')), onChart(item('mine:2'))]);
    const frame = new Subject();
    p.scriptingApi.sessionFrame = () => frame;
    p.warmSessions.attach('mine:1', session('old'), 0);
    p.engine.resyncWarm('mine:1');
    p.formingByKey.set('mine:1', 1);
    p.formingByKey.set('mine:2', 2);
    p.scriptRepaints.set(
      new Map([
        ['mine:1', 'a'],
        ['mine:2', 'b'],
      ]),
    );
    p.editorKey.set('mine:1');
    p.onEditorAdd({ source: '// changed', kind: 'indicator', name: 'changed' });
    expect(frame.observed).toBe(false);
    expect(p.warmSessions.all()).toEqual([]);
    expect([...p.formingByKey]).toEqual([['mine:2', 2]]);
    expect([...p.scriptRepaints()]).toEqual([['mine:2', 'b']]);
  });

  it('cancels a busy retry and a live run when the page is destroyed', () => {
    vi.useFakeTimers();
    const { p, answers, runOnChart } = page();
    const pending = new Subject<ChartScriptResult>();
    answers.set('mine:1', [() => busy()]);
    answers.set('mine:2', [() => pending]);
    p.runScript(item('mine:1'), {});
    p.runScript(item('mine:2'), {});
    expect(pending.observed).toBe(true);
    p.engine.disposeRuns();
    vi.advanceTimersByTime(30000);
    expect(runOnChart).toHaveBeenCalledTimes(2);
    expect(pending.observed).toBe(false);
    expect(p.runsInFlight.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
