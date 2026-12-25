/**
 * The engine's list totals (gap closure, contract §15): every PI list KPI is counted by the engine over the WHOLE
 * filtered list (`totals.scope = "filtered"`), withheld rows never counted. The console never counts the page shown
 * any more: an older engine without `totals` leaves the figure "not sent". Pure: specs drive it.
 */
import { num } from '@shared/components/research-kit';

import type { PortfolioListTotals } from '../types/pi.types';

export type TotalsMap =
  'byStatus' | 'byKind' | 'byDisposition' | 'byFailureKind' | 'byCurrency' | 'flags';

/** The list's total (`totals.total`), or null when the engine sent no totals. */
export function totalOf(t: PortfolioListTotals | null | undefined): number | null {
  return t && Number.isFinite(t.total) ? t.total : null;
}

/**
 * One count from a totals map: the engine's number; 0 when the map came but has no such key (byStatus carries every value
 * present, zeros included — an absent value has no rows); null when the engine sent no such map (unknown, never 0).
 */
export function totalIn(
  t: PortfolioListTotals | null | undefined,
  map: TotalsMap,
  ...keys: string[]
): number | null {
  const m = t?.[map];
  if (!m || typeof m !== 'object') return null;
  let n = 0;
  for (const k of keys) {
    const v = m[k];
    if (typeof v === 'number' && Number.isFinite(v)) n += v;
  }
  return n;
}

/** "of 42 in the filtered list" — the caption of a figure counted by the engine; "totals not sent" when it sent none. */
export function filteredCaption(t: PortfolioListTotals | null | undefined): string {
  const total = totalOf(t);
  return total === null
    ? 'totals not sent by this engine'
    : `of ${num(total)} in the filtered list`;
}

/** The entries of a totals map, largest first (for a by-kind / by-currency breakdown); [] when not sent. */
export function totalsEntries(
  t: PortfolioListTotals | null | undefined,
  map: TotalsMap,
): { key: string; count: number }[] {
  const m = t?.[map];
  if (!m || typeof m !== 'object') return [];
  return Object.entries(m)
    .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
    .map(([key, count]) => ({ key, count: count as number }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}
