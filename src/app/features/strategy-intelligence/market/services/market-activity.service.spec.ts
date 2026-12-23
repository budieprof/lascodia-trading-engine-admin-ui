import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DestroyRef,
  Injector,
  signal,
  runInInjectionContext,
  ɵINJECTOR_SCOPE as INJECTOR_SCOPE,
  ɵChangeDetectionScheduler as ChangeDetectionScheduler,
  ɵEffectScheduler as EffectScheduler,
} from '@angular/core';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, filter, map } from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';

import {
  MARKET_ACTIVITY_METHOD,
  MarketActivityService,
  type MarketTickle,
} from './market-activity.service';

/**
 * The SX-2 comparisons page's 10 s refresh after its own Queued/Running poll stops is THIS service's fallback: it fires
 * every 10 s only while the realtime hub is down; while the hub is live only the 60 s safety poll and the pushes remain.
 */
function setup(initial: HubConnectionState) {
  const state = signal(initial);
  const pushes = new Subject<{ name: string; payload: unknown }>();
  const realtime = {
    state,
    connect: vi.fn(() => Promise.resolve()),
    on: (name: string) =>
      pushes.pipe(
        filter((m) => m.name === name),
        map((m) => m.payload),
      ),
  };
  const destroyCbs: (() => void)[] = [];
  const injector = Injector.create({
    providers: [
      { provide: RealtimeService, useValue: realtime },
      { provide: DestroyRef, useValue: { onDestroy: (cb: () => void) => destroyCbs.push(cb) } },
      { provide: INJECTOR_SCOPE, useValue: 'root' },
      {
        provide: ChangeDetectionScheduler,
        useValue: { notify: () => undefined, runningTick: false },
      },
      { provide: MarketActivityService, useClass: MarketActivityService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(MarketActivityService));
  const flush = () => injector.get(EffectScheduler).flush();
  flush();
  const tickles: MarketTickle[] = [];
  const subs = [svc.changes('comparisons').subscribe((t) => tickles.push(t))];
  return {
    svc,
    state,
    tickles,
    flush,
    push: (payload: unknown) => pushes.next({ name: MARKET_ACTIVITY_METHOD, payload }),
    destroy: () => {
      subs.forEach((s) => s.unsubscribe());
      destroyCbs.forEach((c) => c());
    },
  };
}

describe('MarketActivityService', () => {
  afterEach(() => vi.useRealTimers());

  it('live: no 10 s fallback refresh — only pushes and the 60 s safety poll re-read the comparisons', () => {
    vi.useFakeTimers();
    const t = setup(HubConnectionState.Connected);
    expect(t.svc.mode()).toBe('live');
    vi.advanceTimersByTime(10_000);
    vi.advanceTimersByTime(10_000);
    vi.advanceTimersByTime(39_000);
    expect(t.tickles).toHaveLength(0);
    t.push({ id: 'e1', eventId: 1, kind: 'market.comparisonCompleted' });
    expect(t.tickles.map((x) => x.cause)).toEqual(['push']);
    vi.advanceTimersByTime(1_000);
    expect(t.tickles.map((x) => x.cause)).toEqual(['push', 'poll']);
    t.destroy();
  });

  it('hub down: the comparisons are re-read every 10 s, and the fallback stops once the hub is back', () => {
    vi.useFakeTimers();
    const t = setup(HubConnectionState.Reconnecting);
    expect(t.svc.mode()).toBe('polling');
    vi.advanceTimersByTime(10_000);
    vi.advanceTimersByTime(10_000);
    expect(t.tickles.map((x) => x.cause)).toEqual(['poll', 'poll']);
    t.state.set(HubConnectionState.Connected);
    t.flush();
    expect(t.svc.mode()).toBe('live');
    expect(t.tickles.map((x) => x.cause)).toEqual(['poll', 'poll', 'reconnect']);
    vi.advanceTimersByTime(59_000);
    expect(t.tickles).toHaveLength(3);
    t.destroy();
  });

  it('drops a redelivered push and ignores kinds that are not market.*', () => {
    const t = setup(HubConnectionState.Connected);
    t.push({ id: 'e2', eventId: 2, kind: 'market.comparisonStarted' });
    t.push({ id: 'e2', eventId: 2, kind: 'market.comparisonStarted' });
    t.push({ id: 'e3', eventId: 3, kind: 'run.started' });
    expect(t.tickles).toHaveLength(1);
    t.destroy();
  });
});
