import type { RiskProfileDto } from '@core/api/api.types';

/**
 * The console's reading of a risk profile's three PERCENTAGE limits — daily drawdown, total drawdown and risk per
 * trade — mirroring the engine's `RiskProfiles/Services/RiskProfileLimits` (engine 6933b0b01, 2026-12-16):
 *
 * - **100 or more means "no limit"** and is evaluated as 100 (a 100 % drawdown is a wiped account; 100 % risk is the
 *   whole equity at the stop). Production profile #4 ("Unrestricted") stores 100000 for that.
 * - **Zero or less is invalid**: Tier 2 refuses every account on the profile, and the engine raises the
 *   `risk-profile-invalid:{id}` alert. The engine lists why in `limitProblems`.
 *
 * The engine's DTO says it per field (`maxDailyDrawdownNoLimit`, …); a row from an engine without those flags falls
 * back to the same threshold.
 */
export const NO_LIMIT_PCT = 100;

export type PercentLimitField =
  'maxDailyDrawdownPct' | 'maxTotalDrawdownPct' | 'maxRiskPerTradePct';

export const PERCENT_LIMIT_FIELDS: readonly PercentLimitField[] = [
  'maxDailyDrawdownPct',
  'maxTotalDrawdownPct',
  'maxRiskPerTradePct',
];

const FLAG: Record<PercentLimitField, keyof RiskProfileDto> = {
  maxDailyDrawdownPct: 'maxDailyDrawdownNoLimit',
  maxTotalDrawdownPct: 'maxTotalDrawdownNoLimit',
  maxRiskPerTradePct: 'maxRiskPerTradeNoLimit',
};

export const LIMIT_LABEL: Record<PercentLimitField, string> = {
  maxDailyDrawdownPct: 'Daily drawdown',
  maxTotalDrawdownPct: 'Total drawdown',
  maxRiskPerTradePct: 'Risk per trade',
};

/** True when a stored percentage means "no limit" (100 or more). */
export function isNoLimitPct(value: number | null | undefined): boolean {
  return value != null && Number.isFinite(value) && value >= NO_LIMIT_PCT;
}

/** Whether the profile's field means "no limit": the engine's flag when it sent one, else the threshold. */
export function fieldIsNoLimit(
  profile: Partial<RiskProfileDto> | null | undefined,
  field: PercentLimitField,
): boolean {
  if (!profile) return false;
  const flag = profile[FLAG[field]];
  if (typeof flag === 'boolean') return flag;
  return isNoLimitPct(profile[field] as number | undefined);
}

/** "No limit" for 100 or more, "2.5%" otherwise, "—" without a number. */
export function describeLimitPct(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return isNoLimitPct(value) ? 'No limit' : `${value.toFixed(digits)}%`;
}

/** The engine's reasons the profile is unusable (Tier 2 refuses every account on it); empty when usable. */
export function limitProblems(profile: Partial<RiskProfileDto> | null | undefined): string[] {
  return (profile?.limitProblems ?? []).filter((p) => typeof p === 'string' && p.trim().length > 0);
}

/** Profiles the engine reports as invalid, for the page's banner. */
export function invalidProfiles(
  rows: readonly RiskProfileDto[],
): { id: number; name: string; problems: string[] }[] {
  return rows
    .map((r) => ({ id: r.id, name: r.name ?? `#${r.id}`, problems: limitProblems(r) }))
    .filter((r) => r.problems.length > 0);
}

/**
 * The value to send for a percentage field: exactly 100 when the operator chose "no limit" (the engine reads 100 and
 * 100000 alike, and its loosening classifier treats 100 → 100000 as no change), else the typed number.
 */
export function limitValueToSend(noLimit: boolean, typed: number): number {
  return noLimit ? NO_LIMIT_PCT : typed;
}

/**
 * Client-side mirror of the engine's validator for one percentage field (`GreaterThan(0)`), so the form refuses what
 * the engine would: null when acceptable.
 */
export function percentLimitError(
  noLimit: boolean,
  typed: number | null | undefined,
): string | null {
  if (noLimit) return null;
  if (typed == null || !Number.isFinite(typed)) return 'Enter a percentage, or choose No limit.';
  if (typed <= 0) return 'Must be above 0 (100 or more means no limit).';
  return null;
}
