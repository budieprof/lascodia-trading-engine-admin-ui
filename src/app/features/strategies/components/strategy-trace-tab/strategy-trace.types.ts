/**
 * GET strategy/{id}/trace (engine UI4, `GetStrategyTraceQuery`): one strategy from its last evaluation to the
 * terminal state of its newest (or one named) signal — checks before a signal, Tier-1 / Tier-2 decisions, orders with
 * their state history, EA commands, broker deals and the resulting position. Field names mirror the engine DTOs.
 */

export type TraceTone = 'ok' | 'warn' | 'bad' | 'info';

export interface StrategyTraceVerdict {
  state: string;
  summary: string;
  tone: TraceTone;
  at: string | null;
  signalId: number | null;
  orderId: number | null;
  positionId: number | null;
}

export interface StrategyTraceCheck {
  at: string;
  /** generation (before a signal) | tier1 | tier2 | ea */
  tier: string;
  source: string;
  stage: string;
  outcome: string;
  passed: boolean;
  plainReason: string;
  detail: string | null;
  tradingAccountId: number | null;
}

export interface StrategyTraceEvaluation {
  lastSignalAt: string | null;
  consecutiveEvaluationFailures: number;
  circuitOpenedAt: string | null;
  scriptStatus: string | null;
  scriptStatusReason: string | null;
  scriptHeartbeatAt: string | null;
  latestClosedBarAt: string | null;
  missingInputs: string[];
  recentChecks: StrategyTraceCheck[];
}

export interface StrategyTraceStep {
  at: string;
  state: string;
  detail: string | null;
  tone: TraceTone;
}

export interface StrategyTraceDeal {
  ticket: string;
  quantity: number;
  price: number;
  commission: number | null;
  filledAtUtc: string;
  isFinal: boolean;
}

export interface StrategyTraceCommand {
  id: number;
  commandType: string;
  correlationId: string | null;
  targetInstanceId: string;
  targetTicket: number | null;
  /** pending | acknowledged | failed */
  status: string;
  ackResult: string | null;
  createdAt: string;
  acknowledgedAt: string | null;
}

export interface StrategyTracePosition {
  id: number;
  status: string;
  direction: string;
  openLots: number;
  averageEntryPrice: number;
  brokerPositionId: string | null;
  openedAt: string;
  closedAt: string | null;
  closePrice: number | null;
  realizedPnL: number;
  events: StrategyTraceStep[];
}

export interface StrategyTraceOrder {
  id: number;
  correlationId: string;
  tradingAccountId: number;
  status: string;
  quantity: number;
  filledQuantity: number | null;
  filledPrice: number | null;
  brokerOrderId: string | null;
  rejectionReason: string | null;
  isPaper: boolean;
  isPartialFill: boolean;
  createdAt: string;
  states: StrategyTraceStep[];
  deals: StrategyTraceDeal[];
  commands: StrategyTraceCommand[];
  position: StrategyTracePosition | null;
}

export interface StrategyTraceSignal {
  id: number;
  correlationId: string;
  generatedAt: string;
  expiresAt: string;
  direction: string;
  symbol: string;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  suggestedLotSize: number;
  status: string;
  rejectionReason: string | null;
  tier1: StrategyTraceCheck[];
  tier2: StrategyTraceCheck[];
  orders: StrategyTraceOrder[];
  verdict: StrategyTraceVerdict;
}

export interface StrategyTrace {
  strategyId: number;
  strategyName: string;
  symbol: string;
  timeframe: string;
  status: string;
  lifecycleStage: string;
  pauseReason: string | null;
  isScript: boolean;
  generatedAtUtc: string;
  verdict: StrategyTraceVerdict;
  evaluation: StrategyTraceEvaluation;
  signals: StrategyTraceSignal[];
  totalSignals: number;
  focusSignalId: number | null;
  focusOrderId: number | null;
  hidden: string[];
}

/** What to trace: the newest signals, or one signal / order of the strategy. */
export interface StrategyTraceFocus {
  signalId?: number | null;
  orderId?: number | null;
}
