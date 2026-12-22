import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, type Observable, type Subscription, filter, pairwise, startWith } from 'rxjs';

import { RealtimeService, type RealtimeEventName } from '@core/realtime/realtime.service';
import { type FeedMode, pollIntervalMs } from '@features/research-studio/model/activity';

import {
  DOSSIER_VIEWS,
  dossierViewsOf,
  isStrategyKind,
  type DossierView,
} from '../model/dossier-logic';

interface ActivityPush {
  id?: string;
  eventId?: number;
  kind?: string;
}

export interface DossierTickle {
  cause: 'push' | 'poll' | 'reconnect' | 'visible';
  kind?: string;
  views: DossierView[];
}

/** The SX-4 hub method (engine `StrategyIntelligenceRealtime.ActivityMethod`). */
export const STRATEGY_ACTIVITY_METHOD = 'smxStrategyActivity';

/**
 * Keeps the dossier views current. The engine records SX-4 history (`strategy.admissionRecorded | retirementDiagnosed |
 * rehabilitationProposed | rehabilitationProgressed`) in RI's durable history and pushes it ONLY as `smxStrategyActivity`
 * to the organisation's active members holding smx.read (fail closed; never on researchIntelligenceActivity). Tickles:
 * each page re-reads what the kind concerns. While the hub is down the area polls (10 s; 60 s safety poll while live;
 * nothing while hidden). Redeliveries are dropped by id. The method must be in `REALTIME_EVENTS` (core) to be delivered.
 */
@Injectable()
export class DossierActivityService {
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  readonly mode = signal<FeedMode>('polling');
  private readonly tickles = new Subject<DossierTickle>();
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
            this.tickles.next({ cause: 'reconnect', views: [...DOSSIER_VIEWS] });
          this.schedule();
        }),
    );
    this.mode.set(this.realtime.state() === HubConnectionState.Connected ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);
    this.subs.push(
      this.realtime
        .on<ActivityPush>(STRATEGY_ACTIVITY_METHOD as RealtimeEventName)
        .pipe(filter((e) => !!e && isStrategyKind(e.kind)))
        .subscribe((e) => this.push(e)),
    );
    if (typeof document !== 'undefined') {
      this.visibility = () => {
        if (document.visibilityState === 'visible')
          this.tickles.next({ cause: 'visible', views: [...DOSSIER_VIEWS] });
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

  private push(e: ActivityPush): void {
    const key = `${e.id ?? ''}:${e.eventId ?? ''}:${e.kind}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    if (this.seen.size > 2000) this.seen.delete(this.seen.values().next().value as string);
    this.tickles.next({ cause: 'push', kind: e.kind, views: dossierViewsOf(e.kind) });
  }

  /** Tickles that concern `view`. */
  changes(view: DossierView): Observable<DossierTickle> {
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
      this.tickles.next({ cause: 'poll', views: [...DOSSIER_VIEWS] });
      this.schedule();
    }, ms);
  }
}
