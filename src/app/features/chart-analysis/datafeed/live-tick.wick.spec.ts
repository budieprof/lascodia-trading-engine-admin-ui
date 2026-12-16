import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import type { Bar } from './candle-feed.service';
import { EPOCH_GRID } from './aggregate';
import { liveTick, tickRange, withWick } from './live-tick';
import { ChartCompareState } from '../pages/chart-analysis-page/chart-compare-state';
import { SplitPanelsController, type SplitPanelsDeps } from '../compare/split-panels.controller';

/**
 * Chart live v2 on the other series: a push's `high` / `low` (the bid range since the previous push) reaches the
 * forming bar of a compare symbol and of a split panel, by the main chart's rule — only the bar the series already had.
 */
const H = 3_600_000;
const t0 = Date.parse('2026-10-07T13:00:00Z');
const hourly = (): Bar[] => [
  { time: t0 - H, open: 1, high: 1.2, low: 0.9, close: 1.1, volume: 3 },
  { time: t0, open: 1.1, high: 1.15, low: 1.05, close: 1.12, volume: 2 },
];

describe('withWick — the push range on a series that is not the chart’s own', () => {
  it('widens the forming bar the tick moved', () => {
    const before = hourly();
    const tick = { bid: 1.13, high: 1.19, low: 1.02 };
    const out = withWick(
      before,
      liveTick(before, 1.13, t0 + 600_000, '60', null),
      tickRange(tick, 1.13),
    )!;
    expect(out[1]).toMatchObject({ time: t0, open: 1.1, high: 1.19, low: 1.02, close: 1.13 });
    expect(out[0]).toBe(before[0]);
  });

  it('widens the forming bar even when the price itself changed nothing', () => {
    const before = hourly();
    const out = withWick(before, null, { high: 1.18, low: 1.05 })!;
    expect(out[1]).toMatchObject({ high: 1.18, low: 1.05, close: 1.12 });
  });

  it('never widens a bar the tick just opened (its range may hold the closed period’s prices)', () => {
    const before = hourly();
    const opened = liveTick(before, 1.3, t0 + H + 5_000, '60', null)!;
    const out = withWick(before, opened, tickRange({ bid: 1.3, high: 1.31, low: 1.1 }, 1.3))!;
    expect(out).toBe(opened);
    expect(out[2]).toMatchObject({ open: 1.3, high: 1.3, low: 1.3, close: 1.3 });
  });

  it('keeps the plain tick result without a range (older engine, venue tick)', () => {
    const before = hourly();
    const moved = liveTick(before, 1.13, t0 + 600_000, '60', null);
    expect(withWick(before, moved, null)).toBe(moved);
    expect(withWick(before, null, null)).toBeNull();
    expect(withWick(before, null, { high: 1.14, low: 1.06 })).toBeNull(); // inside the bar: nothing to change
  });
});

describe('compare symbols and split panels take the push range', () => {
  it('a compare symbol’s forming bar gets the wick', () => {
    const state = new ChartCompareState({
      feed: { getBars: vi.fn() },
      resolution: () => '60',
      oldestBarTime: () => t0 - H,
      now: () => t0 + 600_000,
      calendarOf: () => null,
      scaleMode: () => signal('normal' as never),
      notify: vi.fn(),
    } as never);
    state.bars.set({ GBPUSD: hourly() });

    state.applyTick({ symbol: 'GBPUSD', bid: 1.13, high: 1.21, low: 1.01, timeUtc: t0 + 600_000 });

    expect(state.bars()['GBPUSD'][1]).toMatchObject({ high: 1.21, low: 1.01, close: 1.13 });
  });

  it('a venue tick moves the compare bar but brings no wick', () => {
    const state = new ChartCompareState({
      feed: { getBars: vi.fn() },
      resolution: () => '60',
      oldestBarTime: () => t0 - H,
      now: () => t0 + 600_000,
      calendarOf: () => null,
      scaleMode: () => signal('normal' as never),
      notify: vi.fn(),
    } as never);
    state.bars.set({ 'BTC-USD': hourly() });

    state.applyTick({
      symbol: 'BTC-USD',
      last: 1.13,
      high: 1.5,
      low: 0.5,
      sourceId: 'binance',
      timeUtc: t0 + 600_000,
    });

    expect(state.bars()['BTC-USD'][1]).toMatchObject({ high: 1.15, low: 1.05, close: 1.13 });
  });

  it('every split panel on the symbol gets the wick on its own bars', () => {
    const deps = {
      feed: { getBars: vi.fn(), learnSession: vi.fn(), gridOf: () => EPOCH_GRID },
      isSessionResolution: () => false,
      noDataMessage: () => '',
      candidates: () => [],
      mainSymbol: () => 'EURUSD',
      mainResolution: () => '60',
      hostAt: () => undefined,
      now: () => t0 + 600_000,
      calendarOf: () => null,
      calendarCodeOf: () => null,
      loadCalendar: () => Promise.resolve(null),
      linkSymbol: vi.fn(),
      linkInterval: vi.fn(),
    } as unknown as SplitPanelsDeps;
    const split = new SplitPanelsController(deps);
    const panel = (id: string, symbol: string) =>
      ({
        id,
        symbol,
        resolution: '60',
        bars: hourly(),
        indicators: [],
        link: 0,
        scripts: [],
      }) as never;
    split.panels.set([panel('a', 'GBPUSD'), panel('b', 'USDJPY')]);

    split.applyTick({ symbol: 'gbpusd', bid: 1.12, high: 1.16, low: 1.04, timeUtc: t0 + 600_000 });

    const [a, b] = split.panels();
    expect(a.bars[1]).toMatchObject({ high: 1.16, low: 1.04, close: 1.12 });
    expect(b.bars[1]).toMatchObject({ high: 1.15, low: 1.05, close: 1.12 }); // another symbol: untouched
  });
});
