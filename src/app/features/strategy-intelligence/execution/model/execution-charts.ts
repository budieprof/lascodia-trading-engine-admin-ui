/**
 * ECharts options for the SX-5 views, pure (specs drive them). Each builder plots ONLY what the engine sent; an unknown
 * value is never drawn as 0 and never interpolated. One y-axis per chart, ever. Components keep fixed colour slots
 * (`COMPONENT_SLOT`: Spread, Delay, Slippage, Commission) on every chart; pages wrap the result in `rkStyleChart` and an
 * `rk-mini-chart` with its unit, clock note, empty sentence and Table view.
 */
import type { EChartsOption } from 'echarts';

import { rkChrome, rkSeriesColor } from '@shared/components/research-kit';

import type { TimelinePoint } from './execution-view';
import { msText } from './execution-view';

// ── stage timeline ──

/**
 * Where the time went: x = ms since the decision (the quote sits before it), y = the clock each stage was read on. Known
 * stages only: an unknown stage is listed beside the chart, never placed on the axis; a connector that spans an unknown
 * stage is dashed. Linear scale.
 */
export function stageTimelineChart(points: readonly TimelinePoint[], dark: boolean): EChartsOption {
  const known = points.filter((p) => p.ms !== null);
  const lanes = [...new Set(known.map((p) => p.lane))];
  const c = rkChrome(dark);
  const segments: Record<string, unknown>[] = [];
  for (let i = 0; i < known.length - 1; i++) {
    const a = known[i];
    const b = known[i + 1];
    const ia = points.indexOf(a);
    const ib = points.indexOf(b);
    const spansUnknown = points.slice(ia + 1, ib).some((p) => p.ms === null);
    segments.push({
      name: `${a.label} → ${b.label}`,
      type: 'line',
      data: [
        [a.ms, a.lane],
        [b.ms, b.lane],
      ],
      showSymbol: false,
      silent: true,
      tooltip: { show: false },
      lineStyle: { color: c.axis, width: 1.5, type: spansUnknown ? 'dashed' : 'solid' },
      z: 1,
    });
  }
  return {
    animation: false,
    tooltip: {
      trigger: 'item',
      formatter: (p: unknown) => {
        const d = (p as { data?: { tip?: string } }).data;
        return d?.tip ?? '';
      },
    },
    xAxis: {
      type: 'value',
      axisLabel: { formatter: (v: number) => msText(v) },
    },
    yAxis: { type: 'category', data: lanes, inverse: true },
    series: [
      ...segments,
      {
        name: 'Stages',
        type: 'scatter',
        symbolSize: 10,
        z: 2,
        itemStyle: { color: rkSeriesColor(0, dark) },
        label: {
          show: true,
          position: 'top',
          fontSize: 10.5,
          color: c.ink,
          formatter: (p: unknown) => (p as { data?: { label?: string } }).data?.label ?? '',
        },
        data: known.map((p) => ({
          value: [p.ms, p.lane],
          label: p.label,
          tip: `${p.label}: ${msText(p.ms)} since the decision · ${p.lane}`,
        })),
      },
    ],
  } as EChartsOption;
}

// ── waterfalls ──

export interface WaterfallStep {
  readonly name: string;
  /** The step (or, for `start` / `end`, the level). null = unknown: the bridge stops here. */
  readonly value: number | null;
  readonly kind: 'start' | 'step' | 'end';
  /** Component slot (0-based) for a step; start / end bars are neutral. */
  readonly slot?: number | null;
  /** The component does not apply: a labelled gap, never a bar. */
  readonly notApplicable?: boolean;
  /** Text on the bar (signed, with its unit). */
  readonly text: string;
}

/**
 * A waterfall on one value axis: start level → signed steps → end level. A negative step steps down. An unknown step
 * breaks the chain: nothing after it is drawn and the end bar is absent (never a partial sum). `reference` draws a dashed
 * line (the assumed total).
 */
export function waterfallChart(
  steps: readonly WaterfallStep[],
  dark: boolean,
  reference: { value: number | null; label: string } | null = null,
): EChartsOption {
  const c = rkChrome(dark);
  const neutral = dark ? '#8e8e93' : '#8a8a8e';
  const base: (number | null | Record<string, unknown>)[] = [];
  const bars: (Record<string, unknown> | null)[] = [];
  let level = 0;
  let broken = false;
  for (const s of steps) {
    if (broken || s.notApplicable || s.value === null) {
      if (s.value === null && !s.notApplicable) broken = true;
      base.push(null);
      bars.push(null);
      continue;
    }
    if (s.kind === 'start' || s.kind === 'end') {
      const v = s.value;
      base.push(Math.min(0, v));
      bars.push({ value: Math.abs(v), text: s.text, itemStyle: { color: neutral } });
      if (s.kind === 'start') level = v;
      continue;
    }
    const v = s.value;
    const lo = v >= 0 ? level : level + v;
    base.push(lo);
    bars.push({
      value: Math.abs(v),
      text: s.text,
      itemStyle: { color: rkSeriesColor(s.slot ?? 0, dark) },
    });
    level += v;
  }
  return {
    animation: false,
    tooltip: {
      trigger: 'item',
      formatter: (p: unknown) => {
        const q = p as { name?: string; data?: { text?: string } };
        return q.data?.text ? `${q.name}: ${q.data.text}` : '';
      },
    },
    xAxis: {
      type: 'category',
      data: steps.map((s) => (s.notApplicable ? `${s.name} (n/a)` : s.name)),
      axisLabel: { interval: 0 },
    },
    yAxis: { type: 'value', scale: false },
    series: [
      {
        name: 'base',
        type: 'bar',
        stack: 'w',
        stackStrategy: 'all',
        silent: true,
        tooltip: { show: false },
        itemStyle: { color: 'transparent', borderColor: 'transparent' },
        emphasis: { disabled: true },
        data: base,
      },
      {
        name: 'Steps',
        type: 'bar',
        stack: 'w',
        stackStrategy: 'all',
        label: {
          show: true,
          position: 'top',
          fontSize: 10.5,
          color: c.ink,
          formatter: (p: unknown) => (p as { data?: { text?: string } }).data?.text ?? '',
        },
        data: bars,
        ...(reference && reference.value !== null
          ? {
              markLine: {
                symbol: 'none',
                silent: true,
                lineStyle: { type: 'dashed', color: c.ink, width: 1 },
                label: { formatter: reference.label, color: c.ink, fontSize: 10.5 },
                data: [{ yAxis: reference.value }],
              },
            }
          : {}),
      },
    ],
  } as EChartsOption;
}

/** Realised (solid) beside assumed (hollow outline) per component, same unit, one axis. */
export function pairedComponentsChart(
  rows: readonly {
    component: string;
    slot: number;
    realised: number | null;
    assumed: number | null;
  }[],
  dark: boolean,
): EChartsOption {
  return {
    animation: false,
    tooltip: { trigger: 'axis' },
    legend: { data: ['Realised', 'Assumed'] },
    xAxis: { type: 'category', data: rows.map((r) => r.component), axisLabel: { interval: 0 } },
    yAxis: { type: 'value' },
    series: [
      {
        name: 'Realised',
        type: 'bar',
        data: rows.map((r) => ({
          value: r.realised,
          itemStyle: { color: rkSeriesColor(r.slot, dark) },
        })),
      },
      {
        name: 'Assumed',
        type: 'bar',
        data: rows.map((r) => ({
          value: r.assumed,
          itemStyle: {
            color: 'transparent',
            borderColor: rkSeriesColor(r.slot, dark),
            borderWidth: 1.5,
            borderType: 'dashed',
          },
        })),
      },
    ],
  } as EChartsOption;
}

// ── fingerprint history ──

export interface HistoryPoint {
  readonly id: number;
  readonly at: string;
  /** Excess ratio as a percentage (66.7); null = unknown (a gap, not a point). */
  readonly pct: number | null;
  readonly label: string;
  readonly current: boolean;
}

/** Excess ratio over time for one strategy × symbol × venue; the analysis on screen is highlighted. */
export function historyChart(
  points: readonly HistoryPoint[],
  barPct: number | null,
  dark: boolean,
): EChartsOption {
  const c = rkChrome(dark);
  return {
    animation: false,
    tooltip: {
      trigger: 'item',
      formatter: (p: unknown) => (p as { data?: { tip?: string } }).data?.tip ?? '',
    },
    xAxis: { type: 'time' },
    yAxis: { type: 'value' },
    series: [
      {
        name: 'Excess over the assumption',
        type: 'line',
        connectNulls: false,
        itemStyle: { color: rkSeriesColor(0, dark) },
        lineStyle: { color: rkSeriesColor(0, dark) },
        data: points.map((p) => ({
          value: [p.at, p.pct],
          tip: `#${p.id} · ${p.label}`,
          symbolSize: p.current ? 12 : 7,
          itemStyle: p.current ? { borderColor: c.text, borderWidth: 2 } : undefined,
        })),
        ...(barPct !== null
          ? {
              markLine: {
                symbol: 'none',
                silent: true,
                lineStyle: { type: 'dashed', color: c.ink, width: 1 },
                label: { formatter: `bar ${barPct} %`, color: c.ink, fontSize: 10.5 },
                data: [{ yAxis: barPct }],
              },
            }
          : {}),
      },
    ],
  } as EChartsOption;
}
