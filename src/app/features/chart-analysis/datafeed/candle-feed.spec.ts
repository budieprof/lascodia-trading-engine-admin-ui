import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import type { CandleDto } from '@core/api/api.types';
import type { ChartBarDto, ChartBarsRequest } from '@core/api/scripting.types';
import { MarketDataService } from '@core/services/market-data.service';
import { ScriptingApiError, ScriptingService } from '@core/services/scripting.service';
import {
  CandleFeedService,
  MAX_CACHED_SERIES,
  normaliseRows,
  toBar,
  toSessionBar,
} from './candle-feed.service';

function row(iso: string, o: number, h: number, l: number, c: number, v = 1): CandleDto {
  return {
    id: 0,
    symbol: 'EURUSD',
    timeframe: 'H1',
    open: o,
    high: h,
    low: l,
    close: c,
    volume: v,
    timestamp: iso,
    isClosed: true,
  };
}

describe('normaliseRows', () => {
  // The engine pages candles newest-first. Everything downstream assumes
  // ascending, and the failure mode is an inverted candle rather than an error.
  const descendingPage = [
    row('2026-09-18T12:00:00Z', 3, 3.5, 2.9, 3.2),
    row('2026-09-18T11:00:00Z', 2, 2.5, 1.9, 2.2),
    row('2026-09-18T10:00:00Z', 1, 1.5, 0.9, 1.2),
  ];

  it('flips a newest-first page into ascending bars', () => {
    const bars = normaliseRows(descendingPage, '60');
    expect(bars.map((b) => b.time)).toEqual([
      Date.parse('2026-09-18T10:00:00Z'),
      Date.parse('2026-09-18T11:00:00Z'),
      Date.parse('2026-09-18T12:00:00Z'),
    ]);
    expect(bars[0].open).toBe(1);
    expect(bars[2].close).toBe(3.2);
  });

  it('takes open from the OLDEST bar when aggregating a descending page', () => {
    // Guards the inversion directly: with a descending page fed straight to
    // aggregation, open and close swap and high/low still look plausible.
    const m15 = descendingPage.map((r) => ({ ...r, timeframe: 'M15' }));
    const [bar] = normaliseRows(
      [
        { ...m15[2], timestamp: '2026-09-18T10:15:00Z' },
        { ...m15[1], timestamp: '2026-09-18T10:00:00Z' },
      ],
      '30',
    );
    expect(bar.open).toBe(2); // the 10:00 bar's open
    expect(bar.close).toBe(1.2); // the 10:15 bar's close
  });

  it('returns nothing for an empty page', () => {
    expect(normaliseRows([], '60')).toEqual([]);
  });

  it('drops rows whose timestamp will not parse rather than emitting NaN times', () => {
    // A NaN bar time makes the library reject the whole batch silently.
    const bars = normaliseRows(
      [row('nonsense', 1, 1, 1, 1), row('2026-09-18T10:00:00Z', 2, 2, 2, 2)],
      '60',
    );
    expect(bars).toHaveLength(1);
    expect(Number.isFinite(bars[0].time)).toBe(true);
  });

  it('returns nothing for an unsupported resolution', () => {
    expect(normaliseRows(descendingPage, '30S')).toEqual([]);
  });
});

describe('toBar', () => {
  it('maps the DTO onto TradingView bar fields with an epoch-ms time', () => {
    expect(toBar(row('2026-09-18T10:00:00Z', 1, 2, 0.5, 1.5, 42))).toEqual({
      time: Date.parse('2026-09-18T10:00:00Z'),
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 42,
    });
  });
});

// ── The session grid: 2h, 4h, 1D, 1W and 1M from scripting/chart-bars ────────────────────────────

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Wednesday 7 Oct 2026, 14:20 UTC; New York on EDT, so sessions roll at 21:00 UTC. */
const NOW = Date.UTC(2026, 9, 7, 14, 20);
/** Wednesday's session opened on Tuesday at 21:00 UTC. */
const WED = Date.UTC(2026, 9, 6, 21);

/** Session days as the engine sends them, ascending: `n` closed ones before the forming one. */
function sessions(n: number, forming = true): ChartBarDto[] {
  const out: ChartBarDto[] = [];
  for (let i = n; i >= 0; i--) {
    const t = WED - i * DAY;
    out.push({ t, tc: t + DAY, o: 1.17, h: 1.172, l: 1.168, c: 1.171, v: 10, forming: false });
  }
  out[out.length - 1].forming = forming;
  return out;
}

function makeFeed(answer: (req: ChartBarsRequest) => ChartBarDto[] | Error) {
  const chartBars = vi.fn((req: ChartBarsRequest) => {
    const a = answer(req);
    return a instanceof Error
      ? throwError(() => a)
      : of({
          symbol: req.symbol,
          timeframe: req.timeframe,
          session: '1700-1700:23456',
          timeZone: 'America/New_York',
          bars: a,
        });
  });
  const listCandles = vi.fn(() =>
    of({
      status: true,
      message: null,
      responseCode: '00',
      data: { data: [row('2026-10-07T13:00:00Z', 1, 1, 1, 1)], totalItems: 1 },
    }),
  );
  const injector = Injector.create({
    providers: [
      { provide: ScriptingService, useValue: { chartBars } },
      { provide: MarketDataService, useValue: { listCandles } },
      { provide: CandleFeedService, useClass: CandleFeedService },
    ],
  });
  const feed = runInInjectionContext(injector, () => injector.get(CandleFeedService));
  return { feed, chartBars, listCandles };
}

describe('CandleFeedService — resolution routing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('serves 2h, 4h, 1D, 1W and 1M from the session grid, never the stored H4/D1', async () => {
    for (const r of ['120', '240', '1D', '1W', '1M']) {
      const { feed, chartBars, listCandles } = makeFeed(() => sessions(3));
      await feed.getBars('EURUSD', r, 0, Date.now(), 1500);
      expect(listCandles, r).not.toHaveBeenCalled();
      expect(chartBars.mock.calls[0][0], r).toEqual({
        symbol: 'EURUSD',
        timeframe: r, // Pine timeframe strings
        to: null,
        count: 1500,
        includeForming: true,
      });
    }
  });

  it('keeps 1m … 1h on the stored candles, with the nested filter', async () => {
    for (const r of ['1', '5', '15', '30', '60']) {
      const { feed, chartBars, listCandles } = makeFeed(() => sessions(3));
      await feed.getBars('EURUSD', r, 0, Date.now(), 100);
      expect(chartBars, r).not.toHaveBeenCalled();
      expect((listCandles.mock.calls[0] as unknown[])[0], r).toMatchObject({
        filter: { symbol: 'EURUSD' },
      });
    }
  });

  it('a window ending now comes with the forming period, and every bar with its close', async () => {
    const { feed } = makeFeed(() => sessions(3));
    const { bars, noData } = await feed.getBars('EURUSD', '1D', 0, Date.now(), 1500);
    expect(noData).toBe(false);
    expect(bars.map((b) => b.time)).toEqual([WED - 3 * DAY, WED - 2 * DAY, WED - DAY, WED]);
    expect(bars.every((b) => b.closeTime === b.time + DAY)).toBe(true);
    expect(bars.some((b) => 'forming' in b)).toBe(false);
  });

  it('keeps a period that opened after a browser clock running behind the engine’s', async () => {
    const { feed } = makeFeed(() => sessions(1));
    // The browser is 2 s behind: the engine's newest open is "after" its now.
    vi.setSystemTime(WED - 2_000);
    const { bars } = await feed.getBars('EURUSD', '1D', 0, Date.now(), 1500);
    expect(bars.at(-1)?.time).toBe(WED);
  });

  it('rejects when the engine refuses, rather than reporting an empty chart', async () => {
    const { feed } = makeFeed(() => new ScriptingApiError('Unknown symbol', '-14'));
    await expect(feed.getBars('XXXYYY', '240', 0, Date.now(), 1500)).rejects.toMatchObject({
      message: 'Unknown symbol',
    });
  });

  it('reads an empty answer as no data', async () => {
    const { feed } = makeFeed(() => []);
    expect(await feed.getBars('EURUSD', '1W', 0, Date.now(), 1500)).toEqual({
      bars: [],
      noData: true,
    });
  });
});

describe('CandleFeedService — session-grid paging and cache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('pages back with the endpoint’s exclusive `to`: the bars opening before the oldest held', async () => {
    const { feed, chartBars } = makeFeed((req) =>
      sessions(30, false)
        .filter((b) => req.to === null || b.t < (req.to as number))
        .slice(-10),
    );
    const oldest = WED - 5 * DAY;
    const { bars } = await feed.getBars('EURUSD', '1D', 0, oldest - 1, 10);
    expect(chartBars.mock.calls[0][0]).toEqual({
      symbol: 'EURUSD',
      timeframe: '1D',
      to: oldest,
      count: 10,
      includeForming: false,
    });
    expect(bars).toHaveLength(10);
    expect(bars.at(-1)?.time).toBe(oldest - DAY); // the bar right before — none skipped
  });

  it('serves a window the cache covers without asking again; a live window always asks', async () => {
    const { feed, chartBars } = makeFeed(() => sessions(30));
    await feed.getBars('EURUSD', '240', 0, Date.now(), 1500);
    expect(chartBars).toHaveBeenCalledTimes(1);
    // An older window the live load already holds.
    const older = await feed.getBars('EURUSD', '240', WED - 20 * DAY, WED - 10 * DAY, 5);
    expect(chartBars).toHaveBeenCalledTimes(1);
    expect(older.bars[0].time).toBe(WED - 20 * DAY);
    expect(older.bars.at(-1)?.time).toBe(WED - 10 * DAY);
    await feed.getBars('EURUSD', '240', 0, Date.now(), 1500);
    expect(chartBars).toHaveBeenCalledTimes(2);
    // Invalidation drops it.
    feed.invalidate('EURUSD', '240');
    await feed.getBars('EURUSD', '240', WED - 20 * DAY, WED - 10 * DAY, 5);
    expect(chartBars).toHaveBeenCalledTimes(3);
  });

  it('reports current session access refusals only on an enabled recovery read', async () => {
    const { feed, chartBars } = makeFeed(() => sessions(2));
    const denied = new ScriptingApiError('No licence', '-403-entitlement');
    chartBars.mockReturnValue(throwError(() => denied) as never);
    await expect(feed.sessionTail('EURUSD', '240', WED, new AbortController().signal)).rejects.toBe(
      denied,
    );
    expect(await feed.sessionTail('EURUSD', '240', WED)).toBeNull();
    chartBars.mockReturnValue(throwError(() => new Error('offline')) as never);
    expect(await feed.sessionTail('EURUSD', '240', WED, new AbortController().signal)).toBeNull();
  });

  it.each(['metadata', 'tail', 'history'])(
    'checks current selection before %s cache writes even before the abort effect runs',
    async (kind) => {
      const { feed, chartBars } = makeFeed(() => sessions(30));
      const signal = new AbortController().signal;
      let selected = true;
      const current = () => selected;
      const pending =
        kind === 'metadata'
          ? feed.learnSession('EURUSD', signal, current)
          : kind === 'tail'
            ? feed.sessionTail('EURUSD', '240', WED, signal, current)
            : feed.getBars('EURUSD', '240', 0, NOW, 100, signal, current).catch(() => null);
      selected = false;
      expect(await pending).toBeNull();
      expect(signal.aborted).toBe(false);
      expect(feed.sessionOf('EURUSD')).toBeNull();
      expect(feed.factsOf('EURUSD')).toBeNull();
      await feed.getBars('EURUSD', '240', WED - 20 * DAY, WED - 10 * DAY, 5);
      expect(chartBars).toHaveBeenCalledTimes(2);
    },
  );

  it('a cancelled session tail cannot seed the next selection’s calendar or cache', async () => {
    const { feed, chartBars } = makeFeed(() => sessions(30));
    const abort = new AbortController();
    const old = feed.sessionTail('EURUSD', '240', WED, abort.signal);
    abort.abort();
    expect(await old).toBeNull();
    expect(feed.sessionOf('EURUSD')).toBeNull();
    await feed.getBars('EURUSD', '240', WED - 20 * DAY, WED - 10 * DAY, 5);
    expect(chartBars).toHaveBeenCalledTimes(2);
  });

  it('sessionTail asks for the newest bars — enough to reach the held one — with the forming flag', async () => {
    const { feed, chartBars } = makeFeed(() => sessions(2));
    const tail = await feed.sessionTail('EURUSD', '1D', WED);
    expect(chartBars.mock.calls[0][0]).toEqual({
      symbol: 'EURUSD',
      timeframe: '1D',
      to: null,
      count: 3,
      includeForming: true,
    });
    expect(tail?.map((b) => b.forming)).toEqual([false, false, true]);
    // Two days away (a weekend, a sleeping laptop): it reaches back over them.
    await feed.sessionTail('EURUSD', '1D', WED - 2 * DAY);
    expect(chartBars.mock.calls[1][0].count).toBe(5);
  });

  it('sessionTail is null on a failure, and for a stored-grid resolution', async () => {
    const { feed } = makeFeed(() => new Error('down'));
    expect(await feed.sessionTail('EURUSD', '240', WED)).toBeNull();
    expect(await feed.sessionTail('EURUSD', '60', WED)).toBeNull();
  });
});

describe('CandleFeedService — the symbol’s session', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  const FX = { session: '1700-1700:23456', timeZone: 'America/New_York' };

  it('keeps the session every session-grid load reports, per symbol', async () => {
    const { feed } = makeFeed(() => sessions(3));
    expect(feed.sessionOf('EURUSD')).toBeNull();
    await feed.getBars('EURUSD', '240', 0, Date.now(), 1500);
    expect(feed.sessionOf('EURUSD')).toEqual(FX);
    expect(feed.sessionOf('eurusd')).toEqual(FX);
    expect(feed.sessionOf('GBPUSD')).toBeNull();
  });

  it('a cancelled metadata read cannot replace a new session or its in-flight lookup', async () => {
    const { feed, chartBars } = makeFeed(() => sessions(0, false));
    const first = new Subject<never>();
    chartBars.mockReturnValueOnce(first as never);
    const abort = new AbortController();
    const old = feed.learnSession('EURUSD', abort.signal);
    expect(first.observed).toBe(true);
    abort.abort();
    expect(first.observed).toBe(false);
    const current = feed.learnSession('EURUSD', new AbortController().signal);
    expect(await old).toBeNull();
    expect(await current).toEqual(FX);
    expect(feed.sessionOf('EURUSD')).toEqual(FX);
    expect(chartBars).toHaveBeenCalledTimes(2);
  });

  it('does not cache a resolved session-grid answer cancelled before the continuation', async () => {
    const { feed } = makeFeed(() => sessions(2));
    const abort = new AbortController();
    const old = feed.getBars('EURUSD', '240', 0, NOW, 100, abort.signal);
    abort.abort();
    await expect(old).rejects.toThrow();
    expect(feed.sessionOf('EURUSD')).toBeNull();
  });

  it('a stored-grid chart learns it with one small request, once per symbol', async () => {
    const { feed, chartBars } = makeFeed(() => sessions(0, false));
    const [a, b] = await Promise.all([feed.learnSession('EURUSD'), feed.learnSession('EURUSD')]);
    expect(a).toEqual(FX);
    expect(b).toEqual(FX);
    expect(chartBars).toHaveBeenCalledTimes(1);
    expect(chartBars.mock.calls[0][0]).toEqual({
      symbol: 'EURUSD',
      timeframe: '1D',
      count: 1,
      includeForming: false,
    });
    await feed.learnSession('EURUSD');
    expect(chartBars).toHaveBeenCalledTimes(1);
    // Nothing of it went into the bar cache: the chart's own daily load still asks.
    await feed.getBars('EURUSD', '1D', WED - 2 * DAY, WED - DAY, 1);
    expect(chartBars).toHaveBeenCalledTimes(2);
  });

  it('a failure is not remembered: the next ask tries again', async () => {
    let down = true;
    const { feed, chartBars } = makeFeed(() => (down ? new Error('down') : sessions(0, false)));
    expect(await feed.learnSession('EURUSD')).toBeNull();
    down = false;
    expect(await feed.learnSession('EURUSD')).toEqual(FX);
    expect(chartBars).toHaveBeenCalledTimes(2);
  });

  it('an answer without a session leaves the symbol on UTC days', async () => {
    const { feed, chartBars } = makeFeed(() => sessions(0, false));
    chartBars.mockImplementation((req: ChartBarsRequest) =>
      of({ symbol: req.symbol, timeframe: req.timeframe, session: '', timeZone: '', bars: [] }),
    );
    expect(await feed.learnSession('BTCUSD')).toBeNull();
    expect(feed.sessionOf('BTCUSD')).toBeNull();
  });
});

describe('toSessionBar', () => {
  it('keeps the engine’s close, and invents none when it sent none', () => {
    const dto: ChartBarDto = {
      t: WED,
      tc: WED + DAY,
      o: 1,
      h: 2,
      l: 0.5,
      c: 1.5,
      v: 7,
      forming: true,
    };
    expect(toSessionBar(dto)).toEqual({
      time: WED,
      closeTime: WED + DAY,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 7,
      forming: true,
    });
    expect('closeTime' in toSessionBar({ ...dto, tc: Number.NaN })).toBe(false);
  });
});

describe('CandleFeedService — the stored grid reports failures (CC-14) and forgets old series (CC-24)', () => {
  function storedFeed(listCandles: () => unknown) {
    const injector = Injector.create({
      providers: [
        { provide: ScriptingService, useValue: { chartBars: vi.fn() } },
        { provide: MarketDataService, useValue: { listCandles: vi.fn(listCandles) } },
        { provide: CandleFeedService, useClass: CandleFeedService },
      ],
    });
    return runInInjectionContext(injector, () => injector.get(CandleFeedService));
  }

  it.each([
    { responseCode: '-403-entitlement', message: 'No licence' },
    { responseCode: '-401' },
    { status: 403 },
  ])('keeps a stored refusal for the active history page and M1 poll %j', async (denied) => {
    const feed = storedFeed(() =>
      'status' in denied ? throwError(() => denied) : of({ status: false, ...denied }),
    );
    const signal = new AbortController().signal;
    await expect(feed.minuteBarsSince('EURUSD', Date.now() - 60_000, signal)).rejects.toMatchObject(
      denied,
    );
    await expect(feed.getBars('EURUSD', '60', 0, Date.now(), 100, signal)).rejects.toMatchObject(
      denied,
    );
    expect(await feed.minuteBarsSince('EURUSD', Date.now() - 60_000)).toBeNull();
  });

  it('counts each closed M1 instant once and keeps recorded volume and spread on recovery', async () => {
    const time = Math.floor(Date.now() / 60000) * 60000 - 180000;
    const first = {
      ...row(new Date(time).toISOString(), 1.111111, 1.2, 1, 1.19, 1.25),
      timeframe: 'M1',
      spreadPoints: 4,
    };
    const second = { ...first, timestamp: new Date(time + 60000).toISOString(), volume: 3.75 };
    const rows = [
      { ...second, timestamp: new Date(time + 120000).toISOString(), isClosed: false },
      second,
      first,
      { ...first, id: 2 },
    ];
    const feed = storedFeed(() => of({ status: true, data: { data: rows } }));
    const recovery = await feed.minuteBarsSince('EURUSD', time, new AbortController().signal);
    expect(recovery).toEqual([toBar(first), toBar(second)]);
    expect(await feed.minuteBarsSince('EURUSD', time)).toHaveLength(4);
  });

  it.each([
    'wrong symbol',
    'wrong interval',
    'disagreeing prices',
    'different volume',
    'different spread',
  ])('leaves recovery pending a clean M1 window on %s', async (kind) => {
    const time = Date.now() - 180000;
    const first = {
      ...row(new Date(time).toISOString(), 1.111111, 1.2, 1, 1.19, 1.25),
      timeframe: 'M1',
      spreadPoints: 4,
    };
    const second = { ...first, id: 2 };
    if (kind === 'wrong symbol') second.symbol = 'GBPUSD';
    if (kind === 'wrong interval') second.timeframe = 'M5';
    if (kind === 'disagreeing prices') second.close = 1.18;
    if (kind === 'different volume') second.volume = 2;
    if (kind === 'different spread') second.spreadPoints = 3;
    const feed = storedFeed(() => of({ status: true, data: { data: [first, second] } }));
    expect(await feed.minuteBarsSince('EURUSD', time, new AbortController().signal)).toBeNull();
  });

  it('does not cache a resolved historical page for a different selection', async () => {
    const list = vi.fn(() =>
      of({ status: true, data: { data: [row('2026-09-18T10:00:00Z', 1, 1.5, 0.9, 1.2)] } }),
    );
    const feed = storedFeed(list);
    const to = Date.parse('2026-09-18T11:00:00Z');
    let selected = true;
    const pending = feed.getBars(
      'EURUSD',
      '60',
      0,
      to,
      1,
      new AbortController().signal,
      () => selected,
    );
    selected = false;
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await feed.getBars('EURUSD', '60', 0, to, 1);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('tests for a truncated page before removing duplicate minutes', async () => {
    const first = {
      ...row(new Date(Date.now() - 60000).toISOString(), 1.12, 1.2, 1, 1.19, 1.25),
      timeframe: 'M1',
    };
    const feed = storedFeed(() => of({ status: true, data: { data: Array(20).fill(first) } }));
    expect(
      await feed.minuteBarsSince('EURUSD', Date.now() - 120000, new AbortController().signal),
    ).toBeNull();
  });

  it('unsubscribes from a cancelled recovery poll before it can deliver M1 rows', async () => {
    const rows = new Subject<unknown>();
    const feed = storedFeed(() => rows);
    const abort = new AbortController();
    const pending = feed.minuteBarsSince('EURUSD', Date.now() - 60_000, abort.signal);
    expect(rows.observed).toBe(true);
    abort.abort();
    expect(rows.observed).toBe(false);
    expect(await pending).toBeNull();
  });

  it('releases a pending stored read and preserves the entitlement envelope on an enabled refusal', async () => {
    const rows = new Subject<unknown>();
    const feed = storedFeed(() => rows);
    const abort = new AbortController();
    const old = feed.getBars('EURUSD', '60', 0, Date.now(), 100, abort.signal);
    expect(rows.observed).toBe(true);
    abort.abort();
    await expect(old).rejects.toThrow();
    expect(rows.observed).toBe(false);
    const denied = { status: false, responseCode: '-403-entitlement', message: 'No licence' };
    const refused = storedFeed(() => of(denied));
    await expect(
      refused.getBars('EURUSD', '60', 0, Date.now(), 100, new AbortController().signal),
    ).rejects.toEqual(denied);
    await expect(refused.getBars('EURUSD', '60', 0, Date.now(), 100)).rejects.toThrow('No licence');
  });

  it('rejects when the engine cannot be reached — not "no candles stored"', async () => {
    const feed = storedFeed(() =>
      throwError(() => new Error('Http failure response: 0 Unknown Error')),
    );
    await expect(feed.getBars('EURUSD', '60', 0, Date.now(), 100)).rejects.toMatchObject({
      message: 'Http failure response: 0 Unknown Error',
    });
  });

  it('rejects when the engine refuses, with its message', async () => {
    const feed = storedFeed(() =>
      of({ status: false, message: 'not stored by the engine', data: null }),
    );
    await expect(feed.getBars('EURUSD', '60', 0, Date.now(), 100)).rejects.toMatchObject({
      message: 'not stored by the engine',
    });
  });

  it('an empty answer is still "no data"', async () => {
    const feed = storedFeed(() => of({ status: true, data: { data: [] } }));
    expect(await feed.getBars('EURUSD', '60', 0, Date.now(), 100)).toEqual({
      bars: [],
      noData: true,
    });
  });

  it('UD03: two loads that do not touch never answer the gap between them', async () => {
    const page = (iso: string[]) =>
      of({ status: true, data: { data: iso.map((t) => row(t, 1, 1, 1, 1)) } });
    const listCandles = vi
      .fn()
      .mockReturnValueOnce(page(['2026-03-02T11:00:00Z', '2026-03-02T10:00:00Z']))
      .mockReturnValueOnce(page(['2026-10-07T13:00:00Z', '2026-10-07T12:00:00Z']))
      .mockReturnValue(page(['2026-06-01T10:00:00Z', '2026-06-01T09:00:00Z']));
    const feed = storedFeed(listCandles);
    await feed.getBars('EURUSD', '60', 0, Date.parse('2026-03-02T11:00:00Z'), 2);
    await feed.getBars('EURUSD', '60', 0, Date.parse('2026-10-07T13:00:00Z'), 2);
    // March is held: served without asking.
    await feed.getBars('EURUSD', '60', 0, Date.parse('2026-03-02T11:00:00Z'), 2);
    expect(listCandles).toHaveBeenCalledTimes(2);
    // June lies between the two loads: asked for, not answered from the cache with March's bars.
    const june = await feed.getBars('EURUSD', '60', 0, Date.parse('2026-06-01T10:00:00Z'), 2);
    expect(listCandles).toHaveBeenCalledTimes(3);
    expect(june.bars.map((b) => new Date(b.time).toISOString())).toEqual([
      '2026-06-01T09:00:00.000Z',
      '2026-06-01T10:00:00.000Z',
    ]);
  });

  it(`keeps at most ${MAX_CACHED_SERIES} series, dropping the least recently used`, async () => {
    const listCandles = vi.fn(() =>
      of({ status: true, data: { data: [row('2026-10-07T13:00:00Z', 1, 1, 1, 1)] } }),
    );
    const feed = storedFeed(listCandles);
    for (let i = 0; i <= MAX_CACHED_SERIES; i++)
      await feed.getBars(`SYM${i}`, '60', 0, Date.now(), 1);
    expect(feed.cachedSeries()).toBe(MAX_CACHED_SERIES);
    // A window the cache covers is served from it for a series still held …
    const at = Date.parse('2026-10-07T13:00:00Z');
    const calls = listCandles.mock.calls.length;
    await feed.getBars(`SYM${MAX_CACHED_SERIES}`, '60', at, at, 1);
    expect(listCandles.mock.calls.length).toBe(calls);
    // … and asked for again for SYM0, the least recently used, which was dropped.
    await feed.getBars('SYM0', '60', at, at, 1);
    expect(listCandles.mock.calls.length).toBe(calls + 1);
  });
});

describe('CandleFeedService — the engine is the session authority (UD01) + C1 facts', () => {
  function sessionFeed(chartBars: ReturnType<typeof vi.fn>) {
    const injector = Injector.create({
      providers: [
        { provide: ScriptingService, useValue: { chartBars } },
        { provide: MarketDataService, useValue: { listCandles: vi.fn() } },
        { provide: CandleFeedService, useClass: CandleFeedService },
      ],
    });
    return runInInjectionContext(injector, () => injector.get(CandleFeedService));
  }

  it('keeps the session chart-bars reports — a CFD’s pre/post periods too — and never asks for a calendar', async () => {
    const chartBars = vi.fn(() =>
      of({
        session: '0400-0930,0930-1600,1600-2000:23456',
        timeZone: 'America/New_York',
        bars: [],
      }),
    );
    const feed = sessionFeed(chartBars);
    await feed.learnSession('AAPL');
    expect(feed.sessionOf('AAPL')).toEqual({
      session: '0400-0930,0930-1600,1600-2000:23456',
      timeZone: 'America/New_York',
    });
    // FX exactly as before: no closures key, no facts from an engine before C1.
    chartBars.mockReturnValueOnce(
      of({ session: '1700-1700:23456', timeZone: 'America/New_York', bars: [] }),
    );
    await feed.learnSession('EURUSD');
    expect(feed.sessionOf('EURUSD')).toEqual({
      session: '1700-1700:23456',
      timeZone: 'America/New_York',
    });
    expect(feed.factsOf('EURUSD')).toBeNull();
  });

  it('remembers C1 closures (merged across answers), facts and the first stored bar', async () => {
    const thanksgiving = { fromMs: 1, toMs: 2, kind: 'Holiday', label: 'Thanksgiving' };
    const early = { fromMs: 5, toMs: 6, kind: 'EarlyClose', label: 'Early close' };
    const answer = (closures: unknown[]) =>
      of({
        session: '0930-1600:23456',
        timeZone: 'America/New_York',
        bars: [],
        assetClass: 'Equity',
        calendarCode: 'nyse',
        volumeKind: 'shares',
        source: { id: 'mt5', kind: 'mt5', label: 'MT5 broker feed' },
        closures,
        firstBarMs: 1_700_000_000_000,
        adjustment: 'splits',
      });
    const chartBars = vi.fn(() => answer([thanksgiving]));
    const feed = sessionFeed(chartBars);
    await feed.learnSession('AAPL');
    expect(feed.sessionOf('AAPL')?.closures).toEqual([thanksgiving]);
    expect(feed.factsOf('AAPL')).toEqual({
      assetClass: 'Equity',
      calendarCode: 'nyse',
      volumeKind: 'shares',
      source: { id: 'mt5', kind: 'mt5', label: 'MT5 broker feed' },
      adjustment: 'splits',
    });
    expect(feed.firstBarOf('AAPL', '1D')).toBe(1_700_000_000_000);
    expect(feed.firstBarOf('AAPL', '60')).toBeUndefined();
    chartBars.mockReturnValueOnce(answer([thanksgiving, early]));
    await feed.sessionTail('AAPL', '240', Date.now() - 3_600_000);
    expect(feed.sessionOf('AAPL')?.closures).toEqual([thanksgiving, early]);
    expect(feed.firstBarOf('AAPL', '240')).toBe(1_700_000_000_000);
  });

  it('UD02: stores-grid buckets on the calendar only for a venue source off the UTC clock', async () => {
    const answer = (session: string, timeZone: string, kind: string) =>
      of({
        session,
        timeZone,
        bars: [],
        source: { id: kind === 'mt5' ? 'mt5' : 'eq-x', kind, label: 'x' },
      });
    const chartBars = vi.fn((req: ChartBarsRequest) =>
      req.symbol === 'AAPL'
        ? answer('0400-0930,0930-1600,1600-2000:23456', 'America/New_York', 'mt5')
        : req.symbol === 'MSFT'
          ? answer('0930-1600:23456', 'America/New_York', 'venue')
          : answer('0000-0000:1234567', 'Etc/UTC', 'venue'),
    );
    const feed = sessionFeed(chartBars);
    expect(feed.gridOf('MSFT').kind).toBe('epoch'); // not known yet
    await Promise.all(['AAPL', 'MSFT', 'BTC-USD'].map((s) => feed.learnSession(s)));
    expect(feed.gridOf('AAPL').kind).toBe('epoch'); // MT5 CFD: the broker's hourly bars
    expect(feed.gridOf('MSFT').kind).toBe('session');
    expect(feed.gridOf('BTC-USD').kind).toBe('epoch'); // 24x7 = the UTC clock
    expect(feed.gridOf('EURUSD').kind).toBe('epoch');
  });
});
