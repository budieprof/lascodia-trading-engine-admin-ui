import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import {
  Subject,
  type Observable,
  type Subscription,
  filter,
  map,
  pairwise,
  startWith,
} from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';

import { type FeedMode, pollIntervalMs } from '../../model/activity';
import { type RiView, isActivityEvent, viewsOf } from '../model/ri-logic';
import type { FreshnessChangedEvent, ResearchActivityEvent } from '../types/ri.types';

const ALL_VIEWS: RiView[] = [
  'briefing',
  'programmes',
  'mandates',
  'agents',
  'findings',
  'freshness',
  'performance',
  'deployment',
  'imports',
  'admin',
  'judgment',
  'design',
  'stopping',
  'method',
  'boundary',
  'proposals',
];

/** One refresh request: the views it concerns and why (`push` = a realtime event, `poll` = the safety poll, …). */
export interface RiTickle {
  views: RiView[];
  cause: 'push' | 'poll' | 'reconnect' | 'visible';
  event?: ResearchActivityEvent | FreshnessChangedEvent;
}

/**
 * Keeps every Research Intelligence view current (plan §8 realtime; the Studio W7 pattern). The engine pushes
 * `researchIntelligenceActivity` (agent run/step state, mandates, switches, autonomy, the loop's investigations, Critic
 * passes and designs … — a tickle with ids and the engine's summary only) and `researchFreshnessChanged` (buckets that
 * changed state) to the organisation's `intel.read` holders only (engine F-3: hub group `tenant:{id}:perm:intel.read`,
 * joined at connection time; loop and memory events go to their question's audience — a sealed one is never pushed, a
 * private study's only to its readers). Neither carries rows: each page
 * re-reads what it shows when a tickle concerns it. While the hub is down the area polls (10 s; 60 s safety poll while
 * live; nothing while the tab is hidden), and on reconnect / tab return every view catches up at once — a missed push only
 * delays a view. Duplicate pushes (the relay is at-least-once with deterministic ids) are dropped by event id.
 * Provided by the area's shell, so it lives exactly as long as an RI page is open.
 */
@Injectable()
export class RiActivityService {
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = signal<FeedMode>('polling');
  /** The newest activity summaries (engine words), newest first, at most 20. */
  readonly recent = signal<ResearchActivityEvent[]>([]);
  readonly lastEventAt = signal<number | null>(null);

  private readonly tickles = new Subject<RiTickle>();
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
            this.tickles.next({ views: ALL_VIEWS, cause: 'reconnect' });
          this.schedule();
        }),
    );
    const live = this.realtime.state() === HubConnectionState.Connected;
    this.mode.set(live ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);

    this.subs.push(
      this.realtime
        .on<unknown>('researchIntelligenceActivity')
        .pipe(filter(isActivityEvent))
        .subscribe((e) => {
          if (!this.firstDelivery(`a:${e.eventId ?? ''}:${e.dedupeKey ?? ''}:${e.id ?? ''}`))
            return;
          this.recent.set([e, ...this.recent()].slice(0, 20));
          this.lastEventAt.set(Date.now());
          this.tickles.next({ views: viewsOf(e), cause: 'push', event: e });
        }),
      this.realtime
        .on<unknown>('researchFreshnessChanged')
        .pipe(
          filter(
            (p): p is FreshnessChangedEvent =>
              !!p && typeof p === 'object' && Array.isArray((p as FreshnessChangedEvent).changes),
          ),
        )
        .subscribe((e) => {
          if (!this.firstDelivery(`f:${e.id ?? ''}:${e.source}`)) return;
          this.lastEventAt.set(Date.now());
          this.tickles.next({ views: ['freshness'], cause: 'push', event: e });
        }),
    );

    if (typeof document !== 'undefined') {
      this.visibility = () => {
        if (document.visibilityState === 'visible')
          this.tickles.next({ views: ALL_VIEWS, cause: 'visible' });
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
  changes(view: RiView): Observable<RiTickle> {
    return this.tickles.pipe(filter((t) => t.views.includes(view)));
  }

  /** The freshness pushes themselves (the heatmap names the changed buckets). */
  freshnessPushes(): Observable<FreshnessChangedEvent> {
    return this.tickles.pipe(
      filter((t) => t.cause === 'push' && !!t.event && 'changes' in (t.event as object)),
      map((t) => t.event as FreshnessChangedEvent),
    );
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
      this.tickles.next({ views: ALL_VIEWS, cause: 'poll' });
      this.schedule();
    }, ms);
  }
}
