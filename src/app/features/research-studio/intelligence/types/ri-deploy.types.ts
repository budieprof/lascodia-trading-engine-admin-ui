/**
 * Research Intelligence wave C — RI-7 autonomous confirmation and deployment (plan §7.3, FR-20..FR-23). Copied field for
 * field from engine `feat/ri-c` (checked against its commit 28eb1d076, a pre-migration checkpoint):
 * `API/Controllers/v1/ResearchIntelligenceDeploymentController.cs`, `Application/ResearchIntelligence/Deployment/
 * ResearchDeploymentApi.cs` (DTOs + validators), `Domain/Enums/ResearchIntelligenceDeploymentEnums.cs`. Enum values travel
 * as their C# names; every property is camelCase. `StrategyGenerationSource.ResearchIntelligence = 10` on that branch.
 */
import type { UtcString } from './ri.types';

export const CONFIRMATION_STATUSES = ['Evaluating', 'Confirmed', 'NotConfirmed', 'Failed'] as const;
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number];

export const HANDOFF_STATUSES = [
  'Qualifying',
  'Paper',
  'Live',
  'Paused',
  'Halted',
  'Retired',
] as const;
export type HandoffStatus = (typeof HANDOFF_STATUSES)[number];

export const ACCOUNTABILITY_VERDICTS = [
  'Insufficient',
  'Within',
  'Diverged',
  'DrawdownBreach',
] as const;
export type AccountabilityVerdict = (typeof ACCOUNTABILITY_VERDICTS)[number];

export type AccountabilityAction = 'None' | 'Paused' | 'Retired' | 'RetirePending';

/** `StrategyGenerationSource.ResearchIntelligence` (its name, or the number when an endpoint sends the raw enum). */
export const RESEARCH_GENERATION_SOURCE = 'ResearchIntelligence';
export const RESEARCH_GENERATION_SOURCE_VALUE = 10;

/**
 * `ResearchConfirmationDto` (FR-20): one holdout-protocol confirmation. `preconditions` and `result` are filled only by
 * `GET confirmations/{id}` (null on list rows); `decisionRule` on both.
 */
export interface ResearchConfirmation {
  id: number;
  registrationId: number;
  registrationDesignHash: string;
  researchStudyId: number;
  researchStudyRevisionId: number;
  candidateKey: string;
  symbol: string;
  timeframe: string;
  familyKey: string;
  windowFromUtc: UtcString;
  windowToUtc: UtcString;
  holdoutEvaluationId: number;
  finalRunId: number | null;
  agentRunId: number;
  agentRole: string;
  mandateId: number;
  programmeId: number | null;
  questionId: number | null;
  deflatedSignificance: number;
  familyTrialCount: number;
  significanceComputationId: number | null;
  preconditions: unknown;
  decisionRule: unknown;
  status: ConfirmationStatus | string;
  dispositionReason: string | null;
  result: unknown;
  reservedAtUtc: UtcString;
  disposedAtUtc: UtcString | null;
}

/** `ResearchAccountabilityDto` (record, FR-23): observed paper/live outcome against the registered prediction. */
export interface ResearchAccountability {
  id: number;
  handoffId: number;
  strategyId: number;
  paperTrades: number;
  liveTrades: number;
  observedNetRPerTrade: number | null;
  observedMaxDrawdownR: number;
  predictionLow: number;
  predictionHigh: number;
  predictionMaxDrawdownR: number | null;
  minTrades: number;
  verdict: AccountabilityVerdict | string;
  action: AccountabilityAction | string;
  reason: string | null;
  atUtc: UtcString;
}

/** `ResearchHandoffDto` (FR-21): a confirmed candidate handed to the autonomous strategy pipeline. */
export interface ResearchHandoff {
  id: number;
  confirmationId: number;
  strategyId: number;
  strategyLifecycleStage: string | null;
  strategyStatus: string | null;
  registrationId: number;
  registrationDesignHash: string;
  holdoutEvaluationId: number;
  questionId: number | null;
  findingIds: number[];
  programmeId: number | null;
  agentRunId: number;
  agentRole: string;
  releaseId: number | null;
  bindingId: number | null;
  bindingAlias: string;
  initialBacktestRunId: number | null;
  scriptHash: string;
  prediction: unknown;
  status: HandoffStatus | string;
  statusReason: string | null;
  firstPaperAtUtc: UtcString | null;
  firstLiveAtUtc: UtcString | null;
  haltRequestedAtUtc: UtcString | null;
  haltReason: string | null;
  retiredAtUtc: UtcString | null;
  progression: unknown;
  createdAtUtc: UtcString;
  updatedAtUtc: UtcString;
  /** Filled by `GET handoffs/{id}` (empty on list rows). */
  accountability: ResearchAccountability[];
}

/** `ResearchRiskCapsDto` (record). `source`: `policy` | `policy+config`. */
export interface ResearchRiskCaps {
  riskSharePct: number;
  initialLotCap: number;
  initialLotCapDays: number;
  drawdownAutoPause: boolean;
  source: string;
}

/** `ResearchHandoffCapStatusDto` (record). */
export interface ResearchHandoffCapStatus {
  handoffId: number;
  strategyId: number;
  status: HandoffStatus | string;
  liveTradingDays: number;
  initialLotCapActive: boolean;
  initialLotCapDaysLeft: number;
}

/** `ResearchDeploymentStatusDto` — `GET deployment/status[?tradingAccountId]`. */
export interface ResearchDeploymentStatus {
  deploymentHalted: boolean;
  deploymentHaltedReason: string | null;
  deploymentHaltedBy: string | null;
  deploymentHaltedAtUtc: UtcString | null;
  confirmationMinDeflatedSignificance: number;
  policyCaps: ResearchRiskCaps;
  accountCaps: ResearchRiskCaps | null;
  tradingAccountId: number | null;
  confirmations: Record<string, number>;
  handoffs: Record<string, number>;
  activeHandoffs: ResearchHandoffCapStatus[];
  riskStep: string;
}

/**
 * Body of `POST handoffs/{id}/halt|retire` (`HaltResearchHandoffCommand`) and `POST deployment/halt|resume`
 * (`SetResearchDeploymentHaltCommand`): a reason of 10–1000 characters (trimmed), as the engine validators require.
 */
export interface DeploymentReasonRequest {
  reason: string;
}

export const DEPLOY_REASON_MIN = 10;
export const DEPLOY_REASON_MAX = 1000;
