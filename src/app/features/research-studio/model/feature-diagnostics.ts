/**
 * Reading a W4 feature-diagnostics report (engine `Core/FeatureDiagnostics.cs`): rank correlations always come with
 * their interval and are called "no evidence" when the interval contains zero; NaN (missing) and 0 (a value) are
 * counted apart; a histogram is drawn AND tabulated. Pure helpers for the panel and its spec.
 */
import type {
  CorrelationEstimate,
  FeatureDiagnostic,
  GroupCorrelation,
  HistogramBin,
  RedundancyPair,
} from '../types/data.types';

export type CorrelationVerdict = 'positive' | 'negative' | 'noEvidence' | 'unavailable';

export function correlationVerdict(c: CorrelationEstimate | null | undefined): CorrelationVerdict {
  if (!c || c.rho === null) return 'unavailable';
  if (c.ciLow === null || c.ciHigh === null) return 'noEvidence';
  if (c.ciLow > 0) return 'positive';
  if (c.ciHigh < 0) return 'negative';
  return 'noEvidence';
}

const f3 = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(3);

/** "ρ 0.084 [0.031, 0.137] · n 4 812" */
export function correlationText(c: CorrelationEstimate | null | undefined): string {
  if (!c || c.rho === null) return `not computable${c ? ` (n ${c.n})` : ''}`;
  const ci = c.ciLow !== null && c.ciHigh !== null ? ` [${f3(c.ciLow)}, ${f3(c.ciHigh)}]` : '';
  return `ρ ${f3(c.rho)}${ci} · n ${c.n}`;
}

export const VERDICT_LABEL: Record<CorrelationVerdict, string> = {
  positive: 'positive (interval above 0)',
  negative: 'negative (interval below 0)',
  noEvidence: 'no evidence (interval contains 0)',
  unavailable: 'not computable',
};

/** Missing share of a feature's decision rows (NaN only; zeros are values). */
export function missingShare(f: FeatureDiagnostic): number | null {
  return f.decisionRows > 0 ? f.missing / f.decisionRows : null;
}

export interface HistogramBar {
  bin: HistogramBin;
  /** 0–1 of the tallest bin. */
  height: number;
  label: string;
}

export function histogramBars(bins: readonly HistogramBin[]): HistogramBar[] {
  const max = Math.max(0, ...bins.map((b) => b.count));
  return bins.map((b) => ({
    bin: b,
    height: max > 0 ? b.count / max : 0,
    label: `${compact(b.lower)} – ${compact(b.upper)}: ${b.count}`,
  }));
}

export function compact(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return v.toExponential(2);
  return Number(v.toPrecision(4)).toString();
}

/**
 * Stability of a correlation across groups (time slices, regimes, horizons): how many groups agree in sign with the
 * pooled estimate and how many intervals exclude zero.
 */
export function stability(
  groups: readonly GroupCorrelation[],
  pooled: CorrelationEstimate | null,
): {
  groups: number;
  sameSign: number;
  significant: number;
  text: string;
} {
  const sign = pooled?.rho == null ? 0 : Math.sign(pooled.rho);
  const usable = groups.filter((g) => g.estimate.rho !== null);
  const sameSign =
    sign === 0 ? 0 : usable.filter((g) => Math.sign(g.estimate.rho!) === sign).length;
  const significant = usable.filter((g) => {
    const v = correlationVerdict(g.estimate);
    return v === 'positive' || v === 'negative';
  }).length;
  const text = !usable.length
    ? 'No group had enough rows.'
    : sign === 0
      ? `${significant} of ${usable.length} group(s) show an interval that excludes zero.`
      : `${sameSign} of ${usable.length} group(s) share the pooled sign; ${significant} exclude zero.`;
  return { groups: usable.length, sameSign, significant, text };
}

/** Redundant pairs first, then by |Spearman| descending. */
export function sortRedundancy(pairs: readonly RedundancyPair[]): RedundancyPair[] {
  return [...pairs].sort(
    (a, b) =>
      Number(b.redundant) - Number(a.redundant) ||
      Math.abs(b.spearman ?? 0) - Math.abs(a.spearman ?? 0),
  );
}

/** Horizons as the engine accepts them: positive integers, unique, ascending (null when the text is not a list). */
export function parseHorizons(input: string): number[] | null {
  const t = input.trim();
  if (!t) return [];
  const parts = t.split(/[\s,]+/).filter(Boolean);
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const n = Number(p);
    if (n < 1 || n > 2000) return null;
    if (!out.includes(n)) out.push(n);
  }
  return out.sort((a, b) => a - b);
}
