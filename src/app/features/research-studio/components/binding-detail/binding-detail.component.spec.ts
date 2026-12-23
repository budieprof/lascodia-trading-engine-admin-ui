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

import { HubConnectionState } from '@microsoft/signalr';

import { realtimeStub } from '../../testing/realtime-stub';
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
/** Lets pending work run; under fake timers (the safety-read tests) the 0 ms timer is advanced, not awaited. */
const settle = async (): Promise<void> => {
  if (vi.isFakeTimers()) {
    vi.advanceTimersByTime(0);
    await Promise.resolve();
    await Promise.resolve();
    return;
  }
  await new Promise((r) => setTimeout(r, 0));
};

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
  let rt: ReturnType<typeof realtimeStub>;

  function setup(...permissions: string[]): void {
    rt = realtimeStub(HubConnectionState.Connected);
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
        rt.provider,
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
  async function typeWord(word: string): Promise<void> {
    const w = q('typed-confirm') as HTMLInputElement;
    w.value = word;
    w.dispatchEvent(new Event('input'));
    await render();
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

  it('a revision with its study (engine 2026-12-23) links its release and trial to the study and run', async () => {
    setup();
    const live = {
      ...BINDING.activeLive!,
      studyId: 7,
      studyRevisionId: 31,
      studyRevisionNumber: 3,
      runId: 41,
    };
    flushAll({
      ...BINDING,
      studyId: 7,
      activeLive: live,
      revisions: BINDING.revisions.map((r) => (r.id === live.id ? live : r)),
    });
    await render();
    const facts = fixture.componentInstance.phaseFacts(live);
    const ids = facts.find((f) => f.label === 'Release / trial')!;
    expect(ids.route).toEqual(['/research-studio', 7]);
    expect(ids.queryParams).toEqual({ run: 41, trial: live.trialId });
    expect(ids.aside).toBe('study #7 rev 3 · run #41');
    // Without the study ids (an older engine) the ids stay plain text.
    const plain = fixture.componentInstance
      .phaseFacts(BINDING.activeLive!)
      .find((f) => f.label === 'Release / trial')!;
    expect(plain.route).toBeUndefined();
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
    // Rolling back LIVE also needs the typed word (no error is shown before anything is typed).
    expect(confirm.disabled).toBe(true);
    expect(q('rs-rollback-plan')!.textContent).toContain('Every live strategy');
    await typeWord('ROLLBACK');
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
    await typeWord('ROLLBACK');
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
    // Not silently removed: a disabled button names the permission.
    expect((q('rs-rollback-live-locked') as HTMLButtonElement).disabled).toBe(true);
    expect(el.textContent).toContain('studio.release');
    expect(q('rs-qualify-locked')).not.toBeNull();
  });

  it('leads with what each phase serves, and keeps the history as a timeline with a table view', async () => {
    setup();
    flushAll();
    await render();
    expect(q('rs-binding-phase-Live')!.textContent).toContain('Active rev 1');
    expect(q('rs-binding-phase-Live')!.textContent).toContain('since 10 Dec 2026, 00:00 UTC');
    // Required with nothing on Paper: said, not blank.
    expect(q('rs-binding-phase-Paper')!.textContent).toContain('Nothing effective');
    expect(q('rs-binding-phase-Paper')!.textContent).toContain('Required reads abstain');
    expect(q('rs-binding-history-9')!.textContent).toContain('Live rev 1 · #9');
    expect(q('rs-binding-revisions-Live')).toBeNull();
    q('rs-binding-history-table')!.click();
    await render();
    expect(q('rs-binding-revisions-Live')!.textContent).toContain('rev 1 · #9');
    expect(q('rs-binding-revisions-Live')!.textContent).toContain('UTC');
  });

  it('a decision row opens its score record in one fact grid, with the strategy linked', async () => {
    setup();
    req('/bindings/61').flush(ok(BINDING));
    req('/bindings/61/inspector').flush(ok(INSPECTOR));
    req('/bindings/61/decisions').flush(
      ok([
        {
          id: 1,
          strategyId: 42,
          alias: 'eurusd-trend',
          mode: 'Live',
          decisionTimeUtc: '2026-12-16T10:00:00Z',
          bindingRevisionId: 9,
          releaseId: 80,
          calibrated: 0.65,
          raw: 0.63,
          missingReason: null,
          required: true,
          entriesAttempted: 1,
          entriesRefused: 0,
          refusalReason: null,
          recordedAtUtc: '2026-12-16T10:00:01Z',
          score: {
            tenantId: 1,
            releaseId: 80,
            decisionTimeUtc: '2026-12-16T10:00:00Z',
            computedAtUtc: '2026-12-16T10:00:00Z',
            raw: 0.63,
            calibrated: 0.65,
            abstainReason: null,
            source: 'live',
            phase: 'Live',
            feedKey: 'EURUSD:H1',
            featureManifestDigest: 'f'.repeat(64),
            modelDigest: 'm'.repeat(64),
            calibratorDigest: 'c'.repeat(64),
            trainingRef: 'trial/501',
            trainingCutoffUtc: '2026-12-01T00:00:00Z',
            labelCutoffUtc: '2026-12-01T00:00:00Z',
            featureAvailableAtUtc: '2026-12-16T10:00:00Z',
            featuresAvailable: 12,
            scoreAvailableAtUtc: '2026-12-16T10:00:00Z',
            inferenceMilliseconds: 1.2,
            inferenceDelayMilliseconds: 3,
            expiresAtUtc: null,
            qualityFlags: [],
            label: null,
            netR: null,
          },
        },
      ]),
    );
    await render();
    const table = q('rs-binding-decisions')!;
    expect(table.textContent).toContain('Live rev 1 · #9');
    expect(table.querySelector('a[href="/strategies/42"]')).not.toBeNull();
    expect(q('rs-score-record')).toBeNull();
    (
      [...table.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Record',
      ) as HTMLButtonElement
    ).click();
    await render();
    expect(q('rs-score-record')!.textContent).toContain('EURUSD:H1');
    expect(q('rs-score-record')!.textContent).toContain('12 finite');
    expect(q('rs-binding-decisions-pager')!.textContent).toContain('1–1');
  });

  it('a staged revision shows what the switch waits for; a realtime push for THIS binding tickles a catch-up read', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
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
    expect(q('rs-binding-watch')!.textContent).toContain('Live');
    // No fixed 5 s poll any more: nothing is read until a push arrives.
    vi.advanceTimersByTime(5000);
    http.expectNone((r) => r.url.endsWith('/bindings/61'));
    // A push for ANOTHER binding is ignored; one for this binding tickles a catch-up read.
    rt.push('researchStudioReplicaReport', { bindingId: 62, revisionId: 1, state: 'Loaded' });
    http.expectNone((r) => r.url.endsWith('/bindings/61'));
    rt.push('researchStudioBindingRevision', {
      bindingId: 61,
      revisionId: 10,
      state: 'Active',
      summary: 'switched',
    });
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
    // Nothing staged: no safety read either.
    vi.advanceTimersByTime(120_000);
    http.expectNone((r) => r.url.endsWith('/bindings/61'));
  });

  it('without the hub a staged revision gets W7 safety reads, and a reconnect catches up at once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    setup();
    rt.state.set(HubConnectionState.Reconnecting);
    const staged = revision({
      id: 10,
      revisionNumber: 2,
      phase: 'Paper',
      status: 'Staged',
      effectiveFromUtc: null,
    });
    flushAll({ ...BINDING, revisions: [LIVE, staged] });
    await render();
    expect(q('rs-binding-watch')!.textContent).toContain('Live updates unavailable');
    vi.advanceTimersByTime(10_000);
    req('/bindings/61').flush(ok({ ...BINDING, revisions: [LIVE, staged] }));
    await render();
    rt.state.set(HubConnectionState.Connected);
    await render();
    req('/bindings/61').flush(ok({ ...BINDING, revisions: [LIVE, staged] }));
    await render();
  });

  it('renders a typed rollback record and the revision replica summary', async () => {
    setup();
    const rolled = revision({
      id: 11,
      revisionNumber: 3,
      kind: 'Rollback',
      status: 'Active',
      reason: 'incident 42',
      qualification: {
        kind: 'rollback',
        phase: 'Live',
        releaseId: 80,
        rolledBackRevisionId: 10,
        restoresRevisionId: 9,
        restoredQualification: {
          kind: 'qualification',
          phase: 'Live',
          releaseId: 80,
          refusals: [],
        },
      },
      replicaSummary: {
        outcome: 'Switched',
        expected: [{ processKey: 'p1', role: 'money-path', hostName: 'h1', lastSeenAtUtc: null }],
        reports: [
          {
            processKey: 'p1',
            role: 'money-path',
            hostName: 'h1',
            state: 'Loaded',
            loadedBundleHash: 'b'.repeat(64),
            loadMilliseconds: 31,
            maxVectorDifference: 0,
            error: null,
            reportedAtUtc: '2026-12-16T00:00:00Z',
          },
        ],
      },
    });
    flushAll({ ...BINDING, activeLive: rolled, revisions: [rolled, LIVE] });
    await render();
    expect(q('rs-replica-summary-11')!.textContent).toContain(
      'Switched: 1 of 1 expected replica(s) loaded.',
    );
    expect(q('rs-rollback-record')!.textContent).toContain('restores revision #9');
  });
});
