import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, PagerRequest, ResponseData } from '@core/api/api.types';

import type {
  ReplayResult,
  ResearchHoldout,
  ResearchStudyDetail,
  ResearchStudyRevision,
  ResearchStudyRun,
  ResearchStudySummary,
  ResearchStudyTrial,
  StudioCapabilities,
  StudyDraftRequest,
  StudyPreview,
  StudyValidation,
  TrialPredictions,
} from './research-studio.types';

const BASE = '/research-studio';

/**
 * Research Studio engine calls. Every call is `silent`: the studio shows its own inline errors
 * (a stale draft, an invalid study) instead of a stacked toast. Nothing here can activate a model,
 * change live scoring or touch an account — runs are private research.
 */
@Injectable({ providedIn: 'root' })
export class ResearchStudioApiService {
  private readonly api = inject(ApiService);

  capabilities(): Observable<ResponseData<StudioCapabilities>> {
    return this.api.get(`${BASE}/capabilities`, { silent: true });
  }

  list(params: PagerRequest): Observable<ResponseData<PagedData<ResearchStudySummary>>> {
    return this.api.post(`${BASE}/studies/list`, params, { silent: true });
  }

  create(body: {
    name: string;
    description?: string | null;
    studyJson?: string | null;
    featureSource?: string | null;
  }): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/studies`, body, { silent: true });
  }

  get(id: number): Observable<ResponseData<ResearchStudyDetail>> {
    return this.api.get(`${BASE}/studies/${id}`, { silent: true });
  }

  /** `data` = the new draft version; a stale `draftVersion` is refused (`-11`), nothing overwritten. */
  saveDraft(id: number, body: StudyDraftRequest): Observable<ResponseData<number>> {
    return this.api.put(`${BASE}/studies/${id}/draft`, body, { silent: true });
  }

  /** `data` = the revision id (an unchanged draft returns the existing revision). */
  freeze(id: number, draftVersion: number, note?: string | null): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/studies/${id}/revisions`, { draftVersion, note }, { silent: true });
  }

  fork(id: number, revisionId?: number | null, name?: string | null): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/studies/${id}/fork`, { revisionId, name }, { silent: true });
  }

  setArchived(id: number, archived: boolean): Observable<ResponseData<boolean>> {
    return this.api.put(`${BASE}/studies/${id}/archived`, { archived }, { silent: true });
  }

  validate(
    id: number,
    studyJson: string,
    featureSource: string,
    compareToRevisionId?: number | null,
  ): Observable<ResponseData<StudyValidation>> {
    return this.api.post(
      `${BASE}/studies/${id}/validate`,
      { studyJson, featureSource, compareToRevisionId },
      { silent: true },
    );
  }

  preview(
    id: number,
    studyJson: string,
    featureSource: string,
    maxBars?: number,
  ): Observable<ResponseData<StudyPreview>> {
    return this.api.post(
      `${BASE}/studies/${id}/preview`,
      { studyJson, featureSource, maxBars },
      { silent: true },
    );
  }

  revision(revisionId: number): Observable<ResponseData<ResearchStudyRevision>> {
    return this.api.get(`${BASE}/revisions/${revisionId}`, { silent: true });
  }

  submitRun(id: number, revisionId: number, idempotencyKey: string): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/studies/${id}/runs`, { revisionId, idempotencyKey }, { silent: true });
  }

  runs(id: number): Observable<ResponseData<ResearchStudyRun[]>> {
    return this.api.get(`${BASE}/studies/${id}/runs`, { silent: true });
  }

  trials(id: number): Observable<ResponseData<ResearchStudyTrial[]>> {
    return this.api.get(`${BASE}/studies/${id}/trials`, { silent: true });
  }

  run(runId: number): Observable<ResponseData<ResearchStudyRun>> {
    return this.api.get(`${BASE}/runs/${runId}`, { silent: true });
  }

  cancelRun(runId: number): Observable<ResponseData<boolean>> {
    return this.api.post(`${BASE}/runs/${runId}/cancel`, {}, { silent: true });
  }

  predictions(trialId: number, fold?: number | null): Observable<ResponseData<TrialPredictions>> {
    const q = fold == null ? '' : `?fold=${fold}`;
    return this.api.get(`${BASE}/trials/${trialId}/predictions${q}`, { silent: true });
  }

  /** Every holdout the study family reserved or spent. */
  holdouts(id: number): Observable<ResponseData<ResearchHoldout[]>> {
    return this.api.get(`${BASE}/studies/${id}/holdouts`, { silent: true });
  }

  /** Spends the revision's holdout for the study family and queues its one final evaluation (`data` = run id). */
  reserveHoldout(
    id: number,
    body: { revisionId: number; featureSet: string; learnerId: string; confirmSpend: true },
  ): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/studies/${id}/holdouts`, body, { silent: true });
  }

  /** A completed run as one reproducible JSON bundle. */
  exportRun(runId: number): Observable<ResponseData<unknown>> {
    return this.api.get(`${BASE}/runs/${runId}/export`, { silent: true });
  }

  /** Replays a threshold over stored predictions — zero fits. */
  replay(trialId: number, threshold: number): Observable<ResponseData<ReplayResult>> {
    return this.api.post(`${BASE}/trials/${trialId}/replay`, { threshold }, { silent: true });
  }
}
