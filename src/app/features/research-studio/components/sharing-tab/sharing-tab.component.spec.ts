import { afterEach, describe, expect, it } from 'vitest';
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

import type { ResearchStudyDetail } from '../../research-studio.types';
import { SharingTabComponent } from './sharing-tab.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const POLICY = {
  policy: {
    allowResearchUse: true,
    allowSharing: true,
    allowRowLevelExport: true,
    allowWeightsExport: false,
    allowInputExport: true,
    allowAssistantProposals: true,
    allowScheduledExperiments: true,
    allowNotebooks: true,
    version: 2,
    consentWithdrawnAtUtc: null,
    updatedBy: null,
    updatedAtUtc: null,
    reason: null,
  },
  datasetRights: [],
  openQuarantines: 0,
};

const SHARE = {
  id: 15,
  studyId: 7,
  scope: 'Study',
  subjectId: null,
  principalType: 'User',
  principalId: 2,
  principalName: 'Bo',
  rights: ['Source'],
  note: null,
  grantedBy: 'ana',
  grantedAtUtc: '2026-12-15T12:00:00Z',
  expiresAtUtc: null,
  revokedAtUtc: null,
  revokedBy: null,
  revokeReason: null,
  version: 1,
};

const PROPOSAL = {
  id: 31,
  studyId: 7,
  baseRevisionId: 902,
  origin: 'Assistant',
  initiatedBy: 'assistant',
  onBehalfOfAdminUserId: 1,
  scheduleId: null,
  generatorName: 'assistant',
  generatorVersion: '1',
  reason: 'Try horizon 48',
  sourceDiff: '',
  analysis: null,
  trialBudget: 4,
  computeBudgetSeconds: 600,
  queueRun: true,
  plannedTrials: 4,
  plannedFits: 12,
  estimatedSeconds: 120,
  status: 'Proposed',
  revisionId: null,
  runId: null,
  actualSeconds: null,
  decidedBy: null,
  decidedAtUtc: null,
  decisionNote: null,
  createdAtUtc: '2026-12-15T10:00:00Z',
  expiresAtUtc: '2099-01-01T00:00:00Z',
  version: 1,
  proposedStudyJson: null,
  proposedFeatureSource: null,
};

const LIMITS = {
  experimentsEnabled: true,
  proposalExpiryHours: 72,
  maxOpenProposalsPerStudy: 5,
  minTrialBudget: 1,
  maxTrialBudget: 16,
  minComputeBudgetSeconds: 60,
  maxComputeBudgetSeconds: 3600,
  minScheduleCadenceHours: 6,
  maxScheduleCadenceHours: 720,
  minScheduleFirings: 1,
  maxScheduleFirings: 30,
  maxScheduleTotalTrialBudget: 200,
  maxScheduleLifetimeDays: 90,
  scheduleGenerators: ['rollForward', 'rerun'],
  workerPollSeconds: 30,
};
const CAPS = {
  schemaVersion: 1,
  learners: [],
  timeframes: [],
  targetTypes: [],
  experimentLimits: LIMITS,
};
const CANDIDATES = {
  canShare: true,
  refusal: null,
  grantableRights: ['Source', 'Predictions', 'LicensedInputs'],
  withheldRights: ['Weights'],
  candidates: [
    {
      principalType: 'User',
      principalId: 2,
      name: 'Bo',
      username: 'bo',
      members: null,
      alreadyShared: false,
      currentRights: [],
    },
  ],
};

function study(
  access: Partial<NonNullable<ResearchStudyDetail['access']>>,
  extra: Partial<ResearchStudyDetail> = {},
): ResearchStudyDetail {
  return {
    id: 7,
    name: 'Compression',
    description: null,
    draftStudyJson: '{}',
    draftFeatureSource: '',
    draftVersion: 3,
    latestRevisionNumber: 1,
    forkedFromStudyId: null,
    forkedFromRevisionId: null,
    isArchived: false,
    createdBy: 'ana',
    createdAtUtc: '2026-12-01T00:00:00Z',
    updatedAtUtc: '2026-12-15T00:00:00Z',
    revisions: [
      {
        id: 902,
        revisionNumber: 1,
        parentRevisionId: null,
        contentHash: 'aaa',
        note: null,
        createdBy: 'ana',
        createdAtUtc: '2026-12-10T00:00:00Z',
      },
    ],
    trialCount: 0,
    visibility: 'Private',
    ownerAdminUserId: 1,
    access: {
      level: 'Full',
      rights: ['Source', 'Predictions', 'Weights', 'LicensedInputs'],
      wholeStudy: true,
      revisionIds: [],
      runIds: [],
      canWrite: true,
      canManage: true,
      ...access,
    },
    quarantineId: null,
    quarantineReason: null,
    ...extra,
  };
}

describe('SharingTabComponent (W8 sharing, visibility and experiments)', () => {
  let fixture: ComponentFixture<SharingTabComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(s: ResearchStudyDetail, readOnly: boolean, ...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [SharingTabComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SharingTabComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('study', s);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const pending = (path: string): TestRequest[] =>
    http.match((r) => r.url === `${BASE}${path}` || r.url.startsWith(`${BASE}${path}?`));
  function answer(
    path: string,
    body: object | null,
    init?: { status: number; statusText: string },
  ): void {
    for (const r of pending(path)) r.flush(body, init);
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
  }
  function type(id: string, value: string): void {
    const input = q(id) as HTMLInputElement | HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }
  async function ownerReady(shares: unknown[] = [SHARE], proposals: unknown[] = []): Promise<void> {
    answer('/data-policy', ok(POLICY));
    answer('/capabilities', ok(CAPS));
    answer('/studies/7/share-candidates', ok(CANDIDATES));
    answer('/studies/7/shares', ok(shares));
    answer('/quarantines', ok([]));
    answer('/studies/7/proposals', ok(proposals));
    answer('/studies/7/schedules', ok([]));
    await render();
  }

  async function clickDialog(label: string): Promise<void> {
    const btn = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(
      (b) => b.textContent?.trim() === label,
    );
    expect(btn, `dialog button ${label}`).toBeTruthy();
    btn!.click();
    await render();
  }

  afterEach(() => http.verify());

  it('Private is a neutral chip (never the error tone); an archived study offers no visibility change', async () => {
    setup(study({}, { isArchived: true }), false, 'studio.read', 'studio.share');
    await ownerReady();
    const chip = q('rs-visibility-badge')!.querySelector('.chip')!;
    expect(chip.textContent).toContain('Private');
    expect(chip.className).toContain('neutral');
    expect(chip.className).not.toContain('bad');
    expect(q('rs-visibility-change')).toBeNull();
    expect(q('rs-visibility-archived')).not.toBeNull();
  });

  it('a revision share links to History, a run share to Runs & results', async () => {
    setup(study({}), false, 'studio.read', 'studio.share');
    await ownerReady([
      { ...SHARE, id: 21, scope: 'Revision', subjectId: 902 },
      { ...SHARE, id: 22, scope: 'Run', subjectId: 41 },
    ]);
    expect(q('rs-share-subject-21')!.textContent).toContain('1');
    expect(q('rs-share-subject-21')!.getAttribute('href')).toContain('tab=history');
    expect(q('rs-share-subject-22')!.getAttribute('href')).toContain('run=41');
  });

  it('proposing asks first: nothing is recorded until the confirmation', async () => {
    setup(
      study({}),
      false,
      'studio.read',
      'studio.share',
      'studio.edit',
      'studio.run',
      'studio.propose',
    );
    await ownerReady([], []);
    (q('rs-propose-open') as HTMLButtonElement).click();
    await render();
    type('rs-propose-reason', 'Try a longer horizon');
    await render();
    (q('rs-propose-submit') as HTMLButtonElement).click();
    await render();
    http.expectNone(`${BASE}/studies/7/proposals`);
    expect(q('rs-propose-confirm')).not.toBeNull();
    await clickDialog('Propose');
    const post = http.expectOne(
      (r) => r.method === 'POST' && r.url === `${BASE}/studies/7/proposals`,
    );
    expect(post.request.body).toMatchObject({ reason: 'Try a longer horizon', trialBudget: 4 });
    post.flush(ok(5, 'Proposal #5 recorded.'));
    await render();
    answer('/studies/7/proposals', ok([]));
    await render();
  });

  it('the owner sees visibility, the shares (loading first) and the form; forbidden rights are disabled with the policy reason', async () => {
    setup(study({}), false, 'studio.read', 'studio.share', 'studio.edit', 'studio.run');
    expect(q('rs-shares')!.querySelector('[data-testid="rs-panel-loading"]')).not.toBeNull();
    await ownerReady();
    expect(q('rs-visibility-badge')!.textContent).toContain('Private');
    expect(q('rs-visibility-change')).not.toBeNull();
    expect(q('rs-share-15')).not.toBeNull();
    expect(q('rs-share-form')).not.toBeNull();
    expect((q('rs-share-right-Weights') as HTMLInputElement).disabled).toBe(true);
    expect((q('rs-share-right-Source') as HTMLInputElement).disabled).toBe(false);
  });

  it('shares with the chosen principal and rights (body as the engine expects)', async () => {
    setup(study({}), false, 'studio.read', 'studio.share');
    await ownerReady([]);
    expect(q('rs-shares')!.querySelector('[data-testid="rs-panel-empty"]')).not.toBeNull();
    (q('rs-share-cand-2')!.querySelector('input') as HTMLInputElement).click();
    await render();
    const source = q('rs-share-right-Source') as HTMLInputElement;
    source.checked = true;
    source.dispatchEvent(new Event('change'));
    await render();
    (q('rs-share-submit') as HTMLButtonElement).click();
    await render();
    // Kit §10: nothing is sent until the share is confirmed.
    expect(pending('/studies/7/shares').filter((r) => r.request.method === 'POST')).toHaveLength(0);
    await clickDialog('Share');
    const post = http.expectOne((r) => r.method === 'POST' && r.url === `${BASE}/studies/7/shares`);
    expect(post.request.body).toEqual({
      scope: 'Study',
      subjectId: null,
      principalType: 'User',
      principalId: 2,
      rights: ['Source'],
      expiresAtUtc: null,
      note: null,
    });
    post.flush(ok(15, 'Shared'));
    await render();
    answer('/studies/7/share-candidates', ok(CANDIDATES));
    answer('/studies/7/shares', ok([SHARE]));
    await render();
    expect(q('rs-share-15')).not.toBeNull();
  });

  it('revokes only through a reason', async () => {
    setup(study({}), false, 'studio.read', 'studio.share');
    await ownerReady();
    (q('rs-share-revoke-15') as HTMLButtonElement).click();
    await render();
    type('rs-reason', 'Project finished');
    await render();
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    const revoke = http.expectOne(`${BASE}/shares/15/revoke`);
    expect(revoke.request.body).toEqual({ reason: 'Project finished' });
    revoke.flush(ok(true, 'Revoked'));
    await render();
    answer('/studies/7/shares', ok([{ ...SHARE, revokedAtUtc: '2026-12-16T00:00:00Z' }]));
    await render();
    expect(q('rs-share-15')).toBeNull();
  });

  it('a read-only recipient sees their coverage and no controls; the share list is never requested', async () => {
    setup(
      study(
        { level: 'Shared', rights: ['Source'], canWrite: false, canManage: false },
        { ownerAdminUserId: 9 },
      ),
      true,
      'studio.read',
      'studio.share',
      'studio.edit',
      'studio.run',
      'studio.propose',
    );
    answer('/data-policy', ok(POLICY));
    answer('/capabilities', ok(CAPS));
    answer('/quarantines', ok([]));
    answer('/studies/7/proposals', ok([PROPOSAL]));
    answer('/studies/7/schedules', ok([]));
    await render();
    expect(pending('/studies/7/shares')).toHaveLength(0);
    expect(q('rs-role')!.textContent!.toLowerCase()).toContain('read-only');
    // review fix: an old answer without ownerDisplayName falls back to the id
    expect(q('rs-owner-name')!.textContent).toBe('user #9');
    expect(q('rs-share-form')).toBeNull();
    expect(q('rs-visibility-change')).toBeNull();
    expect(q('rs-propose-open')).toBeNull();
    const accept = q('rs-proposal-accept-31') as HTMLButtonElement | null;
    expect(accept === null || accept.disabled).toBe(true);
  });

  it('forbidden and not-found reads are their own states, never empty', async () => {
    setup(study({}), false, 'studio.read', 'studio.share');
    answer('/data-policy', ok(POLICY));
    answer('/capabilities', ok(CAPS));
    answer('/studies/7/share-candidates', ok(CANDIDATES));
    answer(
      '/studies/7/shares',
      { data: null, status: false, message: 'Forbidden', responseCode: '-403' },
      { status: 403, statusText: 'Forbidden' },
    );
    answer('/quarantines', ok([]));
    answer('/studies/7/proposals', {
      data: null,
      status: false,
      message: 'Study not found',
      responseCode: '-14',
    });
    answer('/studies/7/schedules', ok([]));
    await render();
    expect(q('rs-shares')!.querySelector('[data-testid="rs-panel-forbidden"]')).not.toBeNull();
    expect(
      q('rs-proposals')!.querySelector('[data-testid="rs-panel-notFound"]')!.textContent,
    ).toContain('Study not found');
    expect(q('rs-shares')!.querySelector('[data-testid="rs-panel-empty"]')).toBeNull();
  });

  async function acceptWith(acceptance: unknown): Promise<{ opened: { runId: number } | null }> {
    const out = { opened: null as { runId: number } | null };
    fixture.componentInstance.openRun.subscribe((e) => (out.opened = e));
    (q('rs-proposal-accept-31') as HTMLButtonElement).click();
    await render();
    const confirm = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ).find((b) => /^Accept/.test(b.textContent!.trim()))!;
    expect(confirm.textContent).toContain('Accept and run');
    confirm.click();
    const acc = http.expectOne(`${BASE}/proposals/31/accept`);
    expect(acc.request.body).toEqual({ expectedVersion: 1, note: null, queueRun: true });
    acc.flush(ok(acceptance, 'Accepted'));
    await render();
    answer('/studies/7/proposals', ok([{ ...PROPOSAL, status: 'Accepted' }]));
    await render();
    return out;
  }

  it('accepts a proposal card with its edit token; RunQueued opens the run from the acceptance (no re-read needed)', async () => {
    setup(study({}), false, 'studio.read', 'studio.share', 'studio.edit', 'studio.run');
    await ownerReady([], [PROPOSAL]);
    const r = await acceptWith({
      proposalId: 31,
      outcome: 'RunQueued',
      revisionId: 903,
      revisionNumber: 2,
      revisionExisted: false,
      runId: 77,
      runRefusal: null,
      runRefusalCode: null,
      proposalVersion: 2,
    });
    expect(r.opened).toEqual({ runId: 77 });
    expect(q('rs-proposal-message')!.textContent).toContain('revision 2 frozen and run #77 queued');
  });

  it('RunNotQueued says the revision was frozen and why the run was refused, and opens nothing', async () => {
    setup(study({}), false, 'studio.read', 'studio.share', 'studio.edit', 'studio.run');
    await ownerReady([], [PROPOSAL]);
    const r = await acceptWith({
      proposalId: 31,
      outcome: 'RunNotQueued',
      revisionId: 903,
      revisionNumber: 2,
      revisionExisted: true,
      runId: null,
      runRefusal: 'Studio admissions are paused',
      runRefusalCode: '-429',
      proposalVersion: 2,
    });
    expect(r.opened).toBeNull();
    const m = q('rs-proposal-message')!;
    expect(m.className).toContain('err');
    expect(m.textContent).toContain('the run was not queued — Studio admissions are paused (-429)');
    expect(m.textContent).toContain('reused');
  });

  it('the proposal form shows and enforces the engine’s experiment limits', async () => {
    setup(
      study({}),
      false,
      'studio.read',
      'studio.share',
      'studio.edit',
      'studio.run',
      'studio.propose',
    );
    await ownerReady([], []);
    (q('rs-propose-open') as HTMLButtonElement).click();
    await render();
    expect(q('rs-propose-limits')!.textContent).toContain('Trials 1–16');
    type('rs-propose-reason', 'Try a longer horizon');
    const trials = el.querySelector<HTMLInputElement>('input[name="ptb"]')!;
    trials.value = '40';
    trials.dispatchEvent(new Event('input'));
    await render();
    (q('rs-propose-submit') as HTMLButtonElement).click();
    await render();
    expect(el.textContent).toContain('The trial budget must be 1–16.');
    http.expectNone(`${BASE}/studies/7/proposals`);
  });

  it('an owner of an archived or quarantined study is told the study’s state; no share form, no visibility change', async () => {
    const archived = 'The study is archived: restore it from History before changing it.';
    setup(study({}, { isArchived: true }), true, 'studio.read', 'studio.share', 'studio.edit');
    fixture.componentRef.setInput('readOnlyReason', archived);
    await ownerReady();
    expect(q('rs-visibility-change')).toBeNull();
    expect(q('rs-visibility-readonly')!.textContent).toContain(archived);
    expect(q('rs-share-blocked')!.textContent).toContain(archived);
    expect(el.querySelector('app-rs-share-form')).toBeNull();
    expect(q('rs-propose-open')).toBeNull();
  });
});
