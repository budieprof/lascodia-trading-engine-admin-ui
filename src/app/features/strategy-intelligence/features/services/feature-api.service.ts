import { Injectable, inject } from '@angular/core';
import type { FeatureEvaluableRevision, FeatureRevisionQuery } from '../types/feature.types';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { piQuery } from '@features/portfolio-intelligence/services/pi-api.service';

import type {
  FeatureCatalogEntry,
  FeatureCatalogEntrySummary,
  FeatureCatalogueStatus,
  FeatureDeclaration,
  FeatureEntryQuery,
  FeatureEquivalence,
  FeatureEquivalenceQuery,
  FeatureEvaluation,
  FeatureEvaluationQuery,
  FeatureEvaluationTotals,
  RequestFeatureEvaluation,
} from '../types/feature.types';

/** A page of evaluations with the engine's totals over the whole filtered set (UX gaps 2026-12-23). */
export type FeatureEvaluationPage = PagedData<FeatureEvaluation> & { totals?: FeatureEvaluationTotals | null };

/** Base of the SX-3 routes (`api/v1/lascodia-trading-engine/strategy-intelligence/features`). */
export const FEATURE_BASE = '/strategy-intelligence/features';
const SILENT = { silent: true } as const;

/**
 * SMX SX-3 feature catalogue (engine `FeatureCatalogueController`, feat/sx3 48805af81). Reads `smx.read`; declare and queue
 * an evaluation `smx.manage`; rebuild `smx.admin`. Every read is inside the caller's Studio access: a private study's
 * features, equivalences and evaluations are NOT FOUND (`-14`) to anyone who cannot open it, and are not in any count.
 */
@Injectable({ providedIn: 'root' })
export class FeatureApiService {
  private readonly api = inject(ApiService);

  status(): Observable<ResponseData<FeatureCatalogueStatus>> {
    return this.api.get(`${FEATURE_BASE}/status`, SILENT);
  }

  entries(
    q: FeatureEntryQuery = {},
  ): Observable<ResponseData<PagedData<FeatureCatalogEntrySummary>>> {
    return this.api.get(
      `${FEATURE_BASE}/entries/list` +
        piQuery({
          kind: q.kind,
          timing: q.timing,
          symbol: q.symbol,
          timeframe: q.timeframe,
          search: q.search,
          currentOnly: q.currentOnly === false ? false : null,
          asOf: q.asOf,
          currentPage: q.currentPage ?? 1,
          itemCountPerPage: q.itemCountPerPage ?? 50,
        }),
      SILENT,
    );
  }

  entry(id: number): Observable<ResponseData<FeatureCatalogEntry>> {
    return this.api.get(`${FEATURE_BASE}/entries/${id}`, SILENT);
  }

  equivalences(
    q: FeatureEquivalenceQuery = {},
  ): Observable<ResponseData<PagedData<FeatureEquivalence>>> {
    return this.api.get(
      `${FEATURE_BASE}/equivalences/list` +
        piQuery({
          featureKey: q.featureKey,
          method: q.method,
          renamedOnly: q.renamedOnly ? true : null,
          asOf: q.asOf,
          currentPage: q.currentPage ?? 1,
          itemCountPerPage: q.itemCountPerPage ?? 50,
        }),
      SILENT,
    );
  }

  evaluations(
    q: FeatureEvaluationQuery = {},
  ): Observable<ResponseData<FeatureEvaluationPage>> {
    return this.api.get(
      `${FEATURE_BASE}/evaluations/list` +
        piQuery({
          featureKey: q.featureKey,
          status: q.status,
          currentPage: q.currentPage ?? 1,
          itemCountPerPage: q.itemCountPerPage ?? 50,
        }),
      SILENT,
    );
  }

  evaluation(id: number): Observable<ResponseData<FeatureEvaluation>> {
    return this.api.get(`${FEATURE_BASE}/evaluations/${id}`, SILENT);
  }

  /** smx.manage. The answer's message states the timing class the CODE decided. */
  declare(declaration: FeatureDeclaration): Observable<ResponseData<number>> {
    return this.api.post(`${FEATURE_BASE}/declare`, { declaration }, SILENT);
  }

  /** smx.read: the frozen Studio revisions an evaluation may run on (newest first, ≤ 200 a page). */
  revisions(
    q: FeatureRevisionQuery = {},
  ): Observable<ResponseData<PagedData<FeatureEvaluableRevision>>> {
    return this.api.get(
      `${FEATURE_BASE}/revisions` +
        piQuery({
          studyId: q.studyId,
          search: q.search,
          currentPage: q.currentPage ?? 1,
          itemCountPerPage: Math.min(q.itemCountPerPage ?? 200, 200),
        }),
      SILENT,
    );
  }

  /**
   * smx.manage. Accepted: `00`, data = the evaluation id. A DIAGNOSTIC candidate is a REFUSAL envelope: `status:false`,
   * `-11`, data = the (stored, Refused) evaluation id, message `features.diagnosticCandidate: …`. Other `-11` / `-14`: data 0.
   */
  requestEvaluation(body: RequestFeatureEvaluation): Observable<ResponseData<number>> {
    return this.api.post(`${FEATURE_BASE}/evaluations`, body, SILENT);
  }

  /** smx.admin: the worker rebuilds the catalogue on its next pass. */
  rebuild(): Observable<ResponseData<boolean>> {
    return this.api.post(`${FEATURE_BASE}/rebuild`, {}, SILENT);
  }
}
