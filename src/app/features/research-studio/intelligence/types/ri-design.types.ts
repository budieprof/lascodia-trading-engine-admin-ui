import type { ObjectionSeverityLevel } from './ri-totals.types';

/**
 * Research Intelligence RI-9 design records and the blind two-pass Critic — the EXACT engine shapes (engine feat/ri
 * 40d239e87: `ResearchIntelligence/Design/ResearchDesignApi.cs`, `ResearchDesignDocument.cs`, `Loop/ResearchCriticResolution.cs`,
 * `Loop/ResearchCriticChecks.cs`). camelCase, enum NAMES (F-2 fixed the resolution documents; rows written before the fix
 * may still carry a NUMBER for `kind` — the reader shows it as written). `JsonElement` members are read defensively by
 * `model/ri-design.ts`.
 */

export type ResearchDesignStatus =
  'Frozen' | 'ClosedSameAction' | 'ClosedInfeasible' | 'Waiting' | 'Superseded' | 'Executed';
export const DESIGN_STATUSES: readonly ResearchDesignStatus[] = [
  'Frozen',
  'ClosedSameAction',
  'ClosedInfeasible',
  'Waiting',
  'Superseded',
  'Executed',
];
export type CriticPassKind = 'Blind' | 'Challenge';
export type CriticPassStatus = 'Pending' | 'Recorded' | 'Failed';
export type CriticDisposition =
  'Cleared' | 'Narrowed' | 'Withheld' | 'Invalidated' | 'MissingReview';
export const CRITIC_DISPOSITIONS: readonly CriticDisposition[] = [
  'Cleared',
  'Narrowed',
  'Withheld',
  'Invalidated',
  'MissingReview',
];

export interface ResearchDesignSummary {
  /** Engine gaps/ri: `withheld` = a precedent exists but is hidden from you; `none` = no precedent. */
  precedentLink?: 'linked' | 'withheld' | 'none' | string;
  id: number;
  key: string | null;
  title: string;
  status: ResearchDesignStatus | string;
  statusReason: string | null;
  waitingFor: string | null;
  investigationId: number | null;
  questionId: number | null;
  programmeId: number | null;
  registrationId: number | null;
  /** Null when the precedent is hidden from this viewer (sealed / private study). */
  precedentKey: string | null;
  rivalCount: number;
  distinctActions: number;
  feasible: boolean;
  designHash: string;
  executedActions: number;
  createdBy: string;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface ResearchDesign {
  summary: ResearchDesignSummary;
  decision: string;
  currentDefault: string;
  smallestMaterialDifference: string | null;
  precedentDescriptorId: number | null;
  descriptorId: number | null;
  amendsDesignRecordId: number | null;
  agentRunId: number | null;
  mandateId: number | null;
  deliverableId: number | null;
  /** The seven answers (`ri-design/1`). */
  document: unknown;
  /** `DesignCheck[]` `{key, passed, detail}`. */
  checks: unknown;
  studyId: number | null;
  symbol: string | null;
  timeframe: string | null;
  windowFromUtc: string | null;
  windowToUtc: string | null;
  computeSecondsEstimate: number;
  tokensEstimate: number;
  exposureBucketsEstimate: number;
  precedentHidden: boolean;
}

/** The `ri-design/1` document (camelCase, nulls omitted). */
export interface DesignDocumentPayload {
  title?: string;
  mechanism?: string;
  decision?: { action?: string; currentDefault?: string };
  precedent?: {
    key?: string;
    descriptorId?: number;
    smallestMaterialDifference?: string;
    noPrecedentReason?: string;
  };
  rivals?: { explanation?: string; predictionIfMechanismAbsent?: string }[];
  discriminating?: { observation?: string; falsifier?: string; mechanismPrediction?: string };
  feasibility?: Record<string, unknown>;
  cost?: {
    computeSeconds?: number;
    llmTokens?: number;
    exposureBuckets?: number;
    cheaperFirst?: string;
  };
  rule?: {
    primaryComparison?: string;
    usefulEffect?: string;
    uncertaintyMethod?: string;
    searchAllowance?: string;
    stoppingRule?: string;
    outcomes?: { if?: string; action?: string }[];
  };
  scope?: {
    studyId?: number;
    symbol?: string;
    timeframe?: string;
    fromUtc?: string;
    toUtc?: string;
  };
}

export interface ResearchCriticPass {
  /** Engine gaps/ri: the critique resolution that used this pass (newest), with its link state. */
  resolutionId?: number | null;
  resolutionLink?: 'linked' | 'withheld' | 'none' | string;
  id: number;
  investigationId: number;
  iteration: number;
  findingId: number | null;
  designRecordId: number | null;
  agentRunId: number | null;
  deliverableId: number | null;
  /** `Blind` (pass 1: reconstructs without the recommendation) or `Challenge` (pass 2). */
  pass: CriticPassKind | string;
  status: CriticPassStatus | string;
  failedReason: string | null;
  independence: string;
  provider: string | null;
  modelId: string | null;
  independenceJson: unknown;
  shownDigest: string;
  /** `{text, shown[]}`: what the pass was shown. */
  shown: unknown;
  /** What was withheld (strings). */
  hidden: unknown;
  estimand: string | null;
  strongestRival: string | null;
  decisiveChecks: unknown;
  provisionalConclusion: string | null;
  /** Challenge: `{kind, objection, disputedClaim, settlingEvidence, cheapestCheck, actionThatWouldChange, reversing, blocking, severity, checkKey}[]`. */
  objections: unknown;
  strongestCaseFor: string | null;
  agreesWithRecommendation: boolean | null;
  promptVersion: string;
  createdAtUtc: string;
  recordedAtUtc: string | null;
}

export interface ResearchCriticResolution {
  id: number;
  investigationId: number;
  iteration: number;
  findingId: number | null;
  blindPassId: number | null;
  challengePassId: number | null;
  disposition: CriticDisposition | string;
  originalRecommendation: string | null;
  finalRecommendation: string | null;
  narrowedClaim: string | null;
  /** `CriticCheckResult[]` `{key, kind, ran, demonstrated, critical, invalidates, detail, narrowerClaim}` — run FIRST. */
  deterministicChecks: unknown;
  /** `ResolvedCriticObjection[]` `{kind, objection, disputedClaim, checkKey, status, material, reversing, detail}`. */
  objections: unknown;
  invalidated: unknown;
  unresolvedReversing: number;
  recommendationWithheld: boolean;
  independence: string;
  independenceJson: unknown;
  reason: string;
  recordedBy: string;
  recordedAtUtc: string;
}

export interface ResearchDesignSuite {
  suiteKey: string;
  version: number;
  digest: string;
  frozenOn: string;
  cases: number;
  casesByKind: Record<string, number>;
  sealedCases: number;
  retiredCases: number;
  materialised: boolean;
  target: number;
  exitCriterion: string;
}

export interface DesignListQuery {
  investigationId?: number | null;
  status?: string | null;
  key?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface CriticPassQuery {
  investigationId?: number | null;
  pass?: string | null;
  status?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface CriticResolutionQuery {
  investigationId?: number | null;
  disposition?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface StartDesignBenchmarkRun {
  suite: 'design' | 'critic';
  mode: 'offline' | 'realModel';
  label?: string | null;
  mandateId?: number | null;
}

/** Where a register entry comes from (engine `ResearchCriticObjectionEntry.Source`). */
export type ObjectionSource = 'critique' | 'resolution' | 'designPlan' | 'lookup';
export type ObjectionState = 'Open' | 'Withheld' | 'Invalidated' | 'MissingReview' | 'Unresolved';
/** A design plan's study / revision references (designPlan entries only). */
export type ObjectionReferenceState = 'Pending' | 'Quarantined';

/** `ResearchObjectionEntryDto` (engine feat/ri b7b089312). Fields with nothing to say are null. */
export interface ResearchObjectionEntry {
  /** Engine gaps/ri: a critique's severity (1 Minor … 3 Decisive) and its label; null for other sources. */
  severity?: number | null;
  severityLabel?: string | null;
  kind: string;
  source: ObjectionSource | string;
  sourceId: number;
  investigationId: number | null;
  findingId: number | null;
  blocking: boolean;
  state: ObjectionState | string;
  summary: string;
  claim: string | null;
  settlingEvidence: string | null;
  cheapestCheck: string | null;
  referenceState: ObjectionReferenceState | string | null;
  raisedAtUtc: string;
}

/**
 * `GET investigations/{id}/objections` (intel.read): the Critic's objection register exactly as the gates evaluate it,
 * with every entry whose source the viewer may not see REMOVED first — `blocking` / `unresolved` are the verdict over
 * what the viewer can see; the engine's own gate also counts what it may not. A hidden investigation is `-14`.
 */
export interface ResearchObjectionRegister {
  /** Engine gaps/ri: the severity scale (`ri-objection-severity/1`). */
  severityScaleVersion?: string;
  severityScale?: ObjectionSeverityLevel[];
  investigationId: number;
  questionId: number | null;
  findingIds: number[];
  blocking: boolean;
  unresolved: boolean;
  evaluatedAtUtc: string;
  entries: ResearchObjectionEntry[];
}
