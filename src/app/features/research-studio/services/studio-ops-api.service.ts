import { Injectable, inject } from '@angular/core';
import { type Observable, catchError, map, of, throwError } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import { admissionOf, admissionOfError } from '../model/admission';
import type {
  MarkUsabilityTaskRequest,
  QuarantineSnapshotRequest,
  RunAdmission,
  SetAdmissionsRequest,
  SetCapabilityRequest,
  SetNotebookAdmissionRequest,
  SnapshotQuarantine,
  StartUsabilitySessionRequest,
  StudioNotebookResponse,
  StudioOperations,
  StudioOperationsState,
  StudioSnapshotQuery,
  StudioSnapshotRow,
  UsabilitySessionReport,
  UsabilitySessionSummary,
} from '../types/ops.types';
import { STUDIO_BASE, StudioHttpService } from './studio-http.service';

const BASE = STUDIO_BASE;

/**
 * W10 engine calls: the platform operator switches (`platform.research.manage`, staff / House), the dataset-snapshot
 * quarantine, the retryable run admission and the T16 usability instrumentation. `ops/*` and `usability/*` are never
 * gated by the capability switches (a switch must always be undoable).
 */
@Injectable({ providedIn: 'root' })
export class StudioOpsApiService {
  private readonly api = inject(ApiService);
  private readonly http = inject(StudioHttpService);

  operations(): Observable<ResponseData<StudioOperations>> {
    return this.api.get(`${BASE}/ops`, { silent: true });
  }

  /** Kill switch: pause or reopen run admissions and/or batch work (running work drains). */
  setAdmissions(body: SetAdmissionsRequest): Observable<ResponseData<StudioOperationsState>> {
    return this.api.put(`${BASE}/ops/admissions`, body, { silent: true });
  }

  setCapability(body: SetCapabilityRequest): Observable<ResponseData<StudioOperationsState>> {
    return this.api.put(`${BASE}/ops/capabilities`, body, { silent: true });
  }

  /** Notebook isolation response: disable admission and optionally revoke every active kernel grant now. */
  setNotebooks(
    body: SetNotebookAdmissionRequest,
  ): Observable<ResponseData<StudioNotebookResponse>> {
    return this.api.put(`${BASE}/ops/notebooks`, body, { silent: true });
  }

  /**
   * Quarantines a dataset snapshot's CONTENT and its descendants (runs, trials, releases, active binding revisions,
   * spent holdouts). Reviewed — cleared or confirmed — through `POST quarantines/{id}/review` (the W8 model).
   */
  quarantineSnapshot(
    body: QuarantineSnapshotRequest,
  ): Observable<ResponseData<SnapshotQuarantine>> {
    return this.api.post(`${BASE}/ops/quarantines`, body, { silent: true });
  }

  /** `GET ops/snapshots` (studio.manage): the dataset snapshots to quarantine from, newest first, paged. */
  snapshots(
    query: StudioSnapshotQuery = {},
  ): Observable<ResponseData<PagedData<StudioSnapshotRow>>> {
    const p: string[] = [];
    if (query.symbol) p.push(`symbol=${encodeURIComponent(query.symbol)}`);
    if (query.timeframe) p.push(`timeframe=${encodeURIComponent(query.timeframe)}`);
    if (query.studyId != null) p.push(`studyId=${query.studyId}`);
    if (query.contentHash) p.push(`contentHash=${encodeURIComponent(query.contentHash)}`);
    if (query.quarantined != null) p.push(`quarantined=${query.quarantined}`);
    p.push(`currentPage=${query.currentPage ?? 1}`);
    p.push(`itemCountPerPage=${query.itemCountPerPage ?? 25}`);
    return this.api.get(`${BASE}/ops/snapshots?${p.join('&')}`, { silent: true });
  }

  /**
   * Submits a run and classifies the answer: queued, DEFERRED (`-429`, retryable with the SAME idempotency key after
   * `Retry-After`), disabled by an operator (`-503`) or refused. Never throws for those; other transport failures do.
   */
  submitRun(
    studyId: number,
    revisionId: number,
    idempotencyKey: string,
    planDigest?: string | null,
  ): Observable<RunAdmission> {
    const body: Record<string, unknown> = { revisionId, idempotencyKey };
    if (planDigest) body['planDigest'] = planDigest;
    return this.http.postWithHeaders<number>(`/studies/${studyId}/runs`, body).pipe(
      map((res) => admissionOf(res.body, res.headers, idempotencyKey)),
      catchError((err: unknown) => {
        const a = admissionOfError(err, idempotencyKey);
        return a ? of(a) : throwError(() => err);
      }),
    );
  }

  // ── T16 usability ──

  startUsabilitySession(body: StartUsabilitySessionRequest): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/usability/sessions`, body, { silent: true });
  }

  markUsabilityTask(
    sessionId: number,
    body: MarkUsabilityTaskRequest,
  ): Observable<ResponseData<number>> {
    return this.api.post(`${BASE}/usability/sessions/${sessionId}/marks`, body, { silent: true });
  }

  /** Moderated sessions, newest first (`status` open | ended; omitted = both). */
  usabilitySessions(
    q: { status?: 'open' | 'ended' | null; currentPage?: number; itemCountPerPage?: number } = {},
  ): Observable<ResponseData<PagedData<UsabilitySessionSummary>>> {
    const p = [`currentPage=${q.currentPage ?? 1}`, `itemCountPerPage=${q.itemCountPerPage ?? 20}`];
    if (q.status) p.push(`status=${q.status}`);
    return this.api.get(`${BASE}/usability/sessions?${p.join('&')}`, { silent: true });
  }

  usabilityReport(sessionId: number): Observable<ResponseData<UsabilitySessionReport>> {
    return this.api.get(`${BASE}/usability/sessions/${sessionId}/report`, { silent: true });
  }
}
