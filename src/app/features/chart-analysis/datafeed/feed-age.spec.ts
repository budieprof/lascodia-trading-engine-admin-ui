import { describe, expect, it } from 'vitest';

import { FeedAgeClock, feedAgeColors, feedAgeLabel, feedAgeText } from './feed-age';

// Chart live v2 (item 4): the feed-age label under the last price.
describe('FeedAgeClock', () => {
  const t0 = Date.parse('2026-12-05T10:00:00Z');

  it('uses the older engine instant without carrying a leg into another symbol', () => {
    const clock = new FeedAgeClock();
    clock.recordPair('A', t0, 'B', t0 - 900);
    expect(clock.ageMs(t0 - 100, 200)).toBe(1000);
    expect(clock.olderLeg).toBe('B');
    clock.recordPair('A', t0, 'B', t0);
    expect(clock.olderLeg).toBeNull();
    expect(clock.ageMs(t0 + 50)).toBe(50);
    clock.recordPair('A', undefined, 'B', t0);
    expect(clock.olderLeg).toBe('A');
    expect(clock.ageMs(t0 + 50)).toBeNull();
    clock.record({ timeUtc: t0 }, t0);
    expect(clock.olderLeg).toBeNull();
    clock.recordPair('A', t0, 'B', t0 + 100);
    clock.reset();
    expect(clock.olderLeg).toBeNull();
    expect(clock.ageMs(t0 + 500)).toBeNull();
  });

  it('ages the last price from its own time on the engine clock learnt from serverUtc', () => {
    const clock = new FeedAgeClock();
    // The browser runs 2 s behind the engine: the push left at t0 + 50 and arrived at (browser) t0 - 1_900.
    clock.record({ timeUtc: new Date(t0).toISOString(), serverUtc: t0 + 50 }, t0 - 1_900);
    expect(clock.skewMs()).toBe(1_950);
    expect(clock.ageMs(t0 - 1_900)).toBe(50);
    expect(clock.ageMs(t0 - 1_900 + 300)).toBe(350);
  });

  it('keeps the least-delayed skew sample (the largest)', () => {
    const clock = new FeedAgeClock();
    clock.record({ timeUtc: t0, serverUtc: t0 }, t0 + 80); // 80 ms on the wire
    clock.record({ timeUtc: t0 + 250, serverUtc: t0 + 250 }, t0 + 260); // 10 ms
    expect(clock.skewMs()).toBe(-10);
  });

  it('falls back to the HTTP clock skew without serverUtc, and to the arrival without timeUtc', () => {
    const clock = new FeedAgeClock();
    clock.record({ timeUtc: t0 }, t0 - 500, 1_000);
    expect(clock.ageMs(t0 - 500, 1_000)).toBe(500);
    const bare = new FeedAgeClock();
    bare.record({}, t0, 0);
    expect(bare.ageMs(t0 + 1_200, 0)).toBe(1_200);
  });

  it('is never negative (a broker clock ahead) and says nothing before the first price or after a reset', () => {
    const clock = new FeedAgeClock();
    expect(clock.ageMs(t0)).toBeNull();
    clock.record({ timeUtc: t0 + 5_000, serverUtc: t0 }, t0);
    expect(clock.ageMs(t0)).toBe(0);
    clock.reset();
    expect(clock.ageMs(t0)).toBeNull();
  });
});

describe('feedAgeLabel', () => {
  it('reads 0.3 s ago while fresh, amber from 3 s, red from 15 s', () => {
    expect(feedAgeLabel(300, false)).toEqual({ text: '0.3 s ago', tone: 'fresh' });
    expect(feedAgeLabel(2_999, false)?.tone).toBe('fresh');
    expect(feedAgeLabel(3_000, false)).toEqual({ text: '3.0 s ago', tone: 'amber' });
    expect(feedAgeLabel(15_000, false)).toEqual({ text: '15 s ago', tone: 'red' });
  });

  it('says market closed, neutral, while the market is closed — never red', () => {
    expect(feedAgeLabel(3_600_000, true)).toEqual({ text: 'market closed', tone: 'closed' });
    expect(feedAgeLabel(null, true)?.tone).toBe('closed');
  });

  it('shows nothing before the first price of an open market', () => {
    expect(feedAgeLabel(null, false)).toBeNull();
  });

  it('words longer silences in minutes and hours', () => {
    expect(feedAgeText(9_949)).toBe('9.9 s ago');
    expect(feedAgeText(59_999)).toBe('59 s ago');
    expect(feedAgeText(4 * 60_000 + 1)).toBe('4 min ago');
    expect(feedAgeText(2 * 3_600_000)).toBe('2 h ago');
  });

  it('paints amber and red loud, the rest in the theme’s neutral', () => {
    expect(feedAgeColors('amber', true).back).toBe('#f59e0b');
    expect(feedAgeColors('red', false).back).toBe('#ef4444');
    expect(feedAgeColors('closed', true)).toEqual(feedAgeColors('fresh', true));
    expect(feedAgeColors('fresh', true)).not.toEqual(feedAgeColors('fresh', false));
  });
});
