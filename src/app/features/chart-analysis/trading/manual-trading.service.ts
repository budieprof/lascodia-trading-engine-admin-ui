import { Injectable, inject } from '@angular/core';
import { defer, from, of, switchMap, type Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';
import { appStorage } from '@core/storage/app-storage';
import { sha256Hex } from '@features/scripting/shared/sha256';

import type {
  EaCommandStatus,
  ManualTradePreview,
  ManualTradeRequest,
  ManualTradeResult,
  OcoCreateRequest,
  OcoCreateResult,
  OcoGroup,
  OrderEntryMovePreview,
  PositionChangePreview,
} from './manual-trading.types';

const UNKNOWN_OUTCOME =
  'Submission outcome unknown. Check your approvals, signals and orders before submitting again.';

class SubmissionBlocked extends Error {}
/** Stopped in the browser before any request was made: nothing can have been created by this attempt. */
export class SubmissionNotSent extends SubmissionBlocked {}

export function manualSubmissionWarning(error: unknown): string {
  return error instanceof SubmissionBlocked ? error.message : UNKNOWN_OUTCOME;
}

/** The pair failed (or its cancel was only recorded), and an order of it is not confirmed gone. */
const NOT_CONFIRMED_GONE = '-206';
/** The first attempt with this id is still running, was lost, or failed with an order not confirmed gone. */
export const FIRST_ATTEMPT_OPEN = '-409-submission';
/** Answers to a pair that are no refusal: something of it may be working, and its ID must be kept. */
const NOT_SETTLED: ReadonlySet<string> = new Set([
  NOT_CONFIRMED_GONE,
  FIRST_ATTEMPT_OPEN,
  '-409-ticket',
]);

/** What to say when the engine's answer about a pair settles nothing (never a refusal); null for any other answer. */
export function ocoNotSettled(
  res: Pick<ResponseData<unknown>, 'status' | 'message' | 'responseCode'>,
): string | null {
  if (res.status || !NOT_SETTLED.has(res.responseCode ?? '')) return null;
  const said = res.message?.trim();
  return `The OCO pair is not settled: check MT5 before trying again.${said ? ` ${said}` : ''}`;
}

/** The pair's ID is done with: the pair exists, waits for approval, or was refused with nothing left of it. */
function ocoSettled(res: ResponseData<OcoCreateResult>): boolean {
  if (res?.status === true) return Number(res.data?.group?.id) > 0;
  if (res?.status !== false || !res.responseCode) return false;
  if (res.responseCode === '-202-approval') {
    const hold = res.data as unknown as { approvalId?: number | string } | null;
    return Number(hold?.approvalId) > 0;
  }
  return !NOT_SETTLED.has(res.responseCode);
}

/** Store only an opaque request fingerprint and UUID, under this operator and organisation. */
const pendingKey = (fields: unknown) =>
  `lascodia.manual.pending.v1.${sha256Hex(JSON.stringify(fields))}`;

/**
 * What makes a ticket "the same one". `expectedEntryType` is left out on purpose: when the outcome of a limit is unknown
 * and it is sent again as a stop at the same price, it keeps the ID, so the engine cannot make a second order of it.
 */
function ticketFields(r: ManualTradeRequest): unknown[] {
  return [
    r.tradingAccountId,
    r.symbol,
    r.direction,
    r.mode,
    r.entryPrice,
    r.stopLoss,
    r.takeProfit,
    r.executionAlgorithm,
    r.algoDurationSeconds,
    r.algoSlices,
    r.algoDisplayQuantity,
  ];
}

function reserveSubmission(key: string, namespace: string | null | undefined): string {
  try {
    if (namespace && appStorage.namespace === namespace) {
      const existing = appStorage.getItem(key);
      const id = existing ?? crypto.randomUUID();
      if (existing === null) appStorage.setItem(key, id);
      if (
        /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(id) &&
        appStorage.getItem(key) === id
      )
        return id;
    }
  } catch {
    // Storage blocked or full, or no secure UUID generator. Never fall back to an untracked POST.
  }
  throw new SubmissionNotSent(
    'This attempt was blocked because the browser could not retain a submission ID. Check your approvals, signals and orders before trying again.',
  );
}

/** An ambiguous envelope must neither look like a refusal nor free the ID for a new order. */
function settled(res: ResponseData<ManualTradeResult>, ticket: ManualTradeRequest): boolean {
  const id = ticket.mode === 'Live' ? res?.data?.tradeSignalId : res?.data?.paperExecutionId;
  if (res?.status === true && res.responseCode === '00' && typeof id === 'number' && id > 0)
    return true;
  if (res?.status === false) {
    if (res.responseCode === '-11' || res.responseCode === '-14') return true;
    if (res.responseCode === '-202-approval') {
      // Even a malformed hold must be announced as pending, but keep the ID until we know which approval.
      const hold = res.data as unknown as { approvalId?: number | string } | null;
      return Number(hold?.approvalId) > 0;
    }
    if (res.responseCode === '-409-ticket' && res.message) throw new SubmissionBlocked(res.message);
  }
  throw new Error(UNKNOWN_OUTCOME);
}

/**
 * The engine side of trading from the chart. The ticket only ever previews and submits a manual SIGNAL: the engine
 * judges it again on submission, and a live one then passes Tier 1 and Tier 2 like any signal.
 */
@Injectable({ providedIn: 'root' })
export class ManualTradingService {
  private readonly api = inject(ApiService);

  /** `POST trade-signal/preview` — the dry run. Writes nothing. */
  preview(request: ManualTradeRequest): Observable<ResponseData<ManualTradePreview>> {
    return this.api.post('/trade-signal/preview', request);
  }

  /** Only an explicit submission sends a POST. A lost response or unsubscribe leaves the ID for the next confirmation. */
  submit(request: ManualTradeRequest): Observable<ResponseData<ManualTradeResult>> {
    const ticket = { ...request };
    return this.sendOnce('/trade-signal/manual', ticket, pendingKey(ticketFields(ticket)), (res) =>
      settled(res, ticket),
    );
  }

  /**
   * Posts with the ID reserved under `key`: a repeat of the same request carries the same ID until an answer settles it,
   * so the engine returns the first result instead of acting twice.
   */
  private sendOnce<T>(
    path: string,
    request: object,
    key: string,
    isSettled: (res: ResponseData<T>) => boolean,
  ): Observable<ResponseData<T>> {
    const namespace = appStorage.namespace;
    // Coordinate the read/insert and compare/remove across tabs; never hold a lock on the network.
    const withLock = <T>(action: () => T): Observable<T> =>
      navigator.locks ? from(navigator.locks.request(`${namespace}:${key}`, action)) : of(action());
    return defer(() => withLock(() => reserveSubmission(key, namespace))).pipe(
      switchMap((submissionId) => {
        if (namespace !== appStorage.namespace)
          throw new SubmissionNotSent(
            'This attempt was blocked because the signed-in person or organisation changed. Nothing was sent this time.',
          );
        const body = { ...request, submissionId };
        return this.api.post<ResponseData<T>>(path, body, { silent: true }).pipe(
          switchMap((res) => {
            if (!isSettled(res)) return of(res);
            return withLock(() => {
              // A delayed answer must not clear a newer submission or another operator's key.
              if (namespace === appStorage.namespace && appStorage.getItem(key) === submissionId)
                appStorage.removeItem(key);
              return res;
            });
          }),
        );
      }),
    );
  }

  // ── Open positions and working orders (SP-I3): the existing commands, with a correlation id ──

  /** `POST position/{id}/change-preview` — the confirm dialog's numbers and checks. Writes nothing. */
  positionChangePreview(
    positionId: number,
    change: { stopLoss?: number | null; takeProfit?: number | null; closeLots?: number | null },
  ): Observable<ResponseData<PositionChangePreview>> {
    return this.api.post(`/position/${positionId}/change-preview`, change);
  }

  /** `POST position/{id}/modify-sl-tp` through the EA only; the engine applies the stop guard again. */
  modifyPosition(
    positionId: number,
    stopLoss: number | null,
    takeProfit: number | null,
    correlationId: string,
  ): Observable<ResponseData<string>> {
    return this.api.post(`/position/${positionId}/modify-sl-tp`, {
      stopLoss,
      takeProfit,
      correlationId,
      brokerRouteOnly: true,
    });
  }

  /** `POST position/{id}/close` (closeLots < open lots = a partial close) through the EA only. */
  closePosition(
    positionId: number,
    closePrice: number,
    closeLots: number,
    correlationId: string,
  ): Observable<ResponseData<string>> {
    return this.api.post(`/position/${positionId}/close`, {
      id: positionId,
      closePrice,
      closeLots,
      correlationId,
      brokerRouteOnly: true,
    });
  }

  /** `PUT order/{id}/modify` — a working order's stop / target. */
  modifyOrder(
    orderId: number,
    stopLoss: number | null,
    takeProfit: number | null,
    correlationId: string,
  ): Observable<ResponseData<string>> {
    return this.api.put(`/order/${orderId}/modify`, { stopLoss, takeProfit, correlationId });
  }

  /** `POST order/{id}/move-preview` — what moving a working order's entry would mean. Writes nothing. */
  orderEntryMovePreview(
    orderId: number,
    move: { price: number; stopLoss: number | null; takeProfit: number | null },
  ): Observable<ResponseData<OrderEntryMovePreview>> {
    return this.api.post(`/order/${orderId}/move-preview`, move);
  }

  /**
   * `POST order/{id}/move-entry` — moves a working order's entry (with the stop and target sent) at the broker through
   * the account's EA; the engine runs every check of the preview again and refuses (-11) unless all pass.
   */
  moveOrderEntry(
    orderId: number,
    move: { price: number; stopLoss: number | null; takeProfit: number | null },
    correlationId: string,
  ): Observable<ResponseData<string>> {
    return this.api.post(`/order/${orderId}/move-entry`, { ...move, correlationId });
  }

  /** `POST order/{id}/cancel?correlationId=`. */
  cancelOrder(orderId: number, correlationId: string): Observable<ResponseData<string>> {
    return this.api.post(
      `/order/${orderId}/cancel?correlationId=${encodeURIComponent(correlationId)}`,
    );
  }

  /** `GET position/command-status?correlationId=` — has the EA acknowledged it, and did it apply it. */
  commandStatus(correlationId: string): Observable<ResponseData<EaCommandStatus>> {
    return this.api.get(
      `/position/command-status?correlationId=${encodeURIComponent(correlationId)}`,
    );
  }

  // ── OCO pairs (C8) ──────────────────────────────────────────────────────────

  /**
   * `POST order/oco` — two live manual pending tickets linked one-cancels-the-other. The engine previews both and
   * refuses the pair unless both pass; then each goes through the manual-signal path like any ticket. Like a ticket it
   * carries a submission ID, kept until the pair is settled: repeating exactly this pair never makes a second one.
   */
  createOco(request: OcoCreateRequest): Observable<ResponseData<OcoCreateResult>> {
    const pair = { accountId: request.accountId, legs: request.legs.map((leg) => ({ ...leg })) };
    const key = pendingKey(['oco', pair.accountId, ...pair.legs.map(ticketFields)]);
    return this.sendOnce('/order/oco', pair, key, ocoSettled);
  }

  /** `GET order/oco` — the account's open pairs on a symbol (the chart links its order lines with them). */
  ocoGroups(symbol: string, accountId: number | null): Observable<ResponseData<OcoGroup[]>> {
    const qs = new URLSearchParams({ symbol, openOnly: 'true' });
    if (accountId !== null) qs.set('tradingAccountId', String(accountId));
    return this.api.get(`/order/oco?${qs}`, { silent: true });
  }

  /** `DELETE order/oco/{id}` — cancels both legs that have not filled (a filled leg is a position and stays). */
  cancelOco(groupId: number): Observable<ResponseData<OcoGroup>> {
    return this.api.delete(`/order/oco/${groupId}`);
  }
}
