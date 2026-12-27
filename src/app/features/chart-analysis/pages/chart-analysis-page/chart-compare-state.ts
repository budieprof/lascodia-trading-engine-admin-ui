import { computed, signal, type WritableSignal } from '@angular/core';
import { candleDenial } from '../../datafeed/candle-access';
import type { RecoverySeries } from '../../datafeed/secondary-recovery';
import { SecondaryLoad } from '../../datafeed/secondary-load';

import type { CompareSeriesSpec } from '../../compare/compare-series';
import type { ScaleMode } from '../../chart/chart-host.component';
import type { Bar } from '../../datafeed/candle-feed.service';
import type { TvResolution } from '../../datafeed/resolution';
import type { TradingCalendar } from '../../datafeed/session-calendar';
import type { BarGrid } from '../../datafeed/aggregate';
import { SecondaryTicks, tickPrice, type PriceTick } from '../../datafeed/live-tick';
import { GO_TO_DATE_PAGES, PAGE_BARS } from './chart-page.config';
import { scaleAfterCompare } from './chart-page.helpers';

export interface ChartCompareStateDeps {
  readScope?: () => string | null;
  /** Main series and the symbols currently requested by overlays and studies. */
  selection?: () => string;
  refused?: (symbol: string) => void;
  feed: {
    invalidate?(symbol: string): void;
    getBars(
      symbol: string,
      resolution: string,
      from: number,
      to: number,
      limit: number,
      signal?: AbortSignal,
      current?: () => boolean,
    ): Promise<{ bars: Bar[] }>;
  };
  resolution: () => TvResolution;
  /** The chart's oldest bar (scroll-back extends the compare symbols to it). */
  oldestBarTime: () => number | undefined;
  now: () => number;
  calendarOf: (symbol: string) => TradingCalendar | null;
  /** Where a symbol's stored bars fall (UD02); absent = the UTC epoch grid. */
  gridOf?: (symbol: string) => BarGrid;
  scaleMode: () => WritableSignal<ScaleMode>;
  notify: (text: string) => void;
}

/**
 * The chart page's compare state (U13: moved out of ChartAnalysisPageComponent, behaviour unchanged): the compare
 * overlays and synthetic series (CC-I12) and the other symbols' bars the compare studies read (CC-13), kept live by
 * ticks and extended on scroll-back.
 */
export class ChartCompareState {
  readonly series = signal<CompareSeriesSpec[]>([]);
  /** Other symbols' bars for compare studies, keyed by symbol. */
  readonly bars = signal<Record<string, Bar[]>>({});
  private readonly warnings = signal<Record<string, string>>({});
  readonly issue = computed(() => Object.values(this.warnings()).join(' '));
  private scope?: string | null;
  private generation = 0;
  private readonly reads = new Map<string, AbortController>();
  private readonly initial = new Map<string, SecondaryLoad>();
  private focusRefusals?: Set<string>;
  private paging?: { edge: number; done: Promise<void> };
  private selection?: string;
  // One identity per loaded selection, independent of changing prices.
  private owner = Symbol();
  private held?: {
    owner: symbol;
    resolution: TvResolution;
    bars: Record<string, Bar[]>;
    warnings: Record<string, string>;
  };
  readonly focusSymbols = signal<string[]>([]);

  constructor(private readonly deps: ChartCompareStateDeps) {}

  cancelReads(): void {
    if (this.held?.owner === this.owner) {
      // The layout stayed live until the switch. Preserve any initial
      // answers, history and pushes that landed after entering Focus.
      this.held.bars = this.bars();
      this.held.warnings = { ...this.warnings() };
      this.focusSymbols.set(Object.keys(this.held.bars));
    }
    this.owner = Symbol();
    ++this.request;
    for (const read of this.reads.values()) read.abort();
    this.reads.clear();
    this.initial.clear();
    this.paging = undefined;
  }

  syncScope(): void {
    if (!this.deps.readScope) return;
    const scope = this.deps.readScope();
    if (scope === this.scope) return;
    const initial = this.scope === undefined;
    this.scope = scope;
    if (initial && scope !== null) return;
    this.generation++;
    this.held = undefined;
    this.focusSymbols.set([]);
    const affected = this.reads.size > 0 || !!this.issue() || Object.keys(this.bars()).length > 0;
    this.cancelReads();
    this.bars.set({});
    if (affected)
      this.warnings.set({
        scope:
          scope === null
            ? 'Compare requires marketdata.read.'
            : 'Compare data unavailable after the reader changed. Reload the page.',
      });
  }

  private current(request: number, resolution: string): boolean {
    return (
      request === this.request &&
      resolution === this.deps.resolution() &&
      (!this.deps.readScope ||
        (this.scope !== null &&
          this.scope === this.deps.readScope() &&
          this.selection === this.deps.selection?.()))
    );
  }

  private guard(
    symbol: string,
    request: number,
    resolution: string,
  ): [signal?: AbortSignal, current?: () => boolean] {
    if (!this.deps.readScope) return [];
    const abort = this.reads.get(symbol) ?? new AbortController();
    this.reads.set(symbol, abort);
    return [abort.signal, () => !abort.signal.aborted && this.current(request, resolution)];
  }

  /** A panel using this instrument may have discovered the refusal first. */
  deny(symbol: string): void {
    this.initial.delete(symbol);
    this.focusRefusals?.add(symbol);
    if (this.held?.bars[symbol]) {
      const copy = { ...this.held.bars };
      delete copy[symbol];
      this.held.bars = copy;
      this.held.warnings[symbol] = symbol + ' comparison access is unavailable.';
      this.focusSymbols.set(Object.keys(copy));
    }
    const read = this.reads.get(symbol);
    if (!read && !this.bars()[symbol]) return;
    read?.abort();
    this.reads.delete(symbol);
    const next = { ...this.bars() };
    delete next[symbol];
    this.bars.set(next);
    this.warnings.update((all) => ({
      ...all,
      [symbol]: symbol + ' comparison access is unavailable.',
    }));
  }

  private failed(symbol: string, error: unknown, history = false): void {
    if (candleDenial(error)) {
      this.deps.feed.invalidate?.(symbol);
      this.deny(symbol);
      this.deps.refused?.(symbol);
    } else
      this.warnings.update((all) => ({
        ...all,
        [symbol]:
          symbol +
          (history ? ' older comparison data unavailable.' : ' comparison data unavailable.'),
      }));
  }

  /**
   * Add a compare series. A compare symbol goes on the price's scale, so the scale turns to Percent (each line from
   * 0 % at the first bar on screen) unless it already compares (percent or indexed to 100).
   */
  add(spec: CompareSeriesSpec): void {
    this.series.update((l) => [...l, spec]);
    const scale = this.deps.scaleMode();
    const next = scaleAfterCompare(spec, scale());
    if (next.switched) {
      scale.set('percent');
      this.deps.notify(
        'The price scale is now Percent: each symbol starts at 0 % on the first bar on screen.',
      );
    }
  }

  remove(id: string): void {
    this.series.update((l) => l.filter((c) => c.id !== id));
  }

  /** The layout was replaced. The old comparisons no longer own ticks or recovery. */
  discardFocus(): void {
    this.held = undefined;
    this.focusSymbols.set([]);
    this.focusRefusals = undefined;
  }

  /** Discard reads started in Focus before reinstating the held series. */
  holdForFocus(): () => void {
    this.syncScope();
    const held = this.bars(),
      request = this.request;
    const generation = this.generation;
    const warnings = { ...this.warnings() };
    // Initial answers land as a group. Even a leg that already answered
    // can still be absent from the held snapshot when a switch cancels it.
    const pending = [...this.reads.keys()].filter((symbol) => !held[symbol] && !warnings[symbol]);
    const selection = this.selection;
    const snapshot = {
      bars: held,
      warnings,
      owner: this.owner,
      resolution: this.deps.resolution(),
    };
    if (this.deps.readScope && this.scope !== null) {
      this.held = snapshot;
      this.focusSymbols.set(Object.keys(held));
    }
    const refused = (this.focusRefusals = new Set<string>());
    return () => {
      if (this.focusRefusals !== refused) return;
      this.syncScope();
      this.discardFocus();
      // Keep ticks and pending reads on an unchanged series.
      if (this.request === request || this.generation !== generation) return;
      this.cancelReads();
      this.selection = selection;
      this.owner = snapshot.owner;
      this.bars.set(snapshot.bars);
      for (const symbol of pending) {
        if (snapshot.bars[symbol]) continue;
        snapshot.warnings[symbol] = refused.has(symbol)
          ? symbol + ' comparison access is unavailable.'
          : symbol + ' comparison stopped during Focus. Remove and add the comparison to retry.';
      }
      this.warnings.set(snapshot.warnings);
      for (const symbol of refused) this.deny(symbol);
    };
  }

  private request = 0;
  /**
   * The compare studies' other symbols, on this resolution, back to the chart's oldest bar (CC-13:
   * they read the first 1,500 bars only, never extended nor updated). Ticks keep them live
   * ({@link applyTick}); scroll-back extends them ({@link extendBars}).
   */
  async loadBars(symbols: string[], resolution: TvResolution): Promise<void> {
    if (this.deps.readScope) {
      this.syncScope();
      this.cancelReads();
      this.selection = this.deps.selection?.();
      this.bars.set({});
      this.warnings.set({});
      if (this.scope === null) {
        if (symbols.length) this.warnings.set({ scope: 'Compare requires marketdata.read.' });
        return;
      }
    }
    const request = ++this.request;
    const now = Date.now();
    const next: Record<string, Bar[]> = {};
    await Promise.all(
      symbols.map(async (sym) => {
        const guard = this.guard(sym, request, resolution);
        if (guard.length) this.initial.set(sym, new SecondaryLoad(sym, resolution));
        try {
          const { bars } = await this.deps.feed.getBars(
            sym,
            resolution,
            0,
            now,
            PAGE_BARS,
            ...guard,
          );
          if (guard[1]?.() === false) return;
          next[sym] = bars;
          if (guard.length && !bars.length)
            this.warnings.update((all) => ({
              ...all,
              [sym]: 'No comparison bars for ' + sym + '.',
            }));
        } catch (error) {
          if (guard[1]?.()) this.failed(sym, error);
        }
      }),
    );
    // Drop the result if the operator moved on while it loaded.
    if (!this.current(request, resolution)) return;
    const initial = [...this.initial.values()];
    this.initial.clear();
    if (this.deps.readScope) {
      for (const sym of Object.keys(next)) if (!this.reads.has(sym)) delete next[sym];
      for (const load of initial) {
        const sym = load.symbol;
        if (next[sym]?.length)
          next[sym] = load.accept(
            next[sym],
            this.ticks,
            this.deps.calendarOf(sym),
            this.deps.gridOf?.(sym),
          );
      }
    }
    this.bars.set(next);
    for (const load of initial) {
      if (next[load.symbol]?.length)
        load.publish(() => this.readySeries().find((target) => target.symbol === load.symbol));
    }
    const oldest = this.deps.oldestBarTime();
    if (oldest !== undefined) void this.extendBars(oldest);
  }

  /** Extend every compare series back to `oldestMs` (the chart's oldest bar), a page at a time. */
  extendBars(oldestMs: number): Promise<void> {
    if (!this.deps.readScope) return this.extend({ edge: oldestMs });
    this.syncScope();
    if (this.paging) {
      this.paging.edge = Math.min(this.paging.edge, oldestMs);
      return this.paging.done;
    }
    const page = { edge: oldestMs, done: Promise.resolve() };
    this.paging = page;
    page.done = this.extend(page).finally(() => {
      if (this.paging === page) this.paging = undefined;
    });
    return page.done;
  }

  private async extend(pageTarget: { edge: number }): Promise<void> {
    const resolution = this.deps.resolution();
    const request = this.request;
    // A newer chart page can move the edge again while the last symbol
    // is loading. Revisit only earlier symbols which had reached the old
    // target. Keep the original page budget even across those passes.
    const remaining = new Map<string, number>(
      Object.keys(this.bars()).map((sym) => [sym, GO_TO_DATE_PAGES]),
    );
    let target: number;
    do {
      target = pageTarget.edge;
      for (const [sym, budget] of remaining) {
        if (!budget || !this.bars()[sym]?.length) continue;
        if (this.deps.readScope && !this.current(request, resolution)) return;
        const guard = this.guard(sym, request, resolution);
        for (let page = 0; page < budget; page++) {
          const held = this.bars()[sym];
          if (!held?.length || held[0].time <= pageTarget.edge) break;
          remaining.set(sym, 0);
          let older: Bar[] = [];
          try {
            const res = await this.deps.feed.getBars(
              sym,
              resolution,
              0,
              held[0].time - 1,
              PAGE_BARS,
              ...guard,
            );
            older = res.bars.filter((b) => b.time < held[0].time);
          } catch (error) {
            if (guard[1]?.()) this.failed(sym, error, true);
            break;
          }
          if (!this.current(request, resolution)) return;
          if (guard[0]?.aborted) break;
          if (guard.length && this.warnings()[sym]) {
            const remaining = { ...this.warnings() };
            delete remaining[sym];
            this.warnings.set(remaining);
          }
          if (!older.length) break;
          remaining.set(sym, budget - page - 1);
          this.bars.update((all) => {
            const current = all[sym] ?? [];
            return {
              ...all,
              [sym]: [...older.filter((b) => b.time < (current[0]?.time ?? Infinity)), ...current],
            };
          });
        }
      }
    } while (pageTarget.edge < target);
  }

  private readonly ticks = new SecondaryTicks();

  recoverySeries(): (RecoverySeries | SecondaryLoad)[] {
    const pending = this.current(this.request, this.deps.resolution())
      ? [...this.initial.values()]
      : [];
    return [...this.readySeries(), ...pending];
  }

  private readySeries(): RecoverySeries[] {
    const reader = this.deps.readScope?.(),
      generation = this.generation;
    if (!reader || reader !== this.scope) return [];
    const targets: RecoverySeries[] = [];
    const collect = (owner: symbol, resolution: TvResolution, bars: Record<string, Bar[]>) => {
      for (const symbol of Object.keys(bars)) {
        if (!bars[symbol]?.length) continue;
        const read = () => {
          if (this.deps.readScope?.() !== reader || generation !== this.generation) return;
          if (
            owner === this.owner &&
            (this.current(this.request, resolution) || this.held?.owner === owner)
          )
            return this.bars()[symbol];
          if (owner === this.held?.owner && this.focusSymbols().includes(symbol))
            return this.held.bars[symbol];
          return;
        };
        targets.push({
          symbol,
          resolution,
          ticks: this.ticks,
          read,
          refused: (error) => this.failed(symbol, error),
          land: (next, issue) => {
            if (!read()) return;
            const update = (warnings: Record<string, string>) => {
              const copy = { ...warnings };
              const key = 'recovery|' + symbol;
              if (issue) copy[key] = issue;
              else delete copy[key];
              return copy;
            };
            if (owner === this.owner) {
              this.bars.update((all) => ({ ...all, [symbol]: next }));
              this.warnings.update(update);
            } else if (this.held?.owner === owner) {
              this.held.bars = { ...this.held.bars, [symbol]: next };
              this.held.warnings = update(this.held.warnings);
            }
          },
        });
      }
    };
    collect(
      this.owner,
      this.held?.owner === this.owner ? this.held.resolution : this.deps.resolution(),
      this.bars(),
    );
    if (this.held && this.held.owner !== this.owner)
      collect(this.held.owner, this.held.resolution, this.held.bars);
    return targets;
  }

  /** A live price of a compare study's other symbol moves its bars (CC-13). */
  applyTick(tick: PriceTick): void {
    const symbol = tick?.symbol?.toUpperCase();
    // UD05: a venue's last trade / mid, MT5's bid (`tickPrice`).
    const price = tickPrice(tick);
    if (!symbol || price === null) return;
    if (this.deps.readScope && (!this.scope || this.scope !== this.deps.readScope())) return;
    const initial = this.initial.get(symbol);
    if (initial && this.current(this.request, initial.resolution))
      initial.observe(tick, price, this.deps.now());
    const move = (bars: Bar[], resolution: TvResolution) =>
      this.ticks.apply(
        bars,
        tick,
        price,
        this.deps.now(),
        resolution,
        this.deps.calendarOf(symbol),
        this.deps.gridOf?.(symbol),
        !!this.deps.readScope,
      );
    const focus = this.held;
    if (focus && focus.owner !== this.owner && focus.bars[symbol]?.length) {
      const moved = move(focus.bars[symbol], focus.resolution);
      if (moved) focus.bars = { ...focus.bars, [symbol]: moved };
    }
    const held = this.bars()[symbol];
    if (!held?.length) return;
    const retained = focus?.owner === this.owner;
    if (!retained && this.deps.readScope && !this.current(this.request, this.deps.resolution()))
      return;
    const next = move(held, retained ? focus.resolution : this.deps.resolution());
    if (next) this.bars.update((all) => ({ ...all, [symbol]: next }));
  }
}
