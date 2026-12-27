import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import { ApiService, SUPPRESS_ERROR_TOAST } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { NO_RETRY } from '@core/api/retry.interceptor';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import {
  StudioDownloadRefusal,
  fileNameOf,
} from '@features/research-studio/services/studio-http.service';
import type { DownloadedFile } from '@features/research-studio/types/governance.types';

import { attemptOf, designOf, familyDetailOf, reportOf, shortlistOf } from '../model/sd-wire';
import type {
  AttemptQuery,
  CampaignCommissionResult,
  CampaignForecast,
  CampaignListQuery,
  CampaignReplayResult,
  CampaignReport,
  CampaignShortlist,
  CampaignSummary,
  CampaignView,
  CommissionCampaignRequest,
  ComputeAllowance,
  DiscoveryAttemptDto,
  DiscoveryFamilyDetail,
  DiscoveryFamilyDto,
  DiscoveryHandoffDto,
  DiscoveryRuleDesignDto,
  DiscoverySettings,
  EvaluateDesignRequest,
  RuleBuildResult,
  RuleCatalogue,
  RuleConfirmationDto,
  RuleDesign,
  RuleExecution,
  SdAttemptWire,
  SdCampaignReportWire,
  SdDesignWire,
  SdFamilyDetailWire,
  SdShortlistWire,
  TradeComparison,
  UpdateDiscoverySettings,
} from '../types/sd.types';

/** The envelope with its data mapped (a refusal's data, if any, mapped too). */
function mapData<W, V>(f: (w: W) => V) {
  return map((r: ResponseData<W>): ResponseData<V> => ({
    ...r,
    data: (r.data ? f(r.data) : r.data) as V,
  }));
}

/** Base of every strategy discovery route (`api/v1/lascodia-trading-engine/strategy-discovery`, plan §5.15). */
export const SD_BASE = '/strategy-discovery';
const SILENT = { silent: true } as const;

/** Query string from defined, non-empty values (engine `[FromQuery]` binding: flat parameters, camelCase — as RI). */
export function sdQuery(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/**
 * Strategy discovery (`StrategyDiscoveryController` + `StrategyDiscoveryCampaignController`). Reads are `sd.read`; designs,
 * isolated evaluations and the replay package `sd.build`; commission / pause / resume / cancel / fork / replay
 * `sd.campaign`; switches `sd.admin`. There is NO human route for Confirm or hand off — both run only as gateway protocol
 * tools inside a campaign. Every call is silent: each page shows its own state (a switched-off capability = HTTP 503 with
 * `-503`, `-14` = missing or not visible, `-403` = refused). DTOs with stored-JSON fields are mapped to their view types
 * here (`model/sd-wire.ts`), so pages never read a wire shape.
 */
@Injectable({ providedIn: 'root' })
export class SdApiService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private readonly root = `${inject(RUNTIME_CONFIG).apiBaseUrl}/api/v1/lascodia-trading-engine${SD_BASE}`;

  // ── settings and allowance ──
  settings(): Observable<ResponseData<DiscoverySettings>> {
    return this.api.get(`${SD_BASE}/settings`, SILENT);
  }

  /** `PUT settings` (sd.admin, audited): only the switches to change, with the reason (required). */
  saveSettings(body: UpdateDiscoverySettings): Observable<ResponseData<DiscoverySettings>> {
    return this.api.put(`${SD_BASE}/settings`, body, SILENT);
  }

  /** `GET allowance`: used today / this month against the ceilings, active campaigns, reserved slots. */
  allowance(): Observable<ResponseData<ComputeAllowance>> {
    return this.api.get(`${SD_BASE}/allowance`, SILENT);
  }

  // ── builder ──
  catalogue(): Observable<ResponseData<RuleCatalogue>> {
    return this.api.get(`${SD_BASE}/catalogue`, SILENT);
  }

  design(designId: number): Observable<ResponseData<DiscoveryRuleDesignDto>> {
    return this.api
      .get<ResponseData<SdDesignWire>>(`${SD_BASE}/designs/${designId}`, SILENT)
      .pipe(mapData(designOf));
  }

  /** `POST designs/{id}/revisions`: an edited design becomes a NEW revision with lock verdicts against this one. */
  revise(designId: number, design: RuleDesign): Observable<ResponseData<RuleBuildResult>> {
    return this.api.post(`${SD_BASE}/designs/${designId}/revisions`, { design }, SILENT);
  }

  /** `POST designs/{id}/evaluate`: an isolated evaluation of the stored source on a development window (≤ 3,660 days). */
  evaluate(
    designId: number,
    window: EvaluateDesignRequest,
  ): Observable<ResponseData<RuleExecution>> {
    return this.api.post(`${SD_BASE}/designs/${designId}/evaluate`, window, SILENT);
  }

  /**
   * Both stored sources run on the window (development data only); `fromUtc` / `toUtc` are required. Each run is a look at
   * price history, so the request is sent once and never repeated by itself.
   */
  compare(
    designId: number,
    otherDesignId: number,
    window: { fromUtc: string; toUtc: string },
  ): Observable<ResponseData<TradeComparison>> {
    return this.api.get(
      `${SD_BASE}/designs/${designId}/compare/${otherDesignId}` +
        sdQuery({ fromUtc: window.fromUtc, toUtc: window.toUtc }),
      { ...SILENT, noRetry: true },
    );
  }

  /**
   * `GET designs/{id}/replay-package` (sd.build): the `sd-replay/1` zip; the manifest digest is its `X-Manifest-SHA256`
   * header (there is no separate manifest route). A JSON body is the engine's refusal. It runs the design, so it is sent once.
   */
  replayPackage(designId: number): Observable<DownloadedFile> {
    return this.http
      .get(`${this.root}/designs/${designId}/replay-package`, {
        withCredentials: true,
        observe: 'response',
        responseType: 'blob',
        context: new HttpContext().set(SUPPRESS_ERROR_TOAST, true).set(NO_RETRY, true),
      })
      .pipe(
        map((res) => {
          const blob = res.body ?? new Blob();
          const contentType = res.headers.get('Content-Type') ?? blob.type ?? 'application/zip';
          if (/json/i.test(contentType)) throw new StudioDownloadRefusal(blob);
          return {
            blob,
            contentType,
            fileName:
              fileNameOf(res.headers.get('Content-Disposition')) ??
              `sd-design-${designId}-replay.zip`,
            sha256: res.headers.get('X-Content-SHA256'),
            manifestSha256: res.headers.get('X-Manifest-SHA256'),
          } satisfies DownloadedFile;
        }),
      );
  }

  // ── campaigns ──
  /** `GET campaigns`: flat summaries, newest first (≤ 200 a page). */
  campaigns(q: CampaignListQuery = {}): Observable<ResponseData<PagedData<CampaignSummary>>> {
    return this.api.get(
      `${SD_BASE}/campaigns` +
        sdQuery({
          status: q.status,
          startingPoint: q.startingPoint,
          questionId: q.questionId,
          currentPage: q.currentPage ?? 1,
          itemCountPerPage: q.itemCountPerPage ?? 25,
        }),
      SILENT,
    );
  }

  commission(body: CommissionCampaignRequest): Observable<ResponseData<CampaignCommissionResult>> {
    return this.api.post(`${SD_BASE}/campaigns`, body, SILENT);
  }

  campaign(id: number): Observable<ResponseData<CampaignView>> {
    return this.api.get(`${SD_BASE}/campaigns/${id}`, SILENT);
  }

  /** Pause / resume (rechecks authority and budget) / cancel (no new evaluation starts after it commits). */
  lifecycle(id: number, action: 'pause' | 'resume' | 'cancel'): Observable<ResponseData<boolean>> {
    return this.api.post(`${SD_BASE}/campaigns/${id}/${action}`, {}, SILENT);
  }

  /** A new linked campaign over an edited sd-space/1 object; it inherits the trial history for counting. */
  fork(id: number, designSpace: Record<string, unknown>): Observable<ResponseData<number>> {
    return this.api.post(`${SD_BASE}/campaigns/${id}/fork`, { designSpace }, SILENT);
  }

  /**
   * `POST campaigns/{id}/replay`: an ended campaign re-run from its saved seeds as a new linked campaign. Idempotent per
   * `requestKey` — the same key answers with the replay already made (`created: false`).
   */
  replay(id: number, requestKey: string): Observable<ResponseData<CampaignReplayResult>> {
    return this.api.post(`${SD_BASE}/campaigns/${id}/replay`, { requestKey }, SILENT);
  }

  attempts(
    id: number,
    q: AttemptQuery = {},
  ): Observable<ResponseData<PagedData<DiscoveryAttemptDto>>> {
    return this.api
      .get<ResponseData<PagedData<SdAttemptWire>>>(
        `${SD_BASE}/campaigns/${id}/attempts` +
          sdQuery({
            outcome: q.outcome,
            familyId: q.familyId,
            method: q.method,
            search: q.search,
            currentPage: q.currentPage ?? 1,
            itemCountPerPage: q.itemCountPerPage ?? 50,
          }),
        SILENT,
      )
      .pipe(mapData((p) => ({ ...p, data: (p.data ?? []).map(attemptOf) })));
  }

  families(id: number): Observable<ResponseData<DiscoveryFamilyDto[]>> {
    return this.api.get(`${SD_BASE}/campaigns/${id}/families`, SILENT);
  }

  /** `GET families/{familyId}` (the family id alone names it). */
  family(familyId: number): Observable<ResponseData<DiscoveryFamilyDetail>> {
    return this.api
      .get<ResponseData<SdFamilyDetailWire>>(`${SD_BASE}/families/${familyId}`, SILENT)
      .pipe(mapData(familyDetailOf));
  }

  shortlist(id: number): Observable<ResponseData<CampaignShortlist>> {
    return this.api
      .get<ResponseData<SdShortlistWire>>(`${SD_BASE}/campaigns/${id}/shortlist`, SILENT)
      .pipe(mapData(shortlistOf));
  }

  report(id: number): Observable<ResponseData<CampaignReport>> {
    return this.api
      .get<ResponseData<SdCampaignReportWire>>(`${SD_BASE}/campaigns/${id}/report`, SILENT)
      .pipe(mapData(reportOf));
  }

  confirmation(confirmationId: number): Observable<ResponseData<RuleConfirmationDto>> {
    return this.api.get(`${SD_BASE}/confirmations/${confirmationId}`, SILENT);
  }

  handoff(handoffId: number): Observable<ResponseData<DiscoveryHandoffDto>> {
    return this.api.get(`${SD_BASE}/handoffs/${handoffId}`, SILENT);
  }
}

/** Re-export for pages that read the forecast through the report. */
export type { CampaignForecast };
