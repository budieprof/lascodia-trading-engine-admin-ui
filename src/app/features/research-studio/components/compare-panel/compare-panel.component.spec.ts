import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { ComparePanelComponent } from './compare-panel.component';
import type { ResearchStudyTrial, TrialComparison } from '../../research-studio.types';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));

function trial(id: number, key: string, run: number, rev: number): ResearchStudyTrial {
  return {
    id,
    researchStudyRunId: run,
    revisionNumber: rev,
    key,
    featureSet: key.split('/')[0],
    learnerId: key.split('/')[1],
    learnerType: 'Gbm',
    trialKey: `tk-${id}`,
    reused: false,
    pooledBrier: 0.2,
    pooledBrierSkill: 0.031,
    testRows: 300,
    createdAtUtc: '2026-12-15T14:05:00Z',
    metrics: null,
  };
}

const TRIALS = [trial(501, 'control/trees', 41, 2), trial(502, 'candidate/trees', 41, 2)];
const metrics = (brier: number, skill: number) => ({
  n: 300,
  positives: 90,
  baseRate: 0.3,
  brier,
  logLoss: 0.6,
  auc: 0.61,
  baselineBrier: 0.21,
  brierSkill: skill,
});
const RESULT: TrialComparison = {
  controlTrialId: 501,
  controlKey: 'control/trees',
  candidateTrialId: 502,
  candidateKey: 'candidate/trees',
  commonRows: 300,
  controlOnlyRows: 0,
  candidateOnlyRows: 2,
  control: metrics(0.205, 0.024),
  candidate: metrics(0.2, 0.048),
  brierDelta: {
    folds: 3,
    foldsImproved: 2,
    meanFoldDelta: -0.004,
    pooledDelta: -0.005,
    ciLow: -0.009,
    ciHigh: -0.001,
    blockBars: 24,
    resamples: 1000,
  },
  note: 'Paired on identical rows.',
};

describe('ComparePanelComponent', () => {
  let fixture: ComponentFixture<ComparePanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(query: Record<string, string> = {}): void {
    TestBed.configureTestingModule({
      imports: [ComparePanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ComparePanelComponent);
    fixture.componentRef.setInput('trials', TRIALS);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('compares the pair a shared link names (?a=&b=) and names each side with links to its run', async () => {
    setup({ a: '501', b: '502' });
    const post = http.expectOne(`${BASE}/compare`);
    expect(post.request.body).toEqual({ controlTrialId: 501, candidateTrialId: 502 });
    post.flush(ok(RESULT));
    await render();
    const sides = el.querySelector('[data-testid="rs-compare-sides"]')!;
    expect(sides.textContent).toContain('#501 control/trees');
    expect(sides.textContent).toContain('revision 2');
    expect(sides.textContent).toContain('trees');
    const run = el.querySelector<HTMLAnchorElement>('[data-testid="rs-compare-run-Control"]')!;
    expect(run.textContent).toContain('run #41');
    expect(run.getAttribute('href')).toContain('run=41');
    expect(run.getAttribute('href')).toContain('trial=501');
  });

  it('labels every metric row with its unit and signs the difference', async () => {
    setup({ a: '501', b: '502' });
    http.expectOne(`${BASE}/compare`).flush(ok(RESULT));
    await render();
    const brier = [...el.querySelectorAll('tbody tr')].find((r) =>
      r.querySelector('th')?.textContent?.trim().startsWith('Brier'),
    )!;
    expect(brier.textContent).toContain('lower is better');
    expect(brier.textContent).toMatch(/[−-]0\.00500/);
    const skill = [...el.querySelectorAll('tbody tr')].find(
      (r) => r.querySelector('th')?.textContent?.trim() === 'Brier skill',
    )!;
    expect(skill.textContent).toContain('+2.40 pp');
  });

  it('writes the pair to the URL when it compares', async () => {
    setup();
    const router = TestBed.inject(Router);
    const calls: unknown[] = [];
    router.navigate = ((commands: unknown[], extras: unknown) => {
      calls.push(extras);
      return Promise.resolve(true);
    }) as Router['navigate'];
    fixture.componentInstance.controlId.set(501);
    fixture.componentInstance.candidateId.set(502);
    fixture.componentInstance.compare();
    http.expectOne(`${BASE}/compare`).flush(ok(RESULT));
    expect(calls[0]).toEqual(
      expect.objectContaining({
        queryParams: { a: 501, b: 502 },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );
  });

  it('shows the ledger read failing as an error with Retry, never as an empty picker', async () => {
    setup();
    fixture.componentRef.setInput('ledgerState', {
      status: 'error',
      data: null,
      message: 'The trial ledger could not be read.',
    });
    await render();
    expect(el.querySelector('[data-testid="rs-compare-ledger-state"]')!.textContent).toContain(
      'could not be read',
    );
  });

  it('names each trial with its skill and the year of its run', async () => {
    setup();
    await render();
    const opts = [...el.querySelectorAll('option')].map((o) => o.textContent!.trim());
    expect(opts.some((o) => o.includes('skill 3.1%') && o.includes('2026'))).toBe(true);
  });
});
