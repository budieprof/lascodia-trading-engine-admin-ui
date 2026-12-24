/**
 * Research Studio W10 DTOs — platform operator switches (admissions, batch, capabilities, notebook isolation),
 * dataset-snapshot quarantine, retryable run admission and the T16 usability instrumentation (engine
 * `ResearchStudioOperationsController`, `ResearchStudioOperations.cs`, `ResearchStudioUsability.cs`; runbook
 * `docs/runbooks/research-studio-operations.md`). Every change carries `expectedVersion` and a reason and is audited.
 */

/** Studio capabilities an operator can disable (`StudioCapabilities.All`). A disabled write answers HTTP 503 `-503`. */
export const STUDIO_CAPABILITIES = [
  'authoring',
  'previews',
  'runs',
  'evaluation',
  'exports',
  'releases',
  'bindings',
  'notebooks',
] as const;
export type StudioCapability = (typeof STUDIO_CAPABILITIES)[number];

export interface StudioOperationsState {
  admissionsPaused: boolean;
  batchPaused: boolean;
  notebookAdmissionDisabled: boolean;
  disabledCapabilities: string[];
  reason: string | null;
  changedBy: string | null;
  changedAtUtc: string | null;
  /** Edit token for every `PUT ops/*`. */
  version: number;
  /**
   * Engine 2026-12-23: each switch's own last change, keyed `admissionsPaused`, `batchPaused`,
   * `notebookAdmissionDisabled`, `capability:<name>`. Null by/at = not changed since the engine began recording.
   */
  switches?: Record<string, StudioSwitchChange>;
}

/** One switch's value and its own last change (engine `StudioSwitchChange`). */
export interface StudioSwitchChange {
  value: boolean;
  changedBy: string | null;
  changedAtUtc: string | null;
  reason: string | null;
}

export interface StudioOperations {
  state: StudioOperationsState;
  capabilities: string[];
  computeBudgetSlots: number;
  reservedTrainingSlots: number;
  runningPlatformTraining: number;
  studioSlotLimitNow: number;
  queuedRuns: number;
  runningRuns: number;
  oldestQueuedSeconds: number | null;
  activeNotebooks: number;
  activeQuarantines: number;
  /** Engine 2026-12-23: when the server read this view (the page's as-of). */
  computedAtUtc?: string | null;
}

export interface SetAdmissionsRequest {
  admissionsPaused: boolean;
  batchPaused: boolean;
  expectedVersion: number;
  reason: string;
}

export interface SetCapabilityRequest {
  capability: StudioCapability;
  disabled: boolean;
  expectedVersion: number;
  reason: string;
}

export interface SetNotebookAdmissionRequest {
  admissionDisabled: boolean;
  /** Stop every active session and revoke its kernel credential now. */
  revokeActive: boolean;
  expectedVersion: number;
  reason: string;
}

export interface StudioNotebookResponse {
  state: StudioOperationsState;
  sessionsStopped: number;
  tokensRevoked: number;
  affectedTenants: number[];
}

// ── Dataset-snapshot quarantine (POST ops/quarantines) ───────────────────────

export interface QuarantineAffected {
  runIds: number[];
  trialIds: number[];
  releaseIds: number[];
  activeBindingRevisionIds: number[];
  spentHoldoutIds: number[];
  studyIds: number[];
  /** Engine 2026-12-23: each affected run with its study. */
  runs?: { runId: number; studyId: number }[];
  /** Engine 2026-12-23: each affected release with its study and trial. */
  releases?: { releaseId: number; studyId: number; trialId: number }[];
  /** Engine 2026-12-23: each active/staged binding revision on an affected release, with its binding. */
  bindingRevisions?: {
    revisionId: number;
    bindingId: number;
    alias: string;
    phase: string;
    status: string;
    releaseId: number;
  }[];
}

/** `GET ops/snapshots` row (engine 2026-12-23): a dataset snapshot an operator may quarantine. */
export interface StudioSnapshotRow {
  snapshotId: number;
  runId: number;
  studyId: number;
  studyName: string;
  symbol: string;
  timeframe: string;
  contentHash: string;
  firstBarUtc: string | null;
  lastBarUtc: string | null;
  loadedAtUtc: string;
  decisionBars: number;
  feed: string | null;
  /** Runs (any study) that read the same content — a quarantine holds them all. */
  runsWithSameContent: number;
  /** The open dataset quarantine of this content, if any. */
  openQuarantineId: number | null;
}

export interface StudioSnapshotQuery {
  symbol?: string | null;
  timeframe?: string | null;
  studyId?: number | null;
  contentHash?: string | null;
  quarantined?: boolean | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/**
 * A dataset quarantine as opened (merged W8/W10 model: `ResearchSnapshotQuarantineDto`). Older W10 builds answered a
 * flat row (`id`, `active`, …) — both shapes are read (`snapshotQuarantineId`).
 */
export interface SnapshotQuarantine {
  quarantineId?: number;
  id?: number;
  snapshotId: number;
  contentHash: string;
  symbol: string;
  timeframe: string;
  cause: string;
  reason: string;
  affected: QuarantineAffected;
  quarantineRowIds?: number[];
}

/** Plan §12 causes the engine accepts (`StudioQuarantine.CauseOf`). */
export const SNAPSHOT_QUARANTINE_CAUSES = ['badData', 'leakage', 'contaminatedHoldout'] as const;
export type SnapshotQuarantineCause = (typeof SNAPSHOT_QUARANTINE_CAUSES)[number];

export interface QuarantineSnapshotRequest {
  snapshotId: number;
  cause: SnapshotQuarantineCause;
  reason: string;
}

// ── Retryable admission (POST studies/{id}/runs → -429) ──────────────────────

/** The outcome of a run submission, with the retryable deferral separated from a refusal. */
export type RunAdmission =
  | { kind: 'queued'; runId: number; message: string }
  | {
      kind: 'deferred';
      /** The durable request id (the `run.admissionDeferred` history row). */
      requestId: number | null;
      /** Seconds from `Retry-After` (null when absent). */
      retryAfterSeconds: number | null;
      /** When the console may retry (ms epoch). */
      retryAtMs: number | null;
      message: string;
      /** The idempotency key to retry with — the same one, so the engine queues it once. */
      idempotencyKey: string;
    }
  | { kind: 'refused'; code: string | null; message: string }
  | { kind: 'disabled'; message: string };

// ── T16 usability (usability/sessions …) ─────────────────────────────────────

export const USABILITY_TASKS = [
  { id: 'create-study', title: 'Create a study from the starter template', targetMinutes: 5 },
  { id: 'diagnose-missing-feed', title: 'Diagnose a missing feed', targetMinutes: 8 },
  { id: 'change-target', title: 'Change the target', targetMinutes: 6 },
  { id: 'compare-unseen-scores', title: 'Compare unseen scores', targetMinutes: 8 },
  { id: 'explain-abstention', title: 'Explain one abstention', targetMinutes: 6 },
  { id: 'recover-draft', title: 'Recover a draft', targetMinutes: 5 },
] as const;

export const USABILITY_MARKS = [
  'started',
  'completed',
  'mistake',
  'assisted',
  'abandoned',
  'accessibility',
] as const;
export type UsabilityMark = (typeof USABILITY_MARKS)[number];

export interface StartUsabilitySessionRequest {
  /** A pseudonym — never a real name. */
  participant: string;
  /** The participant's own actor (so task time comes from their audit events). */
  participantActor?: string | null;
  assistiveTechnology?: string | null;
  notes?: string | null;
}

export interface MarkUsabilityTaskRequest {
  /** A protocol task id, or `session` (`session` + `completed` ends the session). */
  task: string;
  mark: UsabilityMark;
  note?: string | null;
}

export interface UsabilityTaskReport {
  task: string;
  title: string;
  targetMinutes: number;
  /** `open` | `completed` | `abandoned`. */
  status: string;
  startedAtUtc: string | null;
  completedAtUtc: string | null;
  elapsedSeconds: number | null;
  withinTarget: boolean;
  completedBy: string | null;
  mistakes: number;
  assists: number;
  notes: string[];
  /** Review fix (2026-12-16): the moderator's abandonment mark, when the task was abandoned. */
  abandonedAtUtc?: string | null;
  /**
   * What `elapsedSeconds` runs until: `completed` (start → completion), `abandoned` (start → the abandonment mark) or
   * `sessionEnded` (an open task of an ended session: start → session end); null while the task is open. Absent on
   * old answers (they timed completed tasks only).
   */
  elapsedUntil?: 'completed' | 'abandoned' | 'sessionEnded' | string | null;
}

export interface UsabilitySessionReport {
  sessionId: number;
  protocol: string;
  participant: string;
  assistiveTechnology: string | null;
  startedAtUtc: string;
  endedAtUtc: string | null;
  tasks: UsabilityTaskReport[];
  completed: number;
  mistakes: number;
  accessibilityFeedback: string[];
  totalSeconds: number | null;
  /** Engine 2026-12-23: every mark as recorded (id = what `POST …/marks` returned), with the server's time. */
  marks?: UsabilityMarkRecord[] | null;
}

export interface UsabilityMarkRecord {
  id: number;
  task: string;
  mark: string;
  note: string | null;
  recordedAtUtc: string;
  recordedBy: string;
}

/** `GET usability/sessions` row (W11c): newest first, paged. */
export interface UsabilitySessionSummary {
  sessionId: number;
  protocol: string;
  /** A pseudonym. */
  participant: string;
  assistiveTechnology: string | null;
  startedBy: string;
  startedAtUtc: string;
  endedAtUtc: string | null;
  /** `open` | `ended`. */
  status: string;
  marks: number;
  mistakes: number;
  tasksMarkedCompleted: number;
  /** Engine 2026-12-23: the server time of the newest mark. */
  lastMarkAtUtc?: string | null;
}
