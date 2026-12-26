import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { of } from 'rxjs';

import type { Bar } from '../../datafeed/candle-feed.service';
import { SplitPanelsController, type ComparePanel } from '../../compare/split-panels.controller';
import { noDataMessage } from '../../datafeed/data-availability';
import type { ChartSync, ResolvedChartSync } from '../../workspace/workspace-state';
import { ChartLinkedCharts, type ChartLinkedChartsDeps } from './chart-linked-charts';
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
    scriptRuns: () => [],
    chartScripts: { runOnChart } as never,
    destroyRef: { destroyed: false, onDestroy: () => () => undefined } as never,
    ...extra,
  });
  return {
    linked,
    split,
    mainLink,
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
