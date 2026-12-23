import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { piQuery } from '@features/portfolio-intelligence/services/pi-api.service';

import type {
  AskInvestigationRequest,
  InvestigationQuery,
  StrategyInvestigation,
  StrategyInvestigationTotals,
  StrategyTimeline,
} from '../types/investigation.types';

/** Base of the SX-6 routes (`api/v1/lascodia-trading-engine/strategy-intelligence`). */
export const INVESTIGATION_BASE = '/strategy-intelligence';
const SILENT = { silent: true } as const;

/**
 * SMX SX-6 cross-capability investigations (engine `StrategyInvestigationController`, feat/ri 9326a5566). Reads are
 * `smx.read` and answer "as of" a date; an investigation built on research hidden from the viewer answers `-14` exactly like
 * a missing one (and is in no list or total). Asking (`POST investigations`) is `smx.manage`: the strategy and free text
 * only — the question never decides; `-11` while the feature or the organisation's Strategy Intelligence is off, `-14` for an
 * unknown strategy; the same decision-relevant inputs return the stored decision. SMX proposes, never applies: nothing here
 * touches an order, a size or a strategy's lifecycle.
 */
@Injectable({ providedIn: 'root' })
export class InvestigationApiService {
  private readonly api = inject(ApiService);

  /** The page with `totals` over the whole filtered set (engine 52637aa35; absent on an older engine). */
  investigations(
    q: InvestigationQuery = {},
  ): Observable<
    ResponseData<PagedData<StrategyInvestigation> & { totals?: StrategyInvestigationTotals | null }>
  > {
    return this.api.get(
      `${INVESTIGATION_BASE}/investigations/list` +
        piQuery({
          strategyId: q.strategyId,
          cause: q.cause,
          state: q.state,
          researchInvestigationId: q.researchInvestigationId,
          portfolioComparisonId: q.portfolioComparisonId,
          portfolioDivergenceId: q.portfolioDivergenceId,
          asOf: q.asOf,
          currentPage: q.currentPage ?? 1,
          itemCountPerPage: Math.min(q.itemCountPerPage ?? 50, 200),
        }),
      SILENT,
    );
  }

  investigation(
    id: number,
    asOf: string | null = null,
  ): Observable<ResponseData<StrategyInvestigation>> {
    return this.api.get(`${INVESTIGATION_BASE}/investigations/${id}` + piQuery({ asOf }), SILENT);
  }

  investigationTimeline(
    id: number,
    asOf: string | null = null,
  ): Observable<ResponseData<StrategyTimeline>> {
    return this.api.get(
      `${INVESTIGATION_BASE}/investigations/${id}/timeline` + piQuery({ asOf }),
      SILENT,
    );
  }

  strategyTimeline(
    strategyId: number,
    asOf: string | null = null,
  ): Observable<ResponseData<StrategyTimeline>> {
    return this.api.get(
      `${INVESTIGATION_BASE}/strategies/${strategyId}/timeline` + piQuery({ asOf }),
      SILENT,
    );
  }

  ask(body: AskInvestigationRequest): Observable<ResponseData<StrategyInvestigation>> {
    return this.api.post(`${INVESTIGATION_BASE}/investigations`, body, SILENT);
  }
}
