/**
 * Research Intelligence RI-10 — scoped stopping, reopening, decision summaries and the investigation timeline. EXACT engine
 * shapes (feat/ri b7b089312: `ResearchIntelligence/Stopping/ResearchStoppingApi.cs`, `ResearchInvestigationTimeline.cs`,
 * `ResearchT14Stopping.cs`, enums `Domain/Enums/ResearchStoppingEnums.cs`). camelCase, enum NAMES. `JsonElement` members are
 * read defensively by `model/ri-stopping.ts`.
 */

export const STOP_SITUATIONS = [
  'Duplicate',
  'AdoptionRuleFailed',
  'PreciseNegative',
  'InsufficientEvidence',
  'InvalidData',
  'OperationalInterruption',
  'IndistinguishableAlternatives',
] as const;
export type StopSituation = (typeof STOP_SITUATIONS)[number];
export type ScientificConclusion =
  | 'NotAssessed'
  | 'AlreadyAnswered'
  | 'RejectedForScope'
  | 'RetiredInSetting'
  | 'Inconclusive'
  | 'Invalidated'
  | 'Unresolved';
export type OperationalReason =
  | 'None'
  | 'BudgetExpired'
  | 'MandateRevoked'
  | 'CapabilityUnavailable'
  | 'ToolFailed'
  | 'WorkerInterrupted'
  | 'LoopDetected'
  | 'DecisionRoundsExhausted'
  | 'RightsWithdrawn';
export type StopAction = 'Closed' | 'Waiting' | 'Quarantined' | 'Dormant' | 'Redirected';
export const STOP_STATUSES = ['Active', 'Reopened', 'Superseded', 'Invalidated'] as const;
export type StopStatus = (typeof STOP_STATUSES)[number];
export type ReopenTriggerKind =
  | 'MaterialDifference'
  | 'NewRegistration'
  | 'AssumptionChange'
  | 'InformationThreshold'
  | 'VerifiedRepair'
  | 'CapacityRestored'
  | 'ObservationAvailable';
export const REOPEN_EVENT_KINDS = [
  'Proposal',
  'Registration',
  'AssumptionChanged',
  'NewIndependentEvents',
  'DataCorrection',
  'Repair',
  'Reproduction',
  'CapacityRestored',
  'ObservationAvailable',
  'ControlRegistered',
  'DifferentQuestion',
] as const;
export type ReopenEventKind = (typeof REOPEN_EVENT_KINDS)[number];
export type ReopenDecision =
  'Reopened' | 'NotMatching' | 'NoAuthority' | 'OutOfScope' | 'Progress' | 'Invalidated';

/** `ResearchStopSummaryDto`. */
export interface ResearchStopSummary {
  id: number;
  key: string | null;
  investigationId: number | null;
  questionId: number | null;
  programmeId: number | null;
  designRecordId: number | null;
  findingId: number | null;
  situation: StopSituation | string;
  /** The SCIENTIFIC conclusion — stored apart from why the work stopped. */
  conclusion: ScientificConclusion | string;
  /** The narrowest conclusion the evidence supports, in words. */
  conclusionText: string;
  /** Why the WORK stopped (`None` for a scientific stop). */
  operationalReason: OperationalReason | string;
  action: StopAction | string;
  triggerKind: ReopenTriggerKind | string;
  triggerText: string;
  status: StopStatus | string;
  lastEventKey: string | null;
  lastEventAtUtc: string | null;
  reopenedByEventKey: string | null;
  /** Null when hidden from the viewer (I3) as well as when nothing was woken — `reopenedInvestigationLink` tells which. */
  reopenedInvestigationId: number | null;
  /** `linked` | `withheld` (the woken investigation is hidden from you) | `none` (never reopened) — engine 5381633de. */
  reopenedInvestigationLink?: 'linked' | 'withheld' | 'none' | string;
  /** SHA-256 of the facts the stop rests on. */
  evidenceVersion: string;
  stoppedAtUtc: string;
}

/** `ResearchStopEventDto`: one row of the processed-event log (unique per stop and event key). */
export interface ResearchStopEvent {
  id: number;
  eventKey: string;
  eventKind: ReopenEventKind | string;
  subjectRef: string;
  decision: ReopenDecision | string;
  reason: string;
  wokenInvestigationId: number | null;
  /** `linked` | `withheld` | `none` for `wokenInvestigationId` — engine 5381633de. */
  wokenInvestigationLink?: 'linked' | 'withheld' | 'none' | string;
  eventAtUtc: string;
  processedAtUtc: string;
  /** Who posted it through the API, and why (null for an event the worker derived) — engine gaps/ri. */
  postedBy?: string | null;
  postedReason?: string | null;
}

/** `ResearchStopDto`. */
export interface ResearchStop {
  summary: ResearchStopSummary;
  scope: unknown;
  remainsOpen: unknown;
  operationalDetail: string | null;
  /** The machine-readable reopening condition (`ri-reopen/1`). */
  trigger: unknown;
  triggerProgress: unknown;
  facts: unknown;
  remainingAuthority: unknown;
  costAvoidedComputeSeconds: number | null;
  pendingEventKey: string | null;
  supersededByStopId: number | null;
  recordedBy: string;
  ruleVersion: string;
  dependsOn: string[];
  events: ResearchStopEvent[];
}

/** `ResearchDecisionSummaryDto`: one version (a recompute writes v+1; the old one stays, not current). */
export interface ResearchDecisionSummary {
  id: number;
  subjectKey: string;
  version: number;
  isCurrent: boolean;
  investigationId: number | null;
  questionId: number | null;
  stopRecordId: number | null;
  decision: string;
  why: string;
  competingExplanation: string | null;
  unknown: string | null;
  nextAction: string | null;
  whatWouldChange: string;
  basis: unknown;
  reason: string;
  supersedesSummaryId: number | null;
  computedAtUtc: string;
}

/** `TimelineEntry`. `ref` is `kind:id` (`finding:101`, `critique:8:resolution`, `summary:{subject}:v2`, an event key …). */
export interface TimelineEntry {
  atUtc: string;
  kind: string;
  ref: string;
  summary: string;
  /** What the system believed AT THE TIME. */
  believedThen: string | null;
  /** A later record that superseded / corrected / resolved this one (the original is never rewritten). */
  correctedBy: string | null;
  /** The entry this one amends, resolves or corrects. */
  concerns: string | null;
  order: number;
}

/** `ResearchTimelineDto`. */
export interface ResearchTimeline {
  investigationId: number;
  chain: number[];
  entries: TimelineEntry[];
  currentSummary: ResearchDecisionSummary | null;
}

export interface ResearchStopTableRow {
  situation: string;
  conclusion: string;
  action: string;
  trigger: string;
  conclusionAndAction: string;
  triggerForFurtherWork: string;
}
export interface ResearchStopTable {
  version: string;
  rulesVersion: string;
  reopenRulesVersion: string;
  rows: ResearchStopTableRow[];
}

export interface ResearchStopSuite {
  suite: string;
  version: number;
  digest: string;
  frozenOn: string;
  pairs: number;
  pairsBySituation: Record<string, number>;
  target: number;
  exitCriterion: string;
}

export interface T14MissingEvidence {
  item: string;
  needed: string;
  have: string;
  available: boolean;
  why: string;
}
export interface T14Readiness {
  canExecute: boolean;
  evidence: T14MissingEvidence[];
  planDigest: string;
  planViolations: string[];
  explanation?: string;
}

/** `POST stops/events` body (`PostResearchReopenEventCommand`, intel.admin; refused `-11` while stopping is off). */
export interface PostReopenEvent {
  key: string;
  kind: ReopenEventKind;
  subjectRef: string;
  touches: string[];
  materialDifference?: string | null;
  mechanism?: string | null;
  correctedEvidence?: boolean;
  registrationId?: number | null;
  assumption?: string | null;
  newIndependentEvents?: number | null;
  capability?: string | null;
  succeeded?: boolean;
  detail?: string | null;
  /** The person's reason (5–1000) — stored on every processed-event row and in the history (engine gaps/ri). */
  reason?: string | null;
}
export interface ReopenProcessResult {
  evaluated: number;
  reopened: number;
  invalidated: number;
  replayed: number;
  noAuthority: number;
  wokenInvestigationIds: number[];
}

export interface StopListQuery {
  investigationId?: number | null;
  questionId?: number | null;
  situation?: string | null;
  status?: string | null;
  /** true = only active stops whose reopening condition waits for authority (engine gaps/ri). */
  awaitingAuthority?: boolean | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface DecisionSummaryQuery {
  investigationId?: number | null;
  subject?: string | null;
  currentOnly?: boolean;
  currentPage?: number;
  itemCountPerPage?: number;
}
