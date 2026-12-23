import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';

import type { ResearchStudyRun, ResearchStudyTrial } from '../../research-studio.types';
import { RunPairComponent } from './run-pair.component';

const RS = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const refused = (responseCode: string, message: string) => ({
  data: null,
  status: false,
  message,
  responseCode,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

function trial(id: number, key: string, skill: number): ResearchStudyTrial {
  return {
    id,
    researchStudyRunId: 1,
    revisionNumber: 2,
    key,
    featureSet: 'candidate',
    learnerId: 'linear',
    learnerType: 'Logistic',
    trialKey: 'tk' + id,
    reused: false,
    pooledBrier: 0.24,
    pooledBrierSkill: skill,
    testRows: 100,
    createdAtUtc: '2026-12-15T10:00:00Z',
    metrics: null,
  };
}

function run(
  id: number,
  status = 'Completed',
  extra: Partial<ResearchStudyRun> = {},
): ResearchStudyRun {
  return {
    id,
    researchStudyId: 7,
    researchStudyRevisionId: 30,
    revisionNumber: id === 41 ? 2 : 3,
    kind: 'Development',
    researchHoldoutEvaluationId: null,
    status,
    stage: 'done',
    progressDone: 1,
    progressTotal: 1,
    progressMessage: null,
    queuedBy: 'e2e',
    queuedAtUtc: '2026-12-15T09:00:00Z',
    startedAtUtc: '2026-12-15T09:00:00Z',
    completedAtUtc: '2026-12-15T09:05:00Z',
    cancelRequestedAtUtc: null,
    attempt: 1,
    errorCode: null,
    errorMessage: null,
    fitsExecuted: 4,
    fitsReused: 0,
    summary: null,
    trials: [trial(id * 10, 'candidate/linear', id === 41 ? 0.01 : 0.03)],
    ...extra,
  };
}

describe('RunPairComponent (two finished runs side by side, follow-up 2026-12-23)', () => {
  let fixture: ComponentFixture<RunPairComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let pairs: { a: number | null; b: number | null }[] = [];
  let compared: { controlId: number; candidateId: number }[] = [];

  function setup(runs: ResearchStudyRun[], a: number | null = null, b: number | null = null): void {
    pairs = [];
    compared = [];
    TestBed.configureTestingModule({
      imports: [RunPairComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RunPairComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('runs', runs);
    fixture.componentRef.setInput('initialA', a);
    fixture.componentRef.setInput('initialB', b);
    fixture.componentInstance.pairChanged.subscribe((p) => pairs.push(p));
    fixture.componentInstance.compareTrials.subscribe((c) => compared.push(c));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => http?.verify());

  it('offers only finished runs and seeds A = the second newest, B = the newest', async () => {
    setup([run(43, 'Running'), run(42), run(41), run(40, 'Failed')]);
    await render();
    const options = [...(q('rs-rp-a') as HTMLSelectElement).options].map((o) => o.textContent!);
    expect(options.some((o) => o.includes('#43'))).toBe(false);
    expect(options.some((o) => o.includes('#40'))).toBe(false);
    expect(options.some((o) => o.includes('#42 · R3 · completed 15 Dec 2026, 09:05 UTC'))).toBe(
      true,
    );
    http.expectOne(`${RS}/runs/41`).flush(ok(run(41)));
    http.expectOne(`${RS}/runs/42`).flush(ok(run(42)));
    await render();
    expect(pairs.at(-1)).toEqual({ a: 41, b: 42 });
    expect(q('rs-rp-side-a')!.textContent).toContain('run #41');
    expect(q('rs-rp-side-b')!.textContent).toContain('run #42');
    expect(q('rs-rp-open-b')!.getAttribute('href')).toContain('run=42');
    const table = q('rs-rp-table')!;
    expect(table.textContent).toContain('Best Brier skill vs baseline');
    expect(table.textContent).toContain('+2.00 pp');
    // No data summary on either side: said, never assumed the same.
    expect(q('rs-rp-caution')!.textContent).toContain('no data summary');
  });

  it('takes the pair from the URL and pairs candidates by key with a paired compare', async () => {
    setup([run(42), run(41)], 42, 41);
    await render();
    http.expectOne(`${RS}/runs/42`).flush(ok(run(42)));
    http.expectOne(`${RS}/runs/41`).flush(ok(run(41)));
    await render();
    expect(q('rs-rp-candidates')!.textContent).toContain('candidate/linear');
    (q('rs-rp-paired-candidate/linear') as HTMLButtonElement).click();
    expect(compared).toEqual([{ controlId: 420, candidateId: 410 }]);
  });

  it('swap exchanges the sides without reading again; a failed read is an error, not an empty pair', async () => {
    setup([run(42), run(41)]);
    await render();
    http.expectOne(`${RS}/runs/41`).flush(ok(run(41)));
    http.expectOne(`${RS}/runs/42`).flush(refused('-14', 'Run not found'));
    await render();
    expect(q('rs-rp-result')).toBeNull();
    expect(q('rs-rp-b-state')!.querySelector('[data-testid="rs-panel-notFound"]')).not.toBeNull();
    (q('rs-rp-swap') as HTMLButtonElement).click();
    await render();
    expect(pairs.at(-1)).toEqual({ a: 42, b: 41 });
    expect(q('rs-rp-a-state')!.querySelector('[data-testid="rs-panel-notFound"]')).not.toBeNull();
  });

  it('with fewer than two finished runs it says so', async () => {
    setup([run(41), run(43, 'Running')]);
    await render();
    http.expectOne(`${RS}/runs/41`).flush(ok(run(41)));
    await render();
    expect(q('rs-rp-too-few')!.textContent).toContain('One run of this study has finished');
  });
});
