import type {
  CriticPassTotals,
  CriticResolutionTotals,
  DesignTotals,
  RiPage,
} from '../types/ri-totals.types';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  CriticPassQuery,
  CriticResolutionQuery,
  DesignListQuery,
  ResearchCriticPass,
  ResearchCriticResolution,
  ResearchDesign,
  ResearchDesignSuite,
  ResearchDesignSummary,
  ResearchObjectionRegister,
  StartDesignBenchmarkRun,
} from '../types/ri-design.types';
import { RI_BASE, riQuery } from './ri-api.service';

const SILENT = { silent: true } as const;

/**
 * RI-9 (engine `ResearchIntelligenceDesignController`, feat/ri 40d239e87): design records, Critic passes and critique
 * resolutions (`intel.read`; the engine's loop visibility hides an investigation of a sealed question or a private study
 * the viewer cannot read — a hidden detail is `-14` like a missing one), the design / critic benchmark suites (`intel.read`)
 * and queuing a benchmark run (`intel.admin`); the investigation's objection register (`intel.read`, b7b089312).
 */
@Injectable({ providedIn: 'root' })
export class RiDesignApiService {
  private readonly api = inject(ApiService);

  designs(
    q: DesignListQuery = {},
  ): Observable<ResponseData<RiPage<ResearchDesignSummary, DesignTotals>>> {
    return this.api.get(
      `${RI_BASE}/designs/list${riQuery({ investigationId: q.investigationId, status: q.status, key: q.key, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      SILENT,
    );
  }

  /** The investigation's objection register as the engine evaluates it (feat/ri b7b089312; `-14` = hidden or missing). */
  objections(investigationId: number): Observable<ResponseData<ResearchObjectionRegister>> {
    return this.api.get(`${RI_BASE}/investigations/${investigationId}/objections`, SILENT);
  }

  design(id: number): Observable<ResponseData<ResearchDesign>> {
    return this.api.get(`${RI_BASE}/designs/${id}`, SILENT);
  }

  criticPasses(
    q: CriticPassQuery = {},
  ): Observable<ResponseData<RiPage<ResearchCriticPass, CriticPassTotals>>> {
    return this.api.get(
      `${RI_BASE}/critic-passes/list${riQuery({ investigationId: q.investigationId, pass: q.pass, status: q.status, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      SILENT,
    );
  }

  criticPass(id: number): Observable<ResponseData<ResearchCriticPass>> {
    return this.api.get(`${RI_BASE}/critic-passes/${id}`, SILENT);
  }

  criticResolutions(
    q: CriticResolutionQuery = {},
  ): Observable<ResponseData<RiPage<ResearchCriticResolution, CriticResolutionTotals>>> {
    return this.api.get(
      `${RI_BASE}/critic-resolutions/list${riQuery({ investigationId: q.investigationId, disposition: q.disposition, currentPage: q.currentPage ?? 1, itemCountPerPage: q.itemCountPerPage ?? 20 })}`,
      SILENT,
    );
  }

  criticResolution(id: number): Observable<ResponseData<ResearchCriticResolution>> {
    return this.api.get(`${RI_BASE}/critic-resolutions/${id}`, SILENT);
  }

  suites(): Observable<ResponseData<ResearchDesignSuite[]>> {
    return this.api.get(`${RI_BASE}/design-benchmark/suites`, SILENT);
  }

  /** intel.admin: queue a design / critic benchmark run (a real-model run is charged to a mandate). Runs list under `benchmark/runs`. */
  startRun(body: StartDesignBenchmarkRun): Observable<ResponseData<number>> {
    return this.api.post(`${RI_BASE}/design-benchmark/runs`, body, SILENT);
  }
}
