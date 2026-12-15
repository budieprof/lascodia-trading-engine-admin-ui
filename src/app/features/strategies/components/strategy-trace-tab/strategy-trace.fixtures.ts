import type { StrategyTrace, StrategyTraceSignal } from './strategy-trace.types';

/** Test fixtures shaped like the engine's GET strategy/{id}/trace answer (UI4). */

const evaluation = {
  lastSignalAt: '2026-12-14T11:00:00Z',
  consecutiveEvaluationFailures: 0,
  circuitOpenedAt: null,
  scriptStatus: null,
  scriptStatusReason: null,
  scriptHeartbeatAt: null,
  latestClosedBarAt: '2026-12-14T11:00:00Z',
  missingInputs: [] as string[],
  recentChecks: [],
};

export function blockedSignal(): StrategyTraceSignal {
  return {
    id: 500,
    correlationId: 'sig-500',
    generatedAt: '2026-12-14T09:00:00Z',
    expiresAt: '2026-12-14T10:00:00Z',
    direction: 'Buy',
    symbol: 'EURUSD',
    entryPrice: 1.1,
    stopLoss: 1.09,
    takeProfit: 1.12,
    suggestedLotSize: 1,
    status: 'Expired',
    rejectionReason: null,
    tier1: [],
    tier2: [
      {
        at: '2026-12-14T09:00:05Z',
        tier: 'tier2',
        source: 'RiskChecker',
        stage: 'AccountRiskCheck',
        outcome: 'Blocked',
        passed: false,
        plainReason: 'Account 101 blocked it: Daily drawdown limit of 3% reached',
        detail: 'Daily drawdown limit of 3% reached',
        tradingAccountId: 101,
      },
    ],
    orders: [],
    verdict: {
      state: 'Blocked',
      summary:
        'Signal #500 expired without an order: every account that tried was blocked. Account 101 blocked it: Daily drawdown limit of 3% reached',
      tone: 'bad',
      at: '2026-12-14T09:00:05Z',
      signalId: 500,
      orderId: null,
      positionId: null,
    },
  };
}

export function partialFillSignal(): StrategyTraceSignal {
  return {
    id: 600,
    correlationId: 'sig-600',
    generatedAt: '2026-12-14T11:00:00Z',
    expiresAt: '2026-12-14T12:00:00Z',
    direction: 'Buy',
    symbol: 'EURUSD',
    entryPrice: 1.1,
    stopLoss: 1.09,
    takeProfit: 1.12,
    suggestedLotSize: 1,
    status: 'Executed',
    rejectionReason: null,
    tier1: [
      {
        at: '2026-12-14T11:00:01Z',
        tier: 'tier1',
        source: 'SignalOrderBridgeWorker',
        stage: 'SignalValidation',
        outcome: 'Approved',
        passed: true,
        plainReason: 'Signal validation passed.',
        detail: null,
        tradingAccountId: null,
      },
    ],
    tier2: [],
    orders: [
      {
        id: 700,
        correlationId: 'ord-700',
        tradingAccountId: 101,
        status: 'Filled',
        quantity: 1,
        filledQuantity: 1,
        filledPrice: 1.1006,
        brokerOrderId: '50001',
        rejectionReason: null,
        isPaper: false,
        isPartialFill: true,
        createdAt: '2026-12-14T11:00:02Z',
        states: [
          { at: '2026-12-14T11:00:02Z', state: 'Created', detail: 'Buy 1.0 lots', tone: 'info' },
          {
            at: '2026-12-14T11:00:05Z',
            state: 'Partially filled',
            detail: 'Deal 111: 0.4 lots at 1.1000 (0.4 of 1.0 lots)',
            tone: 'warn',
          },
          {
            at: '2026-12-14T11:00:09Z',
            state: 'Filled',
            detail: 'Deal 112: 0.6 lots at 1.1010 (1.0 of 1.0 lots)',
            tone: 'ok',
          },
        ],
        deals: [
          {
            ticket: '111',
            quantity: 0.4,
            price: 1.1,
            commission: null,
            filledAtUtc: '2026-12-14T11:00:05Z',
            isFinal: false,
          },
          {
            ticket: '112',
            quantity: 0.6,
            price: 1.101,
            commission: null,
            filledAtUtc: '2026-12-14T11:00:09Z',
            isFinal: true,
          },
        ],
        commands: [
          {
            id: 9,
            commandType: 'ReportDealHistory',
            correlationId: 'deal-review-700',
            targetInstanceId: 'ea-a',
            targetTicket: null,
            status: 'pending',
            ackResult: null,
            createdAt: '2026-12-14T11:00:20Z',
            acknowledgedAt: null,
          },
        ],
        position: {
          id: 800,
          status: 'Open',
          direction: 'Long',
          openLots: 1,
          averageEntryPrice: 1.1006,
          brokerPositionId: '50001',
          openedAt: '2026-12-14T11:00:10Z',
          closedAt: null,
          closePrice: null,
          realizedPnL: 0,
          events: [],
        },
      },
    ],
    verdict: {
      state: 'PositionOpen',
      summary:
        'Signal #600 → order #700 → position #800, open with 1.0 lots at 1.1006. It filled in 2 deal(s): 1.0 of 1.0 lots.',
      tone: 'ok',
      at: '2026-12-14T11:00:10Z',
      signalId: 600,
      orderId: 700,
      positionId: 800,
    },
  };
}

export function trace(overrides: Partial<StrategyTrace> = {}): StrategyTrace {
  const signals = overrides.signals ?? [partialFillSignal(), blockedSignal()];
  return {
    strategyId: 10,
    strategyName: 'MeanRev v5',
    symbol: 'EURUSD',
    timeframe: 'H1',
    status: 'Active',
    lifecycleStage: 'Active',
    pauseReason: null,
    isScript: false,
    generatedAtUtc: '2026-12-14T12:00:00Z',
    verdict: signals[0]?.verdict ?? {
      state: 'NoActivity',
      summary: 'No evaluation outcome, check or signal has been recorded for this strategy yet.',
      tone: 'info',
      at: null,
      signalId: null,
      orderId: null,
      positionId: null,
    },
    evaluation,
    totalSignals: signals.length,
    focusSignalId: null,
    focusOrderId: null,
    hidden: [],
    ...overrides,
    signals,
  };
}
