import { Injector } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChartBarsRequest } from '@core/api/scripting.types';
import type { PagerRequest } from '@core/api/api.types';
import { MarketDataService } from '@core/services/market-data.service';
import { ScriptingApiError, ScriptingService } from '@core/services/scripting.service';
import { CandleFeedService, type Bar, type SessionBar } from '../../datafeed/candle-feed.service';
import { ChartSessionStore } from './chart-session-store';

const M = 60_000;
const H = 60 * M;
const T = Date.UTC(2026, 8, 18, 8);
const spread = 'SPREAD(EURUSD,GBPUSD,2)';
const ratio = 'RATIO(EURUSD,GBPUSD)';
const denial = new ScriptingApiError('Access denied', '-403-entitlement', null, 403);

function bar(time: number, open: number, high = open, low = open, close = open): Bar {
  return { time, open, high, low, close, volume: 0 };
}
const held = { ...bar(T, 6), closeTime: T + 2 * H };
function period(time: number, open: number, forming = false): SessionBar {
  return {
    ...bar(time, open, open + 2, open - 1, open + 1),
    closeTime: time + 2 * H,
    forming,
    volume: 10,
  };
}
function answer(symbol: string, bars: SessionBar[]) {
  return {
    symbol,
    timeframe: '120',
    session: '0000-0000:1234567',
    timeZone: 'Etc/UTC',
    bars: bars.map((b) => ({
      t: b.time,
      tc: b.closeTime,
      o: b.open,
      h: b.high,
      l: b.low,
      c: b.close,
      v: b.volume,
      forming: b.forming,
    })),
  };
}
function setup(
  symbol = spread,
  resolution = '120',
  readable = true,
  initial: Bar[] = [held],
  breakEnd = T + 3 * H,
) {
  const access = { id: 'org1', account: '7', live: true, allowed: true };
  const a = [period(T, 12), period(T + 2 * H, 14), period(T + 4 * H, 18, true)];
  const b = [period(T, 3), period(T + 3 * H, 5, true)];
  const session = (leg: string) => ({
    ...answer(leg, leg === 'EURUSD' ? a : b),
    // The second venue closes at 10:00 and resumes on its own grid.
    closures:
      leg === 'GBPUSD' && resolution === '120'
        ? [{ fromMs: T + 2 * H, toMs: breakEnd, kind: 'Break', label: 'Intermission' }]
        : [],
  });
  const chartBars = vi.fn((r: ChartBarsRequest): unknown => of(session(r.symbol)));
  const listCandles = vi.fn((_r: PagerRequest): unknown =>
    of({ status: true, data: { data: [] } }),
  );
  const injector = Injector.create({
    providers: [
      { provide: MarketDataService, useValue: { listCandles } },
      { provide: ScriptingService, useValue: { chartBars } },
      { provide: CandleFeedService, useClass: CandleFeedService },
    ],
  });
  const feed = injector.get(CandleFeedService);
  if (readable) feed.selectReader(access.id, access.account);
  const failed = vi.fn();
  const store = new ChartSessionStore({
    feed,
    recovery: readable
      ? {
          scope: () =>
            access.allowed ? JSON.stringify([access.id, access.account, symbol, resolution]) : null,
          live: () => access.live,
          failed,
          feedNow: () => Date.now(),
        }
      : undefined,
    replay: () => ({ shift: vi.fn() }),
    host: () => null,
    loadEvents: vi.fn(),
    extendCompareBars: vi.fn(),
  });
  store.symbol.set(symbol);
  store.resolution.set(resolution);
  store.resumeHeld(symbol, resolution, initial, null);
  return { access, store, feed, chartBars, listCandles, a, b, session, failed };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T + 4 * H + 10 * M);
});
afterEach(() => vi.useRealTimers());

describe('C39 session recovery for spreads and ratios', () => {
  it.each([
    ['45', 0.75],
    ['120', 2],
    ['180', 3],
    ['240', 4],
    ['360', 6],
    ['480', 8],
    ['720', 12],
    ['1D', 24],
    ['1W', 168],
    ['1M', 720],
  ] as const)(
    'keeps the newest %s period current when an earlier gap becomes historical',
    async (resolution, hours) => {
      const step = hours * H;
      const { store, chartBars, feed } = setup(ratio, resolution);
      const read = vi.spyOn(feed, 'sessionTail');
      const row = (i: number, price: number) => ({
        ...period(T + i * step, price),
        closeTime: T + (i + 1) * step,
      });
      const left = Array.from({ length: 7 }, (_, i) => row(i, 19));
      const right = [row(0, 3)];
      chartBars.mockImplementation((r) =>
        of(answer(r.symbol, r.symbol === 'EURUSD' ? left : right)),
      );
      vi.setSystemTime(T + 7 * step);
      await store.syncFormingBars(true);
      expect.soft(store.waitingForLeg()).toContain('GBPUSD');
      expect.soft(store.bars().map((b) => b.time)).toEqual([T]);
      right.push(...left.slice(2).map((_, i) => row(i + 2, 4)));
      await store.syncFormingBars();
      expect.soft(store.bars().at(-1)?.close).toBe(4);
      expect.soft(store.waitingForLeg()).toBeNull();
      expect(store.bars().map((b) => b.time)).toEqual([T, ...left.slice(2).map((b) => b.time)]);
      right.splice(1, 0, row(1, 9));
      await store.syncFormingBars();
      expect(read.mock.calls.slice(-2).map((c) => c[2])).toEqual([T + 6 * step, T + 6 * step]);
      expect(chartBars.mock.calls.at(-1)![0].count).toBe(3);
      expect(store.waitingForLeg()).toBeNull();
      expect(store.bars().map((b) => b.close)).toEqual([5, 2, 4, 4, 4, 4, 4]);
    },
  );
  it.each([false, true])('retries a provisional first 2h load, empty leg %s', async (empty) => {
    const { store, chartBars, feed, a } = setup(ratio);
    const right = empty ? [] : [period(T, 3)];
    chartBars.mockImplementation((r) => of(answer(r.symbol, r.symbol === 'EURUSD' ? a : right)));
    const first = await feed.getBars(
      ratio,
      '120',
      0,
      Date.now(),
      1500,
      new AbortController().signal,
      () => true,
    );
    store.acceptBars(ratio, '120', first.bars);
    store.resetFormingState(first.bars, '120', first.synthetic?.waiting);
    expect.soft(store.waitingForLeg()).toContain('GBPUSD');
    expect.soft(store.bars().length).toBe(empty ? 0 : 1);
    expect.soft(first.synthetic?.lastB).toBeNull();
    if (empty) right.push(period(T, 3));
    right.push(period(T + 2 * H, 4), period(T + 4 * H, 4, true));
    await store.syncFormingBars();
    expect(store.waitingForLeg()).toBeNull();
    expect(store.bars().map((b) => b.close)).toEqual([13 / 4, 3, 19 / 5]);
  });

  it('does not rewind a current pair when the two-hour gap is absent from a shorter answer', async () => {
    const { store, chartBars, a } = setup(ratio);
    const right = [period(T, 3), period(T + 4 * H, 4, true)];
    chartBars.mockImplementation((r) =>
      of(answer(r.symbol, r.to == null ? (r.symbol === 'EURUSD' ? a : right) : [])),
    );
    await store.syncFormingBars();
    const heldBars = store.bars();
    expect(heldBars.map((b) => b.time)).toEqual([T, T + 4 * H]);
    expect(store.waitingForLeg()).toBeNull();
    a.splice(1, 1);
    await store.syncFormingBars();
    expect(store.bars()).toBe(heldBars);
    expect(store.waitingForLeg()).toBeNull();
    a.splice(1, 0, period(T + 2 * H, 14));
    right.splice(1, 1, period(T + 2 * H, 4));
    await store.syncFormingBars();
    expect(store.bars()).toBe(heldBars);
    expect(store.waitingForLeg()).toBeNull();
    right.push(period(T + 4 * H, 4, true));
    await store.syncFormingBars();
    expect(store.waitingForLeg()).toBeNull();
    expect(store.bars()[1].close).toBe(3);
  });

  it('rebuilds a gap from the individual session tails with their own UTC boundaries', async () => {
    const { store, chartBars, listCandles } = setup();
    await store.syncFormingBars(true);
    expect(chartBars.mock.calls.map(([r]) => r.symbol)).toEqual(['EURUSD', 'GBPUSD']);
    for (const [r] of chartBars.mock.calls)
      expect(r).toMatchObject({ timeframe: '120', to: null, count: 5, includeForming: true });
    expect(listCandles).not.toHaveBeenCalled();
    expect(store.bars()).toEqual([
      { ...bar(T, 6, 10, 1, 5), closeTime: T + 2 * H },
      { ...bar(T + 2 * H, 6, 8, 5, 7), closeTime: T + 4 * H },
      { ...bar(T + 3 * H, 5, 7, 1, 3), closeTime: T + 5 * H },
      { ...bar(T + 4 * H, 6, 8, 5, 7), closeTime: T + 6 * H },
    ]);
  });
  it('shares one leg pair across rollover and the timer, never sends the ratio symbol', async () => {
    const { store, chartBars } = setup(ratio);
    for (let i = 0; i < 8; i++) store.applyPrice(3, T + 4 * H + i);
    await store.syncFormingBars();
    expect(chartBars.mock.calls.map(([r]) => r.symbol)).toEqual(['EURUSD', 'GBPUSD']);
    expect(store.bars().at(-1)).toEqual({
      ...bar(T + 4 * H, 3, 20 / 6, 17 / 6, 19 / 6),
      closeTime: T + 6 * H,
    });
  });
  it.each(['EURUSD', 'GBPUSD'])(
    'reports a current refusal of %s and cancels the unfinished sibling',
    async (leg) => {
      const { store, chartBars, failed, session } = setup();
      const waiting = new Subject<unknown>();
      chartBars.mockImplementation((r) =>
        r.symbol === leg
          ? throwError(() => denial)
          : r.symbol === spread
            ? of(session(spread))
            : waiting,
      );
      const old = store.bars();
      const work = store.syncFormingBars(true);
      await work;
      expect(failed).toHaveBeenCalledExactlyOnceWith(denial);
      expect(waiting.observed).toBe(false);
      expect(store.bars()).toBe(old);
    },
  );
  it.each(['timeout', 'empty', 'missing overlap'])(
    'retains the entire chart on a leg with %s',
    async (mode) => {
      const { store, chartBars, session, failed } = setup();
      chartBars.mockImplementation((r) =>
        r.symbol === 'GBPUSD'
          ? mode === 'timeout'
            ? throwError(() => new Error('offline'))
            : of(answer(r.symbol, mode === 'empty' ? [] : [period(T + 4 * H, 4, true)]))
          : of(session(r.symbol)),
      );
      const old = store.bars();
      await store.syncFormingBars(true);
      expect(store.bars()).toBe(old);
      expect(failed).not.toHaveBeenCalled();
    },
  );
  it.each(['account', 'permission', 'replay'])(
    'drops both legs on a change of %s before the cancellation effect',
    async (kind) => {
      const { store, chartBars, access, feed, failed } = setup();
      const old = store.bars();
      const work = store.syncFormingBars(true);
      if (kind === 'account') access.account = '9';
      if (kind === 'permission') access.allowed = false;
      if (kind === 'replay') access.live = false;
      await work;
      expect(chartBars).toHaveBeenCalledTimes(2);
      expect(store.bars()).toBe(old);
      expect(feed.cachedSeries()).toBe(0);
      expect(feed.sessionOf('EURUSD')).toBeNull();
      expect(failed).not.toHaveBeenCalled();
    },
  );
  it('cancels an interrupted pair and still accepts a later tick on the forming join', async () => {
    const at = T + 4 * H;
    const { store, chartBars, failed } = setup(spread, '120', true, [
      { ...bar(at, 7), closeTime: at + 2 * H },
    ]);
    const waiting = new Subject<unknown>();
    chartBars.mockReturnValueOnce(waiting).mockReturnValueOnce(waiting);
    const first = store.syncFormingBars();
    expect(waiting.observed).toBe(true);
    const second = store.syncFormingBars(true);
    store.applyPrice(12, at + 9 * M);
    store.applyPrice(13, at + 8 * M);
    expect(waiting.observed).toBe(false);
    await Promise.all([first, second]);
    expect(chartBars).toHaveBeenCalledTimes(4);
    expect(failed).not.toHaveBeenCalled();
    expect(store.bars().at(-1)).toEqual({ ...bar(at, 6, 12, 5, 12), closeTime: at + 2 * H });
  });
  it('does not start a pair in replay or while the chart is hidden', async () => {
    const { store, chartBars, access } = setup();
    access.live = false;
    await store.syncFormingBars(true);
    expect(chartBars).not.toHaveBeenCalled();
  });
  it('retains the original single session request when readability is off', async () => {
    const { store, feed, chartBars } = setup(spread, '120', false);
    const tail = vi.spyOn(feed, 'sessionTail');
    await store.syncFormingBars(true);
    expect(tail).toHaveBeenCalledExactlyOnceWith(spread, '120', T);
    expect(chartBars.mock.calls.map(([r]) => r.symbol)).toEqual([spread]);
  });
});

function minutes(symbol: string, source: Bar[]) {
  return {
    status: true,
    data: {
      data: source
        .slice()
        .reverse()
        .map((row, i) => ({
          ...row,
          symbol,
          id: i,
          timeframe: 'M1',
          timestamp: new Date(row.time).toISOString(),
          isClosed: true,
        })),
    },
  };
}
function stored(symbol = spread, resolution = '60', readable = true) {
  const state = setup(symbol, resolution, readable, [bar(T, 6)]);
  const a = [
    bar(T, 12),
    bar(T + H, 14, 15, 13, 15),
    bar(T + 2 * H - M, 15, 22, 14, 16),
    bar(T + 2 * H, 17, 19, 16, 18),
  ];
  const b = [bar(T, 3), bar(T + H, 4, 6, 2, 5), bar(T + 2 * H - M, 5, 7, 5, 6), bar(T + 2 * H, 6)];
  const reply = (leg: string) => minutes(leg, leg === 'EURUSD' ? a : b);
  state.listCandles.mockImplementation((r) => of(reply(r.filter.symbol)));
  return { ...state, a, b, reply };
}

describe('C39 isolated historical gaps', () => {
  function history(resolution: string, age: number) {
    const { feed, store, listCandles, chartBars } = setup(ratio, resolution);
    const step = Number(resolution) * M;
    const now = T + 10 * M;
    vi.setSystemTime(now);
    const gap = T - age;
    const session = resolution === '120';
    const at = resolution === '1' ? now - M : T;
    const sources = [...new Set([gap - step, gap, gap + step, at - step, at])].sort(
      (a, b) => a - b,
    );
    const a = sources.map((t) => bar(t, 12));
    const b = sources.filter((t) => t !== gap).map((t) => bar(t, 3));
    const rows = (sym: string) => (sym === 'EURUSD' ? a : b);
    chartBars.mockImplementation((r) =>
      of(
        answer(
          r.symbol,
          session
            ? rows(r.symbol)
                .filter((b) => r.to == null || b.time < r.to)
                .slice(-r.count!)
                .map((row) => ({ ...row, closeTime: row.time + step, forming: row.time === at }))
            : [],
        ),
      ),
    );
    listCandles.mockImplementation((r) =>
      of(
        minutes(
          r.filter.symbol,
          rows(r.filter.symbol)
            .filter((b) => b.time <= Date.parse(r.filter.to))
            .slice(-r.itemCountPerPage!),
        ),
      ),
    );
    function clear() {
      listCandles.mockClear();
      chartBars.mockClear();
    }
    const first = async () => {
      const result = await feed.getBars(
        ratio,
        resolution,
        0,
        Date.now(),
        1500,
        new AbortController().signal,
        () => true,
      );
      store.acceptBars(ratio, resolution, result.bars);
      store.resetFormingState(
        result.bars,
        resolution,
        result.synthetic?.waiting,
        result.synthetic?.gaps,
      );
      if (!session) await store.syncFormingBars();
      clear();
    };
    return { first, store, listCandles, chartBars, a, b, at, gap, now, step, session, clear };
  }

  it('limits repairs to four recent gaps, three attempts each and a single pair per poll', async () => {
    const { first, store, a, listCandles, now, gap } = history('1', 72 * H);
    const extras = Array.from({ length: 6 }, (_, i) => gap + (i + 1) * H);
    a.push(...extras.map((time) => bar(time, 16)));
    a.sort((a, b) => a.time - b.time);
    await first();
    const attempted: number[] = [];
    for (let i = 0; i < 15; i++) {
      listCandles.mockClear();
      await store.syncFormingBars();
      const endpoints = listCandles.mock.calls.map(([r]) => Date.parse(r.filter.to));
      expect(endpoints.slice(0, 2)).toEqual([now, now]);
      if (i >= 12) expect(endpoints).toHaveLength(2);
      else {
        expect(endpoints).toHaveLength(4);
        expect(endpoints[2]).toBe(endpoints[3]);
        attempted.push(endpoints[2] - M + 1);
      }
    }
    expect(attempted).toEqual(Array(3).fill(extras.slice(-4).reverse()).flat());
    expect(store.waitingForLeg()).toBeNull();
    expect(store.bars().some((b) => attempted.includes(b.time))).toBe(false);
  });

  it('expires an old gap after seven days without a repair read', async () => {
    const { first, store, listCandles, now } = history('1', 7 * 24 * H);
    await first();
    await store.syncFormingBars();
    expect(listCandles.mock.calls.map(([r]) => Date.parse(r.filter.to))).toEqual([now, now]);
    expect(store.waitingForLeg()).toBeNull();
  });

  it('cancels a stalled repair before reading the next minute and never lands its stale answer', async () => {
    const { first, store, a, b, listCandles, now, gap } = history('1', 72 * H);
    await first();
    const waiting = new Subject<unknown>();
    const normal = listCandles.getMockImplementation()!;
    listCandles.mockImplementation((r) => (Date.parse(r.filter.to) < now ? waiting : normal(r)));
    const previous = store.syncFormingBars();
    await vi.advanceTimersByTimeAsync(0);
    expect(waiting.observed).toBe(true);
    listCandles.mockImplementation(normal);
    a.push(bar(now, 21));
    b.push(bar(now, 3));
    vi.setSystemTime(now + M);
    await store.syncFormingBars();
    expect(waiting.observed).toBe(false);
    waiting.next(minutes('EURUSD', [bar(gap, 10)]));
    await previous;
    expect(store.bars().at(-1)).toEqual(bar(now, 7));
    expect(store.bars().some((bar) => bar.time === gap)).toBe(false);
  });

  it('retains a gap on Return without reading it until the timer and never inserts a zero divisor', async () => {
    const { first, store, listCandles, gap, b } = history('1', 72 * H);
    await first();
    const restore = store.holdForFocus();
    store.resumeHeld('X', '1', [bar(T, 30)], null);
    store.symbol.set(ratio);
    restore();
    expect(listCandles).not.toHaveBeenCalled();
    b.push(bar(gap, 2, 3, -1, 1));
    b.sort((a, b) => a.time - b.time);
    await store.syncFormingBars();
    expect(listCandles).toHaveBeenCalledTimes(4);
    expect(store.bars().some((row) => row.time === gap)).toBe(false);
    expect(store.waitingForLeg()).toBeNull();
  });

  for (const resolution of ['1', '60', '120']) {
    it.each([72, 2])(
      'keeps ' +
        resolution +
        ' current with an internal gap %i hours ago, then repairs only that opening',
      async (age) => {
        const { first, store, listCandles, chartBars, a, b, at, gap, now, step, session, clear } =
          history(resolution, age * H);
        // Only closed bars are stored on the hourly grid.
        if (resolution === '60') {
          a.pop();
          b.pop();
        }
        await first();
        expect.soft(store.waitingForLeg()).toBeNull();
        expect.soft(store.bars().some((bar) => bar.time === gap)).toBe(false);
        if (!session) expect.soft(store.lastStoredBarTime).toBe(resolution === '1' ? at : T - H);
        const newest = resolution === '1' ? now : T;
        if (session) a[a.length - 1] = bar(at, 21);
        else {
          a.push(bar(newest, 21));
          b.push(bar(newest, 3));
          vi.setSystemTime(now + M);
        }
        await store.syncFormingBars();
        expect.soft(store.waitingForLeg()).toBeNull();
        expect.soft(store.bars().at(-1)).toMatchObject({ time: newest, close: 7 });
        if (!session)
          expect.soft(store.lastStoredBarTime).toBe(resolution === '1' ? newest : T - H);
        if (session) {
          expect(chartBars.mock.calls.filter(([r]) => r.to === null).map(([r]) => r.count)).toEqual(
            [3, 3],
          );
        } else {
          const head = listCandles.mock.calls.filter(
            ([r]) => Date.parse(r.filter.to) === Date.now(),
          );
          expect(head).toHaveLength(2);
          expect(Math.max(...head.map(([r]) => r.itemCountPerPage!))).toBeLessThanOrEqual(
            2 * (step / M + 14),
          );
        }
        const before = structuredClone(store.bars());
        b.push(bar(gap, 2));
        b.sort((a, b) => a.time - b.time);
        clear();
        await store.syncFormingBars();
        const fixed = { ...bar(gap, 6), ...(session ? { closeTime: gap + step } : {}) };
        expect(store.bars()).toEqual([...before, fixed].sort((l, r) => l.time - r.time));
        expect(store.waitingForLeg()).toBeNull();
        if (session)
          expect(
            chartBars.mock.calls.filter(([r]) => r.to === gap + 1).map(([r]) => r.count),
          ).toEqual(age === 2 ? [] : [1, 1]);
        else
          expect(
            listCandles.mock.calls
              .filter(([r]) => Date.parse(r.filter.to) === gap + step - 1)
              .map(([r]) => r.itemCountPerPage!),
          ).toEqual([2 * (step / M + 2), 2 * (step / M + 2)]);
      },
    );
    it(
      'starts a two-hour ' +
        resolution +
        ' reconnect at the current edge and skips the historical repair',
      async () => {
        const { first, store, listCandles, chartBars, at, now, session, a, b } = history(
          resolution,
          72 * H,
        );
        await first();
        vi.setSystemTime(now + 2 * H);
        a.push(bar(at + 2 * H, 24));
        b.push(bar(at + 2 * H, 4));
        await store.syncFormingBars(true);
        expect(store.bars().at(-1)).toMatchObject({ time: at + 2 * H, close: 6 });
        expect(store.waitingForLeg()).toBeNull();
        if (session) expect(chartBars.mock.calls.map(([r]) => r.count)).toEqual([4, 4]);
        else {
          expect(listCandles).toHaveBeenCalledTimes(2);
          expect(
            Math.max(...listCandles.mock.calls.map(([r]) => r.itemCountPerPage!)),
          ).toBeLessThanOrEqual(264);
        }
      },
    );
  }
});
describe('C39 first synthetic load', () => {
  it.each(['1', '60'])(
    'keeps the first %s load provisional until the open leg arrives on the timer',
    async (resolution) => {
      const step = resolution === '1' ? M : H;
      const at = T + 2 * H;
      vi.setSystemTime(at + step + 3000);
      const { feed, store, a, b } = stored(ratio, resolution);
      a.splice(0, a.length, bar(at - step, 10), bar(at, 16));
      b.splice(0, b.length, bar(at - step, 2));
      const first = await feed.getBars(
        ratio,
        resolution,
        0,
        Date.now(),
        1500,
        new AbortController().signal,
        () => true,
      );
      store.acceptBars(ratio, resolution, first.bars);
      store.resetFormingState(first.bars, resolution, first.synthetic?.waiting);
      await store.syncFormingBars();
      expect.soft(store.bars()).toEqual([bar(at - step, 5)]);
      expect.soft(store.waitingForLeg()).toContain('GBPUSD');
      expect.soft(store.lastStoredBarTime).toBe(at - step);
      expect.soft(first.synthetic?.seedThrough).toEqual([at + step, at]);
      expect.soft(first.synthetic?.lastB).toBeNull();
      expect.soft(first.synthetic?.carriedB).toBe(0);
      vi.setSystemTime(at + step + 5000);
      if (step > M) a.push(bar(at + step - M, 16));
      b.push(bar(at + step - M, 4));
      await store.syncFormingBars();
      expect(store.bars().at(-1)).toEqual(bar(at, 4));
      expect(store.waitingForLeg()).toBeNull();
      expect(store.lastStoredBarTime).toBe(at);
    },
  );
  it('recovers even when no pair was available on the first M1 load', async () => {
    const { feed, store, a, b } = stored(ratio, '1');
    a.splice(0, a.length, bar(T, 12));
    b.splice(0);
    const first = await feed.getBars(
      ratio,
      '1',
      0,
      Date.now(),
      1500,
      new AbortController().signal,
      () => true,
    );
    store.acceptBars(ratio, '1', first.bars);
    store.resetFormingState(first.bars, '1', first.synthetic?.waiting);
    await store.syncFormingBars();
    expect(store.bars()).toEqual([]);
    expect(store.waitingForLeg()).toContain('GBPUSD');
    b.push(bar(T, 4));
    await store.syncFormingBars();
    expect(store.bars()).toEqual([bar(T, 3)]);
    expect(store.waitingForLeg()).toBeNull();
  });
  it('keeps a known closure final and leaves the unguarded join alone', async () => {
    for (const readable of [true, false]) {
      const { feed, chartBars, a, b } = stored(ratio, '1', readable);
      a.splice(0, a.length, bar(T, 10), bar(T + M, 12));
      b.splice(0, b.length, bar(T, 2));
      chartBars.mockImplementation((r) =>
        of({
          ...answer(r.symbol, []),
          session: r.symbol === 'GBPUSD' ? '0700-0801:23456' : '24x7',
        }),
      );
      const first = await feed.getBars(
        ratio,
        '1',
        0,
        Date.now(),
        1500,
        readable ? new AbortController().signal : undefined,
        readable ? () => true : undefined,
      );
      expect(first.bars).toEqual([bar(T, 5), bar(T + M, 6)]);
      expect(first.synthetic?.waiting).toBeUndefined();
      expect(chartBars).toHaveBeenCalledTimes(readable ? 2 : 0);
    }
  });
});

describe('C39 synthetic minute recovery', () => {
  it('retries when the missing leg returned no M1 rows at all', async () => {
    const { store, a, b } = stored(ratio, '1');
    a.splice(0, a.length, bar(T + M, 12));
    b.splice(0);
    await store.syncFormingBars(true);
    expect(store.waitingForLeg()).toContain('GBPUSD');
    expect(store.bars()).toEqual([bar(T, 6)]);
    b.push(bar(T + M, 3));
    await store.syncFormingBars();
    expect(store.bars()[1]).toEqual(bar(T + M, 4));
    expect(store.waitingForLeg()).toBeNull();
  });
  it('learns M1 exchange hours once on the initial guarded load without looking up a composite symbol', async () => {
    const { feed, chartBars } = stored(ratio, '1');
    for (let i = 0; i < 2; i++)
      await feed.getBars(ratio, '1', 0, Date.now(), 1500, new AbortController().signal, () => true);
    expect(chartBars.mock.calls.map(([r]) => r.symbol)).toEqual(['EURUSD', 'GBPUSD']);
  });
  it.each([ratio, spread])(
    'keeps the tick for a late M1 leg on %s and confirms real prices on the next poll',
    async (symbol) => {
      const { store, a, b, listCandles } = stored(symbol, '1');
      a.splice(0, a.length, bar(T, 10), bar(T + M, 12, 18, 10, 16));
      b.splice(0, b.length, bar(T, 2));
      store.applyPrice(3, T + M + 10);
      const tick = store.bars()[1];
      await store.syncFormingBars(true);
      expect(store.lastStoredBarTime).toBe(T);
      expect(store.bars()[1]).toEqual(tick);
      expect(store.waitingForLeg()).toContain('GBPUSD');
      b.push(bar(T + M, 4, 5, 3, 4));
      await store.syncFormingBars();
      expect(store.bars()[1]).toEqual(
        symbol === ratio ? bar(T + M, 3, 6, 2, 4) : bar(T + M, 4, 12, 0, 8),
      );
      expect(store.lastStoredBarTime).toBe(T + M);
      expect(store.waitingForLeg()).toBeNull();
      a.push(bar(T + 2 * M, 20));
      b.push(bar(T + 2 * M, 5));
      await store.syncFormingBars();
      expect(listCandles).toHaveBeenCalledTimes(6);
      expect(store.lastStoredBarTime).toBe(T + 2 * M);
      expect(store.bars().at(-1)?.close).toBe(symbol === ratio ? 4 : 10);
    },
  );

  it.each(['1', '60'])(
    'bounds a quiet %s poll to the newest buckets when a delayed price never arrives',
    async (resolution) => {
      const { store, a, b, listCandles } = stored(ratio, resolution);
      const step = resolution === '1' ? M : H;
      const at = T + step;
      vi.setSystemTime(at + step + 1000);
      a.splice(0, a.length, bar(T, 12), bar(at + step - M, 16));
      b.splice(0, b.length, bar(T, 2));
      listCandles.mockImplementation((r) =>
        of(
          minutes(
            r.filter.symbol,
            (r.filter.symbol === 'EURUSD' ? a : b).filter((c) => c.time <= Date.parse(r.filter.to)),
          ),
        ),
      );
      await store.syncFormingBars(true);
      expect(store.waitingForLeg()).toContain('GBPUSD');
      const original = store.bars();
      for (const days of [2, 14, 60]) {
        listCandles.mockClear();
        vi.setSystemTime(at + days * 24 * H);
        await store.syncFormingBars();
        expect(store.bars()).toBe(original);
        expect(store.waitingForLeg()).toContain('GBPUSD');
        expect(store.lastStoredBarTime).toBe(T);
        expect(listCandles).toHaveBeenCalledTimes(2);
        for (const [request] of listCandles.mock.calls) {
          expect(request.itemCountPerPage).toBe(2 * ((2 * step) / M + 2));
          expect(Date.parse(request.filter.to)).toBe(Date.now());
        }
      }
      a.push(bar(Date.now() - M, 24));
      b.push(bar(Date.now() - M, 8));
      listCandles.mockClear();
      await store.syncFormingBars();
      expect(listCandles).toHaveBeenCalledTimes(2);
      expect(store.waitingForLeg()).toBeNull();
      expect(store.lastStoredBarTime).toBe(Date.now() - step);
      expect(store.bars()).toEqual([bar(T, 6), bar(Date.now() - step, 3)]);
    },
  );
  it('propagates denial during a bounded poll without starting the history read', async () => {
    const { store, b, listCandles, failed } = stored(ratio, '1');
    b.splice(1);
    await store.syncFormingBars(true);
    expect(store.waitingForLeg()).toContain('GBPUSD');
    listCandles.mockClear();
    vi.setSystemTime(T + 48 * H);
    listCandles.mockImplementation((r) =>
      r.filter.symbol === 'GBPUSD' ? throwError(() => denial) : new Subject(),
    );
    await store.syncFormingBars();
    expect(listCandles.mock.calls.map(([r]) => r.itemCountPerPage)).toEqual([8, 8]);
    expect(failed).toHaveBeenCalledExactlyOnceWith(denial);
  });

  it('still reads to now on a real reconnect even when an older quiet minute is unresolved', async () => {
    const { store, a, b, listCandles } = stored(ratio, '1');
    a.splice(0, a.length, bar(T, 12), bar(T + M, 16));
    b.splice(0, b.length, bar(T, 2));
    await store.syncFormingBars(true);
    listCandles.mockClear();
    const latest = T + 48 * H;
    vi.setSystemTime(latest + M);
    a.push(bar(latest, 12));
    b.push(bar(latest, 4));
    await store.syncFormingBars(true);
    expect(listCandles.mock.calls.map(([r]) => Date.parse(r.filter.to))).toEqual([
      Date.now(),
      Date.now(),
    ]);
    expect(store.bars().at(-1)).toEqual(bar(latest, 3));
    expect(store.waitingForLeg()).toBeNull();
    expect(store.lastStoredBarTime).toBe(latest);
    expect(store.bars().some((bar) => bar.time === T + M)).toBe(false);
  });
  it('confirms later hours independently and inserts only the missing H1 bucket when it arrives', async () => {
    const { store, a, b, listCandles } = stored(ratio);
    listCandles.mockImplementation((r) =>
      of(
        minutes(
          r.filter.symbol,
          (r.filter.symbol === 'EURUSD' ? a : b).filter((c) => c.time <= Date.parse(r.filter.to)),
        ),
      ),
    );
    a.splice(0, a.length, bar(T, 10), bar(T + 2 * H - M, 12), bar(T + 3 * H - M, 15));
    b.splice(0, b.length, bar(T, 2), bar(T + 3 * H - M, 5));
    await store.syncFormingBars(true);
    expect(store.lastStoredBarTime).toBe(T + 2 * H);
    expect(store.bars().slice(1)).toEqual([bar(T + 2 * H, 3)]);
    expect(store.waitingForLeg()).toBeNull();
    b.splice(1, 0, bar(T + 2 * H - M, 4));
    await store.syncFormingBars();
    expect(store.bars().slice(1)).toEqual([bar(T + H, 3), bar(T + 2 * H, 3)]);
    expect(store.lastStoredBarTime).toBe(T + 2 * H);
    expect(store.waitingForLeg()).toBeNull();
  });

  it.each(['open', 'unknown'])(
    'names a missing leg on an %s calendar without inventing a price, including after Focus',
    async (kind) => {
      const { store, a, b, feed } = stored(ratio, '1');
      if (kind === 'open') await feed.learnSession('EURUSD');
      a.splice(0, a.length, bar(T, 10));
      b.splice(0, b.length, bar(T, 2), bar(T + M, 3));
      await store.syncFormingBars(true);
      expect(store.bars()).toEqual([bar(T, 6)]);
      expect(store.waitingForLeg()).toContain('EURUSD');
      expect(store.waitingForLeg()).toContain('08:01');
      const restore = store.holdForFocus();
      store.resumeHeld(ratio, '1', [bar(T, 3)], null);
      expect(store.waitingForLeg()).toBeNull();
      restore();
      await store.syncFormingBars();
      expect(store.bars()).toEqual([bar(T, 6)]);
      expect(store.lastStoredBarTime).toBe(T);
      expect(store.waitingForLeg()).toContain('EURUSD');
    },
  );

  it('carries only the minutes the exchange marks as closed, then waits for its first open minute', async () => {
    const { store, feed, chartBars, a, b } = stored(ratio, '1');
    chartBars.mockReturnValueOnce(
      of({ ...answer('GBPUSD', []), session: '0802-1600:23456', timeframe: '1D' }),
    );
    await feed.learnSession('GBPUSD');
    a.splice(0, a.length, bar(T, 10), bar(T + M, 12), bar(T + 2 * M, 15));
    b.splice(0, b.length, bar(T - 20 * H, 3));
    await store.syncFormingBars(true);
    expect(store.bars().slice(1)).toEqual([bar(T + M, 4)]);
    expect(store.lastStoredBarTime).toBe(T + M);
    expect(store.waitingForLeg()).toContain('GBPUSD');
    b.push(bar(T + 2 * M, 5));
    await store.syncFormingBars();
    expect(store.bars().at(-1)).toEqual(bar(T + 2 * M, 3));
    expect(store.lastStoredBarTime).toBe(T + 2 * M);
    expect(store.waitingForLeg()).toBeNull();
  });
  it('folds each leg before taking the bounds and advances only the confirmed hour', async () => {
    const { store, listCandles, chartBars } = stored();
    await store.syncFormingBars(true);
    expect(listCandles.mock.calls.map(([r]) => r.filter.symbol)).toEqual(['EURUSD', 'GBPUSD']);
    expect(chartBars).not.toHaveBeenCalled();
    expect(store.bars()).toEqual([bar(T, 6), bar(T + H, 6, 18, -1, 4), bar(T + 2 * H, 5, 7, 4, 6)]);
    expect(store.lastStoredBarTime).toBe(T + H);
    await store.syncFormingBars();
    expect(store.bars().at(-1)).toEqual(bar(T + 2 * H, 5, 7, 4, 6));
    expect(listCandles).toHaveBeenCalledTimes(4);
  });
  it('uses the prior M1 close of the idle leg, never the future one, on the timer and reconnect', async () => {
    const { store, listCandles, a, b, chartBars, feed } = stored(ratio, '1');
    chartBars.mockReturnValueOnce(
      of({ ...answer('GBPUSD', []), session: '0803-1600:23456', timeframe: '1D' }),
    );
    await feed.learnSession('GBPUSD');
    a.splice(0, a.length, bar(T + M, 10), bar(T + 2 * M, 12), bar(T + 3 * M, 14));
    b.splice(0, b.length, bar(T - 3 * H, 2), bar(T + 3 * M, 7));
    await store.syncFormingBars();
    expect(listCandles).toHaveBeenCalledTimes(2);
    expect(store.bars()).toEqual([bar(T, 6), bar(T + M, 5), bar(T + 2 * M, 6), bar(T + 3 * M, 2)]);
    listCandles.mockClear();
    await store.syncFormingBars(true);
    expect(store.bars()).toEqual([bar(T, 6), bar(T + M, 5), bar(T + 2 * M, 6), bar(T + 3 * M, 2)]);
    expect(store.lastStoredBarTime).toBe(T + 3 * M);
    expect(listCandles).toHaveBeenCalledTimes(2);
  });
  it('holds a closed market across the whole interval on its last actual minute', async () => {
    const { store, b, feed, chartBars } = stored();
    chartBars.mockReturnValueOnce(
      of({ ...answer('GBPUSD', []), session: '1200-2000:23456', timeframe: '1D' }),
    );
    await feed.learnSession('GBPUSD');
    b.splice(0, b.length, bar(T - 36 * H, 3));
    await store.syncFormingBars(true);
    expect(store.bars()).toEqual([
      bar(T, 6),
      bar(T + H, 8, 16, 7, 10),
      bar(T + 2 * H, 11, 13, 10, 12),
    ]);
    expect(store.lastStoredBarTime).toBe(T + H);
  });
  it.each(['0930-0945:23456', '0959-1000:23456'])(
    'waits for %s trading entirely inside the other hour on first load and resync',
    async (session) => {
      const { store, a, b, feed, chartBars } = stored(ratio);
      chartBars.mockImplementation((r) =>
        of({ ...answer(r.symbol, []), session: r.symbol === 'GBPUSD' ? session : '24x7' }),
      );
      a.splice(0, a.length, bar(T, 12), bar(T + H, 16));
      b.splice(0, b.length, bar(T, 2));
      const first = await feed.getBars(
        ratio,
        '60',
        0,
        Date.now(),
        1500,
        new AbortController().signal,
        () => true,
      );
      expect.soft(first.synthetic?.waiting).toEqual({ symbol: 'GBPUSD', time: T + H });
      a.push(bar(T + 2 * H - M, 16));
      await store.syncFormingBars(true);
      expect.soft(store.lastStoredBarTime).toBe(T);
      expect.soft(store.waitingForLeg()).toContain('09:00');
      expect.soft(store.bars()).toEqual([bar(T, 6)]);
      b.push(bar(T + (session.startsWith('0930') ? 90 : 119) * M, 4));
      await store.syncFormingBars();
      expect(store.bars().at(-1)).toEqual(bar(T + H, 4));
      expect(store.waitingForLeg()).toBeNull();
    },
  );
  it('holds through the exact right boundary or a closure covering the entire mid-hour session', async () => {
    for (const closed of [false, true]) {
      const { store, a, b, feed, chartBars } = stored(ratio);
      chartBars.mockReturnValueOnce(
        of({
          ...answer('GBPUSD', []),
          session: closed ? '0930-0945:23456' : '1000-1100:23456',
          closures: closed
            ? [{ fromMs: T + 90 * M, toMs: T + 105 * M, kind: 'Break', label: 'Break' }]
            : [],
        }),
      );
      await feed.learnSession('GBPUSD');
      a.splice(0, a.length, bar(T, 12), bar(T + 2 * H - M, 16));
      b.splice(0, b.length, bar(T, 2));
      await store.syncFormingBars(true);
      expect(store.lastStoredBarTime).toBe(T + H);
      expect(store.bars().at(-1)).toEqual(bar(T + H, 8));
      expect(store.waitingForLeg()).toBeNull();
    }
  });
  it('tests the engine close of the two-hour bar and carries only until the other venue actually opens', async () => {
    const { store, chartBars, a, b } = setup(ratio);
    a.pop();
    b.pop();
    chartBars.mockImplementation((r) =>
      of({
        ...answer(r.symbol, r.symbol === 'EURUSD' ? a : b),
        session: r.symbol === 'GBPUSD' ? '1100-1600:23456' : '24x7',
      }),
    );
    await store.syncFormingBars();
    expect.soft(store.waitingForLeg()).toContain('10:00');
    expect.soft(store.bars().length).toBe(1);
    b.push(period(T + 3 * H, 5));
    await store.syncFormingBars();
    expect(store.bars().map((b) => b.close)).toEqual([13 / 4, 15 / 4, 15 / 6]);
    expect(store.waitingForLeg()).toBeNull();
  });

  it('uses a venue leg’s 09:30 anchor and keeps the other market on the hour', async () => {
    const { store, a, b, chartBars, feed } = stored();
    chartBars.mockReturnValueOnce(
      of({
        ...answer('GBPUSD', []),
        timeframe: '1D',
        session: '0930-1600:23456',
        source: { kind: 'venue', id: 'nyse', label: 'NYSE' },
      }),
    );
    await feed.learnSession('GBPUSD');
    a.splice(0, a.length, bar(T + H, 12), bar(T + 2 * H, 16));
    b.splice(
      0,
      b.length,
      bar(T - 24 * H + 2 * H, 2),
      bar(T + H + 30 * M, 3),
      bar(T + 2 * H + M, 4),
    );
    await store.syncFormingBars(true);
    expect(store.bars()).toEqual([
      bar(T, 6),
      bar(T + H, 8),
      bar(T + H + 30 * M, 6, 6, 4, 4),
      bar(T + 2 * H, 8),
    ]);
    expect(store.lastStoredBarTime).toBe(T + H);
  });
  it('rejects a missing predecessor instead of losing the start of a gap', async () => {
    const { store, b } = stored();
    b.splice(0, b.length, bar(T + 2 * H, 3));
    const old = store.bars();
    await store.syncFormingBars(true);
    expect(store.bars()).toBe(old);
  });
  it.each(['EURUSD', 'GBPUSD'])(
    'propagates a denied minute read on %s without publishing the other leg',
    async (leg) => {
      const { store, listCandles, failed, reply } = stored();
      const error = {
        status: false,
        responseCode: '-403-entitlement',
        message: 'Feed unavailable',
      };
      listCandles.mockImplementation((r) =>
        of(r.filter.symbol === leg ? error : reply(r.filter.symbol)),
      );
      const old = store.bars();
      await store.syncFormingBars(true);
      expect(failed).toHaveBeenCalledExactlyOnceWith(error);
      expect(store.bars()).toBe(old);
      expect(store.lastStoredBarTime).toBe(T);
    },
  );
  it.each(['empty', 'offline', 'wrong symbol', 'duplicate conflict'])(
    'drops the pair when a minute leg is %s',
    async (fault) => {
      const { store, listCandles, failed, reply, b } = stored();
      const old = store.bars();
      listCandles.mockImplementation((r) => {
        if (r.filter.symbol !== 'GBPUSD') return of(reply(r.filter.symbol));
        if (fault === 'offline') return throwError(() => new Error('offline'));
        if (fault === 'empty') return of(minutes('GBPUSD', []));
        if (fault === 'wrong symbol') return of(minutes('USDJPY', b));
        return of(minutes('GBPUSD', [...b, bar(T + H, 20)]));
      });
      await store.syncFormingBars(true);
      expect(failed).not.toHaveBeenCalled();
      expect(store.bars()).toBe(old);
    },
  );
  it('ignores the old pair after an account switch even if the second leg replies late', async () => {
    const { store, listCandles, access, reply, feed } = stored();
    const old = store.bars();
    const late = new Subject<unknown>();
    listCandles.mockImplementation((r) =>
      r.filter.symbol === 'GBPUSD' ? late : of(reply(r.filter.symbol)),
    );
    const pending = store.syncFormingBars(true);
    expect(late.observed).toBe(true);
    access.account = '8';
    feed.selectReader(access.id, access.account);
    late.next(reply('GBPUSD'));
    await pending;
    expect(store.bars()).toBe(old);
    listCandles.mockImplementation((r) => of(reply(r.filter.symbol)));
    await store.syncFormingBars(true);
    expect(store.bars().at(-1)?.close).toBe(6);
  });
  it('keeps a newer live close and refuses a later delivery of an earlier print', async () => {
    const { store } = stored();
    const pending = store.syncFormingBars(true);
    store.applyPrice(11, T + 2 * H + 2 * M);
    store.applyPrice(22, T + 2 * H + M);
    await pending;
    expect(store.bars().at(-1)).toEqual(bar(T + 2 * H, 5, 11, 4, 11));
  });
  it('does not freeze a partial fold when one leg is a minute behind the other', async () => {
    const { store, b } = stored();
    b.splice(2);
    await store.syncFormingBars(true);
    expect(store.lastStoredBarTime).toBe(T);
    b.push(bar(T + 2 * H - M, 5, 7, 5, 6));
    await store.syncFormingBars();
    expect(store.bars()[1]).toEqual(bar(T + H, 6, 18, -1, 4));
    expect(store.lastStoredBarTime).toBe(T + H);
  });
  it('keeps the legacy minute request intact when disabled', async () => {
    const { store, feed, listCandles } = stored(spread, '60', false);
    const read = vi.spyOn(feed, 'minuteBarsSince');
    await store.syncFormingBars(true);
    expect(read).toHaveBeenCalledExactlyOnceWith(spread, T + 1);
    expect(listCandles.mock.calls.map(([r]) => r.filter.symbol)).toEqual([spread]);
  });
});

describe('C39 reading two venue calendars', () => {
  function venue() {
    const state = stored();
    const { feed, chartBars, a, b } = state;
    const early = T + 2 * H,
      next = early + 24 * H;
    chartBars.mockImplementation((r) => {
      const fromMs = r.symbol === 'EURUSD' ? early : next;
      return of({
        ...answer(r.symbol, []),
        timeframe: '1D',
        session: '0930-1600:23456',
        source: { kind: 'venue', id: 'x', label: 'Exchange' },
        closures: [{ fromMs, toMs: fromMs + 6 * H, kind: 'EarlyClose', label: 'Early close' }],
      });
    });
    a.splice(0, a.length, bar(T + H + 30 * M, 10), bar(T + 2 * H + 30 * M, 20));
    b.splice(0, b.length, bar(T + H + 30 * M, 3), bar(T + 2 * H + 30 * M, 4));
    const main = (signal = new AbortController().signal, current = () => true) =>
      feed.getBars(spread, '60', 0, Date.now(), 1500, signal, current);
    return { ...state, main };
  }
  it('learns both session grids once for a guarded stored load, never on a timer or scroll back', async () => {
    const { main, feed, store, chartBars } = venue();
    await main();
    expect(chartBars.mock.calls.map(([r]) => r.symbol)).toEqual(['EURUSD', 'GBPUSD']);
    for (const [req] of chartBars.mock.calls)
      expect(req).toMatchObject({ timeframe: '1D', count: 1, includeForming: false });
    await main();
    await store.syncFormingBars(true);
    await feed.getBars(spread, '60', 0, T - 5 * H, 1500, new AbortController().signal, () => true);
    expect(chartBars).toHaveBeenCalledTimes(2);
  });
  it('keeps two equally sized holiday lists separate when the trading hours match', async () => {
    const { feed, store } = venue();
    await Promise.all(['EURUSD', 'GBPUSD'].map((s) => feed.learnSession(s)));
    await store.syncFormingBars(true);
    expect(store.bars()).toEqual([bar(T, 6), bar(T + H + 30 * M, 4), bar(T + 2 * H + 30 * M, 2)]);
    store.applyPrice(3, T + 2 * H + 31 * M);
    expect(store.bars().at(-1)).toEqual(bar(T + 2 * H + 30 * M, 2, 3, 2, 3));
  });
  it('does not start stored reads after a revoked calendar request', async () => {
    const { main, chartBars, listCandles } = venue();
    chartBars.mockReturnValueOnce(throwError(() => denial));
    await expect(main()).rejects.toBe(denial);
    expect(listCandles).not.toHaveBeenCalled();
  });
  it.each(['panel', 'chart'])(
    'keeps refusal handling local to each caller when the %s requests the calendar first',
    async (first) => {
      const { main, chartBars, listCandles, feed } = venue();
      const waiting = new Subject<unknown>();
      chartBars.mockReturnValueOnce(waiting);
      const panel = () => feed.learnSession('EURUSD');
      const reads = first === 'panel' ? [panel(), main()] : [main(), panel()];
      waiting.error(denial);
      const results = await Promise.allSettled(reads);
      expect(results[first === 'panel' ? 0 : 1]).toEqual({ status: 'fulfilled', value: null });
      expect(results[first === 'panel' ? 1 : 0]).toEqual({ status: 'rejected', reason: denial });
      expect(chartBars.mock.calls.map(([r]) => r.symbol)).toEqual(['EURUSD', 'GBPUSD']);
      expect(feed.sessionOf('EURUSD')).toBeNull();
      expect(listCandles).not.toHaveBeenCalled();
    },
  );
  it('refuses a shared calendar for a different instrument before learning facts or reading bars', async () => {
    const { main, chartBars, listCandles, feed } = venue();
    chartBars.mockReturnValueOnce(of({ ...answer('USDJPY', []), firstBarMs: T }));
    const panel = feed.learnSession('EURUSD');
    await expect(main()).rejects.toThrow('different instrument');
    expect(await panel).toBeNull();
    expect(feed.sessionOf('EURUSD')).toBeNull();
    expect(feed.firstBarOf('EURUSD', '1D')).toBeUndefined();
    expect(listCandles).not.toHaveBeenCalled();
  });
  it('rejects a different instrument anywhere in the initial stored leg before caching it', async () => {
    const { main, feed, listCandles, reply } = venue();
    const wrong = reply('EURUSD');
    wrong.data.data[1].symbol = 'USDJPY';
    listCandles.mockReturnValueOnce(of(wrong));
    await expect(main()).rejects.toThrow('different instrument');
    expect(feed.syntheticBuildOf(spread, '60')).toBeNull();
    expect(feed.cachedSeries()).toBe(1);
  });
  it('retains the unguarded calendar behaviour without a reader', async () => {
    const { feed, chartBars } = stored(spread, '60', false);
    chartBars.mockReturnValueOnce(of(answer('USDJPY', [])));
    expect(await feed.learnSession('EURUSD')).toMatchObject({ timeZone: 'Etc/UTC' });
    expect(chartBars).toHaveBeenCalledTimes(1);
  });
  it('abandons calendar answers after the selection changes before starting either stored leg', async () => {
    const { main, feed, listCandles } = venue();
    let current = true;
    const pending = main(new AbortController().signal, () => current);
    current = false;
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(feed.sessionOf('GBPUSD')).toBeNull();
    expect(listCandles).not.toHaveBeenCalled();
  });
  it('does not learn extra calendars for an unscoped or historical request', async () => {
    const { feed, chartBars } = venue();
    await feed.getBars(spread, '60', 0, Date.now(), 10);
    await feed.getBars(spread, '60', 0, T - 10 * H, 10, new AbortController().signal, () => true);
    expect(chartBars).not.toHaveBeenCalled();
  });
});

describe('C39 each leg must retain its confirmed coverage', () => {
  it.each([false, true])(
    'rejects a shorter B minute answer even while A advances (Focus %s)',
    async (focus) => {
      const { store, a, b } = stored();
      await store.syncFormingBars(true);
      const old = store.bars();
      if (focus) {
        const resume = store.holdForFocus();
        store.symbol.set('BTC-USD');
        store.resumeHeld('BTC-USD', '60', [bar(T, 10)], null);
        store.symbol.set(spread);
        resume();
      }
      a.push(bar(T + 2 * H + M, 20));
      const lastB = b.pop()!;
      b[b.length - 1] = bar(T + 2 * H - M, 2);
      await store.syncFormingBars();
      expect(store.bars()).toBe(old);
      b.push(lastB);
      await store.syncFormingBars();
      expect(store.bars().at(-1)?.close).toBe(8);
    },
  );
  it('rejects a shorter B session even when the join still ends at the same UTC instant', async () => {
    const { store, b } = setup();
    await store.syncFormingBars(true);
    const old = store.bars();
    b.pop();
    await store.syncFormingBars();
    expect(store.bars()).toBe(old);
  });
  it('ignores a session response for a different symbol before recording that leg’s metadata', async () => {
    const { store, feed, chartBars, session } = setup();
    const old = store.bars();
    chartBars.mockImplementation((r) => of(session(r.symbol === 'GBPUSD' ? 'USDJPY' : r.symbol)));
    await store.syncFormingBars(true);
    expect(store.bars()).toBe(old);
    expect(feed.sessionOf('GBPUSD')).toBeNull();
  });
  it('forgets the previous pair’s coverage on a full series load', async () => {
    const { store, a, b } = stored();
    await store.syncFormingBars(true);
    store.resumeHeld(spread, '60', [bar(T, 6)], null);
    a.pop();
    b.pop();
    await store.syncFormingBars(true);
    expect(store.bars().at(-1)).toEqual(bar(T + H, 6, 18, -1, 4));
  });
});

describe('C39 undefined ratios cannot survive as provisional candles', () => {
  it('removes a tick-only M1 with a zero divisor before the numerator catches up', async () => {
    const { store, a, b } = stored(ratio, '1');
    a.splice(0, a.length, bar(T, 10));
    b.splice(0, b.length, bar(T, 2), bar(T + M, 0));
    store.applyPrice(3, T + M + 10);
    expect(store.bars().at(-1)?.time).toBe(T + M);
    await store.syncFormingBars(true);
    expect(store.waitingForLeg()).toContain('EURUSD');
    expect(store.bars()).toEqual([bar(T, 6)]);
    a.push(bar(T + M, 12), bar(T + 2 * M, 15));
    b.push(bar(T + 2 * M, 3));
    await store.syncFormingBars();
    expect(store.waitingForLeg()).toBeNull();
    expect(store.bars()).toEqual([bar(T, 6), bar(T + 2 * M, 5)]);
  });

  it('withdraws a 2h ratio with a missing numerator as soon as the divisor reaches zero', async () => {
    const provisional = period(T + 3 * H, 5, true);
    const { store, a, b } = setup(ratio, '120', true, [held, provisional]);
    a.splice(1);
    b[1] = period(T + 3 * H, 1, true);
    await store.syncFormingBars(true);
    expect(store.waitingForLeg()).toContain('EURUSD');
    expect(store.bars().map((c) => c.time)).toEqual([T]);
  });

  it('withdraws only the hour whose divisor crossed zero even when a newer valid hour exists', async () => {
    const { store, b } = stored(ratio);
    store.applyPrice(4, T + H + 10 * M);
    b[1] = bar(T + H, 2, 4, -1, 3);
    await store.syncFormingBars(true);
    expect(store.bars().map((c) => c.time)).toEqual([T, T + 2 * H]);
    expect(store.bars().at(-1)).toEqual(bar(T + 2 * H, 17 / 6, 19 / 6, 16 / 6, 3));
  });
  it('omits an unbounded forming ratio until a different hour opens, including after Focus', async () => {
    const { store, a, b } = stored(ratio);
    a.splice(0, a.length, bar(T + H, 10));
    b.splice(0, b.length, bar(T + H, 3, 5, -1, 2));
    store.applyPrice(5, T + H + 10 * M);
    await store.syncFormingBars(true);
    expect(store.bars()).toEqual([bar(T, 6)]);
    const resume = store.holdForFocus();
    store.resumeHeld(ratio, '60', [bar(T, 9)], null);
    resume();
    store.applyPrice(5, T + H + 11 * M);
    expect(store.bars()).toEqual([bar(T, 6)]);
    store.applyPrice(7, T + 2 * H);
    expect(store.bars().at(-1)).toEqual(bar(T + 2 * H, 7));
  });
  it('discards an already displayed session period when its returned divisor spans zero', async () => {
    const { store, a, b } = setup(ratio, '120', true, [held], T + 4 * H);
    a[2] = period(T + 3 * H, 18, true);
    b[1] = period(T + 4 * H, 5, true);
    await store.syncFormingBars(true);
    expect(store.bars().at(-1)?.time).toBe(T + 4 * H);
    b[1] = period(T + 4 * H, 1, true);
    await store.syncFormingBars();
    expect(store.bars().at(-1)?.time).toBe(T + 3 * H);
    store.applyPrice(9, T + 4 * H + 11 * M);
    expect(store.bars().at(-1)?.close).toBe(19 / 4);
  });
});

describe('C39 consecutive invalid ratios', () => {
  it('keeps the latest of two unbounded hours closed to pushes until a valid successor arrives', async () => {
    const { store, a, b } = stored(ratio);
    b[1] = bar(T + H, 4, 6, -1, 5);
    b[3] = bar(T + 2 * H, 6, 8, 0, 6);
    await store.syncFormingBars(true);
    store.applyPrice(9, T + 2 * H + 10 * M);
    expect(store.bars()).toEqual([bar(T, 6)]);
    a.push(bar(T + 3 * H, 20));
    b.push(bar(T + 3 * H, 5));
    await store.syncFormingBars();
    expect(store.bars()).toEqual([bar(T, 6), bar(T + 3 * H, 4)]);
    store.applyPrice(5, T + 3 * H + 10 * M);
    expect(store.bars().at(-1)).toEqual(bar(T + 3 * H, 4, 5, 4, 5));
  });
});
