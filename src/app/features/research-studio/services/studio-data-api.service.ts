import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  CopiedMinedFeature,
  CopyMinedFeatureRequest,
  CostScenarioReplay,
  DataSourcesQuery,
  FeatureDiagnostics,
  FeatureDiagnosticsRequest,
  InspectionKind,
  MinedFeature,
  MinedFeatureQuery,
  ResearchInspection,
  ResearchInspectionSummary,
  RunDataset,
  StudyCostScenario,
  StudyDataSources,
  StudyTargetDoc,
  TargetCatalog,
  TargetPreview,
  TargetPreviewRequest,
} from '../types/data.types';
import { STUDIO_BASE } from './studio-http.service';

const BASE = STUDIO_BASE;

function query(params: Record<string, string | number | null | undefined>): string {
  const q = Object.entries(params)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return q.length ? `?${q.join('&')}` : '';
}

/**
 * W3/W4 engine calls (`ResearchStudioDataController`): data sources and coverage, a run's dataset snapshots, cost
 * scenarios, feature diagnostics, mined features, the target catalogue / preview / target-only save. Every call is
 * silent (the panels show their own states). Diagnostics and target previews are audited commands on development data.
 */
@Injectable({ providedIn: 'root' })
export class StudioDataApiService {
  private readonly api = inject(ApiService);

  /**
   * One instrument's identity and stored coverage per timeframe (`?symbol=`, no pager) — or, without a symbol, the
   * engine's FIRST page of the searched list (side-input kinds, economic countries and external dependencies ride along).
   */
  dataSources(symbol?: string | null): Observable<ResponseData<StudyDataSources>> {
    return this.api.get(`${BASE}/data-sources${query({ symbol })}`, { silent: true });
  }

  /**
   * The searched, paged instrument list (server side: case-insensitive "contains", separators ignored, exact match
   * first; ≤ 200 per page). Unsubscribing aborts the request — callers switch to the latest search. Gaps round 2: the
   * engine sorts the whole searched list (`sortBy`, `sortDirection`; `sortTimeframe` only for the coverage keys).
   */
  searchDataSources(q: DataSourcesQuery): Observable<ResponseData<StudyDataSources>> {
    const search = q.search?.trim() || null;
    const sortBy = q.sortBy ?? null;
    const timed = sortBy === 'coverage' || sortBy === 'lastUpdate';
    return this.api.get(
      `${BASE}/data-sources${query({
        search,
        currentPage: q.currentPage ?? 1,
        itemCountPerPage: q.itemCountPerPage ?? 50,
        sortBy,
        sortDirection: sortBy ? (q.sortDirection ?? null) : null,
        sortTimeframe: timed ? (q.sortTimeframe ?? null) : null,
      })}`,
      { silent: true },
    );
  }

  /** The dataset snapshots (identity, coverage, costs, corrections) and side-input snapshots a run read. */
  runDataset(runId: number): Observable<ResponseData<RunDataset>> {
    return this.api.get(`${BASE}/runs/${runId}/dataset`, { silent: true });
  }

  /** Replays cost scenarios over a run's stored scores (no refit). Refused (`data.corrected`) if the data changed. */
  replayCostScenarios(
    runId: number,
    scenarios: StudyCostScenario[],
  ): Observable<ResponseData<CostScenarioReplay[]>> {
    return this.api.post(`${BASE}/runs/${runId}/cost-scenarios`, { scenarios }, { silent: true });
  }

  costScenarios(runId: number): Observable<ResponseData<CostScenarioReplay[]>> {
    return this.api.get(`${BASE}/runs/${runId}/cost-scenarios`, { silent: true });
  }

  featureDiagnostics(
    studyId: number,
    body: FeatureDiagnosticsRequest,
  ): Observable<ResponseData<FeatureDiagnostics>> {
    const payload: Record<string, unknown> = {
      studyJson: body.studyJson,
      featureSource: body.featureSource,
    };
    if (body.symbol) payload['symbol'] = body.symbol;
    if (body.fromUtc) payload['fromUtc'] = body.fromUtc;
    if (body.maxBars != null) payload['maxBars'] = body.maxBars;
    if (body.horizons?.length) payload['horizons'] = body.horizons;
    if (body.draftVersion != null) payload['draftVersion'] = body.draftVersion;
    return this.api.post(`${BASE}/studies/${studyId}/feature-diagnostics`, payload, {
      silent: true,
    });
  }

  minedFeatures(q: MinedFeatureQuery = {}): Observable<ResponseData<MinedFeature[]>> {
    return this.api.get(
      `${BASE}/mined-features${query({ symbol: q.symbol, timeframe: q.timeframe, status: q.status, take: q.take })}`,
      { silent: true },
    );
  }

  /** Copies a mined feature into a study draft (verified Pine translation, else a frozen native feature). */
  copyMinedFeature(
    featureId: number,
    body: CopyMinedFeatureRequest,
  ): Observable<ResponseData<CopiedMinedFeature>> {
    return this.api.post(`${BASE}/mined-features/${featureId}/copy-as-draft`, body, {
      silent: true,
    });
  }

  /** W11c: the study's stored diagnostics and target previews (summaries, newest first; no bytes). */
  inspections(
    studyId: number,
    q: { kind?: InspectionKind | null; currentPage?: number; itemCountPerPage?: number } = {},
  ): Observable<ResponseData<PagedData<ResearchInspectionSummary>>> {
    return this.api.get(
      `${BASE}/studies/${studyId}/inspections${query({ kind: q.kind, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  /** W11c: one stored answer, SHA-256 verified by the engine (a mismatch is refused). */
  inspection(id: number): Observable<ResponseData<ResearchInspection>> {
    return this.api.get(`${BASE}/inspections/${id}`, { silent: true });
  }

  targetCatalog(): Observable<ResponseData<TargetCatalog>> {
    return this.api.get(`${BASE}/target-catalog`, { silent: true });
  }

  targetPreview(
    studyId: number,
    body: TargetPreviewRequest,
  ): Observable<ResponseData<TargetPreview>> {
    const payload: Record<string, unknown> = {
      studyJson: body.studyJson,
      featureSource: body.featureSource,
    };
    if (body.symbol) payload['symbol'] = body.symbol;
    if (body.fromUtc) payload['fromUtc'] = body.fromUtc;
    if (body.take != null) payload['take'] = body.take;
    if (body.maxPathBars != null) payload['maxPathBars'] = body.maxPathBars;
    if (body.draftVersion != null) payload['draftVersion'] = body.draftVersion;
    if (body.historyFromUtc) payload['historyFromUtc'] = body.historyFromUtc;
    if (body.dataFromUtc) payload['dataFromUtc'] = body.dataFromUtc;
    return this.api.post(`${BASE}/studies/${studyId}/target-preview`, payload, { silent: true });
  }

  /** Target-only draft save (`data` = the new draft version; a stale `draftVersion` is refused `-11`). */
  saveTarget(
    studyId: number,
    draftVersion: number,
    target: StudyTargetDoc,
  ): Observable<ResponseData<number>> {
    return this.api.put(
      `${BASE}/studies/${studyId}/draft/target`,
      { draftVersion, target },
      { silent: true },
    );
  }
}
