import { describe, expect, it } from 'vitest';
import { MinutePrints } from './minute-prints';

describe('minute prints retained during history reads', () => {
  it('bounds a burst to four real prints and keeps the first range separate', () => {
    const pending = new MinutePrints();
    const first = { at: 0, price: 8, range: { high: 100, low: 1 } };
    const low = { at: 1, price: 6, range: { high: 7, low: 3 } };
    const high = { at: 2, price: 7, range: { high: 90, low: 7 } };
    for (const p of [first, low, high]) pending.observe(p);
    for (let at = 3; at <= 10_000; at++) pending.observe({ at, price: 9, range: null });
    expect(pending.ordered()).toEqual([first, low, high, { at: 10_000, price: 9, range: null }]);
  });

  it('keeps the latest equal-time delivery last without duplicating the extremes', () => {
    const pending = new MinutePrints();
    for (const price of [10, 8, 9, 11]) pending.observe({ at: 100, price, range: null });
    expect(pending.ordered().map((p) => p.price)).toEqual([10, 8, 11]);
  });

  it('drops the preceding minute and ignores a late delivery from it', () => {
    const pending = new MinutePrints();
    for (const at of [59_950, 59_960, 59_975, 60_000, 59_990])
      pending.observe({ at, price: at, range: null });
    expect(pending.ordered()).toEqual([{ at: 60_000, price: 60_000, range: null }]);
  });
});
