/**
 * SMX SX-2 Market Intelligence — the engine's shapes, exactly as `MarketIntelligenceController` sends them (engine
 * `Application/MarketIntelligence/Api/MarketIntelligenceApi.cs`, `Records/RegimeDecisionHistory.cs`,
 * `Interpretation/RegimeErrorAnalyzer.cs`, `Comparison/RegimeAwareComparison.cs`; enums `Domain/Enums/
 * MarketIntelligenceEnums.cs` + `MarketRegime.cs`). JSON is camelCase and every enum arrives as its NAME.
 *
 * Two kinds of payload: `inputsJson`, `dimensionsJson` and `detailsJson` are STRINGS the console parses (tolerantly,
 * `model/market-logic.ts`); `conditions`, `evidence`, `policy` and `result` are already OBJECTS. The engine's
 * serializer drops null members inside those payloads (`WhenWritingNull`), so every member of a payload is optional.
 */
import type { Timeframe } from '@core/api/api.types';
import type {
  ComparisonFrozenTermsPayload,
  IntervalResultPayload,
} from '@features/portfolio-intelligence/types/pi-compare.types';

// ── Enums (names) ──

/** `MarketRegime`, in the engine's enum order (the order fixes each regime's colour slot). */
export const MARKET_REGIMES = [
  'Trending',
  'Ranging',
  'HighVolatility',
  'LowVolatility',
  'Crisis',
  'Breakout',
] as const;
export type MarketRegime = (typeof MARKET_REGIMES)[number];

export const REGIME_CONSUMER_KINDS = ['Strategy', 'Model', 'Symbol', 'Account'] as const;
export type RegimeConsumerKind = (typeof REGIME_CONSUMER_KINDS)[number];

export const REGIME_DECISION_MODES = ['Live', 'Paper', 'Shadow'] as const;
export type RegimeDecisionMode = (typeof REGIME_DECISION_MODES)[number];

export const REGIME_INTERPRETATION_METHODS = [
  'Hindsight',
  'Reclassified',
  'Revised',
  'Operator',
] as const;
export type RegimeInterpretationMethod = (typeof REGIME_INTERPRETATION_METHODS)[number];

export const REGIME_COMPARISON_STATUSES = ['Queued', 'Running', 'Completed', 'Failed'] as const;
export type RegimeComparisonStatus = (typeof REGIME_COMPARISON_STATUSES)[number];

export const REGIME_COMPARISON_VERDICTS = [
  'Insufficient',
  'AwareBetter',
  'BlindBetter',
  'Indistinguishable',
  'EpisodeDependent',
] as const;
export type RegimeComparisonVerdict = (typeof REGIME_COMPARISON_VERDICTS)[number];

export const REGIME_DECLINE_DIAGNOSES = [
  'Indeterminate',
  'DetectorError',
  'StrategyFailure',
  'Both',
  'NoDecline',
] as const;
export type RegimeDeclineDiagnosis = (typeof REGIME_DECLINE_DIAGNOSES)[number];

/** `RegimeAwareMode` (Comparison/RegimeAwareComparison.cs). */
export const REGIME_AWARE_MODES = ['EntryGate', 'GateAndFlatten'] as const;
export type RegimeAwareMode = (typeof REGIME_AWARE_MODES)[number];

/** The timeframes the records filter accepts (engine `Timeframe` names; anything else answers `-11`). */
export const MI_TIMEFRAMES: readonly Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];

/**
 * Whether a row's strategy name was sent (engine gap G6, closed 2026-12-23): `named`, `withheld` (the strategy rests on
 * research hidden from you — the id stays, the name does not) or `notFound`. null when the row names no strategy.
 */
export const MI_STRATEGY_NAME_STATES = ['named', 'withheld', 'notFound'] as const;
export type MiStrategyNameState = (typeof MI_STRATEGY_NAME_STATES)[number];

// ── Status and consumers ──

/** `MarketIntelligenceStatusDto` — the switches, THIS API process's capture state and the organisation's totals. */
export interface MarketIntelligenceStatus {
  /** The organisation's layered switch `Smx:MarketIntelligence:Enabled` (default off). */
  enabled: boolean;
  /** `MarketIntelligenceOptions.Enabled` (this API process; production compose sets false). */
  platformEnabled: boolean;
  /** `MarketIntelligenceOptions.CaptureEnabled` (this API process; production compose sets false). */
  captureEnabled: boolean;
  captureBreakerOpen: boolean;
  /** Per-note budget in milliseconds. */
  captureBudgetMs: number;
  bufferedInThisProcess: number;
  outboxPending: number;
  outboxParked: number;
  oldestPendingStagedUtc: string | null;
  /** The organisation's all-time totals (no as-of). */
  records: number;
  interpretations: number;
  detectorErrors: number;
  queuedComparisons: number;
  /** `{Kind}/{code version}#{fingerprint}`, or `unversioned`. */
  currentClassifierVersion: string;
  /** The NFR-X04 sentence: what the data cannot show. */
  dataLimits: string;
}

/** `RegimeConsumerDto`: every registered consumer key, 0 records when unused in the window. */
export interface RegimeConsumer {
  key: string;
  kind: RegimeConsumerKind;
  records: number;
  lastAtUtc: string | null;
}

// ── Records and interpretations ──

/** `RegimeInterpretationView` — a later view kept BESIDE the record (never overwrites it). */
export interface RegimeInterpretation {
  id: number;
  recordId: number;
  method: RegimeInterpretationMethod;
  regime: MarketRegime | null;
  confidence: number | null;
  /** `operator` for a person's note. */
  classifierVersion: string;
  agreesWithRecord: boolean | null;
  windowFromUtc: string | null;
  windowToUtc: string | null;
  /** A STRING: Hindsight `{ bars, efficiencyRatio, volatilityRatio, bearishShare, unscorableReason, horizonBars, rule }`,
   *  Reclassified / Revised `{ bars, lookback, note }`, Operator `{ note }`. */
  detailsJson: string;
  /** `person:…`, `machine:…` or `system:…`. */
  author: string;
  knownAtUtc: string;
}

/** `RegimeRecordView` — one point-in-time use of a regime label by one consumer, with the interpretations known then. */
export interface RegimeRecord {
  id: number;
  consumerKey: string;
  consumerKind: RegimeConsumerKind;
  strategyId: number | null;
  mlModelId: number | null;
  tradeSignalId: number | null;
  tradingAccountId: number | null;
  /** PI-1's opportunity id (`sig:{signalId}`). */
  opportunityId: string | null;
  mode: RegimeDecisionMode;
  symbol: string;
  timeframe: Timeframe;
  /** The decision instant. */
  atUtc: string;
  classifiedAtUtc: string | null;
  /** null = NO classification was available (never "Ranging"). */
  regime: MarketRegime | null;
  confidence: number | null;
  uncertainty: number | null;
  /** Decision − classification, in seconds. */
  stalenessSeconds: number | null;
  /** Beyond the resolution's coverage. */
  isStale: boolean;
  classifier: string;
  classifierVersion: string;
  snapshotId: number | null;
  /** Groups every consumer's use of the same classification. */
  classificationKey: string;
  /** A STRING: `{ adx, atr, volatilityScore, source, snapshotId, classifiedAtUtc, unknownReason, coverageSeconds, dataLimits }`. */
  inputsJson: string;
  /** A STRING: `{ direction | volatility | liquidity | crossMarket | events: RegimeDimension }`. */
  dimensionsJson: string;
  /** What the consumer did with the label (≤ 200 characters). */
  effect: string | null;
  knownAtUtc: string;
  interpretations: RegimeInterpretation[];
  /** The strategy's name (gap G6); null when withheld / not found / no strategy. */
  strategyName?: string | null;
  strategyNameState?: MiStrategyNameState | null;
}

/** One dimension of a record (parsed from `dimensionsJson`). */
export interface RegimeDimension {
  value?: string | null;
  uncertainty?: number | null;
  stalenessSeconds?: number | null;
  unknown?: boolean;
  reason?: string | null;
  asOfUtc?: string | null;
  /** `capture` (what the consumer held) or `as-of` (rebuilt from data published before the decision). */
  source?: string;
}

/** The parsed `inputsJson`. */
export interface RegimeRecordInputs {
  adx?: number | null;
  atr?: number | null;
  volatilityScore?: number | null;
  source?: string | null;
  snapshotId?: number | null;
  classifiedAtUtc?: string | null;
  unknownReason?: string | null;
  coverageSeconds?: number | null;
  dataLimits?: string | null;
}

/** The parsed `detailsJson` (every method's members; each method fills its own). */
export interface RegimeInterpretationDetails {
  bars?: number | null;
  efficiencyRatio?: number | null;
  volatilityRatio?: number | null;
  bearishShare?: number | null;
  unscorableReason?: string | null;
  horizonBars?: number | null;
  rule?: string | null;
  lookback?: number | null;
  note?: string | null;
}

// ── Detector errors and versions ──

/** `RegimeDetectorErrorDto.conditions` (an object). */
export interface RegimeDetectorConditions {
  predicted?: { regime?: MarketRegime | null; confidence?: number | null; atr?: number | null };
  realised?: {
    regime?: MarketRegime | null;
    efficiencyRatio?: number | null;
    volatilityRatio?: number | null;
    bearishShare?: number | null;
    bars?: number | null;
  };
  unscorableReason?: string | null;
  horizonBars?: number | null;
  [k: string]: unknown;
}

/** `RegimeDetectorErrorDto` — one classification judged once against realised conditions (not per consumer). */
export interface RegimeDetectorError {
  id: number;
  classifierVersion: string;
  classificationKey: string;
  symbol: string;
  timeframe: Timeframe;
  /** The error horizon (resolution × 3). */
  windowFromUtc: string;
  windowToUtc: string;
  predicted: MarketRegime;
  predictedConfidence: number | null;
  /** null = unscorable. */
  realised: MarketRegime | null;
  isError: boolean;
  /** Brier-style, on the stated confidence (lower is better). */
  errorMeasure: number | null;
  conditions: RegimeDetectorConditions | null;
  /** How many consumer records used this classification. */
  recordCount: number;
  knownAtUtc: string;
}

/** `RegimeVersionErrorSummary` — counts with denominators, never a bare rate. */
export interface RegimeVersionSummary {
  classifierVersion: string;
  classifier: string;
  firstSeenUtc: string | null;
  lastSeenUtc: string | null;
  previousVersion: string | null;
  classifications: number;
  scorable: number;
  errors: number;
  /** errors ÷ scorable; null when nothing is scorable. */
  errorRate: number | null;
  meanErrorMeasure: number | null;
  /** `{ "Predicted->Realised": count }` over scorable rows only. */
  confusion: Record<string, number>;
}

// ── Decline flags ──

/** `DeclineAttribution` (inside `evidence.attribution`). */
export interface DeclineAttribution {
  diagnosis?: RegimeDeclineDiagnosis;
  reason?: string;
  baselineTrades?: number;
  declineTrades?: number;
  baselineMeanR?: number | null;
  declineMeanR?: number | null;
  baselineScorable?: number;
  declineScorable?: number;
  baselineErrorRate?: number | null;
  declineErrorRate?: number | null;
  baselineCorrect?: number;
  declineCorrect?: number;
  baselineCorrectMeanR?: number | null;
  declineCorrectMeanR?: number | null;
  declineWrongMeanR?: number | null;
}

/** `DeclineThresholds` (inside `evidence.thresholds`). */
export interface DeclineThresholds {
  materialDeclineR?: number;
  materialErrorRateRise?: number;
  minTradesPerSide?: number;
}

/** `RegimeDeclineFlagDto.evidence` (an object). */
export interface DeclineEvidence {
  attribution?: DeclineAttribution;
  thresholds?: DeclineThresholds;
  windows?: { baselineFrom?: string; declineFrom?: string; declineTo?: string };
  unlabelledTrades?: number;
  unscorableTrades?: number;
  rUnit?: string;
  dataLimits?: string;
  [k: string]: unknown;
}

/** `RegimeDeclineFlagDto` (with the strategy's name since gap G6, and `asOfUtc` since gap G2). */
export interface RegimeDeclineFlag {
  id: number;
  strategyId: number;
  baselineFromUtc: string;
  declineFromUtc: string;
  declineToUtc: string;
  diagnosis: RegimeDeclineDiagnosis;
  coincidesWithVersionChange: boolean;
  versionBefore: string | null;
  versionAfter: string | null;
  versionChangedAtUtc: string | null;
  baselineMeanR: number | null;
  declineMeanR: number | null;
  baselineErrorRate: number | null;
  declineErrorRate: number | null;
  evidence: DeclineEvidence | null;
  knownAtUtc: string;
  strategyName?: string | null;
  strategySymbol?: string | null;
  strategyNameState?: MiStrategyNameState | null;
  /** The as-of instant the row was read at (null when read now). */
  asOfUtc?: string | null;
}

/** `GET decline-flags/totals` — every diagnosis with zeros kept, over the list's filters (no diagnosis filter). */
export interface RegimeDeclineTotals {
  total: number;
  byDiagnosis: Partial<Record<RegimeDeclineDiagnosis, number>>;
  withVersionChange: number;
  asOfUtc: string | null;
}

// ── Comparisons ──

/** `RegimeComparisonDto.policy` — the queued request (`RegimeComparisonRequest`). */
export interface RegimeComparisonPolicy {
  tradingAccountId?: number | null;
  portfolioBacktestRunId?: number | null;
  strategyId?: number | null;
  fromUtc?: string;
  toUtc?: string;
  /** `{ "s{strategyId}": MarketRegime[] }`; absent / empty = the engine's archetype gate. */
  allowed?: Record<string, MarketRegime[]> | null;
  recognitionDelayBars?: number;
  mode?: RegimeAwareMode;
  switchCostPerSwitch?: number | null;
  unknownAllows?: boolean;
  minConfidence?: number | null;
  [k: string]: unknown;
}

export interface RegimeEpisodeResult {
  key: string;
  symbol: string;
  timeframe: string;
  regime?: MarketRegime | null;
  fromUtc: string;
  toUtc?: string | null;
  opportunities: number;
  pnlDifference: number;
  switchingCost: number;
  difference: number;
}

export interface RegimeDelayResult {
  delayBars: number;
  awareNet: number;
  switchingCost: number;
  awareNetAfterSwitching: number;
  difference: number;
  switches: number;
  taken: number;
}

export interface RegimeReversalResult {
  switches: number;
  rapidReversals: number;
  shareOfSwitches: number;
  opportunitiesInReversalWindows: number;
  differenceInReversalWindows: number;
}

export interface RegimeLeaveOneOutResult {
  min: number;
  max: number;
  signFlips: number;
  flippingEpisode?: string | null;
}

export interface RegimeFillCounts {
  recorded: number;
  hypothetical: number;
}

/** `RegimeComparisonResult`. */
export interface RegimeComparisonResult {
  verdict: RegimeComparisonVerdict;
  verdictReason: string;
  blindNet: number;
  awareNet: number;
  switchingCost: number;
  awareNetAfterSwitching: number;
  /** (aware after switching) − blind — the engine's own figure. */
  difference: number;
  switches: number;
  forcedExits: number;
  forcedExitsUnmodelled: number;
  opportunities: number;
  comparable: number;
  blindTaken: number;
  awareTaken: number;
  gatedOut: number;
  labelSources: Record<string, number>;
  episodes: RegimeEpisodeResult[];
  topEpisodeShare: number;
  leaveOneOut: RegimeLeaveOneOutResult;
  /** Only the episodes where the policies differ; absent when there is none. */
  episodeInterval?: IntervalResultPayload | null;
  delaySensitivity: RegimeDelayResult[];
  reversals: RegimeReversalResult;
  disclosures: string[];
  blindPolicyHash: string;
  awarePolicyHash: string;
  inputsDigest: string;
  reconciled?: boolean;
  frozenTerms: ComparisonFrozenTermsPayload;
  frozenTermsDigest: string;
  blindFills: RegimeFillCounts;
  awareFills: RegimeFillCounts;
  fillRule?: string;
}

/** The frozen aware policy the worker ran (`RegimeAwarePolicy`). */
export interface RegimeAwarePolicyPayload {
  allowed?: Record<string, MarketRegime[]>;
  recognitionDelayBars?: number;
  mode?: RegimeAwareMode;
  switchCostPerSwitch?: number | null;
  unknownAllows?: boolean;
  minConfidence?: number | null;
}

/** `RegimeComparisonDto.result` (detail only): `{ engine, frozenPolicy, result }`. */
export interface RegimeComparisonEnvelope {
  engine?: string;
  frozenPolicy?: RegimeAwarePolicyPayload;
  result?: RegimeComparisonResult;
}

/** `RegimeComparisonDto`. `result` is ALWAYS null in the list. */
export interface RegimeComparison {
  id: number;
  tradingAccountId: number | null;
  strategyId: number | null;
  windowFromUtc: string;
  windowToUtc: string;
  status: RegimeComparisonStatus;
  verdict: RegimeComparisonVerdict | null;
  awareNet: number | null;
  blindNet: number | null;
  switchingCost: number | null;
  switches: number | null;
  episodes: number | null;
  policy: RegimeComparisonPolicy | null;
  policyHash: string;
  inputsDigest: string;
  result: RegimeComparisonEnvelope | null;
  /** Failed only (≤ 1000 characters). */
  error: string | null;
  requestedBy: string;
  requestedAtUtc: string;
  completedAtUtc: string | null;
  knownAtUtc: string;
  /** Gap G7: the portfolio backtest run replayed (exactly one of this or `tradingAccountId`). */
  portfolioBacktestRunId?: number | null;
  /** The currency of `awareNet`, `blindNet` and `switchingCost` (the frozen start's); null until it completed. */
  currency?: string | null;
  /** When a worker took it (null before, and on rows that ran before 2026-12-23). */
  startedAtUtc?: string | null;
  strategyName?: string | null;
  strategySymbol?: string | null;
  strategyNameState?: MiStrategyNameState | null;
  /** Each member strategy of the policy, named (detail only). */
  members?: MiMemberStrategy[] | null;
  /** The as-of instant (null when read now). As of a time, a comparison not finished then reads Queued / Running. */
  asOfUtc?: string | null;
}

/** A member strategy of a comparison's policy (`s{strategyId}` keys), named like every SX-2 row. */
export interface MiMemberStrategy {
  key: string;
  strategyId: number;
  name: string | null;
  symbol: string | null;
  state: MiStrategyNameState;
}

// ── Queries and writes ──

export interface PageQuery {
  currentPage?: number | null;
  itemCountPerPage?: number | null;
}

export interface RecordQuery extends PageQuery {
  symbol?: string | null;
  timeframe?: string | null;
  strategyId?: number | null;
  modelId?: number | null;
  consumer?: string | null;
  classifierVersion?: string | null;
  /** Gap G3: one classification exactly (no default window then), an account, a signal, the recorded label. */
  classificationKey?: string | null;
  tradingAccountId?: number | null;
  tradeSignalId?: number | null;
  regime?: string | null;
  from?: string | null;
  to?: string | null;
  asOf?: string | null;
}

export interface DetectorErrorQuery extends PageQuery {
  classifierVersion?: string | null;
  symbol?: string | null;
  errorsOnly?: boolean | null;
  /** Gap G3: one classification; the predicted / realised label; the classifications an account, signal or strategy used. */
  classificationKey?: string | null;
  regime?: string | null;
  realised?: string | null;
  tradingAccountId?: number | null;
  tradeSignalId?: number | null;
  strategyId?: number | null;
  from?: string | null;
  to?: string | null;
  asOf?: string | null;
}

export interface DeclineQuery extends PageQuery {
  strategyId?: number | null;
  diagnosis?: string | null;
  versionChangeOnly?: boolean | null;
  /** Gap G2: only the flags known then. */
  asOf?: string | null;
}

export interface ComparisonQuery extends PageQuery {
  tradingAccountId?: number | null;
  strategyId?: number | null;
  portfolioBacktestRunId?: number | null;
  status?: string | null;
  /** Gap G2: requested by then, each as it stood then. */
  asOf?: string | null;
}

/** `POST regime-records/{id}/interpretations` (smx.manage): an Operator view; the record never changes. */
export interface AddRegimeInterpretationRequest {
  regime: MarketRegime | null;
  /** 1..2000 characters. */
  note: string;
  /** Gap G4: one key per dialog open — a retry answers the first view. */
  idempotencyKey?: string | null;
}

/** `QueueRegimeComparisonCommand` (smx.manage). Exactly one of `tradingAccountId` / `portfolioBacktestRunId`. */
export interface QueueRegimeComparisonRequest {
  tradingAccountId: number | null;
  portfolioBacktestRunId: number | null;
  strategyId: number | null;
  fromUtc: string;
  toUtc: string;
  /** null = the engine's archetype gate. */
  allowed: Record<string, MarketRegime[]> | null;
  recognitionDelayBars: number;
  mode: RegimeAwareMode;
  switchCostPerSwitch: number | null;
  unknownAllows: boolean;
  minConfidence: number | null;
  /** Gap G4: one key per form open — a retry answers the comparison it first queued. */
  idempotencyKey?: string | null;
}
