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

import type { DevelopmentFold, RuleExecution } from '../types/sd.types';

/** The metric a fold chart plots: the run's net return in percent. */
export const FOLD_METRIC = 'netReturnPct';

/** One bar per development fold (the finalist's sd-dev/1 record; development data only, never a test). */
export function foldsOption(folds: readonly DevelopmentFold[], dark: boolean): EChartsOption {
  const base = rkBaseOption(dark, '%');
  return rkStyleChart(
    {
      ...base,
      xAxis: { ...base.xAxis, type: 'category', data: folds.map((f) => `Fold ${f.index}`) },
      yAxis: { ...base.yAxis, type: 'value', scale: true },
      series: [
        {
          name: 'Net return (%)',
          type: 'bar',
          data: folds.map((f) => f.metrics[FOLD_METRIC] ?? null),
        },
      ],
    } as EChartsOption,
    dark,
  );
}

export function foldsTable(folds: readonly DevelopmentFold[]): RkChartTable {
  const cell = (v: number | undefined, d: number) => (v === undefined ? 'not recorded' : num(v, d));
  return {
    columns: [
      'Fold',
      'From (UTC)',
      'To (UTC)',
      'Trades',
      'Net return (%)',
      'Max drawdown (%)',
      'Sharpe',
    ],
    rows: folds.map((f) => [
      String(f.index),
      utcStamp(f.fromUtc, false),
      utcStamp(f.toUtc, false),
      cell(f.metrics['trades'], 0),
      cell(f.metrics['netReturnPct'], 2),
      cell(f.metrics['maxDrawdownPct'], 2),
      cell(f.metrics['sharpe'], 2),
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
