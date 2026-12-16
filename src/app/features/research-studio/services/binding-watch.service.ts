import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { type Subscription, merge, map, pairwise, startWith } from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';

import { type FeedMode, pollIntervalMs } from '../model/activity';
import { type BindingTickle, bindingTickleOf } from '../model/binding-logic';

/**
 * Keeps binding views current (W11c, plan §8 replica-checked switch) the way `StudyActivityService` keeps a study's history:
 * a SignalR `researchStudioBindingRevision` / `researchStudioReplicaReport` push is only a TICKLE — the caller re-reads the
 * binding (`GET bindings/{id}`), so a missed push only delays the view. When the hub comes back the caller catches up at
 * once. While `needsSafetyPoll` holds (a staged revision awaits its replicas) a safety read runs on W7's schedule
 * (`pollIntervalMs`: slow while live, faster without the hub, none while the tab is hidden) — never the old fixed 5 s poll.
 * Provided per component (component injector).
 */
@Injectable()
export class BindingWatchService {
  private readonly realtime = inject(RealtimeService);

  readonly mode = signal<FeedMode>('polling');

  private onTickle: ((t: BindingTickle | null) => void) | null = null;
  private accept: (t: BindingTickle) => boolean = () => true;
  private needsSafetyPoll: () => boolean = () => false;
  private subs: Subscription[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private visibility: (() => void) | null = null;
  private readonly stateSub: Subscription;

  constructor() {
    this.stateSub = toObservable(this.realtime.state)
      .pipe(startWith(this.realtime.state()), pairwise())
      .subscribe(([prev, cur]) => {
        const live = cur === HubConnectionState.Connected;
        this.mode.set(
          live ? 'live' : cur === HubConnectionState.Disconnected ? 'offline' : 'polling',
        );
        // Back after a drop: catch up on whatever was pushed while offline.
        if (live && prev !== HubConnectionState.Connected && this.onTickle) this.onTickle(null);
        this.schedule();
      });
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      this.stateSub.unsubscribe();
    });
  }

  /**
   * Starts watching. `accept` picks the pushes that concern the view (e.g. one binding id); `onTickle` re-reads (`null` =
   * a reconnect or safety catch-up); `needsSafetyPoll` is asked before each scheduled read.
   */
  start(opts: {
    accept: (t: BindingTickle) => boolean;
    onTickle: (t: BindingTickle | null) => void;
    needsSafetyPoll: () => boolean;
  }): void {
    this.stop();
    this.accept = opts.accept;
    this.onTickle = opts.onTickle;
    this.needsSafetyPoll = opts.needsSafetyPoll;
    this.mode.set(this.realtime.state() === HubConnectionState.Connected ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);
    this.subs.push(
      merge(
        this.realtime
          .on<unknown>('researchStudioBindingRevision')
          .pipe(map((p) => bindingTickleOf('researchStudioBindingRevision', p))),
        this.realtime
          .on<unknown>('researchStudioReplicaReport')
          .pipe(map((p) => bindingTickleOf('researchStudioReplicaReport', p))),
      ).subscribe((t) => {
        if (t && this.accept(t)) this.onTickle?.(t);
      }),
    );
    if (typeof document !== 'undefined') {
      this.visibility = () => {
        if (document.visibilityState === 'visible' && this.needsSafetyPoll()) this.onTickle?.(null);
        this.schedule();
      };
      document.addEventListener('visibilitychange', this.visibility);
    }
    this.schedule();
  }

  /** Re-evaluates the safety schedule (call when what `needsSafetyPoll` reads changed). */
  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.onTickle || !this.needsSafetyPoll()) return;
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const ms = pollIntervalMs(this.mode(), hidden);
    if (ms == null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.onTickle?.(null);
      this.schedule();
    }, ms);
  }

  stop(): void {
    for (const s of this.subs.splice(0)) s.unsubscribe();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.visibility && typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.visibility);
    this.visibility = null;
    this.onTickle = null;
  }
}
