import { Injectable, inject } from '@angular/core';
import type { ComparisonExportPage } from '../types/pi-compare.types';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';

import type {
  ComparisonListQuery,
  DivergenceQuery,
  PortfolioAttributionDto,
  PortfolioComparisonDto,
  PortfolioDivergenceDto,
  QueueComparisonRequest,
} from '../types/pi-compare.types';
import type {
  AccountCostModelView,
  AccountObjectiveView,
  AccountOpportunitiesDto,
  AccountReconciliationDto,
  AccountRuleSetView,
  AccountRulesDto,
  AccountTimelineView,
  OpportunityStage,
  PiPauseRequest,
  PortfolioAccountSummaryDto,
  PortfolioIntelligencePauseStatusDto,
  PortfolioIntelligenceStatusDto,
  PortfolioListPage,
  PortfolioStatisticDto,
  StatisticListQuery,
  UpdateAccountObjectiveRequest,
} from '../types/pi.types';

/** Base of every Portfolio Intelligence route (`api/v1/lascodia-trading-engine/portfolio-intelligence`). */
export const PI_BASE = '/portfolio-intelligence';

/** Query string from defined, non-empty values (engine `[FromQuery]` binding: flat parameters, camelCase). */
export function piQuery(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

const SILENT = { silent: true } as const;

/**
 * PI-1 "Explain" (engine `PortfolioIntelligenceController`, feat/ri d9b92af83): objectives and rule sets, the account
 * timeline, the opportunity stream, the per-account cost model, reconciliation, statistics and the admin status. Reads
 * `portfolio.read`; the optional objective / rules edit `portfolio.manage`; the status `portfolio.admin`. Every call is
 * silent: the page shows the engine's own words in place (no toast over the page).
 */
@Injectable({ providedIn: 'root' })
export class PiApiService {
  private readonly api = inject(ApiService);

  private account(id: number, rest: string): string {
    return `${PI_BASE}/accounts/${id}/${rest}`;
  }

  objective(accountId: number): Observable<ResponseData<AccountObjectiveView>> {
    return this.api.get(this.account(accountId, 'objective'), SILENT);
  }

  objectiveHistory(accountId: number): Observable<ResponseData<AccountObjectiveView[]>> {
    return this.api.get(this.account(accountId, 'objective/history'), SILENT);
  }

  /** Optional human edit (portfolio.manage): the next version; `-409` on a stale `expectedVersion`. */
  updateObjective(
    accountId: number,
    body: UpdateAccountObjectiveRequest,
  ): Observable<ResponseData<AccountObjectiveView>> {
    return this.api.put(this.account(accountId, 'objective'), body, SILENT);
  }

  rules(accountId: number): Observable<ResponseData<AccountRulesDto>> {
    return this.api.get(this.account(accountId, 'rules'), SILENT);
  }

  /** Not offered by the console yet (the plan's edit is the objective); kept typed for the contract. */
  updateRules(
    accountId: number,
    body: { rules: unknown; clockZoneId: string; reason: string | null; expectedVersion: number },
  ): Observable<ResponseData<AccountRuleSetView>> {
    return this.api.put(this.account(accountId, 'rules'), body, SILENT);
  }

  timeline(
    accountId: number,
    window: { from?: string | null; to?: string | null } = {},
  ): Observable<ResponseData<AccountTimelineView>> {
    return this.api.get(
      this.account(accountId, 'timeline') + piQuery({ from: window.from, to: window.to }),
      SILENT,
    );
  }

  opportunities(
    accountId: number,
    q: {
      from?: string | null;
      to?: string | null;
      stage?: OpportunityStage | null;
      limit?: number;
    },
  ): Observable<ResponseData<AccountOpportunitiesDto>> {
    return this.api.get(
      this.account(accountId, 'opportunities') +
        piQuery({ from: q.from, to: q.to, stage: q.stage, limit: q.limit }),
      SILENT,
    );
  }

  costModel(accountId: number): Observable<ResponseData<AccountCostModelView>> {
    return this.api.get(this.account(accountId, 'cost-model'), SILENT);
  }

  /** The stored reconciliation, or (`fresh` / a window) one computed now — read-only on the engine. */
  reconciliation(
    accountId: number,
    q: { fresh?: boolean; from?: string | null; to?: string | null } = {},
  ): Observable<ResponseData<AccountReconciliationDto>> {
    return this.api.get(
      this.account(accountId, 'reconciliation') +
        piQuery({ fresh: q.fresh ? true : null, from: q.from, to: q.to }),
      SILENT,
    );
  }

  statistic(id: number): Observable<ResponseData<PortfolioStatisticDto>> {
    return this.api.get(`${PI_BASE}/statistics/${id}`, SILENT);
  }

  /**
   * Statistics of an account and / or a comparison (`GET statistics/list`, portfolio.read; contract §3), newest
   * `computedAtUtc` first — what the Accounts page, the comparison page and the statistic page's "compare with" list.
   */
  statistics(
    q: StatisticListQuery,
  ): Observable<ResponseData<PortfolioListPage<PortfolioStatisticDto>>> {
    return this.api.get(
      `${PI_BASE}/statistics/list` +
        piQuery({
          accountId: q.accountId,
          comparisonId: q.comparisonId,
          name: q.name,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** Every account as PI knows it (`GET accounts/summary`, portfolio.read — no accounts.read needed; contract §2). */
  accountsSummary(
    q: { currentPage?: number; itemCountPerPage?: number } = {},
  ): Observable<ResponseData<PortfolioListPage<PortfolioAccountSummaryDto>>> {
    return this.api.get(
      `${PI_BASE}/accounts/summary` +
        piQuery({ currentPage: q.currentPage, itemCountPerPage: q.itemCountPerPage }),
      SILENT,
    );
  }

  /**
   * The effective pause for the shell banner (`GET pause-status`, portfolio.read; contract §1). An older engine without
   * the route answers a plain 404 — the banner then shows nothing.
   */
  pauseStatus(): Observable<ResponseData<PortfolioIntelligencePauseStatusDto>> {
    return this.api.get(`${PI_BASE}/pause-status`, SILENT);
  }

  status(): Observable<ResponseData<PortfolioIntelligenceStatusDto>> {
    return this.api.get(`${PI_BASE}/admin/status`, SILENT);
  }

  /**
   * Pause or resume the organisation's Portfolio Intelligence work (engine `POST admin/pause|resume`, `portfolio.admin`;
   * `scope: 'global'` = platform-wide, House only; pushed as `admin.paused` / `admin.resumed`). Answers the status DTO.
   * An OLDER engine build without the routes answers a plain 404 (mixed-version rollout), which the admin page words as
   * "not available yet" rather than an error.
   */
  setPause(
    pause: boolean,
    body: PiPauseRequest,
  ): Observable<ResponseData<PortfolioIntelligenceStatusDto>> {
    return this.api.post(`${PI_BASE}/admin/${pause ? 'pause' : 'resume'}`, body, SILENT);
  }
}

/**
 * PI-2 "Compare" (engine `PortfolioComparisonsController`, feat/ri 7e32901e7, PI-2 final): queue a comparison (portfolio.manage)
 * and read comparisons, their divergences and attribution (portfolio.read). An older engine build without these routes
 * answers a plain 404 with no envelope — `model/pi-availability.ts` reads that as "not available yet", never as an error.
 */
@Injectable({ providedIn: 'root' })
export class PiCompareApiService {
  private readonly api = inject(ApiService);

  /** `status` may be a comma list (`Queued,Running`); `totals.byStatus` / `totals.flags.stale` count the filtered list. */
  list(
    q: ComparisonListQuery = {},
  ): Observable<ResponseData<PortfolioListPage<PortfolioComparisonDto>>> {
    return this.api.get(
      `${PI_BASE}/comparisons/list` +
        piQuery({
          accountId: q.accountId,
          strategyId: q.strategyId,
          status: q.status,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  get(id: number): Observable<ResponseData<PortfolioComparisonDto>> {
    return this.api.get(`${PI_BASE}/comparisons/${id}`, SILENT);
  }

  divergences(
    id: number,
    q: DivergenceQuery = {},
  ): Observable<ResponseData<PagedData<PortfolioDivergenceDto>>> {
    return this.api.get(
      `${PI_BASE}/comparisons/${id}/divergences` +
        piQuery({
          alternativeId: q.alternativeId,
          baselineAlternativeId: q.baselineAlternativeId,
          firstOnly: q.firstOnly ? true : null,
          kind: q.kind,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** One page (≤ 200 rows) of the comparison export — decisions, divergences and fills with their origin, in a fixed order. */
  exportPage(
    id: number,
    section: string | null,
    currentPage: number,
    itemCountPerPage = 200,
  ): Observable<ResponseData<ComparisonExportPage>> {
    return this.api.get(
      `${PI_BASE}/comparisons/${id}/export` + piQuery({ section, currentPage, itemCountPerPage }),
      SILENT,
    );
  }

  attribution(id: number): Observable<ResponseData<PortfolioAttributionDto[]>> {
    return this.api.get(`${PI_BASE}/comparisons/${id}/attribution`, SILENT);
  }

  queue(body: QueueComparisonRequest): Observable<ResponseData<number>> {
    return this.api.post(`${PI_BASE}/comparisons`, body, SILENT);
  }
}
