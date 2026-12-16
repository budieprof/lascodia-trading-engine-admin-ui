/**
 * Chart models for the studio: the interactive target chart (price, each bar's outcome, the selected bar's entry,
 * barriers and window, feature panes), the fold timeline, and the lookups that link a chart to its definitions.
 * Every chart here has a tabular equivalent built from the same data (plan §9 "tabular equivalents for every
 * chart").
 */
import type { EChartsOption } from 'echarts';

import type { FoldWindow, StudyPreview } from '../research-studio.types';
import type { BarInspection } from './bar-inspector';
import { engineUtcMs, foldLabel, formatUtc } from './studio-format';

export const OUTCOME_COLORS: Readonly<Record<string, string>> = {
  Profit: '#16a34a',
  Stop: '#dc2626',
  StopGap: '#991b1b',
  Timeout: '#a16207',
  Horizon: '#2563eb',
  Censored: '#6b7280',
  NoAtr: '#9ca3af',
  NoEntryBar: '#9ca3af',
};

/** Outcome glyphs so the chart never relies on colour alone. */
export const OUTCOME_SYMBOLS: Readonly<Record<string, string>> = {
  Profit: 'triangle',
  Stop: 'diamond',
  StopGap: 'diamond',
  Timeout: 'rect',
  Horizon: 'circle',
  Censored: 'emptyCircle',
  NoAtr: 'emptyCircle',
  NoEntryBar: 'emptyCircle',
};

export interface TargetChartOptions {
  features: readonly string[];
  selected: number | null;
  inspection: BarInspection | null;
  /** Window of bars to show (indexes), e.g. from a zoom; null = all. */
  dark?: boolean;
}

/**
 * Candles + outcome markers on top, selected features below; the selected bar gets its target window shaded,
 * the entry and both barriers drawn, and its resolution marked. Category axis by index so clicks map to bars.
 */
export function targetChartOptions(p: StudyPreview, o: TargetChartOptions): EChartsOption {
  const idx = p.times.map((_, i) => i);
  // Bar opens in UTC (the axis says so), whatever zone suffix the engine wrote.
  const labels = p.times.map((t) => formatUtc(t, 'yyyy-MM-dd HH:mm', false));
  const candles = idx.map((i) => [p.open[i], p.close[i], p.low[i], p.high[i]]);
  const byOutcome = new Map<string, [number, number][]>();
  idx.forEach((i) => {
    const out = p.outcomes[i] ?? 'Unknown';
    // '' = a context bar with no outcome of its own (the run-decision inspector marks only its decision): no marker.
    if (out === '') return;
    const list = byOutcome.get(out) ?? [];
    list.push([i, p.close[i]]);
    byOutcome.set(out, list);
  });
  const series: NonNullable<EChartsOption['series']> = [
    {
      name: 'Price (BID)',
      type: 'candlestick',
      data: candles,
      xAxisIndex: 0,
      yAxisIndex: 0,
      itemStyle: {
        color: '#16a34a',
        color0: '#dc2626',
        borderColor: '#16a34a',
        borderColor0: '#dc2626',
      },
    },
  ];
  for (const [outcome, pts] of byOutcome) {
    series.push({
      name: `Outcome: ${outcome}`,
      type: 'scatter',
      data: pts,
      xAxisIndex: 0,
      yAxisIndex: 0,
      symbol: OUTCOME_SYMBOLS[outcome] ?? 'circle',
      symbolSize: 5,
      itemStyle: { color: OUTCOME_COLORS[outcome] ?? '#6b7280', opacity: 0.75 },
      z: 3,
    });
  }
  const ins = o.inspection;
  if (ins && o.selected != null) {
    const t = ins.target;
    const markLines: { name: string; yAxis: number; lineStyle: Record<string, unknown> }[] = [];
    if (t.entryPrice != null)
      markLines.push({
        name: 'Entry',
        yAxis: t.entryPrice,
        lineStyle: { color: '#2563eb', type: 'solid' },
      });
    if (t.profitPrice != null)
      markLines.push({
        name: 'Profit barrier',
        yAxis: t.profitPrice,
        lineStyle: { color: '#16a34a', type: 'dashed' },
      });
    if (t.stopPrice != null)
      markLines.push({
        name: 'Stop barrier',
        yAxis: t.stopPrice,
        lineStyle: { color: '#dc2626', type: 'dashed' },
      });
    const windowEnd = t.resolveIndex ?? t.horizonEndIndex ?? p.times.length - 1;
    series.push({
      name: 'Selected bar',
      type: 'scatter',
      xAxisIndex: 0,
      yAxisIndex: 0,
      data: [[o.selected, p.high[o.selected]]],
      symbol: 'pin',
      symbolSize: 26,
      itemStyle: { color: '#7c3aed' },
      z: 5,
      markArea:
        t.entryIndex != null
          ? {
              silent: true,
              itemStyle: { color: 'rgba(124,58,237,0.08)' },
              data: [[{ name: 'Target window', xAxis: t.entryIndex }, { xAxis: windowEnd }]],
            }
          : undefined,
      markLine: markLines.length
        ? {
            silent: true,
            symbol: 'none',
            label: { formatter: '{b}', position: 'insideEndTop' },
            data: markLines,
          }
        : undefined,
    });
    // The engine's resolution bar (W11c trace), marked at its close: the trace names the bar, not an exit price.
    if (t.resolveIndex != null) {
      series.push({
        name: 'Resolution bar',
        type: 'scatter',
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: [[t.resolveIndex, p.close[t.resolveIndex]]],
        symbol: 'circle',
        symbolSize: 10,
        itemStyle: {
          color: OUTCOME_COLORS[t.outcome] ?? '#111827',
          borderColor: '#fff',
          borderWidth: 1,
        },
        z: 6,
      });
    }
  }
  for (const f of o.features) {
    const values = p.features[f] ?? [];
    series.push({
      name: f,
      type: 'line',
      data: idx.map((i) => values[i] ?? null),
      showSymbol: false,
      connectNulls: false,
      xAxisIndex: 1,
      yAxisIndex: 1,
      lineStyle: { width: 1 },
    });
  }
  return {
    animation: false,
    tooltip: { trigger: 'axis', axisPointer: { type: 'cross' } },
    legend: { top: 0, type: 'scroll' },
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    grid: [
      { left: 64, right: 24, top: 34, height: '50%' },
      { left: 64, right: 24, top: '68%', height: '20%' },
    ],
    xAxis: [
      {
        type: 'category',
        data: labels,
        gridIndex: 0,
        axisLabel: { show: false },
        boundaryGap: true,
      },
      { type: 'category', data: labels, gridIndex: 1, boundaryGap: true, name: 'UTC' },
    ],
    yAxis: [
      { type: 'value', gridIndex: 0, scale: true },
      { type: 'value', gridIndex: 1, scale: true },
    ],
    dataZoom: [
      {
        type: 'inside',
        xAxisIndex: [0, 1],
        startValue: Math.max(0, (o.selected ?? p.times.length) - 150),
        endValue: Math.min(p.times.length - 1, (o.selected ?? p.times.length) + 60),
      },
      { type: 'slider', xAxisIndex: [0, 1], height: 16, bottom: 0 },
    ],
    series,
  };
}

// ── Fold timeline ───────────────────────────────────────────────────────────

export type SegmentKind = 'fit' | 'calibration' | 'test' | 'holdout' | 'warmup';

export interface TimelineSegment {
  kind: SegmentKind;
  fromUtc: string;
  toUtc: string;
  leftPct: number;
  widthPct: number;
}

export interface TimelineRow {
  label: string;
  fold: number | null;
  segments: TimelineSegment[];
}

export interface FoldTimeline {
  fromUtc: string;
  toUtc: string;
  rows: TimelineRow[];
  ticks: { label: string; leftPct: number }[];
  /** The last development decision instant (holdout start, else the dataset end). */
  cutoffUtc: string;
  cutoffPct: number;
}

/** Fit / calibration / test bands per fold over the dataset range, plus the reserved holdout. */
export function foldTimeline(
  fromUtc: string,
  toUtc: string,
  folds: readonly FoldWindow[],
  holdoutFromUtc: string | null,
): FoldTimeline | null {
  const a = engineUtcMs(fromUtc) ?? NaN;
  const b = engineUtcMs(toUtc) ?? NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
  const span = b - a;
  const pct = (ms: number) => Math.min(100, Math.max(0, ((ms - a) / span) * 100));
  const seg = (kind: SegmentKind, f: string, t: string): TimelineSegment => ({
    kind,
    fromUtc: f,
    toUtc: t,
    leftPct: pct(engineUtcMs(f) ?? NaN),
    widthPct: Math.max(0.2, pct(engineUtcMs(t) ?? NaN) - pct(engineUtcMs(f) ?? NaN)),
  });
  const rows: TimelineRow[] = folds.map((w) => ({
    label: foldLabel(w.index),
    fold: w.index,
    segments: [
      seg('fit', w.fitStartUtc, w.calibrationStartUtc),
      seg('calibration', w.calibrationStartUtc, w.testStartUtc),
      seg('test', w.testStartUtc, w.testEndUtc),
    ],
  }));
  const holdout =
    holdoutFromUtc && (engineUtcMs(holdoutFromUtc) ?? NaN) < b ? holdoutFromUtc : null;
  if (holdout)
    rows.push({ label: 'Holdout', fold: null, segments: [seg('holdout', holdout, toUtc)] });
  const ticks: FoldTimeline['ticks'] = [];
  const startYear = new Date(a).getUTCFullYear();
  const endYear = new Date(b).getUTCFullYear();
  const step = Math.max(1, Math.ceil((endYear - startYear + 1) / 12));
  for (let y = startYear; y <= endYear + 1; y += step) {
    const ms = Date.UTC(y, 0, 1);
    if (ms >= a && ms <= b) ticks.push({ label: String(y), leftPct: pct(ms) });
  }
  const cutoff = holdout ?? toUtc;
  return {
    fromUtc,
    toUtc,
    rows,
    ticks,
    cutoffUtc: cutoff,
    cutoffPct: pct(engineUtcMs(cutoff) ?? NaN),
  };
}

// ── Links between charts and definitions ────────────────────────────────────

/**
 * The 1-based line of the `plot()` that defines feature `output` in a Pine program (`plot(x, "name")`,
 * `plot(x, title = "name")`), or null.
 */
export function plotLineOf(source: string, output: string): number | null {
  const esc = output.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `\\bplot\\s*\\((?:[^()"']|\\([^()]*\\))*?(?:title\\s*=\\s*)?["']${esc}["']`,
  );
  const lines = source.split('\n');
  for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i + 1;
  return null;
}

/** Downsampled rows for the tabular equivalent of the target chart (every bar when small, else every k-th + outcomes). */
export function sampleIndexes(length: number, max = 500, always: readonly number[] = []): number[] {
  if (length <= max) return Array.from({ length }, (_, i) => i);
  const step = Math.ceil(length / max);
  const set = new Set<number>(always.filter((i) => i >= 0 && i < length));
  for (let i = 0; i < length; i += step) set.add(i);
  set.add(length - 1);
  return [...set].sort((x, y) => x - y);
}
