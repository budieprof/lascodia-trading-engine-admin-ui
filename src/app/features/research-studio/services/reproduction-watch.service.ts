import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { type Subscription, pairwise, startWith } from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';

import { type FeedMode, pollIntervalMs } from '../model/activity';
import { reproductionTickleOf } from '../model/models-logic';

export type ReproductionTickle = NonNullable<ReturnType<typeof reproductionTickleOf>>;

/**
 * Keeps a run's reproduction verdict current (review fix 2026-12-16), the way `BindingWatchService` keeps a binding: a
 * SignalR `researchStudioReproduction` push is only a TICKLE — the caller re-reads `GET runs/{id}/reproductions`, so a
 * missed push only delays the view. When the hub comes back the caller catches up at once. While `needsSafetyPoll` holds
 * (a verdict is still awaited) a safety read runs on W7's schedule (`pollIntervalMs`: slow while live, every 10 s without
 * the hub — the polling fallback —, none while the tab is hidden). Provided per component (component injector).
 */
@Injectable()
export class ReproductionWatchService {
  private readonly realtime = inject(RealtimeService);

  readonly mode = signal<FeedMode>('polling');

  private onTickle: ((t: ReproductionTickle | null) => void) | null = null;
  private accept: (t: ReproductionTickle) => boolean = () => true;
  private needsSafetyPoll: () => boolean = () => false;
  private sub: Subscription | null = null;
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
        if (live && prev !== HubConnectionState.Connected && this.onTickle) this.onTickle(null);
        this.schedule();
      });
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      this.stateSub.unsubscribe();
    });
  }

  start(opts: {
    accept: (t: ReproductionTickle) => boolean;
    onTickle: (t: ReproductionTickle | null) => void;
    needsSafetyPoll: () => boolean;
  }): void {
    this.stop();
    this.accept = opts.accept;
    this.onTickle = opts.onTickle;
    this.needsSafetyPoll = opts.needsSafetyPoll;
    this.mode.set(this.realtime.state() === HubConnectionState.Connected ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);
    this.sub = this.realtime.on<unknown>('researchStudioReproduction').subscribe((p) => {
      const t = reproductionTickleOf(p);
      if (t && this.accept(t)) this.onTickle?.(t);
    });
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
    this.sub?.unsubscribe();
    this.sub = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.visibility && typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.visibility);
    this.visibility = null;
    this.onTickle = null;
  }
}
