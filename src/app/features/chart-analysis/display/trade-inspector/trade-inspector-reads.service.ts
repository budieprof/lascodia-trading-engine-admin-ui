import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, map, of, startWith, type Observable } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type {
  MLModelDto,
  OrderDto,
  PagedData,
  PositionDto,
  PositionLifecycleEventDto,
  ResponseData,
  SignalRejectionEventDto,
  TradeSignalDto,
} from '@core/api/api.types';
import { isPermissionDenied, loadErrorMessage } from '@core/api/load-error';
import { AuthService } from '@core/auth/auth.service';
import { Permission, type PermissionKey } from '@core/auth/permissions.generated';
import type { OrderTimingDto } from '@core/services/orders.service';
import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';
import type { StrategyDossier } from '@features/strategy-intelligence/dossier/types/dossier.types';
import type { ExecutionChainDetail } from '@features/strategy-intelligence/execution/types/execution.types';
import type { RegimeRecord } from '@features/strategy-intelligence/market/types/market.types';
import type { SignalStory } from '@features/trade-signals/components/signal-story/signal-story.types';

import {
  LOADING,
  ok,
  unavailable,
  type EngineCompetingSignal,
  type EngineDecisionRecord,
  type ReadState,
} from './trade-inspector.types';

/**
 * Every engine read the full trade inspector makes, and nothing else: each is a GET (the inspector makes no POST at all,
 * not even the four allowed read-POSTs), each checks its permission key first and asks nothing without it, and each
 * answers a {@link ReadState} — never an error, never an empty value standing for a failure. There is no write here and
 * none may be added: the inspector has no trading action (plan §3.10, §9; NFR-CH01).
 *
 * The routes and their keys are the engine's (`public/docs-content/api-reference.json`):
 * - `GET position/{id}`, `GET position/{id}/lifecycle`, `GET order/{id}`, `GET order/{id}/timing` — orders.read
 * - `GET trade-signal/{id}`, `GET trade-signal/{id}/story` — signals.read
 * - `GET trade-signal/{id}/rejections` — access.trader
 * - `GET market-intelligence/regime-records/list?tradeSignalId` — smx.read (SX-2)
 * - `GET strategy-intelligence/dossier/{strategyId}?asOf` — smx.read (SX-4)
 * - `GET execution-intelligence/chains/{orderId}?asOf` — smx.read (SX-5)
 * - `GET ml-model/{id}` — ml.read
 * - `GET strategy/{id}/parity/timeline` — strategies.read (BX-1)
 */
@Injectable({ providedIn: 'root' })
export class TradeInspectorReads {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  position(id: number): Observable<ReadState<PositionDto>> {
    return this.record<PositionDto>(Permission.OrdersRead, 'Position', `/position/${id}`);
  }

  lifecycle(positionId: number): Observable<ReadState<readonly PositionLifecycleEventDto[]>> {
    return this.record<readonly PositionLifecycleEventDto[]>(
      Permission.OrdersRead,
      'Position lifecycle',
      `/position/${positionId}/lifecycle?limit=200`,
    );
  }

  order(id: number): Observable<ReadState<OrderDto>> {
    return this.record<OrderDto>(Permission.OrdersRead, 'Order', `/order/${id}`);
  }

  orderTiming(id: number): Observable<ReadState<OrderTimingDto>> {
    return this.record<OrderTimingDto>(
      Permission.OrdersRead,
      'Order timing',
      `/order/${id}/timing`,
    );
  }

  signal(id: number): Observable<ReadState<TradeSignalDto>> {
    return this.record<TradeSignalDto>(Permission.SignalsRead, 'Signal', `/trade-signal/${id}`);
  }

  story(id: number): Observable<ReadState<SignalStory>> {
    return this.read<SignalStory, SignalStory>(
      Permission.SignalsRead,
      'Signal story',
      `/trade-signal/${id}/story`,
      (s) => (s.exists === false ? null : s),
    );
  }

  rejections(signalId: number): Observable<ReadState<readonly SignalRejectionEventDto[]>> {
    return this.read<PagedData<SignalRejectionEventDto>, readonly SignalRejectionEventDto[]>(
      Permission.AccessTrader,
      'Signal rejections',
      `/trade-signal/${signalId}/rejections?currentPage=1&itemCountPerPage=100`,
      (p) => p.data ?? [],
    );
  }

  /** The regime records the engine wrote for this signal's decision (SX-2), in a window around the decision. */
  regime(signalId: number, decidedAtMs: number): Observable<ReadState<readonly RegimeRecord[]>> {
    const from = new Date(decidedAtMs - 86_400_000).toISOString();
    const to = new Date(decidedAtMs + 3_600_000).toISOString();
    return this.read<PagedData<RegimeRecord>, readonly RegimeRecord[]>(
      Permission.SmxRead,
      'Regime records',
      `/market-intelligence/regime-records/list?tradeSignalId=${signalId}` +
        `&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&currentPage=1&itemCountPerPage=20`,
      (p) => p.data ?? [],
    );
  }

  model(id: number): Observable<ReadState<MLModelDto>> {
    return this.record<MLModelDto>(Permission.MlRead, 'Model', `/ml-model/${id}`);
  }

  /** The dossier as of `asOfMs` — what was recorded by then, so a later revision can never stand in for it. */
  dossier(strategyId: number, asOfMs: number): Observable<ReadState<StrategyDossier>> {
    return this.read<StrategyDossier>(
      Permission.SmxRead,
      'Strategy dossier',
      `/strategy-intelligence/dossier/${strategyId}?asOf=${encodeURIComponent(new Date(asOfMs).toISOString())}`,
    );
  }

  chain(orderId: number): Observable<ReadState<ExecutionChainDetail>> {
    return this.read<ExecutionChainDetail>(
      Permission.SmxRead,
      'Execution chain',
      `/execution-intelligence/chains/${orderId}`,
    );
  }

  timeline(
    strategyId: number,
    fromMs: number,
    toMs: number,
  ): Observable<ReadState<ScriptParityTimeline>> {
    const q =
      `fromUtc=${encodeURIComponent(new Date(fromMs).toISOString())}` +
      `&toUtc=${encodeURIComponent(new Date(toMs).toISOString())}`;
    return this.read<ScriptParityTimeline>(
      Permission.StrategiesRead,
      'Trade timeline',
      `/strategy/${strategyId}/parity/timeline?${q}`,
    );
  }

  /** GAP C17-1: no engine read records the strategy's conditions with their observed values. */
  decisionRecord(): Observable<ReadState<EngineDecisionRecord>> {
    return of(
      unavailable(
        'engine-gap',
        'Unavailable on this engine: no decision record with observed condition values is stored',
      ),
    );
  }

  /** GAP C17-2: no GET lists the signals a decision competed with. */
  competitors(): Observable<ReadState<readonly EngineCompetingSignal[]>> {
    return of(
      unavailable('engine-gap', 'Unavailable on this engine: competing signals are not recorded'),
    );
  }

  /** A read of one record on a long-standing route: a 404 there means the record, not the route, is missing. */
  private record<T>(key: PermissionKey, what: string, path: string): Observable<ReadState<T>> {
    return this.read<T, T>(key, what, path, (w) => w, true);
  }

  private read<W, T = W>(
    key: PermissionKey,
    what: string,
    path: string,
    project: (w: W) => T | null = (w) => w as unknown as T,
    routeIsEstablished = false,
  ): Observable<ReadState<T>> {
    if (!this.auth.hasPermission(key)) return of(unavailable<T>('not-entitled', `Needs ${key}`));
    return this.api.get<ResponseData<W>>(path, { silent: true }).pipe(
      map((res) => fromEnvelope(res, what, project)),
      catchError((err: unknown) => of(fromError<T>(err, what, key, routeIsEstablished))),
      startWith(LOADING as ReadState<T>),
    );
  }
}

/** An envelope as a read state: `-14` is hidden, a refusal keeps the engine's words, no body is "not found". */
export function fromEnvelope<W, T>(
  res: ResponseData<W> | null | undefined,
  what: string,
  project: (w: W) => T | null,
): ReadState<T> {
  if (!res || typeof res !== 'object')
    return unavailable('failed', `${what}: the engine sent no answer`);
  if (res.status === false) {
    if (res.responseCode === '-14')
      return unavailable('hidden', `${what}: hidden from you or does not exist`);
    if (res.responseCode === '-401' || res.responseCode === '401')
      return unavailable('not-entitled', `${what}: session expired`);
    if (res.responseCode === '-403' || res.responseCode === '403')
      return unavailable('not-entitled', `${what}: refused for your access`);
    const msg = typeof res.message === 'string' && res.message.trim() ? res.message.trim() : '';
    return unavailable('failed', `${what}: ${msg || 'the engine refused the read'}`);
  }
  const data = res.data === null || res.data === undefined ? null : project(res.data);
  return data === null ? unavailable('not-found', `${what}: not found`) : ok(data);
}

export function fromError<T>(
  err: unknown,
  what: string,
  key: string,
  routeIsEstablished = false,
): ReadState<T> {
  if (err instanceof HttpErrorResponse && err.status === 401)
    return unavailable('not-entitled', `${what}: session expired`);
  if (err instanceof HttpErrorResponse && err.status === 404)
    return routeIsEstablished
      ? unavailable('not-found', `${what}: not found`)
      : unavailable('not-on-engine', `${what}: unavailable on this engine`);
  if (isPermissionDenied(err)) return unavailable('not-entitled', `${what}: needs ${key}`);
  return unavailable('failed', `${what}: ${loadErrorMessage(err, 'the read failed')}`);
}
