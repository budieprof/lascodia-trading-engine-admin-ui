/**
 * Research Studio DTOs (engine `ResearchStudio/ResearchStudioContracts.cs`, routes under
 * `/research-studio`). Private studies: Pine features → barrier target → chronological folds →
 * private fits → comparison on identical rows. Nothing here can change a platform model or trading state.
 */

import type {
  AblationResult,
  CostScenarioResult,
  StreamInputsReport,
  StudioTiming,
  StudyDataReport,
} from './types/data.types';
import type {
  AdapterCapability,
  LinearCalibrator,
  ReproductionReport,
  SearchBudgetEstimate,
  SignificanceReport,
  StackingReport,
  TaskTrialMetrics,
  TrialReport,
  WorkerPoolCapabilities,
} from './types/models.types';
import type { StudyAccess } from './types/governance.types';

export type DiagnosticSeverity = 'Error' | 'Warning' | 'Info';

export interface StudyDiagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  /** JSON path (`$.target.horizonBars`) or `features.pine`. */
  path: string;
  line?: number | null;
  column?: number | null;
}

export interface ResearchStudySummary {
  id: number;
  name: string;
  description: string | null;
  symbol: string | null;
  timeframe: string | null;
  latestRevisionNumber: number;
  isArchived: boolean;
  createdBy: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  /** Every run the caller can see — every kind and status (= `GET studies/{id}/runs`). */
  runCount: number;
  /** Review fix (2026-12-16): `runCount` by kind and by status; absent on old answers. */
  runCounts?: ResearchStudyRunCounts | null;
  trialCount: number;
  lastRunStatus: string | null;
  lastRunQueuedAtUtc: string | null;
  /** W8: `Private` studies are visible to their owner, recipients of a share and research managers only. */
  visibility?: 'Organisation' | 'Private' | string;
  ownerAdminUserId?: number | null;
  /** Review fix: the owner's display name (DisplayName ?? Username, never e-mail); absent on old answers. */
  ownerDisplayName?: string | null;
  /** W11c: the study's own quarantine and how many open rows hold it or its descendants. */
  quarantineId?: number | null;
  quarantineReason?: string | null;
  openQuarantineCount?: number;
  quarantineStatus?: StudyQuarantineStatus;
}

/** Engine `ResearchStudyRunCountsDto` (studies list). */
export interface ResearchStudyRunCounts {
  development: number;
  finalEvaluation: number;
  reproduction: number;
  queued: number;
  running: number;
  completed: number;
  failed: number;
  cancelled: number;
}

/** Engine `StudyQuarantineStatus`. */
export type StudyQuarantineStatus = 'Quarantined' | 'PartiallyQuarantined' | 'Clear' | string;

export interface ResearchStudyRevisionSummary {
  id: number;
  revisionNumber: number;
  parentRevisionId: number | null;
  contentHash: string;
  note: string | null;
  createdBy: string;
  createdAtUtc: string;
}

export interface ResearchStudyDetail {
  id: number;
  name: string;
  description: string | null;
  draftStudyJson: string;
  draftFeatureSource: string;
  draftVersion: number;
  latestRevisionNumber: number;
  forkedFromStudyId: number | null;
  forkedFromRevisionId: number | null;
  isArchived: boolean;
  createdBy: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  revisions: ResearchStudyRevisionSummary[];
  trialCount: number;
  /** W8 governance (absent on older engines). */
  visibility?: 'Organisation' | 'Private' | string;
  ownerAdminUserId?: number | null;
  /** Review fix: the owner's display name (DisplayName ?? Username, never e-mail); absent on old answers. */
  ownerDisplayName?: string | null;
  /** The caller's access: `Shared` = read-only recipient (no writes, runs, forks, releases or grants). */
  access?: StudyAccess | null;
  quarantineId?: number | null;
  quarantineReason?: string | null;
  openQuarantineCount?: number;
  quarantineStatus?: StudyQuarantineStatus;
}

export interface ResearchStudyRevision {
  id: number;
  researchStudyId: number;
  revisionNumber: number;
  parentRevisionId: number | null;
  studyJson: string;
  featureSource: string;
  contentHash: string;
  stages: StageHashes | null;
  note: string | null;
  createdBy: string;
  createdAtUtc: string;
}

export interface StageHashes {
  dataset: string;
  features: string;
  target: string;
  validation: string;
  learners: string;
  evaluation: string;
}

export interface FoldWindow {
  index: number;
  fitStartUtc: string;
  calibrationStartUtc: string;
  testStartUtc: string;
  testEndUtc: string;
}

export interface StudyPlan {
  folds: FoldWindow[];
  candidates: number;
  outerFits: number;
  baselineFits: number;
  calibrationFits: number;
  developmentCutoffUtc: string;
  loadFromUtc: string;
  stages: StageHashes;
  /** W5: choices × folds × inner folds × seeds per searched learner, before any data is read. */
  estimates?: SearchBudgetEstimate[] | null;
}

export interface InvalidationReport {
  changedStages: string[];
  recompute: string[];
  requiresFits: boolean;
}

export interface StudyValidation {
  valid: boolean;
  diagnostics: StudyDiagnostic[];
  featureOutputs: string[];
  plan: StudyPlan | null;
  invalidation: InvalidationReport | null;
  compareToRevisionNumber: number | null;
  reusableCandidates: string[];
  /** W10 §5: server time against the budget; over budget → keep the previous result with a stale badge. */
  timing?: StudioTiming | null;
  /** Engine 2026-12-23: when the server finished computing this answer (the as-of shown). */
  computedAtUtc?: string | null;
}

export interface DatasetSummary {
  symbol: string;
  timeframe: string;
  warmupBarsLoaded: number;
  decisionBars: number;
  firstBarUtc: string | null;
  lastBarUtc: string | null;
  developmentCutoffUtc: string;
  gaps: number;
  weekendGaps: number;
  contentHash: string;
}

export interface FeatureCoverage {
  output: string;
  present: number;
  missing: number;
  mean: number | null;
  std: number | null;
  min: number | null;
  max: number | null;
}

export interface LabelSummary {
  outcomes: Record<string, number>;
  labelled: number;
  eventRate: number | null;
  meanNetR: number | null;
}

export interface StudyPreview {
  /** Engine 2026-12-23: when the server finished computing this preview (the as-of shown). */
  computedAtUtc?: string | null;
  /** First bar the feature program ran over (warm-up included) — pass to target-preview so values agree (review fix). */
  historyFromUtc?: string | null;
  /** Load start of every series of this preview. */
  dataFromUtc?: string | null;
  /** Echo of the request's draft version (engine W2): a late answer for an older draft is dropped. */
  draftVersion?: number | null;
  /** Echo of the request's sequence number: only the newest request's answer is shown. */
  sequence?: number | null;
  /** Roadmap S1: the study's SAVED draft version when this preview was computed. */
  currentDraftVersion?: number | null;
  /** Roadmap S1: the request named an older draft version than the saved one — a recovered editor discards this answer. */
  stale?: boolean;
  /**
   * Roadmap S1 (diagnose a missing feed): the preview window's data readings — the primary feed's coverage with the longest
   * missing intervals by date, each declared context feed's alignment and coverage, side inputs.
   */
  inputs?: StreamInputsReport | null;
  /** W10 §5: server time against the budget; over budget → the console shows the asynchronous-preview notice. */
  timing?: StudioTiming | null;
  valid: boolean;
  diagnostics: StudyDiagnostic[];
  dataset: DatasetSummary | null;
  times: string[];
  open: number[];
  high: number[];
  low: number[];
  close: number[];
  features: Record<string, (number | null)[]>;
  outcomes: string[];
  netR: (number | null)[];
  coverage: FeatureCoverage[];
  labels: LabelSummary | null;
  truncated: boolean;
  note: string | null;
}

export interface ProbabilityMetrics {
  n: number;
  positives: number;
  baseRate: number | null;
  brier: number | null;
  logLoss: number | null;
  auc: number | null;
  baselineBrier: number | null;
  brierSkill: number | null;
}

export interface CalibrationBin {
  lower: number;
  upper: number;
  n: number;
  meanPredicted: number | null;
  observedRate: number | null;
}

export interface PairedDelta {
  folds: number;
  foldsImproved: number;
  meanFoldDelta: number | null;
  pooledDelta: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  blockBars: number;
  resamples: number;
}

export interface ComparisonResult {
  learnerId: string;
  controlSet: string;
  candidateSet: string;
  brierDelta: PairedDelta;
}

export interface PolicyResult {
  policy: string;
  opportunities: number;
  trades: number;
  wins: number;
  netR: number;
  netRPerTrade: number;
  netRPerOpportunity: number;
  maxDrawdownR: number;
  acceptanceRate: number;
}

export interface RandomControlResult {
  draws: number;
  meanNetR: number;
  p05NetR: number;
  p95NetR: number;
  shareAtLeastModel: number;
}

export interface ReplayResult {
  threshold: number;
  model: PolicyResult;
  takeAll: PolicyResult;
  idle: PolicyResult;
  randomMatched: RandomControlResult;
  gainVsTakeAll: number;
  gainVsRandomMean: number;
  gainVsIdle: number;
  changedDecisionIndexes: number[];
}

export interface FoldExclusions {
  fitPurged: number;
  calibrationPurged: number;
  calibrationEmbargoed: number;
  testEmbargoed: number;
  unlabelled: number;
}

export interface PlattCalibrator {
  a: number;
  b: number;
  identity: boolean;
  reason: string | null;
}

export interface FoldResult {
  window: FoldWindow;
  fitRows: number;
  calibrationRows: number;
  testRows: number;
  exclusions: FoldExclusions;
  latestFitResolutionUtc: string | null;
  latestCalibrationResolutionUtc: string | null;
  trainingEventRate: number;
  calibrator: PlattCalibrator;
  rawMetrics: ProbabilityMetrics;
  calibratedMetrics: ProbabilityMetrics;
  fitKey: string;
  /** W4/W5: value tasks' linear recalibration, the fold's preprocessing and model digests. */
  recalibration?: LinearCalibrator | null;
  preprocessDigest?: string | null;
  modelDigest?: string | null;
}

export interface TrialMetrics {
  columns: string[];
  folds: FoldResult[];
  pooled: ProbabilityMetrics;
  calibration: CalibrationBin[];
  replay: ReplayResult;
  /** W4/W5 value tasks (regression / ranking). */
  task?: TaskTrialMetrics | null;
  /** W5 report: slices, economics, robustness, decay, bootstrap. */
  report?: TrialReport | null;
  /** W5 stacking ensemble report. */
  stacking?: StackingReport | null;
}

export interface ResearchStudyTrial {
  id: number;
  researchStudyRunId: number;
  revisionNumber: number;
  key: string;
  featureSet: string;
  learnerId: string;
  learnerType: string;
  trialKey: string;
  reused: boolean;
  pooledBrier: number | null;
  pooledBrierSkill: number | null;
  testRows: number;
  createdAtUtc: string;
  metrics: TrialMetrics | null;
}

export interface StudyRunSummary {
  dataset: DatasetSummary;
  features: FeatureCoverage[];
  usableRowsCommon: number;
  usableRowsPerSet: Record<string, number>;
  labels: LabelSummary;
  foldWindows: FoldWindow[];
  comparisons: ComparisonResult[];
  stages: StageHashes;
  fitsExecuted: number;
  fitsReused: number;
  warnings: string[];
  /** Bounded-search families (S8): size and best/worst skill of each searched learner, with a selection-bias note. */
  searches?: SearchFamilyResult[] | null;
  /** Event studies (exploratory, development data): the move after marked bars against every other decision bar. */
  eventStudies?: EventStudyResult[] | null;
  /** Further symbols of a pooled (multi-asset) study, each with its own dataset summary; `dataset` is the primary. */
  pooledDatasets?: DatasetSummary[] | null;
  /** W3: per-stream identity, coverage, side inputs, context alignment, costs and the data key. */
  data?: StudyDataReport | null;
  /** W4: paired deltas of `<base>-minus-<col>` variants. */
  ablations?: AblationResult[] | null;
  /** W3: evaluation cost scenarios (stored scores re-walked, no refit). */
  costScenarios?: CostScenarioResult[] | null;
  taskType?: string | null;
  stacking?: StackingReport[] | null;
  /** W5: deflated Sharpe, Holm-adjusted p-values and intervals (at run time; recompute with GET significance). */
  significance?: SignificanceReport | null;
  runtime?: string | null;
  regimeSource?: string | null;
  estimates?: SearchBudgetEstimate[] | null;
  /** W5: set on a Reproduction run. */
  reproduction?: ReproductionReport | null;
}

/** One horizon of an event study (engine `Core/EventStudy.cs`); moves are net R in ATRs. */
export interface EventHorizonResult {
  horizon: number;
  events: number;
  clusters: number;
  eventMeanR: number | null;
  eventHitRate: number | null;
  others: number;
  otherMeanR: number | null;
  otherHitRate: number | null;
  /** Event mean − other mean. */
  delta: number | null;
  /** Cluster-bootstrap 95% interval of the delta (null below 5 clusters). */
  ciLow: number | null;
  ciHigh: number | null;
}

export interface EventStudyResult {
  id: string;
  /** The feature-program output that marks events. */
  event: string;
  side: 'long' | 'short' | string;
  /** Only the first bar of a run of non-zero values counts. */
  onset: boolean;
  horizons: EventHorizonResult[];
  note: string;
}

/** One searched learner's family of variants (engine `Core/StudyAdvanced.cs`). */
export interface SearchFamilyResult {
  featureSet: string;
  learnerId: string;
  variants: number;
  bestKey: string | null;
  bestBrierSkill: number | null;
  worstBrierSkill: number | null;
  note: string;
}

export type RunStatus = 'Queued' | 'Running' | 'Completed' | 'Failed' | 'Cancelled';

export interface ResearchStudyRun {
  id: number;
  researchStudyId: number;
  researchStudyRevisionId: number;
  revisionNumber: number;
  kind: 'Development' | 'FinalEvaluation' | 'Reproduction' | string;
  researchHoldoutEvaluationId: number | null;
  status: RunStatus;
  stage: string;
  progressDone: number;
  progressTotal: number;
  progressMessage: string | null;
  queuedBy: string;
  queuedAtUtc: string;
  startedAtUtc: string | null;
  completedAtUtc: string | null;
  cancelRequestedAtUtc: string | null;
  attempt: number;
  errorCode: string | null;
  errorMessage: string | null;
  fitsExecuted: number;
  fitsReused: number;
  /** W10/W11c: the admission estimate stored at submission. */
  admission?: StudioAdmissionEstimate | null;
  /** W10/W11c: what the FINAL attempt used (absent on expired runs: no attempt finished). */
  resourceUsage?: StudioResourceUsage | null;
  summary: StudyRunSummary | null;
  /** W11c: what a list row needs (the runs list carries no full summary). */
  listSummary?: ResearchRunListSummary | null;
  trials: ResearchStudyTrial[];
  /** W11a: fine-grained state (`queued → leased → preparing → fitting → evaluating → publishing → completed`, …). */
  state?: string;
  attempts?: ResearchStudyRunAttempt[] | null;
}

export interface StudioAdmissionEstimate {
  outerFits: number;
  candidates: number;
  folds: number;
  estimatedBars: number;
  featureColumns: number;
  estimatedSeconds: number;
  estimatedMemoryMb: number;
  basis: string;
  secondsPerFitObserved: number | null;
  samplesObserved: number;
  queuedAhead: number;
  estimatedAtUtc: string;
  /**
   * Review fix (2026-12-16): how `estimatedMemoryMb` was obtained — `p90 of N completed runs` (measured peaks) or `prior`.
   * Absent / null on estimates stored before memory was estimated from measurements.
   */
  memoryBasis?: string | null;
  /** The worker's working set before a run starts (MB): measured p90, else the prior. */
  memoryBaselineMb?: number | null;
  /** MB one million row-cells add to the peak: measured p90, else the prior. */
  memoryMbPerMillionCells?: number | null;
  /** Row-cells this plan holds (bars × (feature columns + 10 working series + candidates)). */
  memoryCells?: number | null;
  /** Completed runs the memory estimate was measured from (0 = the prior). */
  memorySamplesObserved?: number | null;
}

export interface StudioResourceUsage {
  outcome: string;
  attempt: number;
  worker: string;
  slot: number;
  slotLimit: number;
  runningTrainingAtClaim: number;
  queueWaitSeconds: number;
  wallSeconds: number;
  cpuSeconds: number;
  allocatedMb: number;
  peakWorkingSetMb: number;
  fitsExecuted: number;
  fitsReused: number;
  estimatedSeconds: number | null;
  actualOverEstimate: number | null;
  estimatedMemoryMb: number | null;
  cancellationMilliseconds: number | null;
  traceId: string;
  finishedAtUtc: string;
  /** Review fix: the worker's working set when the execution started (MB) — the baseline the run's memory sits on. */
  workingSetAtStartMb?: number | null;
  /** Review fix: peak working set ÷ the admission's memory estimate (memory's "actual ÷ estimate"). */
  memoryActualOverEstimate?: number | null;
}

export interface ResearchRunListSummary {
  taskType: string | null;
  trials: number;
  bestTrialKey: string | null;
  bestTrialId: number | null;
  bestBrierSkill: number | null;
  bestPooledBrier: number | null;
  usableRowsCommon: number | null;
  labelledRows: number | null;
  eventRate: number | null;
  comparisons: number;
  warnings: number;
  dataKey: string | null;
  streams: { symbol: string; barsContentHash: string | null; inputsDigest: string | null }[];
  ablations: {
    baseSet: string;
    variantSet: string;
    dropped: string;
    learnerId: string;
    rows: number;
    baseSkill: number | null;
    variantSkill: number | null;
  }[];
  ablationVariantSets: string[];
  estimatedSeconds: number | null;
  wallSeconds: number | null;
  cpuSeconds: number | null;
  peakWorkingSetMb: number | null;
  /** Review fix: the admission's memory estimate (MB) and peak ÷ that estimate. */
  estimatedMemoryMb?: number | null;
  memoryActualOverEstimate?: number | null;
  /** W11a state (same as the run's `state`). */
  state?: string;
  attemptCount?: number;
  /** Attempts that ended without finishing (lease lost / expired): they record no resource use. */
  attemptsLost?: number;
  /** Wall time across every attempt, lost ones included. */
  allAttemptsWallSeconds?: number | null;
  /** The attempt the run's `resourceUsage` belongs to (the one that finished it); null when there is none. */
  usageAttempt?: number | null;
}

export interface ResearchStudyRunAttempt {
  attempt: number;
  cause: string;
  workerId: string;
  state: string;
  outcome: string;
  claimedAtUtc: string;
  preparingAtUtc: string | null;
  fittingAtUtc: string | null;
  evaluatingAtUtc: string | null;
  publishingAtUtc: string | null;
  endedAtUtc: string | null;
  lastHeartbeatAtUtc: string | null;
  heartbeats: number;
  fitsExecuted: number | null;
  fitsReused: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  durationSeconds: number | null;
}

export interface PredictionRow {
  decisionIndex: number;
  decisionTimeUtc: string;
  fold: number;
  raw: number;
  calibrated: number;
  label: number;
  netR: number;
  resolveIndex: number;
  outcome: string;
  /** The row's symbol in a pooled study (absent for a single-instrument study). */
  symbol?: string | null;
  /** W4 value tasks: the typed target value of the row. */
  target?: number | null;
}

export interface TrialPredictions {
  trialId: number;
  key: string;
  total: number;
  rows: PredictionRow[];
}

export interface LearnerParameterSpec {
  name: string;
  type: string;
  default: number;
  min: number;
  max: number;
  description: string;
}

export interface LearnerSpec {
  type: string;
  description: string;
  parameters: LearnerParameterSpec[];
}

export interface StudioCapabilities {
  schemaVersion: number;
  learners: LearnerSpec[];
  /** W5: the ONE adapter catalogue (studio + platform architectures, with unavailable reasons). */
  adapters?: AdapterCapability[] | null;
  /** W5: the catalogue as resolved on the live research worker pool. */
  workerPool?: WorkerPoolCapabilities | null;
  taskTypes?: string[] | null;
  validationTypes?: string[] | null;
  searchModes?: string[] | null;
  timeframes: string[];
  targetTypes: string[];
  templateStudyJson: string;
  templateFeatureSource: string;
  maxPreviewBars: number;
  maxRunBars: number;
  maxActiveRunsPerTenant: number;
  runWorkerEnabled: boolean;
  notes: string[];
}

export interface StudyDraftRequest {
  draftVersion: number;
  name?: string;
  description?: string | null;
  studyJson: string;
  featureSource: string;
}

export interface HoldoutVerdict {
  window: FoldWindow;
  candidateKey: string;
  controlKey: string | null;
  candidate: ProbabilityMetrics | null;
  control: ProbabilityMetrics | null;
  comparison: ComparisonResult | null;
  candidateReplay: ReplayResult | null;
  testRows: number;
  warnings: string[];
}

export type HoldoutStatus = 'Reserved' | 'Running' | 'Completed' | 'Failed';

/**
 * One reservation of the study FAMILY's holdout on this study's symbol/timeframe (`GET studies/{id}/holdouts`, engine
 * `ResearchHoldoutDto`). Re-review B2: the console offers no evaluation when one overlaps the selected revision's window
 * (`model/final-evaluation.ts`).
 */
export interface ResearchHoldout {
  id: number;
  /** The study that reserved it (may be another study of the family; = `researchStudyId`). */
  studyId: number;
  /** The reserving study's revision (organisation-wide id; label it by `revisionNumber`). */
  revisionId: number;
  /** The evaluated candidate's trial key (= `candidateKey`). */
  candidate: string;
  /** Completed or Failed: the single evaluation has an outcome (spent for the whole family). */
  spent: boolean;
  /** Reserved or Running: reserved irreversibly and still being evaluated. */
  inProgress?: boolean;
  /** True when it belongs to the requested study itself. */
  isThisStudy?: boolean;
  createdBy: string;
  createdAtUtc: string;
  /** When the evaluation recorded its outcome; null while in progress. */
  completedAtUtc: string | null;
  researchStudyId: number;
  lineageRootId: number;
  revisionNumber: number;
  symbol: string;
  timeframe: string;
  holdoutFromUtc: string;
  holdoutToExclusiveUtc: string;
  candidateKey: string;
  controlKey: string | null;
  protocolHash: string;
  status: HoldoutStatus;
  reservedBy: string;
  reservedAtUtc: string;
  consumedAtUtc: string | null;
  errorMessage: string | null;
  runId: number | null;
  result: HoldoutVerdict | null;
}

// ── Releases (S7; engine `ResearchStudio/ResearchStudioReleases.cs`, `Core/ResearchRelease.cs`) ──

export type ReleaseStatus =
  | 'Building'
  | 'Validated'
  | 'Shadow'
  | 'Paper'
  | 'Released'
  | 'Superseded'
  | 'RolledBack'
  | 'Withdrawn'
  | 'Rejected';

/** Targets `POST releases/{id}/transition` accepts. */
export type ReleaseTarget = 'Shadow' | 'Paper' | 'Released' | 'Withdrawn';

export interface ReleaseTransition {
  from: string;
  to: string;
  atUtc: string;
  by: string;
  reason: string | null;
}

/** Forward evidence: recorded decisions, coverage and (once resolved) live probability quality. */
export interface ReleaseScoreStats {
  decisions: number;
  scored: number;
  abstained: number;
  coverage: number | null;
  resolved: number;
  baseRate: number | null;
  brier: number | null;
  meanCalibrated: number | null;
  firstDecisionUtc: string | null;
  lastDecisionUtc: string | null;
  byPhase: Record<string, number>;
}

export interface ParityReport {
  passed: boolean;
  reloadVectors: number;
  reloadMaxAbsDiff: number;
  windowChecks: number;
  windowMismatches: number;
  windowMaxAbsDiff: number;
  liveWindowBars: number;
  problems: string[];
}

export interface ReleaseProtocol {
  fitStartUtc: string;
  calibrationStartUtc: string;
  trainingCutoffUtc: string;
  fitRows: number;
  calibrationRows: number;
  seed: number;
  cutoffRule: string;
  trialKey: string;
  revisionContentHash: string;
}

export interface ResearchRelease {
  id: number;
  researchStudyId: number;
  trialId: number;
  revisionNumber: number;
  candidateKey: string;
  symbol: string;
  timeframe: string;
  status: ReleaseStatus;
  statusReason: string | null;
  trainingCutoffUtc: string;
  bundleHash: string | null;
  parity: ParityReport | null;
  protocol: ReleaseProtocol | null;
  predecessorReleaseId: number | null;
  history: ReleaseTransition[];
  createdBy: string;
  createdAtUtc: string;
  shadowStartedAtUtc: string | null;
  paperStartedAtUtc: string | null;
  releasedAtUtc: string | null;
  endedAtUtc: string | null;
  /** Edit token: send as `expectedVersion`; a stale one is refused (`-11`). */
  version: number;
  scores: ReleaseScoreStats | null;
  /** The Pine call a strategy uses to read this release. */
  pineUsage: string;
  nextStepRequirements: string[];
  /**
   * Review fix: the release's next forward transition with every check `POST releases/{id}/transition` performs, computed
   * by the same engine code that refuses — absent on old answers (then `nextStepRequirements` is read).
   */
  transitionGates?: ReleaseTransitionGate[];
}

/** Engine `ReleaseTransitionGate`: a forward transition and whether every check it performs is met now. */
export interface ReleaseTransitionGate {
  target: 'Shadow' | 'Paper' | 'Released' | string;
  met: boolean;
  requirements: ReleaseGateRequirement[];
}

/**
 * Engine `ReleaseGateRequirement`: met = actual ≥ required (a null actual — nothing recorded yet — counts as 0). A refusal
 * that is not a number (a quarantine) is listed only while it applies, as unit `ratio`, actual 0, required 1, met false.
 */
export interface ReleaseGateRequirement {
  key: string;
  label: string;
  actual: number | null;
  required: number;
  unit: 'decisions' | 'ratio' | 'days' | string;
  met: boolean;
}

export interface ResearchModelScore {
  decisionTimeUtc: string;
  computedAtUtc: string;
  raw: number | null;
  calibrated: number | null;
  abstainReason: string | null;
  source: string;
  phase: string;
  label: number | null;
  netR: number | null;
  resolvedAtUtc: string | null;
  /** Engine score quality flags (`Late`, `ShortHistory`, `FeatureNa`, `BarGap`; W11c sends them on release scores). */
  qualityFlags: string[];
  inferenceDelayMilliseconds?: number | null;
  expiresAtUtc?: string | null;
  featureAvailableAtUtc?: string | null;
  featuresAvailable?: number | null;
}

// ── Trial census and imported ledgers (engine `ResearchStudio/ResearchStudioLedgers.cs`) ──

export interface ImportLedgerRequest {
  name: string;
  description?: string | null;
  csv: string;
}

export interface ResearchLedgerFamily {
  family: string;
  trials: number;
  bestTrades: number | null;
  bestTStat: number | null;
}

export interface ResearchLedger {
  id: number;
  name: string;
  description: string | null;
  format: string;
  rowCount: number;
  contentHash: string;
  importedBy: string;
  importedAtUtc: string;
  families: ResearchLedgerFamily[];
}

/** The organisation's trial census: the minimum N behind any multiple-testing claim. */
export interface ResearchTrialCensus {
  studioTrials: number;
  studioSearchVariants: number;
  importedTrials: number;
  families: number;
  ledgers: ResearchLedger[];
  note: string;
}

// ── Managed notebooks (S9; engine `ResearchStudio/ResearchStudioNotebooks.cs`) ──

export type NotebookStatus =
  'Requested' | 'Starting' | 'Running' | 'Stopping' | 'Stopped' | 'Expired' | 'Failed';

export interface NotebookSession {
  id: number;
  researchStudyId: number | null;
  status: NotebookStatus | string;
  requestedBy: string;
  image: string;
  cpuLimit: number;
  memoryMb: number;
  requestedAtUtc: string;
  expiresAtUtc: string;
  startedAtUtc: string | null;
  endedAtUtc: string | null;
  stopReason: string | null;
  /** Gateway URL WITHOUT the access token (the token was shown once, at the request). */
  url: string | null;
}

/** `POST notebooks` answer: the access token is shown once and never again. */
export interface RequestedNotebook {
  id: number;
  accessToken: string;
  expiresAtUtc: string;
  /** The full URL (token included) once the kernel runs; null when the server has no gateway URL. */
  urlWhenRunning: string | null;
}

export interface RequestNotebookBody {
  studyId?: number | null;
  /** Lifetime in minutes (the engine clamps to 10…its maximum; omitted = the maximum). */
  minutes?: number | null;
}

// ── Preview request (engine `PreviewResearchStudyQuery`) ──

export interface StudyPreviewRequest {
  studyJson: string;
  featureSource: string;
  /** Window start (clamped by the engine into the development range); omitted = the dataset start. */
  fromUtc?: string | null;
  maxBars?: number | null;
  /** The editor's draft version and request sequence, echoed back so a late answer never overwrites a newer one. */
  draftVersion?: number | null;
  sequence?: number | null;
}

// ── Audit history (engine `ResearchStudioAudit.cs`, W2) ──

/** Stable kinds of the append-only history (`ResearchStudyEventKinds`). Unknown kinds are shown verbatim. */
export type ResearchStudyEventKind =
  | 'study.created'
  | 'study.draftSaved'
  | 'revision.frozen'
  | 'study.forked'
  | 'study.archived'
  | 'study.restored'
  | 'run.queued'
  | 'run.started'
  | 'run.completed'
  | 'run.failed'
  | 'run.cancelRequested'
  | 'run.cancelled'
  | 'holdout.reserved'
  | 'holdout.read'
  | 'holdout.completed'
  | 'holdout.failed'
  | 'data.exported'
  | 'release.created'
  | 'release.built'
  | 'release.transitioned'
  | 'release.rolledBack'
  | 'ledger.imported'
  | 'notebook.requested'
  | 'notebook.started'
  | 'notebook.stopRequested'
  | 'notebook.ended';

export interface ResearchStudyEvent {
  id: number;
  studyId: number | null;
  kind: ResearchStudyEventKind | string;
  subjectType: string;
  subjectId: number | null;
  actor: string;
  atUtc: string;
  summary: string;
  details: Record<string, unknown> | null;
}

/** A page of history in order; continue with `after = nextAfter` while `more`. */
export interface ResearchStudyEventPage {
  events: ResearchStudyEvent[];
  nextAfter: number | null;
  more: boolean;
}

/** SignalR `researchStudioActivity` (engine `ResearchStudioActivityIntegrationEvent`): a tickle, the row is durable. */
export interface ResearchStudioActivity {
  tenantId: number;
  studyId: number | null;
  eventId: number;
  kind: string;
  subjectType: string;
  subjectId: number | null;
  summary: string;
  atUtc: string;
}

// ── Preflight (engine `ResearchStudioPreflight.cs`, W2) ──

export interface PreflightData {
  symbol: string;
  timeframe: string;
  barsAvailable: number;
  firstBarUtc: string | null;
  lastBarUtc: string | null;
  /** At least warm-up + 100 closed bars before the development cutoff. */
  enough: boolean;
}

export interface ResearchPreflight {
  revisionId: number;
  revisionNumber: number;
  plan: StudyPlan;
  data: PreflightData[];
  holdoutReserved: boolean;
  holdoutSpent: boolean;
  activeRunsInOrganisation: number;
  maxActiveRuns: number;
  estimatedSecondsPerFit: number | null;
  estimatedSeconds: number | null;
  refusals: string[];
  /** Pass on submit: the run is refused if the plan or its data changed, or the digest expired (15 min). */
  planDigest: string;
  expiresAtUtc: string;
}

// ── Compare any two trials (engine `CompareResearchTrialsQuery`, W2) ──

export interface TrialComparison {
  controlTrialId: number;
  controlKey: string;
  candidateTrialId: number;
  candidateKey: string;
  commonRows: number;
  controlOnlyRows: number;
  candidateOnlyRows: number;
  control: ProbabilityMetrics;
  candidate: ProbabilityMetrics;
  brierDelta: PairedDelta;
  note: string;
}
