import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject } from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';

import type { LabActivity, LabTickle } from '../model/lab.logic';
import { LAB_POLL_MS, LabActivityService } from './lab-context.service';

ensureTestBed();

/** A stand-in hub: its state and the `alphaLabActivity` stream are driven by the spec. */
class FakeRealtime {
  readonly state = signal<HubConnectionState>(HubConnectionState.Disconnected);
  readonly stream = new Subject<LabActivity>();
  readonly methods: string[] = [];
  connect() {
    return Promise.resolve();
  }
  on<T>(name: string) {
    this.methods.push(name);
    return this.stream as unknown as Subject<T>;
  }
}

describe('LabActivityService — alphaLabActivity as a tickle', () => {
  let hub: FakeRealtime;
  let svc: LabActivityService;
  let seen: LabTickle[];

  beforeEach(() => {
    vi.useFakeTimers();
    hub = new FakeRealtime();
    TestBed.configureTestingModule({
      providers: [LabActivityService, { provide: RealtimeService, useValue: hub }],
    });
    svc = TestBed.inject(LabActivityService);
    seen = [];
    svc.changes('investigation').subscribe((t) => seen.push(t));
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('listens on alphaLabActivity; a push becomes a tickle for its views; redeliveries are dropped by dedupeKey', () => {
    expect(hub.methods).toEqual(['alphaLabActivity']);
    const e: LabActivity = {
      tenantId: 1,
      dedupeKey: 'lab:inv:21:completed',
      eventId: 'e1',
      kind: 'lab.investigation.completed',
      subjectType: 'lab-investigation',
      subjectId: 21,
      summary: null,
      atUtc: '2026-12-24T10:00:00Z',
    };
    hub.stream.next(e);
    hub.stream.next({ ...e, eventId: 'e1-redelivered' });
    hub.stream.next({ ...e, kind: 'sd.campaign.started', dedupeKey: 'other' });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      cause: 'push',
      subjectType: 'lab-investigation',
      subjectId: 21,
    });
  });

  it('polls every 15 s while the hub is down, stops while it is live, and catches up on reconnect', () => {
    vi.advanceTimersByTime(LAB_POLL_MS);
    expect(seen.map((t) => t.cause)).toEqual(['poll']);
    hub.state.set(HubConnectionState.Connected);
    TestBed.tick();
    expect(seen.map((t) => t.cause)).toEqual(['poll', 'reconnect']);
    expect(svc.mode()).toBe('live');
    vi.advanceTimersByTime(LAB_POLL_MS * 3);
    expect(seen.filter((t) => t.cause === 'poll')).toHaveLength(1);
    hub.state.set(HubConnectionState.Reconnecting);
    TestBed.tick();
    vi.advanceTimersByTime(LAB_POLL_MS);
    expect(seen.filter((t) => t.cause === 'poll')).toHaveLength(2);
  });
});
