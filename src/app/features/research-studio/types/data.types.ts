/**
 * Research Studio W3/W4 DTOs — data, costs, feature studio and targets (engine `ResearchStudioDataController`,
 * `ResearchStudioCostsAndData.cs`, `ResearchStudioFeatureTargetStudio.cs`, `Core/StudyCoverage.cs`,
 * `Core/StudyInputs.cs`, `Core/FeatureDiagnostics.cs`, `Core/StudyTargets.cs`). JSON is camelCase; enums arrive as
 * strings. Nothing here is fitted: every read is development data only.
 */
import type {
  DatasetSummary,
  LabelSummary,
  PairedDelta,
  ReplayResult,
  StudyDiagnostic,
} from '../research-studio.types';

// ── Data sources (GET data-sources) ──────────────────────────────────────────

export interface TimeframeCoverage {
  firstUtc: string | null;
  lastUtc: string | null;
}

export interface StudyDataSource {
  symbol: string;
  assetClass: string;
  /** `bid`, `mid`, `trade`, … — what the candles' prices are. */
  priceBasis: string;
  /** Feed id (`mt5:ea`, `store:*`, `venue:*`, …). */
  source: string;
  settlementCurrency: string;
  calendar: string;
  timeZone: string;
  pipSize: number;
  status: string | null;
  /** Stored history per timeframe. */
  coverage: Record<string, TimeframeCoverage> | null;
}

/** The page of a searched data-source list (`GET data-sources?search=&currentPage=&itemCountPerPage=`). */
export interface StudyDataSourcesPager {
  currentPage: number;
  itemCountPerPage: number;
  totalItemCount: number;
  /** The search term as the engine applied it (null without one). */
  filter?: string | null;
}

/**
 * Gaps round 2: the engine's sort keys of the data-source list (`?sortBy=`): `symbol`; `timeframes` (how many timeframes
 * have stored history); `coverage` (the stored span, first → last closed candle, on `sortTimeframe`); `lastUpdate` (the
 * last closed candle on `sortTimeframe`). A symbol with no history on the timeframe sorts last either way; ties by symbol.
 */
export const DATA_SOURCE_SORT_KEYS = ['symbol', 'timeframes', 'coverage', 'lastUpdate'] as const;
export type DataSourceSortKey = (typeof DATA_SOURCE_SORT_KEYS)[number];
/** The timeframes `coverage` / `lastUpdate` can read (`?sortTimeframe=`, engine default H1; M30 is not stored). */
export const DATA_SOURCE_SORT_TIMEFRAMES = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'] as const;
export type DataSourceSortTimeframe = (typeof DATA_SOURCE_SORT_TIMEFRAMES)[number];

/** Query of the searched, paged list (engine: ≤ 200 per page, default 50; separators ignored: EUR/USD = EURUSD). */
export interface DataSourcesQuery {
  search?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
  /** Gaps round 2: the engine sorts the whole searched list; absent keeps its search ranking (exact match first). */
  sortBy?: DataSourceSortKey | null;
  /** `asc` | `desc` (engine default: asc for symbol, desc otherwise). */
  sortDirection?: 'asc' | 'desc' | null;
  /** The timeframe `coverage` / `lastUpdate` read (engine default H1); sent only with those keys. */
  sortTimeframe?: DataSourceSortTimeframe | null;
}

export interface StudyDataSources {
  instruments: StudyDataSource[];
  /**
   * The page of the searched list; null for the single-symbol detail (`?symbol=`, which keeps `coverage`) and absent on
   * an older engine that answered the whole list (≤ 1,000, unsearched).
   */
  pager?: StudyDataSourcesPager | null;
  sideInputKinds: string[];
  economicCountries: string[];
  /** Sources the engine does not have and that need an external provider (stated, never faked). */
  externalDependencies: string[];
}

// ── Coverage per feed and session (Core/StudyCoverage.cs) ───────────────────

export interface SessionCoverage {
  session: string;
  expected: number;
  present: number;
  missing: number;
  stale: number;
}

export interface MissingInterval {
  fromUtc: string;
  toExclusiveUtc: string;
  slots: number;
}

/** Bars of one feed against its trading calendar: closed, missing, stale and present-while-closed are counted apart. */
export interface FeedCoverage {
  feed: string;
  symbol: string;
  timeframe: string;
  calendar: string;
  warmupBars: number;
  present: number;
  closedSlots: number;
  missingSlots: number;
  staleBars: number;
  presentWhileClosed: number;
  recordedSpreadBars: number;
  sessions: SessionCoverage[];
  longestMissing: MissingInterval[];
  publication: string;
}

export interface DataIdentity {
  symbol: string;
  feed: string;
  source: string;
  priceBasis: string;
  assetClass: string;
  settlementCurrency: string;
  baseCurrency: string | null;
  calendar: string;
  timeZone: string;
  pipSize: number;
  contractSize: number;
  digits: number | null;
  instrumentStatus: string | null;
}

export interface SideInputJoinStats {
  id: string;
  decisions: number;
  values: number;
  noFactYet: number;
  stale: number;
  ambiguous: number;
  badQuality: number;
  facts: number;
  factsAfterCutoff: number;
  medianAgeMinutes: number | null;
  maxAgeMinutesSeen: number | null;
  medianPublicationDelayMinutes: number | null;
  delayedPublications: number;
}

export interface ContextAlignmentStats {
  id: string;
  symbol: string;
  timeframe: string;
  decisions: number;
  fresh: number;
  fallback: number;
  stale: number;
  noBarYet: number;
  maxAgeMinutes: number;
  fallbackReason: string | null;
  contextBars: number;
  barsAfterCutoff: number;
}

export interface FeatureValueReport {
  name: string;
  type: string;
  unit: string;
  present: number;
  missing: number;
  zeros: number;
  typeViolations: number;
  rangeViolations: number;
  excluded: number;
}

/** The cost model a symbol's labels were built with (W3 `StudyCostModel`). */
export interface SymbolCostRecord {
  symbol: string;
  priceBasis: string;
  spreadCharge: string;
  spreadPips: number;
  spreadSource: string;
  recordedSpreadBars: number;
  slippagePips: number;
  slippageRule: string;
  commissionPips: number;
  commissionConversion: string | null;
  financing: string;
  quoteCurrency: string;
  contractSize: number;
  fxPairs: string[];
  proxies: string[];
}

export interface InstrumentEvent {
  atUtc: string;
  kind: string;
  detail: string;
}

export interface StreamInputsReport {
  symbol: string;
  identity: DataIdentity | null;
  coverage: FeedCoverage;
  sideInputs: SideInputJoinStats[];
  context: ContextAlignmentStats[];
  contextCoverage: FeedCoverage[];
  featureValues: FeatureValueReport[];
  contextExcludedRows: number;
  providerReads: number;
  costUnavailableRows: number;
  costs: SymbolCostRecord;
  instrumentEvents: InstrumentEvent[];
  inputsDigest: string;
}

export interface TargetSeparationProof {
  targetType: string;
  targetReads: string[];
  futureOperators: string[];
  maxFutureOffset: number;
  featureInputs: string[];
  intersection: string[];
  enforcement: string;
}

/** Run summary `data` (W3): one stream report per symbol, the data key every fit key joins. */
export interface StudyDataReport {
  streams: StreamInputsReport[];
  dataKey: string;
  targetSeparation: TargetSeparationProof | null;
}

// ── A run's dataset (GET runs/{id}/dataset) ─────────────────────────────────

export interface DatasetSnapshot {
  id: number;
  symbol: string;
  timeframe: string;
  source: string;
  priceBasis: string;
  feed: string | null;
  assetClass: string | null;
  settlementCurrency: string | null;
  calendar: string | null;
  timeZone: string | null;
  calendarDigest: string | null;
  firstBarUtc: string | null;
  lastBarUtc: string | null;
  developmentCutoffUtc: string;
  warmupBars: number;
  decisionBars: number;
  gaps: number;
  weekendGaps: number;
  contentHash: string;
  sourceHash: string | null;
  inputsDigest: string | null;
  /** JSON as stored (`DataIdentity`). */
  identity: unknown;
  /**
   * The stream's bars against its calendar (`FeedCoverage`: present, missing, stale, `sessions[]`…). An older engine sent
   * the whole stored wrapper here (`{coverage: FeedCoverage, sideInputs, context, …}`) — both are read.
   */
  coverage: unknown;
  /**
   * What else the stream read, recorded with the coverage (`sideInputs`, `context`, `contextCoverage`, `featureValues`,
   * `contextExcludedRows`, `costUnavailableRows`, `providerReads`). Null/absent for older snapshots and engines.
   */
  inputsCoverage?: unknown;
  costs: unknown;
  /** Correction notices: monthly segment hashes that changed since an earlier snapshot of the same data. */
  corrections: unknown;
  instrumentEvents: unknown;
  loadedAtUtc: string;
}

export interface SideInputSnapshot {
  id: number;
  inputId: string;
  kind: string;
  feed: string;
  symbol: string;
  revision: string;
  factCount: number;
  firstAvailableUtc: string | null;
  lastAvailableUtc: string | null;
  contentHash: string;
  stats: unknown;
}

export interface RunDataset {
  runId: number;
  snapshots: DatasetSnapshot[];
  sideInputs: SideInputSnapshot[];
}

// ── Cost scenarios (POST/GET runs/{id}/cost-scenarios) ───────────────────────

export interface StudyCostScenario {
  id: string;
  spreadPips?: number | null;
  slippagePips?: number | null;
  commissionPips?: number | null;
  financingMultiplier?: number | null;
}

export interface CostScenarioTrialResult {
  trialKey: string;
  key: string;
  rows: number;
  repriced: number;
  dropped: number;
  replay: ReplayResult;
  baseNetR: number;
  scenarioNetR: number;
  /** Review fix (2026-12-16): the threshold the replay applied, trades the model took, decisions walked, take-all trades. */
  threshold?: number | null;
  trades?: number | null;
  opportunities?: number | null;
  takeAllTrades?: number | null;
}

export interface CostScenarioResult {
  scenario: StudyCostScenario;
  costs: SymbolCostRecord[];
  trials: CostScenarioTrialResult[];
  note: string;
}

export interface CostScenarioReplay {
  id: number;
  runId: number;
  scenarioId: string;
  scenario: StudyCostScenario | null;
  result: CostScenarioResult | null;
  dataHash: string;
  createdBy: string;
  createdAtUtc: string;
  /**
   * Review fix (2026-12-16): the threshold every trial applied and which document key it is (`decisionThreshold` binary,
   * `valueThreshold` regression/ranking); null when no trial was replayed. Absent on old answers.
   */
  threshold?: number | null;
  thresholdKind?: 'decisionThreshold' | 'valueThreshold' | string | null;
  /** Trades over every replayed trial, and decisions walked. */
  trades?: number | null;
  opportunities?: number | null;
  /** Set when no trial took a trade: the engine's reason. */
  noTradesReason?: string | null;
}

// ── Feature diagnostics (POST studies/{id}/feature-diagnostics) ──────────────

export interface HistogramBin {
  lower: number;
  upper: number;
  count: number;
}

export interface DistributionSummary {
  mean: number | null;
  std: number | null;
  skew: number | null;
  excessKurtosis: number | null;
  p01: number | null;
  p05: number | null;
  p25: number | null;
  median: number | null;
  p75: number | null;
  p95: number | null;
  p99: number | null;
  histogram: HistogramBin[];
}

export interface MissingRun {
  fromUtc: string;
  toUtc: string;
  bars: number;
}

export interface OutlierPoint {
  timeUtc: string;
  value: number;
  robustZ: number;
}

/** A rank correlation with its interval (`method` names the estimator and the CI). */
export interface CorrelationEstimate {
  n: number;
  rho: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  method: string;
}

export interface GroupCorrelation {
  group: string;
  fromUtc: string | null;
  toUtc: string | null;
  estimate: CorrelationEstimate;
}

export interface FeatureDiagnostic {
  name: string;
  decisionRows: number;
  present: number;
  missing: number;
  zeros: number;
  firstUtc: string | null;
  lastUtc: string | null;
  distribution: DistributionSummary;
  missingRuns: number;
  longestMissing: MissingRun[];
  outliers: number;
  largestOutliers: OutlierPoint[];
  vsNetR: CorrelationEstimate;
  vsLabel: CorrelationEstimate;
  byTime: GroupCorrelation[];
  byRegime: GroupCorrelation[];
  decayByHorizon: GroupCorrelation[];
}

export interface RedundancyPair {
  a: string;
  b: string;
  n: number;
  spearman: number | null;
  pearson: number | null;
  redundant: boolean;
}

export interface FeatureDiagnosticsReport {
  developmentCutoffUtc: string;
  firstDecisionUtc: string | null;
  lastDecisionUtc: string | null;
  decisionRows: number;
  resolvedOutcomes: number;
  horizons: number[];
  features: FeatureDiagnostic[];
  redundancy: RedundancyPair[];
  notes: string[];
}

export interface FeatureContract {
  name: string;
  index: number;
  id: string;
  type: string;
  unit: string;
  min: number | null;
  max: number | null;
  origin: string;
  sets: string[];
  dependsOn: string[];
  description: string | null;
  provenanceDigest: string | null;
}

export interface FeatureDiagnostics {
  /** W11c §5 timing against the warm inspector budget. */
  timing?: StudioTiming | null;
  /** W11c: the stored copy of this answer (read back with `GET inspections/{id}`); null when not stored. */
  inspectionId?: number | null;
  /** Echo of the request's draft version (a late answer for an older draft is dropped). */
  draftVersion?: number | null;
  valid: boolean;
  diagnostics: StudyDiagnostic[];
  dataset: DatasetSummary | null;
  report: FeatureDiagnosticsReport | null;
  inputs: StreamInputsReport | null;
  contracts: FeatureContract[];
}

export interface FeatureDiagnosticsRequest {
  studyJson: string;
  featureSource: string;
  symbol?: string | null;
  fromUtc?: string | null;
  maxBars?: number | null;
  horizons?: number[] | null;
  /** The editor's draft version, echoed back. */
  draftVersion?: number | null;
}

// ── Mined features (GET mined-features, POST mined-features/{id}/copy-as-draft) ──

export interface MinedFeature {
  id: number;
  name: string;
  symbol: string;
  timeframe: string;
  status: string;
  expressionJson: string;
  expressionHash: string;
  expressionDigest: string;
  nodeCount: number;
  depth: number;
  lookback: number;
  trainingIc: number;
  validationIc: number;
  liveIc: number | null;
  forwardReturnHorizonBars: number;
  minedAt: string;
  promotedAt: string | null;
  retiredAt: string | null;
  /** Translatable to Pine node by node (else copied as a frozen native feature). */
  translatable: boolean;
  translationNote: string | null;
  evaluatorVersion: string;
}

export interface StudyFeatureProvenance {
  source: string;
  sourceId: number;
  sourceName: string | null;
  sourceSymbol: string | null;
  sourceTimeframe: string | null;
  originalHash: string | null;
  expressionDigest: string;
  expressionJson: string;
  evaluatorVersion: string;
  /** `pine` (verified bar by bar) or `native` (frozen tree). */
  translation: string;
  statusAtCopy: string | null;
  copiedAtUtc: string;
}

export interface CopiedMinedFeature {
  studyId: number;
  draftVersion: number;
  outputName: string;
  translation: string;
  reason: string | null;
  verifiedBars: number;
  maxRelativeError: number | null;
  provenance: StudyFeatureProvenance;
  /** W11c: the saved draft after the copy, text-preserving (comments, commas, key order and layout kept). */
  draftStudyJson: string;
  draftFeatureSource: string;
  /** True for a copy into an existing draft (only members were inserted). */
  textPreserving: boolean;
  /**
   * Each insertion: step (1 = metadata, 2 = native element, 3, 4, … = one declared context series each), offset in the text
   * BEFORE that step, the inserted text.
   */
  insertions: DraftTextInsertion[];
  /**
   * Review fix: context series the copy declared because the native tree reads another symbol (on the study timeframe).
   * Absent on old answers.
   */
  contextSeriesAdded?: StudyContextSeriesRef[];
  /** Series the tree reads that the draft already declared (`SYMBOL TF`): nothing inserted for them. */
  contextSeriesAlreadyDeclared?: string[];
}

/** A context series a mined-feature copy declared. */
export interface StudyContextSeriesRef {
  id: string;
  symbol: string;
  timeframe: string;
}

export interface DraftTextInsertion {
  step: number;
  offset: number;
  text: string;
}

export interface CopyMinedFeatureRequest {
  /** Copy into this study's draft (with its current `draftVersion`); omitted = a new study is created. */
  studyId?: number | null;
  draftVersion?: number | null;
  name?: string | null;
  outputName?: string | null;
}

export interface MinedFeatureQuery {
  symbol?: string | null;
  timeframe?: string | null;
  status?: string | null;
  take?: number | null;
}

// ── Targets (GET target-catalog, POST target-preview, PUT draft/target) ──────

export type TaskType = 'binary' | 'regression' | 'ranking';

export interface TargetFamily {
  type: string;
  family: string;
  taskTypes: string[];
  description: string;
  parameters: string[];
  defaultClassMap: Record<string, string> | null;
}

export interface CatalogParameterSpec {
  name: string;
  type: string;
  default: number;
  min: number;
  max: number;
  description: string;
}

export interface CatalogLearnerSpec {
  type: string;
  description: string;
  parameters: CatalogParameterSpec[];
}

export interface CatalogValueLearner {
  type: string;
  taskTypes: string[];
  description: string;
  parameters: CatalogParameterSpec[];
}

export interface TargetCatalog {
  taskTypes: string[];
  families: TargetFamily[];
  binaryLearners: CatalogLearnerSpec[];
  valueLearners: CatalogValueLearner[];
  /** Built-in identifiers of the target expression language → meaning. */
  expressionIdentifiers: Record<string, string>;
  /** Future operators (`fwd_*`) → meaning (arity; last argument a literal 1…horizon). */
  expressionFutureOperators: Record<string, string>;
  /** Functions → arity. */
  expressionFunctions: Record<string, number>;
  sideInputKinds: string[];
  sideInputFields: Record<string, string[]>;
  /** Kind → field → what the field is, in words ("Non Farm Payrolls (monthly change, thousands)"). Absent on older engines. */
  sideInputFieldDescriptions?: Record<string, Record<string, string>>;
  /** Economic country code → name ("US" → "United States (USD)"). Absent on older engines. */
  economicCountryNames?: Record<string, string>;
  financingModes: string[];
  featureTypes: string[];
  notes: string[];
}

/** The study document's `target` object (engine `StudyTarget`). */
export interface StudyTargetDoc {
  type: string;
  returnAtr?: number | null;
  entry?: string | null;
  atrPeriod?: number | null;
  profitAtr?: number | null;
  stopAtr?: number | null;
  horizonBars?: number | null;
  simultaneous?: string | null;
  timeout?: string | null;
  taskType?: string | null;
  expression?: string | null;
  classMap?: Record<string, string> | null;
  side?: string | null;
}

export interface TargetPathPoint {
  openTimeUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  exitHigh: number;
  exitLow: number;
}

export interface TargetCostBreakdown {
  entrySpread: number;
  slippage: number;
  commission: number;
  financing: number;
}

/** One decision's target as the engine built it: anchor, entry, barriers, path, expiry, label, reason. */
export interface TargetTrace {
  decisionIndex: number;
  anchorUtc: string;
  earliestEntryUtc: string | null;
  entryPrice: number | null;
  profitBarrier: number | null;
  stopBarrier: number | null;
  eventLevel: number | null;
  expiryUtc: string | null;
  path: TargetPathPoint[];
  outcome: string;
  label: number | null;
  className: string | null;
  value: number | null;
  netR: number | null;
  reason: string;
  finalObservationUtc: string | null;
  costs: TargetCostBreakdown | null;
  /** W11c: the ATR at the decision — the barrier unit. */
  atr?: number | null;
  /** W11c: index of the bar that resolved the label in the trace's own bars, and its open time (null = unresolved). */
  resolveIndex?: number | null;
  resolveBarOpenUtc?: string | null;
  /** W11c: every input the decision could read, with the instant it became available (none later than the decision). */
  inputs?: TargetInputAvailability[];
}

/** Engine `TargetInputAvailability` (computed with the run's own point-in-time rules). */
export interface TargetInputAvailability {
  input: string;
  /** `bar` | `feature` | `sideInput` | `context`. */
  kind: string;
  feed: string | null;
  eventTimeUtc: string | null;
  availableAtUtc: string | null;
  ageMinutes: number | null;
  /** `closed`, `value`, `na`, or the side-input / context state (`Value`, `NoFactYet`, `Stale`, `Fresh`, …). */
  state: string;
  value: number | null;
}

export interface TargetPreview {
  /** W11c §5 timing (`StudioBudgets.PreviewRefreshMs`). */
  timing?: StudioTiming | null;
  /** W11c: the stored copy of this answer; null when not stored (e.g. over `InspectionMaxBytes`). */
  inspectionId?: number | null;
  draftVersion?: number | null;
  valid: boolean;
  diagnostics: StudyDiagnostic[];
  symbol: string | null;
  taskType: string;
  classMap: Record<string, string> | null;
  labels: LabelSummary | null;
  rows: TargetTrace[];
  separation: TargetSeparationProof | null;
  costs: SymbolCostRecord | null;
  truncated: boolean;
  note: string;
}

export interface TargetPreviewRequest {
  studyJson: string;
  featureSource: string;
  symbol?: string | null;
  fromUtc?: string | null;
  /** Decisions to trace (engine default 100). */
  take?: number | null;
  maxPathBars?: number | null;
  draftVersion?: number | null;
  /**
   * Review fix (2026-12-16): start the feature program at this bar (the preview's `historyFromUtc`) and load every series
   * from `dataFromUtc`, so stateful features (ta.atr …) equal the preview chart's values for the same bar. Must be before
   * `fromUtc`.
   */
  historyFromUtc?: string | null;
  dataFromUtc?: string | null;
}

// ── Stored inspections (W11c: GET studies/{id}/inspections, GET inspections/{id}) ──

export type InspectionKind = 'FeatureDiagnostics' | 'TargetPreview';

export interface ResearchInspectionSummary {
  id: number;
  studyId: number;
  kind: InspectionKind | string;
  draftVersion: number | null;
  symbol: string;
  inputDigest: string;
  dataDigest: string;
  summary: string;
  rowCount: number;
  serverMilliseconds: number;
  sizeBytes: number;
  /** SHA-256 of the stored response (verified by the engine on every read). */
  resultDigest: string;
  createdBy: string;
  createdAtUtc: string;
  expiresAtUtc: string;
}

/** One stored answer: exactly one of the two is set, by `inspection.kind`. */
export interface ResearchInspection {
  inspection: ResearchInspectionSummary;
  featureDiagnostics: FeatureDiagnostics | null;
  targetPreview: TargetPreview | null;
}

// ── Ablation (run summary `ablations`) ───────────────────────────────────────

export interface AblationResult {
  baseSet: string;
  learnerId: string;
  dropped: string;
  variantSet: string;
  rows: number;
  /** Paired delta variant − base (Brier). */
  delta: PairedDelta;
  baseSkill: number | null;
  variantSkill: number | null;
}

// ── W10 §5 timing on validate / preview ──────────────────────────────────────

export interface StudioTiming {
  serverMilliseconds: number;
  budgetMilliseconds: number;
  overBudget: boolean;
  /** `keepPreviousWithStaleBadge` (validate) or `asynchronousPreview` (preview) when over budget. */
  ifOverBudget: string | null;
  traceId: string;
}
