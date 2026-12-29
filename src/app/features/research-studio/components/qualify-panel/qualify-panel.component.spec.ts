import { expectTableFocus } from '../../testing/table-focus';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { QUALIFY_AUTO_PREVIEW_MS, QualifyPanelComponent } from './qualify-panel.component';
import type { BindingQualification, ResearchBinding } from '../../types/deploy.types';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const fail = (message: string, responseCode: string, data: unknown = null) => ({
  data,
  status: false,
  message,
  responseCode,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const BINDING: ResearchBinding = {
  id: 61,
  alias: 'eurusd-trend',
  pineAlias: 'binding:eurusd-trend',
  strategyId: null,
  scope: 'org',
  symbol: 'EURUSD',
  timeframe: 'H1',
  targetKey: 'k',
  outputs: {},
  usage: 'Required',
  decisionThreshold: 0.6,
  description: null,
  isArchived: false,
  version: 3,
  createdBy: 'e2e',
  createdAtUtc: '2026-12-15T10:00:00Z',
  activePaper: null,
  activeLive: null,
  revisions: [],
  replicas: [],
};

const SHADOW = {
  releaseId: 88,
  fromUtc: null,
  toUtc: '2026-12-15T00:00:00Z',
  decisions: 3,
  scored: 3,
  coverage: 1,
  late: 0,
  lateFraction: 0,
  inferenceP50Ms: 1,
  inferenceP95Ms: 2,
  psi: 0.01,
  psiReference: 'calibration window',
  resolved: 0,
  meanPredicted: 0.5,
  observedRate: null,
  calibrationDrift: null,
  brier: null,
  champion: {
    kind: 'none',
    revisionId: null,
    releaseId: null,
    matched: 0,
    candidateOnly: 3,
    championOnly: 0,
    disagreement: null,
    meanAbsoluteDelta: null,
    matchedResolved: 0,
    candidateBrier: null,
    championBrier: null,
    beatsChampion: null,
  },
  platform: null,
  verdict: 'Fail',
  problems: ['3 shadow decisions; 50 needed'],
};

function qualification(status: string, refusals: string[] = []): BindingQualification {
  return {
    revisionId: status === 'Staged' ? 12 : null,
    status,
    phase: 'Paper',
    qualification: { phase: 'Paper', releaseId: 88, shadow: SHADOW, strategies: [], refusals },
    expectedReplicas: [],
  };
}

describe('QualifyPanelComponent (W6 qualification)', () => {
  beforeAll(() => resolveJitResources());

  let fixture: ComponentFixture<QualifyPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let emitted: BindingQualification[];
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const req = (path: string, method = 'GET'): TestRequest =>
    http.expectOne((r) => r.method === method && r.url.split('?')[0] === `${BASE}${path}`);

  /** `autoPreviewMs`: the automatic evidence read, off unless a test asks for it (it is a real 500 ms timer). */
  function setup(
    opts: { permissions?: string[]; binding?: ResearchBinding; autoPreviewMs?: number } = {},
  ): void {
    TestBed.configureTestingModule({
      imports: [QualifyPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...(opts.permissions ?? ['studio.read', 'studio.release'])),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: QUALIFY_AUTO_PREVIEW_MS, useValue: opts.autoPreviewMs ?? null },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(QualifyPanelComponent);
    fixture.componentRef.setInput('binding', opts.binding ?? BINDING);
    emitted = [];
    fixture.componentInstance.qualified.subscribe((x) => emitted.push(x));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function type(id: string, value: string): void {
    const input = q(id) as HTMLInputElement | HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  /** Opens the dialog, enters release 88 and a reason, and confirms: returns the POST. */
  async function submit(): Promise<TestRequest> {
    q('rs-qualify-open')!.click();
    await render();
    type('rs-qualify-release', '88');
    type('rs-reason', 'Shadow week complete');
    await render();
    const confirm = q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await render();
    return req('/bindings/61/qualify', 'POST');
  }

  const CANDIDATES = {
    bindingId: 61,
    alias: 'eurusd-trend',
    symbol: 'EURUSD',
    timeframe: 'H1',
    targetKey: 't',
    taskType: 'binary',
    considered: 3,
    truncated: false,
    computedAtUtc: '2026-12-23T09:00:00Z',
    candidates: [
      {
        releaseId: 90,
        studyId: 7,
        studyName: 'Compression',
        revisionId: 31,
        revisionNumber: 3,
        runId: 41,
        trialId: 501,
        learnerId: 'lr',
        candidateKey: 'c',
        symbol: 'EURUSD',
        timeframe: 'H1',
        status: 'Paper',
        bundleHash: 'abc',
        parityPassed: true,
        qualifiesFor: ['Live'],
        servingPhases: ['Paper'],
        refusal: null,
        createdAtUtc: '2026-12-20T00:00:00Z',
      },
    ],
  };
  /** The candidates read each dialog opening makes (engine 2026-12-23). */
  const flushCandidates = (data: unknown = { ...CANDIDATES, candidates: [] }) =>
    http
      .match((r) => r.url.startsWith(`${BASE}/bindings/61/candidates`))
      .forEach((r) => r.flush(ok(data)));

  afterEach(() => {
    flushCandidates();
    http.verify();
  });

  it('lets the keyboard reach the qualification gates', async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    type('rs-qualify-release', '88');
    await render();
    q('rs-qualify-preview')!.click();
    await render();
    req('/bindings/61/evidence').flush(
      ok({
        bindingId: 61,
        releaseId: 88,
        phase: 'Paper',
        shadow: SHADOW,
        paper: null,
        evaluatedAtUtc: '2026-12-16T09:00:00Z',
        wouldPass: false,
        problems: [],
      }),
    );
    req('/releases/88').flush(ok({ id: 88, trialId: 501, bundleHash: 'sample' }));
    await render();
    expectTableFocus(q('rs-qualification-gates'), 'Qualification gates');
  });

  it("offers the engine's releasable candidates when the dialog opens; picking one fills the id and its phase", async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    flushCandidates(CANDIDATES);
    await render();
    const row = q('rs-qualify-candidate-90')!;
    expect(row.textContent).toContain('Compression rev 3 · trial #501 · Paper release · for Live');
    expect(el.querySelector('#rs-qualify-releases option[value="90"]')).not.toBeNull();
    (row.querySelector('button') as HTMLButtonElement).click();
    await render();
    expect((q('rs-qualify-release') as HTMLInputElement).value).toBe('90');
    expect(fixture.componentInstance.phase()).toBe('Live');
  });

  it('says so when no release can be qualified, and a failed read still lets an id be typed', async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    flushCandidates();
    await render();
    expect(q('rs-qualify-candidates')!.textContent).toContain('No release can be qualified');
    fixture.componentInstance.loadCandidates();
    http
      .expectOne((r) => r.url.startsWith(`${BASE}/bindings/61/candidates`))
      .flush(fail('Binding not found', '-14'));
    await render();
    expect(q('rs-qualify-candidates')!.textContent).toContain('A release id can still be typed');
  });

  it('offers qualification only with studio.release', async () => {
    setup({ permissions: ['studio.read'] });
    await render();
    expect(q('rs-qualify-open')).toBeNull();
    // A disabled button that names the permission, like rollback (not a bare sentence).
    expect((q('rs-qualify-locked') as HTMLButtonElement).disabled).toBe(true);
    expect(el.textContent).toContain('studio.release');
  });

  it('cannot open on an archived binding', async () => {
    setup({ binding: { ...BINDING, isArchived: true } });
    await render();
    expect((q('rs-qualify-open') as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps confirm disabled until a release id and a reason are given', async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    expect(el.textContent).toContain('Enter the release id to qualify.');
    type('rs-reason', 'Shadow week complete');
    await render();
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    type('rs-qualify-release', '88');
    await render();
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(false);
  });

  it('Live adds a typed word on top of the reason: confirm stays disabled until LIVE is typed', async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    type('rs-qualify-release', '88');
    type('rs-reason', 'Paper month complete');
    const phase = q('rs-qualify-phase') as HTMLSelectElement;
    phase.value = 'Live';
    phase.dispatchEvent(new Event('change'));
    await render();
    expect(q('rs-qualify-live-note')).not.toBeNull();
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    type('typed-confirm', 'LIVE');
    await render();
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(false);
  });

  it('previews the gate evidence for the chosen release and phase (read-only)', async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    type('rs-qualify-release', '88');
    await render();
    q('rs-qualify-preview')!.click();
    await render();
    const r = req('/bindings/61/evidence');
    expect(r.request.urlWithParams).toContain('releaseId=88');
    expect(r.request.urlWithParams).toContain('phase=Paper');
    r.flush(
      ok({
        bindingId: 61,
        releaseId: 88,
        phase: 'Paper',
        evaluatedAtUtc: '2026-12-16T09:00:00Z',
        shadow: SHADOW,
        paper: null,
        wouldPass: false,
        problems: ['Shadow gate: 3 shadow decisions; 50 needed.'],
      }),
    );
    // The preview names the release by id only: its trial and bundle come from the release itself.
    req('/releases/88').flush(ok({ id: 88, trialId: 501, bundleHash: 'abcdef0123456789ffff' }));
    await render();
    expect(el.textContent).toContain('Evidence now (read-only)');
    expect(q('rs-qrec-trial')!.textContent).toContain('trial #501');
    expect(q('rs-qrec-bundle')!.textContent).toContain('abcdef012345');
    expect(q('rs-evidence-verdict')!.textContent).toContain('would refuse now');
    expect(q('rs-evidence-problems')!.textContent).toContain('3 shadow decisions; 50 needed');
    // The gates at a glance: shadow refuses, contract and lifecycle are the qualify call's.
    const gates = q('rs-evidence-gates')!.textContent!.replace(/\s+/g, ' ');
    expect(gates).toContain('Shadow');
    expect(gates).toContain('would refuse');
    expect(gates).toContain('checked on qualify');
  });

  it('runs the preview on its own once a release id is entered, and offers the binding’s releases', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      setup({
        autoPreviewMs: 500,
        binding: {
          ...BINDING,
          revisions: [
            {
              id: 9,
              revisionNumber: 1,
              phase: 'Live',
              kind: 'Qualification',
              status: 'Active',
              releaseId: 80,
              trialId: 501,
              bundleHash: 'b'.repeat(64),
              runtimeContract: 'bundle:v2',
              effectiveFromUtc: '2026-12-10T00:00:00Z',
              effectiveToUtc: null,
              predecessorRevisionId: null,
              qualification: null,
              replicaSummary: null,
              reason: null,
              createdBy: 'e2e',
              createdAtUtc: '2026-12-09T00:00:00Z',
              stageDeadlineUtc: null,
              resolvedAtUtc: null,
              replicas: [],
            },
          ],
        },
      });
      q('rs-qualify-open')!.click();
      fixture.detectChanges();
      expect(el.querySelector('#rs-qualify-releases option[value="80"]')).not.toBeNull();
      type('rs-qualify-release', '88');
      fixture.detectChanges();
      http.expectNone((r) => r.url.includes('/evidence'));
      vi.advanceTimersByTime(600);
      const r = req('/bindings/61/evidence');
      expect(r.request.urlWithParams).toContain('releaseId=88');
      r.flush(fail('Release 88 belongs to another market.', '-11'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('review fix: reads the trial, bundle, status, market and decision counts from the preview itself — no release read', async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    type('rs-qualify-release', '88');
    await render();
    q('rs-qualify-preview')!.click();
    await render();
    req('/bindings/61/evidence').flush(
      ok({
        bindingId: 61,
        releaseId: 88,
        phase: 'Live',
        evaluatedAtUtc: '2026-12-16T09:00:00Z',
        shadow: SHADOW,
        paper: null,
        wouldPass: false,
        problems: [],
        trialId: 777,
        trialKey: 'candidate/linear',
        trialContentKey: 'ck',
        bundleHash: '0123456789abcdefaaaa',
        releaseStatus: 'Shadow',
        symbol: 'EURUSD',
        timeframe: 'H1',
        shadowDecisions: 12,
        paperDecisions: 3,
        hasDecisions: true,
      }),
    );
    await render();
    http.expectNone((r) => r.url.includes('/releases/88'));
    expect(q('rs-qrec-trial')!.textContent).toContain('trial #777 (candidate/linear)');
    expect(q('rs-qrec-bundle')!.textContent).toContain('0123456789ab');
    expect(q('rs-evidence-release')!.textContent).toContain('Shadow, EURUSD H1');
    // Re-review B7: "(Shadow, EURUSD H1) , evaluated" had a stray space before the comma.
    const verdict = q('rs-evidence-verdict')!.textContent!.replace(/\s+/g, ' ');
    expect(verdict).toMatch(/EURUSD H1\), evaluated/);
    expect(verdict).not.toMatch(/\s,/);
    expect(q('rs-evidence-decisions')!.textContent).toContain(
      '12 shadow decisions and 3 paper decisions counted.',
    );
  });

  it('review fix: says "no decisions yet" from the engine’s hasDecisions', async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    type('rs-qualify-release', '88');
    await render();
    q('rs-qualify-preview')!.click();
    await render();
    req('/bindings/61/evidence').flush(
      ok({
        bindingId: 61,
        releaseId: 88,
        phase: 'Paper',
        evaluatedAtUtc: '2026-12-16T09:00:00Z',
        shadow: SHADOW,
        paper: null,
        wouldPass: false,
        problems: [],
        trialId: 777,
        trialKey: 'candidate/linear',
        bundleHash: null,
        releaseStatus: 'Building',
        symbol: 'EURUSD',
        timeframe: 'H1',
        shadowDecisions: 0,
        paperDecisions: null,
        hasDecisions: false,
      }),
    );
    await render();
    http.expectNone((r) => r.url.includes('/releases/88'));
    expect(q('rs-evidence-decisions')!.textContent).toContain('No decisions recorded yet');
    expect(q('rs-qrec-bundle')!.textContent).toContain('not reported');
  });

  it('shows a preview failure in the engine’s words', async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    type('rs-qualify-release', '88');
    await render();
    q('rs-qualify-preview')!.click();
    await render();
    req('/bindings/61/evidence').flush(fail('Release 88 belongs to another market.', '-11'));
    // A refused preview reads nothing more.
    http.expectNone((r) => r.url.includes('/releases/88'));
    await render();
    expect(el.textContent).toContain('Release 88 belongs to another market.');
  });

  it('with no shadow decisions says so — no "the rest abstained", no "trial #", no claimed contract pass', async () => {
    setup();
    q('rs-qualify-open')!.click();
    await render();
    type('rs-qualify-release', '88');
    await render();
    q('rs-qualify-preview')!.click();
    await render();
    const empty = { ...SHADOW, decisions: 0, scored: 0, coverage: null, verdict: 'Refused' };
    empty.problems = [
      '0 shadow decisions recorded; 48 needed.',
      'coverage 0.0 % < 95 % (the rest abstained — see the score log).',
    ];
    req('/bindings/61/evidence').flush(
      ok({
        bindingId: 61,
        releaseId: 88,
        phase: 'Paper',
        evaluatedAtUtc: '2026-12-16T11:24:00',
        shadow: empty,
        paper: null,
        wouldPass: false,
        problems: empty.problems.map((p) => 'Shadow: ' + p),
      }),
    );
    // The release read fails: the record says "not reported" rather than "trial # · bundle —".
    req('/releases/88').flush(fail('Release not found', '-14'));
    await render();
    const problems = q('rs-evidence-problems')!.textContent!;
    expect(problems).toContain('Shadow: no shadow decisions yet; 48 needed.');
    expect(problems).toContain('nothing to measure yet — no decisions recorded (≥ 95%');
    expect(problems).not.toContain('the rest abstained');
    expect(q('rs-evidence-verdict')!.textContent).toContain('16 Dec 11:24 UTC');
    expect(q('rs-qrec-trial')!.textContent).toContain('trial not reported');
    expect(q('rs-qrec-bundle')!.textContent).toContain('not reported');
    const gates = q('rs-qualification-gates')!.textContent!;
    expect(gates).toContain('Not checked by the preview');
    expect(gates).not.toContain('Passed');
    expect(el.textContent).toContain('no decisions yet (coverage not measurable)');
  });

  it('stages a passing release: sends the edit token, policy and reason, and reports Staged', async () => {
    setup();
    const post = await submit();
    expect(post.request.body).toEqual({
      releaseId: 88,
      phase: 'Paper',
      expectedVersion: 3,
      reason: 'Shadow week complete',
      promotionPolicy: 'Auto',
    });
    post.flush(ok(qualification('Staged'), 'Staged'));
    await render();
    expect(q('rs-qualify-result-staged')).not.toBeNull();
    expect(q('rs-reason')).toBeNull();
    expect(emitted).toHaveLength(1);
  });

  it.each([
    ['Refused', 'refused'],
    ['Held', 'held'],
  ])('shows a %s answer with its record (status:false carries the gates)', async (status, id) => {
    setup();
    const post = await submit();
    post.flush(
      fail(
        'Shadow gate: 3 shadow decisions; 50 needed.',
        '-11',
        qualification(status, ['Shadow gate: 3 shadow decisions; 50 needed.']),
      ),
    );
    await render();
    const result = q(`rs-qualify-result-${id}`)!;
    expect(result).not.toBeNull();
    expect(result.textContent).toContain('Engine: Shadow gate: 3 shadow decisions; 50 needed.');
    expect(result.querySelector('app-rs-qualification-record')).not.toBeNull();
    expect(emitted).toHaveLength(1);
  });

  it('keeps the dialog open with the engine’s words when a refusal has no record', async () => {
    setup();
    const post = await submit();
    post.flush(fail('The binding changed since you opened it (version 4).', '-11'));
    await render();
    expect(q('rs-reason')).not.toBeNull();
    expect(q('rs-reason-error')!.textContent).toContain('version 4');
    expect(q('rs-qualify-result-refused')).toBeNull();
    expect(emitted).toHaveLength(0);
  });

  it('announces a two-person approval as pending, never as a failure', async () => {
    setup();
    const post = await submit();
    post.flush(fail('Sent for approval.', '-202-approval'));
    await render();
    expect(q('rs-qualify-result-pending')).not.toBeNull();
    expect(q('rs-qualify-result-refused')).toBeNull();
  });

  it('announces a step-up demand as such', async () => {
    setup();
    const post = await submit();
    post.flush(
      { status: false, data: null, message: 'Second factor required', responseCode: '-401-stepup' },
      { status: 401, statusText: 'Unauthorized' },
    );
    await render();
    expect(q('rs-qualify-result-stepup')).not.toBeNull();
  });
});
