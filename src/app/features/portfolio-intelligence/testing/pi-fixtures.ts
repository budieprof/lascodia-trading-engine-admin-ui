/**
 * Portfolio Intelligence fixtures — EXACT engine shapes (PI-1 feat/ri d9b92af83, PI-2 final on feat/ri 7e32901e7) for the
 * component specs (HttpTestingController) and the Playwright E2E (mocked engine). No Angular imports: the E2E loads
 * this file in Node.
 */
import type {
  PortfolioAlternativeDto,
  PortfolioAttributionDto,
  PortfolioComparisonDto,
  PortfolioDivergenceDto,
} from '../types/pi-compare.types';
import type {
  AccountCostModelView,
  AccountObjectiveDocument,
  AccountObjectiveView,
  AccountOpportunitiesDto,
  AccountReconciliationDto,
  AccountRuleSetView,
  AccountRulesDto,
  AccountTimelineView,
  OpportunityRecordView,
  PortfolioAccountSummaryDto,
  PortfolioIntelligencePauseStatusDto,
  PortfolioIntelligenceStatusDto,
  PortfolioListTotals,
  PortfolioStatisticDto,
  TimelineDayView,
} from '../types/pi.types';

export const PI_URL = 'http://test/api/v1/lascodia-trading-engine/portfolio-intelligence';

export const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
export const refused = (message: string, responseCode: string) => ({
  data: null,
  status: false,
  message,
  responseCode,
});
export const paged = <T>(
  data: T[],
  total = data.length,
  currentPage = 1,
  itemCountPerPage = 20,
) => ({
  pager: {
    totalItemCount: total,
    filter: null,
    currentPage,
    itemCountPerPage,
    pageNo: currentPage,
    pageSize: itemCountPerPage,
  },
  data,
});

/** The engine's `totals` (contract §15): counted over the whole filtered list. */
export function piTotals(p: Partial<PortfolioListTotals> = {}): PortfolioListTotals {
  return {
    total: 0,
    scope: 'filtered',
    byStatus: null,
    byKind: null,
    byDisposition: null,
    byFailureKind: null,
    byCurrency: null,
    flags: null,
    ...p,
  };
}

/** A `PortfolioListPage` (contract §15): `paged(...)` plus the engine's totals (`total` defaults to the pager's). */
export const listPage = <T>(
  data: T[],
  totals: Partial<PortfolioListTotals> = {},
  total = totals.total ?? data.length,
  currentPage = 1,
  itemCountPerPage = 20,
) => ({
  ...paged(data, total, currentPage, itemCountPerPage),
  totals: piTotals({ ...totals, total }),
});

/** `GET pause-status` (contract §1); running by default. */
export function piPauseStatus(
  p: Partial<PortfolioIntelligencePauseStatusDto> = {},
): PortfolioIntelligencePauseStatusDto {
  return {
    paused: false,
    scope: null,
    tenantPaused: false,
    tenantPausedAtUtc: null,
    globalPaused: false,
    globalPausedAtUtc: null,
    readAtUtc: '2026-12-17T08:00:00Z',
    note: 'Capture keeps running while paused; queued work waits.',
    ...p,
  };
}

/** One `GET accounts/summary` row (contract §2). */
export function piAccountSummary(
  p: Partial<PortfolioAccountSummaryDto> = {},
): PortfolioAccountSummaryDto {
  return {
    tradingAccountId: 7,
    accountName: 'Exness Real9',
    brokerName: 'Exness',
    brokerServer: 'Exness-MT5Real9',
    accountType: 'Real',
    isPaper: false,
    isActive: true,
    currency: 'USD',
    balance: 10_000,
    equity: 10_120.5,
    lastSyncedAtUtc: '2026-12-17T07:59:00Z',
    objectiveVersion: 2,
    objectivePurpose: 'Grow the account while keeping the daily loss inside the prop rules',
    ruleSetVersion: 1,
    timelineFirstDay: '2026-11-01',
    timelineLastClosedDay: '2026-12-16',
    timelineLastBuiltAtUtc: '2026-12-16T22:05:00Z',
    reconciliationStatus: 'Reconciled',
    reconciliationComputedAtUtc: '2026-12-16T22:10:00Z',
    comparisonsTotal: 4,
    comparisonsOpen: 1,
    comparisonsStale: 0,
    decisionsTotal: 3,
    decisionsOpen: 2,
    applicationsOpen: 0,
    allocationManaged: false,
    authorityLevel: 'P2',
    authorityEvaluatedAtUtc: '2026-12-16T23:00:00Z',
    ...p,
  };
}

export const settle = () => new Promise((r) => setTimeout(r, 0));

/** Types into an input/textarea/select the way a person does (value + input/change events). */
export function typeInto(el: Element | null, value: string): void {
  if (!el) throw new Error('typeInto: element not found');
  const field = el as HTMLInputElement;
  field.value = value;
  field.dispatchEvent(new Event('input'));
  field.dispatchEvent(new Event('change'));
}

const T0 = '2026-12-16T22:00:00Z';

export function piObjectiveDocument(
  p: Partial<AccountObjectiveDocument> = {},
): AccountObjectiveDocument {
  return {
    purpose: 'preserve drawdown buffer',
    scope: { strategyIds: [], symbols: [], currencies: [], allBoundMembers: true },
    hardConstraints: {
      riskProfileId: 3,
      riskProfileName: 'Conservative',
      maxDailyDrawdownPct: 3,
      maxTotalDrawdownPct: 10,
      maxRiskPerTradePct: 1,
      maxOpenPositions: 5,
      maxDailyTrades: null,
      maxLotSizePerTrade: 2,
      maxSymbolExposurePct: null,
      maxTotalExposurePct: null,
      minMarginLevelPct: 200,
      maxAbsoluteDailyLoss: 500,
      minEquityFloor: null,
    },
    evaluation: {
      incumbentPolicyRef: 'current',
      primaryMeasure: 'net',
      horizonTradingDays: 60,
      minimumWorthwhileChangePctOfEquity: 0.5,
      acceptableUncertainty: 0.2,
      clock: 'NewYork1700',
    },
    changeAllowance: {
      maxChangesPerHorizon: 1,
      maxTurnoverPctPerChange: 25,
      eligibleActions: ['simulate', 'shadow'],
      maxLevel: 'P0',
    },
    failureBehaviour: {
      onStaleEvidence: 'defer',
      onChangedBinding: 'recompute',
      onFeedFailure: 'keep',
      onExternalPositions: 'label',
      onOutOfBounds: 'revert',
      onMissingRule: 'incomplete',
    },
    ...p,
  };
}

export function piObjective(p: Partial<AccountObjectiveView> = {}): AccountObjectiveView {
  return {
    id: 11,
    tradingAccountId: 7,
    version: 2,
    document: piObjectiveDocument(),
    source: 'DerivedDefault',
    documentHash: 'abc123',
    effectiveFromUtc: '2026-12-15T10:00:00Z',
    supersededAtUtc: null,
    changedBy: 'system:in-process',
    changeReason: 'risk profile changed: re-derived',
    persisted: true,
    ...p,
  };
}

export function piRuleSet(p: Partial<AccountRuleSetView> = {}): AccountRuleSetView {
  return {
    id: 21,
    tradingAccountId: 7,
    version: 1,
    rules: {
      trailingLoss: null,
      dailyReset: { localTime: '17:00', zoneId: 'America/New_York' },
      maxDailyLossPct: 3,
      maxDailyLossAmount: 500,
      dailyLossReference: 'Balance',
      maxTotalLossPct: 10,
      tradingWindows: [],
      weekendHoldingAllowed: null,
      undeclaredRules: ['trailingLoss'],
      notes: ['derived from the risk profile'],
    },
    clockZoneId: 'America/New_York',
    source: 'DerivedDefault',
    sourceRef: null,
    documentHash: 'r1',
    effectiveFromUtc: '2026-12-15T10:00:00Z',
    supersededAtUtc: null,
    persisted: true,
    ...p,
  };
}

export function piRules(p: Partial<AccountRulesDto> = {}): AccountRulesDto {
  const current = piRuleSet();
  return { current, history: [current], ...p };
}

export function piDay(p: Partial<TimelineDayView> = {}): TimelineDayView {
  return {
    day: '2026-12-15T00:00:00Z',
    fromUtc: '2026-12-14T22:00:00Z',
    toUtc: '2026-12-15T22:00:00Z',
    isClosed: true,
    balance: 10_000,
    equity: 10_050,
    marginUsed: 400,
    netResult: 50,
    commission: -7,
    swap: -1.2,
    cashFlow: 0,
    openPositions: 2,
    positionsOpened: 1,
    positionsClosed: 1,
    opportunities: { eligible: 4, rejected: 1, blocked: 2, submitted: 1, filled: 1 },
    allocation: { intendedLots: 1, permittedLots: 0.6, realisedLots: 0.5 },
    exposure: [
      { currency: 'EUR', net: 50_000 },
      { currency: 'USD', net: -50_000 },
    ],
    refusals: { 'tier1.spread': 1, 'capacity.max_open': 2 },
    memberVersionIds: [31],
    availability: {
      balances: 'Observed',
      riskSnapshots: 'Observed',
      opportunities: 'Observed',
      members: { '31': 'Observed' },
    },
    objectiveVersion: 2,
    ruleSetVersion: 1,
    ...p,
  };
}

export function piTimeline(p: Partial<AccountTimelineView> = {}): AccountTimelineView {
  return {
    tradingAccountId: 7,
    currency: 'USD',
    clock: 'NewYork1700',
    clockDescription: 'New York trading day (17:00 America/New_York roll, DST-aware)',
    fromUtc: '2026-12-13T22:00:00Z',
    toUtc: T0,
    objectiveVersion: 2,
    costModel: piCostModel(),
    members: [
      {
        id: 31,
        strategyId: 1208,
        bindingId: 5,
        revision: 'r3',
        lotMultiplier: 1,
        bindingEnabled: true,
        strategyStatus: 'Active',
        modelId: null,
        symbol: 'EURUSD',
        timeframe: 'H1',
        validFromUtc: '2026-12-01T00:00:00Z',
        validToUtc: null,
      },
    ],
    days: [
      piDay({ day: '2026-12-14T00:00:00Z', equity: 10_100, balance: 10_000 }),
      piDay({
        day: '2026-12-15T00:00:00Z',
        equity: null,
        balance: null,
        marginUsed: null,
        availability: {
          balances: 'FeedUnavailable',
          riskSnapshots: 'FeedUnavailable',
          opportunities: 'Observed',
          members: {},
        },
      }),
      piDay({ day: '2026-12-16T00:00:00Z', equity: 9_595, balance: 9_700 }),
    ],
    notes: [
      'Refusals before 2026-12-14 are counted from SignalAccountAttempt rows (before capture).',
    ],
    ...p,
  };
}

export function piOpportunity(p: Partial<OpportunityRecordView> = {}): OpportunityRecordView {
  return {
    id: 101,
    opportunityId: 'sig:900:acct:7',
    tradingAccountId: 7,
    strategyId: 1208,
    tradeSignalId: 900,
    orderId: null,
    stage: 'Blocked',
    mode: 'Live',
    origin: 'Captured',
    site: 'Allocation',
    decisionAtUtc: '2026-12-16T09:30:00Z',
    reasonKey: 'capacity.max_open',
    reason: 'Max open positions reached (5)',
    symbol: 'EURUSD',
    direction: 'Buy',
    intendedLots: 1,
    permittedLots: 0,
    realisedLots: null,
    ...p,
  };
}

export function piOpportunities(p: Partial<AccountOpportunitiesDto> = {}): AccountOpportunitiesDto {
  return {
    coverage: {
      tradingAccountId: 7,
      fromUtc: '2026-12-09T00:00:00Z',
      toUtc: T0,
      captureFirstSeenUtc: '2026-12-11T00:00:00Z',
      complete: false,
      gaps: [
        {
          fromUtc: '2026-12-09T00:00:00Z',
          toUtc: '2026-12-11T00:00:00Z',
          kind: 'BeforeCapture',
          reason:
            'Opportunity capture started 2026-12-11 — history before it is unavailable, not zero.',
        },
      ],
      pendingOutboxRows: 3,
    },
    records: [
      piOpportunity(),
      piOpportunity({
        id: 102,
        stage: 'Rejected',
        site: 'SignalValidator',
        reasonKey: 'tier1.spread',
        reason: 'Spread above the limit',
        symbol: 'GBPUSD',
        strategyId: 1300,
      }),
      piOpportunity({
        id: 103,
        stage: 'Filled',
        site: 'ExecutionReport',
        reasonKey: null,
        reason: null,
        realisedLots: 0.5,
        orderId: 77,
      }),
    ],
    truncated: false,
    ...p,
  };
}

export function piCostModel(p: Partial<AccountCostModelView> = {}): AccountCostModelView {
  return {
    tradingAccountId: 7,
    accountSwapPolicy: 'SwapFree',
    stampVersion: 4,
    members: [
      {
        strategyId: 1208,
        symbol: 'EURUSD',
        costModelKey: 'v4|venue=TargetAccount|src=acct7:SwapFree',
        description: 'cost model v4, swap from account 7 (SwapFree)',
        swapSource: 'acct7:SwapFree',
        tcaPriced: true,
        commission: 'PerLotRoundTrip:7',
        evidenceKey: 'v4|venue=TargetAccount|src=acct7:SwapFree',
        matchesEvidenceKey: true,
      },
      {
        strategyId: 1300,
        symbol: 'GBPUSD',
        costModelKey: 'v4|venue=TargetAccount|src=acct7:SwapFree',
        description: 'cost model v4, swap from account 7 (SwapFree)',
        swapSource: 'acct7:SwapFree',
        tcaPriced: false,
        commission: 'PerLotRoundTrip:7',
        evidenceKey: 'v4|venue=TargetAccount|src=acct27:Standard',
        matchesEvidenceKey: false,
      },
    ],
    digest: 'd1g3st',
    resolvedAtUtc: T0,
    ...p,
  };
}

export function piReconciliation(
  p: Partial<AccountReconciliationDto> = {},
): AccountReconciliationDto {
  return {
    stored: true,
    id: 55,
    report: {
      tradingAccountId: 7,
      fromUtc: '2026-11-01T00:00:00Z',
      toUtc: T0,
      currency: 'USD',
      status: 'Unreconciled',
      objectiveVersion: 2,
      tolerancePct: 0.5,
      months: [
        {
          monthStartUtc: '2026-11-01T00:00:00Z',
          openingBalance: 10_000,
          closingBalance: 10_200,
          actualChange: 200,
          expectedChange: 200,
          tradingNetResult: 200,
          cashFlows: 0,
          difference: 0,
          tolerance: 1,
          withinTolerance: true,
          note: null,
        },
        {
          monthStartUtc: '2026-12-01T00:00:00Z',
          openingBalance: 10_200,
          closingBalance: 9_700,
          actualChange: -500,
          expectedChange: -450,
          tradingNetResult: -450,
          cashFlows: 0,
          difference: -50,
          tolerance: 2.25,
          withinTolerance: false,
          note: 'outside tolerance',
        },
      ],
      differences: [
        {
          fromUtc: '2026-12-01T00:00:00Z',
          toUtc: T0,
          amount: -50,
          kind: 'unexplained',
          detail: 'balance change -500.00 vs ledger -450.00',
        },
      ],
      trades: [
        {
          positionId: 501,
          orderId: 77,
          tradeSignalId: 900,
          strategyId: 1208,
          symbol: 'EURUSD',
          closedAtUtc: '2026-12-10T12:00:00Z',
          netResult: -450,
          matched: true,
          label: null,
        },
        {
          positionId: 502,
          orderId: null,
          tradeSignalId: null,
          strategyId: null,
          symbol: 'XAUUSD',
          closedAtUtc: '2026-12-12T12:00:00Z',
          netResult: 0,
          matched: false,
          label: 'external position: opened at the broker, no engine order',
        },
      ],
      missingOpportunityPeriods: [
        {
          fromUtc: '2026-11-01T00:00:00Z',
          toUtc: '2026-12-11T00:00:00Z',
          kind: 'BeforeCapture',
          reason: 'before opportunity capture started',
        },
      ],
      ledgerSelfCheck: true,
      inputDigest: 'in-d1g',
      computedAtUtc: T0,
    },
    ...p,
  };
}

export function piStatistic(p: Partial<PortfolioStatisticDto> = {}): PortfolioStatisticDto {
  return {
    id: 301,
    tradingAccountId: 7,
    comparisonId: null,
    name: 'account daily net result',
    value: 120.5,
    population: 'account 7 trading days',
    denominator: 'trading days observed',
    denominatorCount: 20,
    units: 'account currency',
    currency: 'USD',
    clock: 'NewYork1700',
    clockDescription: 'New York trading day (17:00 America/New_York roll, DST-aware)',
    missingTreatment: 'Excluded',
    windowFromUtc: '2026-11-01T00:00:00Z',
    windowToUtc: '2026-12-01T00:00:00Z',
    availability: {
      availability: {
        observed: 20,
        genuineZero: 2,
        feedUnavailable: 1,
        strategyDisabled: 0,
        notYetExisting: 0,
        beforeCapture: 1,
      },
      refusal: null,
    },
    objectiveVersion: 2,
    computationId: null,
    computedAtUtc: T0,
    ...p,
  };
}

export function piStatus(
  p: Partial<PortfolioIntelligenceStatusDto> = {},
): PortfolioIntelligenceStatusDto {
  return {
    enabled: true,
    captureEnabled: true,
    captureBreakerOpen: false,
    captureBudgetMs: 1,
    captureFirstSeenUtc: '2026-12-11T00:00:00Z',
    outboxPending: 2,
    outboxParked: 0,
    oldestPendingStagedUtc: '2026-12-16T21:59:00Z',
    records: 1234,
    accountsWithTimeline: 3,
    lastTimelineBuildUtc: '2026-12-16T21:30:00Z',
    ...p,
  };
}

// ── PI-2 ──

const curve = (start: number, deltas: number[]) => {
  let e = start;
  let peak = start;
  return deltas.map((d, i) => {
    e += d;
    peak = Math.max(peak, e);
    return {
      atUtc: new Date(Date.UTC(2026, 10, 1 + i * 5)).toISOString(),
      equity: e,
      balance: e,
      drawdownPct: peak > 0 ? +(((peak - e) / peak) * 100).toFixed(2) : 0,
      openPositions: 2,
      openRisk: 100,
      marginUsed: 300 + i * 10,
    };
  });
};

export function piAlternative(p: Partial<PortfolioAlternativeDto> = {}): PortfolioAlternativeDto {
  return {
    id: 401,
    ordinal: 0,
    kind: 'Keep',
    role: 'Incumbent',
    label: 'Keep (current policy)',
    definitionJson: '{}',
    fundingSourceJson: null,
    resultJson: JSON.stringify({
      startEquity: 100_000,
      endEquity: 112_000,
      net: 12_000,
      incumbentNet: 12_000,
      candidateNet: 0,
      maxDrawdown: { amount: 9_000, pct: 9 },
      costs: 800,
      peakMarginUsePct: 22,
      peakConcentration: 0.4,
      unusedBudgetShare: 0,
      opportunities: 120,
      taken: 100,
      refused: 20,
      collisions: 6,
      members: [
        { memberKey: 's1', name: 'A', net: 7_000, isCandidate: false },
        { memberKey: 's2', name: 'B', net: 5_000, isCandidate: false },
      ],
      compliance: {
        status: 'Complete',
        clockZoneId: 'America/New_York',
        dailyResetTime: '17:00',
        breaches: [],
        missing: [],
      },
      curve: curve(100_000, [3000, -2000, 5000, 6000]),
    }),
    netResult: 12_000,
    incumbentNet: 12_000,
    candidateNet: 0,
    maxDrawdownPct: 9,
    ruledOutByConstraint: null,
    evidenceRejected: false,
    ...p,
  };
}

export function piComparison(p: Partial<PortfolioComparisonDto> = {}): PortfolioComparisonDto {
  return {
    id: 91,
    kind: 'WhatDidThisAdd',
    entryPoint: 'Strategy',
    status: 'Completed',
    tradingAccountId: 7,
    portfolioBacktestRunId: null,
    subjectStrategyId: 3,
    objectiveVersion: 2,
    rulesVersion: 1,
    startStateDigest: 'f00dfeed',
    startStateJson: JSON.stringify({ currency: 'USD', cash: 100_000 }),
    windowFromUtc: '2025-12-01T00:00:00Z',
    windowToUtc: '2026-12-01T00:00:00Z',
    costModelKey: 'v4|venue=TargetAccount|src=acct7:SwapFree',
    costModelIsAccounts: true,
    informationCutoffUtc: '2026-12-16T00:00:00Z',
    simulator: 'StoredPrediction',
    simulatorJson: null,
    trialFamilyKey: 'portfolio-compare:acct7',
    trialCount: 2,
    freshnessJson: JSON.stringify({
      looks: [
        {
          symbol: 'EURUSD',
          timeframe: 'H1',
          purpose: 'Development',
          allowed: true,
          reason: 'fresh',
        },
      ],
      reused: ['EURUSD H1 2026-05 strategy-backtest: Touched'],
      label: 'Exploratory',
      note: 'observations before the information cut-off are reused development history: exploratory evidence',
    }),
    evidenceLabel: 'Exploratory',
    residualsJson: null,
    unreconstructableJson: JSON.stringify([
      { what: 'sig:812:acct:7', why: 'rejected entry: outcome not observable', blocking: false },
    ]),
    uncertaintyJson: JSON.stringify({
      perAlternative: {
        '1': {
          alternative: 'Reduce and leave unused',
          paired: {
            clock: 'NewYork1700',
            blocks: 50,
            blockLength: 5,
            total: -1300,
            paired: {
              computationId: 9,
              result: {
                meanDifference: -5.2,
                low: -12,
                high: 1.5,
                intervalIncludesZero: true,
                method: 'moving-block bootstrap',
              },
            },
            largestBlockShare: 0.3,
            oneBlockExplains: false,
          },
          episodes: { count: 12, provisional: true, note: 'fewer than 20 independent episodes' },
          costSensitivity: [
            {
              multiplier: 1.5,
              keepNet: 11_000,
              alternativeNet: 9_800,
              difference: -1_200,
              sameSignAsBase: true,
            },
          ],
        },
        '2': {
          alternative: 'Fund C, C first',
          paired: {
            clock: 'NewYork1700',
            blocks: 50,
            blockLength: 5,
            total: -800,
            paired: {
              result: { meanDifference: -3.1, low: -9, high: 2.2, intervalIncludesZero: true },
            },
          },
          episodes: { count: 9, provisional: true },
        },
      },
      statistics: [
        {
          alternative: 'Reduce and leave unused',
          comparable: true,
          declaration: { units: 'account currency', clock: 'NewYork1700', denominator: 'account' },
        },
        {
          alternative: 'Fund C, C first',
          comparable: false,
          refusalReason:
            'Refused: account net result: Keep and account net result: Fund C cannot be compared — clock: UTC day vs New York trading day.',
          mismatches: ['clock'],
        },
      ],
    }),
    complianceJson: null,
    decisionJson: JSON.stringify({
      disposition: 'Keep',
      summary: 'Keep the incumbent: funding C cost the account $800.',
      reasons: ['C earned 4,800.00 but the incumbents earned 5,600.00 less'],
      claims: [
        {
          claim: 'C diversifies',
          alternative: 'Fund C, C first',
          stands: false,
          reason: 'drawdown not better than the reduce control',
        },
      ],
      alternatives: [],
      withdrawnConclusions: [],
    }),
    requestJson: JSON.stringify({ subjectStrategyIds: [3] }),
    requestedByKind: 'Person',
    requestedById: 'Person:1',
    queuedAtUtc: '2026-12-16T10:00:00Z',
    startedAtUtc: '2026-12-16T10:00:05Z',
    completedAtUtc: '2026-12-16T10:02:00Z',
    failureReason: null,
    attempts: 1,
    elapsedMs: 115_000,
    engineVersion: 'pi2',
    alternatives: [
      piAlternative(),
      piAlternative({
        id: 402,
        ordinal: 1,
        kind: 'ReduceLeaveUnused',
        role: 'ReduceControl',
        label: 'Reduce and leave unused',
        resultJson: JSON.stringify({
          net: 10_700,
          incumbentNet: 10_700,
          maxDrawdown: { pct: 7.4 },
          costs: 700,
          refused: 25,
          collisions: 4,
          peakConcentration: 0.38,
          unusedBudgetShare: 0.2,
          members: [{ memberKey: 's1', name: 'A', net: 6_200 }],
          curve: curve(100_000, [2500, -1500, 4300, 5400]),
        }),
        netResult: 10_700,
        incumbentNet: 10_700,
        maxDrawdownPct: 7.4,
      }),
      piAlternative({
        id: 403,
        ordinal: 2,
        kind: 'AddSubstitute',
        role: 'Proposal',
        label: 'Fund C, C first',
        resultJson: JSON.stringify({
          net: 11_200,
          incumbentNet: 6_400,
          candidateNet: 4_800,
          maxDrawdown: { pct: 7.6 },
          costs: 950,
          refused: 31,
          collisions: 11,
          peakConcentration: 0.5,
          members: [
            { memberKey: 's1', name: 'A', net: 4_000 },
            { memberKey: 's3', name: 'C', net: 4_800, isCandidate: true },
          ],
          compliance: { status: 'Incomplete', missing: ['trailing loss rule'] },
          curve: curve(100_000, [2000, -1000, 4000, 6200]),
        }),
        netResult: 11_200,
        incumbentNet: 6_400,
        candidateNet: 4_800,
        maxDrawdownPct: 7.6,
      }),
      piAlternative({
        id: 404,
        ordinal: 3,
        kind: 'Defer',
        role: 'DeferOption',
        label: 'Defer',
        resultJson: null,
        netResult: null,
        incumbentNet: null,
        candidateNet: null,
        maxDrawdownPct: null,
        ruledOutByConstraint: 'not enough independent episodes',
      }),
    ],
    ...p,
  };
}

export function piDivergence(p: Partial<PortfolioDivergenceDto> = {}): PortfolioDivergenceDto {
  return {
    id: 601,
    alternativeId: 403,
    baselineAlternativeId: 401,
    sequence: 1,
    kind: 'Displaced',
    isFirst: true,
    isFirstCollision: true,
    atUtc: '2026-03-04T13:00:00Z',
    opportunityId: 'bt:m1:t17:L',
    strategyId: 1,
    competingOrdersJson: JSON.stringify([
      {
        opportunityId: 'bt:m3:t4:L',
        memberKey: 's3',
        priorityRankInAlternative: 1,
        alternativeVerdict: 'Taken',
        baselineVerdict: 'NotInPolicy',
      },
      {
        opportunityId: 'bt:m1:t17:L',
        memberKey: 's1',
        priorityRankInAlternative: 2,
        alternativeVerdict: 'Refused',
        baselineVerdict: 'Taken',
        binding: 'slots',
      },
    ]),
    availableCapacity: JSON.stringify({
      baseline: { openPositions: 4, maxPositions: 5, openRisk: 400, equity: 104_000 },
      alternative: { openPositions: 5, maxPositions: 5, openRisk: 500, equity: 103_500 },
      holders: ['bt:m3:t4:L'],
    }),
    bindingConstraint: 'slots: 5 of 5 positions open',
    displacedChainJson: JSON.stringify([
      {
        sequence: 2,
        kind: 'Admitted',
        atUtc: '2026-03-06T09:00:00Z',
        opportunityId: 'bt:m2:t9:S',
        memberKey: 's2',
        netEffect: 300,
        mechanism: 'the slot s1 held in Keep was free',
      },
    ]),
    pathsJson: JSON.stringify({
      baselineEquityAt: 104_000,
      alternativeEquityAt: 103_500,
      baselineEnd: 112_000,
      alternativeEnd: 111_200,
      endDifference: -800,
    }),
    netEffect: -1_100,
    causeSequence: null,
    label: 'C took the last slot; A’s entry was refused (slots)',
    ...p,
  };
}

export function piAttribution(p: Partial<PortfolioAttributionDto> = {}): PortfolioAttributionDto {
  return {
    id: 701,
    strategyId: 3,
    memberKey: 's3',
    recordedContribution: 4_800,
    removalEffect: -800,
    replacementEffect: 500,
    reduceControlEffect: 1_300,
    jointGroupKey: null,
    uncertainty: 650,
    uncertaintyJson: JSON.stringify({
      scope: 'candidate',
      alternative: 'Fund C, C first',
      halfWidth: 650,
      computationId: 9,
    }),
    computationId: 9,
    notesJson: JSON.stringify({
      recorded: 'C earned 4,800.00 in this alternative (its own trades only)',
    }),
    ...p,
  };
}
