import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';

import type { ResearchStudyRun, ResearchStudyTrial } from '../../research-studio.types';
import type { RunComparison } from '../../types/run-compare.types';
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
const compareUrl = (a: number, b: number) => `${RS}/studies/7/runs/compare?a=${a}&b=${b}`;

/** The engine's comparison of two runs on their common rows (gaps round 2). */
function comparison(a: number, b: number, over: Partial<RunComparison> = {}): RunComparison {
  return {
    studyId: 7,
    a: {
      runId: a,
      revisionNumber: 2,
      kind: 'Development',
      status: 'Completed',
      completedAtUtc: null,
      candidates: 1,
    },
    b: {
      runId: b,
      revisionNumber: 3,
      kind: 'Development',
      status: 'Completed',
      completedAtUtc: null,
      candidates: 1,
    },
    metric: 'brier',
    sameData: true,
    data: [
      {
        kind: 'candles',
        key: 'EURUSD H1',
        hashA: 'a'.repeat(64),
        hashB: 'a'.repeat(64),
        same: true,
      },
    ],
    onlyInA: [],
    onlyInB: ['candidate/trees'],
    candidates: [
      {
        key: 'candidate/linear',
        featureSet: 'candidate',
        learnerId: 'linear',
        metric: 'brier',
        commonRows: 1800,
        rowsOnlyInA: 12,
        rowsOnlyInB: 0,
        meanA: 0.2412,
        meanB: 0.2389,
        meanDifference: -0.0023,
        intervalLow: -0.0041,
        intervalHigh: -0.0006,
        pValue: 0.004,
        holmAdjustedP: 0.004,
        significantAfterAdjustment: true,
        note: null,
      },
    ],
    comparisonFamily: 1,
    alpha: 0.05,
    bootstrapResamples: 2000,
    bootstrapBlock: 24,
    seed: 1208,
    method: 'engine words',
    ...over,
  };
}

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
  status: ResearchStudyRun['status'] = 'Completed',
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
    // Gaps round 2: the engine compares the pair on their common rows.
    http.expectOne(compareUrl(41, 42)).flush(ok(comparison(41, 42)));
    await render();
    expect(pairs.at(-1)).toEqual({ a: 41, b: 42 });
    expect(q('rs-rp-side-a')!.textContent).toContain('run #41');
    expect(q('rs-rp-side-b')!.textContent).toContain('run #42');
    expect(q('rs-rp-open-b')!.getAttribute('href')).toContain('run=42');
    // The context table: what each run read and how it ran — no pooled skill differenced.
    const table = q('rs-rp-table')!;
    expect(table.textContent).toContain('Fits executed');
    expect(table.textContent).not.toContain('Best Brier skill vs baseline');
    // The engine's figures, interval and units, with the verdict Holm keeps.
    const cands = q('rs-rp-candidates')!;
    expect(cands.textContent).toContain('Brier term A (squared probability error, 0–1)');
    expect(cands.textContent).toContain('Interval of B − A (95 %)');
    const row = q('rs-rp-cmp-candidate/linear')!;
    expect(row.textContent).toContain('1,800');
    expect(row.textContent).toContain('0.24120');
    expect(row.textContent).toContain('−0.00230');
    expect(row.textContent).toContain('−0.00410 to −0.00060');
    expect(row.textContent).toContain('lower loss (better)');
    expect(row.querySelector('.better')).not.toBeNull();
    expect(q('rs-rp-method')!.textContent).toContain('block 24 bar(s), 2,000 resamples, seed 1208');
    expect(q('rs-rp-only')!.textContent).toContain('B only — candidate/trees.');
    // The data both runs read, decided by the engine (not a client hash check); no pooled caution any more.
    expect(q('rs-rp-data')!.textContent).toContain('EURUSD H1 candles');
    expect(q('rs-rp-data')!.textContent).toContain('same');
    expect(q('rs-rp-caution')).toBeNull();
    expect(q('rs-rp-refused')).toBeNull();
  });

  it('takes the pair from the URL and pairs candidates by key with a paired compare', async () => {
    setup([run(42), run(41)], 42, 41);
    await render();
    http.expectOne(`${RS}/runs/42`).flush(ok(run(42)));
    http.expectOne(`${RS}/runs/41`).flush(ok(run(41)));
    http.expectOne(compareUrl(42, 41)).flush(ok(comparison(42, 41)));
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
    http.expectOne(compareUrl(41, 42)).flush(refused('-14', 'Run #42 not found'));
    await render();
    expect(q('rs-rp-result')).toBeNull();
    expect(q('rs-rp-b-state')!.querySelector('[data-testid="rs-panel-notFound"]')).not.toBeNull();
    expect(
      q('rs-rp-compare-state')!.querySelector('[data-testid="rs-panel-notFound"]'),
    ).not.toBeNull();
    (q('rs-rp-swap') as HTMLButtonElement).click();
    await render();
    expect(pairs.at(-1)).toEqual({ a: 42, b: 41 });
    expect(q('rs-rp-a-state')!.querySelector('[data-testid="rs-panel-notFound"]')).not.toBeNull();
    // The swapped pair is compared again (B − A flips).
    http.expectOne(compareUrl(42, 41)).flush(refused('-14', 'Run #42 not found'));
  });

  it('gaps round 2: runs that read different data are refused, the reason said in words input by input', async () => {
    setup([run(42), run(41)]);
    await render();
    http.expectOne(`${RS}/runs/41`).flush(ok(run(41)));
    http.expectOne(`${RS}/runs/42`).flush(ok(run(42)));
    http.expectOne(compareUrl(41, 42)).flush({
      status: false,
      responseCode: '-11',
      message:
        'No paired comparison: they read different data: candles EURUSD H1 (aaaaaaaaaaaa vs bbbbbbbbbbbb).',
      data: comparison(41, 42, {
        sameData: false,
        candidates: [],
        onlyInB: [],
        data: [
          {
            kind: 'candles',
            key: 'EURUSD H1',
            hashA: 'a'.repeat(64),
            hashB: 'b'.repeat(64),
            same: false,
          },
        ],
      }),
    });
    await render();
    const f = q('rs-rp-refused')!;
    expect(f.getAttribute('role')).toBe('alert');
    expect(f.textContent).toContain('No paired comparison: the runs read different data');
    expect(f.textContent).toContain('Run A and run B read different EURUSD H1 candles');
    expect(f.textContent).toContain('they read different data');
    // No figure is shown for a refused pair; the differing input is listed with both hashes.
    expect(q('rs-rp-candidates')).toBeNull();
    expect(q('rs-rp-data')!.textContent).toContain('differs');
    // The per-run context stays.
    expect(q('rs-rp-side-a')!.textContent).toContain('run #41');
    // Asking again reads the engine again.
    (q('rs-rp-compare-retry') as HTMLButtonElement).click();
    http.expectOne(compareUrl(41, 42)).flush(ok(comparison(41, 42)));
    await render();
    expect(q('rs-rp-refused')).toBeNull();
    expect(q('rs-rp-candidates')).not.toBeNull();
  });

  it('gaps round 2: a refusal sent with an HTTP error is still the engine’s words; another refusal is its message', async () => {
    setup([run(42), run(41)]);
    await render();
    http.expectOne(`${RS}/runs/41`).flush(ok(run(41)));
    http.expectOne(`${RS}/runs/42`).flush(ok(run(42)));
    http
      .expectOne(compareUrl(41, 42))
      .flush(refused('-11', 'Run #41 has not completed (Cancelled).'), {
        status: 400,
        statusText: 'Bad Request',
      });
    await render();
    const f = q('rs-rp-refused')!;
    expect(f.textContent).toContain('No paired comparison');
    expect(f.textContent).toContain('Run #41 has not completed (Cancelled).');
    expect(f.textContent).not.toContain('different data');
    expect(q('rs-rp-data')).toBeNull();
  });

  it('with fewer than two finished runs it says so', async () => {
    setup([run(41), run(43, 'Running')]);
    await render();
    http.expectOne(`${RS}/runs/41`).flush(ok(run(41)));
    await render();
    expect(q('rs-rp-too-few')!.textContent).toContain('One run of this study has finished');
  });
});
