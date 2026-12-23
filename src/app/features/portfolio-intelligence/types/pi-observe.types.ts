import type { LinkState } from '../model/pi-availability';

/**
 * PI-5 "Observe" — EXACT engine shapes (feat/ri 548e89e6d: `PortfolioIntelligence/Observe/PortfolioObserveApi.cs`,
 * `Scorecard.cs`, `Calibration.cs`, `AuthorityCriteria.cs`, enums `PortfolioIntelligenceObserveEnums.cs`). camelCase, enum
 * NAMES. `JsonElement` members (`unknown` here) are read defensively by `model/pi-observe.ts`. Observe only: nothing is applied
 * (`appliedAtUtc` stays null until PI-6 applies a change).
 */

export type DecisionDisposition = 'Keep' | 'Defer' | 'Shadow' | 'Restrict' | 'Apply';
export const DECISION_DISPOSITIONS: readonly DecisionDisposition[] = [
  'Keep',
  'Defer',
  'Shadow',
  'Restrict',
  'Apply',
];
export type DecisionStatus =
  'Registered' | 'Shadowing' | 'AwaitingScore' | 'Scored' | 'Unscorable' | 'Halted';
export const DECISION_STATUSES: readonly DecisionStatus[] = [
  'Registered',
  'Shadowing',
  'AwaitingScore',
  'Scored',
  'Unscorable',
  'Halted',
];
export type DecisionOptionRole = 'Previous' | 'Proposal' | 'Rejected' | 'Control' | 'DeferOption';
export type FollowUpKind = 'Interim' | 'Final';
export type FollowUpStatus = 'Computed' | 'StartStateChanged' | 'Unreconstructable';
export type DecisionOutcome =
  'Beneficial' | 'Harmful' | 'NotWorthwhile' | 'NoChangeValuable' | 'NoChangeMissedImprovement';
export type AuthorityLevel = 'P0' | 'P1' | 'P2' | 'P3';

/** `PortfolioDecisionOptionDto`: one alternative of the decision, with the constraint that ruled it out. */
export interface PortfolioDecisionOption {
  id: number;
  ordinal: number;
  comparisonAlternativeId: number | null;
  kind: string;
  role: DecisionOptionRole | string;
  label: string;
  isChosen: boolean;
  isLive: boolean;
  policyHash: string | null;
  verdict: string;
  rejectedReason: string | null;
  ruledOutByConstraint: string | null;
  comparisonEffect: number | null;
  expectedEffect: number | null;
  predictedLow: number | null;
  predictedHigh: number | null;
  probabilityBeneficial: number | null;
  expectedMechanism: string | null;
  shadowSelected: boolean;
  inclusionProbability: number;
  sampleRank: number | null;
  samplingReason: string | null;
  policy: unknown;
}

/** `PortfolioDecisionScoreDto`: the score at the horizon — four scores kept apart, and "would doing nothing have been better". */
export interface PortfolioDecisionScore {
  id: number;
  decisionId: number;
  outcome: DecisionOutcome | string;
  proposedChange: boolean;
  prospective: boolean;
  scoredAtUtc: string;
  horizonEndUtc: string;
  netEffect: number | null;
  expectedEffect: number | null;
  predictedLow: number | null;
  predictedHigh: number | null;
  probabilityBeneficial: number | null;
  intervalHit: boolean | null;
  brierComponent: number | null;
  retrievalScore: number;
  numbersScore: number;
  interpretationScore: number;
  actionScore: number;
  doingNothingBetter: boolean | null;
  doingNothingMargin: number | null;
  measures: unknown;
  calibration: unknown;
  mechanism: unknown;
  explanation: unknown;
  prospectiveChecks: unknown;
}

/** `PortfolioDecisionDto` (list rows; the detail adds the frozen state, evidence, prediction, options and score). */
export interface PortfolioDecision {
  id: number;
  tradingAccountId: number;
  source: string;
  comparisonId: number;
  proposalId: number | null;
  commissionId: number | null;
  /** `linked` | `withheld` (rests on research hidden from you; the id is null on purpose) | `none` (engine 5381633de). */
  proposalLink?: LinkState | string;
  commissionLink?: LinkState | string;
  disposition: DecisionDisposition | string;
  dispositionReason: string;
  levelAtDecision: AuthorityLevel | string;
  proposedChange: boolean;
  objectiveVersion: number | null;
  objectivePurpose: string;
  minimumWorthwhileChange: number;
  horizonTradingDays: number;
  horizonClock: string;
  recordedAtUtc: string;
  shadowFromUtc: string;
  horizonEndUtc: string;
  status: DecisionStatus | string;
  statusReason: string | null;
  expiredAtUtc: string | null;
  expiryReason: string | null;
  followUpCount: number;
  lastFollowUpAtUtc: string | null;
  haltedAtUtc: string | null;
  environmentKey: string;
  quantityViolations: number;
  /** Null under Observe; set once by PI-6 when an Applied application of this decision exists. */
  appliedAtUtc: string | null;
  version: number;
  /** The account's currency (gap closure, contract §8) — list rows AND detail. Absent from an older engine. */
  currency?: string | null;
  /** The decision's application (the newest), or null when none. */
  applicationId?: number | null;
  applicationStatus?: string | null;
  stateDigest?: string;
  state?: unknown;
  stateContext?: unknown;
  evidenceIdentity?: unknown;
  prediction?: unknown;
  budget?: unknown;
  retrieval?: unknown;
  quantityProvenance?: unknown;
  level?: unknown;
  environment?: unknown;
  reversalCondition?: unknown;
  options?: PortfolioDecisionOption[] | null;
  score?: PortfolioDecisionScore | null;
}

/** `PortfolioDecisionFollowUpDto`: actual (the live account) and hypothetical (the shadow paths) kept apart. */
export interface PortfolioDecisionFollowUp {
  id: number;
  sequence: number;
  kind: FollowUpKind | string;
  status: FollowUpStatus | string;
  statusReason: string | null;
  atUtc: string;
  windowFromUtc: string;
  windowToUtc: string;
  actualNet: number | null;
  actualCosts: number | null;
  replayResidual: number | null;
  replayWithinTolerance: boolean | null;
  divergenceReason: string | null;
  intended: unknown;
  permitted: unknown;
  realised: unknown;
  /** The hypothetical shadow outcome (only with `includeShadows`). */
  shadow: unknown;
  replayFidelity: unknown;
  assumptions: unknown;
  running: unknown;
  inputsDigest: string;
}

export interface DecisionListQuery {
  accountId?: number | null;
  /** Decisions of one comparison (contract §8). */
  comparisonId?: number | null;
  disposition?: string | null;
  status?: string | null;
  proposed?: boolean | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface HaltDecisionRequest {
  reason: string;
  expectedVersion?: number | null;
}

// ── scorecard (FR-P24) ──

export interface ScoreRatio {
  count: number;
  denominator: number;
}

export interface Measured {
  value: number | null;
  n: number;
  units: string;
  /** Set ONLY on money measures (incrementalNet*, noChangeValueMean, actualCosts); null elsewhere and when mixed (contract §4). */
  currency?: string | null;
}

export interface CalibrationBand {
  from: number;
  to: number;
  count: number;
  meanPredicted: number | null;
  observedRate: number | null;
}

export interface CalibrationReport {
  version: string;
  predictions: number;
  nominalCoverage: number;
  intervalHits: number;
  coverage: number | null;
  coverageLow: number | null;
  coverageHigh: number | null;
  coverageWithinTolerance: boolean;
  brier: number | null;
  brierReference: number;
  meanPredicted: number | null;
  observedRate: number | null;
  inTheLargeError: number | null;
  meanAbsoluteZ: number | null;
  bands: CalibrationBand[];
  withinTolerance: boolean;
  reasons: string[];
}

export interface ScorecardGroup {
  objective: string;
  environment: string;
  decisions: number;
  changes: number;
  noChange: number;
  outcomes: Record<string, number>;
  incrementalNetTotal: Measured;
  incrementalNetMean: Measured;
  noChangeValueMean: Measured;
  drawdownDepthPct: Measured;
  drawdownDepthChangePct: Measured;
  drawdownDurationDays: Measured;
  drawdownDurationChangeDays: Measured;
  jointLossDays: Measured;
  jointLossDaysChange: Measured;
  turnover: Measured;
  actualCosts: Measured;
  unusedCapacityShare: Measured;
  falseAdmissions: ScoreRatio;
  missedOpportunities: ScoreRatio;
  detectionDelayHours: Measured;
  retrievalScore: Measured;
  numbersScore: Measured;
  interpretationScore: Measured;
  actionScore: Measured;
  doingNothingBetter: ScoreRatio;
  calibration: CalibrationReport;
}

export interface ScorecardPopulation {
  registered: number;
  pending: number;
  awaitingScore: number;
  scored: number;
  unscorable: number;
  halted: number;
  nonProspective: number;
  unscorableReasons: Record<string, number>;
}

export interface ScorecardReport {
  version: string;
  tradingAccountId: number | null;
  population: ScorecardPopulation;
  overall: ScorecardGroup;
  byObjective: ScorecardGroup[];
  byEnvironment: ScorecardGroup[];
  cells: ScorecardGroup[];
  notes: string[];
  /** The engine clock when the report was built (contract §4) — the page's as-of. */
  computedAtUtc?: string | null;
  /** The newest score it includes; null when none. */
  latestScoredAtUtc?: string | null;
  /** The account's currency; for the organisation the one every account shares — null when mixed or none. */
  currency?: string | null;
  currencies?: string[] | null;
  currencyMixed?: boolean | null;
}

// ── P2 authority (§8.3) ──

/** One numeric bar of a criterion (`AuthorityBarValue`): `current comparator required`, in `unit`; `met` is that comparison. */
export interface AuthorityBarValue {
  name: string;
  current: number | null;
  required: number | null;
  /** `>=` | `>` | `<=` | `==`. */
  comparator: string;
  /** `authorityLevel` | `tradingDays` | `episodes` | `proposals` | `accountCurrency` | `percentagePoints` | `days` | … */
  unit: string;
  met: boolean;
  /** Set when `unit == "accountCurrency"` (contract §6). */
  currency?: string | null;
}

/**
 * `AuthorityCriterion`. The text (`measured`, `bar`) is unchanged; the numbers (feat/ri 16180fd31) sit beside it: a single-bar
 * criterion has `current` / `required` / `comparator` / `unit` and one part; a compound one leaves the top level null and lists
 * every bar in `parts`. Null on the PI-5 P2 criteria. On DEMOTION rows `met` means the trigger FIRED.
 */
export interface AuthorityCriterion {
  key: string;
  statement: string;
  measured: string;
  bar: string;
  met: boolean;
  denominator?: number | null;
  current?: number | null;
  required?: number | null;
  comparator?: string | null;
  unit?: string | null;
  parts?: AuthorityBarValue[] | null;
  /** Set when `unit == "accountCurrency"` (contract §6). */
  currency?: string | null;
}

export interface AuthorityVerdict {
  version: string;
  earnedLevel: AuthorityLevel | string;
  p2Eligible: boolean;
  demoted: boolean;
  scoredProposals: number;
  nonProspectiveExcluded: number;
  duplicateProposalsExcluded: number;
  calibration: CalibrationReport;
  criteria: AuthorityCriterion[];
  demotion: AuthorityCriterion[];
  reasons: string[];
}

export interface PortfolioAuthorityEvaluation {
  id: number;
  earnedLevel: AuthorityLevel | string;
  previousLevel: AuthorityLevel | string | null;
  promoted: boolean;
  demoted: boolean;
  p2Eligible: boolean;
  scoredProposals: number;
  quantityViolations: number;
  nonProspectiveExcluded: number;
  calibrationWithinTolerance: boolean;
  criteriaVersion: string;
  evaluatedAtUtc: string;
  criteria: unknown;
  calibration: unknown;
  demotion: unknown;
  reasons: unknown;
}

/** `GET authority`: the latest RECORDED evaluation and the verdict as it would be computed now (not recorded). */
export interface PortfolioAuthority {
  recorded: PortfolioAuthorityEvaluation | null;
  current: AuthorityVerdict;
  maxLevel: AuthorityLevel | string;
  note: string;
  /** The engine clock when `current` was computed (contract §6) — the page's as-of. */
  computedAtUtc?: string | null;
  /** The organisation's shared currency, or null when mixed / none. */
  currency?: string | null;
}
