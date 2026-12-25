import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { HubConnectionState } from '@microsoft/signalr';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ResearchStudyRun } from '../../research-studio.types';
import { realtimeStub } from '../../testing/realtime-stub';
import { ReproductionPanelComponent } from './reproduction-panel.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });

const RUN = {
  id: 41,
  researchStudyId: 7,
  researchStudyRevisionId: 902,
  revisionNumber: 2,
  kind: 'Development',
  status: 'Completed',
  trials: [],
} as unknown as ResearchStudyRun;

const MATCHED = {
  id: 5,
  sourceRunId: 41,
  reproductionRunId: 77,
  status: 'Matched',
  firstDivergenceStage: null,
  sourceWorkerId: 'w1',
  replayWorkerId: 'w2',
  sameWorkerProcess: false,
  createdAtUtc: '2026-12-15T11:00:00Z',
  report: {
    status: 'Matched',
    tolerances: { probability: 1e-9, metric: 1e-9, requireIdenticalModels: false },
    sourceRuntime: 'r',
    replayRuntime: 'r',
    trialsCompared: 1,
    foldsCompared: 3,
    rowsCompared: 12,
    rowsMatched: 12,
    decisionsCompared: 12,
    decisionsMatched: 12,
    maxRawDifference: 0,
    maxCalibratedDifference: 0,
    maxMetricDifference: 0,
    modelDigestMismatches: 0,
    firstDivergence: null,
    notes: [],
  },
};

describe('ReproductionPanelComponent on a reproduction run (review fix 2026-12-16)', () => {
  let fixture: ComponentFixture<ReproductionPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let hub: ReturnType<typeof realtimeStub>;
  const testId = (id: string, root: ParentNode = el) =>
    root.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  function mount(run: unknown, state = HubConnectionState.Connected): void {
    hub = realtimeStub(state);
    TestBed.configureTestingModule({
      imports: [ReproductionPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.run'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        hub.provider,
      ],
    });
    TestBed.overrideComponent(ReproductionPanelComponent, {
      set: { styleUrl: undefined, styleUrls: undefined, styles: [] },
    } as never);
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ReproductionPanelComponent);
    fixture.componentRef.setInput('run', run);
    fixture.componentRef.setInput('active', true);
    fixture.componentRef.setInput('allowed', true);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));
  afterEach(() => http?.verify());

  it('reproduction run: its own parity entry, Pending then the verdict by the polling fallback while the hub is down — review fix', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      mount(
        { ...RUN, id: 77, kind: 'Reproduction', status: 'Running' },
        HubConnectionState.Reconnecting,
      );
      const d = el;
      http.expectOne(`${BASE}/runs/77/reproductions`).flush(
        ok([
          {
            id: 0,
            sourceRunId: 41,
            reproductionRunId: 77,
            status: 'Pending',
            firstDivergenceStage: null,
            sourceWorkerId: null,
            replayWorkerId: null,
            sameWorkerProcess: false,
            createdAtUtc: '2026-12-15T11:00:00Z',
            report: null,
            role: 'reproduction',
            reproductionRunState: 'Running',
            errorMessage: null,
          },
        ]),
      );
      fixture.detectChanges();
      expect(testId('rs-reproduction-verdict', d)!.textContent).toContain('Pending — run running');
      expect(testId('rs-reproduction-pending', d)!.textContent).toContain('source run #41');
      expect(testId('rs-reproduce', d)).toBeNull();
      expect(d.textContent).toContain('Open source run #41');
      expect(testId('rs-reproduction-watch', d)!.textContent).toContain('every 10 seconds');
      // No push (hub down): the safety read 10 s later finds the report.
      await vi.advanceTimersByTimeAsync(10_000);
      http
        .expectOne(`${BASE}/runs/77/reproductions`)
        .flush(ok([{ ...MATCHED, reproductionRunId: 77, role: 'reproduction' }]));
      fixture.detectChanges();
      expect(testId('rs-reproduction-verdict', d)!.textContent).toContain('Matched');
      expect(d.textContent).toContain('12 of 12 matched');
      // A verdict arrived: no further safety read.
      await vi.advanceTimersByTimeAsync(30_000);
      http.expectNone(`${BASE}/runs/77/reproductions`);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reproduction run that ended without a report: NotProduced with the failure — review fix', () => {
    mount({ ...RUN, id: 78, kind: 'Reproduction', status: 'Failed' });
    const d = el;
    http.expectOne(`${BASE}/runs/78/reproductions`).flush(
      ok([
        {
          id: 0,
          sourceRunId: 41,
          reproductionRunId: 78,
          status: 'NotProduced',
          firstDivergenceStage: null,
          sourceWorkerId: null,
          replayWorkerId: null,
          sameWorkerProcess: false,
          createdAtUtc: '2026-12-15T11:00:00Z',
          report: null,
          role: 'reproduction',
          reproductionRunState: 'Failed',
          errorMessage: 'worker lost its lease',
        },
      ]),
    );
    fixture.detectChanges();
    expect(testId('rs-reproduction-verdict', d)!.textContent).toContain('Not produced');
    expect(testId('rs-reproduction-not-produced', d)!.textContent).toContain(
      'worker lost its lease',
    );
    expect(testId('rs-reproduction-watch', d)).toBeNull();
  });

  it('a push for the reproduction run re-reads its parity at once (live)', () => {
    mount({ ...RUN, id: 77, kind: 'Reproduction', status: 'Running' });
    http
      .expectOne(`${BASE}/runs/77/reproductions`)
      .flush(ok([{ ...MATCHED, id: 0, status: 'Pending', report: null, role: 'reproduction' }]));
    fixture.detectChanges();
    expect(testId('rs-reproduction-watch')!.textContent).toContain('Live');
    hub.push('researchStudioReproduction', {
      reproductionRunId: 77,
      sourceRunId: 41,
      status: 'Matched',
      summary: 'Reproduction run 77 of run 41: Matched',
    });
    http
      .expectOne(`${BASE}/runs/77/reproductions`)
      .flush(ok([{ ...MATCHED, role: 'reproduction' }]));
    fixture.detectChanges();
    expect(testId('rs-reproduction-verdict')!.textContent).toContain('Matched');
    expect(el.querySelector('.sr-only[role="status"]')!.textContent).toContain('Matched');
  });

  it('re-review B7: the "queued" line goes once the queued reproduction’s verdict is listed', () => {
    mount(RUN);
    http.expectOne(`${BASE}/runs/41/reproductions`).flush(ok([]));
    fixture.detectChanges();
    testId('rs-reproduce')!.click();
    // Kit §10: the button opens the confirmation; its confirm queues the reproduction.
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector(
        '[role="dialog"] .dialog-actions button:last-child',
      ) as HTMLButtonElement
    ).click();
    http
      .expectOne((r) => r.method === 'POST' && r.url === `${BASE}/runs/41/reproduce`)
      .flush(ok(77));
    http
      .expectOne(`${BASE}/runs/41/reproductions`)
      .flush(ok([{ ...MATCHED, id: 0, status: 'Pending', report: null, role: 'source' }]));
    fixture.detectChanges();
    expect(testId('rs-reproduction-queued-line')!.textContent).toContain(
      'Reproduction run #77 queued',
    );
    hub.push('researchStudioReproduction', {
      reproductionRunId: 77,
      sourceRunId: 41,
      status: 'Matched',
      summary: 'Reproduction run 77 of run 41: Matched',
    });
    http.expectOne(`${BASE}/runs/41/reproductions`).flush(ok([{ ...MATCHED, role: 'source' }]));
    fixture.detectChanges();
    expect(testId('rs-reproduction-verdict')!.textContent).toContain('Matched');
    expect(testId('rs-reproduction-queued-line')).toBeNull();
    expect(el.textContent).not.toContain('Reproduction run #77 queued');
  });
});
