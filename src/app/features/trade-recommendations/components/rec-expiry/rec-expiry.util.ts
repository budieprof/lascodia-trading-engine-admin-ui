import { Injectable, NgZone, inject, signal } from '@angular/core';

import type { RecExpiryDto } from '../../trade-recommendations.types';

export type RecExpiryTone = 'calm' | 'soon' | 'urgent' | 'ended';

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/**
 * One 1-second clock for every countdown on the page — a list of fifty cards shares a single timer instead of
 * running fifty. Starts on first use and keeps running for the app's life (one cheap signal write a second).
 */
@Injectable({ providedIn: 'root' })
export class RecClock {
  private readonly tick = signal(Date.now());
  readonly now = this.tick.asReadonly();
  private serverOffset?: number;

  // A delayed refresh or a change to the browser wall clock must never reopen a closed card.
  // Start the estimate at receipt. An older server sample cannot rewind a more recent one.

  /** Keep the same server-time reference while the displayed payload is unchanged. */
  serverNow(expiry?: RecExpiryDto | null): number {
    this.now(); // Subscribe countdowns to the shared tick, sample again on a confirmation click.
    const elapsed = performance.now();
    const stamp = expiry?.evaluatedAtUtc;
    if (stamp) {
      const server = Date.parse(stamp);
      if (Number.isFinite(server)) {
        this.serverOffset = Math.max(this.serverOffset ?? -Infinity, server - elapsed);
      }
    }
    return this.serverOffset == null ? Date.now() : this.serverOffset + elapsed;
  }

  constructor() {
    inject(NgZone).runOutsideAngular(() => setInterval(() => this.tick.set(Date.now()), 1_000));
  }
}

/** "1d 4h", "3h 12m", "8m", "40s" — the short form for the later clocks and "ago". */
export function shortSpan(ms: number): string {
  const a = Math.abs(ms);
  if (a >= DAY) return `${Math.floor(a / DAY)}d ${Math.floor((a % DAY) / HOUR)}h`;
  if (a >= HOUR) return `${Math.floor(a / HOUR)}h ${Math.floor((a % HOUR) / MIN)}m`;
  if (a >= MIN) return `${Math.floor(a / MIN)}m`;
  return `${Math.max(0, Math.floor(a / 1000))}s`;
}

/** How much of the binding clock's window has gone, 0-100. */
export function expiryElapsedPct(e: RecExpiryDto, now: number): number {
  const from = Date.parse(e.binding.fromUtc);
  const span = Date.parse(e.binding.atUtc) - from;
  if (!(span > 0)) return 100;
  return Math.min(100, Math.max(0, ((now - from) / span) * 100));
}

/** calm → soon (under an hour, or a quarter of the window, left) → urgent (ten minutes) → ended. */
export function expiryTone(e: RecExpiryDto, now: number): RecExpiryTone {
  const left = Date.parse(e.binding.atUtc) - now;
  if (e.state === 'ended' || left <= 0) return 'ended';
  if (left <= 10 * MIN) return 'urgent';
  if (left <= HOUR || 100 - expiryElapsedPct(e, now) <= 25) return 'soon';
  return 'calm';
}

export function manualWindowOpen(expiry: RecExpiryDto | null | undefined, now: number): boolean {
  if (!expiry) return true;
  if (expiry.state === 'ended') return false;
  if (!expiry.manualDeadlineUtc) return Date.parse(expiry.binding.atUtc) > now;
  return (
    now < Date.parse(expiry.manualDeadlineUtc) &&
    [expiry.binding, ...expiry.others].every((d) => d.kind !== 'plan' || now < Date.parse(d.atUtc))
  );
}

/** Advance independent clocks on screen between refreshes. A plan expiry ends every route. */
export function currentExpiry(e: RecExpiryDto, now: number): RecExpiryDto {
  if (!e.manualDeadlineUtc || e.state === 'ended' || Date.parse(e.binding.atUtc) > now) return e;
  const deadlines = [e.binding, ...e.others];
  const plan = deadlines.find((d) => d.kind === 'plan' && Date.parse(d.atUtc) <= now);
  const future = deadlines.filter((d) => Date.parse(d.atUtc) > now);
  if (plan || !future.length)
    return { ...e, state: 'ended', binding: plan ?? deadlines[deadlines.length - 1], others: [] };
  return { ...e, binding: future[0], others: future.slice(1) };
}
