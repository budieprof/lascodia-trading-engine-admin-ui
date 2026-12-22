import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { piQuery } from '@features/portfolio-intelligence/services/pi-api.service';

import type {
  AdmissionQuery,
  ProposeRehabilitationRequest,
  RehabilitationQuery,
  RetirementQuery,
  StrategyAdmission,
  StrategyDossier,
  StrategyIntelligenceStatus,
  StrategyRehabilitation,
  StrategyRetirement,
} from '../types/dossier.types';

/** Base of the SX-4 routes (`api/v1/lascodia-trading-engine/strategy-intelligence`). */
export const DOSSIER_BASE = '/strategy-intelligence';
const SILENT = { silent: true } as const;

/**
 * SMX SX-4 Strategy Intelligence (engine `StrategyDossierController`, feat/ri 548e89e6d). Every read is `smx.read` and
 * answers "as of" a date (`KnownAtUtc ≤ asOf`: only what was known then); another organisation's id answers `-14`. The one
 * write — proposing a rehabilitation — is `smx.manage`: an eligible proposal creates a NEW Draft + Paused candidate strategy
 * (the retired one is never changed); a refusal is `status:false`, `-11`, with the stored refused row (every eligibility
 * check) as data. There is no reactivation route.
 */
@Injectable({ providedIn: 'root' })
export class DossierApiService {
  private readonly api = inject(ApiService);

  status(): Observable<ResponseData<StrategyIntelligenceStatus>> {
    return this.api.get(`${DOSSIER_BASE}/lifecycle/status`, SILENT);
  }

  dossier(
    strategyId: number,
    asOf: string | null = null,
  ): Observable<ResponseData<StrategyDossier>> {
    return this.api.get(`${DOSSIER_BASE}/dossier/${strategyId}` + piQuery({ asOf }), SILENT);
  }

  admissions(q: AdmissionQuery = {}): Observable<ResponseData<PagedData<StrategyAdmission>>> {
    return this.api.get(
      `${DOSSIER_BASE}/strategy-admissions/list` +
        piQuery({
          strategyId: q.strategyId,
          source: q.source,
          stage: q.stage,
          backfilled: q.backfilled,
          asOf: q.asOf,
          currentPage: q.currentPage ?? 1,
          itemCountPerPage: q.itemCountPerPage ?? 50,
        }),
      SILENT,
    );
  }

  admission(id: number): Observable<ResponseData<StrategyAdmission>> {
    return this.api.get(`${DOSSIER_BASE}/strategy-admissions/${id}`, SILENT);
  }

  retirements(q: RetirementQuery = {}): Observable<ResponseData<PagedData<StrategyRetirement>>> {
    return this.api.get(
      `${DOSSIER_BASE}/retirements/list` +
        piQuery({
          strategyId: q.strategyId,
          situation: q.situation,
          state: q.state,
          trigger: q.trigger,
          asOf: q.asOf,
          currentPage: q.currentPage ?? 1,
          itemCountPerPage: q.itemCountPerPage ?? 50,
        }),
      SILENT,
    );
  }

  retirement(id: number, asOf: string | null = null): Observable<ResponseData<StrategyRetirement>> {
    return this.api.get(`${DOSSIER_BASE}/retirements/${id}` + piQuery({ asOf }), SILENT);
  }

  rehabilitations(
    q: RehabilitationQuery = {},
  ): Observable<ResponseData<PagedData<StrategyRehabilitation>>> {
    return this.api.get(
      `${DOSSIER_BASE}/rehabilitations/list` +
        piQuery({
          retiredStrategyId: q.retiredStrategyId,
          retirementId: q.retirementId,
          candidateStrategyId: q.candidateStrategyId,
          state: q.state,
          asOf: q.asOf,
          currentPage: q.currentPage ?? 1,
          itemCountPerPage: q.itemCountPerPage ?? 50,
        }),
      SILENT,
    );
  }

  rehabilitation(id: number): Observable<ResponseData<StrategyRehabilitation>> {
    return this.api.get(`${DOSSIER_BASE}/rehabilitations/${id}`, SILENT);
  }

  /** smx.manage. Creates a NEW Draft + Paused candidate when eligible; never reactivates the retired strategy. */
  propose(body: ProposeRehabilitationRequest): Observable<ResponseData<StrategyRehabilitation>> {
    return this.api.post(`${DOSSIER_BASE}/rehabilitations`, body, SILENT);
  }
}
