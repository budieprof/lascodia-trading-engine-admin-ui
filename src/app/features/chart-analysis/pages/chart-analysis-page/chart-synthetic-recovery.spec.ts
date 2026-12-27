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
function setup(symbol = spread, resolution = '120', readable = true, initial: Bar[] = [held]) {
  const access = { id: 'org1', account: '7', live: true, allowed: true };
  const a = [period(T, 12), period(T + 2 * H, 14), period(T + 4 * H, 18, true)];
  const b = [period(T, 3), period(T + 3 * H, 5, true)];
  const session = (leg: string) => answer(leg, leg === 'EURUSD' ? a : b);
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
