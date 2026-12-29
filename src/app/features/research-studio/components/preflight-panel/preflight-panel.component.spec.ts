import { expectTableFocus } from '../../testing/table-focus';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { PreflightPanelComponent } from './preflight-panel.component';

const STUDY = 'http://test/api/v1/lascodia-trading-engine/research-studio/studies/7';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const FOLDS = [0, 1].map((k) => ({
  index: k,
  fitStartUtc: `${2017 + k}-01-01T00:00:00Z`,
  calibrationStartUtc: `${2019 + k}-07-01T00:00:00Z`,
  testStartUtc: `${2020 + k}-01-01T00:00:00Z`,
  testEndUtc: `${2020 + k}-07-01T00:00:00Z`,
}));
const PREFLIGHT = {
  revisionId: 903,
  revisionNumber: 3,
  plan: {
    folds: FOLDS,
    candidates: 4,
    outerFits: 8,
    baselineFits: 2,
    calibrationFits: 8,
    developmentCutoffUtc: '2024-01-01T00:00:00Z',
    loadFromUtc: '2016-12-01T00:00:00Z',
    stages: {
      dataset: 'd',
      features: 'f',
      target: 't',
      validation: 'v',
      learners: 'l',
      evaluation: 'e',
    },
  },
  data: [
    {
      symbol: 'EURUSD',
      timeframe: 'H1',
      barsAvailable: 40000,
      firstBarUtc: null,
      lastBarUtc: null,
      enough: true,
    },
  ],
  holdoutReserved: false,
  holdoutSpent: false,
  activeRunsInOrganisation: 2,
  maxActiveRuns: 2,
  estimatedSecondsPerFit: 2,
  estimatedSeconds: 16,
  refusals: [],
  planDigest: '639000000000000000.deadbeefcafe',
  expiresAtUtc: '2099-01-01T00:00:00Z',
};

describe('PreflightPanelComponent — W10 retryable admission', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<PreflightPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const submitted: { runId: number; message: string }[] = [];

  async function setup(
    rerunOf: { runId: number; status: string; revisionNumber: number } | null = null,
  ): Promise<void> {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    submitted.length = 0;
    TestBed.configureTestingModule({
      imports: [PreflightPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.run'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PreflightPanelComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('revisionId', 903);
    fixture.componentRef.setInput('rerunOf', rerunOf);
    fixture.componentInstance.submitted.subscribe((s) => submitted.push(s));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
    http.expectOne(`${STUDY}/revisions/903/preflight`).flush(ok(PREFLIGHT));
    await render();
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    http?.verify();
    fixture.destroy();
    vi.useRealTimers();
  });

  it('lets the keyboard reach data per symbol before submission', async () => {
    await setup();
    expectTableFocus(el.querySelector('[aria-labelledby="rs-pf-data"] table'), 'Data per symbol');
  });

  it('a -429 is DEFERRED: request id and countdown, retry only after Retry-After, with the SAME idempotency key', async () => {
    await setup();
    (q('rs-preflight-submit') as HTMLButtonElement).click();
    await render();
    const first = http.expectOne(`${STUDY}/runs`);
    const key = (first.request.body as { idempotencyKey: string }).idempotencyKey;
    expect(key).toBeTruthy();
    expect((first.request.body as { planDigest: string }).planDigest).toBe(PREFLIGHT.planDigest);
    first.flush(
      {
        status: false,
        data: 5512,
        message: 'Admissions are paused; recorded as #5512.',
        responseCode: '-429',
      },
      { headers: { 'Retry-After': '3' } },
    );
    await render();
    expect(q('rs-admission-deferred')).not.toBeNull();
    expect(q('rs-admission-request-id')!.textContent).toContain('5512');
    expect(q('rs-admission-countdown')!.textContent).toMatch(/3 s/);
    expect(q('rs-preflight-refused')).toBeNull();
    expect((q('rs-preflight-submit') as HTMLButtonElement).disabled).toBe(true);
    const retry = () => q('rs-admission-retry') as HTMLButtonElement;
    expect(retry().disabled).toBe(true);
    vi.advanceTimersByTime(3100);
    await render();
    expect(retry().disabled).toBe(false);
    retry().click();
    await render();
    const second = http.expectOne(`${STUDY}/runs`);
    expect((second.request.body as { idempotencyKey: string }).idempotencyKey).toBe(key);
    second.flush(ok(42, 'Run queued'));
    await render();
    expect(submitted).toEqual([{ runId: 42, message: 'Run queued' }]);
    expect(q('rs-admission-deferred')).toBeNull();
  });

  it('a -503 from the capability gate is "disabled by a platform operator", not a refusal', async () => {
    await setup();
    (q('rs-preflight-submit') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${STUDY}/runs`).flush(
      {
        status: false,
        data: null,
        message: "Research Studio 'runs' is disabled by a platform operator (incident).",
        responseCode: '-503',
      },
      { status: 503, statusText: 'Service Unavailable' },
    );
    await render();
    expect(q('rs-admission-disabled')!.textContent).toContain('disabled by a platform operator');
    expect(q('rs-preflight-refused')).toBeNull();
    expect(submitted).toEqual([]);
  });

  it('queued at once emits submitted; another refusal is shown as refused', async () => {
    await setup();
    (q('rs-preflight-submit') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${STUDY}/runs`).flush({
      status: false,
      data: null,
      message: 'Estimated at 9 h: over the run time budget',
      responseCode: '-11',
    });
    await render();
    expect(q('rs-preflight-refused')!.textContent).toContain('over the run time budget');
    (q('rs-preflight-submit') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${STUDY}/runs`).flush(ok(43, 'Run queued: 4 candidates'));
    await render();
    expect(submitted).toEqual([{ runId: 43, message: 'Run queued: 4 candidates' }]);
  });

  it('re-review B7: the estimate words per fit one way; "Run again" offers Cancel, not "keep the revision"', async () => {
    await setup();
    expect(el.textContent).toContain("2.0 s per fit including the run's overhead");
    expect(q('rs-preflight-close')!.textContent!.trim()).toBe('Close (keep the revision)');
    fixture.destroy();
    TestBed.resetTestingModule();
    await setup({ runId: 5, status: 'Cancelled', revisionNumber: 3 });
    expect(q('rs-preflight-close')!.textContent!.trim()).toBe('Cancel');
    expect(el.textContent).not.toContain('keep the revision');
  });

  it('puts the initial focus on the safe button, dates the digest expiry and shows the steps', async () => {
    await setup();
    expect(q('rs-preflight-close')!.hasAttribute('data-autofocus')).toBe(true);
    expect(q('rs-preflight-submit')!.hasAttribute('data-autofocus')).toBe(false);
    expect(q('rs-pf-expires')!.textContent).toContain('1 Jan 2099');
    const steps = q('rs-pf-steps')!;
    expect(steps.textContent).toContain('Check the plan');
    expect(steps.querySelector('[aria-current="step"]')!.textContent).toContain('Run');
  });
});
