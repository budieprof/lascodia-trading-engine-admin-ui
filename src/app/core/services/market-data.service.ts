import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { ApiService, type ApiCallOptions } from '@core/api/api.service';
import {
  ResponseData,
  PagedData,
  PagerRequest,
  AccountLivePriceDto,
  LivePriceDto,
  CandleDto,
  CandleCoverageDto,
  OrderBookSnapshotDto,
  MarketAnalysisResultDto,
  MarketMacroAnalysisResultDto,
  SpotAnalysisFollowUpTurnDto,
  ForkConversationResult,
  RetireTurnResult,
  AnalysisMonitorDto,
  TradeRecommendationDto,
  AnalysisConversationsPageDto,
  AnalysisConversationDetailDto,
  LiveExposureDto,
  SignalExposureConfigDto,
  UpdateSignalExposureConfigRequest,
} from '@core/api/api.types';
import type { RecFileOverrides } from '@shared/components/rec-file-editor/rec-file-editor.component';
import type { AssistantProgressEvent } from '@shared/components/analysis-chat/assistant-progress';
import type { FollowUpBatchResult } from '@shared/components/analysis-chat/card-safety';
import {
  resolveApprovalBody,
  type ResolveApprovalOptions,
} from '@shared/components/engineer-chat/approval-resolution';

/**
 * Shape the operator's recommendation edits for the wire. Both promote endpoints
 * take the same body, and both read a MISSING field as "keep the model's value"
 * — so an untouched field is omitted rather than sent as null, which would be
 * indistinguishable from an edit that cleared it.
 */
function recOverrideBody(o: RecFileOverrides): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (o.entryPrice !== undefined) body['entryPrice'] = o.entryPrice;
  if (o.stopLoss !== undefined) body['stopLoss'] = o.stopLoss;
  if (o.takeProfit !== undefined) body['takeProfit'] = o.takeProfit;
  if (o.direction !== undefined) body['direction'] = o.direction;
  if (o.confidence !== undefined) body['confidence'] = o.confidence;
  if (o.expiryMinutes !== undefined) body['expiryMinutes'] = o.expiryMinutes;
  if (o.note !== undefined) body['note'] = o.note;
  return body;
}

@Injectable({ providedIn: 'root' })
export class MarketDataService {
  private readonly api = inject(ApiService);

  getLivePrice(symbol: string): Observable<ResponseData<LivePriceDto>> {
    return this.api.get(`/market-data/live-price/${this.formatSymbol(symbol)}`);
  }

  /**
   * GET /market-data/account-live-price/{tradingAccountId}/{symbol} —
   * account-aware bid/ask. Layers the per-(account, symbol) live spread
   * from SpreadStateStore on the symbol tick cache so the Ask reflects
   * this account's broker, not whichever broker last fed the symbol cache.
   * Drives the chart modal's Now·Bid / Now·Ask markLines.
   */
  getAccountLivePrice(
    tradingAccountId: number,
    symbol: string,
  ): Observable<ResponseData<AccountLivePriceDto>> {
    return this.api.get(
      `/market-data/account-live-price/${tradingAccountId}/${this.formatSymbol(symbol)}`,
    );
  }

  getLatestCandle(symbol: string, timeframe: string): Observable<ResponseData<CandleDto>> {
    return this.api.get(
      `/market-data/candle/latest?symbol=${this.formatSymbol(symbol)}&timeframe=${timeframe}`,
    );
  }

  /**
   * @param opts `silent: true` when the caller renders its own error state
   *   (the watchlist's per-tile "Failed to load — retry"), so the global
   *   interceptor does not also toast every failure.
   */
  listCandles(
    params: PagerRequest,
    opts?: ApiCallOptions,
  ): Observable<ResponseData<PagedData<CandleDto>>> {
    return this.api.post(`/market-data/candle/list`, params, opts);
  }

  getCandleCoverage(
    symbol: string,
    timeframe: string,
    fromIso?: string,
    toIso?: string,
  ): Observable<ResponseData<CandleCoverageDto>> {
    const params = new URLSearchParams({
      symbol: this.formatSymbol(symbol),
      timeframe,
    });
    if (fromIso) params.set('from', fromIso);
    if (toIso) params.set('to', toIso);
    return this.api.get(`/market-data/candle/coverage?${params.toString()}`);
  }

  getLatestOrderBook(symbol: string): Observable<ResponseData<OrderBookSnapshotDto>> {
    return this.api.get(`/market-data/order-book/latest/${this.formatSymbol(symbol)}`);
  }

  getRecentOrderBooks(
    symbol: string,
    limit = 120,
  ): Observable<ResponseData<OrderBookSnapshotDto[]>> {
    return this.api.get(
      `/market-data/order-book/recent?symbol=${this.formatSymbol(symbol)}&limit=${limit}`,
    );
  }

  /**
   * POST /market-data/analyze — gathers the engine's canonical view
   * (candles + regime + order book + liquidity history + economic
   * events + sentiment) and asks the active deep-tier LLM for a
   * structured spot analysis. Writes an LlmInvocation audit row
   * tagged `market_analysis.spot`.
   */
  analyzeMarket(
    symbol: string,
    timeframe: string,
    generateSignals = false,
    barPosition = 'closed',
  ): Observable<ResponseData<MarketAnalysisResultDto>> {
    return this.api.post(`/market-data/analyze`, {
      symbol: this.formatSymbol(symbol),
      timeframe,
      // When true the engine persists every viable recommendation as a live
      // trade signal (sentinel-owned, SpotAnalysis source). Default false.
      generateSignals,
      // Where in the current bar we're firing — `closed` (just after close,
      // default), `mid_25`, `mid_50`, `mid_75`. The engine reads this to
      // frame the prompt so the model treats partial-bar OHLC correctly.
      barPosition,
    });
  }

  /**
   * POST /market-data/propose-limit — directed limit-proposal variant of
   * {@link analyzeMarket}. The operator pins a direction (`Buy` or `Sell`)
   * and the LLM is constrained to optimise Entry / SL / TP for a pending
   * limit order in that direction — entry must be on the limit side of
   * the latest close (below for Buy, above for Sell), or the engine
   * filters the rec out and returns a "no viable proposal" error.
   *
   * Same result shape as {@link analyzeMarket} so the modal renders it
   * with the existing `rec-card` and the Create signal button works
   * transparently — the persist-signal endpoint accepts either
   * `market_analysis.spot` or `market_analysis.limit_proposal`.
   */
  proposeLimit(
    symbol: string,
    timeframe: string,
    direction: 'Buy' | 'Sell',
    barPosition = 'closed',
  ): Observable<ResponseData<MarketAnalysisResultDto>> {
    return this.api.post(`/market-data/propose-limit`, {
      symbol: this.formatSymbol(symbol),
      timeframe,
      barPosition,
      // The operator's directional choice — the engine pins the LLM to
      // this and validates the response shape (direction + limit-side
      // entry) before returning.
      limitProposalDirection: direction,
    });
  }

  /**
   * POST /market-data/propose-stop — directed STOP-proposal variant of
   * {@link analyzeMarket}, sibling of {@link proposeLimit}. The operator
   * pins a direction (`Buy` or `Sell`) and the LLM is constrained to
   * optimise Entry / SL / TP for a pending stop order in that direction
   * — entry must be on the STOP side of the latest close (above for
   * Buy = breakout above resistance, below for Sell = breakdown below
   * support), or the engine filters the rec out and returns a "no
   * viable proposal" envelope.
   *
   * Same result shape as {@link analyzeMarket}; the modal renders it
   * with a "Stop proposal" badge and the Create signal button works
   * transparently — the persist-signal endpoint accepts
   * `market_analysis.stop_proposal` alongside spot and limit.
   */
  proposeStop(
    symbol: string,
    timeframe: string,
    direction: 'Buy' | 'Sell',
    barPosition = 'closed',
  ): Observable<ResponseData<MarketAnalysisResultDto>> {
    return this.api.post(`/market-data/propose-stop`, {
      symbol: this.formatSymbol(symbol),
      timeframe,
      barPosition,
      stopProposalDirection: direction,
    });
  }

  /**
   * POST /market-data/analyze/{llmInvocationId}/persist-signal — promote one
   * recommendation from an existing spot analysis into a live TradeSignal.
   * Mirrors the engine's auto-gen path (sentinel strategy + SpotAnalysis
   * source + LlmInvocationId provenance + 3-bar TTL) but flags IsManual=true.
   *
   * The "Create signal" button on the spot-analysis modal — used when the
   * auto-gen toggle was off at analyse time and the operator still wants to
   * file the rec without re-running the LLM call. Returns the new signal id
   * in `data` on success, or a failed envelope (-12 / -14) on invalid index,
   * missing analysis, or already-persisted recommendation.
   */
  persistSignalFromAnalysis(
    llmInvocationId: number,
    recommendationIndex = 0,
    geometry?: RecFileOverrides,
  ): Observable<ResponseData<number>> {
    const qs = new URLSearchParams({ recommendationIndex: String(recommendationIndex) }).toString();
    // Send the modal-displayed (derived) entry/SL/TP so thin-framework recs —
    // whose raw LLM response carries a null entry — persist exactly what the
    // operator saw. The same three fields carry the operator's edits when the
    // rec was adjusted before filing; the server falls back to its re-parse for
    // anything omitted.
    return this.api.post(
      `/market-data/analyze/${llmInvocationId}/persist-signal?${qs}`,
      geometry ? recOverrideBody(geometry) : {},
    );
  }

  /**
   * GET /market-data/analyze/{llmInvocationId}/follow-up — reload the full
   * follow-up conversation thread for a spot analysis, chronological order.
   * Read-only, no LLM spend — lets the analysis chat panel rehydrate when the
   * operator re-opens a previously-discussed analysis. Empty list when the
   * analysis has never been discussed.
   */
  getAnalysisFollowUps(
    llmInvocationId: number,
    opts?: ApiCallOptions,
    /**
     * Most recent turns only. Omit for the whole thread.
     *
     * The Patient Trader's per-market journal never ends — roughly two thousand turns a year for
     * one market — so a thread is no longer guaranteed to be a handful of turns the way a spot
     * analysis chat is.
     */
    latest?: number,
  ): Observable<ResponseData<SpotAnalysisFollowUpTurnDto[]>> {
    const q = latest && latest > 0 ? `?latest=${latest}` : '';
    return this.api.get(`/market-data/analyze/${llmInvocationId}/follow-up${q}`, opts);
  }

  /**
   * POST /market-data/analyze/{llmInvocationId}/follow-up — ask a free-text
   * follow-up question about an existing spot analysis. The deep-tier LLM is
   * re-prompted statelessly with the original snapshot + analysis + prior Q&A
   * stitched into context, so it answers the question in full context even
   * though the provider keeps no session. Both the question and the reply are
   * persisted; the returned turn is the new assistant reply.
   */
  askAnalysisFollowUp(
    llmInvocationId: number,
    question: string,
    /** Admin-assistant threads only: what the operator is looking at right now. */
    pageContext?: unknown,
    /**
     * Admin-assistant threads only: a JPEG of the operator's screen, bare base64.
     * Present only while they have a screen-sharing session open. Never stored.
     */
    screenshot?: string | null,
    /** Files the operator attached to this message. */
    attachments?: ReadonlyArray<{ name: string; mediaType: string; base64: string }>,
  ): Observable<ResponseData<SpotAnalysisFollowUpTurnDto>> {
    return this.api.post(`/market-data/analyze/${llmInvocationId}/follow-up`, {
      question,
      ...(pageContext ? { pageContext } : {}),
      ...(screenshot ? { screenshot } : {}),
      ...(attachments?.length
        ? {
            // `bytes` is a composer-side convenience; the engine derives it from the
            // payload, so sending it would be a second source of truth.
            attachments: attachments.map(({ name, mediaType, base64 }) => ({
              name,
              mediaType,
              base64,
            })),
          }
        : {}),
    });
  }

  /**
   * POST /market-data/analyze/{llmInvocationId}/follow-up with `resume: true` — carry on an
   * admin-assistant question that paused at a checkpoint (see {@link isCheckpointTurn}).
   * One request is bounded by the engine's round cap and wall clock; the question is not, so
   * a long task arrives as a chain of these rather than being cut off mid-work.
   */
  resumeAnalysisFollowUp(
    llmInvocationId: number,
  ): Observable<ResponseData<SpotAnalysisFollowUpTurnDto>> {
    return this.api.post(`/market-data/analyze/${llmInvocationId}/follow-up`, {
      question: '',
      resume: true,
    });
  }

  /**
   * POST /market-data/analyze/follow-up/{followUpId}/resolve?confirm=… —
   * confirm (execute) or dismiss a mutating action the follow-up chat LLM
   * proposed. Confirm runs the proposed engine call with the operator's auth
   * and appends the model's outcome summary; dismiss just marks it dismissed.
   * Returns the full refreshed thread. This is the ONLY path by which a
   * chat-proposed action executes.
   *
   * `opts` carries the operator's words and, on an algo-engineer approval card,
   * an approve-with-an-edit payload. Both are optional: an empty body is exactly
   * the request this method has always sent.
   */
  resolveFollowUpAction(
    followUpId: number,
    confirm: boolean,
    opts?: ResolveApprovalOptions,
  ): Observable<ResponseData<SpotAnalysisFollowUpTurnDto[]>> {
    return this.api.post(
      `/market-data/analyze/follow-up/${followUpId}/resolve?confirm=${confirm}`,
      resolveApprovalBody(opts),
    );
  }

  /**
   * POST /market-data/analyze/follow-up/{turnId}/undo — undo an approved assistant change inside
   * its window (`args.undo`). Returns the refreshed thread; -24 = not possible any more, -25 =
   * the undo partly failed (the card records what ran).
   */
  undoFollowUpAction(
    turnId: number,
    reason?: string | null,
  ): Observable<ResponseData<SpotAnalysisFollowUpTurnDto[]>> {
    const r = (reason ?? '').trim();
    return this.api.post(
      `/market-data/analyze/follow-up/${turnId}/undo`,
      r ? { reason: r.slice(0, 2000) } : {},
      { silent: true },
    );
  }

  /**
   * POST /market-data/analyze/follow-up/resolve-batch — approve or dismiss several cards of one
   * thread in one go. Stops at the first failure (`stopOnFailure`); every card gets a result.
   */
  resolveFollowUpBatch(body: {
    turnIds: number[];
    confirm: boolean;
    acknowledgeUntrusted?: boolean;
    stopOnFailure?: boolean;
    reason?: string | null;
  }): Observable<ResponseData<FollowUpBatchResult>> {
    const payload: Record<string, unknown> = {
      turnIds: body.turnIds,
      confirm: body.confirm,
      stopOnFailure: body.stopOnFailure ?? true,
    };
    if (body.acknowledgeUntrusted) payload['acknowledgeUntrusted'] = true;
    const reason = (body.reason ?? '').trim();
    if (reason) payload['reason'] = reason.slice(0, 2000);
    return this.api.post('/market-data/analyze/follow-up/resolve-batch', payload, { silent: true });
  }

  /**
   * GET /market-data/analyze/{llmInvocationId}/progress — the live progress of a question still
   * running in this conversation (null when none is), for a thread opened mid-question.
   */
  analysisProgress(
    llmInvocationId: number,
  ): Observable<ResponseData<AssistantProgressEvent | null>> {
    return this.api.get(`/market-data/analyze/${llmInvocationId}/progress`, { silent: true });
  }

  /**
   * POST /market-data/analyze/conversation/{id}/fork — branch a conversation at a turn.
   *
   * A thread is otherwise strictly linear, so exploring "what if I had asked that differently"
   * means starting over and re-paying the whole snapshot. The branch inherits the original
   * snapshot and analysis, so it starts warm rather than cold.
   *
   * History is copied, not shared — the two threads diverge immediately. Approval cards come
   * across as inert history, so a pending decision is never offered twice.
   *
   * Omitting `throughTurnId` forks the entire thread.
   */
  forkConversation(
    conversationId: number,
    throughTurnId?: number,
  ): Observable<ResponseData<ForkConversationResult>> {
    const through = throughTurnId ? `?throughTurnId=${throughTurnId}` : '';
    return this.api.post(`/market-data/analyze/conversation/${conversationId}/fork${through}`, {});
  }

  /**
   * POST /market-data/analyze/follow-up/{turnId}/retire — take an answer out of the
   * conversation's context so it can be replaced rather than only argued with.
   *
   * Soft delete: the row and its audit trail survive, so "the model said this and we withdrew
   * it" stays answerable. Everything AFTER the retired turn goes with it, because a later answer
   * written knowing the retired one is not a coherent continuation once it is gone.
   *
   * Refused on a resolved approval card — that may have executed a live call, and the thread is
   * the only place it is visible. The result carries the question above the retired turn, so the
   * caller can offer to ask it again.
   */
  retireTurn(turnId: number): Observable<ResponseData<RetireTurnResult>> {
    return this.api.post(`/market-data/analyze/follow-up/${turnId}/retire`, {});
  }

  /** File a chat-generated "recommend" turn as a live trade signal through the
   *  risk gates. Operator-gated. Returns the full refreshed thread.
   *
   *  `overrides` carries the operator's edits to the model's proposal — omit it
   *  (or pass an empty object) to file the recommendation exactly as written. */
  fileFollowUpSignal(
    followUpId: number,
    overrides?: RecFileOverrides,
  ): Observable<ResponseData<SpotAnalysisFollowUpTurnDto[]>> {
    return this.api.post(
      `/market-data/analyze/follow-up/${followUpId}/file-signal`,
      overrides ? recOverrideBody(overrides) : {},
    );
  }

  /**
   * GET /market-data/analysis-monitors — chat-created live monitors for an
   * analysis (the thread anchor). A background worker evaluates them and, on
   * fire, re-runs the analysis + posts the outcome into the chat thread.
   */
  getAnalysisMonitors(
    anchorLlmInvocationId: number,
    activeOnly = true,
    opts?: ApiCallOptions,
  ): Observable<ResponseData<AnalysisMonitorDto[]>> {
    return this.api.get(
      `/market-data/analysis-monitors?anchorLlmInvocationId=${anchorLlmInvocationId}&activeOnly=${activeOnly}`,
      opts,
    );
  }

  /** POST /market-data/analysis-monitors/{id}/cancel — deactivate a monitor. */
  cancelAnalysisMonitor(monitorId: number): Observable<ResponseData<AnalysisMonitorDto>> {
    return this.api.post(`/market-data/analysis-monitors/${monitorId}/cancel`, {});
  }

  /** POST /trade-recommendation/query — every trade an analysis proposed, with its id. */
  getTradeRecommendations(
    llmInvocationId: number,
    opts?: ApiCallOptions,
  ): Observable<ResponseData<TradeRecommendationDto[]>> {
    return this.api.post('/trade-recommendation/query', { llmInvocationId, limit: 50 }, opts);
  }

  /** POST /trade-recommendation/{id}/file — file the stored card as a signal now. */
  fileTradeRecommendation(id: number): Observable<ResponseData<number>> {
    return this.api.post(`/trade-recommendation/${id}/file`, {});
  }

  /** POST /trade-recommendation/{id}/arm-monitor — file it when price reaches the entry. */
  armTradeRecommendation(
    id: number,
    mode: 'direct' | 'confirm',
  ): Observable<ResponseData<AnalysisMonitorDto>> {
    return this.api.post(`/trade-recommendation/${id}/arm-monitor`, { mode });
  }

  /**
   * GET /market-data/analysis-conversations — paged list of analysis
   * conversations (every spot/limit/stop/macro analysis), newest first, for
   * the chat page's sidebar.
   */
  listAnalysisConversations(
    filter: {
      symbol?: string | null;
      conversationId?: number | null;
      signalId?: number | null;
      anyId?: number | null;
      /** Conversation-type filter — a Kind label (Spot/Macro/Journal/Memory/Guard/Stop/Limit). */
      kind?: string | null;
    } | null,
    page = 1,
    pageSize = 30,
    opts?: ApiCallOptions,
  ): Observable<ResponseData<AnalysisConversationsPageDto>> {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    // Direct-id filters take precedence server-side; a symbol is a substring match.
    // anyId = an ambiguous number that matches a conversation id OR a signal id.
    if (filter?.conversationId != null) params.set('conversationId', String(filter.conversationId));
    else if (filter?.signalId != null) params.set('signalId', String(filter.signalId));
    else if (filter?.anyId != null) params.set('anyId', String(filter.anyId));
    else if (filter?.symbol) params.set('symbol', this.formatSymbol(filter.symbol));
    // Kind stacks with a symbol browse (server ignores it on an id search).
    if (filter?.kind) params.set('kind', filter.kind);
    return this.api.get(`/market-data/analysis-conversations?${params.toString()}`, opts);
  }

  /** GET /market-data/analysis-conversations/{id} — one conversation's opening brief. */
  getAnalysisConversation(
    llmInvocationId: number,
  ): Observable<ResponseData<AnalysisConversationDetailDto>> {
    return this.api.get(`/market-data/analysis-conversations/${llmInvocationId}`);
  }

  /**
   * GET /market-data/signal-exposure — the live signal book: net cross-currency
   * exposure across all not-yet-resolved signals (walk-derived, position-independent),
   * plus the open/pending signals behind it. `refresh` re-walks before reading.
   */
  getSignalExposure(refresh = false): Observable<ResponseData<LiveExposureDto>> {
    return this.api.get(`/market-data/signal-exposure?refresh=${refresh}`);
  }

  /** GET /market-data/signal-exposure/config — portfolio-awareness knobs. */
  getSignalExposureConfig(): Observable<ResponseData<SignalExposureConfigDto>> {
    return this.api.get(`/market-data/signal-exposure/config`);
  }

  /** PUT /market-data/signal-exposure/config — partial update of the knobs. */
  updateSignalExposureConfig(
    body: UpdateSignalExposureConfigRequest,
  ): Observable<ResponseData<number>> {
    return this.api.put(`/market-data/signal-exposure/config`, body);
  }

  /**
   * GET /market-data/analyze/latest — most recent COMPLETED spot analysis
   * for a (symbol, timeframe), replayed server-side from the stored
   * LlmInvocation audit row. NO new LLM call / no spend. Used to default
   * the chart's recommendation bubble to the last real analysis on load /
   * pair switch. Failed response (code -14) when the pair was never analysed.
   */
  getLatestAnalysis(
    symbol: string,
    timeframe: string,
  ): Observable<ResponseData<MarketAnalysisResultDto>> {
    const qs = new URLSearchParams({
      symbol: this.formatSymbol(symbol),
      timeframe,
    }).toString();
    return this.api.get(`/market-data/analyze/latest?${qs}`);
  }

  /**
   * POST /market-data/analyze-macro — the LONGER-HORIZON sibling of
   * {@link analyzeMarket}. Anchors on a ~12-month D1 window + COT positioning
   * + the next ~14d of High-impact events (no order book / microstructure)
   * and asks the deep-tier LLM for a multi-week → multi-month positional
   * view. Writes an LlmInvocation audit row tagged `market_analysis.macro`.
   * Materially costlier than spot per call — invoked deliberately.
   */
  analyzeMacro(
    symbol: string,
    timeframe: string,
  ): Observable<ResponseData<MarketMacroAnalysisResultDto>> {
    return this.api.post(`/market-data/analyze-macro`, {
      symbol: this.formatSymbol(symbol),
      timeframe,
    });
  }

  /**
   * `GET market-data/assistant/session/{sessionId}/buffer/{name}` — the text of one of the
   * assistant's server-side buffers for a conversation. Null when the buffer does not exist.
   */
  getAssistantBuffer(sessionId: number | string, name: string): Observable<string | null> {
    return this.api
      .get<ResponseData<{ text?: string | null } | null>>(
        `/market-data/assistant/session/${encodeURIComponent(String(sessionId))}/buffer/${encodeURIComponent(name)}`,
        { silent: true },
      )
      .pipe(
        map((res) => (res?.status === false ? null : (res?.data?.text ?? null))),
        catchError((err: unknown) =>
          err instanceof HttpErrorResponse && err.status === 404 ? of(null) : throwError(() => err),
        ),
      );
  }

  private formatSymbol(symbol: string): string {
    return symbol.replace(/\//g, '');
  }
}
