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
  bundleHash: string;
  runtimeContract: string;
  effectiveFromUtc: string | null;
  effectiveToUtc: string | null;
  predecessorRevisionId: number | null;
  /** The full qualification record (JSON as the engine wrote it). */
  qualification: QualificationRecord | null;
  replicaSummary: unknown;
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

/** The record the engine writes for each qualification attempt (`binding.staged` / `qualificationRefused` / `held`). */
export interface QualificationRecord {
  phase?: string;
  releaseId?: number;
  trialId?: number;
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
  strategies?: QualificationStrategy[];
  refusals?: string[];
  [extra: string]: unknown;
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

/** `GET bindings/{id}/evidence?releaseId=&phase=` (read-only preview of the gates). */
export interface BindingEvidencePreview {
  shadow: ShadowReport | null;
  paper: PaperReport | null;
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
