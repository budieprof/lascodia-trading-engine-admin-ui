/**
 * Research Studio W6 DTOs — versioned model bindings, promotion candidates, qualification (shadow/paper gates),
 * replica-checked switches, rollback, decision records with score quality flags, the inspector and alias checks
 * (engine `ResearchStudioBindings.cs`, `BindingEvidence.cs`). A binding never activates a strategy.
 */
import type { ParityReport, ReleaseProtocol } from '../research-studio.types';

export type BindingUsage = 'Optional' | 'Required' | 'DisplayOnly';
export type BindingPhase = 'Paper' | 'Live';

/** Engine `ReplicaStateDto`: one process that must load a staged revision before the switch. */
export interface ReplicaState {
  processKey: string;
  role: string;
  hostName: string;
  /** `Loaded` | `Failed` | `Pending` | … (engine words). */
  state: string;
  loadedBundleHash: string | null;
  loadMilliseconds: number | null;
  error: string | null;
  reportedAtUtc: string | null;
  lastSeenAtUtc: string | null;
}

export interface BindingRevision {
  id: number;
  revisionNumber: number;
  phase: BindingPhase | string;
  /** `Qualification` | `Rollback`. */
  kind: string;
  /** `Staged` | `Active` | `Superseded` | `RolledBack` | `Failed` | … */
  status: string;
  releaseId: number;
  trialId: number;
  /** Engine 2026-12-23: the release's study, study revision and the run that fitted the trial (absent on older engines). */
  studyId?: number | null;
  studyRevisionId?: number | null;
  studyRevisionNumber?: number | null;
  runId?: number | null;
  bundleHash: string;
  runtimeContract: string;
  effectiveFromUtc: string | null;
  effectiveToUtc: string | null;
  predecessorRevisionId: number | null;
  /** The full qualification record (JSON as the engine wrote it). */
  qualification: QualificationRecord | null;
  /** W11c typed: who was expected to load the bundle, what each reported, and the outcome. */
  replicaSummary: BindingReplicaSummary | null;
  reason: string | null;
  createdBy: string;
  createdAtUtc: string;
  stageDeadlineUtc: string | null;
  resolvedAtUtc: string | null;
  replicas: ReplicaState[];
}

export interface ResearchBinding {
  id: number;
  alias: string;
  /** What a Pine strategy writes: `binding:<alias>`. */
  pineAlias: string;
  strategyId: number | null;
  /** Engine 2026-12-23: an organisation-scope binding (every strategy reads it unless it has its own of the alias). */
  isOrganisationScope?: boolean;
  /** Engine 2026-12-23: the study of the model it serves now (effective Live, else Paper); null while nothing serves. */
  studyId?: number | null;
  /**
   * Engine 2026-12-23, only on `GET bindings?strategyId=`: whether that strategy READS this binding (its own, or an
   * organisation binding it has no own binding of the alias for). Null/absent without a strategy filter.
   */
  readByStrategy?: boolean | null;
  /** `org` or `strategy:<id>`. */
  scope: string;
  symbol: string;
  timeframe: string;
  targetKey: string;
  outputs: Record<string, string>;
  usage: BindingUsage | string;
  decisionThreshold: number;
  description: string | null;
  isArchived: boolean;
  /** Edit token: send as `expectedVersion`. */
  version: number;
  createdBy: string;
  createdAtUtc: string;
  activePaper: BindingRevision | null;
  activeLive: BindingRevision | null;
  revisions: BindingRevision[];
  replicas: ReplicaState[];
}

export interface CreateBindingRequest {
  alias: string;
  strategyId?: number | null;
  trialId: number;
  symbol?: string | null;
  usage: BindingUsage;
  outputs?: Record<string, string> | null;
  decisionThreshold?: number | null;
  description?: string | null;
}

export interface UpdateBindingRequest {
  expectedVersion: number;
  usage?: BindingUsage | null;
  decisionThreshold?: number | null;
  description?: string | null;
  outputs?: Record<string, string> | null;
  archive?: boolean | null;
}

// ── Candidates (POST candidates, GET candidates/{id}) ───────────────────────

export interface FeatureBounds {
  min: number;
  max: number;
  mean: number;
}

export interface ReleaseDigests {
  featureManifest: string;
  model: string;
  calibrator: string;
}

/** A frozen release's promotion record: what it is, what it was evaluated on, and what is still unmet. */
export interface ResearchCandidate {
  releaseId: number;
  trialId: number;
  studyId: number;
  revisionNumber: number;
  candidateKey: string;
  symbol: string;
  timeframe: string;
  status: string;
  bundleHash: string | null;
  digests: ReleaseDigests | null;
  runtimeContract: string | null;
  featureContract: unknown;
  model: unknown;
  evaluationScope: unknown;
  costs: unknown;
  accountAssumptions: string;
  observedBounds: Record<string, FeatureBounds> | null;
  /**
   * Gaps round 2: the unit of each `observedBounds` column — the study definition's `features.metadata.{name}.unit`,
   * else the current feature-catalogue entry of that output, else the explicit `unknown` (never guessed). Absent from an
   * older engine.
   */
  observedBoundUnits?: Record<string, string> | null;
  strategySources: unknown[];
  parity: ParityReport | null;
  protocol: ReleaseProtocol | null;
  knownLimitations: string[];
  unmetRequirements: string[];
}

export interface CreateCandidateRequest {
  trialId: number;
  symbol?: string | null;
  bindingId?: number | null;
}

// ── Qualification (POST bindings/{id}/qualify) ──────────────────────────────

export interface ChampionDecisionComparison {
  /** `binding` (the binding's effective revision) or `none`. */
  kind: string;
  revisionId: number | null;
  releaseId: number | null;
  matched: number;
  candidateOnly: number;
  championOnly: number;
  disagreement: number | null;
  meanAbsoluteDelta: number | null;
  matchedResolved: number;
  candidateBrier: number | null;
  championBrier: number | null;
  beatsChampion: boolean | null;
}

export interface PlatformComparison {
  modelId: number;
  predictions: number;
  matched: number;
  unmatched: number;
  agreement: number | null;
  note: string;
}

export interface ShadowReport {
  releaseId: number;
  fromUtc: string | null;
  toUtc: string;
  decisions: number;
  scored: number;
  coverage: number | null;
  late: number;
  lateFraction: number | null;
  inferenceP50Ms: number | null;
  inferenceP95Ms: number | null;
  psi: number | null;
  psiReference: string;
  resolved: number;
  meanPredicted: number | null;
  observedRate: number | null;
  calibrationDrift: number | null;
  brier: number | null;
  champion: ChampionDecisionComparison;
  platform: PlatformComparison | null;
  /** `Pass` or the engine's refusal word. */
  verdict: string;
  problems: string[];
}

export interface PaperReport {
  revisionIds: number[];
  fromUtc: string | null;
  days: number;
  decisions: number;
  scored: number;
  coverage: number | null;
  entriesAttempted: number;
  entriesRefused: number;
  modelAbstentions: number;
  fills: number;
  protectedFills: number;
  closedTrades: number;
  netPnL: number | null;
  strategies: number[];
  executionAssumptions: string;
  verdict: string;
  problems: string[];
}

export interface QualificationStrategy {
  strategyId: number;
  name: string;
  stage: string;
  status: string;
  latestGateEvaluation: {
    strategyId: number;
    id: number;
    passed: boolean;
    backtestRunId: number | null;
  } | null;
  evidence: string;
}

/**
 * Engine `BindingQualificationRecord` (W11c, typed): the record of a qualification attempt (`kind: qualification` —
 * `binding.staged` / `qualificationRefused` / `held`) or of a rollback revision (`kind: rollback`, with the revision it
 * rolled back, the revision it restores and that revision's own qualification). Pre-W11 rows without `kind` are qualifications.
 */
export interface QualificationRecord {
  kind?: 'qualification' | 'rollback' | string;
  phase?: string | null;
  releaseId?: number;
  trialId?: number;
  /** The trial's display key (e.g. `candidate/linear`) when the answer names it. */
  trialKey?: string | null;
  bundleHash?: string | null;
  runtimeContract?: string;
  digests?: ReleaseDigests | null;
  reason?: string;
  actor?: string;
  atUtc?: string;
  policy?: string | null;
  platformLifecycle?: { action: string; championRevisionId: number | null } | null;
  shadow?: ShadowReport | null;
  paper?: PaperReport | null;
  strategies?: QualificationStrategy[] | null;
  refusals?: string[] | null;
  /** Rollback revisions only. */
  rolledBackRevisionId?: number | null;
  restoresRevisionId?: number | null;
  restoredQualification?: QualificationRecord | null;
}

/** Engine `BindingReplicaSummary`: the replica check of one revision. */
export interface BindingReplicaSummary {
  expected: { processKey: string; role: string; hostName: string; lastSeenAtUtc: string | null }[];
  reports: {
    processKey: string;
    role: string;
    hostName: string;
    state: string;
    loadedBundleHash: string | null;
    loadMilliseconds: number | null;
    maxVectorDifference: number | null;
    error: string | null;
    reportedAtUtc: string;
  }[];
  /** e.g. `Switched`, `Failed`, `TimedOut` (engine words). */
  outcome: string;
}

export interface BindingQualification {
  revisionId: number | null;
  /** `Staged` | `Refused` | `Held`. */
  status: string;
  phase: string;
  qualification: QualificationRecord | null;
  expectedReplicas: ReplicaState[];
}

export interface QualifyRequest {
  releaseId: number;
  phase: BindingPhase;
  expectedVersion: number;
  reason: string;
  /** `Auto` (default) or `HoldForReview` (engine `MLTrainingPromotionPolicy`). */
  promotionPolicy?: 'Auto' | 'HoldForReview' | null;
}

/** `GET bindings/{id}/evidence?releaseId=&phase=` (engine `BindingEvidencePreviewDto`, read-only preview of the gates). */
export interface BindingEvidencePreview {
  bindingId: number;
  releaseId: number;
  phase: string;
  evaluatedAtUtc: string;
  shadow: ShadowReport;
  paper: PaperReport | null;
  /** Whether a qualification now would pass the evidence gates (contract and lifecycle checks are the qualify call's). */
  wouldPass: boolean;
  problems: string[];
  /** Review fix (absent on old answers): the release's trial (id, display key, content key), bundle and status. */
  trialId?: number;
  trialKey?: string;
  trialContentKey?: string | null;
  /** Null while the release is still Building or was Rejected. */
  bundleHash?: string | null;
  releaseStatus?: string;
  symbol?: string;
  timeframe?: string;
  /** Shadow decisions the gate counted (= `shadow.decisions`). */
  shadowDecisions?: number;
  /** Paper decisions the gate counted (null for the Paper phase, which has no paper gate). */
  paperDecisions?: number | null;
  /** False when the release has recorded no decision yet in any gated phase. */
  hasDecisions?: boolean;
}

// ── Rollback (POST bindings/{id}/rollback) ───────────────────────────────────

export interface BindingRollback {
  rolledBackRevisionId: number;
  restoredRevisionId: number | null;
  restoredReleaseId: number | null;
  message: string;
  replicas: ReplicaState[];
}

// ── Decisions + score records (GET bindings/{id}/decisions) ─────────────────

/** Engine score quality flags (`ResearchModelScore.QualityFlags`). */
export type ScoreQualityFlag = 'Late' | 'ShortHistory' | 'FeatureNa' | 'BarGap';

export interface ScoreRecord {
  tenantId: number;
  releaseId: number;
  decisionTimeUtc: string;
  computedAtUtc: string;
  raw: number | null;
  calibrated: number | null;
  abstainReason: string | null;
  source: string;
  phase: string;
  feedKey: string | null;
  featureManifestDigest: string | null;
  modelDigest: string | null;
  calibratorDigest: string | null;
  trainingRef: string | null;
  trainingCutoffUtc: string | null;
  labelCutoffUtc: string | null;
  featureAvailableAtUtc: string | null;
  featuresAvailable: number | null;
  scoreAvailableAtUtc: string;
  inferenceMilliseconds: number | null;
  inferenceDelayMilliseconds: number | null;
  expiresAtUtc: string | null;
  qualityFlags: (ScoreQualityFlag | string)[];
  label: number | null;
  netR: number | null;
}

export interface BindingDecision {
  id: number;
  strategyId: number;
  alias: string;
  mode: string;
  decisionTimeUtc: string;
  bindingRevisionId: number | null;
  releaseId: number | null;
  calibrated: number | null;
  raw: number | null;
  missingReason: string | null;
  required: boolean;
  entriesAttempted: number;
  entriesRefused: number;
  refusalReason: string | null;
  recordedAtUtc: string;
  score: ScoreRecord | null;
  /** Engine 2026-12-23: the study and run of the release the decision read (absent on older engines). */
  studyId?: number | null;
  runId?: number | null;
}

// ── Inspector (GET bindings/{id}/inspector) ──────────────────────────────────

export interface BindingInspector {
  bindingId: number;
  pineAlias: string;
  usage: string;
  usageMeaning: string;
  outputs: Record<string, string>;
  outputMeanings: Record<string, string>;
  /** `lascodia.ml.confidence` = max(p, 1 − p): the engine's definition, shown verbatim. */
  confidenceDefinition: string;
  estimator: string;
  calibration: string;
  decisionThreshold: number;
  calibrationWindowEce: number | null;
  calibrationWindowBrier: number | null;
  calibrationRows: number | null;
  liveResolved: number;
  liveEce: number | null;
  coverage: Record<string, number | null>;
  effectiveLive: BindingRevision | null;
  effectivePaper: BindingRevision | null;
  availabilityRule: string;
}

// ── Alias preflight (POST aliases/check) ─────────────────────────────────────

export interface AliasResolution {
  alias: string;
  kind: string;
  resolved: boolean;
  refusal: string | null;
  description: string | null;
  required: boolean;
  outputs: string[];
  scoredBars: number;
}

export interface AliasCheck {
  valid: boolean;
  problems: string[];
  aliases: AliasResolution[];
  identityKey: string | null;
  identityComponents: string[];
}

export interface AliasCheckRequest {
  source: string;
  symbol: string;
  timeframe: string;
  strategyId?: number | null;
}

// ── Releasable candidates (GET bindings/{id}/candidates, engine 2026-12-23) ─────────

/** One release as a candidate for a binding: the phases it may be qualified for, or why it may not be. */
export interface BindingCandidateRow {
  releaseId: number;
  studyId: number;
  studyName: string;
  revisionId: number;
  revisionNumber: number;
  runId: number;
  trialId: number;
  learnerId: string;
  candidateKey: string;
  symbol: string;
  timeframe: string;
  status: string;
  bundleHash: string | null;
  parityPassed: boolean;
  /** `Paper` / `Live`: the phases a qualification may be asked for (the evidence gates still decide). */
  qualifiesFor: string[];
  /** Phases this release already serves on the binding. */
  servingPhases: string[];
  /** Why no qualification may be asked for; null when it may. */
  refusal: string | null;
  createdAtUtc: string;
}

export interface BindingCandidates {
  bindingId: number;
  alias: string;
  symbol: string;
  timeframe: string;
  targetKey: string;
  taskType: string;
  candidates: BindingCandidateRow[];
  considered: number;
  truncated: boolean;
  computedAtUtc: string;
}
