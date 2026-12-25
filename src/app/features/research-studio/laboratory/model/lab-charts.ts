/**
 * Chart options for the laboratory pages on the kit's chart language (`rkBaseOption` + `rkStyleChart`), each with a table
 * twin carrying the same numbers (dataviz relief rule). Only what the record carries is plotted: a missing value is a gap,
 * never zero. Pure: specs drive it.
 */
import type { EChartsOption } from 'echarts';

import {
  type RkChartTable,
  rkBaseOption,
  rkIntervalSeries,
  rkStyleChart,
} from '@shared/components/research-kit';

import type { LabCoalition, LabProtocolCurve, LabShare } from '../types/lab.types';
import { pct, rText } from './lab.logic';

/** Shapley share per step (bar) with its order-sensitivity range (min–max marginal effect over all orderings). */
export function sharesOption(shares: readonly LabShare[], dark: boolean): EChartsOption {
  const base = rkBaseOption(dark, 'R');
  const names = shares.map((s) => s.player);
  return rkStyleChart(
    {
      ...base,
      xAxis: { ...base.xAxis, type: 'category', data: names },
      yAxis: { ...base.yAxis, type: 'value', scale: true },
      series: [
        { name: 'Shapley share (R)', type: 'bar', data: shares.map((s) => s.value) },
        rkIntervalSeries(
          'Order range (R)',
          shares.map((s) => ({ x: s.player, low: s.minMarginal, high: s.maxMarginal })),
          dark,
          1,
        ),
      ],
    } as EChartsOption,
    dark,
  );
}

export function sharesTable(shares: readonly LabShare[]): RkChartTable {
  return {
    columns: [
      'Step',
      'Shapley share (R)',
      'Smallest marginal (R)',
      'Largest marginal (R)',
      'Alone (R)',
    ],
    rows: shares.map((s) => [
      s.player,
      rText(s.value, true),
      rText(s.minMarginal, true),
      rText(s.maxMarginal, true),
      rText(s.singleStep, true),
    ]),
  };
}

export function coalitionsTable(rows: readonly LabCoalition[]): RkChartTable {
  return {
    columns: ['Mask', 'Realistic steps', 'Value (R)', 'Trades', 'Trial'],
    rows: rows.map((c) => [
      String(c.mask),
      c.present.length ? c.present.join(' + ') : 'none (idealised)',
      rText(c.value),
      c.trades === null ? 'not recorded' : String(c.trades),
      c.trialId === null ? 'not recorded' : `#${c.trialId}`,
    ]),
  };
}

/**
 * One protocol's recovery curve for ONE correlated-variant count k: signal strength on the axis, one line per number of
 * independent episodes (≤ 3 series, within the palette), the Wilson 95% interval as whiskers. A grid with k ∈ {1, 10, 50}
 * is three small charts — the plan's "one series per episodes × k" without folding a 9th series into "Other".
 */
export function recoveryOption(
  curve: LabProtocolCurve,
  k: number,
  strengths: readonly number[],
  episodes: readonly number[],
  dark: boolean,
): EChartsOption {
  const base = rkBaseOption(dark, '%');
  const cats = strengths.map((s) => `${s} pips`);
  const series: Record<string, unknown>[] = [];
  episodes.forEach((e, slot) => {
    const cells = strengths.map((s) =>
      curve.cells.find((c) => c.strengthPips === s && c.episodes === e && c.variants === k),
    );
    const as = (v: number | null | undefined) => (v === null || v === undefined ? null : v * 100);
    series.push({
      name: `${e} episodes`,
      type: 'line',
      data: cells.map((c) => as(c?.recovered.rate)),
      connectNulls: false,
    });
    series.push(
      rkIntervalSeries(
        `${e} episodes · 95% interval`,
        cells.map((c, i) => ({
          x: cats[i],
          low: as(c?.recovered.low),
          high: as(c?.recovered.high),
        })),
        dark,
        slot,
      ),
    );
  });
  return rkStyleChart(
    {
      ...base,
      xAxis: { ...base.xAxis, type: 'category', data: cats },
      yAxis: { ...base.yAxis, type: 'value', min: 0, max: 100 },
      series,
    } as EChartsOption,
    dark,
    { legend: 'bottom' },
  );
}

export function recoveryTable(curve: LabProtocolCurve, k: number): RkChartTable {
  const rows = curve.cells
    .filter((c) => c.variants === k)
    .sort(
      (a, b) =>
        (a.episodes ?? 0) - (b.episodes ?? 0) || (a.strengthPips ?? 0) - (b.strengthPips ?? 0),
    );
  return {
    columns: ['Strength (pips)', 'Episodes', 'Recovered', 'Rate', 'Wilson 95% (low–high)'],
    rows: rows.map((c) => [
      c.strengthPips === null ? 'not sent' : String(c.strengthPips),
      c.episodes === null ? 'not sent' : String(c.episodes),
      c.recovered.n ? `${c.recovered.positive ?? '?'} of ${c.recovered.n}` : 'not measured',
      pct(c.recovered.rate),
      c.recovered.low === null || c.recovered.high === null
        ? '—'
        : `${pct(c.recovered.low)} – ${pct(c.recovered.high)}`,
    ]),
  };
}
