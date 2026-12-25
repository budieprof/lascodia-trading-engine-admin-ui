import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, type Observable, type Subscription, filter, pairwise, startWith } from 'rxjs';

import { RealtimeService, type RealtimeEventName } from '@core/realtime/realtime.service';
import { type FeedMode, pollIntervalMs } from '@features/research-studio/model/activity';

import { MARKET_VIEWS, isMarketKind, marketViewsOf, type MarketView } from '../model/market-logic';

interface ActivityPush {
  id?: string;
  eventId?: number;
  kind?: string;
}

export interface MarketTickle {
  cause: 'push' | 'poll' | 'reconnect' | 'visible';
  kind?: string;
  views: MarketView[];
}

/** The SX-2 hub method (engine `MarketActivityRealtime.ActivityMethod`, gap G1). */
export const MARKET_ACTIVITY_METHOD = 'smxMarketActivity';

/**
 * Keeps the market views current (provided by `mi-shell`). The engine records SX-2 history (`market.recordsRecorded |
 * detectorErrorsJudged | interpretationAdded | declineFlagged | comparisonQueued | comparisonStarted | comparisonCompleted
 * | comparisonFailed`) in RI's durable history and pushes it ONLY as `smxMarketActivity` to the organisation's members
 * holding smx.read (fail closed; never on researchIntelligenceActivity). Tickles: each page re-reads what the kind
 * concerns, quietly. While the hub is down the area polls (10 s; 60 s safety poll while live; nothing while hidden).
 * Redeliveries are dropped by id. The method is listed in `REALTIME_EVENTS` (core).
 */
@Injectable()
export class MarketActivityService {
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  readonly mode = signal<FeedMode>('polling');
  private readonly tickles = new Subject<MarketTickle>();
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
            this.tickles.next({ cause: 'reconnect', views: [...MARKET_VIEWS] });
          this.schedule();
        }),
    );
    this.mode.set(this.realtime.state() === HubConnectionState.Connected ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);
    this.subs.push(
      this.realtime
        .on<ActivityPush>(MARKET_ACTIVITY_METHOD as RealtimeEventName)
        .pipe(filter((e) => !!e && isMarketKind(e.kind)))
        .subscribe((e) => this.push(e)),
    );
    if (typeof document !== 'undefined') {
      this.visibility = () => {
        if (document.visibilityState === 'visible')
          this.tickles.next({ cause: 'visible', views: [...MARKET_VIEWS] });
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
    this.tickles.next({ cause: 'push', kind: e.kind, views: marketViewsOf(e.kind) });
  }

  /** Tickles that concern `view`. */
  changes(view: MarketView): Observable<MarketTickle> {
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
      this.tickles.next({ cause: 'poll', views: [...MARKET_VIEWS] });
      this.schedule();
    }, ms);
  }
}
