import type { DecisionSummaryTotals, RiPage, StopTotals } from '../types/ri-totals.types';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  DecisionSummaryQuery,
  PostReopenEvent,
  ReopenProcessResult,
  ResearchDecisionSummary,
  ResearchStop,
  ResearchStopSuite,
  ResearchStopSummary,
  ResearchStopTable,
  ResearchTimeline,
  StopListQuery,
  T14Readiness,
} from '../types/ri-stopping.types';
import { RI_BASE, riQuery } from './ri-api.service';

const SILENT = { silent: true } as const;

/**
 * RI-10 (engine `ResearchIntelligenceStoppingController`, feat/ri b7b089312): the eight stopping routes. Every read is
 * `intel.read` (a stop of a hidden investigation reads `-14` like a missing one, and is in no list or total); posting a
 * reopening event is `intel.admin` and is refused `-11` while `ResearchStoppingOptions:Enabled` is off.
 */
@Injectable({ providedIn: 'root' })
export class RiStoppingApiService {
  private readonly api = inject(ApiService);

  stops(q: StopListQuery = {}): Observable<ResponseData<RiPage<ResearchStopSummary, StopTotals>>> {
    return this.api.get(
      `${RI_BASE}/stops/list${riQuery({
        investigationId: q.investigationId,
        questionId: q.questionId,
        situation: q.situation,
        status: q.status,
        awaitingAuthority: q.awaitingAuthority,
        currentPage: q.currentPage ?? 1,
        itemCountPerPage: q.itemCountPerPage ?? 20,
      })}`,
      SILENT,
    );
  }

  stop(id: number): Observable<ResponseData<ResearchStop>> {
    return this.api.get(`${RI_BASE}/stops/${id}`, SILENT);
  }

  table(): Observable<ResponseData<ResearchStopTable>> {
    return this.api.get(`${RI_BASE}/stops/table`, SILENT);
  }

  postEvent(body: PostReopenEvent): Observable<ResponseData<ReopenProcessResult>> {
    return this.api.post(`${RI_BASE}/stops/events`, body, SILENT);
  }

  t14Readiness(): Observable<ResponseData<T14Readiness>> {
    return this.api.get(`${RI_BASE}/stops/t14/readiness`, SILENT);
  }

  suite(): Observable<ResponseData<ResearchStopSuite>> {
    return this.api.get(`${RI_BASE}/stop-benchmark/suite`, SILENT);
  }

  summaries(
    q: DecisionSummaryQuery = {},
  ): Observable<ResponseData<RiPage<ResearchDecisionSummary, DecisionSummaryTotals>>> {
    return this.api.get(
      `${RI_BASE}/decision-summaries/list${riQuery({
        investigationId: q.investigationId,
        subject: q.subject,
        currentOnly: q.currentOnly ?? true,
        currentPage: q.currentPage ?? 1,
        itemCountPerPage: q.itemCountPerPage ?? 20,
      })}`,
      SILENT,
    );
  }

  timeline(investigationId: number): Observable<ResponseData<ResearchTimeline>> {
    return this.api.get(`${RI_BASE}/investigations/${investigationId}/timeline`, SILENT);
  }
}
