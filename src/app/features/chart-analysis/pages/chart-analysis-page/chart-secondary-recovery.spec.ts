import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bar, SessionBar } from '../../datafeed/candle-feed.service';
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
    p['interruptSecondary']();
    expect(work[1].signal.aborted).toBe(true);
    catchUp();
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
