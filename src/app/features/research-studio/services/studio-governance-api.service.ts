import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';

import type {
  CreateScheduleRequest,
  CustomTrainerContract,
  CustomTrial,
  DownloadedFile,
  ExportPart,
  ImportModelRequest,
  ModelImportResult,
  NotebookManifest,
  NotebookQuota,
  ProposalAcceptance,
  ProposeRequest,
  ResearchDataPolicy,
  ResearchModelImport,
  ResearchProposal,
  QuarantineSummary,
  ResearchQuarantine,
  ResearchRunExport,
  ResearchSchedule,
  ResearchStudyShare,
  ReviewQuarantineRequest,
  SetDataPolicyRequest,
  SetDatasetRightRequest,
  ShareCandidates,
  StudyOwnerCandidate,
  ShareRequest,
  SharedWithMe,
  StudyVisibility,
  SubmitCustomTrialRequest,
  TrainingData,
} from '../types/governance.types';
import { STUDIO_BASE, StudioHttpService } from './studio-http.service';

const BASE = STUDIO_BASE;

/**
 * W8/W9 engine calls (`ResearchStudioGovernanceController`): sharing and visibility, data-use policy and dataset
 * rights, quarantine review, exports with per-part rights, HTML/PDF reports, proposals (approval cards) and schedules,
 * notebook quotas and manifests, model imports and custom trainers. Every handler re-checks the caller against the
 * study: a copied URL grants nothing.
 */
@Injectable({ providedIn: 'root' })
export class StudioGovernanceApiService {
  private readonly api = inject(ApiService);
  private readonly http = inject(StudioHttpService);

  // ── Sharing and visibility ──

  shares(studyId: number): Observable<ResponseData<ResearchStudyShare[]>> {
    return this.api.get(`${BASE}/studies/${studyId}/shares`, { silent: true });
  }

  share(studyId: number, body: ShareRequest): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/studies/${studyId}/shares`, body, { silent: true });
  }

  revokeShare(shareId: number, reason?: string | null): Observable<ResponseData<boolean>> {
    return this.api.post(
      `${BASE}/shares/${shareId}/revoke`,
      { reason: reason ?? null },
      { silent: true },
    );
  }

  setVisibility(studyId: number, visibility: StudyVisibility): Observable<ResponseData<boolean>> {
    return this.api.put(`${BASE}/studies/${studyId}/visibility`, { visibility }, { silent: true });
  }

  /** Research manager: names a study's owner (a pre-W8 study, or whose owner left). */
  claimOwner(
    studyId: number,
    ownerAdminUserId: number,
    reason: string,
  ): Observable<ResponseData<boolean>> {
    return this.api.post(
      `${BASE}/studies/${studyId}/owner`,
      { ownerAdminUserId, reason },
      { silent: true },
    );
  }

  /**
   * Review fix: who may be named the study's owner (`GET studies/{id}/owner-candidates`, studio.manage — the same key as
   * `POST studies/{id}/owner`): active members holding studio.edit in the study's organisation, the current owner marked.
   */
  ownerCandidates(
    studyId: number,
    q: { search?: string | null; take?: number | null } = {},
  ): Observable<ResponseData<StudyOwnerCandidate[]>> {
    const p: string[] = [];
    if (q.search?.trim()) p.push(`search=${encodeURIComponent(q.search.trim())}`);
    if (q.take != null) p.push(`take=${q.take}`);
    return this.api.get(
      `${BASE}/studies/${studyId}/owner-candidates${p.length ? `?${p.join('&')}` : ''}`,
      { silent: true },
    );
  }

  /** People and teams the owner may share with, plus grantable / withheld rights (owner only, `studio.share`). */
  shareCandidates(
    studyId: number,
    q: { search?: string | null; kind?: 'user' | 'team' | null; take?: number | null } = {},
  ): Observable<ResponseData<ShareCandidates>> {
    const p: string[] = [];
    if (q.search?.trim()) p.push(`search=${encodeURIComponent(q.search.trim())}`);
    if (q.kind) p.push(`kind=${q.kind}`);
    if (q.take != null) p.push(`take=${q.take}`);
    return this.api.get(
      `${BASE}/studies/${studyId}/share-candidates${p.length ? `?${p.join('&')}` : ''}`,
      {
        silent: true,
      },
    );
  }

  sharedWithMe(): Observable<ResponseData<SharedWithMe[]>> {
    return this.api.get(`${BASE}/shared-with-me`, { silent: true });
  }

  // ── Data-use policy, dataset rights, quarantine ──

  dataPolicy(): Observable<ResponseData<ResearchDataPolicy>> {
    return this.api.get(`${BASE}/data-policy`, { silent: true });
  }

  setDataPolicy(body: SetDataPolicyRequest): Observable<ResponseData<number>> {
    return this.api.put(`${BASE}/data-policy`, body, { silent: true });
  }

  setDatasetRight(body: SetDatasetRightRequest): Observable<ResponseData<number>> {
    return this.api.put(`${BASE}/dataset-rights`, body, { silent: true });
  }

  removeDatasetRight(id: number, expectedVersion: number): Observable<ResponseData<boolean>> {
    return this.api.post(
      `${BASE}/dataset-rights/${id}/remove`,
      { expectedVersion },
      { silent: true },
    );
  }

  quarantines(
    opts: { studyId?: number | null; openOnly?: boolean } = {},
  ): Observable<ResponseData<ResearchQuarantine[]>> {
    const q: string[] = [];
    if (opts.studyId != null) q.push(`studyId=${opts.studyId}`);
    q.push(`openOnly=${opts.openOnly ?? true}`);
    return this.api.get(`${BASE}/quarantines?${q.join('&')}`, { silent: true });
  }

  /** Quarantine counts over EVERY quarantine the caller can see — the governance KPIs (not a page). */
  quarantineSummary(): Observable<ResponseData<QuarantineSummary>> {
    return this.api.get(`${BASE}/quarantines/summary`, { silent: true });
  }

  /** Research manager: quarantines a study and everything derived from it (`data` = rows opened). */
  quarantineStudy(studyId: number, reason: string): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/studies/${studyId}/quarantine`, { reason }, { silent: true });
  }

  reviewQuarantine(id: number, body: ReviewQuarantineRequest): Observable<ResponseData<boolean>> {
    return this.api.post(`${BASE}/quarantines/${id}/review`, body, { silent: true });
  }

  // ── Export and report ──

  /** The run bundle (`…/v2`): always the summary, manifest and fold table; each requested part decided separately. */
  exportRun(
    runId: number,
    parts: readonly ExportPart[],
  ): Observable<ResponseData<ResearchRunExport>> {
    const q = parts.length ? `?parts=${parts.join(',')}` : '';
    return this.api.get(`${BASE}/runs/${runId}/export${q}`, { silent: true });
  }

  /** The server-rendered report (HTML is inert: sandbox CSP; PDF is plain PDF 1.4). Headers carry the SHA-256s. */
  report(
    runId: number,
    format: 'html' | 'pdf',
    parts: readonly ExportPart[] = [],
  ): Observable<DownloadedFile> {
    const q = `?format=${format}${parts.length ? `&parts=${parts.join(',')}` : ''}`;
    return this.http.download(`/runs/${runId}/report${q}`, `research-run-${runId}.${format}`);
  }

  // ── Automated experiments ──

  proposals(studyId: number): Observable<ResponseData<ResearchProposal[]>> {
    return this.api.get(`${BASE}/studies/${studyId}/proposals`, { silent: true });
  }

  propose(studyId: number, body: ProposeRequest): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/studies/${studyId}/proposals`, body, { silent: true });
  }

  /** A person accepts (`studio.edit`; with `studio.run` it queues the run): the frozen revision and the run outcome. */
  acceptProposal(
    id: number,
    body: { expectedVersion: number; note?: string | null; queueRun?: boolean | null },
  ): Observable<ResponseData<ProposalAcceptance>> {
    return this.api.post(`${BASE}/proposals/${id}/accept`, body, { silent: true });
  }

  rejectProposal(
    id: number,
    body: { expectedVersion: number; note: string },
  ): Observable<ResponseData<boolean>> {
    return this.api.post(`${BASE}/proposals/${id}/reject`, body, { silent: true });
  }

  schedules(studyId: number): Observable<ResponseData<ResearchSchedule[]>> {
    return this.api.get(`${BASE}/studies/${studyId}/schedules`, { silent: true });
  }

  createSchedule(studyId: number, body: CreateScheduleRequest): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/studies/${studyId}/schedules`, body, { silent: true });
  }

  setScheduleState(
    id: number,
    action: 'pause' | 'resume' | 'cancel',
    expectedVersion: number,
  ): Observable<ResponseData<boolean>> {
    return this.api.post(
      `${BASE}/schedules/${id}/state`,
      { action, expectedVersion },
      { silent: true },
    );
  }

  // ── Notebooks complete (W9) ──

  notebookQuota(): Observable<ResponseData<NotebookQuota>> {
    return this.api.get(`${BASE}/notebooks/quota`, { silent: true });
  }

  notebookManifests(sessionId: number): Observable<ResponseData<NotebookManifest[]>> {
    return this.api.get(`${BASE}/notebooks/${sessionId}/manifests`, { silent: true });
  }

  /** The manifest's script export (executed cells in order) as a .py file. */
  notebookScript(sessionId: number, sequence: number): Observable<DownloadedFile> {
    return this.http.download(
      `/notebooks/${sessionId}/manifests/${sequence}/script`,
      `notebook-${sessionId}-manifest-${sequence}.py`,
    );
  }

  customTrainerContract(): Observable<ResponseData<CustomTrainerContract>> {
    return this.api.get(`${BASE}/custom-trainers/contract`, { silent: true });
  }

  importModel(
    studyId: number,
    body: ImportModelRequest,
  ): Observable<ResponseData<ModelImportResult>> {
    return this.api.post(`${BASE}/studies/${studyId}/model-imports`, body, { silent: true });
  }

  modelImports(studyId: number): Observable<ResponseData<ResearchModelImport[]>> {
    return this.api.get(`${BASE}/studies/${studyId}/model-imports`, { silent: true });
  }

  requestTrainingData(
    runId: number,
    featureSet: string,
    notebookSessionId?: number | null,
  ): Observable<ResponseData<number>> {
    return this.api.post(
      `${BASE}/runs/${runId}/training-data`,
      { featureSet, notebookSessionId: notebookSessionId ?? null },
      { silent: true },
    );
  }

  trainingData(
    runId: number,
    featureSet: string,
    fold?: number | null,
  ): Observable<ResponseData<TrainingData>> {
    const q = `?featureSet=${encodeURIComponent(featureSet)}${fold != null ? `&fold=${fold}` : ''}`;
    return this.api.get(`${BASE}/runs/${runId}/training-data${q}`, { silent: true });
  }

  submitCustomTrial(
    runId: number,
    body: SubmitCustomTrialRequest,
  ): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/runs/${runId}/custom-trials`, body, { silent: true });
  }

  customTrials(runId: number): Observable<ResponseData<CustomTrial[]>> {
    return this.api.get(`${BASE}/runs/${runId}/custom-trials`, { silent: true });
  }
}
