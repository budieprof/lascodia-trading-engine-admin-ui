import { describe, expect, it, vi } from 'vitest';
import { computed, signal } from '@angular/core';
import { of } from 'rxjs';

import type { Bar } from '../../datafeed/candle-feed.service';
import { ChartAnalysisPageComponent, type ComparePanel } from './chart-analysis-page.component';
import { SplitPanelsController } from '../../compare/split-panels.controller';
import { noDataMessage } from '../../datafeed/data-availability';

// The split view (CC-12) run against just the state it touches, as the page's other specs do:
// panels restored from a layout, moved by live prices, and paged back on scroll.

type Page = ChartAnalysisPageComponent & Record<string, any>;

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

function setup(getBars = vi.fn(() => Promise.resolve({ bars: hours(5, 6), noData: false }))) {
  const p = Object.create(ChartAnalysisPageComponent.prototype) as Page;
  const comparePanels = signal<ComparePanel[]>([]);
  const symbols = signal([{ symbol: 'EURUSD' }, { symbol: 'GBPUSD' }, { symbol: 'USDJPY' }]);
  const feed = {
    getBars,
    sessionOf: () => null,
    gridOf: () => ({ kind: 'epoch' as const }),
    learnSession: () => Promise.resolve(null),
  };
  Object.assign(p, {
    symbol: signal('EURUSD'),
    resolution: signal('60'),
    symbols,
    splitLayout: signal('1'),
    comparePanels,
    splitLayouts: [
      { id: '1', label: '', panels: 0 },
      { id: '2h', label: '', panels: 1 },
      { id: '4', label: '', panels: 3 },
    ],
    feed,
    instruments: { all: () => [], lookupState: () => 'missing', get: () => null },
    resolutionLabel: (r: string) => r,
    serverClock: { now: () => NOW },
    panelHosts: () => [],
    calendars: new Map(),
    chartScripts: {
      savedScripts: () => [],
      runOnChart: vi.fn(() => of({ title: 'run', error: null })),
    },
    destroyRef: { destroyed: false, onDestroy: () => () => undefined },
  });
  // US02: the split view lives in its controller; the page's split members are its signals.
  const split = new SplitPanelsController({
    feed,
    isSessionResolution: () => false,
    noDataMessage: (symbol: string, r: string) => noDataMessage(symbol, r, null),
    candidates: (taken) =>
      symbols()
        .map((x) => x.symbol)
        .filter((s) => !taken.includes(s)),
    mainSymbol: () => p.symbol(),
    mainResolution: () => p.resolution(),
    hostAt: (i: number) => p['panelHosts']()[i],
    now: () => NOW,
    calendarOf: () => null,
    calendarCodeOf: () => null,
    loadCalendar: () => Promise.resolve(null),
    // A panel's switch reaches its link group through the page's ChartLinkedCharts (chart-linked-charts.spec).
    linkSymbol: () => undefined,
    linkInterval: () => undefined,
  });
  split.panels.set(comparePanels());
  Object.assign(p, {
    split,
    comparePanels: split.panels,
    splitLayout: split.layout,
    panelLegends: split.legends,
  });
  // As the page derives the layout's other charts (v2 `charts`, CC-I5).
  Object.defineProperty(p, 'panelStates', {
    value: computed(() =>
      split.panels().map((x) => ({
        symbol: x.symbol,
        resolution: x.resolution,
        ...(x.indicators.length ? { indicators: x.indicators } : {}),
        ...(x.link ? { link: x.link } : {}),
      })),
    ),
  });
  return { p, getBars };
}

describe('chart page — split panels (CC-12)', () => {
  it('does not reuse an early close for another venue with the same trading hours', () => {
    const { p } = setup();
    const early = {
      session: '0930-1600:23456',
      timeZone: 'Etc/UTC',
      closures: [{ fromMs: NOW, toMs: NOW + 3 * H, kind: 'EarlyClose' }],
    };
    const regular = { session: early.session, timeZone: early.timeZone };
    Object.assign(p, {
      readability: true,
      feed: { sessionOf: (s: string) => (s === 'ABC' ? early : regular) },
    });
    const a = p['calendarOf']('ABC')!;
    const b = p['calendarOf']('DEF')!;
    expect(a.periodAt(NOW)).toBeNull();
    expect(b.periodAt(NOW)).not.toBeNull();
    expect(p['calendarOf']('ABC')).toBe(a);
  });
  it('shows a venue hour in replay only at its own early close, independent of later prices', () => {
    const { p } = setup();
    const cut = { basis: 'bar', until: NOW - 1 };
    const gridOf = (s: string) =>
      s === 'ABC'
        ? {
            kind: 'session',
            calendar: { periodAt: () => ({ open: NOW - H, anchor: NOW - H, close: NOW }) },
          }
        : { kind: 'epoch' };
    Object.assign(p, { readability: true, feed: { gridOf }, informationCut: () => cut });
    const hour = bar(NOW - H / 2);
    const visible = (symbol: string, future: number) =>
      p['closedBars']([hour, bar(NOW + H, future)], '60', symbol);
    expect(visible('ABC', 4)).toEqual([]);
    cut.until = NOW;
    expect(visible('ABC', 4)).toEqual([hour]);
    expect(visible('ABC', 99)).toEqual([hour]);
    expect(visible('DEF', 4)).toEqual([]);
  });
  it('restores the layout’s arrangement and each chart’s series, studies and link, and loads them', async () => {
    const { p, getBars } = setup();
    const rsi = { uid: 'r', defId: 'rsi', params: { length: 14 }, visible: true };
    p['restoreSplit']({ layout: '2h' }, [
      { symbol: 'usdjpy', resolution: '240', indicators: [rsi], link: 2 },
    ]);
    expect(p.splitLayout()).toBe('2h');
    expect(p.comparePanels().map((x: ComparePanel) => [x.symbol, x.resolution])).toEqual([
      ['USDJPY', '240'],
    ]);
    await Promise.resolve();
    expect(getBars).toHaveBeenCalledWith('USDJPY', '240', 0, expect.any(Number), 1500);
    expect(p['panelStates']()).toEqual([
      { symbol: 'USDJPY', resolution: '240', indicators: [rsi], link: 2 },
    ]);
  });

  it.each([true, false])(
    'tracks the reader of a restored linked script only with readability %s',
    async (enabled) => {
      const { p } = setup();
      const reader = signal('first');
      Object.assign(p, {
        readability: enabled,
        readerIdentity: reader,
        replayLimited: () => false,
      });
      const scripts = [
        {
          key: 'mine:7',
          source: 'mine' as const,
          name: 'Private',
          kind: 'indicator' as const,
          pineSource: 'plot(low)',
          values: { len: 27 },
        },
      ];
      p['restoreSplit']({ layout: '2h' }, [{ symbol: 'GBPUSD', resolution: '60', scripts }]);
      await Promise.resolve();
      const rows = () => p['projectPanels']()[0].scripts;
      expect(rows()[0].item.name).toBe('Private');
      reader.set('another');
      const row = rows()[0];
      expect.soft(row.item.name).toBe(enabled ? 'Script paused' : 'Private');
      if (enabled) {
        expect.soft(row.item.pineSource).toBeUndefined();
        expect.soft(row.values).toEqual({});
        expect.soft(row.result).toBeNull();
      } else expect(row).not.toHaveProperty('reader');
      reader.set('first');
      expect(rows()[0].item.pineSource).toBe('plot(low)');
      expect(rows()[0].values).toEqual({ len: 27 });
      expect(scripts[0]).not.toHaveProperty('reader');
    },
  );

  it('fills an arrangement the layout saved short with new panels on other symbols', () => {
    const { p } = setup();
    p['restoreSplit']({ layout: '4' }, [{ symbol: 'GBPUSD', resolution: '60' }]);
    const symbols = p.comparePanels().map((x: ComparePanel) => x.symbol);
    expect(symbols).toHaveLength(3);
    expect(symbols[0]).toBe('GBPUSD');
  });

  it('a live price moves the panels that show its symbol', () => {
    const { p } = setup();
    p.comparePanels.set([
      {
        id: 'a',
        symbol: 'GBPUSD',
        resolution: '60',
        bars: hours(2, 3),
        indicators: [],
        link: 0,
        scripts: [],
      },
      {
        id: 'b',
        symbol: 'USDJPY',
        resolution: '60',
        bars: hours(2, 3),
        indicators: [],
        link: 0,
        scripts: [],
      },
    ]);
    p['applyPanelTick']({ symbol: 'gbpusd', bid: 1.3 });
    const [a, b] = p.comparePanels();
    expect(a.bars.at(-1)).toMatchObject({ close: 1.3, high: 1.3 });
    expect(b.bars.at(-1)).toMatchObject({ close: 1.1 });
  });

  it('scroll-back prepends the panel’s older page; an empty page ends its history', async () => {
    const older = vi.fn(() => Promise.resolve({ bars: hours(10, 5), noData: false }));
    const { p } = setup(older);
    p.comparePanels.set([
      {
        id: 'a',
        symbol: 'GBPUSD',
        resolution: '60',
        bars: hours(4, 5),
        indicators: [],
        link: 0,
        scripts: [],
      },
    ]);
    await p.loadPanelOlder('a');
    expect(p.comparePanels()[0].bars).toHaveLength(10);

    older.mockImplementation(() => Promise.resolve({ bars: [], noData: true }));
    await p.loadPanelOlder('a');
    expect(p.comparePanels()[0].historyComplete).toBe(true);
  });
});

describe('chart page — split panel states (US03)', () => {
  const panel = (): ComparePanel => ({
    id: 'a',
    symbol: 'BTC-USD',
    resolution: '60',
    bars: [],
    indicators: [],
    link: 0,
    scripts: [],
  });

  it('a failed load says so (it used to leave an empty panel), and Retry asks again', async () => {
    const getBars = vi.fn(() => Promise.reject(new Error('engine unreachable')));
    const { p } = setup(getBars as never);
    p.comparePanels.set([panel()]);
    const loading = p['loadPanel']('a');
    expect(p.comparePanels()[0].load).toEqual({ kind: 'loading' });
    await loading;
    expect(p.comparePanels()[0].load).toEqual({
      kind: 'error',
      message: 'Could not load candles: engine unreachable',
    });

    getBars.mockImplementation((() =>
      Promise.resolve({ bars: hours(2, 3), noData: false })) as never);
    p.retryPanel('a');
    await vi.waitFor(() => expect(p.comparePanels()[0].load).toEqual({ kind: 'ready' }));
    expect(p.comparePanels()[0].bars).toHaveLength(3);
  });

  it('no bars says why, never a silently empty chart', async () => {
    const { p } = setup(vi.fn(() => Promise.resolve({ bars: [], noData: true })));
    p.comparePanels.set([panel()]);
    await p['loadPanel']('a');
    expect(p.comparePanels()[0].load).toMatchObject({
      kind: 'empty',
      message: expect.stringContaining('BTC-USD'),
    });
  });

  it('an answer for a series the panel has left is dropped', async () => {
    let resolve!: (v: { bars: Bar[]; noData: boolean }) => void;
    const { p } = setup(
      vi.fn(() => new Promise<{ bars: Bar[]; noData: boolean }>((r) => (resolve = r))),
    );
    p.comparePanels.set([panel()]);
    const loading = p['loadPanel']('a');
    p.comparePanels.update((l: ComparePanel[]) => l.map((x) => ({ ...x, symbol: 'ETH-USD' })));
    resolve({ bars: hours(2, 3), noData: false });
    await loading;
    expect(p.comparePanels()[0].bars).toEqual([]);
  });

  it("keeps a panel's own style / scale / volume in the layout and restores it", () => {
    const { p } = setup();
    // A persisted layout can contain a scale that the current editor would never produce.
    const view = JSON.parse('{"style":"line","showVolume":true,"scaleMode":"bogus"}');
    p['restoreSplit']({ layout: '2h' }, [{ symbol: 'BTC-USD', resolution: '60', view }]);
    expect(p.comparePanels()[0].view).toEqual({ style: 'line', showVolume: true });
  });
});

// The other charts' studies / scripts and the linked charts (CC-I5) are ChartLinkedCharts' — chart-linked-charts.spec.
