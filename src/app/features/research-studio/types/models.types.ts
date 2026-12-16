/**
 * Research Studio W5 DTOs — adapter catalogue, worker pool, searches, reproduction, significance, trial reports and
 * the champion comparison (engine `ResearchStudioModels.cs`, `Core/StudyAdapters.cs`, `Core/StudyReports.cs`,
 * `Core/StudySignificance.cs`, `Core/StudyReproduction.cs`, `Core/StudyStacking.cs`, `Core/TaskLearners.cs`).
 */
import type { LearnerParameterSpec, LearnerSpec } from '../research-studio.types';
import type { ExperimentLimits } from './governance.types';

export interface AdapterResources {
  device: string;
  timeComplexity: string;
  memoryComplexity: string;
  recommendedMaxFitRows: number;
  deterministic: boolean;
}

/** One architecture of the ONE adapter catalogue (studio or platform origin). */
export interface AdapterCapability {
  architecture: string;
  origin: string;
  estimatorName: string;
  version: string;
  description: string;
  taskTypes: string[];
  inputShape: string;
  maxWidth: number;
  requiresSequence: boolean;
  maxLookback: number | null;
  parameters: LearnerParameterSpec[];
  resources: AdapterResources;
  seedSupport: boolean;
  serialization: string;
  liveScoring: boolean;
  available: boolean;
  unavailableReason: string | null;
}

export interface WorkerPoolAdapter {
  architecture: string;
  available: boolean;
  workersAvailable: number;
  workersReporting: number;
  catalogVersions: string[];
  unavailableReason: string | null;
}

/** The catalogue as the research worker pool resolved it (each worker probe-fits every adapter). */
export interface WorkerPoolCapabilities {
  liveWorkers: number;
  newestReportUtc: string | null;
  staleAfterSeconds: number;
  adapters: WorkerPoolAdapter[];
  notes: string[];
}

/** `GET capabilities` with the W5 fields (the W7 `StudioCapabilities` is a subset). */
export interface StudioCapabilitiesW5 {
  schemaVersion: number;
  learners: LearnerSpec[];
  adapters?: AdapterCapability[] | null;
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
  /** W11c: bounds of proposals and schedules (`ExperimentLimitsDto`). */
  experimentLimits?: ExperimentLimits | null;
}

// ── Searches (GET runs/{id}/searches) ────────────────────────────────────────

export interface ResearchSearchProposal {
  fold: number;
  sequence: number;
  rung: number;
  parametersJson: string;
  resourceShare: number;
  score: number | null;
  status: string;
  error: string | null;
  elapsedMs: number;
  isWinner: boolean;
}

export interface ResearchSearchSession {
  id: number;
  candidateKey: string;
  featureSet: string;
  learnerId: string;
  learnerType: string;
  mode: string;
  budget: number;
  stoppingRule: string;
  objective: string;
  reportedWinnerJson: string | null;
  reportedWinnerRule: string;
  proposals: number;
  failedProposals: number;
  foldsJson: string;
  history: ResearchSearchProposal[];
}

/** Plan `estimates` (before any data is read). */
export interface SearchBudgetEstimate {
  learnerId: string;
  mode: string;
  choices: number;
  proposals: number;
  outerFolds: number;
  innerFolds: number;
  seeds: number;
  fits: number;
  note: string;
}

// ── Reproduction (POST runs/{id}/reproduce, GET runs/{id}/reproductions) ─────

export interface ReproductionTolerances {
  probability: number;
  metric: number;
  requireIdenticalModels: boolean;
}

/** Where the replay first differed: runtime → dataset → trials → folds → predictions → decisions → metrics. */
export interface ReproductionDivergence {
  stage: string;
  trialKey: string | null;
  fold: number | null;
  symbol: string | null;
  decisionTimeUtc: string | null;
  expected: string;
  actual: string;
  detail: string;
}

export interface ReproductionReport {
  status: string;
  tolerances: ReproductionTolerances;
  sourceRuntime: string | null;
  replayRuntime: string;
  trialsCompared: number;
  foldsCompared: number;
  rowsCompared: number;
  rowsMatched: number;
  decisionsCompared: number;
  decisionsMatched: number;
  maxRawDifference: number;
  maxCalibratedDifference: number;
  maxMetricDifference: number;
  modelDigestMismatches: number;
  firstDivergence: ReproductionDivergence | null;
  notes: string[];
}

export interface ResearchReproductionReport {
  id: number;
  sourceRunId: number;
  reproductionRunId: number;
  /** `Matched` | `Diverged` (or the run's pending state). */
  status: string;
  firstDivergenceStage: string | null;
  sourceWorkerId: string | null;
  replayWorkerId: string | null;
  sameWorkerProcess: boolean;
  createdAtUtc: string;
  report: ReproductionReport | null;
  /**
   * Review fix (2026-12-16): `source` (the asked run is the one reproduced) or `reproduction` (the asked run IS the
   * reproduction). Absent on older answers (= source).
   */
  role?: 'source' | 'reproduction' | string;
  /** The reproduction run's status (Queued / Running / Completed / Failed / Cancelled). */
  reproductionRunState?: string | null;
  /** Why a reproduction run produced no report (its failure), when `status` is `NotProduced`. */
  errorMessage?: string | null;
}

/** Realtime `researchStudioReproduction` (engine `ResearchStudioReproductionEvent`): a tickle, the report is re-read. */
export interface ResearchStudioReproductionEvent {
  id?: string;
  tenantId?: number;
  eventId?: number;
  dedupeKey?: string;
  kind?: string;
  studyId: number | null;
  reproductionRunId: number | null;
  sourceRunId: number | null;
  status: string | null;
  firstDivergenceStage: string | null;
  rowsCompared: number | null;
  rowsMatched: number | null;
  atUtc?: string;
  summary: string;
}

export interface ReproduceRequest {
  idempotencyKey: string;
  probabilityTolerance?: number | null;
  metricTolerance?: number | null;
  requireIdenticalModels?: boolean | null;
}

// ── Significance (GET runs/{id}/significance) ────────────────────────────────

export interface TrialSignificance {
  key: string;
  trades: number;
  sharpePerTrade: number | null;
  skewness: number | null;
  kurtosis: number | null;
  trialsN: number;
  sharpeVariance: number | null;
  expectedMaxSharpe: number | null;
  probabilisticSharpe: number | null;
  deflatedSharpe: number | null;
}

export interface ComparisonSignificance {
  learnerId: string;
  controlSet: string;
  candidateSet: string;
  rows: number;
  pooledDelta: number | null;
  pValue: number | null;
  holmAdjustedP: number | null;
  adjustedCiLow: number | null;
  adjustedCiHigh: number | null;
  significantAfterAdjustment: boolean;
}

export interface SignificanceReport {
  trialsN: number;
  trialsNSource: string;
  comparisonFamily: number;
  alpha: number;
  trials: TrialSignificance[];
  comparisons: ComparisonSignificance[];
  method: string;
}

// ── Champion (GET trials/{id}/champion) ──────────────────────────────────────

export interface ChampionComparison {
  available: boolean;
  reason: string | null;
  championModelId: number | null;
  symbol: string;
  timeframe: string;
  matchedDecisions: number;
  studioBrier: number | null;
  championBrier: number | null;
  brierDelta: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  outcome: string;
  note: string;
}

// ── Trial reports (TrialMetrics.report) ──────────────────────────────────────

export interface ThresholdPoint {
  threshold: number;
  accepted: number;
  truePositives: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  acceptedNetR: number;
}

export interface SliceMetrics {
  /** `instrument` | `volatility` | `regime` | `session`. */
  dimension: string;
  slice: string;
  n: number;
  positives: number;
  baseRate: number | null;
  brier: number | null;
  auc: number | null;
  brierSkill: number | null;
  meanNetR: number | null;
  accepted: number;
  acceptedNetR: number;
  regressionMae: number | null;
  regressionBias: number | null;
  unavailable: string | null;
}

export interface RegressionMetrics {
  n: number;
  signedBias: number | null;
  mae: number | null;
  rmse: number | null;
  r2: number | null;
  correlation: number | null;
}

export interface RankingReport {
  groups: number;
  meanSpearman: number | null;
  topHitRate: number | null;
  turnover: number | null;
  topMeanNetR: number | null;
  bottomMeanNetR: number | null;
}

export interface EconomicsReport {
  policy: string;
  opportunities: number;
  trades: number;
  netR: number;
  expectancy: number | null;
  maxDrawdownR: number;
  turnoverPer100Bars: number;
  exposure: number;
  timeInMarket: number;
  meanHoldingBars: number | null;
  fillAssumption: string;
}

export interface CostStressPoint {
  scenario: string;
  extraPips: number;
  trades: number;
  netR: number;
  expectancy: number | null;
  rowsWithoutRisk: number;
}

export interface DelayPoint {
  delayBars: number;
  trades: number;
  netR: number;
  expectancy: number | null;
  tradesWithoutDelayedLabel: number;
}

export interface MissingBarsPoint {
  dropShare: number;
  draws: number;
  meanNetR: number;
  p05NetR: number;
  p95NetR: number;
}

export interface ThresholdSensitivityPoint {
  threshold: number;
  trades: number;
  netR: number;
  expectancy: number | null;
}

export interface FoldDecayPoint {
  fold: number;
  testStartUtc: string;
  rows: number;
  brierSkill: number | null;
  netR: number;
  trades: number;
}

export interface RollingPoint {
  fromUtc: string;
  toUtc: string;
  rows: number;
  brierSkill: number | null;
}

export interface DecayReport {
  folds: FoldDecayPoint[];
  skillSlopePerFold: number | null;
  skillSlopeTStat: number | null;
  netRSlopePerFold: number | null;
  rollingWindowRows: number;
  rolling: RollingPoint[];
}

export interface BootstrapEconomics {
  resamples: number;
  blockTrades: number;
  trades: number;
  netRLow: number | null;
  netRHigh: number | null;
  expectancyLow: number | null;
  expectancyHigh: number | null;
  probabilityNetRNotPositive: number | null;
}

export interface TrialReport {
  task: string;
  thresholds: ThresholdPoint[];
  slices: SliceMetrics[];
  regimeSource: string;
  volatilitySource: string;
  regression: RegressionMetrics | null;
  ranking: RankingReport | null;
  model: EconomicsReport;
  takeAll: EconomicsReport;
  costStress: CostStressPoint[];
  delayedEntry: DelayPoint[];
  missingBars: MissingBarsPoint[];
  thresholdSensitivity: ThresholdSensitivityPoint[];
  decay: DecayReport;
  bootstrap: BootstrapEconomics;
  notes: string[];
}

// ── Value tasks (TrialMetrics.task) and stacking (TrialMetrics.stacking) ─────

export interface LinearCalibrator {
  a: number;
  b: number;
  identity: boolean;
  reason: string | null;
}

export interface TaskFoldMetrics {
  fold: number;
  n: number;
  trainMean: number;
  rmse: number | null;
  skill: number | null;
  spearman: number | null;
  calibrator: LinearCalibrator;
}

export interface RankingMetrics {
  crossSections: number;
  meanIc: number | null;
  icStd: number | null;
  icTStat: number | null;
  icPositiveShare: number | null;
  meanNdcgAt1: number | null;
  topMinusBottomNetR: number | null;
  topMinusBottomCiLow: number | null;
  topMinusBottomCiHigh: number | null;
  cohortSplitExcluded: number;
}

export interface TaskTrialMetrics {
  taskType: string;
  n: number;
  rmse: number | null;
  mae: number | null;
  r2: number | null;
  baselineMse: number | null;
  skill: number | null;
  pearson: number | null;
  spearman: number | null;
  directionalAccuracy: number | null;
  ranking: RankingMetrics | null;
  folds: TaskFoldMetrics[];
  note: string;
}

export interface StackingFoldReport {
  fold: number;
  fitRows: number;
  innerFolds: number;
  oofRows: number;
  excludedRows: number;
  memberModelDigests: string[];
  metaWeights: number[];
  metaIntercept: number;
  fallback: string | null;
}

export interface StackingReport {
  id: string;
  featureSet: string;
  members: string[];
  memberTrialKeys: string[];
  missingMemberRule: string;
  alignment: string;
  blendRule: string;
  folds: StackingFoldReport[];
}
