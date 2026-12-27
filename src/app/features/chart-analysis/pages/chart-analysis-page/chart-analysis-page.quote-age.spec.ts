import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';

import { FeedAgeClock } from '../../datafeed/feed-age';
import { quoteClientMs } from '../../datafeed/live-tick';
import { ChartAnalysisPageComponent } from './chart-analysis-page.component';

// P1-E review 2 M5: the live quote's age is the tick's own time on this browser's clock (built from the page's
// prototype, as the other page specs do).

type Page = any;

function page(skewMs: number) {
  const p = Object.create(ChartAnalysisPageComponent.prototype) as Page;
  Object.assign(p, {
    session: { applyPrice: vi.fn() },
    synthetic: () => null,
    symbol: () => 'EURUSD',
    serverClock: { now: () => Date.now() + skewMs, skewMs: () => skewMs },
    liveAt: signal<number | null>(null),
    liveQuote: signal<unknown>(null),
    prices: signal<Record<string, { bid: number; prev: number }>>({}),
    priceStamps: new Map(),
    feedAge: new FeedAgeClock(),
  });
  return p;
}

describe('live quote age (P1-E review 2 M5)', () => {
  it('stamps the quote with the tick time moved onto the client clock, not the receive time', () => {
    const p = page(2_000);
    const serverNow = Date.now() + 2_000;
    // Priced 7 s ago on the server's clock, received now.
    p.applyTick({ symbol: 'EURUSD', bid: 1.1, ask: 1.1001, timeUtc: serverNow - 7_000 });
    const q = p.liveQuote() as { at: number };
    expect(Date.now() - q.at).toBeGreaterThanOrEqual(6_900);
    expect(Date.now() - q.at).toBeLessThan(7_500);
  });

  it('gives a tick without a time no age (live editing then treats the quote as stale)', () => {
    const p = page(0);
    p.applyTick({ symbol: 'EURUSD', bid: 1.1, ask: 1.1001 });
    expect((p.liveQuote() as { at?: number }).at).toBeUndefined();
  });

  it('keeps apart a tick without a time and one whose time is ahead of our clock', () => {
    const p = page(0);
    p.applyTick({ symbol: 'EURUSD', bid: 1.1, ask: 1.1001 });
    expect(p.liveQuote().ahead).toBeUndefined();
    p.applyTick({ symbol: 'EURUSD', bid: 1.2, ask: 1.2001, timeUtc: Date.now() + 60_000 });
    expect(p.liveQuote()).toMatchObject({ bid: 1.2, ahead: true });
    expect(p.liveQuote().at).toBeUndefined();
  });

  it.each([true, false])('never goes back to an older price (readability %s)', (readability) => {
    const p = page(0);
    Object.assign(p, { readability, liveSourceId: signal(null), quoteDelay: signal(null) });
    const now = Date.now();
    const push = (bid: number, age: number) =>
      p.applyTick({ symbol: 'EURUSD', bid, ask: bid + 0.0001, timeUtc: now - age });
    push(1.1, 1_000);
    push(1.2, 1_001);
    expect(p.liveQuote().bid).toBe(1.1);
    // The same instant: the one that arrived last.
    push(1.3, 1_000);
    expect(p.liveQuote().bid).toBe(1.3);
    push(1.4, 500);
    expect(p.liveQuote()).toMatchObject({ bid: 1.4, at: now - 500 });
    // Another symbol: its first price counts, however old.
    p.liveQuote.set(null);
    push(1.5, 30_000);
    expect(p.liveQuote().bid).toBe(1.5);
  });

  it('the watchlist price never goes back either, symbol by symbol', () => {
    const p = page(0);
    const now = Date.now();
    const push = (symbol: string, bid: number, timeUtc?: number) =>
      p.recordQuote({ symbol, bid, timeUtc });
    push('EURUSD', 1.1, now - 1_000);
    push('EURUSD', 1.2, now - 1_001);
    push('EURUSD', 1.25);
    expect(p.prices()).toEqual({ EURUSD: { bid: 1.1, prev: 1.1 } });
    push('GBPUSD', 1.3, now - 60_000);
    push('EURUSD', 1.4, now - 1_000);
    expect(p.prices()).toEqual({
      EURUSD: { bid: 1.4, prev: 1.1 },
      GBPUSD: { bid: 1.3, prev: 1.3 },
    });
    // The list shows no age: once its price is old, the one that arrives counts, also from a clock that stepped back.
    push('GBPUSD', 1.31, now - 90_000);
    expect(p.prices().GBPUSD.bid).toBe(1.31);
  });

  it('does not compare the clocks of two feeds: the first price of another feed counts', () => {
    const p = page(0);
    const now = Date.now();
    const push = (bid: number, age: number, sourceId?: string) => {
      const tick = { symbol: 'EURUSD', bid, ask: bid + 0.0001, timeUtc: now - age, sourceId };
      p.applyTick(tick);
      p.recordQuote(tick);
    };
    const shown = () => [p.liveQuote().bid, p.prices().EURUSD.bid];
    push(1.1, 100, 'feed-a');
    push(1.2, 3_000, 'Feed-A ');
    expect(shown()).toEqual([1.1, 1.1]);
    push(1.3, 3_000, 'feed-b');
    expect(shown()).toEqual([1.3, 1.3]);
    push(1.4, 4_000, 'feed-b');
    expect(shown()).toEqual([1.3, 1.3]);
    // No source and "mt5" are the same feed.
    push(1.5, 3_500);
    push(1.6, 4_000, 'mt5');
    expect(shown()).toEqual([1.5, 1.5]);
  });

  it('orders pushes by the feed’s time, not by a clock estimate that moved between them', () => {
    const p = page(0);
    const now = Date.now();
    p.applyTick({ symbol: 'EURUSD', bid: 1.1, timeUtc: now - 1_000 });
    p.serverClock = { now: () => now + 5_000, skewMs: () => 5_000 };
    p.applyTick({ symbol: 'EURUSD', bid: 1.2, timeUtc: now - 900 });
    expect(p.liveQuote().bid).toBe(1.2);
  });

  it('a price without a time replaces only a quote that is itself old', () => {
    const p = page(0);
    const now = Date.now();
    p.applyTick({ symbol: 'EURUSD', bid: 1.1, timeUtc: now - 1_000 });
    p.applyTick({ symbol: 'EURUSD', bid: 1.2 });
    expect(p.liveQuote().bid).toBe(1.1);
    p.serverClock = { now: () => now + 10_000, skewMs: () => 0 };
    p.applyTick({ symbol: 'EURUSD', bid: 1.3 });
    expect(p.liveQuote()).toMatchObject({ bid: 1.3, at: undefined });
  });

  it('never clamps an old tick to now', () => {
    expect(quoteClientMs({ symbol: 'X', bid: 1, timeUtc: 1_000 } as never, 0)).toBe(1_000);
    expect(
      quoteClientMs({ symbol: 'X', bid: 1, timeUtc: '2026-12-25T00:00:10Z' } as never, 10_000),
    ).toBe(Date.parse('2026-12-25T00:00:00Z'));
    expect(quoteClientMs({ symbol: 'X', bid: 1 } as never, 0)).toBeUndefined();
  });

  it('reads a zoneless time as UTC and refuses a time more than 2 s ahead', () => {
    const now = Date.parse('2026-12-25T10:00:10Z');
    expect(quoteClientMs({ timeUtc: '2026-12-25T10:00:00' } as never, 0, now)).toBe(
      Date.parse('2026-12-25T10:00:00Z'),
    );
    expect(quoteClientMs({ timeUtc: now + 1_500 } as never, 0, now)).toBe(now + 1_500);
    expect(quoteClientMs({ timeUtc: now + 2_500 } as never, 0, now)).toBeUndefined();
    // The skew is applied before the check: the server is 5 s ahead, so its "now + 4 s" is 1 s behind us.
    expect(quoteClientMs({ timeUtc: now + 4_000 } as never, 5_000, now)).toBe(now - 1_000);
  });
});
