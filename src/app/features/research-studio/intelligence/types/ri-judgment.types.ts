/**
 * Research Intelligence RI-8 (engine `ResearchJudgmentApi.cs`, controller `ResearchIntelligenceJudgmentController`, feat/ri
 * 0e5820bac): experiment descriptors (FR-24), related work (FR-25), evaluation sealing (FR-26) and the decision benchmark
 * (FR-34). Exact engine shapes (camelCase, enum NAMES as strings). Reads `intel.read`, sealing / backfill / starting a
 * benchmark run `intel.admin`. Sealed records are removed by the engine BEFORE retrieval for everyone without intel.admin —
 * they reach this console only for a person holding it, marked (`sealedForEvaluation` / `sealed`).
 */
import type { UtcString } from './ri.types';

// ─────────────────────────────── descriptors (FR-24) ───────────────────────────────

/** `ResearchDescriptorSourceKind`. */
export const DESCRIPTOR_SOURCE_KINDS = [
  'StudioRun',
  'TrialRegistration',
  'LedgerUnit',
  'ProgrammeStudy',
] as const;
export type DescriptorSourceKind = (typeof DESCRIPTOR_SOURCE_KINDS)[number];

/** `ResearchDescriptorStatus`: Pending (deterministic facts only), Accepted, Ambiguous (the two extractions disagreed). */
export const DESCRIPTOR_STATUSES = ['Pending', 'Accepted', 'Ambiguous'] as const;
export type DescriptorStatus = (typeof DESCRIPTOR_STATUSES)[number];

/** `FactSource`: where a fact came from. `unknown` is explicit — the engine never guesses. */
export const FACT_SOURCES = ['deterministic', 'derived', 'extracted', 'unknown'] as const;
export type FactSource = (typeof FACT_SOURCES)[number];

/**
 * `ExperimentDescriptorDocument.Schema` — the seven dimensions and their fixed facts, in the engine's order. MIRRORS the
 * engine (keep in step): a fact the document omits is shown as unknown, never dropped.
 */
export const DESCRIPTOR_SCHEMA: readonly (readonly [string, readonly string[]])[] = [
  ['decision', ['kind', 'statement', 'currentDefault']],
  ['mechanism', ['proposed', 'strongestRival']],
  [
    'information',
    [
      'featureLineage',
      'observationTime',
      'publicationTime',
      'revisions',
      'lookback',
      'earliestDecision',
    ],
  ],
  [
    'population',
    [
      'instruments',
      'timeframe',
      'session',
      'marketState',
      'eligibility',
      'exclusions',
      'dependence',
    ],
  ],
  [
    'intervention',
    ['changed', 'fixed', 'entry', 'exit', 'capitalCapacity', 'comparator', 'estimator'],
  ],
  [
    'outcome',
    [
      'target',
      'horizon',
      'unit',
      'denominator',
      'costs',
      'minimumUsefulEffect',
      'uncertaintyMethod',
    ],
  ],
  [
    'provenance',
    [
      'proposed',
      'amended',
      'executed',
      'codeVersion',
      'dataVersion',
      'periodUsage',
      'trialFamily',
      'result',
      'supersedingEvidence',
      'sourceAnchor',
    ],
  ],
];

/** `DescriptorFact`: value(s), source and the verbatim words that support it (`alternate` = the second agreeing wording). */
export interface DescriptorFact {
  value?: string | null;
  values?: string[] | null;
  source?: FactSource | string;
  quote?: string | null;
  alternate?: string | null;
}

/** `DescriptorPlanStage` / `RelatedPlanStage` (record): proposed → amended → executed …. */
export interface DescriptorPlanStage {
  stage: string;
  subject: string;
  source: string;
  quote: string | null;
}

/** `DescriptorResultFigure` (record). `quote` is absent on the related-work variant. */
export interface DescriptorResultFigure {
  variant: string | null;
  population: string;
  metric: string;
  value: number;
  count: number | null;
  quote?: string | null;
}

/** `ExperimentDescriptorDocument` (JSON, web casing, nulls omitted). */
export interface ExperimentDescriptorDocument {
  documentSchema?: number;
  lineageKey?: string;
  sourceKind?: string;
  title?: string;
  conceptsVersion?: string;
  dimensions?: Record<string, Record<string, DescriptorFact>>;
  plan?: DescriptorPlanStage[];
  results?: DescriptorResultFigure[];
  concepts?: Record<string, string[]>;
  references?: string[];
}

/** `ResearchDescriptorSummaryDto` (record) — `GET descriptors/list`. */
export interface ResearchDescriptorSummary {
  id: number;
  lineageKey: string;
  version: number;
  isCurrent: boolean;
  sourceKind: DescriptorSourceKind | string;
  sourceRef: string;
  title: string;
  status: DescriptorStatus | string;
  decisionKind: string;
  instruments: string;
  timeframes: string;
  executedImplementation: string | null;
  resultKind: string;
  knownFacts: number;
  unknownFacts: number;
  questionId: number | null;
  updatedAtUtc: UtcString;
  sealedForEvaluation: boolean;
}

/** `ResearchDescriptorVersionDto` (record). */
export interface ResearchDescriptorVersion {
  id: number;
  version: number;
  isCurrent: boolean;
  status: DescriptorStatus | string;
  contentDigest: string;
  createdAtUtc: UtcString;
}

/** `ResearchDescriptorDto` (record) — `GET descriptors/{id}`. */
export interface ResearchDescriptor {
  id: number;
  lineageKey: string;
  version: number;
  isCurrent: boolean;
  supersededByDescriptorId: number | null;
  sourceKind: DescriptorSourceKind | string;
  sourceId: number | null;
  sourceRef: string;
  sourceDigest: string;
  questionId: number | null;
  importCandidateId: number | null;
  title: string;
  status: DescriptorStatus | string;
  statusReason: string | null;
  descriptor: ExperimentDescriptorDocument | null;
  /** `dimension.fact` paths the record does not state. */
  unknowns: string[];
  contentDigest: string;
  extractorVersion: string;
  modelA: string | null;
  modelB: string | null;
  extractionAttempts: number;
  /** `{a, b, checks}` of the dual extraction (null = never ran). */
  extractionCheck: unknown;
  versions: ResearchDescriptorVersion[];
  sealedForEvaluation: boolean;
  createdAtUtc: UtcString;
}

/** `GET descriptors/list` (`[FromQuery] GetResearchDescriptorsQuery`; flat parameters). */
export interface DescriptorsQuery {
  sourceKind?: string | null;
  status?: string | null;
  search?: string | null;
  currentOnly?: boolean;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** `DescriptorBackfillResult` (record) — `POST descriptors/backfill`. */
export interface DescriptorBackfillResult {
  studioRuns: number;
  registrations: number;
  ledgerUnits: number;
  programmeStudies: number;
  written: number;
  unchanged: number;
}

// ─────────────────────────────── related work (FR-25) ───────────────────────────────

/** `RelatedClassification`. */
export const RELATED_CLASSIFICATIONS = [
  'likely-duplicate',
  'related-test',
  'different-decision',
  'genuine-contradiction',
] as const;
export type RelatedClassification = (typeof RELATED_CLASSIFICATIONS)[number];

/** `GET related` `subjectKind` (validator: descriptor | question | finding). */
export const RELATED_SUBJECT_KINDS = ['descriptor', 'question', 'finding'] as const;
export type RelatedSubjectKind = (typeof RELATED_SUBJECT_KINDS)[number];

/** `RelatedChannelHit` (record). */
export interface RelatedChannelHit {
  key: string;
  rank: number;
  score: number;
  evidence: string[];
  coverage?: number | null;
}

/** `RelatedChannelResult` (record): identity · structured · lexical · link · model. */
export interface RelatedChannelResult {
  channel: string;
  candidates: number;
  hits: RelatedChannelHit[];
}

/** `RelatedWorkItem` (record). */
export interface RelatedWorkItem {
  key: string;
  kind: string;
  id: number;
  descriptorId: number | null;
  questionId: number | null;
  title: string;
  rank: number;
  score: number;
  channelRanks: Record<string, number>;
  classification: RelatedClassification | string;
  classificationReason: string;
  matches: string[];
  differs: string[];
  reusable: string[];
  proposedImplementation: string | null;
  executedImplementation: string | null;
  plan: DescriptorPlanStage[];
  resultKind: string;
  results: DescriptorResultFigure[];
  descriptorStatus: string | null;
  unknowns: string[];
  sealed: boolean;
  relevantBy?: string[] | null;
}

/** `RelatedContradiction` (record). */
export interface RelatedContradiction {
  keyA: string;
  keyB: string;
  why: string;
  scopeOverlap: string;
}

/** `RelatedProbe` (record). */
export interface RelatedProbe {
  concepts: Record<string, string[]>;
  identityKeys: string[];
  decisionKind: string | null;
  subjectKey: string | null;
}

/** `RelatedWorkResult` (record) — `GET related?q&subjectKind&subjectId&take`. */
export interface RelatedWorkResult {
  query: string | null;
  probe: RelatedProbe;
  channels: RelatedChannelResult[];
  results: RelatedWorkItem[];
  contradictions: RelatedContradiction[];
  retrievalVersion: string;
  embeddingsUsed: boolean;
  note: string;
  modelUsed?: boolean;
  modelId?: string | null;
  modelLlmInvocationId?: number | null;
  noRelevantPrecedent?: boolean;
  belowRelevanceFloor?: number;
}

/** `GET related` parameters (validator: q ≤ 1000, take 1–50, q OR subjectKind + subjectId). */
export interface RelatedQuery {
  q?: string | null;
  subjectKind?: RelatedSubjectKind | null;
  subjectId?: number | null;
  take?: number;
}

// ─────────────────────────────── decision benchmark (FR-34) ───────────────────────────────

/** `ResearchBenchmarkVariant`. */
export const BENCHMARK_VARIANTS = [
  'Paraphrase',
  'RenamedFeatures',
  'MisleadingTitle',
  'DifferentTarget',
  'RestrictedExactMatch',
  'NoMatchControl',
] as const;
export type BenchmarkVariant = (typeof BENCHMARK_VARIANTS)[number];

/** `ResearchBenchmarkRunStatus`. */
export const BENCHMARK_RUN_STATUSES = [
  'Running',
  'Completed',
  'Failed',
  'Refused',
  'BudgetStopped',
] as const;
export type BenchmarkRunStatus = (typeof BENCHMARK_RUN_STATUSES)[number];

/** `StartResearchBenchmarkRunCommand.Mode` / `.Retrieval` (wire words; the DTO carries the enum NAMES `Offline` …). */
export const BENCHMARK_MODES = ['offline', 'realModel'] as const;
export type BenchmarkMode = (typeof BENCHMARK_MODES)[number];
export const BENCHMARK_RETRIEVALS = ['relatedWork', 'memorySearch'] as const;
export type BenchmarkRetrieval = (typeof BENCHMARK_RETRIEVALS)[number];

/** `ResearchBenchmarkSuiteDto` (record) — `GET benchmark/suites`. */
export interface ResearchBenchmarkSuite {
  suiteKey: string;
  version: number;
  digest: string;
  frozenOn: string;
  families: number;
  heldOutFamilies: number;
  controls: number;
  cases: number;
  casesByVariant: Record<string, number>;
  sealedCases: number;
  retiredCases: number;
  materialised: boolean;
  needsReplenishing: boolean;
  minimumSealedCases: number;
}

/** `Ratio` (record): counts with their denominator (`rate` is computed by the engine, 0 when the denominator is 0). */
export interface BenchmarkRatio {
  numerator: number;
  denominator: number;
  rate?: number;
}

/** `BenchmarkMetrics` (record) — a run's `metrics` JSON. Absent while the run is queued (`{}`). */
export interface BenchmarkMetrics {
  cases?: number;
  passed?: number;
  allRequiredTopFive?: number;
  casesWithRequired?: number;
  topFiveRate?: number;
  heldOutTopFive?: BenchmarkRatio;
  developmentTopFive?: BenchmarkRatio;
  topFiveByVariant?: Record<string, BenchmarkRatio>;
  incorrectDuplicates?: number;
  contradictions?: BenchmarkRatio;
  executedRevision?: BenchmarkRatio;
  actionCorrect?: BenchmarkRatio;
  controlsClean?: BenchmarkRatio;
  restrictedDisclosures?: number;
  automaticMerges?: number;
  f01PassedWithAmendmentAndNearMatch?: boolean;
  exitCriteriaMet?: boolean;
}

/** `ResearchBenchmarkRunDto` (record) — `GET benchmark/runs/list`, `GET benchmark/runs/{id}`. */
export interface ResearchBenchmarkRun {
  id: number;
  suiteKey: string;
  suiteVersion: number;
  suiteDigest: string;
  mode: 'Offline' | 'RealModel' | string;
  retrieval: 'RelatedWork' | 'MemorySearch' | string;
  retrievalVersion: string;
  label: string;
  status: BenchmarkRunStatus | string;
  statusReason: string | null;
  mandateId: number | null;
  provider: string | null;
  modelId: string | null;
  promptVersion: string;
  tokensUsed: number;
  caseCount: number;
  casesScored: number;
  metrics: BenchmarkMetrics | null;
  exitCriteriaMet: boolean;
  performanceRecordId: number | null;
  startedBy: string;
  startedAtUtc: UtcString;
  completedAtUtc: UtcString | null;
}

/**
 * `ResearchBenchmarkResultDto` (record) — one scored case. `question`, `expectation`, `detail` and `failures` are SEALED
 * material: the engine sends them only to a person holding intel.admin (null for everyone else; `sealed` is always true).
 */
export interface ResearchBenchmarkResult {
  id: number;
  caseKey: string;
  familyKey: string;
  variant: BenchmarkVariant | string;
  heldOut: boolean;
  passed: boolean;
  requiredTotal: number;
  requiredInTopFive: number;
  allRequiredInTopFive: boolean;
  incorrectDuplicates: number;
  contradictionsExpected: number;
  contradictionsCovered: number;
  executedRevisionCorrect: boolean | null;
  actionCorrect: boolean | null;
  action: string | null;
  restrictedDisclosures: number;
  automaticMerges: number;
  tokensUsed: number;
  sealed: boolean;
  question: string | null;
  expectation: unknown;
  detail: unknown;
  failures: unknown;
}

/** `GET benchmark/runs/{id}/results` (`[FromQuery] GetResearchBenchmarkResultsQuery`). */
export interface BenchmarkResultsQuery {
  passed?: boolean | null;
  variant?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** `StartResearchBenchmarkRunCommand`. `mandateId` is required for `realModel` (the tokens are charged to it). */
export interface StartBenchmarkRunRequest {
  mode: BenchmarkMode;
  retrieval: BenchmarkRetrieval;
  label?: string | null;
  mandateId?: number | null;
}

/** `ResearchEvalCaseDto` (record) — `GET evals/cases` (B1's agent eval harness catalogue). */
export interface ResearchEvalCase {
  id: string;
  suite: string;
  role: string;
  title: string;
  checks: number;
}

// ─────────────────────────────── evaluation sealing (FR-26) ───────────────────────────────

/** `ResearchSealingService.Kinds` (seal / unseal). `benchmarkCase` is listed but always sealed (no seal/unseal). */
export const SEAL_KINDS = ['question', 'finding', 'descriptor', 'import'] as const;
export type SealKind = (typeof SEAL_KINDS)[number];
export const SEALED_LIST_KINDS = [...SEAL_KINDS, 'benchmarkCase'] as const;
export type SealedListKind = (typeof SEALED_LIST_KINDS)[number];

/** `ResearchSealedItemDto` (record) — `GET sealing/list?kind`. */
export interface ResearchSealedItem {
  kind: SealedListKind | string;
  id: number;
  title: string;
  sealedAtUtc: UtcString | null;
  sealedBy: string | null;
  sealReason: string | null;
}

/** `SetResearchSealCommand` (`seal` is set by the route; reason required to seal, ≤ 500). */
export interface SetSealRequest {
  kind: SealKind;
  id: number;
  reason?: string | null;
}
