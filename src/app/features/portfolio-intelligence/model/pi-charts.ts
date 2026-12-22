/**
 * ECharts options for the Portfolio Intelligence views, pure. Every timeline chart shares ONE category axis — the
 * timeline's trading days on its declared clock — and every comparison chart one time axis (UTC instants of the replay).
 * A missing value is a gap (`null`, `connectNulls: false`), never a zero. Each chart also has a table beside it (WCAG
 * 1.1.1): the canvas is never the only way to read a number.
 */
import type { EChartsOption } from 'echarts';

import type { OverlaySeries } from './pi-compare';
import type { TimelinePoint } from './pi-logic';

const GRID = { left: 64, right: 16, top: 36, bottom: 36, containLabel: false };

interface Line {
  name: string;
  data: (number | null)[];
  type?: 'line' | 'bar';
  area?: boolean;
  stack?: string;
}

/** A chart over the timeline's trading days (category axis). */
export function dayChart(
  days: readonly string[],
  lines: readonly Line[],
  yName: string,
): EChartsOption {
  return {
    animation: false,
    tooltip: { trigger: 'axis' },
    legend: { top: 0, type: 'scroll' },
    grid: GRID,
    xAxis: { type: 'category', data: [...days], boundaryGap: lines.some((l) => l.type === 'bar') },
    yAxis: { type: 'value', name: yName, scale: true },
    series: lines.map((l) => ({
      name: l.name,
      type: l.type ?? 'line',
      data: l.data,
      showSymbol: false,
      connectNulls: false,
      ...(l.stack ? { stack: l.stack } : {}),
      ...(l.area ? { areaStyle: { opacity: 0.25 } } : {}),
    })),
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
  );
}

export function marginChart(points: readonly TimelinePoint[], currency: string): EChartsOption {
  return dayChart(
    points.map((p) => p.day),
    [{ name: 'Margin used', data: points.map((p) => p.marginUsed) }],
    currency,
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
      { name: 'Rejected', data: points.map((p) => p.rejected), type: 'bar', stack: 'refused' },
      { name: 'Blocked', data: points.map((p) => p.blocked), type: 'bar', stack: 'refused' },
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

/** Overlaid paths of every alternative on one UTC time axis. */
export function overlayChart(
  series: readonly OverlaySeries[],
  pick: 'equity' | 'underwater' | 'margin',
  yName: string,
): EChartsOption {
  return {
    animation: false,
    tooltip: { trigger: 'axis' },
    legend: { top: 0, type: 'scroll' },
    grid: GRID,
    xAxis: { type: 'time' },
    yAxis: { type: 'value', name: yName, scale: true },
    series: series.map((s) => ({
      name: s.label,
      type: 'line',
      data: s[pick],
      showSymbol: false,
      connectNulls: false,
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
