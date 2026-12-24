import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

import { DeployTabComponent } from './deploy-tab.component';
import type { ResearchStudyTrial } from '../../research-studio.types';
import type { ResearchBinding, ResearchCandidate } from '../../types/deploy.types';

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

function trial(id: number, extra: Partial<ResearchStudyTrial> = {}): ResearchStudyTrial {
  return {
    id,
    researchStudyRunId: 41,
    revisionNumber: 2,
    key: `candidate/trees-${id}`,
    featureSet: 'candidate',
    learnerId: 'trees',
    learnerType: 'Gbm',
    trialKey: `tk${id}`,
    reused: false,
    pooledBrier: 0.21,
    pooledBrierSkill: 0.03,
    testRows: 400,
    createdAtUtc: '2026-12-15T10:00:00Z',
    metrics: null,
    ...extra,
  };
}

const CANDIDATE: ResearchCandidate = {
  releaseId: 88,
  trialId: 501,
  studyId: 7,
  revisionNumber: 2,
  candidateKey: 'candidate/trees',
  symbol: 'EURUSD',
  timeframe: 'H1',
  status: 'Building',
  bundleHash: null,
  digests: null,
  runtimeContract: null,
  featureContract: null,
  model: null,
  evaluationScope: null,
  costs: null,
  accountAssumptions: 'one position at a time',
  observedBounds: null,
  strategySources: [],
  parity: null,
  protocol: null,
  knownLimitations: [],
  unmetRequirements: ['The holdout is unspent: no final evaluation yet.'],
};

const SERVING: ResearchBinding = {
  id: 61,
  alias: 'eurusd-trend',
  pineAlias: 'binding:eurusd-trend',
  strategyId: null,
  scope: 'org',
  symbol: 'EURUSD',
  timeframe: 'H1',
  targetKey: 't',
  outputs: {},
  usage: 'Optional',
  decisionThreshold: 0.6,
  description: null,
  isArchived: false,
  version: 1,
  createdBy: 'e2e',
  createdAtUtc: '2026-12-15T10:00:00Z',
  activePaper: null,
  activeLive: null,
  revisions: [
    {
      id: 9,
      revisionNumber: 1,
      phase: 'Paper',
      kind: 'Qualification',
      status: 'Active',
      releaseId: 80,
      trialId: 501,
      bundleHash: 'b',
      runtimeContract: 'c',
      effectiveFromUtc: null,
      effectiveToUtc: null,
      predecessorRevisionId: null,
      qualification: null,
      replicaSummary: null,
      reason: null,
      createdBy: 'e2e',
      createdAtUtc: '2026-12-15T10:00:00Z',
      stageDeadlineUtc: null,
      resolvedAtUtc: null,
      replicas: [],
    },
  ],
  replicas: [],
};

describe('DeployTabComponent (W6 candidates → bindings)', () => {
  let fixture: ComponentFixture<DeployTabComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(
    opts: { readOnly?: boolean; permissions?: string[]; trials?: ResearchStudyTrial[] } = {},
  ): void {
    TestBed.configureTestingModule({
      imports: [DeployTabComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(
          ...(opts.permissions ?? ['studio.read', 'studio.release', 'studio.bind']),
        ),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DeployTabComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('readOnly', opts.readOnly ?? false);
    fixture.componentRef.setInput(
      'trials',
      opts.trials ?? [
        trial(501),
        trial(502, { learnerType: 'Ensemble', learnerId: 'ens:blend', key: 'candidate/ens:blend' }),
      ],
    );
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
  function confirmButton(label: string): HTMLButtonElement {
    const b = [...el.querySelectorAll<HTMLButtonElement>('app-confirm-dialog button')].find((x) =>
      x.textContent?.includes(label),
    );
    if (!b) throw new Error(`no "${label}" button in the confirm dialog`);
    return b;
  }

  // JIT serves `styleUrl` SCSS unresolved: resolve it as empty (the specs check behaviour, not styles).
  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));

  afterEach(() => http.verify());

  it('lists only releasable trials (no ensembles) and the bindings serving this study', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    req('/bindings').flush(ok([SERVING]));
    await render();
    const trials = q('rs-deploy-trials')!;
    expect(trials.textContent).toContain('#501');
    expect(trials.textContent).not.toContain('#502');
    expect(q('rs-candidate-freeze-501')).not.toBeNull();
    expect(q('rs-deploy-serving')!.textContent).toContain('binding:eurusd-trend');
  });

  it('freezes a candidate only through the confirm step and shows the unmet requirements first', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    q('rs-candidate-freeze-501')!.click();
    await render();
    http.expectNone(`${BASE}/candidates`);
    confirmButton('Freeze candidate').click();
    await render();
    const post = req('/candidates', 'POST');
    expect(post.request.body).toEqual({ trialId: 501, symbol: null, bindingId: null });
    post.flush(ok(CANDIDATE));
    await render();
    expect(q('rs-candidate-unmet')!.textContent).toContain('The holdout is unspent');
  });

  it('a refusal that carries the record shows the record and the engine’s sentence', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    q('rs-candidate-freeze-501')!.click();
    await render();
    confirmButton('Freeze candidate').click();
    req('/candidates', 'POST').flush(fail('The trial’s study is quarantined.', '-11', CANDIDATE));
    await render();
    expect(q('rs-candidate-error')!.textContent).toContain('quarantined');
    expect(q('rs-candidate-unmet')).not.toBeNull();
  });

  it('a refusal without a record is an error, never an empty candidate', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    q('rs-candidate-freeze-501')!.click();
    await render();
    confirmButton('Freeze candidate').click();
    req('/candidates', 'POST').flush(
      fail('Releases are disabled by a platform operator.', '-503'),
      { status: 503, statusText: 'Service Unavailable' },
    );
    await render();
    expect(q('rs-candidate-error')!.textContent).toContain('disabled by a platform operator');
    expect(q('rs-candidate-unmet')).toBeNull();
  });

  it('offers no freeze in read-only mode (share recipient / quarantine) nor without studio.release', async () => {
    setup({ readOnly: true });
    req('/bindings').flush(ok([]));
    await render();
    expect(q('rs-candidate-freeze-501')).toBeNull();
    expect(el.textContent).toContain('Read-only here');
    TestBed.resetTestingModule();
    setup({ permissions: ['studio.read'] });
    req('/bindings').flush(ok([]));
    await render();
    expect(q('rs-candidate-freeze-501')).toBeNull();
    expect(el.textContent).toContain('needs the studio.release permission');
  });

  it('says when there is no releasable trial, and shows a bindings refusal as an error', async () => {
    setup({ trials: [] });
    req('/bindings').flush(fail('The bindings could not be listed.', '-11'));
    await render();
    expect(q('rs-deploy-no-trials')).not.toBeNull();
    expect(q('rs-panel-error')!.textContent).toContain('could not be listed');
  });

  it('shows Brier skill as a percentage vs the baseline, like Runs & results', async () => {
    setup();
    req('/bindings').flush(ok([]));
    await render();
    expect(q('rs-deploy-trials')!.textContent).toContain('Brier skill vs baseline (%)');
    expect(q('rs-deploy-skill-501')!.textContent!.trim()).toBe('+3.0 %');
  });

  it('never says "no releasable trial" while the ledger loads or after it failed', async () => {
    setup({ trials: [] });
    fixture.componentRef.setInput('trialsState', { status: 'loading', data: null, message: null });
    req('/bindings').flush(ok([]));
    await render();
    expect(q('rs-deploy-no-trials')).toBeNull();
    expect(q('rs-deploy-trials-state')).not.toBeNull();
    fixture.componentRef.setInput('trialsState', {
      status: 'error',
      data: null,
      message: 'The trial ledger could not be read.',
    });
    await render();
    expect(q('rs-deploy-no-trials')).toBeNull();
    expect(q('rs-deploy-trials-state')!.textContent).toContain('could not be read');
    fixture.componentRef.setInput('trialsState', { status: 'empty', data: null, message: null });
    await render();
    expect(q('rs-deploy-no-trials')).not.toBeNull();
  });

  it('a serving revision links its release to Releases and its trial to the run in Runs & results', async () => {
    setup();
    const rev = SERVING.revisions[0];
    req('/bindings').flush(ok([{ ...SERVING, activePaper: rev }]));
    await render();
    const release = q('rs-deploy-paper-release-61') as HTMLAnchorElement;
    expect(release.textContent).toContain('release #80');
    expect(release.getAttribute('href')).toContain('release=80');
    const trialLink = q('rs-deploy-paper-trial-61') as HTMLAnchorElement;
    expect(trialLink.getAttribute('href')).toContain('run=41');
    expect(trialLink.getAttribute('href')).toContain('trial=501');
  });

  it('read-only names the page gate’s ACTUAL block (archived / shared read-only / quarantined), not a permission', async () => {
    for (const reason of [
      'The study is archived: restore it from History before changing it.',
      'This study is shared with you read-only: only its owner (or a full share) can change it.',
      'The study is quarantined for review: nothing can be changed until a research manager clears it.',
    ]) {
      TestBed.resetTestingModule();
      setup({ readOnly: true });
      fixture.componentRef.setInput('readOnlyReason', reason);
      req('/bindings').flush(ok([]));
      await render();
      expect(q('rs-deploy-readonly')!.textContent).toContain(reason);
      expect(q('rs-candidate-freeze-501')).toBeNull();
      // the permission sentence is not shown while the study state is the block
      expect(el.textContent).not.toContain('needs the studio.release permission');
    }
  });
  // ── Follow-up 2026-12-23: every candidate of the study, its digests and bounds on demand ─────

  const RELEASE = {
    id: 88,
    researchStudyId: 7,
    trialId: 501,
    revisionNumber: 2,
    candidateKey: 'candidate/trees',
    symbol: 'EURUSD',
    timeframe: 'H1',
    status: 'Shadow',
    statusReason: null,
    trainingCutoffUtc: '2024-01-01T00:00:00Z',
    bundleHash: 'f'.repeat(64),
    parity: null,
    protocol: null,
    predecessorReleaseId: null,
    history: [],
    createdBy: 'e2e',
    createdAtUtc: '2026-12-15T10:00:00Z',
    shadowStartedAtUtc: null,
    paperStartedAtUtc: null,
    releasedAtUtc: null,
    endedAtUtc: null,
    version: 1,
    scores: null,
    pineUsage: 'lascodia.ml.predict("release:88")',
    nextStepRequirements: [],
  };

  it('lists the study’s candidates (releases) and reads one record for its digests and bounds', async () => {
    setup();
    fixture.componentRef.setInput('releases', [RELEASE]);
    fixture.componentRef.setInput('releasesState', {
      status: 'ready',
      data: [RELEASE],
      message: null,
    });
    req('/bindings').flush(ok([]));
    await render();
    const table = q('rs-deploy-candidates-table')!;
    expect(table.textContent).toContain('release #88');
    expect(table.textContent).toContain('candidate/trees');
    expect(table.textContent).toContain('15 Dec 2026, 10:00 UTC');
    expect(table.querySelector('a[href*="release=88"]')).not.toBeNull();
    q('rs-deploy-open-candidate-88')!.click();
    await render();
    expect(q('rs-deploy-candidate-state')!.textContent).toContain('Reading the candidate record');
    req('/candidates/88').flush(
      ok({
        ...CANDIDATE,
        digests: {
          featureManifest: 'a'.repeat(64),
          model: 'b'.repeat(64),
          calibrator: 'c'.repeat(64),
        },
        observedBounds: { momentum: { min: -0.5, max: 0.75, mean: 0.01 } },
        observedBoundUnits: { momentum: 'pips' },
      }),
    );
    await render();
    expect(q('rs-candidate-digest-model')!.textContent).toContain('b'.repeat(64));
    expect(q('rs-candidate-bounds')!.textContent).toContain('momentum');
    // Gaps round 2: the unit the engine observed for the bound.
    expect(q('rs-candidate-bound-unit')!.textContent!.trim()).toBe('pips');
  });

  it('a failed candidate read is an error with Retry, never an empty record', async () => {
    setup();
    fixture.componentRef.setInput('releases', [RELEASE]);
    req('/bindings').flush(ok([]));
    await render();
    q('rs-deploy-open-candidate-88')!.click();
    req('/candidates/88').flush(fail('The release is hidden.', '-14'));
    await render();
    expect(q('rs-candidate')).toBeNull();
    expect(el.querySelector('[data-testid="rs-panel-notFound"]')).not.toBeNull();
  });

  it('while the releases are read, or after a failure, the candidates section says so', async () => {
    setup();
    fixture.componentRef.setInput('releasesState', {
      status: 'error',
      data: null,
      message: 'down',
    });
    req('/bindings').flush(ok([]));
    await render();
    expect(q('rs-deploy-candidates-state')!.textContent).toContain('down');
  });
});
