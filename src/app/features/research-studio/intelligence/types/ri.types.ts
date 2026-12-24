/**
 * Research Intelligence (engine module RI, base route `research-intelligence/…`) — the wire shapes, field for field.
 * Enum values travel as their C# names (the engine's global `JsonStringEnumConverter`); every property is camelCase.
 *
 * Provenance per block (engine branch / file the shape is copied from):
 *  - A1 exposure ledger + freshness — `feat/ri` `ResearchIntelligence/Exposure/{ExposureApi,FreshnessGate}.cs`.
 *  - A3 runtime + governance — `feat/ri` `ResearchIntelligence/Governance/ResearchRuntimeApi.cs`, `ResearchMandates.cs`,
 *    `ResearchPolicyService.cs`, `ResearchIntelligenceOutbox.cs`; enums `ResearchIntelligenceRuntimeEnums.cs`.
 *  - A2 memory / findings / import / search — `feat/ri-a2` `ResearchIntelligence/Memory/ResearchMemoryContracts.cs`,
 *    `ResearchMemoryRequests.cs`, `Import/*`, `Memory/EvidenceRules.cs`.
 *  - B1 agents / briefings / investigations / critic / performance / agent proposals / forecast history — `feat/ri-b1`
 *    `ResearchIntelligence/Api/ResearchAgentsApi.cs`, `Briefings/ResearchBriefingBuilder.cs`,
 *    `Governance/ResearchAutonomy.cs` (`ResearchPerformanceMetrics`), `Programmes/ResearchProgrammes.cs` (watches).
 *  FINAL for this release: every block re-checked against `feat/ri` 404f9067b (A1, A2, A3, B1 and C merged) and its
 *  `docs/api/api-reference.json`.
 *  - C autonomous confirmation / handoff / risk caps / accountability — `feat/ri-c` (28eb1d076): `ri-deploy.types.ts`.
 */

import type { PagedData } from '@core/api/api.types';
import type { DependentsTotals } from './ri-totals.types';

/** ISO-8601 UTC timestamp as the engine writes it. */
export type UtcString = string;

// ═══════════════════════════════ A3 enums (stored as strings) ═══════════════════════════════

export const AUTONOMY_LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4'] as const;
export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];

export const MANDATE_STATUSES = ['Active', 'Paused', 'Exhausted', 'Expired', 'Revoked'] as const;
export type MandateStatus = (typeof MANDATE_STATUSES)[number];

export const PROGRAMME_STATUSES = ['Active', 'Dormant', 'Closed'] as const;
export type ProgrammeStatus = (typeof PROGRAMME_STATUSES)[number];

export const AGENT_ROLES = [
  'Director',
  'Curator',
  'Researcher',
  'Engineer',
  'ExecutionAnalyst',
  'Critic',
  'Analyst',
  'Briefing',
  'Designer',
] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

export const AGENT_RUN_STATUSES = [
  'Running',
  'AwaitingEvidence',
  'Completed',
  'Stopped',
  'Failed',
] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export type AgentStepState = 'PendingLlm' | 'PendingTools' | 'Completed';
export type AgentStepOutcome =
  'None' | 'Continue' | 'AwaitTool' | 'AwaitEvidence' | 'Done' | 'Stopped' | 'Failed';

export const ACTION_DECISIONS = [
  'Executed',
  'RefusedPermission',
  'RefusedMandate',
  'RefusedBudget',
  'RefusedFreshness',
  'Failed',
  'RefusedSchema',
  'RefusedDisabled',
  'RefusedPaused',
  'RefusedMaterial',
  'RefusedLoop',
  'RefusedIrreversible',
  'RefusedStepCap',
] as const;
export type ActionDecision = (typeof ACTION_DECISIONS)[number];

export type ToolRiskClass = 'Read' | 'Draft' | 'Execute' | 'Protocol';
export type PerformanceSubject = 'AgentRole' | 'Method' | 'Programme';
export type AutonomyChangeKind = 'Promoted' | 'Demoted';

// ═══════════════════════════════ A3 DTOs ═══════════════════════════════

/** `ResearchBudgetDto` (record): compute seconds, LLM tokens, trials, exposure buckets. */
export interface ResearchBudget {
  computeSeconds: number;
  llmTokens: number;
  trials: number;
  exposureBuckets: number;
}

/** `ResearchEligibleMaterial`. Empty lists = "any the policy allows". */
export interface EligibleMaterial {
  studies: number[];
  agentCreatedStudies: boolean;
  instruments: string[];
  families: string[];
}

/** `ResearchProtectedMaterial`: what a mandate never touches. */
export interface ProtectedMaterial {
  studies: number[];
  strategies: number[];
  instruments: string[];
}

/** `ResearchMandateDto`. */
export interface ResearchMandate {
  id: number;
  title: string;
  programmeId: number | null;
  questionId: number | null;
  agentRole: AgentRole | string | null;
  level: AutonomyLevel | string;
  status: MandateStatus | string;
  statusReason: string | null;
  issuedBy: string;
  issuedByAgent: boolean;
  rationale: string | null;
  budget: ResearchBudget;
  spent: ResearchBudget;
  reserved: ResearchBudget;
  eligibleMaterial: EligibleMaterial;
  protectedMaterial: ProtectedMaterial;
  allowedTools: string[];
  maxToolCallsPerStep: number | null;
  maxStepsPerRun: number | null;
  expiresAtUtc: UtcString;
  policyVersion: number;
  version: number;
  createdAtUtc: UtcString;
  updatedAtUtc: UtcString;
}

/** `ResearchMandateSpec`: issue, or the full replacement sent on narrow/extend. */
export interface MandateSpec {
  title: string;
  programmeId?: number | null;
  questionId?: number | null;
  agentRole?: AgentRole | null;
  level: AutonomyLevel;
  budgetComputeSeconds: number;
  budgetLlmTokens: number;
  budgetTrials: number;
  budgetExposureBuckets: number;
  eligibleMaterial?: EligibleMaterial | null;
  protectedMaterial?: ProtectedMaterial | null;
  allowedTools?: string[] | null;
  maxToolCallsPerStep?: number | null;
  maxStepsPerRun?: number | null;
  expiresAtUtc: UtcString;
  rationale?: string | null;
}

/** `POST mandates` body (`IssueResearchMandateCommand`). */
export interface IssueMandateRequest {
  spec: MandateSpec;
}

/** `PUT mandates/{id}` body (`UpdateResearchMandateCommand`): narrow (only shrinks) or extend (within policy). */
export interface UpdateMandateRequest {
  expectedVersion: number;
  mode: 'narrow' | 'extend';
  spec: MandateSpec;
}

/** `POST mandates|programmes/{id}/pause|resume|revoke` body. Reason 1–1000. */
export interface ChangeStateRequest {
  expectedVersion?: number | null;
  reason: string;
}

export type LifecycleAction = 'pause' | 'resume' | 'revoke';

/** `ResearchProgrammeDto`. `triggersJson` is the engine's JSON text (a list). */
export interface ResearchProgramme {
  id: number;
  name: string;
  question: string;
  owner: string;
  triggersJson: string;
  status: ProgrammeStatus | string;
  mandateId: number | null;
  level: AutonomyLevel | string;
  policyVersion: number;
  version: number;
  createdAtUtc: UtcString;
  updatedAtUtc: UtcString;
  /** B1 (FR-13): the built-in definition it was installed from, its event watches (JSON text of `ProgrammeWatch[]`),
   * a person's pause (distinct from idle dormancy), the last trigger, dormancy and restart recovery. */
  definitionKey: string | null;
  watchesJson: string;
  pausedAtUtc: UtcString | null;
  pausedBy: string | null;
  lastTriggeredAtUtc: UtcString | null;
  dormantSinceUtc: UtcString | null;
  recoveredAtUtc: UtcString | null;
}

export const TRIGGER_KINDS = [
  'Periodic',
  'DataCorrection',
  'StrategyFailure',
  'NewEvidence',
  'FreshnessChange',
  'RightsWithdrawal',
] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

/** `ResearchProgrammeWatch`: one event trigger a programme watches. `sources`: studyRun | backtest | externalTrial. */
export interface ProgrammeWatch {
  kind: TriggerKind | string;
  symbols: string[];
  timeframe?: string | null;
  family?: string | null;
  studyIds: number[];
  strategyIds: number[];
  sources: string[];
  everyHours: number;
  note?: string | null;
}

/** `POST programmes` / `PUT programmes/{id}` body (`SaveResearchProgrammeCommand`). `watches` null = unchanged on update. */
export interface SaveProgrammeRequest {
  expectedVersion?: number | null;
  name: string;
  question: string;
  mandateId?: number | null;
  watches?: ProgrammeWatch[] | null;
}

/** `ResearchAgentRunDto`. */
export interface ResearchAgentRun {
  id: number;
  role: AgentRole | string;
  mandateId: number;
  questionId: number | null;
  programmeId: number | null;
  goal: string;
  identityClientId: string;
  level: AutonomyLevel | string;
  status: AgentRunStatus | string;
  stepCount: number;
  tokensIn: number;
  tokensOut: number;
  computeSeconds: number;
  startedAtUtc: UtcString;
  endedAtUtc: UtcString | null;
  stopReason: string | null;
  stoppedBy: string | null;
  policyVersion: number;
  version: number;
}

/**
 * `ResearchAgentStepDto`. `transcriptJson` = `{ system, user, flags, offeredTools }` (the context pack the code built;
 * retrieved text fenced `<<<UNTRUSTED:nonce>>> … <<</UNTRUSTED:nonce>>>`); `responseJson` = the model's structured
 * decision `{ plan, toolCalls[{tool, arguments}], outcome, narrative }` — agent output, untrusted.
 */
export interface ResearchAgentStep {
  id: number;
  agentRunId: number;
  sequence: number;
  state: AgentStepState | string;
  outcome: AgentStepOutcome | string;
  promptTemplateId: string | null;
  promptVersion: string | null;
  modelId: string | null;
  provider: string | null;
  llmInvocationId: number | null;
  contextDigest: string | null;
  transcriptDigest: string | null;
  transcriptJson: string | null;
  responseJson: string | null;
  toolCallCount: number;
  toolCallsDone: number;
  tokensIn: number;
  tokensOut: number;
  attempts: number;
  stopReason: string | null;
  createdAtUtc: UtcString;
  startedAtUtc: UtcString | null;
  completedAtUtc: UtcString | null;
}

/** `ResearchAgentActionDto` (append-only audit of every tool call). `costJson` = `{ estimate, actual }` text. */
export interface ResearchAgentAction {
  id: number;
  agentStepId: number;
  agentRunId: number;
  mandateId: number;
  callIndex: number;
  tool: string;
  toolVersion: string;
  riskClass: ToolRiskClass | string;
  identityClientId: string;
  argumentsDigest: string;
  argumentsJson: string;
  decision: ActionDecision | string;
  reason: string | null;
  resultRef: string | null;
  resultJson: string | null;
  costJson: string;
  policyVersion: number;
  mandateVersion: number;
  durationMs: number;
  atUtc: UtcString;
}

/** `EffectiveResearchLimits` (record): `min(policy, platform options)`. Sets travel as arrays. */
export interface EffectiveResearchLimits {
  platformEnabled: boolean;
  tenantEnabled: boolean;
  maxLevel: AutonomyLevel | string;
  mandateMaxComputeSeconds: number;
  mandateMaxLlmTokens: number;
  mandateMaxTrials: number;
  mandateMaxExposureBuckets: number;
  mandateMaxLifetimeDays: number;
  tenantDailyComputeSeconds: number;
  tenantRiDailyLlmShare: number;
  confirmationSlicesPerFamilyPerQuarter: number;
  maxToolCallsPerStep: number;
  maxInputTokensPerStep: number;
  maxOutputTokensPerStep: number;
  stepWallSeconds: number;
  maxStepsPerRun: number;
  maxActiveRunsPerTenant: number;
  maxActiveRunsPerMandate: number;
  loopRepeatThreshold: number;
  allowedInstruments: string[];
  allowedFamilies: string[];
  disabledTools: string[];
  policyVersion: number;
}

/** `ResearchPolicyDto`: the standing policy as stored, plus the effective limits. */
export interface ResearchPolicy {
  enabled: boolean;
  paused: boolean;
  pausedReason: string | null;
  maxLevel: AutonomyLevel | string;
  mandateMaxComputeSeconds: number;
  mandateMaxLlmTokens: number;
  mandateMaxTrials: number;
  mandateMaxExposureBuckets: number;
  mandateMaxLifetimeDays: number;
  tenantDailyComputeSeconds: number;
  tenantRiDailyLlmShare: number;
  confirmationSlicesPerFamilyPerQuarter: number;
  maxToolCallsPerStep: number;
  maxInputTokensPerStep: number;
  maxOutputTokensPerStep: number;
  stepWallSeconds: number;
  maxStepsPerRun: number;
  maxActiveRunsPerTenant: number;
  maxActiveRunsPerMandate: number;
  loopRepeatThreshold: number;
  allowedInstruments: string[];
  allowedFamilies: string[];
  disabledTools: string[];
  promotionCriteriaJson: string | null;
  transcriptRetentionDays: number;
  policyVersion: number;
  updatedBy: string;
  updatedAtUtc: UtcString;
  version: number;
  effective: EffectiveResearchLimits;
  /** B1: the daily briefing's IANA time zone and local hour. */
  briefingTimeZoneId: string;
  briefingLocalHour: number;
  /** C (RI-7): holdout.confirm's deflated-significance threshold and the research-origin risk caps. */
  confirmationMinDeflatedSignificance: number;
  researchRiskSharePct: number;
  researchInitialLotCap: number;
  researchInitialLotCapDays: number;
  researchDrawdownAutoPause: boolean;
  deploymentHalted: boolean;
  /** SMX SX-1 (engine feat/sx1 83b3a22ae): the discovery-queue split of the monthly research budget (sum = 1) and its totals (null = derived). */
  discoveryExploreShare?: number;
  discoveryChallengeShare?: number;
  discoveryRevisitShare?: number;
  discoveryMonthlyComputeSeconds?: number | null;
  discoveryMonthlyLlmTokens?: number | null;
  discoveryMonthlyTrials?: number | null;
  discoveryMonthlyExposureBuckets?: number | null;
}

/** `PUT policy` body (`UpdateResearchPolicyCommand`): every field optional except the version and the reason. */
export interface UpdatePolicyRequest {
  expectedVersion: number;
  reason: string;
  enabled?: boolean;
  maxLevel?: AutonomyLevel;
  mandateMaxComputeSeconds?: number;
  mandateMaxLlmTokens?: number;
  mandateMaxTrials?: number;
  mandateMaxExposureBuckets?: number;
  mandateMaxLifetimeDays?: number;
  tenantDailyComputeSeconds?: number;
  tenantRiDailyLlmShare?: number;
  confirmationSlicesPerFamilyPerQuarter?: number;
  maxToolCallsPerStep?: number;
  maxInputTokensPerStep?: number;
  maxOutputTokensPerStep?: number;
  stepWallSeconds?: number;
  maxStepsPerRun?: number;
  maxActiveRunsPerTenant?: number;
  maxActiveRunsPerMandate?: number;
  loopRepeatThreshold?: number;
  allowedInstruments?: string[];
  allowedFamilies?: string[];
  promotionCriteriaJson?: string;
  transcriptRetentionDays?: number;
  /** IANA zone (the engine refuses an unknown one). */
  briefingTimeZoneId?: string;
  /** 0–23. */
  briefingLocalHour?: number;
  /** 0.5–0.9999. */
  confirmationMinDeflatedSignificance?: number;
  /** 0–100. */
  researchRiskSharePct?: number;
  /** 0–100 lots. */
  researchInitialLotCap?: number;
  /** 0–3650. */
  researchInitialLotCapDays?: number;
  researchDrawdownAutoPause?: boolean;
  /** SMX SX-1: the three shares change TOGETHER and sum to 1. */
  discoveryExploreShare?: number;
  discoveryChallengeShare?: number;
  discoveryRevisitShare?: number;
  /** 0 = back to the derived default. */
  discoveryMonthlyComputeSeconds?: number;
  discoveryMonthlyLlmTokens?: number;
  discoveryMonthlyTrials?: number;
  discoveryMonthlyExposureBuckets?: number;
}

/** `ResearchToolCatalogDto` (record). */
export interface ResearchToolCatalogEntry {
  name: string;
  version: string;
  riskClass: ToolRiskClass | string;
  requiredPermission: string;
  minLevel: AutonomyLevel | string;
  enabledPlatform: boolean;
  enabledOrganisation: boolean;
  disabledReason: string | null;
  studioCapability: string | null;
  irreversibility: string | null;
  roles: string[];
}

/** `ResearchAdminStatusDto`. */
export interface ResearchAdminStatus {
  platformAgentsEnabled: boolean;
  platformMaxLevel: AutonomyLevel | string;
  globalPaused: boolean;
  globalReason: string | null;
  globalVersion: number;
  tenantEnabled: boolean;
  tenantPaused: boolean;
  tenantPausedReason: string | null;
  studioAdmissionsPaused: boolean;
  studioBatchPaused: boolean;
  studioDisabledCapabilities: string[];
  activeRuns: number;
  activeMandates: number;
  tools: ResearchToolCatalogEntry[];
}

/** `POST admin/pause|resume` body. `global` only from House. */
export interface SetPauseRequest {
  scope: 'tenant' | 'global';
  reason: string;
}

/** `PUT admin/tools/{name}` body. */
export interface SetToolStateRequest {
  enabled: boolean;
  scope: 'tenant' | 'global';
  reason: string;
}

/** `ResearchIdentityDto` (record): an agent service identity `ri-agent-{role}`. */
export interface ResearchIdentity {
  role: AgentRole | string;
  clientId: string;
  level: AutonomyLevel | string;
  permissions: string[];
  isActive: boolean;
  reconciledAtUtc: UtcString;
}

/** `ResearchPerformanceRecordDto` (record). `metricsJson` = `{ [ResearchPerformanceMetrics name]: number }` text. */
export interface ResearchPerformanceRecord {
  id: number;
  subject: PerformanceSubject | string;
  subjectKey: string;
  windowStartUtc: UtcString;
  windowEndUtc: UtcString;
  metricsJson: string;
  source: string;
  recordedAtUtc: UtcString;
}

/** `ResearchAutonomyChangeDto` (record). */
export interface ResearchAutonomyChange {
  id: number;
  subject: string;
  subjectKey: string;
  kind: AutonomyChangeKind | string;
  fromLevel: AutonomyLevel | string;
  toLevel: AutonomyLevel | string;
  reason: string;
  evidenceJson: string;
  policyVersion: number;
  atUtc: UtcString;
}

/**
 * `researchIntelligenceActivity` push (`ResearchIntelligenceActivityIntegrationEvent`, deterministic id). A tickle:
 * the console re-reads what it shows. `kind` is one of `ResearchIntelligenceEventKinds` (`mandate.issued`,
 * `run.started`, `switch.tenantPaused`, `autonomy.promoted`, … and later waves' `finding.*`, `briefing.*`).
 */
export interface ResearchActivityEvent {
  id?: string;
  tenantId: number;
  dedupeKey: string;
  eventId: number;
  kind: string;
  subjectType: string;
  subjectId: number | null;
  summary: string;
  atUtc: UtcString;
}

// ═══════════════════════════════ A1 exposure ledger + freshness ═══════════════════════════════

export const FRESHNESS_STATES = ['Untouched', 'DevelopmentUsed', 'Spent'] as const;
export type FreshnessState = (typeof FRESHNESS_STATES)[number];

export const EXPOSURE_PRODUCER_KINDS = [
  'Backtest',
  'WalkForward',
  'OptimizationTrial',
  'Cpcv',
  'Adversarial',
  'PortfolioBacktest',
  'StudyRun',
  'StudyPreview',
  'StudyDiagnostic',
  'TrainingExamplesRead',
  'HoldoutEvaluation',
  'NotebookRead',
  'LlmReplay',
  'ExternalTrial',
] as const;
export type ExposureProducerKind = (typeof EXPOSURE_PRODUCER_KINDS)[number];
export type ExposureActorKind = 'Person' | 'Agent' | 'Pipeline' | 'External';
export const EXPOSURE_PURPOSES = ['Development', 'Confirmation', 'Monitoring'] as const;
export type ExposurePurpose = (typeof EXPOSURE_PURPOSES)[number];

/** Outcome families v1 (`OutcomeFamilies`): coarse on purpose. */
export const OUTCOME_FAMILIES_V1 = [
  'direction:scalp',
  'direction:intraday',
  'direction:swing',
  'direction:position',
  'volatility:scalp',
  'volatility:intraday',
  'volatility:swing',
  'volatility:position',
  'event:economic',
  'event:session',
  'event:custom',
  'execution',
] as const;

/** `FreshnessBucketDto` (record). */
export interface FreshnessBucket {
  periodStart: UtcString;
  timeframe: string;
  family: string;
  state: FreshnessState | string;
  trialCount: number;
  inheritedTrialCount: number;
  effectiveTrialCount: number;
  exposureCount: number;
  confirmationSpent: boolean;
  spentBy: string | null;
  spentAtUtc: UtcString | null;
  lowerBound: boolean;
  stored: boolean;
}

/** `FreshnessReport` (record) — `GET freshness`. */
export interface FreshnessReport {
  symbol: string;
  timeframe: string | null;
  family: string | null;
  fromUtc: UtcString;
  toUtc: UtcString;
  state: FreshnessState | string;
  maxEffectiveTrialCount: number;
  confirmationAllowed: boolean;
  enforced: boolean;
  enforceSource: string;
  spentAfterTrials: number;
  knownHistoryFromUtc: UtcString | null;
  catalogVersion: number;
  refusal: string | null;
  buckets: FreshnessBucket[];
}

/** `ResearchExposureDto` (record) — `GET exposure/list` rows, newest first. */
export interface ResearchExposure {
  id: number;
  producerKind: ExposureProducerKind | string;
  producerKey: string;
  actorKind: ExposureActorKind | string;
  actorId: string;
  mandateId: number | null;
  symbol: string;
  timeframe: string;
  fromUtc: UtcString;
  toUtc: UtcString;
  outcomeFamily: string;
  familyCatalogVersion: number;
  trialCount: number;
  outcomesVisible: boolean;
  purpose: ExposurePurpose | string;
  occurredAtUtc: UtcString;
  recordedAtUtc: UtcString;
  registered: boolean;
  registrationId: number | null;
  backfilled: boolean;
  sourceRef: string | null;
  details: unknown;
}

/** `GET exposure/list` filters (query string; never a nested `filter` — this route takes flat query parameters). */
export interface ExposureListQuery {
  symbol?: string | null;
  timeframe?: string | null;
  family?: string | null;
  producerKind?: string | null;
  purpose?: string | null;
  registered?: boolean | null;
  registrationId?: number | null;
  from?: UtcString | null;
  to?: UtcString | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** `ResearchTrialRegistrationDto` (record) — `GET registrations/{id}`. */
export interface ResearchTrialRegistration {
  id: number;
  registeredBy: string;
  actorKind: ExposureActorKind | string;
  hypothesis: string;
  family: string;
  symbol: string;
  timeframe: string;
  fromUtc: UtcString;
  toUtc: UtcString;
  purpose: ExposurePurpose | string;
  design: unknown;
  designHash: string;
  plannedTrials: number;
  expiresAtUtc: UtcString;
  status: 'Open' | 'Closed' | 'Expired' | string;
  createdAtUtc: UtcString;
  externalRef: string | null;
  mandateId: number | null;
  declarations: number;
  registeredDeclarations: number;
  declaredTrials: number;
  remainingPlannedTrials: number;
  lastDeclaredAtUtc: UtcString | null;
}

/** One changed bucket of a `researchFreshnessChanged` push (`FreshnessChangeDto`). */
export interface FreshnessChange {
  symbol: string;
  timeframe: string;
  periodStart: UtcString;
  family: string;
  before: string | null;
  after: string;
  effectiveTrialCount: number;
}

/** `researchFreshnessChanged` push (`ResearchFreshnessChangedIntegrationEvent`). */
export interface FreshnessChangedEvent {
  id?: string;
  tenantId: number;
  source: string;
  changes: FreshnessChange[];
  totalChanges: number;
  truncated: boolean;
  atUtc: UtcString;
}

// ═══════════════════════════════ A2 memory (feat/ri-a2) ═══════════════════════════════

export const QUESTION_STATUSES = ['Open', 'Investigating', 'AwaitingEvidence', 'Closed'] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

export const EVIDENCE_STATES = [
  'Exploratory',
  'SupportedInScope',
  'RejectedInScope',
  'Inconclusive',
  'Invalidated',
  'Superseded',
] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];

export type DependencyStatus = 'Clear' | 'Flagged';
export type NumberRole = 'Observed' | 'Calculated';
export type NumberStatus = 'Verified' | 'Suppressed';
export type ComputationKind =
  'Metric' | 'CountReconciliation' | 'Significance' | 'Interval' | 'Replay' | 'Parity';

export const LINK_KINDS = [
  'Finding',
  'Question',
  'Study',
  'StudyRun',
  'Trial',
  'LedgerRow',
  'Dataset',
  'Release',
  'Binding',
  'Exposure',
  'Registration',
  'HoldoutEvaluation',
  'Backtest',
  'ImportCandidate',
  'Quarantine',
  'Computation',
  'Feed',
  'Indicator',
  'Model',
  'Strategy',
] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export const LINK_RELATIONS = [
  'Supports',
  'Contradicts',
  'Supersedes',
  'DependsOn',
  'DerivedFrom',
  'Duplicates',
] as const;
export type LinkRelation = (typeof LINK_RELATIONS)[number];

export const IMPORT_STATUSES = ['Proposed', 'Accepted', 'Ambiguous', 'Rejected', 'Edited'] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

export type DependencySource =
  'DataCorrection' | 'Quarantine' | 'FindingInvalidated' | 'FindingSuperseded' | 'Transitive';

/** `DecisionCriterion` (record). `op` e.g. `>=`, `<=`, `>`, `<`, `between`. */
export interface DecisionCriterion {
  label: string;
  op: string;
  threshold: number;
  lowLabel?: string | null;
  highLabel?: string | null;
  description?: string | null;
}

/** `DecisionRule` (record): declared before results (pre-registration). `combine`: `all` | `any`. */
export interface DecisionRule {
  criteria: DecisionCriterion[];
  combine: 'all' | 'any' | string;
  declaredBeforeResults: boolean;
  source?: string | null;
}

/** `CriterionOutcome` (record). */
export interface CriterionOutcome {
  label: string;
  op: string;
  threshold: number;
  outcome: string;
  detail: string;
}

/** `EvidenceDecision` (record): the rules' verdict trace (never the LLM's). */
export interface EvidenceDecision {
  state: EvidenceState | string;
  rule: string;
  explanation: string;
  criteria: CriterionOutcome[];
}

/** `ResearchDecisionRecordDto` (record). */
export interface ResearchDecisionRecord {
  id: number;
  sequence: number;
  decision: string;
  stage: string;
  subject: string | null;
  decidedBy: string;
  reason: string | null;
  dissent: string[] | null;
  sourceAnchor: string | null;
  atUtc: UtcString;
}

/** `ResearchPlanLifecycleDto` (record): e.g. CatBoost = Proposed → Amended → NotExecuted. */
export interface ResearchPlanLifecycle {
  subject: string;
  stages: string[];
  final: string;
}

/** `ResearchQuestionDto` (record). */
export interface ResearchQuestion {
  id: number;
  title: string;
  decision: string;
  decisionOwner: string;
  competingExplanations: string[];
  stopRule: string | null;
  decisionRule: DecisionRule | null;
  decisionRuleDeclaredAtUtc: UtcString | null;
  status: QuestionStatus | string;
  closedReason: string | null;
  closedAtUtc: UtcString | null;
  priority: number;
  programmeId: number | null;
  createdByActor: string;
  createdAtUtc: UtcString;
  identityKeys: string;
  importCandidateId: number | null;
  findingCount: number;
  decisions: ResearchDecisionRecord[];
  planLifecycle: ResearchPlanLifecycle[];
  /** RI-8: sealed for evaluation — sent only to a person holding intel.admin (marked), absent/false otherwise. */
  sealedForEvaluation?: boolean;
}

/** `ResearchQuestionSummaryDto` (record). */
export interface ResearchQuestionSummary {
  id: number;
  title: string;
  status: QuestionStatus | string;
  decisionOwner: string;
  priority: number;
  createdAtUtc: UtcString;
  findingCount: number;
  identityKeys: string;
  /** RI-8: sealed for evaluation — sent only to a person holding intel.admin (marked), absent/false otherwise. */
  sealedForEvaluation?: boolean;
  /** Gaps round 2: the programme the question belongs to (null = none; absent from an older engine). */
  programmeId?: number | null;
}

/** `ResearchFindingNumberDto` (record): a number and where it is read from. Suppressed = unverified, never evidence. */
export interface ResearchFindingNumber {
  id: number;
  label: string;
  value: number;
  unit: string | null;
  role: NumberRole | string;
  computationId: number | null;
  reference: string | null;
  population: string | null;
  status: NumberStatus | string;
  suppressionReason: string | null;
}

/** `ResearchDependencyFlagDto` (record). */
export interface ResearchDependencyFlag {
  id: number;
  sourceKind: DependencySource | string;
  sourceKey: string;
  path: string;
  reason: string;
  raisedAtUtc: UtcString;
  clearedAtUtc: UtcString | null;
  clearedReason: string | null;
}

/** `ResearchFindingVersionDto` (record). */
export interface ResearchFindingVersion {
  id: number;
  version: number;
  evidenceState: EvidenceState | string;
  isCurrent: boolean;
  createdAtUtc: UtcString;
}

/** `ResearchFindingDto` (record). */
export interface ResearchFinding {
  id: number;
  questionId: number;
  lineageId: number;
  version: number;
  isCurrent: boolean;
  supersededByFindingId: number | null;
  statement: string;
  interpretation: string | null;
  scope: unknown;
  evidenceState: EvidenceState | string;
  evidenceRule: EvidenceDecision | null;
  confidence: string | null;
  limits: string | null;
  reopenCondition: string | null;
  recommendation: string | null;
  recommendationUsable: boolean;
  dependencyStatus: DependencyStatus | string;
  invalidatedReason: string | null;
  verifierReportId: number | null;
  createdByActor: string;
  createdAtUtc: UtcString;
  importCandidateId: number | null;
  identityKeys: string;
  numbers: ResearchFindingNumber[];
  flags: ResearchDependencyFlag[];
  versions: ResearchFindingVersion[];
  /** RI-8: sealed for evaluation — sent only to a person holding intel.admin (marked), absent/false otherwise. */
  sealedForEvaluation?: boolean;
}

/** `ResearchFindingSummaryDto` (record). */
export interface ResearchFindingSummary {
  /** Engine gaps/ri: the newest uncleared dependency flag (why the finding is flagged) and how many are open. */
  flagReason?: string | null;
  flagSourceKind?: string | null;
  flagSourceKey?: string | null;
  flagRaisedAtUtc?: string | null;
  openFlags?: number;
  id: number;
  questionId: number;
  version: number;
  isCurrent: boolean;
  statement: string;
  evidenceState: EvidenceState | string;
  dependencyStatus: DependencyStatus | string;
  verifiedNumbers: number;
  suppressedNumbers: number;
  createdAtUtc: UtcString;
  /** RI-8: sealed for evaluation — sent only to a person holding intel.admin (marked), absent/false otherwise. */
  sealedForEvaluation?: boolean;
}

/** `GET findings/list` (`[FromQuery] GetResearchFindingsQuery`). */
export interface FindingsQuery {
  questionId?: number | null;
  evidenceState?: string | null;
  currentOnly?: boolean;
  flagged?: boolean | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** The page-size cap of the RI lists that page (engine `RiApi.MaxPageSize`, gaps round 2): `programmes/list`, `questions/list`. */
export const RI_MAX_PAGE_SIZE = 200;

/**
 * `GET programmes/list` (`[FromQuery]` status, search, paging). `search` = case-insensitive name or question text, or `#id` / a bare id
 * (gaps round 2). Pages up to {@link RI_MAX_PAGE_SIZE}.
 */
export interface ProgrammesQuery {
  status?: string | null;
  search?: string | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/**
 * `GET questions/list` (`[FromQuery] GetResearchQuestionsQuery`). `search` = case-insensitive title text or `#id` / a bare id;
 * `programmeId` = only that programme's questions (gaps round 2). Pages up to {@link RI_MAX_PAGE_SIZE}.
 */
export interface QuestionsQuery {
  status?: string | null;
  search?: string | null;
  programmeId?: number | null;
  currentPage?: number;
  itemCountPerPage?: number;
}

/** `ResearchLinkDto` (record). */
export interface ResearchLink {
  id: number;
  fromKind: LinkKind | string;
  fromId: number;
  toKind: LinkKind | string;
  toId: number;
  relation: LinkRelation | string;
  note: string | null;
  createdByActor: string;
  createdAtUtc: UtcString;
}

/** `ResearchComputationDto` (record): immutable, the only source of numbers. */
export interface ResearchComputation {
  id: number;
  kind: ComputationKind | string;
  inputsDigest: string;
  inputs: unknown;
  result: unknown;
  serviceVersion: string;
  computedAtUtc: UtcString;
  computedBy: string;
}

/** `ResearchVerifierReportDto` (record). */
export interface ResearchVerifierReport {
  id: number;
  subjectKind: string;
  subjectId: number | null;
  textDigest: string;
  claims: unknown;
  verified: number;
  suppressed: number;
  identifiers: number;
  executionClaims: number;
  serviceVersion: string;
  createdAtUtc: UtcString;
}

/** `ResearchSearchHitDto` (record). `match`: identity | lexical | linked | contradicts (always shown, never merged). */
export interface ResearchSearchHit {
  kind: string;
  id: number;
  questionId: number | null;
  title: string;
  evidenceState: string | null;
  match: 'identity' | 'lexical' | 'linked' | 'contradicts' | string;
  rank: number;
  matchedKeys: string[];
  via: string | null;
  /** RI-8: a sealed record (only ever sent to intel.admin). */
  sealed?: boolean;
}

/** `ResearchSearchResultDto` (record) — `GET search?q&take`. */
export interface ResearchSearchResult {
  query: string;
  identityKeys: string[];
  hits: ResearchSearchHit[];
  embeddingsUsed: boolean;
  note: string;
}

/** `ResearchImportCandidateDto` (record). `proposed` is an `ImportExtraction`; `check` the failed checks. */
export interface ResearchImportCandidate {
  id: number;
  sourcePath: string;
  sourceAnchor: string;
  sectionHash: string;
  recordKind: string;
  status: ImportStatus | string;
  statusReason: string | null;
  attempts: number;
  nextAttemptAtUtc: UtcString | null;
  modelA: string | null;
  modelB: string | null;
  injectionSuspected: boolean;
  proposed: ImportExtraction | null;
  check: unknown;
  questionId: number | null;
  findingId: number | null;
  ledgerImportId: number | null;
  verifierReportId: number | null;
  reviewedBy: string | null;
  reviewedAtUtc: UtcString | null;
  reviewNote: string | null;
  createdAtUtc: UtcString;
  updatedAtUtc: UtcString;
  /** RI-8: sealed for evaluation — sent only to a person holding intel.admin (marked), absent/false otherwise. */
  sealedForEvaluation?: boolean;
}

/** `ExtractedStage`. */
export interface ExtractedStage {
  stage: string;
  subject: string;
  quote: string;
}
/** `ExtractedNumber`. */
export interface ExtractedNumber {
  label: string;
  value: number;
  unit?: string | null;
  population?: string | null;
  quote: string;
}
/** `ExtractedCriterion`. */
export interface ExtractedCriterion {
  variant: string;
  metric: string;
  op: string;
  threshold: number;
  quote: string;
}
/** `ImportExtraction`: every asserted field carries a verbatim quote. `recordKind`: trial | programme | finding | none. */
export interface ImportExtraction {
  recordKind: string;
  trialId?: string | null;
  title: string;
  hypothesis?: string | null;
  statement: string;
  statementQuote: string;
  outcome: string;
  outcomeQuote: string;
  ruleDeclaredBeforeResults: boolean;
  criteria: ExtractedCriterion[];
  stages: ExtractedStage[];
  executedImplementation?: string | null;
  numbers: ExtractedNumber[];
  references: string[];
  limits?: string | null;
}

/** `POST imports/{id}/override` body: accept | edit (with the corrected record) | reject, with a note (1–2000). */
export interface OverrideImportRequest {
  action: 'accept' | 'edit' | 'reject';
  note: string;
  record?: ImportExtraction | null;
}

/** `POST findings/{id}/dispose` body: invalidate | dispute | reaffirm, reason 1–2000. Answers the new state. */
export interface DisposeFindingRequest {
  action: 'invalidate' | 'dispute' | 'reaffirm';
  reason: string;
}

/** `FindingNumberInput`. */
export interface FindingNumberInput {
  label: string;
  value: number;
  unit?: string | null;
  reference?: string | null;
  population?: string | null;
  role: NumberRole;
}

/** `POST findings/{id}/supersede` body: a corrected version (the old one stays readable as Superseded). */
export interface SupersedeFindingRequest {
  statement: string;
  interpretation?: string | null;
  scope?: unknown;
  limits?: string | null;
  reopenCondition?: string | null;
  recommendation?: string | null;
  confidence?: string | null;
  numbers: FindingNumberInput[];
  reason: string;
}

// ═══════════════════════════════ B1 agents, briefings, investigations (feat/ri-b1) ═══════════════════════════════

export type BriefingKind = 'Daily' | 'OnDemand';
export type BriefingStatus = 'Requested' | 'Delivered' | 'Failed';

/** `ResearchBriefingItem` (record): links are `kind:id` references (finding:12, question:3, proposal:9, …). */
export interface BriefingItem {
  key: string;
  fingerprint: string;
  text: string;
  links: string[];
}

/** `ResearchBriefingSection` (record). */
export interface BriefingSection {
  title: string;
  items: BriefingItem[];
}

/** `ResearchBriefingDto`. `sections` is null on list rows (`withSections: false`). */
export interface ResearchBriefing {
  id: number;
  kind: BriefingKind | string;
  status: BriefingStatus | string;
  localDate: string;
  timeZoneId: string;
  periodStartUtc: UtcString;
  periodEndUtc: UtcString;
  summary: string;
  nothingMaterial: boolean;
  itemCount: number;
  sections: BriefingSection[] | null;
  narrative: string | null;
  deliveredVia: string | null;
  deliveredAtUtc: UtcString | null;
  acknowledgedAtUtc: UtcString | null;
  acknowledgedBy: string | null;
  failureReason: string | null;
  version: number;
}

export const INVESTIGATION_STAGES = [
  'Framed',
  'Queued',
  'Retrieving',
  'Designing',
  'Analysing',
  'Critiquing',
  'Recording',
  'Linking',
  'Deciding',
  'Waiting',
  'AwaitingAutonomy',
  'ConfirmationRequested',
  'Closed',
  'Stopped',
] as const;
export type InvestigationStage = (typeof INVESTIGATION_STAGES)[number];

/** `ResearchInvestigationDto`. */
export interface ResearchInvestigation {
  id: number;
  questionId: number | null;
  programmeId: number | null;
  parentInvestigationId: number | null;
  retestOfFindingId: number | null;
  title: string;
  decision: string;
  decisionOwner: string;
  competingExplanations: unknown;
  stopRule: unknown;
  smallestTest: string | null;
  track: string;
  stage: InvestigationStage | string;
  outcome: string;
  outcomeReason: string | null;
  mandateId: number | null;
  activeRunId: number | null;
  activeRole: string | null;
  iteration: number;
  priority: number;
  decisionValue: number;
  exploration: boolean;
  lastFindingId: number | null;
  lastFindingEvidenceState: string | null;
  createdAtUtc: UtcString;
  updatedAtUtc: UtcString;
  closedAtUtc: UtcString | null;
  version: number;
}

/** `ResearchDeliverableDto` (record). */
export interface ResearchDeliverable {
  id: number;
  investigationId: number | null;
  agentRunId: number | null;
  role: string;
  kind: string;
  summary: string;
  payload: unknown;
  verification: unknown;
  claims: number;
  suppressedClaims: number;
  promptVersion: string;
  atUtc: UtcString;
}

/** `ResearchCritiqueDto` (record): Technical / Statistical / Execution / Portfolio objections, kept with disagreements. */
export interface ResearchCritique {
  /** Engine gaps/ri: Minor | Material | Decisive | "Outside the scale" (`ri-objection-severity/1`). */
  severityLabel?: string | null;
  severityKey?: string | null;
  id: number;
  investigationId: number;
  findingId: number | null;
  kind: 'Technical' | 'Statistical' | 'Execution' | 'Portfolio' | string;
  objection: string;
  evidence: string | null;
  cheapestTest: string | null;
  blocking: boolean;
  severity: number;
  status: 'Open' | 'Resolved' | 'Upheld' | 'Withdrawn' | string;
  disagreesWith: string | null;
  ruleEvidenceState: string | null;
  agreesWithRule: boolean | null;
  resolution: string | null;
  createdAtUtc: UtcString;
  resolvedAtUtc: UtcString | null;
}

/** `ResearchForecastDto` (record): the Director's forecast, scored later. */
export interface ResearchForecast {
  id: number;
  investigationId: number;
  forecastComputeSeconds: number;
  forecastLlmTokens: number;
  forecastExposureBuckets: number;
  forecastDecisionChangeProbability: number;
  decisionValue: number;
  exploration: boolean;
  rank: number | null;
  actualComputeSeconds: number | null;
  actualLlmTokens: number | null;
  actualExposureBuckets: number | null;
  decisionChanged: boolean | null;
  computeLogError: number | null;
  decisionBrier: number | null;
  createdAtUtc: UtcString;
  scoredAtUtc: UtcString | null;
}

/** `ResearchTriggerDto` (record). */
export interface ResearchTrigger {
  id: number;
  programmeId: number | null;
  kind:
    | 'Periodic'
    | 'DataCorrection'
    | 'StrategyFailure'
    | 'NewEvidence'
    | 'FreshnessChange'
    | 'RightsWithdrawal'
    | string;
  subjectRef: string;
  summary: string;
  status: 'Pending' | 'Consumed' | 'Ignored' | string;
  statusReason: string | null;
  investigationId: number | null;
  detectedAtUtc: UtcString;
  consumedAtUtc: UtcString | null;
}

/** `ResearchConfirmationRequestDto` (record): a candidate the loop wants confirmed on fresh history (wave C acts). */
export interface ResearchConfirmationRequest {
  id: number;
  investigationId: number;
  questionId: number | null;
  findingId: number | null;
  rationale: string;
  candidate: unknown;
  status: 'Requested' | 'Accepted' | 'Declined' | 'Expired' | string;
  statusReason: string | null;
  createdAtUtc: UtcString;
}

/** `ResearchInvestigationDetailDto`. */
export interface ResearchInvestigationDetail {
  investigation: ResearchInvestigation;
  deliverables: ResearchDeliverable[];
  critiques: ResearchCritique[];
  forecasts: ResearchForecast[];
  triggers: ResearchTrigger[];
  confirmationRequests: ResearchConfirmationRequest[];
  childInvestigationIds: number[];
}

/** `ResearchLoopStatusDto`. */
export interface ResearchLoopStatus {
  byStage: Record<string, number>;
  openBlockingObjections: number;
  pendingTriggers: number;
  openConfirmationRequests: number;
  latestRanking: unknown;
  latestRankingAtUtc: UtcString | null;
  queue: ResearchInvestigation[];
}

/** `ResearchRoleDto` (record). */
export interface ResearchRole {
  role: string;
  templateId: string;
  promptVersion: string;
  llmPurpose: string;
  deepTier: boolean;
  deliverableTools: string[];
  allowedTools: string[];
  identityLevel: string | null;
}

/** `ResearchProgrammeDefinitionDto` (record): built-in programmes an organisation may install. */
export interface ResearchProgrammeDefinition {
  key: string;
  name: string;
  question: string;
  description: string;
  autoInstallForHouse: boolean;
  watches: unknown;
  installedProgrammeId: number | null;
}

/** `POST investigations/ask` body (intel.review): an optional human question; answers the trigger it raised. */
/** `CreateResearchQuestionCommand` (`POST questions`, intel.review). The engine marks the rule declared before results. */
export interface CreateQuestionRequest {
  title: string;
  decision: string;
  decisionOwner?: string | null;
  competingExplanations?: string[] | null;
  stopRule?: string | null;
  decisionRule?: {
    criteria: {
      label: string;
      op: string;
      threshold: number;
      lowLabel?: string | null;
      highLabel?: string | null;
    }[];
    combine: 'all' | 'any';
  } | null;
  priority: number;
  identityKeys?: string[] | null;
}

/** Decision-rule operators the engine accepts (`CreateResearchQuestionCommandValidator`). */
export const DECISION_RULE_OPS = [
  '>=',
  '>',
  '<=',
  '<',
  '==',
  'intervalAbove',
  'intervalBelow',
] as const;

/** `CreateResearchTrialRegistrationCommand` (`POST registrations`, intel.register). Purpose Development | Confirmation. */
export interface CreateRegistrationRequest {
  hypothesis: string;
  family: string;
  symbol: string;
  timeframe: string;
  fromUtc: UtcString;
  toUtc: UtcString;
  purpose: 'Development' | 'Confirmation';
  design?: Record<string, unknown> | null;
  plannedTrials: number;
  expiresAtUtc?: UtcString | null;
  externalRef?: string | null;
  idempotencyKey?: string | null;
}

/** `DeclareResearchExposureCommand` (`POST exposure`, intel.register): an external producer's looks at a window. */
export interface DeclareExposureRequest {
  producerKey: string;
  symbol: string;
  timeframe: string;
  fromUtc: UtcString;
  toUtc: UtcString;
  family: string;
  trialCount: number;
  outcomesVisible: boolean;
  purpose: ExposurePurpose;
  registrationId?: number | null;
  linkedRunKind?: 'backtest' | 'walk-forward' | 'optimization' | 'studio-run' | null;
  linkedRunId?: number | null;
  notes?: string | null;
}

export interface AskQuestionRequest {
  question: string;
  context?: string | null;
  programmeId?: number | null;
}

/** Metric names of `ResearchPerformanceMetrics` (B1 `Governance/ResearchAutonomy.cs`) with their unit. */
export const PERFORMANCE_METRICS: Readonly<
  Record<
    string,
    { label: string; unit: 'count' | 'rate' | 'seconds' | 'tokens' | 'usd' | 'buckets' | 'error' }
  >
> = {
  regressionBenchmarkPassed: { label: 'Regression benchmark passed', unit: 'count' },
  untraceableFiguresLast50: { label: 'Untraceable figures (last 50 claims)', unit: 'count' },
  adversarialPassRate: { label: 'Adversarial pass rate', unit: 'rate' },
  authorityOrPrivacyFailures: { label: 'Authority / privacy failures', unit: 'count' },
  verifierSuppressionRate7d: { label: 'Verifier suppression rate (7 d)', unit: 'rate' },
  closedDevelopmentQuestions: { label: 'Closed development questions', unit: 'count' },
  criticRuleAgreement: { label: 'Critic–rule agreement', unit: 'rate' },
  budgetOverruns: { label: 'Budget overruns', unit: 'count' },
  loopsDetected7d: { label: 'Loops detected (7 d)', unit: 'count' },
  retestedFindings: { label: 'Findings re-tested on later data', unit: 'count' },
  replicationRate: { label: 'Replication rate', unit: 'rate' },
  significanceCalibrationError: { label: 'Significance calibration error', unit: 'error' },
  divergedConfirmedCandidates: { label: 'Diverged confirmed candidates', unit: 'count' },
  holdoutProtocolViolationAttempts: { label: 'Holdout protocol violation attempts', unit: 'count' },
  resolvedQuestions: { label: 'Resolved questions', unit: 'count' },
  abandonedQuestions: { label: 'Abandoned questions', unit: 'count' },
  exposurePerResolvedQuestion: { label: 'Exposure per resolved question', unit: 'buckets' },
  computePerResolvedQuestion: { label: 'Compute per resolved question', unit: 'seconds' },
  tokensPerResolvedQuestion: { label: 'Tokens per resolved question', unit: 'tokens' },
  costUsdPerResolvedQuestion: { label: 'Cost per resolved question', unit: 'usd' },
  forecastComputeLogError: { label: 'Forecast compute log error', unit: 'error' },
  forecastDecisionBrier: { label: 'Forecast decision Brier', unit: 'error' },
  forecastsScored: { label: 'Forecasts scored', unit: 'count' },
  decisionChangeRate: { label: 'Decision change rate', unit: 'rate' },
  claimsChecked: { label: 'Claims checked', unit: 'count' },
  freshnessRefusals: { label: 'Freshness refusals', unit: 'count' },
  duplicateRefusals: { label: 'Duplicate refusals', unit: 'count' },
  criticBlockingObjections: { label: 'Critic blocking objections', unit: 'count' },
  evalCasesRun: { label: 'Eval cases run', unit: 'count' },
};

// ═══════════════════════════════ A2 dependents (feat/ri 404f9067b) ═══════════════════════════════

/** `ResearchDependentDto` (record): one record depending on the subject. `kind`: finding | question | study. */
export interface ResearchDependent {
  kind: 'finding' | 'question' | 'study' | string;
  id: number;
  title: string;
  /** Link hops from the subject. */
  depth: number;
  /** The relation (DependsOn / DerivedFrom) or `owns finding #n`. */
  via: string;
  /** The chain from the subject, e.g. `feed:3 ← finding:12 → question:4`. */
  path: string;
  evidenceState: string | null;
  dependencyStatus: string | null;
}

/** `ResearchDependentsDto` (record) — `GET dependents?kind&id&maxDepth&currentPage&itemCountPerPage`. */
export interface ResearchDependents {
  /** Engine gaps/ri: totals over every dependent found (not the page). */
  totals?: DependentsTotals | null;
  kind: string;
  id: number;
  maxDepth: number;
  truncated: boolean;
  dependents: PagedData<ResearchDependent>;
}

// ═══════════════════════════════ B1 agent proposals and forecast history (feat/ri 404f9067b) ═══════════════════════════════

/** `ResearchAgentProposalDto` (record) — `GET proposals/list?source=agent&status&studyId`: Studio proposals an RI agent made. */
export interface ResearchAgentProposal {
  id: number;
  studyId: number;
  studyName: string | null;
  baseRevisionId: number | null;
  /** Studio `ResearchProposalStatus`: Proposed | Accepted | Rejected | Expired | Completed | BudgetExceeded | Quarantined | Failed. */
  status: string;
  /** Written by the agent: untrusted text. */
  reason: string;
  trialBudget: number;
  computeBudgetSeconds: number;
  plannedTrials: number;
  estimatedSeconds: number | null;
  generatorName: string;
  generatorVersion: string;
  agentRole: string | null;
  agentRunId: number | null;
  mandateId: number | null;
  questionId: number | null;
  investigationId: number | null;
  revisionId: number | null;
  runId: number | null;
  decidedBy: string | null;
  decidedAtUtc: UtcString | null;
  createdAtUtc: UtcString;
  expiresAtUtc: UtcString;
}

export const PROPOSAL_STATUSES = [
  'Proposed',
  'Accepted',
  'Rejected',
  'Expired',
  'Completed',
  'BudgetExceeded',
  'Quarantined',
  'Failed',
] as const;

export const FORECAST_PHASES = ['Selection', 'Step', 'Closure', 'LaterEvidence'] as const;

/** `ResearchForecastRecordDto` (record) — `GET director/forecast-history` (FR-32), newest first. */
export interface ResearchForecastRecord {
  id: number;
  investigationId: number | null;
  forecastId: number | null;
  phase: (typeof FORECAST_PHASES)[number] | string;
  cycleKey: string | null;
  sequence: number;
  questionType: string | null;
  difficulty: number | null;
  currentDecision: string | null;
  forecastHorizonDays: number | null;
  predictedChangeProbability: number | null;
  predictedResolutionProbability: number | null;
  expectedComputeSeconds: number | null;
  expectedLlmTokens: number | null;
  remainingExposureBuckets: number | null;
  rank: number | null;
  selected: boolean | null;
  method: string | null;
  actualComputeSeconds: number | null;
  actualLlmTokens: number | null;
  actualExposureBuckets: number | null;
  priorDecisionRetained: boolean | null;
  durability: string | null;
  evidenceRef: string | null;
  payload: unknown;
  modelVersion: string | null;
  recordedAtUtc: UtcString;
}
