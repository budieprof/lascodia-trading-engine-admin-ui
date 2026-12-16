import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  ResearchAccountability,
  ResearchConfirmation,
  ResearchDeploymentStatus,
  ResearchHandoff,
} from '../types/ri-deploy.types';
import { RI_BASE, riQuery } from './ri-api.service';

/**
 * Autonomous confirmation and deployment (engine wave C, `ResearchIntelligenceDeploymentController`, feat/ri 404f9067b):
 * holdout-protocol confirmations, candidate handoffs into the autonomous strategy pipeline, FR-23 accountability, the
 * research-origin risk caps in effect, and the OPTIONAL human overrides (`intel.mandate`, people only): halt / retire one
 * research strategy, halt / resume all research deployment. Reads `intel.read`. Overrides take a reason of 10–1000.
 */
@Injectable({ providedIn: 'root' })
export class RiDeployApiService {
  private readonly api = inject(ApiService);

  confirmations(
    q: {
      status?: string | null;
      registrationId?: number | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<PagedData<ResearchConfirmation>>> {
    return this.api.get(
      `${RI_BASE}/confirmations/list${riQuery({ status: q.status, registrationId: q.registrationId, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  confirmation(id: number): Observable<ResponseData<ResearchConfirmation>> {
    return this.api.get(`${RI_BASE}/confirmations/${id}`, { silent: true });
  }

  handoffs(
    q: { status?: string | null; currentPage?: number; itemCountPerPage?: number } = {},
  ): Observable<ResponseData<PagedData<ResearchHandoff>>> {
    return this.api.get(
      `${RI_BASE}/handoffs/list${riQuery({ status: q.status, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  /** A strategy's research provenance: the handoff that created it (`-14` for a strategy research did not create). */
  handoffOfStrategy(strategyId: number): Observable<ResponseData<ResearchHandoff>> {
    return this.api.get(`${RI_BASE}/handoffs${riQuery({ strategyId })}`, { silent: true });
  }

  handoff(id: number): Observable<ResponseData<ResearchHandoff>> {
    return this.api.get(`${RI_BASE}/handoffs/${id}`, { silent: true });
  }

  accountability(
    q: {
      handoffId?: number | null;
      verdict?: string | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<PagedData<ResearchAccountability>>> {
    return this.api.get(
      `${RI_BASE}/accountability/list${riQuery({ handoffId: q.handoffId, verdict: q.verdict, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 50 })}`,
      { silent: true },
    );
  }

  status(tradingAccountId?: number | null): Observable<ResponseData<ResearchDeploymentStatus>> {
    return this.api.get(`${RI_BASE}/deployment/status${riQuery({ tradingAccountId })}`, {
      silent: true,
    });
  }

  /** Halt one research strategy: refused by risk at once, paused and retired once flat. */
  haltHandoff(id: number, reason: string): Observable<ResponseData<ResearchHandoff>> {
    return this.api.post(`${RI_BASE}/handoffs/${id}/halt`, { reason }, { silent: true });
  }

  /** Retire one research strategy (same halt path; Draft + Stopped once flat). */
  retireHandoff(id: number, reason: string): Observable<ResponseData<ResearchHandoff>> {
    return this.api.post(`${RI_BASE}/handoffs/${id}/retire`, { reason }, { silent: true });
  }

  haltDeployment(reason: string): Observable<ResponseData<ResearchDeploymentStatus>> {
    return this.api.post(`${RI_BASE}/deployment/halt`, { reason }, { silent: true });
  }

  resumeDeployment(reason: string): Observable<ResponseData<ResearchDeploymentStatus>> {
    return this.api.post(`${RI_BASE}/deployment/resume`, { reason }, { silent: true });
  }
}
