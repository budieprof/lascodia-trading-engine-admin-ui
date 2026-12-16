import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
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

import { BindingDetailComponent } from './binding-detail.component';
import type { BindingRevision, ResearchBinding } from '../../types/deploy.types';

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

function revision(extra: Partial<BindingRevision> = {}): BindingRevision {
  return {
    id: 9,
    revisionNumber: 1,
    phase: 'Live',
    kind: 'Qualification',
    status: 'Active',
    releaseId: 80,
    trialId: 501,
    bundleHash: 'b'.repeat(64),
    runtimeContract: 'bundle:v2;pine:1;learners:studio-learners/3',
    effectiveFromUtc: '2026-12-10T00:00:00Z',
    effectiveToUtc: null,
    predecessorRevisionId: null,
    qualification: null,
    replicaSummary: null,
    reason: 'first live',
    createdBy: 'e2e',
    createdAtUtc: '2026-12-09T00:00:00Z',
    stageDeadlineUtc: null,
    resolvedAtUtc: '2026-12-10T00:00:00Z',
    replicas: [],
    ...extra,
  };
}

const LIVE = revision();
const BINDING: ResearchBinding = {
  id: 61,
  alias: 'eurusd-trend',
  pineAlias: 'binding:eurusd-trend',
  strategyId: null,
  scope: 'org',
  symbol: 'EURUSD',
  timeframe: 'H1',
  targetKey: 'longBarrierFirst/24#abc',
  outputs: {},
  usage: 'Required',
  decisionThreshold: 0.6,
  description: null,
  isArchived: false,
  version: 3,
  createdBy: 'e2e',
  createdAtUtc: '2026-12-15T10:00:00Z',
  activePaper: null,
  activeLive: LIVE,
  revisions: [LIVE],
  replicas: [],
};

const INSPECTOR = {
  bindingId: 61,
  pineAlias: 'binding:eurusd-trend',
  usage: 'Required',
  usageMeaning: 'New entries are refused without a score.',
  outputs: { probability: 'calibrated' },
  outputMeanings: { probability: 'the calibrated probability of the event' },
  confidenceDefinition: 'Predicted-class probability: max(p, 1 − p).',
  estimator: 'Gbm',
  calibration: 'Platt',
  decisionThreshold: 0.6,
  calibrationWindowEce: 0.02,
  calibrationWindowBrier: 0.2,
  calibrationRows: 400,
  liveResolved: 0,
  liveEce: null,
  coverage: { Live: 0.98 },
  effectiveLive: LIVE,
  effectivePaper: null,
  availabilityRule: 'readable from the close',
};

describe('BindingDetailComponent (W6)', () => {
  let fixture: ComponentFixture<BindingDetailComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [BindingDetailComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(
          ...(permissions.length ? permissions : ['studio.read', 'studio.bind', 'studio.release']),
        ),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(BindingDetailComponent);
    fixture.componentRef.setInput('bindingId', 61);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const req = (path: string, method = 'GET'): TestRequest =>
    http.expectOne((r) => r.method === method && r.url.split('?')[0] === `${BASE}${path}`);
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  function flushAll(b: ResearchBinding = BINDING): void {
    req('/bindings/61').flush(ok(b));
    req('/bindings/61/inspector').flush(ok(INSPECTOR));
    req('/bindings/61/decisions').flush(ok([]));
  }

  // JIT serves `styleUrl` SCSS unresolved: resolve it as empty (the specs check behaviour, not styles).
  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  it('renders the contract, the Pine usage, the effective revisions and the inspector', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    flushAll();
    await render();
    expect(q('rs-binding-detail')).not.toBeNull();
    expect(q('rs-binding-contract')!.textContent).toContain('EURUSD H1');
    expect(q('rs-binding-pine')!.textContent).toContain(
      'lascodia.ml.predict("binding:eurusd-trend"',
    );
    expect(q('rs-binding-confidence')!.textContent).toContain('max(p, 1 − p)');
    expect(q('rs-binding-inspector')!.textContent).toContain('Platt');
    expect((q('rs-rollback-live') as HTMLButtonElement).disabled).toBe(false);
    expect((q('rs-rollback-paper') as HTMLButtonElement).disabled).toBe(true);
  });

  it('says "not found, or not visible to you" for -14 — never an empty binding', async () => {
    setup();
    req('/bindings/61').flush(fail('Binding not found', '-14'));
    req('/bindings/61/inspector').flush(fail('Binding not found', '-14'));
    req('/bindings/61/decisions').flush(fail('Binding not found', '-14'));
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
    expect(q('rs-binding-detail')).toBeNull();
    expect(q('rs-panel-empty')).toBeNull();
  });

  it('rolls a phase back only through the reason dialog, sending the phase and the reason', async () => {
    setup();
    flushAll();
    await render();
    q('rs-rollback-live')!.click();
    await render();
    const confirm = q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const reason = q('rs-reason') as HTMLTextAreaElement;
    reason.value = 'Incident 42: bad feed';
    reason.dispatchEvent(new Event('input'));
    await render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await render();
    const post = req('/bindings/61/rollback', 'POST');
    expect(post.request.body).toEqual({ phase: 'Live', reason: 'Incident 42: bad feed' });
    post.flush(
      ok({
        rolledBackRevisionId: 9,
        restoredRevisionId: null,
        restoredReleaseId: null,
        message: 'Nothing is effective now: required aliases abstain.',
        replicas: [],
      }),
    );
    await render();
    req('/bindings/61').flush(ok({ ...BINDING, activeLive: null }));
    req('/bindings/61/inspector').flush(ok(INSPECTOR));
    await render();
    expect(el.textContent).toContain('required aliases abstain');
    expect(q('rs-reason')).toBeNull();
  });

  it('keeps the dialog open with the engine’s refusal when the rollback is refused', async () => {
    setup();
    flushAll();
    await render();
    q('rs-rollback-live')!.click();
    await render();
    const reason = q('rs-reason') as HTMLTextAreaElement;
    reason.value = 'Incident 42: bad feed';
    reason.dispatchEvent(new Event('input'));
    await render();
    q('rs-reason-confirm')!.click();
    req('/bindings/61/rollback', 'POST').flush(
      fail('The active release is quarantined; roll back through the runbook.', '-11'),
    );
    await render();
    expect(q('rs-reason-error')!.textContent).toContain('quarantined');
  });

  it('hides rollback without studio.release', async () => {
    setup('studio.read');
    flushAll();
    await render();
    expect(q('rs-rollback-live')).toBeNull();
    expect(q('rs-rollback-paper')).toBeNull();
  });

  it('a staged revision shows what the switch waits for, and is followed by catch-up reads', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    setup();
    const staged = revision({
      id: 10,
      revisionNumber: 2,
      phase: 'Paper',
      status: 'Staged',
      releaseId: 88,
      effectiveFromUtc: null,
      resolvedAtUtc: null,
      stageDeadlineUtc: '2026-12-15T12:00:00Z',
      replicas: [
        {
          processKey: 'p1',
          role: 'money-path',
          hostName: 'h1',
          state: 'Loaded',
          loadedBundleHash: 'b'.repeat(64),
          loadMilliseconds: 40,
          error: null,
          reportedAtUtc: null,
          lastSeenAtUtc: null,
        },
        {
          processKey: 'p2',
          role: 'research',
          hostName: 'h2',
          state: 'Pending',
          loadedBundleHash: null,
          loadMilliseconds: null,
          error: null,
          reportedAtUtc: null,
          lastSeenAtUtc: null,
        },
      ],
    });
    flushAll({ ...BINDING, revisions: [LIVE, staged] });
    await render();
    expect(q('rs-binding-staged')!.textContent).toContain('Waiting for 1 of 2 replica(s)');
    vi.advanceTimersByTime(5000);
    const poll = req('/bindings/61');
    // The switch completed: the staged revision is Active now.
    poll.flush(
      ok({
        ...BINDING,
        activePaper: { ...staged, status: 'Active' },
        revisions: [LIVE, { ...staged, status: 'Active' }],
      }),
    );
    await render();
    req('/bindings/61/inspector').flush(ok(INSPECTOR));
    await render();
    expect(q('rs-binding-staged')).toBeNull();
    expect(el.textContent).toContain('Revision 2 is now effective on Paper.');
    // No more polling once nothing is staged.
    vi.advanceTimersByTime(10000);
    http.expectNone((r) => r.url.endsWith('/bindings/61'));
  });
});
