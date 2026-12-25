/**
 * SX-4 strategy dossier fixtures — EXACT engine shapes (feat/ri 548e89e6d). No Angular imports: the E2E mock loads this in
 * Node. Strategy #42 was admitted (v1 backfilled, v2), reviewed twice (one awaiting its mandatory response, one diagnosed
 * MechanismFailed with negative knowledge and an RI-10 stop behind a reopen trigger), and rehabilitated once (candidate #77).
 */
import type {
  StrategyAdmission,
  StrategyDiscoveryLink,
  StrategyDossier,
  StrategyIntelligenceStatus,
  StrategyRehabilitation,
  StrategyRetirement,
} from '../types/dossier.types';

export const SD_URL = 'http://test/api/v1/lascodia-trading-engine/strategy-intelligence';
const T0 = '2026-12-20T09:00:00Z';
const T1 = '2026-12-21T09:00:00Z';

export function sdStatus(p: Partial<StrategyIntelligenceStatus> = {}): StrategyIntelligenceStatus {
  return {
    platformEnabled: true,
    workerEnabled: true,
    organisationEnabled: true,
    source: 'organisation',
    strategies: 12,
    strategiesWithAdmissionRecord: 11,
    backfilledRecords: 9,
    reviewsAwaitingMandatoryResponse: 1,
    reviewsDiagnosed: 4,
    diagnosesBySituation: {
      MechanismFailed: 2,
      ExecutionDeterioration: 1,
      InsufficientEvidence: 1,
    },
    openRehabilitations: 1,
    ...p,
  };
}

export function sdAdmission(p: Partial<StrategyAdmission> = {}): StrategyAdmission {
  return {
    id: 301,
    strategyId: 42,
    version: 2,
    source: 'Research',
    sourceDetail: 'research handoff #9 (confirmation #4)',
    stage: 'Admitted',
    admittedAtUtc: '2026-06-01T00:00:00Z',
    hypothesis: 'Range compression precedes directional expansion on EURUSD H1.',
    hypothesisSource: 'research question #41',
    envelopeBasis: 'RegisteredPrediction',
    backfilled: false,
    strategyConfigHash: 'cfg-aa11',
    rehabilitationId: null,
    lineageRootStrategyId: 42,
    lineageTrialCount: 40,
    builderVersion: 'smx-admit/1',
    knownAtUtc: T0,
    evidence: { backtestRunId: 88, trades: 240 },
    gates: { deflatedSharpe: 'passed', pbo: 'passed' },
    funding: {
      basis: 'member history',
      accounts: [{ tradingAccountId: 7, lotMultiplier: 0.5, enabled: true }],
    },
    envelope: {
      basis: 'RegisteredPrediction',
      expectedNetRPerTrade: 0.06,
      perTradeSdR: 1.1,
      registeredLow: 0.02,
      registeredHigh: 0.1,
      maxDrawdownR: 8,
      minTradesToJudge: 60,
      tradesPerMonth: 12,
      evidenceTrades: 240,
      assumedCostPips: 0.9,
      meanStopDistancePips: null,
      source: 'registered prediction of handoff #9',
    },
    reopenConditions: [
      'the live mean net R per trade leaves the registered range after enough independent observations',
    ],
    evidenceGaps: [
      'funding: no account member history at the admission time — current bindings shown instead',
    ],
    // UX gaps 2026-12-23 (engine 52637aa35).
    strategyName: 'EURUSD H1 compression',
    strategySymbol: 'EURUSD',
    strategyNameState: 'named',
    evidenceTrades: 240,
    evidenceTradesReason: null,
    lineageTrialCountReason: null,
    researchHandoffId: 9,
    researchQuestionId: 41,
    discovery: null,
    ...p,
  };
}

/** The SX-1 record behind strategy #42 (dossier and admission detail). */
export function sdDiscovery(p: Partial<StrategyDiscoveryLink> = {}): StrategyDiscoveryLink {
  return {
    outcomeId: 611,
    investigationId: 802,
    questionId: 41,
    handoffId: 9,
    queue: 'Explore',
    outcomeKind: 'Supported',
    admissionId: 905,
    admissionDecision: 'Admitted',
    ...p,
  };
}

export function sdBackfilledAdmission(): StrategyAdmission {
  return sdAdmission({
    id: 300,
    version: 1,
    backfilled: true,
    source: 'Generated',
    hypothesis: null,
    hypothesisSource: 'not stated',
    envelopeBasis: 'None',
    envelope: { basis: 'None', source: 'no usable evidence' },
    evidenceTrades: null,
    evidenceTradesReason:
      'unknown: no evidence trial with a per-trade R distribution was found when the record was built — the envelope’s 0 is not a count',
    lineageTrialCount: null,
    lineageTrialCountReason:
      'unknown: the strategy’s lineage could not be read when the record was built — the inherited trial count is unknown, not zero',
    researchHandoffId: null,
    researchQuestionId: null,
  });
}

export function sdRetirement(p: Partial<StrategyRetirement> = {}): StrategyRetirement {
  return {
    id: 501,
    strategyId: 42,
    admissionRecordId: 301,
    admissionVersion: 2,
    trigger: 'EdgeDecay',
    triggerKey: 'edge-decay:42:2026-12-19',
    triggerDetail: 'edge decay: live mean −0.04R over 80 trades',
    triggeredAtUtc: T0,
    state: 'Diagnosed',
    mandatoryResponse: 'Applied',
    situation: 'MechanismFailed',
    response: 'FollowRetirementRules',
    summary: 'The mechanism failed twice on clean data and clean execution.',
    negativeKnowledge:
      'Compression on EURUSD H1 does not precede expansion out of sample (2026-H2).',
    diagnosedAtUtc: T1,
    knownAtUtc: T1,
    diagnoserVersion: 'smx-retire/1',
    executionDivergenceId: 61,
    executionRouteId: 11,
    researchStopIds: [7],
    mandatoryResponseDetail: { action: 'paused by the lifecycle', at: T0 },
    checks: [
      {
        id: 'data',
        question: 'Were the inputs correct?',
        outcome: 'passed',
        numbers: { corrections: 0 },
        detail: 'no feed correction touches the window',
      },
      {
        id: 'sample',
        question: 'Enough independent observations?',
        outcome: 'passed',
        numbers: { trades: 80, minimum: 60, independentDays: 14 },
        units: { trades: 'trades', minimum: 'trades', independentDays: 'days' },
        detail: '',
      },
      {
        id: 'range',
        question: 'Inside the registered range?',
        outcome: 'failed',
        numbers: { mean: -0.04, low: 0.02, high: 0.1 },
        detail: 'below the registered low',
      },
      {
        id: 'execution',
        question: 'Did execution move?',
        outcome: 'passed',
        numbers: { excessRatio: null, divergenceId: 640 },
        units: { excessRatio: 'ratio', divergenceId: 'id' },
        detail: 'SX-5: no material divergence',
      },
      {
        id: 'repeatedly',
        question: 'Breached repeatedly?',
        outcome: 'failed',
        numbers: { breaches: 2 },
        detail: '≥ 2 independent breaches',
      },
    ],
    claims: [
      {
        claim: 'Compression precedes expansion',
        status: 'Failed',
        evidence: 'mean −0.04R over 80 trades',
      },
      {
        claim: 'Costs as assumed',
        status: 'Survived',
        evidence: 'SX-5 divergence #61 not material',
      },
    ],
    reopenConditions: [
      {
        text: 'A distinct mechanism with a new registration',
        trigger: {
          schema: 'ri-reopen/1',
          kind: 'NewRegistration',
          subjects: ['question:41'],
          rejectedMechanism: 'compression',
        },
        stopRecordId: 7,
      },
      {
        text: 'Corrected evidence for 2026-H2',
        trigger: { schema: 'ri-reopen/1', kind: 'VerifiedRepair', subjects: ['strategy:42'] },
        stopRecordId: null,
      },
    ],
    affected: { accounts: [7], openPositions: 0 },
    dataLimits: ['MT5 reports no market depth'],
    strategyName: 'EURUSD H1 compression',
    strategySymbol: 'EURUSD',
    strategyNameState: 'named',
    ...p,
  };
}

export function sdAwaitingRetirement(): StrategyRetirement {
  return sdRetirement({
    id: 502,
    trigger: 'HealthCritical',
    state: 'AwaitingMandatoryResponse',
    mandatoryResponse: 'Pending',
    situation: null,
    response: null,
    summary: null,
    negativeKnowledge: null,
    diagnosedAtUtc: null,
    executionDivergenceId: null,
    executionRouteId: null,
    researchStopIds: null,
    checks: null,
    claims: null,
    reopenConditions: null,
    affected: null,
    dataLimits: null,
  });
}

export function sdRehabilitation(p: Partial<StrategyRehabilitation> = {}): StrategyRehabilitation {
  return {
    id: 71,
    retirementRecordId: 501,
    retiredStrategyId: 42,
    premise:
      'Gate the compression entry on the London session only, where the mechanism held in sample.',
    state: 'CandidateCreated',
    stateReason: null,
    candidateStrategyId: 77,
    evidenceBacktestRunId: null,
    candidateAdmissionRecordId: 320,
    lineageRootStrategyId: 42,
    inheritedTrialCount: 40,
    candidateConfigurationHash: 'cfg-bb22',
    proposedBy: 'owner',
    proposedByKind: 'Person',
    createdAtUtc: T1,
    updatedAtUtc: T1,
    knownAtUtc: T1,
    premiseChanges: ['Scope'],
    eligibility: [
      {
        id: 'diagnosed',
        question: 'Is the retirement diagnosed?',
        passed: true,
        detail: 'MechanismFailed',
      },
      {
        id: 'answers-reopen',
        question: 'Does the premise answer the reopen condition?',
        passed: true,
        detail: 'Scope',
      },
      {
        id: 'changes-what-trades',
        question: 'Does the premise change what trades?',
        passed: true,
        detail: 'session filter added',
      },
      {
        id: 'one-at-a-time',
        question: 'No other rehabilitation of this retirement in the lifecycle?',
        passed: true,
        detail: '',
      },
    ],
    inheritedHistory: { trials: 40 },
    candidateConfig: { sessionFilterJson: '{"sessions":["London"]}' },
    retiredStrategyName: 'EURUSD H1 compression',
    retiredStrategySymbol: 'EURUSD',
    retiredStrategyNameState: 'named',
    candidateStrategyName: 'EURUSD H1 compression · London',
    candidateStrategySymbol: 'EURUSD',
    candidateStrategyNameState: 'named',
    ...p,
  };
}

export function sdRefusedRehabilitation(): StrategyRehabilitation {
  return sdRehabilitation({
    id: 72,
    state: 'Refused',
    stateReason:
      'An identical configuration is a reactivation: the premise must change what trades.',
    candidateStrategyId: null,
    candidateAdmissionRecordId: null,
    candidateStrategyName: null,
    candidateStrategySymbol: null,
    candidateStrategyNameState: null,
    eligibility: [
      {
        id: 'diagnosed',
        question: 'Is the retirement diagnosed?',
        passed: true,
        detail: 'MechanismFailed',
      },
      {
        id: 'changes-what-trades',
        question: 'Does the premise change what trades?',
        passed: false,
        detail: 'identical configuration hash',
      },
    ],
  });
}

export function sdDossier(p: Partial<StrategyDossier> = {}): StrategyDossier {
  return {
    strategyId: 42,
    name: 'EURUSD H1 compression',
    symbol: 'EURUSD',
    timeframe: 'H1',
    lifecycleStage: 'Retired',
    status: 'Paused',
    pauseReason: 'Retired',
    admissions: [sdBackfilledAdmission(), sdAdmission()],
    retirements: [sdRetirement(), sdAwaitingRetirement()],
    rehabilitations: [sdRehabilitation()],
    rehabilitationOf: null,
    timeline: [
      {
        atUtc: '2026-06-01T00:00:00Z',
        kind: 'admission',
        id: 301,
        title: 'Admitted v2 (Research)',
        strategyId: 42,
        strategyName: 'EURUSD H1 compression',
        strategySymbol: 'EURUSD',
        strategyNameState: 'named',
      },
      {
        atUtc: T0,
        kind: 'trigger',
        id: 501,
        title: 'EdgeDecay',
        strategyId: 42,
        strategyName: 'EURUSD H1 compression',
        strategySymbol: 'EURUSD',
        strategyNameState: 'named',
      },
      {
        atUtc: T1,
        kind: 'diagnosis',
        id: 501,
        title: 'MechanismFailed → FollowRetirementRules: the mechanism failed twice',
        strategyId: 42,
        strategyName: 'EURUSD H1 compression',
        strategySymbol: 'EURUSD',
        strategyNameState: 'named',
      },
      {
        atUtc: T1,
        kind: 'rehabilitation',
        id: 71,
        title: 'CandidateCreated: London only → candidate #77',
        strategyId: 77,
        strategyName: 'EURUSD H1 compression · London',
        strategySymbol: 'EURUSD',
        strategyNameState: 'named',
      },
    ],
    asOf: null,
    discovery: sdDiscovery(),
    ...p,
  };
}

export const sdPaged = <T>(data: T[], total = data.length) => ({
  pager: {
    totalItemCount: total,
    filter: null,
    currentPage: 1,
    itemCountPerPage: 50,
    pageNo: 1,
    pageSize: 50,
  },
  data,
});
