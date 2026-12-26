import { describe, expect, it } from 'vitest';

import { formatUtc, gapWords, matchBar, matchBarOf, rangeCoverage } from './bar-match';

const H = 3_600_000;
const T0 = Date.parse('2026-12-24T10:00:00Z');
// 10:00, 11:00, 12:00, then the market is shut until 16:00, 17:00.
const times = [T0, T0 + H, T0 + 2 * H, T0 + 6 * H, T0 + 7 * H];

describe('matchBar', () => {
  it('finds the bar containing the time', () => {
    expect(matchBar(times, T0 + 30 * 60_000, H)).toEqual({ kind: 'match', index: 0, time: T0 });
    expect(matchBar(times, T0 + H, H)).toEqual({ kind: 'match', index: 1, time: T0 + H });
    expect(matchBar(times, T0 + 7 * H + 59 * 60_000, H)).toMatchObject({ kind: 'match', index: 4 });
  });

  it('reports a gap between bars instead of the stale bar before it', () => {
    expect(matchBar(times, T0 + 4 * H, H)).toEqual({
      kind: 'gap',
      reason: 'between-bars',
      before: T0 + 2 * H,
      after: T0 + 6 * H,
    });
  });

  it('reports before the history and after the latest bar', () => {
    expect(matchBar(times, T0 - 1, H)).toEqual({
      kind: 'gap',
      reason: 'before-history',
      before: null,
      after: T0,
    });
    expect(matchBar(times, T0 + 8 * H, H)).toEqual({
      kind: 'gap',
      reason: 'after-latest',
      before: T0 + 7 * H,
      after: null,
    });
  });

  it('reports no bars', () => {
    expect(matchBar([], T0, H)).toMatchObject({ kind: 'gap', reason: 'no-bars' });
  });

  it('matches a lower-timeframe time inside a higher-timeframe bar (H4 under an M15 crosshair)', () => {
    const h4 = [T0, T0 + 4 * H];
    expect(matchBar(h4, T0 + 3 * H + 45 * 60_000, 4 * H)).toMatchObject({
      kind: 'match',
      index: 0,
    });
  });

  it('without a bar width, a bar runs to the next open and the last bar covers only its open', () => {
    expect(matchBar(times, T0 + 4 * H, null)).toMatchObject({ kind: 'match', index: 2 });
    expect(matchBar(times, T0 + 7 * H, null)).toMatchObject({ kind: 'match', index: 4 });
    expect(matchBar(times, T0 + 7 * H + 1, null)).toMatchObject({ reason: 'after-latest' });
  });

  it('treats a zero or negative bar width as unknown', () => {
    expect(matchBar(times, T0 + 4 * H, 0)).toMatchObject({ kind: 'match', index: 2 });
  });

  it('does not change the times', () => {
    const copy = [...times];
    matchBar(times, T0 + 4 * H, H);
    expect(times).toEqual(copy);
  });
});

describe('matchBarOf', () => {
  it('answers as matchBar does, over bars', () => {
    const bars = times.map((time) => ({ time, close: 1 }));
    for (const t of [T0 - 1, T0, T0 + 4 * H, T0 + 7 * H + 1, T0 + 9 * H])
      expect(matchBarOf(bars, t, H)).toEqual(matchBar(times, t, H));
  });
});

describe('gapWords', () => {
  it('is null for a match', () => {
    expect(gapWords(matchBar(times, T0, H), 'GBPUSD', T0)).toBeNull();
  });

  it('says each gap in words, with the symbol and the times', () => {
    const at = T0 + 4 * H;
    expect(gapWords(matchBar(times, at, H), 'GBPUSD', at)).toBe(
      'GBPUSD: no bar at 2026-12-24 14:00 UTC (market closed or no data). Bars resume at 2026-12-24 16:00 UTC.',
    );
    expect(gapWords(matchBar(times, T0 - H, H), 'GBPUSD', T0 - H)).toContain(
      'Its loaded history starts at 2026-12-24 10:00 UTC',
    );
    expect(gapWords(matchBar(times, T0 + 9 * H, H), 'GBPUSD', T0 + 9 * H)).toContain(
      'latest bar opened at 2026-12-24 17:00 UTC',
    );
    expect(gapWords(matchBar([], T0, H), '', T0)).toContain('This chart: no bars loaded');
  });

  it('takes the chart’s own time formatter', () => {
    const w = gapWords(matchBar(times, T0 + 4 * H, H), 'X', T0 + 4 * H, () => 'T');
    expect(w).toBe('X: no bar at T (market closed or no data). Bars resume at T.');
  });
});

describe('formatUtc', () => {
  it('formats in UTC and words an invalid time', () => {
    expect(formatUtc(T0)).toBe('2026-12-24 10:00 UTC');
    expect(formatUtc(Number.NaN)).toBe('an unknown time');
  });
});

describe('rangeCoverage', () => {
  it('recognises a viewport wholly inside a session break and includes the next open exactly', () => {
    const bars = times.map((time) => ({ time }));
    expect(rangeCoverage(bars, T0 + 3 * H, T0 + 6 * H - 1, 'GBPUSD', H)).toMatchObject({
      kind: 'none',
      words: expect.stringContaining('Bars resume at 2026-12-24 16:00 UTC.'),
    });
    expect(rangeCoverage(bars, T0 + 6 * H, T0 + 6 * H, 'GBPUSD', H).kind).toBe('covered');
  });
  it('is covered when the bars span the range', () => {
    expect(rangeCoverage(times, T0, T0 + 7 * H, 'GBPUSD', H)).toEqual({ kind: 'covered' });
    expect(rangeCoverage(times, T0, T0 + 7 * H, 'GBPUSD')).toEqual({ kind: 'covered' });
  });

  it('counts the last bar’s width: an H4 panel under an H1 range is covered', () => {
    const h4 = [T0, T0 + 4 * H];
    expect(rangeCoverage(h4, T0, T0 + 7 * H, 'X', 4 * H)).toEqual({ kind: 'covered' });
  });

  it('says which end is missing', () => {
    const r = rangeCoverage(times, T0 - 5 * H, T0 + 20 * H, 'GBPUSD', H);
    expect(r).toMatchObject({ kind: 'partial', missingBefore: true, missingAfter: true });
    expect(r.kind === 'partial' && r.words).toContain('starts at 2026-12-24 10:00 UTC and ends at');
    expect(rangeCoverage(times, T0 - H, T0 + 2 * H, 'GBPUSD', H)).toMatchObject({
      missingBefore: true,
      missingAfter: false,
    });
  });

  it('says when the range is outside the bars, or nothing is loaded', () => {
    const r = rangeCoverage(times, T0 + 30 * H, T0 + 40 * H, 'GBPUSD', H);
    expect(r.kind).toBe('none');
    expect(r.kind === 'none' && r.words).toContain('GBPUSD has no bars between');
    expect(r.kind === 'none' && r.words).toContain('Its loaded bars run from');
    expect(rangeCoverage([], T0, T0 + H, 'GBPUSD').kind).toBe('none');
  });
});
