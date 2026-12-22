/**
 * Portfolio Intelligence PI-3 "Author" DTOs — the EXACT engine shapes (engine `feat/ri` 112c19860:
 * `Policies/PortfolioPolicyApi.cs`, `Policies/PolicyVisualModel.cs`, `Policies/PolicyDiff.cs`, `Policies/PolicyDocument.cs`,
 * `Author/PortfolioAuthorApi.cs`, `Stress/StressLaboratory.cs`, `Dependencies/DependencyDiscovery.cs`,
 * `Capacity/CapacityAnalysis.cs`, `Diagnosis/DiagnosisPlaybook.cs`, `Comparisons/ComparisonReproduction.cs`). The engine
 * serialises camelCase with enum NAMES; dictionary keys are sent as written. The `JsonElement` members of the group,
 * capacity and stress DTOs are payloads written with `ReplayJson.Options` (camelCase, nulls OMITTED) — every member of
 * those payload interfaces is read defensively by `model/pi-author.ts` (an unreadable payload is unavailable, never
 * guessed). A field the console does not know yet is ignored; never rename one here without the engine.
 */

// ── Enums (`Domain/Enums/PortfolioIntelligenceAuthorEnums.cs`, stored as strings) ──

export type PortfolioPolicyStatus = 'Draft' | 'Frozen' | 'Shadow' | 'Applied' | 'Retired';
export type StrategyGroupKind =
  'RenamedDuplicate' | 'SharedEconomicRisk' | 'SharedLineage' | 'SharedOperational';
export type CapacityReserveReason =
  | 'DeliberateReserve'
  | 'InsufficientEvidence'
  | 'Liquidity'
  | 'ConflictingObjectives'
  | 'OperationalFailure';
export type CapacityReserveSource = 'Analysis' | 'Policy';
export type PortfolioStressRunStatus = 'Queued' | 'Running' | 'Completed' | 'Failed' | 'Refused';
export type PortfolioStressScenarioKind =
  | 'CorrelatedLosses'
  | 'SpreadWidening'
  | 'DelayedFills'
  | 'MissingPrices'
  | 'ReducedCapacity'
  | 'AccountRuleChange'
  | 'SimultaneousSignals';
export type PolicyDiagnosticSeverity = 'Error' | 'Warning' | 'Info';
/** `PolicyFieldType` (schema v1). */
export type PolicyFieldType =
  | 'String'
  | 'Integer'
  | 'Long'
  | 'Decimal'
  | 'Boolean'
  | 'DateTime'
  | 'Enum'
  | 'StringList'
  | 'DecimalList'
  | 'EnumList';

export const STRESS_SCENARIO_KINDS: readonly PortfolioStressScenarioKind[] = [
  'CorrelatedLosses',
  'SpreadWidening',
  'DelayedFills',
  'MissingPrices',
  'ReducedCapacity',
  'AccountRuleChange',
  'SimultaneousSignals',
];

export const CAPACITY_REASONS: readonly CapacityReserveReason[] = [
  'DeliberateReserve',
  'InsufficientEvidence',
  'Liquidity',
  'ConflictingObjectives',
  'OperationalFailure',
];

export const GROUP_KINDS: readonly StrategyGroupKind[] = [
  'RenamedDuplicate',
  'SharedLineage',
  'SharedEconomicRisk',
  'SharedOperational',
];

// ── Diagnostics, estimate, invalidation (`PolicyDocument.cs`, `PolicyDiff.cs`) ──

/** One finding: a stable code, the engine path, and the 1-based line / column of the node (UTF-16, like JS strings). */
export interface PolicyDiagnostic {
  severity: PolicyDiagnosticSeverity | string;
  code: string;
  message: string;
  path: string;
  line?: number | null;
  column?: number | null;
}

/** Bounded computation: what a comparison of this policy would run. */
export interface PolicyComputationEstimate {
  alternatives: number;
  costReruns: number;
  replays: number;
  maxReplays: number;
  members: number;
  windowDays: number;
}

/** "Which results this change invalidates": stages moved, what must be recomputed, comparisons / capacity affected. */
export interface PolicyInvalidation {
  changedStages: string[];
  recompute: string[];
  invalidatesComparisons: boolean;
  invalidatesCapacity: boolean;
}

// ── Visual model (`PolicyVisualModel.cs`) ──

export interface PolicyVisualField {
  name: string;
  type: PolicyFieldType | string;
  description: string;
  required: boolean;
  present: boolean;
  value: unknown;
  /** The written value, else the default (null when neither). */
  effective: unknown;
  /** False when the written value is not of the field's type: the field is then a SOURCE-ONLY node. */
  representable: boolean;
  problem: string | null;
  allowed: string[] | null;
  min: number | null;
  max: number | null;
}

export interface PolicyVisualNode {
  id: string;
  kind: string;
  key: string | null;
  parentId: string | null;
  path: string[];
  enginePath: string;
  present: boolean;
  line: number | null;
  fields: PolicyVisualField[];
  entryKind?: string | null;
  keyDescription?: string | null;
  maxEntries?: number | null;
}

/** Shown only as source: exact bytes, never rewritten by a visual edit (a `set` on one is refused). */
export interface PolicySourceOnlyNode {
  id: string;
  path: string[];
  enginePath: string;
  reason: string;
  text: string;
  offset: number;
  length: number;
  line: number;
}

export interface PolicyIdEntry {
  uid: string;
  key: string;
  index: number;
}

/** Stable ids of identifier-keyed entries across parses; the console keeps the latest and sends it back as received. */
export interface PolicyIdRegistry {
  counter: number;
  collections: Record<string, PolicyIdEntry[]>;
}

export interface JsonTextError {
  message: string;
  offset: number;
  line: number;
  column: number;
}

export interface PolicyVisualModel {
  sourceHash: string;
  syntaxError: JsonTextError | null;
  nodes: PolicyVisualNode[];
  sourceOnly: PolicySourceOnlyNode[];
  registry: PolicyIdRegistry;
  diagnostics: PolicyDiagnostic[];
  normalizedHash: string | null;
  normalized: string | null;
}

export type PolicyVisualOp = 'set' | 'unset' | 'add' | 'remove' | 'rename';

/** One visual edit; the engine turns each into ONE text-preserving splice. */
export interface PolicyVisualEdit {
  op: PolicyVisualOp;
  nodeId: string;
  field?: string | null;
  value?: unknown;
  key?: string | null;
  newKey?: string | null;
}

/** One splice: at `offset` (in the text after the previous splices) `removed` was replaced by `inserted`. */
export interface PolicyAppliedEdit {
  offset: number;
  removed: string;
  inserted: string;
}

export interface PolicyVisualApplyResult {
  applied: boolean;
  source: string;
  edits: PolicyAppliedEdit[];
  model: PolicyVisualModel;
  sourceOnlyPreserved: boolean;
  problems: string[];
}

export interface PolicyVisualApplyRequest {
  source: string;
  edits: PolicyVisualEdit[];
  registry?: PolicyIdRegistry | null;
}

// ── Policies API (`PortfolioPolicyApi.cs`) ──

export interface PortfolioPolicyDto {
  id: number;
  name: string;
  status: PortfolioPolicyStatus | string;
  tradingAccountId: number | null;
  portfolioBacktestRunId: number | null;
  accountObjectiveId: number | null;
  objectiveVersion: number | null;
  version: number;
  hash: string;
  forkOfPolicyId: number | null;
  forkOfVersion: number | null;
  createdBy: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  frozenAtUtc: string | null;
  retiredAtUtc: string | null;
  concurrencyStamp: number;
  /** Detail only. */
  sourceText?: string | null;
  documentJson?: string | null;
  stageHashes?: Record<string, string> | null;
  diagnostics?: PolicyDiagnostic[] | null;
  estimate?: PolicyComputationEstimate | null;
  visual?: PolicyVisualModel | null;
  savedComparisons: number;
  staleComparisons: number;
}

export interface InvalidatedComparison {
  comparisonId: number;
  savedFromVersion: number;
  stages: string[];
  reason: string;
}

export interface PortfolioPolicyRevisionDto {
  id: number;
  policyId: number;
  version: number;
  parentVersion: number | null;
  hash: string;
  changedStages: string[];
  /** The comparisons this revision made stale (`InvalidatedComparison[]` as stored), or null. */
  invalidated: InvalidatedComparison[] | null;
  statusAtSave: PortfolioPolicyStatus | string;
  reason: string | null;
  author: string;
  createdAtUtc: string;
  sourceText: string | null;
}

export interface PolicySaveResult {
  policyId: number;
  version: number;
  hash: string;
  status: PortfolioPolicyStatus | string;
  diagnostics: PolicyDiagnostic[];
  invalidation: PolicyInvalidation | null;
  invalidatedComparisons: InvalidatedComparison[];
  revisionWritten: boolean;
}

export interface CreatePolicyRequest {
  source: string;
  reason?: string | null;
  forkOfPolicyId?: number | null;
  forkOfVersion?: number | null;
}

export interface UpdatePolicyRequest {
  source?: string | null;
  /** Draft | Frozen | Retired (Shadow and Applied are never set by a save). */
  status?: 'Frozen' | 'Retired' | null;
  reason?: string | null;
  expectedVersion: number;
}

export interface PolicyListQuery {
  accountId?: number | null;
  status?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface PolicyFieldChange {
  field: string;
  from: unknown;
  to: unknown;
}

export interface PolicyNodeChange {
  id: string;
  kind: string;
  enginePath: string;
  /** `added`, `removed`, `changed` or `renamed from <key>`. */
  change: string;
  fields: PolicyFieldChange[];
}

export interface PolicySourceOnlyChange {
  id: string;
  enginePath: string;
  change: string;
  fromText: string | null;
  toText: string | null;
}

/** A hunk of the engine's line diff: 1-based lines; each line starts with ' ', '+' or '-'. */
export interface PolicyDiffHunk {
  fromLine: number;
  fromCount: number;
  toLine: number;
  toCount: number;
  lines: string[];
}

export interface PolicyDiffResult {
  nodes: PolicyNodeChange[];
  sourceOnly: PolicySourceOnlyChange[];
  hunks: PolicyDiffHunk[];
  invalidation: PolicyInvalidation | null;
  sameDocument: boolean;
}

export interface PolicyDiffDto {
  policyId: number;
  from: number;
  to: number;
  fromHash: string;
  toHash: string;
  diff: PolicyDiffResult;
  invalidated: InvalidatedComparison[];
  affectedSavedComparisons: number[];
}

export interface PolicyValidationRequest {
  source: string;
  registry?: PolicyIdRegistry | null;
  againstPolicyId?: number | null;
}

export interface PolicyValidationDto {
  valid: boolean;
  hash: string | null;
  canonical: string | null;
  stageHashes: Record<string, string> | null;
  estimate: PolicyComputationEstimate | null;
  diagnostics: PolicyDiagnostic[];
  visual: PolicyVisualModel;
  invalidationAgainstCurrent: PolicyInvalidation | null;
}

/** `GET policies/schema`: the schema v1 as data (`GetPolicySchemaQueryHandler.Describe`). */
export interface PolicySchemaField {
  name: string;
  type: PolicyFieldType | string;
  description: string;
  required: boolean;
  min: number | null;
  max: number | null;
  minExclusive: boolean;
  maxLength: number | null;
  maxItems: number | null;
  allowed: string[] | null;
  default: unknown;
}

export interface PolicySchemaObject {
  name: string;
  description: string;
  fields: PolicySchemaField[];
  objects: PolicySchemaObject[];
  entry?: PolicySchemaObject;
  entryKind?: string | null;
  keyPattern?: string | null;
  keyDescription?: string | null;
  maxEntries?: number | null;
}

// ── Dependencies (`Author/PortfolioAuthorApi.cs`, `Dependencies/DependencyDiscovery.cs`) ──

export interface DependencyEvidencePayload {
  kind: string;
  members?: string[];
  detail?: string;
  value?: number;
  numerator?: number;
  denominator?: number;
  threshold?: number;
}

export interface JointLossEpisodePayload {
  fromDay: string;
  toDay: string;
  members?: string[];
  loss?: number;
  /** `economic`, `feedOutage` or `executionDelay`. */
  cause?: string;
  causeDetail?: string;
  /** Currency → net direction (+1 long, −1 short) before the loss. */
  commonExposure?: Record<string, number>;
}

/** A stored group (`StrategyGroupDto`): members / evidence / split / sample as written by the discovery. */
export interface StrategyGroupDto {
  id: number;
  groupKey: string;
  kind: StrategyGroupKind | string;
  label: string;
  members: unknown;
  evidence: unknown;
  /** `{ condition, thresholds }`. */
  splitCondition: unknown;
  /** `{ note, sample }` (or null). */
  sample: unknown;
  provisional: boolean;
  episodeCount: number;
  windowFromUtc: string;
  windowToUtc: string;
  computedAtUtc: string;
  engineVersion: string;
}

/** A group in a fresh report (`DependencyGroup`). */
export interface DependencyGroupPayload {
  groupKey: string;
  kind: StrategyGroupKind | string;
  label: string;
  members: string[];
  evidence: DependencyEvidencePayload[];
  splitCondition: string;
  splitThresholds: Record<string, unknown>;
  provisional: boolean;
  episodeCount: number;
  sampleNote: string;
  sample: unknown;
}

export interface PairMeasuresPayload {
  a: string;
  b: string;
  lineage: string[];
  descriptorsDiffer: boolean;
  descriptorDifference: string | null;
  decisionsA: number;
  decisionsB: number;
  matchedDecisions: number;
  decisionOverlap: number;
  sharedCurrencies: string[];
  sessionSimilarity: number;
  sameVenue: boolean;
  sameFeed: boolean;
  losingDaysA: number;
  losingDaysB: number;
  jointLossDays: number;
  jointShare: number;
  dailyCorrelation: number | null;
}

export interface DependencyReport {
  engineVersion: string;
  windowFromUtc: string;
  windowToUtc: string;
  groups: DependencyGroupPayload[];
  pairs: PairMeasuresPayload[];
  episodes: JointLossEpisodePayload[];
  averageCorrelation: number | null;
  notes: string[];
}

export interface AccountGroupsDto {
  tradingAccountId: number;
  stored: boolean;
  computedAtUtc: string | null;
  groups: StrategyGroupDto[];
  report: DependencyReport | null;
}

// ── Capacity (`Author/PortfolioAuthorApi.cs`, `Capacity/CapacityAnalysis.cs`) ──

/** A stored reserve's evidence: `{ detail, opportunities, denominator, byReasonKey, sample }`. */
export interface CapacityEvidencePayload {
  detail?: string;
  opportunities?: number;
  denominator?: number;
  byReasonKey?: Record<string, number>;
  sample?: string[];
}

export interface CapacityReserveDto {
  id: number;
  reason: CapacityReserveReason | string;
  source: CapacityReserveSource | string;
  amount: number;
  units: string;
  strategyId: number | null;
  policyId: number | null;
  policyVersion: number | null;
  evidence: unknown;
  revisitEvidence: string;
  expiresAtUtc: string;
  expired: boolean;
  computedAtUtc: string;
}

export interface CapacityReserveItem {
  reason: CapacityReserveReason | string;
  source: CapacityReserveSource | string;
  amount: number;
  strategyId: number | null;
  policyId: number | null;
  policyVersion: number | null;
  detail: string;
  opportunities: number;
  denominator: number;
  byReasonKey: Record<string, number>;
  sample: string[];
  revisitEvidence: string;
  expiresAtUtc: string;
}

export interface CapacityReport {
  tradingAccountId: number;
  windowFromUtc: string;
  windowToUtc: string;
  opportunities: number;
  demand: number;
  used: number;
  unusedShare: number;
  reserves: CapacityReserveItem[];
  unclassifiedOpportunities: number;
  unclassifiedByReasonKey: Record<string, number>;
  unresolvedOpportunities: number;
  units: string;
  notAScore: string;
  notes: string[];
}

export interface AccountCapacityDto {
  tradingAccountId: number;
  stored: boolean;
  computedAtUtc: string | null;
  reserves: CapacityReserveDto[];
  report: CapacityReport | null;
  notAScore: string;
}

export interface AuthorWindowQuery {
  fresh?: boolean;
  fromUtc?: string | null;
  toUtc?: string | null;
}

// ── Stress laboratory (`Stress/StressLaboratory.cs`, `Stress/StressRunner.cs`) ──

/** One scenario and its parameters (unset parameters take the engine's documented defaults). */
export interface StressScenario {
  kind: PortfolioStressScenarioKind;
  name?: string | null;
  episodes?: number | null;
  lossR?: number | null;
  spreadMultiplier?: number | null;
  delayMinutes?: number | null;
  delaySlippagePips?: number | null;
  fromUtc?: string | null;
  toUtc?: string | null;
  capacityFactor?: number | null;
  maxDailyLossPct?: number | null;
  maxOverallLossPct?: number | null;
  trailing?: boolean | null;
  dailyResetTime?: string | null;
  clockZoneId?: string | null;
  bucketHours?: number | null;
}

export interface QueueStressRunRequest {
  comparisonId: number;
  scenarios: StressScenario[];
  idempotencyKey?: string | null;
}

export interface StressRunListQuery {
  comparisonId?: number | null;
  accountId?: number | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** FR-P03 statistic provenance of a stressed number (`StatisticDeclaration`). */
export interface StatisticDeclarationPayload {
  name?: string;
  population?: string;
  populationKind?: string;
  denominator?: string;
  units?: string;
  currency?: string;
  clock?: string;
  missingTreatment?: string;
  windowFromUtc?: string;
  windowToUtc?: string;
}

export interface StressAlternativeResultPayload {
  ordinal: number;
  label: string;
  role?: string;
  baselineNet?: number;
  stressedNet?: number;
  netChange?: number;
  baselineDrawdownPct?: number;
  stressedDrawdownPct?: number;
  taken?: number;
  refused?: number;
  refusalsByConstraint?: Record<string, number>;
  compliance?: string;
  informationViolations?: number;
  unknownOutcomes?: number;
  versusKeep?: number;
  beatsKeepUnstressed?: boolean;
  beatsKeepStressed?: boolean;
  provenance?: StatisticDeclarationPayload;
}

export interface StressScenarioResultPayload {
  scenario: string;
  kind: PortfolioStressScenarioKind | string;
  notes?: string[];
  affectedOpportunities?: number;
  dropped?: string[];
  alternatives?: StressAlternativeResultPayload[];
  rankFlips?: string[];
}

export interface StressReportPayload {
  version?: string;
  startStateDigest?: string;
  simulator?: string;
  scenarios?: StressScenarioResultPayload[];
  notes?: string[];
}

/** The run's `provenance` payload: one row per scenario × alternative. */
export interface StressProvenancePayload {
  scenario?: string;
  label?: string;
  provenance?: StatisticDeclarationPayload;
}

export interface PortfolioStressRunDto {
  id: number;
  comparisonId: number;
  tradingAccountId: number | null;
  portfolioBacktestRunId: number | null;
  policyId: number | null;
  policyVersion: number | null;
  status: PortfolioStressRunStatus | string;
  /** `{ scenarios: StressScenario[] }` as queued. */
  scenarios: unknown;
  startStateDigest: string | null;
  /** Detail only: `StressReport`. */
  result: unknown;
  /** Detail only: `StressProvenancePayload[]`. */
  provenance: unknown;
  trialCount: number;
  requestedByKind: string;
  queuedAtUtc: string;
  startedAtUtc: string | null;
  completedAtUtc: string | null;
  failureReason: string | null;
  attempts: number;
  elapsedMs: number | null;
  engineVersion: string | null;
}

// ── Diagnose before reallocating (`Diagnosis/DiagnosisPlaybook.cs`, `diagnosisJson`) ──

export interface DiagnosisFindingPayload {
  id: string;
  observation?: string;
  rivalExplanations?: string[];
  firstCheck?: string;
  observed?: boolean;
  subject?: string;
  supported?: string;
  evidence?: string;
  numbers?: Record<string, number>;
  blocksReallocation?: boolean;
  concerns?: string[];
}

export interface DiagnosisReportPayload {
  version?: string;
  ranBeforeProposals?: boolean;
  findings?: DiagnosisFindingPayload[];
  summary?: string;
}

// ── Reproduction (`Comparisons/ComparisonReproduction.cs`) ──

export interface ReproductionDifference {
  ordinal: number;
  label: string;
  storedNet: number | null;
  recomputedNet: number | null;
}

export interface ComparisonReproductionResult {
  comparisonId: number;
  reproduced: boolean;
  storedResultDigest: string | null;
  recomputedResultDigest: string | null;
  storedStartStateDigest: string | null;
  recomputedStartStateDigest: string | null;
  differences: ReproductionDifference[];
  policyHash: string | null;
  stale: boolean;
  staleReason: string | null;
  note: string;
}
