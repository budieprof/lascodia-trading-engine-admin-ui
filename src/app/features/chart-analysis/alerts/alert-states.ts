import type { AlertFiredPayload } from '@core/api/alerts.types';

import type { ChartAlertDto, ChartAlertFireDto } from './chart-alerts.types';

/**
 * P1-E / C22: alert states and recovery, behind the `chart-live-order-editing` switch (D5; off by default). With the
 * switch off the alert manager shows the engine's status words as before. Pure.
 */

/** What the operator reads for an alert. */
export type AlertState = 'armed' | 'triggered' | 'muted' | 'expired' | 'failed';

/**
 * The alert's state: expired (by status or by its expiry time), muted (paused), failed (its latest fire reached no
 * channel it was sent to), triggered (a "once" alert that fired), else armed.
 */
export function alertState(
  a: Pick<ChartAlertDto, 'status' | 'expiresAtUtc'>,
  now: number,
  latestFire: Pick<ChartAlertFireDto, 'deliveries'> | null,
): AlertState {
  if (a.status === 'Expired') return 'expired';
  if (a.expiresAtUtc && Date.parse(a.expiresAtUtc) <= now) return 'expired';
  if (latestFire && fireFailed(latestFire)) return 'failed';
  if (a.status === 'Paused') return 'muted';
  if (a.status === 'Triggered') return 'triggered';
  return 'armed';
}

/** A fire failed when at least one channel was attempted and none was delivered (a skip is not a failure). */
export function fireFailed(f: Pick<ChartAlertFireDto, 'deliveries'>): boolean {
  const attempted = f.deliveries.filter((d) => d.status !== 'Skipped');
  return (
    attempted.some((d) => d.status === 'Failed') && !attempted.some((d) => d.status === 'Delivered')
  );
}

export function alertStateLabel(state: AlertState): string {
  switch (state) {
    case 'armed':
      return 'Armed';
    case 'triggered':
      return 'Triggered';
    case 'muted':
      return 'Muted';
    case 'expired':
      return 'Expired';
    case 'failed':
      return 'Failed to deliver';
  }
}

/** What the operator can do about a state, in words (null = nothing needed). */
export function alertStateHint(state: AlertState): string | null {
  switch (state) {
    case 'triggered':
      return 'Fired once and stopped. Resume to arm it again.';
    case 'muted':
      return 'Paused: it does not fire until resumed.';
    case 'expired':
      return 'Past its expiry. Edit it to set a new one.';
    case 'failed':
      return 'The last fire reached no channel. Check the channels in its log.';
    default:
      return null;
  }
}

/** The newest fire of each alert in a fire log (any order in). */
export function latestFires(fires: readonly ChartAlertFireDto[]): Map<number, ChartAlertFireDto> {
  const out = new Map<number, ChartAlertFireDto>();
  for (const f of fires) {
    const cur = out.get(f.chartAlertId);
    if (!cur || Date.parse(f.firedAtUtc) > Date.parse(cur.firedAtUtc)) out.set(f.chartAlertId, f);
  }
  return out;
}

/** The identity of one fire push: a redelivered push has the same key. */
export function fireKey(
  p: Pick<AlertFiredPayload, 'source' | 'alertId' | 'fireId' | 'firedAtUtc'>,
): string {
  return `${p.source}:${p.alertId}:${p.fireId ?? p.firedAtUtc}`;
}

/**
 * Remembers recent fire pushes so a redelivery (after a reconnect, or twice on two paths) is handled once. Bounded: the
 * oldest keys are forgotten past `capacity`.
 */
export class FireDeduper {
  private readonly seen = new Set<string>();

  constructor(private readonly capacity = 500) {}

  /** True the first time this fire is seen. */
  first(p: Pick<AlertFiredPayload, 'source' | 'alertId' | 'fireId' | 'firedAtUtc'>): boolean {
    const key = fireKey(p);
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > this.capacity) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    return true;
  }
}

/** A refused or unanswered alert action, kept visible with what retrying does. */
export interface RejectedAlertAction {
  alertId: number;
  /** "Pause", "Resume", "Delete". */
  action: string;
  /** The engine's words, or that it did not answer. */
  reason: string;
}
