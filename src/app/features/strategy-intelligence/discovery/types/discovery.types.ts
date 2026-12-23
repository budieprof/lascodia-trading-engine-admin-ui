/**
 * SMX SX-1 discovery queues — the EXACT engine shapes (engine `feat/sx1` 83b3a22ae: `StrategyIntelligence/Discovery/DiscoveryApi.cs`,
 * `DiscoveryQueueRules.cs`, `DiscoveryReportBuilder.cs`). camelCase with enum NAMES; `bases` / `basis` / report `content`
 * are JSON written with `JsonSerializerDefaults.Web` (camelCase) and read defensively by `model/discovery-logic.ts`.
 */

export type DiscoveryQueue = 'Explore' | 'Challenge' | 'Revisit';
export const DISCOVERY_QUEUES: readonly DiscoveryQueue[] = ['Explore', 'Challenge', 'Revisit'];
export type DiscoveryAdmissionDecision = 'Admitted' | 'Refused';
export type DiscoveryAdmissionSource = 'Framing' | 'Ranking' | 'Reopen';
export type DiscoveryReservationState = 'None' | 'Reserved' | 'Settled';
export type DiscoveryChargeSource = 'Exposure' | 'Budget' | 'RefusedAttempt';
export type DiscoveryOutcomeKind =
  | 'Supported'
  | 'RuledOut'
  | 'Inconclusive'
  | 'NoDecisionChange'
  | 'Unanswerable'
  | 'Stopped'
  | 'Refused'
  | 'ConfirmationRequested'
  | 'Amended';
export const DISCOVERY_OUTCOME_KINDS: readonly DiscoveryOutcomeKind[] = [
  'Supported',
  'RuledOut',
  'Inconclusive',
  'NoDecisionChange',
  'Unanswerable',
  'Stopped',
  'Refused',
  'ConfirmationRequested',
  'Amended',
];
export type DiscoveryReopenDecision =
  'Reopened' | 'NotMaterial' | 'AlreadyOpen' | 'AlreadyRevisited';
export type DiscoveryQueueMode = 'Enforce' | 'Report';

export interface DiscoveryResource {
  computeSeconds: number;
  llmTokens: number;
  trials: number;
  exposureBuckets: number;
}

export interface DiscoveryShares {
  explore: number;
  challenge: number;
  revisit: number;
}

export interface DiscoveryMonthlyBudget {
  computeSeconds: number;
  llmTokens: number;
  trials: number;
  exposureBuckets: number;
}

export interface DiscoveryQueueStatus {
  queue: DiscoveryQueue | string;
  share: number;
  policyVersion: number;
  allotted: DiscoveryResource;
  charged: DiscoveryResource;
  openReserved: DiscoveryResource;
  headroom: DiscoveryResource;
  openInvestigations: number;
  /** False = computed from the policy now (the worker has not written the month's row yet). */
  stored: boolean;
}

export interface DiscoveryStatus {
  platformEnabled: boolean;
  enabled: boolean;
  mode: DiscoveryQueueMode | string;
  source: string;
  periodStartUtc: string;
  policyVersion: number;
  shares: DiscoveryShares;
  monthlyBudget: DiscoveryMonthlyBudget;
  queues: DiscoveryQueueStatus[];
}

export interface DiscoveryQueueBudget {
  id: number;
  periodStartUtc: string;
  queue: DiscoveryQueue | string;
  policyVersion: number;
  share: number;
  allotted: DiscoveryResource;
  basis: unknown;
  knownAtUtc: string;
}

export interface DiscoveryBasisCheck {
  /** `newData` | `correctedAssumption` | `materialControl`. */
  basis: string;
  verified: boolean;
  evidence: string;
}

export interface DiscoveryAdmission {
  id: number;
  investigationId: number | null;
  questionId: number | null;
  priorInvestigationId: number | null;
  queue: DiscoveryQueue | string;
  declaredQueue: string | null;
  decision: DiscoveryAdmissionDecision | string;
  source: DiscoveryAdmissionSource | string;
  mode: DiscoveryQueueMode | string;
  wouldRefuse: boolean;
  title: string;
  classificationReason: string;
  /** `DiscoveryBasisCheck[]`. */
  bases: unknown;
  refusalReason: string | null;
  policyVersion: number;
  periodStartUtc: string;
  mandateId: number | null;
  reservationState: DiscoveryReservationState | string;
  reserved: DiscoveryResource;
  reservedAtUtc: string | null;
  settledAtUtc: string | null;
  wouldRefuseDispatch: string | null;
  actor: string;
  knownAtUtc: string;
  /** Engine 87d57c2fd: the `asOf` instant this row was projected to (null = read now). */
  asOfUtc?: string | null;
  /** UX gaps 2026-12-23 (engine 52637aa35): the programme the reservation's mandate runs in (null = none shown). */
  programmeId?: number | null;
}

/** `totals` of `discovery/admissions/list` (engine 52637aa35): over every admission the filters select, never the page. */
export interface DiscoveryAdmissionTotals {
  total: number;
  byDecision: Record<string, number>;
  byQueue: Record<string, number>;
  wouldRefuse: number;
}

/** `totals` of `discovery/outcomes/list` (engine 52637aa35): over every outcome the filters select, never the page. */
export interface DiscoveryOutcomeTotals {
  total: number;
  byKind: Record<string, number>;
  byQueue: Record<string, number>;
}

export interface DiscoveryCharge {
  id: number;
  queue: DiscoveryQueue | string;
  investigationId: number | null;
  mandateId: number | null;
  sourceKind: DiscoveryChargeSource | string;
  sourceKey: string;
  attribution: string;
  periodStartUtc: string;
  amount: DiscoveryResource;
  outcomesVisible: boolean;
  symbol: string | null;
  timeframe: string | null;
  outcomeFamily: string | null;
  freshnessReportOnly: boolean;
  queueReportOnly: boolean;
  note: string | null;
  occurredAtUtc: string;
  knownAtUtc: string;
  /** UX gaps 2026-12-23: the programme the charged mandate runs in (null = none). */
  programmeId?: number | null;
}

export interface DiscoveryOutcome {
  id: number;
  investigationId: number;
  questionId: number | null;
  queue: DiscoveryQueue | string;
  kind: DiscoveryOutcomeKind | string;
  investigationOutcome: string;
  findingId: number | null;
  evidenceState: string | null;
  title: string;
  statement: string | null;
  reopenCondition: string | null;
  reason: string | null;
  variantsRun: number;
  handoffId: number | null;
  strategyId: number | null;
  spent: DiscoveryResource;
  attempts: number;
  periodStartUtc: string;
  endedAtUtc: string;
  knownAtUtc: string;
}

export interface DiscoveryReopen {
  id: number;
  priorInvestigationId: number;
  correctionKey: string;
  dependencyFlagId: number | null;
  findingId: number | null;
  decision: DiscoveryReopenDecision | string;
  reopenedInvestigationId: number | null;
  reason: string;
  correctionRaisedAtUtc: string;
  knownAtUtc: string;
}

export interface DiscoveryRevisitCheck {
  priorInvestigationId: number;
  priorEnded: boolean;
  wouldAdmit: boolean;
  bases: DiscoveryBasisCheck[];
  refusalReason: string | null;
}

export interface DiscoveryReportSummary {
  id: number;
  periodStartUtc: string;
  periodEndUtc: string;
  version: number;
  admissions: number;
  noAdmissions: boolean;
  investigationsEnded: number;
  ruledOut: number;
  uncertain: number;
  furtherSpendingWouldHelp: boolean;
  summary: string;
  mode: string;
  policyVersion: number;
  generatedBy: string;
  generatedAtUtc: string;
  knownAtUtc: string;
}

export interface DiscoveryReport {
  report: DiscoveryReportSummary;
  /** `DiscoveryReportContent`. */
  content: unknown;
  contentDigest: string;
  /** False = the month to date, built now and not stored. */
  stored: boolean;
}

// ── Report content (`DiscoveryReportContent`, camelCase) ──

export interface ReportQueueSection {
  queue: string;
  share: number;
  allotted: DiscoveryResource;
  charged: DiscoveryResource;
  openReserved: DiscoveryResource;
  headroom: DiscoveryResource;
  computeUtilisation: number;
  admitted: number;
  refused: number;
  wouldRefuse: number;
  ended: number;
  open: number;
  outcomes: Record<string, number>;
  searches: number;
  refusedAttempts: number;
  freshnessReportOnlyCharges: number;
  deferredForBudget: number;
  wouldHelp: boolean;
  spendingReasons: string[];
}

export interface DiscoveryReportContent {
  periodStartUtc: string;
  periodEndUtc: string;
  policyVersion: number;
  mode: string;
  knownAtUtc: string;
  admissions: number;
  noAdmissions: boolean;
  admissionsNote: string;
  admittedStrategies: {
    handoffId: number;
    strategyId: number;
    queue: string;
    investigationId: number | null;
    atUtc: string;
  }[];
  queues: ReportQueueSection[];
  investigationsEnded: number;
  ruledOutCount: number;
  ruledOut: {
    investigationId: number;
    queue: string;
    findingId: number | null;
    title: string;
    statement: string | null;
    evidenceState: string | null;
    reopenCondition: string | null;
    variantsRun: number;
  }[];
  uncertainCount: number;
  uncertainty: {
    investigationId: number;
    queue: string;
    why: string;
    evidenceState: string | null;
    smallestNextObservation: string | null;
    instrument: string | null;
    freshHistoryRemains: boolean;
  }[];
  refusedRevisitCount: number;
  refusedRevisits: {
    admissionId: number;
    priorInvestigationId: number | null;
    title: string;
    reason: string | null;
    enforced: boolean;
    atUtc: string;
  }[];
  reopens: {
    priorInvestigationId: number;
    correctionKey: string;
    decision: string;
    reopenedInvestigationId: number | null;
    reason: string;
  }[];
  preserved: {
    findingsRecorded: number;
    negativeFindings: number;
    inconclusiveFindings: number;
    variantsRun: number;
    exposuresCharged: number;
    trialsCharged: number;
    historyBucketsCharged: number;
    exposuresOutsideQueues: number;
    trialsOutsideQueues: number;
    freshHistory: {
      symbol: string;
      family: string;
      untouched: number;
      developmentUsed: number;
      spent: number;
    }[];
  };
  furtherSpendingWouldHelp: boolean;
  furtherSpending: string;
  limits: string[];
  summary: string;
}

// ── Queries ──

export interface AsOfQuery {
  asOf?: string | null;
}
export interface AdmissionQuery extends AsOfQuery {
  queue?: string | null;
  decision?: string | null;
  period?: string | null;
  wouldRefuse?: boolean | null;
  /** UX gaps 2026-12-23: only one RI investigation's admissions. */
  investigationId?: number | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface ChargeQuery extends AsOfQuery {
  queue?: string | null;
  sourceKind?: string | null;
  period?: string | null;
  investigationId?: number | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface OutcomeQuery extends AsOfQuery {
  queue?: string | null;
  kind?: string | null;
  period?: string | null;
  /** UX gaps 2026-12-23: only one RI investigation's outcome. */
  investigationId?: number | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface ReopenQuery extends AsOfQuery {
  decision?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface RevisitCheckQuery {
  priorInvestigationId: number;
  control?: string | null;
  correctedAssumption?: string | null;
}
