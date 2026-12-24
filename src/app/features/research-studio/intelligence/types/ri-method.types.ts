/**
 * Research Intelligence RI-11 (method learning and the prospective Director comparison) and RI-12 (the decision boundary) —
 * EXACT engine shapes (feat/ri 548e89e6d: `ResearchIntelligence/MethodLearning/ResearchMethodLearningApi.cs`,
 * `ResearchMethodScorecards.cs`, enums `Domain/Enums/ResearchMethodLearningEnums.cs`; `Deployment/ResearchDecisionBoundaryApi.cs`,
 * `ResearchDecisionBoundary.cs`). camelCase, enum NAMES. `JsonElement` members are read defensively by `model/ri-method.ts`.
 */

export const METHOD_DECISION_KINDS = [
  'Funded',
  'Deferred',
  'Rejected',
  'MethodChosen',
  'DecisionChanged',
  'NoChange',
  'Unresolved',
] as const;
export type MethodDecisionKind = (typeof METHOD_DECISION_KINDS)[number];
export type MethodDecisionRole = 'Live' | 'Shadow';
export type MethodFollowUpKind =
  | 'FirstEvidence'
  | 'Changed'
  | 'UncertaintyResolved'
  | 'Survived'
  | 'Overturned'
  | 'Invalidated'
  | 'Missing';
export type ForecastKind = 'DecisionChange' | 'Resolution' | 'Durability';
export const FORECAST_KINDS: readonly ForecastKind[] = [
  'DecisionChange',
  'Resolution',
  'Durability',
];
export type ForecastScoreStatus = 'Scored' | 'Missing' | 'Ineligible';
export const COMPARISON_PHASES = [
  'Registered',
  'Shadow',
  'VolumeStated',
  'Prospective',
  'Replication',
  'Concluded',
] as const;
export type ComparisonPhase = (typeof COMPARISON_PHASES)[number];
export type ComparisonConclusion =
  'None' | 'Adopted' | 'Retained' | 'StoppedForHarm' | 'Invalidated';
export const POLICY_ARMS = ['Incumbent', 'Challenger', 'SimpleRule'] as const;
export type PolicyArm = (typeof POLICY_ARMS)[number];
export const EVALUATION_KINDS = [
  'Interim',
  'Primary',
  'Replication',
  'Transfer',
  'MemoryAblation',
  'Shadow',
] as const;
export type PolicyEvaluationKind = (typeof EVALUATION_KINDS)[number];
export type DirectorPolicyStatus = 'Active' | 'Superseded' | 'Reverted';
export type PolicyDeterioration =
  | 'None'
  | 'StaleInputs'
  | 'FallingCoverage'
  | 'DeterioratingCalibration'
  | 'WorseOutcome'
  | 'GovernanceCheck';

/** `ResearchMethodDecisionDto`: one recorded decision of the L1 population (recorded BEFORE the work runs). */
export interface ResearchMethodDecision {
  id: number;
  investigationId: number | null;
  questionId: number | null;
  kind: MethodDecisionKind | string;
  role: MethodDecisionRole | string;
  policyKey: string;
  policyDigest: string;
  comparisonId: number | null;
  arm: PolicyArm | string | null;
  assignmentProbability: number | null;
  cycleKey: string;
  familyKey: string;
  partitionKey: string;
  market: string;
  mechanism: string;
  method: string | null;
  questionType: string | null;
  difficulty: number | null;
  queue: string | null;
  exploration: boolean;
  rank: number | null;
  candidateCount: number | null;
  score: number | null;
  /** 1 or 0 for the deterministic ranking — stated, not hidden. */
  selectionProbability: number | null;
  predictedChangeProbability: number | null;
  predictedResolutionProbability: number | null;
  predictedDurabilityProbability: number | null;
  horizonDays: number;
  forecastDueAtUtc: string;
  budgetComputeSeconds: number | null;
  budgetLlmTokens: number | null;
  budgetExposureBuckets: number | null;
  capacityComputeSeconds: number | null;
  remainingExposureBuckets: number | null;
  capacitySlots: number | null;
  modelVersion: string | null;
  contentDigest: string;
  digestValid: boolean;
  recordedAtUtc: string;
}

export interface ResearchMethodFollowUp {
  id: number;
  kind: MethodFollowUpKind | string;
  evidenceRef: string;
  value: boolean | null;
  /** For `Missing`: why (removed, operational end, a shadow selection the live policy never ran …). */
  reason: string;
  details: unknown;
  observedAtUtc: string;
  recordedAtUtc: string;
}

export interface ResearchForecastScore {
  id: number;
  kind: ForecastKind | string;
  role: string;
  policyKey: string;
  status: ForecastScoreStatus | string;
  probability: number | null;
  outcome: boolean | null;
  brier: number | null;
  baseRate: number | null;
  baseRateSample: number;
  baseRateStratum: string;
  baseRateBrier: number | null;
  forecastAtUtc: string;
  outcomeKnownAtUtc: string | null;
  reason: string;
  scoredAtUtc: string;
  ruleVersion: string;
}

export interface ResearchMethodDecisionDetail {
  decision: ResearchMethodDecision;
  /** Every alternative and its ranking (cheapest first for a method choice). */
  alternatives: unknown;
  context: unknown;
  followUps: ResearchMethodFollowUp[];
  scores: ResearchForecastScore[];
  pendingReason: string | null;
}

export interface CalibrationBand {
  band: number;
  from: number;
  to: number;
  n: number;
  meanProbability: number | null;
  observed: number | null;
  wilsonLower: number | null;
  wilsonUpper: number | null;
}

export interface ForecastKindView {
  kind: ForecastKind | string;
  scored: number;
  missing: number;
  ineligible: number;
  pending: number;
  /** scored / (scored + missing). */
  coverage: number | null;
  brier: number | null;
  baseRateBrier: number | null;
  skill: number | null;
  calibration: CalibrationBand[];
  missingReasons: Record<string, number>;
}

export interface ScorecardGroup {
  key: string;
  decisions: number;
  funded: number;
  deferred: number;
  rejected: number;
  scored: number;
  missing: number;
  pending: number;
  coverage: number | null;
  brier: Record<string, number | null>;
  baseRateBrier: Record<string, number | null>;
  resolved: number;
  durableResolutions: number;
  durablePending: number;
  budgetUnits: number;
  budgetUnitsPerDurableResolution: number | null;
  computeSecondsPerDurableResolution: number | null;
  llmTokensPerDurableResolution: number | null;
  exposureBucketsPerDurableResolution: number | null;
  stopsAsserted: number;
  falseStops: number;
  falseStopRate: number | null;
  explorationFunded: number;
  explorationShare: number | null;
}

/** `ResearchScorecardDocument` (`GET scorecard`, and the document of a published one). */
export interface ScorecardDocument {
  rule: string;
  computedAtUtc: string;
  fromUtc: string;
  toUtc: string;
  decisionsByKind: Record<string, number>;
  forecasts: ForecastKindView[];
  overall: ScorecardGroup;
  byFamily: ScorecardGroup[];
  byMarket: ScorecardGroup[];
  byMethod: ScorecardGroup[];
  notes: string;
}

export interface ScorecardSummary {
  id: number;
  period: string;
  fromUtc: string;
  toUtc: string;
  decisions: number;
  scored: number;
  missing: number;
  pending: number;
  coverage: number | null;
  contentDigest: string;
  ruleVersion: string;
  computedAtUtc: string;
}

export interface PublishedScorecard {
  /** Engine gaps/ri: the published scorecard before / after this one (by period start), null at either end. */
  previous?: ScorecardSummary | null;
  next?: ScorecardSummary | null;
  summary: ScorecardSummary;
  document: unknown;
}

export interface PolicyComparisonSummary {
  id: number;
  key: string;
  title: string;
  phase: ComparisonPhase | string;
  conclusion: ComparisonConclusion | string;
  incumbentPolicyKey: string;
  challengerPolicyKey: string;
  registrationDigest: string;
  registeredAtUtc: string;
  shadowStartedAtUtc: string | null;
  volumeStatedAtUtc: string | null;
  assignmentStartedAtUtc: string | null;
  primaryCohortClosedAtUtc: string | null;
  concludedAtUtc: string | null;
  retryOfComparisonId: number | null;
  freshEvidenceAfterUtc: string | null;
  /** Engine gaps/ri: who registered it and the person's reason (null when the worker registered it). */
  registeredBy?: string | null;
  registrationReason?: string | null;
}

export interface PolicyComparisonEvent {
  id: number;
  eventKey: string;
  kind: string;
  summary: string;
  details: unknown;
  atUtc: string;
}

export interface PolicyEvaluation {
  id: number;
  kind: PolicyEvaluationKind | string;
  incumbentFamilies: number;
  challengerFamilies: number;
  incumbentRate: number | null;
  challengerRate: number | null;
  improvement: number | null;
  ciLower: number | null;
  ciUpper: number | null;
  guardrailsHeld: boolean;
  verdict: string;
  reason: string;
  document: unknown;
  inputsDigest: string;
  ruleVersion: string;
  evaluatedAtUtc: string;
}

export interface PolicyArmCount {
  arm: PolicyArm | string;
  cohort: string;
  eligible: number;
  ineligible: number;
}

export interface PolicyComparison {
  summary: PolicyComparisonSummary;
  registration: unknown;
  /** The registration JSON re-verified against its SHA-256 on this read. */
  registrationVerified: boolean;
  verificationProblem: string | null;
  volumeStatement: unknown;
  conclusion: unknown;
  assignments: PolicyArmCount[];
  shadowCycles: number;
  events: PolicyComparisonEvent[];
  latestEvaluations: PolicyEvaluation[];
}

export interface PolicyAssignment {
  id: number;
  partitionKey: string;
  arm: PolicyArm | string;
  probability: number;
  probabilities: unknown;
  draw: number;
  eligibility: 'Eligible' | 'Ineligible' | string;
  ineligibleReason: string | null;
  cohort: string;
  stratum: string;
  mechanism: string;
  market: string;
  heldOutMechanism: boolean;
  heldOutInstrument: boolean;
  laterPeriod: boolean;
  members: string[];
  assignedAtUtc: string;
}

export interface PolicyShadowCycle {
  id: number;
  cycleKey: string;
  queueDigest: string;
  candidates: number;
  capacity: unknown;
  incumbentSelected: number[];
  challengerSelected: number[];
  incumbentPredictedValue: number;
  challengerPredictedValue: number;
  incumbentUnfamiliarFunded: number;
  challengerUnfamiliarFunded: number;
  unfamiliarEligible: number;
  agreement: number;
  recordedAtUtc: string;
}

export interface DirectorPolicyVersion {
  id: number;
  versionNumber: number;
  policyKey: string;
  policyDigest: string;
  status: DirectorPolicyStatus | string;
  comparisonId: number | null;
  predecessorId: number | null;
  baseline: unknown;
  reason: string;
  revertSignal: PolicyDeterioration | string;
  revertDetails: unknown;
  activatedAtUtc: string;
  endedAtUtc: string | null;
  retryEligibleAfterUtc: string | null;
}

export interface DirectorPolicy {
  activePolicyKey: string;
  defaultIncumbent: boolean;
  versions: DirectorPolicyVersion[];
}

export interface ComparisonProtocol {
  key: string;
  schema: string;
  templateDigest: string;
  template: unknown;
  validationProblems: string[];
  familiesPerArm: number;
  replicationFamiliesPerArm: number;
  arms: number;
  enabled: boolean;
  shadowChallenger: boolean;
  prospectiveAssignment: boolean;
  automaticReversion: boolean;
  /** e.g. "External: … it starts with the first House run after release (never backdated)." */
  exitStatus: string;
}

/** `POST method-learning/comparisons` (intel.admin; refused `-11` while RI-11 is off or another comparison is open). */
export interface RegisterComparison {
  key?: string | null;
  freshEvidenceAfterUtc?: string | null;
  /** The person's reason (5–1000) — stored on the comparison, its registered event and the history (engine gaps/ri). */
  reason?: string | null;
}

export interface MethodDecisionQuery {
  investigationId?: number | null;
  kind?: string | null;
  role?: string | null;
  familyKey?: string | null;
  comparisonId?: number | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

// ── RI-12 ──

export type BoundaryKind = 'Confirmation' | 'Handoff';
export const BOUNDARY_KINDS: readonly BoundaryKind[] = ['Confirmation', 'Handoff'];
export type BoundaryOutcome = 'Crossed' | 'Stopped' | 'Replayed';
export const BOUNDARY_OUTCOMES: readonly BoundaryOutcome[] = ['Crossed', 'Stopped', 'Replayed'];
/** The six checks, in the order the engine runs them (`ResearchDecisionBoundaryRules`, `ri-boundary/1`). */
export const BOUNDARY_CHECKS = [
  'eligibility',
  'evidence',
  'objections',
  'budget',
  'permissions',
  'risk',
] as const;

/** `ResearchDecisionBoundaryCheckDto`. `premises` only on the detail. */
export interface BoundaryCheck {
  id: number;
  boundary: BoundaryKind | string;
  subjectRef: string;
  outcome: BoundaryOutcome | string;
  registrationId: number;
  confirmationId: number | null;
  handoffId: number | null;
  strategyId: number | null;
  questionId: number | null;
  agentRunId: number;
  agentStepId: number;
  agentRole: string;
  mandateId: number;
  mandateVersion: number;
  policyVersion: number;
  effectiveLevel: string;
  /** The first check that failed (the stop reason); null when crossed or replayed. */
  stopCheck: string | null;
  reason: string | null;
  premiseDigest: string;
  baselineDigest: string | null;
  /** The premises that differ from the confirmation crossing's (at the handoff). */
  changedPremises: string[];
  /** `[{name, passed, detail}]`. */
  checks: unknown;
  premises?: unknown;
  ruleVersion: string;
  checkedAtUtc: string;
  /** Engine gaps/ri: `linked` | `withheld` | `none` beside each nullable link. */
  confirmationLink?: 'linked' | 'withheld' | 'none' | string;
  handoffLink?: 'linked' | 'withheld' | 'none' | string;
  strategyLink?: 'linked' | 'withheld' | 'none' | string;
  questionLink?: 'linked' | 'withheld' | 'none' | string;
}

export interface BoundaryCheckQuery {
  /** `Confirmation` | `Handoff` (case-insensitive; anything else `-11`). */
  boundary?: string | null;
  outcome?: string | null;
  registrationId?: number | null;
  confirmationId?: number | null;
  agentRunId?: number | null;
  /** feat/ri 16180fd31: the checks about one research question. */
  questionId?: number | null;
  /**
   * feat/ri 16180fd31: the checks about one investigation's QUESTION (a check carries the question, not the investigation); a
   * missing or hidden investigation filters to an empty page, never an error naming it.
   */
  investigationId?: number | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
