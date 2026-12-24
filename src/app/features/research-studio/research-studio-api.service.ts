import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, PagerRequest, ResponseData } from '@core/api/api.types';

import type {
  ImportLedgerRequest,
  NotebookSession,
  RequestNotebookBody,
  RequestedNotebook,
  ReleaseTarget,
  ReplayResult,
  ResearchModelScore,
  ResearchRelease,
  ResearchTrialCensus,
  ResearchHoldout,
  ResearchStudyDetail,
  ResearchStudyRevision,
  ResearchStudyRun,
  ResearchStudySummary,
  ResearchStudyTrial,
  StudioCapabilities,
  StudyDraftRequest,
  StudyPreview,
  StudyPreviewRequest,
  StudyValidation,
  ResearchPreflight,
  ResearchStudyEventPage,
  TrialComparison,
  TrialPredictions,
} from './research-studio.types';

import type { StudyChangeImpact } from './types/impact.types';
import type { RunComparison } from './types/run-compare.types';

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
    return this.api.post(
      `${BASE}/studies/${id}/revisions`,
      { draftVersion, note },
      { silent: true },
    );
  }

  fork(
    id: number,
    revisionId?: number | null,
    name?: string | null,
  ): Observable<ResponseData<number>> {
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

  /**
   * Runs features and the target over a bounded development window (no fitting). Send `draftVersion` + `sequence`: the
   * engine echoes both, so the caller can drop a late answer. Unsubscribing aborts the HTTP request (obsolete previews).
   */
  preview(id: number, body: StudyPreviewRequest): Observable<ResponseData<StudyPreview>> {
    const payload: Record<string, unknown> = {
      studyJson: body.studyJson,
      featureSource: body.featureSource,
    };
    if (body.maxBars != null) payload['maxBars'] = body.maxBars;
    if (body.fromUtc) payload['fromUtc'] = body.fromUtc;
    if (body.draftVersion != null) payload['draftVersion'] = body.draftVersion;
    if (body.sequence != null) payload['sequence'] = body.sequence;
    return this.api.post(`${BASE}/studies/${id}/preview`, payload, { silent: true });
  }

  /**
   * Roadmap S1 — what a change affects (studio.read, read-only): a revision (`fromRevisionId`, default the latest) against
   * another revision (`toRevisionId`) or the CURRENT DRAFT (no `toRevisionId`).
   */
  impact(
    id: number,
    fromRevisionId: number | null = null,
    toRevisionId: number | null = null,
  ): Observable<ResponseData<StudyChangeImpact>> {
    const q = new URLSearchParams();
    if (fromRevisionId != null) q.set('fromRevisionId', String(fromRevisionId));
    if (toRevisionId != null) q.set('toRevisionId', String(toRevisionId));
    const qs = q.toString();
    return this.api.get(`${BASE}/studies/${id}/impact${qs ? '?' + qs : ''}`, { silent: true });
  }

  revision(revisionId: number): Observable<ResponseData<ResearchStudyRevision>> {
    return this.api.get(`${BASE}/revisions/${revisionId}`, { silent: true });
  }

  /**
   * Queues a run of a frozen revision (idempotent per key). With the `planDigest` of a preflight the engine refuses the
   * run if the plan or the data it reads changed since, or the digest expired.
   */
  submitRun(
    id: number,
    revisionId: number,
    idempotencyKey: string,
    planDigest?: string | null,
  ): Observable<ResponseData<number>> {
    const body: Record<string, unknown> = { revisionId, idempotencyKey };
    if (planDigest) body['planDigest'] = planDigest;
    return this.api.post(`${BASE}/studies/${id}/runs`, body, { silent: true });
  }

  /** The resolved plan of a revision before it runs: folds, fits, data per symbol, estimate, refusals, plan digest. */
  preflight(id: number, revisionId: number): Observable<ResponseData<ResearchPreflight>> {
    return this.api.post(
      `${BASE}/studies/${id}/revisions/${revisionId}/preflight`,
      {},
      { silent: true },
    );
  }

  /** Paired comparison of any two trials on their common decisions (refused across different targets). */
  compare(
    controlTrialId: number,
    candidateTrialId: number,
  ): Observable<ResponseData<TrialComparison>> {
    return this.api.post(`${BASE}/compare`, { controlTrialId, candidateTrialId }, { silent: true });
  }

  /** The study's append-only history from `after` (exclusive), in order. */
  studyEvents(id: number, after = 0, take = 200): Observable<ResponseData<ResearchStudyEventPage>> {
    return this.api.get(`${BASE}/studies/${id}/events?after=${after}&take=${take}`, {
      silent: true,
    });
  }

  /** One run's events (queued, started, attempts, completed/failed/cancelled), resumable after a reconnect. */
  runEvents(
    runId: number,
    after = 0,
    take = 200,
  ): Observable<ResponseData<ResearchStudyEventPage>> {
    return this.api.get(`${BASE}/runs/${runId}/events?after=${after}&take=${take}`, {
      silent: true,
    });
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

  /**
   * Gaps round 2: two completed runs of the study compared on the rows both scored (seeded block bootstrap, Holm). A
   * refusal (`-11`) on different data carries `data.data` naming each differing input.
   */
  compareRuns(studyId: number, a: number, b: number): Observable<ResponseData<RunComparison>> {
    return this.api.get(`${BASE}/studies/${studyId}/runs/compare?a=${a}&b=${b}`, { silent: true });
  }

  cancelRun(runId: number): Observable<ResponseData<boolean>> {
    return this.api.post(`${BASE}/runs/${runId}/cancel`, {}, { silent: true });
  }

  /** Dated out-of-sample predictions of one trial (optionally one fold), paged (`skip`/`take`, engine default 5000). */
  predictions(
    trialId: number,
    fold?: number | null,
    page?: { skip?: number; take?: number },
  ): Observable<ResponseData<TrialPredictions>> {
    const q: string[] = [];
    if (fold != null) q.push(`fold=${fold}`);
    if (page?.skip) q.push(`skip=${page.skip}`);
    if (page?.take) q.push(`take=${page.take}`);
    return this.api.get(
      `${BASE}/trials/${trialId}/predictions${q.length ? `?${q.join('&')}` : ''}`,
      { silent: true },
    );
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

  // ── Releases (S7) ───────────────────────────────────────────────────────

  /**
   * Freezes a development trial into a release (`data` = release id; it starts Building). A pooled study's
   * release scores ONE symbol: pass it (omitted = the study's primary symbol).
   */
  createRelease(trialId: number, symbol?: string | null): Observable<ResponseData<number>> {
    const q = symbol ? `?symbol=${encodeURIComponent(symbol)}` : '';
    return this.api.post(`${BASE}/trials/${trialId}/releases${q}`, {}, { silent: true });
  }

  releases(studyId: number): Observable<ResponseData<ResearchRelease[]>> {
    return this.api.get(`${BASE}/studies/${studyId}/releases`, { silent: true });
  }

  release(id: number): Observable<ResponseData<ResearchRelease>> {
    return this.api.get(`${BASE}/releases/${id}`, { silent: true });
  }

  /** Recorded decision scores, newest first. */
  releaseScores(id: number, skip = 0, take = 500): Observable<ResponseData<ResearchModelScore[]>> {
    return this.api.get(`${BASE}/releases/${id}/scores?skip=${skip}&take=${take}`, {
      silent: true,
    });
  }

  /** One promotion step (`data` = the new version); a stale `expectedVersion` or an unmet gate is refused (`-11`). */
  transitionRelease(
    id: number,
    body: { target: ReleaseTarget; expectedVersion: number; reason?: string | null },
  ): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/releases/${id}/transition`, body, { silent: true });
  }

  /** Rolls a Released bundle back (`data` = the restored predecessor's id, or null). */
  rollbackRelease(id: number, body: { reason: string }): Observable<ResponseData<number | null>> {
    return this.api.post(`${BASE}/releases/${id}/rollback`, body, { silent: true });
  }

  // ── Trial census ────────────────────────────────────────────────────────

  /** Imports a TRIALS.csv-style ledger into the organisation's trial census (`data` = import id). */
  importLedger(body: ImportLedgerRequest): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/ledgers`, body, { silent: true });
  }

  census(): Observable<ResponseData<ResearchTrialCensus>> {
    return this.api.get(`${BASE}/census`, { silent: true });
  }

  // ── Managed notebooks (S9) ──────────────────────────────────────────────

  /** Requests an isolated notebook kernel; the answer's access token is shown once. */
  requestNotebook(body: RequestNotebookBody = {}): Observable<ResponseData<RequestedNotebook>> {
    return this.api.post(`${BASE}/notebooks`, body, { silent: true });
  }

  /** The signed-in person's notebook sessions (newest first). */
  myNotebooks(): Observable<ResponseData<NotebookSession[]>> {
    return this.api.get(`${BASE}/notebooks`, { silent: true });
  }

  stopNotebook(id: number): Observable<ResponseData<boolean>> {
    return this.api.post(`${BASE}/notebooks/${id}/stop`, {}, { silent: true });
  }
}
