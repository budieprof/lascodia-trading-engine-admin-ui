import { Injector, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { MarketDataService } from '@core/services/market-data.service';
import { ScriptingService } from '@core/services/scripting.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandleFeedService, type Bar, type SessionBar } from '../../datafeed/candle-feed.service';
import { EPOCH_GRID } from '../../datafeed/aggregate';
import { SecondaryRecovery } from '../../datafeed/secondary-recovery';
import { isSessionResolution } from '../../datafeed/resolution';
import { SplitPanelsController, type ComparePanel } from '../../compare/split-panels.controller';
import type { ScaleMode } from '../../chart/chart-host.component';
import { ChartAnalysisPageComponent } from './chart-analysis-page.component';
import { ChartCompareState } from './chart-compare-state';
import { ChartCatchUp, CATCH_UP_SETTLE_MS } from './chart-catch-up';

const M = 60_000,
  H = 60 * M,
  T = Date.UTC(2026, 8, 18, 9);
const bar = (time: number, price: number): Bar => ({
  time,
  open: price,
  high: price,
  low: price,
  close: price,
  volume: 3,
});
function period(time: number, price: number, forming = false): SessionBar {
  return { ...bar(time, price), closeTime: time + 2 * H, forming };
}
function panes(resolution = '60', readable = true) {
  const reader = signal<string | null>('org1/person');
  const replay = signal(false);
  const main = signal('EURUSD');
  const interval = signal(resolution);
  const readScope = readable ? reader : undefined;
  const original = isSessionResolution(resolution) ? [period(T, 10)] : [bar(T - H, 7), bar(T, 10)];
  const work: {
    symbol: string;
    since: number;
    signal: AbortSignal;
    resolve: (bars: Bar[] | null) => void;
    reject: (error: unknown) => void;
  }[] = [];
  function wait(symbol: string, since: number, signal: AbortSignal) {
    return new Promise<Bar[] | null>((resolve, reject) =>
      work.push({ symbol, since, signal, resolve, reject }),
    );
  }
  const feed = {
    minuteBarsSince: vi.fn(wait),
    sessionTail: vi.fn((symbol: string, _resolution: string, since: number, signal: AbortSignal) =>
      wait(symbol, since, signal),
    ),
    getBars: vi.fn(async () => ({ bars: original.map((b) => ({ ...b })) })),
    gridOf: () => EPOCH_GRID,
    learnSession: vi.fn(async () => null),
    invalidate: vi.fn(),
  };
  const p = Object.create(ChartAnalysisPageComponent.prototype) as ChartAnalysisPageComponent;
  const compare = new ChartCompareState({
    feed,
    readScope,
    selection: () => main() + '|' + interval(),
    resolution: interval,
    refused: (symbol) => split.deny(symbol),
    oldestBarTime: () => undefined,
    now: Date.now,
    calendarOf: () => null,
    scaleMode: () => signal<ScaleMode>('normal'),
    notify: vi.fn(),
  });
  const split = new SplitPanelsController({
    feed,
    readScope,
    isSessionResolution,
    refused: (symbol) => compare.deny(symbol),
    noDataMessage: () => 'No bars',
    candidates: () => [],
    mainSymbol: main,
    mainResolution: interval,
    now: Date.now,
    hostAt: () => undefined,
    calendarOf: () => null,
    calendarCodeOf: () => null,
    loadCalendar: async () => null,
    linkSymbol: vi.fn(),
    linkInterval: vi.fn(),
  });
  const panel = (id = 'p', symbol = 'GBPUSD'): ComparePanel => ({
    id,
    symbol,
    resolution,
    bars: original.map((b) => ({ ...b })),
    indicators: [],
    scripts: [],
    link: 1,
    load: { kind: 'ready' },
  });
  split.syncScope();
  split.panels.set([panel()]);
  Object.assign(p, {
    secondaryRecovery: readable ? new SecondaryRecovery() : null,
    readability: readable,
    secondaryScope: readScope,
    split,
    compareState: compare,
    feed,
    replayActive: replay,
    serverClock: { now: Date.now },
    destroyRef: { destroyed: false },
    session: { syncFormingBars: vi.fn(), cancelLiveRecovery: vi.fn() },
    warmSessions: { all: () => [] },
    tradeLayers: { loadPaper: vi.fn(), load: vi.fn() },
    anyTradeOverlay: () => false,
    showClosedTrades: () => false,
  });
  const catchUp = (
    reason: 'trading-reconnected' | 'visible' | 'scripting-reconnected' = 'trading-reconnected',
  ) => p['runCatchUp'](new Set([reason]), vi.fn());
  const detach = () => {
    const restoreSplit = split.holdForFocus(),
      restoreCompare = compare.holdForFocus();
    split.panels.set([]);
    return () => {
      restoreSplit();
      restoreCompare();
    };
  };
  const tick = (price: number, time = Date.now(), symbol = 'GBPUSD') => {
    const t = { symbol, bid: price, low: price - 1, high: price + 1, timeUtc: time };
    split.applyTick(t);
    compare.applyTick(t);
  };
  return {
    p,
    reader,
    main,
    interval,
    feed,
    compare,
    split,
    work,
    catchUp,
    detach,
    tick,
    replay,
    panel,
  };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T + 3 * H + 12 * M);
});
afterEach(() => vi.useRealTimers());
const minutes = () => [
  bar(T + H, 11),
  bar(T + 2 * H, 12),
  bar(T + 3 * H, 13),
  { ...bar(T + 3 * H + 10 * M, 14), spreadPoints: 6 },
];
const flush = () => vi.advanceTimersByTimeAsync(0);
function firstPages(resolution = '60', readable = true) {
  const fixture = panes(resolution, readable);
  const pages: { resolve: (data: { bars: Bar[] }) => void; reject: (error: unknown) => void }[] =
    [];
  fixture.feed.getBars.mockImplementation(
    () => new Promise((resolve, reject) => pages.push({ resolve, reject })),
  );
  const answer = (index: number, bars = fixture.panel().bars) => pages[index].resolve({ bars });
  return { ...fixture, pages, answer };
}

describe('C39 interrupted first secondary page', () => {
  it.each(['split', 'comparison'])(
    'recovers the %s after the first answer lands behind the push',
    async (kind) => {
      const { split, compare, p, answer, feed, work, catchUp, tick } = firstPages();
      if (kind === 'comparison') split.panels.set([]);
      const request = kind === 'split' ? split.load('p') : compare.loadBars(['GBPUSD'], '60');
      p['interruptSecondary']();
      tick(15);
      catchUp();
      tick(18, Date.now() + 100);
      tick(80, Date.now() + 50);
      expect(work).toHaveLength(0);
      answer(0);
      await request;
      expect(work).toHaveLength(1);
      expect(work[0]).toMatchObject({ symbol: 'GBPUSD', since: T + 1 });
      work[0].resolve(minutes());
      await flush();
      tick(92);
      const bars = kind === 'split' ? split.panels()[0].bars : compare.bars()['GBPUSD'];
      expect(bars).toEqual([
        bar(T - H, 7),
        bar(T, 10),
        bar(T + H, 11),
        bar(T + 2 * H, 12),
        { ...bar(T + 3 * H, 13), close: 18, high: 19, volume: 6, spreadPoints: 6 },
      ]);
      expect(feed.getBars).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['both pending', 'split first', 'comparison first'])(
    'shares a live read across first-page timing with %s',
    async (order) => {
      const { p, split, compare, work, feed, answer, tick, catchUp } = firstPages();
      const one = split.load('p'),
        two = compare.loadBars(['GBPUSD'], '60');
      p['interruptSecondary']();
      if (order === 'split first') {
        answer(0);
        await one;
      }
      if (order === 'comparison first') {
        answer(1);
        await two;
      }
      catchUp('visible');
      tick(18);
      if (order !== 'split first') answer(0);
      if (order !== 'comparison first') answer(1);
      await Promise.all([one, two]);
      expect(work).toHaveLength(1);
      work[0].resolve(minutes());
      await flush();
      expect(split.panels()[0].bars.map((b) => b.close)).toEqual([7, 10, 11, 12, 18]);
      expect(compare.bars()['GBPUSD']).toEqual(split.panels()[0].bars);
      expect(feed.getBars).toHaveBeenCalledTimes(2);
    },
  );

  it('keeps a delivered push while another comparison still holds the first group open', async () => {
    const { split, compare, answer, work, catchUp, tick } = firstPages();
    split.panels.set([]);
    const loading = compare.loadBars(['GBPUSD', 'USDJPY'], '60');
    answer(0);
    await flush();
    tick(16);
    catchUp();
    expect(compare.bars()).toEqual({});
    answer(1);
    await loading;
    expect(work.map((r) => r.symbol).sort()).toEqual(['GBPUSD', 'USDJPY']);
    work.find((r) => r.symbol === 'GBPUSD')!.resolve(minutes());
    work.find((r) => r.symbol === 'USDJPY')!.resolve([bar(T + 2 * H, 8)]);
    await flush();
    expect(compare.bars()['GBPUSD'].map((b) => b.close)).toEqual([7, 10, 11, 12, 16]);
    expect(compare.bars()['USDJPY'].map((b) => b.close)).toEqual([7, 10, 8]);
  });

  it('preserves a print while the engine supplies the missing session boundaries', async () => {
    const { split, answer, work, tick, catchUp } = firstPages('120');
    vi.setSystemTime(T + 6 * H + 2 * M);
    const loading = split.load('p');
    catchUp();
    tick(24);
    answer(0);
    await loading;
    expect(work).toHaveLength(1);
    expect(work[0].since).toBe(T);
    work[0].resolve([
      period(T, 10),
      period(T + 2 * H, 11),
      period(T + 4 * H, 15),
      period(T + 6 * H, 17, true),
    ]);
    await flush();
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual([10, 11, 15, 24]);
    expect(split.panels()[0].bars.at(-1)).toMatchObject({
      time: T + 6 * H,
      open: 17,
      low: 17,
      high: 25,
      closeTime: T + 8 * H,
    });
  });
});
describe('C39 first-page price fidelity', () => {
  it.each(['bid', 'trade'])(
    'preserves the intervening %s highs and lows without carrying the first wick into a new hour',
    async (kind) => {
      const { split, answer, work, catchUp } = firstPages();
      const start = split.load('p');
      catchUp();
      const push = (price: number, high: number, low: number, ms: number) => {
        const venue =
          kind === 'trade' ? { sourceId: 'exchange', last: price, bid: 1000 } : { bid: price };
        split.applyTick({ symbol: 'GBPUSD', ...venue, high, low, timeUtc: Date.now() + ms });
      };
      push(15, 80, 1, 0);
      push(28, 29, 27, 100);
      push(8, 9, 7, 200);
      push(18, 19, 17, 300);
      push(99, 100, 98, 250);
      answer(0);
      await start;
      work[0].resolve(minutes());
      await flush();
      expect(split.panels()[0].bars.at(-1)).toEqual({
        ...bar(T + 3 * H, 13),
        high: kind === 'bid' ? 29 : 28,
        low: kind === 'bid' ? 7 : 8,
        close: 18,
        volume: 6,
        spreadPoints: 6,
      });
    },
  );
  it('uses only prices within the newly confirmed session minute', async () => {
    const { split, answer, tick, work, catchUp } = firstPages('120');
    vi.setSystemTime(T + 6 * H + 5 * M);
    const start = split.load('p');
    catchUp();
    tick(91, Date.now() - 10);
    tick(26);
    tick(14, Date.now() + 100);
    tick(21, Date.now() + 200);
    answer(0);
    await start;
    work[0].resolve([
      period(T, 10),
      period(T + 2 * H, 11),
      period(T + 4 * H, 16),
      period(T + 6 * H, 19, true),
    ]);
    await flush();
    expect(split.panels()[0].bars.at(-1)).toMatchObject({ open: 19, high: 27, low: 13, close: 21 });
  });
  it('uses the clock when a deferred session read starts to expire an earlier push', async () => {
    const { split, answer, tick, work, catchUp } = firstPages('120');
    vi.setSystemTime(T + 6 * H + 5 * M);
    const start = split.load('p');
    catchUp();
    tick(93);
    vi.setSystemTime(Date.now() + 3 * M);
    answer(0);
    await start;
    work[0].resolve([
      period(T, 10),
      period(T + 2 * H, 11),
      period(T + 4 * H, 16),
      period(T + 6 * H, 19, true),
    ]);
    await flush();
    expect(split.panels()[0].bars.at(-1)).toMatchObject({ open: 19, close: 19, high: 19, low: 19 });
  });
});
describe('C39 ownership before the first secondary page', () => {
  it.each(['reader', 'organisation', 'permission', 'back', 'replay', 'destroy', 'cancel'])(
    'discards deferred work on %s',
    async (change) => {
      const { split, compare, reader, p, answer, tick, catchUp, work, replay, feed } = firstPages();
      const one = split.load('p'),
        two = compare.loadBars(['GBPUSD'], '60');
      catchUp();
      tick(36);
      if (change === 'replay') replay.set(true);
      else if (change === 'destroy') Object.assign(p['destroyRef'], { destroyed: true });
      else if (change === 'cancel') p['secondaryRecovery']!.cancel();
      else if (change === 'back') {
        for (const scope of ['elsewhere', 'org1/person']) {
          reader.set(scope);
          split.syncScope();
          compare.syncScope();
        }
      } else
        reader.set(
          change === 'permission' ? null : change === 'reader' ? 'org1/other' : 'org2/person',
        );
      p['secondaryRecovery']!.prune();
      replay.set(false);
      answer(0);
      answer(1);
      await Promise.all([one, two]);
      expect(work).toHaveLength(0);
      expect(feed.invalidate).not.toHaveBeenCalled();
      if (['destroy', 'cancel', 'replay'].includes(change)) {
        expect(split.panels()[0].bars.map((b) => b.close)).toEqual([7, 10]);
        expect(compare.bars()['GBPUSD'].map((b) => b.close)).toEqual([7, 10]);
      } else {
        expect(split.panels()[0].bars).toEqual([]);
        expect(compare.bars()).toEqual({});
      }
    },
  );
  it.each(['scripting', 'replay', 'disabled', 'focus'])(
    'does no deferred read on %s',
    async (kind) => {
      const { split, compare, p, answer, tick, catchUp, work, replay, feed, detach } = firstPages(
        '60',
        kind !== 'disabled',
      );
      const one = split.load('p'),
        two = compare.loadBars(['GBPUSD'], '60');
      tick(31);
      if (kind === 'focus') detach()();
      else if (kind === 'scripting') catchUp('scripting-reconnected');
      else {
        if (kind === 'replay') replay.set(true);
        p['interruptSecondary']();
        catchUp();
      }
      answer(0);
      answer(1);
      await Promise.all([one, two]);
      expect(work).toHaveLength(0);
      expect(feed.getBars).toHaveBeenCalledTimes(2);
      expect(compare.bars()['GBPUSD'].map((b) => b.close)).toEqual([7, 10]);
      expect(split.panels()[0].bars.map((b) => b.close)).toEqual(kind === 'focus' ? [] : [7, 10]);
    },
  );
  it.each(['success', 'denial'])(
    'rejects an initial %s after an in-place replacement using the same id and instrument',
    async (result) => {
      const { split, work, tick, catchUp, answer, pages, panel, feed } = firstPages();
      const load = split.load('p');
      catchUp();
      tick(16);
      const next = { ...panel(), bars: [bar(T + H, 37)] };
      split.panels.set([next]);
      if (result === 'success') answer(0);
      else pages[0].reject({ status: 403 });
      await load;
      expect(work).toHaveLength(0);
      expect(feed.invalidate).not.toHaveBeenCalled();
      expect(split.panels()[0]).toBe(next);
    },
  );
  it('never passes a quote or a deferred read to a retry or a replacement comparison', async () => {
    const { split, compare, pages, answer, work, tick, catchUp, feed } = firstPages();
    const old = split.load('p'),
      oldCompare = compare.loadBars(['GBPUSD'], '60');
    catchUp();
    tick(99);
    const current = split.load('p'),
      currentCompare = compare.loadBars(['GBPUSD'], '60');
    answer(2);
    answer(3);
    await Promise.all([current, currentCompare]);
    pages[0].reject({ status: 403 });
    answer(1);
    await Promise.all([old, oldCompare]);
    expect(work).toHaveLength(0);
    expect(feed.invalidate).not.toHaveBeenCalled();
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual([7, 10]);
    expect(compare.bars()['GBPUSD']).toEqual(split.panels()[0].bars);
  });
  it.each(['split', 'comparison'])(
    'a first-page refusal on the %s cancels the other owner’s active tail',
    async (kind) => {
      const { split, compare, p, work, feed, pages, answer, catchUp } = firstPages();
      const both = [split.load('p'), compare.loadBars(['GBPUSD'], '60')];
      const denied = kind === 'split' ? 0 : 1;
      catchUp();
      answer(1 - denied);
      await both[1 - denied];
      expect(work).toHaveLength(1);
      pages[denied].reject({ status: 403 });
      await both[denied];
      p['secondaryRecovery']!.prune();
      expect(work[0].signal.aborted).toBe(true);
      work[0].resolve(minutes());
      await flush();
      expect(split.panels()[0].bars).toEqual([]);
      expect(compare.bars()).toEqual({});
      expect(feed.invalidate).toHaveBeenCalledExactlyOnceWith('GBPUSD');
    },
  );
  it('starts only one tail when a page completes across repeated interruptions', async () => {
    const { p, split, work, catchUp, tick, answer } = firstPages();
    const load = split.load('p');
    catchUp();
    tick(15);
    p['interruptSecondary']();
    catchUp('visible');
    tick(18);
    answer(0);
    await load;
    expect(work).toHaveLength(1);
    work[0].resolve(minutes());
    await flush();
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual([7, 10, 11, 12, 18]);
  });
  it('honours a closed minute in the delayed first page, including a later delivery of its push', async () => {
    const { split, work, catchUp, tick, answer } = firstPages('1');
    vi.setSystemTime(T + 2 * M);
    const load = split.load('p');
    catchUp();
    tick(87, T + 2 * M - 500);
    answer(0, [bar(T, 10), bar(T + M, 11)]);
    await load;
    expect(work[0].since).toBe(T + M + 1);
    work[0].resolve([]);
    await flush();
    tick(81, T + 2 * M - 300);
    expect(split.panels()[0].bars).toEqual([bar(T, 10), bar(T + M, 11)]);
  });
  it('leaves empty and failed first pages alone', async () => {
    const { split, compare, work, catchUp, tick, answer, pages } = firstPages();
    const one = split.load('p'),
      two = compare.loadBars(['GBPUSD'], '60');
    catchUp();
    tick(29);
    answer(0, []);
    pages[1].reject(new Error('unavailable'));
    await Promise.all([one, two]);
    expect(work).toHaveLength(0);
    expect(split.panels()[0].load?.kind).toBe('empty');
    expect(compare.issue()).toContain('GBPUSD');
    expect(compare.bars()).toEqual({});
  });
});
function manyPanes(count: number) {
  const fixture = panes();
  const symbols = [
    'GBPUSD',
    'USDJPY',
    'NZDUSD',
    'AUDUSD',
    'AUDNZD',
    'USDCHF',
    'USDCAD',
    'EURJPY',
  ].slice(0, count);
  fixture.split.panels.set(symbols.map((symbol, i) => fixture.panel(String(i), symbol)));
  return { ...fixture, symbols };
}

describe('C39 secondary recovery rate', () => {
  it('recovers eight series on one reconnect with at most two reads open', async () => {
    const { catchUp, work, symbols, split } = manyPanes(8);
    catchUp();
    for (let i = 0; i < symbols.length; i++) {
      const open = work.filter((w) => !w.signal.aborted);
      expect(open.length).toBe(Math.min(2, symbols.length - i));
      open[0].resolve(minutes());
      await flush();
    }
    expect(work.map((w) => w.symbol)).toEqual(symbols);
    for (const panel of split.panels())
      expect(panel.bars.map((b) => b.close)).toEqual([7, 10, 11, 12, 14]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('coalesces five tab switches in ten seconds per series and recovers the last missed minute', async () => {
    const { split, p, work, panel } = panes('1');
    split.panels.set([panel(), panel('q', 'USDJPY')]);
    vi.setSystemTime(T + 3 * M - 10_000);
    let hidden = false;
    let notify = () => {};
    const tabs = new ChartCatchUp(
      {
        hidden: () => hidden,
        onVisibility: (f) => {
          notify = f;
          return () => {};
        },
        setTimeout: (f, ms) => setTimeout(f, ms),
        clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      },
      (reasons) => p['runCatchUp'](reasons, vi.fn()),
      () => {
        if (hidden) p['interruptSecondary']();
      },
    );
    const show = async () => {
      hidden = true;
      notify();
      expect(vi.getTimerCount()).toBe(0);
      hidden = false;
      notify();
      await vi.advanceTimersByTimeAsync(CATCH_UP_SETTLE_MS);
    };
    await show();
    expect(work).toHaveLength(2);
    for (const w of work) w.resolve([bar(T + M, 11)]);
    await flush();
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(2000 - CATCH_UP_SETTLE_MS);
      await show();
    }
    expect(work).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(4999);
    expect(work).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(work.map((w) => w.symbol)).toEqual(['GBPUSD', 'USDJPY', 'GBPUSD', 'USDJPY']);
    for (const w of work.slice(2)) {
      expect(w.since).toBe(T + M + 1);
      w.resolve([bar(T + 2 * M, 12)]);
    }
    await vi.advanceTimersByTimeAsync(30_000);
    expect(work).toHaveLength(4);
    for (const pane of split.panels()) expect(pane.bars.at(-1)).toEqual(bar(T + 2 * M, 12));
    expect(vi.getTimerCount()).toBe(0);
    tabs.dispose();
  });

  it('sends nothing for a panel closed while waiting for a slot', async () => {
    const { split, work, catchUp, symbols } = manyPanes(4);
    catchUp();
    split.panels.update((ps) => ps.filter((pane) => pane.symbol !== symbols[2]));
    work[0].resolve(minutes());
    await flush();
    expect(work.map((w) => w.symbol)).toEqual([symbols[0], symbols[1], symbols[3]]);
    work[1].resolve(minutes());
    work[2].resolve(minutes());
    await vi.advanceTimersByTimeAsync(30_000);
    expect(work).toHaveLength(3);
    expect(split.panels().at(-1)?.bars.at(-1)?.close).toBe(14);
  });

  it('sends nothing for waiting series after leaving the page', async () => {
    const { p, catchUp, work } = manyPanes(8);
    catchUp();
    Object.assign(p['destroyRef'], { destroyed: true });
    p['secondaryRecovery']!.cancel();
    for (const w of work) {
      expect(w.signal.aborted).toBe(true);
      w.resolve(minutes());
    }
    await vi.advanceTimersByTimeAsync(30_000);
    expect(work).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('C39 secondary recovery scheduling across owners', () => {
  it('uses the earliest opening once and keeps later confirmed candles on the other owner', async () => {
    const { catchUp, work, compare, split } = panes();
    await compare.loadBars(['GBPUSD'], '60');
    split.panels.update(([p]) => [{ ...p, bars: [...p.bars, bar(T + H, 31)] }]);
    catchUp();
    expect(work.map((w) => w.since)).toEqual([T + 1]);
    work[0].resolve(minutes());
    await flush();
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual([7, 10, 31, 12, 14]);
    expect(compare.bars()['GBPUSD'].map((b) => b.close)).toEqual([7, 10, 11, 12, 14]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('joins the queue with an earlier first page and keeps its cursor through a push', async () => {
    const { split, compare, catchUp, work, answer, tick, p } = firstPages();
    split.panels.update(([p]) => [{ ...p, bars: [...p.bars, bar(T + H, 31)] }]);
    const initial = compare.loadBars(['GBPUSD'], '60');
    catchUp();
    expect(work[0].since).toBe(T + H + 1);
    answer(0);
    await initial;
    tick(24);
    expect(work).toHaveLength(1);
    work[0].resolve(minutes().slice(1));
    await flush();
    await vi.advanceTimersByTimeAsync(10_000);
    p['interruptSecondary']();
    catchUp('visible');
    await vi.advanceTimersByTimeAsync(4999);
    expect(work).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(work[1].since).toBe(T + 1);
    work[1].resolve(minutes());
    await flush();
    expect(compare.bars()['GBPUSD'].map((b) => b.close)).toEqual([7, 10, 11, 12, 24]);
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual([7, 10, 31, 12, 24]);
    expect(work).toHaveLength(2);
  });

  it('lets a different interval proceed during the cooldown without shifting the first deadline', async () => {
    const { work, split, panel, catchUp } = panes();
    catchUp();
    work[0].resolve([]);
    await vi.advanceTimersByTimeAsync(8_000);
    split.panels.update((ps) => [
      ...ps,
      { ...panel('q'), resolution: '120', bars: [period(T, 11)] },
    ]);
    catchUp();
    expect(work.map((w) => w.since)).toEqual([T + 1, T]);
    work[1].resolve([period(T, 11), period(T + 2 * H, 17, true)]);
    await vi.advanceTimersByTimeAsync(6999);
    expect(work).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(work[2].since).toBe(T + 1);
    work[2].resolve(minutes());
    await vi.advanceTimersByTimeAsync(30_000);
    expect(work).toHaveLength(3);
    expect(split.panels().map((p) => p.bars.at(-1)?.close)).toEqual([14, 17]);
  });

  it('counts both legs against capacity and releases both slots after a failed spread', async () => {
    const { feed, split, panel, catchUp, work } = panes();
    Object.assign(feed, { sessionOf: () => null });
    split.panels.set([
      panel('p', 'RATIO(EURUSD,GBPUSD)'),
      panel('q', 'USDJPY'),
      panel('r', 'AUDUSD'),
    ]);
    catchUp();
    expect(work.map((w) => w.symbol)).toEqual(['EURUSD', 'GBPUSD']);
    work[0].reject(new Error('unavailable'));
    await flush();
    expect(work[1].signal.aborted).toBe(true);
    expect(work.slice(2).map((w) => w.symbol)).toEqual(['USDJPY', 'AUDUSD']);
    for (const w of work.slice(2)) w.resolve(minutes());
    await flush();
    expect(split.panels().map((p) => p.bars.at(-1)?.close)).toEqual([10, 14, 14]);
  });

  it('skips a retired first owner when the shared waiting series gets a slot', async () => {
    const { split, compare, work, symbols, catchUp } = manyPanes(3);
    await compare.loadBars([symbols[2]], '60');
    compare.bars.update((all) => ({ [symbols[2]]: [...all[symbols[2]], bar(T + H, 31)] }));
    catchUp();
    split.panels.update((ps) => ps.slice(0, 2));
    work[0].resolve(minutes());
    await flush();
    expect(work[2]).toMatchObject({ symbol: symbols[2], since: T + H + 1 });
    work[1].resolve(minutes());
    work[2].resolve(minutes().slice(1));
    await flush();
    expect(compare.bars()[symbols[2]].map((b) => b.close)).toEqual([7, 10, 31, 12, 14]);
  });

  it.each(['cancel', 'hidden', 'reader', 'replay', 'destroy', 'closed'])(
    'clears the cooldown timer on %s',
    async (reason) => {
      const { work, p, replay, reader, split, catchUp } = panes();
      catchUp();
      work[0].resolve([]);
      await flush();
      catchUp();
      expect(vi.getTimerCount()).toBe(1);
      if (reason === 'hidden') p['interruptSecondary']();
      if (reason === 'cancel') p['secondaryRecovery']!.cancel();
      if (reason === 'reader') reader.set('org1/other');
      if (reason === 'replay') replay.set(true);
      if (reason === 'destroy') Object.assign(p['destroyRef'], { destroyed: true });
      if (reason === 'closed') split.panels.set([]);
      p['secondaryRecovery']!.prune();
      expect(vi.getTimerCount()).toBe(0);
      replay.set(false);
      reader.set('org1/person');
      await vi.advanceTimersByTimeAsync(30_000);
      expect(work).toHaveLength(1);
    },
  );
});

describe('C39 sharing different history depths', () => {
  it('leaves a newer quiet series alone when only its peer has missing minutes', async () => {
    const { catchUp, work, compare, split } = panes('1');
    await compare.loadBars(['GBPUSD'], '1');
    const panel = split.panels()[0];
    const confirmed = [...panel.bars, bar(T + M, 11), bar(T + 2 * M, 31)];
    split.panels.set([{ ...panel, bars: confirmed }]);
    catchUp();
    expect(work.map((w) => w.since)).toEqual([T + 1]);
    work[0].resolve([bar(T + M, 11)]);
    await flush();
    expect(split.panels()[0].bars).toBe(confirmed);
    expect(split.recoveryIssue()).toBe('');
    expect(compare.bars()['GBPUSD'].at(-1)).toEqual(bar(T + M, 11));
  });

  it('shares a session read without replacing the newer pane’s earlier closed periods', async () => {
    const { catchUp, work, compare, split } = panes('120');
    await compare.loadBars(['GBPUSD'], '120');
    split.panels.update(([p]) => [{ ...p, bars: [period(T, 31), period(T + 2 * H, 32)] }]);
    catchUp();
    expect(work.map((w) => w.since)).toEqual([T]);
    work[0].resolve([period(T, 12), period(T + 2 * H, 13), period(T + 4 * H, 14, true)]);
    await flush();
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual([31, 13, 14]);
    expect(compare.bars()['GBPUSD'].map((b) => b.close)).toEqual([12, 13, 14]);
  });
});

describe('C39 cached session clocks', () => {
  it.each(['current', 'following'])(
    'publishes the pending price to both panels sharing the same cached bar in the %s response',
    async (answer) => {
      const { split, compare, catchUp, panel, work } = panes('120');
      const cached = period(T, 10);
      const prefix = period(T - 2 * H, 8);
      split.panels.set([
        { ...panel('a'), bars: [prefix, cached] },
        { ...panel('b'), bars: [cached] },
      ]);
      await compare.loadBars(['GBPUSD'], '120');
      vi.setSystemTime(T + 2 * H + M);
      catchUp();
      expect(work).toHaveLength(1);
      // Only the split feed has delivered these pushes. An independent
      // clock on the same read must still use its own prices.
      const quote = (bid: number, ms: number) =>
        split.applyTick({
          symbol: 'GBPUSD',
          bid,
          low: bid - 1,
          high: bid + 1,
          timeUtc: Date.now() + ms,
        });
      quote(26, 0);
      quote(14, 100);
      quote(21, 200);
      if (answer === 'following') {
        work[0].resolve([period(T, 10)]);
        await flush();
        expect(split.panels().map((p) => p.bars.at(-1)?.close)).toEqual([10, 10]);
        catchUp('visible');
        await vi.advanceTimersByTimeAsync(15_000);
        expect(work).toHaveLength(2);
      }
      work.at(-1)!.resolve([period(T, 10), period(T + 2 * H, 19, true)]);
      await flush();
      const [first, second] = split.panels();
      const expected = {
        ...bar(T + 2 * H, 19),
        closeTime: T + 4 * H,
        high: 27,
        low: 13,
        close: 21,
      };
      expect(first.bars.at(-1)).toEqual(expected);
      expect(second.bars.at(-1)).toEqual(expected);
      expect(first.bars.slice(1)).toEqual(second.bars);
      expect(first.bars[0]).toBe(prefix);
      expect(first.bars.at(-1)).not.toBe(second.bars.at(-1));
      expect(compare.bars()['GBPUSD'].at(-1)).toEqual({
        ...bar(T + 2 * H, 19),
        closeTime: T + 4 * H,
      });
      expect(split['ticks'].clock(cached).pending).toBeUndefined();
      expect(cached).toEqual(period(T, 10));
      split.applyTick({ symbol: 'GBPUSD', bid: 70, timeUtc: T + 2 * H + M + 150 });
      expect(split.panels().map((p) => p.bars.at(-1)?.close)).toEqual([21, 21]);
    },
  );
});

describe('C39 secondary recovery at the live reconnect boundary', () => {
  it.each(['before reconnect', 'during the read', 'after the read'])(
    'restores the whole gap and newer wick on Return %s',
    async (when) => {
      const { p, feed, work, split, compare, detach, tick } = panes();
      await compare.loadBars(['GBPUSD'], '60');
      const restore = detach();
      if (when === 'before reconnect') restore();
      const hub = new ChartCatchUp(
        {
          hidden: () => false,
          onVisibility: () => () => undefined,
          setTimeout: (f, ms) => setTimeout(f, ms),
          clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
        },
        (reasons) => p['runCatchUp'](reasons, vi.fn()),
      );
      expect(work).toHaveLength(0);
      hub.reconnected('trading');
      hub.reconnected('scripting');
      tick(15);
      await vi.advanceTimersByTimeAsync(CATCH_UP_SETTLE_MS);
      expect(work).toHaveLength(1);
      expect(work[0].since).toBeLessThanOrEqual(T + H);
      expect(work[0].symbol).toBe('GBPUSD');
      if (when === 'during the read') restore();
      tick(18, Date.now());
      work[0].resolve(minutes());
      await flush();
      if (when === 'after the read') restore();
      tick(50, Date.now() - 100);
      const expected = [
        bar(T - H, 7),
        bar(T, 10),
        bar(T + H, 11),
        bar(T + 2 * H, 12),
        { ...bar(T + 3 * H, 13), close: 18, high: 19, volume: 6, spreadPoints: 6 },
      ];
      expect(split.panels()[0].bars).toEqual(expected);
      expect(compare.bars()['GBPUSD']).toEqual(expected);
      expect(feed.getBars).toHaveBeenCalledTimes(1);
      expect(work).toHaveLength(1);
      hub.dispose();
    },
  );
  it('uses M1 history on tab show and protects confirmed minutes from a late push', async () => {
    const { work, split, catchUp, tick } = panes('1');
    vi.setSystemTime(T + 4 * M);
    catchUp('visible');
    expect(work).toHaveLength(1);
    tick(98, T + 3 * M + 2000);
    work[0].resolve([bar(T + M, 11), bar(T + 2 * M, 12), bar(T + 3 * M, 13)]);
    await flush();
    tick(99, T + 4 * M - 1);
    expect(split.panels()[0].bars.slice(2)).toEqual([
      bar(T + M, 11),
      bar(T + 2 * M, 12),
      bar(T + 3 * M, 13),
    ]);
  });
  it('takes session opens from the engine and reconciles a push while the new period was unknown', async () => {
    const { feed, work, split, catchUp, detach, tick } = panes('120');
    vi.setSystemTime(T + 6 * H + 2 * M);
    const restore = detach();
    catchUp();
    expect(feed.sessionTail).toHaveBeenCalledTimes(1);
    expect(feed.minuteBarsSince).not.toHaveBeenCalled();
    expect(work[0].since).toBe(T);
    tick(22);
    work[0].resolve([
      period(T, 10),
      period(T + 2 * H, 11),
      period(T + 4 * H, 14),
      period(T + 6 * H, 16, true),
    ]);
    await flush();
    restore();
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual([10, 11, 14, 22]);
    expect(split.panels()[0].bars.at(-1)).toMatchObject({
      open: 16,
      high: 23,
      low: 16,
      closeTime: T + 8 * H,
    });
  });
  it.each(['idle', 'recovering', 'new Focus', 'new reader'])(
    'releases detached symbols and recovery when a layout replaces Focus (%s)',
    async (stage) => {
      const { p, reader, main, work, split, compare, catchUp, detach, panel } = panes();
      await compare.loadBars(['GBPUSD'], '60');
      const old = detach();
      main.set('EURJPY');
      await compare.loadBars(['USDJPY'], '60');
      split.panels.set([panel('p', 'USDJPY')]);
      expect(split.focusSymbols()).toEqual(['GBPUSD']);
      expect(compare.focusSymbols()).toEqual(['GBPUSD']);
      if (stage === 'recovering') {
        catchUp();
        expect(work.map((w) => w.symbol).sort()).toEqual(['GBPUSD', 'USDJPY']);
      }
      Object.assign(p, {
        session: { ...p['session'], discardFocus: vi.fn() },
        focusSession: { active: () => true, keep: vi.fn() },
        returnedReplacements: signal([]),
      });
      p['retireLayoutWork']();
      p['secondaryRecovery']!.prune();
      expect.soft(split.focusSymbols()).toEqual([]);
      expect.soft(compare.focusSymbols()).toEqual([]);
      if (stage === 'recovering') {
        expect.soft(work.find((w) => w.symbol === 'GBPUSD')!.signal.aborted).toBe(true);
        expect(work.find((w) => w.symbol === 'USDJPY')!.signal.aborted).toBe(false);
      }
      if (stage === 'new reader') {
        reader.set('another');
        split.syncScope();
        compare.syncScope();
        split.panels.set([panel('p', 'USDJPY')]);
        await compare.loadBars(['USDJPY'], '60');
      }
      const restore = stage === 'new Focus' ? detach() : null;
      if (restore) {
        main.set('AUDUSD');
        await compare.loadBars(['AUDUSD'], '60');
      }
      old();
      if (restore) {
        expect.soft(split.focusSymbols()).toEqual(['USDJPY']);
        expect.soft(compare.focusSymbols()).toEqual(['USDJPY']);
        main.set('EURJPY');
        restore();
      }
      for (const w of work) w.resolve(minutes());
      await flush();
      expect(split.panels().map((c) => c.symbol)).toEqual(['USDJPY']);
      expect(Object.keys(compare.bars())).toEqual(['USDJPY']);
      expect(split.focusSymbols()).toEqual([]);
      expect(compare.focusSymbols()).toEqual([]);
      if (stage !== 'recovering') {
        catchUp();
        expect(work.map((w) => w.symbol)).toEqual(['USDJPY']);
      }
      expect(split.recoverySeries().map((r) => r.symbol)).toEqual(['USDJPY']);
      expect(compare.recoverySeries().map((r) => r.symbol)).toEqual(['USDJPY']);
    },
  );

  it('recovers a detached overlay on its original interval even with a temporary pane of the same id', async () => {
    const { main, interval, feed, work, split, compare, catchUp, detach, tick, panel } = panes();
    await compare.loadBars(['GBPUSD'], '60');
    const restore = detach();
    main.set('EURJPY');
    interval.set('15');
    await compare.loadBars(['USDJPY'], '15');
    split.panels.set([{ ...panel('p', 'USDJPY'), resolution: '15' }]);
    expect(compare.focusSymbols()).toEqual(['GBPUSD']);
    expect(work).toHaveLength(0);
    catchUp();
    expect(work.map((w) => w.symbol).sort()).toEqual(['GBPUSD', 'USDJPY']);
    tick(21);
    const focus = work.find((w) => w.symbol === 'USDJPY')!;
    work.find((w) => w.symbol === 'GBPUSD')!.resolve(minutes());
    await flush();
    expect(compare.bars()['GBPUSD']).toBeUndefined();
    expect(split.panels()[0].bars.at(-1)?.close).toBe(10);
    main.set('EURUSD');
    interval.set('60');
    restore();
    focus.reject({ status: 403 });
    await flush();
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual([7, 10, 11, 12, 21]);
    expect(compare.bars()['GBPUSD']).toEqual(split.panels()[0].bars);
    expect(compare.focusSymbols()).toEqual([]);
    expect(feed.invalidate).not.toHaveBeenCalled();
    expect(feed.getBars).toHaveBeenCalledTimes(2);
    expect(work).toHaveLength(2);
  });
  it.each(['split', 'overlay'])(
    'lets the %s leave a shared read without cancelling the remaining owner',
    async (removed) => {
      const { p, work, split, compare, catchUp, panel } = panes();
      await compare.loadBars(['GBPUSD'], '60');
      catchUp();
      expect(work).toHaveLength(1);
      if (removed === 'split') split.panels.set([panel()]);
      else await compare.loadBars(['GBPUSD'], '60');
      p['secondaryRecovery']!.prune();
      expect(work[0].signal.aborted).toBe(false);
      work[0].resolve(minutes());
      await flush();
      const full = [7, 10, 11, 12, 14];
      expect(compare.bars()['GBPUSD'].map((b) => b.close)).toEqual(
        removed === 'overlay' ? [7, 10] : full,
      );
      expect(split.panels()[0].bars.map((b) => b.close)).toEqual(
        removed === 'split' ? [7, 10] : full,
      );
    },
  );
  it.each(['person', 'organisation', 'permission', 'replay', 'destroy', 'replacement'])(
    'retires the whole outstanding gap on %s change',
    async (reason) => {
      const { p, reader, work, split, compare, feed, catchUp, replay, main, panel } = panes();
      await compare.loadBars(['GBPUSD'], '60');
      catchUp();
      if (reason === 'replay') replay.set(true);
      else if (reason === 'destroy') Object.assign(p['destroyRef'], { destroyed: true });
      else if (reason === 'replacement') {
        split.panels.set([panel()]);
        main.set('EURJPY');
      } else
        reader.set(
          reason === 'permission' ? null : reason === 'person' ? 'org1/user2' : 'org2/person',
        );
      p['secondaryRecovery']!.prune();
      expect(work[0].signal.aborted).toBe(true);
      reader.set('org1/person');
      main.set('EURUSD');
      replay.set(false);
      work[0].reject({ status: 403 });
      await flush();
      expect(feed.invalidate).not.toHaveBeenCalled();
      expect(split.panels()[0].bars).toHaveLength(2);
      expect(compare.bars()['GBPUSD']).toHaveLength(2);
      expect(work).toHaveLength(1);
    },
  );
  it('does not let an old reply through after the reader leaves and comes back during Focus', async () => {
    const { reader, work, split, compare, detach, catchUp } = panes();
    await compare.loadBars(['GBPUSD'], '60');
    const restore = detach();
    catchUp();
    for (const scope of ['org2/person', 'org1/person']) {
      reader.set(scope);
      split.syncScope();
      compare.syncScope();
    }
    restore();
    work[0].resolve(minutes());
    await flush();
    expect(split.panels()[0].bars).toEqual([]);
    expect(compare.bars()).toEqual({});
  });
  it.each(['permission', 'reader', 'both owners', 'one owner'])(
    'rechecks the split and comparison before paging again after a change of %s',
    async (change) => {
      const { p, reader, split, compare, catchUp } = panes('1');
      await compare.loadBars(['GBPUSD'], '1');
      const replies: Subject<unknown>[] = [];
      const listCandles = vi.fn(() => {
        const reply = new Subject<unknown>();
        replies.push(reply);
        return reply;
      });
      const injector = Injector.create({
        providers: [
          { provide: MarketDataService, useValue: { listCandles } },
          { provide: ScriptingService, useValue: {} },
          { provide: CandleFeedService, useClass: CandleFeedService },
        ],
      });
      Object.assign(p, { feed: injector.get(CandleFeedService) });
      vi.setSystemTime(T + 5004 * M);
      const row = (i: number) => ({
        symbol: 'GBPUSD',
        timeframe: 'M1',
        timestamp: new Date(T + i * M).toISOString(),
        open: i,
        high: i,
        low: i,
        close: i,
        volume: 1,
        isClosed: true,
      });
      try {
        catchUp();
        expect(listCandles).toHaveBeenCalledOnce();
        replies[0].next({
          status: true,
          data: { data: Array.from({ length: 5000 }, (_, i) => row(5002 - i)) },
        });
        if (change === 'permission') reader.set(null);
        else if (change === 'reader') reader.set('org2/person');
        else {
          split.panels.set([]);
          if (change === 'both owners') await compare.loadBars([], '1');
        }
        await flush();
        if (change === 'one owner') {
          expect(listCandles).toHaveBeenCalledTimes(2);
          replies[1].next({ status: true, data: { data: [row(3), row(2), row(1)] } });
          await flush();
          expect(compare.bars()['GBPUSD'].at(-1)?.close).toBe(5002);
        } else expect(listCandles).toHaveBeenCalledOnce();
      } finally {
        p['secondaryRecovery']?.cancel();
        injector.destroy();
      }
    },
  );

  it('rejects a late success before the cancellation effect runs', async () => {
    const { reader, work, split, compare, catchUp } = panes();
    await compare.loadBars(['GBPUSD'], '60');
    catchUp();
    reader.set('org2/person');
    work[0].resolve(minutes());
    await flush();
    expect(split.panels()[0].bars).toHaveLength(2);
    expect(compare.bars()['GBPUSD']).toHaveLength(2);
  });
  it('withdraws refused history in both held charts and keeps the other instrument', async () => {
    const { feed, work, split, compare, main, catchUp, detach, panel } = panes();
    split.panels.set([panel(), panel('q', 'USDJPY')]);
    await compare.loadBars(['GBPUSD'], '60');
    const restore = detach();
    main.set('EURJPY');
    await compare.loadBars([], '60');
    catchUp();
    work.find((w) => w.symbol === 'GBPUSD')!.reject({ status: 403 });
    work.find((w) => w.symbol === 'USDJPY')!.resolve(minutes());
    await flush();
    expect(split.focusSymbols()).toEqual(['USDJPY']);
    expect(compare.focusSymbols()).toEqual([]);
    main.set('EURUSD');
    restore();
    expect(feed.invalidate).toHaveBeenCalledWith('GBPUSD');
    expect(split.panels()[0].bars).toEqual([]);
    expect(split.panels()[1].bars.map((b) => b.close)).toEqual([7, 10, 11, 12, 14]);
    expect(compare.issue()).toContain('GBPUSD');
    expect(compare.bars()).toEqual({});
  });
  it('on a later interruption retries the earliest failed gap without dropping older history', async () => {
    const { p, work, split, compare, feed, tick, catchUp } = panes();
    await compare.loadBars(['GBPUSD'], '60');
    p['interruptSecondary']();
    tick(16);
    catchUp();
    work[0].resolve(null);
    await flush();
    expect(split.recoveryIssue()).toContain('GBPUSD');
    expect(compare.issue()).toContain('GBPUSD');
    expect(feed.invalidate).not.toHaveBeenCalled();
    catchUp();
    await vi.advanceTimersByTimeAsync(14_999);
    expect(work).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    p['interruptSecondary']();
    expect(work[1].signal.aborted).toBe(true);
    catchUp();
    await vi.advanceTimersByTimeAsync(14_999);
    expect(work).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(work.map((w) => w.since)).toEqual([T + 1, T + 1, T + 1]);
    split.panels.update((ps) => ps.map((p) => ({ ...p, bars: [bar(T - 2 * H, 4), ...p.bars] })));
    compare.bars.update((all) => ({ GBPUSD: [bar(T - 2 * H, 4), ...all['GBPUSD']] }));
    work[2].resolve(minutes());
    await flush();
    work[1].reject({ status: 403 });
    await flush();
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual([4, 7, 10, 11, 12, 16]);
    expect(compare.bars()['GBPUSD']).toEqual(split.panels()[0].bars);
    expect(split.recoveryIssue()).toBe('');
    expect(compare.issue()).toBe('');
    expect(feed.invalidate).not.toHaveBeenCalled();
  });
  it('revisits the forming H1 open across two consecutive outages even with no new push', async () => {
    const { work, split, catchUp } = panes();
    catchUp();
    work[0].resolve(minutes());
    await flush();
    vi.setSystemTime(T + 4 * H + 5 * M);
    catchUp();
    expect(work[1].since).toBe(T + 3 * H);
    work[1].resolve([...minutes().slice(2), bar(T + 3 * H + 59 * M, 20), bar(T + 4 * H, 17)]);
    await flush();
    expect(split.panels()[0].bars.slice(-2)).toEqual([
      { ...bar(T + 3 * H, 13), high: 20, close: 20, volume: 9, spreadPoints: 6 },
      bar(T + 4 * H, 17),
    ]);
  });
  it.each(['valid', 'conflicting', 'stalled'])(
    'checks a %s overlap before publishing multiple session pages',
    async (reply) => {
      const { feed, work, split, catchUp } = panes('120');
      const held = split.panels()[0].bars;
      vi.setSystemTime(T + 6 * H + 2 * M);
      const overlap = period(T + 4 * H, reply === 'conflicting' ? 80 : 14);
      feed.getBars.mockResolvedValue({
        bars: reply === 'stalled' ? [overlap] : [period(T, 10), period(T + 2 * H, 11), overlap],
      });
      catchUp();
      work[0].resolve([period(T + 4 * H, 14), period(T + 6 * H, 16, true)]);
      await flush();
      expect(feed.getBars).toHaveBeenCalledExactlyOnceWith(
        'GBPUSD',
        '120',
        0,
        T + 4 * H,
        20000,
        work[0].signal,
        expect.any(Function),
      );
      if (reply === 'valid') {
        expect(split.panels()[0].bars.map((b) => b.close)).toEqual([10, 11, 14, 16]);
        expect(split.recoveryIssue()).toBe('');
      } else {
        expect(split.panels()[0].bars).toBe(held);
        expect(split.recoveryIssue()).toContain('GBPUSD');
      }
    },
  );
  it('folds minutes at a venue open on the half-hour without creating bars in the break', async () => {
    const { feed, work, split, catchUp } = panes();
    const open = T + 90 * M;
    Object.assign(feed, {
      gridOf: () => ({
        kind: 'session',
        calendar: {
          periodAt: (ms: number) => (ms >= open ? { open, anchor: open, close: T + 4 * H } : null),
        },
      }),
    });
    catchUp();
    work[0].resolve([
      bar(T + H, 80),
      bar(open, 12.000000731),
      bar(open + M, 12.000000741),
      bar(open + H, 13),
    ]);
    await flush();
    expect(split.panels()[0].bars.slice(2)).toEqual([
      { ...bar(open, 12.000000731), close: 12.000000741, high: 12.000000741, volume: 6 },
      bar(open + H, 13),
    ]);
  });
  it.each(['60', '120'])('uses only real instruments on a detached %s ratio', async (res) => {
    const { feed, work, split, catchUp, detach, panel } = panes(res);
    Object.assign(feed, { sessionOf: () => null });
    split.panels.set([panel('p', 'RATIO(EURUSD,GBPUSD)')]);
    const restore = detach();
    catchUp();
    expect(work.map((w) => w.symbol)).toEqual(['EURUSD', 'GBPUSD']);
    if (res === '60') {
      work[0].resolve([bar(T, 20), bar(T + H, 12), bar(T + 2 * H, 16), bar(T + 3 * H, 18)]);
      work[1].resolve([bar(T, 2), bar(T + H, 3), bar(T + 3 * H, 6)]);
    } else {
      work[0].resolve([period(T, 20), period(T + 2 * H, 12, true)]);
      work[1].resolve([period(T, 2), period(T + 2 * H, 3, true)]);
    }
    await flush();
    restore();
    expect(split.panels()[0].bars.map((b) => b.close)).toEqual(
      res === '60' ? [7, 10, 4, 3] : [10, 4],
    );
    expect(split.recoveryIssue()).toBe('');
    expect(feed.getBars).not.toHaveBeenCalled();
  });
  it('keeps the original interval during the handover before the Focus selection effect runs', async () => {
    const { work, compare, split, main, interval, catchUp, detach, tick } = panes();
    split.panels.set([]);
    await compare.loadBars(['GBPUSD'], '60');
    const restore = detach();
    main.set('USDJPY');
    interval.set('1');
    catchUp();
    expect(work).toHaveLength(1);
    tick(21);
    await compare.loadBars([], '1');
    work[0].resolve(minutes());
    await flush();
    main.set('EURUSD');
    interval.set('60');
    restore();
    expect(compare.bars()['GBPUSD'].map((b) => b.time)).toEqual([
      T - H,
      T,
      T + H,
      T + 2 * H,
      T + 3 * H,
    ]);
    expect(compare.bars()['GBPUSD'].at(-1)?.close).toBe(21);
  });
  it('treats a quiet minute after a successful recovery as unchanged and retains the confirmed close', async () => {
    const { split, compare, catchUp, work, tick } = panes('1');
    await compare.loadBars(['GBPUSD'], '1');
    vi.setSystemTime(T + 2 * M);
    catchUp();
    work[0].resolve([bar(T + M, 13)]);
    await flush();
    const original = split.panels()[0].bars;
    catchUp('visible');
    await vi.advanceTimersByTimeAsync(14_999);
    expect(work).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    work[1].resolve([]);
    await flush();
    expect(split.recoveryIssue()).toBe('');
    expect(compare.issue()).toBe('');
    tick(90, T + 2 * M - 200);
    expect(split.panels()[0].bars).toBe(original);
    expect(compare.bars()['GBPUSD']).toEqual(original);
  });
  it('keeps a delayed session push on its exchange period when the new bar arrives', async () => {
    const { split, catchUp, work } = panes('120');
    vi.setSystemTime(T + 6 * H + 5 * M);
    catchUp();
    split.applyTick({ symbol: 'GBPUSD', bid: 26, timeUtc: T + 6 * H - 10 * M, delayedMinutes: 15 });
    work[0].resolve([period(T, 10), period(T + 2 * H, 11), period(T + 4 * H, 12, true)]);
    await flush();
    expect(split.panels()[0].bars.at(-1)).toMatchObject({
      time: T + 4 * H,
      closeTime: T + 6 * H,
      open: 12,
      high: 26,
      close: 26,
    });
  });
  it('does no secondary read on display changes, replay, a scripting-only reconnect or flag off', () => {
    const { work, detach, replay, catchUp } = panes();
    detach()();
    catchUp('scripting-reconnected');
    replay.set(true);
    catchUp();
    expect(work).toHaveLength(0);
    const old = panes('60', false);
    old.catchUp();
    expect(old.work).toHaveLength(0);
  });
});
