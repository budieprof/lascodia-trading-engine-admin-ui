import {
  HttpClient,
  HttpContext,
  HttpErrorResponse,
  type HttpResponse,
} from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, catchError, forkJoin, map, of, timeout } from 'rxjs';

import { ApiService, SUPPRESS_ERROR_TOAST } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { NO_RETRY } from '@core/api/retry.interceptor';
import { SKIP_SESSION_HANDLING } from '@core/auth/http-context';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { RI_BASE, riQuery } from '@features/research-studio/intelligence/services/ri-api.service';

import {
  envelopeOf,
  type ConfirmationGrant,
  type DesignFacts,
  type DesignRow,
  type Facts,
  type MandateFacts,
  type NamedState,
  type PolicyFacts,
  type PreparedFile,
  type PreparedKind,
  type RawAnswer,
  type Read,
  type Rows,
} from '../model/sd-prepared';
import type { DiscoverySettings } from '../types/sd.types';
import { SD_BASE } from './sd-api.service';

const GRANTS = `${SD_BASE}/confirmation-grants`;
const POLICY = `${RI_BASE}/policy`;
const SILENT = { silent: true } as const;
/** The engine's largest page for each list. */
const GRANT_PAGE = 200;
const DESIGN_PAGE = 100;
/** No answer after this long is an unknown outcome (the tunnel in front of the engine gives up earlier). */
export const SEND_LIMIT_MS = 180_000;

const PATHS: Record<PreparedKind, string> = {
  design: `${RI_BASE}/designs`,
  grant: GRANTS,
  commission: `${SD_BASE}/campaigns`,
  policy: POLICY,
};

/**
 * The prepared-request page's calls. The writes do not go through `ApiService`: they must leave exactly once, so every
 * path that would send a request again (session refresh, security-token refresh, second-factor replay) is switched off
 * for them, and every answer comes back as it is. A press is one request, whatever happens to it.
 */
@Injectable({ providedIn: 'root' })
export class SdPreparedApiService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private readonly root = `${inject(RUNTIME_CONFIG).apiBaseUrl}/api/v1/lascodia-trading-engine`;

  /** Sends the file's text unchanged: its bytes are the ones that were hashed. */
  send(file: PreparedFile): Observable<RawAnswer> {
    return this.once(PATHS[file.kind], file.text, file.kind === 'policy' ? 'PUT' : 'POST');
  }

  revoke(grantId: number, reason: string): Observable<RawAnswer> {
    return this.once(`${GRANTS}/${grantId}/revoke`, JSON.stringify({ reason }));
  }

  private once(path: string, body: string, method: 'POST' | 'PUT' = 'POST'): Observable<RawAnswer> {
    return this.http
      .request(method, `${this.root}${path}`, {
        body,
        headers: { 'Content-Type': 'application/json', 'X-Skip-Auth-Retry': '1' },
        withCredentials: true,
        observe: 'response',
        context: new HttpContext()
          .set(SUPPRESS_ERROR_TOAST, true)
          .set(NO_RETRY, true)
          .set(SKIP_SESSION_HANDLING, true),
      })
      .pipe(
        timeout(SEND_LIMIT_MS),
        map((r: HttpResponse<unknown>): RawAnswer => ({ status: r.status, body: r.body })),
        catchError((e: unknown) =>
          of<RawAnswer>(
            e instanceof HttpErrorResponse
              ? { status: e.status, body: e.error }
              : { status: 0, body: null },
          ),
        ),
      );
  }

  // ── reads ──

  /** Grants, newest first; all of them or those of one mandate. */
  grants(mandateId?: number): Observable<Read<Rows<ConfirmationGrant>>> {
    return this.rows(
      `${GRANTS}${riQuery({ mandateId, currentPage: 1, itemCountPerPage: GRANT_PAGE })}`,
      (g: ConfirmationGrant) => mandateId === undefined || g.mandateId === mandateId,
    );
  }

  /** What a request is checked against. Each read stands alone: one that fails is named, not hidden. */
  facts(file: PreparedFile): Observable<Facts> {
    const n = (name: string) => Number(file.body[name]);
    const question = () => this.read<NamedState>(`${RI_BASE}/questions/${n('questionId')}`);
    const mandate = () => this.read<MandateFacts>(`${RI_BASE}/mandates/${n('mandateId')}`);
    if (file.kind === 'design')
      return forkJoin({
        question: question(),
        designs: this.rows(
          `${RI_BASE}/designs/list${riQuery({ questionId: n('questionId'), currentPage: 1, itemCountPerPage: DESIGN_PAGE })}`,
          (d: DesignRow) => d.questionId === n('questionId'),
        ),
      });
    if (file.kind === 'policy') return forkJoin({ policy: this.read<PolicyFacts>(POLICY) });
    if (file.kind === 'grant')
      return forkJoin({ mandate: mandate(), grants: this.grants(n('mandateId')) });
    return forkJoin({
      question: question(),
      design: this.read<DesignFacts>(`${RI_BASE}/designs/${n('designRecordId')}`),
      mandate: mandate(),
      grant: this.read<ConfirmationGrant>(`${GRANTS}/${n('confirmationGrantId')}`),
      paused: this.read<DiscoverySettings>(`${SD_BASE}/settings`).pipe(
        map((r): Read<boolean> => (r.ok ? { ok: true, data: r.data.organisationPaused } : r)),
      ),
    });
  }

  private read<T>(path: string): Observable<Read<T>> {
    return this.api.get<ResponseData<T>>(path, SILENT).pipe(
      map((r): Read<T> => {
        const e = envelopeOf(r);
        return e?.status && e.data !== null
          ? { ok: true, data: e.data as T }
          : { ok: false, why: e?.message ?? null, noRoute: false };
      }),
      catchError((err: unknown) => {
        const http = err instanceof HttpErrorResponse ? err : null;
        const e = envelopeOf(http?.error);
        return of<Read<T>>({
          ok: false,
          why: e?.message ?? null,
          noRoute: http?.status === 404 && !e,
        });
      }),
    );
  }

  private rows<T>(path: string, mine: (row: T) => boolean): Observable<Read<Rows<T>>> {
    return this.read<PagedData<T>>(path).pipe(
      map((r): Read<Rows<T>> => {
        if (!r.ok) return r;
        const rows = r.data.data;
        if (!Array.isArray(rows)) return { ok: false, why: null, noRoute: false };
        const total = r.data.pager?.totalItemCount ?? rows.length;
        return { ok: true, data: { rows: rows.filter(mine), complete: total <= rows.length } };
      }),
    );
  }
}
