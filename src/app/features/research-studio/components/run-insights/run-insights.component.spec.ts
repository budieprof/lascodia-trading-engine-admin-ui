import { expectTableFocus } from '../../testing/table-focus';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { HubConnectionState } from '@microsoft/signalr';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { ChartCardStubComponent } from '@features/scripting/testing/stubs';

import { NgTemplateOutlet } from '@angular/common';
import type { Component, Type } from '@angular/core';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import { StudioFoldPipe, StudioRPipe, StudioUtcPipe } from '../studio-pipes';
import { RunInsightsComponent } from './run-insights.component';
import { SearchHistoryComponent } from './search-history.component';
import { SignificancePanelComponent } from './significance-panel.component';
import { RunResourcesComponent } from './run-resources.component';
import { ChampionPanelComponent } from './champion-panel.component';
import { TrialReportComponent } from './trial-report.component';
import type { ResearchStudyRun, ResearchStudyTrial } from '../../research-studio.types';
import { realtimeStub } from '../../testing/realtime-stub';

const TRIAL_REPORT_HTML = readFileSync(
  resolve(
    process.cwd(),
    'src/app/features/research-studio/components/run-insights/trial-report.component.html',
  ),
  'utf8',
);
const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));

const RUN = {
  id: 41,
  researchStudyId: 7,
  researchStudyRevisionId: 902,
  revisionNumber: 2,
  kind: 'Development',
  researchHoldoutEvaluationId: null,
  status: 'Completed',
  stage: 'done',
  progressDone: 1,
  progressTotal: 1,
  progressMessage: null,
  queuedBy: 'e2e',
  queuedAtUtc: '2026-12-15T09:00:00Z',
  startedAtUtc: null,
  completedAtUtc: null,
  cancelRequestedAtUtc: null,
  attempt: 1,
  errorCode: null,
  errorMessage: null,
  fitsExecuted: 1,
  fitsReused: 0,
  summary: null,
  trials: [],
} as unknown as ResearchStudyRun;

const TRIAL = {
  id: 501,
  researchStudyRunId: 41,
  revisionNumber: 2,
  key: 'candidate/trees',
  featureSet: 'candidate',
  learnerId: 'trees',
  learnerType: 'Gbm',
  trialKey: 'tk',
  reused: false,
  pooledBrier: 0.2,
  pooledBrierSkill: 0.02,
  testRows: 10,
  createdAtUtc: '2026-12-15T10:00:00Z',
  metrics: null,
} as ResearchStudyTrial;

const DIVERGED = {
  id: 5,
  sourceRunId: 41,
  reproductionRunId: 77,
  status: 'Diverged',
  firstDivergenceStage: 'predictions',
  sourceWorkerId: 'w1',
  replayWorkerId: 'w2',
  sameWorkerProcess: false,
  createdAtUtc: '2026-12-15T11:00:00Z',
  report: {
    status: 'Diverged',
    tolerances: { probability: 1e-9, metric: 1e-9, requireIdenticalModels: false },
    sourceRuntime: 'r',
    replayRuntime: 'r',
    trialsCompared: 1,
    foldsCompared: 3,
    rowsCompared: 12,
    rowsMatched: 11,
    decisionsCompared: 12,
    decisionsMatched: 12,
    maxRawDifference: 0.002,
    maxCalibratedDifference: 0.002,
    maxMetricDifference: 0,
    modelDigestMismatches: 0,
    firstDivergence: {
      stage: 'predictions',
      trialKey: 'tk',
      fold: 1,
      symbol: null,
      decisionTimeUtc: '2021-02-01T10:00:00Z',
      expected: '0.71',
      actual: '0.712',
      detail: 'calibrated probability differs beyond 1e-9',
    },
    notes: [],
  },
};

describe('RunInsightsComponent (W5 run insights)', () => {
  beforeAll(async () => {
    await resolveJitResources({ 'trial-report.component.html': TRIAL_REPORT_HTML });
  });

  let fixture: ComponentFixture<RunInsightsComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const testId = (id: string, root: ParentNode = el) =>
    root.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  let hub: ReturnType<typeof realtimeStub>;

  function setup(
    opts: {
      readOnly?: boolean;
      permissions?: string[];
      run?: unknown;
      hubState?: HubConnectionState;
      runs?: unknown[];
    } = {},
  ): void {
    hub = realtimeStub(opts.hubState ?? HubConnectionState.Connected);
    TestBed.configureTestingModule({
      imports: [RunInsightsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...(opts.permissions ?? ['studio.read', 'studio.run'])),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        hub.provider,
      ],
    });
    // Canvases do not exist in jsdom: the chart card is stubbed (its options are still built and bound).
    // An override recompiles from the decorator, so its (resolved) styleUrl / templateUrl are replaced here too.
    const stub = (cmp: Type<unknown>, imports: unknown[], template?: string) =>
      TestBed.overrideComponent(cmp, {
        set: {
          imports,
          styleUrl: undefined,
          styleUrls: undefined,
          styles: [],
          ...(template ? { template, templateUrl: undefined } : {}),
        } as Component,
      });
    stub(SearchHistoryComponent, [PanelStateComponent, ChartCardStubComponent, StudioFoldPipe]);
    stub(ChampionPanelComponent, [PanelStateComponent, ChartCardStubComponent]);
    stub(SignificancePanelComponent, [
      NgTemplateOutlet,
      PanelStateComponent,
      ChartCardStubComponent,
    ]);
    stub(
      TrialReportComponent,
      [StudioUtcPipe, StudioFoldPipe, StudioRPipe, ChartCardStubComponent],
      TRIAL_REPORT_HTML,
    );
    stub(RunResourcesComponent, [StudioUtcPipe]);
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RunInsightsComponent);
    fixture.componentRef.setInput('run', opts.run ?? RUN);
    fixture.componentRef.setInput('trial', TRIAL);
    fixture.componentRef.setInput('readOnly', opts.readOnly ?? false);
    if (opts.runs) fixture.componentRef.setInput('runs', opts.runs);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  /** Opens a disclosure the way a person does (the `toggle` event follows `open`). */
  function open(section: string): HTMLElement {
    const d = testId(`rs-insight-${section}`) as HTMLDetailsElement;
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    return d;
  }

  afterEach(() => http.verify());

  it('lets the keyboard reach run attempts', () => {
    setup({ run: { ...RUN, attempts: [{ attempt: 1, claimedAtUtc: RUN.queuedAtUtc }] } });
    expectTableFocus(testId('rs-run-attempts', open('resources')), 'Run attempts');
  });

  it('lets the keyboard reach the trial metrics and ranking', () => {
    setup();
    fixture.componentRef.setInput('trial', {
      ...TRIAL,
      metrics: {
        task: { taskType: 'Regression', n: 10, ranking: { crossSections: 2 }, folds: [] },
      },
    });
    fixture.detectChanges();
    const tables = open('report').querySelectorAll('table');
    expectTableFocus(tables[0], 'Value task metrics');
    expectTableFocus(tables[1], 'Value task ranking');
  });

  it('lets the keyboard reach the matched champion comparison', () => {
    TestBed.overrideComponent(ChartCardStubComponent, { add: { inputs: ['flush'] } });
    setup();
    const panel = open('champion');
    http.expectOne(`${BASE}/trials/${TRIAL.id}/champion`).flush(
      ok({
        available: true,
        matchedDecisions: 5,
        studioBrier: 0.1,
        championBrier: 0.2,
        brierDelta: -0.1,
        ciLow: -0.2,
        ciHigh: 0,
      }),
    );
    fixture.detectChanges();
    expectTableFocus(panel.querySelector('table'), 'Brier scores on matched decisions');
  });

  it('renders a closed disclosure per section and reads nothing until one opens', () => {
    setup();
    expect(testId('rs-run-insights')).not.toBeNull();
    for (const s of ['resources', 'report', 'champion', 'significance', 'search', 'reproduce'])
      expect(testId(`rs-insight-${s}`)).not.toBeNull();
    http.expectNone(() => true);
  });

  it('execution: the admission estimate, the measured use and every attempt, read from the run itself', () => {
    setup({
      run: {
        ...RUN,
        state: 'completed',
        admission: {
          outerFits: 12,
          candidates: 4,
          folds: 3,
          estimatedBars: 60000,
          featureColumns: 2,
          estimatedSeconds: 120,
          estimatedMemoryMb: 512,
          basis: 'organisation p90',
          secondsPerFitObserved: null,
          samplesObserved: 0,
          queuedAhead: 2,
          estimatedAtUtc: '2026-12-16T09:00:00Z',
        },
        resourceUsage: {
          outcome: 'completed',
          attempt: 2,
          worker: 'w1',
          slot: 1,
          slotLimit: 4,
          runningTrainingAtClaim: 0,
          queueWaitSeconds: 3,
          wallSeconds: 60,
          cpuSeconds: 50,
          allocatedMb: 100,
          peakWorkingSetMb: 300,
          fitsExecuted: 12,
          fitsReused: 0,
          estimatedSeconds: 120,
          actualOverEstimate: 0.5,
          estimatedMemoryMb: 512,
          cancellationMilliseconds: null,
          traceId: 'trace-1',
          finishedAtUtc: '2026-12-16T09:02:00Z',
        },
        attempts: [
          {
            attempt: 1,
            cause: 'initial',
            workerId: 'w0',
            state: 'expired',
            outcome: 'leaseLost',
            claimedAtUtc: '2026-12-16T09:00:00Z',
            preparingAtUtc: null,
            fittingAtUtc: null,
            evaluatingAtUtc: null,
            publishingAtUtc: null,
            endedAtUtc: '2026-12-16T09:00:30Z',
            lastHeartbeatAtUtc: null,
            heartbeats: 1,
            fitsExecuted: 0,
            fitsReused: 0,
            errorCode: 'worker.lost',
            errorMessage: 'lease expired',
            durationSeconds: 30,
          },
          {
            attempt: 2,
            cause: 'leaseExpired',
            workerId: 'w1',
            state: 'completed',
            outcome: 'completed',
            claimedAtUtc: '2026-12-16T09:01:00Z',
            preparingAtUtc: null,
            fittingAtUtc: null,
            evaluatingAtUtc: null,
            publishingAtUtc: null,
            endedAtUtc: '2026-12-16T09:02:00Z',
            lastHeartbeatAtUtc: null,
            heartbeats: 6,
            fitsExecuted: 12,
            fitsReused: 0,
            errorCode: null,
            errorMessage: null,
            durationSeconds: 60,
          },
        ],
      },
    });
    const d = open('resources');
    expect(testId('rs-run-admission', d)!.textContent).toContain('Queued ahead at submission');
    expect(testId('rs-run-resources', d)!.textContent).toContain('trace-1');
    expect(testId('rs-run-attempts', d)!.textContent).toContain('worker.lost');
    expect(testId('rs-run-state', d)!.textContent).toContain('0.50× its estimate');
    http.expectNone(() => true);
  });

  it('search history: loading, then empty on a successful read with no session', () => {
    setup();
    const d = open('search');
    expect(testId('rs-panel-loading', d)).not.toBeNull();
    http.expectOne(`${BASE}/runs/41/searches`).flush(ok([]));
    fixture.detectChanges();
    expect(testId('rs-panel-empty', d)).not.toBeNull();
  });

  it('search history: a refusal is an error and a hidden run is not-found — never empty', () => {
    setup();
    const d = open('search');
    http
      .expectOne(`${BASE}/runs/41/searches`)
      .flush({ data: null, status: false, message: 'Run not found', responseCode: '-14' });
    fixture.detectChanges();
    expect(testId('rs-panel-notFound', d)!.textContent).toContain('Run not found');
    expect(testId('rs-panel-empty', d)).toBeNull();
    (d.querySelector('[data-testid="rs-panel-notFound"] button') as HTMLButtonElement).click();
    http
      .expectOne(`${BASE}/runs/41/searches`)
      .flush({ data: null, status: false, message: 'Database busy', responseCode: '-11' });
    fixture.detectChanges();
    expect(testId('rs-panel-error', d)!.textContent).toContain('Database busy');
  });

  it('significance: forbidden on a 403; the chart is built once the report arrives', () => {
    setup();
    const d = open('significance');
    http
      .expectOne(`${BASE}/runs/41/significance`)
      .flush(
        { data: null, status: false, message: 'no', responseCode: '-403' },
        { status: 403, statusText: 'Forbidden' },
      );
    fixture.detectChanges();
    expect(testId('rs-panel-forbidden', d)).not.toBeNull();
  });

  it('reproduce: POSTs with an idempotency key and shows the first divergence', async () => {
    setup();
    const d = open('reproduce');
    http.expectOne(`${BASE}/runs/41/reproductions`).flush(ok([]));
    fixture.detectChanges();
    testId('rs-reproduce', d)!.click();
    // Kit §10: the button opens the confirmation; its confirm queues the reproduction.
    fixture.detectChanges();
    (
      d.querySelector('[role="dialog"] .dialog-actions button:last-child') as HTMLButtonElement
    ).click();
    const post = http.expectOne(`${BASE}/runs/41/reproduce`);
    expect(post.request.method).toBe('POST');
    expect((post.request.body as { idempotencyKey: string }).idempotencyKey).toMatch(/\S/);
    post.flush(ok(77));
    await settle();
    http.expectOne(`${BASE}/runs/41/reproductions`).flush(ok([DIVERGED]));
    fixture.detectChanges();
    expect(testId('rs-first-divergence', d)!.textContent).toContain('predictions');
  });

  it('reproduce: the verdict arrives live from a researchStudioReproduction push (no reload) — review fix', async () => {
    setup();
    const d = open('reproduce');
    http.expectOne(`${BASE}/runs/41/reproductions`).flush(ok([]));
    fixture.detectChanges();
    testId('rs-reproduce', d)!.click();
    // Kit §10: the button opens the confirmation; its confirm queues the reproduction.
    fixture.detectChanges();
    (
      d.querySelector('[role="dialog"] .dialog-actions button:last-child') as HTMLButtonElement
    ).click();
    http.expectOne(`${BASE}/runs/41/reproduce`).flush(ok(77));
    await settle();
    http.expectOne(`${BASE}/runs/41/reproductions`).flush(ok([]));
    fixture.detectChanges();
    // Queued, no report yet: a pending card for run #77 and the live note.
    expect(testId('rs-reproduction-queued', d)!.textContent).toContain('#77');
    expect(testId('rs-reproduction-watch', d)!.textContent).toContain('Live');
    // A push about another run is ignored.
    hub.push('researchStudioReproduction', {
      sourceRunId: 12,
      reproductionRunId: 13,
      status: 'Matched',
      summary: 'x',
    });
    http.expectNone(`${BASE}/runs/41/reproductions`);
    // The reproduction published its report: one catch-up read, the verdict shows, the pending card goes.
    hub.push('researchStudioReproduction', {
      sourceRunId: 41,
      reproductionRunId: 77,
      status: 'Diverged',
      summary: 'Reproduction run 77 of run 41: Diverged',
    });
    http.expectOne(`${BASE}/runs/41/reproductions`).flush(ok([DIVERGED]));
    fixture.detectChanges();
    expect(testId('rs-reproduction-verdict', d)!.textContent).toContain('Diverged');
    expect(testId('rs-reproduction-queued', d)).toBeNull();
    expect(testId('rs-reproduction-watch', d)).toBeNull();
  });

  it('reproduce is not offered without studio.run', () => {
    setup({ permissions: ['studio.read'] });
    const d = open('reproduce');
    http.expectOne(`${BASE}/runs/41/reproductions`).flush(ok([]));
    fixture.detectChanges();
    const b = testId('rs-reproduce', d) as HTMLButtonElement | null;
    expect(b === null || b.disabled).toBe(true);
  });
});
