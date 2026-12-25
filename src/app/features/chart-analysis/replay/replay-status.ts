import { formatResolution, type TvResolution } from '../datafeed/resolution';

/**
 * What Bar Replay always shows (C23), pure: the replay clock, the last closed bar, the speed, where the head's prices
 * come from, and the simulation badge — so replay can never be taken for the live chart.
 *
 * Source resolution is named exactly: recorded ticks (the market-data store's own stream), a bar REBUILT from stored
 * 1-minute (1-hour) bars — a reconstruction, not ticks —, or whole bars.
 */

export type ReplaySourceKind = 'ticks' | 'reconstructed' | 'bars';

export interface ReplayStatusInput {
  /** Tick replay on (the head is a recorded tick). */
  tickMode: boolean;
  /** The tick source being replayed (null: not known yet). */
  tickSourceId: string | null;
  /** The chart's resolution. */
  resolution: TvResolution;
  /** The intrabar resolution on this chart (null: a 1m chart). */
  intrabarSource: TvResolution | null;
  /** Intrabar steps switched on. */
  intrabarOn: boolean;
  /** Why intrabar steps are not available here, when they are not (the controller's note). */
  intrabarNote: string | null;
  /** A bar is forming from intrabar bars at the head right now. */
  forming: boolean;
  playing: boolean;
  /** Steps per second (bars) or × real time (ticks). */
  speed: number;
  /** The cut instant (exclusive end of what is known), UTC ms; null outside replay. */
  clockMs: number | null;
  /** The last closed bar's open, UTC ms. */
  lastClosedMs: number | null;
}

export interface ReplayStatus {
  /** Always this: the badge never changes its words. */
  badge: 'SIMULATION';
  badgeTitle: string;
  clockMs: number | null;
  lastClosedMs: number | null;
  speedText: string;
  source: ReplaySourceKind;
  /** Short words for the source, e.g. "Recorded ticks · mt5-exness". */
  sourceText: string;
  /** What the source means for prices and paper fills. */
  sourceTitle: string;
}

export const BADGE_TITLE =
  'Bar Replay is a simulation in this browser tab: what you see stops at the replay clock, and paper trades ' +
  'are never sent to the engine or a broker.';

export function replayStatus(s: ReplayStatusInput): ReplayStatus {
  const base = {
    badge: 'SIMULATION' as const,
    badgeTitle: BADGE_TITLE,
    clockMs: s.clockMs,
    lastClosedMs: s.lastClosedMs,
  };
  if (s.tickMode) {
    return {
      ...base,
      speedText: `${s.playing ? 'Playing' : 'Paused'} · ${s.speed}× real time`,
      source: 'ticks',
      sourceText: `Recorded ticks · ${s.tickSourceId ?? 'source not known yet'}`,
      sourceTitle:
        'Every tick and book change as the market-data store recorded it. Paper fills use each tick’s own bid and ask.',
    };
  }
  const speedText = `${s.playing ? 'Playing' : 'Paused'} · ${s.speed} steps/s`;
  const res = formatResolution(s.resolution);
  if (s.intrabarSource && s.intrabarOn && !s.intrabarNote) {
    const finer = s.intrabarSource === '1' ? '1-minute' : '1-hour';
    return {
      ...base,
      speedText,
      source: 'reconstructed',
      sourceText: `${res} rebuilt from ${finer} bars${s.forming ? ' · bar forming' : ''}`,
      sourceTitle:
        `The forming ${res} bar is RECONSTRUCTED from stored ${finer} bars — not recorded ticks. Inside one ` +
        `${finer} bar the order of its high and low is not known: a paper stop and target both inside it take the stop.`,
    };
  }
  const why = !s.intrabarSource
    ? 'this is the finest stored bar'
    : !s.intrabarOn
      ? 'intrabar steps are off'
      : (s.intrabarNote ?? 'intrabar bars are not available');
  return {
    ...base,
    speedText,
    source: 'bars',
    sourceText: `Whole ${res} bars`,
    sourceTitle: `Each step reveals a whole stored ${res} bar (${why}). Inside a bar the price path is not known.`,
  };
}

/** A UTC instant as the replay strip prints it when the page gives no clock: `2026-09-14 13:00 UTC` (ticks: `…:05.123`). */
export function utcStamp(ms: number, precise = false): string {
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const day = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  const time = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  const fine = precise ? `:${p(d.getUTCSeconds())}.${p(d.getUTCMilliseconds(), 3)}` : '';
  return `${day} ${time}${fine} UTC`;
}
