import { computed, linkedSignal, signal, type DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, Subscription, tap, throwError } from 'rxjs';
import { onlyCurrent, RequestSequencer } from '../../datafeed/quality/request-sequencer';
import type { ReadState } from '../../display/exposure/exposure-model';
import { deniedReadCode, deniedReadError } from '../../display/exposure/read-access';
import { ApiError, type OrderDto } from '@core/api/api.types';
import type { PositionsService } from '@core/services/positions.service';
import type { OrdersService } from '@core/services/orders.service';
import type { TradeSignalsService } from '@core/services/trade-signals.service';
import type { MartingaleService } from '@core/services/martingale.service';
import type { PaperChartTradeDto, PaperTradingService } from '@core/services/paper-trading.service';
import type { ChartMarker } from '../../chart/chart-host.component';
import type { ChartPosition } from '../../overlays/trade-layer';
import { OPEN_POSITION_STATUSES } from '@core/services/positions.service';

/** The order statuses that can still fill (the ones `orderLines` draws). */
const WORKING_ORDER_STATUSES = ['Pending', 'Submitted', 'PartialFill'] as const;
/** Per working status — far above any real book on one symbol, so nothing working is cut off. */
const WORKING_ORDERS_PAGE = 200;

export interface TradeLayersDeps {
  symbol(): string;
  /** Available only on the readability chart. No live reads in replay. */
  readability?: {
    identity(): string;
    resolution?(): string;
    orders(): boolean;
    paper(): boolean;
  };
  accountScope: { accountIds(): readonly number[]; accountIdsKey(): string };
  showPositions(): boolean;
  showOrders(): boolean;
  showClosedTrades(): boolean;
  showOverlays(): boolean;
  /** The account scope as a filter (the martingale chains are per account). */
  inTradeScope(): (accountId: number | null | undefined) => boolean;
  positions: Pick<PositionsService, 'list'>;
  orders: Pick<OrdersService, 'list'>;
  signals: Pick<TradeSignalsService, 'list'>;
  martingale: Pick<MartingaleService, 'getOverview'>;
  /** Strategies' paper trades on the symbol (not account-scoped: paper trades belong to strategies). */
  paper?: Pick<PaperTradingService, 'getChartTrades'>;
  destroyRef: DestroyRef;
}

/**
 * US02 (from ChartAnalysisPageComponent, behaviour unchanged): the engine state drawn on the chart, each layer held
 * and refreshed on its own — the symbol's open positions, working orders and closed positions as the engine last sent
 * them, and the signal and martingale-rung markers.
 */
export class TradeLayersLoader {
  // Consumers can run before the page effect which cancels and replaces
  // requests. Invalidate their rows synchronously on scope changes. The
  // legacy loader has a constant key and keeps its explicit toggle resets.
  // Losing strategies.read must never withdraw an authorised account book.
  private readonly bookScope = computed(() => {
    const d = this.deps;
    const identity = d.readability?.identity();
    return identity
      ? JSON.stringify([
          identity,
          d.symbol(),
          d.accountScope.accountIdsKey(),
          d.readability!.orders(),
        ])
      : '';
  });
  private readonly key = computed(() => {
    const book = this.bookScope();
    return book ? JSON.stringify([book, this.deps.readability!.paper()]) : '';
  });
  private scoped<T>(initial: () => T, source = this.bookScope) {
    return linkedSignal({ source, computation: initial });
  }

  readonly openPositions = this.scoped<ChartPosition[]>(() => []);
  readonly workingOrders = this.scoped<OrderDto[]>(() => []);
  /** P1-E: completed reads of the open positions / working orders (a successful answer applied), counted. */
  readonly positionsReadSeq = signal(0);
  readonly ordersReadSeq = signal(0);
  readonly closedPositions = this.scoped<ChartPosition[]>(() => []);
  readonly signalMarkers = this.scoped<ChartMarker[]>(() => [], this.key);
  readonly rungMarkers = this.scoped<ChartMarker[]>(() => [], this.key);
  /** The symbol's paper trades (open and recently closed), drawn when positions or closed trades are shown. */
  readonly paperTrades = this.scoped<PaperChartTradeDto[]>(() => [], this.key);
  /** The endpoint cap applies before local filtering and repeated rows. */
  readonly paperReceived = this.scoped(() => 0, this.key);
  /** Keep the last whole-symbol page for picker counts and immediate restore. */
  readonly isolatedPaper = this.scoped<{ rows: PaperChartTradeDto[]; received: number } | null>(
    () => null,
    this.key,
  );
  private paperIds: number[] = [];

  readonly positionFeed = this.scoped<ReadState<ChartPosition>>(() => ({ kind: 'loading' }));
  readonly orderFeed = this.scoped<ReadState<OrderDto>>(() => ({ kind: 'loading' }));
  readonly paperNotice = this.scoped(() => '', this.key);
  readonly closedNotice = this.scoped(() => '');
  private book = new Subscription();
  private pendingReads = 0;
  private bookDue = false;
  private paperRequest?: Subscription;
  private readonly reads?: RequestSequencer;

  constructor(private readonly deps: TradeLayersDeps) {
    if (deps.readability) {
      this.reads = new RequestSequencer();
      deps.destroyRef.onDestroy(() => {
        this.book.unsubscribe();
        this.paperRequest?.unsubscribe();
        this.reads!.dispose();
      });
    }
  }

  // Changing interval invalidates outstanding requests without erasing the
  // last known exposure for the same symbol and account while it refreshes.
  private selection(key: string): string {
    return JSON.stringify([key, this.deps.readability?.resolution?.()]);
  }

  private current(key: string): boolean {
    return this.key() === key && this.reads?.current === this.selection(key);
  }

  /** One trailing refresh if the engine changed the book while it was
   * loading. A stream of price events cannot keep cancelling the same read. */
  refreshBook(): void {
    const key = this.key();
    if (!this.reads || !key || this.reads.current !== this.selection(key)) return;
    if (this.pendingReads) this.bookDue = true;
    else this.readBook();
  }

  /** Only symbol, account, session and realtime changes reload the book.
   * Retain last known data on a failure within the same context. A denied
   * read or a change of context always drops the previous rows. */
  private readBook(): void {
    const d = this.deps;
    const access = d.readability!;
    const key = this.key();
    const symbol = d.symbol();
    const ids = [...d.accountScope.accountIds()];
    this.book.unsubscribe();
    const reads = this.reads!;
    reads.select(this.selection(key));
    this.book = new Subscription();
    this.bookDue = false;
    this.pendingReads = 0;
    if (!key || !ids.length || !access.orders()) {
      const state = !access.orders()
        ? ({ kind: 'hidden' } as const)
        : ({ kind: 'unavailable', reason: 'no active account scope' } as const);
      this.positionFeed.set(state);
      this.orderFeed.set(state);
      return;
    }
    const positions = reads.begin('positions');
    const orders = reads.begin('orders');
    const closed = reads.begin('closed');
    const valid = (row: { tradingAccountId?: number; symbol: string | null }) =>
      row.symbol?.toUpperCase() === symbol.toUpperCase() &&
      row.tradingAccountId != null &&
      ids.includes(row.tradingAccountId);
    const failedPositions = (denied: boolean) => {
      if (!this.current(key)) return;
      if (denied) this.openPositions.set([]);
      this.positionFeed.set(
        denied
          ? { kind: 'hidden' }
          : { kind: 'unavailable', reason: 'position read failed', previous: this.openPositions() },
      );
    };
    const failedOrders = (denied: boolean) => {
      if (!this.current(key)) return;
      if (denied) this.workingOrders.set([]);
      this.orderFeed.set(
        denied
          ? { kind: 'hidden' }
          : { kind: 'unavailable', reason: 'order read failed', previous: this.workingOrders() },
      );
    };
    const book = this.book;
    this.pendingReads = 3; // open positions, working order group and closed positions
    const track = (read: Subscription) => {
      book.add(read);
      read.add(() => {
        if (book.closed || book !== this.book) return;
        this.pendingReads--;
        if (!this.pendingReads && this.bookDue) this.refreshBook();
      });
    };
    track(
      d.positions
        .list({
          currentPage: 1,
          itemCountPerPage: 50,
          filter: {
            symbol,
            status: 'Open',
            statuses: OPEN_POSITION_STATUSES,
            tradingAccountIds: ids,
          },
          sortBy: 'id',
          sortDirection: 'desc',
        })
        .pipe(onlyCurrent(reads, positions))
        .subscribe({
          next: (res) => {
            if (!this.current(key)) return;
            if (deniedReadCode(res?.responseCode)) return failedPositions(true);
            if (!res?.status || !Array.isArray(res.data?.data)) return failedPositions(false);
            const rows = res.data.data.filter(valid);
            this.openPositions.set(rows);
            this.positionsReadSeq.update((n) => n + 1);
            this.positionFeed.set({
              kind: 'ready',
              rows,
              capped: res.data.pager?.totalItemCount > res.data.data.length,
            });
          },
          error: (err) => failedPositions(deniedReadError(err)),
        }),
    );
    track(
      forkJoin(
        WORKING_ORDER_STATUSES.map((status) =>
          d.orders
            .list({
              currentPage: 1,
              itemCountPerPage: WORKING_ORDERS_PAGE,
              filter: { search: symbol, status, tradingAccountIds: ids },
              sortBy: 'id',
              sortDirection: 'desc',
            })
            .pipe(
              // A refusal for one status withdraws the entire book now. Waiting
              // for forkJoin lets a slow sibling delay or mask the denial.
              tap((res) => {
                if (deniedReadCode(res?.responseCode))
                  throw new ApiError(res.responseCode, 'Order read denied', res);
              }),
            ),
        ),
      )
        .pipe(onlyCurrent(reads, orders))
        .subscribe({
          next: (responses) => {
            if (!this.current(key)) return;
            if (responses.some((r) => !r?.status || !Array.isArray(r.data?.data)))
              return failedOrders(false);
            const all = new Map<number, OrderDto>();
            let capped = false;
            for (const res of responses) {
              const page = res.data!;
              if (page.pager?.totalItemCount > page.data.length) capped = true;
              for (const order of page.data) if (valid(order)) all.set(order.id, order);
            }
            const rows = [...all.values()];
            this.workingOrders.set(rows);
            this.ordersReadSeq.update((n) => n + 1);
            this.orderFeed.set({ kind: 'ready', rows, capped });
          },
          error: (err) => failedOrders(deniedReadError(err)),
        }),
    );
    const closedFailed = (denied: boolean) => {
      if (!this.current(key)) return;
      if (denied) this.closedPositions.set([]);
      this.closedNotice.set(
        denied ? 'Closed trades hidden · needs orders.read' : 'Closed trades unavailable',
      );
    };
    track(
      d.positions
        .list({
          currentPage: 1,
          itemCountPerPage: 200,
          filter: { symbol, status: 'Closed', tradingAccountIds: ids },
          sortBy: 'openedAt',
          sortDirection: 'desc',
        })
        .pipe(onlyCurrent(reads, closed))
        .subscribe({
          next: (res) => {
            if (!this.current(key)) return;
            if (deniedReadCode(res?.responseCode)) return closedFailed(true);
            if (!res?.status || !Array.isArray(res.data?.data)) return closedFailed(false);
            this.closedPositions.set(res.data.data.filter(valid));
            this.closedNotice.set(
              res.data.pager?.totalItemCount > res.data.data.length ? 'Closed trades capped' : '',
            );
          },
          error: (err) => closedFailed(deniedReadError(err)),
        }),
    );
  }

  /**
   * Each trade layer's newest request: a reply for an older one — another symbol, another account
   * scope, a toggle since switched off — is dropped (CC-09: a slow EURUSD reply painted EURUSD's
   * stop and target on GBPUSD).
   */
  private readonly loads = { positions: 0, orders: 0, closed: 0, rungs: 0, signals: 0, paper: 0 };

  /**
   * Load this symbol's trade layers onto the chart: open positions, working orders, closed trades,
   * martingale rungs and signals — each only when its toggle is on. Called on a symbol switch, an
   * account switch, a toggle, and whenever the engine reports a fill, a position change or a new
   * signal (realtime, {@link scheduleTradeRefresh}); before CC-09 they loaded once and never
   * followed a fill.
   *
   * Filtered by symbol and account server-side via the nested `filter` object — sent flat the
   * criteria are discarded in silence and the handler answers with page 1 of the whole table — and
   * re-checked here (`positionLines` / `orderLines`). The field names differ per query: positions
   * filter on `symbol`; orders and trade signals have NO `symbol` field (their `OrderQueryFilter` /
   * `TradeSignalQueryFilter` ignore it) and narrow on `search`, a contains-match on the symbol —
   * so the exact symbol is re-checked client-side.
   */
  load(): void {
    if (this.deps.readability) {
      this.readBook();
      this.loadPaper();
      this.loadSignals();
      return;
    }
    const d = this.deps;
    const symbol = d.symbol();
    // The header's account scope. Positions and orders belong to an account, so only the selected
    // account's are drawn (an aggregate scope draws its accounts'). An empty scope means no live
    // account — draw none rather than falling back to the whole fleet.
    const accountIds = Array.from(d.accountScope.accountIds());
    const accountKey = d.accountScope.accountIdsKey();
    /** The chart still shows what this request was for. */
    const current = () => symbol === d.symbol() && accountKey === d.accountScope.accountIdsKey();
    const loads = this.loads;

    if (!d.showPositions()) {
      loads.positions++;
      this.openPositions.set([]);
    } else {
      const seq = ++loads.positions;
      d.positions
        .list({
          currentPage: 1,
          itemCountPerPage: 50,
          filter: {
            symbol,
            status: 'Open',
            statuses: OPEN_POSITION_STATUSES,
            tradingAccountIds: accountIds,
          },
        })
        .pipe(takeUntilDestroyed(d.destroyRef))
        .subscribe((res) => {
          if (seq !== loads.positions || !current() || !res?.status || !res.data) return;
          this.openPositions.set((res.data.data ?? []) as ChartPosition[]);
        });
    }

    // ── Working orders ────────────────────────────────────────────────────
    //
    // Only orders that can still fill (orderLines). A filled order is already a
    // position and is drawn as one; a cancelled one is history. The engine's order filter
    // takes ONE status, so each working status is asked for separately — a single
    // newest-50 page of every status let a busy symbol's fills and cancels push its
    // working orders off the chart.
    if (!d.showOrders()) {
      loads.orders++;
      this.workingOrders.set([]);
    } else {
      const seq = ++loads.orders;
      forkJoin(
        WORKING_ORDER_STATUSES.map((status) =>
          d.orders.list({
            currentPage: 1,
            itemCountPerPage: WORKING_ORDERS_PAGE,
            filter: { search: symbol, status, tradingAccountIds: accountIds },
            sortBy: 'id',
            sortDirection: 'desc',
          }),
        ),
      )
        .pipe(takeUntilDestroyed(d.destroyRef))
        .subscribe({
          next: (replies) => {
            // All three or nothing: a partial set would erase working orders from the chart.
            if (seq !== loads.orders || !current()) return;
            if (replies.some((r) => !r?.status || !r.data)) return;
            const sym = symbol.toUpperCase();
            const byId = new Map<number, OrderDto>();
            for (const r of replies)
              for (const o of r!.data!.data ?? [])
                if ((o.symbol ?? '').toUpperCase() === sym) byId.set(o.id, o);
            this.workingOrders.set([...byId.values()]);
          },
          error: () => {
            /* keep the last drawn orders; the next refresh tries again */
          },
        });
    }

    // ── Closed trades ─────────────────────────────────────────────────────
    //
    // The most recent closed positions of the symbol in scope; their fills are pinned to the bars
    // they happened in, and those before the loaded history drop off the chart (applyMarkers).
    if (!d.showClosedTrades()) {
      loads.closed++;
      this.closedPositions.set([]);
    } else {
      const seq = ++loads.closed;
      d.positions
        .list({
          currentPage: 1,
          itemCountPerPage: 200,
          filter: { symbol, status: 'Closed', tradingAccountIds: accountIds },
          sortBy: 'openedAt',
          sortDirection: 'desc',
        })
        .pipe(takeUntilDestroyed(d.destroyRef))
        .subscribe((res) => {
          if (seq !== loads.closed || !current() || !res?.status || !res.data) return;
          this.closedPositions.set((res.data.data ?? []) as ChartPosition[]);
        });
    }

    this.loadPaper();

    this.loadSignals();
  }

  /** Returning to a held series refreshes actual exposure. Display actions cannot POST a signal search. */
  holdForFocus(): () => void {
    const key = this.key(),
      signals = this.signalMarkers(),
      rungs = this.rungMarkers();
    return () => {
      this.readBook();
      this.loadPaper();
      if (key && this.current(key) && this.deps.showOverlays()) {
        this.signalMarkers.set(signals);
        this.rungMarkers.set(rungs);
      }
    };
  }

  loadSignals(): void {
    const d = this.deps;
    const symbol = d.symbol();
    const accountKey = d.accountScope.accountIdsKey();
    const key = this.key();
    const reads = this.reads;
    const current = () =>
      symbol === d.symbol() &&
      accountKey === d.accountScope.accountIdsKey() &&
      key === this.key() &&
      (!reads || reads.current === this.selection(key));
    const loads = this.loads;
    // Start both channels even when switching off, invalidating pending replies.
    const rungs = reads?.begin('rungs');
    const signals = reads?.begin('signals');
    if (!d.showOverlays() || (reads && (!key || !current()))) {
      loads.rungs++;
      loads.signals++;
      this.signalMarkers.set([]);
      this.rungMarkers.set([]);
      return;
    }
    const inScope = d.inTradeScope();

    // ── Martingale rungs ──────────────────────────────────────────────────
    //
    // Each closed rung is pinned to the BAR it closed on, not to a price line:
    // a chain's rungs are events in sequence, and stacking six horizontal lines
    // on the price scale buries the candles the operator is reading.
    const rungSeq = ++loads.rungs;
    d.martingale
      .getOverview({ maxChains: 40 })
      .pipe(reads && rungs ? onlyCurrent(reads, rungs) : takeUntilDestroyed(d.destroyRef))
      .subscribe({
        next: (overview) => {
          if (rungSeq !== loads.rungs || !current()) return;
          const chains = (overview?.chains ?? []).filter(
            (c) =>
              (c.symbol ?? '').toUpperCase() === symbol.toUpperCase() &&
              inScope(c.tradingAccountId),
          );
          const marks: ChartMarker[] = [];
          for (const chain of chains) {
            for (const entry of chain.ledger ?? []) {
              const at = Date.parse(entry.closedAtUtc ?? '');
              if (Number.isNaN(at)) continue;
              const loss = String(entry.outcome) === 'Loss';
              marks.push({
                time: at,
                ...(d.readability ? { recordId: entry.positionId } : {}),
                position: 'belowBar',
                shape: 'square',
                color: loss ? '#EF5350' : '#26A69A',
                text: `R${entry.depthAfter}`,
              });
            }
          }
          this.rungMarkers.set(marks);
        },
        // The ladder module can be off entirely; that is not an error worth a
        // toast, it just means there are no rungs to draw.
        error: () => {
          if (rungSeq === loads.rungs && (!reads || current())) this.rungMarkers.set([]);
        },
      });

    const signalSeq = ++loads.signals;
    d.signals
      .list({
        currentPage: 1,
        itemCountPerPage: 100,
        // TradeSignalQueryFilter has no `symbol`: `search` is its symbol match (contains,
        // so the exact symbol is re-checked below).
        filter: { search: symbol },
        sortBy: 'id',
        sortDirection: 'desc',
      })
      .pipe(reads && signals ? onlyCurrent(reads, signals) : takeUntilDestroyed(d.destroyRef))
      .subscribe((res) => {
        if (signalSeq !== loads.signals || !current() || !res?.status || !res.data) return;
        const rows = (res.data.data ?? []).filter(
          (s) => (s.symbol ?? '').toUpperCase() === symbol.toUpperCase(),
        );
        const marks: ChartMarker[] = [];
        for (const s of rows) {
          const at = Date.parse(s.generatedAt ?? '');
          // A signal with no readable timestamp cannot be pinned to a bar; a
          // NaN time makes the library drop the whole batch silently.
          if (Number.isNaN(at)) continue;
          const long = String(s.direction).toLowerCase().includes('buy');
          marks.push({
            time: at,
            ...(d.readability ? { recordId: s.id } : {}),
            position: long ? 'belowBar' : 'aboveBar',
            shape: long ? 'arrowUp' : 'arrowDown',
            color: long ? '#26A69A' : '#EF5350',
            text: `#${s.id}`,
          });
        }
        this.signalMarkers.set(marks);
      });
  }

  /** This control can only re-read the paper GET. It never reloads the book. */
  selectPaper(ids: readonly number[]): void {
    if (!this.deps.readability) return;
    const next = [...new Set(ids)].sort((a, b) => a - b);
    if (next.join(',') === this.paperIds.join(',')) return;
    this.paperIds = next;
    this.isolatedPaper.set(null);
    this.loadPaper();
  }

  /**
   * The symbol's paper trades (2026-12-03): every strategy's paper executions on it — the open ones as lines, the
   * filled and closed ones as markers. Not account-scoped. Loaded with the other layers and on the page's own timer
   * (paper fills raise no realtime trade event).
   */
  loadPaper(): void {
    const d = this.deps;
    const loads = this.loads;
    const symbol = d.symbol();
    if (d.readability) {
      const key = this.key();
      this.paperRequest?.unsubscribe();
      const reads = this.reads!;
      const ticket = reads.begin('paper');
      if (!key || reads.current !== this.selection(key) || !d.paper || !d.readability.paper()) {
        this.paperTrades.set([]);
        this.paperReceived.set(0);
        this.isolatedPaper.set(null);
        this.paperNotice.set(
          !d.readability.paper() ? 'Paper trades hidden · needs strategies.read' : '',
        );
        return;
      }
      const failed = (hidden: boolean, missing = false) => {
        if (!this.current(key)) return;
        if (hidden) {
          this.paperTrades.set([]);
          this.paperReceived.set(0);
          this.isolatedPaper.set(null);
        }
        this.paperNotice.set(
          hidden
            ? 'Paper trades hidden · needs strategies.read'
            : missing
              ? 'Paper trades not available on this engine'
              : 'Paper trades unavailable',
        );
      };
      const ids = this.paperIds;
      const api = d.paper;
      const read = ids.length
        ? api
            .getChartTrades(symbol, 30, ids)
            .pipe(
              catchError((err) =>
                err?.status === 404 ? api.getChartTrades(symbol, 30) : throwError(() => err),
              ),
            )
        : api.getChartTrades(symbol, 30);
      this.paperRequest = read.pipe(onlyCurrent(reads, ticket)).subscribe({
        next: (res) => {
          if (!this.current(key) || ids !== this.paperIds) return;
          if (deniedReadCode(res?.responseCode)) return failed(true);
          if (!res?.status || !Array.isArray(res.data)) return failed(false);
          // A correction replaces the entire execution, including a withdrawn
          // exit. Use the final occurrence in this answer, never price or time.
          // A rolled-back engine can ignore strategyIds. An unrelated
          // strategy must never displace a selected row, even on fallback.
          const executions = new Map<number, PaperChartTradeDto>();
          for (const row of res.data)
            if (
              row.symbol?.toUpperCase() === symbol.toUpperCase() &&
              !row.isSynthetic &&
              (!ids.length || ids.includes(row.strategyId))
            )
              executions.set(row.id, row);
          const rows = [...executions.values()];
          if (ids.length) {
            this.isolatedPaper.set({ rows, received: res.data.length });
            // Show all restores this page while its GET is pending. Keep
            // corrections to existing executions without importing older ones.
            this.paperTrades.update((page) =>
              page.map((row) => {
                const updated = executions.get(row.id);
                return updated && updated.strategyId === row.strategyId ? updated : row;
              }),
            );
          } else {
            this.paperTrades.set(rows);
            this.paperReceived.set(res.data.length);
          }
          this.paperNotice.set('');
        },
        error: (error) => failed(deniedReadError(error), error?.status === 404),
      });
      return;
    }
    if (!d.paper || (!d.showPositions() && !d.showClosedTrades())) {
      loads.paper++;
      this.paperTrades.set([]);
      return;
    }
    const seq = ++loads.paper;
    d.paper
      .getChartTrades(symbol, 30)
      .pipe(takeUntilDestroyed(d.destroyRef))
      .subscribe({
        next: (res) => {
          if (seq !== loads.paper || symbol !== d.symbol() || !res?.status || !res.data) return;
          this.paperTrades.set(res.data);
        },
        error: () => {
          /* keep the last drawn paper trades; the next refresh tries again */
        },
      });
  }
}
