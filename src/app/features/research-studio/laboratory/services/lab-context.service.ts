import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, type Observable, type Subscription, filter, pairwise, startWith } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RealtimeService, type RealtimeEventName } from '@core/realtime/realtime.service';
import { LOADING } from '@features/research-studio/model/panel-state';

import {
  LAB_ACTIVITY_METHOD,
  LAB_VIEWS,
  activityKey,
  isLabKind,
  labEnvelope,
  labFailure,
  labViewsOf,
  moduleState,
  type LabActivity,
  type LabState,
  type LabTickle,
  type LabView,
  type ModuleState,
} from '../model/lab.logic';
import type { LabSettings } from '../types/lab.types';
import { LabApiService } from './lab-api.service';

/** How often the views re-read while the hub is DOWN (visible tab only), and how often "not served" re-probes. */
export const LAB_POLL_MS = 15_000;
export const LAB_REPROBE_MS = 60_000;

export type LabFeedMode = 'live' | 'polling' | 'offline';

/**
 * Keeps the laboratory views current, provided by the area shell (one subscription for every page). The engine pushes
 * `alphaLabActivity` (ids and counts only) to members holding lab.read at push time; a push is a TICKLE — each page re-reads
 * what it shows (`labViewsOf` maps the kind to views). Redeliveries are dropped by `dedupeKey`. While the hub is down the
 * views poll every 15 s (visible tab only); while it is live nothing polls; a reconnect catches every view up.
 */
@Injectable()
export class LabActivityService {
  private readonly realtime = inject(RealtimeService);
  private readonly doc = inject(DOCUMENT);
  readonly mode = signal<LabFeedMode>('polling');
  private readonly tickles = new Subject<LabTickle>();
  private readonly seen = new Set<string>();
  private readonly subs: Subscription[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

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
            this.tickles.next({ cause: 'reconnect', views: LAB_VIEWS });
          this.schedule();
        }),
    );
    this.mode.set(this.realtime.state() === HubConnectionState.Connected ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);
    this.subs.push(
      this.realtime
        .on<LabActivity>(LAB_ACTIVITY_METHOD as RealtimeEventName)
        .pipe(filter((e) => !!e && isLabKind(e.kind)))
        .subscribe((e) => this.push(e)),
    );
    this.schedule();
    inject(DestroyRef).onDestroy(() => {
      for (const sub of this.subs.splice(0)) sub.unsubscribe();
      if (this.timer) clearTimeout(this.timer);
      this.tickles.complete();
    });
  }

  /** A push from the hub (public for specs). */
  push(e: LabActivity): void {
    const key = activityKey(e);
    if (key) {
      if (this.seen.has(key)) return;
      this.seen.add(key);
      if (this.seen.size > 2000) this.seen.delete(this.seen.values().next().value as string);
    }
    this.tickles.next({
      cause: 'push',
      kind: e.kind,
      subjectType: e.subjectType,
      subjectId: e.subjectId ?? null,
      views: labViewsOf(e.kind),
    });
  }

  /** Tickles that concern `view`. */
  changes(view: LabView): Observable<LabTickle> {
    return this.tickles.pipe(filter((t) => t.views.includes(view)));
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.mode() === 'live') return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.doc.visibilityState !== 'hidden')
        this.tickles.next({ cause: 'poll', views: LAB_VIEWS });
      this.schedule();
    }, LAB_POLL_MS);
  }
}

/**
 * The area's shared state, provided by the shell: the organisation's switches (`GET settings`), the module state every
 * page leads with (UNAVAILABLE while the engine does not serve the laboratory, OFF while the effective master switch is
 * off — the shipped state —, PAUSED, ON) and the person's lab.* keys. While unavailable it re-probes every minute.
 */
@Injectable()
export class LabContextService {
  private readonly api = inject(LabApiService);
  private readonly auth = inject(AuthService);
  private readonly doc = inject(DOCUMENT);

  readonly settingsState = signal<LabState<LabSettings>>(LOADING);
  readonly settings = computed(() => this.settingsState().data);
  readonly readAt = signal<string | null>(null);
  readonly module = computed<ModuleState>(() => moduleState(this.settingsState()));

  readonly canInvestigate = computed(() => this.auth.hasPermission(Permission.LabInvestigate));
  readonly canAdmin = computed(() => this.auth.hasPermission(Permission.LabAdmin));

  private readonly activity = inject(LabActivityService);

  constructor() {
    this.load();
    const sub = this.activity.changes('settings').subscribe((t) => {
      if (t.cause !== 'poll') this.load();
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
    const t = setInterval(() => {
      if (this.settingsState().status === 'unavailable' && this.doc.visibilityState !== 'hidden')
        this.load();
    }, LAB_REPROBE_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  load(): void {
    this.api.settings().subscribe({
      next: (r) => {
        this.settingsState.set(
          labEnvelope(r, 'laboratory', 'The engine refused to read the switches.', () => false),
        );
        this.readAt.set(new Date().toISOString());
      },
      error: (e) =>
        this.settingsState.set(labFailure(e, 'laboratory', 'The switches could not be read.')),
    });
  }

  adopt(s: LabSettings): void {
    this.settingsState.set({ status: 'ready', data: s, message: null });
    this.readAt.set(new Date().toISOString());
  }
}
