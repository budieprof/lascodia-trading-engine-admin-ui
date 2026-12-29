import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { EmptyError, firstValueFrom, timeout, TimeoutError } from 'rxjs';
import { ChartLayoutsService } from '@core/services/chart-layouts.service';
import { ApiService } from '@core/api/api.service';
import { ApiError } from '@core/api/api.types';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { chartStorageReader } from '../workspace/chart-storage-reader';
import type { ChartWatchlist, WatchQuote, WatchlistSettings } from './watchlist.model';

/** The quote read's extras (contract C7). */
export interface QuoteOptions {
  /** The last 24 hourly closes per symbol. */
  sparkline?: boolean;
  /** ADR / ATR over the last 14 completed trading days. */
  ranges?: boolean;
}

/** A server-side hotlist kind (`market-data/watchlist-hotlist`). */
export type HotlistKind = 'gainers' | 'losers' | 'movers' | 'atr' | 'range' | 'spread';

export const HOTLISTS: ReadonlyArray<{ kind: HotlistKind; label: string }> = [
  { kind: 'gainers', label: 'Top gainers' },
  { kind: 'losers', label: 'Top losers' },
  { kind: 'movers', label: 'Biggest moves' },
  { kind: 'atr', label: 'Most volatile (ATR %)' },
  { kind: 'range', label: 'Most stretched (range % of ADR)' },
  { kind: 'spread', label: 'Widest spread' },
];

export interface HotlistItem {
  symbol: string;
  /** The ranked value, in the list's unit. */
  value: number;
  quote: WatchQuote;
}

export interface Hotlist {
  kind: HotlistKind;
  title: string;
  unit: '%' | 'pips';
  considered: number;
  asOfUtc: string;
  items: HotlistItem[];
}

/** The engine's cap on symbols per quote read (a watchlist holds at most this many). */
export const MAX_QUOTE_SYMBOLS = 400;

const SILENT = { silent: true };
const SAVE_DEBOUNCE_MS = 600;
const SAVE_TIMEOUT_MS = 15_000;

interface Change {
  timer?: ReturnType<typeof setTimeout>;
  sending?: ChartWatchlist;
  failed?: boolean;
  refused?: boolean;
  delay: number;
  // A lost POST response is ambiguous until a list read resolves it.
  missingAnswer?: ChartWatchlist;
}

function bodyOf(list: ChartWatchlist) {
  const { name, sections, settings, isActive, sortOrder } = list;
  return { name, sections, settings: settings ?? null, isActive, sortOrder };
}

function transient(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  return (
    status === 0 ||
    status === 408 ||
    (status !== undefined && status >= 500) ||
    err instanceof TimeoutError ||
    err instanceof EmptyError ||
    err instanceof TypeError
  );
}

/**
 * Engine-backed chart watchlists (`/chart-watchlist`) plus the daily-change
 * quote snapshot (`/market-data/watchlist-quotes`).
 *
 * Lists live in the engine, not the browser, so a watchlist built on one
 * machine is there on the next — the same contract as chart drawings. Edits
 * are applied locally at once and written back debounced, so dragging a row
 * or cycling a flag never waits on the network.
 */
@Injectable({ providedIn: 'root' })
export class WatchlistService {
  private readonly api = inject(ApiService);
  private readonly readability =
    inject(FeatureFlagsService, { optional: true })?.isOn('chart-readability') ?? false;
  private readonly reader = chartStorageReader(this.readability);

  readonly lists = signal<ChartWatchlist[]>([]);
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly active = computed(() => {
    const all = this.lists();
    return all.find((l) => l.isActive) ?? all[0] ?? null;
  });

  private saveTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly changes = new Map<number, Change>();
  private readonly unsaved = signal(false);
  private readonly failedAction = signal<string | null>(null);
  private revision = 0;
  private leaving = false;

  constructor() {
    if (!this.readability || typeof window === 'undefined') return;
    const remote = inject(ChartLayoutsService, { optional: true });
    const hide = () => {
      if (this.leaving || !this.reader.current()) return;
      this.leaving = true;
      for (const [id, change] of this.changes) {
        clearTimeout(change.timer);
        change.timer = undefined;
        const list = this.lists().find((l) => l.id === id);
        // Even an in-flight PUT may be cancelled when the page closes.
        if (id && list && !change.refused)
          remote?.sendOnUnload(`/chart-watchlist/${id}`, 'PUT', bodyOf(list));
      }
    };
    const show = () => {
      if (!this.leaving) return;
      this.leaving = false;
      // A keepalive cannot confirm delivery when restored from the page cache.
      for (const [id, change] of this.changes)
        if (!change.refused && !change.sending) this.schedule(id, change, SAVE_DEBOUNCE_MS);
    };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', show);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', show);
      for (const change of this.changes.values()) clearTimeout(change.timer);
      this.changes.clear();
    });
  }

  /** A seeded list (id 0) being created; later edits wait for its real id. */
  private creating: Promise<ChartWatchlist> | null = null;

  async load(): Promise<void> {
    if (!this.reader.current()) return;
    const revision = this.revision;
    const pending = new Set(this.changes.keys());
    try {
      const lists = await firstValueFrom(
        this.api.getEnvelope<ChartWatchlist[]>('/chart-watchlist', SILENT),
      );
      if (!this.reader.current()) return;
      if (this.readability) {
        // The answer can predate even a completed edit. Never replace a
        // pending seed with a guessed id or drop an omitted dirty list.
        if (revision !== this.revision || pending.has(0)) return;
        const local = this.lists();
        const merged = (lists ?? []).map((list) =>
          pending.has(list.id) ? (local.find((l) => l.id === list.id) ?? list) : list,
        );
        for (const list of local)
          if (pending.has(list.id) && !merged.some((l) => l.id === list.id)) merged.push(list);
        this.lists.set(merged);
      } else this.lists.set(lists ?? []);
      this.error.set(null);
    } catch (err) {
      if (!this.reader.current()) return;
      this.error.set(err instanceof Error ? err.message : 'Watchlists are unavailable.');
    } finally {
      if (this.reader.current()) this.loaded.set(true);
    }
  }

  /**
   * The day snapshot for up to {@link MAX_QUOTE_SYMBOLS} symbols in one request (the engine batches internally).
   * Rejects with the engine's message on failure — the panel shows it rather than an empty list (SP-10).
   */
  quotes(symbols: string[], opts: QuoteOptions = {}): Promise<WatchQuote[]> {
    if (!symbols.length) return Promise.resolve([]);
    if (!this.reader.current()) return Promise.reject(new Error('Watchlist session changed'));
    const qs = new URLSearchParams({ symbols: symbols.slice(0, MAX_QUOTE_SYMBOLS).join(',') });
    if (opts.sparkline) qs.set('sparkline', 'true');
    if (opts.ranges) qs.set('ranges', 'true');
    return firstValueFrom(
      this.api.getEnvelope<WatchQuote[]>(`/market-data/watchlist-quotes?${qs}`, SILENT),
    ).then((q) => {
      if (!this.reader.current()) throw new Error('Watchlist session changed');
      return q ?? [];
    });
  }

  /** A server-side hotlist over the engine's active pairs. */
  hotlist(kind: HotlistKind, take = 20): Promise<Hotlist> {
    if (!this.reader.current()) return Promise.reject(new Error('Watchlist session changed'));
    return firstValueFrom(
      this.api.getEnvelope<Hotlist>(
        `/market-data/watchlist-hotlist?kind=${kind}&take=${take}`,
        SILENT,
      ),
    ).then((hot) => {
      if (!this.reader.current()) throw new Error('Watchlist session changed');
      return hot;
    });
  }

  /** Save a list's columns / sort (SP-I6). */
  setSettings(id: number, settings: WatchlistSettings): void {
    const list = this.lists().find((l) => l.id === id);
    if (list) this.update({ ...list, settings });
  }

  /** Replace a list locally and schedule its write. */
  update(next: ChartWatchlist): void {
    if (!this.reader.current()) return;
    this.lists.update((all) => all.map((l) => (l.id === next.id ? next : l)));
    if (this.readability) {
      this.revision++;
      const change = this.changes.get(next.id) ?? { delay: 1500 };
      this.changes.set(next.id, change);
      change.delay = 1500;
      change.refused = false;
      this.schedule(next.id, change, SAVE_DEBOUNCE_MS);
      return;
    }
    const prev = this.saveTimers.get(next.id);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => this.saveWhenReady(next.id, timer), SAVE_DEBOUNCE_MS);
    this.saveTimers.set(next.id, timer);
  }

  /** Create a list (optionally from another's sections and settings); it becomes the chart's active list unless told not to. */
  async create(
    name: string,
    from?: ChartWatchlist,
    opts: { activate?: boolean } = {},
  ): Promise<ChartWatchlist | null> {
    const body = { name, sections: from?.sections ?? [], settings: from?.settings ?? null };
    const result = await this.write(
      () => this.api.postEnvelope<ChartWatchlist>('/chart-watchlist', body, SILENT),
      from ? 'copied' : 'created',
    );
    const created = result?.value;
    if (!created || !this.reader.current()) return null;
    if (this.readability) this.revision++;
    this.lists.update((all) => [...all, created]);
    if (opts.activate !== false) await this.activate(created.id);
    return created;
  }

  async rename(id: number, name: string): Promise<void> {
    const list = this.lists().find((l) => l.id === id);
    if (list && name.trim()) this.update({ ...list, name: name.trim() });
  }

  async activate(id: number): Promise<void> {
    if (!this.reader.current()) return;
    this.lists.update((all) => all.map((l) => ({ ...l, isActive: l.id === id })));
    if (id !== 0) this.update(this.lists().find((l) => l.id === id)!);
  }

  async remove(id: number): Promise<void> {
    if (!this.reader.current()) return;
    if (id !== 0) {
      const removed = await this.write(
        () => this.api.deleteEnvelope<unknown>(`/chart-watchlist/${id}`, SILENT),
        'deleted',
      );
      if (this.readability && (!removed || !this.reader.current())) return;
    }
    if (this.readability) {
      // The refresh can fail or be overtaken by an edit to a different list.
      this.forget(id);
      this.lists.update((all) => all.filter((list) => list.id !== id));
      this.failedAction.set(null);
    }
    // The engine reseeds a default when the last list goes, so re-read rather than guess.
    await this.load();
  }

  /** Flush pending writes now (page leaving). */
  flush(): void {
    for (const [id, change] of this.changes) {
      if (!change.failed && change.timer) this.send(id, change);
    }
    for (const [id, t] of this.saveTimers) {
      clearTimeout(t);
      this.saveWhenReady(id, t);
    }
  }

  private saveWhenReady(id: number, timer: ReturnType<typeof setTimeout>): void {
    this.reader.whenCurrent(() => {
      // A timer, a panel close and another edit can all span the gap.
      if (this.saveTimers.get(id) !== timer) return;
      this.saveTimers.delete(id);
      void this.persist(id);
    });
  }

  hasUnsaved(): boolean {
    return this.reader.current() && this.unsaved();
  }

  actionError(): string | null {
    return this.reader.current() ? this.failedAction() : null;
  }

  retryUnsaved(): void {
    if (!this.reader.current()) return;
    // Explicit interaction also establishes that the page is active again.
    this.leaving = false;
    for (const [id, change] of this.changes)
      if (change.failed && !change.sending) this.send(id, change);
  }

  private forget(id: number): void {
    clearTimeout(this.changes.get(id)?.timer);
    this.changes.delete(id);
    this.revision++;
    this.status();
  }

  private status(): void {
    const all = [...this.changes.values()];
    this.unsaved.set(all.some((change) => change.failed));
    this.saving.set(all.some((change) => change.sending));
  }

  private schedule(id: number, change: Change, delay: number): void {
    clearTimeout(change.timer);
    const timer = setTimeout(() => {
      if (change.timer === timer) this.send(id, change);
    }, delay);
    change.timer = timer;
  }

  private send(id: number, change: Change): void {
    clearTimeout(change.timer);
    change.timer = undefined;
    this.reader.whenCurrent(() => {
      if (this.leaving || this.changes.get(id) !== change || change.sending || change.timer) return;
      const list = this.lists().find((l) => l.id === id);
      if (!list) return;
      change.sending = list;
      change.refused = false;
      this.status();
      void this.save(list, change);
    });
  }

  private async save(list: ChartWatchlist, change: Change): Promise<void> {
    const { id } = list;
    let created: ChartWatchlist | undefined;
    let posted = false;
    try {
      if (id) {
        await firstValueFrom(
          this.api
            .putEnvelope<ChartWatchlist>(`/chart-watchlist/${id}`, bodyOf(list), SILENT)
            .pipe(timeout(SAVE_TIMEOUT_MS)),
        );
      } else {
        if (change.missingAnswer) {
          const rows = await firstValueFrom(
            this.api
              .getEnvelope<ChartWatchlist[]>('/chart-watchlist', SILENT)
              .pipe(timeout(SAVE_TIMEOUT_MS)),
          );
          const matches = rows.filter((l) => l.id > 0 && l.name === change.missingAnswer?.name);
          if (matches.length === 1) created = matches[0];
          else if (rows.some((l) => l.id > 0))
            throw new Error('The saved watchlist could not be identified.');
        }
        if (!created) {
          if (!this.reader.current() || this.leaving || this.changes.get(id) !== change)
            throw new Error('Watchlist session changed');
          posted = true;
          const { name, sections, settings } = bodyOf(list);
          created = await firstValueFrom(
            this.api
              .postEnvelope<ChartWatchlist>(
                '/chart-watchlist',
                { name, sections, settings },
                SILENT,
              )
              .pipe(timeout(SAVE_TIMEOUT_MS)),
          );
        }
      }
    } catch (err) {
      // Preserve the one recovery attempt for an interrupted session
      // with no response. An explicit rejection survives the gap.
      const interrupted =
        !this.reader.current() &&
        !(err instanceof ApiError) &&
        !(err && typeof err === 'object' && 'status' in err);
      const retry = transient(err);
      if (posted && (retry || interrupted)) change.missingAnswer = list;
      this.reader.whenCurrent(() => {
        if (this.changes.get(id) !== change) return;
        change.sending = undefined;
        const newer = this.lists().find((l) => l.id === id) !== list;
        change.failed = true;
        change.refused = !newer && !retry && !interrupted;
        this.error.set(err instanceof Error ? err.message : 'The watchlist could not be saved.');
        this.status();
        if (newer || (interrupted && !retry)) this.send(id, change);
        else if (retry) {
          this.schedule(id, change, change.delay);
          change.delay = Math.min(change.delay * 2, 30000);
        }
      });
      return;
    }

    this.reader.whenCurrent(() => {
      if (this.changes.get(id) !== change) return;
      const latest = this.lists().find((l) => l.id === id);
      if (!latest) return;
      this.error.set(null);
      this.failedAction.set(null);
      if (created) {
        const adopted = { ...latest, id: created.id, isActive: true };
        this.lists.update((all) => all.map((l) => (l.id === 0 ? adopted : l)));
        if (latest !== list || (!posted && change.missingAnswer !== latest)) {
          this.changes.delete(0);
          change.sending = undefined;
          change.missingAnswer = undefined;
          this.changes.set(adopted.id, change);
          this.update(adopted);
          this.status();
        } else this.forget(0);
      } else if (latest === list) this.forget(id);
      else {
        change.sending = undefined;
        this.send(id, change);
      }
    });
  }

  /** Original flag-off write path. */
  private async persist(id: number): Promise<void> {
    if (id === 0) {
      // The seeded default is not stored yet: the first edit creates it.
      if (!this.creating) {
        const draft = this.lists().find((l) => l.id === 0);
        if (!draft) return;
        this.creating = firstValueFrom(
          this.api.postEnvelope<ChartWatchlist>(
            '/chart-watchlist',
            { name: draft.name, sections: draft.sections, settings: draft.settings ?? null },
            SILENT,
          ),
        );
        try {
          const created = await this.creating;
          this.reader.whenCurrent(() => {
            this.creating = null;
            // Keep the latest edit and adopt only the real id.
            const latest = this.lists().find((l) => l.id === 0) ?? draft;
            this.lists.update((all) =>
              all.map((l) => (l.id === 0 ? { ...latest, id: created.id, isActive: true } : l)),
            );
            if (latest !== draft) this.update({ ...latest, id: created.id, isActive: true });
            this.error.set(null);
          });
        } catch (err) {
          this.creating = null;
          if (this.reader.current())
            this.error.set(
              err instanceof Error ? err.message : 'The watchlist could not be saved.',
            );
        }
      }
      return;
    }
    const list = this.lists().find((l) => l.id === id);
    if (!list) return;
    await this.write(() =>
      this.api.putEnvelope<ChartWatchlist>(
        `/chart-watchlist/${id}`,
        {
          name: list.name,
          sections: list.sections,
          isActive: list.isActive,
          sortOrder: list.sortOrder,
          // Null leaves the stored settings alone (a list never customised).
          settings: list.settings ?? null,
        },
        SILENT,
      ),
    );
  }

  /** Successful DELETE may carry null data. Keep that distinct from failure. */
  private async write<T>(
    call: () => import('rxjs').Observable<T>,
    action?: 'created' | 'copied' | 'deleted',
  ): Promise<{ value?: T } | null> {
    if (!this.reader.current()) return null;
    this.saving.set(true);
    try {
      const request = call();
      const value = await firstValueFrom(
        this.readability ? request.pipe(timeout(SAVE_TIMEOUT_MS)) : request,
      );
      if (!this.reader.current()) return null;
      this.error.set(null);
      this.failedAction.set(null);
      return { value };
    } catch (err) {
      if (!this.reader.current()) {
        return null;
      }
      if (this.readability && action) {
        if (action === 'deleted' && err instanceof ApiError && err.isNotFound) {
          this.error.set(null);
          return {};
        }
        this.failedAction.set(`The watchlist could not be ${action}. Try again.`);
      } else
        this.error.set(err instanceof Error ? err.message : 'The watchlist could not be saved.');
      return null;
    } finally {
      if (this.readability) this.status();
      else this.saving.set(false);
    }
  }
}

/** Ties a flush to a component's lifetime. */
export function flushOnDestroy(service: WatchlistService): void {
  inject(DestroyRef).onDestroy(() => service.flush());
}
