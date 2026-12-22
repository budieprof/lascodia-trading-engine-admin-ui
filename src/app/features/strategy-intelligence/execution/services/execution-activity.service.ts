import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, type Observable, type Subscription, filter, pairwise, startWith } from 'rxjs';

import { RealtimeService, type RealtimeEventName } from '@core/realtime/realtime.service';
import { type FeedMode, pollIntervalMs } from '@features/research-studio/model/activity';

import { executionViewsOf, isExecutionKind } from '../model/execution-logic';

interface ActivityPush {
  id?: string;
  eventId?: number;
  kind?: string;
}

export type ExecutionView = 'status' | 'chains' | 'divergences' | 'routes';

export interface ExecutionTickle {
  cause: 'push' | 'poll' | 'reconnect' | 'visible';
  kind?: string;
  views: ExecutionView[];
}

/** The SX-5 hub method (engine `ExecutionActivityRealtime.ActivityMethod`). */
export const EXECUTION_ACTIVITY_METHOD = 'smxExecutionActivity';

const ALL: ExecutionView[] = ['status', 'chains', 'divergences', 'routes'];

/**
 * Keeps the execution views current. The engine records SX-5 history (`execution.chainsRecorded | divergenceRecorded |
 * routed | stopped | reopened`) in RI's durable history and pushes it ONLY as `smxExecutionActivity` to the organisation's
 * members holding smx.read (fail closed; never on researchIntelligenceActivity). Tickles: each page re-reads what the kind
 * concerns. While the hub is down the area polls (10 s; 60 s safety poll while live; nothing while hidden). Redeliveries
 * are dropped by id. The method must be listed in `REALTIME_EVENTS` (core) for the hub to deliver it.
 */
@Injectable()
export class ExecutionActivityService {
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  readonly mode = signal<FeedMode>('polling');
  private readonly tickles = new Subject<ExecutionTickle>();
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
        .on<ActivityPush>(EXECUTION_ACTIVITY_METHOD as RealtimeEventName)
        .pipe(filter((e) => !!e && isExecutionKind(e.kind)))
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

  private push(e: ActivityPush): void {
    const key = `${e.id ?? ''}:${e.eventId ?? ''}:${e.kind}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    if (this.seen.size > 2000) this.seen.delete(this.seen.values().next().value as string);
    this.tickles.next({ cause: 'push', kind: e.kind, views: executionViewsOf(e.kind) });
  }

  /** Tickles that concern `view`. */
  changes(view: ExecutionView): Observable<ExecutionTickle> {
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
