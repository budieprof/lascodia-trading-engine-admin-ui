import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  BenchmarkResultsQuery,
  CommissionListQuery,
  CommissionOutcome,
  CommissionRequest,
  ObservationQuery,
  PortfolioBenchmarkCaseResult,
  PortfolioBenchmarkRunDto,
  PortfolioBenchmarkSuiteDto,
  PortfolioCommissionDto,
  PortfolioObservationDto,
  PortfolioProposalDto,
  ProposalListQuery,
  QueueBenchmarkRunRequest,
} from '../types/pi-investigate.types';
import type { PortfolioListPage } from '../types/pi.types';
import { PI_BASE, piQuery } from './pi-api.service';

const SILENT = { silent: true } as const;

/**
 * PI-4 "Investigate" (engine `PortfolioCommissionController`, feat/pi4 2be6cf64b). Reads `portfolio.read`; commissioning
 * an observation `portfolio.manage`; queueing a benchmark run `portfolio.admin` (it may spend model budget). Silent: the
 * page shows the engine's words in place. A plain 404 (an engine without PI-4) is "not available yet".
 */
@Injectable({ providedIn: 'root' })
export class PiInvestigateApiService {
  private readonly api = inject(ApiService);

  observations(q: ObservationQuery = {}): Observable<ResponseData<PortfolioObservationDto[]>> {
    return this.api.get(
      `${PI_BASE}/observations` +
        piQuery({
          tradingAccountId: q.tradingAccountId,
          portfolioBacktestRunId: q.portfolioBacktestRunId,
        }),
      SILENT,
    );
  }

  commission(body: CommissionRequest): Observable<ResponseData<CommissionOutcome>> {
    return this.api.post(`${PI_BASE}/commissions`, body, SILENT);
  }

  commissions(
    q: CommissionListQuery = {},
  ): Observable<ResponseData<PortfolioListPage<PortfolioCommissionDto>>> {
    return this.api.get(
      `${PI_BASE}/commissions/list` +
        piQuery({
          accountId: q.accountId,
          status: q.status,
          kind: q.kind,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  commissionDetail(id: number): Observable<ResponseData<PortfolioCommissionDto>> {
    return this.api.get(`${PI_BASE}/commissions/${id}`, SILENT);
  }

  proposals(
    q: ProposalListQuery = {},
  ): Observable<ResponseData<PortfolioListPage<PortfolioProposalDto>>> {
    return this.api.get(
      `${PI_BASE}/proposals/list` +
        piQuery({
          comparisonId: q.comparisonId,
          investigationId: q.investigationId,
          commissionId: q.commissionId,
          status: q.status,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  proposal(id: number): Observable<ResponseData<PortfolioProposalDto>> {
    return this.api.get(`${PI_BASE}/proposals/${id}`, SILENT);
  }

  suite(): Observable<ResponseData<PortfolioBenchmarkSuiteDto>> {
    return this.api.get(`${PI_BASE}/benchmark/suite`, SILENT);
  }

  runs(
    currentPage = 1,
    itemCountPerPage = 20,
  ): Observable<ResponseData<PagedData<PortfolioBenchmarkRunDto>>> {
    return this.api.get(
      `${PI_BASE}/benchmark/runs` + piQuery({ currentPage, itemCountPerPage }),
      SILENT,
    );
  }

  run(id: number): Observable<ResponseData<PortfolioBenchmarkRunDto>> {
    return this.api.get(`${PI_BASE}/benchmark/runs/${id}`, SILENT);
  }

  /** Per-case results of a run (outcome for every viewer; expectation for people; inputs only for a retired case read by a person). */
  results(
    id: number,
    q: BenchmarkResultsQuery = {},
  ): Observable<ResponseData<PagedData<PortfolioBenchmarkCaseResult>>> {
    return this.api.get(
      `${PI_BASE}/benchmark/runs/${id}/results` +
        piQuery({
          passed: q.passed === null || q.passed === undefined ? null : q.passed,
          family: q.family,
          variant: q.variant,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** portfolio.admin; `idempotencyKey` (once per dialog): a double submit queues ONE run and the replay answers its id. */
  queueRun(body: QueueBenchmarkRunRequest): Observable<ResponseData<number>> {
    return this.api.post(`${PI_BASE}/benchmark/runs`, body, SILENT);
  }
}
