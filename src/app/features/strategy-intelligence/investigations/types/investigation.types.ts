/**
 * SMX SX-6 cross-capability investigation — the EXACT engine shapes (feat/ri 9326a5566,
 * `StrategyIntelligence/CrossCapability/CrossCapabilityApi.cs`, `CrossCapabilityDecision.cs`, `CrossCapabilityCritic.cs`,
 * `CrossCapabilityTimeline.cs`, enums `StrategyIntelligenceCrossCapabilityEnums.cs`). The DTO's strings are enum NAMES; the
 * `JsonElement` members are the stored JSON documents (camelCase, web defaults) and are read defensively by
 * `model/investigation-logic.ts`.
 */

export const CROSS_CAUSES = [
  'NormalVariation',
  'SignalWeakened',
  'ExecutionCostOnly',
  'InputCorrected',
  'BetterOpportunitiesDisplaced',
  'InsufficientEvidence',
] as const;
export type CrossCapabilityCause = (typeof CROSS_CAUSES)[number];

export const CROSS_STATES = [
  'Diagnosed',
  'ActionsApplied',
  'ActionsWithheld',
  'EvidenceIncomplete',
  'ReportOnly',
] as const;
export type CrossCapabilityState = (typeof CROSS_STATES)[number];

export type RecommendationVerdict = 'None' | 'Agrees' | 'Blocked';

/** `StrategyInvestigationEffectDto`: one keyed effect (each applied exactly once per organisation). */
export interface StrategyInvestigationEffect {
  id: number;
  effectKey: string;
  kind: string;
  /** e.g. `investigation:123`, `wake:…`, `execution-route:7`; null when it names nothing. */
  targetRef: string | null;
  detail: string;
  atUtc: string;
}

/** `StrategyInvestigationDto`. The list leaves the detail-only documents null (checks, claims, reopen, limits, recommendation, critique, inputs). */
export interface StrategyInvestigation {
  id: number;
  strategyId: number;
  question: string;
  askedBy: string;
  askedByKind: string;
  cause: CrossCapabilityCause | string;
  /** SX-4's retirement situation the cause is derived from. */
  situation: string;
  /** SX-4's mandatory response. */
  response: string;
  summary: string;
  evidenceComplete: boolean;
  nextBudgetKey: string | null;
  state: CrossCapabilityState | string;
  stateReason: string | null;
  priorInvestigationId: number | null;
  changedFromPrior: boolean;
  recommendationVerdict: RecommendationVerdict | string;
  inputDigest: string;
  investigatorVersion: string;
  asOfUtc: string;
  knownAtUtc: string;
  /** `EvidenceItem[]` `{id, requirement, present, detail, refs[]}`. */
  evidence: unknown;
  /** `ActionRecord[]` `{kind, description, effectful, effectKey, target, outcome, effectRef}`. */
  actions: unknown;
  /** `NextBudget` `{selectedKey, ranked: BudgetCandidate[], explanation}`. */
  nextBudget: unknown;
  /** `DiagnosisCheck[]` `{id, question, outcome, numbers, detail}` (detail only). */
  checks: unknown;
  /** `ClaimVerdict[]` `{claim, status, evidence}` (detail only). */
  claims: unknown;
  /** `{text, trigger, stopRecordId}[]` (detail only). */
  reopenConditions: unknown;
  /** Detail only. */
  dataLimits: unknown;
  /** `Justification` `{priorInvestigationId, priorCause, cause, changed, justified, changedChecks[{id,before,after}], changedInputs[], reason}`. */
  changeJustification: unknown;
  /** `CrossCapabilityRecommendation` `{cause, nextBudgetKey, citedEvidence[], confidence, rationale}` (detail only). */
  recommendation: unknown;
  /** `CrossCapabilityCritique` `{version, verdict, objections[{check, blocking, objection, evidence}], summary}` (detail only). */
  critique: unknown;
  inputs: unknown;
  effects: StrategyInvestigationEffect[] | null;
  /** UX gaps 2026-12-23 (engine 52637aa35): the strategy's name and symbol (`named` | `notFound`; absent on an older engine). */
  strategyName?: string | null;
  strategySymbol?: string | null;
  strategyNameState?: string | null;
  /** The RI investigation the question was asked from (an agent's; null when a person asked). */
  researchInvestigationId?: number | null;
}

/** `totals` of `investigations/list` (engine 52637aa35): over every investigation the filters select (and the viewer may see), never
 *  the page. `byState` is counted before the state filter, `byCause` before the cause filter; every name present, zeros kept. */
export interface StrategyInvestigationTotals {
  total: number;
  byState: Record<string, number>;
  byCause: Record<string, number>;
}

/** `CrossTimelineEntry`: a stored record at its own time (never recomputed into the past). */
export interface CrossTimelineEntry {
  atUtc: string;
  /** `strategy` | `investigation` | `research` | `studio` | `memory` | `designer` | `critic` | `portfolio` | `risk` | `execution` | `market`. */
  area: string;
  kind: string;
  ref: string;
  summary: string;
  believedThen: string | null;
  correctedBy: string | null;
  concerns: string | null;
}

/** `StrategyTimelineDto`: what the viewer could not see is COUNTED in `withheld`, never shown. */
export interface StrategyTimeline {
  strategyId: number;
  investigationId: number | null;
  asOfUtc: string | null;
  entries: CrossTimelineEntry[];
  entriesByArea: Record<string, number>;
  researchInvestigations: number[];
  withheld: string[];
  /** UX gaps 2026-12-23: the strategy's name and symbol (`named` | `notFound`; absent on an older engine). */
  strategyName?: string | null;
  strategySymbol?: string | null;
  strategyNameState?: string | null;
}

export interface InvestigationQuery {
  strategyId?: number | null;
  cause?: string | null;
  state?: string | null;
  /** UX gaps 2026-12-23 back-link filters: tied to this RI investigation / citing this PI comparison or first divergence. */
  researchInvestigationId?: number | null;
  portfolioComparisonId?: number | null;
  portfolioDivergenceId?: number | null;
  asOf?: string | null;
  currentPage?: number;
  /** ≤ 200. */
  itemCountPerPage?: number;
}

/** `POST investigations` (`AskStrategyInvestigationCommand`, smx.manage): the strategy and the free text only. */
export interface AskInvestigationRequest {
  strategyId: number;
  question: string;
  idempotencyKey: string | null;
}
