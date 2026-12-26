/**
 * P2-D · intelligence overlays: the pure geometry (rows + range + cut → what is drawn). No chart, no Angular.
 *
 * Every number drawn is the engine's as sent: a freshness bucket's state and `effectiveTrialCount`, an exposure row's
 * window, producer kind and `trialCount`. Nothing here adds, scores or judges them; it only places them in time and
 * removes what lies after the information cut (the replay head).
 */
import type {
  FreshnessBucket,
  ResearchExposure,
} from '../../../research-studio/intelligence/types/ri.types';

/** An engine `DateTime` → epoch ms. A value without a zone is the engine's UTC (it stores UTC only). */
export function utcMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const zoned = /([zZ]|[+-]\d\d:?\d\d)$/.test(value) ? value : value + 'Z';
  const ms = Date.parse(zoned);
  return Number.isFinite(ms) ? ms : null;
}

/** The first instant of the month after the one `ms` falls in (UTC calendar): a freshness bucket's end. */
export function nextMonthStartMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

/** The time window an overlay reads: the visible range, ended at the replay head when one is set. */
export function readWindow(
  range: { fromMs: number; toMs: number } | null,
  cutMs: number | null,
): { fromMs: number; toMs: number } | null {
  if (!range) return null;
  const toMs = cutMs === null ? range.toMs : Math.min(range.toMs, cutMs);
  return toMs > range.fromMs ? { fromMs: range.fromMs, toMs } : null;
}

// ── freshness ─────────────────────────────────────────────────────────────────────────────────────

/** One freshness bucket placed on the strip: one month of one (timeframe, family) lane. */
export interface FreshnessCell {
  fromMs: number;
  toMs: number;
  /** Lane key: the bucket's timeframe and outcome family as sent. */
  lane: string;
  state: string;
  /** The engine's `effectiveTrialCount` (direct + inherited), shown as "n trials". */
  trials: number;
  confirmationSpent: boolean;
  lowerBound: boolean;
  /** True when the month runs past the cut and was cut at it. */
  clipped: boolean;
}

export interface FreshnessStrip {
  /** Lanes in the order the engine first sent them. */
  lanes: string[];
  cells: FreshnessCell[];
}

export function laneOf(b: Pick<FreshnessBucket, 'timeframe' | 'family'>): string {
  return `${b.timeframe || '*'} · ${b.family || '*'}`;
}

/** Buckets → cells. Months that start at or after the cut are dropped; a month running past it is clipped to it. */
export function freshnessStrip(
  buckets: readonly FreshnessBucket[],
  cutMs: number | null,
): FreshnessStrip {
  const lanes: string[] = [];
  const cells: FreshnessCell[] = [];
  for (const b of buckets) {
    const from = utcMs(b.periodStart);
    if (from === null) continue;
    if (cutMs !== null && from >= cutMs) continue;
    const end = nextMonthStartMs(from);
    const clipped = cutMs !== null && end > cutMs;
    const lane = laneOf(b);
    if (!lanes.includes(lane)) lanes.push(lane);
    cells.push({
      fromMs: from,
      toMs: clipped ? (cutMs as number) : end,
      lane,
      state: String(b.state),
      trials: b.effectiveTrialCount,
      confirmationSpent: b.confirmationSpent,
      lowerBound: b.lowerBound,
      clipped,
    });
  }
  return { lanes, cells };
}

/** The engine's words for a freshness state (`ResearchFreshnessState`). */
export function freshnessWord(state: string, trials: number): string {
  switch (state) {
    case 'Untouched':
      return 'Untouched';
    case 'DevelopmentUsed':
      return `Development used (${trials} trial${trials === 1 ? '' : 's'})`;
    case 'Spent':
      return 'Spent';
    default:
      return state;
  }
}

// ── exposure / laboratory trials ──────────────────────────────────────────────────────────────────

/** One exposure row drawn as a window band. */
export interface OverlayBand {
  id: number;
  fromMs: number;
  toMs: number;
  producerKind: string;
  /** The row's own `trialCount`, as sent. */
  trialCount: number;
  purpose: string;
  /** True when the window ran past the cut and was cut at it. */
  clipped: boolean;
  /** Stack row (0 = top) so overlapping windows do not hide each other. */
  lane: number;
}

export interface BandLayout {
  bands: OverlayBand[];
  /** Rows dropped because they were recorded after the cut. */
  droppedAfterCut: number;
  /** Bands that did not fit in `maxLanes` stack rows (listed, not drawn). */
  overflow: number;
}

/**
 * Exposure rows → bands. A row recorded after the cut is dropped (it could not have been known at the head); a window
 * that runs past the cut is clipped to it; a window starting at or after the cut is dropped. Overlapping windows are
 * stacked greedily in `maxLanes` rows.
 */
export function exposureBands(
  rows: readonly ResearchExposure[],
  cutMs: number | null,
  maxLanes = 6,
): BandLayout {
  let droppedAfterCut = 0;
  const placed: Omit<OverlayBand, 'lane'>[] = [];
  for (const r of rows) {
    const recorded = utcMs(r.recordedAtUtc);
    if (cutMs !== null && (recorded === null || recorded > cutMs)) {
      droppedAfterCut++;
      continue;
    }
    const from = utcMs(r.fromUtc);
    const to = utcMs(r.toUtc);
    if (from === null || to === null || to <= from) continue;
    if (cutMs !== null && from >= cutMs) {
      droppedAfterCut++;
      continue;
    }
    const clipped = cutMs !== null && to > cutMs;
    placed.push({
      id: r.id,
      fromMs: from,
      toMs: clipped ? (cutMs as number) : to,
      producerKind: String(r.producerKind),
      trialCount: r.trialCount,
      purpose: String(r.purpose),
      clipped,
    });
  }
  placed.sort((a, b) => a.fromMs - b.fromMs || b.toMs - a.toMs || a.id - b.id);
  const laneEnds: number[] = [];
  const bands: OverlayBand[] = [];
  let overflow = 0;
  for (const p of placed) {
    let lane = laneEnds.findIndex((end) => end <= p.fromMs);
    if (lane < 0) {
      if (laneEnds.length >= maxLanes) {
        overflow++;
        continue;
      }
      lane = laneEnds.length;
      laneEnds.push(p.toMs);
    } else laneEnds[lane] = p.toMs;
    bands.push({ ...p, lane });
  }
  return { bands, droppedAfterCut, overflow };
}

// ── time → x on the plotted bars ──────────────────────────────────────────────────────────────────

/**
 * Fractional bar index of a UTC instant on the plotted bars. `seconds` are the series' times (display-zone shifted,
 * ascending) and `shiftMs` the zone shift; between two bars by time, before the first and past the last by the edge
 * bar spacing. Null with fewer than two bars.
 */
export function logicalAt(seconds: readonly number[], shiftMs: number, ms: number): number | null {
  const n = seconds.length;
  if (n < 2) return null;
  const t = (ms + shiftMs) / 1000;
  if (t <= seconds[0]) return (t - seconds[0]) / (seconds[1] - seconds[0] || 1);
  const last = n - 1;
  if (t >= seconds[last])
    return last + (t - seconds[last]) / (seconds[last] - seconds[last - 1] || 1);
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (seconds[mid] <= t) lo = mid;
    else hi = mid;
  }
  return lo + (t - seconds[lo]) / (seconds[hi] - seconds[lo] || 1);
}

/**
 * The display zone's shift, read off the chart: the plotted time of the first visible bar minus its UTC time (what
 * the port's `visibleRangeMs` answers for the same bar). 0 when unknown.
 */
export function zoneShiftMs(
  seconds: readonly number[],
  firstVisibleIndex: number,
  visibleFromUtcMs: number | null,
): number {
  if (visibleFromUtcMs === null || seconds.length === 0) return 0;
  const i = Math.max(0, Math.min(seconds.length - 1, Math.floor(firstVisibleIndex)));
  return seconds[i] * 1000 - visibleFromUtcMs;
}
