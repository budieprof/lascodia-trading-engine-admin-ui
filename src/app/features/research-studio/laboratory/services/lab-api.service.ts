import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import {
  attributionOf,
  calibrationOf,
  coalitionListOf,
  investigationOf,
  investigationSummaryOf,
  settingsOf,
  syntheticSetOf,
  trialOf,
} from '../model/lab-wire';
import type {
  LabAttribution,
  LabAttributionWire,
  LabCalibrationRun,
  LabCalibrationRunWire,
  LabCoalition,
  LabInvestigation,
  LabInvestigationSummary,
  LabInvestigationSummaryWire,
  LabInvestigationWire,
  LabSettings,
  LabSettingsWire,
  LabSyntheticSet,
  LabSyntheticSetWire,
  LabTrial,
  LabTrialWire,
  UpdateLabSettings,
} from '../types/lab.types';

/** Base of every laboratory route (`api/v1/lascodia-trading-engine/alpha-lab`, plan §5.9). */
export const LAB_BASE = '/alpha-lab';
const SILENT = { silent: true } as const;

/** The envelope with its data mapped (a refusal passes through untouched: pages read the envelope). */
function mapData<W, V>(f: (w: W) => V) {
  return map((r: ResponseData<W>): ResponseData<V> => ({
    ...r,
    data: (r && r.status !== false && r.data ? f(r.data) : null) as V,
  }));
}

function mapPage<W, V>(f: (w: W) => V) {
  return mapData((p: PagedData<W>) => ({ pager: p.pager, data: (p.data ?? []).map(f) }));
}

/** A list that may arrive as an array or as a page (the plan does not say which for synthetic sets / coalitions). */
function mapList<W, V>(f: (w: W) => V) {
  return mapData((p: W[] | PagedData<W>) => (Array.isArray(p) ? p : (p?.data ?? [])).map(f));
}

/** Query string from defined, non-empty values (`[FromQuery]` binding: flat parameters, camelCase — as SD / RI). */
export function labQuery(params: Record<string, string | number | null | undefined>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

export interface InvestigationQuery {
  kind?: string;
  outcome?: string;
  status?: string;
  currentPage?: number;
  itemCountPerPage?: number;
}

/**
 * The Alpha Research Laboratory API (`AlphaLabController`, plan §5.9). Reads are `lab.read`; cancel is
 * `lab.investigate`; switches are `lab.admin`. Every call is silent: each page shows its own state (a route this engine
 * does not serve = a plain 404, a switched-off capability = HTTP 503 `-503`, `-14` = missing or hidden, `-403` refused).
 * Wire DTOs are mapped to view types here (`model/lab-wire.ts`), so pages never read a wire shape.
 *
 * The console offers no route to open an investigation, attribution, calibration or synthetic set: inside a mandate they
 * run zero-touch (agents and the no-survivor hook use the same governed commands through the tool gateway, §5.10), and
 * there is no route that records an outcome by hand.
 */
@Injectable({ providedIn: 'root' })
export class LabApiService {
  private readonly api = inject(ApiService);

  settings(): Observable<ResponseData<LabSettings>> {
    return this.api
      .get<ResponseData<LabSettingsWire>>(`${LAB_BASE}/settings`, SILENT)
      .pipe(mapData(settingsOf));
  }

  /** `PUT settings` (lab.admin, audited): only the switches to change, the reason (required) and the version read. */
  saveSettings(body: UpdateLabSettings): Observable<ResponseData<LabSettings>> {
    return this.api
      .put<ResponseData<LabSettingsWire>>(`${LAB_BASE}/settings`, body, SILENT)
      .pipe(mapData(settingsOf));
  }

  investigations(
    q: InvestigationQuery = {},
  ): Observable<ResponseData<PagedData<LabInvestigationSummary>>> {
    return this.api
      .get<ResponseData<PagedData<LabInvestigationSummaryWire>>>(
        `${LAB_BASE}/investigations` +
          labQuery({
            kind: q.kind,
            outcome: q.outcome,
            status: q.status,
            currentPage: q.currentPage ?? 1,
            itemCountPerPage: q.itemCountPerPage ?? 25,
            sortBy: 'createdAtUtc',
            sortDirection: 'desc',
          }),
        SILENT,
      )
      .pipe(mapPage(investigationSummaryOf));
  }

  investigation(id: number): Observable<ResponseData<LabInvestigation>> {
    return this.api
      .get<ResponseData<LabInvestigationWire>>(`${LAB_BASE}/investigations/${id}`, SILENT)
      .pipe(mapData(investigationOf));
  }

  /** `POST investigations/{id}/cancel` (lab.investigate): starts no new evaluation; the reason goes into the audit log. */
  cancel(
    id: number,
    reason: string,
    expectedVersion: number | null,
  ): Observable<ResponseData<unknown>> {
    return this.api.post(
      `${LAB_BASE}/investigations/${id}/cancel`,
      { reason, ...(expectedVersion !== null ? { expectedVersion } : {}) },
      SILENT,
    );
  }

  trials(id: number, page = 1, size = 50): Observable<ResponseData<PagedData<LabTrial>>> {
    return this.api
      .get<ResponseData<PagedData<LabTrialWire>>>(
        `${LAB_BASE}/investigations/${id}/trials` +
          labQuery({ currentPage: page, itemCountPerPage: size }),
        SILENT,
      )
      .pipe(mapPage(trialOf));
  }

  attribution(id: number): Observable<ResponseData<LabAttribution>> {
    return this.api
      .get<ResponseData<LabAttributionWire>>(`${LAB_BASE}/attributions/${id}`, SILENT)
      .pipe(mapData(attributionOf));
  }

  /** `GET attributions/{id}/coalitions`: LW-F's `AlphaLabCoalitionsDto` (`{ attributionId, interventionSetVersion, coalitions }`). */
  coalitions(id: number): Observable<ResponseData<LabCoalition[]>> {
    return this.api
      .get<ResponseData<unknown>>(`${LAB_BASE}/attributions/${id}/coalitions`, SILENT)
      .pipe(mapData(coalitionListOf));
  }

  syntheticSets(): Observable<ResponseData<LabSyntheticSet[]>> {
    return this.api
      .get<ResponseData<LabSyntheticSetWire[] | PagedData<LabSyntheticSetWire>>>(
        `${LAB_BASE}/synthetic-sets`,
        SILENT,
      )
      .pipe(mapList(syntheticSetOf));
  }

  syntheticSet(id: number): Observable<ResponseData<LabSyntheticSet>> {
    return this.api
      .get<ResponseData<LabSyntheticSetWire>>(`${LAB_BASE}/synthetic-sets/${id}`, SILENT)
      .pipe(mapData(syntheticSetOf));
  }

  calibration(id: number): Observable<ResponseData<LabCalibrationRun>> {
    return this.api
      .get<ResponseData<LabCalibrationRunWire>>(`${LAB_BASE}/calibrations/${id}`, SILENT)
      .pipe(mapData(calibrationOf));
  }
}
