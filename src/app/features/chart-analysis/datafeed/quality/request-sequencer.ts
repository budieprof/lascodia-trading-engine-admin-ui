import { Observable, type MonoTypeOperatorFunction } from 'rxjs';

/**
 * Late answers after a selection change are dropped (roadmap C26, NFR-CH06). A chart's reads belong to one
 * SELECTION: the symbol, the timeframe, the accounts in scope and the organisation. An answer that lands after the
 * operator moved on was asked for the previous selection. Drawn, it would sit under the new symbol's name.
 *
 * {@link RequestSequencer} gives each request a {@link SelectionTicket}. A ticket stops being current when:
 * - the selection changes (every channel, at once); or
 * - a newer request on the SAME channel starts (`positions`, `orders`, …): the newer answer wins, as the
 *   `seq !== loads.positions` checks in the trade-layers loader do by hand.
 *
 * Each selection also has an `AbortSignal` that fires on the change, so an in-flight HTTP read can be cancelled rather
 * than only ignored. Plain TypeScript (rxjs only for {@link onlyCurrent}); no Angular.
 */

/** What a chart's reads are for. Absent parts are not part of the identity. */
export interface Selection {
  symbol: string;
  resolution?: string | null;
  /** The account scope (`AccountScopeService.accountIdsKey()`): a stable string. */
  accounts?: string | null;
  /** The active organisation id. */
  organisation?: string | number | null;
}

/** The identity of a {@link Selection}: symbol upper-cased, the parts in a fixed order. */
export function selectionKey(s: Selection): string {
  return [
    (s.symbol ?? '').trim().toUpperCase(),
    s.resolution ?? '',
    s.accounts ?? '',
    s.organisation ?? '',
  ].join('|');
}

/** One request's claim on the selection it was made for. */
export interface SelectionTicket {
  readonly key: string;
  readonly generation: number;
  readonly channel: string;
  readonly seq: number;
  /** Fires when the selection changes (not when a newer request on the channel starts). */
  readonly signal: AbortSignal;
}

/** Returned by {@link RequestSequencer.settle} for an answer that arrived too late. */
export const LATE: unique symbol = Symbol('late');
export type Late = typeof LATE;

export class RequestSequencer {
  private key: string | null = null;
  private generation = 0;
  private controller = new AbortController();
  private readonly channels = new Map<string, number>();
  private droppedCount = 0;

  /** Answers dropped as late since the sequencer was made (for the development log). */
  get dropped(): number {
    return this.droppedCount;
  }

  /** The current selection's key; null before the first {@link select}. */
  get current(): string | null {
    return this.key;
  }

  /**
   * The chart now shows `selection`. A change cancels every request of the previous one: their tickets stop being
   * current and their `signal` aborts. The same selection again changes nothing. Returns whether it changed.
   */
  select(selection: Selection | string): boolean {
    const key = typeof selection === 'string' ? selection : selectionKey(selection);
    if (key === this.key) return false;
    this.key = key;
    this.generation++;
    this.channels.clear();
    this.controller.abort();
    this.controller = new AbortController();
    return true;
  }

  /**
   * A request on `channel` starts for the current selection. A newer `begin` on the same channel makes this ticket
   * stale. Before any {@link select}, the ticket is for the empty selection.
   */
  begin(channel = 'default'): SelectionTicket {
    if (this.key === null) this.select('');
    const seq = (this.channels.get(channel) ?? 0) + 1;
    this.channels.set(channel, seq);
    return {
      key: this.key!,
      generation: this.generation,
      channel,
      seq,
      signal: this.controller.signal,
    };
  }

  /** Whether an answer to `ticket` may still be shown. */
  isCurrent(ticket: SelectionTicket): boolean {
    return (
      ticket.generation === this.generation &&
      ticket.key === this.key &&
      this.channels.get(ticket.channel) === ticket.seq
    );
  }

  /** Applies `value` with `apply` only while `ticket` is current; counts a late one. Returns whether it applied. */
  accept<T>(ticket: SelectionTicket, value: T, apply: (value: T) => void): boolean {
    if (!this.isCurrent(ticket)) {
      this.droppedCount++;
      return false;
    }
    apply(value);
    return true;
  }

  /**
   * The answer of `pending`, or {@link LATE} when it settles after `ticket` stopped being current. A late failure is
   * {@link LATE} too: an error about a previous selection is not shown either.
   */
  async settle<T>(ticket: SelectionTicket, pending: Promise<T>): Promise<T | Late> {
    try {
      const value = await pending;
      if (this.isCurrent(ticket)) return value;
    } catch (e) {
      if (this.isCurrent(ticket)) throw e;
    }
    this.droppedCount++;
    return LATE;
  }

  /** Count one late answer dropped elsewhere ({@link onlyCurrent}). */
  noteDropped(): void {
    this.droppedCount++;
  }

  /** Cancels every request (the page is going away). */
  dispose(): void {
    this.controller.abort();
    this.generation++;
    this.channels.clear();
    this.key = null;
  }
}

/**
 * An rxjs operator: values (and an error) are passed on only while `ticket` is current; the subscription ends,
 * unsubscribing the source, the moment the selection changes. An `HttpClient` read is then cancelled, not just ignored.
 */
export function onlyCurrent<T>(
  sequencer: RequestSequencer,
  ticket: SelectionTicket,
): MonoTypeOperatorFunction<T> {
  return (source) =>
    new Observable<T>((subscriber) => {
      if (!sequencer.isCurrent(ticket)) {
        subscriber.complete();
        return;
      }
      // Completion runs the teardown below, including when a synchronous
      // subscriber changes selection before source.subscribe has returned.
      const onAbort = () => subscriber.complete();
      ticket.signal.addEventListener('abort', onAbort, { once: true });
      const inner = source.subscribe({
        next: (v) => {
          if (sequencer.isCurrent(ticket)) subscriber.next(v);
          else sequencer.noteDropped();
        },
        error: (e) => (sequencer.isCurrent(ticket) ? subscriber.error(e) : subscriber.complete()),
        complete: () => subscriber.complete(),
      });
      if (ticket.signal.aborted) onAbort();
      return () => {
        ticket.signal.removeEventListener('abort', onAbort);
        inner.unsubscribe();
      };
    });
}
