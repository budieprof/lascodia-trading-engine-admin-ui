import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, type Subscription, filter, pairwise, startWith } from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';

import { ResearchStudioApiService } from '../research-studio-api.service';
import type { ResearchStudyEvent } from '../research-studio.types';
import {
  type FeedMode,
  concernsStudy,
  cursorOf,
  isActivityPayload,
  mergeEvents,
  pollIntervalMs,
} from '../model/activity';

const PAGE = 500;
const MAX_PAGES_PER_CATCH_UP = 20;

/**
 * One study's audit history, kept current (plan §9 "Realtime notifications + polling fallback"; "progress after
 * reconnect"). The rows are read by cursor from `GET studies/{id}/events?after=`; a SignalR `researchStudioActivity`
 * push for this study only triggers a catch-up from the last id seen. When the hub drops the feed polls, and when it
 * comes back it catches up at once — so nothing that happened while offline is missed, and a run's progress resumes.
 * Provided per editor page (component injector).
 */
@Injectable()
export class StudyActivityService {
  private readonly api = inject(ResearchStudioApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  readonly events = signal<ResearchStudyEvent[]>([]);
  readonly mode = signal<FeedMode>('polling');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly lastSyncAt = signal<number | null>(null);
  /** True once the first full read completed (later arrivals are "new"). */
  readonly ready = signal(false);

  /** Events that arrived after the first read (realtime, poll or reconnect catch-up). */
  readonly arrivals = new Subject<ResearchStudyEvent[]>();
  /** Fires when the hub reconnects after a drop (callers refresh run progress). */
  readonly reconnected = new Subject<void>();

  private studyId = 0;
  private cursor = 0;
  /** A catch-up is running (its current page request is `pageSub`). */
  private busy = false;
  private pageSub: Subscription | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Per-study subscriptions (ended by stop()). */
  private subs: Subscription[] = [];
  private readonly stateSub: Subscription;
  private visibility: (() => void) | null = null;

  constructor() {
    this.stateSub = toObservable(this.realtime.state)
      .pipe(startWith(this.realtime.state()), pairwise())
      .subscribe(([prev, cur]) => {
        const live = cur === HubConnectionState.Connected;
        this.mode.set(
          live ? 'live' : cur === HubConnectionState.Disconnected ? 'offline' : 'polling',
        );
        if (live && prev !== HubConnectionState.Connected && this.studyId) {
          this.catchUp();
          if (this.ready()) this.reconnected.next();
        }
        this.schedule();
      });
    this.destroyRef.onDestroy(() => {
      this.stop();
      this.stateSub.unsubscribe();
      this.arrivals.complete();
      this.reconnected.complete();
    });
  }

  start(studyId: number): void {
    this.stop();
    this.studyId = studyId;
    this.cursor = 0;
    this.events.set([]);
    this.ready.set(false);
    const live = this.realtime.state() === HubConnectionState.Connected;
    this.mode.set(live ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);
    this.subs.push(
      this.realtime
        .on<unknown>('researchStudioActivity')
        .pipe(filter((p) => isActivityPayload(p) && concernsStudy(p, this.studyId)))
        .subscribe(() => this.catchUp()),
    );
    if (typeof document !== 'undefined') {
      this.visibility = () => {
        if (document.visibilityState === 'visible') this.catchUp();
        this.schedule();
      };
      document.addEventListener('visibilitychange', this.visibility);
    }
    this.catchUp();
  }

  stop(): void {
    for (const s of this.subs.splice(0)) s.unsubscribe();
    this.pageSub?.unsubscribe();
    this.pageSub = null;
    this.busy = false;
    this.again = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.visibility && typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.visibility);
    this.visibility = null;
    this.studyId = 0;
  }

  /** Reads every event after the cursor (several pages if needed). Concurrent calls coalesce into one more read. */
  catchUp(): void {
    if (!this.studyId) return;
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    this.loading.set(true);
    this.readPage(0);
  }

  private readPage(page: number): void {
    const id = this.studyId;
    const sub = this.api.studyEvents(id, this.cursor, PAGE).subscribe({
      next: (r) => {
        if (id !== this.studyId) return;
        if (!r.status || !r.data) {
          this.finish(r.message ?? 'The history could not be read.');
          return;
        }
        const fresh = r.data.events.filter((e) => e.id > this.cursor);
        if (fresh.length) {
          this.events.set(mergeEvents(this.events(), fresh));
          if (this.ready()) this.arrivals.next(fresh);
        }
        this.cursor = Math.max(this.cursor, r.data.nextAfter ?? 0, cursorOf(fresh));
        if (r.data.more && page + 1 < MAX_PAGES_PER_CATCH_UP) {
          this.readPage(page + 1);
          return;
        }
        if (r.data.more) this.again = true;
        this.finish(null);
      },
      error: (e: unknown) =>
        this.finish(e instanceof Error ? e.message : 'The history could not be read.'),
    });
    // A synchronous answer has already finished (or started the next page) by now.
    if (!sub.closed) this.pageSub = sub;
  }

  private finish(error: string | null): void {
    this.busy = false;
    this.pageSub = null;
    this.loading.set(false);
    this.error.set(error);
    if (!error) {
      this.lastSyncAt.set(Date.now());
      this.ready.set(true);
    }
    if (this.again) {
      this.again = false;
      this.catchUp();
      return;
    }
    this.schedule();
  }

  /** The safety poll: slow while live, faster without the hub, none while the tab is hidden. */
  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.studyId) return;
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const ms = pollIntervalMs(this.mode(), hidden);
    if (ms == null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.catchUp();
    }, ms);
  }
}
