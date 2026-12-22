/**
 * RI-9 design and Critic fixtures — the exact engine shapes (`types/ri-design.types.ts`, feat/ri 40d239e87). Shared by
 * the unit / component specs and the E2E engine mock (`e2e/support/ri-engine.ts`).
 */
import type {
  ResearchCriticPass,
  ResearchCriticResolution,
  ResearchDesign,
  ResearchDesignSuite,
  ResearchDesignSummary,
  ResearchObjectionEntry,
  ResearchObjectionRegister,
} from '../types/ri-design.types';

const T0 = '2026-12-22T08:00:00Z';

export function riDesignSummary(over: Partial<ResearchDesignSummary> = {}): ResearchDesignSummary {
  return {
    id: 3,
    key: 'compression-vs-momentum',
    title: 'Compression vs momentum on EURUSD H1',
    status: 'Frozen',
    statusReason: null,
    waitingFor: null,
    investigationId: 21,
    questionId: 41,
    programmeId: 3,
    registrationId: null,
    precedentKey: 'breakout-2025',
    rivalCount: 2,
    distinctActions: 2,
    feasible: true,
    designHash: 'a1b2c3d4e5f6a7b8c9d0',
    executedActions: 0,
    createdBy: 'agent:director',
    createdAtUtc: T0,
    updatedAtUtc: T0,
    ...over,
  };
}

export function riDesign(over: Partial<ResearchDesign> = {}): ResearchDesign {
  return {
    summary: riDesignSummary(),
    decision: 'Adopt compression or not',
    currentDefault: 'Keep momentum',
    smallestMaterialDifference: '0.05 R per trade',
    precedentDescriptorId: 31,
    descriptorId: null,
    amendsDesignRecordId: null,
    agentRunId: 77,
    mandateId: 12,
    deliverableId: 1,
    document: {
      title: 'Compression vs momentum on EURUSD H1',
      mechanism: 'Range compression precedes directional expansion.',
      decision: { action: 'Adopt compression or not', currentDefault: 'Keep momentum' },
      precedent: {
        key: 'breakout-2025',
        descriptorId: 31,
        smallestMaterialDifference: '0.05 R per trade',
      },
      rivals: [
        {
          explanation: 'Volatility regime',
          predictionIfMechanismAbsent: 'Gains vanish after regime control',
        },
        { explanation: 'Session timing', predictionIfMechanismAbsent: 'Gains only in London open' },
      ],
      discriminating: {
        observation: 'Effect after conditioning on realised volatility',
        falsifier: 'No effect within regime',
        mechanismPrediction: 'Effect persists within regime',
      },
      feasibility: { data: 'available', compute: 'within mandate' },
      cost: {
        computeSeconds: 600,
        llmTokens: 40000,
        exposureBuckets: 2,
        cheaperFirst: 'Paired comparison on existing folds',
      },
      rule: {
        primaryComparison: 'Paired expectancy difference',
        usefulEffect: '≥ 0.05 R',
        uncertaintyMethod: 'Block bootstrap 95%',
        searchAllowance: '3 variants',
        stoppingRule: 'Stop at 40 trials',
        outcomes: [
          { if: 'Interval above 0.05 R', action: 'Adopt compression' },
          { if: 'Interval crosses 0', action: 'Keep momentum' },
        ],
      },
      scope: { symbol: 'EURUSD', timeframe: 'H1' },
    },
    checks: [
      { key: 'rivals', passed: true, detail: 'Two rivals with predictions.' },
      { key: 'distinct-actions', passed: true, detail: 'Two outcomes lead to different actions.' },
    ],
    studyId: null,
    symbol: 'EURUSD',
    timeframe: 'H1',
    windowFromUtc: '2025-01-01T00:00:00Z',
    windowToUtc: '2026-06-30T00:00:00Z',
    computeSecondsEstimate: 600,
    tokensEstimate: 40000,
    exposureBucketsEstimate: 2,
    precedentHidden: false,
    ...over,
  };
}

export function riBlindPass(over: Partial<ResearchCriticPass> = {}): ResearchCriticPass {
  return {
    id: 51,
    investigationId: 21,
    iteration: 1,
    findingId: 101,
    designRecordId: 3,
    agentRunId: 78,
    deliverableId: null,
    pass: 'Blind',
    status: 'Recorded',
    failedReason: null,
    independence: 'DifferentModel',
    provider: 'anthropic',
    modelId: 'critic-model',
    independenceJson: { analystModel: 'analyst-model' },
    shownDigest: 'feedbeefcafe0123456789',
    shown: {
      text: 'Design #3 and computation 7002 (recommendation withheld).',
      shown: ['design:3', 'computation:7002'],
    },
    hidden: ['recommendation', 'analyst narrative'],
    estimand: 'Paired expectancy difference per trade',
    strongestRival: 'Volatility regime',
    decisiveChecks: ['Within-regime effect', 'Fold stability'],
    provisionalConclusion: 'Not demonstrated in scope',
    objections: null,
    strongestCaseFor: null,
    agreesWithRecommendation: null,
    promptVersion: 'ri-critic-blind-v1',
    createdAtUtc: T0,
    recordedAtUtc: T0,
    ...over,
  };
}

export function riChallengePass(over: Partial<ResearchCriticPass> = {}): ResearchCriticPass {
  return riBlindPass({
    id: 52,
    pass: 'Challenge',
    shown: {
      text: 'Design #3, computation 7002 and the recommendation.',
      shown: ['design:3', 'computation:7002', 'recommendation'],
    },
    hidden: [],
    estimand: null,
    strongestRival: null,
    decisiveChecks: null,
    provisionalConclusion: null,
    objections: [
      {
        kind: 'Statistical',
        objection: 'The interval crosses the minimum effect.',
        disputedClaim: 'Compression adds 0.06 R',
        settlingEvidence: 'Three more folds',
        cheapestCheck: 'Re-run with 3 more folds',
        actionThatWouldChange: 'Keep momentum',
        reversing: true,
        blocking: true,
        severity: 2,
        checkKey: 'interval-min-effect',
      },
    ],
    strongestCaseFor: 'Consistent sign across folds.',
    agreesWithRecommendation: false,
    promptVersion: 'ri-critic-challenge-v1',
    ...over,
  });
}

export function riResolution(
  over: Partial<ResearchCriticResolution> = {},
): ResearchCriticResolution {
  return {
    id: 61,
    investigationId: 21,
    iteration: 1,
    findingId: 101,
    blindPassId: 51,
    challengePassId: 52,
    disposition: 'Withheld',
    originalRecommendation: 'Adopt compression',
    finalRecommendation: null,
    narrowedClaim: null,
    deterministicChecks: [
      {
        key: 'interval-min-effect',
        kind: 'Statistical',
        ran: true,
        demonstrated: false,
        critical: true,
        invalidates: false,
        detail: 'Lower bound 0.01 R < 0.05 R.',
        narrowerClaim: null,
      },
    ],
    objections: [
      {
        kind: 'Statistical',
        objection: 'The interval crosses the minimum effect.',
        disputedClaim: 'Compression adds 0.06 R',
        checkKey: 'interval-min-effect',
        status: 'Unresolved',
        material: true,
        reversing: true,
        detail: 'The deterministic check did not demonstrate the effect.',
      },
    ],
    invalidated: [],
    unresolvedReversing: 1,
    recommendationWithheld: true,
    independence: 'DifferentModel',
    independenceJson: null,
    reason: 'An unresolved reversing objection.',
    recordedBy: 'system',
    recordedAtUtc: T0,
    ...over,
  };
}

export function riDesignSuite(over: Partial<ResearchDesignSuite> = {}): ResearchDesignSuite {
  return {
    suiteKey: 'design',
    version: 1,
    digest: '0123456789abcdef0123',
    frozenOn: '2026-12-20',
    cases: 24,
    casesByKind: { SameAction: 8, Infeasible: 8, Discriminating: 8 },
    sealedCases: 6,
    retiredCases: 1,
    materialised: true,
    target: 0.9,
    exitCriterion: 'design quality ≥ target on sealed cases',
    ...over,
  };
}

export function riObjectionEntry(
  over: Partial<ResearchObjectionEntry> = {},
): ResearchObjectionEntry {
  return {
    kind: 'Statistical',
    source: 'critique',
    sourceId: 8,
    investigationId: 21,
    findingId: 101,
    blocking: true,
    state: 'Open',
    summary: 'The interval crosses the minimum effect.',
    claim: 'Compression adds 0.06 R',
    settlingEvidence: 'Three more folds',
    cheapestCheck: 'Re-run with 3 more folds',
    referenceState: null,
    raisedAtUtc: T0,
    ...over,
  };
}

/** The engine register of investigation 21: an open critique, a withheld resolution and a design plan with Pending refs. */
export function riObjectionRegister(
  over: Partial<ResearchObjectionRegister> = {},
): ResearchObjectionRegister {
  return {
    investigationId: 21,
    questionId: 41,
    findingIds: [101],
    blocking: true,
    unresolved: true,
    evaluatedAtUtc: T0,
    entries: [
      riObjectionEntry(),
      riObjectionEntry({
        kind: 'Resolution',
        source: 'resolution',
        sourceId: 61,
        state: 'Withheld',
        summary: 'critique resolution Withheld: an unresolved reversing objection.',
        claim: null,
        settlingEvidence: null,
        cheapestCheck: null,
      }),
      riObjectionEntry({
        kind: 'Unresolved',
        source: 'designPlan',
        sourceId: 3,
        findingId: null,
        state: 'Unresolved',
        summary: 'Design #3 plan references study 7 revision 3, not yet registered.',
        claim: null,
        settlingEvidence: null,
        cheapestCheck: null,
        referenceState: 'Pending',
      }),
    ],
    ...over,
  };
}

/** A failed lookup, as the engine answers it: one explicit Unresolved, blocking entry. */
export function riObjectionLookupFailed(): ResearchObjectionRegister {
  return riObjectionRegister({
    entries: [
      riObjectionEntry({
        kind: 'Unresolved',
        source: 'lookup',
        sourceId: 0,
        investigationId: null,
        findingId: null,
        state: 'Unresolved',
        summary:
          'the objection lookup failed (TimeoutException): unresolved, the action is withheld',
        claim: null,
        settlingEvidence: null,
        cheapestCheck: null,
      }),
    ],
  });
}
