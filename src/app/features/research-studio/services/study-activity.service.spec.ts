import { describe, expect, it, vi } from 'vitest';
import {
  DestroyRef,
  Injector,
  signal,
  runInInjectionContext,
  ɵINJECTOR_SCOPE as INJECTOR_SCOPE,
  ɵChangeDetectionScheduler as ChangeDetectionScheduler,
} from '@angular/core';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject, filter, map, of } from 'rxjs';

import { RealtimeService } from '@core/realtime/realtime.service';

import { ResearchStudioApiService } from '../research-studio-api.service';
import type { ResearchStudyEvent } from '../research-studio.types';
import { StudyActivityService } from './study-activity.service';

const ev = (id: number, kind = 'run.queued'): ResearchStudyEvent => ({
  id,
  studyId: 7,
  kind,
  subjectType: 'run',
  subjectId: 1,
  actor: 'a',
  atUtc: '2026-12-15T00:00:00Z',
  summary: kind,
  details: null,
});

function setup(pages: ResearchStudyEvent[][]) {
  const state = signal(HubConnectionState.Disconnected);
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
  let call = 0;
  const api = {
    studyEvents: vi.fn((_id: number, after: number) => {
      const page = (pages[call++] ?? []).filter((e) => e.id > after);
      return of({
        status: true,
        data: {
          events: page,
          nextAfter: page.length ? page[page.length - 1].id : after,
          more: false,
        },
        message: null,
        responseCode: '00',
      });
    }),
  };
  const destroyCbs: (() => void)[] = [];
  const injector = Injector.create({
    providers: [
      { provide: RealtimeService, useValue: realtime },
      { provide: ResearchStudioApiService, useValue: api },
      { provide: DestroyRef, useValue: { onDestroy: (cb: () => void) => destroyCbs.push(cb) } },
      // A root-scoped injector, so the signal → observable bridge finds its scheduler.
      { provide: INJECTOR_SCOPE, useValue: 'root' },
      {
        provide: ChangeDetectionScheduler,
        useValue: { notify: () => undefined, runningTick: false },
      },
      { provide: StudyActivityService, useClass: StudyActivityService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(StudyActivityService));
  return { svc, api, state, pushes, destroy: () => destroyCbs.forEach((c) => c()) };
}

describe('StudyActivityService', () => {
  it('reads the history by cursor, then only what is new after a realtime tickle for this study', () => {
    const { svc, api, pushes, destroy } = setup([[ev(1), ev(2)], [ev(3, 'run.completed')]]);
    const arrivals: number[][] = [];
    svc.arrivals.subscribe((e) => arrivals.push(e.map((x) => x.id)));
    svc.start(7);
    expect(svc.events().map((e) => e.id)).toEqual([1, 2]);
    expect(svc.ready()).toBe(true);
    expect(arrivals).toEqual([]); // the first read is not "new"

    pushes.next({
      name: 'researchStudioActivity',
      payload: { eventId: 3, kind: 'run.completed', studyId: 99 },
    });
    expect(api.studyEvents).toHaveBeenCalledTimes(1); // another study's push is ignored

    pushes.next({
      name: 'researchStudioActivity',
      payload: { eventId: 3, kind: 'run.completed', studyId: 7 },
    });
    expect(api.studyEvents).toHaveBeenLastCalledWith(7, 2, 500);
    expect(svc.events().map((e) => e.id)).toEqual([1, 2, 3]);
    expect(arrivals).toEqual([[3]]);
    destroy();
  });

  it('a manual catch-up with nothing new adds nothing', () => {
    const { svc, destroy } = setup([[ev(1)], []]);
    svc.start(7);
    svc.catchUp();
    expect(svc.events()).toHaveLength(1);
    expect(svc.error()).toBeNull();
    destroy();
  });

  it('reports a refused read without losing what it has', () => {
    const { svc, api, destroy } = setup([[ev(1)]]);
    svc.start(7);
    api.studyEvents.mockReturnValueOnce(
      of({ status: false, data: null, message: 'Study not found', responseCode: '-14' }) as never,
    );
    svc.catchUp();
    expect(svc.error()).toBe('Study not found');
    expect(svc.events()).toHaveLength(1);
    destroy();
  });

  it('stop() ends the per-study subscriptions', () => {
    const { svc, api, pushes, destroy } = setup([[ev(1)]]);
    svc.start(7);
    svc.stop();
    pushes.next({ name: 'researchStudioActivity', payload: { eventId: 5, kind: 'x', studyId: 7 } });
    expect(api.studyEvents).toHaveBeenCalledTimes(1);
    destroy();
  });
});
