import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import {
  LAB_BASE,
  LabApiService,
  labQuery,
} from '@features/research-studio/laboratory/services/lab-api.service';
import type { LabInvestigation } from '@features/research-studio/laboratory/types/lab.types';

import {
  resultsAttributionOf,
  resultsTrialOf,
  type ResultsAttribution,
  type ResultsTrial,
} from './results-model';

/** Trials are read 50 a page (the engine's ceiling). */
export const TRIALS_PAGE = 50;

type Raw = Record<string, unknown>;

function mapData<W, V>(f: (w: W) => V) {
  return map((r: ResponseData<W>): ResponseData<V> => ({
    ...r,
    data: (r && r.status !== false && r.data ? f(r.data) : null) as V,
  }));
}

/**
 * The Results tab's reads (all `lab.read`, all silent: the tab words every state itself). Attribution and trials are read
 * raw — the console's mapped views drop `symbol`, `timeframe`, `trialCount` and `tradeCount`, which the chart needs —
 * and the investigation through the laboratory's own `LabApiService`.
 */
@Injectable({ providedIn: 'root' })
export class ChartLabResultsApi {
  private readonly api = inject(ApiService);
  private readonly lab = inject(LabApiService);

  attribution(id: number): Observable<ResponseData<ResultsAttribution>> {
    return this.api
      .get<ResponseData<Raw>>(`${LAB_BASE}/attributions/${id}`, { silent: true })
      .pipe(mapData(resultsAttributionOf));
  }

  investigation(id: number): Observable<ResponseData<LabInvestigation>> {
    return this.lab.investigation(id);
  }

  trials(id: number, page = 1): Observable<ResponseData<PagedData<ResultsTrial>>> {
    return this.api
      .get<ResponseData<PagedData<Raw>>>(
        `${LAB_BASE}/investigations/${id}/trials` +
          labQuery({ currentPage: page, itemCountPerPage: TRIALS_PAGE }),
        { silent: true },
      )
      .pipe(
        mapData((p: PagedData<Raw>) => ({
          pager: p.pager,
          data: (p.data ?? []).map(resultsTrialOf),
        })),
      );
  }
}
