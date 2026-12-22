/**
 * RI-11 (method learning) and RI-12 (decision boundary) fixtures — exact engine shapes (`types/ri-method.types.ts`, feat/ri
 * 548e89e6d). Shared by the unit / component specs and the E2E engine mock.
 */
import type {
  BoundaryCheck,
  ComparisonProtocol,
  DirectorPolicy,
  ForecastKindView,
  PolicyAssignment,
  PolicyComparison,
  PolicyEvaluation,
  PolicyShadowCycle,
  ResearchMethodDecision,
  ResearchMethodDecisionDetail,
  ScorecardDocument,
  ScorecardGroup,
  ScorecardSummary,
} from '../types/ri-method.types';

const T0 = '2026-12-22T08:00:00Z';

export function riMethodDecision(
  over: Partial<ResearchMethodDecision> = {},
): ResearchMethodDecision {
  return {
    id: 301,
    investigationId: 21,
    questionId: 41,
    kind: 'Funded',
    role: 'Live',
    policyKey: 'director-ranking-v1',
    policyDigest: 'aa11bb22cc33dd44ee55',
    comparisonId: 5,
    arm: 'Challenger',
    assignmentProbability: 0.3333,
    cycleKey: 'cycle:2026-12-22T08',
    familyKey: 'family:compression',
    partitionKey: 'family:compression',
    market: 'EURUSD',
    mechanism: 'compression',
    method: 'paired-comparison',
    questionType: 'mechanism',
    difficulty: 2,
    queue: 'Explore',
    exploration: false,
    rank: 1,
    candidateCount: 4,
    score: 0.42,
    selectionProbability: 1,
    predictedChangeProbability: 0.3,
    predictedResolutionProbability: 0.6,
    predictedDurabilityProbability: 0.7,
    horizonDays: 30,
    forecastDueAtUtc: '2027-01-21T08:00:00Z',
    budgetComputeSeconds: 600,
    budgetLlmTokens: 40000,
    budgetExposureBuckets: 2,
    capacityComputeSeconds: 3600,
    remainingExposureBuckets: 10,
    capacitySlots: 3,
    modelVersion: 'ri-director-v2',
    contentDigest: 'ffee00112233',
    digestValid: true,
    recordedAtUtc: T0,
    ...over,
  };
}

export function riMethodDecisionDetail(
  over: Partial<ResearchMethodDecisionDetail> = {},
): ResearchMethodDecisionDetail {
  return {
    decision: riMethodDecision(),
    alternatives: [
      { investigationId: 21, rank: 1, score: 0.42 },
      { investigationId: 22, rank: 2, score: 0.31 },
    ],
    context: { evidenceAvailable: 'computation:7002', currentDecision: 'Keep momentum' },
    followUps: [
      {
        id: 1,
        kind: 'FirstEvidence',
        evidenceRef: 'finding:101',
        value: null,
        reason: 'first finding recorded',
        details: {},
        observedAtUtc: T0,
        recordedAtUtc: T0,
      },
      {
        id: 2,
        kind: 'Missing',
        evidenceRef: 'durability',
        value: null,
        reason: 'RI-10 stop #8: operational end (budget expired)',
        details: {},
        observedAtUtc: T0,
        recordedAtUtc: T0,
      },
    ],
    scores: [
      {
        id: 11,
        kind: 'DecisionChange',
        role: 'Live',
        policyKey: 'director-ranking-v1',
        status: 'Scored',
        probability: 0.3,
        outcome: false,
        brier: 0.09,
        baseRate: 0.25,
        baseRateSample: 12,
        baseRateStratum: 'mechanism',
        baseRateBrier: 0.0625,
        forecastAtUtc: T0,
        outcomeKnownAtUtc: T0,
        reason: '',
        scoredAtUtc: T0,
        ruleVersion: 'ri-score/1',
      },
      {
        id: 12,
        kind: 'Durability',
        role: 'Live',
        policyKey: 'director-ranking-v1',
        status: 'Missing',
        probability: 0.7,
        outcome: null,
        brier: null,
        baseRate: 0.5,
        baseRateSample: 3,
        baseRateStratum: 'organisation',
        baseRateBrier: null,
        forecastAtUtc: T0,
        outcomeKnownAtUtc: null,
        reason: 'operational end — never 0',
        scoredAtUtc: T0,
        ruleVersion: 'ri-score/1',
      },
    ],
    pendingReason: 'resolution horizon not reached (due 2027-01-21)',
    ...over,
  };
}

function kindView(kind: string, over: Partial<ForecastKindView> = {}): ForecastKindView {
  return {
    kind,
    scored: 20,
    missing: 4,
    ineligible: 2,
    pending: 6,
    coverage: 20 / 24,
    brier: 0.18,
    baseRateBrier: 0.22,
    skill: 0.18,
    calibration: [
      {
        band: 2,
        from: 0.2,
        to: 0.3,
        n: 8,
        meanProbability: 0.25,
        observed: 0.25,
        wilsonLower: 0.07,
        wilsonUpper: 0.59,
      },
      {
        band: 0,
        from: 0,
        to: 0.1,
        n: 0,
        meanProbability: null,
        observed: null,
        wilsonLower: null,
        wilsonUpper: null,
      },
      {
        band: 7,
        from: 0.7,
        to: 0.8,
        n: 12,
        meanProbability: 0.74,
        observed: 0.67,
        wilsonLower: 0.39,
        wilsonUpper: 0.86,
      },
    ],
    missingReasons: { 'operational end (RI-10 stop)': 3, 'forecast never given': 1 },
    ...over,
  };
}

function group(key: string, over: Partial<ScorecardGroup> = {}): ScorecardGroup {
  return {
    key,
    decisions: 40,
    funded: 24,
    deferred: 10,
    rejected: 6,
    scored: 20,
    missing: 4,
    pending: 6,
    coverage: 20 / 24,
    brier: { DecisionChange: 0.18, Resolution: 0.2, Durability: 0.15 },
    baseRateBrier: { DecisionChange: 0.22, Resolution: 0.24, Durability: 0.2 },
    resolved: 10,
    durableResolutions: 7,
    durablePending: 2,
    budgetUnits: 84,
    budgetUnitsPerDurableResolution: 12,
    computeSecondsPerDurableResolution: 600,
    llmTokensPerDurableResolution: 40000,
    exposureBucketsPerDurableResolution: 1.5,
    stopsAsserted: 5,
    falseStops: 1,
    falseStopRate: 0.2,
    explorationFunded: 4,
    explorationShare: 4 / 24,
    ...over,
  };
}

export function riScorecard(over: Partial<ScorecardDocument> = {}): ScorecardDocument {
  return {
    rule: 'ri-scorecard/1',
    computedAtUtc: T0,
    fromUtc: '2026-11-22T00:00:00Z',
    toUtc: T0,
    decisionsByKind: { Funded: 24, Deferred: 10, Rejected: 6, MethodChosen: 0 },
    forecasts: [
      kindView('DecisionChange'),
      kindView('Resolution', { skill: -0.05, brier: 0.25, baseRateBrier: 0.24 }),
      kindView('Durability', {
        scored: 0,
        coverage: null,
        brier: null,
        baseRateBrier: null,
        skill: null,
        calibration: [],
        missingReasons: {},
      }),
    ],
    overall: group('overall'),
    byFamily: [group('family:compression', { decisions: 12 })],
    byMarket: [group('EURUSD', { decisions: 30 })],
    byMethod: [group('paired-comparison', { decisions: 18 })],
    notes: 'Hidden investigations were removed before counting.',
    ...over,
  };
}

export function riScorecardSummary(over: Partial<ScorecardSummary> = {}): ScorecardSummary {
  return {
    id: 9,
    period: '2026-12-21',
    fromUtc: '2026-11-21T00:00:00Z',
    toUtc: '2026-12-21T00:00:00Z',
    decisions: 40,
    scored: 20,
    missing: 4,
    pending: 6,
    coverage: 0.833,
    contentDigest: '0099887766554433',
    ruleVersion: 'ri-scorecard/1',
    computedAtUtc: T0,
    ...over,
  };
}

export function riComparisonProtocol(over: Partial<ComparisonProtocol> = {}): ComparisonProtocol {
  return {
    key: 'ri11-director-comparison-v1',
    schema: 'ri-comparison/1',
    templateDigest: 'd1d2d3d4d5d6d7d8d9',
    template: {},
    validationProblems: [],
    familiesPerArm: 99,
    replicationFamiliesPerArm: 50,
    arms: 3,
    enabled: false,
    shadowChallenger: false,
    prospectiveAssignment: false,
    automaticReversion: true,
    exitStatus:
      'External: the RI-11 exit needs at least 30 days of forecasts and the predeclared volume; it starts with the first House run after release (never backdated).',
    ...over,
  };
}

export function riComparison(over: Partial<PolicyComparison> = {}): PolicyComparison {
  return {
    summary: {
      id: 5,
      key: 'ri11-director-comparison-v1',
      title: 'Director comparison v1',
      phase: 'Shadow',
      conclusion: 'None',
      incumbentPolicyKey: 'director-ranking-v1',
      challengerPolicyKey: 'director-calibrated-v1',
      registrationDigest: 'r1r2r3r4r5r6r7r8',
      registeredAtUtc: T0,
      shadowStartedAtUtc: T0,
      volumeStatedAtUtc: null,
      assignmentStartedAtUtc: null,
      primaryCohortClosedAtUtc: null,
      concludedAtUtc: null,
      retryOfComparisonId: null,
      freshEvidenceAfterUtc: null,
    },
    registration: {},
    registrationVerified: true,
    verificationProblem: null,
    volumeStatement: null,
    conclusion: null,
    assignments: [
      { arm: 'Incumbent', cohort: 'Primary', eligible: 3, ineligible: 1 },
      { arm: 'Challenger', cohort: 'Primary', eligible: 4, ineligible: 0 },
      { arm: 'SimpleRule', cohort: 'Primary', eligible: 2, ineligible: 0 },
    ],
    shadowCycles: 12,
    events: [
      {
        id: 1,
        eventKey: 'registered',
        kind: 'registered',
        summary: 'Registered from the committed template.',
        details: {},
        atUtc: T0,
      },
    ],
    latestEvaluations: [],
    ...over,
  };
}

export function riAssignment(over: Partial<PolicyAssignment> = {}): PolicyAssignment {
  return {
    id: 61,
    partitionKey: 'family:compression',
    arm: 'Challenger',
    probability: 0.3333,
    probabilities: { Incumbent: 0.3333, Challenger: 0.3333, SimpleRule: 0.3334 },
    draw: 0.5123,
    eligibility: 'Eligible',
    ineligibleReason: null,
    cohort: 'Primary',
    stratum: 'mechanism',
    mechanism: 'compression',
    market: 'EURUSD',
    heldOutMechanism: false,
    heldOutInstrument: true,
    laterPeriod: false,
    members: ['family:compression', 'strategy:1209'],
    assignedAtUtc: T0,
    ...over,
  };
}

export function riShadowCycle(over: Partial<PolicyShadowCycle> = {}): PolicyShadowCycle {
  return {
    id: 81,
    cycleKey: 'cycle:2026-12-22T08',
    queueDigest: 'q1q2q3q4q5q6',
    candidates: 4,
    capacity: { slots: 2 },
    incumbentSelected: [21, 22],
    challengerSelected: [21, 23],
    incumbentPredictedValue: 0.41,
    challengerPredictedValue: 0.47,
    incumbentUnfamiliarFunded: 0,
    challengerUnfamiliarFunded: 1,
    unfamiliarEligible: 2,
    agreement: 0.5,
    recordedAtUtc: T0,
    ...over,
  };
}

export function riEvaluation(over: Partial<PolicyEvaluation> = {}): PolicyEvaluation {
  return {
    id: 91,
    kind: 'Shadow',
    incumbentFamilies: 12,
    challengerFamilies: 12,
    incumbentRate: 1.2,
    challengerRate: 1.5,
    improvement: 0.25,
    ciLower: -0.05,
    ciUpper: 0.55,
    guardrailsHeld: true,
    verdict: 'Inconclusive',
    reason: 'shadow only: no claim',
    document: {},
    inputsDigest: 'i1i2i3',
    ruleVersion: 'ri-eval/1',
    evaluatedAtUtc: T0,
    ...over,
  };
}

export function riDirectorPolicy(over: Partial<DirectorPolicy> = {}): DirectorPolicy {
  return {
    activePolicyKey: 'director-ranking-v1',
    defaultIncumbent: true,
    versions: [
      {
        id: 2,
        versionNumber: 2,
        policyKey: 'director-ranking-v1',
        policyDigest: 'p2p2p2p2p2p2p2',
        status: 'Active',
        comparisonId: null,
        predecessorId: 1,
        baseline: {},
        reason: 'reverted to the predecessor',
        revertSignal: 'None',
        revertDetails: null,
        activatedAtUtc: T0,
        endedAtUtc: null,
        retryEligibleAfterUtc: null,
      },
      {
        id: 1,
        versionNumber: 1,
        policyKey: 'director-calibrated-v1',
        policyDigest: 'p1p1p1p1p1p1p1',
        status: 'Reverted',
        comparisonId: 4,
        predecessorId: null,
        baseline: {},
        reason: 'adopted by comparison #4',
        revertSignal: 'FallingCoverage',
        revertDetails: { coverage: 0.5 },
        activatedAtUtc: '2026-12-01T00:00:00Z',
        endedAtUtc: T0,
        retryEligibleAfterUtc: '2027-01-15T00:00:00Z',
      },
    ],
    ...over,
  };
}

export function riBoundaryStopped(over: Partial<BoundaryCheck> = {}): BoundaryCheck {
  return {
    id: 71,
    boundary: 'Handoff',
    subjectRef: 'confirmation:4',
    outcome: 'Stopped',
    registrationId: 1209,
    confirmationId: 4,
    handoffId: null,
    strategyId: null,
    questionId: 41,
    agentRunId: 77,
    agentStepId: 501,
    agentRole: 'Director',
    mandateId: 12,
    mandateVersion: 3,
    policyVersion: 7,
    effectiveLevel: 'L4',
    stopCheck: 'objections',
    reason: 'a blocking critique was raised after the confirmation',
    premiseDigest: 'pd1pd2pd3pd4',
    baselineDigest: 'bd1bd2bd3bd4',
    changedPremises: ['objections'],
    checks: [
      { name: 'eligibility', passed: true, detail: 'confirmation Confirmed, not handed off' },
      { name: 'evidence', passed: true, detail: 'finding #101 SupportedInScope' },
      { name: 'objections', passed: false, detail: 'critique #8 open and blocking' },
    ],
    premises: { findings: ['finding:101'], objections: ['critique:8'] },
    ruleVersion: 'ri-boundary/1',
    checkedAtUtc: T0,
    ...over,
  };
}

export function riBoundaryCrossed(over: Partial<BoundaryCheck> = {}): BoundaryCheck {
  return riBoundaryStopped({
    id: 70,
    boundary: 'Confirmation',
    subjectRef: 'registration:1209',
    outcome: 'Crossed',
    confirmationId: 4,
    stopCheck: null,
    reason: null,
    baselineDigest: null,
    changedPremises: [],
    checks: ['eligibility', 'evidence', 'objections', 'budget', 'permissions', 'risk'].map(
      (name) => ({ name, passed: true, detail: 'held' }),
    ),
    ...over,
  });
}
