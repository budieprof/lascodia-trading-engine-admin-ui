import type {
  ScriptExecutionPolicy,
  ScriptInputValues,
  StrategyAuthoringMode,
} from './scripting.types';
import type { EADiag } from './ea-selfheal.types';

// ============================================================
// Response Wrappers
// ============================================================

export interface ResponseData<T> {
  data: T | null;
  status: boolean;
  message: string | null;
  responseCode: string | null;
}

/** Engine response codes. `'00'` = success, `'-11'` = validation error, `'-14'` = not found. */
export const ResponseCode = {
  Success: '00',
  ValidationError: '-11',
  NotFound: '-14',
} as const;

export type ResponseCodeValue = (typeof ResponseCode)[keyof typeof ResponseCode];

/** Thrown by envelope-aware ApiService methods when the server returns `status: false`. */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly response: ResponseData<unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isValidation(): boolean {
    return this.code === ResponseCode.ValidationError;
  }
  get isNotFound(): boolean {
    return this.code === ResponseCode.NotFound;
  }
  /** A two-person action waiting for a second approver (contract C3.3) — accepted, not refused. */
  get isApprovalPending(): boolean {
    return this.code === '-202-approval';
  }
}

export interface Pager {
  totalItemCount: number;
  filter: any;
  currentPage: number;
  itemCountPerPage: number;
  pageNo: number;
  pageSize: number;
}

export interface PagedData<T> {
  pager: Pager;
  data: T[];
}

export interface PagerRequest {
  currentPage?: number;
  itemCountPerPage?: number;
  filter?: any;
  /**
   * Server-side sort column. Should match a DTO property name (case-insensitive
   * via the server's safelist mapping). Sent on every refetch by
   * `DataTableComponent` so sorting consults the database, not just the
   * in-memory page. The handler ignores values not in its safelist.
   */
  sortBy?: string;
  /** `'asc'` or `'desc'`. Ignored when `sortBy` is absent. */
  sortDirection?: 'asc' | 'desc';
}

// ============================================================
// Query Filter Types
// ============================================================

export interface OrderQueryFilter {
  search?: string;
  status?: string;
  orderType?: string;
  strategyId?: number;
  /** Phase-5b: per-account scope for the EA detail page. */
  tradingAccountId?: number;
}
export interface PositionQueryFilter {
  openOrderId?: number;
  symbol?: string;
  status?: string;
  isPaper?: boolean;
}
export interface StrategyQueryFilter {
  search?: string;
  status?: string;
  symbol?: string;
}
export interface TradeSignalQueryFilter {
  search?: string;
  status?: string;
  direction?: string;
  strategyId?: number;
  from?: string;
  to?: string;
}
export interface TradingAccountQueryFilter {
  brokerId?: number;
  isPaper?: boolean;
}
export interface BrokerQueryFilter {
  brokerType?: string;
}
export interface RiskProfileQueryFilter {
  search?: string;
}
export interface CurrencyPairQueryFilter {
  search?: string;
  isActive?: boolean;
}
export interface AlertQueryFilter {
  symbol?: string;
  alertType?: string;
  isActive?: boolean;
}
export interface CandleQueryFilter {
  symbol?: string;
  timeframe?: string;
  from?: string;
  to?: string;
}
export interface MLModelQueryFilter {
  symbol?: string;
  timeframe?: string;
  isActive?: boolean;
  status?: string;
  /**
   * Default: server treats absent / `true` as exclude meta-learners and MAML
   * `Symbol="ALL"` initializers from the result. Set to `false` explicitly to
   * include them — useful when inspecting cross-symbol initializers directly.
   */
  excludeMetaLearners?: boolean;
}
export interface MLTrainingRunQueryFilter {
  symbol?: string;
  timeframe?: string;
  status?: string;
}
export interface MLShadowEvaluationQueryFilter {
  symbol?: string;
  status?: string;
}
export interface BacktestRunQueryFilter {
  strategyId?: number;
  status?: string;
}
export interface WalkForwardRunQueryFilter {
  strategyId?: number;
  status?: string;
}
export interface StrategyAllocationQueryFilter {
  strategyId?: number;
}
export interface ExecutionQualityLogQueryFilter {
  symbol?: string;
  session?: string;
  strategyId?: number;
  from?: string;
  to?: string;
}
export interface DecisionLogQueryFilter {
  entityType?: string;
  entityId?: number;
  decisionType?: string;
  outcome?: string;
  from?: string;
  to?: string;
}
export interface COTReportQueryFilter {
  symbol?: string;
}
export interface RegimeSnapshotQueryFilter {
  symbol?: string;
  timeframe?: string;
  regime?: string;
}
export interface OptimizationRunQueryFilter {
  strategyId?: number;
  status?: string;
}
export interface EconomicEventQueryFilter {
  currency?: string;
  impact?: string;
  from?: string;
  to?: string;
}
export interface DrawdownSnapshotQueryFilter {
  fromDate?: string;
  toDate?: string;
  recoveryMode?: RecoveryMode;
  minDrawdownPct?: number;
}
export interface DriftReportQueryFilter {
  symbol?: string;
  detectorType?: string;
  severity?: string;
  fromDate?: string;
  toDate?: string;
  isActive?: boolean;
  unresolvedOnly?: boolean;
}

// ============================================================
// String Union Enums
// ============================================================

export type OrderType = 'Buy' | 'Sell';

export type ExecutionType = 'Market' | 'Limit' | 'Stop' | 'StopLimit';

export type OrderStatus =
  | 'Pending'
  | 'Submitted'
  | 'PartialFill'
  | 'Filled'
  | 'Cancelled'
  | 'Rejected'
  | 'Expired'
  | 'Cancelling';

export type PositionStatus = 'Open' | 'Closed' | 'Closing';

export type PositionDirection = 'Long' | 'Short';

export type TradeDirection = 'Buy' | 'Sell';

export type TradeSignalStatus =
  'Pending' | 'Approved' | 'Executed' | 'Rejected' | 'Expired' | 'Cancelled';

export type StrategyType =
  | 'MovingAverageCrossover'
  | 'RSIReversion'
  | 'BreakoutScalper'
  | 'Custom'
  | 'BollingerBandReversion'
  | 'MACDDivergence'
  | 'SessionBreakout'
  | 'MomentumTrend'
  | 'CompositeML'
  | 'StatisticalArbitrage'
  | 'VwapReversion'
  | 'CalendarEffect'
  | 'NewsFade'
  | 'CarryTrade'
  | 'WeekendGapFade'
  | 'RoundNumberFade'
  | 'WedgeBreakout'
  | 'CrossAssetLeadLag'
  | 'OrderFlowImbalance'
  | 'SubMinuteEvent'
  | 'LlmProposal'
  | 'RuleBased'
  | 'CmeDeepBookOrderflow';

/**
 * Strategy types the engine has retired (engine `RetiredStrategyTypes.All`): the
 * API refuses to create, update, clone or activate them. The enum values survive
 * so historical rows still display — never offer these in a creation/template
 * picker. Two waves: the 14 classic price/indicator types (2026-09-29, Pine ports
 * in `lascodia/classic/1`) and the five event / carry / order-flow types
 * (2026-09-30, engine `EventFlowTypes`), whose ideas are Pine scripts now.
 */
export const RETIRED_STRATEGY_TYPES: readonly StrategyType[] = [
  'RSIReversion',
  'BollingerBandReversion',
  'MACDDivergence',
  'MomentumTrend',
  'MovingAverageCrossover',
  'SessionBreakout',
  'BreakoutScalper',
  'VwapReversion',
  'CalendarEffect',
  'WedgeBreakout',
  'RoundNumberFade',
  'WeekendGapFade',
  'StatisticalArbitrage',
  'CrossAssetLeadLag',
  // 2026-09-30 — the event / carry / order-flow types (engine EventFlowTypes).
  'NewsFade',
  'CarryTrade',
  'OrderFlowImbalance',
  'SubMinuteEvent',
  'CmeDeepBookOrderflow',
];

/**
 * Strategy types an operator can create: RuleBased (a Pine v6 script) and the
 * two evaluator types the engine still runs, CompositeML and Custom. Every other
 * StrategyType is retired (see RETIRED_STRATEGY_TYPES). There is no "LlmDsl"
 * type — the JSON rules DSL was retired. LlmProposal is left out: LLM proposals
 * are promoted by the engine as RuleBased Pine scripts, so a hand-made
 * LlmProposal would only mislabel an operator's own script.
 */
export const CREATABLE_STRATEGY_TYPES: readonly StrategyType[] = [
  'RuleBased',
  'CompositeML',
  'Custom',
];

export function isRetiredStrategyType(type: string | null | undefined): boolean {
  return !!type && (RETIRED_STRATEGY_TYPES as readonly string[]).includes(type);
}

/** Hint shown where an operator reaches for a classic (retired) idea. */
export const CLASSIC_PINE_LIBRARY_HINT =
  'Classic ideas (RSI reversion, Bollinger reversion, session breakout, ATR bracket) now ship as the built-in Pine library lascodia/classic/1 — author a RuleBased script and import rsiReversion(), bollingerReversion(), sessionBreakout() or atrBracket().';

/** Hint shown where an operator reaches for a retired event / carry / order-flow idea. */
export const EVENT_PINE_HINT =
  'Event, carry and order-flow ideas (news fade, carry, order-flow imbalance, sub-minute event, CME orderflow) are RuleBased Pine scripts too: read the calendar through lascodia.news_* / request.economic. A script built to trade around releases is exempted from the engine’s news blackout on its Execution tab.';

export type StrategyStatus = 'Active' | 'Paused' | 'Backtesting' | 'Stopped';

/**
 * Wire-format projection of the engine's `PromotionGateResult`. Returned by
 * `GET /strategy/{id}/promotion-gates`. The diagnostics list is the per-gate
 * detail breakdown the engine emits during evaluation; the UI renders one row
 * per entry, parsing common shapes (`Key=Value`) where possible.
 */
/** A promotion gate's outcome in a structured row (engine contract C2, 2026-11-07); sent as its name. */
export type PromotionGateOutcomeName =
  'Pass' | 'Fail' | 'Skipped' | 'NotMeasurable' | 'Bypassed' | 'Observe';

/**
 * One gate's structured verdict (engine contract C2): `value comparator threshold` is what passing
 * means (e.g. `">="`). NotMeasurable is NOT a pass — the engine's `Promotion:NotMeasurablePolicy`
 * decides whether it blocks. Absent on answers recorded before 2026-11-07.
 */
export interface PromotionGateRowDto {
  gate: string;
  outcome: PromotionGateOutcomeName | string;
  value: number | null;
  threshold: number | null;
  unit: string | null;
  comparator: string | null;
  detail: string;
  displayName?: string | null;
}

export interface PromotionGatesDto {
  passed: boolean;
  failureSummary: string;
  diagnostics: string[];
  /** C2 rows, one per gate in evaluation order; absent/empty from engines before 2026-11-07. */
  rows?: PromotionGateRowDto[] | null;
}

/** One promotion gate's verdict from `POST strategy/{id}/submit-for-approval` (skipped gates pass, with the reason). */
export interface StrategyApprovalGateDto {
  name: string;
  passed: boolean;
  detail: string;
  /** C2 outcome; null/absent for verdicts recorded before 2026-11-07. */
  outcome?: PromotionGateOutcomeName | string | null;
}

/**
 * The verdict of Submit for approval (ADR-0027 DEC-10): the operator's path from Draft to Approved.
 * Every promotion gate runs (the paper gate is bypassed — a Draft has no paper history); on a pass the
 * strategy is Approved + Paused, i.e. paper trading, until `PUT strategy/{id}/activate`.
 */
export interface StrategyApprovalResultDto {
  approved: boolean;
  /** The lifecycle stage after the evaluation. */
  stage: StrategyLifecycleStage | string;
  /** Every gate's verdict; a gate named `evaluation` means the run was not judged (timeout / error). */
  gates: StrategyApprovalGateDto[];
  /** C2 structured rows; absent/empty for verdicts recorded before 2026-11-07. */
  rows?: PromotionGateRowDto[] | null;
}

/** `running`; `done` — a verdict (approved or rejected); `failed` — no verdict. */
export type StrategyApprovalJobStatus = 'running' | 'done' | 'failed';

/**
 * A Submit-for-approval job (engine D88). `POST strategy/{id}/submit-for-approval` starts the
 * evaluation — it can take minutes, longer than a request may last — and returns the job at once
 * (`status: 'running'`, or the job already evaluating that strategy); `GET
 * strategy/{id}/submit-for-approval/{jobId}` is polled until it is `done` or `failed`. A strategy
 * that cannot be submitted (not a Paused Draft, `-11`; unknown, `-14`) is refused by the POST with
 * `jobId: null` and the stage in `result`.
 */
export interface StrategyApprovalJobDto {
  jobId: string | null;
  strategyId: number;
  status: StrategyApprovalJobStatus;
  startedAtUtc: string | null;
  finishedAtUtc: string | null;
  /** The verdict payload (`done`), or what is known of a failed attempt; null while running. */
  result: StrategyApprovalResultDto | null;
  /** The engine's sentence about the verdict. */
  message: string | null;
  /** The verdict's code: `00` a verdict, `-12` not judged (timeout / error / interrupted), `-11`/`-14` refused. */
  responseCode: string | null;
}

/**
 * Promotion-ladder stage. Auto-advanced by `StrategyPromotionWorker`:
 * `BacktestQualified → Approved` after observation passes health gates,
 * `Approved → Active` after capacity gates pass. The `Draft → BacktestQualified`
 * transition is operator-driven; hunt-script-created strategies land in `Draft`.
 */
export type StrategyLifecycleStage =
  'Draft' | 'PaperTrading' | 'BacktestQualified' | 'ShadowLive' | 'Approved' | 'Active';

export type Timeframe = 'M1' | 'M5' | 'M15' | 'H1' | 'H4' | 'D1';

export type MLModelStatus = 'Training' | 'Candidate' | 'Active' | 'Superseded' | 'Failed';

/** `Cancelled` is most of the recent optimisation/backtest runs (3,945 of the latest 5,000). */
export type RunStatus = 'Queued' | 'Running' | 'Completed' | 'Failed' | 'Cancelled';

export type TriggerType =
  'Scheduled' | 'Manual' | 'AutoDegrading' | 'AutoDeferred' | 'SymbolicCatalogueShift';

export type TradingSession = 'London' | 'NewYork' | 'Asian' | 'LondonNYOverlap';

export type MarketRegime =
  'Trending' | 'Ranging' | 'HighVolatility' | 'LowVolatility' | 'Crisis' | 'Breakout';

export type AlertType =
  | 'PriceLevel'
  | 'DrawdownBreached'
  | 'SignalGenerated'
  | 'OrderFilled'
  | 'PositionClosed'
  | 'MLModelDegraded'
  | 'DataQualityIssue'
  | 'SystemicMLDegradation'
  | 'LatencySla'
  | 'OptimizationLifecycleIssue'
  | 'WorkerCrash'
  | 'EADisconnected'
  | 'ConfigurationDrift'
  | 'BrokerReconciliation'
  | 'MLMonitoringStale'
  | 'SymbolicFeatureLifecycle'
  // Engine Domain/Enums/AlertType.cs 16-23 — /alerts cast for them until these were added.
  | 'IntermediateRewardCalibrationDrift'
  | 'AutoTuneProposalAvailable'
  | 'RoleBuildSkew'
  | 'AgentApprovalRequired'
  | 'ScriptAlert'
  | 'ScriptPositionsOrphaned'
  | 'ChartAlert'
  | 'ScriptParityDrift'
  // Gaps program surveillance: one row per organisation and detector, raised/resolved by SurveillanceWorker.
  | 'SurveillanceAlert'
  // Gaps program risk: stress scenario breach or margin forecast within the alert buffer.
  | 'PortfolioRisk';

export type AlertSeverity = 'Info' | 'Medium' | 'High' | 'Critical';

/** `InApp` (2026-10-09, contract C2): the notification bell + an `alertFired` pop-up — chart and script alerts only. */
export type AlertChannel = 'Email' | 'Webhook' | 'Telegram' | 'InApp';

export type TrailingStopType = 'FixedPips' | 'ATR' | 'Percentage';

export type RecoveryMode = 'Normal' | 'Reduced' | 'Halted';

export type OptimizationRunStatus =
  'Queued' | 'Running' | 'Completed' | 'Failed' | 'Approved' | 'Rejected';

export type ConfigDataType = 'String' | 'Int' | 'Decimal' | 'Bool' | 'Json';

export type ScaleType = 'ScaleIn' | 'ScaleOut';

export type ScaleOrderStatus = 'Pending' | 'Triggered' | 'Filled' | 'Cancelled';

export type ShadowEvaluationStatus =
  'Running' | 'Completed' | 'Promoted' | 'Rejected' | 'Processing';

export type EconomicImpact = 'Low' | 'Medium' | 'High';

export type StrategyHealthStatus = 'Healthy' | 'Degrading' | 'Critical';

export type SentimentSource = 'COT' | 'NewsSentiment' | 'AutoFeed';

export type EconomicEventSource = 'ForexFactory' | 'Investing' | 'Manual' | 'Oanda';

export type PromotionDecision = 'AutoPromoted' | 'FlaggedForReview' | 'Rejected';

// ============================================================
// DTO Interfaces
// ============================================================

export interface OrderDto {
  /** Ordered MT5 entry deals, only on detail responses. */
  entryDeals?: ReadonlyArray<{
    ticket: string;
    lots: number;
    price: number;
    commission: number | null;
    filledAtUtc: string;
  }> | null;
  entryDealsMatchOrder?: boolean | null;
  dealReviewOpenedAtUtc?: string | null;
  dealReviewReason?: string | null;
  id: number;
  tradeSignalId: number | null;
  /** Trading-account scope (engine added Phase-5b for per-account filtering). */
  tradingAccountId?: number;
  /** The strategy that produced the order (engine UI4; absent on older engines). */
  strategyId?: number;
  symbol: string | null;
  orderType: OrderType;
  executionType: ExecutionType;
  quantity: number;
  price: number;
  stopLoss: number | null;
  takeProfit: number | null;
  filledPrice: number | null;
  filledQuantity: number | null;
  status: OrderStatus;
  brokerOrderId: string | null;
  rejectionReason: string | null;
  notes: string | null;
  isPaper: boolean;
  createdAt: string;
  filledAt: string | null;
  /**
   * UTC ISO timestamp the originating TradeSignal was generated, joined
   * via Order.TradeSignalId → TradeSignal.GeneratedAt. Null when the
   * order has no signal lineage. Drives the "Signal age" column in the
   * EA detail pending-orders panel.
   */
  signalGeneratedAt: string | null;
  /**
   * Spread-baseline-floor value (price units) used to pad this order's
   * entry/SL/TP at placement time. Null when no pad was applied (no floor
   * row for the pair, or `SpreadReactive:Pad:Enabled` off).
   */
  spreadPadFloorUsed: number | null;
  /**
   * The signal's original entry price BEFORE the spread pad shifted it.
   * Null when no pad was applied. Compare against `price` to see how
   * analyser intent and broker placement diverge.
   */
  originalSignalEntry: number | null;
}

export interface PositionDto {
  openOrderId?: number | null;
  id: number;
  /** Owning trading account (multi-account scope) — engine added so the
   *  dashboard can filter position-derived metrics per account. */
  tradingAccountId: number;
  symbol: string | null;
  direction: PositionDirection;
  /** Lots CURRENTLY open. Reads 0 on most closed rows — use `tradedLots` there. */
  openLots: number;
  /** The size that actually traded, sourced from the opening order. Populated by
   *  the engine because a full close decrements `openLots` to zero on the virtual
   *  SL/TP path, so closed rows would otherwise show 0.00 lots. */
  tradedLots: number | null;
  /** Set when the engine gave up recovering realised P&L from broker deal history:
   *  `realizedPnL === 0` means UNKNOWN here, not break-even. Never render as 0.00. */
  pnlUnreconciledAt: string | null;
  averageEntryPrice: number;
  currentPrice: number | null;
  unrealizedPnL: number;
  realizedPnL: number;
  stopLoss: number | null;
  /** The stop the position opened with — its 1R. `stopLoss` is the CURRENT stop, which a trail
   *  or break-even move changes (R measured against it read +66R instead of +1.84R). */
  initialStopLoss?: number | null;
  takeProfit: number | null;
  status: PositionStatus;
  isPaper: boolean;
  trailingStopLevel: number | null;
  brokerPositionId: string | null;
  openedAt: string;
  closedAt: string | null;
  /**
   * UTC ISO timestamp the originating TradeSignal was generated, joined
   * via Position.OpenOrderId → Order.TradeSignalId → TradeSignal.GeneratedAt.
   * Null for positions without a signal lineage. Drives the "Signal age"
   * column in the EA detail open-positions panel.
   */
  signalGeneratedAt: string | null;
  /** Pre-bump SL preserved by SpreadMonitorWorker; null when no bump is active. */
  originalStopLoss: number | null;
  /** UTC ISO timestamp the active spread-spike bump was applied; null when no bump is active. */
  bumpedAt: string | null;
  /** Observed spread (price units) at the moment the bump was applied; null when no bump is active. */
  bumpedSpread: number | null;
  /** The bumped SL value the engine wrote; UI uses this to detect post-bump drift. Null when no bump is active. */
  bumpedSlSnapshot: number | null;
  /** Short tag for why the bump was applied (e.g. SPREAD_SPIKE); null when no bump is active. */
  bumpReason: string | null;
  /**
   * The engine's reading of the spread-bump group (engine D120): `InForce` — the broker stop carries a bump of
   * `spreadBumpOffset`; `ArmedNoOffset` — a group armed with no offset (a stop move carried the bump down to nothing:
   * the stop is NOT widened); `Drifted` — the stop left the bumped level; `None` — no group. Absent on older engines.
   */
  spreadBumpStatus?: SpreadBumpStatus;
  /** Signed offset of a bump in force (bumped SL − original SL); null otherwise. Absent on older engines. */
  spreadBumpOffset?: number | null;
}

/** A position's spread-bump state as the engine reads it (engine D120, `SpreadBumpState`). */
export type SpreadBumpStatus = 'None' | 'InForce' | 'ArmedNoOffset' | 'Drifted';

/**
 * One row of a position's lifecycle audit trail (PRD-V2 FR-5.8). `eventType`
 * and `source` are free-form strings on the engine entity so the UI buckets
 * them at render-time. Common eventType values: Opened, Modified,
 * PartialClose, Closed, ForceClosed, Reconciled, StaleClose. Common source
 * values: EA, PositionWorker, ReconciliationWorker, Broker, Manual.
 *
 * Position-side fields (symbol/direction/status/etc.) are joined in the
 * engine query and denormalised onto the DTO so the fleet-view feed can
 * render every row without an N+1 lookup to GET /position/{id}.
 */
export interface PositionLifecycleEventDto {
  id: number;
  positionId: number;
  eventType: string;
  source: string;
  previousLots: number | null;
  newLots: number | null;
  swapAccumulated: number | null;
  commissionAccumulated: number | null;
  description: string | null;
  occurredAt: string;
  // Joined from the parent Position. May be null/default when the parent
  // is soft-deleted; the UI falls back to the bare positionId in that case.
  symbol: string | null;
  direction: PositionDirection;
  positionStatus: PositionStatus;
  openLots: number;
  unrealizedPnL: number;
  realizedPnL: number;
  brokerPositionId: string | null;
}

export interface StrategyDto {
  /**
   * b11-portfolio-research (engine): the newest portfolio walk-forward run of a `//@lascodia-portfolio` strategy. Absent on engine
   * builds without it (the console then says so), null when none was run.
   */
  portfolioWalkForwardRunId?: number | null;
  id: number;
  name: string | null;
  description: string | null;
  strategyType: StrategyType;
  symbol: string | null;
  timeframe: Timeframe;
  parametersJson: string | null;
  status: StrategyStatus;
  pauseReason: string | null;
  riskProfileId: number | null;
  /** Promotion-ladder stage. See `StrategyLifecycleStage` for the auto-advance rules. */
  lifecycleStage: StrategyLifecycleStage;
  /** When the strategy entered its current lifecycle stage (UTC ISO). */
  lifecycleStageEnteredAt: string | null;
  /** When the promotion gate last attempted this strategy. Null = never attempted. */
  lastPromotionGateAttemptAtUtc?: string | null;
  /** Consecutive gate-evaluation timeouts. Non-zero means NOT rejected — never judged. */
  promotionGateTimeoutCount?: number;
  /** BacktestRun a cached FAILED verdict was computed against. Non-null = genuinely rejected. */
  lastPromotionGateBacktestRunId?: number | null;
  /** Active rollout percentage (25/50/75/100); null when no rollout is in progress. */
  rolloutPct: number | null;
  /** UTC timestamp of the most recent live signal this strategy fired (null = never fired). */
  lastSignalAt: string | null;
  createdAt: string;
  riskOverridesJson: string | null;
  sizingConfigJson: string | null;
  sessionFilterJson: string | null;
  regimeGateJson: string | null;
  multiTimeframeGateJson: string | null;
  // ── Script strategies (ADR-0027) — RuleBased strategies, from `GET strategy/{id}` ──
  /**
   * `Script` = Pine v6 source in `scriptSource`; `Dsl` = a legacy row on the retired JSON rules
   * DSL (`parametersJson`) — kept as history, never runs.
   */
  authoringMode?: StrategyAuthoringMode | null;
  scriptSource?: string | null;
  /** Operator input overrides `{ inputId: value }` (an older engine may send the raw JSON text). */
  scriptInputs?: ScriptInputValues | string | null;
  scriptLanguageVersion?: number | null;
  executionPolicy?: ScriptExecutionPolicy | null;
  accountBindingCount?: number | null;
  /**
   * The audited opt-out of the engine's high-impact news blackout (list and detail rows). Script
   * strategies only — the engine honours it only on a strategy with a script: their live, paper and
   * backtest entries, and the EA's own blackout, then let entries through inside the window. Set
   * through `PUT strategy/{id}` (`newsBlackoutExempt` + `newsBlackoutExemptReason`); every grant /
   * revoke is a `NewsBlackoutExemption` DecisionLog row. Absent on engines before 2026-10-01.
   */
  newsBlackoutExempt?: boolean;
}

export interface TradeSignalDto {
  id: number;
  strategyId: number;
  symbol: string | null;
  direction: TradeDirection;
  entryPrice: number;
  stopLoss: number | null;
  /** The EXECUTED take-profit — already shrunk if the engine's
   *  SpotAnalysisTakeProfitShrinkage applied. Compare against
   *  `originalTakeProfit` to see whether shrinkage moved it. */
  takeProfit: number | null;
  /** The LLM's pre-shrinkage take-profit. Non-null only on SpotAnalysis-source
   *  signals whose TP was shrunk before persistence; null for everything else.
   *  When present, the detail panel shows both original and executed TP. */
  originalTakeProfit: number | null;
  suggestedLotSize: number;
  confidence: number;
  /** Null when no ML model scored this signal. The engine declares it
   *  `TradeDirection?` and the generated schema agrees; this type claimed
   *  non-null, which made the templates' `?? '—'` guards look redundant to
   *  the compiler (NG8102) — acting on that warning would have printed a
   *  bare "null" for every unscored signal. */
  mlPredictedDirection: TradeDirection | null;
  mlPredictedMagnitude: number | null;
  mlConfidenceScore: number | null;
  mlModelId: number | null;
  status: TradeSignalStatus;
  rejectionReason: string | null;
  orderId: number | null;
  generatedAt: string;
  expiresAt: string;
  isManual: boolean;
  /** Provenance of the signal. SpotAnalysis = auto-generated from an LLM
   *  spot analysis (owned by the seeded sentinel strategy). */
  source: TradeSignalSource;
  /** Number of distinct trading accounts that created an order from this
   *  signal. 0 = no account picked it up (rejected/expired everywhere). */
  accountsPickedUpCount: number;
  /** True when the signal's strategy is a script strategy holding the news-blackout
   *  exemption: the engine's high-impact news blackout let it through, and the EA's
   *  own blackout must not refuse it either. Read from the strategy when the signal
   *  is served (a revoked exemption stops unexecuted signals too). Absent on engines
   *  before 2026-10-01. */
  newsBlackoutExempt?: boolean;
}

/** Trade-signal provenance. Mirrors the backend TradeSignalSource enum. */
export type TradeSignalSource = 'Strategy' | 'Manual' | 'SpotAnalysis';

export type AccountType = 'Demo' | 'Real' | 'Contest';
export type MarginMode = 'Hedging' | 'Netting';

/** Broker exposure outside engine management. Tickets are scoped to their account. */
export interface ExternalBrokerPosition {
  readonly ticket: number | string;
  readonly identifier: number | string;
  readonly magic: number | string;
  readonly symbol: string;
  readonly side: string;
  readonly volume: number;
  readonly entryPrice: number;
  readonly currentPrice: number;
  readonly profit: number;
}

export interface ExternalExposureSnapshot {
  readonly positions: readonly ExternalBrokerPosition[];
  readonly grossLots: number;
  readonly asOfMs: number;
  readonly isStale: boolean;
}

export interface TradingAccountDto {
  /** Missing or null means unreported, never a flat account. */
  externalExposure?: ExternalExposureSnapshot | null;
  id: number;
  accountId: string | null;
  accountName: string | null;
  brokerServer: string | null;
  brokerName: string | null;
  accountType: AccountType;
  leverage: number;
  marginMode: MarginMode;
  currency: string | null;
  balance: number;
  equity: number;
  marginUsed: number;
  marginAvailable: number;
  /** Broker-reported margin level percentage. */
  marginLevel: number;
  /** Floating P&L for currently open positions. */
  profit: number;
  /** Credit balance allocated to this account. */
  credit: number;
  /** Stop-out mode (Percent / Money). */
  marginSoMode: string | null;
  /** Margin level threshold below which the broker raises a margin call. */
  marginSoCall: number;
  /** Margin level threshold below which the broker force-liquidates. */
  marginSoStopOut: number;
  /** Operator-configured cap on absolute daily realized loss (account currency). */
  maxAbsoluteDailyLoss: number;
  isActive: boolean;
  isPaper: boolean;
  lastSyncedAt: string;
  /** Per-account risk profile (null = strategy/default applies). When set it
   *  overrides the signal's strategy profile for this account and actively
   *  sizes trades to its maxRiskPerTradePct of account equity. */
  riskProfileId: number | null;
}

export interface RiskProfileDto {
  id: number;
  name: string | null;
  maxLotSizePerTrade: number;
  maxDailyDrawdownPct: number;
  maxTotalDrawdownPct: number;
  maxOpenPositions: number;
  maxDailyTrades: number;
  maxRiskPerTradePct: number;
  /**
   * "No limit" readings (engine 2026-12-16, `RiskProfileLimits`): a percentage limit of 100 or more means no limit and
   * is evaluated as 100. The raw values above stay as stored. Absent on older engines.
   */
  maxDailyDrawdownNoLimit?: boolean;
  maxTotalDrawdownNoLimit?: boolean;
  maxRiskPerTradeNoLimit?: boolean;
  /**
   * Why Tier 2 refuses every account on this profile (one line per bad limit; the engine also raises the
   * `risk-profile-invalid:{id}` alert), or empty when the profile is usable. Absent on older engines.
   */
  limitProblems?: string[];
  maxSymbolExposurePct: number;
  isDefault: boolean;
  recoveryLotSizeMultiplier: number;
  requireStopLoss: boolean;
  requireTakeProfit: boolean;
  minStopLossDistancePips: number;
  minTakeProfitDistancePips: number;
  minRiskRewardRatio: number;
  maxTotalExposurePct: number;
  maxAbsoluteRiskPerTrade: number;
  maxPositionsPerSymbol: number;
  maxConsecutiveLosses: number;
  weekendGapRiskMultiplier: number;
  maxCorrelatedPositions: number;
  minEquityFloor: number;
  maxSameDirectionCurrencyLegs: number;
  correlationThreshold: number;
  minMarginLevelPct: number;
  stopOutBufferMultiplier: number;
  maxSpreadPips: number;
  consecutiveLossCooldownMinutes: number;
  weekendGapWindowHours: number;
  slippageBufferMultiplier: number;
  maxVaR95Pct: number;
}

export interface CurrencyPairDto {
  id: number;
  symbol: string | null;
  baseCurrency: string | null;
  quoteCurrency: string | null;
  decimalPlaces: number;
  contractSize: number;
  minLotSize: number;
  maxLotSize: number;
  lotStep: number;
  isActive: boolean;
  /** Engine `AssetClass` (FxMajor, FxMinor, FxExotic, Index, …) — drives pip/point conventions. */
  assetClass?: string | null;
}

export interface AlertDto {
  id: number;
  alertType: AlertType;
  symbol: string | null;
  conditionJson: string;
  isActive: boolean;
  severity: AlertSeverity;
  deduplicationKey: string | null;
  cooldownSeconds: number;
  lastTriggeredAt: string | null;
  autoResolvedAt: string | null;
}

export interface AlertChannelStatusDto {
  channel: AlertChannel;
  isConfigured: boolean;
  /**
   * Per-channel kill-switch — when `false` the engine no-ops dispatch even if
   * the channel is fully configured. Used to silence a channel without losing
   * its credentials (e.g. SMTP rate-limited).
   */
  isEnabled: boolean;
  /** Server-masked preview (e.g. "al•••••@example.com" or "https://hooks.…"). */
  destinationPreview: string | null;
  timeoutSeconds: number;
}

export interface TestAlertChannelResultDto {
  channel: AlertChannel;
  delivered: boolean;
  destination: string;
  message: string;
  attemptedAt: string;
  /** Why it was not delivered — switched off / not set up, or the error (2026-10-09). */
  reason?: string | null;
}

export interface SetAlertChannelEnabledRequest {
  channel: AlertChannel;
  isEnabled: boolean;
}

export interface SetAlertChannelEnabledResultDto {
  channel: AlertChannel;
  isEnabled: boolean;
  configKey: string;
}

export interface CandleDto {
  id: number;
  symbol: string | null;
  timeframe: string | null;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  timestamp: string;
  isClosed: boolean;
  /** The spread the broker recorded for the bar, MT5 points; null/absent for bars written without one. */
  spreadPoints?: number | null;
}

/** A change's end-to-end outcome scorecard row (algo-engineer agent, ADR-0020). */
export interface AlgoEngineerScorecardRowDto {
  changeSetId: number;
  sha: string;
  summary: string;
  changeSetStatus: string;
  metric: string;
  predictedDelta: number;
  realizedDelta: number | null;
  counterfactualDelta: number | null;
  forecastError: number | null;
  realizedSampleAccrued: number;
  outcomeStatus: string;
  horizonExpiresAtUtc: string;
  verdictAtUtc: string | null;
}

/** The launched algo-engineer work order — its anchor "Engineer" conversation id (ADR-0020). The agent
 *  keeps running on the host; the conversation streams in live via SignalR. */
export interface AlgoEngineerWorkOrderResultDto {
  sessionLlmInvocationId: number;
  /** The host's own status string: `running` (a new run started) or `delivered`. */
  status: string;
}

/** Optional per-order knobs for a launched work order (harness contract 2.7). */
export interface AlgoEngineerWorkOrderOptions {
  /** Spend cap for this order, USD. Omitted = the host's default. */
  maxBudgetUsd?: number | null;
  /** True = the order may not change anything live. Omitted = the host's default. */
  readOnly?: boolean | null;
}

/**
 * The latest run of an algo-engineer session — GET /algo-engineer/session/{id}/run-state
 * (harness contract 2.5). `data` is null when the session has never had a run. `status` reads
 * `Stale` when a Working/WaitingForOperator run has not been updated for 15 minutes (the host
 * probably died); the stored row is not rewritten.
 */
export interface AlgoEngineerRunStateDto {
  runKey: string;
  /** Working | WaitingForOperator | Watching | Done | Stopped | Failed | Stale. */
  status: string;
  /** new | follow_up | approval | watch | continue. */
  trigger: string | null;
  startedAtUtc: string;
  updatedAtUtc: string;
  endedAtUtc: string | null;
  steps: number;
  maxSteps: number;
  costUsd: number;
  budgetUsd: number;
  /** Current one-line status text ("Reading training diagnostics…"). */
  activity: string | null;
  stopReason: string | null;
  /** `{"mlControl","configWrite","promote","readOnly","maxSteps","budgetUsd","model"}`. */
  capabilitiesJson: string | null;
  /** `[{"id","kind","ids":[…],"note","nextCheckAtUtc"}]`. */
  watchesJson: string | null;
  /** Aggregates over every run of the session. */
  runCount: number;
  sessionCostUsd: number;
}

/** POST /algo-engineer/session/{id}/stop. */
export interface AlgoEngineerStopResultDto {
  stopped: boolean;
  message: string;
}

/** One durable algo-engineer change set (ADR-0020 §5) — GET /algo-engineer/change-set, newest first.
 *  One atomic commit, traceable back to the work-order conversation that produced it. */
export interface AgentChangeSetDto {
  id: number;
  sha: string;
  branchRef: string;
  area: string;
  summary: string;
  diffStatJson: string | null;
  conversationLlmInvocationId: number;
  experimentRunId: number | null;
  proposalFollowUpId: number | null;
  /** Proposed | Approved | Merged | Deployed | RolledBack | Abandoned. */
  status: string;
  revertedByChangeSetId: number | null;
  createdAtUtc: string;
  mergedAtUtc: string | null;
  deployedAtUtc: string | null;
}

/** Kinds on the merged algo-engineer timeline. */
export type AlgoEngineerAuditKind =
  | 'approval_requested'
  | 'approval_resolved'
  | 'change_set'
  | 'change_status'
  | 'change_outcome'
  | 'model_lifecycle'
  | 'config_change'
  | 'run_started'
  | 'run_ended'
  | 'monitor_armed'
  | 'monitor_fired';

/** One row of GET /algo-engineer/audit — the merged timeline of everything the agent did, across
 *  approvals, change sets, model lifecycle, config writes, runs and monitors. `kind` is typed loosely
 *  (a plain string) so a kind the engine adds later still renders instead of vanishing. */
export interface AlgoEngineerAuditRowDto {
  atUtc: string;
  sessionLlmInvocationId: number;
  /** One of {@link AlgoEngineerAuditKind}, or a newer kind this client has not been taught. */
  kind: string;
  /** Who did it — the agent, a worker, or an operator's name. */
  actor: string;
  summary: string;
  detail?: string | null;
  /** Whatever the row points at: a sha, a config key, a model id, a monitor id. */
  ref?: string | null;
  approvedByUserId?: number | null;
  outcome?: string | null;
}

/** The launched Wire briefing — its anchor "Wire" conversation id. Wire keeps working on the host;
 *  the conversation streams in live via SignalR, exactly like an algo-engineer work order. */
export interface WireBriefingResultDto {
  sessionLlmInvocationId: number;
  status: string;
}

export interface MLModelOverfitFlagDto {
  mlModelId: number;
  symbol: string;
  timeframe: Timeframe;
  learnerArchitecture: string;
  modelVersion: string | null;
  firstActiveAt: string | null;
  cvSharpe: number | null;
  liveSharpe7d: number | null;
  sharpeRatio: number | null;
  resolvedSignals: number;
  reason: string;
}

export interface CandleCoverageDto {
  symbol: string;
  timeframe: string;
  totalCandles: number;
  earliestTimestamp: string | null;
  latestTimestamp: string | null;
  requestedFrom: string | null;
  requestedTo: string | null;
  candlesInWindow: number;
  segmentCount: number;
  largestSegmentCandles: number;
  largestSegmentFrom: string | null;
  largestSegmentTo: string | null;
}

export interface MLModelDto {
  id: number;
  symbol: string | null;
  timeframe: Timeframe;
  modelVersion: string | null;
  filePath: string | null;
  status: MLModelStatus;
  /** Learner architecture used to train the model (e.g. `TabNet`, `BaggedLogistic`). */
  learnerArchitecture: string;
  isActive: boolean;
  directionAccuracy: number | null;
  magnitudeRMSE: number | null;
  trainingSamples: number;
  trainedAt: string;
  activatedAt: string | null;
  // Quality metrics — populated when training writes the model row.
  /** F1 on the validation set. <0.10 alongside high accuracy = severe class imbalance. */
  f1Score: number | null;
  /**
   * Matthews Correlation Coefficient — class-imbalance-robust skill score in [−1, +1].
   * Computed at training time from the persisted confusion-matrix counts (TP/TN/FP/FN),
   * so this is the *exact* MCC, not the UI-side symmetric-error estimate. When present,
   * the model health panel shows it directly; when null (older models trained before
   * this column existed) the UI falls back to `estimateMccFromAccuracyAndF1`.
   */
  mcc: number | null;
  /** Brier score (calibration). Lower is better; >0.25 typically indicates poor calibration. */
  brierScore: number | null;
  sharpeRatio: number | null;
  expectedValue: number | null;
  /** Adversarial fragility score (0..1, lower better; null when not measured). */
  fragilityScore: number | null;
  // Walk-forward cross-validation summary.
  walkForwardFolds: number | null;
  /** Mean accuracy across folds — compare to `directionAccuracy` to spot lucky-window concentration. */
  walkForwardAvgAccuracy: number | null;
  walkForwardStdDev: number | null;
  // Suppression / lifecycle flags.
  isSuppressed: boolean;
  isFallbackChampion: boolean;
}

/**
 * One row from `MLModelLifecycleLog` returned by `GET /ml-model/{id}/lifecycle`.
 * Surfaces the engine's "why did this model transition?" reasoning.
 */
export interface MLModelLifecycleLogEntryDto {
  id: number;
  mlModelId: number;
  /** e.g. `Activation`, `Supersession`, `DegradationRetirement`, `Suppression`, `Promotion`. */
  eventType: string;
  previousStatus: MLModelStatus | null;
  newStatus: MLModelStatus | null;
  previousChampionModelId: number | null;
  shadowEvaluationId: number | null;
  /** Operator-readable reason for the transition. */
  reason: string | null;
  triggeredByAccountId: number | null;
  directionAccuracyAtTransition: number | null;
  liveAccuracyAtTransition: number | null;
  brierScoreAtTransition: number | null;
  occurredAt: string;
}

export interface MLTrainingRunDto {
  id: number;
  symbol: string | null;
  timeframe: Timeframe;
  triggerType: TriggerType;
  status: RunStatus;
  /** Learner architecture used for the run (e.g. `TabNet`, `BaggedLogistic`). */
  learnerArchitecture: string;
  fromDate: string;
  toDate: string;
  totalSamples: number;
  directionAccuracy: number | null;
  magnitudeRMSE: number | null;
  mlModelId: number | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

/**
 * Snapshot of one currently-active (Queued or Running) ML training run, as
 * served by `GET /ml-model/training/queue`. Used by the Training Queue page.
 * Timestamps are raw UTC so the UI can compute live ages on each refresh tick
 * without server round-trips. `pickedUpAt = null` means the run is still
 * sitting in the queue and no worker has claimed it.
 */
export interface ActiveMLTrainingRunDto {
  id: number;
  symbol: string;
  timeframe: string;
  status: string; // "Queued" | "Running"
  triggerType: string; // "Manual" | "AutoDegrading" | "AutoDeferred" | ...
  learnerArchitecture: string;
  fromDate: string;
  toDate: string;
  startedAt: string;
  pickedUpAt: string | null;
  workerInstanceId: string | null;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  cancelRequested: boolean;
  errorMessage: string | null;
}

export interface MLTrainingRunDiagnosticsDto {
  id: number;
  symbol: string | null;
  timeframe: Timeframe;
  triggerType: TriggerType;
  status: RunStatus;
  priority: number;
  fromDate: string;
  toDate: string;
  totalSamples: number;
  mlModelId: number | null;
  errorMessage: string | null;
  startedAt: string;
  pickedUpAt: string | null;
  completedAt: string | null;
  trainingDurationMs: number | null;
  attemptCount: number;

  // Core eval metrics
  directionAccuracy: number | null;
  magnitudeRMSE: number | null;
  f1Score: number | null;
  brierScore: number | null;
  sharpeRatio: number | null;
  expectedValue: number | null;
  abstentionRate: number | null;
  abstentionPrecision: number | null;

  // Dataset / label quality
  labelImbalanceRatio: number | null;
  trainingDatasetStatsJson: string | null;
  datasetHash: string | null;
  candleIdRangeStart: number | null;
  candleIdRangeEnd: number | null;

  // Architecture / hyperparams
  learnerArchitecture: string;
  hyperparamConfigJson: string | null;
  cvFoldScoresJson: string | null;

  // Drift context
  driftTriggerType: string | null;
  driftMetadataJson: string | null;

  // Training feature-flag audit trail
  isPretrainingRun: boolean;
  isDistillationRun: boolean;
  isEmergencyRetrain: boolean;
  isMamlRun: boolean;
  mamlInnerSteps: number | null;
  smoteApplied: boolean;
  adversarialAugmentApplied: boolean;
  mixupApplied: boolean;
  curriculumApplied: boolean;
  curriculumFinalDifficulty: number | null;
  nceLossUsed: boolean;
  rareEventWeightingApplied: boolean;
  temporalDecayHalfLifeDays: number | null;
  labelNoiseRatePercent: number | null;
  sparsityPercent: number | null;
  coresetSelectionRatio: number | null;
}

export interface MLFeatureImportanceItem {
  feature: string;
  meanImportance: number;
  stdImportance: number;
  agreementScore: number;
}

export interface MLMrmrFeatureItem {
  featureName: string;
  mrmrRank: number;
  mrmrScore: number;
  mutualInfoWithTarget: number;
  redundancyScore: number;
}

export interface MLModelFeatureImportanceDto {
  modelId: number;
  symbol: string | null;
  timeframe: string;
  consensusComputedAt: string | null;
  contributingModelCount: number;
  meanKendallTau: number;
  schemaKey: string | null;
  features: MLFeatureImportanceItem[];
  mrmrFallback: MLMrmrFeatureItem[];
}

export interface BatchCancelOrdersItem {
  id: number;
  /** `Cancelling` = handed to the EA; the order stays working at the broker until it confirms. */
  status: 'Cancelled' | 'Cancelling' | 'Failed';
  reason: string | null;
}

export interface BatchCancelOrdersResult {
  total: number;
  cancelled: number;
  /** Cancels handed to the EA (absent on engines before 2026-11-17, which counted them as cancelled). */
  cancelling?: number;
  failed: number;
  results: BatchCancelOrdersItem[];
}

export interface BatchCancelOrdersRequest {
  orderIds: number[];
  reason?: string;
}

export interface OperatorRoleDto {
  id: number;
  tradingAccountId: number;
  role: string;
  assignedAt: string;
  assignedByAccountId: number | null;
}

export interface DriftAlertDto {
  id: number;
  symbol: string | null;
  alertType: AlertType;
  severity: AlertSeverity;
  detectorType: string | null;
  conditionJson: string;
  deduplicationKey: string | null;
  cooldownSeconds: number;
  isActive: boolean;
  lastTriggeredAt: string | null;
  autoResolvedAt: string | null;
}

export interface ShadowEvaluationDto {
  id: number;
  challengerModelId: number;
  championModelId: number;
  symbol: string | null;
  timeframe: Timeframe;
  status: ShadowEvaluationStatus;
  requiredTrades: number;
  completedTrades: number;
  championDirectionAccuracy: number;
  championMagnitudeCorrelation: number;
  championBrierScore: number;
  challengerDirectionAccuracy: number;
  challengerMagnitudeCorrelation: number;
  challengerBrierScore: number;
  promotionDecision: PromotionDecision;
  decisionReason: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface BacktestRunDto {
  id: number;
  strategyId: number;
  symbol: string | null;
  timeframe: Timeframe;
  fromDate: string;
  toDate: string;
  initialBalance: number;
  status: RunStatus;
  resultJson: string | null;
  errorMessage: string | null;
  /** Why validation refused the run (engine `ValidationFailureCode`), with its details JSON. */
  failureCode: string | null;
  failureDetailsJson: string | null;
  /** What queued it (engine `ValidationQueueSource`). */
  queueSource: string | null;
  /**
   * Set when the engine has excluded the run from evidence (gates, graduation, evidence picker) after the fact, e.g. the
   * runs that converted money at rate 1 on non-USD-quoted pairs. Optional: older engine builds do not send it.
   */
  evidenceInvalidatedReason?: string | null;
  evidenceInvalidatedAtUtc?: string | null;
  // Lifecycle timestamps (UTC). There is no `startedAt` on the wire — the type used to declare
  // one, so every "Started" column read blank. The worker began executing at
  // `executionStartedAt` (falling back to `claimedAt` for older rows).
  createdAt: string;
  queuedAt: string;
  availableAt: string;
  claimedAt: string | null;
  claimedByWorkerId: string | null;
  executionStartedAt: string | null;
  lastAttemptAt: string | null;
  completedAt: string | null;
  retryCount: number;
  // Denormalized result metrics — present once the run completes successfully.
  // Engine populates these from the result JSON during BacktestWorker so the
  // dashboard can sort/filter without parsing JSON per row.
  totalTrades: number | null;
  winRate: number | null;
  profitFactor: number | null;
  maxDrawdownPct: number | null;
  sharpeRatio: number | null;
  sortinoRatio: number | null;
  largestLoss: number | null;
  finalBalance: number | null;
  totalReturn: number | null;
  /** Set when the run was pinned to a market other than the strategy's own. */
  symbolOverride: string | null;
  timeframeOverride: Timeframe | null;
}

export interface WalkForwardRunDto {
  id: number;
  strategyId: number;
  symbol: string | null;
  timeframe: Timeframe;
  fromDate: string;
  toDate: string;
  inSampleDays: number;
  outOfSampleDays: number;
  status: RunStatus;
  initialBalance: number;
  averageOutOfSampleScore: number | null;
  scoreConsistency: number | null;
  windowResultsJson: string | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface StrategyAllocationDto {
  id: number;
  strategyId: number;
  strategyName: string | null;
  weight: number;
  rollingSharpRatio: number;
  lastRebalancedAt: string;
}

export interface ExecutionQualityLogDto {
  id: number;
  orderId: number;
  strategyId: number | null;
  symbol: string | null;
  session: TradingSession;
  requestedPrice: number;
  filledPrice: number;
  slippagePips: number;
  submitToFillMs: number;
  wasPartialFill: boolean;
  fillRate: number;
  recordedAt: string;
}

export interface DecisionLogDto {
  id: number;
  entityType: string | null;
  entityId: number;
  decisionType: string | null;
  outcome: string | null;
  reason: string | null;
  contextJson: string | null;
  source: string | null;
  createdAt: string;
}

export interface EngineConfigDto {
  id: number;
  key: string | null;
  value: string | null;
  description: string | null;
  dataType: ConfigDataType;
  isHotReloadable: boolean;
  lastUpdatedAt: string;
}

export interface EconomicEventDto {
  id: number;
  title: string | null;
  currency: string | null;
  impact: EconomicImpact;
  scheduledAt: string;
  forecast: string | null;
  previous: string | null;
  actual: string | null;
  source: EconomicEventSource;
  externalKey?: string | null;
  description?: string | null;
  descriptionSource?: EconomicEventDescriptionSource;
  descriptionUpdatedAt?: string | null;
}

export type EconomicEventDescriptionSource = 'None' | 'Scraped' | 'LlmGenerated' | 'Manual';

export interface EconomicEventExplainResult {
  id: number;
  description: string | null;
  descriptionSource: EconomicEventDescriptionSource;
  descriptionUpdatedAt: string | null;
}

export interface DrawdownSnapshotDto {
  id: number;
  currentEquity: number;
  peakEquity: number;
  drawdownPct: number;
  recoveryMode: RecoveryMode;
  recordedAt: string;
}

export interface SentimentSnapshotDto {
  id: number;
  currency: string | null;
  source: SentimentSource;
  sentimentScore: number;
  confidence: number;
  rawDataJson: string | null;
  capturedAt: string;
}

export interface COTReportDto {
  id: number;
  currency: string | null;
  reportDate: string;
  commercialLong: number;
  commercialShort: number;
  nonCommercialLong: number;
  nonCommercialShort: number;
  retailLong: number;
  retailShort: number;
  netNonCommercialPositioning: number;
  netPositioningChangeWeekly: number;
}

export interface MarketRegimeSnapshotDto {
  id: number;
  symbol: string | null;
  timeframe: Timeframe;
  regime: MarketRegime;
  confidence: number;
  adx: number;
  atr: number;
  bollingerBandWidth: number;
  detectedAt: string;
}

export interface StrategyPerformanceSnapshotDto {
  id: number;
  strategyId: number;
  windowTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  profitFactor: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  totalPnL: number;
  healthScore: number;
  healthStatus: string | null;
  evaluatedAt: string;
  marketRegime?: string | null;
}

export interface StrategyVariantDto {
  id: number;
  baseStrategyId: number;
  name: string;
  parameterOverridesJson: string;
  isActive: boolean;
  shadowSignalCount: number;
  requiredSignals: number;
  shadowWinRate: number;
  shadowExpectedValue: number;
  shadowSharpeRatio: number;
  baseWinRate: number;
  baseExpectedValue: number;
  isPromoted: boolean;
  comparisonResultJson: string | null;
  startedAt: string;
  completedAt: string | null;
}

/** Body for `POST /strategy/health/recent`. Fetches the last N snapshots for each id. */
export interface GetRecentStrategySnapshotsRequest {
  strategyIds: number[];
  count?: number;
}

/**
 * One recorded promotion-gate attempt — element of
 * `GET /strategy/{id}/promotion-gate-history`.
 *
 * Distinct from `PromotionGatesDto`, which is a live re-evaluation. This is what
 * the auto-promote phase actually decided, including the outcomes a live
 * re-evaluation cannot reproduce: budget timeouts and evidence-unchanged skips.
 */
export interface PromotionGateEvaluationDto {
  id: number;
  evaluatedAtUtc: string;

  /** `Passed` | `Rejected` | `TimedOut` | `SkippedEvidenceUnchanged` | `Errored`. */
  outcome: string;
  passed: boolean;

  /**
   * Whether the attempt reached an actual verdict. A timeout, a skip and an
   * error did NOT — the strategy was never judged — and must never be rendered
   * as a rejection. Conflating the two is how strategy 653 spent a day looking
   * like a considered no.
   */
  isVerdict: boolean;

  /** Every breached gate with its measured value and threshold. Null on a pass. */
  failureSummary: string | null;

  /** One entry per gate that ran — including passes and auto-skips, with reasons. */
  diagnostics: string[];

  /**
   * Every gate's verdict in evaluation order, as Submit for approval shows them. Empty for attempts
   * that reached no verdict and for attempts recorded before the engine stored them.
   */
  gates?: StrategyApprovalGateDto[];

  /** C2 structured rows (outcome, value vs threshold); empty for attempts recorded before 2026-11-07. */
  rows?: PromotionGateRowDto[] | null;

  /** The breached gates, split out of the summary for listing. */
  failures: string[];

  backtestRunId: number | null;

  /**
   * Full CPCV output, including every per-fold Sharpe — not just the summary.
   *
   * `method` distinguishes the two variants, which are NOT comparable: a
   * `BacktestReplay` figure is a per-TRADE Sharpe of realised trades, while
   * `MlRetrainPerFold` is a per-SAMPLE model-discrimination score an order of
   * magnitude smaller. Only the former is thresholded by the gate.
   */
  cpcv: CpcvDistributionDto | null;

  durationMs: number;
  budgetMs: number;
  trigger: string | null;
  timeoutCountAtAttempt: number;
}

/** CPCV output as stored on a gate evaluation. */
export interface CpcvDistributionDto {
  strategyId: number;
  fromDate: string;
  toDate: string;
  nGroups: number;
  kTestGroups: number;
  /** One Sharpe per C(N,K) fold — the expensive part of CPCV, and the part worth seeing. */
  sharpeDistribution: number[];
  medianSharpe: number;
  p25Sharpe: number;
  p75Sharpe: number;
  deflatedSharpe: number;
  probabilityOfOverfitting: number;
  /** `BacktestReplay` (gated, per-trade) | `MlRetrainPerFold` (diagnostic, per-sample) | `None`. */
  method: string;
  /** Median of the non-gating per-sample diagnostic, when it was run. */
  mlRetrainMedianSharpe: number | null;
  mlRetrainFolds: number | null;
}

/**
 * The latest backtest, walk-forward and optimization run for one strategy —
 * response element of `POST /strategy/runs/latest`.
 *
 * Only the fields the strategies grid renders. In particular the backtest's
 * return arrives as one computed percent rather than as `totalReturn` +
 * `resultJson` + the two balances for the client to reduce: the engine applies
 * that precedence (column, then `resultJson.TotalReturn`, then recompute from
 * balances) so the widest column on the row never has to cross the wire.
 *
 * A strategy with no runs of a kind still gets an entry, with those fields null.
 */
export interface LatestStrategyRunsDto {
  strategyId: number;

  backtestRunId: number | null;
  backtestStatus: string | null;
  backtestAt: string | null;
  /** PERCENT of initial balance — never a fraction, never rescale it. */
  backtestReturnPct: number | null;

  walkForwardRunId: number | null;
  walkForwardStatus: string | null;
  walkForwardAt: string | null;
  walkForwardAverageOutOfSampleScore: number | null;

  optimizationRunId: number | null;
  optimizationStatus: string | null;
  optimizationAt: string | null;
  optimizationBestHealthScore: number | null;
  optimizationBaselineHealthScore: number | null;
}

/**
 * Capacity-curve point for a single AUM tier. The strategy was simulated at
 * `aumTier` and the resulting Sharpe / PF / max-DD were recorded; `meetsFloor`
 * is `true` when Sharpe stayed above the operator-set floor fraction of the
 * baseline (typically 50% of `baselineSharpe`).
 */
export interface CapacityTierDto {
  aumTier: number;
  sharpeAtTier: number;
  profitFactorAtTier: number;
  maxDrawdownPctAtTier: number;
  meetsFloor: boolean;
}

export interface StrategyCapacityProfileDto {
  strategyId: number;
  baselineAum: number;
  baselineSharpe: number;
  /** Largest AUM tier where Sharpe stayed above the floor; 0 when none passed. */
  capacityFloorAum: number;
  computedAt: string;
  tiers: CapacityTierDto[];
}

/** One per-strategy entry in the allocator's snapshot. */
export interface StrategyAllocationWeightEntry {
  strategyId: number;
  strategyName: string;
  symbol: string;
  weight: number;
  recentSharpe: number;
  observationCount: number;
  computedAt: string;
}

/**
 * Snapshot of the meta-allocator's current weights across the active portfolio.
 * Operators read this to see which strategies are throttled (weight < 1.0) and
 * the Sharpe ratio that drove the throttle.
 */
export interface StrategyAllocationWeightsDto {
  coveredStrategies: number;
  throttledStrategies: number;
  targetSharpe: number;
  minWeight: number;
  latestComputedAt: string;
  entries: StrategyAllocationWeightEntry[];
}

/** One row of the FWER report's per-hypothesis-class breakdown. */
export interface HypothesisClassFwerEntry {
  hypothesisClass: string;
  activeStrategies: number;
  trialsInWindow: number;
  bonferroniSurvivors: number;
}

export interface StrategyRejectionReasonDto {
  reason: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
}

export interface StrategyRejectionStageDto {
  stage: string;
  count: number;
  reasons: StrategyRejectionReasonDto[];
}

/**
 * Per-strategy aggregate of `SignalRejectionAudit` rows over an optional UTC
 * window. Stages are ordered by total count desc; reasons within a stage by
 * count desc. Powers the strategy-detail "Pipeline rejections" panel.
 */
export interface StrategyRejectionDistributionDto {
  strategyId: number;
  from: string | null;
  to: string | null;
  totalRejections: number;
  stages: StrategyRejectionStageDto[];
}

/** Body for `POST /strategy/{id}/rejection-distribution`. */
export interface GetStrategyRejectionDistributionRequest {
  from?: string | null;
  to?: string | null;
}

export interface EquityCurvePointDto {
  closedAt: string;
  realizedPnL: number;
  cumulativePnL: number;
}

/**
 * Per-strategy realised cumulative-PnL series powering the compare-page
 * overlay. Server returns chronological points capped at 5,000 entries.
 */
export interface StrategyEquityCurveDto {
  strategyId: number;
  from: string | null;
  to: string | null;
  pointCount: number;
  finalCumulativePnL: number;
  points: EquityCurvePointDto[];
  /** What the P&L columns are in (engine fu-engine item 5). Absent on older engines = Currency. */
  unit?: EquityCurveUnit;
  /** Which accounts the curve covers. Absent on older engines = All. */
  accountKind?: EquityCurveAccountKind;
  /** True when older points exist than the first one returned (newest-N window). */
  truncated?: boolean;
}

/** `Currency`: realised P&L per closed position; `R`: one point per trade decision at its mean R. */
export type EquityCurveUnit = 'Currency' | 'R';
/** `Live` = real positions on real accounts, `Paper` = paper positions / IsPaper accounts. */
export type EquityCurveAccountKind = 'All' | 'Live' | 'Paper';

/**
 * One row of `GET strategy/{id}/lifecycle-history?limit=` (CONTRACT K1, strategy program batch 7), newest first: a
 * change of the strategy's lifecycle stage and/or status, where it came from and the configuration it applied to.
 * `source` is a worker name, `Operator` or `Backfill` (rows reconstructed from older records). An engine without
 * the endpoint answers 404 — consumers fall back to milestones.
 */
export interface StrategyLifecycleTransitionDto {
  strategyId: number;
  fromStage: string | null;
  toStage: string;
  fromStatus: string | null;
  toStatus: string | null;
  reason: string;
  source: string;
  actor: string | null;
  strategyConfigHash: string | null;
  occurredAtUtc: string;
}

/** Body for `POST /strategy/{id}/equity-curve`. Every field optional (older engines ignore the new ones). */
export interface GetStrategyEquityCurveRequest {
  from?: string | null;
  to?: string | null;
  /** Newest N points, 1..5000 (engine default 5000). */
  limit?: number | null;
  unit?: EquityCurveUnit;
  accountKind?: EquityCurveAccountKind;
}

/**
 * One row in the strategy-generation timeline. Status values today are
 * `Running` / `Completed` / `Failed`; `failureStage` + `failureMessage` are
 * populated only when status is `Failed`.
 */
export interface StrategyGenerationCycleRunDto {
  id: number;
  workerName: string;
  cycleId: string;
  status: string;
  fingerprint: string | null;
  startedAtUtc: string;
  completedAtUtc: string | null;
  durationMs: number | null;
  candidatesCreated: number;
  reserveCandidatesCreated: number;
  candidatesScreened: number;
  symbolsProcessed: number;
  symbolsSkipped: number;
  strategiesPruned: number;
  portfolioFilterRemoved: number;
  failureStage: string | null;
  failureMessage: string | null;
  lastUpdatedAtUtc: string;
}

/**
 * Portfolio-wide multiple-testing-tax report. Operator reads it to see how many
 * of the currently-active strategies would survive Bonferroni / Benjamini-
 * Hochberg corrections — a leading indicator that screening has approved more
 * strategies than the trial volume statistically supports.
 */
export interface PortfolioFwerReportDto {
  alpha: number;
  lookbackDays: number;
  totalTrialsInWindow: number;
  totalActiveStrategies: number;
  eligibleStrategies: number;
  bonferroniSurvivors: number;
  benjaminiHochbergSurvivors: number;
  benjaminiHochbergCriticalPValue: number;
  byHypothesisClass: HypothesisClassFwerEntry[];
}

export interface OptimizationRunDto {
  id: number;
  strategyId: number;
  triggerType: TriggerType;
  status: OptimizationRunStatus;
  iterations: number;
  bestParametersJson: string | null;
  bestHealthScore: number | null;
  baselineParametersJson: string | null;
  baselineHealthScore: number | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
  approvedAt: string | null;
}

export interface LivePriceDto {
  symbol: string | null;
  bid: number;
  ask: number;
  spread: number;
  timestamp: string;
}

/**
 * Account-aware live bid/ask snapshot for one (tradingAccountId, symbol)
 * pair. Returned by GET /market-data/account-live-price/{accountId}/{symbol}.
 * The Bid is sourced from the broker-agnostic symbol tick cache; the Ask
 * is derived as `bid + perAccountSpread` when SpreadStateStore has live
 * state for the account, falling back to the symbol-cache's Ask otherwise.
 * `source` makes the provenance explicit so the UI can label the lines.
 */
export interface AccountLivePriceDto {
  tradingAccountId: number;
  symbol: string;
  bid: number | null;
  ask: number | null;
  perAccountSpread: number | null;
  /** "AccountAware" | "SymbolFallback" | "None". */
  source: string;
  timestamp: string | null;
}

/** A single price/volume entry inside an OrderBookSnapshot's `levelsJson` payload. */
export interface OrderBookLevel {
  /** Price for this depth level. */
  P: number;
  /** Volume resting at this price level. */
  V: number;
}

/** Parsed shape of an OrderBookSnapshot's `levelsJson` payload. */
export interface OrderBookLevels {
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
}

export interface OrderBookSnapshotDto {
  id: number;
  symbol: string;
  bidPrice: number;
  askPrice: number;
  bidVolume: number;
  askVolume: number;
  spreadPoints: number;
  /** Raw JSON of beyond-top-of-book levels — null when the broker only exposes top-of-book. */
  levelsJson: string | null;
  instanceId: string;
  capturedAt: string;
}

/** One log event captured by the engine's in-memory ring buffer. */
export interface EngineLogEntryDto {
  timestamp: string;
  /** "Trace" | "Debug" | "Information" | "Warning" | "Error" | "Critical". */
  level: string;
  category: string;
  eventId: number;
  message: string;
  /** Stringified exception if the log entry carried one. */
  exception: string | null;
}

/** Response of GET /system/logs. */
export interface EngineLogPageDto {
  entries: EngineLogEntryDto[];
  bufferSize: number;
  bufferCapacity: number;
  /** How many entries have been overwritten since the buffer was initialised. */
  droppedCount: number;
}

/**
 * Fleet-wide EA trading window policy — when enabled, the engine auto-
 * rejects any TradeSignal generated outside the configured UTC window and,
 * if `flattenOnExit` is on, closes every open position + cancels every
 * pending order at the moment the window ends each day.
 */
export interface TradingWindowConfig {
  enabled: boolean;
  /** "HH:mm" UTC. Inclusive. */
  startUtc: string;
  /** "HH:mm" UTC. Exclusive. May be earlier than `startUtc` (window wraps midnight). */
  endUtc: string;
  /** Subset of "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun". */
  days: string[];
  flattenOnExit: boolean;
}

export interface EngineStatusDto {
  isRunning: boolean;
  activeStrategies: number;
  openPositions: number;
  pendingOrders: number;
  paperMode: string | null;
  checkedAt: string;
}

/** @deprecated Use EngineStatusDto instead */
export type HealthStatusDto = EngineStatusDto;

export interface ApiQuotaStatusDto {
  brokerKey: string | null;
  maxRequests: number;
  remainingRequests: number;
  isThrottled: boolean;
}

export interface TokenResponseDto {
  token: string;
  expiresAt: string;
  tokenType: string;
}

// ============================================================
// Ops / Admin (Phase 2)
// ============================================================

export interface KillSwitchStatusDto {
  enabled: boolean;
  reason: string | null;
  changedAt: string | null;
  changedBy: string | null;
}

export interface ToggleKillSwitchRequest {
  enabled: boolean;
  reason?: string | null;
}

export type WorkerHealthStatus = 'Healthy' | 'Degraded' | 'Failed' | 'Idle';

/**
 * Mirrors the engine's `WorkerHealthSnapshot` entity (the raw response shape
 * of `GET /health/workers`). Field names are camelCased copies of the C#
 * properties — keep this aligned with `WorkerHealthSnapshot.cs` when fields
 * are added/renamed engine-side.
 */
export interface WorkerHealthSnapshot {
  workerName: string;
  isRunning: boolean;
  isCompleted: boolean;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  lastCycleDurationMs: number;
  cycleDurationP50Ms: number;
  cycleDurationP95Ms: number;
  cycleDurationP99Ms: number;
  consecutiveFailures: number;
  errorsLastHour: number;
  successesLastHour: number;
  backlogDepth: number;
  lastQueueLatencyMs: number;
  queueLatencyP50Ms: number;
  queueLatencyP95Ms: number;
  lastExecutionDurationMs: number;
  executionDurationP50Ms: number;
  executionDurationP95Ms: number;
  retriesLastHour: number;
  recoveriesLastHour: number;
  configuredIntervalSeconds: number;
  capturedAt: string;
}

/**
 * Engine snapshot enriched with derived status, category, error rate, and
 * staleness flags. Produced client-side by `WorkersService.list()` so every
 * consumer sees the same derivation rather than re-implementing it.
 */
export interface WorkerHealthDto extends WorkerHealthSnapshot {
  /** Display name (= workerName, kept for convenience). */
  name: string;
  /** First CamelCase segment of the worker name — e.g. "ML", "Strategy", "Risk". */
  category: string;
  /** Derived from isRunning + consecutiveFailures + errorRate + staleness. */
  status: WorkerHealthStatus;
  /** errorsLastHour / (errorsLastHour + successesLastHour); 0 when no activity. */
  errorRate: number;
  /** Seconds since lastSuccessAt observed at capturedAt time. */
  staleSeconds: number | null;
  /** True when staleSeconds exceeds 3× the configured interval (floor 5 min). */
  isStale: boolean;
}

export type EAInstanceStatus = 'Active' | 'Disconnected' | 'ShuttingDown';

export interface EAInstanceDto {
  id: number;
  instanceId: string;
  tradingAccountId: number;
  symbols: string;
  chartSymbol: string;
  chartTimeframe: string;
  isCoordinator: boolean;
  status: EAInstanceStatus;
  lastHeartbeat: string;
  eaVersion: string;
  registeredAt: string;
  deregisteredAt: string | null;
}

// ──────────────────────────────────────────────────────────────────────────────
// EA admin management (/admin/ea/* endpoints)
//
// The rich-state envelope is intentionally schemaless on the wire (jsonb on
// the engine, JsonElement on the way out, parsed by the UI as a free record).
// The keys listed in `EAStatePayload` reflect the v8.47.13x EA — they may
// grow over time. Components should render defensively (use `?? '—'`, treat
// unknown values as informational).
// ──────────────────────────────────────────────────────────────────────────────

export type EAStateMachineState =
  | 'INITIALIZING'
  | 'RUNNING'
  | 'SAFE_MODE'
  | 'BROKER_DISCONNECTED'
  | 'SAFETY_STOP'
  | 'SAFETY_PAUSE'
  | 'MARKET_CLOSED'
  | 'SHUTTING_DOWN'
  | string;

export type EASafetyStopCategory =
  'NONE' | 'INFRA' | 'DAILY_RESET' | 'CAS_EXHAUSTION' | 'COMPLIANCE' | string;

/** Rich-state envelope the EA pushes with each heartbeat (engine persists as jsonb). */
export interface EAStatePayload {
  stateMachine?: EAStateMachineState;
  safetyStopCategory?: EASafetyStopCategory;
  killSwitchActive?: boolean;
  globalSafetyStop?: boolean;
  brokerConnected?: boolean;
  isCoordinator?: boolean;
  httpCircuitOpen?: boolean;
  deadManSwitchArmed?: boolean;
  engineFailuresConsec?: number;
  reconDriftConsecutive?: number;
  orderQueueSize?: number;
  orderQueueUsagePct?: number;
  retryQueuePending?: boolean;
  retryQueueCount?: number;
  pendingCommandAcks?: number;
  gvarTotal?: number;
  gvarLasc?: number;
  gvarUsageHigh?: boolean;
  // ── Phase-5a: chart-panel parity (v8.47.141+) ─────────────────────────
  /** Open positions held by this EA instance. */
  positionCount?: number;
  /** Signals processed since the heartbeat counter last reset. */
  signalsProcessed?: number;
  /** Net daily P&L (account currency) for this instance. */
  dailyPnL?: number;
  /** True when this instance's DAILY_RESET SAFETY_STOP was triggered by the
   * daily profit target (vs the daily loss limit). */
  dailyProfitTargetHit?: boolean;
  /** Currently-effective daily profit target ($, account currency). 0 = disabled.
   * Echoed by the EA heartbeat (v8.47.210+) so the detail page can show what's set. */
  dailyProfitTargetAbs?: number;
  /** Currently-effective daily profit target (% of start-of-day equity). 0 = disabled. */
  dailyProfitTargetPct?: number;
  /** Broker-time Unix seconds of the most recent signal accepted; 0 = none yet. */
  lastSignalAtUnix?: number;
  /** Engine /health/ping reachable from this EA. */
  engineReachable?: boolean;
  /** Rolling fraction of successful HTTP requests in the recent window (0..1). */
  httpSuccessRate?: number;
  /** "HTTP" or "DLL". */
  transportMode?: string;
  /** Transport-level connection (HTTP socket / DLL bridge handshake). */
  transportConnected?: boolean;
  /** Order-queue capacity — pair with orderQueueSize to render usage %. */
  orderQueueCapacity?: number;
  /** Order-fill success rate (0..1). */
  fillRate?: number;
  /** Average broker execution latency in milliseconds. */
  avgLatencyMs?: number;
  /** Average requested-vs-fill slippage in points. */
  avgSlippagePoints?: number;
  /** Execution latency percentiles in milliseconds. */
  latencyP50Ms?: number;
  latencyP95Ms?: number;
  latencyP99Ms?: number;
  /**
   * OnTimer cycle latency in milliseconds (EA v8.47.222+).
   *
   * The EA's headline health metric: OnTimer is the only HTTP path and runs a
   * 9-phase 1s cycle, so a rising p95 means phases are being shed. Absent on
   * older EA builds — treat undefined as "not reported", not as zero.
   */
  onTimerP50Ms?: number;
  onTimerP95Ms?: number;
  onTimerP99Ms?: number;
  onTimerMaxMs?: number;
  /** Alarm SLA for onTimerP95Ms. Shipped by the EA so the UI cannot drift from it. */
  onTimerP95TargetMs?: number;
  /** Hard per-cycle budget above which the EA sheds LOW/NORMAL phases. */
  onTimerBudgetMs?: number;
  /** True when the EA's own breach gauge is asserting. */
  onTimerP95Breach?: boolean;
  /** First owned symbol — the "primary" used for spread / tick display. */
  primarySymbol?: string;
  /** Bid-ask spread in points on the primary symbol. */
  primarySpreadPoints?: number;
  /**
   * Wall-clock age (seconds) of the most recent *advancing* broker tick on
   * the primary symbol.  EA-computed against `TimeLocal()`, not broker time
   * — broker time freezes on weekends/holidays and would report 0s forever.
   * `-1` sentinel: no tick observed yet.
   */
  lastTickAgeSec?: number;
  /** "OPEN" if broker connected + fresh tick + state ≠ MARKET_CLOSED, else "CLOSED". */
  marketState?: 'OPEN' | 'CLOSED' | 'UNKNOWN' | string;
  /** Phase-4: current values of the EA's configuration inputs. */
  inputs?: EAConfigInputs;
  /** Self-heal C1 (EA v8.47.259+): plain diagnostics — permissions, auth, recovery, templates. */
  diag?: EADiag;
  // Defensive: tolerate future EA-added keys.
  [key: string]: unknown;
}

/**
 * Phase-4: current values of the EA's configuration inputs carried in the
 * heartbeat envelope.  Hot-reloadable fields (the first 16) mirror the EA's
 * g_cfg* shadows and can be updated live via POST /admin/ea/{id}/config; the
 * remaining read-only fields mirror Inp* declarations frozen at attach time.
 * Both blocks are present so the admin UI can render the full picture
 * (Editable / Read-only tabs) without a second round-trip.
 */
export interface EAConfigInputs {
  // ── Hot-reloadable ──
  tickThrottleMs?: number;
  signalPollSec?: number;
  positionSyncSec?: number;
  accountSyncSec?: number;
  heartbeatSec?: number;
  commandPollSec?: number;
  entryToleranceBandPct?: number;
  entryToleranceTpFrac?: number;
  entryToleranceMaxSignalAgeSec?: number;
  maxSlippagePoints?: number;
  maxSlippageSlFrac?: number;
  maxSpreadSlFrac?: number;
  maxOrderRetries?: number;
  httpTimeoutData?: number;
  httpTimeoutOrder?: number;
  maxNotionalExposurePct?: number;
  maxPeakDrawdownPct?: number;
  flashCrashPct?: number;
  engineTimeoutSec?: number;
  dailyProfitTargetAbs?: number;
  dailyProfitTargetPct?: number;

  // Phase-4d: legacy safety knobs (already hot-reloadable via CB.HotReload).
  maxPosPerSymbol?: number;
  maxLotPerOrder?: number;
  maxSpreadPoints?: number;
  maxConsecLosses?: number;
  consecLossPauseMin?: number;
  maxDailyLossPerSymbolPct?: number;
  maxOpenPositions?: number;
  maxDailyLossPct?: number;
  maxOrdersPerMin?: number;
  maxTotalLots?: number;

  // Phase-4c hot-reloadable additions
  engineFailThreshold?: number;
  unmatchedDealExpirySec?: number;
  safeModeTimeoutSec?: number;
  backfillBars?: number;
  backfillChunkSize?: number;
  specRefreshHour?: number;
  tickBufferMax?: number;
  engineBaseUrl?: string;
  logLevel?: string;
  enableFileLogging?: boolean;
  enableChartPanel?: boolean;
  enableChartMarkers?: boolean;

  // Strategy program batch 8 — tick-gap filler. The three values are the EFFECTIVE ones (an engine override
  // when `mdGapFillOverride` is true, else the chart inputs); `mdGapFillActive` = the filler is running.
  // Absent on EA builds before 8.47.287.
  mdGapFill?: boolean;
  mdGapFillRemote?: boolean;
  mdGapFillMaxAgeHours?: number;
  mdGapFillOverride?: boolean;
  mdGapFillActive?: boolean;

  // ── Read-only (truly load-bearing — restart required) ──
  // NOTE: engineBaseUrl moved into the hot-reloadable block above in
  // v8.47.234 — it is now a probe-gated live override, not restart-only.
  symbols?: string;
  symbolMapping?: string;
  timeframes?: string;
  instanceLabel?: string;
  magicNumber?: number;
  useAsyncOrders?: boolean;
  useDllTransport?: boolean;
  dllBridgeHost?: string;
  dllBridgePort?: number;
  dllBridgeUseTls?: boolean;
  dllBridgeStrictTls?: boolean;
  dllBridgeCertFingerprint?: string;
  coordinatorStaleSec?: number;
  casEscalateThreshold?: number;

  // Defensive: tolerate future EA-added keys.
  [key: string]: unknown;
}

/**
 * A saved EA config profile (GET /admin/ea/profiles).
 *
 * Profiles exist because instance configuration previously lived ONLY as
 * runtime state inside a live EA: the "reference" config could be reproduced
 * only by reading one instance's heartbeat and hand-writing the same JSON
 * everywhere else. That made drift invisible — on 2026-08-20 three accounts
 * were found running with spread and consecutive-loss guards effectively
 * disabled because an older per-instance override had been keyed to instance
 * ids that no longer existed after their terminals were re-attached.
 *
 * `configJson` deliberately EXCLUDES identity/connectivity fields
 * (instanceId, symbols) — a profile is applied to many instances, and symbol
 * ownership is exclusive per account.
 */
export interface EaConfigProfile {
  id: number;
  name: string;
  description?: string | null;
  /** JSON object: knob name -> value. Absent knobs are left untouched on apply. */
  configJson: string;
  fieldCount: number;
  capturedFromInstanceId?: string | null;
  createdAt: string;
  createdBy?: string | null;
  lastAppliedAt?: string | null;
  appliedCount: number;
}

/** Body for POST /admin/ea/profiles (create when `id` omitted, else update). */
export interface SaveEaConfigProfileRequest {
  id?: number;
  name: string;
  description?: string | null;
  configJson: string;
}

/** Body for POST /admin/ea/{instanceId}/capture-profile. */
export interface CaptureEaConfigProfileRequest {
  instanceId: string;
  name: string;
  description?: string | null;
}

/** Body for POST /admin/ea/profiles/{id}/apply. */
export interface ApplyEaConfigProfileRequest {
  profileId?: number;
  instanceIds: string[];
}

/**
 * Result of applying a profile. Partial success is expected and normal: each
 * target is independent, so one disconnected EA must not prevent the rest
 * being configured. `failures` carries per-target detail.
 */
export interface ApplyProfileResult {
  profileName: string;
  fieldsApplied: number;
  targets: string[];
  failures: string[];
}

/** Returned by GET /admin/ea — one row per registered EA instance. */
export interface EAFleetItem {
  /** Numeric EAInstance id (engine since 2026-10-19; absent from older engines). */
  id?: number;
  instanceId: string;
  tradingAccountId: number;
  symbols: string;
  chartSymbol: string;
  chartTimeframe: string;
  isCoordinator: boolean;
  status: EAInstanceStatus;
  eaVersion: string;
  registeredAt: string;
  lastHeartbeat: string;
  lastStateUpdatedAt: string | null;
  deregisteredAt: string | null;
}

/** One EA instance selectable as a candle-stream source. */
export interface CandleStreamInstance {
  instanceId: string;
  accountId: number;
  accountName: string | null;
  brokerName: string | null;
  status: number;
  chartSymbol: string | null;
  symbols: string | null;
  lastHeartbeat: string | null;
}

/** A per-symbol candle-source override. */
export interface CandleStreamOverride {
  symbol: string;
  instanceId: string;
}

/** Returned by GET /admin/ea/candle-source — current single-source selection + fleet. */
export interface CandleStreamSource {
  globalInstanceId: string | null;
  perSymbol: CandleStreamOverride[];
  fleet: CandleStreamInstance[];
}

/** Body for PUT /admin/ea/candle-source. Omit `symbol` for the global default; empty `instanceId` clears. */
export interface SetCandleStreamSourceRequest {
  symbol?: string | null;
  instanceId?: string | null;
  /**
   * Designate even though the engine's pre-flight finds no live-eligible ticks from the instance (or its data program)
   * for the symbol(s) it takes over (engine 2026-12-16). Requires `reason`; both are audited.
   */
  force?: boolean;
  /** Why the pre-flight is overridden: required with `force`, 10–500 characters. */
  reason?: string | null;
}

/** Returned by GET /admin/ea/{instanceId} — single-instance detail incl. state envelope. */
export interface EAInstanceDetail {
  /** Numeric EAInstance id (engine since 2026-10-19; absent from older engines). */
  id?: number;
  instanceId: string;
  tradingAccountId: number;
  symbols: string;
  chartSymbol: string;
  chartTimeframe: string;
  isCoordinator: boolean;
  status: EAInstanceStatus;
  eaVersion: string;
  registeredAt: string;
  lastHeartbeat: string;
  lastStateUpdatedAt: string | null;
  deregisteredAt: string | null;
  lastProcessedDeltaSequence: number | null;
  lastProcessedPositionSnapshotSequence: number | null;
  lastProcessedOrderSnapshotSequence: number | null;
  lastProcessedDealSnapshotSequence: number | null;
  state: EAStatePayload | null;
  /**
   * Broker-synced account envelope (balance / equity / margin) for the
   * EA's linked TradingAccount, freshened on every Phase-5 account-sync.
   * Null when the EA hasn't pushed its first sync yet (early registration).
   */
  account: EAInstanceAccountSnapshot | null;
}

export interface EAInstanceAccountSnapshot {
  accountName: string;
  brokerName: string;
  brokerServer: string;
  currency: string;
  leverage: number;
  accountType: string;
  marginMode: string;
  isPaper: boolean;
  balance: number;
  equity: number;
  marginUsed: number;
  marginAvailable: number;
  /** (Equity + Credit) / MarginUsed × 100, in percent. 0 when no positions. */
  marginLevel: number;
  /** Unrealised P&L on open positions. */
  profit: number;
  /** Broker-extended credit line — 0 on most accounts. */
  credit: number;
  /** "Percent" | "Money" — interpretation of margin SO call/stop-out. */
  marginSoMode: string;
  marginSoCall: number;
  marginSoStopOut: number;
  lastSyncedAt: string;
}

export type EAAuditSeverity = 'INFO' | 'WARN' | 'ERROR' | 'CRIT' | string;

/** Returned by GET /admin/ea/{instanceId}/audit. */
export interface EAAuditTimelineItem {
  id: number;
  occurredAt: string;
  receivedAt: string;
  severity: EAAuditSeverity;
  eventType: string;
  symbol: string;
  details: string;
  value: number;
  correlationId: string | null;
}

export interface EAAuditTimelineQuery {
  from?: string;
  to?: string;
  /** Case-insensitive prefix match against EventType. */
  eventType?: string;
  /** 1..2000. Defaults to 200 server-side. */
  take?: number;
}

// ── v8.47.172: per-(EA × account × signal) rejection log ────────────────

/**
 * Top-level grouping for {@link SignalRejectionEventDto}.  See
 * `docs/SIGNAL_REJECTION_VISIBILITY.md` for the canonical taxonomy of
 * `subStage` values per stage.
 */
export type SignalRejectionStage = 'Local' | 'Engine' | 'Broker';

/**
 * One row of the rejection log — every reason an EA / engine / broker
 * declined to act on a signal for a specific account.  Returned by
 * `GET /signal-rejection` (paged list, admin filters) and
 * `GET /trade-signal/{id}/rejections` (per-signal account-attempts panel).
 */
export interface SignalRejectionEventDto {
  id: number;
  tradeSignalId: number;
  tradingAccountId: number;
  eaInstanceId: string;
  stage: SignalRejectionStage;
  subStage: string;
  reason: string;
  metadataJson: string | null;
  correlationId: string | null;
  createdAt: string;
  /** Joined from TradeSignal.Symbol for admin-UI rendering convenience. */
  symbol: string | null;
  /** Joined from TradeSignal.Direction. */
  signalDirection: string | null;
}

// ── Admin notification bell ────────────────────────────────────────────────

/** One row in the unified admin notification feed. */
export interface NotificationFeedItem {
  /** Stable composite id (`alert:123`, `ealog:42`, `rej:7`, `ea:9:1`). */
  id: string;
  /** Source bucket — drives filter chips + iconography. */
  source:
    | 'Alert'
    | 'EALog'
    | 'SignalRejection'
    | 'EAState'
    | 'AnalysisMonitor'
    | 'ChartAlert'
    | 'ScriptAlert';
  /** Mute axis — `alert:PriceLevel`, `ealog:ERROR:OrderExecutor`, etc. */
  typeKey: string;
  /** "Info" | "Medium" | "High" | "Critical" — mirrors `AlertSeverity`. */
  severity: string;
  title: string;
  subtitle: string | null;
  symbol: string | null;
  instanceId: string | null;
  occurredAtUtc: string;
  /** Click-through route inside the admin UI. */
  linkRoute: string | null;
  linkParams: Record<string, string> | null;
  /** Item's `occurredAt` is at-or-before the operator's lastReadAtUtc. */
  isRead: boolean;
  /** This `typeKey` is currently muted by the operator. */
  isMuted: boolean;
  /**
   * Per-source rich-context list shown in the bell's detail modal.
   * Insertion order is preserved so producers control field ordering.
   * Values are raw strings — the modal handles JSON / monospace rendering.
   */
  details: DetailField[] | null;
}

export interface DetailField {
  label: string;
  value: string;
}

export interface MutedTypeDto {
  typeKey: string;
  mutedUntilUtc: string;
}

export interface NotificationFeedResult {
  items: NotificationFeedItem[];
  unreadCount: number;
  lastReadAtUtc: string | null;
  activeMutes: MutedTypeDto[];
}

export interface MarkAllNotificationsReadRequest {
  asOfUtc?: string;
}

export interface MuteNotificationRequest {
  typeKey: string;
  durationHours: number;
}

export interface UnmuteNotificationRequest {
  typeKey: string;
}

/** Filter parameters for the rejection-log queries. */
export interface SignalRejectionQuery {
  currentPage?: number;
  itemCountPerPage?: number;
  eaInstanceId?: string;
  tradingAccountId?: number;
  tradingAccountIds?: number[];
  signalId?: number;
  /** "Local" | "Engine" | "Broker" — case-insensitive on the engine side. */
  stage?: SignalRejectionStage | string;
  /** Substring match against SubStage. */
  subStage?: string;
  symbol?: string;
  createdFrom?: string;
  createdTo?: string;
}

// ── Phase-12: terminal supervisor (cross-broker MT5 lifecycle) ──────────

/** One MT5 install a daemon advertises — broker-account-pinned. */
export interface TerminalInstallDto {
  installId: string;
  name: string;
  executable: string | null;
  brokerName: string | null;
  accountLogin: string | null;
  /** True when this is the canonical source bundle clone-mt5 reads from
   *  (`wine-mt5-default` slug, or any install under the original Wine
   *  prefix).  Admin UI hides the Remove button when set. */
  isDefault?: boolean;
}

/** A registered sidecar daemon. */
export interface TerminalDaemonDto {
  id: number;
  daemonId: string;
  name: string;
  baseUrl: string;
  registeredAt: string;
  lastSeenAt: string;
  isOnline: boolean;
  installs: TerminalInstallDto[];
  /** C9: the supervisor's version, platform and self-update state (absent from older engines). */
  supervisor?: DaemonSupervisorDto | null;
}

/**
 * C9: a daemon's supervisor against the newest published bundle of its platform. `updateState`:
 * `unknown` (does not report its version), `no-release`, `current`, `available` (automatic updates
 * off), `updating` (offered, not switched yet), `failed` (offered 30 min without switching).
 */
export interface DaemonSupervisorDto {
  version: string | null;
  platform: string | null;
  latestVersion: string | null;
  updateState: 'unknown' | 'no-release' | 'current' | 'available' | 'updating' | 'failed' | string;
  offeredVersion: string | null;
  offeredAt: string | null;
  autoUpdate: boolean;
}

/** One running (or recently-closed) MT5 terminal session. */
export interface TerminalSessionDto {
  id: number;
  daemonId: number;
  daemonName: string;
  daemonSessionId: string;
  installId: string;
  pid: number | null;
  status: string;
  reason: string | null;
  launchedAt: string;
  lastSeenAt: string;
  stoppedAt: string | null;
}

export interface LaunchTerminalRequest {
  daemonId: number;
  installId: string;
  reason?: string | null;
}

// ── Phase-15 wave 1: per-daemon install management ──────────────────────

/**
 * Full install schema returned by GET /admin/terminals/daemons/{id}/installs.
 * Distinct from the summary in TerminalDaemonDto.installs (which lacks
 * extraArgs + wineBinary because the dropdown doesn't need them).
 */
export interface DaemonInstallDto {
  installId: string;
  name: string;
  executable: string;
  useWine: boolean;
  extraArgs: string[];
  brokerName: string;
  accountLogin: string;
  wineBinary: string | null;
  /** Wine prefix root — auto-derived from `executable` at register time when omitted. */
  winePrefix?: string | null;
  /** True when this is the canonical source bundle that `clone-mt5` reads from
   *  to seed every broker clone (`wine-mt5-default` slug, or any install whose
   *  executable lives under `~/Library/Application Support/net.metaquotes.wine.metatrader5/`).
   *  Admin UI MUST hide the Remove button for these — removing the default install
   *  orphans the daemon and breaks every future `+ Add broker terminal` flow. */
  isDefault?: boolean;
}

/** Body for POST /admin/terminals/daemons/{id}/installs/clone-mt5. */
export interface CloneMt5OnDaemonRequest {
  brokerSlug: string;
  sourceAppPath?: string | null;
}

/**
 * Returned by clone-mt5.  Tells the operator where the cloned bundle
 * ended up + what to point the subsequent register call at, plus a
 * human-readable next-steps script for the UI to render verbatim.
 */
export interface DaemonCloneMt5Response {
  brokerSlug: string;
  bundlePath: string;
  expectedExecutable: string;
  winePrefix: string;
  bundleId: string;
  nextSteps: string[];
}

/** Body for POST /admin/terminals/daemons/{id}/installs/register. */
export interface RegisterInstallOnDaemonRequest {
  installId: string;
  executable: string;
  name?: string | null;
  useWine?: boolean;
  wineBinary?: string | null;
  extraArgs?: string[];
}

/** Body for PATCH /admin/terminals/daemons/{id}/installs/{installId}. */
export interface PatchInstallOnDaemonRequest {
  name?: string | null;
  extraArgs?: string[] | null;
  useWine?: boolean | null;
  wineBinary?: string | null;
  brokerName?: string | null;
  accountLogin?: string | null;
}

/** Response from POST /admin/terminals/daemons/{id}/restart. */
export interface DaemonRestartResponse {
  ok: boolean;
  scheduledExitInMs: number;
}

/** Response from POST /admin/terminals/daemons/{id}/rotate-api-key. */
export interface DaemonRotateApiKeyResponse {
  ok: boolean;
  newApiKey: string;
  remediation: string;
}

/** Response from GET /admin/terminals/daemons/{id}/logs/tail. */
export interface DaemonLogTailResponse {
  path: string;
  lines: string[];
  available: boolean;
}

// ── Orphan MT5 processes ────────────────────────────────────────────────

/** Row from GET /admin/terminals/daemons/{id}/orphans. */
export interface DaemonOrphanDto {
  pid: number;
  name: string | null;
  exePath: string | null;
  cmdline: string;
  startedAt: string;
  /** install_id whose executable path matches this process — null when no match. */
  installHint: string | null;
}

/** Body for POST /admin/terminals/daemons/{id}/orphans/{pid}/kill. */
export interface KillOrphanRequest {
  /** SIGTERM grace before SIGKILL (clamped to [0, 60] by the daemon). */
  graceSeconds?: number;
  /** Skip SIGTERM and SIGKILL immediately — use when MT5 is unresponsive. */
  force?: boolean;
}

/** Response from POST /admin/terminals/daemons/{id}/orphans/{pid}/kill. */
export interface DaemonKillOrphanResponse {
  ok: boolean;
  pid: number;
  method: string;
  exitedWithinGrace: boolean;
}

// ── Observability (Phase-16) ────────────────────────────────────────────

export interface FleetEaSummary {
  total: number;
  active: number;
  idleOverStale: number;
  disconnected: number;
  coordinators: number;
  distinctAccounts: number;
  distinctVersions: number;
  oldestHeartbeat: string | null;
}
export interface FleetDaemonSummary {
  total: number;
  online: number;
  offline: number;
}
export interface FleetSessionSummary {
  running: number;
  closed: number;
}
export interface FleetObservabilityDto {
  generatedAt: string;
  eas: FleetEaSummary;
  daemons: FleetDaemonSummary;
  sessions: FleetSessionSummary;
  staleThresholdMinutes: number;
}

export interface EAObservabilityHighlights {
  stateMachine: string | null;
  safetyStopCategory: string | null;
  marketState: string | null;
  brokerConnected: boolean | null;
  engineReachable: boolean | null;
  killSwitchActive: boolean | null;
  globalSafetyStop: boolean | null;
  httpSuccessRate: number | null;
  httpCircuitOpen: boolean | null;
  gvarUsageHigh: boolean | null;
  gvarTotal: number | null;
  positionCount: number | null;
  orderQueueSize: number | null;
  orderQueueCapacity: number | null;
  dailyPnL: number | null;
  dailyProfitTargetHit: boolean | null;
  latencyP95Ms: number | null;
  latencyP99Ms: number | null;
  lastTickAgeSec: number | null;
  pendingCommandAcks: number | null;
}

export interface EAObservabilityDto {
  instanceId: string;
  status: string;
  eAVersion: string;
  isCoordinator: boolean;
  tradingAccountId: number;
  registeredAt: string;
  lastHeartbeat: string;
  heartbeatAgeSec: number;
  lastStateUpdatedAt: string | null;
  stateAgeSec: number | null;
  highlights: EAObservabilityHighlights | null;
  rawState: string | null;
  generatedAt: string;
}

export interface EngineObservabilityDto {
  generatedAt: string;
  dbLatencyMs: number;
  openPositions: number;
  workingOrders: number;
  activeAccounts: number;
  outboxPending: number | null;
  metricsEndpoint: string;
}

/** Phase-9: log level on the wire.  Only WARN/ERROR forwarded today. */
export type EALogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | string;

/** Returned by GET /admin/ea/{instanceId}/logs. */
export interface EALogTimelineItem {
  id: number;
  occurredAt: string;
  receivedAt: string;
  level: EALogLevel;
  component: string;
  message: string;
  correlationId: string | null;
}

export interface EALogTimelineQuery {
  from?: string;
  to?: string;
  /** Exact match — 'WARN' or 'ERROR'. */
  level?: EALogLevel;
  /** Case-insensitive prefix match against Component. */
  component?: string;
  /** Free-text substring search across the message body. */
  search?: string;
  /** 1..2000. Defaults to 200 server-side. */
  take?: number;
}

// ── Command response envelopes ───────────────────────────────────────────────

/** Returned by every per-instance POST /admin/ea/{instanceId}/... command. */
export interface AdminCommandQueueResult {
  commandId: number;
  targetInstanceId: string;
  commandType: string;
}

/** Returned by every fleet POST /admin/ea/all/... command. */
export interface AdminFleetCommandResult {
  targeted: number;
  queued: number;
  targetedInstanceIds: string[];
  commandType: string;
}

// ── Per-instance command request bodies ──────────────────────────────────────

export interface ForceSafetyStopRequest {
  category?: 'COMPLIANCE' | 'INFRA' | 'DAILY_RESET' | 'CAS_EXHAUSTION' | null;
  reason?: string | null;
}
export interface ClearSafetyStopRequest {
  reason?: string | null;
}
export interface TriggerKillSwitchRequest {
  reason?: string | null;
  /** Defaults to true (flatten + halt). Pass false for "halt only". */
  closePositions?: boolean;
}
export interface ReleaseKillSwitchRequest {
  reason?: string | null;
}
export interface FlattenInstanceRequest {
  reason?: string | null;
}
export interface ResetCircuitBreakerRequest {
  scope?: 'symbol' | 'fleet' | 'both' | null;
  symbol?: string | null;
  reason?: string | null;
}
export interface FlushRetryQueueRequest {
  reason?: string | null;
}
export interface PurgeRetryQueueRequest {
  reason?: string | null;
}

/**
 * Per-instance config push body — Phase 2C admin wrapper around the engine-
 * wide UpdateEAConfigCommand. InstanceId is supplied via the route, but must
 * also be echoed in the body so System.Text.Json's `required` enforcement
 * passes — the controller's route-binding assignment of `command.InstanceId`
 * runs after JSON deserialisation, so the property is checked while still
 * unset. The body also carries the 10 safety knobs + Phase-4 hot-reloadables
 * (zero / undefined means "keep current").
 */
export interface UpdateInstanceConfigRequest {
  /** Required by the engine's `required string InstanceId` constraint; mirrors the route param. */
  instanceId?: string;
  // Safety knobs. Omitted (or 0) = keep current: the engine sends only positive values to the EA (batch 8 —
  // before it, every unset knob went out as 0, which switched the per-symbol daily-loss gate off).
  maxPosPerSymbol?: number;
  maxLotPerOrder?: number;
  maxSpreadPoints?: number;
  maxConsecLosses?: number;
  consecLossPauseMin?: number;
  maxDailyLossPerSymbolPct?: number;
  /**
   * The ONLY way to switch the per-symbol daily-loss gate off (engine sends 0 + this flag; EA ≥ 8.47.287 refuses a
   * bare 0). Never combine with a positive `maxDailyLossPerSymbolPct` (engine refuses).
   */
  disableMaxDailyLossPerSymbol?: true;
  maxOpenPositions?: number;
  maxDailyLossPct?: number;
  maxOrdersPerMin?: number;
  maxTotalLots?: number;

  // Phase-4 hot-reloadable input shadows (null = keep current).  The engine
  // emits the field only when set; the EA's HasField check applies values
  // that pass per-field range validation and silently ignores the rest.
  tickThrottleMs?: number | null;
  signalPollSec?: number | null;
  positionSyncSec?: number | null;
  accountSyncSec?: number | null;
  heartbeatSec?: number | null;
  commandPollSec?: number | null;
  entryToleranceBandPct?: number | null;
  entryToleranceTpFrac?: number | null;
  entryToleranceMaxSignalAgeSec?: number | null;
  maxSlippagePoints?: number | null;
  maxSlippageSlFrac?: number | null;
  maxSpreadSlFrac?: number | null;
  maxOrderRetries?: number | null;
  httpTimeoutData?: number | null;
  httpTimeoutOrder?: number | null;
  maxNotionalExposurePct?: number | null;
  maxPeakDrawdownPct?: number | null;
  flashCrashPct?: number | null;
  engineTimeoutSec?: number | null;
  dailyProfitTargetAbs?: number | null;
  dailyProfitTargetPct?: number | null;

  // Phase-4c
  engineFailThreshold?: number | null;
  unmatchedDealExpirySec?: number | null;
  safeModeTimeoutSec?: number | null;
  backfillBars?: number | null;
  backfillChunkSize?: number | null;
  specRefreshHour?: number | null;
  tickBufferMax?: number | null;
  engineBaseUrl?: string | null;
  logLevel?: string | null;
  enableFileLogging?: boolean | null;
  enableChartPanel?: boolean | null;
  enableChartMarkers?: boolean | null;
  /** Phase-13: owned-symbol CSV.  EA rejects empty / "CHART" / "ALL" and refuses removals that orphan open positions. */
  symbols?: string | null;

  // Batch 8 — tick-gap filler override. Absent = no change. Any of the three puts the EA on an engine override
  // (persisted across restarts); `mdGapFillOverride: 'clear'` drops it (back to the chart inputs) and wins over the
  // others, so it is sent alone.
  mdGapFill?: boolean;
  mdGapFillRemote?: boolean;
  /** 1..168. */
  mdGapFillMaxAgeHours?: number;
  mdGapFillOverride?: 'clear';
}

// ── Fleet command request bodies (mirror per-instance, no InstanceId) ────────

export interface FleetSafetyStopRequest {
  category?: 'COMPLIANCE' | 'INFRA' | 'DAILY_RESET' | 'CAS_EXHAUSTION' | null;
  reason?: string | null;
}
export interface FleetClearSafetyStopRequest {
  reason?: string | null;
}
export interface FleetKillSwitchRequest {
  reason?: string | null;
  closePositions?: boolean;
}
export interface FleetReleaseKillSwitchRequest {
  reason?: string | null;
}
export interface FleetFlattenRequest {
  reason?: string | null;
}
export interface FleetResetCircuitBreakerRequest {
  scope?: 'symbol' | 'fleet' | 'both' | null;
  symbol?: string | null;
  reason?: string | null;
}
export interface FleetRestartRequest {
  reason?: string | null;
}

export interface DeadLetterDto {
  id: number;
  eventType: string | null;
  /** The integration-event handler that failed (on the wire; the mapper used to drop it). */
  handlerName: string | null;
  payloadJson: string | null;
  errorMessage: string | null;
  stackTrace: string | null;
  attemptCount: number;
  isResolved: boolean;
  createdAt: string;
  resolvedAt: string | null;
  /** `operator`, `operator-replay` or `DeadLetterAutoResolveWorker`; null for rows resolved before it was recorded. */
  resolvedBy: string | null;
  /** Why it was resolved — for an automatic resolution, the evidence. */
  resolutionNote: string | null;
}

/**
 * Calibration / trend-report response. The engine compares the latest
 * month's rejection mix against a multi-month baseline and flags any
 * (stage, reason) bucket whose share moved by more than the threshold.
 */
export interface CalibrationTrendRowDto {
  stage: string;
  reason: string;
  latestMonthCount: number;
  baselineCount: number;
  latestMonthSharePct: number;
  baselineSharePct: number;
  deltaPct: number;
  isAnomaly: boolean;
  hint: string | null;
}
export interface CalibrationTrendReportDto {
  latestMonthStart: string;
  latestMonthEnd: string;
  baselineStart: string;
  baselineEnd: string;
  latestMonthTotal: number;
  baselineTotal: number;
  anomalyThresholdPct: number;
  minBaselineCount: number;
  rows: CalibrationTrendRowDto[];
}

/**
 * Which screening gate is bindingly tight on candidate qualification —
 * informs the operator-side decision to loosen IS / OOS / MonteCarlo
 * thresholds. The engine groups recent failures by reason+class and
 * picks the dominant one.
 */
export interface ScreeningGateBindingRowDto {
  reason: string;
  count: number;
  sharePct: number;
  class: string;
  topStrategyType: string | null;
  topStrategyTypeCount: number;
}
export interface ScreeningGateBindingReportDto {
  windowStart: string;
  windowEnd: string;
  lookbackDays: number;
  totalFailures: number;
  isReliable: boolean;
  overallClass: string;
  bindingReason: string;
  bindingReasonShare: number;
  bindingClass: string;
  recommendation: string;
  rows: ScreeningGateBindingRowDto[];
}

export interface SignalRejectionEntryDto {
  id: number;
  tradeSignalId: number | null;
  strategyId: number | null;
  symbol: string | null;
  stage: string;
  reason: string;
  detail: string | null;
  source: string | null;
  rejectedAt: string;
}

/**
 * Engine-computed floor recommendations — pulls percentile distributions
 * of recent observations and suggests floors that exclude the bottom N%.
 */
export interface DefaultsCalibrationDistributionDto {
  min: number;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  max: number;
  mean: number;
}
export interface DefaultsCalibrationEntryDto {
  configKey: string;
  floorDescription: string;
  dataSource: string;
  sampleCount: number;
  currentFloor: number;
  /**
   * Null when the engine has insufficient samples to compute percentiles
   * (typically below the configured MinBaselineCount). The UI hides the
   * percentile chart and shows the sample-count note instead.
   */
  distribution: DefaultsCalibrationDistributionDto | null;
  exclusionRatePct: number;
  recommendedFloor: number;
  recommendationRationale: string;
}
export interface DefaultsCalibrationDto {
  generatedAtUtc: string;
  analysisFromUtc: string;
  analysisToUtc: string;
  defaults: DefaultsCalibrationEntryDto[];
}

// ============================================================
// ML Signal A/B Tests (Phase 3)
// ============================================================

export type MLSignalAbTestStatus =
  'Running' | 'Completed' | 'ChampionWon' | 'ChallengerWon' | 'Inconclusive';

export interface MLSignalAbTestResultDto {
  id: number;
  championModelId: number;
  challengerModelId: number;
  symbol: string | null;
  timeframe: Timeframe;
  status: MLSignalAbTestStatus;
  sampleSize: number;
  championPnl: number;
  challengerPnl: number;
  championWinRate: number;
  challengerWinRate: number;
  /** SPRT log-likelihood ratio; positive favours challenger. */
  sprtLogLikelihoodRatio: number | null;
  pValue: number | null;
  decision: string | null;
  startedAt: string;
  completedAt: string | null;
}

// ============================================================
// Optimization (Phase 3)
// ============================================================

export interface ValidateOptimizationRequest {
  strategyId: number;
  parametersJson?: string;
  searchBudget?: number;
}

export interface OptimizationValidationDto {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export interface OptimizationDryRunDto {
  strategyId: number;
  estimatedGridSize: number;
  candleCount: number;
  estimatedDurationMinutes: number;
  estimatedCpuCores: number;
  notes: string | null;
}

// ============================================================
// Command / Request Interfaces
// ============================================================

// ============================================================
// Command / Request Types (matching swagger exactly)
// ============================================================

export interface CreateOrderRequest {
  tradeSignalId?: number | null;
  strategyId: number;
  tradingAccountId: number;
  symbol?: string;
  orderType?: string;
  executionType?: string;
  quantity: number;
  price: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  isPaper?: boolean;
  notes?: string | null;
}

export interface UpdateOrderRequest {
  symbol?: string | null;
  orderType?: string | null;
  quantity?: number | null;
  price?: number | null;
  status?: string | null;
  notes?: string | null;
}

export interface ModifyOrderRequest {
  stopLoss?: number | null;
  takeProfit?: number | null;
}

export interface SubmitOrderResult {
  orderId: number;
  brokerOrderId: string | null;
  status: OrderStatus;
  message: string | null;
}

export interface CreateStrategyRequest {
  name?: string;
  description?: string;
  strategyType?: string;
  symbol?: string;
  timeframe?: string;
  parametersJson?: string;
  riskProfileId?: number | null;
  riskOverridesJson?: string | null;
  sizingConfigJson?: string | null;
  sessionFilterJson?: string | null;
  regimeGateJson?: string | null;
  multiTimeframeGateJson?: string | null;
  /** RuleBased script strategy (ADR-0027 §8): Pine v6 source instead of `parametersJson`. */
  scriptSource?: string | null;
  /** Input overrides `{ inputId: value }` for the script. */
  scriptInputs?: ScriptInputValues | null;
  /** The engine defaults scripts to `Direct`. */
  executionPolicy?: ScriptExecutionPolicy | null;
}

export interface StrategyParameterFieldDto {
  name: string;
  label: string;
  kind: 'int' | 'decimal' | 'bool' | 'enum' | 'string' | string;
  description: string | null;
  min: number | null;
  max: number | null;
  step: number | null;
  default: unknown;
  enumValues: string[] | null;
}

export interface StrategyParameterSchemaDto {
  strategyType: string;
  fields: StrategyParameterFieldDto[];
}

/** Body for `POST /strategy/{id}/clone`. Omitted fields copy the source strategy's value. */
export interface CloneStrategyRequest {
  name?: string | null;
  symbol?: string | null;
  timeframe?: Timeframe | null;
}

export interface RunBacktestPreviewRequest {
  symbol: string;
  timeframe: string;
  strategyType: string;
  parametersJson?: string;
  lookbackDays?: number;
  initialBalance?: number;
  riskOverridesJson?: string | null;
  sizingConfigJson?: string | null;
  sessionFilterJson?: string | null;
  regimeGateJson?: string | null;
  multiTimeframeGateJson?: string | null;
}

export interface BacktestPreviewResult {
  symbol: string;
  timeframe: string;
  candlesAnalyzed: number;
  fromUtc: string;
  toUtc: string;
  initialBalance: number;
  finalBalance: number;
  totalReturn: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  expectancy: number;
  exposurePct: number;
  timedOut: boolean;
  note: string | null;
  equityCurve: number[];
}

export interface StrategyRejectionSummaryDto {
  strategyId: number;
  symbol: string;
  stage: string;
  reason: string;
  count: number;
  latestRejectedAt: string;
}

export interface ArchitectureOptionDto {
  value: number;
  name: string;
}

export interface AvailableArchitecturesDto {
  torchAvailable: boolean;
  disabledReason: string | null;
  disabledArchitectures: string[];
  architectures: ArchitectureOptionDto[];
  /**
   * Architectures the operator has blocked from auto-pick paths (drift workers,
   * trainer-selector fallbacks, shadow rotation, self-tuning retry). Manual
   * triggers ignore this list and can still pin any architecture.
   */
  blockedFromAutoPick: string[];
}

/**
 * Mined symbolic feature. Status flows Candidate → Promoted → Retired
 * (or Rejected at mine-time). `expressionJson` is the polymorphic
 * expression tree; UI renders the human-friendly `name` and optionally
 * lets operators peek the JSON for advanced inspection.
 */
export type SymbolicFeatureStatus = 'Candidate' | 'Promoted' | 'Retired' | 'Rejected';

export interface SymbolicFeatureDto {
  id: number;
  symbol: string;
  timeframe: string;
  name: string;
  expressionJson: string;
  nodeCount: number;
  depth: number;
  trainingIc: number;
  validationIc: number;
  trainingCoverage: number;
  validationCoverage: number;
  forwardReturnHorizonBars: number;
  status: SymbolicFeatureStatus | string;
  retirementReason: string | null;
  minedAt: string;
  promotedAt: string | null;
  retiredAt: string | null;
}

/** One decay-evaluation snapshot for an active symbolic feature. */
export interface SymbolicFeatureDecaySnapshotDto {
  id: number;
  featureId: number;
  symbol: string;
  timeframe: string;
  liveIc: number;
  liveCoverage: number;
  liveWindowBars: number;
  outcome: string;
  consecutiveDecayCyclesAfter: number;
  evaluatedAt: string;
}

/** Per-slot V6 OrderBook feature stats. */
export interface V6FeatureSlotStatsDto {
  slotIndex: number;
  semanticName: string;
  modelsWithFeature: number;
  modelsAboveThreshold: number;
  fractionAboveThreshold: number;
  meanImportance: number;
  maxImportance: number;
}

/**
 * Operator-facing diagnostic: are the V6 OrderBook features (slots 52-56)
 * actually being used by trained models? Drives the "should we invest more
 * in microstructure infra" decision.
 */
export interface V6OrderBookFeatureUtilizationDto {
  computedAtUtc: string;
  modelsExamined: number;
  modelsWithV6Schema: number;
  modelsSkippedDeserialisation: number;
  modelsWithUsableImportance: number;
  importanceThreshold: number;
  slotStats: V6FeatureSlotStatsDto[];
  verdict: 'ImportancesHigh' | 'ImportancesMixed' | 'ImportancesLow' | 'InsufficientData' | string;
  verdictReason: string;
}

export interface PromoteSymbolicFeatureRequest {
  reason?: string | null;
}

export interface RetireSymbolicFeatureRequest {
  reason: string;
}

/**
 * LLM-generated strategy proposal awaiting operator review.
 * `proposalJson` is a Pine envelope ({@link LlmProposalPineEnvelope}); operators
 * inspect the script before promoting (which creates a Paused Strategy linked
 * via `promotedStrategyId`) or rejecting. `CompileInvalid` = the script did
 * not compile; `DslInvalid` survives only on historical rows from the retired
 * JSON rules DSL.
 */
export type LlmProposalStatus =
  | 'Pending'
  | 'Approved'
  | 'Rejected'
  | 'CompileInvalid'
  | 'DslInvalid'
  | 'Duplicate'
  | 'Screening'
  | 'Validating';

/**
 * Bull/bear/judge advisory review of an auto-promoted strategy (PRD-0001 §6 F4).
 * Strictly informational — never blocks the deterministic gates. The four
 * JSON fields stay as raw strings so the UI deserializes the thesis blobs
 * on demand (avoids duplicating the engine-side PromotionReviewSchemas).
 */
export type PromotionReviewRecommendation = 'Confirm' | 'Caution' | 'SkipRecommend';

export type PromotionReviewOutcome =
  'Completed' | 'Truncated' | 'GenerationFailed' | 'SkippedOutOfBand' | 'SkippedDisabled';

export interface PromotionReviewSnapshotDto {
  id: number;
  strategyId: number;
  screeningScore: number;
  borderlineLowerPercentile: number;
  borderlineUpperPercentile: number;
  bullThesisJson: string | null;
  bearThesisJson: string | null;
  judgeRecommendation: PromotionReviewRecommendation | null;
  judgeConfidence: number | null;
  judgeKeyConcernsJson: string | null;
  outcome: PromotionReviewOutcome;
  totalCostUsd: number;
  llmInvocationIdsJson: string | null;
  createdAt: string;
}

/** A proposal's `proposalJson`: the model's Pine v6 strategy and its identity. */
export interface LlmProposalPineEnvelope {
  name?: string | null;
  description?: string | null;
  symbol?: string | null;
  timeframe?: string | null;
  /** Pine v6 source. */
  script?: string | null;
}

export interface LlmProposalDto {
  id: number;
  name: string;
  symbol: string;
  source: string;
  status: LlmProposalStatus | string;
  proposalJson: string;
  rejectionReason: string | null;
  promotedStrategyId: number | null;
  proposedAt: string;
}

/**
 * Per-cycle outcome of the strategy-proposal generator. Mirrors the
 * engine `StrategyProposalCycleResult` returned by the manual-trigger
 * endpoint + the scheduled worker.
 */
export interface StrategyProposalCycleResult {
  pendingWritten: number;
  compileInvalidWritten: number;
  duplicateWritten: number;
  autoPromotedCount: number;
  sourcesAttempted: number;
  completedAt: string;
  totalWritten: number;
}

export interface StrategyPromotionConfigEntryDto {
  key: string;
  value: string;
  description: string | null;
  dataType: ConfigDataType;
  isHotReloadable: boolean;
  group: string;
  lastUpdatedAt: string;
}

export interface StrategyPromotionConfigUpdateEntry {
  key: string;
  value: string;
}

/**
 * Worker-status snapshot for the LLM strategy-proposal page header.
 * Mirrors the engine `LlmProposalStatusDto`.
 */
export interface LlmProposalStatusDto {
  workerEnabled: boolean;
  apiKeyConfigured: boolean;
  model: string;
  pollIntervalHours: number;
  proposalsPerCycle: number;
  totalProposalsAllTime: number;
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  compileInvalidCount: number;
  duplicateCount: number;
  approvalRateAllTime: number | null;
  lastProposalAt: string | null;
  nextScheduledRunAt: string | null;
  recentActivity: LlmProposalDto[];
}

// ── LLM observability (PRD-0001 narrative layer) ─────────────────────────
// Mirrors LlmInvocation / LifecycleEventRationale wire shapes from the
// engine's new /llm/* endpoints. Outcome and DataType numbers come from
// the C# enums LlmOutcome / ConfigDataType respectively.

/**
 * Terminal outcome of a single LLM API call. Mirrors engine LlmOutcome.
 * Wire format is the C# enum name (string) because the engine registers
 * `JsonStringEnumConverter` globally.
 */
export type LlmOutcome = 'Ok' | 'Retry' | 'Failed' | 'BudgetExceeded' | 'SchemaFallback';

export const LlmOutcomeLabel: Record<LlmOutcome, string> = {
  Ok: 'Ok',
  Retry: 'Retry',
  Failed: 'Failed',
  BudgetExceeded: 'Budget exceeded',
  SchemaFallback: 'Schema fallback',
};

export interface LlmInvocationDto {
  id: number;
  provider: string;
  model: string;
  purpose: string;
  promptHash: string;
  tokensInput: number;
  tokensOutput: number;
  latencyMs: number;
  costUsd: number;
  outcome: LlmOutcome;
  invokedAt: string;
  errorMessage: string | null;
}

/** Detail view returned from GET /llm/invocations/{id} — list metadata plus
 *  the full request + response bodies. The list endpoint omits the bodies to
 *  keep the ledger query light; only the row-click drilldown fetches them. */
export interface LlmInvocationDetailDto extends LlmInvocationDto {
  /** "<systemPrompt>\n<userPrompt>" — the literal bytes hashed into promptHash. */
  requestBody: string | null;
  /** Raw response content returned by the provider. Null on failed / budget rows. */
  responseBody: string | null;
}

export interface LlmInvocationsBucketDto {
  label: string;
  calls: number;
  costUsd: number;
  tokensInput: number;
  tokensOutput: number;
}

export interface LlmInvocationsSummaryDto {
  totalCalls: number;
  totalCostUsd: number;
  totalTokensInput: number;
  totalTokensOutput: number;
  averageLatencyMs: number;
  okCount: number;
  retryCount: number;
  failedCount: number;
  budgetExceededCount: number;
  schemaFallbackCount: number;
  byProvider: LlmInvocationsBucketDto[];
  byModel: LlmInvocationsBucketDto[];
  byPurpose: LlmInvocationsBucketDto[];
}

export interface LifecycleRationaleDto {
  id: number;
  eventType: string;
  eventId: number;
  eventCorrelationId: string;
  rationaleText: string;
  keyMetricReferenced: string;
  confidence: number;
  llmInvocationId: number;
  llmProvider: string | null;
  llmModel: string | null;
  createdAt: string;
}

export interface LlmInvocationQueryFilter {
  provider?: string | null;
  model?: string | null;
  purpose?: string | null;
  outcome?: LlmOutcome | null;
  from?: string | null;
  to?: string | null;
}

export interface LifecycleRationaleQueryFilter {
  eventType?: string | null;
  eventId?: number | null;
  minConfidence?: number | null;
  from?: string | null;
  to?: string | null;
}

export interface LlmConfigEntryDto {
  key: string;
  value: string;
  description: string | null;
  dataType: ConfigDataType;
  isHotReloadable: boolean;
  isSecret: boolean;
  lastUpdatedAt: string;
}

export interface LlmConfigUpdateEntry {
  key: string;
  value: string;
}

/** Per-symbol heatmap pick to apply as a shrinkage override. */
export interface ApplyPerSymbolShrinkagePick {
  symbol: string;
  pickedTpMultiplier: number;
  pickedSlMultiplier: number;
}

export interface ApplyPerSymbolShrinkageRow {
  symbol: string;
  currentTpShrinkage: number;
  currentSlShrinkage: number;
  newTpShrinkage: number;
  newSlShrinkage: number;
  tpClamped: boolean;
}

export interface ApplyPerSymbolShrinkageResult {
  writeCount: number;
  rows: ApplyPerSymbolShrinkageRow[];
}

/**
 * One active per-symbol shrinkage override as surfaced by
 * GET /llm/settings/per-symbol-shrinkage. Each row groups the symbol's TP
 * + SL EngineConfig rows (joined by symbol); either field is null when
 * only one of the two is overridden — the policy falls back to the
 * matching global in that case.
 */
export interface PerSymbolShrinkageOverrideDto {
  symbol: string;
  tpShrinkage: number | null;
  slShrinkage: number | null;
  lastUpdatedAt: string;
  globalTpShrinkage: number;
  globalSlShrinkage: number;
}

/** Body for POST /llm/settings/per-symbol-shrinkage/clear. */
export interface ClearPerSymbolShrinkageRequest {
  /** Null / empty = clear all active overrides. Case-insensitive. */
  symbols?: string[] | null;
}

export interface ClearPerSymbolShrinkageResult {
  rowsDeleted: number;
  symbolsCleared: string[];
}

export interface TestLlmProviderTierResult {
  tier: 'Deep' | 'Quick';
  provider: string;
  model: string;
  ok: boolean;
  latencyMs: number;
  llmInvocationId: number | null;
  responseSnippet: string | null;
  errorMessage: string | null;
}

export interface TestLlmProviderResult {
  tiers: TestLlmProviderTierResult[];
}

export interface RationaleCoverageEntryDto {
  eventType: string;
  description: string;
  count: number;
  averageConfidence: number | null;
  latestAt: string | null;
  latestRationaleId: number | null;
  /** Rationales ever written for this type (engine ≥ 2026-10-28; absent before). */
  allTimeCount?: number;
  allTimeLatestAt?: string | null;
  /** Per-type handler switch in LifecycleRationaleOptions (null = uncatalogued type). */
  enabled?: boolean | null;
}

export interface RationaleCoverageDto {
  windowHours: number;
  totalRationales: number;
  averageConfidence: number;
  lowConfidenceCount: number;
  totalCostUsd: number;
  byEventType: RationaleCoverageEntryDto[];
  /** All-time figures (engine ≥ 2026-10-28; absent before). */
  allTimeTotal?: number;
  allTimeLatestAt?: string | null;
  /** LifecycleRationaleOptions:Enabled — the master switch (appsettings). */
  layerEnabled?: boolean | null;
}

/** One-shot market-analysis result from POST /market-data/analyze. */
export interface MarketAnalysisResultDto {
  symbol: string;
  timeframe: string;
  provider: string;
  model: string;
  llmInvocationId: number;
  latencyMs: number;
  analysis: string;
  completedAt: string;
  /** Primary (best) recommendation — mirrors recommendations[0] for
   *  back-compat with the single-recommendation bubble/replay. Null when the
   *  LLM emitted no parseable block. */
  recommendation: MarketAnalysisRecommendationDto | null;
  /** Full ranked set the LLM produced (primary first). */
  recommendations?: MarketAnalysisRecommendationDto[] | null;
  /** Ids of trade signals persisted from the viable subset when the
   *  auto-generate-signals toggle was on. Empty/absent otherwise. */
  generatedSignalIds?: number[] | null;
  /** Recommendations the model made that the engine could NOT turn into a
   *  viable/tradeable setup (TradeSpec geometry failure, directed-proposal
   *  side/direction mismatch, viability-gate rejection). Always surfaced so a
   *  recommendation is never silently dropped — the modal shows each with its
   *  reason. Empty/absent when every rec was viable. */
  rejectedRecommendations?: MarketAnalysisRejectedRecommendationDto[] | null;
  /** LLM-emitted position-management instructions for any open
   *  SpotAnalysis-source positions on this symbol. Every instruction the
   *  model emitted is mirrored here, including ones the server rejected
   *  (RateLimited / BelowConfidence / PositionClosed / Failed), so the UI
   *  can show the LLM's full intent and explain rejections. Empty/absent
   *  when the model chose not to act on any open positions. */
  exitInstructions?: MarketAnalysisExitInstructionDto[] | null;
  /** Monitors this analysis armed. Under patient spot analysis this is its WATCH: the analysis
   *  held because price was not at the location it would trade, and armed a watch there that
   *  re-runs the analysis when price arrives. Empty/absent when nothing was armed. */
  armedMonitorIds?: number[] | null;
}

/** What forking a conversation produced.
 *  Returned by POST /market-data/analyze/conversation/{id}/fork. */
export interface ForkConversationResult {
  /** The new conversation — what the caller navigates to. */
  conversationId: number;
  forkedFromConversationId: number;
  /** Turn it was forked at; nothing after this was copied. 0 = the whole thread. */
  forkedAtTurnId: number;
  turnsCopied: number;
}

/** What retiring a turn removed from context.
 *  Returned by POST /market-data/analyze/follow-up/{turnId}/retire. */
export interface RetireTurnResult {
  turnId: number;
  conversationId: number;
  /** The answer plus everything after it — a later reply that assumed the retired
   *  one is not a coherent continuation once it is gone. */
  turnsRetired: number;
  /** The question above the retired turn, so the UI can offer to ask it again. */
  questionToReask?: string | null;
}

/** One persisted turn in a spot-analysis follow-up conversation. Threads hang
 *  off the original analysis via {@link llmInvocationId} (the analysis result's
 *  `llmInvocationId`), so the chat panel reloads when the modal reopens.
 *  Returned by GET/POST /market-data/analyze/{llmInvocationId}/follow-up. */
export interface SpotAnalysisFollowUpTurnDto {
  id: number;
  /** LlmInvocation id of the analysis being discussed (the thread anchor). */
  llmInvocationId: number;
  /** 'User' question, 'Assistant' reply, 'Tool' (a read tool the model ran),
   *  or 'ActionProposal' (a mutating call awaiting operator confirmation). */
  role: 'User' | 'Assistant' | 'Tool' | 'ActionProposal';
  content: string;
  /** Tool name (Tool turn) or 'http_action' (ActionProposal). Null otherwise. */
  toolName?: string | null;
  /** JSON of the tool args / proposed call (method/path/body/summary). Null on User/Assistant. */
  toolArgsJson?: string | null;
  /** JSON of the tool result / executed-action response. Null until run. */
  toolResultJson?: string | null;
  /** ActionProposal lifecycle: 'Pending' | 'Confirmed' | 'Failed' | 'Dismissed' — or, for an
   *  algo-engineer approval card, 'Pending' | 'Approved' | 'Rejected' | 'Expired'. Null otherwise. */
  actionStatus?: string | null;
  /** Audit-row id of the re-prompt that produced an assistant turn; null for user turns. */
  followUpInvocationId?: number | null;
  /**
   * True when this turn carries a screenshot of the operator's screen.
   *
   * A FLAG, not the bytes — a thread is re-fetched after every send, so the image is pulled
   * separately from `/analyze/follow-up/{id}/screenshot` and only for turns that have one.
   */
  hasScreenshot?: boolean;
  /** Files attached to this message — metadata only; bytes come from the attachment route. */
  attachments?: { index: number; name: string; mediaType: string; bytes: number }[];
  createdAtUtc: string;
}

/** One row of the Spot Analysis Report — a single spot-analysis run enriched
 *  with the trade outcomes attributed to it (signals it created, the positions
 *  those signals opened, and the realised/unrealised P&L of those positions).
 *  Returned paged by POST /market-data/spot-analyses/list. */
export interface SpotAnalysisListItemDto {
  /** LlmInvocation id of the analysis. */
  id: number;
  invokedAt: string;
  symbol: string;
  timeframe: string;
  /** Where in the bar it fired: 'closed' | 'mid-bar' | '—'. */
  barPosition: string;
  provider: string;
  model: string;
  latencyMs: number;
  costUsd: number;
  tokensInput: number;
  tokensOutput: number;
  outcome: string;
  /** Setups the LLM emitted. */
  recommendationCount: number;
  /** TradeSignals persisted from this analysis. */
  signalsCreated: number;
  signalsApproved: number;
  signalsRejected: number;
  /** Positions the generated signals went on to open. */
  positionsOpened: number;
  positionsClosed: number;
  /** Σ realised P&L of this analysis's positions. */
  realizedPnl: number;
  /** Σ unrealised P&L (still-open positions). */
  unrealizedPnl: number;
  /** realizedPnl + unrealizedPnl. */
  totalPnl: number;
  /** LLM position-management calls emitted on this analysis. */
  exitInstructionCount: number;
  exitInstructionsExecuted: number;
}

/** Window-wide roll-up for the Spot Analysis Report KPI strip — aggregated
 *  over the FULL filtered set (not just the current page) so the KPIs stay
 *  stable as the operator pages through. profitableAnalyses counts analyses
 *  whose attributed total P&L is positive; combined with the other fields it
 *  drives the funnel (analyses → signals → positions → profitable) and the
 *  efficiency KPIs (win-rate, cost-per-signal, cost-per-profitable-trade). */
export interface SpotAnalysisSummaryDto {
  analyses: number;
  totalCostUsd: number;
  avgLatencyMs: number;
  signalsCreated: number;
  positionsOpened: number;
  positionsClosed: number;
  profitableAnalyses: number;
  realizedPnl: number;
  unrealizedPnl: number;
  totalPnl: number;
  /** Recs the viability gate let through ONLY because the high-confidence bypass overrode a soft check. */
  gateBypassed: number;
  /** Recs the gate rejected on a soft check (EntryTooFar / TargetUnreachable). */
  gateSoftRejected: number;
  /** Recs the gate rejected on a hard check (SideInconsistent / StopTooTight / RewardRiskTooThin / BelowConfidence / MissingPrice). */
  gateHardRejected: number;
}

/** One point on the cumulative-P&L time series — one entry per analysis in
 *  the window, sorted ascending by invokedAt. The UI accumulates totalPnl
 *  for the chart. */
export interface SpotAnalysisTimePointDto {
  invokedAt: string;
  totalPnl: number;
}

/** Spot Analysis Report response — one page of rows plus the window-wide
 *  summary, pager, and a lightweight per-analysis P&L time series for the
 *  cumulative-P&L chart. Returned by POST /market-data/spot-analyses/list. */
export interface SpotAnalysisReportDto {
  items: SpotAnalysisListItemDto[];
  currentPage: number;
  pageSize: number;
  totalItems: number;
  summary: SpotAnalysisSummaryDto;
  timeSeries: SpotAnalysisTimePointDto[];
}

/** Full detail of one spot analysis — replayed prose, structured
 *  recommendations, and every artefact attributed to the analysis. Returned
 *  by GET /market-data/spot-analyses/{id}. Drives the report drawer drill-down. */
export interface SpotAnalysisDetailDto {
  id: number;
  invokedAt: string;
  symbol: string;
  timeframe: string;
  barPosition: string;
  provider: string;
  model: string;
  latencyMs: number;
  costUsd: number;
  tokensInput: number;
  tokensOutput: number;
  outcome: string;
  errorMessage: string | null;
  /** Replayed prose brief — exactly what the operator originally saw. */
  analysis: string;
  /** Primary (best) recommendation — mirrors recommendations[0] for back-compat. */
  recommendation: MarketAnalysisRecommendationDto | null;
  recommendations: MarketAnalysisRecommendationDto[];
  signals: SpotAnalysisDetailSignalDto[];
  positions: SpotAnalysisDetailPositionDto[];
  exitInstructions: SpotAnalysisDetailExitDto[];
}

export interface SpotAnalysisDetailSignalDto {
  id: number;
  symbol: string;
  direction: string;
  status: string;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  originalTakeProfit: number | null;
  confidence: number;
  generatedAt: string;
  expiresAt: string;
  rejectionReason: string | null;
  // Second-level memory-guard verdict for this signal (null until the guard ran).
  guardVerdict: 'Align' | 'Caution' | 'Violate' | null;
  guardRationale: string | null;
  guardConversationId: number | null;
}

export interface SpotAnalysisDetailPositionDto {
  id: number;
  symbol: string;
  direction: string;
  status: string;
  openLots: number;
  averageEntryPrice: number;
  currentPrice: number | null;
  realizedPnL: number;
  unrealizedPnL: number;
  openedAt: string;
  closedAt: string | null;
}

export interface SpotAnalysisDetailExitDto {
  id: number;
  positionId: number;
  decisionType: string;
  closeFractionPct: number | null;
  closeLots: number | null;
  newStopLoss: number | null;
  confidence: number;
  reason: string;
  status: string;
  failureMessage: string | null;
  decidedAt: string;
  executedAt: string | null;
}

/** Position-management instruction the LLM emitted in its
 *  <<<EXIT_INSTRUCTIONS_JSON>>> block, mirrored back to the UI with the
 *  server's dispatch outcome. */
export interface MarketAnalysisExitInstructionDto {
  /** Target position id. Matches the openPositions entry the LLM was shown. */
  positionId: number;
  /** "close" — partial or full close. "moveStop" — move SL to lock in profit. */
  action: 'close' | 'moveStop';
  /** For action = "close": the LLM-requested fraction in [1, 100]. */
  closeFractionPct: number | null;
  /** For action = "moveStop": the new SL price. */
  newStopLoss: number | null;
  /** LLM-reported confidence [0, 1]. Server floor: 0.60. */
  confidence: number;
  /** One-sentence rationale (max 200 chars on the wire). */
  reason: string;
  /** Dispatch outcome — one of:
   *   - "Executed"        — close / modify command dispatched successfully.
   *   - "RateLimited"     — 30-min per-position cooldown not elapsed.
   *   - "BelowConfidence" — below the 0.60 confidence floor.
   *   - "PositionClosed"  — position closed between snapshot and dispatch.
   *   - "Failed"          — validation / dispatch error (see failureMessage). */
  outcome: 'Executed' | 'RateLimited' | 'BelowConfidence' | 'PositionClosed' | 'Failed';
  /** For action = "close" + outcome = "Executed": the actual lots closed
   *  after broker-lot-step snap (may differ slightly from the LLM's intent). */
  executedCloseLots: number | null;
  /** Populated when outcome ≠ "Executed" with a reason the operator can
   *  surface — e.g. "Cooldown active — last executed action 12 min ago…". */
  failureMessage: string | null;
}

/** Operator-actionable trade decision parsed from the analysis. Price fields
 *  are null when action = Hold. */
export interface MarketAnalysisRecommendationDto {
  action: 'Buy' | 'Sell' | 'Hold';
  entryPrice: number | null;
  stopLoss: number | null;
  /** The TP that was actually persisted on the TradeSignal. When
   *  `originalTakeProfit` is non-null, this is the shrunk value (the engine's
   *  SpotAnalysisTakeProfitShrinkage knob has been applied). When
   *  `originalTakeProfit` is null, `takeProfit` is the LLM's verbatim TP. */
  takeProfit: number | null;
  /** Self-reported probability the trade plays out, [0, 1]. */
  confidence: number;
  rationale: string;
  /** The LLM's emitted TP before the engine's SpotAnalysisTakeProfitShrinkage
   *  was applied. Null when shrinkage was disabled, the recommendation
   *  was a Hold, or the signal didn't end up being persisted (e.g. dropped
   *  by the viability gate). Surfaced on the modal as a transparency note
   *  alongside the actual executed TP. */
  originalTakeProfit?: number | null;
  /** v11 thin-framework — context-aware adjustments the engine applied to
   *  the LLM's thesis when constructing the executable spec. Empty / null
   *  when no adjustment fired (the LLM's geometry was sound on its own).
   *  Each entry is a human-readable one-liner naming the adjustment and
   *  its before/after values; rendered as badges on the backtest detail
   *  page so the operator can audit which corrections fired on which
   *  setup. Known prefixes: "SL bumped to noise-band", "SL pushed past
   *  liquidity wall", "TP capped at reach", "TP haircut: counter-trend",
   *  "TP re-widened". */
  appliedAdjustments?: string[] | null;
}

/** A recommendation the model made that the engine could not turn into a
 *  viable/tradeable setup. Surfaced (never silently dropped) so the operator
 *  always sees the full proposal set with a per-item reason. */
export interface MarketAnalysisRejectedRecommendationDto {
  /** The model's original recommendation, unaltered (levels may be null for
   *  thesis-only recs whose geometry failed to derive). */
  recommendation: MarketAnalysisRecommendationDto;
  /** Stable reason code — e.g. TradeSpec_TpSideInvertedPostAdjust,
   *  DirectedStopMismatch, RewardRiskTooThin, EntryTooFar. */
  reasonCode: string;
  /** Human-readable explanation of why it wasn't tradeable. */
  reasonDetail: string;
  /** Id of the terminal-rejected audit TradeSignal, when one was written
   *  (auto-gen path). 0 when no signal was persisted (directed proposals). */
  persistedSignalId: number;
}

/** One conversation in the chat page's sidebar — every LLM analysis is a
 *  resumable conversation anchored by its `llmInvocationId`. */
export interface AnalysisConversationSummaryDto {
  llmInvocationId: number;
  symbol: string;
  timeframe: string;
  purpose: string;
  /** Short badge: Spot | Limit | Stop | Macro. */
  kind: string;
  /** First-line snippet of the analysis prose. */
  preview: string;
  model: string;
  provider: string;
  invokedAt: string;
  lastActivityAtUtc: string;
  followUpCount: number;
  activeMonitorCount: number;
  /** Why this row matched an id search (e.g. "Conversation #8565" or "From
   *  signal #8565") — shown as a badge so an ambiguous numeric search that hits
   *  both a conversation-id and a signal-id is disambiguated. Null for symbol/
   *  unfiltered listings. */
  matchReason?: string | null;
  /** Latest algo-engineer run status for an Engineer (agent-session) row — Working |
   *  WaitingForOperator | Watching | Done | Stopped | Failed | Stale. Null for every other row. */
  runStatus?: string | null;
}

export interface AnalysisConversationsPageDto {
  items: AnalysisConversationSummaryDto[];
  currentPage: number;
  pageSize: number;
  totalItems: number;
}

/** Net signed exposure to one currency across the live signal book. */
export interface CurrencyExposureDto {
  currency: string;
  net: number;
  longCount: number;
  shortCount: number;
}

/** One in-play signal in the live book. */
export interface ExposureSignalDto {
  signalId: number;
  symbol: string;
  direction: string;
  baseCurrency: string;
  quoteCurrency: string;
  status: string; // Open | Pending
  confidence: number;
  walkPipPnL: number;
  generatedAt: string;
}

/** The live signal book — net cross-currency exposure derived solely from signal
 *  walk status (position-independent), plus the signals behind it. */
export interface LiveExposureDto {
  asOfUtc: string;
  openCount: number;
  pendingCount: number;
  crowdedThreshold: number;
  currencies: CurrencyExposureDto[];
  signals: ExposureSignalDto[];
}

/** Portfolio-exposure ("signal book") config knobs for the sweep cockpit. */
export interface SignalExposureConfigDto {
  enabled: boolean;
  includePending: boolean;
  inPlayWindowHours: number;
  intervalSeconds: number;
  crowdedThreshold: number;
  maxOpenSignalsPerSymbol: number;
  symbolCapIncludesPending: boolean;
  enabledDefault: boolean;
  includePendingDefault: boolean;
  inPlayWindowHoursDefault: number;
  intervalSecondsDefault: number;
  crowdedThresholdDefault: number;
  maxOpenSignalsPerSymbolDefault: number;
  symbolCapIncludesPendingDefault: boolean;
}

/** Partial update — only supplied fields are written. */
export interface UpdateSignalExposureConfigRequest {
  enabled?: boolean;
  includePending?: boolean;
  inPlayWindowHours?: number;
  intervalSeconds?: number;
  crowdedThreshold?: number;
  maxOpenSignalsPerSymbol?: number;
  symbolCapIncludesPending?: boolean;
}

/** A recommendation parked as a PendingSignalRec instead of being filed. */
export interface AnalysisParkedRecDto {
  pendingRecId: number;
  direction: string;
  entryPrice: number;
  confidence: number;
  /** Parked | Triggered | Expired | Rejected. */
  state: string;
  parkExpiresAt: string;
  /** Why it ended, when it did (e.g. InvalidOnReval). Null while still parked. */
  terminalReason?: string | null;
  /** Set once a park re-validated into a real signal. */
  resultingTradeSignalId?: number | null;
}

/** The opening brief of a conversation — analysis prose (blocks stripped) +
 *  metadata + parsed recommendations (for the entry/SL/TP chart). */
export interface AnalysisConversationDetailDto {
  llmInvocationId: number;
  symbol: string;
  timeframe: string;
  purpose: string;
  kind: string;
  model: string;
  provider: string;
  invokedAt: string;
  analysis: string;
  /** Parsed recommendations with resolved entry/SL/TP; empty for Hold-only analyses. */
  recommendations: MarketAnalysisRecommendationDto[];
  /** Signals already filed from this analysis (matched to a rec by direction + entry). */
  filedSignals?: AnalysisFiledSignalDto[];
  /** Recommendations PARKED rather than filed — entry too far from live price, so they
   *  wait as a PendingSignalRec with a TTL and only become signals if they re-validate.
   *  Previously invisible: absent from filedSignals AND from the rejected set, so the
   *  conversation showed a recommendation with no indication of its fate. */
  parkedRecommendations?: AnalysisParkedRecDto[];
  /** Chart window anchor. Null for a normal analysis (chart centres on invokedAt). For a
   *  signal-review journal, the SIGNAL's generation time — the chart straddles when the
   *  signal fired, not when the post-mortem was written. */
  chartAsOfUtc?: string | null;
  /** Where the signal filled, for a journal chart. Null otherwise. */
  fillMarker?: AnalysisChartMarkerDto | null;
  /** Where the signal exited (TP/SL/expiry), for a journal chart. Null otherwise. */
  exitMarker?: AnalysisChartMarkerDto | null;
  /** Provenance chain, oldest first, with exactly one node flagged `isCurrent`. Empty when the
   *  conversation has no ancestry or descendants, which is most spot analyses. A monitor-driven
   *  review used to render as an island: it would name its origin in prose ("View #903 was
   *  written at 12:23Z") while nothing let the reader get there. */
  chain?: ConversationChainNodeDto[];
}

/** One step in a conversation's provenance chain. */
export interface ConversationChainNodeDto {
  /** "view" | "analysis" | "plan" | "monitor" | "fire" | "review" | "signal". */
  kind: string;
  /** The conversation to open when clicked, when this node IS one. Null for a node that is a
   *  record rather than a conversation (a monitor, a fire) — shown as a non-navigable step. */
  llmInvocationId?: number | null;
  /** Id of the underlying record — the view, plan, monitor or signal. */
  refId?: number | null;
  label: string;
  /** The step's own words where it has them — the intent, the verdict. */
  detail?: string | null;
  atUtc?: string | null;
  /** True on the single node the reader is currently looking at. */
  isCurrent: boolean;
}

/** A single point annotation on a conversation's chart (fill / exit marker). */
export interface AnalysisChartMarkerDto {
  timeUtc: string;
  price: number;
  label: string;
  /** "fill" | "tp" | "sl". */
  kind: string;
}

/** A trade signal already created from an analysis recommendation. */
export interface AnalysisFiledSignalDto {
  signalId: number;
  direction: string;
  entryPrice: number;
  status: string;
}

/** One trade an analysis proposed, with its own id and outcome. Returned by the
 *  /trade-recommendation endpoints. A monitor files one by this id. */
export interface TradeRecommendationDto {
  id: number;
  /** SpotAnalysis | ChatRecommend | PatientTrader */
  source: string;
  llmInvocationId: number | null;
  patientTraderPlanId: number | null;
  /** The monitor whose re-check wrote it, when it came from a fire. */
  analysisMonitorId: number | null;
  symbol: string;
  timeframe: string;
  direction: 'Buy' | 'Sell';
  orderType: string | null;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  confidence: number | null;
  rationale: string | null;
  /** Proposed | Filed | Parked | Rejected | Expired | Withdrawn */
  status: string;
  statusReason: string | null;
  tradeSignalId: number | null;
  pendingSignalRecId: number | null;
  createdAtUtc: string;
  updatedAtUtc: string;
  /** The active monitor armed to file it, if any. */
  watchingMonitorId: number | null;
}

/** A chat-created live-market monitor: a background watch that, when its
 *  condition fires, re-runs the spot analysis + notifies. Returned by the
 *  /market-data/analysis-monitors endpoints. */
export interface AnalysisMonitorDto {
  id: number;
  /** Null for a cockpit-created monitor, which belongs to no conversation. */
  anchorLlmInvocationId?: number | null;
  symbol: string;
  timeframe: string;
  /** The operator's request, verbatim. */
  intentText: string;
  /** 'Deterministic' (cheap structured check) or 'LlmAssisted' (throttled LLM judgment). */
  evaluationMode: string;
  triggerSpecJson: string;
  actionSpecJson: string;
  /** 'Active' | 'Paused' | 'Triggered' | 'Cancelled' | 'Expired' | 'Invalidated' | 'Error'. */
  status: string;
  recurring: boolean;
  triggerCount: number;
  maxTriggers: number;
  cooldownSeconds: number;
  createdAtUtc: string;
  expiresAtUtc: string;
  lastCheckedAtUtc?: string | null;
  lastTriggeredAtUtc?: string | null;
  /** LlmInvocation id of the most recent re-run this monitor produced. */
  lastResultLlmInvocationId?: number | null;
  /** Last evaluation note (why it did / didn't fire). */
  lastEvalNote?: string | null;
  /** Structure Watch: the Pine script following the setup (null on a plain watch). */
  scriptSource?: string | null;
  /** When the script's steps start counting. */
  scriptStartUtc?: string | null;
  /** The step the script last reported. */
  /** Steps to fire, in one line (monitors board only). */
  progress?:
    import('@shared/components/watch-checklist/watch-checklist.types').RecWatchProgressDto | null;
  scriptStep?: number | null;
  /** First moment the script said ready (in shadow mode: when the watch would have fired). */
  scriptReadyAtUtc?: string | null;
  /** The newest script reading in words: step history, ready/broken, script stop. */
  scriptLastReading?: string | null;
  /** Pine-watch health (ScriptWatchHealthWorker): 'Healthy' | 'Degraded' | 'Broken'; null when not judged. */
  scriptHealth?: string | null;
  /** Why the watch is not healthy, in words. */
  scriptHealthReason?: string | null;
  /** When the current health state began. */
  scriptHealthSinceUtc?: string | null;
  /** The last fresh, error-free script reading on a live evaluation. */
  scriptLastEvalAtUtc?: string | null;
  /** Set while the watch runs on its plain price condition because its script broke. */
  scriptFallbackSinceUtc?: string | null;
  /** The plain trigger it runs on while on fallback. */
  scriptFallbackTriggerJson?: string | null;
  /** When the weekly prune expired it, and why. */
  prunedAtUtc?: string | null;
  pruneReason?: string | null;
  /** 'operator' (chat-created) or 'hunter' (armed by the SpotSweep patient hunter). */
  origin?: string;
  /** Sweep run that armed this monitor, when origin is 'hunter'. */
  sweepRunId?: string | null;
  /** 'Buy' | 'Sell' | null — the hunter's planned trade direction. */
  plannedDirection?: string | null;
  /** Documented invalidation condition (hunter monitors). */
  invalidationSpecJson?: string | null;
  /** Predecessor monitor when this watch was re-armed after a fire. */
  parentMonitorId?: number | null;
  /** How many re-arms deep this watch is (0 = original). */
  rearmDepth?: number;

  /** Operator identity captured at creation. */
  createdBy?: string | null;
  /** Throttle floor for LlmAssisted evaluation (bounds auto-LLM spend). */
  minEvalIntervalSeconds?: number;
  /** Last mid price the worker saw for this symbol. */
  lastObservedPrice?: number | null;
  /** When the operator paused this watch (null unless status is 'Paused'). */
  pausedAtUtc?: string | null;
  /** Consecutive failed evaluations; escalates to status 'Error' past tolerance. */
  consecutiveEvalErrors?: number;

  // ── Server-computed, so every surface agrees on the same instant ──
  /** Seconds until expiry; negative once past it. */
  secondsToExpiry?: number;
  /** Seconds since the worker last evaluated this monitor. A large value on an
   *  Active monitor means the worker is not running. */
  secondsSinceLastCheck?: number | null;
  /** Earliest instant this monitor could next fire, given its cooldown. */
  cooldownUntilUtc?: string | null;
  /** True when the monitor is in a state the worker will evaluate. */
  isLive?: boolean;
  /** History rows recorded for this monitor. */
  eventCount?: number;
  /** Trade signals filed by this monitor's fires. */
  filedSignalCount?: number;

  // ── Subject: what this monitor watches ──
  /** 'Symbol' | 'Account' | 'Portfolio' | 'Strategy' | 'Signal' | 'Position' | 'Sweep' | 'Fleet' | 'Engine'. */
  subjectKind?: string;
  /** Identifier within the kind — a symbol, an entity id, or empty for singletons. */
  subjectRef?: string;
  /** Wire form: 'symbol:EURUSD', 'account:17', 'portfolio'. */
  subject?: string;
  /** Human label: 'EURUSD', 'account 17', 'portfolio'. */
  subjectLabel?: string;

  // ── Grouping ──
  /** Set when this monitor was created as one of a template fan-out. */
  monitorGroupId?: string | null;
  templateId?: number | null;

  // ── Delivery and acknowledgement ──
  /** Channels this monitor's fires reach: 'chat', 'bell', 'push', 'webhook:{name}'. */
  deliverTo?: string[];
  requiresAck?: boolean;
  ackEscalateAfterSeconds?: number;
  /** Set while a fire is waiting to be acknowledged. */
  awaitingAckSinceUtc?: string | null;
  lastAckedAtUtc?: string | null;
  lastAckedBy?: string | null;

  // ── Actions ──
  /** Highest action tier permitted: 0 notify, 1 propose, 2 state-changing. */
  maxActionTier?: number;
  /** Who authorised tier-2 actions and why; null when it has none. */
  actionAuthorizationJson?: string | null;
  /** True when state-changing actions report intent instead of applying it. */
  dryRunActions?: boolean;

  // ── Evaluation tuning + cost ──
  /** How stale a tick may be before price metrics report unavailable. */
  maxPriceAgeSeconds?: number;
  llmSpendUsd?: number;
  /** Spend ceiling; past it the monitor stops rather than billing indefinitely. */
  llmSpendCapUsd?: number;

  /** Terminal outcome assessment, written when the monitor ends. */
  outcomeJson?: string | null;

  // ── Server-rendered explanation (never parse the spec JSON client-side) ──
  /** The trigger in English, with each metric's current value inline. */
  triggerExplanation?: string | null;
  /** The invalidation condition in English, when there is one. */
  invalidationExplanation?: string | null;
  /** Non-fatal warnings the spec produced at create time. */
  specWarnings?: string[];

  // ── The plan and the prices the watch waits at ──
  /** "close" when a touch waits for the bar close, "touch" (or null) when it acts at once. */
  confirmOn?: string | null;
  /** Set while a close-confirmed watch, already touched, waits for that bar to close. */
  confirmPendingSinceUtc?: string | null;
  planEntryPrice?: number | null;
  planStopPrice?: number | null;
  planTargetPrice?: number | null;
  /** Who wrote the Structure Watch script: ai | synthesized | operator. */
  scriptAuthor?: string | null;
  /** OCO link: the watches sharing it cancel each other on a fire. */
  ocoGroupId?: string | null;
  /** The other watches in the OCO group, with the cards they file (cockpit board only). */
  ocoPartners?: AnalysisMonitorOcoPartner[];
  /** Recommendation cards this watch files (cockpit board only). */
  recommendationIds?: number[];
  /** Literal levels from trigger, invalidation and plan (filled by the cockpit board only). */
  levels?: AnalysisMonitorLevel[];
}

/** One OCO partner of a watch. */
export interface AnalysisMonitorOcoPartner {
  id: number;
  status: string | null;
  plannedDirection: string | null;
  recommendationId: number | null;
}

/** One literal price a watch waits at or guards. */
export interface AnalysisMonitorLevel {
  price: number;
  /** 'trigger' | 'invalidation' | 'entry' | 'stop' | 'target'. */
  kind: string;
  label: string;
}

/** Structured multi-week → multi-month posture parsed from the macro
 *  analysis tail block. NOT a tactical trade (no entry/SL/TP) — a directional
 *  bias plus the D1 levels that confirm or invalidate it. */
export interface LongerHorizonViewDto {
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  /** Conviction in the posture, [0, 1]. */
  confidence: number;
  structure: string;
  positioning: string;
  catalysts: string;
  keyLevels: string;
}

/** Longer-horizon macro-analysis result from POST /market-data/analyze-macro.
 *  Sibling of {@link MarketAnalysisResultDto}; D1-anchored, positioning-aware,
 *  no tactical trade chip. `longerHorizon` is null when the LLM omitted /
 *  mangled the structured block (prose still returned). */
export interface MarketMacroAnalysisResultDto {
  symbol: string;
  /** The operator's working timeframe at trigger time. Echoed for context /
   *  per-pair keying only — the analysis itself is always D1-anchored. */
  timeframe: string;
  provider: string;
  model: string;
  llmInvocationId: number;
  latencyMs: number;
  analysis: string;
  completedAt: string;
  longerHorizon: LongerHorizonViewDto | null;
}

/**
 * Auto-tune proposal emitted by CompositeMLAutoTuningWorker. Awaits operator
 * Apply or Reject. Apply transactionally upserts the EngineConfig row.
 */
export type AutoTuneProposalStatus = 'Pending' | 'Applied' | 'Rejected' | 'Stale';

export interface AutoTuneProposalDto {
  id: number;
  proposalKey: string;
  currentValue: number;
  proposedValue: number;
  confidenceLow: number;
  confidenceHigh: number;
  evidenceCount: number;
  rationaleJson: string;
  proposedAtUtc: string;
  status: AutoTuneProposalStatus | string;
  reviewedAtUtc: string | null;
  reviewedBy: string | null;
  appliedAtUtc: string | null;
}

/** Per-knob auto-apply config — the 4-gate safety stack on autonomous apply. */
export interface AutoApplyConfigDto {
  id: number;
  proposalKey: string;
  autoApplyEnabled: boolean;
  convergenceTolerance: number;
  requiredConvergenceCount: number;
  quietPeriodHours: number;
  minValue: number | null;
  maxValue: number | null;
  createdAt: string;
  lastUpdatedAt: string;
}

export interface UpsertAutoApplyConfigRequest {
  autoApplyEnabled: boolean;
  convergenceTolerance: number;
  requiredConvergenceCount: number;
  quietPeriodHours: number;
  minValue?: number | null;
  maxValue?: number | null;
}

/**
 * One worker's override-knob allow-list. Replaces the "grep CLAUDE.md to
 * find the override key" workflow with a queryable surface.
 */
export interface WorkerOverrideKnobsDto {
  workerName: string;
  overrideKnobs: string[];
}

export interface RefreshSymbolSpecsRequest {
  tradingAccountId: number;
}

/**
 * Per-EA order-execution mode (engine side). Controls whether the engine
 * emits the signal's structural entry price on the pending-execution wire
 * payload that the EA polls.
 *
 *   `Market` — engine zeroes EntryPrice. EA's COrderExecutor classifier
 *     takes its `entryPrice <= 0 → EXEC_MARKET` branch and fires at market.
 *   `Limit`  — engine ships the LLM's structural anchor through. EA's
 *     classifier converts to BUY/SELL_LIMIT (or _STOP) posted at that anchor.
 *
 * Default is `Market` (post-e8563e7 behaviour). Configured per EA instance
 * on the EA detail page; hot-reloads via EngineConfigCache.
 */
export type EAFillMode = 'Market' | 'Limit';

/**
 * Response shape from GET /admin/ea/{instanceId}/fill-mode.  Storage is
 * keyed per `tradingAccountId` on the engine — the route still addresses
 * the toggle per-instance (operator's "configure THIS EA" mental model)
 * and the engine maps instance → account when reading/writing.
 * `tradingAccountId` is null when the route instance id doesn't resolve.
 */
export interface EAFillModeConfig {
  instanceId: string;
  tradingAccountId: number | null;
  fillMode: EAFillMode;
  fillModeDefault: EAFillMode;
}

/** Body shape for PUT /admin/ea/{instanceId}/fill-mode. */
export interface UpdateEAFillModeRequest {
  fillMode: EAFillMode;
}

/**
 * Per-account spread-pad toggle surfaced by
 * GET /admin/ea/{instanceId}/spread-pad. AND-ed under the hood with the
 * engine-wide SpreadReactive:Pad:Enabled master switch — either being off
 * skips the pad on this account. Defaults to disabled (per-account toggle
 * is opt-in only — operator must flip each account on explicitly).
 * `tradingAccountId` is null when the route instance id doesn't resolve.
 */
export interface EASpreadPadConfig {
  instanceId: string;
  tradingAccountId: number | null;
  enabled: boolean;
  enabledDefault: boolean;
  /** Effective floor multiplier the pad will apply (per-account override
   *  if set, otherwise the engine-wide default). */
  multiplier: number;
  /** Engine-wide multiplier — shown as the "default" hint next to the input. */
  engineWideMultiplier: number;
  /** True when this account has its own multiplier row; false means
   *  the effective value is inherited from the engine-wide default. */
  multiplierIsOverridden: boolean;
}

/**
 * Body shape for PUT /admin/ea/{instanceId}/spread-pad.
 *
 * `multiplier` is optional: omit (or send null) to leave the per-account
 * multiplier row untouched and inherit the engine-wide default. Send a
 * value ≥ 1.0 to write a per-account override (clamped server-side to
 * [1.0, 10.0]).
 */
export interface UpdateEASpreadPadRequest {
  enabled: boolean;
  multiplier?: number | null;
}

/**
 * Per-account rule-based breakeven-exit configuration surfaced by
 * GET /admin/ea/{instanceId}/breakeven-exit. Two mechanics that move a
 * position toward a no-loss outcome under their respective conditions:
 *
 *  - **Salvage** — after MAE crossed the trigger fraction (× SL distance),
 *    close the position at the live price once it returns within the
 *    tolerance band around entry.
 *  - **Trail-to-BE** — after MFE crossed the trigger fraction (× SL
 *    distance), move SL to entry (one-shot).
 *
 * All thresholds are FRACTIONS of the position's SL distance (R-units) so
 * the same values work across symbols with very different pip values.
 * Storage is account-scoped; the route addresses the toggle per-instance
 * to match the EA detail page's mental model and the engine resolves
 * instance → account before reading/writing.  Hot-reloads via
 * EngineConfigCache; takes effect on the next PositionWorker cycle.
 *
 * `tradingAccountId` is null when the route instance id doesn't resolve.
 */
export interface EABreakevenExitConfig {
  instanceId: string;
  tradingAccountId: number | null;

  salvageEnabled: boolean;
  salvageMaeTriggerR: number;
  salvageToleranceR: number;
  trailToBeEnabled: boolean;
  trailToBeMfeTriggerR: number;

  defaultSalvageEnabled: boolean;
  defaultSalvageMaeTriggerR: number;
  defaultSalvageToleranceR: number;
  defaultTrailToBeEnabled: boolean;
  defaultTrailToBeMfeTriggerR: number;
}

/** Body shape for PUT /admin/ea/{instanceId}/breakeven-exit. */
export interface UpdateEABreakevenExitRequest {
  salvageEnabled: boolean;
  salvageMaeTriggerR: number;
  salvageToleranceR: number;
  trailToBeEnabled: boolean;
  trailToBeMfeTriggerR: number;
}

/**
 * Engine-wide pending-signal-reval configuration surfaced by
 * GET /admin/ea/{instanceId}/pending-signal-reval.  When enabled, LLM
 * recommendations whose entry price is far from the current market at
 * signal-generation time (measured in ATR units) are parked in
 * PendingReval status rather than placed as stale limit orders.  When
 * price later reaches the recommended entry, a fresh condensed LLM
 * analysis decides whether to promote the signal (back to Approved
 * with rewritten entry, fills at market) or kill it.
 *
 * `atrTrigger` is the entry-distance threshold expressed as a fraction
 * of the signal-generation ATR (regime-aware, symbol-agnostic).  TTL,
 * cooldown, and max-attempts cap the wait + re-val cycle.  Off by
 * default.
 *
 * **Engine-wide (not per-account).** A TradeSignal is account-agnostic
 * in this engine — Tier 1 approves intrinsically, then Tier 2 routes
 * each approved signal to whichever EA polls for it.  Park-or-not is a
 * single decision tied to the signal, not to any one account; flipping
 * this on from any EA's detail page parks signals for every account.
 * The per-instance URL is for UI placement only.
 */
export interface EAPendingSignalRevalConfig {
  instanceId: string;

  enabled: boolean;
  atrTrigger: number;
  ttlHours: number;
  cooldownMinutes: number;
  maxAttempts: number;

  /** Sibling-validation cheap-path master toggle. */
  siblingValidationEnabled: boolean;
  /** How recent (in minutes) the validating sibling must be at the check point. */
  siblingWindowMinutes: number;
  /** Confidence floor on the validating sibling (0–1). */
  minSiblingConfidence: number;

  defaultEnabled: boolean;
  defaultAtrTrigger: number;
  defaultTtlHours: number;
  defaultCooldownMinutes: number;
  defaultMaxAttempts: number;

  defaultSiblingValidationEnabled: boolean;
  defaultSiblingWindowMinutes: number;
  defaultMinSiblingConfidence: number;
}

/** Body shape for PUT /admin/ea/{instanceId}/pending-signal-reval. */
export interface UpdateEAPendingSignalRevalRequest {
  enabled: boolean;
  atrTrigger: number;
  ttlHours: number;
  cooldownMinutes: number;
  maxAttempts: number;

  siblingValidationEnabled: boolean;
  siblingWindowMinutes: number;
  minSiblingConfidence: number;
}

/**
 * One held-rec row surfaced by the cockpit query.  Mirrors the
 * `PendingSignalRec` entity on the engine side — every field needed
 * for the operator table without joining back to the resulting
 * TradeSignal (which only exists post-approval).
 *
 * Lifecycle states (`state` field):
 *  - `Parked` — waiting for price to reach the recommended entry
 *  - `Revalidating` — LLM call in flight
 *  - `Approved` — re-confirmed, `resultingTradeSignalId` is populated
 *  - `Rejected` — LLM said no, or retry budget exhausted
 *  - `Expired` — `parkExpiresAt` elapsed
 *  - `Canceled` — operator-initiated cancel
 *
 * `revalAuditJson` is a JSON array string:
 *   `[{at, decision, reason, latencyMs, llmInvocationId?}, ...]`
 *   one entry per re-validation attempt.
 */
export interface PendingSignalRecDto {
  id: number;
  symbol: string;
  direction: 'Buy' | 'Sell';
  recommendedEntryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  atrAtGeneration: number;
  confidence: number;
  timeframe: string;
  state: 'Parked' | 'Revalidating' | 'Approved' | 'Rejected' | 'Expired' | 'Canceled';
  createdAt: string;
  parkExpiresAt: string;
  signalExpiresAt: string;
  lastRevalAttemptAt: string | null;
  revalAttempts: number;
  terminalReason: string | null;
  resultingTradeSignalId: number | null;
  llmInvocationId: number | null;
  revalAuditJson: string | null;

  /** True when a same-direction sibling rec already pre-validated this row at park time. */
  isSiblingValidated: boolean;
  /** Id of the sibling rec that pre-validated this row (audit only). */
  siblingValidatedByRecId: number | null;
}

/**
 * GET /admin/pending-signal-recs/conversion — engine-wide "convert approved
 * parked recs → live signals" master switch (global config).
 */
export interface PendingRecConversionDto {
  /** true = approved recs materialise into live signals; false = park-for-analysis-only. */
  enabled: boolean;
  /** Compile-time default (true). */
  defaultEnabled: boolean;
}

/** Body for PUT /admin/pending-signal-recs/conversion. */
export interface SetPendingRecConversionRequest {
  enabled: boolean;
}

/** Filter body for POST /admin/pending-signal-recs/query. */
export interface PendingSignalRecQueryFilter {
  /** Case-insensitive substring on `symbol`. */
  search?: string | null;
  /** Filter by one or more states.  Empty/omitted = all states. */
  states?: string[] | null;
}

/**
 * Full request body for POST /admin/pending-signal-recs/query.
 * Combines the standard paging envelope with the filter.
 */
export interface PendingSignalRecQueryRequest extends PendingSignalRecQueryFilter {
  // NOTE: the engine's shared Pager binds `currentPage` / `itemCountPerPage`
  // (see GetPagedTradeSignals etc.). Sending `pageNumber` / `pageSize` was
  // silently ignored, so the query always fell back to the default page size
  // (5 rows) — the cause of the "capped at 5" cockpit. Match the Pager here.
  currentPage?: number;
  itemCountPerPage?: number;
  orderBy?: string | null;
  orderDirection?: string | null;
}

/** Body for POST /admin/pending-signal-recs/{id}/cancel. */
export interface CancelPendingSignalRecRequest {
  /** Optional operator note recorded in the row's TerminalReason. */
  reason?: string | null;
}

export interface StrategyTemplateDto {
  id: number;
  name: string | null;
  description: string | null;
  strategyType: StrategyType;
  parametersJson: string | null;
  riskProfileId: number | null;
  riskOverridesJson: string | null;
  sizingConfigJson: string | null;
  sessionFilterJson: string | null;
  regimeGateJson: string | null;
  multiTimeframeGateJson: string | null;
  appliedCount: number;
  createdAt: string;
}

export interface CreateStrategyTemplateRequest {
  name: string;
  description?: string | null;
  strategyType: string;
  parametersJson?: string;
  riskProfileId?: number | null;
  riskOverridesJson?: string | null;
  sizingConfigJson?: string | null;
  sessionFilterJson?: string | null;
  regimeGateJson?: string | null;
  multiTimeframeGateJson?: string | null;
}

export interface ApplyStrategyTemplateRequest {
  templateId: number;
  symbols: string[];
  timeframe: string;
  namePrefix?: string | null;
}

export interface ApplyStrategyTemplateResult {
  createdCount: number;
  skippedCount: number;
  createdStrategyIds: number[];
  skippedReasons: string[];
}

/**
 * Body for `PUT /strategy/{id}`. Symbol, timeframe and strategy type are
 * immutable — the engine rejects a change with `-11` — so the edit form never
 * sends them; `POST /strategy/{id}/clone` moves a strategy instead.
 * Null means "leave unchanged"; an empty sub-config string clears it;
 * `riskProfileId: 0` detaches the risk profile.
 */
export interface UpdateStrategyRequest {
  name?: string | null;
  description?: string | null;
  parametersJson?: string | null;
  riskProfileId?: number | null;
  riskOverridesJson?: string | null;
  sizingConfigJson?: string | null;
  sessionFilterJson?: string | null;
  regimeGateJson?: string | null;
  multiTimeframeGateJson?: string | null;
  /** Optional free-text reason annotating the auto-captured pre-edit snapshot. */
  changeReason?: string | null;
  /**
   * Grant (`true`) or revoke (`false`) the strategy's opt-out of the engine's high-impact news
   * blackout; omitted leaves it unchanged. Script strategies only (`-11` otherwise). Every change
   * is audited (DecisionLog `NewsBlackoutExemption`, Granted / Revoked) in the same transaction.
   */
  newsBlackoutExempt?: boolean | null;
  /**
   * Why the exemption is granted — required for a grant, at least
   * {@link NEWS_BLACKOUT_EXEMPT_REASON_MIN} characters once trimmed (`-11` otherwise) — or
   * revoked (optional). Recorded on the audit row; at most 1000 characters.
   */
  newsBlackoutExemptReason?: string | null;
}

/** Shortest reason the engine accepts for a news-blackout exemption grant (`NewsBlackoutExemption.MinReasonLength`). */
export const NEWS_BLACKOUT_EXEMPT_REASON_MIN = 10;
/** Longest reason the engine accepts (`UpdateStrategyCommandValidator`). */
export const NEWS_BLACKOUT_EXEMPT_REASON_MAX = 1000;

export interface StrategyVersionDto {
  id: number;
  strategyId: number;
  versionNumber: number;
  name: string | null;
  description: string | null;
  parametersJson: string | null;
  riskProfileId: number | null;
  riskOverridesJson: string | null;
  sizingConfigJson: string | null;
  sessionFilterJson: string | null;
  regimeGateJson: string | null;
  multiTimeframeGateJson: string | null;
  capturedAt: string;
  changeReason: string | null;
  /** Operator whose edit produced this version; null for system captures and older rows. */
  createdBy?: string | null;
}

export interface StrategyLineageNodeDto {
  id: number;
  name: string | null;
  symbol: string | null;
  timeframe: string;
  strategyType: string;
  status: string;
  generation: number;
  generationSource: string | null;
  createdAt: string;
  /** Negative = ancestor, 0 = focused strategy, positive = descendant. */
  depthOffset: number;
  parentInTree: number | null;
}

export interface StrategyLineageDto {
  focusStrategyId: number;
  nodes: StrategyLineageNodeDto[];
}

export type BulkStrategyAction = 'Activate' | 'Pause' | 'SetRiskProfile' | 'ClearRiskProfile';

export interface BulkUpdateStrategiesRequest {
  strategyIds: number[];
  action: BulkStrategyAction;
  riskProfileId?: number | null;
}

export interface BulkUpdateStrategiesResult {
  updatedCount: number;
  skippedCount: number;
  updatedIds: number[];
  skippedReasons: string[];
}

export interface BacktestPreviewSnapshotDto {
  id: number;
  /** Trading account id of the operator who saved the snapshot. Null for legacy rows. */
  capturedByUserId: number | null;
  label: string | null;
  /** Free-text notes editable post-save. */
  notes: string | null;
  symbol: string | null;
  timeframe: string | null;
  strategyType: string | null;
  lookbackDays: number;
  initialBalance: number;
  parametersJson: string | null;
  riskProfileId: number | null;
  riskOverridesJson: string | null;
  sizingConfigJson: string | null;
  sessionFilterJson: string | null;
  regimeGateJson: string | null;
  multiTimeframeGateJson: string | null;
  candlesAnalyzed: number;
  fromUtc: string;
  toUtc: string;
  finalBalance: number;
  totalReturn: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  expectancy: number;
  exposurePct: number;
  equityCurveJson: string | null;
  capturedAt: string;
}

export interface SaveBacktestPreviewSnapshotRequest {
  label?: string | null;
  symbol: string;
  timeframe: string;
  strategyType: string;
  lookbackDays: number;
  initialBalance: number;
  parametersJson?: string | null;
  riskProfileId?: number | null;
  riskOverridesJson?: string | null;
  sizingConfigJson?: string | null;
  sessionFilterJson?: string | null;
  regimeGateJson?: string | null;
  multiTimeframeGateJson?: string | null;
  candlesAnalyzed: number;
  fromUtc: string;
  toUtc: string;
  finalBalance: number;
  totalReturn: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  expectancy: number;
  exposurePct: number;
  equityCurveJson?: string | null;
}

/** Result of `PUT /trade-signal/{id}/cancel`. */
export interface CancelTradeSignalResult {
  tradeSignalId: number;
  status: TradeSignalStatus;
  /** True when the signal was already Cancelled; the exposure sweep still re-ran. */
  alreadyCancelled: boolean;
  /** Positions closed / closes queued, orders cancelled. */
  issuedCount: number;
  /** Targets with an equivalent action already in flight. */
  pendingCount: number;
  /** Not reachable yet (e.g. EA offline) — the engine retries them automatically. */
  unresolvedCount: number;
  outcomes: {
    target: string;
    id: number;
    tradingAccountId: number | null;
    status: string;
    detail: string | null;
  }[];
}

export interface RejectTradeSignalRequest {
  id?: number;
  reason?: string | null;
}

/**
 * POST /trade-signal — operator-driven manual signal creation. Mirrors the
 * subset of `CreateTradeSignalCommand` an operator would actually fill in;
 * the engine treats omitted ML fields as "no model scored this" (the signal
 * still flows through the standard pending-approve-execute pipeline).
 */
export interface CreateTradeSignalRequest {
  strategyId: number;
  symbol: string;
  direction: 'Buy' | 'Sell';
  entryPrice: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  suggestedLotSize: number;
  /** Operator-assigned confidence in [0, 1]. */
  confidence: number;
  /** UTC ISO; signal is auto-expired by the engine after this time. */
  expiresAt: string;
}

export interface CreateTradingAccountRequest {
  brokerId: number;
  accountId?: string;
  accountName?: string;
  currency?: string;
  isPaper?: boolean;
}

export interface UpdateTradingAccountRequest {
  accountName?: string | null;
  currency?: string | null;
  isPaper?: boolean | null;
}

export interface SyncAccountBalanceRequest {
  id: number;
  balance: number;
  equity: number;
  marginUsed: number;
  marginAvailable: number;
}

export interface CreateRiskProfileRequest {
  name?: string;
  maxLotSizePerTrade: number;
  maxDailyDrawdownPct: number;
  maxTotalDrawdownPct: number;
  maxOpenPositions: number;
  maxDailyTrades: number;
  maxRiskPerTradePct: number;
  maxSymbolExposurePct: number;
  isDefault?: boolean;
  recoveryLotSizeMultiplier: number;
  requireStopLoss?: boolean;
  requireTakeProfit?: boolean;
  minStopLossDistancePips?: number;
  minTakeProfitDistancePips?: number;
  minRiskRewardRatio?: number;
  maxTotalExposurePct?: number;
  maxAbsoluteRiskPerTrade?: number;
  maxPositionsPerSymbol?: number;
  maxConsecutiveLosses?: number;
  weekendGapRiskMultiplier?: number;
  maxCorrelatedPositions?: number;
  minEquityFloor?: number;
  maxSameDirectionCurrencyLegs?: number;
  correlationThreshold?: number;
  minMarginLevelPct?: number;
  stopOutBufferMultiplier?: number;
  maxSpreadPips?: number;
  consecutiveLossCooldownMinutes?: number;
  weekendGapWindowHours?: number;
  slippageBufferMultiplier?: number;
  maxVaR95Pct?: number;
}

export interface UpdateRiskProfileRequest {
  name?: string;
  maxLotSizePerTrade: number;
  maxDailyDrawdownPct: number;
  maxTotalDrawdownPct: number;
  maxOpenPositions: number;
  maxDailyTrades: number;
  maxRiskPerTradePct: number;
  maxSymbolExposurePct: number;
  isDefault?: boolean;
  recoveryLotSizeMultiplier: number;
  requireStopLoss: boolean;
  requireTakeProfit: boolean;
  minStopLossDistancePips: number;
  minTakeProfitDistancePips: number;
  minRiskRewardRatio: number;
  maxTotalExposurePct: number;
  maxAbsoluteRiskPerTrade: number;
  maxPositionsPerSymbol: number;
  maxConsecutiveLosses: number;
  weekendGapRiskMultiplier: number;
  maxCorrelatedPositions: number;
  minEquityFloor: number;
  maxSameDirectionCurrencyLegs: number;
  correlationThreshold: number;
  minMarginLevelPct: number;
  stopOutBufferMultiplier: number;
  maxSpreadPips: number;
  consecutiveLossCooldownMinutes: number;
  weekendGapWindowHours: number;
  slippageBufferMultiplier: number;
  maxVaR95Pct: number;
  /**
   * Governance reason — required by the engine when a change LOOSENS a
   * risk-sensitive field (e.g. lowering MinRiskRewardRatio, raising
   * MaxLotSizePerTrade). Ignored for tightening / no-op saves.
   */
  reason?: string | null;
  /**
   * Break-glass: when true, a loosening change applies immediately (audit
   * flagged) instead of being held for the cooling-off window. Requires
   * `reason`.
   */
  immediate?: boolean;
}

export interface CreateCurrencyPairRequest {
  symbol?: string;
  baseCurrency?: string;
  quoteCurrency?: string;
  decimalPlaces: number;
  contractSize: number;
  minLotSize: number;
  maxLotSize: number;
  lotStep: number;
}

export interface UpdateCurrencyPairRequest {
  symbol?: string;
  baseCurrency?: string;
  quoteCurrency?: string;
  decimalPlaces: number;
  contractSize: number;
  minLotSize: number;
  maxLotSize: number;
  lotStep: number;
  isActive?: boolean;
}

export interface CreateAlertRequest {
  alertType: AlertType;
  symbol?: string | null;
  conditionJson: string;
  severity?: AlertSeverity;
  deduplicationKey?: string | null;
  cooldownSeconds?: number;
  isActive?: boolean;
}

export interface UpdateAlertRequest {
  alertType: AlertType;
  symbol?: string | null;
  conditionJson: string;
  severity: AlertSeverity;
  deduplicationKey?: string | null;
  cooldownSeconds: number;
  isActive: boolean;
}

export interface TestAlertChannelRequest {
  channel: AlertChannel;
  message?: string | null;
}

export interface TriggerMLTrainingRequest {
  symbol?: string;
  timeframe?: string;
  fromDate: string;
  toDate: string;
  triggerType?: string;
  learnerArchitecture?: number;
}

export interface TriggerHyperparamSearchRequest {
  symbol?: string;
  timeframe?: string;
  trainingDays: number;
  searchCandidates: number;
  useGPSearch?: boolean;
  regimeScope?: string | null;
}

export interface StartShadowEvaluationRequest {
  challengerModelId: number;
  championModelId: number;
  symbol?: string;
  timeframe?: string;
  requiredTrades: number;
}

export interface CreateBacktestRequest {
  strategyId: number;
  /** Must be the strategy's own symbol; another market goes in `symbolOverride`. */
  symbol?: string;
  /** Must be the strategy's own timeframe; another one goes in `timeframeOverride`. */
  timeframe?: string;
  fromDate: string;
  toDate: string;
  initialBalance: number;
  /** Backtest the strategy's rules on this symbol instead (an override run: never promotion evidence). */
  symbolOverride?: string;
  /** Backtest the strategy's rules on this timeframe instead (an override run). */
  timeframeOverride?: string;
}

export interface CreateWalkForwardRequest {
  strategyId: number;
  symbol?: string;
  timeframe?: string;
  fromDate: string;
  toDate: string;
  inSampleDays: number;
  outOfSampleDays: number;
  initialBalance: number;
}

export interface UpsertConfigRequest {
  key?: string;
  value?: string;
  description?: string | null;
  dataType?: string;
  isHotReloadable?: boolean;
  /**
   * Governance note for risk-loosening changes. Cooling-off / break-glass
   * flows on the engine may require this to accept a change immediately.
   */
  reason?: string | null;
  /** Break-glass — apply immediately, bypassing the cooling-off queue. */
  immediate?: boolean;
}

export interface CreateEconomicEventRequest {
  title?: string;
  currency?: string;
  impact?: string;
  scheduledAt: string;
  source?: string;
  forecast?: string | null;
  previous?: string | null;
}

export interface GenerateTokenRequest {
  userId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
  businessId?: number | null;
}

export interface AssignRiskProfileRequest {
  strategyId: number;
  riskProfileId?: number | null;
}

export interface SetPaperTradingModeRequest {
  isPaperMode: boolean;
  reason?: string | null;
}

export interface RecordDrawdownSnapshotRequest {
  currentEquity: number;
  peakEquity: number;
}

export interface RecordSentimentRequest {
  symbol?: string;
  source?: string;
  sentimentScore: number;
  bullishPct: number;
  bearishPct: number;
  neutralPct: number;
}

export interface IngestCOTReportRequest {
  symbol?: string;
  reportDate: string;
  commercialLong: number;
  commercialShort: number;
  nonCommercialLong: number;
  nonCommercialShort: number;
  totalOpenInterest: number;
}

export interface RecordExecutionQualityRequest {
  orderId: number;
  strategyId?: number | null;
  symbol?: string;
  session?: string;
  requestedPrice: number;
  filledPrice: number;
  slippagePips: number;
  submitToFillMs: number;
  wasPartialFill: boolean;
  fillRate: number;
}

export interface LogDecisionRequest {
  entityType?: string;
  entityId: number;
  decisionType?: string;
  outcome?: string;
  reason?: string;
  contextJson?: string;
  source?: string;
}

export interface RecordPredictionOutcomeRequest {
  tradeSignalId: number;
  actualDirection?: string;
  actualMagnitudePips: number;
  wasProfitable: boolean;
}

export interface RollbackMLModelRequest {
  symbol?: string;
  timeframe?: string;
}

export interface ScalePositionRequest {
  positionId: number;
  scaleType?: string;
  lots: number;
  price: number;
}

export interface UpdateTrailingStopRequest {
  positionId: number;
  trailingStopType?: string;
  trailingStopValue: number;
}

export interface TriggerOptimizationRequest {
  strategyId: number;
  triggerType?: string;
}

// ============================================================
// CompositeML Operator Console (v2 Phase 1)
// ============================================================

/**
 * One currently-Active CompositeML policy snapshot. One row per
 * (Symbol, Timeframe, IsColdStart) partition tier. `policyKnobDeltaJson`
 * is opaque on the UI side — it carries the per-knob change vs the prior
 * activation as a JSON blob. UI renders it lazily on detail expand.
 */
export interface ActivePolicyDto {
  id: number;
  symbol: string | null;
  timeframe: Timeframe | null;
  isColdStart: boolean;
  trainer: string | null;
  activatedAtUtc: string | null;
  evaluationOutcome: string;
  policyKnobDeltaJson: string | null;
}

/**
 * Per-layer health snapshot over a lookback window. `enabledFraction` of
 * 1.0 = always on, 0.0 = always off, anything in between = toggled
 * mid-window (often a soak experiment). `distinctConfigHashes > 1`
 * means the layer's config changed during the window.
 */
export interface CompositeMLLayerHealthDto {
  layerName: string;
  enabledFraction: number;
  cycleCount: number;
  distinctConfigHashes: number;
  lastEnabledAtUtc: string | null;
  lastDisabledAtUtc: string | null;
}

/** Lifecycle stage of a CompositeML policy snapshot. */
export type CompositeMLPolicySnapshotStatus = 'Candidate' | 'Active' | 'Retired' | 'Rejected';

/**
 * One node in a policy snapshot's ancestry chain. Depth 0 = the snapshot
 * the caller asked about; subsequent depths walk backwards via the
 * `priorSnapshotId` recorded inside `policyKnobDeltaJson`.
 */
export interface PolicyLineageNodeDto {
  id: number;
  depth: number;
  status: CompositeMLPolicySnapshotStatus;
  trainer: string | null;
  evaluationOutcome: string;
  activatedAtUtc: string | null;
  retiredAtUtc: string | null;
  policyKnobDeltaJson: string | null;
}

/** Full lineage payload for a snapshot. Chain is depth-ascending. */
export interface PolicyLineageDto {
  rootId: number;
  chainLength: number;
  truncatedByDepth: boolean;
  chain: PolicyLineageNodeDto[];
}

/**
 * Per-knob diff entry. `deltaFraction` is `(to - from) / |from|` — null
 * when from = 0 (divide-by-zero), either value is null/non-finite, or
 * the knob is absent from one of the snapshots (legacy schema).
 */
export interface PolicySnapshotKnobDiffDto {
  name: string;
  fromValue: number | null;
  toValue: number | null;
  deltaFraction: number | null;
}

/** Full diff payload between two snapshots. Knobs ordered by schema. */
export interface PolicySnapshotDiffDto {
  fromId: number;
  toId: number;
  fromSchemaVersion: number;
  toSchemaVersion: number;
  knobs: PolicySnapshotKnobDiffDto[];
}

/**
 * Active layer-skill snapshot driving the auto-arbitration weight applied at
 * slate-scoring time. Three-tier partitioned: a single (layer, pair) lookup
 * can yield up to 3 rows — per-pair, per-symbol, global — with caller
 * resolving most-specific-first. `autoDisabledUntilUtc` non-null = auto-
 * arbitration has temporarily suppressed this layer until that timestamp.
 */
export interface LayerSkillSnapshotDto {
  id: number;
  layerId: string;
  symbol: string | null;
  timeframe: Timeframe | null;
  evaluatedAtUtc: string;
  observationsEnabled: number;
  observationsAblated: number;
  meanRewardEnabled: number;
  meanRewardAblated: number;
  skillEstimate: number;
  skillStandardError: number;
  zStatistic: number | null;
  autoDisabledUntilUtc: string | null;
  rewardVarianceEnabled: number | null;
  rewardVarianceAblated: number | null;
}

/** Same partitioning as LayerSkillSnapshotDto but for trainer arbitration. */
export interface TrainerSkillSnapshotDto {
  id: number;
  trainerId: string;
  symbol: string | null;
  timeframe: Timeframe | null;
  evaluatedAtUtc: string;
  observationsActive: number;
  observationsAlternate: number;
  meanRewardActive: number;
  meanRewardAlternate: number;
  skillEstimate: number;
  skillStandardError: number;
  zStatistic: number | null;
  autoDisabledUntilUtc: string | null;
  rewardVarianceActive: number | null;
  rewardVarianceAlternate: number | null;
  primaryStratumKey: string | null;
}

/** Operator action set for skill overrides. */
export type SkillOverrideAction = 'enabled' | 'disabled' | 'clear';

export interface SetLayerSkillManualOverrideRequest {
  layerId: string;
  action: SkillOverrideAction;
  symbol?: string | null;
  timeframe?: Timeframe | null;
}

export interface SetTrainerSkillManualOverrideRequest {
  trainerId: string;
  action: SkillOverrideAction;
  symbol?: string | null;
  timeframe?: Timeframe | null;
}

/**
 * One row in the catalogue-drift summary. `isDropAlert` is engine-computed
 * (relativeDelta ≤ −threshold AND priorObservedCount ≥ minPriorCount); the
 * UI just renders it. `relativeDelta` is null when prior is absent or zero.
 */
export interface CatalogueDriftSummaryRowDto {
  layerKey: string;
  symbol: string | null;
  timeframe: Timeframe | null;
  latestObservedCount: number;
  latestThreshold: number;
  latestIsWarm: boolean;
  latestEvaluatedAtUtc: string;
  priorObservedCount: number | null;
  priorEvaluatedAtUtc: string | null;
  absoluteDelta: number | null;
  relativeDelta: number | null;
  isDropAlert: boolean;
}

export interface CatalogueDriftSummaryDto {
  compareWindowDays: number;
  queriedAtUtc: string;
  rows: CatalogueDriftSummaryRowDto[];
}

/** One time-series sample of a catalogue layer-key + scope. */
export interface CatalogueDriftHistoryPointDto {
  evaluatedAtUtc: string;
  observedCount: number;
  threshold: number;
  isWarm: boolean;
}

export interface CatalogueDriftHistoryDto {
  layerKey: string;
  symbol: string | null;
  timeframe: Timeframe | null;
  lookbackDays: number;
  points: CatalogueDriftHistoryPointDto[];
}

/**
 * One catalogue entry's gate-cutover state. `returnLedgerCount = true` means
 * the gate has been cut over to use the evidence ledger as the source of
 * truth; `false` means it's still on the legacy hand-rolled idiom.
 */
export interface GateCutoverStatusRowDto {
  layerKey: string;
  description: string;
  coveredKnob: string;
  returnLedgerCount: boolean;
  lastUpdatedAtUtc: string | null;
}

export interface GateCutoverStatusDto {
  rows: GateCutoverStatusRowDto[];
}

export interface SetGateCutoverRequest {
  layerKey: string;
  returnLedgerCount: boolean;
}

/**
 * One audit finding from the CompositeML options-health diagnostic.
 * Severity is engine-defined ("Information" or "Warning"); checkName is the
 * snake_case identifier matching the log emission tag; message is operator-
 * readable with the offending knob values inline.
 */
export interface CompositeMLOptionsDiagnosticDto {
  severity: 'Information' | 'Warning';
  checkName: string;
  message: string;
}

/**
 * One row of the cold-start diagnostic dashboard. For scalar floors,
 * `groupingDetail` is either null or an upstream-missing hint string
 * (e.g. "(no active Champion MLModel for this scope)"). For grouped
 * floors, it carries the per-group counts (e.g. "Blend=12,Ucb1=4").
 * `outcomeNetPnL` / `outcomeRowCount` / `isOutcomeWarm` are non-null
 * only for outcome-aware catalogue entries — they let ops spot pairs
 * that are count-warm but outcome-cold (≥N observations but NetPnL ≤ 0).
 */
export interface ColdStartFloorRowDto {
  layerKey: string;
  description: string;
  threshold: number;
  observed: number;
  isWarm: boolean;
  observationsNeeded: number;
  groupingDetail: string | null;
  outcomeNetPnL: number | null;
  outcomeRowCount: number | null;
  isOutcomeWarm: boolean | null;
}

export interface ColdStartReportDto {
  symbol: string | null;
  timeframe: Timeframe | null;
  asOfUtc: string;
  floors: ColdStartFloorRowDto[];
}

/**
 * Donor-warm-start forensic row. For each Active CompositeML pair
 * (target), reports the best donor the canonical PolicyDonorSelector
 * would pick. `donorSymbol`/`donorTimeframe`/`donorScore` are null when
 * no candidate scored above `minScoreFloor`. `scoreBucket` is the
 * coarse bucket matching the engine's `donor_warm_start.decisions`
 * metric tag (e.g. "exact_match" / "high" / "medium" / "low" / "none").
 */
export interface CompositeMLDonorSelectionDto {
  targetSymbol: string;
  targetTimeframe: Timeframe;
  donorSymbol: string | null;
  donorTimeframe: Timeframe | null;
  donorScore: number | null;
  scoreBucket: string;
  minScoreFloor: number;
}

// ── Analyser Comparison (Phase 1e) ────────────────────────────────────────
/** Per-analyser-source aggregate row inside AnalyserComparisonSummaryDto.
 *  One row per source (SpotAnalysis = LLM, SyntheticAnalyser = non-LLM).
 *  Used by the Analyser Comparison page to render side-by-side cards. */
export interface AnalyserComparisonRowDto {
  source: string;
  decisions: number;
  actionable: number;
  executed: number;
  buyCount: number;
  sellCount: number;
  holdCount: number;
  backfilledCount: number;
  avgConfidence: number;
  sumCounterfactualRawPnL: number;
  sumCounterfactualManagedPnL: number;
  sumCounterfactualGatedPnL: number;
  avgCounterfactualRawPnL: number | null;
  counterfactualWins: number;
  counterfactualLosses: number;
  /** Derived engine-side (`PopulateDerivedBenchmarkFields`): Buy + Sell decisions. */
  actionableCount: number;
  /** Share of decisions that were Hold, as a percentage. */
  holdPct: number;
  /** False when the row cannot serve as a benchmark (too few actionable decisions). */
  isValidBenchmark: boolean;
}

/** Per-model breakdown row for the synthetic side. One row per MLModel that
 *  produced decisions in the window; lets the comparison page segment when
 *  the active model architecture changed mid-window. */
export interface AnalyserComparisonModelRowDto {
  mlModelId: number;
  source: string;
  architecture: string;
  modelStatus: string;
  trainedAt: string | null;
  decisions: number;
  actionable: number;
  executed: number;
  buyCount: number;
  sellCount: number;
  holdCount: number;
  avgConfidence: number;
  sumCounterfactualRawPnL: number;
  sumCounterfactualManagedPnL: number;
  sumCounterfactualGatedPnL: number;
}

/** A/B comparison summary over AnalyserDecisionLog. Stable 2-row shape
 *  (LLM + Synthetic) even when one source has zero rows. */
export interface AnalyserComparisonSummaryDto {
  fromUtc: string;
  toUtc: string;
  symbol: string | null;
  timeframe: Timeframe | null;
  sources: AnalyserComparisonRowDto[];
  perModel: AnalyserComparisonModelRowDto[];
}

// ── Look-Ahead Audit (Phase 1e) ───────────────────────────────────────────
/** Single T1–T5 test outcome. status is "Passed" | "Failed" | "Skipped". */
export interface LookAheadAuditTestResult {
  testName: string;
  status: string;
  detail: string;
  diagnostics: string[] | null;
}

/** Full audit report for one (symbol, timeframe, sampleAt) invocation. */
export interface LookAheadAuditReport {
  symbol: string;
  timeframe: Timeframe;
  sampleAt: string;
  completedAt: string;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  durationMs: number;
  tests: LookAheadAuditTestResult[];
}

// ── Signal Sensitivity Analysis (Phase 2c+) ────────────────────────────────
/** One aggregate row in the sensitivity analysis response. Used both for the
 *  operator-picked (tpMultiplier, slMultiplier) point and for each row of the
 *  TP sweep. */
export interface AnalyzeSignalSensitivityAggregateDto {
  tpMultiplier: number;
  slMultiplier: number;
  total: number;
  walkable: number;
  hitTpCount: number;
  hitSlCount: number;
  /** Signals cut by the early-exit rule (adverse ≥ threshold before MFE guard). */
  earlyExitCount: number;
  /** Signals refused by the auto direction-bias simulation (direction blocked at generation). */
  biasBlockedCount: number;
  /** Still-OPEN positions: filled but neither TP nor SL touched yet, marked-
   *  to-market at the last available candle. Field name kept for wire
   *  back-compat with the LLM-backtest walker's genuine expiry semantics. */
  expiredCount: number;
  /** Signals where market never touched entry price within the fill window. */
  entryNotReachedCount: number;
  noCandlesCount: number;
  winCount: number;
  lossCount: number;
  scratchCount: number;
  winRatePct: number;
  /** Realized P&L: sum of HitTP + HitSL outcomes. */
  realizedPnL: number;
  /** Unrealized P&L: sum of still-Open outcomes (mark-to-market at the last candle). */
  unrealizedPnL: number;
  /** Total = realizedPnL + unrealizedPnL. */
  sumPnL: number;
  avgPnL: number;
  avgWinPnL: number;
  avgLossPnL: number;
  profitFactor: number;
}

/**
 * One row of a cohort breakdown (per-symbol, per-direction, per-source).
 * `key` is the group identifier; `aggregate` is the same shape as the page's
 * main aggregate so the same KPI cells render in both places.
 */
export interface SignalSensitivityCohortBreakdownDto {
  key: string;
  aggregate: AnalyzeSignalSensitivityAggregateDto;
}

/** One cell of the 2D TP×SL heatmap. */
export interface SignalSensitivityHeatmapCellDto {
  tpMultiplier: number;
  slMultiplier: number;
  aggregate: AnalyzeSignalSensitivityAggregateDto;
}

/**
 * Per-symbol best (TpMultiplier, SlMultiplier) cell picked from the 2D
 * heatmap by maximum realised P&L on that symbol's signals alone. Drives
 * the "Apply per-symbol shrinkage" confirmation dialog on the Signal
 * Sensitivity page — the operator confirms which symbols + values to
 * persist as Llm:SpotAnalysis*ShrinkagePerSymbol:SYMBOL EngineConfig rows.
 */
export interface SignalSensitivityPerSymbolBestDto {
  symbol: string;
  bestTpMultiplier: number;
  bestSlMultiplier: number;
  realizedPnL: number;
  winRatePct: number;
  winCount: number;
  lossCount: number;
  walkable: number;
  profitFactor: number;
  /** Full KPI aggregate at this symbol's best cell — used for the optimal-per-symbol cohort rollup. */
  aggregate: AnalyzeSignalSensitivityAggregateDto;
}

/** One bucket of the hold-time histogram. */
export interface SignalSensitivityHoldTimeBucketDto {
  label: string;
  maxMinutes: number | null;
  count: number;
  hitTpCount: number;
  hitSlCount: number;
  expiredCount: number;
  sumPnL: number;
  avgPnL: number;
  winRatePct: number;
}

/** One bucket of the R-multiple histogram. */
export interface SignalSensitivityRMultipleBucketDto {
  label: string;
  minR: number | null;
  maxR: number | null;
  count: number;
}

/** Win/loss streak metrics. */
export interface SignalSensitivityStreakMetricsDto {
  maxWinStreak: number;
  maxLossStreak: number;
  currentStreakLength: number;
  currentStreakType: 'Win' | 'Loss' | 'None';
}

/** Summary risk metrics. */
export interface SignalSensitivityRiskMetricsDto {
  expectancy: number;
  payoffRatio: number;
  sharpeProxy: number;
}

/** Per-signal drill-in detail row. */
export interface AnalyzeSignalSensitivitySignalDto {
  signalId: number;
  symbol: string;
  source: string;
  direction: string;
  entryPrice: number;
  originalSL: number;
  originalTP: number;
  generatedAt: string;
  /** Underlying market-event timestamp (bar close). May precede generatedAt for queued/deferred pipelines. */
  triggeredAt: string;
  expiresAt: string;
  outcome: string;
  /** Fill timestamp = first bar whose range contained entryPrice. Null when EntryNotReached. */
  fillAt: string | null;
  exitPrice: number | null;
  exitAt: string;
  scenarioPnL: number;
  lotSize: number;
  /** LLM/strategy confidence (0.00–1.00) persisted on the signal / rec row. */
  confidence: number;
}

/** One point on the equity curve produced when RiskProfile-based sizing is on. */
export interface AnalyzeSignalSensitivityEquityPointDto {
  at: string;
  balance: number;
  pnL: number;
  lots: number;
}

/** Sensitivity analysis result envelope: aggregate KPIs at the operator's
 *  chosen multipliers + a TP sweep + per-signal detail. When a RiskProfile
 *  is in play, also carries equity-curve + drawdown + return%. */
export interface AnalyzeSignalSensitivityResultDto {
  fromUtc: string;
  toUtc: string;
  symbol: string | null;
  sources: string[];
  tpMultiplier: number;
  slMultiplier: number;
  signalCount: number;
  aggregate: AnalyzeSignalSensitivityAggregateDto;
  tpSweep: AnalyzeSignalSensitivityAggregateDto[];
  signals: AnalyzeSignalSensitivitySignalDto[];

  /** 2D (tp × sl) heatmap — one cell per (TpMultiplier, SlMultiplier). */
  heatmap: SignalSensitivityHeatmapCellDto[];
  /** TP axis values (rows of heatmap). */
  tpSweepAxis: number[];
  /** SL axis values (columns of heatmap). */
  slSweepAxis: number[];

  /** Per-symbol breakdown at operator's chosen (tp, sl). */
  breakdownsBySymbol: SignalSensitivityCohortBreakdownDto[];
  /** Per-direction (Buy/Sell) breakdown. */
  breakdownsByDirection: SignalSensitivityCohortBreakdownDto[];
  /** Per-source (SpotAnalysis/Strategy/...) breakdown. */
  breakdownsBySource: SignalSensitivityCohortBreakdownDto[];

  /**
   * Best (tp, sl) cell per symbol from the heatmap, ranked by realised P&L.
   * Empty when the cohort had zero signals. Used by the page's auto-config
   * confirmation dialog.
   */
  perSymbolBest: SignalSensitivityPerSymbolBestDto[];

  /** Hold-time histogram (5 fixed buckets). */
  holdTimeBuckets: SignalSensitivityHoldTimeBucketDto[];
  /** R-multiple distribution histogram. */
  rMultipleBuckets: SignalSensitivityRMultipleBucketDto[];
  /** Win/loss streak metrics. */
  streaks: SignalSensitivityStreakMetricsDto;
  /** Expectancy / payoff / Sharpe summary metrics. */
  riskMetrics: SignalSensitivityRiskMetricsDto;

  riskProfileId?: number | null;
  riskProfileName?: string | null;
  startingBalance?: number | null;
  finalBalance?: number | null;
  returnPct?: number | null;
  maxDrawdown?: number | null;
  maxDrawdownPct?: number | null;
  equityCurve: AnalyzeSignalSensitivityEquityPointDto[];
}

/** Request shape for POST /trade-signal/sensitivity-analysis. */
export interface AnalyzeSignalSensitivityRequest {
  sources?: string[];
  /** Legacy single-symbol filter. Use symbols for multi-symbol. */
  symbol?: string;
  /** Multi-symbol filter. */
  symbols?: string[];
  /** Direction filter ('Buy' / 'Sell'). Empty/omitted = both. */
  directions?: string[];
  /**
   * Minimum signal confidence for cohort membership. Omitted/0 = no floor.
   * Server accepts both scales: (0, 1] as a fraction, (1, 100] as a percent
   * (70 → 0.70).
   */
  minConfidence?: number;
  /**
   * Signal-level early-exit simulation: close the first time adverse
   * excursion reaches this fraction of the SL distance (0 < x < 1), unless
   * running MFE already reached earlyExitMfeGuardR. Omitted = rule off.
   */
  earlyExitAdverseR?: number;
  /** "Went green" exemption for the early exit, in R. 0 = no exemption. */
  earlyExitMfeGuardR?: number;
  /**
   * Thesis-flip exit: close a filled signal at the first later
   * opposite-direction cohort signal on the same symbol (the analyser
   * contradicting the open thesis).
   */
  exitOnOppositeSignal?: boolean;
  /** Confidence floor for the opposite signal. Omitted/0 = any. */
  oppositeSignalMinConfidence?: number;
  /**
   * Auto direction-bias simulation (mirrors DirectionBiasAutoWorker):
   * chronological replay blocking/unblocking each direction from its rolling
   * signal expectancy. Blocked signals become BiasBlocked (zero P&L) but
   * still feed the feedback window like live ghosts.
   */
  autoDirectionBias?: boolean;
  /** Rolling lookback hours (default 24 — validated optimum). */
  autoBiasLookbackHours?: number;
  /** Min resolved outcomes before a flip (default 15). */
  autoBiasMinResolved?: number;
  /** Block a direction below this rolling expectancy in R (default −0.05). */
  autoBiasBlockBelowExpR?: number;
  /** Unblock above this rolling expectancy in R (default +0.05). */
  autoBiasUnblockAboveExpR?: number;
  /** Anti-flap dwell between simulated flips, minutes (default 240). */
  autoBiasMinDwellMinutes?: number;
  fromUtc?: string;
  toUtc?: string;
  tpMultiplier?: number;
  slMultiplier?: number;
  tpSweepValues?: number[];
  /** SL sweep axis for 2D heatmap. Defaults to [0.5, 0.75, 1.0, 1.5, 2.0]. */
  slSweepValues?: number[];
  signalDetailCap?: number;
  riskProfileId?: number;
  startingBalance?: number;
  /**
   * When true, analyse PendingSignalRec (parked recs) instead of TradeSignal
   * rows — so recs that never became signals (Rejected/Expired/Parked) are
   * included. The "source" cohort breakdown then groups by rec State.
   */
  analyzePendingRecs?: boolean;
  /**
   * Parked-rec State name filter (e.g. ["Rejected","Expired"]). Empty = all
   * states. Only used when analyzePendingRecs is true.
   */
  recStates?: string[];
}
