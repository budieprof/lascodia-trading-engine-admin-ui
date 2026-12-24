import type {
  AgentActionTotals,
  AgentRunTotals,
  FindingTotals,
  ImportTotals,
  MandateTotals,
  ProgrammeTotals,
  ProposalTotals,
  QuestionTotals,
  ResearchLlmInvocation,
  ResearchRunState,
  RiPage,
} from '../types/ri-totals.types';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  AskQuestionRequest,
  CreateQuestionRequest,
  CreateRegistrationRequest,
  DeclareExposureRequest,
  ChangeStateRequest,
  DisposeFindingRequest,
  ExposureListQuery,
  FindingsQuery,
  FreshnessReport,
  IssueMandateRequest,
  LifecycleAction,
  OverrideImportRequest,
  ProgrammesQuery,
  QuestionsQuery,
  ResearchAdminStatus,
  ResearchAgentAction,
  ResearchAgentProposal,
  ResearchDependents,
  ResearchForecastRecord,
  ResearchAgentRun,
  ResearchAgentStep,
  ResearchAutonomyChange,
  ResearchBriefing,
  ResearchComputation,
  ResearchConfirmationRequest,
  ResearchCritique,
  ResearchExposure,
  ResearchFinding,
  ResearchFindingSummary,
  ResearchForecast,
  ResearchIdentity,
  ResearchImportCandidate,
  ResearchInvestigation,
  ResearchInvestigationDetail,
  ResearchLink,
  ResearchLoopStatus,
  ResearchMandate,
  ResearchPerformanceRecord,
  ResearchPolicy,
  ResearchProgramme,
  ResearchProgrammeDefinition,
  ResearchQuestion,
  ResearchQuestionSummary,
  ResearchRole,
  ResearchSearchResult,
  ResearchTrialRegistration,
  ResearchTrigger,
  ResearchVerifierReport,
  SaveProgrammeRequest,
  SetPauseRequest,
  SetToolStateRequest,
  SupersedeFindingRequest,
  UpdateMandateRequest,
  UpdatePolicyRequest,
} from '../types/ri.types';
import type { ResearchEvalCase } from '../types/ri-judgment.types';

/** Base of every Research Intelligence route (`api/v1/lascodia-trading-engine/research-intelligence`). */
export const RI_BASE = '/research-intelligence';

/** Query string from defined, non-empty values (engine `[FromQuery]` binding: flat parameters, camelCase). */
export function riQuery(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/**
 * Governance and agent runtime (engine wave A3, `ResearchIntelligenceRuntimeController`, feat/ri): the standing policy,
 * mandates, programmes, agent runs / steps / actions / identities, performance and autonomy reads, and the admin kill
 * switches. Reads `intel.read`; mandates, programmes, stops and the policy `intel.mandate`; switches `intel.admin`.
 * Every call is silent (the page shows the engine's own words in place; no stale toasts).
 */
@Injectable({ providedIn: 'root' })
export class RiGovernanceApiService {
  private readonly api = inject(ApiService);

  policy(): Observable<ResponseData<ResearchPolicy>> {
    return this.api.get(`${RI_BASE}/policy`, { silent: true });
  }

  updatePolicy(body: UpdatePolicyRequest): Observable<ResponseData<ResearchPolicy>> {
    return this.api.put(`${RI_BASE}/policy`, body, { silent: true });
  }

  mandates(
    q: {
      status?: string | null;
      programmeId?: number | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<RiPage<ResearchMandate, MandateTotals>>> {
    return this.api.get(
      `${RI_BASE}/mandates/list${riQuery({ status: q.status, programmeId: q.programmeId, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  mandate(id: number): Observable<ResponseData<ResearchMandate>> {
    return this.api.get(`${RI_BASE}/mandates/${id}`, { silent: true });
  }

  issueMandate(body: IssueMandateRequest): Observable<ResponseData<ResearchMandate>> {
    return this.api.post(`${RI_BASE}/mandates`, body, { silent: true });
  }

  updateMandate(id: number, body: UpdateMandateRequest): Observable<ResponseData<ResearchMandate>> {
    return this.api.put(`${RI_BASE}/mandates/${id}`, body, { silent: true });
  }

  changeMandate(
    id: number,
    action: LifecycleAction,
    body: ChangeStateRequest,
  ): Observable<ResponseData<ResearchMandate>> {
    return this.api.post(`${RI_BASE}/mandates/${id}/${action}`, body, { silent: true });
  }

  programmes(
    q: ProgrammesQuery = {},
  ): Observable<ResponseData<RiPage<ResearchProgramme, ProgrammeTotals>>> {
    return this.api.get(
      `${RI_BASE}/programmes/list${riQuery({ status: q.status, search: q.search, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  programme(id: number): Observable<ResponseData<ResearchProgramme>> {
    return this.api.get(`${RI_BASE}/programmes/${id}`, { silent: true });
  }

  createProgramme(body: SaveProgrammeRequest): Observable<ResponseData<ResearchProgramme>> {
    return this.api.post(`${RI_BASE}/programmes`, body, { silent: true });
  }

  updateProgramme(
    id: number,
    body: SaveProgrammeRequest,
  ): Observable<ResponseData<ResearchProgramme>> {
    return this.api.put(`${RI_BASE}/programmes/${id}`, body, { silent: true });
  }

  changeProgramme(
    id: number,
    action: LifecycleAction,
    body: ChangeStateRequest,
  ): Observable<ResponseData<ResearchProgramme>> {
    return this.api.post(`${RI_BASE}/programmes/${id}/${action}`, body, { silent: true });
  }

  agentRuns(
    q: {
      status?: string | null;
      mandateId?: number | null;
      role?: string | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<RiPage<ResearchAgentRun, AgentRunTotals>>> {
    return this.api.get(
      `${RI_BASE}/agent-runs/list${riQuery({ status: q.status, mandateId: q.mandateId, role: q.role, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  agentRun(id: number): Observable<ResponseData<ResearchAgentRun>> {
    return this.api.get(`${RI_BASE}/agent-runs/${id}`, { silent: true });
  }

  /** One LLM invocation an agent step made (engine gaps/ri; any other invocation = -14): metadata only. */
  llmInvocation(id: number): Observable<ResponseData<ResearchLlmInvocation>> {
    return this.api.get(`${RI_BASE}/llm-invocations/${id}`, { silent: true });
  }

  /** The area's run state (engine gaps/ri, intel.read): pause, platform switch, deployment halt, live runs. */
  runState(): Observable<ResponseData<ResearchRunState>> {
    return this.api.get(`${RI_BASE}/run-state`, { silent: true });
  }

  agentSteps(runId: number): Observable<ResponseData<ResearchAgentStep[]>> {
    return this.api.get(`${RI_BASE}/agent-runs/${runId}/steps`, { silent: true });
  }

  stopAgentRun(id: number, reason: string): Observable<ResponseData<ResearchAgentRun>> {
    return this.api.post(`${RI_BASE}/agent-runs/${id}/stop`, { reason }, { silent: true });
  }

  agentActions(
    q: {
      runId?: number | null;
      mandateId?: number | null;
      decision?: string | null;
      tool?: string | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<RiPage<ResearchAgentAction, AgentActionTotals>>> {
    return this.api.get(
      `${RI_BASE}/agent-actions/list${riQuery({ runId: q.runId, mandateId: q.mandateId, decision: q.decision, tool: q.tool, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 50 })}`,
      { silent: true },
    );
  }

  identities(): Observable<ResponseData<ResearchIdentity[]>> {
    return this.api.get(`${RI_BASE}/agent-identities`, { silent: true });
  }

  performance(
    q: { subject?: string | null; subjectKey?: string | null; window?: number } = {},
  ): Observable<ResponseData<ResearchPerformanceRecord[]>> {
    return this.api.get(
      `${RI_BASE}/performance${riQuery({ subject: q.subject, subjectKey: q.subjectKey, window: q.window ?? 30 })}`,
      { silent: true },
    );
  }

  autonomyChanges(take = 100): Observable<ResponseData<ResearchAutonomyChange[]>> {
    return this.api.get(`${RI_BASE}/autonomy/changes${riQuery({ take })}`, { silent: true });
  }

  adminStatus(): Observable<ResponseData<ResearchAdminStatus>> {
    return this.api.get(`${RI_BASE}/admin/status`, { silent: true });
  }

  setPause(pause: boolean, body: SetPauseRequest): Observable<ResponseData<ResearchAdminStatus>> {
    return this.api.post(`${RI_BASE}/admin/${pause ? 'pause' : 'resume'}`, body, { silent: true });
  }

  setTool(name: string, body: SetToolStateRequest): Observable<ResponseData<ResearchAdminStatus>> {
    return this.api.put(`${RI_BASE}/admin/tools/${encodeURIComponent(name)}`, body, {
      silent: true,
    });
  }
}

/** Exposure ledger and freshness (engine wave A1, `ResearchIntelligenceController`, feat/ri). */
@Injectable({ providedIn: 'root' })
export class RiExposureApiService {
  private readonly api = inject(ApiService);

  freshness(q: {
    symbol: string;
    from: string;
    to: string;
    timeframe?: string | null;
    family?: string | null;
  }): Observable<ResponseData<FreshnessReport>> {
    return this.api.get(
      `${RI_BASE}/freshness${riQuery({ symbol: q.symbol, from: q.from, to: q.to, timeframe: q.timeframe, family: q.family })}`,
      { silent: true },
    );
  }

  exposure(q: ExposureListQuery = {}): Observable<ResponseData<PagedData<ResearchExposure>>> {
    return this.api.get(
      `${RI_BASE}/exposure/list${riQuery({ ...q, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 50 })}`,
      { silent: true },
    );
  }

  registration(id: number): Observable<ResponseData<ResearchTrialRegistration>> {
    return this.api.get(`${RI_BASE}/registrations/${id}`, { silent: true });
  }

  /** `POST registrations` (intel.register): a pre-registration; idempotent by `idempotencyKey`. Answers the id. */
  register(body: CreateRegistrationRequest): Observable<ResponseData<number>> {
    return this.api.post(`${RI_BASE}/registrations`, body, { silent: true });
  }

  /**
   * `POST exposure` (intel.register): an external producer's looks. The message says registered or UNREGISTERED (+ the
   * reason); the same key with different content is `-11`.
   */
  declareExposure(body: DeclareExposureRequest): Observable<ResponseData<number>> {
    return this.api.post(`${RI_BASE}/exposure`, body, { silent: true });
  }
}

/** Research memory, search and the import queue (engine wave A2, `ResearchIntelligenceMemoryController`, feat/ri-a2). */
@Injectable({ providedIn: 'root' })
export class RiMemoryApiService {
  private readonly api = inject(ApiService);

  questions(
    q: QuestionsQuery = {},
  ): Observable<ResponseData<RiPage<ResearchQuestionSummary, QuestionTotals>>> {
    return this.api.get(
      `${RI_BASE}/questions/list${riQuery({ status: q.status, search: q.search, programmeId: q.programmeId, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  question(id: number): Observable<ResponseData<ResearchQuestion>> {
    return this.api.get(`${RI_BASE}/questions/${id}`, { silent: true });
  }

  /** `POST questions` (intel.review, optional): a question with its decision rule declared before results. Answers the id. */
  createQuestion(body: CreateQuestionRequest): Observable<ResponseData<number>> {
    return this.api.post(`${RI_BASE}/questions`, body, { silent: true });
  }

  /** Optional human close (intel.review). Body is `CloseResearchQuestionCommand` ({ id, reason }; the route sets the id). */
  closeQuestion(id: number, reason: string): Observable<ResponseData<boolean>> {
    return this.api.post(`${RI_BASE}/questions/${id}/close`, { id, reason }, { silent: true });
  }

  findings(
    q: FindingsQuery = {},
  ): Observable<ResponseData<RiPage<ResearchFindingSummary, FindingTotals>>> {
    return this.api.get(
      `${RI_BASE}/findings/list${riQuery({ questionId: q.questionId, evidenceState: q.evidenceState, currentOnly: q.currentOnly ?? true, flagged: q.flagged, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  finding(id: number): Observable<ResponseData<ResearchFinding>> {
    return this.api.get(`${RI_BASE}/findings/${id}`, { silent: true });
  }

  /** Optional human disposition (intel.review): answers the evidence state the rules assign afterwards. */
  disposeFinding(id: number, body: DisposeFindingRequest): Observable<ResponseData<string>> {
    return this.api.post(`${RI_BASE}/findings/${id}/dispose`, body, { silent: true });
  }

  /** A corrected version (intel.review): answers the new finding id. */
  supersedeFinding(id: number, body: SupersedeFindingRequest): Observable<ResponseData<number>> {
    return this.api.post(`${RI_BASE}/findings/${id}/supersede`, body, { silent: true });
  }

  /**
   * Everything that depends on a record (feed, dataset, indicator, model, run, study, backtest, strategy, finding, …),
   * transitively through DependsOn / DerivedFrom links up to `maxDepth` (1–25), access-filtered, paged.
   */
  dependents(q: {
    kind: string;
    id: number;
    maxDepth?: number;
    currentPage?: number;
    itemCountPerPage?: number;
  }): Observable<ResponseData<ResearchDependents>> {
    return this.api.get(
      `${RI_BASE}/dependents${riQuery({ kind: q.kind, id: q.id, maxDepth: q.maxDepth ?? 10, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 50 })}`,
      { silent: true },
    );
  }

  links(kind: string, id: number): Observable<ResponseData<ResearchLink[]>> {
    return this.api.get(`${RI_BASE}/links${riQuery({ kind, id })}`, { silent: true });
  }

  search(q: string, take = 20): Observable<ResponseData<ResearchSearchResult>> {
    return this.api.get(`${RI_BASE}/search${riQuery({ q, take })}`, { silent: true });
  }

  computation(id: number): Observable<ResponseData<ResearchComputation>> {
    return this.api.get(`${RI_BASE}/computations/${id}`, { silent: true });
  }

  verifierReport(id: number): Observable<ResponseData<ResearchVerifierReport>> {
    return this.api.get(`${RI_BASE}/verifier-reports/${id}`, { silent: true });
  }

  imports(
    q: {
      status?: string | null;
      injectionSuspected?: boolean | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<RiPage<ResearchImportCandidate, ImportTotals>>> {
    return this.api.get(
      `${RI_BASE}/imports/list${riQuery({ status: q.status, injectionSuspected: q.injectionSuspected, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  /** One import candidate (engine gaps/ri; sealed = -14 without intel.admin, like a missing one). */
  importCandidate(id: number): Observable<ResponseData<ResearchImportCandidate>> {
    return this.api.get(`${RI_BASE}/imports/${id}`, { silent: true });
  }

  overrideImport(id: number, body: OverrideImportRequest): Observable<ResponseData<string>> {
    return this.api.post(`${RI_BASE}/imports/${id}/override`, body, { silent: true });
  }

  /** intel.admin: re-scan the repository ledgers (House docs only). */
  scanImports(): Observable<ResponseData<boolean>> {
    return this.api.post(`${RI_BASE}/imports/scan`, {}, { silent: true });
  }
}

/** Agents, briefings, investigations, critic and Director (engine wave B1, `ResearchIntelligenceAgentsController`, feat/ri-b1). */
@Injectable({ providedIn: 'root' })
export class RiAgentsApiService {
  private readonly api = inject(ApiService);

  latestBriefing(): Observable<ResponseData<ResearchBriefing>> {
    return this.api.get(`${RI_BASE}/briefings/latest`, { silent: true });
  }

  briefings(
    q: {
      kind?: string | null;
      unacknowledged?: boolean | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<PagedData<ResearchBriefing>>> {
    return this.api.get(
      `${RI_BASE}/briefings/list${riQuery({ kind: q.kind, unacknowledged: q.unacknowledged, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  briefing(id: number): Observable<ResponseData<ResearchBriefing>> {
    return this.api.get(`${RI_BASE}/briefings/${id}`, { silent: true });
  }

  /** An on-demand briefing (built by the llm role; answers the Requested row). */
  requestBriefing(): Observable<ResponseData<ResearchBriefing>> {
    return this.api.post(`${RI_BASE}/briefings/request`, {}, { silent: true });
  }

  acknowledgeBriefing(id: number): Observable<ResponseData<ResearchBriefing>> {
    return this.api.post(`${RI_BASE}/briefings/${id}/acknowledge`, {}, { silent: true });
  }

  investigations(
    q: {
      stage?: string | null;
      open?: boolean | null;
      programmeId?: number | null;
      questionId?: number | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<PagedData<ResearchInvestigation>>> {
    return this.api.get(
      `${RI_BASE}/investigations/list${riQuery({ stage: q.stage, open: q.open, programmeId: q.programmeId, questionId: q.questionId, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  investigation(id: number): Observable<ResponseData<ResearchInvestigationDetail>> {
    return this.api.get(`${RI_BASE}/investigations/${id}`, { silent: true });
  }

  loopStatus(): Observable<ResponseData<ResearchLoopStatus>> {
    return this.api.get(`${RI_BASE}/investigations/status`, { silent: true });
  }

  ask(body: AskQuestionRequest): Observable<ResponseData<ResearchTrigger>> {
    return this.api.post(`${RI_BASE}/investigations/ask`, body, { silent: true });
  }

  critiques(
    q: {
      investigationId?: number | null;
      status?: string | null;
      blocking?: boolean | null;
      kind?: string | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<PagedData<ResearchCritique>>> {
    return this.api.get(
      `${RI_BASE}/critiques/list${riQuery({ investigationId: q.investigationId, status: q.status, blocking: q.blocking, kind: q.kind, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  triggers(
    q: {
      programmeId?: number | null;
      status?: string | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<PagedData<ResearchTrigger>>> {
    return this.api.get(
      `${RI_BASE}/triggers/list${riQuery({ programmeId: q.programmeId, status: q.status, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  confirmationRequests(
    q: { status?: string | null; currentPage?: number; itemCountPerPage?: number } = {},
  ): Observable<ResponseData<PagedData<ResearchConfirmationRequest>>> {
    return this.api.get(
      `${RI_BASE}/confirmation-requests/list${riQuery({ status: q.status, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  forecasts(
    q: { scored?: boolean | null; currentPage?: number; itemCountPerPage?: number } = {},
  ): Observable<ResponseData<PagedData<ResearchForecast>>> {
    return this.api.get(
      `${RI_BASE}/director/forecasts${riQuery({ scored: q.scored, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  /** Studio proposals an RI agent made (`source=agent`, the only source this route lists), newest first. */
  agentProposals(
    q: {
      status?: string | null;
      studyId?: number | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<RiPage<ResearchAgentProposal, ProposalTotals>>> {
    return this.api.get(
      `${RI_BASE}/proposals/list${riQuery({ source: 'agent', status: q.status, studyId: q.studyId, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  /** One agent proposal (engine gaps/ri; a study you cannot read, or a proposal no agent made, = -14). */
  agentProposal(id: number): Observable<ResponseData<ResearchAgentProposal>> {
    return this.api.get(`${RI_BASE}/proposals/${id}`, { silent: true });
  }

  /** The Director's per-step forecast history (FR-32): selection, step, closure and later-evidence records. */
  forecastHistory(
    q: {
      investigationId?: number | null;
      phase?: string | null;
      awaitingEvidence?: boolean | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<PagedData<ResearchForecastRecord>>> {
    return this.api.get(
      `${RI_BASE}/director/forecast-history${riQuery({ investigationId: q.investigationId, phase: q.phase, awaitingEvidence: q.awaitingEvidence, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 50 })}`,
      { silent: true },
    );
  }

  /** `GET evals/cases`: the agent eval harness catalogue (suite, role, title, number of checks). */
  evalCases(): Observable<ResponseData<ResearchEvalCase[]>> {
    return this.api.get(`${RI_BASE}/evals/cases`, { silent: true });
  }

  roles(): Observable<ResponseData<ResearchRole[]>> {
    return this.api.get(`${RI_BASE}/agent-roles`, { silent: true });
  }

  programmeDefinitions(): Observable<ResponseData<ResearchProgrammeDefinition[]>> {
    return this.api.get(`${RI_BASE}/programme-definitions`, { silent: true });
  }

  installProgramme(key: string): Observable<ResponseData<ResearchProgramme>> {
    return this.api.post(
      `${RI_BASE}/programme-definitions/${encodeURIComponent(key)}/install`,
      {},
      { silent: true },
    );
  }
}
