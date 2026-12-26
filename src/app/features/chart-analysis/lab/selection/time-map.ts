/**
 * P2-A · UTC instants on the price series' time axis, for the selection band and the cut veil.
 *
 * The series plots DISPLAY times (UTC shifted into the layout's zone, in seconds). The port names the visible window in
 * UTC ms (`visibleRangeMs`, read at the same clamped logical indexes), so the shift is the difference at the left edge.
 * Pure; the primitives call it each frame. (A port `logicalAtMs` would be exact across DST: requested from the lead.)
 */
import type { IChartApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts';

import { xAtLogical } from '../../chart/time-x';

/** The display-minus-UTC shift in ms, from the bar at the visible range's left edge. */
export function shiftMsOf(
  timesSec: readonly number[],
  logicalFrom: number,
  visibleFromUtcMs: number,
): number | null {
  if (timesSec.length === 0) return null;
  const i = Math.max(0, Math.min(timesSec.length - 1, Math.floor(logicalFrom)));
  return timesSec[i] * 1000 - visibleFromUtcMs;
}

/** Fractional logical index of a UTC instant: interpolated between bars, extrapolated at the ends. */
export function logicalAtUtc(
  timesSec: readonly number[],
  shiftMs: number,
  utcMs: number,
): number | null {
  const n = timesSec.length;
  if (n === 0) return null;
  const t = (utcMs + shiftMs) / 1000;
  if (n === 1) return t === timesSec[0] ? 0 : t < timesSec[0] ? -1 : 1;
  const step = (timesSec[n - 1] - timesSec[0]) / (n - 1) || 3600;
  if (t <= timesSec[0]) return (t - timesSec[0]) / step;
  if (t >= timesSec[n - 1]) return n - 1 + (t - timesSec[n - 1]) / step;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (timesSec[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = timesSec[hi] - timesSec[lo];
  return lo + (span > 0 ? (t - timesSec[lo]) / span : 0);
}

/** Index of the first bar that opens strictly after `utcMs` (n when none). */
export function firstBarAfter(timesSec: readonly number[], shiftMs: number, utcMs: number): number {
  const t = (utcMs + shiftMs) / 1000;
  let lo = 0;
  let hi = timesSec.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (timesSec[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** What a primitive reads each frame to place UTC instants. Null when the chart has no bars yet. */
export interface AxisFrame {
  timesSec: number[];
  shiftMs: number;
  xAt: (logical: number) => number | null;
}

export function axisFrame(
  chart: IChartApi | null,
  series: ISeriesApi<SeriesType, Time> | null,
  visibleRangeMs: () => { fromMs: number; toMs: number } | null,
): AxisFrame | null {
  const scale = chart?.timeScale();
  const range = scale?.getVisibleLogicalRange();
  const vis = visibleRangeMs();
  if (!scale || !range || !vis || !series) return null;
  const timesSec = series
    .data()
    .map((d) => d.time)
    .filter((t): t is number & Time => typeof t === 'number');
  const shiftMs = shiftMsOf(timesSec, range.from, vis.fromMs);
  if (shiftMs === null) return null;
  return { timesSec, shiftMs, xAt: (l) => xAtLogical(scale, l) };
}
