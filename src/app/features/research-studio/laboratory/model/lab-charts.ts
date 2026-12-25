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
  rkSeriesColor,
  rkStyleChart,
} from '@shared/components/research-kit';

import type { LabCoalition, LabInterval, LabProtocolCurve, LabShare } from '../types/lab.types';
import { pct, r3, sharesByLoss } from './lab.logic';

/** A true minus on an axis label (ECharts writes a hyphen-minus). */
export function trueMinus(v: number | string): string {
  return String(v).replace(/^-/, '−');
}

/**
 * Shapley share per step (bar) with its order-sensitivity range (min–max marginal effect over all orderings), largest loss
 * first — the same order as the table.
 */
export function sharesOption(shares: readonly LabShare[], dark: boolean): EChartsOption {
  const base = rkBaseOption(dark, 'R');
  const ordered = sharesByLoss(shares);
  return rkStyleChart(
    {
      ...base,
      xAxis: { ...base.xAxis, type: 'category', data: ordered.map((s) => s.player) },
      yAxis: { ...base.yAxis, type: 'value', scale: true, axisLabel: { formatter: trueMinus } },
      legend: { data: ['Shapley share (R)'] },
      series: [
        {
          name: 'Shapley share (R)',
          type: 'bar',
          itemStyle: { color: rkSeriesColor(0, dark) },
          data: ordered.map((s) => s.value),
        },
        // The whiskers are the order range; they carry the same colour as their bar and stay out of the legend.
        rkIntervalSeries(
          'Order range (R)',
          ordered.map((s) => ({ x: s.player, low: s.minMarginal, high: s.maxMarginal })),
          dark,
          0,
        ),
      ],
    } as EChartsOption,
    dark,
  );
}

export function sharesTable(shares: readonly LabShare[]): RkChartTable {
  return {
    columns: ['Step', 'Shapley share (R)', 'Order range (R)', 'Alone (R)'],
    rows: sharesByLoss(shares).map((s) => [
      s.player,
      r3(s.value, true),
      `${r3(s.minMarginal, true)} to ${r3(s.maxMarginal, true)}`,
      r3(s.singleStep, true),
    ]),
  };
}

/** A coalition's name: the idealised run (nothing realistic), the realistic run (every step), else its realistic steps. */
export function coalitionName(c: LabCoalition, players: number): string {
  if (c.present.length === 0) return 'idealised';
  if (players > 0 && c.present.length === players) return 'realistic';
  return c.present.join(' + ');
}

/** The coalitions sorted by value, idealised and realistic marked in their own colour (one series per role, no legend clutter). */
export function coalitionsOption(
  rows: readonly LabCoalition[],
  players: number,
  dark: boolean,
): EChartsOption {
  const base = rkBaseOption(dark, 'R');
  const sorted = [...rows]
    .filter((c) => c.value !== null)
    .sort((a, b) => (a.value as number) - (b.value as number));
  const names = sorted.map((c) => coalitionName(c, players));
  const role = (c: LabCoalition) =>
    c.present.length === 0
      ? 'idealised'
      : players > 0 && c.present.length === players
        ? 'realistic'
        : 'mixed';
  return rkStyleChart(
    {
      ...base,
      xAxis: { ...base.xAxis, type: 'category', data: names, axisLabel: { show: false } },
      yAxis: { ...base.yAxis, type: 'value', scale: true, axisLabel: { formatter: trueMinus } },
      legend: {
        data: ['Other coalitions', 'Idealised (no realistic step)', 'Realistic (every step)'],
      },
      series: [
        {
          name: 'Other coalitions',
          type: 'bar',
          stack: 'v',
          itemStyle: { color: rkSeriesColor(0, dark) },
          data: sorted.map((c) => (role(c) === 'mixed' ? c.value : null)),
        },
        {
          name: 'Idealised (no realistic step)',
          type: 'bar',
          stack: 'v',
          itemStyle: { color: rkSeriesColor(2, dark) },
          data: sorted.map((c) => (role(c) === 'idealised' ? c.value : null)),
        },
        {
          name: 'Realistic (every step)',
          type: 'bar',
          stack: 'v',
          itemStyle: { color: rkSeriesColor(1, dark) },
          data: sorted.map((c) => (role(c) === 'realistic' ? c.value : null)),
        },
      ],
    } as EChartsOption,
    dark,
    { legend: 'bottom' },
  );
}

/** The coalition table: the steps first (left-aligned), then one precision for every value. */
export function coalitionsTable(rows: readonly LabCoalition[], players = 0): RkChartTable {
  return {
    columns: ['Realistic steps', '#', 'Value (R)', 'Trades', 'Trial'],
    rows: rows.map((c) => [
      coalitionName(c, players),
      String(c.mask),
      r3(c.value),
      c.trades === null ? 'not recorded' : String(c.trades),
      c.trialId === null ? 'not recorded' : `#${c.trialId}`,
    ]),
  };
}

/** The decision drawn: idealised and realistic 95 % intervals against the minimum useful gain (a dashed line). */
export function decisionOption(
  idealised: LabInterval | null,
  realistic: LabInterval | null,
  minimumGain: number | null,
  dark: boolean,
): EChartsOption {
  const base = rkBaseOption(dark, 'R');
  const cats = ['Idealised', 'Realistic'];
  const iv = [idealised, realistic];
  return rkStyleChart(
    {
      ...base,
      xAxis: { ...base.xAxis, type: 'category', data: cats },
      yAxis: { ...base.yAxis, type: 'value', scale: true, axisLabel: { formatter: trueMinus } },
      legend: { data: ['Estimate (R)'] },
      series: [
        {
          name: 'Estimate (R)',
          type: 'scatter',
          symbolSize: 9,
          itemStyle: { color: rkSeriesColor(0, dark) },
          data: iv.map((x) => x?.estimate ?? null),
          ...(minimumGain === null
            ? {}
            : {
                markLine: {
                  silent: true,
                  symbol: 'none',
                  lineStyle: { type: 'dashed', color: rkSeriesColor(1, dark) },
                  label: {
                    formatter: `minimum gain ${trueMinus(minimumGain)} R`,
                    position: 'insideEndTop',
                  },
                  data: [{ yAxis: minimumGain }],
                },
              }),
        },
        rkIntervalSeries(
          '95 % interval (R)',
          iv.map((x, i) => ({ x: cats[i], low: x?.low ?? null, high: x?.high ?? null })),
          dark,
          0,
        ),
      ],
    } as EChartsOption,
    dark,
    { legend: 'none' },
  );
}

/**
 * One protocol's recovery curve for ONE correlated-variant count k: signal strength on a VALUE axis (pips, spaced as
 * numbers), one line per number of independent episodes, and each line's Wilson 95 % whiskers in THAT line's colour. The
 * legend lists the lines only (the note says what the whiskers are) and sits on top, clear of the axis labels.
 */
export function recoveryOption(
  curve: LabProtocolCurve,
  k: number,
  strengths: readonly number[],
  episodes: readonly number[],
  dark: boolean,
): EChartsOption {
  const base = rkBaseOption(dark, '%');
  const series: Record<string, unknown>[] = [];
  const as = (v: number | null | undefined) => (v === null || v === undefined ? null : v * 100);
  const names: string[] = [];
  episodes.forEach((e, slot) => {
    const color = rkSeriesColor(slot, dark);
    const name = `${e} episodes`;
    names.push(name);
    const cells = strengths.map((s) =>
      curve.cells.find((c) => c.strengthPips === s && c.episodes === e && c.variants === k),
    );
    series.push({
      name,
      type: 'line',
      itemStyle: { color },
      lineStyle: { color },
      data: cells.map((c, i) => [strengths[i], as(c?.recovered.rate)]),
      connectNulls: false,
    });
    series.push(
      rkIntervalSeries(
        `${name} · 95 % interval`,
        cells.map((c, i) => ({
          x: strengths[i],
          low: as(c?.recovered.low),
          high: as(c?.recovered.high),
        })),
        dark,
        slot,
      ),
    );
  });
  const lo = strengths.length ? Math.min(...strengths) : 0;
  const hi = strengths.length ? Math.max(...strengths) : 1;
  return rkStyleChart(
    {
      ...base,
      xAxis: {
        ...base.xAxis,
        type: 'value',
        min: Math.max(0, lo - 1),
        max: hi + 1,
        axisLabel: { formatter: (v: number) => `${v} pips` },
      },
      yAxis: { ...base.yAxis, type: 'value', min: 0, max: 100 },
      legend: { data: names },
      series,
    } as EChartsOption,
    dark,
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
      c.strengthPips === null ? 'unknown' : String(c.strengthPips),
      c.episodes === null ? 'unknown' : String(c.episodes),
      c.recovered.n ? `${c.recovered.positive ?? 'unknown'} of ${c.recovered.n}` : 'not measured',
      pct(c.recovered.rate),
      c.recovered.low === null || c.recovered.high === null
        ? '—'
        : `${pct(c.recovered.low)} – ${pct(c.recovered.high)}`,
    ]),
  };
}
