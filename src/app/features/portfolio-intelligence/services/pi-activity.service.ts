import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, type Observable, type Subscription, filter, pairwise, startWith } from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';
import { type FeedMode, pollIntervalMs } from '@features/research-studio/model/activity';

import { ALL_PI_VIEWS, type PiView, isActivityEvent, viewsOf } from '../model/pi-logic';
import type { PortfolioActivityEvent } from '../types/pi.types';

/** One refresh request: the views it concerns and why (`push` = a realtime event, `poll` = the safety poll, …). */
export interface PiTickle {
  views: PiView[];
  cause: 'push' | 'poll' | 'reconnect' | 'visible';
  event?: PortfolioActivityEvent;
}

/**
 * Keeps every Portfolio Intelligence view current (the Studio / Research Intelligence pattern). The engine pushes
 * `portfolioIntelligenceActivity` — PI-1 history (objective / rules versions, member changes, timeline builds,
 * reconciliations, cost-model changes) and PI-2 comparison states — as tickles with ids and the engine's summary only;
 * each page re-reads what it shows. While the hub is down the area polls (10 s; a 60 s safety poll while live; nothing
 * while the tab is hidden); on reconnect / tab return every view catches up. Redeliveries (the relay is at least once
 * with deterministic ids) are dropped by id. Provided by the area shell (and by an entry point outside it), so it lives
 * exactly as long as a PI view is open.
 */
@Injectable()
export class PiActivityService {
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = signal<FeedMode>('polling');
  /** The newest activity summaries (engine words), newest first, at most 20. */
  readonly recent = signal<PortfolioActivityEvent[]>([]);

  private readonly tickles = new Subject<PiTickle>();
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
            this.tickles.next({ views: ALL_PI_VIEWS, cause: 'reconnect' });
          this.schedule();
        }),
    );
    this.mode.set(this.realtime.state() === HubConnectionState.Connected ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);

    this.subs.push(
      this.realtime
        .on<unknown>('portfolioIntelligenceActivity')
        .pipe(filter(isActivityEvent))
        .subscribe((e) => {
          if (
            !this.firstDelivery(
              `${e.id ?? ''}:${e.eventId ?? ''}:${e.dedupeKey ?? ''}:${e.kind}:${e.subjectId ?? ''}`,
            )
          )
            return;
          this.recent.set([e, ...this.recent()].slice(0, 20));
          this.tickles.next({ views: viewsOf(e), cause: 'push', event: e });
        }),
    );

    if (typeof document !== 'undefined') {
      this.visibility = () => {
        if (document.visibilityState === 'visible')
          this.tickles.next({ views: ALL_PI_VIEWS, cause: 'visible' });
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

  /** Tickles that concern `view` (a page subscribes and re-reads; it unsubscribes on destroy). */
  changes(view: PiView): Observable<PiTickle> {
    return this.tickles.pipe(filter((t) => t.views.includes(view)));
  }

  private firstDelivery(key: string): boolean {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > 2000) {
      const first = this.seen.values().next().value;
      if (first !== undefined) this.seen.delete(first);
    }
    return true;
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const ms = pollIntervalMs(this.mode(), hidden);
    if (ms == null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.tickles.next({ views: ALL_PI_VIEWS, cause: 'poll' });
      this.schedule();
    }, ms);
  }
}
