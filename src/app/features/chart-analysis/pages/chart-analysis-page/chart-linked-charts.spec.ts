import { seedScriptAttachments } from './chart-analysis-page.engine.testing';
import type { ChartScriptRun } from './chart-analysis-page.component';
import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { of, Subject } from 'rxjs';
import type { ChartScriptResult } from '../../scripts/chart-script.model';
import { nextScriptAttachment } from '../../scripts/script-attachment';
import type { ChartScriptItem } from '../../scripts/chart-script.service';
import type { MainRun, PanelScript } from '../../workspace/chart-panels';

import type { Bar } from '../../datafeed/candle-feed.service';
import { SplitPanelsController, type ComparePanel } from '../../compare/split-panels.controller';
import { noDataMessage } from '../../datafeed/data-availability';
import type { ChartSync, ResolvedChartSync } from '../../workspace/workspace-state';
import { ChartLinkedCharts, type ChartLinkedChartsDeps } from './chart-linked-charts';
import { ChartAnalysisPageComponent } from './chart-analysis-page.component';
import { DEFAULT_STYLE, type Drawing } from '../../drawings/model';
import { toRenko } from '../../chart/price-transforms';

// b10-ui: the split view's linked charts and the other charts' studies / scripts (CC-I5), moved out of the page into
// ChartLinkedCharts with these cases (they were in chart-analysis-page.split.spec, driving page privates). Built as the
// page wires it: over the split controller's panels, a panel's switch reaching its link group through `linkSymbol`.

const H = 3_600_000;
const NOW = Date.parse('2026-10-07T13:30:00Z');
const bar = (t: number, c = 1.1): Bar => ({
  time: t,
  open: c,
  high: c,
  low: c,
  close: c,
  volume: 1,
});
const hours = (from: number, n: number) =>
  Array.from({ length: n }, (_, k) => bar(Date.parse('2026-10-07T13:00:00Z') - (from - k) * H));

const fakeHost = () => ({ syncCrosshair: vi.fn(), syncRange: vi.fn(), clearLinkedRange: vi.fn() });
type Host = ReturnType<typeof fakeHost>;

function setup(
  sync: Partial<Required<ChartSync>> = {},
  extra: Partial<ChartLinkedChartsDeps> = {},
) {
  const symbol = signal('EURUSD');
  const resolution = signal('60');
  const mainLink = signal(0);
  const chartSync = signal<ResolvedChartSync>({
    symbol: false,
    interval: false,
    crosshair: true,
    time: true,
    ...sync,
  });
  const main = fakeHost();
  const hosts: Host[] = [fakeHost(), fakeHost()];
  const runOnChart = vi.fn(() => of({ title: 'run', error: null }));
  const selectSymbol = vi.fn();
  const selectResolution = vi.fn();
  const warning = vi.fn();
  const scriptCatalog = signal({
    mine: [
      {
        key: 'mine:7',
        source: 'mine',
        name: 'Trend',
        description: '',
        kind: 'indicator',
        pineSource: 'x',
      },
    ],
    examples: [],
    strategies: [],
    strategiesError: null,
  });
  // eslint-disable-next-line prefer-const -- the split controller's link deps reach `linked`, built after it
  let linked: ChartLinkedCharts;
  const split = new SplitPanelsController({
    readScope: extra.readScope,
    retirePanel: (id) => linked.retirePanel(id),
    feed: {
      getBars: vi.fn(() => Promise.resolve({ bars: hours(5, 6), noData: false })),
      sessionOf: () => null,
      gridOf: () => ({ kind: 'epoch' }),
      learnSession: () => Promise.resolve(null),
    } as never,
    isSessionResolution: () => false,
    noDataMessage: (s: string, r: string) => noDataMessage(s, r, null),
    candidates: () => [],
    mainSymbol: () => symbol(),
    mainResolution: () => resolution() as never,
    hostAt: () => undefined,
    now: () => NOW,
    calendarOf: () => null,
    calendarCodeOf: () => null,
    loadCalendar: () => Promise.resolve(null),
    linkSymbol: (id: string, s: string) => linked.linkSymbol(id, s),
    linkInterval: (id: string, r: string) => linked.linkInterval(id, r),
  });
  split.syncScope();
  linked = new ChartLinkedCharts({
    comparePanels: split.panels,
    mainLink,
    chartSync,
    symbol,
    resolution,
    host: () => main as never,
    panelHosts: () => hosts as never,
    selectSymbol,
    selectResolution,
    setPanelSymbol: (id, s, propagate) => split.setSymbol(id, s, propagate),
    setPanelResolution: (id, r, propagate) => split.setResolution(id, r, propagate),
    scriptCatalog: () => scriptCatalog() as never,
    warning,
    scriptRuns: () => [],
    chartScripts: { runOnChart } as never,
    destroyRef: { destroyed: false, onDestroy: () => () => undefined } as never,
    ...extra,
    readScope: extra.readScope ? () => split.currentReader() : undefined,
  });
  return {
    linked,
    split,
    mainLink,
    scriptCatalog,
    warning,
    chartSync,
    main,
    hosts,
    runOnChart,
    selectSymbol,
    selectResolution,
  };
}

describe('chart page — the other charts’ studies and scripts (CC-I5)', () => {
  const panel = (over = {}): ComparePanel =>
    ({
      id: 'a',
      symbol: 'GBPUSD',
      resolution: '60',
      bars: hours(2, 3),
      indicators: [],
      link: 0,
      scripts: [],
      ...over,
    }) as ComparePanel;

  it.each([true, false])(
    'numbers each linked attachment once across key reuse (readability=%s)',
    (readable) => {
      const { linked, split } = setup({}, readable ? { readScope: () => 'viewer' } : {});
      split.panels.set([panel(), panel({ id: 'b' })]);
      const add = (id: string) => linked.panelAdd(id, 'script:mine:7');
      const ids = () => split.panels().map((p) => p.scripts[0]?.attachment);
      add('a');
      add('b');
      const [a, b] = ids();
      add('a');
      linked.runPanelScript('b', 'mine:7');
      expect(ids()).toEqual([a, b]);
      linked.removePanelScript('a', 'mine:7');
      add('a');
      if (!readable) {
        expect([a, b, ...ids()]).toEqual([undefined, undefined, undefined, undefined]);
        return;
      }
      expect(Number.isSafeInteger(a)).toBe(true);
      expect(b).toBeGreaterThan(a!);
      expect(ids()[0]).toBeGreaterThan(b!);
      expect(ids()[1]).toBe(b);
    },
  );

  it('adds a study and a script to one chart, and removes them', () => {
    const { linked, split } = setup();
    split.panels.set([panel()]);
    linked.panelAdd('a', 'study:rsi');
    linked.panelAdd('a', 'script:mine:7');
    linked.panelAdd('a', 'script:mine:7'); // once
    const [a] = split.panels();
    expect(a.indicators.map((i) => i.defId)).toEqual(['rsi']);
    expect(a.scripts.map((s) => s.item.key)).toEqual(['mine:7']);
    linked.removePanelStudy('a', a.indicators[0].uid);
    linked.removePanelScript('a', 'mine:7');
    expect(split.panels()[0]).toMatchObject({ indicators: [], scripts: [] });
  });

  it('runs a chart’s script on its own series to its last bar, and keeps the run', () => {
    const { linked, split, runOnChart } = setup();
    split.panels.set([panel()]);
    linked.panelAdd('a', 'script:mine:7');
    linked.runPanelScript('a', 'mine:7');
    expect(runOnChart).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'mine:7' }),
      'GBPUSD',
      '60',
      {},
      1500,
      { chartType: 'standard' },
    );
    const s = split.panels()[0].scripts[0];
    expect(s.result).toMatchObject({ title: 'run' });
    expect(s.ranTo).toBe(split.panels()[0].bars.at(-1)!.time);
  });

  it('offers only the Pine indicators of the catalogue, and the studies that read a chart’s own bars', () => {
    const { linked } = setup();
    expect(linked.panelScriptChoices().map((i) => i.key)).toEqual(['mine:7']);
    expect(linked.panelStudyDefs.length).toBeGreaterThan(0);
    expect(linked.panelLayerMap().size).toBe(0);
  });
});

describe('C39 · linked Pine runs', () => {
  const key = 'mine:7';
  const result = (title: string) => ({ title, error: null }) as ChartScriptResult;
  function runs(enabled = true, scriptDenial?: (item: ChartScriptItem) => string | null) {
    const latest = vi.fn(() =>
      of({
        id: '7',
        name: 'Newest',
        source: 'plot(open)',
        kind: 'indicator' as const,
        updatedAt: 1,
      }),
    );
    const reader = signal<string | null>('person@org');
    const main = seedScriptAttachments({});
    const mainRuns = Object.assign(() => main.scriptRuns(), {
      set: (rows: MainRun[]) => seedScriptAttachments(main, rows as ChartScriptRun[]),
    });
    const requests: Subject<ChartScriptResult>[] = [];
    const runOnChart = vi.fn(() => {
      const reply = new Subject<ChartScriptResult>();
      requests.push(reply);
      return reply;
    });
    const state = setup(
      {},
      {
        ...(enabled ? { readScope: reader } : {}),
        scriptDenial,
        scriptRuns: mainRuns,
        attachments: main.attachments,
        chartScripts: { runOnChart, latest },
      },
    );
    const { linked, split } = state;
    const add = () => linked.panelAdd('a', 'script:' + key);
    const run = () => linked.runPanelScript('a', key);
    const panel = () => split.panels()[0];
    const script = () => panel().scripts[0];
    const layers = () => linked.panelLayerMap().get('a') ?? [];
    const shared = (s: PanelScript = script()): MainRun => ({
      item: s.item,
      ...(enabled ? { reader: reader() } : {}),
      values: s.values,
      symbol: panel().symbol,
      resolution: panel().resolution,
      result: result('main'),
    });
    split.panels.set([
      {
        id: 'a',
        symbol: 'GBPUSD',
        resolution: '60',
        bars: hours(2, 3),
        link: 1,
        indicators: [],
        scripts: [],
        load: { kind: 'ready' },
      },
    ]);
    add();
    return {
      ...state,
      reader,
      mainRuns,
      main,
      requests,
      runOnChart,
      latest,
      add,
      run,
      panel,
      script,
      layers,
      shared,
    };
  }

  it.each(['own', 'shared', 'shared after pause', 'strategy', 'editor copy', 'flag off'])(
    'removes only denied private rows and results from the linked view (%s)',
    (stage) => {
      const enabled = stage !== 'flag off';
      const grant = signal(true);
      const permission = stage === 'strategy' ? 'strategies.read' : 'access.viewer';
      const denied = (it: ChartScriptItem) =>
        enabled && !grant() && it.key !== 'example:1' ? 'Paused · needs ' + permission : null;
      const { linked, shared, layers, script, panel, split, reader, mainRuns, runOnChart } = runs(
        enabled,
        enabled ? denied : undefined,
      );
      const mine: PanelScript = {
        ...script(),
        item: {
          ...script().item,
          name: 'Private',
          pineSource: 'plot(open)',
          ...(stage === 'strategy' ? { key: 'strategy:9', strategyId: 9 } : {}),
          ...(stage === 'editor copy' ? { key: 'editor:3', editorSavedId: '7' } : {}),
        },
        values: { len: 12 },
        result: result('private result'),
      };
      const example: PanelScript = {
        ...script(),
        item: { ...script().item, key: 'example:1' },
        result: result('sample'),
      };
      split.panels.set([{ ...panel(), scripts: [mine, example] }]);
      if (stage.startsWith('shared')) mainRuns.set([shared(mine)]);
      const page = Object.assign(Object.create(ChartAnalysisPageComponent.prototype), {
        readability: enabled,
        readerIdentity: reader,
        comparePanels: split.panels,
        replayLimited: () => false,
        scriptDenial: denied,
      });
      expect(layers()).toHaveLength(2);
      expect(page.projectPanels()[0].scripts[0]).toBe(mine);
      grant.set(false);
      if (stage === 'shared after pause') linked.pauseDeniedScripts();
      const rows = page.projectPanels()[0].scripts;
      expect
        .soft(layers().map((l) => l.key))
        .toEqual(enabled ? [example.item.key] : [mine.item.key, example.item.key]);
      expect(rows[1]).toBe(example);
      if (enabled) {
        expect.soft(rows[0].item.name).toBe('Script paused');
        expect.soft(rows[0].item.pineSource).toBeUndefined();
        expect.soft(rows[0].values).toEqual({});
        expect.soft(rows[0].result).toBeNull();
        expect.soft(rows[0].error).toContain(permission);
      } else expect(rows[0]).toBe(mine);
      expect(script().item.pineSource).toBe('plot(open)');
      expect(script().values).toEqual({ len: 12 });
      expect(runOnChart).not.toHaveBeenCalled();
    },
  );

  it('retires a linked request and releases it once after regrant', () => {
    const denial = signal<string | null>(null);
    const { linked, run, requests, script } = runs(true, denial);
    run();
    denial.set('Paused · needs access.viewer');
    linked.pauseDeniedScripts();
    expect(requests[0].observed).toBe(false);
    expect(script().error).toContain('access.viewer');
    run();
    expect(requests).toHaveLength(1);
    denial.set(null);
    run();
    run();
    expect(requests).toHaveLength(2);
    requests[1].next(result('resumed'));
    expect(script().result?.title).toBe('resumed');
  });

  it('does not transfer a pending refresh to a new pane row reusing the item', () => {
    const denial = signal<string | null>('Paused · needs access.viewer');
    const { linked, split, panel, script, latest, run } = runs(true, denial);
    linked.pauseDeniedScripts();
    const held = script();
    expect(held.attachment).toBeDefined();
    denial.set(null);
    const replacement = { ...held, attachment: nextScriptAttachment(), error: null };
    split.panels.set([{ ...panel(), scripts: [replacement] }]);
    run();
    expect(latest).not.toHaveBeenCalled();
    split.panels.set([{ ...panel(), scripts: [held] }]);
    run();
    expect(latest).toHaveBeenCalledOnce();
  });

  it('does not release a sibling pane with the same catalogue item when one pane recovers', () => {
    const denial = signal<string | null>('Paused · needs access.viewer');
    const { linked, split, panel, script, latest, requests, runOnChart } = runs(true, denial);
    split.panels.set([
      panel(),
      { ...panel(), id: 'b', symbol: 'EURUSD', scripts: [{ ...script() }] },
    ]);
    linked.pauseDeniedScripts();
    denial.set(null);
    linked.runPanelScript('a', key);
    requests[0].next(result('first'));
    expect(linked.needsSavedRefresh(split.panels()[1].scripts[0])).toBe(true);
    linked.runPanelScript('b', key);
    expect(latest).toHaveBeenCalledTimes(2);
    expect(runOnChart).toHaveBeenCalledTimes(2);
    requests[1].next(result('second'));
    expect(split.panels().map((p) => p.scripts[0].item.pineSource)).toEqual([
      'plot(open)',
      'plot(open)',
    ]);
    expect(split.panels().map((p) => p.scripts[0].result?.title)).toEqual(['first', 'second']);
  });

  it('keeps the calculation state and live result context on its numbered pane row', () => {
    const { linked, requests, script, reader, panel, run, layers, split } = runs();
    const attachment = script().attachment;
    linked.deferSavedRefresh(reader()!, key);
    expect(script().execution).toMatchObject({ attachment, state: 'reading' });
    run();
    expect(script().execution).toMatchObject({ attachment, state: 'calculating' });
    requests[0].error(new Error('Failed run'));
    expect(script().execution).toMatchObject({ attachment, state: 'failed' });
    expect(script().error).toContain('Failed run');
    run();
    requests[1].next(result('live'));
    expect(script().execution).toMatchObject({
      attachment,
      state: 'current',
      landed: { symbol: 'GBPUSD', resolution: '60', inputs: {}, reader: reader() },
    });
    expect(layers().map((layer) => layer.result.title)).toEqual(['live']);
    const original = panel();
    for (const changed of [
      { symbol: 'USDJPY' },
      { resolution: '15' as const },
      { scripts: [{ ...script(), values: { len: 42 } }] },
      { scripts: [{ ...script(), attachment: nextScriptAttachment() }] },
    ]) {
      split.panels.set([{ ...original, ...changed }]);
      expect(layers()).toEqual([]);
    }
    expect(requests).toHaveLength(2);
  });

  it('reads a linked saved script again after a missed push before running it', () => {
    const denial = signal<string | null>('Paused · needs access.viewer');
    const { linked, run, latest, runOnChart, requests, script } = runs(true, denial);
    linked.pauseDeniedScripts();
    denial.set(null);
    run();
    run();
    expect(latest).toHaveBeenCalledExactlyOnceWith('7');
    expect(runOnChart).toHaveBeenCalledOnce();
    requests[0].next(result('new'));
    expect(script().item.pineSource).toBe('plot(open)');
  });

  it.each(['reader', 'organisation', 'same reader', 'flag off'])(
    'explains how to add the same script over a paused linked row (%s)',
    async (change) => {
      const { linked, split, reader, scriptCatalog, warning, script, add, panel, run, requests } =
        runs(change !== 'flag off');
      split.panels.set([{ ...panel(), scripts: [{ ...script(), values: { len: 27 } }] }]);
      const before = script();
      if (change !== 'same reader')
        reader.set(change === 'organisation' ? 'person@another' : 'new@org');
      split.syncScope();
      const next = { ...scriptCatalog().mine[0], name: 'New', pineSource: 'plot(high)' };
      scriptCatalog.update((cat) => ({ ...cat, mine: [next] }));
      add();
      expect(panel().scripts).toHaveLength(1);
      expect(script().item).toBe(before.item);
      expect(script().values).toEqual({ len: 27 });
      expect(requests).toHaveLength(0);
      if (change === 'flag off' || change === 'same reader') {
        expect(warning).not.toHaveBeenCalled();
        return;
      }
      expect
        .soft(warning)
        .toHaveBeenCalledExactlyOnceWith(
          'Remove the paused script from this pane before adding it for this reader.',
        );
      linked.removePanelScript('a', key);
      add();
      await split.load('a');
      run();
      expect(script()).toMatchObject({ item: next, reader: reader(), values: {} });
      expect(requests).toHaveLength(1);
      requests[0].next(result('new reader'));
      expect(script().result?.title).toBe('new reader');
    },
  );

  it.each(['symbol', 'interval', 'remove and add', 'retry'])(
    'releases the old %s request even if the same pane and key come straight back',
    async (kind) => {
      const { linked, split, requests, add, run, script, panel, layers } = runs();
      run();
      if (kind === 'symbol') {
        split.setSymbol('a', 'USDJPY');
        split.setSymbol('a', 'GBPUSD');
      } else if (kind === 'interval') {
        split.setResolution('a', '120');
        split.setResolution('a', '60');
      } else if (kind === 'remove and add') {
        linked.removePanelScript('a', key);
        add();
      } else await split.load('a');
      await Promise.resolve();
      expect.soft(requests[0].observed).toBe(false);
      run();
      expect.soft(requests).toHaveLength(2);
      requests[0].next(result('discarded'));
      expect(script().result).toBeNull();
      expect(layers()).toEqual([]);
      requests[1].next(result('current'));
      expect(layers()[0].result.title).toBe('current');
      expect(script().ranTo).toBe(panel().bars.at(-1)?.time);
    },
  );

  it('ignores the late error from a replaced script before the new run starts', () => {
    const { split, script, run, panel, requests } = runs();
    run();
    split.panels.set([{ ...panel(), scripts: [{ ...script(), values: { length: 5 } }] }]);
    requests[0].error(new Error('old inputs'));
    expect(script()).toMatchObject({ error: null, result: null, ranTo: null });
    run();
    expect(requests).toHaveLength(2);
  });

  it('cancels the previous source and clears its result on a saved script change', () => {
    const { linked, run, requests, script, layers, runOnChart, split, panel } = runs();
    run();
    requests[0].next(result('first'));
    requests[0].complete();
    split.panels.set([{ ...panel(), bars: hours(2, 4) }]);
    run();
    linked.rerunChangedScript(key, (item) => ({ ...item, pineSource: 'second' }));
    expect.soft(requests[1].observed).toBe(false);
    expect.soft(layers()).toEqual([]);
    expect(runOnChart).toHaveBeenCalledTimes(3);
    expect(runOnChart).toHaveBeenLastCalledWith(
      expect.objectContaining({ pineSource: 'second' }),
      'GBPUSD',
      '60',
      {},
      1500,
      { chartType: 'standard' },
    );
    requests[1].next(result('old'));
    requests[2].next(result('new'));
    expect(script().result?.title).toBe('new');
  });

  it('releases a closed pane and never caches the result under its reused id', () => {
    const { split, linked, requests, run, panel, layers } = runs();
    run();
    const held = panel();
    split.setLayout('1');
    expect(requests[0].observed).toBe(false);
    expect(linked.panelLayerMap().size).toBe(0);
    split.panels.set([held]);
    requests[0].next(result('old'));
    expect(layers()).toEqual([]);
  });

  it('cancels both sides of Focus, preserves the completed layer and never starts a run on Return', () => {
    const { split, script, panel, run, requests, layers } = runs();
    run();
    const held = result('held');
    requests[0].next(held);
    requests[0].complete();
    split.panels.set([{ ...panel(), bars: hours(2, 4) }]);
    run();
    const restore = split.holdForFocus();
    expect.soft(requests[1].observed).toBe(false);
    split.panels.set([{ ...panel(), scripts: [{ ...script(), result: null, ranTo: null }] }]);
    run();
    restore();
    expect(requests).toHaveLength(3);
    expect(requests[2].observed).toBe(false);
    requests[1].next(result('late'));
    requests[2].next(result('also late'));
    expect(layers()[0].result).toBe(held);
    run();
    expect(requests).toHaveLength(4);
  });

  it.each(['main', 'panel', 'compare', 'other symbol', 'held in Focus', 'network'])(
    'isolates linked Pine calculations on a candle refusal from %s',
    async (source) => {
      const { split, shared, requests, run, mainRuns, main, panel, layers, linked } = runs();
      const other = source === 'other symbol' || source === 'held in Focus';
      const symbol = panel().symbol;
      const primary = other ? 'EURUSD' : symbol;
      const comparison = vi.fn();
      const discardFocus = vi.fn();
      const suspendForAccess = vi.fn();
      const page = Object.create(
        ChartAnalysisPageComponent.prototype,
      ) as ChartAnalysisPageComponent;
      Object.assign(page, {
        readability: true,
        split,
        compareState: { deny: comparison },
        symbol: () => primary,
        selectedCandleReader: 'person@org',
        focusSession: {
          current: () => (source === 'held in Focus' ? { returnTo: { symbol } } : null),
        },
        session: { cancelRecovery: vi.fn(), discardFocus },
        feed: { selectReader: vi.fn() },
        exportReader: signal('person@org'),
        error: signal(null),
        candleAccessVersion: 0,
        candleRefusal: signal(null),
        loading: () => false,
        engine: { suspendForAccess },
        ...main,
        replacedNotice: signal(null),
      });
      split['deps'].refused = (s) => page['secondaryRefusal'](s, 'panel');
      split.panels.set([panel(), { ...panel(), id: 'b', symbol: 'USDJPY' }]);
      run();
      linked.runPanelScript('b', key);
      mainRuns.set([{ ...shared(), symbol: primary }]);
      const refusal = { status: 403 };
      if (source === 'main') expect(page['recoveryFailed'](refusal)).toBe(true);
      else if (source === 'compare') page['secondaryRefusal'](symbol, 'compare');
      else {
        vi.mocked(split['deps'].feed.getBars).mockRejectedValueOnce(
          source === 'network' ? { status: 500 } : refusal,
        );
        await split.loadOlder('a');
      }
      const refused = source !== 'network';
      expect.soft(requests[0].observed).toBe(!refused);
      expect.soft(panel().bars.length).toBe(refused ? 0 : 3);
      expect.soft(mainRuns()).toHaveLength(other || !refused ? 1 : 0);
      expect.soft(suspendForAccess).toHaveBeenCalledTimes(other || !refused ? 0 : 1);
      expect.soft(comparison).toHaveBeenCalledTimes(refused && source !== 'compare' ? 1 : 0);
      expect.soft(discardFocus).toHaveBeenCalledTimes(source === 'held in Focus' ? 1 : 0);
      run();
      requests[0].next(result('late'));
      if (refused) expect.soft(layers()).toEqual([]);
      else expect(layers()[0].result.title).toBe('main');
      expect(requests).toHaveLength(2);
      expect(requests[1].observed).toBe(true);
      requests[1].next(result('other panel'));
      expect(linked.panelLayerMap().get('b')?.[0].result.title).toBe('other panel');
    },
  );

  it.each(['person', 'organisation', 'permission', 'saved source', 'returned', 'flag off'])(
    'keeps a linked script with its reader through a manual candle retry (%s)',
    async (stage) => {
      const { reader, run, requests, script, panel, linked, mainRuns, shared, split, layers, add } =
        runs(stage !== 'flag off');
      const old = script();
      old.item = { ...old.item, name: 'Private', pineSource: 'plot(low)' };
      old.values = { len: 27 };
      run();
      reader.set(
        stage === 'permission' ? null : stage === 'organisation' ? 'person@other' : 'other@org',
      );
      // A late error can beat the scope effect just like a result.
      requests[0].error(new Error('old diagnostics'));
      if (stage !== 'flag off') {
        expect(script().error).toBeNull();
        expect(layers()).toEqual([]);
      }
      split.syncScope();
      if (stage === 'permission') reader.set('other@org');
      if (stage === 'returned') reader.set('person@org');
      await split.load('a');
      expect(panel().bars).toHaveLength(6);
      const valid = stage === 'returned' || stage === 'flag off';
      if (stage === 'saved source')
        linked.rerunChangedScript(key, (s) => ({ ...s, pineSource: 'plot(high)' }));
      run();
      expect.soft(requests).toHaveLength(valid ? 2 : 1);
      if (valid) {
        requests[1].next(result('accepted'));
        expect(layers()[0].result.title).toBe('accepted');
        return;
      }
      mainRuns.set([shared()]);
      expect.soft(layers()).toEqual([]);
      expect.soft(script().item.pineSource).toBe('plot(low)');
      const page = Object.assign(Object.create(ChartAnalysisPageComponent.prototype), {
        readability: true,
        split,
        readerIdentity: reader,
        comparePanels: split.panels,
        replayLimited: () => false,
      });
      const row = page.projectPanels()[0].scripts[0];
      expect.soft(row.item.name).toBe('Script paused');
      expect.soft(row.error).toContain('reader changed');
      expect(script().item.name).toBe('Private');
      mainRuns.set([]);
      linked.removePanelScript('a', key);
      add();
      run();
      expect(requests.at(-1)!.observed).toBe(true);
      requests.at(-1)!.next(result('new reader'));
      expect(layers()[0].result.title).toBe('new reader');
    },
  );

  it('never accepts a reply from another reader even before its cancellation effect runs', () => {
    const { reader, run, requests, script, split, layers } = runs();
    run();
    reader.set('another@org');
    requests[0].next(result('old'));
    expect(script().result).toBeNull();
    expect(layers()).toEqual([]);
    split.syncScope();
    expect(requests[0].observed).toBe(false);
    run();
    expect(requests).toHaveLength(1);
  });

  it('cancels on a refusal and hides even a shared result during denial, loading and retry', async () => {
    const { split, mainRuns, shared, requests, run, layers, reader } = runs();
    run();
    const main = shared();
    mainRuns.set([main]);
    expect(layers()[0].result).toBe(main.result);
    reader.set(null);
    expect.soft(layers()).toEqual([]);
    split.syncScope();
    expect.soft(requests[0].observed).toBe(false);
    reader.set('person@org');
    split.syncScope();
    expect.soft(layers()).toEqual([]);
    const retry = split.load('a');
    expect.soft(layers()).toEqual([]);
    await retry;
    expect(layers()[0].result).toBe(main.result);
    split.deny('GBPUSD');
    expect(layers()).toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it.each(['source', 'kind', 'strategy', 'settings', 'reader', 'unattributed'])(
    'refuses a same-key main result from another %s',
    (change) => {
      const { shared, mainRuns, layers, run, requests } = runs();
      run();
      const own = result('own');
      requests[0].next(own);
      requests[0].complete();
      const main = shared();
      if (change === 'source') main.item = { ...main.item, pineSource: 'previous' };
      if (change === 'kind') main.item = { ...main.item, kind: 'strategy' };
      if (change === 'strategy') main.item = { ...main.item, strategyId: 42 };
      if (change === 'settings') main.landedInputs = { length: 9 };
      if (change === 'reader') main.reader = 'someoneElse';
      if (change === 'unattributed') delete main.reader;
      mainRuns.set([main]);
      expect(layers()[0].result).toBe(own);
      mainRuns.set([shared()]);
      expect(layers()[0].result.title).toBe('main');
    },
  );
  it('uses the actual inputs of the completed main run during an edit, preserving legacy sharing', () => {
    const { shared, mainRuns, layers } = runs();
    const main = { ...shared(), values: { length: 9 }, landedInputs: {} };
    mainRuns.set([main]);
    expect(layers()[0]?.result).toBe(main.result);
    const off = runs(false);
    const legacy = off.shared();
    off.mainRuns.set([{ ...legacy, item: { ...legacy.item, pineSource: 'other' } }]);
    expect(off.layers()[0]?.result).toBe(legacy.result);
  });

  it('coalesces one run through a tick, a history prepend and a display change', () => {
    const { split, linked, requests, panel, run, layers } = runs();
    run();
    split.applyTick({ symbol: 'GBPUSD', bid: 1.31, timeUtc: NOW });
    split.panels.set([{ ...panel(), bars: [...hours(3, 1), ...panel().bars] }]);
    linked.setPanelLink('a', 2);
    run();
    expect(requests).toHaveLength(1);
    expect(requests[0].observed).toBe(true);
    const original = result('tick');
    requests[0].next(original);
    const first = layers();
    expect(first[0].result).toBe(original);
    split.setView('a', 'showVolume', true);
    expect(layers()).toBe(first);
  });

  it('retains the existing subscriber, request and landing behaviour with readability off', () => {
    const { linked, run, add, runOnChart, requests, script } = runs(false);
    run();
    linked.removePanelScript('a', key);
    add();
    run();
    expect(requests[0].observed).toBe(true);
    expect(runOnChart).toHaveBeenCalledExactlyOnceWith(script().item, 'GBPUSD', '60', {}, 1500, {
      chartType: 'standard',
    });
    requests[0].next(result('legacy'));
    expect(script().result?.title).toBe('legacy');
  });
});

describe('chart page — linked charts (CC-I5)', () => {
  const panel = (id: string, link: number, symbol = 'GBPUSD') =>
    ({
      id,
      symbol,
      resolution: '60',
      bars: hours(2, 3),
      indicators: [],
      link,
      scripts: [],
    }) as ComparePanel;
  function linkedSetup(sync: Partial<Required<ChartSync>>) {
    const s = setup(sync);
    s.mainLink.set(1);
    s.split.panels.set([panel('a', 1), panel('b', 2, 'USDJPY')]);
    return s;
  }

  it('the crosshair and the time range move on the charts of the same group only', () => {
    const { linked, hosts, main } = linkedSetup({});
    linked.onChartCrosshair('main', 1234);
    expect(hosts[0].syncCrosshair).toHaveBeenCalledWith(1234);
    expect(hosts[1].syncCrosshair).not.toHaveBeenCalled();
    linked.onChartRange('a', { fromMs: 1, toMs: 2 });
    expect(main.syncRange).toHaveBeenCalledWith(1, 2);
    expect(hosts[1].syncRange).not.toHaveBeenCalled();
  });

  it('with crosshair sync off nothing follows', () => {
    const { linked, hosts } = linkedSetup({ crosshair: false });
    linked.onChartCrosshair('main', 1234);
    expect(hosts[0].syncCrosshair).not.toHaveBeenCalled();
  });

  it('symbol and interval sync carry a switch across the group, once', () => {
    const { split, selectSymbol, selectResolution } = linkedSetup({ symbol: true, interval: true });
    split.setSymbol('a', 'audusd');
    expect(selectSymbol).toHaveBeenCalledWith('AUDUSD', false);
    expect(split.panels()[1].symbol).toBe('USDJPY'); // another group
    split.setResolution('a', '240');
    expect(selectResolution).toHaveBeenCalledWith('240', false);
  });

  it('a chart without a link follows nothing', () => {
    const { linked, main } = linkedSetup({ symbol: true });
    linked.setPanelLink('a', 0);
    linked.onChartCrosshair('a', 5);
    expect(main.syncCrosshair).not.toHaveBeenCalled();
  });

  it('the layout menu sets the main chart’s group and each sync switch', () => {
    const { linked, mainLink, chartSync } = setup();
    linked.setMainLink(2);
    expect(mainLink()).toBe(2);
    linked.setSync('symbol', true);
    expect(chartSync().symbol).toBe(true);
    expect(linked.syncKeys.map((k) => k.key)).toEqual(['symbol', 'interval', 'crosshair', 'time']);
  });
});

describe('chart page — C14 linked-chart refinements', () => {
  const panel = (id: string, link: number, symbol = 'EURUSD') =>
    ({
      id,
      symbol,
      resolution: '60',
      bars: hours(2, 3), // 11:00, 12:00, 13:00 on 2026-10-07
      indicators: [],
      link,
      scripts: [],
    }) as ComparePanel;
  const at = (hhmm: string) => Date.parse(`2026-10-07T${hhmm}:00Z`);

  function c14(
    extra: Partial<ChartLinkedChartsDeps> = {},
    sync: Partial<Required<ChartSync>> = {},
  ) {
    const s = setup(sync, extra);
    s.mainLink.set(1);
    s.split.panels.set([panel('a', 1), panel('b', 2, 'USDJPY')]);
    return s;
  }

  it('the active pane is the main chart until one is selected, and falls back when its chart closes', () => {
    const { linked, split } = c14();
    expect(linked.activePane()).toBe('main');
    expect(linked.activePaneChosen()).toBe(false);
    linked.activate('a');
    expect(linked.activePane()).toBe('a');
    expect(linked.activePaneChosen()).toBe(true);
    linked.activate('nope');
    expect(linked.activePane()).toBe('a');
    split.panels.set([panel('b', 2)]);
    expect(linked.activePane()).toBe('main');
    expect(linked.activePaneChosen()).toBe(false);
  });

  it('steps the active pane through the charts', () => {
    const { linked } = c14();
    linked.stepActive(1);
    expect(linked.activePane()).toBe('a');
    linked.stepActive(-1);
    linked.stepActive(-1);
    expect(linked.activePane()).toBe('b');
  });

  it('the chrome names each pane’s group, members and what it shares', () => {
    const { linked } = c14({ drawingSync: () => true });
    linked.activate('a');
    expect(linked.chromeOf('main')).toMatchObject({
      label: 'Chart 1',
      active: false,
      linkLabel: 'Link 1',
      linkedWith: ['Chart 2'],
      shares: 'crosshair, time range, drawings',
    });
    expect(linked.chromeOf('a')?.active).toBe(true);
    expect(linked.chromeOf('b')?.shares).toBe('nothing yet: no other chart is in this group');
    expect(linked.chromeOf('gone')).toBeNull();
  });

  it('a linked chart without a bar at the crosshair gets the gap in words; a bar there clears it', () => {
    const { linked, hosts } = c14();
    linked.onChartCrosshair('main', at('15:00'));
    expect(hosts[0].syncCrosshair).toHaveBeenCalledWith(at('15:00'));
    expect(linked.crosshairGaps().get('a')).toBe(
      'EURUSD: no bar at 2026-10-07 15:00 UTC. Its latest bar opened at 2026-10-07 13:00 UTC.',
    );
    expect(linked.crosshairGaps().has('b')).toBe(false); // another group
    const before = linked.crosshairGaps();
    linked.onChartCrosshair('main', at('15:00'));
    expect(linked.crosshairGaps()).toBe(before); // same words: no new map
    linked.onChartCrosshair('main', at('12:30'));
    expect(linked.crosshairGaps().size).toBe(0);
    linked.onChartCrosshair('main', at('15:00'));
    linked.onChartCrosshair('main', null);
    expect(linked.crosshairGaps().size).toBe(0);
  });

  it('the main chart’s gap is known only when its bars are given, in the chart’s time format', () => {
    const none = c14();
    none.linked.onChartCrosshair('a', at('15:00'));
    expect(none.linked.crosshairGaps().has('main')).toBe(false);
    const withBars = c14({ mainBars: () => hours(2, 3), formatTime: () => 'then' });
    withBars.linked.onChartCrosshair('a', at('15:00'));
    expect(withBars.linked.crosshairGaps().get('main')).toBe(
      'EURUSD: no bar at then. Its latest bar opened at then.',
    );
  });

  it('rechecks both followers at the last pointer instant as bars arrive, disappear or change', () => {
    const mainBars = signal(hours(2, 3));
    const { linked, split } = c14({ mainBars });
    const time = at('10:15');
    linked.onChartCrosshair('main', time);
    expect(linked.crosshairGaps().get('a')).toContain('history starts');
    split.panels.update((rows) => rows.map((row) => ({ ...row, bars: hours(3, 4) })));
    expect(linked.crosshairGaps().size).toBe(0);
    split.panels.update((rows) => rows.map((row) => ({ ...row, bars: [] })));
    expect(linked.crosshairGaps().get('a')).toContain('no bars loaded');
    linked.onChartCrosshair('main', null);
    linked.onChartCrosshair('a', at('14:00'));
    expect(linked.crosshairGaps().get('main')).toContain('latest bar opened');
    mainBars.set([...mainBars(), bar(at('14:00'))]);
    expect(linked.crosshairGaps().size).toBe(0);
    mainBars.set([...hours(2, 3), bar(at('15:00'))]);
    expect(linked.crosshairGaps().get('main')).toContain('market closed or no data');
    linked.onChartCrosshair('a', null);
    mainBars.set([]);
    expect(linked.crosshairGaps().size).toBe(0);
  });

  it('matches the plotted Renko bricks, including an empty plot, in both directions', () => {
    const raw = [bar(at('11:00'), 100), bar(at('12:00'), 100), bar(at('13:00'), 102)];
    const bricks = toRenko(raw, 1);
    expect(bricks.map((b) => b.time)).toEqual([at('13:00'), at('13:00') + 1000]);
    const linkedBars = signal(bricks);
    const host = { ...fakeHost(), linkedBars };
    const { linked } = c14({
      mainBars: () => raw,
      host: () => host,
      panelHosts: () => [host],
    });
    for (const [source, target] of [
      ['main', 'a'],
      ['a', 'main'],
    ]) {
      linkedBars.set(bricks);
      linked.onChartCrosshair(source, at('12:00'));
      expect(linked.crosshairGaps().get(target)).toContain(
        'loaded history starts at 2026-10-07 13:00',
      );
      linked.onChartRange(source, { fromMs: at('11:00'), toMs: at('12:00') });
      expect(linked.rangeGaps().get(target)).toContain('has no bars');
      linked.onChartCrosshair(source, at('13:00') + 1000);
      expect(linked.crosshairGaps().size).toBe(0);
      linkedBars.set([]);
      expect(linked.crosshairGaps().get(target)).toContain('No bars plotted');
      expect(linked.rangeGaps().get(target)).toContain('No bars plotted');
      linkedBars.set(raw);
      expect(linked.crosshairGaps().size + linked.rangeGaps().size).toBe(0);
      linked.resetFeedback();
    }
  });

  it('with crosshair sync off there are no gaps', () => {
    const { linked, chartSync } = c14();
    linked.onChartCrosshair('main', at('15:00'));
    chartSync.update((s) => ({ ...s, crosshair: false }));
    linked.onChartCrosshair('main', at('15:00'));
    expect(linked.crosshairGaps().size).toBe(0);
  });

  it('reports only the linked target’s missing span and rechecks its replay slice as bars change', () => {
    const visible = signal([panel('a', 1)]);
    const { linked, hosts } = c14({
      mainBars: () => hours(2, 3),
      visiblePanels: visible,
      formatTime: () => 'chart time',
    });
    linked.onChartRange('main', { fromMs: at('10:00'), toMs: at('12:00') });
    expect([...linked.rangeGaps()]).toEqual([
      ['a', 'EURUSD covers part of this span: its loaded history starts at chart time.'],
    ]);
    linked.onChartRange('main', { fromMs: at('12:00'), toMs: at('13:00') });
    expect(linked.rangeGaps().size).toBe(0);
    visible.set([{ ...panel('a', 1), bars: [] }]);
    expect(linked.rangeGaps().get('a')).toContain('no bars loaded');
    expect(hosts[1].syncRange).not.toHaveBeenCalled();
    linked.onChartRange('a', { fromMs: at('15:00'), toMs: at('16:00') });
    expect([...linked.rangeGaps().keys()]).toEqual(['main']);
    linked.setSync('time', false);
    expect(linked.rangeGaps().size).toBe(0);
  });

  it('preserves the other group’s coverage and clears just the disabled channel', () => {
    const { linked, split } = c14({ mainBars: () => hours(2, 3) });
    split.panels.set([panel('a', 1), panel('b', 2), panel('c', 2)]);
    linked.onChartRange('main', { fromMs: at('10:00'), toMs: at('12:00') });
    linked.onChartRange('b', { fromMs: at('15:00'), toMs: at('16:00') });
    expect([...linked.rangeGaps().keys()]).toEqual(['a', 'c']);
    linked.onChartCrosshair('main', at('15:00'));
    linked.setSync('crosshair', false);
    expect(linked.crosshairGaps().size).toBe(0);
    expect(linked.rangeGaps().size).toBe(2);
    linked.setSync('time', false);
    linked.setSync('time', true);
    expect(linked.rangeGaps().size).toBe(0);
  });

  it('rejects a retired host and a reused host still on the old symbol without moving the main chart', () => {
    const { linked, hosts, main } = c14({ readScope: () => 'reader', mainBars: () => hours(2, 3) });
    const old = hosts[0];
    const range = { fromMs: at('11:00'), toMs: at('12:00') };
    const dataKey = signal('GBPUSD|60');
    const replacement = Object.assign(fakeHost(), { dataKey });
    hosts[0] = replacement;
    linked.onChartRange('a', range, old);
    linked.onChartRange('a', range, replacement);
    expect(main.syncRange).not.toHaveBeenCalled();
    dataKey.set('EURUSD|60');
    linked.onChartRange('a', range, replacement);
    expect(main.syncRange).toHaveBeenCalledExactlyOnceWith(range.fromMs, range.toMs);
  });
  it('cancels the queued frame on retry and rejects ranges from loading, denied and obsolete readers', async () => {
    const access = signal('reader');
    const { linked, hosts, main, split } = c14({ readScope: access, mainBars: () => hours(2, 3) });
    const host = Object.assign(hosts[0], { holdDisplayRange: vi.fn() });
    const range = { fromMs: at('11:00'), toMs: at('12:00') };
    linked.onChartRange('a', range, host);
    const pending = split.load('a');
    expect(host.holdDisplayRange).toHaveBeenCalledOnce();
    expect(main.clearLinkedRange).toHaveBeenCalledOnce();
    linked.onChartRange('a', range, host);
    await pending;
    access.set('other');
    linked.onChartRange('a', range, host);
    access.set('reader');
    split.deny('EURUSD');
    linked.onChartRange('a', range, host);
    expect(main.syncRange).toHaveBeenCalledOnce();
  });
  it('preserves id-only range forwarding on the unguarded path', () => {
    const { linked, main } = c14();
    linked.onChartRange('a', { fromMs: 10, toMs: 20 }, fakeHost());
    expect(main.syncRange).toHaveBeenCalledExactlyOnceWith(10, 20);
  });

  it('releases a pending range only on the follower when time sync is disabled', () => {
    const { linked, main, hosts } = c14({ mainBars: () => hours(2, 3) });
    linked.onChartRange('a', { fromMs: at('10:00'), toMs: at('12:00') });
    linked.setSync('crosshair', false);
    expect(main.clearLinkedRange).not.toHaveBeenCalled();
    linked.setSync('time', false);
    expect(main.clearLinkedRange).toHaveBeenCalledOnce();
    expect(hosts[0].clearLinkedRange).not.toHaveBeenCalled();
    expect(hosts[1].clearLinkedRange).not.toHaveBeenCalled();
    linked.resetFeedback();
    expect(main.clearLinkedRange).toHaveBeenCalledOnce();
  });

  it('removes the follower crosshair and stale range when the pane context changes', () => {
    const { linked, hosts } = c14({ mainBars: () => hours(2, 3) });
    linked.onChartCrosshair('main', at('15:00'));
    linked.onChartRange('main', { fromMs: at('10:00'), toMs: at('12:00') });
    linked.resetFeedback();
    expect(hosts[0].syncCrosshair).toHaveBeenLastCalledWith(null);
    expect(hosts[0].clearLinkedRange).toHaveBeenCalledOnce();
    expect(hosts[1].clearLinkedRange).not.toHaveBeenCalled();
    expect(hosts[1].syncCrosshair).not.toHaveBeenCalled();
    expect(linked.crosshairGaps().size + linked.rangeGaps().size).toBe(0);
  });

  it('keeps independent price scales: time sync passes only times, and no sync switch names a scale', () => {
    const { linked, hosts } = c14();
    linked.onChartRange('main', { fromMs: 1, toMs: 2 });
    expect(hosts[0].syncRange).toHaveBeenCalledWith(1, 2);
    expect(linked.syncKeys.some((k) => /scale|price/i.test(`${k.key} ${k.label}`))).toBe(false);
    expect(linked.chromeOf('a')?.description).toContain('Own price scale.');
  });

  it('a panel shows copies only with drawing sync on, in the main chart’s group, on its instrument', () => {
    const on = signal(false);
    const { linked, split, mainLink } = c14({ drawingSync: () => on() });
    split.panels.set([panel('a', 1), panel('b', 2), { ...panel('c', 1), symbol: 'GBPUSD' }]);
    const copies = () => ['main', 'a', 'b', 'c'].filter((id) => linked.showsCopies(id));
    expect(copies()).toEqual([]);
    on.set(true);
    expect(copies()).toEqual(['a']);
    split.panels.set([panel('a', 0)]);
    mainLink.set(0);
    expect(copies()).toEqual([]);
  });

  it('a linked panel shows the main chart’s compatible drawings only with drawing sync on', () => {
    const d: Drawing = {
      id: 'd1',
      kind: 'horizontal-line',
      symbol: 'EURUSD',
      resolution: '240',
      points: [{ time: at('11:00'), price: 1.1 }],
      style: { ...DEFAULT_STYLE },
      locked: false,
      createdAt: 0,
    };
    let sync = false;
    const { linked } = c14({ drawingSync: () => sync });
    expect(linked.linkedDrawingsFor('a', [d])).toMatchObject({
      shown: [],
      summary: 'Drawing sync is off for this link group.',
    });
    sync = true;
    expect(linked.linkedDrawingsFor('a', [d]).shown).toEqual([d]);
    expect(linked.linkedDrawingsFor('b', [d])).toEqual({ shown: [], skipped: [], summary: null });
    expect(linked.linkedDrawingsFor('gone', [d]).shown).toEqual([]);
  });
});
