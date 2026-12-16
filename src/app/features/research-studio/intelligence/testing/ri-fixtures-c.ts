/** Wave C (engine feat/ri-c) fixture builders — engine-shaped, no Angular, no path aliases (the E2E imports them). */
import type {
  ResearchAccountability,
  ResearchConfirmation,
  ResearchDeploymentStatus,
  ResearchHandoff,
} from '../types/ri-deploy.types';

const T0 = '2026-12-16T08:00:00Z';

export function riDeployStatus(
  over: Partial<ResearchDeploymentStatus> = {},
): ResearchDeploymentStatus {
  return {
    deploymentHalted: false,
    deploymentHaltedReason: null,
    deploymentHaltedBy: null,
    deploymentHaltedAtUtc: null,
    confirmationMinDeflatedSignificance: 0.95,
    policyCaps: {
      riskSharePct: 10,
      initialLotCap: 0.01,
      initialLotCapDays: 20,
      drawdownAutoPause: true,
      source: 'policy',
    },
    accountCaps: null,
    tradingAccountId: null,
    confirmations: { Confirmed: 1, NotConfirmed: 2 },
    handoffs: { Paper: 1 },
    activeHandoffs: [
      {
        handoffId: 7,
        strategyId: 901,
        status: 'Paper',
        liveTradingDays: 0,
        initialLotCapActive: true,
        initialLotCapDaysLeft: 20,
      },
    ],
    riskStep: 'ResearchOriginRiskCheck',
    ...over,
  };
}

export function riConfirmation(over: Partial<ResearchConfirmation> = {}): ResearchConfirmation {
  return {
    id: 5,
    registrationId: 9,
    registrationDesignHash: 'a1b2c3d4e5f60718293a',
    researchStudyId: 7,
    researchStudyRevisionId: 3,
    candidateKey: 'candidate/trees',
    symbol: 'EURUSD',
    timeframe: 'H1',
    familyKey: 'direction:intraday',
    windowFromUtc: '2025-01-01T00:00:00Z',
    windowToUtc: '2025-07-01T00:00:00Z',
    holdoutEvaluationId: 88,
    finalRunId: 44,
    agentRunId: 77,
    agentRole: 'Researcher',
    mandateId: 12,
    programmeId: 3,
    questionId: 41,
    deflatedSignificance: 0.97,
    familyTrialCount: 64,
    significanceComputationId: 7003,
    preconditions: null,
    decisionRule: { criteria: [{ label: 'brierSkillDiff', op: '>=', threshold: 0.01 }] },
    status: 'Confirmed',
    dispositionReason: 'Brier skill difference 0.014 ≥ 0.01.',
    result: null,
    reservedAtUtc: T0,
    disposedAtUtc: T0,
    ...over,
  };
}

export function riAccountability(
  over: Partial<ResearchAccountability> = {},
): ResearchAccountability {
  return {
    id: 1,
    handoffId: 7,
    strategyId: 901,
    paperTrades: 40,
    liveTrades: 0,
    observedNetRPerTrade: -0.4,
    observedMaxDrawdownR: 9,
    predictionLow: 0.05,
    predictionHigh: 0.3,
    predictionMaxDrawdownR: 6,
    minTrades: 30,
    verdict: 'Diverged',
    action: 'RetirePending',
    reason: 'Net R per trade below the predicted interval.',
    atUtc: T0,
    ...over,
  };
}

export function riHandoff(over: Partial<ResearchHandoff> = {}): ResearchHandoff {
  return {
    id: 7,
    confirmationId: 5,
    strategyId: 901,
    strategyLifecycleStage: 'Approved',
    strategyStatus: 'Paused',
    registrationId: 9,
    registrationDesignHash: 'a1b2c3d4e5f60718293a',
    holdoutEvaluationId: 88,
    questionId: 41,
    findingIds: [101],
    programmeId: 3,
    agentRunId: 77,
    agentRole: 'Researcher',
    releaseId: 15,
    bindingId: 4,
    bindingAlias: 'ri-eurusd-h1',
    initialBacktestRunId: 3300,
    scriptHash: 'sha256:feed',
    prediction: { netRPerTrade: [0.05, 0.3] },
    status: 'Paper',
    statusReason: null,
    firstPaperAtUtc: T0,
    firstLiveAtUtc: null,
    haltRequestedAtUtc: null,
    haltReason: null,
    retiredAtUtc: null,
    progression: null,
    createdAtUtc: T0,
    updatedAtUtc: T0,
    accountability: [],
    ...over,
  };
}
