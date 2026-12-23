import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { piQuery } from '@features/portfolio-intelligence/services/pi-api.service';

import type {
  ChainQuery,
  CostReplayReport,
  CostReplayRequest,
  DecompositionQuery,
  DivergenceAnalysis,
  DivergenceQuery,
  ExecutionChain,
  ExecutionChainDetail,
  ExecutionDivergence,
  ExecutionDivergenceDetail,
  ExecutionHealthInput,
  ExecutionPassResult,
  ExecutionDivergenceTotals,
  ExecutionRoute,
  ExecutionRouteDetail,
  ExecutionRouteTotals,
  ExecutionStatus,
  PagedWithTotals,
  RouteQuery,
} from '../types/execution.types';

/** Base of the SX-5 routes (`api/v1/lascodia-trading-engine/execution-intelligence`). */
export const EXECUTION_BASE = '/execution-intelligence';
const SILENT = { silent: true } as const;

/**
 * SMX SX-5 Execution Intelligence (engine `ExecutionIntelligenceController`, feat/sx5 51ada99af). Every read is `smx.read`
 * (another organisation's id answers `-14`; `asOf` returns only what was known then). The decomposition and the cost
 * replay are computed on the fly and WRITE NOTHING — the replay is a POST under smx.read by design. Running the pass now
 * (`POST admin/analyse`) is `smx.admin` and is refused (`-11`) while the module is switched off.
 */
@Injectable({ providedIn: 'root' })
export class ExecutionApiService {
  private readonly api = inject(ApiService);

  status(): Observable<ResponseData<ExecutionStatus>> {
    return this.api.get(`${EXECUTION_BASE}/status`, SILENT);
  }

  chains(q: ChainQuery = {}): Observable<ResponseData<PagedData<ExecutionChain>>> {
    return this.api.get(
      `${EXECUTION_BASE}/chains/list` +
        piQuery({
          strategyId: q.strategyId,
          tradingAccountId: q.tradingAccountId,
          symbol: q.symbol,
          outcome: q.outcome,
          venue: q.venue,
          from: q.from,
          to: q.to,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  chain(
    orderId: number,
    asOf: string | null = null,
  ): Observable<ResponseData<ExecutionChainDetail>> {
    return this.api.get(`${EXECUTION_BASE}/chains/${orderId}` + piQuery({ asOf }), SILENT);
  }

  /** One chain REVISION by its row id (a divergence's `evidence.chainIds`), as known at `asOf`; `-14` if unknown then. */
  chainById(
    chainId: number,
    asOf: string | null = null,
  ): Observable<ResponseData<ExecutionChainDetail>> {
    return this.api.get(`${EXECUTION_BASE}/chains/by-id/${chainId}` + piQuery({ asOf }), SILENT);
  }

  divergences(
    q: DivergenceQuery = {},
  ): Observable<ResponseData<PagedWithTotals<ExecutionDivergence, ExecutionDivergenceTotals>>> {
    return this.api.get(
      `${EXECUTION_BASE}/divergences/list` +
        piQuery({
          strategyId: q.strategyId,
          symbol: q.symbol,
          classification: q.classification,
          latestOnly: q.latestOnly ?? null,
          venue: q.venue,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  divergence(id: number): Observable<ResponseData<ExecutionDivergenceDetail>> {
    return this.api.get(`${EXECUTION_BASE}/divergences/${id}`, SILENT);
  }

  routes(
    q: RouteQuery = {},
  ): Observable<ResponseData<PagedWithTotals<ExecutionRoute, ExecutionRouteTotals>>> {
    return this.api.get(
      `${EXECUTION_BASE}/routes/list` +
        piQuery({
          strategyId: q.strategyId,
          state: q.state,
          venue: q.venue,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** One route with its first and latest divergence (UX gaps 2026-12-23); `-14` when missing or resting on research hidden from you. */
  route(id: number): Observable<ResponseData<ExecutionRouteDetail>> {
    return this.api.get(`${EXECUTION_BASE}/routes/${id}`, SILENT);
  }

  decomposition(
    strategyId: number,
    q: DecompositionQuery,
  ): Observable<ResponseData<DivergenceAnalysis>> {
    return this.api.get(
      `${EXECUTION_BASE}/strategies/${strategyId}/decomposition` +
        piQuery({
          symbol: q.symbol,
          paper: q.paper ? true : null,
          from: q.from,
          to: q.to,
          asOf: q.asOf,
        }),
      SILENT,
    );
  }

  healthInput(
    strategyId: number,
    asOf: string | null = null,
  ): Observable<ResponseData<ExecutionHealthInput[]>> {
    return this.api.get(
      `${EXECUTION_BASE}/strategies/${strategyId}/health-input` + piQuery({ asOf }),
      SILENT,
    );
  }

  /** The cost-only diagnostic replay (a POST that writes nothing). */
  replay(body: CostReplayRequest): Observable<ResponseData<CostReplayReport>> {
    return this.api.post(`${EXECUTION_BASE}/replays/cost-assumptions`, body, SILENT);
  }

  /** Run the organisation's pass now (smx.admin). */
  analyse(): Observable<ResponseData<ExecutionPassResult>> {
    return this.api.post(`${EXECUTION_BASE}/admin/analyse`, {}, SILENT);
  }
}
