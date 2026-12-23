import type { EChartsOption } from 'echarts';

import {
  rkIntervalSeries,
  rkStyleChart,
  type RkChartTable,
} from '@shared/components/research-kit';

import { pct, usedBands } from './ri-method';
import type { CalibrationBand, ForecastKindView } from '../types/ri-method.types';

/**
 * Reliability chart of one RI-11 forecast kind (docs/design/research-ui-kit.md §8): per used calibration band (n > 0,
 * the engine's order), the OBSERVED rate with its 95 % Wilson interval, beside the MEAN FORECAST of the band — the
 * perfect-calibration reference (a calibrated forecaster's observed rate equals its mean forecast, the diagonal of a
 * reliability diagram drawn on the band axis). All values in % (0–100). A band the engine sent without a value is not
 * drawn (null), never 0. The table view lists the same numbers as the band table it replaces.
 */

/** The x label of a band: "20–30 %". */
export function bandLabel(b: Pick<CalibrationBand, 'from' | 'to'>): string {
  return `${Math.round(b.from * 100)}–${Math.round(b.to * 100)} %`;
}

/** A probability as a % value for the chart (null stays null). */
function asPct(v: number | null | undefined): number | null {
  return v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 1000) / 10;
}

export function reliabilityOptions(
  view: Pick<ForecastKindView, 'calibration'>,
  dark: boolean,
): EChartsOption {
  const bands = usedBands(view);
  if (!bands.length) return {};
  const x = bands.map(bandLabel);
  return rkStyleChart(
    {
      tooltip: {
        trigger: 'axis',
        valueFormatter: (v: unknown) => (v == null || v === '' ? 'not recorded' : `${v} %`),
      },
      legend: { data: ['Observed', 'Mean forecast (perfect calibration)', '95 % Wilson interval'] },
      xAxis: { type: 'category', data: x, name: 'Forecast band' },
      yAxis: { type: 'value', min: 0, max: 100 },
      series: [
        {
          type: 'line',
          name: 'Mean forecast (perfect calibration)',
          data: bands.map((b) => asPct(b.meanProbability)),
          connectNulls: false,
          showSymbol: false,
          lineStyle: { type: 'dashed', width: 1.5 },
          z: 1,
        },
        {
          type: 'line',
          name: 'Observed',
          data: bands.map((b) => asPct(b.observed)),
          connectNulls: false,
          showSymbol: true,
          symbolSize: 7,
          z: 4,
        },
        rkIntervalSeries(
          '95 % Wilson interval',
          bands.map((b, i) => ({
            x: x[i],
            low: asPct(b.wilsonLower),
            high: asPct(b.wilsonUpper),
            mid: asPct(b.observed),
          })),
          dark,
          1,
        ),
      ],
    } as unknown as EChartsOption,
    dark,
    { legend: 'bottom' },
  );
}

/** The band table behind the chart's Table toggle (same columns and words as before). */
export function reliabilityTable(view: Pick<ForecastKindView, 'calibration'>): RkChartTable | null {
  const bands = usedBands(view);
  if (!bands.length) return null;
  return {
    columns: ['Band (%)', 'Forecasts', 'Mean forecast', 'Observed', '95 % interval'],
    rows: bands.map((b) => [
      `${pct(b.from, 0)}–${pct(b.to, 0)}`,
      b.n,
      pct(b.meanProbability),
      pct(b.observed),
      `${pct(b.wilsonLower)} … ${pct(b.wilsonUpper)}`,
    ]),
  };
}

/** One sentence for screen readers and the chart's alt: how many bands, and the widest miss of observed vs forecast. */
export function reliabilityAlt(view: Pick<ForecastKindView, 'calibration'>, label: string): string {
  const bands = usedBands(view);
  if (!bands.length) return `${label}: no scored forecast yet.`;
  let worst: { b: CalibrationBand; gap: number } | null = null;
  for (const b of bands) {
    if (b.observed == null || b.meanProbability == null) continue;
    const gap = Math.abs(b.observed - b.meanProbability);
    if (!worst || gap > worst.gap) worst = { b, gap };
  }
  const tail = worst
    ? ` The widest gap is in ${bandLabel(worst.b)}: observed ${pct(worst.b.observed)} against a mean forecast of ${pct(worst.b.meanProbability)}.`
    : ' No band has both an observed rate and a mean forecast.';
  return `${label}: reliability over ${bands.length} calibration band${bands.length === 1 ? '' : 's'}.${tail}`;
}
