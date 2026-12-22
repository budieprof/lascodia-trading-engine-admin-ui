import { describe, expect, it } from 'vitest';

import type { ResearchStudyDetail } from '../research-studio.types';
import type {
  ResearchQuarantine as RQ,
  EffectiveDataUsePolicy,
  ExperimentLimits,
  ResearchDatasetRight,
  ResearchProposal,
  ResearchSchedule,
  ResearchStudyShare,
} from '../types/governance.types';
import {
  EXPORT_FLAGS,
  flagsOn,
  govUtc,
  policyChangeSummary,
  policyVersionText,
  quarantineStateChip,
  quarantineSubjectLink,
  ruleRemoval,
  acceptanceReading,
  candidateRightRefusal,
  limitsText,
  proposalLimitProblems,
  quarantineBadge,
  scheduleLimitProblems,
  pageWindow,
  pageWindowText,
  studiesRequest,
  acceptOffer,
  datasetRuleConsequence,
  datasetRuleProblems,
  documentHasHoldout,
  effectiveRule,
  exportEligibility,
  exportOutcome,
  parseProposalDiff,
  personIdFromUserKey,
  policyChange,
  policyRequest,
  proposalBudget,
  proposalPhase,
  proposalProblems,
  quarantineCauseText,
  rightRefusal,
  scheduleActions,
  scheduleProblems,
  scheduleUsage,
  shareFormProblems,
  shareRefusal,
  shareState,
  studyRole,
  visibilityChangeText,
} from './governance';

const NOW = Date.parse('2026-12-16T12:00:00Z');

function study(over: Partial<ResearchStudyDetail> = {}): ResearchStudyDetail {
  return {
    id: 7,
    name: 's',
    description: null,
    draftStudyJson: '{}',
    draftFeatureSource: '',
    draftVersion: 1,
    latestRevisionNumber: 1,
    forkedFromStudyId: null,
    forkedFromRevisionId: null,
    isArchived: false,
    createdBy: 'a',
    createdAtUtc: '2026-01-01T00:00:00Z',
    updatedAtUtc: '2026-01-01T00:00:00Z',
    revisions: [],
    trialCount: 0,
    visibility: 'Private',
    ownerAdminUserId: 5,
    access: {
      level: 'Full',
      rights: [],
      wholeStudy: true,
      revisionIds: [],
      runIds: [],
      canWrite: true,
      canManage: true,
    },
    ...over,
  };
}

const POLICY: EffectiveDataUsePolicy = {
  allowResearchUse: true,
  allowSharing: true,
  allowRowLevelExport: true,
  allowWeightsExport: true,
  allowInputExport: true,
  allowAssistantProposals: true,
  allowScheduledExperiments: true,
  allowNotebooks: true,
  version: 3,
  consentWithdrawnAtUtc: null,
  updatedBy: null,
  updatedAtUtc: null,
  reason: null,
};

function proposal(over: Partial<ResearchProposal> = {}): ResearchProposal {
  return {
    id: 1,
    studyId: 7,
    baseRevisionId: 2,
    origin: 'Assistant',
    initiatedBy: 'assistant',
    onBehalfOfAdminUserId: 5,
    scheduleId: null,
    generatorName: 'assistant',
    generatorVersion: '1',
    reason: 'try horizon 48',
    sourceDiff: '',
    analysis: null,
    trialBudget: 4,
    computeBudgetSeconds: 600,
    queueRun: true,
    plannedTrials: 2,
    plannedFits: 16,
    estimatedSeconds: 300,
    status: 'Proposed',
    revisionId: null,
    runId: null,
    actualSeconds: null,
    decidedBy: null,
    decidedAtUtc: null,
    decisionNote: null,
    createdAtUtc: '2026-12-16T00:00:00Z',
    expiresAtUtc: '2026-12-17T00:00:00Z',
    version: 1,
    proposedStudyJson: null,
    proposedFeatureSource: null,
    ...over,
  };
}

function schedule(over: Partial<ResearchSchedule> = {}): ResearchSchedule {
  return {
    id: 9,
    studyId: 7,
    baseRevisionId: 2,
    generator: 'rerun',
    generatorVersion: '1',
    reason: 'r',
    cadenceHours: 24,
    trialBudgetPerFiring: 2,
    totalTrialBudget: 10,
    trialsUsed: 4,
    computeBudgetSeconds: 1000,
    computeSecondsUsed: 1500,
    maxFirings: 5,
    firings: 2,
    nextDueAtUtc: '2026-12-17T00:00:00Z',
    expiresAtUtc: '2027-01-01T00:00:00Z',
    status: 'Active',
    statusReason: null,
    ownerAdminUserId: 5,
    createdBy: 'a',
    createdAtUtc: '2026-12-01T00:00:00Z',
    lastFiredAtUtc: null,
    version: 2,
    ...over,
  };
}

describe('governance: who am I', () => {
  it('reads the person id from the per-person storage key', () => {
    expect(personIdFromUserKey('u42')).toBe(42);
    expect(personIdFromUserKey('acct3')).toBeNull();
    expect(personIdFromUserKey(null)).toBeNull();
  });

  it('derives the role from access and owner', () => {
    expect(studyRole(study(), 5)).toBe('owner');
    // Full on a private study is only ever its owner, even without a person id.
    expect(studyRole(study(), null)).toBe('owner');
    expect(
      studyRole(study({ access: { ...study().access!, level: 'Manage', canWrite: false } }), 9),
    ).toBe('manager');
    expect(
      studyRole(
        study({
          access: { ...study().access!, level: 'Shared', canWrite: false, canManage: false },
        }),
        9,
      ),
    ).toBe('recipient');
    expect(studyRole(study({ visibility: 'Organisation' }), 9)).toBe('editor');
    expect(studyRole(null, 1)).toBe('reader');
  });

  it('explains a visibility change, counting the shares it revokes', () => {
    expect(visibilityChangeText('Organisation', 2)).toContain('2 live shares will be revoked');
    expect(visibilityChangeText('Private', 0)).toContain('lose access');
  });
});

describe('governance: shares', () => {
  const s: ResearchStudyShare = {
    id: 1,
    studyId: 7,
    scope: 'Study',
    subjectId: null,
    principalType: 'User',
    principalId: 3,
    principalName: 'Ada',
    rights: [],
    note: null,
    grantedBy: 'a',
    grantedAtUtc: '2026-12-01T00:00:00Z',
    expiresAtUtc: null,
    revokedAtUtc: null,
    revokedBy: null,
    revokeReason: null,
    version: 1,
  };

  it('tells live, revoked and expired shares apart', () => {
    expect(shareState(s, NOW)).toBe('live');
    expect(shareState({ ...s, revokedAtUtc: '2026-12-02T00:00:00Z' }, NOW)).toBe('revoked');
    expect(shareState({ ...s, expiresAtUtc: '2026-12-10T00:00:00Z' }, NOW)).toBe('expired');
  });

  it('disables rights the data-use policy forbids, with its reason', () => {
    expect(rightRefusal(POLICY, 'Predictions')).toBeNull();
    expect(rightRefusal({ ...POLICY, allowRowLevelExport: false }, 'Predictions')).toContain(
      'row-level',
    );
    expect(rightRefusal({ ...POLICY, allowWeightsExport: false }, 'Weights')).toContain('weights');
    expect(rightRefusal({ ...POLICY, allowInputExport: false }, 'LicensedInputs')).toContain(
      'input rows',
    );
    expect(rightRefusal({ ...POLICY, allowResearchUse: false }, 'Source')).toContain('consent');
    expect(rightRefusal(null, 'Weights')).toBeNull();
  });

  it('offers sharing only to the owner of a private, unquarantined study under a policy that allows it', () => {
    expect(shareRefusal(study(), 'owner', POLICY)).toBeNull();
    expect(shareRefusal(study(), 'manager', POLICY)).toContain('owner');
    expect(shareRefusal(study({ visibility: 'Organisation' }), 'owner', POLICY)).toContain(
      'make it private',
    );
    expect(shareRefusal(study({ quarantineId: 3 }), 'owner', POLICY)).toContain('quarantined');
    expect(shareRefusal(study(), 'owner', { ...POLICY, allowSharing: false })).toContain(
      'does not allow',
    );
  });

  it('checks the share form', () => {
    const ok = { principalId: 3, scope: 'Study', subjectId: null, expiresAtUtc: null, note: '' };
    expect(shareFormProblems(ok, NOW)).toEqual([]);
    expect(shareFormProblems({ ...ok, principalId: null }, NOW)).toHaveLength(1);
    expect(shareFormProblems({ ...ok, scope: 'Run' }, NOW)[0]).toContain('run');
    expect(shareFormProblems({ ...ok, expiresAtUtc: '2026-12-01T00:00:00Z' }, NOW)[0]).toContain(
      'future',
    );
    expect(shareFormProblems({ ...ok, expiresAtUtc: '2028-12-01T00:00:00Z' }, NOW)[0]).toContain(
      'year',
    );
  });
});

describe('governance: data-use policy and dataset rules', () => {
  it('detects narrowing and consent withdrawal', () => {
    const req = policyRequest(POLICY);
    expect(req.expectedVersion).toBe(3);
    const c = policyChange(POLICY, { ...req, allowResearchUse: false, allowSharing: false });
    expect(c.withdrawsConsent).toBe(true);
    expect(c.narrowed).toEqual(['allowResearchUse', 'allowSharing']);
    expect(
      policyChange({ ...POLICY, allowNotebooks: false }, { ...req, allowNotebooks: false }).widened,
    ).toEqual([]);
    expect(
      policyChange({ ...POLICY, allowNotebooks: false }, { ...req, allowNotebooks: true }).widened,
    ).toEqual(['allowNotebooks']);
  });

  const rule = (
    symbol: string,
    timeframe: string,
    over: Partial<ResearchDatasetRight> = {},
  ): ResearchDatasetRight => ({
    id: 1,
    symbol,
    timeframe,
    allowResearch: true,
    licensed: false,
    allowRowLevelExport: true,
    licenseRef: null,
    note: null,
    updatedBy: 'a',
    updatedAtUtc: '2026-01-01T00:00:00Z',
    version: 1,
    ...over,
  });

  it('applies the most specific rule', () => {
    const rules = [
      rule('*', '*'),
      rule('EURUSD', '*', { id: 2 }),
      rule('EURUSD', 'H1', { id: 3 }),
      rule('*', 'H4', { id: 4 }),
    ];
    expect(effectiveRule(rules, 'eurusd', 'H1')?.id).toBe(3);
    expect(effectiveRule(rules, 'EURUSD', 'D1')?.id).toBe(2);
    expect(effectiveRule(rules, 'GBPUSD', 'H4')?.id).toBe(4);
    expect(effectiveRule(rules, 'GBPUSD', 'D1')?.id).toBe(1);
    expect(effectiveRule([], 'GBPUSD', 'D1')).toBeNull();
  });

  it('validates a rule and names the quarantine an opt-out causes', () => {
    const r = {
      symbol: 'EURUSD',
      timeframe: 'H1',
      allowResearch: false,
      licensed: false,
      allowRowLevelExport: true,
      expectedVersion: 0,
    };
    expect(datasetRuleProblems(r)).toEqual([]);
    expect(datasetRuleProblems({ ...r, symbol: 'EUR USD' })).toHaveLength(1);
    expect(datasetRuleProblems({ ...r, timeframe: 'W1' })).toHaveLength(1);
    expect(datasetRuleConsequence(null, r)).toContain('quarantines every study');
    expect(datasetRuleConsequence(rule('EURUSD', 'H1', { allowResearch: false }), r)).toBeNull();
    expect(datasetRuleConsequence(null, { ...r, allowResearch: true, licensed: true })).toContain(
      'never leave',
    );
  });

  it('words quarantine causes', () => {
    expect(quarantineCauseText('ConsentWithdrawn')).toContain('consent');
    expect(quarantineCauseText('Unknown')).toBe('Unknown');
  });
});

describe('governance: proposals', () => {
  it('parses the engine source diff', () => {
    const diff =
      '--- study.json (base)\n+++ study.json (proposed)\n@@ -12 -  "horizonBars": 24\n@@ +12 +  "horizonBars": 48\n' +
      '--- features.pine (unchanged)\n';
    const s = parseProposalDiff(diff);
    expect(s).toHaveLength(2);
    expect(s[0].label).toBe('study.json');
    expect(s[0].lines).toEqual([
      { op: 'delete', text: '  "horizonBars": 24', oldLine: 12, newLine: null },
      { op: 'insert', text: '  "horizonBars": 48', oldLine: null, newLine: 12 },
    ]);
    expect(s[1].unchanged).toBe(true);
    const big = parseProposalDiff(
      '--- study.json before sha256:aa\n+++ study.json after sha256:bb\n(too large for a line diff)\n',
    );
    expect(big[0].tooLarge).toBe(true);
    expect(big[0].label).toBe('study.json');
  });

  it('knows open, expired and decided proposals and their budgets', () => {
    expect(proposalPhase(proposal(), NOW)).toBe('open');
    expect(proposalPhase(proposal({ expiresAtUtc: '2026-12-16T11:00:00Z' }), NOW)).toBe('expired');
    expect(proposalPhase(proposal({ status: 'Accepted' }), NOW)).toBe('decided');
    const b = proposalBudget(proposal({ estimatedSeconds: 900 }));
    expect(b.trialsShare).toBe(0.5);
    expect(b.overCompute).toBe(true);
  });

  it('accepts with studio.edit, queues the run only with studio.run', () => {
    expect(
      acceptOffer(proposal(), { canEdit: true, canRun: true, writable: true, nowMs: NOW }),
    ).toMatchObject({ can: true, queueRun: true });
    const noRun = acceptOffer(proposal(), {
      canEdit: true,
      canRun: false,
      writable: true,
      nowMs: NOW,
    });
    expect(noRun).toMatchObject({ can: true, queueRun: false });
    expect(noRun.note).toContain('freezes the revision only');
    expect(
      acceptOffer(proposal(), { canEdit: false, canRun: true, writable: true, nowMs: NOW }).can,
    ).toBe(false);
    expect(
      acceptOffer(proposal(), { canEdit: true, canRun: true, writable: false, nowMs: NOW }).can,
    ).toBe(false);
    expect(
      acceptOffer(proposal({ status: 'Rejected' }), {
        canEdit: true,
        canRun: true,
        writable: true,
        nowMs: NOW,
      }).note,
    ).toContain('Rejected');
  });

  it('checks a person’s proposal', () => {
    expect(
      proposalProblems({
        reason: 'x',
        generatorName: 'person',
        generatorVersion: '1',
        trialBudget: 2,
        computeBudgetSeconds: 60,
      }),
    ).toEqual([]);
    expect(
      proposalProblems({
        reason: '',
        generatorName: '',
        generatorVersion: '',
        trialBudget: 0,
        computeBudgetSeconds: 10,
      }),
    ).toHaveLength(5);
  });
});

describe('governance: schedules', () => {
  it('offers the actions the engine accepts', () => {
    expect(scheduleActions(schedule(), { isOwner: true, isManager: false, canRun: true })).toEqual([
      'pause',
      'cancel',
    ]);
    expect(
      scheduleActions(schedule({ status: 'Paused' }), {
        isOwner: true,
        isManager: false,
        canRun: true,
      }),
    ).toEqual(['resume', 'cancel']);
    // A manager never resumes.
    expect(
      scheduleActions(schedule({ status: 'Paused' }), {
        isOwner: false,
        isManager: true,
        canRun: true,
      }),
    ).toEqual(['cancel']);
    expect(scheduleActions(schedule(), { isOwner: false, isManager: false, canRun: true })).toEqual(
      [],
    );
    expect(
      scheduleActions(schedule({ status: 'Cancelled' }), {
        isOwner: true,
        isManager: true,
        canRun: true,
      }),
    ).toEqual([]);
    expect(scheduleActions(schedule(), { isOwner: true, isManager: false, canRun: false })).toEqual(
      [],
    );
  });

  it('caps usage fractions', () => {
    expect(scheduleUsage(schedule())).toEqual({ trials: 0.4, compute: 1, firings: 0.4 });
  });

  it('refuses roll-forward on a holdout revision and checks budgets', () => {
    const f = {
      baseRevisionId: 2,
      generator: 'rollForward' as const,
      reason: 'weekly',
      cadenceHours: 168,
      trialBudgetPerFiring: 2,
      totalTrialBudget: 8,
      computeBudgetSeconds: 600,
      maxFirings: 4,
      expiresAtUtc: '2027-03-01T00:00:00Z',
    };
    expect(scheduleProblems(f, { holdoutRevision: false, nowMs: NOW })).toEqual([]);
    expect(scheduleProblems(f, { holdoutRevision: true, nowMs: NOW })[0]).toContain('holdout');
    expect(
      scheduleProblems({ ...f, generator: 'rerun' }, { holdoutRevision: true, nowMs: NOW }),
    ).toEqual([]);
    expect(
      scheduleProblems({ ...f, totalTrialBudget: 1 }, { holdoutRevision: false, nowMs: NOW }),
    ).toHaveLength(1);
    expect(
      scheduleProblems(
        { ...f, expiresAtUtc: '2028-03-01T00:00:00Z' },
        { holdoutRevision: false, nowMs: NOW },
      ),
    ).toHaveLength(1);
  });

  it('spots a reserved holdout in a document', () => {
    expect(
      documentHasHoldout('{ "validation": { "holdoutFromUtc": "2024-01-01T00:00:00Z" } }'),
    ).toBe(true);
    expect(documentHasHoldout('{ "validation": { "holdoutFromUtc": null } }')).toBe(false);
  });
});

describe('governance: export and report', () => {
  it('exports only completed runs and reports any finished run', () => {
    expect(exportEligibility({ status: 'Completed' })).toMatchObject({
      exportable: true,
      reportable: true,
    });
    expect(exportEligibility({ status: 'Failed' })).toMatchObject({
      exportable: false,
      reportable: true,
    });
    expect(exportEligibility({ status: 'Running' })).toMatchObject({
      exportable: false,
      reportable: false,
    });
  });

  it('accounts for every requested part', () => {
    const o = exportOutcome(['Source', 'Weights', 'Inputs'], {
      includedParts: ['Source'],
      withheld: [{ part: 'weights', reason: 'policy forbids' }],
    });
    expect(o.included).toEqual(['Source']);
    expect(o.withheld[0].reason).toBe('policy forbids');
    expect(o.unaccounted).toEqual(['Inputs']);
  });
});

describe('governance paging (research manager: every study)', () => {
  it('builds a nested-filter request with an explicit newest-first sort', () => {
    expect(
      studiesRequest({ page: 2, pageSize: 50, search: '  momentum ', includeArchived: true }),
    ).toEqual({
      currentPage: 2,
      itemCountPerPage: 50,
      filter: { includeArchived: true, search: 'momentum' },
      sortBy: 'UpdatedAtUtc',
      sortDirection: 'desc',
    });
    expect(
      studiesRequest({ page: 0, pageSize: 25, search: ' ', includeArchived: false }).filter,
    ).toEqual({
      includeArchived: false,
    });
    expect(
      studiesRequest({ page: 0, pageSize: 25, search: '', includeArchived: false }).currentPage,
    ).toBe(1);
  });

  it('places a page in the whole list', () => {
    const w = pageWindow(230, 2, 100, 100);
    expect(w).toEqual({
      page: 2,
      pages: 3,
      from: 101,
      to: 200,
      total: 230,
      hasPrev: true,
      hasNext: true,
    });
    expect(pageWindowText(w)).toBe('Studies 101–200 of 230 · page 2 of 3');
    const last = pageWindow(230, 3, 100, 30);
    expect([last.from, last.to, last.hasNext]).toEqual([201, 230, false]);
    expect(pageWindow(0, 1, 25, 0)).toMatchObject({
      pages: 1,
      from: 0,
      to: 0,
      hasPrev: false,
      hasNext: false,
    });
    expect(pageWindowText(pageWindow(0, 1, 25, 0))).toBe('No studies');
    expect(pageWindow(10, 9, 25, 10).page).toBe(1);
  });
});

describe('W11c engine answers', () => {
  const POLICY: EffectiveDataUsePolicy = {
    allowResearchUse: true,
    allowSharing: true,
    allowRowLevelExport: true,
    allowWeightsExport: false,
    allowInputExport: true,
    allowAssistantProposals: true,
    allowScheduledExperiments: true,
    allowNotebooks: true,
    version: 1,
    consentWithdrawnAtUtc: null,
    updatedBy: null,
    updatedAtUtc: null,
    reason: null,
  };
  const L: ExperimentLimits = {
    experimentsEnabled: true,
    proposalExpiryHours: 72,
    maxOpenProposalsPerStudy: 3,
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
    scheduleGenerators: ['rerun'],
    workerPollSeconds: 30,
  };

  it('quarantine badges follow quarantineStatus, never guessed', () => {
    expect(quarantineBadge({ quarantineStatus: 'Clear', openQuarantineCount: 0 })).toBeNull();
    expect(quarantineBadge({})).toBeNull();
    const q = quarantineBadge({
      quarantineStatus: 'Quarantined',
      openQuarantineCount: 3,
      quarantineId: 4,
      quarantineReason: 'feed outage',
    })!;
    expect(q.tone).toBe('bad');
    expect(q.title).toContain('#4');
    expect(q.title).toContain('feed outage');
    expect(q.title).toContain('3 open quarantine rows');
    const p = quarantineBadge({
      quarantineStatus: 'PartiallyQuarantined',
      openQuarantineCount: 1,
    })!;
    expect(p).toMatchObject({ tone: 'warn', text: 'Partly quarantined (1)' });
    expect(p.title).toContain('1 open quarantine row.');
  });

  it('a right is grantable only when the engine says so; the policy words explain a withheld one', () => {
    const c = {
      grantableRights: ['Source', 'Predictions'],
      withheldRights: ['Weights', 'LicensedInputs'],
    };
    expect(candidateRightRefusal(POLICY, c, 'Source')).toBeNull();
    expect(candidateRightRefusal(POLICY, c, 'Weights')).toContain(
      'forbids exporting model weights',
    );
    expect(candidateRightRefusal(POLICY, c, 'LicensedInputs')).toContain('dataset rule');
    expect(candidateRightRefusal(POLICY, null, 'Weights')).toContain('weights');
    expect(
      candidateRightRefusal(null, { grantableRights: [], withheldRights: [] }, 'Source'),
    ).toContain('does not offer');
  });

  it('reads each acceptance outcome', () => {
    const base = {
      proposalId: 31,
      revisionId: 903,
      revisionNumber: 2,
      revisionExisted: false,
      proposalVersion: 2,
      runRefusal: null,
      runRefusalCode: null,
    };
    expect(acceptanceReading({ ...base, outcome: 'RunQueued', runId: 77 })).toEqual({
      tone: 'ok',
      text: 'Proposal #31 accepted: revision 2 frozen and run #77 queued.',
      runId: 77,
    });
    const nq = acceptanceReading({
      ...base,
      outcome: 'RunNotQueued',
      runId: null,
      runRefusal: 'paused',
      runRefusalCode: '-429',
    });
    expect(nq.tone).toBe('warn');
    expect(nq.text).toContain('the run was not queued — paused (-429)');
    expect(nq.runId).toBeNull();
    expect(
      acceptanceReading({ ...base, outcome: 'RevisionFrozen', runId: null, revisionExisted: true })
        .text,
    ).toContain('identical to an existing revision, reused');
  });

  it('enforces the engine’s proposal and schedule limits', () => {
    expect(proposalLimitProblems({ trialBudget: 4, computeBudgetSeconds: 600 }, null)).toEqual([]);
    expect(proposalLimitProblems({ trialBudget: 40, computeBudgetSeconds: 30 }, L, 3)).toEqual([
      'The trial budget must be 1–16.',
      'The compute budget must be 60–3600 s.',
      'This study already has 3 open proposals (at most 3).',
    ]);
    expect(
      proposalLimitProblems(
        { trialBudget: 4, computeBudgetSeconds: 600 },
        { ...L, experimentsEnabled: false },
      ),
    ).toContain('Automated experiments are switched off on this engine.');
    const now = Date.parse('2026-12-16T00:00:00Z');
    expect(
      scheduleLimitProblems(
        {
          generator: 'rollForward',
          cadenceHours: 1,
          maxFirings: 50,
          totalTrialBudget: 500,
          trialBudgetPerFiring: 20,
          computeBudgetSeconds: 10,
          expiresAtUtc: '2027-12-01T00:00:00Z',
        },
        L,
        now,
      ),
    ).toEqual([
      'The generator must be one of: rerun.',
      'The cadence must be 6–720 hours.',
      'Firings must be 1–30.',
      'The total trial budget is at most 200.',
      'Trials per firing must be 1–16.',
      'The compute budget must be 60–3600 s.',
      'A schedule lives at most 90 days.',
    ]);
    expect(
      scheduleLimitProblems(
        {
          generator: 'rerun',
          cadenceHours: 24,
          maxFirings: 10,
          totalTrialBudget: 40,
          trialBudgetPerFiring: 4,
          computeBudgetSeconds: 600,
          expiresAtUtc: '2027-01-10T00:00:00Z',
        },
        L,
        now,
      ),
    ).toEqual([]);
    expect(limitsText(L)).toContain('Trials 1–16');
  });
});

// ── Governance page helpers (research kit redesign, 2026-12-22) ───────────────

const BASE_POLICY: EffectiveDataUsePolicy = {
  allowResearchUse: true,
  allowSharing: true,
  allowRowLevelExport: true,
  allowWeightsExport: true,
  allowInputExport: true,
  allowAssistantProposals: true,
  allowScheduledExperiments: true,
  allowNotebooks: true,
  version: 2,
  consentWithdrawnAtUtc: null,
  updatedBy: null,
  updatedAtUtc: null,
  reason: null,
};

function rule(
  id: number,
  symbol: string,
  timeframe: string,
  allowResearch: boolean,
): ResearchDatasetRight {
  return {
    id,
    symbol,
    timeframe,
    allowResearch,
    licensed: false,
    allowRowLevelExport: true,
    licenseRef: null,
    note: null,
    updatedBy: 'ana',
    updatedAtUtc: '2026-12-15T10:00:00Z',
    version: 1,
  };
}

function quarantine(extra: Partial<RQ>): RQ {
  return {
    id: 1,
    subjectType: 'Study',
    subjectId: 7,
    studyId: 7,
    cause: 'Manual',
    source: 'ana',
    reason: 'r',
    state: 'Open',
    openedBy: 'ana',
    openedAtUtc: '2026-12-15T09:00:00Z',
    reviewedBy: null,
    reviewedAtUtc: null,
    reviewNote: null,
    version: 1,
    ...extra,
  };
}

describe('governance page helpers', () => {
  it('govUtc reads a zone-less engine instant as UTC and labels it', () => {
    expect(govUtc('2026-12-15T10:00:00')).toBe('15 Dec 2026, 10:00 UTC');
    expect(govUtc('2026-12-15T10:00:00Z', false)).toBe('15 Dec 2026');
    expect(govUtc(null)).toBe('—');
  });

  it('the version line leaves missing parts out (no "· ·")', () => {
    expect(policyVersionText(BASE_POLICY)).toBe('Version 2');
    expect(
      policyVersionText({ ...BASE_POLICY, updatedBy: 'ana', updatedAtUtc: '2026-12-15T10:00:00Z' }),
    ).toBe('Version 2 · by ana · 15 Dec 2026, 10:00 UTC');
    expect(policyVersionText({ ...BASE_POLICY, version: 0 })).toContain('Never set');
  });

  it('counts the switches that are on and names those that are off', () => {
    expect(flagsOn({ ...BASE_POLICY, allowInputExport: false }, EXPORT_FLAGS)).toEqual({
      on: 2,
      total: 3,
      off: ['Input export'],
    });
  });

  it('summarises a policy change', () => {
    expect(
      policyChangeSummary({
        narrowed: ['allowNotebooks'],
        widened: ['allowSharing'],
        withdrawsConsent: false,
      }),
    ).toBe('2 changes — narrows Notebooks · widens Sharing');
    expect(policyChangeSummary({ narrowed: [], widened: [], withdrawsConsent: false })).toBe(
      'No changes',
    );
  });

  it('quarantine states: Open attention, Confirmed problem, Cleared good', () => {
    expect(quarantineStateChip('Open').tone).toBe('warn');
    expect(quarantineStateChip('Confirmed').tone).toBe('bad');
    expect(quarantineStateChip('Cleared').tone).toBe('ok');
  });

  it('links a subject only where its page exists and the row names its study', () => {
    expect(quarantineSubjectLink(quarantine({}))).toEqual({
      commands: ['/research-studio', 7],
      queryParams: null,
    });
    expect(quarantineSubjectLink(quarantine({ subjectType: 'Run', subjectId: 31 }))).toEqual({
      commands: ['/research-studio', 7],
      queryParams: { tab: 'results', run: 31 },
    });
    expect(
      quarantineSubjectLink(quarantine({ subjectType: 'Release', subjectId: 4 }))!.queryParams,
    ).toEqual({
      tab: 'releases',
      release: 4,
    });
    expect(
      quarantineSubjectLink(quarantine({ subjectType: 'DatasetSnapshot', subjectId: 12 })),
    ).toBeNull();
    expect(quarantineSubjectLink(quarantine({ subjectType: 'Run', studyId: null }))).toBeNull();
  });

  it('removing a rule: the next broader rule applies, and narrowing is flagged', () => {
    const broad = rule(1, '*', 'H1', false);
    const exact = rule(2, 'EURUSD', 'H1', true);
    const r = ruleRemoval([broad, exact], exact);
    expect(r.after?.id).toBe(1);
    expect(r.narrows).toBe(true);
    const lone = ruleRemoval([rule(3, 'GBPUSD', '*', false)], rule(3, 'GBPUSD', '*', false));
    expect(lone.after).toBeNull();
    expect(lone.narrows).toBe(false);
    expect(lone.text).toContain('defaults apply');
  });
});
