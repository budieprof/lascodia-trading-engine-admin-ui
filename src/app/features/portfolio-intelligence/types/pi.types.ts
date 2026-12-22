/**
 * Portfolio Intelligence PI-1 "Explain" DTOs — the EXACT engine shapes (engine `feat/ri` d9b92af83,
 * `Application/PortfolioIntelligence/Contracts/PortfolioIntelligenceContracts.cs` + `Api/PortfolioIntelligenceApi.cs`).
 * The engine serialises camelCase with enum NAMES as strings (shared `AddJsonOptions`), times as ISO-8601 UTC. The
 * contracts are stable on the engine side (members are added, never changed), so a field the console does not know yet
 * is simply ignored; never rename one here without the engine.
 */

// ── Enums (`Domain/Enums/PortfolioIntelligenceEnums.cs`) ──

export type OpportunityStage = 'Eligible' | 'Rejected' | 'Blocked' | 'Submitted' | 'Filled';
export type OpportunityMode = 'Live' | 'Paper' | 'Backtest';
export type OpportunityOrigin = 'Captured' | 'Expanded' | 'Derived';
export type OpportunitySite =
  | 'SignalValidator'
  | 'RiskPipeline'
  | 'Allocation'
  | 'RejectionReporter'
  | 'ExecutionReport'
  | 'PaperRouter'
  | 'PortfolioBacktest'
  | 'StreamWorker';
export type StatisticClock = 'UtcDay' | 'NewYork1700' | 'Session' | 'Instant';
export type MissingDataTreatment = 'Excluded' | 'ZeroFilled' | 'CarriedForward' | 'Refused';
export type PeriodAvailability =
  'Observed' | 'FeedUnavailable' | 'StrategyDisabled' | 'NotYetExisting' | 'BeforeCapture';
export type PortfolioDocumentSource = 'DerivedDefault' | 'Person' | 'PropProgram';
export type AccountReconciliationStatus = 'Reconciled' | 'Unreconciled' | 'Incomplete';
/** `System.DayOfWeek` as its name. */
export type DayOfWeekName =
  'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';

export const OPPORTUNITY_STAGES: readonly OpportunityStage[] = [
  'Eligible',
  'Rejected',
  'Blocked',
  'Submitted',
  'Filled',
];

// ── FR-P01 · objectives and rule sets ──

export interface ObjectiveScope {
  strategyIds: number[];
  symbols: string[];
  currencies: string[];
  allBoundMembers: boolean;
}

export interface ObjectiveHardConstraints {
  riskProfileId: number | null;
  riskProfileName: string | null;
  maxDailyDrawdownPct: number | null;
  maxTotalDrawdownPct: number | null;
  maxRiskPerTradePct: number | null;
  maxOpenPositions: number | null;
  maxDailyTrades: number | null;
  maxLotSizePerTrade: number | null;
  maxSymbolExposurePct: number | null;
  maxTotalExposurePct: number | null;
  minMarginLevelPct: number | null;
  maxAbsoluteDailyLoss: number | null;
  minEquityFloor: number | null;
}

export interface ObjectiveEvaluation {
  incumbentPolicyRef: string;
  primaryMeasure: string;
  horizonTradingDays: number;
  minimumWorthwhileChangePctOfEquity: number;
  acceptableUncertainty: number;
  clock: StatisticClock;
}

export type ObjectiveLevel = 'P0' | 'P1' | 'P2' | 'P3';
export type ObjectiveAction = 'simulate' | 'shadow' | 'apply';

export interface ObjectiveChangeAllowance {
  maxChangesPerHorizon: number;
  maxTurnoverPctPerChange: number;
  eligibleActions: string[];
  maxLevel: string;
}

export interface ObjectiveFailureBehaviour {
  onStaleEvidence: string;
  onChangedBinding: string;
  onFeedFailure: string;
  onExternalPositions: string;
  onOutOfBounds: string;
  onMissingRule: string;
}

export interface AccountObjectiveDocument {
  purpose: string;
  scope: ObjectiveScope;
  hardConstraints: ObjectiveHardConstraints;
  evaluation: ObjectiveEvaluation;
  changeAllowance: ObjectiveChangeAllowance;
  failureBehaviour: ObjectiveFailureBehaviour;
}

/** One objective version. `persisted: false` (version 0) = the derived default before version 1 was stored. */
export interface AccountObjectiveView {
  id: number;
  tradingAccountId: number;
  version: number;
  document: AccountObjectiveDocument;
  source: PortfolioDocumentSource;
  documentHash: string;
  effectiveFromUtc: string;
  supersededAtUtc: string | null;
  changedBy: string;
  changeReason: string | null;
  persisted: boolean;
}

/** `PUT accounts/{id}/objective` body (`UpdateAccountObjectiveCommand`). */
export interface UpdateAccountObjectiveRequest {
  document: AccountObjectiveDocument;
  reason: string | null;
  /** The version the caller read (0 = none stored yet); a mismatch is refused `-409`. */
  expectedVersion: number;
}

export interface TrailingLossRule {
  pct: number;
  basis: string;
  mode: string;
}

export interface DailyResetRule {
  localTime: string;
  zoneId: string;
}

export interface TradingWindowRule {
  day: DayOfWeekName | null;
  fromLocal: string;
  toLocal: string;
}

/** A null rule is "not declared", never "no limit". */
export interface AccountRulesDocument {
  trailingLoss: TrailingLossRule | null;
  dailyReset: DailyResetRule;
  maxDailyLossPct: number | null;
  maxDailyLossAmount: number | null;
  dailyLossReference: string | null;
  maxTotalLossPct: number | null;
  tradingWindows: TradingWindowRule[];
  weekendHoldingAllowed: boolean | null;
  undeclaredRules: string[];
  notes: string[];
}

export interface AccountRuleSetView {
  id: number;
  tradingAccountId: number;
  version: number;
  rules: AccountRulesDocument;
  clockZoneId: string;
  source: PortfolioDocumentSource;
  sourceRef: string | null;
  documentHash: string;
  effectiveFromUtc: string;
  supersededAtUtc: string | null;
  persisted: boolean;
}

/** `GET accounts/{id}/rules`. */
export interface AccountRulesDto {
  current: AccountRuleSetView;
  history: AccountRuleSetView[];
}

// ── §5.3 · opportunity stream ──

export interface OpportunityRecordView {
  id: number;
  opportunityId: string;
  tradingAccountId: number | null;
  strategyId: number | null;
  tradeSignalId: number | null;
  orderId: number | null;
  stage: OpportunityStage;
  mode: OpportunityMode;
  origin: OpportunityOrigin;
  site: OpportunitySite;
  decisionAtUtc: string;
  reasonKey: string | null;
  reason: string | null;
  symbol: string | null;
  direction: string | null;
  intendedLots: number | null;
  permittedLots: number | null;
  realisedLots: number | null;
}

export interface OpportunityCoverageGap {
  fromUtc: string;
  toUtc: string;
  kind: PeriodAvailability;
  reason: string;
}

export interface OpportunityCoverage {
  tradingAccountId: number;
  fromUtc: string;
  toUtc: string;
  captureFirstSeenUtc: string | null;
  complete: boolean;
  gaps: OpportunityCoverageGap[];
  pendingOutboxRows: number;
}

/** `GET accounts/{id}/opportunities?from&to&stage&limit` (limit 1–5000, default 1000; window default 7 days). */
export interface AccountOpportunitiesDto {
  coverage: OpportunityCoverage;
  records: OpportunityRecordView[];
  truncated: boolean;
}

// ── §5.4 · per-account costs ──

export interface MemberCostModelView {
  strategyId: number | null;
  symbol: string;
  costModelKey: string;
  description: string;
  swapSource: string;
  tcaPriced: boolean | null;
  commission: string | null;
  evidenceKey: string | null;
  matchesEvidenceKey: boolean;
}

export interface AccountCostModelView {
  tradingAccountId: number;
  accountSwapPolicy: string;
  stampVersion: number;
  members: MemberCostModelView[];
  digest: string;
  resolvedAtUtc: string;
}

// ── FR-P02 · timeline ──

export interface MemberVersionView {
  id: number;
  strategyId: number;
  bindingId: number | null;
  revision: string;
  lotMultiplier: number;
  bindingEnabled: boolean;
  strategyStatus: string;
  modelId: number | null;
  symbol: string;
  timeframe: string;
  validFromUtc: string;
  validToUtc: string | null;
}

export interface OpportunityCounts {
  eligible: number;
  rejected: number;
  blocked: number;
  submitted: number;
  filled: number;
}

export interface AllocationTotals {
  intendedLots: number;
  permittedLots: number;
  realisedLots: number;
}

export interface CurrencyExposureView {
  currency: string;
  net: number;
}

export interface TimelineAvailability {
  balances: PeriodAvailability;
  riskSnapshots: PeriodAvailability;
  opportunities: PeriodAvailability;
  /** Keyed by member-version id (a JSON object: the keys arrive as strings). */
  members: Record<string, PeriodAvailability>;
}

export interface TimelineDayView {
  day: string;
  fromUtc: string;
  toUtc: string;
  isClosed: boolean;
  balance: number | null;
  equity: number | null;
  marginUsed: number | null;
  netResult: number;
  commission: number;
  swap: number;
  cashFlow: number;
  openPositions: number;
  positionsOpened: number;
  positionsClosed: number;
  opportunities: OpportunityCounts;
  allocation: AllocationTotals;
  exposure: CurrencyExposureView[];
  /** Rejected / blocked counts by reason key. */
  refusals: Record<string, number>;
  memberVersionIds: number[];
  availability: TimelineAvailability;
  objectiveVersion: number;
  ruleSetVersion: number;
}

/** `GET accounts/{id}/timeline?from&to` (≤ 400 days; default the last 30). */
export interface AccountTimelineView {
  tradingAccountId: number;
  currency: string;
  clock: StatisticClock;
  clockDescription: string;
  fromUtc: string;
  toUtc: string;
  objectiveVersion: number;
  costModel: AccountCostModelView | null;
  members: MemberVersionView[];
  days: TimelineDayView[];
  notes: string[];
}

// ── FR-P04 · reconciliation ──

export interface ReconciliationMonth {
  monthStartUtc: string;
  openingBalance: number | null;
  closingBalance: number | null;
  actualChange: number | null;
  expectedChange: number;
  tradingNetResult: number;
  cashFlows: number;
  difference: number | null;
  tolerance: number;
  withinTolerance: boolean;
  note: string | null;
}

export interface UnexplainedDifference {
  fromUtc: string;
  toUtc: string;
  amount: number | null;
  kind: string;
  detail: string;
}

export interface ReconciledTrade {
  positionId: number;
  orderId: number | null;
  tradeSignalId: number | null;
  strategyId: number | null;
  symbol: string;
  closedAtUtc: string;
  netResult: number;
  matched: boolean;
  label: string | null;
}

export interface AccountReconciliationReport {
  tradingAccountId: number;
  fromUtc: string;
  toUtc: string;
  currency: string;
  status: AccountReconciliationStatus;
  objectiveVersion: number;
  tolerancePct: number;
  months: ReconciliationMonth[];
  differences: UnexplainedDifference[];
  trades: ReconciledTrade[];
  missingOpportunityPeriods: OpportunityCoverageGap[];
  ledgerSelfCheck: boolean;
  inputDigest: string;
  computedAtUtc: string;
}

/** `GET accounts/{id}/reconciliation?fresh&from&to` — the worker's stored one, or one computed now (read-only). */
export interface AccountReconciliationDto {
  stored: boolean;
  id: number | null;
  report: AccountReconciliationReport;
}

// ── FR-P03 · statistics ──

export interface AvailabilityCountsView {
  observed: number;
  genuineZero: number;
  feedUnavailable: number;
  strategyDisabled: number;
  notYetExisting: number;
  beforeCapture: number;
  total?: number;
  missing?: number;
}

/** `GET statistics/{id}`. `availability` is the stored JSON (`{ availability: {…counts}, refusal }`). */
export interface PortfolioStatisticDto {
  id: number;
  tradingAccountId: number | null;
  comparisonId: number | null;
  name: string;
  value: number | null;
  population: string;
  denominator: string;
  denominatorCount: number;
  units: string;
  currency: string | null;
  clock: StatisticClock;
  clockDescription: string;
  missingTreatment: MissingDataTreatment;
  windowFromUtc: string | null;
  windowToUtc: string | null;
  availability: unknown;
  objectiveVersion: number;
  computationId: number | null;
  computedAtUtc: string;
}

// ── Admin ──

/** `GET admin/status` (portfolio.admin). Process switches are the API process's. */
export interface PortfolioIntelligenceStatusDto {
  enabled: boolean;
  captureEnabled: boolean;
  captureBreakerOpen: boolean;
  captureBudgetMs: number;
  captureFirstSeenUtc: string | null;
  outboxPending: number;
  outboxParked: number;
  oldestPendingStagedUtc: string | null;
  records: number;
  accountsWithTimeline: number;
  lastTimelineBuildUtc: string | null;
  // ── Admin pause (engine feat/ri 18c6f1aa8, `PortfolioIntelligencePause.cs`). Every field is optional: an engine
  //    without the switch omits them and the console says "not available yet" (`pauseSwitch` in model/pi-logic.ts).
  //    `paused` / `paused*` are THIS ORGANISATION'S OWN switch only; work is stopped when `paused` OR `globalPaused`;
  //    `pause` carries the EFFECTIVE state and its scope. ──
  /** This organisation's own switch (NOT the effective state — see `pause`). */
  paused?: boolean;
  pausedReason?: string | null;
  pausedAtUtc?: string | null;
  pausedBy?: string | null;
  /** The platform-wide switch (set from House only; it stops every organisation's work). */
  globalPaused?: boolean;
  /** Reported only while the platform-wide pause is on. */
  globalPausedReason?: string | null;
  /** The effective state (`PortfolioIntelligencePauseState`). */
  pause?: PortfolioIntelligencePauseState | null;
}

/** `PortfolioIntelligencePauseState` (record): `paused` = effective; `scope` = `global` (wins) | `tenant` | null. */
export interface PortfolioIntelligencePauseState {
  paused: boolean;
  scope: 'tenant' | 'global' | null;
  tenantPaused: boolean;
  tenantReason: string | null;
  tenantPausedBy: string | null;
  tenantPausedAtUtc: string | null;
  globalPaused: boolean;
  globalReason: string | null;
  globalChangedBy: string | null;
  globalChangedAtUtc: string | null;
}

/**
 * `POST admin/pause` / `POST admin/resume` body (portfolio.admin; `SetPortfolioIntelligencePauseCommand`); answers the
 * status DTO. `-403` for `global` outside House; `-409` when the switch changed at the same time (re-read and retry).
 */
export type PiPauseScope = 'tenant' | 'global';
export interface PiPauseRequest {
  scope: PiPauseScope;
  reason: string;
}

// ── Realtime (`portfolioIntelligenceActivity`) ──

/** PI-1 history push and PI-2 comparison push share the SignalR method; both are tickles (ids + engine summary). */
export interface PortfolioActivityEvent {
  id?: string;
  tenantId?: number;
  dedupeKey?: string;
  eventId?: number;
  kind: string;
  subjectType?: string;
  subjectId?: number | null;
  tradingAccountId?: number | null;
  /** PI-2 comparisons only. */
  status?: string;
  summary?: string;
  atUtc?: string;
}
