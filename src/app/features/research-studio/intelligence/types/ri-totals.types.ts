import type { PagedData } from '@core/api/api.types';

/**
 * Engine gap closure (gaps/ri, 2026-12-23): a Research Intelligence list page with its `totals`, counted by the ENGINE over
 * exactly the set `pager.totalItemCount` counts (the caller's visibility + every filter, never the page). Per-enum maps list
 * every value (0 when none). `computedAtUtc` is the engine's clock at the count — the KPI strip's "as of" (never the
 * browser's clock). `totals` is optional only so an older engine still renders (the KPI then says "not counted").
 */
export type RiPage<T, TTotals> = PagedData<T> & { totals?: TTotals | null };

export type Counts = Record<string, number>;

export interface StopTotals {
  total: number;
  byStatus: Counts;
  bySituation: Counts;
  byAction: Counts;
  /** Conclusion NotAssessed — an operational stop, never a rejection. */
  operational: number;
  scientific: number;
  /** ACTIVE stops whose reopening condition was met but wait for a valid mandate. */
  awaitingAuthority: number;
  computedAtUtc: string;
}

export interface DecisionSummaryTotals {
  total: number;
  subjects: number;
  current: number;
  recomputedLast7Days: number;
  currentWithNextAction: number;
  computedAtUtc: string;
}

export interface FindingTotals {
  total: number;
  byEvidenceState: Counts;
  flagged: number;
  verifiedNumbers: number;
  suppressedNumbers: number;
  computedAtUtc: string;
}

export interface QuestionTotals {
  total: number;
  byStatus: Counts;
  computedAtUtc: string;
}

export interface ImportTotals {
  total: number;
  byStatus: Counts;
  injectionSuspected: number;
  computedAtUtc: string;
}

export interface ProposalTotals {
  total: number;
  byStatus: Counts;
  failedOrQuarantined: number;
  expiringWithin24Hours: number;
  computedAtUtc: string;
}

export interface AgentRunTotals {
  total: number;
  byStatus: Counts;
  live: number;
  tokensIn: number;
  tokensOut: number;
  computeSeconds: number;
  computedAtUtc: string;
}

export interface AgentActionTotals {
  total: number;
  byDecision: Counts;
  refused: number;
  computedAtUtc: string;
}

export interface MandateTotals {
  total: number;
  byStatus: Counts;
  activeNearBudget: number;
  activeExpiringWithin7Days: number;
  /** The share of a budget dimension (spent + reserved) that counts as "near" (0.8). */
  nearBudgetShare: number;
  computedAtUtc: string;
}

export interface ProgrammeTotals {
  total: number;
  byStatus: Counts;
  computedAtUtc: string;
}

export interface BoundaryCheckTotals {
  total: number;
  byBoundary: Counts;
  byOutcome: Counts;
  /** The STOPPED checks per check name. */
  byStopCheck: Counts;
  computedAtUtc: string;
}

export interface DesignTotals {
  total: number;
  byStatus: Counts;
  computedAtUtc: string;
}

export interface CriticPassTotals {
  total: number;
  byStatus: Counts;
  byPass: Counts;
  computedAtUtc: string;
}

export interface CriticResolutionTotals {
  total: number;
  byDisposition: Counts;
  /** Withheld, Invalidated or MissingReview. */
  blocking: number;
  unresolvedReversing: number;
  computedAtUtc: string;
}

export interface MethodDecisionTotals {
  total: number;
  byRole: Counts;
  byKind: Counts;
  exploration: number;
  digestInvalid: number;
  computedAtUtc: string;
}

export interface DependentsTotals {
  total: number;
  byKind: Counts;
  flaggedFindings: number;
  deepestHop: number;
}

/** `GET run-state` (intel.read): the area shell's run-state row. */
export interface ResearchRunState {
  platformAgentsEnabled: boolean;
  globalPaused: boolean;
  enabled: boolean;
  paused: boolean;
  pausedReason: string | null;
  deploymentHalted: boolean;
  deploymentHaltedReason: string | null;
  deploymentHaltedBy: string | null;
  deploymentHaltedAtUtc: string | null;
  activeRuns: number;
  policyVersion: number;
  computedAtUtc: string;
}

/** `GET llm-invocations/{id}` (intel.read): one LLM call an agent step made — metadata only (the prompt is the step's transcript). */
export interface ResearchLlmInvocation {
  id: number;
  agentRunId: number;
  agentStepId: number;
  stepSequence: number;
  agentRole: string;
  provider: string;
  model: string;
  resolvedModel: string | null;
  purpose: string;
  promptVersion: string | null;
  promptHash: string;
  tokensInput: number;
  tokensOutput: number;
  tokensCacheRead: number;
  tokensCacheWrite: number;
  costUsd: number;
  notionalCostUsd: number;
  costIsNotional: boolean;
  latencyMs: number;
  outcome: string;
  errorMessage: string | null;
  invokedAtUtc: string;
}

/** One level of the engine's objection severity scale (`ri-objection-severity/1`). */
export interface ObjectionSeverityLevel {
  value: number;
  key: string;
  label: string;
  meaning: string;
}

/** A count from a totals map (0 when the engine sent no such key). */
export function countOf(map: Counts | null | undefined, key: string): number {
  return map?.[key] ?? 0;
}
