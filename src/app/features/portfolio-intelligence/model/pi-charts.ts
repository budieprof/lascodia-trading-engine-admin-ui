/**
 * ECharts options for the Portfolio Intelligence views, pure. Every timeline chart shares ONE category axis — the
 * timeline's trading days on its declared clock — and every comparison chart one time axis (UTC instants of the replay).
 * A missing value is a gap (`null`, `connectNulls: false`), never a zero. Each chart also has a table beside it (WCAG
 * 1.1.1): the canvas is never the only way to read a number.
 */
import type { EChartsOption } from 'echarts';

import { RK_STATUS } from '@shared/components/research-kit/rk-chart';

import type { OverlaySeries } from './pi-compare';
import type { ReconciliationMonth } from '../types/pi.types';
import type { TimelinePoint } from './pi-logic';

/** Legend BELOW the plot (it never collides with the y-axis name above it) and wraps instead of paging. */
const GRID = { left: 64, right: 16, top: 32, bottom: 64, containLabel: false };
const LEGEND = { bottom: 0, type: 'plain' as const };

interface Line {
  name: string;
  data: (number | null)[];
  type?: 'line' | 'bar';
  area?: boolean;
  stack?: string;
}

/** One point of a line series: an ISOLATED value (no neighbour on either side) carries its own marker. */
export interface LinePoint {
  value: number | null;
  symbol: 'circle' | 'none';
}

/**
 * The data of a line series with gaps. A line between nulls joins nothing, so a value whose neighbours are both
 * missing would draw NOTHING with markers off — it gets a marker of its own; every other point draws none.
 */
export function lineData(values: readonly (number | null)[]): LinePoint[] {
  return values.map((v, i) => {
    const prev = i > 0 ? values[i - 1] : null;
    const next = i < values.length - 1 ? values[i + 1] : null;
    const isolated =
      v !== null && (prev === null || prev === undefined) && (next === null || next === undefined);
    return { value: v, symbol: isolated ? 'circle' : 'none' };
  });
}

interface DayChartOptions {
  /** The y-axis starts at zero (always so for bars: a bar's length IS its value). */
  zeroBased?: boolean;
}

/** A chart over the timeline's trading days (category axis). */
export function dayChart(
  days: readonly string[],
  lines: readonly Line[],
  yName: string,
  opts: DayChartOptions = {},
): EChartsOption {
  const bars = lines.some((l) => l.type === 'bar');
  return {
    animation: false,
    tooltip: { trigger: 'axis' },
    legend: LEGEND,
    grid: GRID,
    xAxis: { type: 'category', data: [...days], boundaryGap: bars },
    // `scale: false` keeps 0 inside the extent: bars on a non-zero baseline looked full height (and hid a series).
    yAxis: { type: 'value', name: yName, scale: !(bars || opts.zeroBased) },
    series: lines.map((l) =>
      (l.type ?? 'line') === 'bar'
        ? {
            name: l.name,
            type: 'bar',
            data: [...l.data],
            ...(l.stack ? { stack: l.stack } : {}),
          }
        : {
            name: l.name,
            type: 'line',
            data: lineData(l.data),
            showSymbol: true,
            showAllSymbol: true,
            symbolSize: 6,
            connectNulls: false,
            ...(l.area ? { areaStyle: { opacity: 0.25 } } : {}),
          },
    ),
  } as EChartsOption;
}

export function equityChart(points: readonly TimelinePoint[], currency: string): EChartsOption {
  return dayChart(
    points.map((p) => p.day),
    [
      { name: 'Equity', data: points.map((p) => p.equity) },
      { name: 'Balance', data: points.map((p) => p.balance) },
    ],
    currency,
  );
}

export function underwaterChart(points: readonly TimelinePoint[]): EChartsOption {
  return dayChart(
    points.map((p) => p.day),
    [
      {
        name: 'Below the running equity peak (%)',
        data: points.map((p) => p.underwaterPct),
        area: true,
      },
    ],
    '%',
    { zeroBased: true },
  );
}

export function marginChart(points: readonly TimelinePoint[], currency: string): EChartsOption {
  return dayChart(
    points.map((p) => p.day),
    [{ name: 'Margin used', data: points.map((p) => p.marginUsed) }],
    currency,
    { zeroBased: true },
  );
}

export function costsChart(points: readonly TimelinePoint[], currency: string): EChartsOption {
  return dayChart(
    points.map((p) => p.day),
    [
      { name: 'Commission', data: points.map((p) => p.commission), type: 'bar', stack: 'cost' },
      { name: 'Swap', data: points.map((p) => p.swap), type: 'bar', stack: 'cost' },
    ],
    currency,
  );
}

export function allocationChart(points: readonly TimelinePoint[]): EChartsOption {
  return dayChart(
    points.map((p) => p.day),
    [
      { name: 'Intended lots', data: points.map((p) => p.intended), type: 'bar' },
      { name: 'Permitted lots', data: points.map((p) => p.permitted), type: 'bar' },
      { name: 'Realised lots', data: points.map((p) => p.realised), type: 'bar' },
    ],
    'lots',
  );
}

export function refusalsChart(points: readonly TimelinePoint[]): EChartsOption {
  return dayChart(
    points.map((p) => p.day),
    [
      { name: 'Rejected', data: points.map((p) => p.rejected), type: 'bar' },
      { name: 'Blocked', data: points.map((p) => p.blocked), type: 'bar' },
    ],
    'count',
  );
}

export function exposureChart(
  days: readonly string[],
  series: readonly { currency: string; data: (number | null)[] }[],
): EChartsOption {
  return dayChart(
    days,
    series.map((s) => ({ name: s.currency, data: s.data })),
    'net',
  );
}

/**
 * Overlaid paths of every alternative on one UTC time axis. `colors` (one per series, from `rkAssignSlots`) keeps an
 * alternative's colour the same on every comparison chart; the legend wraps instead of paging (it never truncates a
 * label).
 */
export function overlayChart(
  series: readonly OverlaySeries[],
  pick: 'equity' | 'underwater' | 'margin',
  yName: string,
  colors: readonly (string | undefined)[] = [],
): EChartsOption {
  return {
    animation: false,
    tooltip: { trigger: 'axis' },
    legend: { top: 0, type: 'plain' },
    grid: GRID,
    xAxis: { type: 'time' },
    yAxis: { type: 'value', name: yName, scale: pick === 'equity' },
    series: series.map((s, i) => ({
      name: s.label,
      type: 'line',
      data: s[pick],
      showSymbol: false,
      connectNulls: false,
      ...(colors[i] ? { itemStyle: { color: colors[i] }, lineStyle: { color: colors[i] } } : {}),
    })),
  } as EChartsOption;
}

/**
 * The cumulative difference of each alternative from Keep (Keep = the 0 baseline, drawn as a reference line), on one UTC
 * time axis: near-identical equity paths that overlap on an overlay chart separate here.
 */
export function deltaChart(
  series: readonly { label: string; points: readonly [string, number][] }[],
  currency: string | null,
  colors: readonly (string | undefined)[] = [],
): EChartsOption {
  return {
    animation: false,
    tooltip: { trigger: 'axis' },
    legend: { top: 0, type: 'plain' },
    grid: GRID,
    xAxis: { type: 'time' },
    yAxis: { type: 'value', name: currency ?? 'account currency', scale: false },
    series: series.map((s, i) => ({
      name: s.label,
      type: 'line',
      data: s.points.map((p) => [...p]),
      showSymbol: false,
      ...(colors[i] ? { itemStyle: { color: colors[i] }, lineStyle: { color: colors[i] } } : {}),
      ...(i === 0
        ? {
            markLine: {
              silent: true,
              symbol: 'none',
              label: { formatter: 'Keep', position: 'insideEndTop' },
              lineStyle: { type: 'dashed', width: 1 },
              data: [{ yAxis: 0 }],
            },
          }
        : {}),
    })),
  } as EChartsOption;
}

/** Bars per alternative of one measure (costs, concentration, missed signals). */
export function barsChart(
  labels: readonly string[],
  values: readonly (number | null)[],
  name: string,
): EChartsOption {
  return {
    animation: false,
    tooltip: { trigger: 'axis' },
    grid: { ...GRID, bottom: 64 },
    xAxis: { type: 'category', data: [...labels], axisLabel: { interval: 0, rotate: 20 } },
    yAxis: { type: 'value', name },
    series: [{ name, type: 'bar', data: [...values] }],
  } as EChartsOption;
}

/** A reconciliation month's label: the UTC calendar month `YYYY-MM` (not the timeline's trading-day clock). */
export function reconciliationMonthLabel(monthStartUtc: string): string {
  return (monthStartUtc ?? '').slice(0, 7);
}

/**
 * Reconciliation month by month (FR-P04), from the report the tab already loaded: the ACTUAL balance change beside the
 * EXPECTED change (trading result + cash flows) as paired bars, and the unexplained difference as a line on the same
 * money axis (one y-axis, one currency). An unavailable actual change / difference (a missing balance) is a GAP
 * (`null`), never zero. A month outside the tolerance carries a larger marker ringed in the critical status colour on its difference and is named in
 * the tooltip; the table view (`reconciliationMonthsTable`) lists the same numbers.
 */
export function reconciliationMonthsChart(
  months: readonly ReconciliationMonth[],
  currency: string,
): EChartsOption {
  const labels = months.map((m) => reconciliationMonthLabel(m.monthStartUtc));
  const finite = (v: number | null | undefined): number | null =>
    v === null || v === undefined || !Number.isFinite(v) ? null : v;
  return {
    animation: false,
    tooltip: {
      trigger: 'axis',
      valueFormatter: (v: unknown) =>
        v === null || v === undefined || v === '-'
          ? 'unavailable'
          : `${Number(v).toFixed(2)} ${currency}`,
    },
    grid: GRID,
    legend: LEGEND,
    xAxis: { type: 'category', data: labels },
    yAxis: { type: 'value', name: currency },
    series: [
      {
        name: `Actual change (${currency})`,
        type: 'bar',
        data: months.map((m) => finite(m.actualChange)),
      },
      {
        name: `Expected change (${currency})`,
        type: 'bar',
        data: months.map((m) => finite(m.expectedChange)),
      },
      {
        name: `Difference (${currency})`,
        type: 'line',
        connectNulls: false,
        data: months.map((m) => ({
          value: finite(m.difference),
          symbol: 'circle',
          symbolSize: m.withinTolerance ? 6 : 10,
          itemStyle: m.withinTolerance
            ? undefined
            : { borderColor: RK_STATUS.critical, borderWidth: 2 },
          name: m.withinTolerance ? 'within tolerance' : 'outside tolerance',
        })),
        markLine: { silent: true, symbol: 'none', label: { show: false }, data: [{ yAxis: 0 }] },
      },
    ],
  } as EChartsOption;
}

/** The chart's numbers as a table (kit Table toggle): one row per month, unavailable values worded, never 0. */
export function reconciliationMonthsTable(
  months: readonly ReconciliationMonth[],
  currency: string,
  fmt: (v: number | null | undefined) => string,
): { columns: string[]; rows: string[][] } {
  const word = (v: number | null | undefined): string =>
    v === null || v === undefined || !Number.isFinite(v) ? 'unavailable' : fmt(v);
  return {
    columns: [
      'Month (UTC)',
      `Actual change (${currency})`,
      `Expected change (${currency})`,
      `Difference (${currency})`,
      `Tolerance (± ${currency})`,
      'Within tolerance',
    ],
    rows: months.map((m) => [
      reconciliationMonthLabel(m.monthStartUtc),
      word(m.actualChange),
      word(m.expectedChange),
      word(m.difference),
      word(m.tolerance),
      m.withinTolerance ? 'within' : 'outside',
    ]),
  };
}
