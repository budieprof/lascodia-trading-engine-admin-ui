import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  DecisionListQuery,
  HaltDecisionRequest,
  PortfolioAuthority,
  PortfolioAuthorityEvaluation,
  PortfolioDecision,
  PortfolioDecisionFollowUp,
  ScorecardReport,
} from '../types/pi-observe.types';
import type {
  ApplicationListQuery,
  FailureResponse,
  PortfolioAccountAuthority,
  PortfolioAccountAuthorityEvaluation,
  PortfolioAllocation,
  PortfolioApplication,
  PortfolioApplicationAttempt,
  PortfolioApplicationRefusal,
  GuardedReasonRequest,
  PortfolioAuthorityCeiling,
  SetCeilingRequest,
} from '../types/pi-govern.types';
import type { PortfolioListPage } from '../types/pi.types';
import { PI_BASE, piQuery } from './pi-api.service';

const SILENT = { silent: true } as const;

/**
 * PI-5 "Observe" (engine `PortfolioObserveController`, feat/ri 548e89e6d): decisions, follow-ups, scores, scorecards and the
 * P2 authority — `portfolio.read`; halting a decision `portfolio.manage`. Observe only: nothing here changes an account.
 * Silent: the page shows the engine's words in place; a plain 404 (an engine without PI-5) is "not available yet".
 */
@Injectable({ providedIn: 'root' })
export class PiObserveApiService {
  private readonly api = inject(ApiService);

  /** `totals` (byStatus / byDisposition / flags proposedChange, applied) count the whole filtered list. */
  decisions(
    q: DecisionListQuery = {},
  ): Observable<ResponseData<PortfolioListPage<PortfolioDecision>>> {
    return this.api.get(
      `${PI_BASE}/decisions/list` +
        piQuery({
          accountId: q.accountId,
          comparisonId: q.comparisonId,
          disposition: q.disposition,
          status: q.status,
          proposed: q.proposed,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  decision(id: number): Observable<ResponseData<PortfolioDecision>> {
    return this.api.get(`${PI_BASE}/decisions/${id}`, SILENT);
  }

  /** Follow-ups with the hypothetical shadow outcomes (`includeShadows=true`); the actual account is always separate. */
  followUps(
    id: number,
    includeShadows = true,
  ): Observable<ResponseData<PortfolioDecisionFollowUp[]>> {
    return this.api.get(
      `${PI_BASE}/decisions/${id}/follow-ups` + piQuery({ includeShadows }),
      SILENT,
    );
  }

  /** portfolio.manage: stops the shadow and the score; the decision stays in every denominator (`-409` terminal / stale). */
  halt(id: number, body: HaltDecisionRequest): Observable<ResponseData<boolean>> {
    return this.api.post(`${PI_BASE}/decisions/${id}/halt`, body, SILENT);
  }

  scorecard(accountId: number | null = null): Observable<ResponseData<ScorecardReport>> {
    return this.api.get(
      accountId === null ? `${PI_BASE}/scorecard` : `${PI_BASE}/accounts/${accountId}/scorecard`,
      SILENT,
    );
  }

  authority(): Observable<ResponseData<PortfolioAuthority>> {
    return this.api.get(`${PI_BASE}/authority`, SILENT);
  }

  authorityEvaluations(
    page = 1,
    size = 20,
  ): Observable<ResponseData<PagedData<PortfolioAuthorityEvaluation>>> {
    return this.api.get(
      `${PI_BASE}/authority/evaluations` + piQuery({ currentPage: page, itemCountPerPage: size }),
      SILENT,
    );
  }
}

/**
 * PI-6 "Govern" (engine `PortfolioGovernController`, feat/ri 2da30212e): governed application of a decision's allocation change to a
 * LIVE account (a lot multiplier ≤ 1.0 per strategy, applied by the allocation service under Enforce; never an order).
 * Reads `portfolio.read`; revoking an application `portfolio.manage`; the allocation revert and the organisation's
 * authority ceiling `portfolio.admin` (tighten-only).
 */
@Injectable({ providedIn: 'root' })
export class PiGovernApiService {
  private readonly api = inject(ApiService);

  /** `failureKind` may be a comma list; `totals` (byStatus / byKind / byFailureKind / flags) count the filtered list. */
  applications(
    q: ApplicationListQuery = {},
  ): Observable<ResponseData<PortfolioListPage<PortfolioApplication>>> {
    return this.api.get(
      `${PI_BASE}/applications/list` +
        piQuery({
          accountId: q.accountId,
          decisionId: q.decisionId,
          status: q.status,
          kind: q.kind,
          failureKind: q.failureKind,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /**
   * portfolio.read (feat/ri 16180fd31): decisions refused at PROPOSAL time because of their source comparison (not Completed /
   * verdict not ShadowCandidate) — recorded as history rows, never as applications.
   */
  refusals(
    q: {
      accountId?: number | null;
      decisionId?: number | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<PagedData<PortfolioApplicationRefusal>>> {
    return this.api.get(
      `${PI_BASE}/applications/refusals` +
        piQuery({
          accountId: q.accountId,
          decisionId: q.decisionId,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** portfolio.read: the organisation's authority ceiling IN FORCE with the source of every part, and the Govern switch. */
  level(): Observable<ResponseData<PortfolioAuthorityCeiling>> {
    return this.api.get(`${PI_BASE}/admin/level`, SILENT);
  }

  application(id: number): Observable<ResponseData<PortfolioApplication>> {
    return this.api.get(`${PI_BASE}/applications/${id}`, SILENT);
  }

  attempts(id: number): Observable<ResponseData<PortfolioApplicationAttempt[]>> {
    return this.api.get(`${PI_BASE}/applications/${id}/attempts`, SILENT);
  }

  /**
   * portfolio.manage: revoked before application (nothing changed), or the revert of an applied change is queued. The body
   * carries the dialog's `idempotencyKey` (a retry replays the same answer) and `expectedVersion` = the application's
   * `version` as read (`-409` when it changed since).
   */
  revoke(id: number, body: GuardedReasonRequest): Observable<ResponseData<boolean>> {
    return this.api.post(`${PI_BASE}/applications/${id}/revoke`, body, SILENT);
  }

  allocation(accountId: number): Observable<ResponseData<PortfolioAllocation>> {
    return this.api.get(`${PI_BASE}/accounts/${accountId}/allocation`, SILENT);
  }

  /**
   * portfolio.admin: one-step backout of the change in effect; `data` = the revert application id. `expectedVersion` =
   * the allocation's `version` as read (`-409` when it changed since); `idempotencyKey` once per dialog.
   */
  revertAllocation(
    accountId: number,
    body: GuardedReasonRequest,
  ): Observable<ResponseData<number>> {
    return this.api.post(`${PI_BASE}/accounts/${accountId}/allocation/revert`, body, SILENT);
  }

  accountAuthority(accountId: number): Observable<ResponseData<PortfolioAccountAuthority>> {
    return this.api.get(`${PI_BASE}/accounts/${accountId}/authority`, SILENT);
  }

  accountAuthorityEvaluations(
    accountId: number,
    page = 1,
    size = 20,
  ): Observable<ResponseData<PagedData<PortfolioAccountAuthorityEvaluation>>> {
    return this.api.get(
      `${PI_BASE}/accounts/${accountId}/authority/evaluations` +
        piQuery({ currentPage: page, itemCountPerPage: size }),
      SILENT,
    );
  }

  /**
   * portfolio.admin: the organisation's own authority ceiling — tighten-only, audited, risk-sensitive. `expectedOwnCeiling`
   * = `ceiling.ownCeiling` as read (its version guard, `-409` on a mismatch); `idempotencyKey` once per dialog.
   */
  setCeiling(body: SetCeilingRequest): Observable<ResponseData<string>> {
    return this.api.put(`${PI_BASE}/admin/level`, body, SILENT);
  }

  failureBehaviours(): Observable<ResponseData<FailureResponse[]>> {
    return this.api.get(`${PI_BASE}/govern/failure-behaviours`, SILENT);
  }
}
