/**
 * Portfolio Intelligence PI-2 "Compare" DTOs — engine `feat/ri` 7e32901e7 (PI-2 final, merged) (`Comparisons/PortfolioComparisonApi.cs`,
 * `Replay/ReplayModel.cs`, `Divergence/DivergenceInspector.cs`, `Uncertainty/ComparisonUncertainty.cs`,
 * `Decision/ComparisonDecisionRule.cs`, `Rules/AccountRules.cs`). The DTOs carry several payloads as JSON STRINGS
 * (`resultJson`, `decisionJson`, `uncertaintyJson`, …) serialised camelCase with enum names (`ReplayJson.Options`, nulls
 * omitted): the `*Payload` interfaces below describe them, and `model/pi-compare.ts` parses them defensively (a payload
 * that does not parse is shown as unavailable, never guessed).
 */

export type PortfolioComparisonKind = 'WhatDidThisAdd' | 'ExplicitAlternatives';
export type PortfolioComparisonEntryPoint = 'Account' | 'Strategy' | 'PortfolioBacktest';
export type PortfolioComparisonStatus =
  'Queued' | 'Running' | 'Completed' | 'Failed' | 'Deferred' | 'Refused' | 'Stale';
export type PortfolioSimulatorKind = 'StoredPrediction' | 'ReExecution' | 'Mixed';
export type PortfolioAlternativeKind =
  'Keep' | 'ReduceLeaveUnused' | 'AddSubstitute' | 'ChangePolicy' | 'Defer';
export type PortfolioAlternativeRole =
  'Incumbent' | 'ReduceControl' | 'Proposal' | 'Removal' | 'DeferOption';
export type PortfolioEvidenceLabel = 'Exploratory' | 'Prospective' | 'Mixed';
export type PortfolioDivergenceKind =
  'Membership' | 'Displaced' | 'Admitted' | 'Resized' | 'ExitChanged' | 'Unmatched' | 'Residual';

export const DIVERGENCE_KINDS: readonly PortfolioDivergenceKind[] = [
  'Membership',
  'Displaced',
  'Admitted',
  'Resized',
  'ExitChanged',
  'Unmatched',
  'Residual',
];

export interface PortfolioAlternativeDto {
  id: number;
  ordinal: number;
  kind: PortfolioAlternativeKind | string;
  role: PortfolioAlternativeRole | string;
  label: string;
  definitionJson: string;
  fundingSourceJson: string | null;
  resultJson: string | null;
  netResult: number | null;
  incumbentNet: number | null;
  candidateNet: number | null;
  maxDrawdownPct: number | null;
  ruledOutByConstraint: string | null;
  evidenceRejected: boolean;
}

/** `GET comparisons/{id}` (detail: every JSON field) and the rows of `GET comparisons/list` (summary: detail JSON null). */
export interface PortfolioComparisonDto {
  id: number;
  kind: PortfolioComparisonKind | string;
  entryPoint: PortfolioComparisonEntryPoint | string;
  status: PortfolioComparisonStatus | string;
  tradingAccountId: number | null;
  portfolioBacktestRunId: number | null;
  subjectStrategyId: number | null;
  objectiveVersion: number | null;
  rulesVersion: number | null;
  startStateDigest: string | null;
  startStateJson: string | null;
  windowFromUtc: string;
  windowToUtc: string;
  costModelKey: string | null;
  costModelIsAccounts: boolean;
  informationCutoffUtc: string;
  simulator: PortfolioSimulatorKind | string | null;
  simulatorJson: string | null;
  trialFamilyKey: string | null;
  trialCount: number;
  freshnessJson: string | null;
  evidenceLabel: PortfolioEvidenceLabel | string | null;
  residualsJson: string | null;
  unreconstructableJson: string | null;
  uncertaintyJson: string | null;
  complianceJson: string | null;
  decisionJson: string | null;
  requestJson: string;
  requestedByKind: string;
  requestedById: string;
  queuedAtUtc: string;
  startedAtUtc: string | null;
  completedAtUtc: string | null;
  failureReason: string | null;
  attempts: number;
  elapsedMs: number | null;
  engineVersion: string | null;
  alternatives: PortfolioAlternativeDto[];
  /** PI-3 (engine feat/ri 112c19860): the policy revision the comparison was saved from (absent on older engines). */
  policyId?: number | null;
  policyVersion?: number | null;
  policyHash?: string | null;
  /** `pi-result-digest/1` stored at completion (what `POST comparisons/{id}/reproduce` checks). */
  resultDigest?: string | null;
  /** Set when a later policy revision changed a stage this result ran on (the result is stale). */
  invalidatedAtUtc?: string | null;
  invalidatedByPolicyVersion?: number | null;
  invalidationReason?: string | null;
  /** Detail only: the diagnose-before-reallocating report (`DiagnosisReport`) as a JSON string. */
  diagnosisJson?: string | null;
}

export interface PortfolioDivergenceDto {
  id: number;
  alternativeId: number;
  baselineAlternativeId: number;
  sequence: number;
  kind: PortfolioDivergenceKind | string;
  isFirst: boolean;
  isFirstCollision: boolean;
  atUtc: string;
  opportunityId: string | null;
  strategyId: number | null;
  competingOrdersJson: string | null;
  availableCapacity: string | null;
  bindingConstraint: string | null;
  displacedChainJson: string | null;
  pathsJson: string | null;
  netEffect: number;
  causeSequence: number | null;
  label: string | null;
}

export interface PortfolioAttributionDto {
  id: number;
  strategyId: number | null;
  memberKey: string;
  recordedContribution: number | null;
  removalEffect: number | null;
  replacementEffect: number | null;
  reduceControlEffect: number | null;
  jointGroupKey: string | null;
  uncertainty: number | null;
  uncertaintyJson: string | null;
  computationId: number | null;
  notesJson: string | null;
}

/** `GET comparisons/list?accountId&strategyId&status&currentPage&itemCountPerPage`. */
export interface ComparisonListQuery {
  accountId?: number | null;
  strategyId?: number | null;
  status?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

export interface DivergenceQuery {
  alternativeId?: number | null;
  baselineAlternativeId?: number | null;
  firstOnly?: boolean;
  kind?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/**
 * `POST comparisons` (portfolio.manage) body — "What did this strategy add?" uses `kind: WhatDidThisAdd` with
 * `subjectStrategyIds` and the account (or the portfolio backtest). Explicit alternatives are a later Portfolio Studio
 * workspace; the console sends only what the entry points need.
 */
export interface QueueComparisonRequest {
  kind: PortfolioComparisonKind;
  entryPoint?: PortfolioComparisonEntryPoint | null;
  tradingAccountId?: number | null;
  portfolioBacktestRunId?: number | null;
  subjectStrategyIds: number[];
  fromUtc?: string | null;
  toUtc?: string | null;
  purpose?: 'Exploratory' | 'Confirmation';
  objectiveVersion?: number | null;
  idempotencyKey?: string | null;
  /** PI-3: save the comparison from a policy revision (kind `ExplicitAlternatives`; default its current version). */
  policyId?: number | null;
  policyVersion?: number | null;
}

// ── Parsed JSON payloads (camelCase, nulls omitted → every field optional) ──

export interface ReplayDrawdownPayload {
  amount?: number;
  pct?: number;
  peakUtc?: string;
  troughUtc?: string;
}

export interface ReplayMemberResultPayload {
  memberKey: string;
  strategyId?: number;
  name?: string;
  isCandidate?: boolean;
  weight?: number;
  net?: number;
  costs?: number;
  trades?: number;
  refused?: number;
  riskTaken?: number;
}

export interface ReplayEquityPointPayload {
  atUtc: string;
  equity: number;
  balance?: number;
  drawdownPct?: number;
  openPositions?: number;
  openRisk?: number;
  marginUsed?: number;
}

export interface AccountRuleBreachPayload {
  atUtc: string;
  rule: string;
  value: number;
  limit: number;
  detail: string;
  day: string;
}

export interface AccountDayBoundaryPayload {
  day: string;
  resetUtc: string;
  utcOffset: string;
  dailyLossReference?: number;
  dailyLossLimit?: number;
  dailyLossFloor?: number;
  drawdownFloor?: number;
}

export interface AccountCompliancePayload {
  status: string;
  ruleSetVersion?: number;
  ruleSetSource?: string;
  clockZoneId?: string;
  dailyResetTime?: string;
  modelled?: string[];
  missing?: string[];
  breaches?: AccountRuleBreachPayload[];
  boundaries?: AccountDayBoundaryPayload[];
  entriesRefusedOutsideWindows?: number;
}

export interface InformationViolationPayload {
  decisionAtUtc: string;
  opportunityId: string;
  field: string;
  availableAtUtc: string;
  detail: string;
}

/** `PortfolioAlternative.resultJson` (`PortfolioComparisonRunner.Summary`). */
export interface AlternativeResultPayload {
  startEquity?: number;
  endEquity?: number;
  net?: number;
  incumbentNet?: number;
  candidateNet?: number;
  maxDrawdown?: ReplayDrawdownPayload;
  costs?: number;
  peakMarginUsed?: number;
  peakMarginUsePct?: number;
  peakConcentration?: number;
  turnover?: number;
  unusedSlotShare?: number;
  unusedBudgetShare?: number;
  opportunities?: number;
  taken?: number;
  refused?: number;
  refusalsByConstraint?: Record<string, number>;
  collisions?: number;
  members?: ReplayMemberResultPayload[];
  compliance?: AccountCompliancePayload;
  unknownOutcomes?: string[];
  unknownOutcomeCount?: number;
  informationViolations?: InformationViolationPayload[];
  costModelKey?: string;
  costModelIsAccounts?: boolean;
  reconciled?: boolean;
  simulator?: string;
  notes?: string[];
  blockClock?: string;
  curve?: ReplayEquityPointPayload[];
  dailyPnl?: Record<string, number>;
}

export interface AlternativeJudgementPayload {
  ordinal: number;
  label: string;
  kind: string;
  role: string;
  verdict: string;
  reasons?: string[];
  ruledOutByConstraint?: string;
}

export interface ClaimJudgementPayload {
  claim: string;
  alternative: string;
  stands: boolean;
  reason: string;
}

/** `decisionJson` (`ComparisonDecision`): Keep or Defer only at P1; a ShadowCandidate never applies anything. */
export interface ComparisonDecisionPayload {
  disposition: string;
  shadowCandidate?: string;
  alternatives?: AlternativeJudgementPayload[];
  claims?: ClaimJudgementPayload[];
  reasons?: string[];
  withdrawnConclusions?: string[];
  firstUnavailableObservation?: InformationViolationPayload;
  summary: string;
}

export interface IntervalResultPayload {
  method?: string;
  level?: number;
  n?: number;
  estimate?: number;
  low?: number;
  high?: number;
  includesZero?: boolean;
  note?: string;
}

export interface PairedResultPayload {
  n?: number;
  meanDifference?: number;
  low?: number;
  high?: number;
  pValue?: number;
  intervalIncludesZero?: boolean;
  method?: string;
}

export interface StatResultPayload<T> {
  computationId?: number;
  result?: T;
  serviceVersion?: string;
}

export interface AlternativeUncertaintyPayload {
  alternative: string;
  paired?: {
    clock?: string;
    population?: string;
    blocks?: number;
    blockLength?: number;
    total?: number;
    paired?: StatResultPayload<PairedResultPayload>;
    largestBlockShare?: number;
    largestBlockDay?: string;
    totalWithoutLargestBlock?: number;
    oneBlockExplains?: boolean;
  };
  episodes?: {
    count?: number;
    episodes?: { fromUtc: string; toUtc: string; decisions: number; effect: number }[];
    interval?: StatResultPayload<IntervalResultPayload>;
    provisional?: boolean;
    note?: string;
  };
  stressDays?: { day: string; keepPnl: number; alternativePnl: number }[];
  costSensitivity?: {
    multiplier: number;
    keepNet: number;
    alternativeNet: number;
    difference: number;
    sameSignAsBase: boolean;
  }[];
  deflatedSignificance?: StatResultPayload<Record<string, unknown>>;
}

export interface ComparisonStatisticEntryPayload {
  alternative: string;
  value?: number;
  comparable?: boolean;
  refusalReason?: string;
  mismatches?: string[];
  declaration?: {
    name?: string;
    population?: string;
    populationKind?: string;
    denominator?: string;
    units?: string;
    currency?: string;
    clock?: string;
    missingTreatment?: string;
    windowFromUtc?: string;
    windowToUtc?: string;
  };
  pairedComputationId?: number;
  episodeComputationId?: number;
  significanceComputationId?: number;
}

export interface JointLossPayload {
  averageCorrelation?: number;
  losingDays?: number;
  jointLossDays?: number;
  jointLossShare?: number;
  worstDays?: string[];
  worstDaysJoint?: number;
  concentrationHidden?: boolean;
  provisional?: boolean;
  episodes?: { day: string; members: string[]; loss: number }[];
}

/** `uncertaintyJson`: per alternative ordinal (object keys are strings), joint losses, statistic verdicts. */
export interface ComparisonUncertaintyPayload {
  perAlternative?: Record<string, AlternativeUncertaintyPayload>;
  jointLosses?: JointLossPayload;
  statistics?: ComparisonStatisticEntryPayload[];
  significance?: {
    familyKey?: string;
    symbol?: string;
    timeframe?: string;
    fromUtc?: string;
    toUtc?: string;
    trialCount?: number;
  };
}

export interface UnreconstructableItemPayload {
  what: string;
  why: string;
  blocking: boolean;
}

export interface FreshnessPayload {
  looks?: {
    symbol?: string;
    timeframe?: string;
    family?: string;
    purpose?: string;
    allowed?: boolean;
    refusalCode?: string;
    reason?: string;
    state?: string;
  }[];
  reused?: string[];
  label?: string;
  note?: string;
}

export interface CapacitySnapshotPayload {
  openPositions?: number;
  maxPositions?: number;
  openRisk?: number;
  openRiskLimit?: number;
  marginUsed?: number;
  marginLimit?: number;
  equity?: number;
  freeSlots?: number;
}

export interface CompetingOrderPayload {
  opportunityId: string;
  memberKey: string;
  priorityRankInAlternative: number;
  alternativeVerdict: string;
  baselineVerdict?: string;
  binding?: string;
}

export interface ChainLinkPayload {
  sequence: number;
  kind: string;
  atUtc: string;
  opportunityId?: string;
  memberKey: string;
  netEffect: number;
  mechanism: string;
}

export interface DivergencePathsPayload {
  baselineEquityAt: number;
  alternativeEquityAt: number;
  baselineEnd: number;
  alternativeEnd: number;
  endDifference: number;
}

export interface DivergenceCapacityPayload {
  baseline?: CapacitySnapshotPayload;
  alternative?: CapacitySnapshotPayload;
  holders?: string[];
}
