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

import type { FreshnessChangedEvent } from '../types/ri.types';
import { SEALING_EVENT } from '../testing/ri-fixtures-judgment';
import { RiActivityService, type RiTickle } from './ri-activity.service';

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
      { provide: RiActivityService, useClass: RiActivityService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(RiActivityService));
  const flush = () => injector.get(EffectScheduler).flush();
  flush();
  const tickles: RiTickle[] = [];
  const subs = [svc.changes('agents').subscribe((t) => tickles.push(t))];
  return {
    svc,
    state,
    realtime,
    tickles,
    flush,
    push: (name: string, payload: unknown) => pushes.next({ name, payload }),
    destroy: () => {
      subs.forEach((s) => s.unsubscribe());
      destroyCbs.forEach((c) => c());
    },
  };
}

const activity = (eventId: number, kind = 'run.started') => ({
  tenantId: 1,
  dedupeKey: `run:77/seq:${eventId}`,
  eventId,
  kind,
  subjectType: 'run',
  subjectId: 77,
  summary: `Run #77 ${kind}`,
  atUtc: '2026-12-16T08:00:00Z',
});

const fresh = (id: string): FreshnessChangedEvent => ({
  id,
  tenantId: 1,
  source: `outbox:${id}`,
  changes: [
    {
      symbol: 'EURUSD',
      timeframe: 'H1',
      periodStart: '2024-01-01T00:00:00Z',
      family: 'execution',
      before: null,
      after: 'Spent',
      effectiveTrialCount: 1,
    },
  ],
  totalChanges: 1,
  truncated: false,
  atUtc: '2026-12-16T08:00:00Z',
});

describe('RiActivityService', () => {
  afterEach(() => vi.useRealTimers());

  it('connects, and a push tickles the views its kind concerns (with the engine summary kept)', () => {
    const t = setup(HubConnectionState.Connected);
    expect(t.realtime.connect).toHaveBeenCalled();
    expect(t.svc.mode()).toBe('live');
    const findings: RiTickle[] = [];
    const sub = t.svc.changes('findings').subscribe((x) => findings.push(x));
    t.push('researchIntelligenceActivity', activity(1));
    expect(t.tickles.length).toBe(1);
    expect(t.tickles[0].cause).toBe('push');
    expect(findings.length).toBe(0); // run.* does not concern findings
    expect(t.svc.recent()[0].summary).toBe('Run #77 run.started');
    expect(t.svc.lastEventAt()).not.toBeNull();
    sub.unsubscribe();
    t.destroy();
  });

  it('drops a redelivered push (the relay is at least once) and ignores malformed payloads', () => {
    const t = setup(HubConnectionState.Connected);
    t.push('researchIntelligenceActivity', activity(5));
    t.push('researchIntelligenceActivity', activity(5));
    t.push('researchIntelligenceActivity', { nope: true });
    expect(t.tickles.length).toBe(1);
    expect(t.svc.recent().length).toBe(1);
    t.destroy();
  });

  it('RI-8: a neutral sealing push (no id, no text of the record) re-reads EVERY view and shows only the engine’s neutral words', () => {
    const t = setup(HubConnectionState.Connected);
    const judgment: RiTickle[] = [];
    const findings: RiTickle[] = [];
    const subs = [
      t.svc.changes('judgment').subscribe((x) => judgment.push(x)),
      t.svc.changes('findings').subscribe((x) => findings.push(x)),
    ];
    t.push('researchIntelligenceActivity', SEALING_EVENT);
    expect(t.tickles).toHaveLength(1); // agents
    expect(judgment).toHaveLength(1);
    expect(findings).toHaveLength(1);
    expect(judgment[0].event).toMatchObject({ subjectId: null });
    expect(t.svc.recent()[0].summary).toBe(
      'Evaluation sealing changed: records were sealed for evaluation.',
    );
    // a benchmark push concerns the judgment views only
    t.push('researchIntelligenceActivity', {
      ...SEALING_EVENT,
      eventId: 'b1',
      dedupeKey: 'b1',
      kind: 'benchmark.completed',
      subjectType: 'benchmarkRun',
      subjectId: 4,
    });
    expect(judgment).toHaveLength(2);
    expect(findings).toHaveLength(1);
    subs.forEach((x) => x.unsubscribe());
    t.destroy();
  });

  it('freshness pushes reach the freshness view and the push stream, once each', () => {
    const t = setup(HubConnectionState.Connected);
    const views: RiTickle[] = [];
    const events: FreshnessChangedEvent[] = [];
    const subs = [
      t.svc.changes('freshness').subscribe((x) => views.push(x)),
      t.svc.freshnessPushes().subscribe((e) => events.push(e)),
    ];
    t.push('researchFreshnessChanged', fresh('a'));
    t.push('researchFreshnessChanged', fresh('a'));
    t.push('researchFreshnessChanged', { tenantId: 1 }); // no changes[] → ignored
    expect(views.length).toBe(1);
    expect(events.map((e) => e.source)).toEqual(['outbox:a']);
    expect(t.tickles.length).toBe(0); // agents are not concerned
    subs.forEach((s) => s.unsubscribe());
    t.destroy();
  });

  it('without the hub it polls every 10 s; live it keeps a 60 s safety poll', () => {
    vi.useFakeTimers();
    const t = setup(HubConnectionState.Disconnected);
    expect(t.svc.mode()).toBe('offline');
    t.state.set(HubConnectionState.Reconnecting);
    t.flush();
    expect(t.svc.mode()).toBe('polling');
    vi.advanceTimersByTime(10_000);
    expect(t.tickles.map((x) => x.cause)).toEqual(['poll']);
    vi.advanceTimersByTime(10_000);
    expect(t.tickles.length).toBe(2);
    t.destroy();
  });

  it('a reconnect catches every view up at once', () => {
    vi.useFakeTimers();
    const t = setup(HubConnectionState.Reconnecting);
    t.state.set(HubConnectionState.Connected);
    t.flush();
    expect(t.svc.mode()).toBe('live');
    expect(t.tickles.map((x) => x.cause)).toEqual(['reconnect']);
    vi.advanceTimersByTime(59_000);
    expect(t.tickles.length).toBe(1);
    vi.advanceTimersByTime(1_000);
    expect(t.tickles.map((x) => x.cause)).toEqual(['reconnect', 'poll']);
    t.destroy();
  });

  it('stops polling and listening once destroyed', () => {
    vi.useFakeTimers();
    const t = setup(HubConnectionState.Reconnecting);
    t.destroy();
    vi.advanceTimersByTime(60_000);
    t.push('researchIntelligenceActivity', activity(9));
    expect(t.tickles.length).toBe(0);
  });
});
