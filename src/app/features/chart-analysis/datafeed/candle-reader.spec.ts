import { Injector, runInInjectionContext, signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { type Observable, of, Subject } from 'rxjs';
import type { PagerRequest } from '@core/api/api.types';
import type { ChartBarsRequest } from '@core/api/scripting.types';
import { MarketDataService } from '@core/services/market-data.service';
import { ScriptingService } from '@core/services/scripting.service';
import type { ScaleMode } from '../chart/chart-host.component';
import { SplitPanelsController, type SplitPanelsDeps } from '../compare/split-panels.controller';
import { ChartCompareState } from '../pages/chart-analysis-page/chart-compare-state';
import { CandleFeedService } from './candle-feed.service';
import { bucketStartFor } from './aggregate';

const t = Date.UTC(2026, 8, 18, 10);
const ratio = 'RATIO(EURUSD,GBPUSD)';
const owner = (org: string, account: string) => JSON.stringify([org, account]);
const A = owner('org1', '7');
const B = owner('org2', '7');
function fixture() {
  const state = { a: 3, b: 2, denied: false };
  const listCandles = vi.fn((req: PagerRequest): unknown => {
    const symbol = req.filter.symbol;
    if (state.denied && symbol === 'GBPUSD')
      return of({ status: false, responseCode: '-403-entitlement', message: 'No licence' });
    const close = symbol === 'EURUSD' ? state.a : state.b;
    return of({
      status: true,
      data: {
        data: [
          {
            id: 1,
            symbol,
            timeframe: 'H1',
            isClosed: true,
            timestamp: new Date(t).toISOString(),
            open: close,
            high: close,
            low: close,
            close,
            volume: 123,
          },
        ],
      },
    });
  });
  const chartBars = vi.fn((req: ChartBarsRequest): unknown => {
    const c = req.symbol === 'EURUSD' ? state.a : state.b;
    return of({
      symbol: req.symbol,
      timeframe: req.timeframe,
      session: '0000-0000:1234567',
      timeZone: 'Etc/UTC',
      firstBarMs: t,
      source: { id: 'venue', kind: 'venue', label: 'Original feed' },
      bars: [{ t, tc: t + 86400000, o: c, h: c, l: c, c, v: 1, forming: false }],
    });
  });
  const injector = Injector.create({
    providers: [
      { provide: MarketDataService, useValue: { listCandles } },
      { provide: ScriptingService, useValue: { chartBars } },
      { provide: CandleFeedService, useClass: CandleFeedService },
    ],
  });
  const feed = runInInjectionContext(injector, () => injector.get(CandleFeedService));
  const read = (resolution = '60') =>
    feed.getBars(ratio, resolution, 0, t + 3600000, 1, new AbortController().signal);
  return { feed, read, state, listCandles, chartBars };
}

describe('C39 reader changes on cached charts', () => {
  for (const resolution of ['60', '1D']) {
    it.each([
      ['org1', '8'],
      ['org2', '7'],
    ])(
      'evicts both cached ' + resolution + ' legs and their seed on switching to %s account %s',
      async (reader, account) => {
        const { feed, read, state, listCandles, chartBars } = fixture();
        const requests = resolution === '60' ? listCandles : chartBars;
        feed.selectReader('org1', '7');
        expect((await read(resolution)).bars[0].close).toBe(1.5);
        expect(feed.cachedSeries()).toBe(2);
        expect(feed.syntheticBuildOf(ratio, resolution)?.lastA).toBe(3);
        expect(feed.selectReader('org1', '7')).toBe(false);
        await read(resolution);
        expect(requests).toHaveBeenCalledTimes(2);
        state.a = 7;
        state.b = 4;
        feed.selectReader(reader, account);
        expect(feed.cachedSeries()).toBe(0);
        expect(feed.syntheticBuildOf(ratio, resolution)).toBeNull();
        expect(requests).toHaveBeenCalledTimes(2);
        expect((await read(resolution)).bars[0].close).toBe(1.75);
        expect(requests).toHaveBeenCalledTimes(4);
      },
    );
  }

  it('keeps the accepted leg prices with their bars when another build finishes before delivery', async () => {
    const { feed, read, state } = fixture();
    feed.selectReader(A);
    const current = read();
    state.a = 14;
    state.b = 4;
    const history = read();
    const first = await current;
    expect(first.bars[0].close).toBe(1.5);
    expect(feed.syntheticBuildOf(ratio, '60')?.lastB).toBe(4);
    expect(first.synthetic).toMatchObject({ lastA: 3, lastB: 2 });
    expect(first.synthetic?.bars).toBe(first.bars);
    expect((await history).synthetic).toMatchObject({ lastA: 14, lastB: 4 });
  });

  it('does not satisfy a refused leg from another reader’s cache', async () => {
    const { feed, read, state } = fixture();
    feed.selectReader(A);
    await read();
    state.denied = true;
    feed.selectReader(B);
    await expect(read()).rejects.toMatchObject({ responseCode: '-403-entitlement' });
    expect(feed.syntheticBuildOf(ratio, '60')).toBeNull();
  });

  it('retires the calendar, coverage and source on loss of access without another read', async () => {
    const { feed, read, chartBars } = fixture();
    feed.selectReader(A);
    await read('1D');
    expect(feed.sessionOf('EURUSD')).toBeTruthy();
    expect(feed.firstBarOf('EURUSD', '1D')).toBe(t);
    expect(feed.factsOf('EURUSD')?.source?.id).toBe('venue');
    feed.selectReader(null);
    expect(feed.sessionOf('EURUSD')).toBeNull();
    expect(feed.firstBarOf('EURUSD', '1D')).toBeUndefined();
    expect(feed.factsOf('EURUSD')).toBeNull();
    expect(feed.cachedSeries()).toBe(0);
    expect(chartBars).toHaveBeenCalledTimes(2);
  });

  it('does not adopt results from an unscoped caller when a guarded reader first opens', async () => {
    const { feed, read, state, listCandles } = fixture();
    await feed.getBars(ratio, '60', 0, t + 3600000, 1);
    feed.selectReader(A);
    state.a = 12;
    expect((await read()).bars[0].close).toBe(6);
    expect(listCandles).toHaveBeenCalledTimes(4);
  });

  it('drops both pending legs even on A → B → A', async () => {
    const { feed, read } = fixture();
    feed.selectReader(A);
    const old = read();
    feed.selectReader(B);
    feed.selectReader(A);
    await expect(old).rejects.toMatchObject({ name: 'AbortError' });
    expect(feed.cachedSeries()).toBe(0);
    expect(feed.syntheticBuildOf(ratio, '60')).toBeNull();
  });

  it('rejects a synthetic join after a switch between the leg reads and the join', async () => {
    const { feed, read } = fixture();
    feed.selectReader(A);
    const pending = read();
    await Promise.resolve();
    await Promise.resolve();
    feed.selectReader(B);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(feed.syntheticBuildOf(ratio, '60')).toBeNull();
  });

  it.each(['abort', 'selection'])(
    'retries the main chart’s shared trading hours after panel %s and keeps the 14:30 open',
    async (kind) => {
      const { feed, chartBars } = fixture();
      feed.selectReader(A);
      const first = new Subject<unknown>();
      const venue = {
        symbol: 'EURUSD',
        session: '0930-1600:23456',
        timeZone: 'Etc/UTC',
        source: { id: 'venue', kind: 'venue', label: 'Venue' },
        bars: [],
      };
      chartBars.mockReturnValueOnce(first).mockReturnValueOnce(of(venue));
      const panel = new AbortController();
      let active = true;
      const old = feed.learnSession('EURUSD', panel.signal, () => active);
      const main = feed.learnSession('EURUSD', new AbortController().signal, () => true);
      const other = feed.learnSession('eurusd', new AbortController().signal, () => true);
      expect(chartBars).toHaveBeenCalledTimes(1);
      if (kind === 'abort') panel.abort();
      else {
        active = false;
        first.next(venue);
      }
      expect(await old).toBeNull();
      const [a, b] = await Promise.all([main, other]);
      expect(a).toMatchObject({ session: venue.session });
      expect(b).toBe(a);
      expect(chartBars).toHaveBeenCalledTimes(2);
      expect(bucketStartFor('60', Date.UTC(2026, 8, 18, 14, 46), feed.gridOf('EURUSD'))).toBe(
        Date.UTC(2026, 8, 18, 14, 30),
      );
    },
  );

  it('drops just the cancelled waiter, and sends no retry after a reader change', async () => {
    const { feed, chartBars } = fixture();
    feed.selectReader(A);
    const first = new Subject<unknown>();
    chartBars.mockReturnValueOnce(first);
    const owner = feed.learnSession('EURUSD');
    const panel = new AbortController();
    const follower = feed.learnSession('EURUSD', panel.signal);
    panel.abort();
    expect(first.observed).toBe(true);
    first.next({ session: '0930-1600:23456', timeZone: 'Etc/UTC' });
    expect(await owner).not.toBeNull();
    expect(await follower).toBeNull();
    const next = new Subject<unknown>();
    chartBars.mockReturnValueOnce(next);
    const abort = new AbortController();
    const other = feed.learnSession('GBPUSD', abort.signal);
    const joined = feed.learnSession('GBPUSD', new AbortController().signal);
    feed.selectReader(B);
    abort.abort();
    expect(await Promise.all([other, joined])).toEqual([null, null]);
    expect(chartBars).toHaveBeenCalledTimes(2);
  });

  it('drops an old calendar lookup and gives the new scope its own lookup', async () => {
    const { feed, chartBars } = fixture();
    const old = new Subject<unknown>();
    chartBars.mockReturnValueOnce(old);
    feed.selectReader(A);
    const lost = feed.learnSession('EURUSD');
    feed.selectReader(B);
    const current = feed.learnSession('EURUSD');
    expect(chartBars).toHaveBeenCalledTimes(2);
    expect((await current)?.timeZone).toBe('Etc/UTC');
    old.next({ session: '0930-1600', timeZone: 'America/New_York' });
    expect(await lost).toBeNull();
    expect(feed.sessionOf('EURUSD')?.timeZone).toBe('Etc/UTC');
  });

  it('drops an unguarded split-panel answer and a tail at the scope boundary', async () => {
    const { feed } = fixture();
    feed.selectReader(A);
    const old = feed.getBars('EURUSD', '60', 0, t, 1);
    const tail = feed.sessionTail('GBPUSD', '1D', t);
    feed.selectReader(B);
    await expect(old).rejects.toMatchObject({ name: 'AbortError' });
    expect(await tail).toBeNull();
    expect(feed.sessionOf('GBPUSD')).toBeNull();
    expect(feed.cachedSeries()).toBe(0);
  });

  describe('reads under way when the account list fills', () => {
    const late = () => {
      const f = fixture();
      const answers: (() => void)[] = [];
      for (const read of [f.listCandles, f.chartBars]) {
        const reply = read.getMockImplementation() as (req: unknown) => Observable<unknown>;
        read.mockImplementation((req: unknown) => {
          const answer = new Subject<unknown>();
          answers.push(() => reply(req).subscribe(answer));
          return answer;
        });
      }
      f.feed.selectReader('org1', '');
      return { ...f, answer: () => answers.splice(0).forEach((send) => send()) };
    };

    it('keeps an unguarded load, a session tail and a synthetic on an account-only change', async () => {
      const { feed, answer } = late();
      const load = feed.getBars('EURUSD', '60', 0, t + 3600000, 1);
      const tail = feed.sessionTail('GBPUSD', '1D', t);
      const joined = feed.getBars(ratio, '60', 0, t + 3600000, 1);
      feed.selectReader('org1', '7');
      answer();
      expect((await load).bars).toHaveLength(1);
      expect(await tail).toHaveLength(1);
      expect((await joined).bars[0].close).toBe(1.5);
      expect(feed.syntheticBuildOf(ratio, '60')?.lastA).toBe(3);
    });

    it('drops the same reads on a change of organisation', async () => {
      const { feed, answer } = late();
      const load = feed.getBars('EURUSD', '60', 0, t + 3600000, 1);
      const tail = feed.sessionTail('GBPUSD', '1D', t);
      feed.selectReader('org2', '7');
      answer();
      await expect(load).rejects.toMatchObject({ name: 'AbortError' });
      expect(await tail).toBeNull();
    });

    it('fills a split panel and a compare series, without an error', async () => {
      const { feed, answer } = late();
      const panels = new SplitPanelsController({
        feed,
        isSessionResolution: () => false,
        noDataMessage: () => 'No data',
        hostAt: () => undefined,
      } as unknown as SplitPanelsDeps);
      panels.panels.set([
        {
          id: 'p1',
          symbol: 'GBPUSD',
          resolution: '60',
          bars: [],
          indicators: [],
          link: 0,
          scripts: [],
        },
      ]);
      const compare = new ChartCompareState({
        feed,
        resolution: () => '60',
        oldestBarTime: () => undefined,
        now: () => t,
        calendarOf: () => null,
        scaleMode: () => signal<ScaleMode>('normal'),
        notify: vi.fn(),
      });
      const loads = [panels.load('p1'), compare.loadBars(['EURUSD'], '60')];
      feed.selectReader('org1', '7');
      answer();
      await Promise.all(loads);
      expect(panels.panels()[0].load).toEqual({ kind: 'ready' });
      expect(panels.panels()[0].bars).toHaveLength(1);
      expect(compare.bars()['EURUSD']).toHaveLength(1);
    });
  });

  it('keeps a confirmed venue grid on an account-only switch, but drops all cached legs', async () => {
    const { feed, read, chartBars } = fixture();
    feed.selectReader('org1', '7');
    await read('1D');
    const calendar = feed.sessionOf('EURUSD');
    expect(calendar).not.toBeNull();
    feed.selectReader('org1', '9');
    expect(feed.sessionOf('EURUSD')).toBe(calendar);
    expect(feed.cachedSeries()).toBe(0);
    expect(feed.syntheticBuildOf(ratio, '1D')).toBeNull();
    expect(chartBars).toHaveBeenCalledTimes(2);
    feed.selectReader('org2', '9');
    expect(feed.sessionOf('EURUSD')).toBeNull();
  });

  it('rejects M1 recovery when the reader changes before the next page', async () => {
    const { feed, listCandles } = fixture();
    feed.selectReader(A);
    const now = Date.now();
    const data = Array.from({ length: 5000 }, (_, i) => ({
      symbol: 'EURUSD',
      timeframe: 'M1',
      timestamp: new Date(now - (i + 1) * 60000).toISOString(),
      open: 1,
      high: 1,
      low: 1,
      close: 1,
      volume: 1,
      isClosed: true,
    }));
    listCandles.mockReturnValueOnce(of({ status: true, data: { data } }));
    const pending = feed.minuteBarsSince(
      'EURUSD',
      now - 6000 * 60000,
      new AbortController().signal,
    );
    feed.selectReader(B);
    expect(await pending).toBeNull();
    expect(listCandles).toHaveBeenCalledTimes(1);
  });

  it('keeps legacy cached reads and latest build when no reader is installed', async () => {
    const { feed, listCandles } = fixture();
    expect(await feed.getBars(ratio, '60', 0, t, 1)).not.toHaveProperty('synthetic');
    await feed.getBars(ratio, '60', 0, t, 1);
    expect(listCandles).toHaveBeenCalledTimes(2);
    expect(feed.syntheticBuildOf(ratio, '60')?.lastB).toBe(2);
  });
});
