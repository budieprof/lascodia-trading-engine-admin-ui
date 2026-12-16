import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ResearchStudyRun } from '../../research-studio.types';
import { CustomTrainerComponent } from './custom-trainer.component';

const RS = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));

function run(pooled: boolean): ResearchStudyRun {
  return {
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
    summary: {
      usableRowsPerSet: { candidate: 100 },
      foldWindows: [{}, {}],
      pooledDatasets: pooled ? [{ symbol: 'GBPUSD' }] : null,
    } as unknown as ResearchStudyRun['summary'],
    trials: [],
  };
}

describe('CustomTrainerComponent (W9, research only)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<CustomTrainerComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(r: ResearchStudyRun, readOnly = false): Promise<void> {
    TestBed.configureTestingModule({
      imports: [CustomTrainerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions('studio.import'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CustomTrainerComponent);
    fixture.componentRef.setInput('runs', [r]);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    http?.verify();
    fixture.destroy();
  });

  it('is badged research-only', async () => {
    await setup(run(false));
    http.expectOne(`${RS}/runs/41/custom-trials`).flush(ok([]));
    expect(q('rs-custom-trainer')!.textContent!.toLowerCase()).toContain('research only');
  });

  it('refuses a pooled (multi-symbol) run: no fit-row request is offered', async () => {
    await setup(run(true));
    http.match(`${RS}/runs/41/custom-trials`).forEach((r) => r.flush(ok([])));
    expect(el.textContent).toContain('pooled (multi-symbol)');
    expect(q('rs-ct-request')).toBeNull();
  });

  it('a single-symbol run asks the engine to prepare the FIT rows of the chosen feature set', async () => {
    await setup(run(false));
    http.expectOne(`${RS}/runs/41/custom-trials`).flush(ok([]));
    fixture.detectChanges();
    (q('rs-ct-request') as HTMLButtonElement).click();
    await settle();
    const req = http.expectOne(`${RS}/runs/41/training-data`);
    expect(req.request.body).toMatchObject({ featureSet: 'candidate' });
    req.flush({
      status: false,
      data: null,
      message: 'Row-level export is not allowed',
      responseCode: '-403',
    });
    await settle();
    fixture.detectChanges();
    expect(el.textContent).toContain('Row-level export is not allowed');
  });

  const PM = (brier: number) => ({
    n: 120,
    positives: 50,
    baseRate: 0.42,
    brier,
    logLoss: 0.66,
    auc: 0.58,
    baselineBrier: 0.244,
    brierSkill: 0.0123,
  });
  const POLICY = {
    policy: 'model',
    opportunities: 120,
    trades: 30,
    wins: 16,
    netR: 4.5,
    netRPerTrade: 0.15,
    netRPerOpportunity: 0.04,
    maxDrawdownR: 3,
    acceptanceRate: 0.25,
  };
  const TRIAL = {
    id: 5,
    runId: 41,
    featureSet: 'candidate',
    trainerName: 'xgb',
    trainerVersion: '2.1',
    contractVersion: 'lascodia-custom-trainer/1',
    status: 'Completed',
    error: null,
    pooledBrier: 0.241,
    pooledBrierSkill: 0.0123,
    testRows: 120,
    metrics: {
      folds: [
        {
          fold: 0,
          importId: 11,
          trainingEventRate: 0.4,
          calibrator: { a: 1, b: 0, identity: false, reason: null },
          calibrated: PM(0.24),
          testRowsDigest: 'd',
        },
      ],
      pooled: PM(0.241),
      replay: {
        threshold: 0.6,
        model: POLICY,
        takeAll: { ...POLICY, netR: 1 },
        idle: POLICY,
        randomMatched: { draws: 1, meanNetR: 0, p05NetR: 0, p95NetR: 0, shareAtLeastModel: 0 },
        gainVsTakeAll: 3.5,
        gainVsRandomMean: 4.5,
        gainVsIdle: 4.5,
        changedDecisionIndexes: [],
      },
      comparisons: [
        {
          studioTrial: 'candidate/trees',
          studioTrialId: 501,
          common: 118,
          brierDelta: {
            folds: 1,
            foldsImproved: 1,
            meanFoldDelta: -0.002,
            pooledDelta: -0.002,
            ciLow: -0.006,
            ciHigh: 0.001,
            blockBars: 24,
            resamples: 1000,
          },
        },
      ],
      note: 'Engine-calibrated (Platt) on the calibration rows.',
      trainerReported: { oob_auc: 0.61 },
    },
    submittedBy: 'ana',
    createdAtUtc: '2026-12-15T10:00:00Z',
    completedAtUtc: '2026-12-15T10:05:00Z',
    trainerReported: { oob_auc: 0.61 },
  };

  it('renders the engine’s typed metrics (pooled, folds, comparisons, replay) and labels trainer-reported extras informational', async () => {
    await setup(run(false));
    http.expectOne(`${RS}/runs/41/custom-trials`).flush(ok([TRIAL]));
    await settle();
    fixture.detectChanges();
    const m = q('rs-ct-metrics-5')!;
    expect(m.textContent).toContain('Brier 0.2410');
    expect(m.textContent).toContain('candidate/trees');
    expect(m.textContent).toContain('[-0.0060, 0.0010]');
    expect(m.textContent).toContain('30 trades');
    expect(m.querySelector('pre')).toBeNull();
    const r = q('rs-ct-reported-5')!;
    expect(r.textContent).toContain('oob_auc');
    expect(r.textContent).toContain('Informational only');
  });

  it('pooled runs are recognised from the list summary streams (no full summary needed)', async () => {
    const r = run(false);
    r.summary = null;
    r.listSummary = {
      streams: [
        { symbol: 'EURUSD', barsContentHash: 'a', inputsDigest: null },
        { symbol: 'GBPUSD', barsContentHash: 'b', inputsDigest: null },
      ],
    } as unknown as ResearchStudyRun['listSummary'];
    await setup(r);
    http.match(`${RS}/runs/41/custom-trials`).forEach((x) => x.flush(ok([])));
    expect(el.textContent).toContain('pooled (multi-symbol)');
  });
});
