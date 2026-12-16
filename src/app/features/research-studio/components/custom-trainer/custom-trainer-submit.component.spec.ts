import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import type { ResearchStudyRun } from '../../research-studio.types';
import type { CustomTrainerContract, ResearchModelImport } from '../../types/governance.types';
import { CustomTrainerComponent } from './custom-trainer.component';

/**
 * The custom-trial submission (W9 + W11c `reportedMetrics`): the exact `POST runs/{id}/custom-trials` body — fold → verified
 * import map, trainer name/version, contract version, typed trainer-reported extras — and the invalid reported-metric lines
 * that block the submission in the browser (engine metric names, non-identifiers, non-finite numbers, more than 32).
 */
const RS = 'http://test/api/v1/lascodia-trading-engine/research-studio';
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
  summary: { usableRowsPerSet: { candidate: 100 }, foldWindows: [{}, {}], pooledDatasets: null },
  trials: [],
} as unknown as ResearchStudyRun;

const CONTRACT: CustomTrainerContract = {
  version: 'lascodia-custom-trainer/1',
  inputs: 'fit rows',
  outputs: 'per-fold models',
  methods: ['fit'],
  artifactFormats: ['studio-logistic/1'],
  formatSchemas: {},
  limits: {},
  protocol: [],
  rules: [],
  knownMetrics: { brier: 'Pooled Brier score', auc: 'Area under the ROC curve' },
  reportedMetricRules: ['at most 32'],
};

function imp(id: number): ResearchModelImport {
  return {
    id,
    studyId: 7,
    revisionId: 902,
    featureSet: 'candidate',
    notebookSessionId: null,
    format: 'studio-logistic/1',
    featureNames: ['momentum'],
    contentHash: 'h',
    sizeBytes: 100,
    trainerName: 'xgb',
    trainerVersion: '2.1',
    contractVersion: 'lascodia-custom-trainer/1',
    status: 'Verified',
    rejectReason: null,
    importedBy: 'ana',
    importedAtUtc: '2026-12-15T10:00:00Z',
    verification: null,
  };
}

describe('CustomTrainerComponent — submitting a custom trial', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<CustomTrainerComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(): Promise<void> {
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
    fixture.componentRef.setInput('runs', [RUN]);
    fixture.componentRef.setInput('imports', [imp(11), imp(12)]);
    fixture.componentRef.setInput('contract', CONTRACT);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
    await settle();
    http.expectOne(`${RS}/runs/41/custom-trials`).flush(ok([]));
    await settle();
    fixture.detectChanges();
  }
  const q = <T extends HTMLElement = HTMLElement>(id: string) =>
    el.querySelector(`[data-testid="${id}"]`) as T | null;

  async function type(
    id: string,
    value: string,
    event: 'input' | 'change' = 'input',
  ): Promise<void> {
    const f = q<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id)!;
    f.value = value;
    f.dispatchEvent(new Event(event));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function fillValidForm(): Promise<void> {
    await type('rs-ct-fold-import-0', '11', 'change');
    await type('rs-ct-fold-import-1', '12', 'change');
    await type('rs-ct-trainer', ' xgb ');
    await type('rs-ct-trainer-version', '2.1');
  }

  async function submit(): Promise<void> {
    q<HTMLButtonElement>('rs-ct-submit')!.click();
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => {
    http?.verify();
    fixture.destroy();
  });

  it('posts the exact body: fold → verified import, trimmed trainer, contract version, typed reported metrics', async () => {
    await setup();
    expect(q('rs-ct-fold-import-0')!.textContent).toContain('#11');
    await fillValidForm();
    await type('rs-ct-reported', '# extras from the trainer\noob_auc = 0.61\nn_trees: 400\n');
    await submit();
    const req = http.expectOne(`${RS}/runs/41/custom-trials`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      featureSet: 'candidate',
      trainerName: 'xgb',
      trainerVersion: '2.1',
      contractVersion: 'lascodia-custom-trainer/1',
      folds: { 0: 11, 1: 12 },
      notebookSessionId: null,
      notebookManifestId: null,
      reportedMetrics: { oob_auc: 0.61, n_trees: 400 },
    });
    req.flush(ok(5));
    await settle();
    http.expectOne(`${RS}/runs/41/custom-trials`).flush(ok([]));
    await settle();
    fixture.detectChanges();
    expect(el.textContent).toContain('Custom trial #5 submitted');
  });

  it('sends no reportedMetrics member at all when nothing is reported', async () => {
    await setup();
    await fillValidForm();
    await submit();
    const req = http.expectOne(`${RS}/runs/41/custom-trials`);
    expect(req.request.body.reportedMetrics).toBeNull();
    req.flush(ok(6));
    await settle();
    http.expectOne(`${RS}/runs/41/custom-trials`).flush(ok([]));
  });

  const invalid: [string, string, RegExp][] = [
    ['an engine metric name', 'brier = 0.2', /is an engine metric/],
    ['an engine metric name in another case', 'AUC = 0.6', /is an engine metric/],
    ['a non-identifier', '1st-metric = 3', /not an identifier/],
    ['a non-finite number', 'oob_auc = NaN', /not a finite number/],
    ['an infinite number', 'oob_auc = Infinity', /not a finite number/],
    ['a repeated name', 'a = 1\na = 2', /repeats/],
    ['a malformed line', 'just words here', /write "name = number"/],
    [
      'more than 32 metrics',
      Array.from({ length: 33 }, (_, i) => `m${i} = ${i}`).join('\n'),
      /At most 32 reported metrics/,
    ],
  ];

  for (const [what, text, problem] of invalid) {
    it(`blocks the submission and sends nothing for ${what}`, async () => {
      await setup();
      await fillValidForm();
      await type('rs-ct-reported', text);
      await submit();
      http.expectNone(`${RS}/runs/41/custom-trials`);
      const alert = Array.from(el.querySelectorAll('[role="alert"]')).map(
        (a) => a.textContent ?? '',
      );
      expect(alert.join(' ')).toMatch(problem);
    });
  }

  it('a missing fold model or trainer name blocks the submission before the metrics are read', async () => {
    await setup();
    await type('rs-ct-fold-import-0', '11', 'change');
    await type('rs-ct-trainer', 'xgb');
    await type('rs-ct-trainer-version', '2.1');
    await submit();
    http.expectNone(`${RS}/runs/41/custom-trials`);
    // Index 1 (the second fold) is missing: shown 1-based like every fold in the studio.
    expect(el.textContent).toContain('Fold 2: choose the accepted model import');
  });

  it('shows the engine refusal in place', async () => {
    await setup();
    await fillValidForm();
    await submit();
    http.expectOne(`${RS}/runs/41/custom-trials`).flush({
      status: false,
      data: null,
      message: 'Fold 1: import #12 was fitted on another fold.',
      responseCode: '-11',
    });
    await settle();
    fixture.detectChanges();
    expect(el.textContent).toContain('import #12 was fitted on another fold');
  });
});
