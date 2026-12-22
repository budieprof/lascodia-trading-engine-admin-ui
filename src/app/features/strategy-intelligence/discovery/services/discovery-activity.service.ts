import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, type Observable, type Subscription, filter, pairwise, startWith } from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';
import { type FeedMode, pollIntervalMs } from '@features/research-studio/model/activity';

import { isDiscoveryKind, isPolicyChange } from '../model/discovery-logic';

interface ActivityPush {
  id?: string;
  eventId?: number;
  kind?: string;
}

export interface DiscoveryTickle {
  cause: 'push' | 'poll' | 'reconnect' | 'visible';
  kind?: string;
}

/**
 * Keeps the discovery views current. The engine pushes SX-1 history (`discovery.budgetsAllotted|admitted|revisitRefused|
 * revisitWouldRefuse|reserved|dispatchRefused|ranked|settled|reopened|reportPublished`) on its own hub method
 * `smxDiscoveryActivity` (audience: members holding smx.read at push time); RI's `policy.changed` on
 * `researchIntelligenceActivity` moves the split — that push reaches only `intel.read` holders (engine F-3), so a person
 * with smx.read but not intel.read sees a split change on the safety poll instead. Both are tickles; each page re-reads. While the hub is
 * down the area polls (10 s; 60 s safety poll while live; nothing while hidden). Redeliveries are dropped by id.
 */
@Injectable()
export class DiscoveryActivityService {
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);
  readonly mode = signal<FeedMode>('polling');
  private readonly tickles = new Subject<DiscoveryTickle>();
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
            this.tickles.next({ cause: 'reconnect' });
          this.schedule();
        }),
    );
    this.mode.set(this.realtime.state() === HubConnectionState.Connected ? 'live' : 'polling');
    void this.realtime.connect().catch(() => undefined);
    // SX-1 history: its own hub method, delivered only to members holding smx.read (engine 87d57c2fd).
    this.subs.push(
      this.realtime
        .on<ActivityPush>('smxDiscoveryActivity')
        .pipe(filter((e) => !!e && isDiscoveryKind(e.kind)))
        .subscribe((e) => this.push(e)),
    );
    // The split lives on RI's standing policy: its change (`policy.changed`) is the only RI kind read here.
    this.subs.push(
      this.realtime
        .on<ActivityPush>('researchIntelligenceActivity')
        .pipe(filter((e) => !!e && isPolicyChange(e.kind)))
        .subscribe((e) => this.push(e)),
    );
    if (typeof document !== 'undefined') {
      this.visibility = () => {
        if (document.visibilityState === 'visible') this.tickles.next({ cause: 'visible' });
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
    this.tickles.next({ cause: 'push', kind: e.kind });
  }

  changes(): Observable<DiscoveryTickle> {
    return this.tickles.asObservable();
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const ms = pollIntervalMs(this.mode(), hidden);
    if (ms == null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.tickles.next({ cause: 'poll' });
      this.schedule();
    }, ms);
  }
}
