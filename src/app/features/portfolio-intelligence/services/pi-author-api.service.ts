import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  AccountCapacityDto,
  AccountGroupsDto,
  AuthorWindowQuery,
  ComparisonReproductionResult,
  CreatePolicyRequest,
  PolicyDiffDto,
  PolicyListQuery,
  PolicySaveResult,
  PolicySchemaObject,
  PolicyValidationDto,
  PolicyValidationRequest,
  PolicyVisualApplyRequest,
  PolicyVisualApplyResult,
  PortfolioPolicyDto,
  PortfolioPolicyRevisionDto,
  PortfolioStressRunDto,
  QueueStressRunRequest,
  StressRunListQuery,
  UpdatePolicyRequest,
} from '../types/pi-author.types';
import type { PortfolioListPage } from '../types/pi.types';
import { PI_BASE, piQuery } from './pi-api.service';

const SILENT = { silent: true } as const;

/**
 * PI-3 "Author" (engine `PortfolioAuthorController`, feat/ri 112c19860). Reads — and the two stateless editor POSTs
 * `policies/validate` / `policies/visual`, which save nothing — need `portfolio.read`; saving a policy, queueing a stress
 * run and reproducing a comparison need `portfolio.manage`. Every call is silent (the page shows the engine's words in
 * place) and answers the raw envelope: a refused save (`-11` with its diagnostics, `-409` stale editor) is read by
 * `model/pi-author.ts` `saveOutcome`, never thrown away.
 */
@Injectable({ providedIn: 'root' })
export class PiAuthorApiService {
  private readonly api = inject(ApiService);

  // ── policies ──

  /** `totals` (byStatus, flags.withStaleComparisons) count the whole filtered list (contract §11/§15). */
  policies(
    q: PolicyListQuery = {},
  ): Observable<ResponseData<PortfolioListPage<PortfolioPolicyDto>>> {
    return this.api.get(
      `${PI_BASE}/policies` +
        piQuery({
          accountId: q.accountId,
          status: q.status,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  policy(id: number, version?: number | null): Observable<ResponseData<PortfolioPolicyDto>> {
    return this.api.get(`${PI_BASE}/policies/${id}` + piQuery({ version }), SILENT);
  }

  revisions(id: number): Observable<ResponseData<PortfolioPolicyRevisionDto[]>> {
    return this.api.get(`${PI_BASE}/policies/${id}/revisions`, SILENT);
  }

  diff(id: number, from: number, to: number): Observable<ResponseData<PolicyDiffDto>> {
    return this.api.get(`${PI_BASE}/policies/${id}/diff` + piQuery({ from, to }), SILENT);
  }

  schema(): Observable<ResponseData<PolicySchemaObject>> {
    return this.api.get(`${PI_BASE}/policies/schema`, SILENT);
  }

  /** Nothing saved: diagnostics, hash, estimate, the visual model, and what saving over `againstPolicyId` invalidates. */
  validate(body: PolicyValidationRequest): Observable<ResponseData<PolicyValidationDto>> {
    return this.api.post(`${PI_BASE}/policies/validate`, body, SILENT);
  }

  /** Nothing saved: the visual edits as text-preserving splices (refused edits answer `-11` with the result in `data`). */
  visual(body: PolicyVisualApplyRequest): Observable<ResponseData<PolicyVisualApplyResult>> {
    return this.api.post(`${PI_BASE}/policies/visual`, body, SILENT);
  }

  create(body: CreatePolicyRequest): Observable<ResponseData<PolicySaveResult>> {
    return this.api.post(`${PI_BASE}/policies`, body, SILENT);
  }

  /** A new revision and/or a status change; `-409` when `expectedVersion` is not the current one. */
  update(id: number, body: UpdatePolicyRequest): Observable<ResponseData<PolicySaveResult>> {
    return this.api.put(`${PI_BASE}/policies/${id}`, body, SILENT);
  }

  // ── dependencies & capacity ──

  groups(accountId: number, q: AuthorWindowQuery = {}): Observable<ResponseData<AccountGroupsDto>> {
    return this.api.get(
      `${PI_BASE}/accounts/${accountId}/groups` +
        piQuery({ fresh: q.fresh ? true : null, fromUtc: q.fromUtc, toUtc: q.toUtc }),
      SILENT,
    );
  }

  capacity(
    accountId: number,
    q: AuthorWindowQuery = {},
  ): Observable<ResponseData<AccountCapacityDto>> {
    return this.api.get(
      `${PI_BASE}/accounts/${accountId}/capacity` +
        piQuery({ fresh: q.fresh ? true : null, fromUtc: q.fromUtc, toUtc: q.toUtc }),
      SILENT,
    );
  }

  // ── stress laboratory ──

  queueStress(body: QueueStressRunRequest): Observable<ResponseData<number>> {
    return this.api.post(`${PI_BASE}/stress-runs`, body, SILENT);
  }

  stressRuns(
    q: StressRunListQuery = {},
  ): Observable<ResponseData<PagedData<PortfolioStressRunDto>>> {
    return this.api.get(
      `${PI_BASE}/stress-runs/list` +
        piQuery({
          comparisonId: q.comparisonId,
          accountId: q.accountId,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  stressRun(id: number): Observable<ResponseData<PortfolioStressRunDto>> {
    return this.api.get(`${PI_BASE}/stress-runs/${id}`, SILENT);
  }

  // ── reproduction ──

  /** Read-only re-run of a saved comparison (no freshness look, no exposure); compares the result digests. */
  reproduce(comparisonId: number): Observable<ResponseData<ComparisonReproductionResult>> {
    return this.api.post(`${PI_BASE}/comparisons/${comparisonId}/reproduce`, {}, SILENT);
  }
}

/** A fresh idempotency key (same key = the same queued run, never a second one). */
export function idempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}:${rand}`;
}
