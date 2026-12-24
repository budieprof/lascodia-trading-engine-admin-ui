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
  /** The raw actor (unchanged). */
  author: string;
  /**
   * DisplayName ?? username of a member of this organisation — never an e-mail; null when not a person of this
   * organisation (contract §11). Absent from an older engine: show `author`.
   */
  authorDisplayName?: string | null;
  authorKind?: 'person' | 'service' | 'account' | 'system' | 'other' | string | null;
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
  unclassified?: UnclassifiedRefusal[] | null;
  classificationVersion?: string | null;
}

/** One refusal the engine could not classify, with why (`UnclassifiedRefusal`, `pi-capacity-classification/1`). */
export interface UnclassifiedRefusal {
  opportunityId: string;
  strategyId: number | null;
  stage: string;
  reasonKey: string | null;
  normalisedKey: string | null;
  decisionAtUtc: string;
  why: string;
}

/** The stored analysis header (`CapacityAnalysisDto`, engine 5727b9b3d). */
export interface CapacityAnalysisDto {
  id: number;
  computationKey: string;
  classificationVersion: string;
  opportunities: number;
  demand: number;
  used: number;
  unusedShare: number;
  units: string;
  unclassifiedOpportunities: number;
  unclassifiedByReasonKey: Record<string, number>;
  unclassifiedTruncated: boolean;
  unresolvedOpportunities: number;
  notes: string[];
  windowFromUtc: string;
  windowToUtc: string;
  computedAtUtc: string;
}

export interface AccountCapacityDto {
  tradingAccountId: number;
  stored: boolean;
  computedAtUtc: string | null;
  reserves: CapacityReserveDto[];
  report: CapacityReport | null;
  notAScore: string;
  /** Stored reads only; null for a set stored before the header existed (or an older engine). */
  analysis?: CapacityAnalysisDto | null;
  /** The stored analysis's (or the fresh report's) unclassified refusals; at most 10,000 (`unclassifiedTruncated`). */
  unclassified?: UnclassifiedRefusal[] | null;
  /** Complete even when the list is truncated. */
  unclassifiedOpportunities?: number | null;
  unclassifiedTruncated?: boolean | null;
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
  /** Roadmap P2: every stressed fill is hypothetical (recorded = 0 by construction). */
  recordedFills?: number;
  hypotheticalFills?: number;
  /** PI-3: the simulator behind this row's baseline and stressed paths (`StoredPrediction` | `ReExecution` | `Mixed`). */
  simulator?: string;
}

/**
 * `StressScenarioSimulation` (PI-3 stress re-simulation, final on feat/ri 16180fd31). `mode`: `ReSimulated` | `StoredStream` |
 * `NoBarSource` (a fallback for want of a bar source is its own mode; the reason text is kept).
 */
export interface StressScenarioSimulationPayload {
  ordinal: number;
  scenario: string;
  kind: PortfolioStressScenarioKind | string;
  mode: string;
  reason?: string | null;
  engineChanges?: string[];
}

/** `PortfolioStressSimulationMode`. */
export type StressSimulationMode = 'StoredStream' | 'ReSimulated' | 'Mixed' | 'NoBarSource';

export interface StressScenarioResultPayload {
  scenario: string;
  kind: PortfolioStressScenarioKind | string;
  notes?: string[];
  affectedOpportunities?: number;
  dropped?: string[];
  alternatives?: StressAlternativeResultPayload[];
  rankFlips?: string[];
  /** Engine 5727b9b3d: the scenario's binding constraint (same as `bindingConstraints[].binding`). */
  binding?: StressScenarioBinding | null;
  /** PI-3 (feat/pi-p2): re-simulated on the comparison's replay engine or replayed on the stored stream, and why. */
  simulation?: StressScenarioSimulationPayload | null;
}

// ── Stress-run detail (engine 5727b9b3d, "Stress runs and capacity detail — console contract") ──

/** `StressConstraint`. */
export type StressConstraint =
  | 'None'
  | 'ScenarioNoQuote'
  | 'ScenarioFillMissed'
  | 'InformationUnavailable'
  | 'InvalidOpportunity'
  | 'AccountRuleBreached'
  | 'AccountRuleTradingWindow'
  | 'MaxConcurrentPositions'
  | 'MaxPositionsPerSymbol'
  | 'CurrencyExposure'
  | 'BelowMinLot'
  | 'MaxOpenRisk'
  | 'Margin'
  | 'Other';

export interface StressInstrument {
  symbol: string;
  timeframe: string;
  outcomeFamily: string;
  opportunities: number;
}

export interface StressFreshnessBucket {
  periodStartUtc: string;
  outcomeFamily: string;
  state: string;
  trialCount: number;
}

export interface StressFreshnessLook {
  symbol: string;
  timeframe: string;
  outcomeFamily: string;
  fromUtc: string;
  toUtc: string;
  purpose: string;
  plannedTrials: number;
  allowed: boolean;
  verdict: string | null;
  policyMode: string;
  enforced: boolean;
  wouldRefuse: boolean;
  refusalCode: string | null;
  reason: string | null;
  inheritedTrialCount: number;
  newlyTouchedBuckets: number;
  buckets: StressFreshnessBucket[];
}

export interface StressFreshnessRecord {
  version: string;
  purpose: string;
  /** `Enforce` | `ReportOnly`. */
  policyMode: string;
  enforced: boolean;
  allowed: boolean;
  /** Worst of the looks: `Untouched` | `DevelopmentUsed` | `Spent` | null. */
  verdict: string | null;
  plannedTrials: number;
  judgedAtUtc: string;
  looks: StressFreshnessLook[];
  reused: string[];
  /** The first refused look ("EURUSD H1"), or null. */
  refusedBy: string | null;
}

export interface StressExposureEntry {
  producerKey: string;
  producerKind: string;
  actorKind: string;
  actorId: string;
  symbol: string;
  timeframe: string;
  fromUtc: string;
  toUtc: string;
  outcomeFamily: string;
  trialCount: number;
  outcomesVisible: boolean;
  purpose: string;
  occurredAtUtc: string;
  sourceRef: string | null;
  ledgerExposureId: number | null;
  ledgerRecordedAtUtc: string | null;
  /** Resolved on read: `Recorded` | `Pending` | `NotStaged`. */
  ledgerState: string;
}

export interface StressExposureRecord {
  version: string;
  producerKind: string;
  keys: string[];
  trialCount: number;
  trialRule: string;
  scenarios: number;
  alternatives: number;
  instruments: StressInstrument[];
  staged: boolean;
  stagedCount: number;
  outboxIds: number[];
  entries: StressExposureEntry[];
  dropped: { producerKey: string; problem: string }[];
  note: string | null;
}

export interface StressBindingEvent {
  seq: number | null;
  atUtc: string;
  opportunityId: string;
  memberKey: string | null;
  symbol: string | null;
  detail: string | null;
  holders: string[];
  openPositions: number | null;
  maxPositions: number | null;
  openRisk: number | null;
  openRiskLimit: number | null;
  marginUsed: number | null;
  marginLimit: number | null;
  equity: number | null;
  triggeringRule: string | null;
}

export interface StressConstraintCount {
  constraint: StressConstraint | string;
  constraintKey: string;
  family: string;
  precedence: number;
  stressed: number;
  unstressed: number;
  change: number;
  offered: number;
  unstressedOffered: number;
  share: number;
  unstressedShare: number;
  firstEvent: StressBindingEvent | null;
}

export interface StressAlternativeBinding {
  ordinal: number;
  label: string;
  constraint: StressConstraint | string;
  constraintKey: string | null;
  family: string | null;
  binds: boolean;
  introducedByStress: boolean;
  refusals: number;
  unstressedRefusals: number;
  offered: number;
  unstressedOffered: number;
  share: number;
  taken: number;
  firstEvent: StressBindingEvent | null;
  firstUnstressedEvent: StressBindingEvent | null;
  runnerUp: string | null;
  tieBreak: string | null;
  counts: StressConstraintCount[];
  why: string;
}

export interface StressScenarioBinding {
  ruleVersion: string;
  rule: string;
  constraint: StressConstraint | string;
  constraintKey: string | null;
  family: string | null;
  binds: boolean;
  refusals: number;
  unstressedRefusals: number;
  offered: number;
  share: number;
  boundAlternatives: number[];
  firstEvent: StressBindingEvent | null;
  firstEventAlternative: number | null;
  tieBreak: string | null;
  counts: StressConstraintCount[];
  alternatives: StressAlternativeBinding[];
  why: string;
}

export interface StressScenarioBindingEntry {
  ordinal: number;
  scenario: string;
  kind: PortfolioStressScenarioKind | string;
  binding: StressScenarioBinding;
}

export interface StressReportPayload {
  version?: string;
  startStateDigest?: string;
  simulator?: string;
  scenarios?: StressScenarioResultPayload[];
  notes?: string[];
  /** PI-3 (feat/pi-p2): `StressSimulationRecord` — how the run simulated, with the fallback reason. */
  simulation?: {
    version?: string;
    mode?: StressSimulationMode | string;
    comparisonSimulator?: string;
    reason?: string | null;
    scenarios?: StressScenarioSimulationPayload[];
  } | null;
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
  /** Engine 5727b9b3d (null on older runs, or a run refused before its inputs resolved): the run's stream. Also on list rows. */
  instruments?: StressInstrument[] | null;
  /** The exact producer keys charged (null = nothing charged). Also on list rows. */
  exposureKeys?: string[] | null;
  /** Detail only: every RI freshness verdict of the run. */
  freshness?: StressFreshnessRecord | null;
  /** Detail only: the exposure-ledger entries charged, each with its ledger state. */
  exposure?: StressExposureRecord | null;
  /** Detail only: per scenario, the deterministic binding constraint (`pi-stress-binding/1`). */
  bindingConstraints?: StressScenarioBindingEntry[] | null;
  /** PI-3: `ReSimulated` | `StoredStream` | `Mixed` | `NoBarSource` (every scenario lacked a bar source); null before the run completes. */
  simulationMode?: StressSimulationMode | string | null;
  /** Why the stored-stream fallback was used (whole run or the scenarios that fell back); null when none did. */
  simulationReason?: string | null;
  /** Detail only: per scenario, re-simulated or stored stream, why, and what the re-simulation changed on the engine. */
  simulation?: StressScenarioSimulationPayload[] | null;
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
