/**
 * Wire shapes of the market-data integrity console (engine `AdminMarketDataIntegrityController`, base
 * `admin/md`; contract: engine `docs/runbooks/live-price-fallback-and-stream-reconciliation.md`, "Console contract").
 * Property names are the C# records' in camelCase. Times are UTC ISO strings (read them with `parseUtc`, which also
 * accepts a value without a zone designator as UTC).
 *
 * Reads: `platform.marketdata.integrity.read`. Changes: `platform.marketdata.integrity.manage`, each with a `reason`
 * (5-500 characters) the engine audits.
 */

// ── Settings (GET / PUT live-price-fallback/settings) ──────────────────────────────────────────

/** `bool` | `int` | `decimal` | `sourceList` (comma-separated source ids) | `windows` (e.g. `5m,1h,1d`). */
export type IntegritySettingType = 'bool' | 'int' | 'decimal' | 'sourceList' | 'windows';

/** One setting as the engine describes it (`IntegritySettingDto`). */
export interface IntegritySetting {
  key: string;
  /** `fallback` | `reconciliation`. */
  group: string;
  type: IntegritySettingType | string;
  /** The stored row's raw value; null = no row (the default is in force). */
  value: string | null;
  /** What the engine runs with (unparseable / out-of-range stored values fall back to the default / are clamped). */
  effective: string;
  /** `platform` (a stored row) | `default`. */
  layer: string;
  default: string;
  min: number | null;
  max: number | null;
  description: string;
  /**
   * A guard key (engine fix round, 2026-12-15): loosening it — in the `tightness` direction — needs `risk.loosen`
   * (step-up / second person where configured) and waits out the cooling-off (`QueuedForCoolingOff`) unless the save is
   * sent with `immediate: true` (break-glass). Absent on older engines.
   */
  riskSensitive?: boolean;
  /** `None` | `LowerIsTighter` | `HigherIsTighter` | `TrueIsTighter` | `FalseIsTighter` | … (engine `ConfigTightness`). */
  tightness?: string;
}

/** A symbol's per-symbol overrides; null = inherits the global setting. */
export interface FallbackSymbolOverride {
  symbol: string;
  enabled: boolean | null;
  maxDivergencePips: number | null;
}

export interface MarketDataIntegritySettings {
  settings: IntegritySetting[];
  symbolOverrides: FallbackSymbolOverride[];
  /** The cross-field rules in plain words (shown beside the editor). */
  rules: string[];
}

export interface IntegritySettingChange {
  key: string;
  value: string;
}

/** Sets a symbol's overrides (an omitted field is left as is) or clears both (`clear`). */
export interface FallbackSymbolOverrideChange {
  symbol: string;
  enabled?: boolean;
  maxDivergencePips?: number;
  clear?: boolean;
}

export interface UpdateIntegritySettingsBody {
  reason: string;
  /** Break-glass: apply a loosening of a guard key now instead of after the cooling-off (still needs risk.loosen). */
  immediate?: boolean;
  changes: IntegritySettingChange[];
  symbolOverrides: FallbackSymbolOverrideChange[];
}

/**
 * What one key became. `outcome`: `Applied` | `Unchanged` | `QueuedForCoolingOff` (a risk-loosening change held for
 * the cooling-off — `applied` is TRUE for it too: the write was accepted, not yet in effect); null when refused.
 */
export interface IntegritySettingOutcome {
  key: string;
  value: string;
  applied: boolean;
  outcome: string | null;
  message: string;
}

// ── Live state, overrides, episodes ──────────────────────────────────────────────────────────

/** An operator pause or pin (`FallbackOverrideDto`). `kind`: `Pause` | `Pin`; `symbol` null = every symbol. */
export interface FallbackOverride {
  id: number;
  kind: string;
  symbol: string | null;
  sourceId: string | null;
  reason: string;
  createdBy: string;
  createdAtUtc: string;
  expiresAtUtc: string;
  clearedAtUtc: string | null;
  clearedBy: string | null;
  clearReason: string | null;
  /** Neither cleared nor expired. */
  active: boolean;
}

/**
 * Why a candidate secondary is not eligible: `excluded` | `pinned` | `disabled` | `writer` | `mapping` | `stale` |
 * `no-reference` | `divergence`.
 */
export type FallbackReasonCode =
  | 'excluded'
  | 'pinned'
  | 'disabled'
  | 'writer'
  | 'mapping'
  | 'stale'
  | 'no-reference'
  | 'divergence';

export interface FallbackCandidate {
  sourceId: string;
  instanceId: string | null;
  tradingAccountId: number | null;
  accountType: string | null;
  realAccount: boolean;
  receiptAgeSeconds: number | null;
  tickAgeSeconds: number | null;
  bid: number | null;
  ask: number | null;
  divergencePips: number | null;
  maxDivergencePips: number | null;
  boundPips: number | null;
  alignedPairs: number;
  eligible: boolean;
  /** Why it is not eligible (null when eligible). */
  reason: string | null;
  reasonCode: FallbackReasonCode | string | null;
  /** 1 = the one that would be (or is) chosen; 0 = not eligible. */
  rank: number;
}

/** One symbol's live-price state on the money-path leader. */
export interface FallbackSymbolState {
  symbol: string;
  designatedInstanceId: string | null;
  primarySourceId: string | null;
  primaryInstanceId: string | null;
  /** `primary` | `fallback` (the episode state; `isFallback` says whether a fallback quote is served now). */
  mode: string;
  isFallback: boolean;
  servingSourceId: string | null;
  servingInstanceId: string | null;
  fallbackSinceUtc: string | null;
  /** Why in fallback, or why not. */
  reason: string | null;
  primaryAgeSeconds: number | null;
  primaryLiveStreakSeconds: number | null;
  secondaryAgeSeconds: number | null;
  divergencePips: number | null;
  boundPips: number | null;
  /** The per-symbol fixed bound (replaces the computed one) when set. */
  maxDivergencePips: number | null;
  enabled: boolean;
  paused: boolean;
  pinnedSourceId: string | null;
  lastRefusal: string | null;
  lastRefusalUtc: string | null;
  candidates: FallbackCandidate[];
}

/** `GET live-price-fallback/state`. Only the money-path leader has live state (`isLeader`). */
export interface LivePriceFallbackState {
  generatedAtUtc: string;
  isLeader: boolean;
  /** The machine that answered. */
  servedBy: string;
  enabled: boolean;
  symbolsOnFallback: number;
  globalPause: FallbackOverride | null;
  activeOverrides: FallbackOverride[];
  symbols: FallbackSymbolState[];
}

export interface FallbackEpisode {
  id: number;
  symbol: string;
  designatedInstanceId: string | null;
  primarySourceId: string | null;
  sourceId: string | null;
  instanceId: string | null;
  sourcesUsed: string | null;
  startedAtUtc: string;
  endedAtUtc: string | null;
  durationSeconds: number | null;
  open: boolean;
  entryReason: string;
  exitReason: string | null;
  maxDivergencePips: number;
  lastDivergencePips: number | null;
  divergenceBoundPips: number;
  sourceSwitches: number;
  refusals: number;
  quoteUpdates: number;
  lastActiveUtc: string;
  holder: string | null;
  historyCheckedAtUtc: string | null;
  historyViolations: number | null;
}

export interface FallbackEpisodeFilter {
  symbol?: string;
  fromUtc?: string;
  toUtc?: string;
  openOnly?: boolean;
}

export interface PauseFallbackBody {
  /** Omitted = every symbol. */
  symbol?: string;
  minutes: number;
  reason: string;
}

export interface PinFallbackBody {
  symbol: string;
  sourceId: string;
  minutes: number;
  reason: string;
}

// ── Reconciliation ───────────────────────────────────────────────────────────────────────────

/** `Queued` | `Running` | `Completed` | `Failed`. */
export type ReconciliationRunStatus = 'Queued' | 'Running' | 'Completed' | 'Failed';

/** A run; also the "run now" job (`id` = job id). */
export interface ReconciliationRun {
  id: number;
  status: ReconciliationRunStatus | string;
  manual: boolean;
  requestedBy: string | null;
  reason: string | null;
  symbol: string | null;
  windowFromUtc: string;
  windowToUtc: string;
  queuedAtUtc: string;
  startedAtUtc: string | null;
  completedAtUtc: string | null;
  error: string | null;
  symbolsChecked: number;
  checksRun: number;
  checksFailed: number;
  violationsOpened: number;
  summaryJson: string | null;
}

/** `Info` | `Warning` | `High` | `Critical`. */
export type IntegritySeverity = 'Info' | 'Warning' | 'High' | 'Critical';

export interface ReconciliationResult {
  id: number;
  runId: number;
  symbol: string;
  check: string;
  sourceId: string | null;
  window: string;
  passed: boolean;
  severity: IntegritySeverity | string;
  rowsChecked: number;
  value: number | null;
  threshold: number | null;
  figuresJson: string | null;
  detail: string | null;
  createdAtUtc: string;
}

export interface ReconciliationSymbol {
  symbol: string;
  passed: boolean;
  checks: number;
  failed: number;
  worstSeverity: IntegritySeverity | string | null;
  results: ReconciliationResult[];
}

export interface ReconciliationOverview {
  latestRun: ReconciliationRun | null;
  symbols: ReconciliationSymbol[];
  /** Severity name → count of unresolved (open + acknowledged) violations. */
  openViolationsBySeverity: Record<string, number>;
  openViolations: number;
  activeJobs: ReconciliationRun[];
  enabled: boolean;
  intervalMinutes: number;
}

export interface ReconciliationRunDetail {
  run: ReconciliationRun;
  symbols: ReconciliationSymbol[];
}

export interface ReconciliationJob {
  jobId: number;
  status: string;
  /** The same scope was already queued or running: this is that job. */
  alreadyQueued: boolean;
}

export interface RunReconciliationBody {
  symbol?: string;
  fromUtc?: string;
  toUtc?: string;
  reason: string;
}

export interface ReconciliationRunFilter {
  status?: string;
  manual?: boolean;
  symbol?: string;
  fromUtc?: string;
  toUtc?: string;
}

/** `Open` | `Acknowledged` | `Resolved`. */
export type IntegrityViolationStatus = 'Open' | 'Acknowledged' | 'Resolved';

export interface IntegrityViolation {
  id: number;
  /** `mixing` | `divergence` | `consistency` | `fallback-history`. */
  kind: string;
  check: string;
  severity: IntegritySeverity | string;
  status: IntegrityViolationStatus | string;
  symbol: string;
  table: string | null;
  offendingSource: string | null;
  firstSeenUtc: string;
  lastSeenUtc: string;
  occurrences: number;
  rowCount: number;
  sampleJson: string | null;
  detail: string;
  firstRunId: number;
  lastRunId: number;
  acknowledgedBy: string | null;
  acknowledgedAtUtc: string | null;
  acknowledgeReason: string | null;
  resolvedBy: string | null;
  resolvedAtUtc: string | null;
  resolveReason: string | null;
}

/** `status`: `Open` | `Acknowledged` | `Resolved` | `Unresolved` (open + acknowledged). */
export interface IntegrityViolationFilter {
  status?: string;
  severity?: string;
  symbol?: string;
  kind?: string;
}

/** A paged list request (criteria NESTED in `filter`, as every engine paged endpoint wants). */
export interface PagedRequest<F> {
  currentPage: number;
  itemCountPerPage: number;
  filter: F;
}

export interface PagedRows<T> {
  pager: { totalItemCount: number; currentPage: number; itemCountPerPage: number };
  data: T[];
}

// ── Realtime (hub /api/hubs/trading, platform audience) ──────────────────────────────────────

/** `liveFallbackChanged`. `kind`: entered | left | sourceChanged | refused | overrideChanged | settingsChanged. */
export interface LiveFallbackChangedEvent {
  kind: string;
  /** Null for a global change (a global pause, settings). */
  symbol: string | null;
  sourceId: string | null;
  previousSourceId: string | null;
  designatedInstanceId: string | null;
  primarySourceId: string | null;
  isFallback: boolean;
  fallbackSinceUtc: string | null;
  reason: string;
  divergencePips: number | null;
  boundPips: number | null;
  atUtc: string;
}

/** `marketDataIntegrityViolation`: opened, seen again, acknowledged or resolved. */
export interface IntegrityViolationEvent {
  violationId: number;
  kind: string;
  check: string;
  severity: string;
  status: string;
  symbol: string;
  table: string | null;
  offendingSource: string | null;
  rowCount: number;
  detail: string;
  runId: number | null;
  atUtc: string;
}

/** `marketDataReconciliationCompleted`: a run (scheduled or "run now") finished. */
export interface ReconciliationCompletedEvent {
  runId: number;
  status: string;
  manual: boolean;
  symbol: string | null;
  symbolsChecked: number;
  checksRun: number;
  checksFailed: number;
  violationsOpened: number;
  error: string | null;
  atUtc: string;
}
