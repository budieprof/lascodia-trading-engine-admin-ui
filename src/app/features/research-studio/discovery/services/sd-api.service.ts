import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import { ApiService, SUPPRESS_ERROR_TOAST } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import {
  StudioDownloadRefusal,
  fileNameOf,
} from '@features/research-studio/services/studio-http.service';
import type { DownloadedFile } from '@features/research-studio/types/governance.types';

import type {
  AttemptQuery,
  CampaignCommissionResult,
  CampaignForecast,
  CampaignListQuery,
  CampaignReport,
  CampaignShortlist,
  CampaignView,
  CommissionCampaignRequest,
  ComputeAllowance,
  DiscoveryAttemptDto,
  DiscoveryFamilyDetail,
  DiscoveryFamilyDto,
  DiscoveryHandoffDto,
  DiscoveryRuleDesignDto,
  DiscoverySettings,
  RuleBuildResult,
  RuleCatalogue,
  RuleConfirmationDto,
  RuleDesign,
  RuleExecution,
  TradeComparison,
} from '../types/sd.types';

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
 * Strategy discovery (engine plan §5.15; controllers by WS-H). Reads are `sd.read`; designs, isolated evaluations and the
 * replay package `sd.build`; commission / pause / resume / cancel / fork `sd.campaign`; switches `sd.admin`. There is NO
 * human route for Confirm or hand off — both run only as gateway protocol tools inside a campaign. Every call is silent:
 * each page shows its own state (module off = HTTP 503 `-503`, `-14` = missing or not visible, `-403` = refused).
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

  /** `PUT settings` (sd.admin): the organisation's switches, sent whole. */
  saveSettings(body: Partial<DiscoverySettings>): Observable<ResponseData<DiscoverySettings>> {
    return this.api.put(`${SD_BASE}/settings`, body, SILENT);
  }

  /** contract: assumed route `GET allowance` (the plan has `IDiscoveryComputeAllowance` but no route — engine gap). */
  allowance(): Observable<ResponseData<ComputeAllowance>> {
    return this.api.get(`${SD_BASE}/allowance`, SILENT);
  }

  // ── builder ──
  catalogue(): Observable<ResponseData<RuleCatalogue>> {
    return this.api.get(`${SD_BASE}/catalogue`, SILENT);
  }

  design(designId: number): Observable<ResponseData<DiscoveryRuleDesignDto>> {
    return this.api.get(`${SD_BASE}/designs/${designId}`, SILENT);
  }

  /** `POST designs/{id}/revisions`: an edited design becomes a NEW revision with lock verdicts against this one. */
  revise(designId: number, design: RuleDesign): Observable<ResponseData<RuleBuildResult>> {
    return this.api.post(`${SD_BASE}/designs/${designId}/revisions`, { design }, SILENT);
  }

  /** `POST designs/{id}/evaluate`: an isolated development evaluation (dev folds only). Every one is a counted trial. */
  evaluate(designId: number): Observable<ResponseData<RuleExecution>> {
    return this.api.post(`${SD_BASE}/designs/${designId}/evaluate`, {}, SILENT);
  }

  compare(designId: number, otherDesignId: number): Observable<ResponseData<TradeComparison>> {
    return this.api.get(`${SD_BASE}/designs/${designId}/compare/${otherDesignId}`, SILENT);
  }

  /** `GET designs/{id}/replay-package` (sd.build): the `sd-replay/1` zip. A JSON body is the engine's refusal. */
  replayPackage(designId: number): Observable<DownloadedFile> {
    return this.http
      .get(`${this.root}/designs/${designId}/replay-package`, {
        withCredentials: true,
        observe: 'response',
        responseType: 'blob',
        context: new HttpContext().set(SUPPRESS_ERROR_TOAST, true),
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

  /**
   * contract: assumed route `GET designs/{id}/replay-manifest` — the `sd-replay/1` manifest as JSON text, so the console
   * can COPY the source and the manifest where downloads are blocked (engine gap until WS-H confirms).
   */
  replayManifest(
    designId: number,
  ): Observable<ResponseData<{ manifestDigest: string; manifestJson: string }>> {
    return this.api.get(`${SD_BASE}/designs/${designId}/replay-manifest`, SILENT);
  }

  // ── campaigns ──
  campaigns(q: CampaignListQuery = {}): Observable<ResponseData<PagedData<CampaignView>>> {
    return this.api.get(
      `${SD_BASE}/campaigns` +
        sdQuery({
          status: q.status,
          startingPoint: q.startingPoint,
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

  /** A new linked campaign over an edited sd-space/1; it inherits the trial history for counting. */
  fork(id: number, designSpaceJson: string): Observable<ResponseData<number>> {
    return this.api.post(`${SD_BASE}/campaigns/${id}/fork`, { designSpaceJson }, SILENT);
  }

  /**
   * contract: assumed route `POST campaigns/{id}/replay` (FR-SD16 "replay"; §5.15 lists no route — engine gap): re-runs the
   * recorded seed schedule and reports whether the same attempts, families and winner come out.
   */
  replay(
    id: number,
  ): Observable<ResponseData<{ replayCampaignId: number | null; message: string | null }>> {
    return this.api.post(`${SD_BASE}/campaigns/${id}/replay`, {}, SILENT);
  }

  attempts(
    id: number,
    q: AttemptQuery = {},
  ): Observable<ResponseData<PagedData<DiscoveryAttemptDto>>> {
    return this.api.get(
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
    );
  }

  families(id: number): Observable<ResponseData<DiscoveryFamilyDto[]>> {
    return this.api.get(`${SD_BASE}/campaigns/${id}/families`, SILENT);
  }

  family(id: number, familyId: number): Observable<ResponseData<DiscoveryFamilyDetail>> {
    return this.api.get(`${SD_BASE}/campaigns/${id}/families/${familyId}`, SILENT);
  }

  shortlist(id: number): Observable<ResponseData<CampaignShortlist>> {
    return this.api.get(`${SD_BASE}/campaigns/${id}/shortlist`, SILENT);
  }

  report(id: number): Observable<ResponseData<CampaignReport>> {
    return this.api.get(`${SD_BASE}/campaigns/${id}/report`, SILENT);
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
