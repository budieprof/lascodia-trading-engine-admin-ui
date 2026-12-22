import { describe, expect, it } from 'vitest';

import {
  NOT_SENT,
  age,
  asOfText,
  count,
  duration,
  money,
  num,
  ofTotal,
  ratioPct,
  shortSha,
  signed,
  utcStamp,
} from './rk-format';

describe('rk-format (research kit copy rules: every number labelled, unknown never 0)', () => {
  it('groups numbers and shows a missing value as an em dash, never 0', () => {
    expect(num(12480)).toBe('12,480');
    expect(num(0.4219, 2)).toBe('0.42');
    expect(num(null)).toBe(NOT_SENT);
    expect(num(Number.NaN)).toBe(NOT_SENT);
  });

  it('words counts with their noun and denominators with their total', () => {
    expect(count(1, 'trial')).toBe('1 trial');
    expect(count(3562, 'trial')).toBe('3,562 trials');
    expect(count(0, 'trial')).toBe('no trials');
    expect(ofTotal(3, 8)).toBe('3 of 8');
    expect(ofTotal(0, 0)).toBe('none');
  });

  it('a ratio over nothing is "—", never 0 %', () => {
    expect(ratioPct(1, 4)).toBe('25 %');
    expect(ratioPct(0, 0)).toBe(NOT_SENT);
    expect(ratioPct(null, 3)).toBe(NOT_SENT);
  });

  it('signs money and deltas with a true minus and keeps the unit', () => {
    expect(money(-1204.5, 'USD')).toBe('−1,204.50 USD');
    expect(signed(12.4, 'USD', 1)).toBe('+12.4 USD');
    expect(signed(-3, '%')).toBe('−3 %');
    expect(signed(0)).toBe('±0');
  });

  it('prints every instant in UTC and says so', () => {
    expect(utcStamp('2026-12-22T14:05:09Z')).toBe('22 Dec 2026, 14:05 UTC');
    expect(utcStamp('2026-12-22T14:05:09Z', false)).toBe('22 Dec 2026');
    expect(utcStamp(null)).toBe(NOT_SENT);
    expect(asOfText('2026-12-22T14:05:09Z')).toBe('as of 22 Dec 2026, 14:05 UTC');
    expect(asOfText(null)).toBe('as of: not sent');
  });

  it('ages and durations read in plain units', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    expect(age('2026-12-22T11:56:00Z', now)).toBe('4 min ago');
    expect(age('2026-12-22T09:00:00Z', now)).toBe('3 h ago');
    expect(age('2026-12-20T12:00:00Z', now)).toBe('2 d ago');
    expect(duration(38)).toBe('38 s');
    expect(duration(3840)).toBe('1 h 04 min');
  });

  it('shortens a sha for a chip, keeping head and tail', () => {
    expect(shortSha('sha256:9f2c1e7d0a44b2a1b0')).toBe('9f2c1e…a1b0');
    expect(shortSha('abc')).toBe('abc');
  });
});
