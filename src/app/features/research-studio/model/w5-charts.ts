/**
 * W5 report charts (console W11): search history, significance, champion comparison, decay and thresholds. Pure
 * ECharts option builders — each chart's panel keeps its TABLE of the same values as the accessible fallback (plan §9
 * "tabular equivalents for every chart"), and `app-chart-card` also states the plotted values as text. Shapes and
 * glyphs carry meaning, never colour alone; `animate: false` honours reduced motion.
 */
import type { EChartsOption } from 'echarts';

import type {
  ChampionComparison,
  DecayReport,
  ResearchSearchSession,
  SignificanceReport,
  ThresholdPoint,
} from '../types/models.types';
import { foldNumber } from './studio-format';

export interface ChartOpts {
  /** False under `prefers-reduced-motion: reduce`. */
  animate?: boolean;
}

/** True when the browser asks for reduced motion (false outside a browser). */
export function prefersReducedMotion(
  win: Pick<Window, 'matchMedia'> | null = globalThis.window ?? null,
): boolean {
  try {
    return !!win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

const finite = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);
const round = (v: number, d = 5) => Number(v.toFixed(d));

// ── Search history ────────────────────────────────────────────────────────────

/**
 * Every proposal of a search session in order (x = proposal, labelled fold/rung/sequence), its inner-validation score
 * on y (lower is better). Winners are a separate series (pin), failed proposals another (cross, drawn on the floor of
 * the axis — they have no score), so neither is told apart by colour alone. Null when there is nothing to plot.
 */
export function searchHistoryChart(
  s: ResearchSearchSession,
  o: ChartOpts = {},
): EChartsOption | null {
  const ps = [...s.history].sort(
    (a, b) => a.fold - b.fold || a.rung - b.rung || a.sequence - b.sequence,
  );
  if (!ps.length) return null;
  const labels = ps.map((p) => `f${foldNumber(p.fold)} r${p.rung} #${p.sequence}`);
  const scores = ps.map((p) => p.score).filter(finite);
  const floor = scores.length ? Math.min(...scores) : 0;
  const scored: [number, number][] = [];
  const winners: [number, number][] = [];
  const failed: [number, number][] = [];
  ps.forEach((p, i) => {
    if (p.status === 'failed' || !finite(p.score)) failed.push([i, round(floor)]);
    else if (p.isWinner) winners.push([i, round(p.score)]);
    else scored.push([i, round(p.score)]);
  });
  return {
    animation: o.animate !== false,
    tooltip: { trigger: 'item' },
    legend: { data: ['Scored', 'Winner', 'Failed (no score)'] },
    grid: { left: 60, right: 20, top: 40, bottom: 60 },
    xAxis: {
      type: 'category',
      data: labels,
      name: 'Proposal (fold, rung, #)',
      axisLabel: { rotate: 45 },
    },
    yAxis: {
      type: 'value',
      name: `${s.objective || 'Inner score'} (lower is better)`,
      scale: true,
    },
    series: [
      { name: 'Scored', type: 'scatter', data: scored, symbol: 'circle', symbolSize: 8 },
      {
        name: 'Winner',
        type: 'scatter',
        data: winners,
        symbol: 'pin',
        symbolSize: 22,
        itemStyle: { color: '#16a34a' },
      },
      {
        name: 'Failed (no score)',
        type: 'scatter',
        data: failed,
        symbol: 'path://M0,0L10,10M10,0L0,10',
        symbolSize: 10,
        itemStyle: { color: '#dc2626', borderColor: '#dc2626', borderWidth: 2 },
      },
    ],
  };
}

// ── Intervals (significance comparisons, champion delta) ───────────────────────

export interface IntervalRow {
  label: string;
  value: number | null;
  low: number | null;
  high: number | null;
  /** Shown as a filled marker when true (e.g. significant after adjustment). */
  emphasised?: boolean;
}

/**
 * One row per estimate: the interval as a horizontal segment, the point as a marker, and a dashed zero line — an
 * interval that crosses zero is "no evidence". Rows without an interval keep their point; rows without either are
 * listed on the axis but not drawn.
 */
export function intervalChart(
  rows: readonly IntervalRow[],
  name: string,
  o: ChartOpts = {},
): EChartsOption | null {
  if (!rows.some((r) => finite(r.value) || (finite(r.low) && finite(r.high)))) return null;
  const segments = rows
    .map((r, i) => (finite(r.low) && finite(r.high) ? { r, i } : null))
    .filter((x): x is { r: IntervalRow; i: number } => !!x)
    .map(({ r, i }) => ({
      name: `${r.label} interval`,
      type: 'line' as const,
      data: [
        [round(r.low!), i],
        [round(r.high!), i],
      ],
      symbol: 'rect',
      symbolSize: [2, 10],
      lineStyle: { width: 3 },
      showInLegend: false,
    }));
  const points = (filled: boolean) =>
    rows
      .map((r, i) => (finite(r.value) && !!r.emphasised === filled ? [round(r.value), i] : null))
      .filter((x): x is number[] => !!x);
  return {
    animation: o.animate !== false,
    tooltip: { trigger: 'item' },
    legend: { data: ['Estimate (significant)', 'Estimate'] },
    grid: { left: 160, right: 30, top: 40, bottom: 40 },
    yAxis: { type: 'category', data: rows.map((r) => r.label), inverse: true },
    xAxis: { type: 'value', name, scale: true },
    series: [
      ...segments,
      {
        name: 'Estimate (significant)',
        type: 'scatter',
        data: points(true),
        symbol: 'diamond',
        symbolSize: 14,
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed' },
          data: [{ xAxis: 0 }],
        },
      },
      {
        name: 'Estimate',
        type: 'scatter',
        data: points(false),
        symbol: 'emptyCircle',
        symbolSize: 12,
      },
    ],
  };
}

// ── Significance ──────────────────────────────────────────────────────────────

/** Deflated Sharpe and probabilistic Sharpe per trial (probabilities, 0–1; 0.95 marked). */
export function significanceTrialsChart(
  r: SignificanceReport,
  o: ChartOpts = {},
): EChartsOption | null {
  const trials = r.trials.filter((t) => finite(t.deflatedSharpe) || finite(t.probabilisticSharpe));
  if (!trials.length) return null;
  return {
    animation: o.animate !== false,
    tooltip: { trigger: 'axis' },
    legend: { data: ['Deflated Sharpe (DSR)', 'Probabilistic Sharpe (PSR)'] },
    grid: { left: 50, right: 20, top: 40, bottom: 70 },
    xAxis: { type: 'category', data: trials.map((t) => t.key), axisLabel: { rotate: 30 } },
    yAxis: { type: 'value', min: 0, max: 1, name: 'Probability' },
    series: [
      {
        name: 'Deflated Sharpe (DSR)',
        type: 'bar',
        data: trials.map((t) => (finite(t.deflatedSharpe) ? round(t.deflatedSharpe, 4) : null)),
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed' },
          label: { formatter: '0.95' },
          data: [{ yAxis: 0.95 }],
        },
      },
      {
        name: 'Probabilistic Sharpe (PSR)',
        type: 'bar',
        data: trials.map((t) =>
          finite(t.probabilisticSharpe) ? round(t.probabilisticSharpe, 4) : null,
        ),
        itemStyle: {
          decal: { symbol: 'rect', dashArrayX: [1, 0], dashArrayY: [2, 3], rotation: -Math.PI / 4 },
        },
      },
    ],
  };
}

/** Holm-adjusted intervals of the comparison family (Brier delta candidate − control; below 0 = candidate better). */
export function significanceComparisonsChart(
  r: SignificanceReport,
  o: ChartOpts = {},
): EChartsOption | null {
  return intervalChart(
    r.comparisons.map((c) => ({
      label: `${c.candidateSet} vs ${c.controlSet} (${c.learnerId})`,
      value: c.pooledDelta,
      low: c.adjustedCiLow,
      high: c.adjustedCiHigh,
      emphasised: c.significantAfterAdjustment,
    })),
    'Brier delta, adjusted interval',
    o,
  );
}

// ── Champion ──────────────────────────────────────────────────────────────────

/** Studio vs platform champion Brier on the matched decisions (lower is better). Null when unavailable. */
export function championBrierChart(c: ChampionComparison, o: ChartOpts = {}): EChartsOption | null {
  if (!c.available || (!finite(c.studioBrier) && !finite(c.championBrier))) return null;
  return {
    animation: o.animate !== false,
    tooltip: { trigger: 'axis' },
    grid: { left: 60, right: 20, top: 30, bottom: 30 },
    xAxis: { type: 'category', data: ['Studio trial', 'Platform champion'] },
    yAxis: { type: 'value', name: 'Brier (lower is better)', scale: true },
    series: [
      {
        name: 'Brier',
        type: 'bar',
        data: [
          finite(c.studioBrier)
            ? { value: round(c.studioBrier), itemStyle: { color: '#2563eb' } }
            : null,
          finite(c.championBrier)
            ? {
                value: round(c.championBrier),
                itemStyle: {
                  color: '#6b7280',
                  decal: { symbol: 'rect', dashArrayX: [1, 0], dashArrayY: [2, 3] },
                },
              }
            : null,
        ],
        label: { show: true, position: 'top' },
      },
    ],
  };
}

/** The Brier delta (Studio − champion) with its interval: below zero = the Studio trial is better. */
export function championDeltaChart(c: ChampionComparison, o: ChartOpts = {}): EChartsOption | null {
  if (!c.available) return null;
  return intervalChart(
    [
      {
        label: 'Studio − champion',
        value: c.brierDelta,
        low: c.ciLow,
        high: c.ciHigh,
        emphasised: finite(c.ciHigh) && c.ciHigh < 0,
      },
    ],
    'Brier delta (below 0 = Studio better)',
    o,
  );
}

// ── Trial report: decay and thresholds ─────────────────────────────────────────

/** Brier skill per outer fold (test start) and over rolling windows, on one time axis with a zero line. */
export function decayChart(d: DecayReport, o: ChartOpts = {}): EChartsOption | null {
  const folds = d.folds
    .filter((f) => finite(f.brierSkill))
    .map((f) => [f.testStartUtc, round(f.brierSkill!)]);
  const rolling = d.rolling
    .filter((r) => finite(r.brierSkill))
    .map((r) => [r.fromUtc, round(r.brierSkill!)]);
  if (!folds.length && !rolling.length) return null;
  return {
    animation: o.animate !== false,
    tooltip: { trigger: 'axis' },
    legend: { data: ['Per fold', `Rolling (${d.rollingWindowRows} rows)`] },
    useUTC: true,
    grid: { left: 60, right: 20, top: 40, bottom: 40 },
    xAxis: { type: 'time', name: 'UTC' },
    yAxis: { type: 'value', name: 'Brier skill', scale: true },
    series: [
      {
        name: 'Per fold',
        type: 'line',
        data: folds,
        symbol: 'diamond',
        symbolSize: 10,
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed' },
          data: [{ yAxis: 0 }],
        },
      },
      {
        name: `Rolling (${d.rollingWindowRows} rows)`,
        type: 'line',
        data: rolling,
        symbol: 'none',
        lineStyle: { type: 'dotted', width: 2 },
      },
    ],
  };
}

/** Precision, recall and F1 across decision thresholds. */
export function thresholdsChart(
  points: readonly ThresholdPoint[],
  o: ChartOpts = {},
): EChartsOption | null {
  const ps = [...points].sort((a, b) => a.threshold - b.threshold);
  if (!ps.length) return null;
  const line = (
    name: string,
    pick: (p: ThresholdPoint) => number | null,
    symbol: string,
    type: 'solid' | 'dashed' | 'dotted',
  ) => ({
    name,
    type: 'line' as const,
    data: ps.map((p) => [p.threshold, finite(pick(p)) ? round(pick(p)!, 4) : null]),
    symbol,
    symbolSize: 8,
    connectNulls: false,
    lineStyle: { type },
  });
  return {
    animation: o.animate !== false,
    tooltip: { trigger: 'axis' },
    legend: { data: ['Precision', 'Recall', 'F1'] },
    grid: { left: 50, right: 20, top: 40, bottom: 40 },
    xAxis: { type: 'value', name: 'Threshold', min: 0, max: 1 },
    yAxis: { type: 'value', min: 0, max: 1 },
    series: [
      line('Precision', (p) => p.precision, 'circle', 'solid'),
      line('Recall', (p) => p.recall, 'triangle', 'dashed'),
      line('F1', (p) => p.f1, 'rect', 'dotted'),
    ],
  };
}
