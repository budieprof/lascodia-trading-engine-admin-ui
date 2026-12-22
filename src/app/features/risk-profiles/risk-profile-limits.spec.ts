import { describe, expect, it } from 'vitest';

import type { RiskProfileDto } from '@core/api/api.types';
import {
  describeLimitPct,
  fieldIsNoLimit,
  invalidProfiles,
  isNoLimitPct,
  limitProblems,
  limitValueToSend,
  percentLimitError,
} from './risk-profile-limits';

const profile = (over: Partial<RiskProfileDto>): RiskProfileDto =>
  ({
    id: 4,
    name: 'Unrestricted',
    maxDailyDrawdownPct: 2,
    maxTotalDrawdownPct: 10,
    maxRiskPerTradePct: 1,
    ...over,
  }) as RiskProfileDto;

describe('risk-profile limits (engine RiskProfileLimits mirror)', () => {
  it('reads 100 or more as no limit', () => {
    expect(isNoLimitPct(100)).toBe(true);
    expect(isNoLimitPct(100000)).toBe(true);
    expect(isNoLimitPct(99.9)).toBe(false);
    expect(isNoLimitPct(null)).toBe(false);
    expect(isNoLimitPct(Number.NaN)).toBe(false);
  });

  it('describes a limit', () => {
    expect(describeLimitPct(100000)).toBe('No limit');
    expect(describeLimitPct(2.5)).toBe('2.5%');
    expect(describeLimitPct(undefined)).toBe('—');
  });

  it("prefers the engine's per-field flag over the threshold", () => {
    expect(fieldIsNoLimit(profile({ maxDailyDrawdownPct: 100000 }), 'maxDailyDrawdownPct')).toBe(
      true,
    );
    // An engine flag wins even where the threshold would disagree.
    expect(
      fieldIsNoLimit(
        profile({ maxTotalDrawdownPct: 50, maxTotalDrawdownNoLimit: true }),
        'maxTotalDrawdownPct',
      ),
    ).toBe(true);
    expect(
      fieldIsNoLimit(
        profile({ maxRiskPerTradePct: 500, maxRiskPerTradeNoLimit: false }),
        'maxRiskPerTradePct',
      ),
    ).toBe(false);
    expect(fieldIsNoLimit(null, 'maxRiskPerTradePct')).toBe(false);
  });

  it("lists the engine's problems and the invalid profiles", () => {
    const bad = profile({
      id: 7,
      name: 'Broken',
      limitProblems: ['MaxDailyDrawdownPct = 0 (must be above 0; 100 or more means no limit)', ' '],
    });
    expect(limitProblems(bad)).toHaveLength(1);
    expect(limitProblems(profile({}))).toEqual([]);
    expect(invalidProfiles([profile({ limitProblems: [] }), bad])).toEqual([
      {
        id: 7,
        name: 'Broken',
        problems: ['MaxDailyDrawdownPct = 0 (must be above 0; 100 or more means no limit)'],
      },
    ]);
  });

  it('sends exactly 100 for an explicit no limit', () => {
    expect(limitValueToSend(true, 3)).toBe(100);
    expect(limitValueToSend(false, 3)).toBe(3);
  });

  it("refuses what the engine's validator refuses", () => {
    expect(percentLimitError(false, 0)).toMatch(/above 0/);
    expect(percentLimitError(false, -1)).toMatch(/above 0/);
    expect(percentLimitError(false, null)).toMatch(/No limit/);
    expect(percentLimitError(false, 2)).toBeNull();
    expect(percentLimitError(true, null)).toBeNull();
  });
});
