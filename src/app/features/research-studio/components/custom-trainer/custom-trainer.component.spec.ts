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
});
