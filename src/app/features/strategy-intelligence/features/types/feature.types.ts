/**
 * SMX SX-3 feature catalogue — the EXACT engine shapes (engine feat/sx3 48805af81:
 * `Application/StrategyIntelligence/Features/FeatureCatalogueApi.cs`, `FeatureLineage.cs`, `FeatureIncrementalEvaluator.cs`,
 * `Domain/Enums/StrategyIntelligenceFeatureEnums.cs`). camelCase, enum NAMES. `JsonElement` members (lineage, timing reasons,
 * novelty, evidence, search, usage, parity, coverage, result) are written with `FeatureCatalogJson.Options` (Web, string enums,
 * nulls omitted, NaN as "NaN") and read defensively by `model/feature-logic.ts`.
 */

export type FeatureCatalogKind = 'Studio' | 'Symbolic' | 'Vector' | 'Declared';
export const FEATURE_KINDS: readonly FeatureCatalogKind[] = [
  'Studio',
  'Symbolic',
  'Vector',
  'Declared',
];
export type FeatureTimingClass = 'Predictor' | 'Diagnostic';
export type FeaturePredictorStatus = 'NotApplicable' | 'Untested' | 'Passed' | 'Failed';
export type FeatureEquivalenceMethod = 'Definition' | 'RankCorrelation';
export type FeatureServingParity = 'NotServed' | 'Agreed' | 'Disagreed' | 'Unverified';
export type FeatureEvaluationStatus = 'Queued' | 'Running' | 'Completed' | 'Refused' | 'Failed';
export const FEATURE_EVALUATION_STATUSES: readonly FeatureEvaluationStatus[] = [
  'Queued',
  'Running',
  'Completed',
  'Refused',
  'Failed',
];
export type FeatureEvaluationVerdict =
  'None' | 'AddsValue' | 'ForecastOnly' | 'NoIncrementalValue' | 'Inconclusive';
export type FeatureEvaluationDirection = 'Add' | 'Remove';

/** `FeatureCatalogEntrySummaryDto`. */
export interface FeatureCatalogEntrySummary {
  id: number;
  featureKey: string;
  kind: FeatureCatalogKind | string;
  version: number;
  isCurrent: boolean;
  name: string;
  displayName: string;
  timingClass: FeatureTimingClass | string;
  predictorStatus: FeaturePredictorStatus | string;
  servingParity: FeatureServingParity | string;
  symbol: string | null;
  timeframe: string | null;
  /** From the novelty document; 0 both for "none found" and "not scanned" — read `equivalentsState` / `equivalentsKnown`. */
  equivalents: number;
  /** UX gaps 2026-12-23: `scanned` (the count is a count) | `notScanned` (nothing is known). Absent on an older engine. */
  equivalentsState?: 'scanned' | 'notScanned' | string;
  /** The count when scanned; null when not scanned. */
  equivalentsKnown?: number | null;
  /** Null = unknown (vector slots: the search predates the ledger). */
  searchTrials: number | null;
  trialFamily: string | null;
  knownAtUtc: string;
}

/** `FeatureCatalogEntryDto`: the five facts, timing reasons, search accounting, versions, operational history. */
export interface FeatureCatalogEntry {
  summary: FeatureCatalogEntrySummary;
  meaning: string;
  falsifiedBy: string | null;
  /** `FeatureLineageDocument`. */
  lineage: unknown;
  definitionDigest: string;
  sourceRef: string;
  /** `string[]`: every reason the timing classifier gave. */
  timingReasons: unknown;
  latestAvailabilityMinutes: number | null;
  counterpartFeatureKey: string | null;
  implementationFeatureKey: string | null;
  /** `{equivalents, items[], novel, merged: false}`. */
  novelty: unknown;
  /** `{source, evaluations[]}`. */
  evidence: unknown;
  /** `FeatureSearchAccount`. */
  search: unknown;
  searchProducerKey: string | null;
  searchExposureId: number | null;
  supersededByEntryId: number | null;
  versions: FeatureCatalogEntrySummary[];
  operational: FeatureOperationalRecord[];
  equivalences: FeatureEquivalence[];
  evaluations: FeatureEvaluation[];
  /** UX gaps 2026-12-23: the current entry of `counterpartFeatureKey` the caller may see (null = not catalogued, or hidden). */
  counterpartEntryId?: number | null;
  /** The current entry of `implementationFeatureKey` the caller may see (null = not catalogued, or hidden). */
  implementationEntryId?: number | null;
  /** The Studio study / frozen revision this version was read from (Studio features only). */
  researchStudyId?: number | null;
  researchStudyRevisionId?: number | null;
  researchStudyRevisionNumber?: number | null;
}

/** `FeatureOperationalRecordDto` (append-only). */
export interface FeatureOperationalRecord {
  id: number;
  featureKey: string;
  entryId: number;
  usage: unknown;
  servingParity: FeatureServingParity | string;
  parity: unknown;
  sourceLossBehaviour: string;
  observedAtUtc: string;
  knownAtUtc: string;
}

/** `FeatureEquivalenceDto` (append-only; REPORTED, never merged). */
export interface FeatureEquivalence {
  id: number;
  featureKeyA: string;
  featureKeyB: string;
  entryIdA: number;
  entryIdB: number;
  method: FeatureEquivalenceMethod | string;
  statistic: number;
  inverse: boolean;
  renamed: boolean;
  symbol: string | null;
  timeframe: string | null;
  populationFromUtc: string | null;
  populationToUtc: string | null;
  rows: number;
  detail: unknown;
  knownAtUtc: string;
}

/** `FeatureEvaluationDto`. */
export interface FeatureEvaluation {
  id: number;
  candidateFeatureKey: string;
  candidateEntryId: number;
  researchStudyId: number;
  researchStudyRevisionId: number;
  symbol: string;
  timeframe: string;
  /** `string[]`: the baseline outputs. */
  baseline: unknown;
  direction: FeatureEvaluationDirection | string;
  windows: number;
  horizonBars: number;
  decisionThreshold: number;
  status: FeatureEvaluationStatus | string;
  verdict: FeatureEvaluationVerdict | string;
  refusalReason: string | null;
  /** `FeatureEvaluationResult`. */
  result: unknown;
  trials: number;
  exposureProducerKey: string | null;
  requestedBy: string;
  requestedAtUtc: string;
  completedAtUtc: string | null;
  knownAtUtc: string;
}

/** `FeatureCatalogueStatusDto`. */
export interface FeatureCatalogueStatus {
  platformEnabled: boolean;
  enabled: boolean;
  source: string;
  lastBuildAtUtc: string | null;
  lastScanAtUtc: string | null;
  rebuildRequestedAtUtc: string | null;
  lastError: string | null;
  /** `FeatureCatalogueCoverage` `{vector, symbolic, studio: {enumerated, catalogued, missing[≤50], complete}, enumerated, catalogued, complete}`. */
  coverage: unknown;
  currentByKind: Record<string, number>;
  currentByTiming: Record<string, number>;
  equivalences: number;
  renamedEquivalences: number;
  evaluationsQueued: number;
  dataLimits: string[];
  /** UX gaps 2026-12-23 (backlog age): the oldest queued or running evaluation's request time (null = none waiting). */
  evaluationsOldestQueuedAtUtc?: string | null;
  /** Its age in whole seconds at `atUtc` (null = none waiting). */
  evaluationsBacklogAgeSeconds?: number | null;
  /** The instant the engine read the status (the age is measured to it). */
  atUtc?: string;
}

/** UX gaps 2026-12-23: `evaluations/list` totals over the filtered set (never the page); `byStatus` before the status filter. */
export interface FeatureEvaluationTotals {
  total: number;
  byStatus: Record<string, number>;
  byVerdict: Record<string, number>;
}

// ── payload documents (read defensively) ──

/** `FeatureInput`. */
export interface FeatureInput {
  source: string;
  field: string;
  symbol?: string | null;
  timeframe?: string | null;
  anchor: string;
  offsetMinutes: number;
  lookbackBars?: number | null;
  publicationDelayMinutes?: number | null;
  revision?: string | null;
  note?: string | null;
}

/** `FeatureLineageDocument` (`lineage-v1`). */
export interface FeatureLineageDocument {
  version?: string;
  inputs: FeatureInput[];
  transforms?: string[];
  calendars?: string[];
  versions?: Record<string, string>;
  caveats?: string[];
  sourceLoss?: string;
  fittedOn?: string | null;
}

/** `FeatureEvaluationWindow`. */
export interface FeatureEvaluationWindow {
  index: number;
  fitFromUtc: string;
  fitToUtc: string;
  testFromUtc: string;
  testToUtc: string;
  fitRows: number;
  testRows: number;
  brierWithout: number | string;
  brierWith: number | string;
  logLossWithout: number | string;
  logLossWith: number | string;
  aucWithout?: number | string | null;
  aucWith?: number | string | null;
  decisionsChanged: number;
  tradesWithout: number;
  tradesWith: number;
  meanNetRWithout?: number | string | null;
  meanNetRWith?: number | string | null;
}

// ── queries and commands ──

export interface FeatureEntryQuery {
  kind?: string | null;
  timing?: string | null;
  symbol?: string | null;
  timeframe?: string | null;
  search?: string | null;
  currentOnly?: boolean;
  asOf?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface FeatureEquivalenceQuery {
  featureKey?: string | null;
  method?: string | null;
  renamedOnly?: boolean;
  asOf?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface FeatureEvaluationQuery {
  featureKey?: string | null;
  status?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** `FeatureDeclaration` (POST declare `{declaration}`). */
export interface FeatureDeclaration {
  key?: string | null;
  name: string;
  meaning: string;
  falsifiedBy?: string | null;
  lineage: FeatureLineageDocument;
  symbol?: string | null;
  timeframe?: string | null;
  counterpartFeatureKey?: string | null;
  implementationFeatureKey?: string | null;
  searchTrials: number;
  searchFromUtc?: string | null;
  searchToUtc?: string | null;
  searchHorizonBars?: number | null;
  registrationId?: number | null;
}

/** `RequestFeatureEvaluationCommand` (POST evaluations). */
export interface RequestFeatureEvaluation {
  candidateEntryId: number;
  researchStudyRevisionId: number;
  baseline?: string[] | null;
  symbol?: string | null;
  windows?: number | null;
  idempotencyKey?: string | null;
}

/** The `smxFeatureActivity` push (RI activity shape): `features.changed` is NEUTRAL — no feature, study or count. */
export interface FeatureActivityEvent {
  id?: string;
  eventId?: number;
  tenantId?: number;
  kind?: string;
  subjectType?: string | null;
  subjectId?: number | null;
  summary?: string | null;
  atUtc?: string;
}

/**
 * `FeatureEvaluableRevisionDto` (`GET strategy-intelligence/features/revisions`, smx.read; feat/ri f70d554c1): a frozen Studio
 * revision with a feature manifest whose study is not archived — the evaluation picker. A private study the caller cannot
 * open is never listed (and not counted).
 */
export interface FeatureEvaluableRevision {
  studyId: number;
  studyName: string;
  revisionId: number;
  revisionNumber: number;
  /** `"{studyName} · r{revisionNumber}"`. */
  label: string;
  frozenAtUtc: string;
  symbol: string | null;
  timeframe: string | null;
  featureSets: string[];
  outputs: string[];
}

export interface FeatureRevisionQuery {
  studyId?: number | null;
  search?: string | null;
  currentPage?: number;
  /** ≤ 200. */
  itemCountPerPage?: number;
}
