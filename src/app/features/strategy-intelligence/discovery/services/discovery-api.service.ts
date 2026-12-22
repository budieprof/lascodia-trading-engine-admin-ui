import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { piQuery } from '@features/portfolio-intelligence/services/pi-api.service';

import type {
  AdmissionQuery,
  ChargeQuery,
  DiscoveryAdmission,
  DiscoveryCharge,
  DiscoveryOutcome,
  DiscoveryQueueBudget,
  DiscoveryReopen,
  DiscoveryReport,
  DiscoveryReportSummary,
  DiscoveryRevisitCheck,
  DiscoveryStatus,
  OutcomeQuery,
  ReopenQuery,
  RevisitCheckQuery,
} from '../types/discovery.types';

/** Base of the SX-1 routes (`api/v1/lascodia-trading-engine/strategy-intelligence/discovery`). */
export const DISCOVERY_BASE = '/strategy-intelligence/discovery';
const SILENT = { silent: true } as const;

/**
 * SMX SX-1 discovery queues (engine `StrategyIntelligenceController`, feat/sx1 83b3a22ae): every read `smx.read`, the
 * revisit check is a read that writes nothing, regenerating a finished month's report `smx.admin`. `asOf` reads what was
 * known at that instant (the rows carry `knownAtUtc`). The split itself is changed on RI's `PUT policy` (`intel.mandate`).
 */
@Injectable({ providedIn: 'root' })
export class DiscoveryApiService {
  private readonly api = inject(ApiService);

  status(): Observable<ResponseData<DiscoveryStatus>> {
    return this.api.get(`${DISCOVERY_BASE}/status`, SILENT);
  }

  budgets(
    q: { period?: string | null; asOf?: string | null } = {},
  ): Observable<ResponseData<DiscoveryQueueBudget[]>> {
    return this.api.get(
      `${DISCOVERY_BASE}/budgets` + piQuery({ period: q.period, asOf: q.asOf }),
      SILENT,
    );
  }

  admissions(q: AdmissionQuery = {}): Observable<ResponseData<PagedData<DiscoveryAdmission>>> {
    return this.api.get(
      `${DISCOVERY_BASE}/admissions/list` +
        piQuery({
          queue: q.queue,
          decision: q.decision,
          period: q.period,
          wouldRefuse: q.wouldRefuse ?? null,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  admission(id: number): Observable<ResponseData<DiscoveryAdmission>> {
    return this.api.get(`${DISCOVERY_BASE}/admissions/${id}`, SILENT);
  }

  charges(q: ChargeQuery = {}): Observable<ResponseData<PagedData<DiscoveryCharge>>> {
    return this.api.get(
      `${DISCOVERY_BASE}/charges/list` +
        piQuery({
          queue: q.queue,
          sourceKind: q.sourceKind,
          period: q.period,
          investigationId: q.investigationId,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  outcomes(q: OutcomeQuery = {}): Observable<ResponseData<PagedData<DiscoveryOutcome>>> {
    return this.api.get(
      `${DISCOVERY_BASE}/outcomes/list` +
        piQuery({
          queue: q.queue,
          kind: q.kind,
          period: q.period,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  reopens(q: ReopenQuery = {}): Observable<ResponseData<PagedData<DiscoveryReopen>>> {
    return this.api.get(
      `${DISCOVERY_BASE}/reopens/list` +
        piQuery({
          decision: q.decision,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** What the Revisit admission rule would decide now (writes nothing). */
  revisitCheck(q: RevisitCheckQuery): Observable<ResponseData<DiscoveryRevisitCheck>> {
    return this.api.get(
      `${DISCOVERY_BASE}/revisits/check` +
        piQuery({
          priorInvestigationId: q.priorInvestigationId,
          control: q.control,
          correctedAssumption: q.correctedAssumption,
        }),
      SILENT,
    );
  }

  reports(
    q: AsOfQuery & { currentPage?: number; itemCountPerPage?: number } = {},
  ): Observable<ResponseData<PagedData<DiscoveryReportSummary>>> {
    return this.api.get(
      `${DISCOVERY_BASE}/reports/list` +
        piQuery({ asOf: q.asOf, currentPage: q.currentPage, itemCountPerPage: q.itemCountPerPage }),
      SILENT,
    );
  }

  report(id: number): Observable<ResponseData<DiscoveryReport>> {
    return this.api.get(`${DISCOVERY_BASE}/reports/${id}`, SILENT);
  }

  reportOfMonth(month: string, asOf?: string | null): Observable<ResponseData<DiscoveryReport>> {
    return this.api.get(`${DISCOVERY_BASE}/reports` + piQuery({ month, asOf }), SILENT);
  }

  currentReport(): Observable<ResponseData<DiscoveryReport>> {
    return this.api.get(`${DISCOVERY_BASE}/reports/current`, SILENT);
  }

  /** A finished month's report: a NEW version only when its content changed (smx.admin). */
  generate(month: string): Observable<ResponseData<DiscoveryReportSummary>> {
    return this.api.post(`${DISCOVERY_BASE}/reports/generate`, { month }, SILENT);
  }
}

type AsOfQuery = { asOf?: string | null };
