/**
 * Roadmap S1 "what this change affects" (`GET studies/{id}/impact?fromRevisionId=&toRevisionId=`, studio.read; engine
 * feat/ri incl. feat/studio deba1d30f, `ResearchStudioChangeImpact.cs`). EXACT engine shapes, camelCase. Computed from stored
 * rows only: nothing is read from data, fitted or written.
 */

/** One changed path of the canonical study document (objects by key, arrays by index). */
export interface StudyDocumentChange {
  path: string;
  /** `added` | `removed` | `changed`. */
  kind: string;
  before: string | null;
  after: string | null;
}

/** The feature program's change (line endings ignored). */
export interface StudySourceChange {
  changed: boolean;
  linesBefore: number;
  linesAfter: number;
  linesAdded: number;
  linesRemoved: number;
  firstChangedLine: number | null;
  beforeHash: string;
  afterHash: string;
}

/** One side of the comparison: a frozen revision or the draft. */
export interface StudyImpactSide {
  /** `revision` | `draft`. */
  kind: string;
  revisionId: number | null;
  revisionNumber: number | null;
  draftVersion: number | null;
  contentHash: string | null;
  valid: boolean;
  problems: string[];
}

export type StudyTrialEffect = 'unchanged' | 'rescore' | 'mayRefit' | 'refit' | 'removed';

export interface StudyImpactTrial {
  trialId: number;
  key: string;
  featureSet: string;
  learnerId: string;
  effect: StudyTrialEffect | string;
  reason: string;
}

export interface StudyImpactRun {
  runId: number;
  revisionNumber: number;
  kind: string;
  status: string;
  completedAtUtc: string | null;
  trials: StudyImpactTrial[];
}

export interface StudyImpactRelease {
  releaseId: number;
  trialId: number;
  candidateKey: string;
  revisionNumber: number;
  status: string;
  fromBaseline: boolean;
  effect: StudyTrialEffect | string;
  reason: string;
}

export interface StudyImpactBindingRevision {
  revisionId: number;
  phase: string;
  status: string;
  releaseId: number;
  effectiveFromUtc: string | null;
}

export interface StudyImpactBinding {
  bindingId: number;
  alias: string;
  version: number;
  effectiveRevisions: StudyImpactBindingRevision[];
  /** Always true: a saved change never reaches a binding. */
  untouched: boolean;
  reason: string;
}

/** The §5 invalidation (the same report validate returns). */
export interface StudyInvalidation {
  changedStages: string[];
  recompute: string[];
  requiresFits: boolean;
}

export interface StudyChangeImpact {
  studyId: number;
  draftVersion: number;
  from: StudyImpactSide | null;
  to: StudyImpactSide;
  /** False when one side does not parse (or no revision exists yet): only the problems are reported. */
  comparable: boolean;
  notComparableReason: string | null;
  invalidation: StudyInvalidation | null;
  documentChanges: StudyDocumentChange[];
  /** Capped at 200 changed paths. */
  documentChangesTruncated: boolean;
  source: StudySourceChange | null;
  runs: StudyImpactRun[];
  releases: StudyImpactRelease[];
  bindings: StudyImpactBinding[];
  /** One sentence: what the change affects and that no binding changed. */
  summary: string;
}

/** The DraftSaved history row's `details.impact` (the save names its impact). */
export interface DraftSavedImpact {
  againstRevisionId: number | null;
  changedStages: string[];
  recompute: string[];
  requiresFits: boolean;
  /** Always 0. */
  bindingsTouched: number;
}
