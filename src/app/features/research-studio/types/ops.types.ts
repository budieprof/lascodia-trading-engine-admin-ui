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
}
