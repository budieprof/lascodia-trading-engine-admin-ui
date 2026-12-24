import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  BenchmarkResultsQuery,
  DescriptorBackfillResult,
  DescriptorsQuery,
  RelatedQuery,
  RelatedWorkResult,
  ResearchBenchmarkResult,
  ResearchBenchmarkRun,
  ResearchBenchmarkSuite,
  ResearchDescriptor,
  ResearchDescriptorSummary,
  ResearchSealedItem,
  SetSealRequest,
  StartBenchmarkRunRequest,
} from '../types/ri-judgment.types';
import { RI_BASE, riQuery } from './ri-api.service';

/**
 * RI-8 judgment (engine `ResearchIntelligenceJudgmentController`, feat/ri): experiment descriptors, related work, the
 * decision benchmark and evaluation sealing. Reads `intel.read` (sealed records are removed by the engine before retrieval
 * unless the PERSON holds intel.admin, who sees them marked); the backfill, starting a benchmark run and sealing
 * `intel.admin`. Every call is silent: the pages show the engine's own words in place.
 */
@Injectable({ providedIn: 'root' })
export class RiJudgmentApiService {
  private readonly api = inject(ApiService);

  descriptors(
    q: DescriptorsQuery = {},
  ): Observable<ResponseData<PagedData<ResearchDescriptorSummary>>> {
    return this.api.get(
      `${RI_BASE}/descriptors/list${riQuery({
        sourceKind: q.sourceKind,
        status: q.status,
        search: q.search,
        currentOnly: q.currentOnly ?? true,
        currentPage: q.currentPage ?? 1,
        itemCountPerPage: q.itemCountPerPage ?? 20,
      })}`,
      { silent: true },
    );
  }

  descriptor(id: number): Observable<ResponseData<ResearchDescriptor>> {
    return this.api.get(`${RI_BASE}/descriptors/${id}`, { silent: true });
  }

  backfillDescriptors(): Observable<ResponseData<DescriptorBackfillResult>> {
    return this.api.post(`${RI_BASE}/descriptors/backfill`, {}, { silent: true });
  }

  related(q: RelatedQuery): Observable<ResponseData<RelatedWorkResult>> {
    return this.api.get(
      `${RI_BASE}/related${riQuery({
        q: q.q,
        subjectKind: q.subjectKind,
        subjectId: q.subjectId,
        take: q.take ?? 10,
      })}`,
      { silent: true },
    );
  }

  benchmarkSuites(): Observable<ResponseData<ResearchBenchmarkSuite[]>> {
    return this.api.get(`${RI_BASE}/benchmark/suites`, { silent: true });
  }

  benchmarkRuns(
    q: {
      /** Engine gaps/ri: one suite's runs (`suiteKey`), optionally one version, optionally one status. */
      suite?: string | null;
      suiteVersion?: number | null;
      status?: string | null;
      currentPage?: number;
      itemCountPerPage?: number;
    } = {},
  ): Observable<ResponseData<PagedData<ResearchBenchmarkRun>>> {
    return this.api.get(
      `${RI_BASE}/benchmark/runs/list${riQuery({ suite: q.suite, suiteVersion: q.suiteVersion, status: q.status, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      { silent: true },
    );
  }

  benchmarkRun(id: number): Observable<ResponseData<ResearchBenchmarkRun>> {
    return this.api.get(`${RI_BASE}/benchmark/runs/${id}`, { silent: true });
  }

  benchmarkResults(
    id: number,
    q: BenchmarkResultsQuery = {},
  ): Observable<ResponseData<PagedData<ResearchBenchmarkResult>>> {
    return this.api.get(
      `${RI_BASE}/benchmark/runs/${id}/results${riQuery({
        passed: q.passed,
        variant: q.variant,
        currentPage: q.currentPage ?? 1,
        itemCountPerPage: q.itemCountPerPage ?? 50,
      })}`,
      { silent: true },
    );
  }

  startBenchmarkRun(body: StartBenchmarkRunRequest): Observable<ResponseData<number>> {
    return this.api.post(`${RI_BASE}/benchmark/runs`, body, { silent: true });
  }

  sealed(kind?: string | null): Observable<ResponseData<ResearchSealedItem[]>> {
    return this.api.get(`${RI_BASE}/sealing/list${riQuery({ kind })}`, { silent: true });
  }

  /** Seal (`true`) or unseal one record; the answer is how many rows changed (a question seals its findings and descriptors). */
  setSeal(seal: boolean, body: SetSealRequest): Observable<ResponseData<number>> {
    return this.api.post(`${RI_BASE}/sealing/${seal ? 'seal' : 'unseal'}`, body, { silent: true });
  }
}
