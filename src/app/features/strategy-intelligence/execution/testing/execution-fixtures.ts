/**
 * SX-5 Execution Intelligence fixtures — EXACT engine shapes (feat/sx5 51ada99af). No Angular imports: the E2E mock
 * loads this in Node. The numbers reconcile exactly (Σ component excess = realised − assumed), as the engine's do.
 */
import type {
  CostReplayReport,
  DivergenceAnalysis,
  DivergencePersistence,
  ExecutionChain,
  ExecutionChainDetail,
  ExecutionDivergence,
  ExecutionDivergenceDetail,
  ExecutionDivergenceTotals,
  ExecutionHealthInput,
  ExecutionPassResult,
  ExecutionRoute,
  ExecutionRouteDetail,
  ExecutionRouteTotals,
  ExecutionStatus,
  MaterialityBars,
} from '../types/execution.types';

export const EI_URL = 'http://test/api/v1/lascodia-trading-engine/execution-intelligence';
const T0 = '2026-12-21T09:00:00Z';

export const EI_BARS: MaterialityBars = {
  excess: {
    name: 'materialExcessRatio',
    value: 0.25,
    source: 'default',
    key: 'Smx:ExecutionIntelligence:MaterialExcessRatio',
  },
  fills: {
    name: 'minFills',
    value: 40,
    source: 'organisation',
    key: 'Smx:ExecutionIntelligence:MinFillsForMateriality',
  },
  sessions: {
    name: 'minSessions',
    value: 5,
    source: 'platform',
    key: 'Smx:ExecutionIntelligence:MinSessionsForMateriality',
  },
};

export function eiStatus(p: Partial<ExecutionStatus> = {}): ExecutionStatus {
  return {
    platformEnabled: true,
    workerEnabled: true,
    enabled: true,
    source: 'organisation',
    captureEnabled: false,
    captureBreakerOpen: false,
    outboxPending: 3,
    outboxParked: 1,
    captures: 120,
    chains: 84,
    divergences: 6,
    openRoutes: 1,
    latestChainKnownAtUtc: T0,
    thresholds: EI_BARS,
    dataLimitations: [
      'MT5 reports no market depth: market impact cannot be separated from slippage.',
      'Stored ticks are kept 14 days (permanently only around High-impact releases): older decision quotes are unknown, never zero.',
    ],
    ...p,
  };
}

/** A filled market order: every stage known except the acknowledgement (capture off). */
export function eiChain(p: Partial<ExecutionChain> = {}): ExecutionChain {
  return {
    id: 501,
    orderId: 9001,
    revision: 2,
    tradingAccountId: 7,
    strategyId: 42,
    tradeSignalId: 3301,
    symbol: 'EURUSD',
    side: 'Buy',
    executionType: 'Market',
    isPaperAccount: false,
    outcome: 'Filled',
    opportunityId: 'sig:3301:acct:7',
    opportunityRecordId: 7701,
    stages: [
      {
        stage: 'decision',
        atUtc: '2026-12-20T10:00:00Z',
        price: 1.1,
        bid: null,
        ask: null,
        source: 'engine',
        note: "the strategy's decision (trade signal generated)",
      },
      {
        stage: 'quote',
        atUtc: '2026-12-20T09:59:59Z',
        price: null,
        bid: 1.09998,
        ask: 1.10002,
        source: 'TickHistory',
        note: 'the quote available at the decision',
      },
      {
        stage: 'claim',
        atUtc: '2026-12-20T10:00:01Z',
        price: null,
        bid: 1.09999,
        ask: 1.10003,
        source: 'CapturedAtClaim',
        note: "the EA's claim reached the engine (Tier 2 ran)",
      },
      {
        stage: 'submission',
        atUtc: '2026-12-20T10:00:02Z',
        price: 1.10004,
        bid: 1.1,
        ask: 1.10004,
        source: 'EaAtSend',
        note: "the EA's first OrderSend",
      },
      {
        stage: 'acknowledgement',
        atUtc: null,
        price: null,
        bid: null,
        ask: null,
        source: null,
        note: null,
      },
      {
        stage: 'fill',
        atUtc: '2026-12-20T10:00:02.400Z',
        price: 1.10007,
        bid: null,
        ask: null,
        source: null,
        note: null,
      },
    ],
    requestedLots: 1,
    filledLots: 1,
    fillCount: 1,
    requoteCount: 0,
    brokerRetcode: 10009,
    rejectionReason: null,
    decisionToClaimMs: 1000,
    decisionToSubmitMs: 2000,
    submitToAckMs: null,
    submitToFillMs: 400,
    decisionToFillMs: 2400,
    decisionQuoteAgeMs: 1000,
    realised: {
      spread: 0.00005,
      delay: 0.00002,
      slippage: 0.00003,
      commission: 0.00007,
      notApplicable: [],
      shortfall: 0.0001,
      total: 0.00017,
    },
    assumed: {
      spread: 0.00004,
      delay: 0,
      slippage: 0.00001,
      commission: 0.00007,
      notApplicable: [],
      shortfall: 0.00005,
      total: 0.00012,
    },
    excess: {
      spread: 0.00001,
      delay: 0.00002,
      slippage: 0.00002,
      commission: 0,
      notApplicable: [],
      shortfall: 0.00005,
      total: 0.00005,
    },
    commissionBasis: 'RoundTripReconciled',
    riskPerUnit: 0.002,
    pipSize: 0.0001,
    costModelKey: 'cm:v4:EURUSD:exness-real',
    evidenceBacktestRunId: 880,
    assumedLatencyMs: 0,
    clocks: {
      decision: 'engine',
      decisionQuote: 'broker tick time, received by the engine',
      claim: 'engine',
      submission: 'EA',
      fill: 'broker (deal time, converted by the EA)',
    },
    flags: ['feed:stale-decision-quote'],
    hypothetical: { note: null },
    unknowns: [
      'acknowledgement: no broker acknowledgement time (capture off, or a working order the engine only learned of later)',
    ],
    contentDigest: 'abcdef0123456789abcdef',
    builderVersion: 1,
    knownAtUtc: T0,
    ...p,
  };
}

/** A rejected order: no fill, no cost — the lots are hypothetical. */
export function eiRejectedChain(): ExecutionChain {
  return eiChain({
    id: 502,
    orderId: 9002,
    revision: 1,
    outcome: 'Rejected',
    filledLots: 0,
    fillCount: 0,
    brokerRetcode: 10006,
    rejectionReason: 'Requote limit',
    submitToFillMs: null,
    decisionToFillMs: null,
    realised: null,
    excess: null,
    hypothetical: {
      intendedLots: 1,
      intendedPrice: 1.1,
      note: 'No actual fill for these lots: kept apart as hypothetical, never charged as an execution cost.',
    },
    flags: ['execution:rejected'],
  });
}

export function eiChainDetail(p: Partial<ExecutionChainDetail> = {}): ExecutionChainDetail {
  return {
    chain: eiChain(),
    revisions: [
      { revision: 2, contentDigest: 'abcdef0123456789abcdef', knownAtUtc: T0 },
      { revision: 1, contentDigest: '0123456789abcdef012345', knownAtUtc: '2026-12-20T10:05:00Z' },
    ],
    ...p,
  };
}

const COMPONENTS = [
  {
    component: 'Spread',
    fills: 34,
    realisedMean: 0.00008,
    assumedMean: 0.00005,
    excessMean: 0.00003,
    realisedMeanR: 0.04,
    assumedMeanR: 0.025,
    realisedMeanPips: 0.8,
    assumedMeanPips: 0.5,
  },
  {
    component: 'Delay',
    fills: 34,
    realisedMean: 0.00001,
    assumedMean: 0,
    excessMean: 0.00001,
    realisedMeanR: 0.005,
    assumedMeanR: 0,
    realisedMeanPips: 0.1,
    assumedMeanPips: 0,
  },
  {
    component: 'Slippage',
    fills: 34,
    realisedMean: 0.00004,
    assumedMean: 0.00002,
    excessMean: 0.00002,
    realisedMeanR: 0.02,
    assumedMeanR: 0.01,
    realisedMeanPips: 0.4,
    assumedMeanPips: 0.2,
  },
  {
    component: 'Commission',
    fills: 34,
    realisedMean: 0.00012,
    assumedMean: 0.00008,
    excessMean: 0.00004,
    realisedMeanR: 0.06,
    assumedMeanR: 0.04,
    realisedMeanPips: 1.2,
    assumedMeanPips: 0.8,
  },
];
const RATES = [
  { component: 'Rejection', count: 2, denominator: 40, rate: 0.05, assumedRate: 0 },
  { component: 'PartialFill', count: 1, denominator: 40, rate: 0.025, assumedRate: 0 },
];

/** A persistent economic change: 0.00025 realised vs 0.00015 assumed; the component excesses sum to 0.0001 exactly. */
export function eiDivergence(p: Partial<ExecutionDivergence> = {}): ExecutionDivergence {
  return {
    id: 61,
    strategyId: 42,
    symbol: 'EURUSD',
    isPaperAccount: false,
    windowFromUtc: '2026-10-22T00:00:00Z',
    windowToUtc: '2026-12-21T00:00:00Z',
    fills: 34,
    sessions: 9,
    decisions: 40,
    rejections: 2,
    partialFills: 1,
    realisedCostPerFill: 0.00025,
    assumedCostPerFill: 0.00015,
    excessRatio: 0.6667,
    material: true,
    persistent: true,
    classification: 'EconomicChange',
    dominantComponent: 'Commission',
    components: {
      components: COMPONENTS,
      rates: RATES,
      feedFlaggedExcessShare: 0.1,
      exactlyReconciled: true,
    },
    evidence: {
      chainIds: [501, 503],
      costModelKeys: ['cm:v4:EURUSD:exness-real'],
      fills: 37,
      comparableFills: 34,
      medianDecisionToSubmitMs: 1800,
      assumedLatencyMs: 0,
      chainOrderIds: [9001, 9003],
      thresholds: EI_BARS,
    },
    limitations: ['MT5 reports no market depth: market impact cannot be separated from slippage.'],
    reason:
      'Realised cost exceeds the assumption by 66.7 % over 34 fills in 9 sessions, dominated by Commission, with a clean feed and normal latency — trading got more expensive.',
    routeId: 11,
    analyzerVersion: 1,
    knownAtUtc: T0,
    thresholds: EI_BARS,
    chainOrderIds: [9001, 9003],
    // Gaps round 2: both chains share one account, one signal and one regime classification (the SX-2 record key).
    tradingAccountId: 7,
    tradingAccountIds: [7],
    tradeSignalId: 3101,
    tradeSignalIds: [3101],
    classificationKey: 'EURUSD|H1|7781',
    classificationKeys: ['EURUSD|H1|7781'],
    ...p,
  };
}

export function eiRoute(p: Partial<ExecutionRoute> = {}): ExecutionRoute {
  return {
    id: 11,
    strategyId: 42,
    symbol: 'EURUSD',
    isPaperAccount: false,
    classification: 'EconomicChange',
    fingerprint: '42|EURUSD|live|EconomicChange',
    state: 'Routed',
    firstDivergenceId: 58,
    lastDivergenceId: 61,
    researchQuestionId: 141,
    investigationId: 221,
    programmeId: 9,
    stopRecordId: null,
    reopenCount: 0,
    lastReopenEventKey: null,
    lastReopenDecision: null,
    evidence: null,
    createdAtUtc: '2026-12-15T00:00:00Z',
    updatedAtUtc: T0,
    stoppedAtUtc: null,
    knownAtUtc: T0,
    ...p,
  };
}

export function eiDivergenceDetail(
  p: Partial<ExecutionDivergenceDetail> = {},
): ExecutionDivergenceDetail {
  return { divergence: eiDivergence(), route: eiRoute(), ...p };
}

/** The live decomposition (same numbers as the stored divergence, with the 95 % interval). */
export function eiAnalysis(p: Partial<DivergenceAnalysis> = {}): DivergenceAnalysis {
  return {
    strategyId: 42,
    symbol: 'EURUSD',
    isPaperAccount: false,
    windowFromUtc: '2026-10-22T00:00:00Z',
    windowToUtc: '2026-12-21T00:00:00Z',
    decisions: 40,
    fills: 37,
    comparableFills: 34,
    sessions: 9,
    rejections: 2,
    partialFills: 1,
    realisedCostPerFill: 0.00025,
    assumedCostPerFill: 0.00015,
    excessRatio: 0.6667,
    material: true,
    persistent: true,
    classification: 'EconomicChange',
    dominant: 'Commission',
    components: COMPONENTS,
    rates: RATES,
    feedFlaggedExcessShare: 0.1,
    medianDecisionToSubmitMs: 1800,
    assumedLatencyMs: 0,
    chainIds: [501, 503],
    costModelKeys: ['cm:v4:EURUSD:exness-real'],
    limitations: ['MT5 reports no market depth: market impact cannot be separated from slippage.'],
    reason:
      'Realised cost exceeds the assumption by 66.7 % over 34 fills in 9 sessions, dominated by Commission.',
    excessRatioLower: 0.41,
    excessRatioUpper: 0.92,
    exactlyReconciled: true,
    routable: true,
    bars: EI_BARS,
    chainOrderIds: [9001, 9003],
    ...p,
  };
}

export function eiHealthInput(p: Partial<ExecutionHealthInput> = {}): ExecutionHealthInput {
  return {
    strategyId: 42,
    symbol: 'EURUSD',
    isPaperAccount: false,
    classification: 'EconomicChange',
    material: true,
    persistent: true,
    excessRatio: 0.6667,
    dominant: 'Commission',
    divergenceId: 61,
    routeId: 11,
    investigationId: 221,
    routeState: 'Routed',
    knownAtUtc: T0,
    executionDeterioration: true,
    brokenInput: false,
    ...p,
  };
}

/** The vision's cost-only case: net change −0.12 R = −(0.05 + 0.01 + 0.02 + 0.04). */
export function eiReplay(p: Partial<CostReplayReport> = {}): CostReplayReport {
  return {
    strategyId: 42,
    symbol: 'EURUSD',
    fromUtc: '2026-10-22T00:00:00Z',
    toUtc: '2026-12-21T00:00:00Z',
    earlierSource: 'The research cost assumption',
    updatedSource: 'Realised execution costs',
    earlierKeys: ['cm:v4:EURUSD:exness-real'],
    updatedKeys: [],
    replay: {
      earlier: {
        label: 'The research cost assumption',
        decisions: 120,
        gross: 14.4,
        cost: 9.6,
        net: 4.8,
        costByComponent: { Spread: 4, Delay: 0, Slippage: 1.6, Commission: 4 },
      },
      updated: {
        label: 'Realised execution costs',
        decisions: 120,
        gross: 14.4,
        cost: 9.72,
        net: 4.68,
        costByComponent: { Spread: 4.05, Delay: 0.01, Slippage: 1.62, Commission: 4.04 },
      },
      netChange: -0.12,
      costChange: 0.12,
      components: [
        { component: 'Spread', earlier: 4, updated: 4.05, delta: 0.05, shareOfNetChange: 0.4167 },
        { component: 'Delay', earlier: 0, updated: 0.01, delta: 0.01, shareOfNetChange: 0.0833 },
        {
          component: 'Slippage',
          earlier: 1.6,
          updated: 1.62,
          delta: 0.02,
          shareOfNetChange: 0.1667,
        },
        {
          component: 'Commission',
          earlier: 4,
          updated: 4.04,
          delta: 0.04,
          shareOfNetChange: 0.3333,
        },
      ],
      exactlyDecomposed: true,
      excludedDecisions: ['order 9002: rejected (no actual fill)'],
      limitations: [
        'A fixed list of completed trades cannot measure which trades different fills would have produced.',
      ],
    },
    unit: 'R',
    chainsConsidered: 122,
    notes: ['Gross results held fixed: side × (exit − decision mid) / R.'],
    ...p,
  };
}

export function eiPassResult(p: Partial<ExecutionPassResult> = {}): ExecutionPassResult {
  return {
    capturesRecorded: 4,
    chains: { examined: 20, written: 3, unchanged: 17 },
    divergences: { analysed: 2, written: 1, routed: 1, stopped: 0, reopened: 0 },
    total: 8,
    ...p,
  };
}

// ── UX gaps 2026-12-23 (engine 52637aa35): totals, routes/{id}, persistence, pip size, backlog age ──

/** The engine's `persistence` for a row judged on the fixture bars (34 comparable fills < 40: the fills bar decided). */
export function eiPersistence(p: Partial<DivergencePersistence> = {}): DivergencePersistence {
  return {
    persistent: false,
    comparableFills: 34,
    minFills: 40,
    fillsMet: false,
    sessions: 9,
    minSessions: 5,
    sessionsMet: true,
    decidedBy: ['minFills'],
    ratesOverride: false,
    ...p,
  };
}

/** `totals` of `divergences/list` over every row the filters select (never the page). */
export function eiDivergenceTotals(
  p: Partial<ExecutionDivergenceTotals> = {},
): ExecutionDivergenceTotals {
  return {
    total: 7,
    byClassification: {
      WithinAssumption: 3,
      InsufficientEvidence: 1,
      EconomicChange: 2,
      FeedDefect: 1,
      ExecutionDefect: 0,
    },
    material: 3,
    persistent: 4,
    ...p,
  };
}

/** `totals` of `routes/list`. */
export function eiRouteTotals(p: Partial<ExecutionRouteTotals> = {}): ExecutionRouteTotals {
  return {
    total: 3,
    byState: { Pending: 0, Routed: 2, Stopped: 1 },
    byClassification: {
      WithinAssumption: 0,
      InsufficientEvidence: 0,
      EconomicChange: 2,
      FeedDefect: 1,
      ExecutionDefect: 0,
    },
    ...p,
  };
}

/** `GET routes/{id}`: the route with the divergences it carried. */
export function eiRouteDetail(p: Partial<ExecutionRouteDetail> = {}): ExecutionRouteDetail {
  return {
    route: eiRoute(),
    firstDivergence: eiDivergence({ id: 58 }),
    lastDivergence: eiDivergence(),
    ...p,
  };
}

/** A paged answer with `totals` (`SmxPagedData`). */
export function eiPagedWithTotals<T, TT>(
  data: T[],
  totals: TT,
  total = data.length,
  currentPage = 1,
  itemCountPerPage = 50,
) {
  return { pager: { currentPage, itemCountPerPage, totalItemCount: total }, data, totals };
}
