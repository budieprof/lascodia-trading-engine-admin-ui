import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { PagedData, ResponseData } from '@core/api/api.types';
import { piQuery } from '@features/portfolio-intelligence/services/pi-api.service';

import type {
  AddRegimeInterpretationRequest,
  ComparisonQuery,
  DeclineQuery,
  DetectorErrorQuery,
  MarketIntelligenceStatus,
  QueueRegimeComparisonRequest,
  RecordQuery,
  RegimeComparison,
  RegimeConsumer,
  RegimeDeclineFlag,
  RegimeDeclineTotals,
  RegimeDetectorError,
  RegimeRecord,
  RegimeVersionSummary,
} from '../types/market.types';

/** Base of the SX-2 routes (`api/v1/lascodia-trading-engine/market-intelligence`). */
export const MARKET_BASE = '/market-intelligence';
const SILENT = { silent: true } as const;

/**
 * SMX SX-2 Market Intelligence (engine `MarketIntelligenceController`): 13 routes, one method each. Every read is
 * `smx.read` in the caller's tenant scope (`-14` = missing, another organisation's, or recorded after `asOf`); the two
 * writes are `smx.manage` and take an `idempotencyKey` (gap G4: the pages make one per dialog / form open, so a retry
 * answers the first write).
 *
 * Every read takes `asOf` (gap G2 closed 2026-12-23: declines and comparisons too — a comparison not finished then reads
 * Queued / Running). Realtime: `smxMarketActivity` (gap G1, `market-activity.service.ts`) tickles the open page.
 *
 * Switched off is HTTP 503 with `responseCode: "-503"` on `POST regime-comparisons` (gap G5; the Studio convention).
 * `-403` / HTTP 403 is a refusal (missing `smx.manage`). Use `queueFailure()` (model/market-logic.ts) for both.
 */
@Injectable({ providedIn: 'root' })
export class MarketApiService {
  private readonly api = inject(ApiService);

  /** #1 `GET status`. */
  status(): Observable<ResponseData<MarketIntelligenceStatus>> {
    return this.api.get(`${MARKET_BASE}/status`, SILENT);
  }

  /** #2 `GET consumers?days` (engine default 7, clamped 1..365): every registered key, 0 when unused. */
  consumers(days: number | null = null): Observable<ResponseData<RegimeConsumer[]>> {
    return this.api.get(`${MARKET_BASE}/consumers` + piQuery({ days }), SILENT);
  }

  /** #3 `GET regime-records/list` (default window: the last 7 days by `AtUtc`; newest first). */
  records(q: RecordQuery = {}): Observable<ResponseData<PagedData<RegimeRecord>>> {
    return this.api.get(
      `${MARKET_BASE}/regime-records/list` +
        piQuery({
          symbol: q.symbol,
          timeframe: q.timeframe,
          strategyId: q.strategyId,
          modelId: q.modelId,
          consumer: q.consumer,
          classifierVersion: q.classifierVersion,
          classificationKey: q.classificationKey,
          tradingAccountId: q.tradingAccountId,
          tradeSignalId: q.tradeSignalId,
          regime: q.regime,
          from: q.from,
          to: q.to,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** #4 `GET regime-records/{id}?asOf`. */
  record(id: number, asOf: string | null = null): Observable<ResponseData<RegimeRecord>> {
    return this.api.get(`${MARKET_BASE}/regime-records/${id}` + piQuery({ asOf }), SILENT);
  }

  /** #5 `POST regime-records/{id}/interpretations` (smx.manage) → the new interpretation id. Append-only. */
  addInterpretation(
    id: number,
    body: AddRegimeInterpretationRequest,
  ): Observable<ResponseData<number>> {
    return this.api.post(`${MARKET_BASE}/regime-records/${id}/interpretations`, body, SILENT);
  }

  /** #6 `GET detector-errors/list` (default window: the last 30 days by `WindowFromUtc`; newest first). */
  detectorErrors(
    q: DetectorErrorQuery = {},
  ): Observable<ResponseData<PagedData<RegimeDetectorError>>> {
    return this.api.get(
      `${MARKET_BASE}/detector-errors/list` +
        piQuery({
          classifierVersion: q.classifierVersion,
          symbol: q.symbol,
          errorsOnly: q.errorsOnly ? true : null,
          classificationKey: q.classificationKey,
          regime: q.regime,
          realised: q.realised,
          tradingAccountId: q.tradingAccountId,
          tradeSignalId: q.tradeSignalId,
          strategyId: q.strategyId,
          from: q.from,
          to: q.to,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** #7 `GET classifier-versions?asOf` (not paged, ordered by first seen). */
  classifierVersions(asOf: string | null = null): Observable<ResponseData<RegimeVersionSummary[]>> {
    return this.api.get(`${MARKET_BASE}/classifier-versions` + piQuery({ asOf }), SILENT);
  }

  /** #8 `GET decline-flags/list?asOf` (engine default page size 20; no date window). */
  declines(q: DeclineQuery = {}): Observable<ResponseData<PagedData<RegimeDeclineFlag>>> {
    return this.api.get(
      `${MARKET_BASE}/decline-flags/list` +
        piQuery({
          strategyId: q.strategyId,
          diagnosis: q.diagnosis,
          versionChangeOnly: q.versionChangeOnly ? true : null,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** #8b `GET decline-flags/totals?strategyId&versionChangeOnly&asOf` — per diagnosis, zeros kept (no page counting). */
  declineTotals(
    q: Pick<DeclineQuery, 'strategyId' | 'versionChangeOnly' | 'asOf'> = {},
  ): Observable<ResponseData<RegimeDeclineTotals>> {
    return this.api.get(
      `${MARKET_BASE}/decline-flags/totals` +
        piQuery({
          strategyId: q.strategyId,
          versionChangeOnly: q.versionChangeOnly ? true : null,
          asOf: q.asOf,
        }),
      SILENT,
    );
  }

  /** #9 `GET decline-flags/{id}?asOf` (`-14` when written after `asOf`). */
  decline(id: number, asOf: string | null = null): Observable<ResponseData<RegimeDeclineFlag>> {
    return this.api.get(`${MARKET_BASE}/decline-flags/${id}` + piQuery({ asOf }), SILENT);
  }

  /** #10 `POST regime-comparisons` (smx.manage) → the comparison id (Queued). HTTP 503 / `-503` = switched off. */
  queueComparison(body: QueueRegimeComparisonRequest): Observable<ResponseData<number>> {
    return this.api.post(`${MARKET_BASE}/regime-comparisons`, body, SILENT);
  }

  /** #11 `GET regime-comparisons/list?asOf` (engine default page size 20; `result` is always null here). */
  comparisons(q: ComparisonQuery = {}): Observable<ResponseData<PagedData<RegimeComparison>>> {
    return this.api.get(
      `${MARKET_BASE}/regime-comparisons/list` +
        piQuery({
          tradingAccountId: q.tradingAccountId,
          strategyId: q.strategyId,
          portfolioBacktestRunId: q.portfolioBacktestRunId,
          status: q.status,
          asOf: q.asOf,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** #12 `GET regime-comparisons/{id}?asOf` with `result` and the named `members`. */
  comparison(id: number, asOf: string | null = null): Observable<ResponseData<RegimeComparison>> {
    return this.api.get(`${MARKET_BASE}/regime-comparisons/${id}` + piQuery({ asOf }), SILENT);
  }
}
