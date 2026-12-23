/**
 * SMX SX-4 Strategy Intelligence — the strategy dossier (engine `StrategyDossierController`, handlers
 * `StrategyIntelligenceLifecycleApi.cs`, feat/ri 548e89e6d). EXACT engine shapes: camelCase, enum NAMES as strings
 * (`Domain/Enums/StrategyIntelligenceLifecycleEnums.cs`). `JsonElement` members are stored JSON documents, read defensively by
 * `model/dossier-logic.ts`. No Angular imports: the E2E mock loads the fixtures built on these in Node.
 */

export const ADMISSION_SOURCES = [
  'Generated',
  'Optimized',
  'Imported',
  'Operator',
  'Research',
  'Rehabilitation',
] as const;
export type StrategyAdmissionSource = (typeof ADMISSION_SOURCES)[number];
export const ADMISSION_STAGES = ['Candidate', 'Admitted'] as const;
export type StrategyAdmissionStage = (typeof ADMISSION_STAGES)[number];
export const ENVELOPE_BASES = ['None', 'RegisteredPrediction', 'EvidenceBacktest'] as const;
export type StrategyEnvelopeBasis = (typeof ENVELOPE_BASES)[number];
export const RETIREMENT_TRIGGERS = [
  'HealthCritical',
  'FeedbackCritical',
  'EdgeDecay',
  'SequentialDecay',
  'ExecutionQuality',
  'WalkForwardRevalidation',
  'ResearchDrawdown',
  'ResearchDivergence',
  'Retired',
  'EdgeDecayFlag',
] as const;
export type StrategyRetirementTrigger = (typeof RETIREMENT_TRIGGERS)[number];
/** The five situations a retirement review distinguishes, plus `InsufficientEvidence` (never a retirement claim). */
export const RETIREMENT_SITUATIONS = [
  'WithinRegisteredRange',
  'FeedCorrection',
  'ExecutionDeterioration',
  'BetterUseOfCapacity',
  'MechanismFailed',
  'InsufficientEvidence',
] as const;
export type StrategyRetirementSituation = (typeof RETIREMENT_SITUATIONS)[number];
export const RETIREMENT_RESPONSES = [
  'ContinueMonitoring',
  'QuarantineAndTrace',
  'InvestigateExecution',
  'ReconsiderMembership',
  'FollowRetirementRules',
  'DeferForObservation',
] as const;
export type StrategyRetirementResponse = (typeof RETIREMENT_RESPONSES)[number];
export const RETIREMENT_STATES = ['AwaitingMandatoryResponse', 'Diagnosed'] as const;
export type StrategyRetirementRecordState = (typeof RETIREMENT_STATES)[number];
export type StrategyMandatoryResponseState = 'Applied' | 'NotRequired' | 'Pending';
export const REHABILITATION_STATES = [
  'Refused',
  'CandidateCreated',
  'EvidenceQueued',
  'Qualified',
  'GatesFailed',
  'Abandoned',
] as const;
export type StrategyRehabilitationState = (typeof REHABILITATION_STATES)[number];
export const PREMISE_CHANGES = [
  'Mechanism',
  'Scope',
  'CorrectedData',
  'ExecutionAssumptions',
  'AccountContext',
] as const;
export type StrategyPremiseChange = (typeof PREMISE_CHANGES)[number];

/** `named` (the engine found the strategy) | `notFound` (the id is no longer readable — shown as "#id, not found"). */
export type StrategyNameState = 'named' | 'notFound' | string;

/** `StrategyDiscoveryLinkDto` (UX gaps 2026-12-23): the SX-1 outcome and admission of the research the strategy came from. */
export interface StrategyDiscoveryLink {
  outcomeId: number;
  investigationId: number;
  questionId: number | null;
  handoffId: number | null;
  queue: string;
  outcomeKind: string;
  admissionId: number | null;
  admissionDecision: string | null;
}

/** `StrategyAdmissionDto` (FR-X14). A new version is written when what the record is built from changes. */
export interface StrategyAdmission {
  id: number;
  strategyId: number;
  version: number;
  source: StrategyAdmissionSource | string;
  sourceDetail: string;
  stage: StrategyAdmissionStage | string;
  admittedAtUtc: string | null;
  /** Recorded only as an author stated it — never invented. */
  hypothesis: string | null;
  hypothesisSource: string;
  envelopeBasis: StrategyEnvelopeBasis | string;
  /** Reconstructed after the fact from what was recorded then. */
  backfilled: boolean;
  strategyConfigHash: string | null;
  rehabilitationId: number | null;
  lineageRootStrategyId: number | null;
  lineageTrialCount: number | null;
  builderVersion: string;
  knownAtUtc: string;
  /** Detail only. */
  evidence: unknown;
  gates: unknown;
  funding: unknown;
  /** `BehaviourEnvelope` (camelCase; enums arrive as NAMES — engine CG-X7). */
  envelope: unknown;
  /** `string[]` (detail only). */
  reopenConditions: unknown;
  /** `string[]`: what is missing, named. */
  evidenceGaps: unknown;
  // ── UX gaps 2026-12-23 (additive; optional so older payloads still type) ──
  strategyName?: string | null;
  strategySymbol?: string | null;
  strategyNameState?: StrategyNameState | null;
  /** The trades the envelope rests on; null when unknown, with the engine's reason. */
  evidenceTrades?: number | null;
  evidenceTradesReason?: string | null;
  /** Why `lineageTrialCount` is null (null when it is known). */
  lineageTrialCountReason?: string | null;
  /** The RI handoff / question of a research-originated strategy (from the recorded evidence). */
  researchHandoffId?: number | null;
  researchQuestionId?: number | null;
  /** Dossier and admission detail only. */
  discovery?: StrategyDiscoveryLink | null;
}

/** `StrategyRetirementDto` (FR-X15/X16). Before its diagnosis is known (`asOf`), it reads `AwaitingMandatoryResponse`. */
export interface StrategyRetirement {
  id: number;
  strategyId: number;
  admissionRecordId: number | null;
  admissionVersion: number | null;
  trigger: StrategyRetirementTrigger | string;
  triggerKey: string;
  triggerDetail: string;
  triggeredAtUtc: string;
  state: StrategyRetirementRecordState | string;
  /** The lifecycle's own protection (a pause / the retirement edge): it acts FIRST. */
  mandatoryResponse: StrategyMandatoryResponseState | string;
  situation: StrategyRetirementSituation | string | null;
  /** What the existing rules do — SX-4 never does it. */
  response: StrategyRetirementResponse | string | null;
  summary: string | null;
  negativeKnowledge: string | null;
  diagnosedAtUtc: string | null;
  knownAtUtc: string;
  diagnoserVersion: string;
  /** SX-5's divergence and research route (linked, never routed again). */
  executionDivergenceId: number | null;
  executionRouteId: number | null;
  /** `number[]`: the RI-10 stops of the research behind the strategy. */
  researchStopIds: unknown;
  mandatoryResponseDetail: unknown;
  /** `DiagnosisCheck[]` `{id, question, outcome, numbers, detail}`, in the contract's order (detail only). */
  checks: unknown;
  /** `ClaimVerdict[]` `{claim, status: Failed|Survived|Untested|NotApplicable, evidence}`. */
  claims: unknown;
  /** `RetirementReopenCondition[]` `{text, trigger (ri-reopen/1), stopRecordId}`. */
  reopenConditions: unknown;
  affected: unknown;
  dataLimits: unknown;
  strategyName?: string | null;
  strategySymbol?: string | null;
  strategyNameState?: StrategyNameState | null;
}

/** `StrategyRehabilitationDto` (FR-X17): a NEW Draft + Paused candidate strategy, never a reactivation. */
export interface StrategyRehabilitation {
  id: number;
  retirementRecordId: number;
  retiredStrategyId: number;
  premise: string;
  state: StrategyRehabilitationState | string;
  stateReason: string | null;
  candidateStrategyId: number | null;
  evidenceBacktestRunId: number | null;
  candidateAdmissionRecordId: number | null;
  lineageRootStrategyId: number;
  inheritedTrialCount: number;
  candidateConfigurationHash: string;
  proposedBy: string;
  proposedByKind: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  knownAtUtc: string;
  /** `string[]` of premise-change names. */
  premiseChanges: unknown;
  /** `EligibilityCheck[]` `{id, question, passed, detail}` — every check recorded, a refusal too. */
  eligibility: unknown;
  inheritedHistory: unknown;
  candidateConfig: unknown;
  retiredStrategyName?: string | null;
  retiredStrategySymbol?: string | null;
  retiredStrategyNameState?: StrategyNameState | null;
  candidateStrategyName?: string | null;
  candidateStrategySymbol?: string | null;
  candidateStrategyNameState?: StrategyNameState | null;
}

export interface StrategyDossierEntry {
  atUtc: string;
  /** `admission` | `trigger` | `diagnosis` | `rehabilitation` | `rehabilitation-of`. */
  kind: string;
  id: number;
  title: string;
  /** The strategy the entry is about (the dossier's own, a rehabilitation's candidate, or the retired strategy). */
  strategyId?: number | null;
  strategyName?: string | null;
  strategySymbol?: string | null;
  strategyNameState?: StrategyNameState | null;
}

/** `StrategyDossierDto`: admission → retirement reviews → rehabilitations, with negative knowledge, as of `asOf`. */
export interface StrategyDossier {
  strategyId: number;
  name: string;
  symbol: string;
  timeframe: string;
  lifecycleStage: string;
  status: string;
  pauseReason: string | null;
  admissions: StrategyAdmission[];
  retirements: StrategyRetirement[];
  rehabilitations: StrategyRehabilitation[];
  /** When THIS strategy is itself a rehabilitation candidate. */
  rehabilitationOf: StrategyRehabilitation | null;
  timeline: StrategyDossierEntry[];
  asOf: string | null;
  /** UX gaps 2026-12-23: the SX-1 discovery outcome / admission behind the strategy (null when it did not come from the queues). */
  discovery?: StrategyDiscoveryLink | null;
}

/** `StrategyIntelligenceStatusDto`. */
export interface StrategyIntelligenceStatus {
  platformEnabled: boolean;
  workerEnabled: boolean;
  organisationEnabled: boolean;
  source: string;
  strategies: number;
  strategiesWithAdmissionRecord: number;
  backfilledRecords: number;
  reviewsAwaitingMandatoryResponse: number;
  reviewsDiagnosed: number;
  diagnosesBySituation: Record<string, number>;
  openRehabilitations: number;
}

/** `RehabilitationCandidateConfig`: only what the new candidate changes (null = inherited). */
export interface RehabilitationCandidateConfig {
  parametersJson?: string | null;
  scriptSource?: string | null;
  scriptInputsJson?: string | null;
  symbol?: string | null;
  timeframe?: string | null;
  regimeGateJson?: string | null;
  sessionFilterJson?: string | null;
}

/** `POST rehabilitations` (`ProposeStrategyRehabilitationCommand`, smx.manage). */
export interface ProposeRehabilitationRequest {
  retirementRecordId: number;
  premise: string;
  premiseChanges: StrategyPremiseChange[];
  candidate: RehabilitationCandidateConfig | null;
  reconstructionBacktestRunId: number | null;
  prospectiveBacktestRunId: number | null;
  tradingAccountId: number | null;
  idempotencyKey: string | null;
}

export interface AdmissionQuery {
  strategyId?: number | null;
  source?: string | null;
  stage?: string | null;
  backfilled?: boolean | null;
  asOf?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface RetirementQuery {
  strategyId?: number | null;
  situation?: string | null;
  state?: string | null;
  trigger?: string | null;
  asOf?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
export interface RehabilitationQuery {
  retiredStrategyId?: number | null;
  /** The retirement review the rehabilitation answers (`retirementRecordId`; engine CG-X8). */
  retirementId?: number | null;
  /** The NEW paused draft the rehabilitation created. */
  candidateStrategyId?: number | null;
  state?: string | null;
  asOf?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}
