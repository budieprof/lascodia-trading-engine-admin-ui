import type { AlertChannel, StrategyDto } from '@core/api/api.types';
import type {
  ScriptStrategyProperties,
  ScriptStrategyPropertyOverrides,
} from '@core/api/scripting.types';

import type { TradeOrigin } from '../report/trade-origin';

/**
 * Wire types for the ADR-0027 scripting endpoints the report / screener / alerts / live /
 * execution pages use. Source of truth: `docs/api/scripting-api.md` in the engine repo (§ numbers
 * below refer to it) and the engine's account-binding / execution-policy endpoints.
 *
 * The §2 compile types are the pages' read of `ScriptingService.compile()`'s result
 * (`@core/api/scripting.types`): structurally compatible with it, with the optional fields a newer
 * engine build may add.
 */

// ── §2 Compile ────────────────────────────────────────────────────────────────

export type ScriptDiagnosticSeverity = 'error' | 'warning' | 'info';

export interface ScriptDiagnostic {
  code: string;
  severity: ScriptDiagnosticSeverity;
  message: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
}

export type ScriptKind = 'indicator' | 'strategy' | 'library';

export interface ScriptDeclaration {
  kind: ScriptKind | string;
  title: string;
  shortTitle?: string | null;
  overlay?: boolean;
  /** `strategy()` properties, camelCase — present for strategies only. */
  strategy?: ScriptStrategyProperties | null;
}

/** §9 InputDto. `kind` is camelCase on the wire; older builds may send PascalCase. */
export interface ScriptInputDef {
  id: string;
  kind: string;
  title: string;
  defaultValue: unknown;
  defaultText?: string | null;
  options?: unknown[] | null;
  optionTexts?: string[] | null;
  minValue?: number | null;
  maxValue?: number | null;
  step?: number | null;
  tooltip?: string | null;
  inline?: string | null;
  group?: string | null;
  confirm?: boolean;
  display?: string | null;
  activeWhenInputId?: string | null;
  enumName?: string | null;
  line?: number;
  column?: number;
}

export interface ScriptCompileResult {
  success: boolean;
  diagnostics: ScriptDiagnostic[];
  declaration: ScriptDeclaration | null;
  inputs: ScriptInputDef[];
  plotSlots?: number;
  requestCount?: number;
  /**
   * Not in the §2 contract yet: read when an engine build sends them, otherwise the alerts tab
   * falls back to reading `alertcondition(...)` / `plot(...)` titles out of the source.
   */
  alertConditions?: { title: string; message?: string | null }[] | null;
  plots?: { title: string }[] | null;
}

// ── §6 Screener ───────────────────────────────────────────────────────────────

export interface ScreenerRequest {
  source?: string;
  /** A saved chart script, run by id (the engine reads its source). */
  chartScriptId?: number;
  libraryId?: number;
  symbols: string[];
  timeframe: string;
  lastBars: number;
  inputs?: Record<string, unknown>;
}

export interface ScreenerAlert {
  title: string;
  message: string;
  barIndex: number;
}

export interface ScreenerRow {
  symbol: string;
  lastBarTimeMs: number | null;
  values: Record<string, number | null>;
  alerts: ScreenerAlert[];
  error?: string | null;
}

// ── §7 Libraries ──────────────────────────────────────────────────────────────

export interface ScriptLibrarySummary {
  id: number;
  publisher: string;
  name: string;
  version: number;
  visibility: 'Private' | 'Shared' | string;
  description?: string | null;
  updatedAt?: string | null;
}

// ── §8 Script strategies ──────────────────────────────────────────────────────

/** `Dsl` marks a legacy row on the retired JSON rules DSL — it never runs. */
export type AuthoringMode = 'Dsl' | 'Script';

export type ExecutionPolicy = 'Standard' | 'Direct';

/** Fields `GET strategy/{id}` adds for ADR-0027 (all optional: older engines omit them). */
export interface ScriptStrategyFields {
  authoringMode?: AuthoringMode | string | null;
  scriptSource?: string | null;
  /** `{ inputId: value }` — some builds send the stored JSON text instead. */
  scriptInputs?: Record<string, unknown> | string | null;
  scriptLanguageVersion?: number | null;
  /** String on the wire; tolerate the enum's number (0 = Standard, 1 = Direct). */
  executionPolicy?: ExecutionPolicy | number | string | null;
  accountBindingCount?: number | null;
  accountBindings?: StrategyAccountBinding[] | null;
}

export type ScriptStrategyDto = StrategyDto & ScriptStrategyFields;

/**
 * `GET strategy/{id}/script/live/outputs[?member=SYMBOL]` (§8a, SS-I7): the plots, markers, drawings and tables the
 * running live session computed on its chart — not a re-run. `source`: `session` (the running session), `snapshot`
 * (its last bar-close snapshot) or `none` (`note` says why). `bars` are run-shaped bars (`t` in Unix ms); `outputs` is
 * shaped like a run's `outputs`, null when no bar is covered.
 *
 * CONTRACT K2 (strategy program batch 7): `portfolioMembers` is non-null for a portfolio strategy — its member symbols;
 * ask with `member` for one member's outputs. Without `member` the engine may answer the member list with no outputs.
 * Older engines send no `portfolioMembers` and ignore `member`.
 */
export interface ScriptLiveOutputs {
  source: 'session' | 'snapshot' | 'none' | string;
  note?: string | null;
  symbol: string;
  timeframe: string;
  barIndex: number;
  fromBar: number;
  firstAvailableBar: number;
  lastBarForming: boolean;
  snapshotAtUtc?: string | null;
  bars: unknown[];
  outputs?: unknown;
  retryAfterMs?: number | null;
  portfolioMembers?: string[] | null;
}

/**
 * `GET strategy/{id}/script/live`. Sub-objects are emulator state and loosely typed on purpose.
 * The emulator's quantities (`position.size`, `openTrades[].qty`, `pendingOrders[].qty`) are Pine
 * units of the underlying; `position.lots` and `openTrades[].lots` are the broker lots they come
 * to (engine DEC-18); `orphanedPositions` are broker positions, in lots.
 *
 * Each open and closed trade carries its `origin` (`warmup` | `paper` | `live`): the session's
 * warm-up replays history before it goes live, and those trades sit in the same lists — and the
 * same report — as the real ones. An engine build that predates the tag sends no `origin` and no
 * `closedTrades`; the console then shows the origin as unknown.
 */
export interface ScriptLiveStatus {
  status: string;
  /** Why the session is in its status (bound accounts, not bound, errors…); '' when not said. */
  reason: string;
  /** `live` | `paper` | `exitsOnly` | `alertsOnly` | `none` — what the session does (PE-08). */
  mode: ScriptLiveMode;
  lastBarTimeMs: number | null;
  /** Unix ms the live worker last advanced the session; null before the first. */
  lastHeartbeatMs: number | null;
  startedAtMs: number | null;
  /** Unix ms the emulator state shown was captured. */
  stateAtMs: number | null;
  /**
   * What the running session was compiled with that deserves a look: compiler warnings for the
   * strategy's chart and saved inputs that were NOT applied (PS9301 — the default runs — and PS9302
   * unknown ids). Empty on an older engine.
   */
  warnings: ScriptLiveWarning[];
  position: Record<string, unknown> | null;
  openTrades: Record<string, unknown>[];
  /** The emulator's closed trades, oldest first (the newest 500); empty on an older engine. */
  closedTrades: ScriptLiveClosedTrade[];
  pendingOrders: Record<string, unknown>[];
  equity: number | Record<string, unknown> | null;
  /** The live emulator's StrategyReport. */
  report: unknown;
  divergences: ScriptDivergence[];
  /** Account positions a previous script version opened, left to the operator (engine D90). */
  orphanedPositions: ScriptOrphanedPosition[];
  entryDecisions?: {
    sequence: number | null;
    recordedUtc: string;
    outcome: string;
    signalId: number | null;
    units: number | null;
    lots: number | null;
    price: number | null;
    stop: number | null;
    target: number | null;
    kind: string;
  }[];
  accountDecisions?: {
    accountId: number | null;
    attemptedUtc: string | null;
    paper: boolean | null;
    execution: string;
    quantityUnit: string;
    ordered: number | null;
    filled: number | null;
    fillPrice: number | null;
    reportedUtc: string | null;
    signalId: number | null;
    orderId: number | null;
    risk: string;
    order: string;
    policy: string;
    brokerConfirmed: boolean;
  }[];
  corrections?: {
    openMs: number | null;
    outcome: string;
    before: number | null;
    after: number | null;
  }[];
  omittedEntryDecisions?: number;
  omittedCorrections?: number;
  /**
   * b11-portfolio-hardening: a `//@lascodia-portfolio` strategy's live record — member bars the live session did not run as the
   * portfolio backtest did, over the last `windowDays`. Absent for every other strategy and on older engines.
   */
  portfolio?: ScriptLivePortfolioRecord | null;
}

/** `GET strategy/{id}/script/live` → `portfolio` (b11-portfolio-hardening). */
export interface ScriptLivePortfolioRecord {
  windowDays: number;
  /** Rounds a shared-account session ran without a late member (`PortfolioHoldTimeout` divergences). */
  holdTimeouts: number;
  /** Late candles that revised a bar a member had run from ticks or skipped (`BarRevised`). */
  barRevised: number;
  /** Member bars walked from their candle after another member's later events (`PortfolioBarOutOfOrder`). */
  outOfOrderBars: number;
}

/** One line of a portfolio strategy's readiness checklist (`GET strategy/{id}/script/portfolio/readiness`). */
export interface PortfolioReadinessItem {
  key: string;
  title: string;
  /** `pass` | `fail` | `pending` | `manual` (an operator drill) | `info`. */
  status: 'pass' | 'fail' | 'pending' | 'manual' | 'info' | string;
  detail: string;
}

export interface PortfolioMemberFeed {
  symbol: string;
  serving: boolean;
  instances: number;
  newestHeartbeatUtc: string | null;
  detail: string;
}

export interface PortfolioMemberCapacity {
  symbol: string;
  capacityCeilingLots: number | null;
  estimatedAtUtc: string | null;
}

export interface PortfolioGridState {
  closeAligned: boolean;
  straddles: number;
  example: string | null;
  /** A `PS9401` message when a shared account cannot run these grids live as backtested. */
  refusal: string | null;
  detail: string;
}

/**
 * b11-portfolio-hardening — `GET strategy/{id}/script/portfolio/readiness`: a portfolio strategy's readiness to leave Paper / be
 * activated. `-11` for an ordinary strategy.
 */
export interface PortfolioReadiness {
  strategyId: number;
  lifecycleStage: string;
  members: string[];
  /** `ScriptLive:Portfolio:MemberAccount`: `Split` | `Shared`. */
  accountModel: string;
  /** `ScriptLive:Portfolio:Mode`: `Off` | `Paper` | `Live`. */
  mode: string;
  feeds: PortfolioMemberFeed[];
  grid: PortfolioGridState | null;
  evidencePortfolioBacktestRunId: number | null;
  evidenceDetail: string | null;
  capacity: PortfolioMemberCapacity[];
  /** The strategy's capacity — the smallest member's. */
  estimatedCapacityLots: number | null;
  paperFills: number;
  paperClosedTrades: number;
  paperFirstFillUtc: string | null;
  holdTimeouts: number;
  barRevised: number;
  outOfOrderBars: number;
  checklist: PortfolioReadinessItem[];
  ready: boolean;
}

/** What a live session does (`GET strategy/{id}/script/live` → `mode`). */
export type ScriptLiveMode = 'live' | 'paper' | 'exitsOnly' | 'alertsOnly' | 'none' | string;

/** One compile finding of the running session (`warnings[]`). */
export interface ScriptLiveWarning {
  code: string;
  /** `warning` | `info`. */
  severity: string;
  message: string;
  /** 1-based; 0 when not about a source position. */
  line: number;
  column: number;
  /** The library the position is in (`publisher/name/version`); absent for the script's own code. */
  unit?: string | null;
  /** The compiler's suggestion; absent when there is none. */
  hint?: string | null;
}

/**
 * One of the live emulator's closed trades (`closedTrades[]`). `qty` is Pine units, `lots` the
 * broker lots it comes to; SL/TP are the protective levels the trade carried; times are unix ms.
 */
export interface ScriptLiveClosedTrade {
  tradeKey: number | null;
  entryId: string;
  /** `long` | `short`. */
  direction: string;
  qty: number | null;
  lots: number | null;
  entryPrice: number | null;
  entryTimeMs: number | null;
  exitPrice: number | null;
  exitTimeMs: number | null;
  /** `TakeProfit` | `StopLoss` | `Trailing` | '' — the strategy.exit leg that filled. */
  exitLeg: string;
  exitComment: string;
  profit: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  /** Null when the engine did not say. */
  origin: TradeOrigin | null;
}

/**
 * A broker position opened under a previous version of the script: the running script never
 * closes or manages it — the operator decides (engine D90).
 */
export interface ScriptOrphanedPosition {
  protectionStatus?: string;
  handoverStop?: number | null;
  handoverTarget?: number | null;
  positionId: number | null;
  accountId: number | string | null;
  symbol: string;
  /** `long` | `short`. */
  direction: string;
  /** Open size in broker lots. */
  lots: number | null;
  entryId: string | null;
  stopLoss: number | null;
  takeProfit: number | null;
  /** `Open` | `Closing`. */
  status: string;
  orphanedAtUtc: string;
}

export interface ScriptDivergence {
  timeUtc: string;
  accountId: number | string | null;
  kind: string;
  detail: string;
}

/**
 * §4 — `POST backtest` for a script strategy. No `initialBalance`: every run of a script opens
 * with the script's `strategy(initial_capital=…)`, else the engine default
 * `ScriptBacktest:InitialCapital` — the engine ignores a run's own balance for scripts (D122).
 */
export interface ScriptBacktestRequest {
  strategyId: number;
  /** The strategy's own symbol / timeframe (the engine refuses a mismatch without an override). */
  symbol: string;
  timeframe: string;
  fromDate: string;
  toDate: string;
  symbolOverride?: string;
  timeframeOverride?: string;
  inputs?: Record<string, unknown>;
  /** Streaming mode, up to 2M bars. */
  deep?: boolean;
  /** Overrides the script's `use_bar_magnifier`; omitted = the script's own setting. */
  barMagnifier?: boolean;
  /**
   * C3: which extreme of a bar the emulator visits first when OHLC cannot tell. Omitted = the
   * engine's evidence policy (`Backtest:Evidence:IntrabarResolution`, default Pessimistic).
   */
  intrabarResolution?: 'ScriptDefault' | 'Pessimistic' | 'Optimistic';
  /**
   * PC-I5: the Strategy Tester's Properties over the script's `strategy()` (scripting API §3d). Recorded with the run;
   * such a run is never evidence about the strategy as deployed.
   */
  strategyProperties?: ScriptStrategyPropertyOverrides;
}

// ── §10 Alerts ────────────────────────────────────────────────────────────────

/** `order-fills`, `alert()` or an alertcondition title. */
export type ScriptAlertKey = string;

export const ALERT_KEY_ALERT_CALLS = 'alert()';
export const ALERT_KEY_ORDER_FILLS = 'order-fills';

export interface ScriptAlertBinding {
  alertKey: ScriptAlertKey;
  enabled: boolean;
  channels: AlertChannel[];
  messageTemplate?: string | null;
  webhookUrl?: string | null;
}

// ── Account bindings / execution policy (A-EXEC) ──────────────────────────────

export interface StrategyAccountBinding {
  tradingAccountId: number;
  /** Display name of the bound account (empty when the account row is gone). */
  accountName: string;
  /** (0, 10] — applied to the lot resolved for this account before the Tier-2 clamps. */
  lotMultiplier: number;
  /** False pauses delivery while the strategy stays restricted to its bound set. */
  isEnabled: boolean;
}

export interface StrategyAccountBindingInput {
  tradingAccountId: number;
  lotMultiplier: number;
  isEnabled: boolean;
}

/** Upper bound the engine validates (`StrategyAccountRouting.MaxLotMultiplier`). */
export const MAX_LOT_MULTIPLIER = 10;

// ── §8f Live vs backtest parity (BT-I3 / PE-I2 / BX-1) ─────────────────────────
//
// `strategy/{id}/parity/*`. Slippage is SIGNED for the strategy (positive = worse: a buy filled
// higher, a sell lower) and in pips; R is price R against each trade's stop at entry (before
// commission and swap). Times are ISO UTC strings.

/** A sample's summary; `n` 0 = no sample (every statistic null). */
export interface ParityDistribution {
  n: number;
  mean: number | null;
  median: number | null;
  p10: number | null;
  p90: number | null;
  min: number | null;
  max: number | null;
  /** Share (0–1) of the values above zero. */
  positiveShare: number | null;
}

export interface ParityTradeCounts {
  total: number;
  closed: number;
  live: number;
  paper: number;
  exitsOnly: number;
  catchUp: number;
  signalSent: number;
  notSent: number;
  paperBlocked: number;
  failed: number;
}

export interface ParityLiveSummary {
  emulatorTrades: number;
  tradesSent: number;
  tradesFilled: number;
  tradesMissed: number;
  accountFills: number;
  closedRoundTrips: number;
  expectedR: ParityDistribution;
  realisedR: ParityDistribution;
  /** Realised − expected R per closed round trip (negative = the account did worse). */
  rGap: ParityDistribution;
  entrySlippagePips: ParityDistribution;
  entrySlippagePipsLong: ParityDistribution;
  entrySlippagePipsShort: ParityDistribution;
  exitSlippagePips: ParityDistribution;
  exitSlippagePipsLong: ParityDistribution;
  exitSlippagePipsShort: ParityDistribution;
  entryLatencyMs: ParityDistribution;
  exitLatencyMs: ParityDistribution;
}

export type ParityDriftStatus = 'ok' | 'drifting' | 'insufficient' | 'noLiveTrades' | string;

export interface ParityDrift {
  status: ParityDriftStatus;
  reasons: string[];
  minTrades: number;
  maxRGapPerTrade: number;
  maxSlippagePips: number;
  alertActive: boolean;
  alertLastTriggeredAtUtc: string | null;
}

/** `GET strategy/{id}/parity/summary?days=`. */
export interface ScriptParitySummary {
  strategyId: number;
  symbol: string;
  timeframe: string;
  fromUtc: string;
  toUtc: string;
  windowDays: number;
  pipSize: number;
  currentScriptRevision: string | null;
  sessions: number;
  trades: ParityTradeCounts;
  live: ParityLiveSummary;
  paper: { trades: number; closed: number; expectedR: ParityDistribution };
  drift: ParityDrift;
}

/** `GET strategy/{id}/parity/sessions` — one emulator lineage of the live session. */
export interface ScriptParitySession {
  id: number;
  scriptRevision: string;
  isCurrentRevision: boolean;
  symbol: string;
  timeframe: string;
  warmupFromUtc: string | null;
  liveFromUtc: string;
  startedAtUtc: string;
  lastStartedAtUtc: string;
  restarts: number;
  stoppedAtUtc: string | null;
  endedAtUtc: string | null;
  endReason: string | null;
  trades: number;
  liveTrades: number;
  paperTrades: number;
  lastReconcileRunId: number | null;
}

/** `POST strategy/{id}/parity/reconcile` → the reconcile backtest to poll. */
export interface ScriptParityReconcileQueued {
  backtestRunId: number;
  sessionId: number;
  status: 'queued' | 'running' | string;
  alreadyQueued: boolean;
  fromUtc: string;
  toUtc: string;
  compareFromUtc: string;
  deep: boolean;
  notes: string[];
}

export type ParityReconcileStatus = 'queued' | 'running' | 'completed' | 'failed' | string;

export interface ParityReconcileSide {
  entryTimeUtc: string;
  entryPrice: number;
  exitTimeUtc: string | null;
  exitPrice: number | null;
  lots: number;
  initialStopPrice: number | null;
  r: number | null;
  /** Session side: `live` | `paper` | `exitsOnly`. */
  mode?: string | null;
  /** Session side: what the mirror did with the entry (SignalSent, NotSent, Paper, …). */
  outcome?: string | null;
  tradeKey?: number | null;
  signalId?: number | null;
  exitKind?: string | null;
}

export interface ParityReconcileAccount {
  accountId: number;
  orderId: number;
  positionId: number | null;
  orderStatus: string;
  lots: number;
  entryPrice: number | null;
  entryTimeUtc: string | null;
  exitPrice: number | null;
  exitTimeUtc: string | null;
  entrySlippagePips: number | null;
  exitSlippagePips: number | null;
  rDifference: number | null;
}

export interface ParityReconcilePair {
  /** `matched` | `missing` (the backtest took it, the session did not) | `extra` (the session only). */
  status: 'matched' | 'missing' | 'extra' | string;
  direction: string;
  entryId: string;
  backtest: ParityReconcileSide | null;
  session: ParityReconcileSide | null;
  accounts: ParityReconcileAccount[];
  entrySlippagePips: number | null;
  exitSlippagePips: number | null;
  rDifference: number | null;
  note: string | null;
}

export interface ParityReconcileSummary {
  backtestTrades: number;
  sessionTrades: number;
  matched: number;
  missing: number;
  extra: number;
  matchedWithAccounts: number;
  entrySlippagePips: ParityDistribution;
  exitSlippagePips: ParityDistribution;
  rDifference: ParityDistribution;
  accountEntrySlippagePips: ParityDistribution;
  accountExitSlippagePips: ParityDistribution;
  accountRDifference: ParityDistribution;
}

/** `GET strategy/{id}/parity/reconcile/{runId}`. */
export interface ScriptParityReconcile {
  backtestRunId: number;
  sessionId: number;
  status: ParityReconcileStatus;
  error: string | null;
  queuedAtUtc: string | null;
  completedAtUtc: string | null;
  session: {
    scriptRevision: string;
    isCurrentRevision: boolean;
    warmupFromUtc: string | null;
    liveFromUtc: string;
    endedAtUtc: string | null;
    stoppedAtUtc: string | null;
    restarts: number;
  };
  fromUtc: string;
  toUtc: string;
  compareFromUtc: string;
  compareToUtc: string;
  pipSize: number;
  matchToleranceBars: number;
  summary: ParityReconcileSummary | null;
  pairs: ParityReconcilePair[];
  notes: string[];
}

/** `GET strategy/{id}/parity/timeline` (BX-1) — the chart's trade timeline. */
export interface ScriptParityTimeline {
  strategyId: number;
  symbol: string;
  timeframe: string;
  fromUtc: string;
  toUtc: string;
  pipSize: number;
  backtestRunId: number | null;
  fills: ParityTimelineFill[];
  pairs: ParityTimelinePair[];
  truncated: boolean;
  notes: string[];
}

export interface ParityTimelineFill {
  id: string;
  /** `backtest` | `paper` | `emulator` | `broker`. */
  source: string;
  /** `entry` | `exit`. */
  kind: string;
  side: string;
  direction: string;
  timeUtc: string;
  /** Missing on older engines. A bar timestamp is a placement anchor, not a fill instant. */
  timeBasis?: 'observed' | 'bar' | 'simulation';
  barTimeUtc: string | null;
  barEndUtc?: string | null;
  price: number;
  lots: number;
  tradeRef: string;
  entryId: string;
  orderKind: string | null;
  sessionId: number | null;
  accountId: number | null;
  orderId: number | null;
  positionId: number | null;
  signalId: number | null;
  paperExecutionId: number | null;
  outcome: string | null;
}

export interface ParityTimelinePair {
  kind: string;
  fromFillId: string;
  toFillId: string;
  /** Price units, signed: positive = the second fill is worse. */
  slippage: number;
  slippagePips: number | null;
  latencyMs: number | null;
}
