import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, type Observable, type Subscription, filter, pairwise, startWith } from 'rxjs';

import { RealtimeService, type RealtimeEventName } from '@core/realtime/realtime.service';
import { type FeedMode, pollIntervalMs } from '@features/research-studio/model/activity';

import type { DiscoveryActivity } from '../types/sd.types';

/** The SD hub method (engine `StrategyDiscoveryEventKinds.SignalRMethod`). */
export const SD_ACTIVITY_METHOD = 'strategyDiscoveryActivity';

export type SdView =
  'settings' | 'campaigns' | 'campaign' | 'search' | 'families' | 'result' | 'design';

const ALL: SdView[] = [
  'settings',
  'campaigns',
  'campaign',
  'search',
  'families',
  'result',
  'design',
];

export interface SdTickle {
  cause: 'push' | 'poll' | 'reconnect' | 'visible';
  kind?: string;
  subjectId?: number | null;
  views: SdView[];
}

/** Which views an `sd.*` kind concerns (plan §5.17). An unknown `sd.` kind re-reads every view. */
export function sdViewsOf(kind: string | undefined): SdView[] {
  if (!kind) return ALL;
  if (kind === 'sd.settings.changed') return ['settings', 'campaigns', 'campaign'];
  if (kind === 'sd.attempts.progress') return ['campaign', 'search'];
  if (kind === 'sd.family.discovered') return ['campaign', 'search', 'families'];
  if (kind.startsWith('sd.confirmation.') || kind === 'sd.handoff.created')
    return ['campaigns', 'campaign', 'result'];
  if (kind.startsWith('sd.campaign.')) return ['campaigns', 'campaign', 'search', 'result'];
  return ALL;
}

export function isSdKind(kind: string | undefined): boolean {
  return typeof kind === 'string' && kind.startsWith('sd.');
}

/**
 * Keeps the strategy discovery views current. The engine pushes `strategyDiscoveryActivity` (ids and counts only) to each
 * member holding sd.read at push time; a push is a TICKLE — the page re-reads what it shows. While the hub is down the
 * area polls (10 s; 60 s safety poll while live; nothing while hidden); redeliveries are dropped by id; a reconnect
 * catches every view up. Provided by the area shell, so every page shares one subscription.
 */
@Injectable()
export class SdActivityService {
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  readonly mode = signal<FeedMode>('polling');
  private readonly tickles = new Subject<SdTickle>();
  private readonly seen = new Set<string>();
  private readonly subs: Subscription[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private visibility: (() => void) | null = null;

  constructor() {
    this.subs.push(
      toObservable(this.realtime.state)
        .pipe(startWith(this.realtime.state()), pairwise())
        .subscribe(([prev, cur]) => {
          const live = cur === HubConnectionState.Connected;
          this.mode.set(
            live ? 'live' : cur === HubConnectionState.Disconnected ? 'offline' : 'polling',
          );
          if (live && prev !== HubConnectionState.Connected)
            this.tickles.next({ cause: 'reconnect', views: ALL });
          this.schedule();
        }),
    );
    this.mode.set(this.realtime.state() === HubConnectionState.Connected ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);
    this.subs.push(
      this.realtime
        .on<DiscoveryActivity>(SD_ACTIVITY_METHOD as RealtimeEventName)
        .pipe(filter((e) => !!e && isSdKind(e.kind)))
        .subscribe((e) => this.push(e)),
    );
    if (typeof document !== 'undefined') {
      this.visibility = () => {
        if (document.visibilityState === 'visible')
          this.tickles.next({ cause: 'visible', views: ALL });
        this.schedule();
      };
      document.addEventListener('visibilitychange', this.visibility);
    }
    this.schedule();
    this.destroyRef.onDestroy(() => {
      for (const s of this.subs.splice(0)) s.unsubscribe();
      if (this.timer) clearTimeout(this.timer);
      if (this.visibility && typeof document !== 'undefined')
        document.removeEventListener('visibilitychange', this.visibility);
      this.tickles.complete();
    });
  }

  private push(e: DiscoveryActivity): void {
    const key = `${e.id ?? ''}:${e.eventId ?? ''}:${e.kind}:${e.subjectId ?? ''}`;
    if (e.id || e.eventId) {
      if (this.seen.has(key)) return;
      this.seen.add(key);
      if (this.seen.size > 2000) this.seen.delete(this.seen.values().next().value as string);
    }
    this.tickles.next({
      cause: 'push',
      kind: e.kind,
      subjectId: e.subjectId ?? null,
      views: sdViewsOf(e.kind),
    });
  }

  /** Tickles that concern `view`. */
  changes(view: SdView): Observable<SdTickle> {
    return this.tickles.pipe(filter((t) => t.views.includes(view)));
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const ms = pollIntervalMs(this.mode(), hidden);
    if (ms == null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.tickles.next({ cause: 'poll', views: ALL });
      this.schedule();
    }, ms);
  }
}
