/**
 * Research Studio W8/W9 DTOs — sharing and visibility, data-use policy and dataset rights, quarantine review,
 * exports/reports with per-part rights, automated experiments (proposals + schedules), notebook manifests and
 * quotas, model imports and custom trainers (engine `ResearchStudioGovernanceController`, `Governance/*.cs`,
 * `Notebooks/*.cs`). The ONE access decision is the engine's: a study it hides answers `-14`, like a missing row.
 */
import type {
  PairedDelta,
  PlattCalibrator,
  ProbabilityMetrics,
  ReplayResult,
  StageHashes,
  ResearchStudyRevision,
  ResearchStudyRun,
  PredictionRow,
  TrialMetrics,
} from '../research-studio.types';

export type StudyVisibility = 'Organisation' | 'Private';
export type ShareScope = 'Study' | 'Revision' | 'Run';
export type SharePrincipal = 'User' | 'Team';
export type ShareRight = 'Source' | 'Predictions' | 'Weights' | 'LicensedInputs';
export const SHARE_RIGHTS: readonly ShareRight[] = [
  'Source',
  'Predictions',
  'Weights',
  'LicensedInputs',
];

/** The caller's access to a study (`ResearchStudyDetailDto.access`). `Shared` = a read-only recipient. */
export interface StudyAccess {
  /** `None` | `Shared` | `Manage` | `Full`. */
  level: string;
  rights: string[];
  wholeStudy: boolean;
  revisionIds: number[];
  runIds: number[];
  canWrite: boolean;
  canManage: boolean;
}

/** W8 fields of `GET studies/{id}` / `studies/list` (all optional for older engines). */
export interface StudyGovernanceFields {
  visibility?: StudyVisibility | string;
  ownerAdminUserId?: number | null;
  /** Review fix: the owner's display name; absent on old answers. */
  ownerDisplayName?: string | null;
  access?: StudyAccess | null;
  quarantineId?: number | null;
  quarantineReason?: string | null;
}

export interface ResearchStudyShare {
  id: number;
  studyId: number;
  scope: ShareScope | string;
  subjectId: number | null;
  principalType: SharePrincipal | string;
  principalId: number;
  principalName: string | null;
  rights: string[];
  note: string | null;
  grantedBy: string;
  grantedAtUtc: string;
  expiresAtUtc: string | null;
  revokedAtUtc: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  version: number;
}

export interface ShareRequest {
  scope: ShareScope;
  subjectId?: number | null;
  principalType: SharePrincipal;
  principalId: number;
  rights: ShareRight[];
  expiresAtUtc?: string | null;
  note?: string | null;
}

export interface SharedWithMe {
  studyId: number;
  studyName: string;
  scope: string;
  subjectId: number | null;
  rights: string[];
  grantedBy: string;
  grantedAtUtc: string;
  expiresAtUtc: string | null;
}

// ── Data-use policy and dataset rights ───────────────────────────────────────

export interface EffectiveDataUsePolicy {
  allowResearchUse: boolean;
  allowSharing: boolean;
  allowRowLevelExport: boolean;
  allowWeightsExport: boolean;
  allowInputExport: boolean;
  allowAssistantProposals: boolean;
  allowScheduledExperiments: boolean;
  allowNotebooks: boolean;
  /** Edit token (0 = never set: the defaults apply). */
  version: number;
  consentWithdrawnAtUtc: string | null;
  updatedBy: string | null;
  updatedAtUtc: string | null;
  reason: string | null;
}

export interface ResearchDatasetRight {
  id: number;
  symbol: string;
  timeframe: string;
  allowResearch: boolean;
  licensed: boolean;
  allowRowLevelExport: boolean;
  licenseRef: string | null;
  note: string | null;
  updatedBy: string;
  updatedAtUtc: string;
  version: number;
}

export interface ResearchDataPolicy {
  policy: EffectiveDataUsePolicy;
  datasetRights: ResearchDatasetRight[];
  openQuarantines: number;
}

export interface SetDataPolicyRequest {
  allowResearchUse: boolean;
  allowSharing: boolean;
  allowRowLevelExport: boolean;
  allowWeightsExport: boolean;
  allowInputExport: boolean;
  allowAssistantProposals: boolean;
  allowScheduledExperiments: boolean;
  allowNotebooks: boolean;
  expectedVersion: number;
  reason: string;
}

export interface SetDatasetRightRequest {
  symbol: string;
  timeframe: string;
  allowResearch: boolean;
  licensed: boolean;
  allowRowLevelExport: boolean;
  licenseRef?: string | null;
  note?: string | null;
  /** 0 creates; an existing rule's version changes it. */
  expectedVersion: number;
}

// ── Quarantine (W8 model; W10 dataset-snapshot quarantines join it) ──────────

export interface ResearchQuarantine {
  id: number;
  /** `Study` | `Run` | `Release` | `Proposal` | `Schedule` | `NotebookSession` | `ModelImport` | `DatasetSnapshot`. */
  subjectType: string;
  subjectId: number;
  studyId: number | null;
  /** `ConsentWithdrawn` | `DatasetRightsRevoked` | `Manual` | a W10 data cause. */
  cause: string;
  source: string;
  reason: string;
  /** `Open` | `Cleared` | `Confirmed`. */
  state: string;
  openedBy: string;
  openedAtUtc: string;
  reviewedBy: string | null;
  reviewedAtUtc: string | null;
  reviewNote: string | null;
  version: number;
}

/** `GET quarantines/summary` (engine 2026-12-23): counts over EVERY quarantine the caller can see, not a page. */
export interface QuarantineSummary {
  open: number;
  openBySubject: Record<string, number>;
  openByCause: Record<string, number>;
  confirmed: number;
  cleared: number;
  /** Studies whose own quarantine is open. */
  studiesQuarantined: number;
  /** Studies with only descendants held (runs, releases, proposals, …). */
  studiesPartiallyQuarantined: number;
  /** Studies the counts cover (all of the organisation for a research manager). */
  studiesVisible: number;
  wholeOrganisation: boolean;
  computedAtUtc: string;
}

export interface ReviewQuarantineRequest {
  decision: 'clear' | 'confirm';
  note: string;
  expectedVersion: number;
  includeDescendants: boolean;
}

// ── Export and report (GET runs/{id}/export?parts=, GET runs/{id}/report) ────

export type ExportPart = 'Source' | 'Predictions' | 'Weights' | 'Inputs';
export const EXPORT_PARTS: readonly ExportPart[] = ['Source', 'Predictions', 'Weights', 'Inputs'];

export interface EvidenceDependency {
  kind: string;
  name: string;
  hash: string | null;
  detail: string | null;
}

export interface EvidenceFoldRow {
  trialKey: string;
  fold: number;
  fitStartUtc: string;
  calibrationStartUtc: string;
  testStartUtc: string;
  testEndUtc: string;
  fitRows: number;
  calibrationRows: number;
  testRows: number;
  brier: number | null;
  brierSkill: number | null;
  auc: number | null;
  fitRowsDigest: string;
  calibrationRowsDigest: string;
  testRowsDigest: string;
  fitKey: string;
}

export interface RunManifest {
  format: string;
  generatedAtUtc: string;
  engineRuntime: string;
  studyId: number;
  studyName: string;
  lineageRootId: number | null;
  forkedFromStudyId: number | null;
  revisionId: number;
  revisionNumber: number;
  revisionContentHash: string;
  stages: StageHashes | null;
  runId: number;
  runKind: string;
  runStatus: string;
  planDigest: string;
  attempt: number;
  fitsExecuted: number;
  fitsReused: number;
  queuedAtUtc: string;
  startedAtUtc: string | null;
  completedAtUtc: string | null;
  queuedBy: string;
  datasets: EvidenceDependency[];
  featureManifest: EvidenceDependency | null;
  target: EvidenceDependency | null;
  artifacts: EvidenceDependency[];
  trialKeys: string[];
  manifestSha256: string;
}

export interface WithheldPart {
  part: string;
  reason: string;
}

export interface ResearchRunExportTrial {
  key: string;
  trialKey: string;
  metrics: TrialMetrics | null;
  predictions: PredictionRow[];
  models: string[];
}

export interface ResearchRunExport {
  format: string;
  exportedAtUtc: string;
  studyId: number;
  studyName: string;
  revision: ResearchStudyRevision;
  run: ResearchStudyRun;
  trials: ResearchRunExportTrial[];
  notes: string[];
  manifest: RunManifest | null;
  includedParts: string[];
  withheld: WithheldPart[];
  dependencies: EvidenceDependency[];
  foldTable: EvidenceFoldRow[];
  negativeResults: string[];
  evidenceGaps: string[];
  replayCommands: string[];
  inputs: unknown[] | null;
}

/** A downloaded report: bytes plus the integrity headers the engine sends. */
export interface DownloadedFile {
  blob: Blob;
  fileName: string;
  contentType: string;
  sha256: string | null;
  manifestSha256: string | null;
}

/** Review fix: `GET studies/{id}/owner-candidates` — active members holding studio.edit in the study's organisation. */
export interface StudyOwnerCandidate {
  adminUserId: number;
  displayName: string | null;
  username: string | null;
  isCurrentOwner: boolean;
}

// ── Automated experiments (proposals and schedules) ──────────────────────────

export interface ResearchProposal {
  id: number;
  studyId: number;
  baseRevisionId: number | null;
  /** `Assistant` | `Schedule` | `Person`. */
  origin: string;
  initiatedBy: string;
  onBehalfOfAdminUserId: number | null;
  /** Review fix: the person's display name; absent on old answers. */
  onBehalfOfDisplayName?: string | null;
  scheduleId: number | null;
  generatorName: string;
  generatorVersion: string;
  reason: string;
  /** Unified diff of the proposed revision against its base. */
  sourceDiff: string;
  analysis: unknown;
  trialBudget: number;
  computeBudgetSeconds: number;
  queueRun: boolean;
  plannedTrials: number;
  plannedFits: number;
  estimatedSeconds: number | null;
  /** `Proposed` | `Accepted` | `Rejected` | `Expired` | `Completed` | `BudgetExceeded` | `Quarantined` | `Failed`. */
  status: string;
  revisionId: number | null;
  runId: number | null;
  actualSeconds: number | null;
  decidedBy: string | null;
  decidedAtUtc: string | null;
  decisionNote: string | null;
  createdAtUtc: string;
  expiresAtUtc: string;
  version: number;
  proposedStudyJson: string | null;
  proposedFeatureSource: string | null;
}

export interface ProposeRequest {
  baseRevisionId?: number | null;
  studyJson: string;
  featureSource?: string | null;
  reason: string;
  generatorName: string;
  generatorVersion: string;
  trialBudget: number;
  computeBudgetSeconds: number;
  queueRun: boolean;
}

export interface ResearchSchedule {
  id: number;
  studyId: number;
  baseRevisionId: number;
  /** `rollForward` | `rerun`. */
  generator: string;
  generatorVersion: string;
  reason: string;
  cadenceHours: number;
  trialBudgetPerFiring: number;
  totalTrialBudget: number;
  trialsUsed: number;
  computeBudgetSeconds: number;
  computeSecondsUsed: number;
  maxFirings: number;
  firings: number;
  nextDueAtUtc: string;
  expiresAtUtc: string;
  /** `Active` | `Paused` | `Exhausted` | `Suspended` | `Cancelled` | … */
  status: string;
  statusReason: string | null;
  ownerAdminUserId: number;
  /** Review fix: the owner's display name; absent on old answers. */
  ownerDisplayName?: string | null;
  createdBy: string;
  createdAtUtc: string;
  lastFiredAtUtc: string | null;
  version: number;
}

export interface CreateScheduleRequest {
  baseRevisionId: number;
  generator: 'rollForward' | 'rerun';
  reason: string;
  cadenceHours: number;
  trialBudgetPerFiring: number;
  totalTrialBudget: number;
  computeBudgetSeconds: number;
  maxFirings: number;
  expiresAtUtc: string;
}

// ── Notebooks complete (W9) ──────────────────────────────────────────────────

/** Re-review B3: one ACTIVE session of the organisation (whose and which study only to its owner or a research manager). */
export interface NotebookQuotaSession {
  id: number;
  status: string;
  expiresAtUtc: string;
  /** The caller's own session. */
  mine: boolean;
  /** Null when the caller may not see whose it is (another member, and the caller is not a research manager). */
  ownerDisplayName: string | null;
  studyId: number | null;
}

/**
 * `GET notebooks/quota` (engine `NotebookQuotaDto`). Re-review B3: `maxActiveSessions` (= `maxSessions`), the active
 * `sessions[]` (`activeSessions` = their count), `full` = a new request would be refused by the session limit, with the
 * refusal's text in `fullReason`.
 */
export interface NotebookQuota {
  activeSessions: number;
  maxSessions: number;
  maxActiveSessions: number;
  sessions: NotebookQuotaSession[];
  full: boolean;
  fullReason: string | null;
  cpuMinutesThisMonth: number;
  cpuMinutesPerMonth: number;
  storageBytes: number;
  storageLimitBytes: number;
  notebooksAllowedByPolicy: boolean;
  /** Engine 2026-12-23: when the usage was measured (the as-of shown). */
  computedAtUtc?: string | null;
}

export interface ManifestPackage {
  name: string;
  version: string;
}

export interface ManifestCell {
  seq: number;
  notebook: string | null;
  cellId: string | null;
  executionCount: number | null;
  codeSha256: string;
  atUtc: string | null;
  ok: boolean | null;
}

export interface ManifestInput {
  method: string;
  path: string;
  status: number;
  bodySha256: string | null;
  atUtc: string | null;
}

export interface NotebookManifest {
  id: number;
  sessionId: number;
  studyId: number | null;
  /** `Snapshot` | `Final` (engine `ResearchNotebookManifestKind`). */
  kind: string;
  sequence: number;
  imageRef: string;
  imageDigest: string;
  pythonVersion: string;
  packages: ManifestPackage[];
  packagesSha256: string;
  executedCells: ManifestCell[];
  inputs: ManifestInput[];
  scriptSha256: string;
  /** False when the organisation's storage quota dropped the script bytes (the record is kept). */
  scriptKept: boolean;
  manifestSha256: string;
  sizeBytes: number;
  capturedAtUtc: string;
  imageMatchesPin: boolean;
}

export interface ImportKnownVector {
  input: number[];
  output: number;
}

export interface ImportModelRequest {
  revisionId?: number | null;
  featureSet?: string | null;
  format: string;
  modelJson: string;
  sha256: string;
  featureNames: string[];
  knownVectors: ImportKnownVector[];
  trainerName: string;
  trainerVersion: string;
  contractVersion?: string;
  notebookSessionId?: number | null;
}

export interface ModelImportResult {
  id: number;
  /** `Verified` | `Rejected` | `Quarantined` (engine `ResearchModelImportStatus`). */
  status: string;
  format: string;
  contentHash: string;
  checks: string[];
  errors: string[];
  artifactId: number | null;
}

export interface ResearchModelImport {
  id: number;
  studyId: number;
  revisionId: number | null;
  featureSet: string | null;
  notebookSessionId: number | null;
  format: string;
  featureNames: string[];
  contentHash: string;
  sizeBytes: number;
  trainerName: string;
  trainerVersion: string;
  contractVersion: string;
  status: string;
  rejectReason: string | null;
  importedBy: string;
  importedAtUtc: string;
  /** Verification record: checks run, known-vector results. */
  verification: unknown;
}

export interface CustomTrainerContract {
  version: string;
  inputs: string;
  outputs: string;
  methods: string[];
  artifactFormats: string[];
  formatSchemas: Record<string, string>;
  limits: Record<string, number>;
  protocol: string[];
  rules: string[];
  /** W11c: the engine's own metric names → meaning (a trainer may never report one of these). */
  knownMetrics?: Record<string, string> | null;
  /** W11c: the rules a `reportedMetrics` map must meet. */
  reportedMetricRules?: string[] | null;
}

export interface TrainingFold {
  fold: number;
  fitStartUtc: string;
  calibrationStartUtc: string;
  decisionTimesUtc: string[];
  x: number[][];
  y: number[];
  fitRowsDigest: string;
}

export interface TrainingData {
  requestId: number;
  runId: number;
  featureSet: string;
  status: string;
  error: string | null;
  columns: string[];
  folds: number;
  fold: TrainingFold | null;
}

export interface SubmitCustomTrialRequest {
  featureSet: string;
  trainerName: string;
  trainerVersion: string;
  contractVersion?: string;
  /** Fold → imported model id. */
  folds: Record<number, number>;
  notebookSessionId?: number | null;
  notebookManifestId?: number | null;
  /** W11c: trainer-reported extras (≤ 32 identifier → finite number, never an engine metric name); informational only. */
  reportedMetrics?: Record<string, number> | null;
}

export interface CustomTrialFoldMetrics {
  fold: number;
  importId: number;
  trainingEventRate: number;
  calibrator: PlattCalibrator;
  calibrated: ProbabilityMetrics;
  testRowsDigest: string;
}

export interface CustomTrialComparison {
  studioTrial: string;
  studioTrialId: number;
  common: number;
  brierDelta: PairedDelta;
}

/** W11c typed custom-trial metrics: the engine's own calibration + scoring of the imported fold models. */
export interface CustomTrialMetrics {
  folds: CustomTrialFoldMetrics[];
  pooled: ProbabilityMetrics;
  replay: ReplayResult;
  comparisons: CustomTrialComparison[];
  note: string;
  trainerReported: Record<string, number>;
}

export interface CustomTrial {
  id: number;
  runId: number;
  featureSet: string;
  trainerName: string;
  trainerVersion: string;
  contractVersion: string;
  status: string;
  error: string | null;
  pooledBrier: number | null;
  pooledBrierSkill: number | null;
  testRows: number;
  metrics: CustomTrialMetrics | null;
  submittedBy: string;
  createdAtUtc: string;
  completedAtUtc: string | null;
  /** Trainer-reported extras, stored apart from the engine's metrics (informational only). */
  trainerReported: Record<string, number>;
}

// ── W11c: share candidates, proposal acceptance, experiment limits ─────────────

export interface ShareCandidate {
  principalType: SharePrincipal | string;
  principalId: number;
  name: string;
  username: string | null;
  /** Teams: member count. */
  members: number | null;
  alreadyShared: boolean;
  currentRights: string[];
}

/** `GET studies/{id}/share-candidates` (owner only): who may receive a share and which rights may be granted. */
export interface ShareCandidates {
  canShare: boolean;
  /** The engine's refusal (visibility, quarantine, data policy) when `canShare` is false. */
  refusal: string | null;
  grantableRights: string[];
  withheldRights: string[];
  candidates: ShareCandidate[];
}

export type ProposalAcceptanceOutcome = 'RunQueued' | 'RevisionFrozen' | 'RunNotQueued';

/** `POST proposals/{id}/accept` (W11c): the frozen revision and, when requested, the run (or why it was not queued). */
export interface ProposalAcceptance {
  proposalId: number;
  outcome: ProposalAcceptanceOutcome | string;
  revisionId: number;
  revisionNumber: number;
  revisionExisted: boolean;
  runId: number | null;
  runRefusal: string | null;
  runRefusalCode: string | null;
  proposalVersion: number;
}

/** `GET capabilities` → `experimentLimits`: the bounds the proposal and schedule validators enforce. */
export interface ExperimentLimits {
  experimentsEnabled: boolean;
  proposalExpiryHours: number;
  maxOpenProposalsPerStudy: number;
  minTrialBudget: number;
  maxTrialBudget: number;
  minComputeBudgetSeconds: number;
  maxComputeBudgetSeconds: number;
  minScheduleCadenceHours: number;
  maxScheduleCadenceHours: number;
  minScheduleFirings: number;
  maxScheduleFirings: number;
  maxScheduleTotalTrialBudget: number;
  maxScheduleLifetimeDays: number;
  scheduleGenerators: string[];
  workerPollSeconds: number;
}
