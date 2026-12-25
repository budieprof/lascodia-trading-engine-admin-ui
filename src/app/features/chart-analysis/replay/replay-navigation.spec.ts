import { describe, expect, it } from 'vitest';
import type { Bar } from '../datafeed/candle-feed.service';
import {
  LiveViewportMemory,
  nextTarget,
  noTargetWords,
  prevTarget,
  tradeStartIndex,
} from './replay-navigation';

const H = 3_600_000;
const T0 = Date.parse('2026-09-14T00:00:00Z');
const bars: Bar[] = Array.from({ length: 10 }, (_, i) => ({
  time: T0 + i * H,
  open: 1,
  high: 1,
  low: 1,
  close: 1,
  volume: 1,
}));

describe('nextTarget / prevTarget', () => {
  const times = [T0 + 2.5 * H, T0 + 5 * H, T0 + 5.5 * H, T0 + 8 * H, Number.NaN];

  it('next is the first target not yet visible (at or after the cut)', () => {
    expect(nextTarget(times, T0 + 5 * H)).toBe(T0 + 5 * H);
    expect(nextTarget(times, T0 + 5 * H + 1)).toBe(T0 + 5.5 * H);
    expect(nextTarget(times, T0 + 9 * H)).toBeNull();
  });

  it('previous is the last target in a bar before the head’s bar', () => {
    // Head at index 6: bars 0–5 shown, bar 5 is the head's bar — 5 h and 5.5 h are in it.
    expect(prevTarget(times, { bars, headIndex: 6 })).toBe(T0 + 2.5 * H);
    expect(prevTarget(times, { bars, headIndex: 3 })).toBeNull();
    expect(prevTarget(times, { tick: T0 + 5.5 * H })).toBe(T0 + 5 * H);
  });

  it('words a missing target without saying anything about later records', () => {
    expect(noTargetWords('fill', 1)).toBe('No later fill among the records on this chart.');
    expect(noTargetWords('decision', -1)).toBe(
      'No earlier decision among the records on this chart.',
    );
  });
});

describe('tradeStartIndex', () => {
  it('starts lead bars before the entry’s bar, its entry hidden', () => {
    // Entry inside bar 7 → bars 0–6 hold no entry; 3 bars of lead → 4 bars shown.
    expect(tradeStartIndex(bars, T0 + 7 * H + 5, 3)).toBe(4);
    expect(tradeStartIndex(bars, T0 + 2 * H, 20)).toBe(1);
    expect(tradeStartIndex(bars, T0 - 1, 3)).toBe('before-history');
    expect(tradeStartIndex([], T0, 3)).toBeNull();
  });
});

describe('LiveViewportMemory', () => {
  it('keeps the first live range until taken once', () => {
    const m = new LiveViewportMemory();
    m.remember({ fromMs: 1, toMs: 5 });
    m.remember({ fromMs: 2, toMs: 9 });
    expect(m.held).toEqual({ fromMs: 1, toMs: 5 });
    expect(m.take()).toEqual({ fromMs: 1, toMs: 5 });
    expect(m.take()).toBeNull();
  });

  it('ignores a bad range and forgets on request', () => {
    const m = new LiveViewportMemory();
    m.remember({ fromMs: 5, toMs: 5 });
    m.remember(null);
    expect(m.held).toBeNull();
    m.remember({ fromMs: 1, toMs: 2 });
    m.forget();
    expect(m.take()).toBeNull();
  });
});
