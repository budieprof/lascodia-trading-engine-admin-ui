/**
 * PI-5 / PI-6 fixtures — engine shapes (`types/pi-observe.types.ts`, `types/pi-govern.types.ts`). Shared by the unit /
 * component specs and the E2E engine mock (`e2e/support/pi-observe-engine.ts`).
 */
import type {
  CalibrationReport,
  Measured,
  PortfolioAuthority,
  PortfolioAuthorityEvaluation,
  PortfolioDecision,
  PortfolioDecisionFollowUp,
  PortfolioDecisionScore,
  ScorecardGroup,
  ScorecardReport,
} from '../types/pi-observe.types';
import type {
  FailureResponse,
  PortfolioAccountAuthority,
  PortfolioAccountAuthorityEvaluation,
  PortfolioAllocation,
  GovernCeiling,
  PortfolioApplication,
  PortfolioApplicationRefusal,
  PortfolioAuthorityCeiling,
  PortfolioApplicationAttempt,
} from '../types/pi-govern.types';

const T0 = '2026-12-22T08:00:00Z';
const m = (value: number | null, n: number, units = 'R'): Measured => ({
  value,
  n,
  units,
  currency: null,
});
/** A money measure (contract §4: `currency` set ONLY on money measures). */
const money = (value: number | null, n: number, units = 'account currency'): Measured => ({
  value,
  n,
  units,
  currency: 'USD',
});

export function piScore(p: Partial<PortfolioDecisionScore> = {}): PortfolioDecisionScore {
  return {
    id: 71,
    decisionId: 41,
    outcome: 'NoChangeValuable',
    proposedChange: false,
    prospective: true,
    scoredAtUtc: '2027-01-20T08:00:00Z',
    horizonEndUtc: '2027-01-19T22:00:00Z',
    netEffect: -120,
    expectedEffect: 40,
    predictedLow: -60,
    predictedHigh: 140,
    probabilityBeneficial: 0.62,
    intervalHit: false,
    brierComponent: 0.38,
    retrievalScore: 1,
    numbersScore: 0.2,
    interpretationScore: 0.5,
    actionScore: 1,
    doingNothingBetter: true,
    doingNothingMargin: 120,
    measures: { jointLossDays: 3 },
    calibration: null,
    mechanism: { expected: 'diversification', observed: 'concentration' },
    explanation: { firstDivergence: '2027-01-05 EURUSD entry displaced', margin: '120 USD' },
    prospectiveChecks: { recordedBeforeWindow: true },
    ...p,
  };
}

export function piDecision(p: Partial<PortfolioDecision> = {}): PortfolioDecision {
  return {
    id: 41,
    tradingAccountId: 7,
    source: 'Comparison',
    comparisonId: 91,
    proposalId: null,
    commissionId: 12,
    disposition: 'Keep',
    dispositionReason:
      'below P2: the named proposal is registered and shadowed for evaluation, nothing applied',
    levelAtDecision: 'P1',
    proposedChange: true,
    objectiveVersion: 2,
    objectivePurpose: 'preserve drawdown buffer',
    minimumWorthwhileChange: 50,
    horizonTradingDays: 20,
    horizonClock: 'FX 17:00 New York',
    recordedAtUtc: T0,
    shadowFromUtc: T0,
    horizonEndUtc: '2027-01-19T22:00:00Z',
    status: 'Shadowing',
    statusReason: null,
    expiredAtUtc: null,
    expiryReason: null,
    followUpCount: 1,
    lastFollowUpAtUtc: T0,
    haltedAtUtc: null,
    environmentKey: 'trend-high-vol',
    quantityViolations: 0,
    appliedAtUtc: null,
    version: 3,
    currency: 'USD',
    applicationId: null,
    applicationStatus: null,
    stateDigest: 'a1b2c3d4',
    state: { equity: 10000, members: 3 },
    stateContext: { currency: 'USD', externalPositions: 0 },
    evidenceIdentity: { comparison: 91, resultDigest: 'cafe', costModel: 'cm:v4' },
    prediction: { horizonTradingDays: 20, minimumEvidence: '10 trading days' },
    reversalCondition: { if: 'effect below the lower bound for 5 days' },
    options: [
      {
        id: 1,
        ordinal: 0,
        comparisonAlternativeId: 401,
        kind: 'Keep',
        role: 'Previous',
        label: 'Keep the live policy',
        isChosen: true,
        isLive: true,
        policyHash: 'p0',
        verdict: 'Chosen',
        rejectedReason: null,
        ruledOutByConstraint: null,
        comparisonEffect: 0,
        expectedEffect: 0,
        predictedLow: null,
        predictedHigh: null,
        probabilityBeneficial: null,
        expectedMechanism: null,
        shadowSelected: true,
        inclusionProbability: 1,
        sampleRank: null,
        samplingReason: 'the previous policy',
        policy: {},
      },
      {
        id: 2,
        ordinal: 1,
        comparisonAlternativeId: 402,
        kind: 'ReduceLeaveUnused',
        role: 'Proposal',
        label: 'Reduce EURUSD momentum to 0.6',
        isChosen: false,
        isLive: false,
        policyHash: 'p1',
        verdict: 'Proposed',
        rejectedReason: 'authority P1 below P2',
        ruledOutByConstraint: 'changeAllowance.maxLevel',
        comparisonEffect: 35,
        expectedEffect: 40,
        predictedLow: -60,
        predictedHigh: 140,
        probabilityBeneficial: 0.62,
        expectedMechanism: 'diversification',
        shadowSelected: true,
        inclusionProbability: 1,
        sampleRank: 1,
        samplingReason: 'the proposal the rule named',
        policy: {},
      },
      {
        id: 3,
        ordinal: 2,
        comparisonAlternativeId: 403,
        kind: 'AddSubstitute',
        role: 'Rejected',
        label: 'Add GBPUSD carry',
        isChosen: false,
        isLive: false,
        policyHash: 'p2',
        verdict: 'Rejected',
        rejectedReason: 'below the minimum worthwhile change',
        ruledOutByConstraint: 'caps.maxConcurrentPositions',
        comparisonEffect: 10,
        expectedEffect: 8,
        predictedLow: -50,
        predictedHigh: 66,
        probabilityBeneficial: 0.55,
        expectedMechanism: null,
        shadowSelected: false,
        inclusionProbability: 0.33,
        sampleRank: null,
        samplingReason: null,
        policy: {},
      },
    ],
    score: null,
    ...p,
  };
}

export function piFollowUp(p: Partial<PortfolioDecisionFollowUp> = {}): PortfolioDecisionFollowUp {
  return {
    id: 501,
    sequence: 1,
    kind: 'Interim',
    status: 'Computed',
    statusReason: null,
    atUtc: T0,
    windowFromUtc: T0,
    windowToUtc: '2026-12-23T08:00:00Z',
    actualNet: 85,
    actualCosts: 6.5,
    replayResidual: 0.4,
    replayWithinTolerance: true,
    divergenceReason: 'first divergence 2026-12-22 14:00 EURUSD entry',
    intended: {},
    permitted: {},
    realised: {
      actual: { net: 85, costs: 6.5, fills: 4, openAtDecision: 1, notes: [] },
      fills: [{}, {}, {}, {}],
      kind: 'actual',
    },
    shadow: {
      paths: [
        {
          ordinal: 0,
          label: 'Keep the live policy',
          role: 'Previous',
          isLive: true,
          isChosen: true,
          hypothetical: true,
          net: 84.6,
          costs: 6.4,
          maxDrawdownPct: 1.2,
          jointLossDays: 1,
          turnover: 3,
          taken: 4,
          refused: 0,
        },
        {
          ordinal: 1,
          label: 'Reduce EURUSD momentum to 0.6',
          role: 'Proposal',
          isLive: false,
          isChosen: false,
          hypothetical: true,
          net: 60,
          costs: 4.1,
          maxDrawdownPct: 0.9,
          jointLossDays: 0,
          turnover: 2,
          taken: 3,
          refused: 1,
          recordedFillCount: 2,
          hypotheticalFillCount: 1,
        },
      ],
      differences: [
        {
          ordinal: 1,
          label: 'Reduce EURUSD momentum to 0.6',
          netEffect: -24.6,
          mechanism: 'diversification',
          first: { label: 'EURUSD 14:00 refused' },
        },
      ],
      notes: ['replayed from the frozen start'],
    },
    replayFidelity: { residual: 0.4, withinTolerance: true },
    assumptions: [
      {
        key: 'membership',
        holds: true,
        brokenAtUtc: null,
        detectedAtUtc: null,
        evidence: 'members unchanged',
      },
      {
        key: 'effect.aboveLowerBound:1',
        holds: false,
        brokenAtUtc: '2026-12-22T14:00:00Z',
        detectedAtUtc: '2026-12-23T08:00:00Z',
        evidence: 'running −24.6 below −60? no',
      },
    ],
    running: {},
    inputsDigest: 'in1',
    ...p,
  };
}

function calibration(p: Partial<CalibrationReport> = {}): CalibrationReport {
  return {
    version: 'cal-1',
    predictions: 12,
    nominalCoverage: 0.9,
    intervalHits: 10,
    coverage: 0.833,
    coverageLow: 0.55,
    coverageHigh: 0.95,
    coverageWithinTolerance: true,
    brier: 0.21,
    brierReference: 0.25,
    meanPredicted: 0.58,
    observedRate: 0.5,
    inTheLargeError: 0.08,
    meanAbsoluteZ: 0.9,
    bands: [],
    withinTolerance: true,
    reasons: [],
    ...p,
  };
}

function group(p: Partial<ScorecardGroup> = {}): ScorecardGroup {
  return {
    objective: 'preserve drawdown buffer',
    environment: 'all',
    decisions: 12,
    changes: 5,
    noChange: 7,
    outcomes: { Beneficial: 3, NoChangeValuable: 6, Harmful: 1 },
    incrementalNetTotal: money(310, 5),
    incrementalNetMean: money(62, 5, 'account currency per proposal'),
    noChangeValueMean: money(18, 7),
    drawdownDepthPct: m(1.4, 12, '%'),
    drawdownDepthChangePct: m(-0.2, 5, '%'),
    drawdownDurationDays: m(3.1, 12, 'days'),
    drawdownDurationChangeDays: m(-0.5, 5, 'days'),
    jointLossDays: m(2, 12, 'days'),
    jointLossDaysChange: m(-1, 5, 'days'),
    turnover: m(4.2, 12, 'changes'),
    actualCosts: money(42, 12, 'USD'),
    unusedCapacityShare: m(null, 0, 'ratio'),
    falseAdmissions: { count: 1, denominator: 9 },
    missedOpportunities: { count: 0, denominator: 0 },
    detectionDelayHours: m(16, 2, 'hours'),
    retrievalScore: m(0.92, 12, ''),
    numbersScore: m(0.61, 12, ''),
    interpretationScore: m(0.7, 12, ''),
    actionScore: m(0.83, 12, ''),
    doingNothingBetter: { count: 2, denominator: 12 },
    calibration: calibration(),
    ...p,
  };
}

export function piScorecard(p: Partial<ScorecardReport> = {}): ScorecardReport {
  return {
    version: 'sc-1',
    tradingAccountId: null,
    population: {
      registered: 20,
      pending: 4,
      awaitingScore: 2,
      scored: 12,
      unscorable: 1,
      halted: 1,
      nonProspective: 0,
      unscorableReasons: { startStateUnreconstructable: 1 },
    },
    overall: group({ objective: 'all', environment: 'all' }),
    byObjective: [group()],
    byEnvironment: [
      group({
        objective: 'all',
        environment: 'trend-high-vol',
        decisions: 4,
        changes: 2,
        noChange: 2,
      }),
    ],
    cells: [],
    notes: ['Only prospective scores count.'],
    computedAtUtc: '2026-12-22T10:15:00Z',
    latestScoredAtUtc: '2026-12-21T17:00:00Z',
    currency: 'USD',
    currencies: ['USD'],
    currencyMixed: false,
    ...p,
  };
}

/** A single-bar criterion's numbers (top level and its one part), as the engine sends them. */
const bar = (
  name: string,
  current: number | null,
  required: number,
  comparator: string,
  unit: string,
  met: boolean,
) => ({
  current,
  required,
  comparator,
  unit,
  parts: [{ name, current, required, comparator, unit, met }],
});

const criterion = (
  key: string,
  statement: string,
  measured: string,
  bar: string,
  met: boolean,
  denominator: number | null = null,
) => ({
  key,
  statement,
  measured,
  bar,
  met,
  denominator,
});

export function piAuthorityEvaluation(
  p: Partial<PortfolioAuthorityEvaluation> = {},
): PortfolioAuthorityEvaluation {
  return {
    id: 5,
    earnedLevel: 'P1',
    previousLevel: null,
    promoted: false,
    demoted: false,
    p2Eligible: false,
    scoredProposals: 6,
    quantityViolations: 0,
    nonProspectiveExcluded: 0,
    calibrationWithinTolerance: true,
    criteriaVersion: 'auth-1',
    evaluatedAtUtc: T0,
    criteria: [criterion('p2.scored', 'proposals scored at their horizon', '6', '≥ 10', false, 6)],
    calibration: null,
    demotion: [],
    reasons: ['6 of 10 proposals scored'],
    ...p,
  };
}

export function piAuthority(p: Partial<PortfolioAuthority> = {}): PortfolioAuthority {
  return {
    recorded: piAuthorityEvaluation(),
    current: {
      version: 'auth-1',
      earnedLevel: 'P1',
      p2Eligible: false,
      demoted: false,
      scoredProposals: 6,
      nonProspectiveExcluded: 0,
      duplicateProposalsExcluded: 1,
      calibration: calibration({ predictions: 6, intervalHits: 5 }),
      criteria: [
        criterion(
          'p2.scored',
          'proposals scored prospectively at their horizon (once per account and policy hash)',
          '6',
          '≥ 10',
          false,
          6,
        ),
        criterion(
          'p2.calibration',
          'calibration within tolerance',
          'coverage 83 %, Brier 0.21',
          'Wilson ∋ 0.90, Brier ≤ 0.25',
          true,
          6,
        ),
        criterion('p2.quantities', 'zero quantities outside deterministic code', '0', '0', true),
      ],
      demotion: [
        criterion('demote.fidelity', 'a replay-fidelity breach in the window', '0', '0', false),
      ],
      reasons: ['4 more proposals must be scored'],
    },
    maxLevel: 'P2',
    note: 'Granting P2 only enables the Shadow disposition.',
    computedAtUtc: '2026-12-22T10:20:00Z',
    currency: 'USD',
    ...p,
  };
}

export function piAttempt(
  p: Partial<PortfolioApplicationAttempt> = {},
): PortfolioApplicationAttempt {
  return {
    id: 901,
    sequence: 1,
    atUtc: T0,
    outcome: 'Applied',
    failureKind: 'None',
    reason: 'every recheck passed; claim within capacity',
    stateVersionSeen: 4,
    worker: 'PortfolioDecisionWorker',
    rechecks: {
      passed: true,
      items: [
        {
          key: 'revocation',
          statement: 'not revoked or halted',
          passed: true,
          detail: '',
          failureKind: 'Revocation',
        },
        {
          key: 'costModel',
          statement: 'the cost model matches the evidence',
          passed: true,
          detail: 'cm:v4',
          failureKind: 'CostModelMismatch',
        },
      ],
      failure: 'None',
      reason: null,
    },
    ...p,
  };
}

export function piApplication(p: Partial<PortfolioApplication> = {}): PortfolioApplication {
  return {
    id: 81,
    tradingAccountId: 7,
    kind: 'Apply',
    decisionId: 41,
    revertsApplicationId: null,
    revertedByApplicationId: null,
    trigger: 'decision',
    status: 'Applied',
    statusReason: 'applied through the allocation service',
    failureKind: 'None',
    proposedAtUtc: T0,
    expiresAtUtc: '2026-12-23T08:00:00Z',
    appliedAtUtc: '2026-12-22T09:00:00Z',
    revokedAtUtc: null,
    revokedBy: null,
    closedAtUtc: null,
    fromStateVersion: 4,
    toStateVersion: 5,
    claimBefore: 1,
    claimAfter: 0.8667,
    increasesExposure: false,
    attempts: 1,
    version: 2,
    capacity: 1,
    claimUnit: 'weight',
    currency: 'USD',
    fromMembers: [
      { strategyId: 31, memberKey: 'eurusd-momentum', baselineWeight: 0.3333, multiplier: 1 },
      { strategyId: 32, memberKey: 'gbpusd-carry', baselineWeight: 0.3333, multiplier: 1 },
    ],
    targetMembers: [
      { strategyId: 31, memberKey: 'eurusd-momentum', baselineWeight: 0.3333, multiplier: 0.6 },
      { strategyId: 32, memberKey: 'gbpusd-carry', baselineWeight: 0.3333, multiplier: 1 },
    ],
    eligibility: {
      verdict: {
        eligible: true,
        rules: [{ key: 'weightsOnly', statement: 'only weights differ', met: true, detail: '' }],
        capacity: 1,
        claimBefore: 1,
        claimAfter: 0.8667,
      },
    },
    rechecks: piAttempt().rechecks,
    reconciliation: { openPositions: 1, note: 'keeps its exits and stops' },
    attemptLog: [piAttempt()],
    ...p,
  };
}

export function piAllocation(p: Partial<PortfolioAllocation> = {}): PortfolioAllocation {
  return {
    tradingAccountId: 7,
    managed: true,
    version: 5,
    capacity: 1,
    claimed: 0.8667,
    activeApplicationId: 81,
    lastChangedAtUtc: '2026-12-22T09:00:00Z',
    expansionSuspendedAtUtc: null,
    expansionSuspendedReason: null,
    baselinePolicyHash: 'base1',
    members: [
      { strategyId: 31, memberKey: 'eurusd-momentum', baselineWeight: 0.3333, multiplier: 0.6 },
      { strategyId: 32, memberKey: 'gbpusd-carry', baselineWeight: 0.3333, multiplier: 1 },
    ],
    overlay: [
      {
        strategyId: 31,
        memberKey: 'eurusd-momentum',
        lotMultiplier: 0.6,
        applicationId: 81,
        stateVersion: 5,
        effectiveFromUtc: '2026-12-22T09:00:00Z',
      },
    ],
    note: 'Enforce mode: the overlay sizes the next entries.',
    ...p,
  };
}

export function piAccountAuthority(
  p: Partial<PortfolioAccountAuthority> = {},
): PortfolioAccountAuthority {
  return {
    latest: piAccountAuthorityEvaluation(),
    current: {
      version: 'p3-1',
      earnedLevel: 'P2',
      p3Eligible: false,
      demoted: true,
      shadowTradingDays: 42,
      independentEpisodes: 21,
      scoredProposals: 3,
      incrementalNet: 140,
      criteria: [
        criterion('p3.prerequisite', 'the organisation holds P2', 'P2', 'P2', true),
        // feat/ri 16180fd31: the bars as numbers beside the text (the text is never parsed)
        {
          ...criterion(
            'p3.shadowDays',
            'trading days of continuous Shadow on the account',
            '42',
            '≥ 60',
            false,
            4,
          ),
          ...bar('shadowTradingDays', 42, 60, '>=', 'tradingDays', false),
        },
        {
          ...criterion(
            'p3.episodes',
            'independent collision / stress episodes',
            '21',
            '≥ 20',
            true,
            4,
          ),
          ...bar('independentEpisodes', 21, 20, '>=', 'episodes', true),
        },
        {
          ...criterion(
            'p3.beatsIncumbent',
            'Σ realised effect against the incumbent',
            '140.00',
            '> 0',
            true,
            3,
          ),
          ...bar('incrementalNet', 140, 0, '>', 'accountCurrency', true),
          currency: 'USD',
          parts: [
            {
              name: 'incrementalNet',
              current: 140,
              required: 0,
              comparator: '>',
              unit: 'accountCurrency',
              met: true,
              currency: 'USD',
            },
          ],
        },
        {
          // a compound criterion: no top-level numbers, every bar in parts
          ...criterion(
            'p3.drawdown',
            'drawdown depth and duration not worse than the incumbent',
            '-0.2 / -0.5',
            '≤ 0',
            true,
            3,
          ),
          parts: [
            {
              name: 'drawdownDepthChange',
              current: -0.2,
              required: 0,
              comparator: '<=',
              unit: 'percentagePoints',
              met: true,
            },
            {
              name: 'drawdownDurationChange',
              current: -0.5,
              required: 0,
              comparator: '<=',
              unit: 'days',
              met: true,
            },
          ],
        },
        criterion(
          'p3.ceiling.organisation',
          'the organisation ceiling allows P3',
          'P2',
          'P3',
          false,
        ),
      ],
      // on demotion rows `met` means the trigger FIRED
      demotion: [
        {
          ...criterion(
            'demote.outOfBounds',
            'an applied change outside its registered bounds',
            '1 in 30 d',
            '0',
            true,
          ),
          ...bar('outOfBoundsReverts', 1, 0, '>', 'events', true),
        },
        {
          ...criterion(
            'demote.capacity',
            'a concurrent-capacity violation',
            '0 in 30 d',
            '0',
            false,
          ),
          ...bar('capacityViolations', 0, 0, '>', 'events', false),
        },
      ],
      reasons: ['demoted: an applied change left its registered bounds'],
    },
    platformCeiling: 'P2',
    organisationCeiling: 'P2',
    governEnabled: false,
    governDetail: 'PortfolioGovernOptions:Enabled is false',
    note: 'P3 is never granted by a configuration default.',
    computedAtUtc: '2026-12-22T10:25:00Z',
    currency: 'USD',
    ...p,
  };
}

export function piAccountAuthorityEvaluation(
  p: Partial<PortfolioAccountAuthorityEvaluation> = {},
): PortfolioAccountAuthorityEvaluation {
  return {
    id: 15,
    tradingAccountId: 7,
    earnedLevel: 'P2',
    previousLevel: 'P3',
    promoted: false,
    demoted: true,
    p3Eligible: false,
    shadowTradingDays: 42,
    independentEpisodes: 21,
    scoredProposals: 3,
    incrementalNet: 140,
    criteriaVersion: 'p3-1',
    evaluatedAtUtc: T0,
    criteria: [],
    demotion: [
      criterion(
        'demote.outOfBounds',
        'an applied change outside its registered bounds',
        '1 in 30 d',
        '0',
        true,
      ),
    ],
    reasons: [],
    ...p,
  };
}

export function piFailureBehaviours(): FailureResponse[] {
  return [
    {
      kind: 'StaleEvidence',
      vision: 'Evidence older than the decision allows',
      response: 'Expire the proposal',
      outcome: 'Expired',
      status: 'Expired',
      protectiveUnaffected: true,
      test: 'T1',
    },
    {
      kind: 'ConcurrentCapacityClaim',
      vision: 'Another change claimed the capacity',
      response: 'Supersede and queue a fresh comparison',
      outcome: 'Superseded',
      status: 'Superseded',
      protectiveUnaffected: true,
      test: 'T2',
    },
    {
      kind: 'OutOfBounds',
      vision: 'An applied change leaves its bounds',
      response: 'Revert, suspend expansion, demote P3',
      outcome: 'Reverted',
      status: 'Reverted',
      protectiveUnaffected: true,
      test: 'T3',
    },
  ];
}

/** The source-comparison refusal, in the engine's words — recorded at PROPOSAL time (no application row ever carries it). */
export const SOURCE_REFUSAL =
  "the proposal's comparison verdict is InsufficientEvidence, not ShadowCandidate: only a shadow candidate can be applied (insufficient evidence never becomes an application)";

/** An application refused at APPLY time (its recheck failed), in the engine's words. */
export const APPLY_REFUSAL =
  'authority recheck: the account no longer holds P3 (demoted at 09:00); nothing was changed';

export function piRefusedApplication(): PortfolioApplication {
  return piApplication({
    id: 83,
    status: 'Refused',
    failureKind: 'NotEligible',
    statusReason: APPLY_REFUSAL,
    appliedAtUtc: null,
    toStateVersion: null,
    attemptLog: [
      piAttempt({
        id: 903,
        outcome: 'Refused',
        failureKind: 'NotEligible',
        reason: APPLY_REFUSAL,
        rechecks: null,
      }),
    ],
  });
}

/** A propose-time refusal (`GET applications/refusals`, feat/ri 16180fd31): no application row exists for it. */
export function piProposalRefusal(
  p: Partial<PortfolioApplicationRefusal> = {},
): PortfolioApplicationRefusal {
  return {
    id: 4401,
    decisionId: 3,
    tradingAccountId: 7,
    comparisonId: 91,
    comparisonStatus: 'Completed',
    proposalVerdict: 'InsufficientEvidence',
    failureKind: 'NotEligible',
    reason: SOURCE_REFUSAL,
    summary: 'Decision #3: proposal refused by its source comparison',
    actor: 'system:govern',
    atUtc: T0,
    ruleVersion: 'pi-proposal-refusal/1',
    ...p,
  };
}

/** `GET admin/level`: an organisation not opted in to P3 — the ceiling in force is P2. */
export function piCeiling(p: Partial<GovernCeiling> = {}): PortfolioAuthorityCeiling {
  return {
    ceiling: {
      inForce: 'P2',
      inForceSource: 'notOptedIn',
      platformCeiling: 'P3',
      platformCeilingSource: 'platformOption',
      platformCeilingKey: 'PortfolioGovernOptions:MaxLevel',
      organisationCeiling: 'P2',
      organisationCeilingSource: 'notOptedIn',
      organisationBaseCeiling: 'P2',
      organisationBaseCeilingSource: 'notOptedIn',
      isHouse: false,
      optIn: false,
      optInValue: 'false',
      optInSource: 'compiledDefault',
      optInKey: 'PortfolioIntelligence:Govern:P3OptIn',
      ownCeiling: 'P3',
      ownCeilingSource: 'compiledDefault',
      ownCeilingKey: 'PortfolioIntelligence:Govern:MaxLevel',
      ...p,
    },
    governEnabled: false,
    governDetail: 'PortfolioGovernOptions:Enabled is false',
    note: 'The ceiling in force is min(platform, organisation).',
  };
}
