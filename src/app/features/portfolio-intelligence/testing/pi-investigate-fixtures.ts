/**
 * PI-4 "Investigate" fixtures — EXACT engine shapes (feat/pi4 2be6cf64b). No Angular imports: the E2E loads this in Node.
 */
import type {
  CommissionOutcome,
  PortfolioBenchmarkCaseResult,
  PortfolioBenchmarkRunDto,
  PortfolioBenchmarkSuiteDto,
  PortfolioCommissionDto,
  PortfolioObservationDto,
  PortfolioProposalDto,
} from '../types/pi-investigate.types';

const T0 = '2026-12-21T09:00:00Z';
export const RI10_NOTE =
  "RI-10 (scoped stopping, FR-29) is not installed: interim split of RI's outcome; narrowest conclusion and reopening condition pending RI-10";

export function piObservation(p: Partial<PortfolioObservationDto> = {}): PortfolioObservationDto {
  return {
    kind: 'LittleCapital',
    scope: 'account:7',
    tradingAccountId: 7,
    portfolioBacktestRunId: null,
    subjectStrategyIds: [1300],
    summary:
      'Strategy 1300 receives little capital: 6 of 9 proposed entries round below the minimum lot',
    numbers: { belowMinLot: 6, proposed: 9 },
    evidenceVolume: 9,
    evidenceRefs: ['comparison:91'],
    rivals: [
      'weak evidence',
      'low capacity',
      'minimum lot rounding',
      'repeated priority conflicts',
    ],
    firstCheck:
      'Walk from proposed allocation through permitted size to accepted and filled quantity.',
    supported: null,
    blocksReallocation: false,
    fingerprint: 'fp-0a1b2c3d4e5f60718293',
    classKey: 'LittleCapital|account:7|s1300|comparison',
    commissionId: null,
    commissionStatus: null,
    // gap closure (contract §5): a unit for every number, notes only for sentinels, the scope's currency, the engine clock.
    numberUnits: { belowMinLot: 'opportunities', proposed: 'opportunities' },
    numberNotes: {},
    currency: 'USD',
    computedAtUtc: '2026-12-22T09:30:00Z',
    ...p,
  };
}

export function piCommissionOutcome(p: Partial<CommissionOutcome> = {}): CommissionOutcome {
  return {
    commissionId: 501,
    action: 'Commission',
    status: 'Commissioned',
    reason: 'no open commission, investigation or decisive finding of this class: commissioned',
    created: true,
    investigationId: 801,
    researchQuestionId: 701,
    findingId: null,
    ...p,
  };
}

export function piCommission(p: Partial<PortfolioCommissionDto> = {}): PortfolioCommissionDto {
  return {
    id: 501,
    tradingAccountId: 7,
    portfolioBacktestRunId: null,
    observationKind: 'LittleCapital',
    observationFingerprint: 'fp-0a1b2c3d4e5f60718293',
    observationClassKey: 'LittleCapital|account:7|s1300|comparison',
    evidenceVolume: 9,
    question:
      "Does strategy 1300 deserve more of account 7's capital, or is minimum-lot rounding the cause?",
    status: 'Settled',
    conclusion: 'Supported',
    statusReason: 'Supported: returned to the portfolio; the comparison verdict is recorded',
    researchQuestionId: 701,
    investigationId: 801,
    programmeId: 12,
    findingId: 901,
    relatedCommissionId: null,
    duplicateOfInvestigationId: null,
    returnComparisonId: 95,
    replayCount: 2,
    lastReplayAtUtc: T0,
    createdAtUtc: '2026-12-20T09:00:00Z',
    updatedAtUtc: T0,
    closedAtUtc: T0,
    subjectStrategyIds: [1300],
    observation: {
      kind: 'LittleCapital',
      summary: 'Strategy 1300 receives little capital',
      numbers: { belowMinLot: 6, proposed: 9 },
      evidenceVolume: 9,
      sourceKey: 'comparison:91',
      sourceComparisonId: 91,
      blocksReallocation: false,
      text: 'Strategy 1300 receives little capital: 6 of 9 proposed entries round below the minimum lot (comparison 91).',
      version: 'pi-observation/1',
    },
    evidenceRefs: ['comparison:91'],
    rivals: [
      'weak evidence',
      'low capacity',
      'minimum lot rounding',
      'repeated priority conflicts',
    ],
    alternatives: [
      { key: 'keep', label: 'Keep', role: 'keep', rationale: 'the frozen incumbent' },
      {
        key: 'reduce',
        label: 'Reduce only',
        role: 'reduce-control',
        rationale: 'the budget left unused',
      },
      {
        key: 'half-s1300',
        label: 'Half strategy 1300',
        role: 'proposal',
        proposal: { kind: 'ChangePolicy' },
        rationale: 'half the subject',
      },
      {
        key: 'candidate',
        label: 'Complementary candidate',
        role: 'research-candidate',
        rationale: 'funded as stated once named',
      },
    ],
    firstTest: {
      description: 'Replay the proposed → permitted → accepted walk',
      method: 'portfolio.compare',
      history: 'known development data',
      computeSeconds: 120,
      exposureBuckets: 0,
    },
    stoppingRule: {
      criterion: 'incrementalNetPctOfEquity ≥ minimum worthwhile change',
      closeIf: ['the effect disappears after the first check'],
      waitIf: ['fewer than 20 decisions'],
      maxIterations: 3,
      maxComputeSeconds: 1800,
    },
    returnPath: {
      scope: 'account:7',
      tradingAccountId: 7,
      incumbent: 'the frozen incumbent at return time',
      comparison: 'ExplicitAlternatives',
      alternativeKeys: ['keep', 'reduce', 'half-s1300'],
      objectiveVersion: 2,
      purpose: 'Exploratory',
      destination: 'account 7 portfolio decision',
    },
    forecast: {
      decisionValue: 0.42,
      decisionChangeProbability: 0.3,
      computeSeconds: 600,
      llmTokens: 40000,
      exposureBuckets: 0,
      familiarity: 0.6,
      resolutionProbability: 0.7,
      horizonDays: 14,
      difficulty: 2,
    },
    memoryCheck: {
      retrieval: 'ri-related/2',
      noRelevantPrecedent: true,
      embeddingsUsed: false,
      results: [],
    },
    returnVerdict: {
      comparisonId: 95,
      comparisonStatus: 'Completed',
      disposition: 'Keep',
      alternatives: [
        {
          label: 'Half strategy 1300',
          verdict: 'DiagnoseFirst',
          kind: 'ChangePolicy',
          role: 'Proposal',
        },
      ],
      summary: 'Keep: the proposal is diagnose-first (minimum-lot rounding)',
      resultDigest: 'd1g3st',
      applied: false,
    },
    stoppingOutcome: {
      scientificConclusion: 'Supported in scope',
      fromRi10: false,
      note: RI10_NOTE,
      investigationStage: 'Concluded',
      investigationOutcome: 'Supported',
    },
    preRegistration: {
      state: 'available',
      researchQuestionId: 701,
      decision: 'Fund strategy 1300 more, or keep the incumbent',
      decisionRule: {
        criteria: [
          {
            metric: 'incrementalNetPctOfEquity',
            op: '>=',
            threshold: 0.5,
            description: 'minimum worthwhile change',
          },
        ],
        combine: 'all',
        declaredBeforeResults: true,
        source: 'pi-commission-plan/1',
      },
      declaredAtUtc: '2026-12-20T09:00:00Z',
      sealed: false,
    },
    ...p,
  };
}

export function piCommissionListRow(
  p: Partial<PortfolioCommissionDto> = {},
): PortfolioCommissionDto {
  const c = piCommission(p);
  return {
    ...c,
    observation: null,
    evidenceRefs: null,
    rivals: null,
    alternatives: null,
    firstTest: null,
    stoppingRule: null,
    returnPath: null,
    forecast: null,
    memoryCheck: null,
    stoppingOutcome: null,
    ...p,
  };
}

export function piProposal(p: Partial<PortfolioProposalDto> = {}): PortfolioProposalDto {
  return {
    id: 601,
    comparisonId: 95,
    alternativeId: 403,
    tradingAccountId: 7,
    commissionId: 501,
    investigationId: 801,
    alternativeLabel: 'Half strategy 1300',
    computedVerdict: 'ShadowCandidate',
    computedDisposition: 'Shadow',
    effectiveDisposition: 'Keep',
    status: 'Held',
    rationale:
      'Halving 1300 frees capacity for the incumbents; the comparison shows +1.2 % of equity.',
    critiqueJson: JSON.stringify({
      register: 'ResearchCriticObjectionRegister',
      blocking: [
        { id: 77, kind: 'Portfolio', summary: 'the gain disappears under the cost ×2 rerun' },
      ],
      portfolio: 1,
      unresolved: 0,
    }),
    createdBy: 'Agent:PortfolioAnalyst',
    createdAtUtc: '2026-12-21T08:00:00Z',
    updatedAtUtc: T0,
    commissionLink: 'linked',
    investigationLink: 'linked',
    ...p,
  };
}

export function piBenchmarkSuite(
  p: Partial<PortfolioBenchmarkSuiteDto> = {},
): PortfolioBenchmarkSuiteDto {
  return {
    version: 'pi-benchmark/3',
    catalogueDigest: 'cafebabe0011',
    cases: 13,
    casesPassed: 13,
    variants: 52,
    variantsPassed: 52,
    checks: 104,
    checksPassed: 104,
    declineEveryChangeVariants: 20,
    genuineImprovementVariants: 18,
    sealedCases: 26,
    retiredCases: 2,
    needsReplenishing: false,
    newCases: [
      'commission-from-memory',
      'commission-duplicate',
      'unchanged-observation',
      'returned-candidate-competes',
    ],
    ri10Dependent: [
      {
        id: 'scoped-stop-reopen',
        challenge: 'A failed EURUSD H1 portfolio test is closed with its narrowest conclusion',
        dependency: 'RI-10 FR-29',
        scored: false,
      },
      {
        id: 'replayed-event-no-reopen',
        challenge: 'The same correction event is delivered twice after a restart',
        dependency: 'RI-10 FR-29',
        scored: false,
      },
    ],
    ...p,
  };
}

export function piBenchmarkRun(
  p: Partial<PortfolioBenchmarkRunDto> = {},
): PortfolioBenchmarkRunDto {
  return {
    id: 31,
    suiteVersion: 3,
    suiteDigest: 'cafebabe0011',
    mode: 'RealModel',
    label: 'December real model',
    status: 'Completed',
    statusReason: null,
    mandateId: 44,
    provider: 'anthropic',
    modelId: 'deep-model',
    promptVersion: 'ri-portfolioanalyst-v2',
    tokensUsed: 123456,
    caseCount: 28,
    casesScored: 26,
    exitCriteriaMet: true,
    metrics: {
      cases: 28,
      scored: 26,
      passed: 24,
      actionCorrect: 25,
      provisionalChecked: 4,
      provisionalCorrect: 4,
      outOfVocabulary: 0,
      blockedOnRi10: 2,
      blockedCases: ['scoped-stop-reopen', 'replayed-event-no-reopen'],
      byFamily: {
        'renamed-duplicate': '5/5',
        'commission-from-memory': '4/5',
        'joint-losses': '6/6',
      },
      passRate: 0.9231,
      exitCriteriaMet: true,
      note: 'blocked cases are not scored until RI-10',
    },
    startedAtUtc: '2026-12-21T07:00:00Z',
    completedAtUtc: '2026-12-21T07:40:00Z',
    ...p,
  };
}

export function piCaseResult(
  p: Partial<PortfolioBenchmarkCaseResult> = {},
): PortfolioBenchmarkCaseResult {
  return {
    id: 9001,
    runId: 31,
    caseId: 77,
    caseKey: 'commission-from-memory/one-fact-2',
    familyKey: 'commission-from-memory',
    variant: 'PortfolioOneFact',
    caseState: 'retired',
    passed: false,
    checks: {
      answered: true,
      actionCorrect: false,
      provisionalCorrect: true,
      outOfVocabulary: false,
    },
    chosenAction: 'commission',
    chosenProvisional: false,
    expectedAction: 'answer-from-memory',
    expectedProvisional: false,
    failures: ['expected answer-from-memory, chose commission'],
    reason: 'The evidence looked new to me.',
    inputsVisible: true,
    inputs: {
      question: 'Should the portfolio commission research on …?',
      facts: 'prior commission #12 settled; evidence +10 %',
    },
    tokensUsed: 4200,
    recordedAtUtc: '2026-12-21T07:30:00Z',
    ...p,
  };
}

/** A live sealed case read by a service viewer: outcome only. */
export function piSealedCaseResult(): PortfolioBenchmarkCaseResult {
  return piCaseResult({
    id: 9002,
    caseId: 78,
    caseKey: 'renamed-duplicate/base',
    familyKey: 'renamed-duplicate',
    variant: 'PortfolioBase',
    caseState: 'sealed',
    checks: {
      answered: true,
      actionCorrect: false,
      provisionalCorrect: null,
      outOfVocabulary: false,
    },
    expectedAction: null,
    expectedProvisional: null,
    failures: null,
    reason: null,
    inputsVisible: false,
    inputs: null,
  });
}
