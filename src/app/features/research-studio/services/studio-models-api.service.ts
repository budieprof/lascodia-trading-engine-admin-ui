import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';

import type {
  ChampionComparison,
  ReproduceRequest,
  ResearchReproductionReport,
  ResearchSearchSession,
  SignificanceReport,
  StudioCapabilitiesW5,
} from '../types/models.types';
import { STUDIO_BASE } from './studio-http.service';

const BASE = STUDIO_BASE;

/**
 * W5 engine calls: the adapter catalogue with the worker pool, a run's search history, reproductions, significance
 * against the census NOW, and the champion comparison of one trial.
 */
@Injectable({ providedIn: 'root' })
export class StudioModelsApiService {
  private readonly api = inject(ApiService);

  capabilities(): Observable<ResponseData<StudioCapabilitiesW5>> {
    return this.api.get(`${BASE}/capabilities`, { silent: true });
  }

  /** Adaptive (halving / tpe) and grid/random search sessions of a run, with every proposal. */
  searches(runId: number): Observable<ResponseData<ResearchSearchSession[]>> {
    return this.api.get(`${BASE}/runs/${runId}/searches`, { silent: true });
  }

  /** Queues a Reproduction run of a completed Development run (`data` = the reproduction run id; idempotent per key). */
  reproduce(runId: number, body: ReproduceRequest): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/runs/${runId}/reproduce`, body, { silent: true });
  }

  reproductions(runId: number): Observable<ResponseData<ResearchReproductionReport[]>> {
    return this.api.get(`${BASE}/runs/${runId}/reproductions`, { silent: true });
  }

  /** Deflated Sharpe and Holm-adjusted comparisons, recomputed against the organisation's census now. */
  significance(runId: number): Observable<ResponseData<SignificanceReport>> {
    return this.api.get(`${BASE}/runs/${runId}/significance`, { silent: true });
  }

  /** The trial against the platform champion's logged predictions on the same bars (or why it cannot be compared). */
  champion(trialId: number, symbol?: string | null): Observable<ResponseData<ChampionComparison>> {
    const q = symbol ? `?symbol=${encodeURIComponent(symbol)}` : '';
    return this.api.get(`${BASE}/trials/${trialId}/champion${q}`, { silent: true });
  }
}
