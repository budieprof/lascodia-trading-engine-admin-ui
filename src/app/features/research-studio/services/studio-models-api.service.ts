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
import type {
  TrialDecision,
  TrialDecisionQuery,
  TrialExamples,
  TrialExamplesQuery,
} from '../types/examples.types';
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

  /**
   * Review fix (2026-12-16): one decision of a run (development or final evaluation) as the run saw it — bars around it,
   * the model's own feature values, the engine trace, fold roles and the stored prediction. Same access, rights and holdout
   * seal as the training examples; a command (each read is a `data.decisionInspected` history event).
   */
  trialDecision(
    trialId: number,
    decisionIndex: number,
    q: TrialDecisionQuery = {},
  ): Observable<ResponseData<TrialDecision>> {
    const p: string[] = [];
    if (q.barsBefore != null) p.push(`barsBefore=${q.barsBefore}`);
    if (q.barsAfter != null) p.push(`barsAfter=${q.barsAfter}`);
    return this.api.get(
      `${BASE}/trials/${trialId}/decisions/${decisionIndex}${p.length ? '?' + p.join('&') : ''}`,
      { silent: true },
    );
  }

  /**
   * W11d: one page of a trial's training examples, REBUILT by the engine from the run's frozen revision and served only
   * when proven (`verification`). A command: every page is a `data.trainingExamplesRead` history event; a cold rebuild
   * can take a while. Page size is capped by the engine (200).
   */
  trialExamples(trialId: number, q: TrialExamplesQuery): Observable<ResponseData<TrialExamples>> {
    const p: string[] = [];
    if (q.fold != null) p.push(`fold=${q.fold}`);
    p.push(`partition=${q.partition}`);
    p.push(`excluded=${q.excluded}`);
    p.push(`currentPage=${q.currentPage}`);
    p.push(`itemCountPerPage=${q.itemCountPerPage}`);
    return this.api.get(`${BASE}/trials/${trialId}/examples?${p.join('&')}`, { silent: true });
  }
}
