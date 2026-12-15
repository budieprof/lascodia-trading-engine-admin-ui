/**
 * Research Studio DTOs (engine `ResearchStudio/ResearchStudioContracts.cs`, routes under
 * `/research-studio`). Private studies: Pine features → barrier target → chronological folds →
 * private fits → comparison on identical rows. Nothing here can change a platform model or trading state.
 */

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
  runCount: number;
  trialCount: number;
  lastRunStatus: string | null;
  lastRunQueuedAtUtc: string | null;
}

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
}

export interface TrialMetrics {
  columns: string[];
  folds: FoldResult[];
  pooled: ProbabilityMetrics;
  calibration: CalibrationBin[];
  replay: ReplayResult;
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
}

export type RunStatus = 'Queued' | 'Running' | 'Completed' | 'Failed' | 'Cancelled';

export interface ResearchStudyRun {
  id: number;
  researchStudyId: number;
  researchStudyRevisionId: number;
  revisionNumber: number;
  kind: 'Development' | 'FinalEvaluation';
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
  summary: StudyRunSummary | null;
  trials: ResearchStudyTrial[];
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

export interface ResearchHoldout {
  id: number;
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
