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
  RegimeDetectorError,
  RegimeRecord,
  RegimeVersionSummary,
} from '../types/market.types';

/** Base of the SX-2 routes (`api/v1/lascodia-trading-engine/market-intelligence`). */
export const MARKET_BASE = '/market-intelligence';
const SILENT = { silent: true } as const;

/**
 * SMX SX-2 Market Intelligence (engine `MarketIntelligenceController`): 12 routes, one method each. Every read is
 * `smx.read` in the caller's tenant scope (`-14` = missing, another organisation's, or recorded after `asOf`); the two
 * writes are `smx.manage` and take NO idempotency key (engine gap G4 — the pages disable confirm while in flight).
 *
 * `asOf` is accepted ONLY by the records, the record, the detector errors and the classifier versions; the decline and
 * comparison routes ignore it (engine gap G2), so these methods do not take one. There is NO SX-2 realtime event (gap
 * G1): pages read on open and on Refresh; comparisons poll while Queued / Running (`market-poll.ts`).
 *
 * TRAP: `POST regime-comparisons` answers `-403` when the organisation's switch is off — that is "switched off", NOT a
 * missing permission (a missing `smx.manage` is HTTP 403). Use `queueFailure()` (model/market-logic.ts) for it.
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
  classifierVersions(
    asOf: string | null = null,
  ): Observable<ResponseData<RegimeVersionSummary[]>> {
    return this.api.get(`${MARKET_BASE}/classifier-versions` + piQuery({ asOf }), SILENT);
  }

  /** #8 `GET decline-flags/list` (engine default page size 20; NO as-of, NO date window). */
  declines(q: DeclineQuery = {}): Observable<ResponseData<PagedData<RegimeDeclineFlag>>> {
    return this.api.get(
      `${MARKET_BASE}/decline-flags/list` +
        piQuery({
          strategyId: q.strategyId,
          diagnosis: q.diagnosis,
          versionChangeOnly: q.versionChangeOnly ? true : null,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** #9 `GET decline-flags/{id}` (no as-of). */
  decline(id: number): Observable<ResponseData<RegimeDeclineFlag>> {
    return this.api.get(`${MARKET_BASE}/decline-flags/${id}`, SILENT);
  }

  /** #10 `POST regime-comparisons` (smx.manage) → the comparison id (Queued). `-403` = switched off (see above). */
  queueComparison(body: QueueRegimeComparisonRequest): Observable<ResponseData<number>> {
    return this.api.post(`${MARKET_BASE}/regime-comparisons`, body, SILENT);
  }

  /** #11 `GET regime-comparisons/list` (engine default page size 20; no as-of; `result` is always null here). */
  comparisons(q: ComparisonQuery = {}): Observable<ResponseData<PagedData<RegimeComparison>>> {
    return this.api.get(
      `${MARKET_BASE}/regime-comparisons/list` +
        piQuery({
          tradingAccountId: q.tradingAccountId,
          strategyId: q.strategyId,
          status: q.status,
          currentPage: q.currentPage,
          itemCountPerPage: q.itemCountPerPage,
        }),
      SILENT,
    );
  }

  /** #12 `GET regime-comparisons/{id}` (no as-of) with `result`. */
  comparison(id: number): Observable<ResponseData<RegimeComparison>> {
    return this.api.get(`${MARKET_BASE}/regime-comparisons/${id}`, SILENT);
  }
}
