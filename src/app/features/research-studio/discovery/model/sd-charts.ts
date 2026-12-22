/**
 * Chart options for the strategy discovery pages, on the kit's chart language (`rkBaseOption` + `rkStyleChart`). Each
 * builder plots only what the DTO carries and has a table twin (`*Table`) with the same numbers (dataviz relief rule).
 */
import type { EChartsOption } from 'echarts';

import {
  type RkChartTable,
  num,
  rkBaseOption,
  rkStyleChart,
  utcStamp,
} from '@shared/components/research-kit';

import type { ReportSeries, RuleExecution } from '../types/sd.types';

/** One line per report series (all on ONE axis: the series of one chart share a unit — never two y-axes). */
export function seriesOption(series: readonly ReportSeries[], dark: boolean): EChartsOption {
  const unit = series[0]?.unit ?? '';
  const base = rkBaseOption(dark, unit);
  return rkStyleChart(
    {
      ...base,
      legend: series.length > 1 ? { top: 0, left: 0 } : undefined,
      xAxis: { ...base.xAxis, type: 'time' },
      yAxis: { ...base.yAxis, type: 'value', scale: true },
      series: series.map((s) => ({
        name: s.name,
        type: 'line',
        showSymbol: false,
        data: s.points.map((p) => [p.atUtc, p.value]),
      })),
    } as EChartsOption,
    dark,
  );
}

export function seriesTable(series: readonly ReportSeries[]): RkChartTable {
  const times = [...new Set(series.flatMap((s) => s.points.map((p) => p.atUtc)))].sort();
  return {
    columns: ['Time (UTC)', ...series.map((s) => `${s.name} (${s.unit})`)],
    rows: times.map((t) => [
      utcStamp(t),
      ...series.map((s) => {
        const p = s.points.find((x) => x.atUtc === t);
        return p ? num(p.value, 4) : '—';
      }),
    ]),
  };
}

/** Representative decisions: each fill at its price and time, entries and exits as separate series. */
export function decisionsOption(ex: RuleExecution, dark: boolean): EChartsOption {
  const base = rkBaseOption(dark, 'price');
  const byKind = new Map<string, [string, number][]>();
  for (const f of ex.fills)
    byKind.set(f.kind, [...(byKind.get(f.kind) ?? []), [f.timeUtc, f.price]]);
  return rkStyleChart(
    {
      ...base,
      legend: { top: 0, left: 0 },
      xAxis: { ...base.xAxis, type: 'time' },
      yAxis: { ...base.yAxis, type: 'value', scale: true },
      series: [...byKind.entries()].map(([kind, data]) => ({
        name: kind,
        type: 'scatter',
        symbolSize: 7,
        data,
      })),
    } as EChartsOption,
    dark,
  );
}

export function decisionsTable(ex: RuleExecution): RkChartTable {
  return {
    columns: ['Time (UTC)', 'Kind', 'Price', 'Lots', 'Signal', 'Order'],
    rows: ex.fills.map((f) => [
      utcStamp(f.timeUtc),
      f.kind,
      num(f.price, 5),
      num(f.lots, 2),
      f.signalId,
      f.orderId,
    ]),
  };
}
