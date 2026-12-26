import type { IChartApi, ISeriesApi, Logical, SeriesType, Time } from 'lightweight-charts';

import { xAtLogical } from '../../chart/time-x';

/**
 * UTC ms → x on the price pane, for the results primitives. The series' bar times are the chart's (zone-shifted when the
 * page shows another time zone), so `shiftMs` gives the page's offset at an instant (0 = UTC). An instant between two
 * bars sits between them; one outside the loaded bars steps whole bars from the nearest end.
 */
export type ZoneShift = (utcMs: number) => number;

/** Fractional logical index of `chartMs` (chart-time ms) over ascending bar times in ms. Pure. */
export function logicalOf(barTimesMs: readonly number[], chartMs: number): number | null {
  const n = barTimesMs.length;
  if (n === 0) return null;
  if (n === 1) return chartMs === barTimesMs[0] ? 0 : null;
  const first = barTimesMs[0];
  const last = barTimesMs[n - 1];
  if (chartMs <= first) return (chartMs - first) / (barTimesMs[1] - first);
  if (chartMs >= last) return n - 1 + (chartMs - last) / (last - barTimesMs[n - 2]);
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (barTimesMs[mid] <= chartMs) lo = mid;
    else hi = mid;
  }
  return lo + (chartMs - barTimesMs[lo]) / (barTimesMs[hi] - barTimesMs[lo]);
}

/** A projector bound to the attached chart and series (null until attached). */
export class TimeProjector {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private times: number[] = [];
  private timesFrom: unknown = null;

  constructor(private readonly shiftMs: ZoneShift = () => 0) {}

  bind(chart: IChartApi | null, series: ISeriesApi<SeriesType> | null): void {
    this.chart = chart;
    this.series = series;
    this.timesFrom = null;
  }

  /** x of a UTC instant, or null when nothing is drawn. Recomputes the bar times only when the data changed. */
  x(utcMs: number): number | null {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return null;
    const data = series.data();
    if (data !== this.timesFrom) {
      this.timesFrom = data;
      this.times = data
        .map((d) => (typeof d.time === 'number' ? d.time * 1000 : NaN))
        .filter((t) => Number.isFinite(t));
    }
    const logical = logicalOf(this.times, utcMs + this.shiftMs(utcMs));
    if (logical === null) return null;
    return xAtLogical(
      {
        logicalToCoordinate: (l: Logical) => chart.timeScale().logicalToCoordinate(l),
        options: () => chart.timeScale().options(),
      },
      logical,
    );
  }
}
