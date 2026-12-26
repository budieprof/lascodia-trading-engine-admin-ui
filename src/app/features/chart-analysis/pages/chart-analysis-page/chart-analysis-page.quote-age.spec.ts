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
