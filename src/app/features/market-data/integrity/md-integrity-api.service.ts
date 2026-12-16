import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import { ApiError, type ResponseData } from '@core/api/api.types';
import type {
  FallbackEpisode,
  FallbackEpisodeFilter,
  FallbackOverride,
  IntegritySettingOutcome,
  IntegrityViolation,
  IntegrityViolationFilter,
  LivePriceFallbackState,
  MarketDataIntegritySettings,
  PagedRequest,
  PagedRows,
  PauseFallbackBody,
  PinFallbackBody,
  ReconciliationJob,
  ReconciliationOverview,
  ReconciliationRun,
  ReconciliationRunDetail,
  ReconciliationRunFilter,
  RunReconciliationBody,
  UpdateIntegritySettingsBody,
} from './md-integrity.types';

/** Every call renders its own error state: no interceptor toast. */
const SILENT = { silent: true } as const;
const FALLBACK = '/admin/md/live-price-fallback';
const RECON = '/admin/md/reconciliation';

/** The envelope's data, or an {@link ApiError} carrying the envelope (status false on HTTP 200). */
function settled<T>(source: Observable<ResponseData<T>>): Observable<T> {
  return source.pipe(
    map((res) => {
      if (!res || res.status !== true) {
        throw new ApiError(res?.responseCode ?? 'UNKNOWN', res?.message ?? 'Request failed', res);
      }
      return res.data as T;
    }),
  );
}

/** `?a=1&b=x` from the set values. */
function query(params: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

/**
 * Market-data integrity (engine `admin/md/live-price-fallback/*` and `admin/md/reconciliation/*`): the live-price
 * fallback's settings, live state, operator pauses / pins and episode ledger, and the stream reconciliation's runs,
 * "run now" jobs and integrity violations. Reads need `platform.marketdata.integrity.read`, changes
 * `platform.marketdata.integrity.manage`; every change carries a reason the engine audits.
 */
@Injectable({ providedIn: 'root' })
export class MarketDataIntegrityApiService {
  private readonly api = inject(ApiService);

  // ── Live-price fallback ──

  settings(): Observable<MarketDataIntegritySettings> {
    return settled(
      this.api.get<ResponseData<MarketDataIntegritySettings>>(`${FALLBACK}/settings`, SILENT),
    );
  }

  /**
   * Validated together on the engine before any write. A partly applied save answers HTTP 400 with the per-key
   * outcomes in the envelope's `data` — read them with `envelopeOf(err)`.
   */
  saveSettings(body: UpdateIntegritySettingsBody): Observable<IntegritySettingOutcome[]> {
    return settled(
      this.api.put<ResponseData<IntegritySettingOutcome[]>>(`${FALLBACK}/settings`, body, SILENT),
    ).pipe(map((rows) => rows ?? []));
  }

  /** The money-path leader's live view (another process answers `isLeader: false`). */
  state(symbol?: string | null): Observable<LivePriceFallbackState> {
    return settled(
      this.api.get<ResponseData<LivePriceFallbackState>>(
        `${FALLBACK}/state${query({ symbol: symbol?.trim() || null })}`,
        SILENT,
      ),
    );
  }

  /** Newest first (the engine's order). */
  episodes(req: PagedRequest<FallbackEpisodeFilter>): Observable<PagedRows<FallbackEpisode>> {
    return settled(
      this.api.post<ResponseData<PagedRows<FallbackEpisode>>>(
        `${FALLBACK}/episodes/list`,
        req,
        SILENT,
      ),
    );
  }

  /** Pauses and pins in force, or (`includeInactive`) the recent history too. */
  overrides(includeInactive = false, limit = 100): Observable<FallbackOverride[]> {
    return settled(
      this.api.get<ResponseData<FallbackOverride[]>>(
        `${FALLBACK}/overrides${query({ includeInactive: includeInactive || null, limit })}`,
        SILENT,
      ),
    ).pipe(map((rows) => rows ?? []));
  }

  pause(body: PauseFallbackBody): Observable<FallbackOverride> {
    return settled(
      this.api.post<ResponseData<FallbackOverride>>(`${FALLBACK}/pause`, body, SILENT),
    );
  }

  pin(body: PinFallbackBody): Observable<FallbackOverride> {
    return settled(this.api.post<ResponseData<FallbackOverride>>(`${FALLBACK}/pin`, body, SILENT));
  }

  clearOverride(id: number, reason: string): Observable<FallbackOverride> {
    return settled(
      this.api.post<ResponseData<FallbackOverride>>(
        `${FALLBACK}/overrides/${id}/clear`,
        { reason },
        SILENT,
      ),
    );
  }

  // ── Stream reconciliation ──

  overview(): Observable<ReconciliationOverview> {
    return settled(this.api.get<ResponseData<ReconciliationOverview>>(`${RECON}/overview`, SILENT));
  }

  runs(req: PagedRequest<ReconciliationRunFilter>): Observable<PagedRows<ReconciliationRun>> {
    return settled(
      this.api.post<ResponseData<PagedRows<ReconciliationRun>>>(`${RECON}/runs/list`, req, SILENT),
    );
  }

  /** One run with every check result; also the "run now" job's status (poll it). */
  run(id: number): Observable<ReconciliationRunDetail> {
    return settled(
      this.api.get<ResponseData<ReconciliationRunDetail>>(`${RECON}/runs/${id}`, SILENT),
    );
  }

  /** Queues a background job on the research role; the same scope queued twice answers the first job. */
  runNow(body: RunReconciliationBody): Observable<ReconciliationJob> {
    return settled(this.api.post<ResponseData<ReconciliationJob>>(`${RECON}/runs`, body, SILENT));
  }

  violations(
    req: PagedRequest<IntegrityViolationFilter>,
  ): Observable<PagedRows<IntegrityViolation>> {
    return settled(
      this.api.post<ResponseData<PagedRows<IntegrityViolation>>>(
        `${RECON}/violations/list`,
        req,
        SILENT,
      ),
    );
  }

  acknowledge(id: number, reason: string): Observable<IntegrityViolation> {
    return settled(
      this.api.post<ResponseData<IntegrityViolation>>(
        `${RECON}/violations/${id}/acknowledge`,
        { reason },
        SILENT,
      ),
    );
  }

  resolve(id: number, reason: string): Observable<IntegrityViolation> {
    return settled(
      this.api.post<ResponseData<IntegrityViolation>>(
        `${RECON}/violations/${id}/resolve`,
        { reason },
        SILENT,
      ),
    );
  }
}
