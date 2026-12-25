import type { BoundaryCheckTotals, MethodDecisionTotals, RiPage } from '../types/ri-totals.types';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  BoundaryCheck,
  BoundaryCheckQuery,
  ComparisonProtocol,
  DirectorPolicy,
  MethodDecisionQuery,
  PolicyAssignment,
  PolicyComparison,
  PolicyComparisonSummary,
  PolicyEvaluation,
  PolicyShadowCycle,
  PublishedScorecard,
  RegisterComparison,
  ResearchMethodDecision,
  ResearchMethodDecisionDetail,
  ScorecardDocument,
  ScorecardSummary,
} from '../types/ri-method.types';
import { RI_BASE, riQuery } from './ri-api.service';

const SILENT = { silent: true } as const;
const ML = `${RI_BASE}/method-learning`;

/**
 * RI-11 (engine `ResearchIntelligenceMethodLearningController`, `research-intelligence/method-learning/…`, feat/ri 548e89e6d):
 * every read is `intel.read` (records of a sealed / private-study investigation are removed inside the queries and before every
 * count; a hidden detail is `-14`); registering a comparison is `intel.admin` and refused `-11` while RI-11 is off.
 * RI-12 (`ResearchIntelligenceDecisionBoundaryController`): the boundary checks, `intel.read`.
 */
@Injectable({ providedIn: 'root' })
export class RiMethodApiService {
  private readonly api = inject(ApiService);

  decisions(
    q: MethodDecisionQuery = {},
  ): Observable<ResponseData<RiPage<ResearchMethodDecision, MethodDecisionTotals>>> {
    return this.api.get(
      `${ML}/decisions/list${riQuery({
        investigationId: q.investigationId,
        kind: q.kind,
        role: q.role,
        familyKey: q.familyKey,
        comparisonId: q.comparisonId,
        currentPage: q.currentPage ?? 1,
        itemCountPerPage: q.itemCountPerPage ?? 20,
      })}`,
      SILENT,
    );
  }

  decision(id: number): Observable<ResponseData<ResearchMethodDecisionDetail>> {
    return this.api.get(`${ML}/decisions/${id}`, SILENT);
  }

  /** The scorecard computed NOW for the caller (`-11` when `toUtc` is not after `fromUtc`). */
  scorecard(
    fromUtc: string | null = null,
    toUtc: string | null = null,
  ): Observable<ResponseData<ScorecardDocument>> {
    return this.api.get(`${ML}/scorecard${riQuery({ fromUtc, toUtc })}`, SILENT);
  }

  scorecards(
    currentPage = 1,
    itemCountPerPage = 20,
  ): Observable<ResponseData<PagedData<ScorecardSummary>>> {
    return this.api.get(
      `${ML}/scorecards/list${riQuery({ currentPage, itemCountPerPage })}`,
      SILENT,
    );
  }

  publishedScorecard(id: number): Observable<ResponseData<PublishedScorecard>> {
    return this.api.get(`${ML}/scorecards/${id}`, SILENT);
  }

  comparisons(
    phase: string | null = null,
  ): Observable<ResponseData<PagedData<PolicyComparisonSummary>>> {
    return this.api.get(
      `${ML}/comparisons/list${riQuery({ phase, currentPage: 1, itemCountPerPage: 50 })}`,
      SILENT,
    );
  }

  comparison(id: number): Observable<ResponseData<PolicyComparison>> {
    return this.api.get(`${ML}/comparisons/${id}`, SILENT);
  }

  assignments(
    id: number,
    arm: string | null = null,
    currentPage = 1,
  ): Observable<ResponseData<PagedData<PolicyAssignment>>> {
    return this.api.get(
      `${ML}/comparisons/${id}/assignments${riQuery({ arm, currentPage, itemCountPerPage: 50 })}`,
      SILENT,
    );
  }

  shadowCycles(
    id: number,
    currentPage = 1,
  ): Observable<ResponseData<PagedData<PolicyShadowCycle>>> {
    return this.api.get(
      `${ML}/comparisons/${id}/shadow-cycles${riQuery({ currentPage, itemCountPerPage: 50 })}`,
      SILENT,
    );
  }

  evaluations(
    id: number,
    kind: string | null = null,
  ): Observable<ResponseData<PagedData<PolicyEvaluation>>> {
    return this.api.get(
      `${ML}/comparisons/${id}/evaluations${riQuery({ kind, currentPage: 1, itemCountPerPage: 50 })}`,
      SILENT,
    );
  }

  registerComparison(body: RegisterComparison): Observable<ResponseData<number>> {
    return this.api.post(`${ML}/comparisons`, body, SILENT);
  }

  policy(): Observable<ResponseData<DirectorPolicy>> {
    return this.api.get(`${ML}/policy`, SILENT);
  }

  protocol(): Observable<ResponseData<ComparisonProtocol>> {
    return this.api.get(`${ML}/protocol`, SILENT);
  }

  boundaryChecks(
    q: BoundaryCheckQuery = {},
  ): Observable<ResponseData<RiPage<BoundaryCheck, BoundaryCheckTotals>>> {
    return this.api.get(
      `${RI_BASE}/boundary-checks/list${riQuery({
        boundary: q.boundary,
        outcome: q.outcome,
        questionId: q.questionId,
        investigationId: q.investigationId,
        registrationId: q.registrationId,
        confirmationId: q.confirmationId,
        agentRunId: q.agentRunId,
        currentPage: q.currentPage ?? 1,
        itemCountPerPage: q.itemCountPerPage ?? 20,
      })}`,
      SILENT,
    );
  }

  boundaryCheck(id: number): Observable<ResponseData<BoundaryCheck>> {
    return this.api.get(`${RI_BASE}/boundary-checks/${id}`, SILENT);
  }
}
