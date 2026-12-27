import { computed, Injector, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { MarketDataService } from '@core/services/market-data.service';
import { ScriptingService } from '@core/services/scripting.service';
import type { ChartBarsRequest } from '@core/api/scripting.types';
import { SplitPanelsController } from '../../compare/split-panels.controller';
import { CandleFeedService } from '../../datafeed/candle-feed.service';
import { DailyBarsService } from '../../panels/daily-bars.service';
import { performanceTiles } from '../../panels/performance';
import { ChartAnalysisPageComponent } from './chart-analysis-page.component';
import { ChartCompareState } from './chart-compare-state';
import type { ScaleMode } from '../../chart/chart-host.component';

const H = 3_600_000;
const T = Date.UTC(2026, 8, 18, 10);

function fixture() {
  const account = signal('');
  const reader = signal('1@org');
  const allowed = signal(true);
  const pending = new Map<string, Subject<unknown>>();
  const chartBars = vi.fn(({ symbol }: ChartBarsRequest) => {
    const read = new Subject<unknown>();
    pending.set(symbol, read);
    return read;
  });
  const injector = Injector.create({
    providers: [
      { provide: MarketDataService, useValue: { listCandles: vi.fn() } },
      { provide: ScriptingService, useValue: { chartBars } },
      { provide: CandleFeedService, useClass: CandleFeedService },
      { provide: DailyBarsService, useClass: DailyBarsService },
    ],
  });
  const feed = injector.get(CandleFeedService);
  const daily = injector.get(DailyBarsService);
  const p = Object.create(ChartAnalysisPageComponent.prototype) as ChartAnalysisPageComponent;
  Object.assign(p, {
    readerIdentity: reader,
    suspendPine: vi.fn(),
    accountScope: { accountIdsKey: account },
    displayAuth: { isAuthenticated: () => true, hasPermission: allowed },
    symbol: () => 'EURUSD',
    feed,
    readability: true,
  });
  const readScope = computed(() => p['secondaryReader']());
  const select = () => p['selectCandleReader']();
  select();
  const split = new SplitPanelsController({
    readScope,
    feed,
    isSessionResolution: () => true,
    noDataMessage: () => 'No candles',
    candidates: () => [],
    mainSymbol: () => 'EURUSD',
    mainResolution: () => '120',
    hostAt: () => undefined,
    now: Date.now,
    calendarOf: () => null,
    calendarCodeOf: () => null,
    loadCalendar: async () => null,
    linkSymbol: vi.fn(),
    linkInterval: vi.fn(),
  });
  split.panels.set(
    ['GBPUSD', 'USDJPY', 'AUDUSD'].map((symbol) => ({
      id: symbol,
      symbol,
      resolution: '120',
      bars: [],
      indicators: [],
      scripts: [],
      link: 1,
    })),
  );
  const compare = new ChartCompareState({
    feed,
    readScope,
    resolution: () => '120',
    oldestBarTime: () => undefined,
    now: Date.now,
    calendarOf: () => null,
    scaleMode: () => signal<ScaleMode>('normal'),
    notify: vi.fn(),
  });
  const answer = (symbol: string, price: number) => {
    const stamp = (t: number, c: number) => ({
      t,
      tc: t + 2 * H,
      o: c,
      h: c,
      l: c,
      c,
      v: 1,
      forming: false,
    });
    pending.get(symbol)!.next({
      symbol,
      session: '0000-0000:1234567',
      timeZone: 'Etc/UTC',
      bars: [stamp(T - 400 * 24 * H, 10), stamp(T, price)],
    });
  };
  const sync = () => {
    split.syncScope();
    compare.syncScope();
  };
  return {
    account,
    reader,
    allowed,
    select,
    readScope,
    daily,
    split,
    compare,
    answer,
    chartBars,
    sync,
  };
}

describe('C39 shared candle readers', () => {
  it.each(['panel selection', 'shared feed'])(
    'keeps every loaded and pending chart when the account list fills after startup (%s)',
    async (layer) => {
      const { account, select, split, compare, daily, answer, chartBars, sync } = fixture();
      const a = split.load('GBPUSD');
      answer('GBPUSD', 11);
      await a;
      const confirmed = split.panels()[0].bars;
      const b = split.load('USDJPY'),
        c = split.load('AUDUSD');
      const comparisons = compare.loadBars(['XAUUSD', 'SPX'], '120');
      answer('XAUUSD', 14);
      const tiles = daily.daily('EURUSD');
      await Promise.resolve();
      account.set('7,8');
      // Check the controllers by themselves and with the page's shared feed selector.
      if (layer === 'shared feed') select();
      sync();
      answer('USDJPY', 12);
      answer('AUDUSD', 13);
      answer('SPX', 15);
      answer('EURUSD', 12);
      const [bars] = await Promise.all([tiles, a, b, c, comparisons]);
      expect.soft(split.panels()[0].bars).toBe(confirmed);
      expect.soft(split.panels().map((x) => x.bars.at(-1)?.close)).toEqual([11, 12, 13]);
      expect.soft(split.panels().map((x) => x.load?.kind)).toEqual(['ready', 'ready', 'ready']);
      expect
        .soft(
          Object.values(compare.bars())
            .map((rows) => rows.at(-1)?.close)
            .sort(),
        )
        .toEqual([14, 15]);
      expect.soft(compare.issue()).toBe('');
      expect.soft(performanceTiles(bars).map((t) => t.pct)).toEqual([20, 20, 20, 20, 20, 20]);
      const held = compare.bars();
      const resume = split.holdForFocus(),
        restore = compare.holdForFocus();
      split.panels.set([]);
      account.set('8');
      if (layer === 'shared feed') select();
      sync();
      resume();
      restore();
      expect(split.panels()[0].bars).toBe(confirmed);
      expect(compare.bars()).toBe(held);
      const cached = daily.daily('EURUSD');
      expect(cached).toBe(tiles);
      expect(await cached).toBe(bars);
      expect(chartBars).toHaveBeenCalledTimes(6);
    },
  );

  it('changes reader on a person or organisation switch or loss of permission', () => {
    const { reader, allowed, readScope } = fixture();
    const first = readScope();
    reader.set('2@org');
    expect(readScope()).not.toBe(first);
    const second = readScope();
    reader.set('2@other');
    expect(readScope()).not.toBe(second);
    allowed.set(false);
    expect(readScope()).toBeNull();
  });
});
