import { computed, signal, untracked } from '@angular/core';

import type { Bar } from '../datafeed/candle-feed.service';
import { candleDenial } from '../datafeed/candle-access';
import type { RecoverySeries } from '../datafeed/secondary-recovery';
import { SecondaryLoad } from '../datafeed/secondary-load';
import type { TvResolution } from '../datafeed/resolution';
import type { TradingCalendar } from '../datafeed/session-calendar';
import type { BarGrid } from '../datafeed/aggregate';
import { SecondaryTicks, tickPrice, type PriceTick } from '../datafeed/live-tick';
import type { LegendSnapshot } from '../chart/chart-host.component';
import type { ExchangeSessions } from '../indicators/exchange-sessions';
import type { PanelScript } from '../workspace/chart-panels';
import { freshRuns } from '../pages/chart-analysis-page/chart-page.helpers';
import type { ActiveIndicator } from '../chart/chart-host.component';
import { panelLoadError, withView, type PanelLoad, type PanelView } from './split-panels';

/** One of the split view's other charts. */
export interface ComparePanel {
  id: string;
  symbol: string;
  resolution: TvResolution;
  bars: Bar[];
  /** Its oldest bar is the start of the engine's history: scroll-back stops asking (CC-14). */
  historyComplete?: boolean;
  /** Its own built-in studies (CC-I5). */
  indicators: ActiveIndicator[];
  /** Its link group, 1 … 3; 0: not linked (CC-I5). */
  link: number;
  /** Its own Pine indicators (CC-I5). */
  scripts: PanelScript[];
  /** US03: its own style / scale / volume (absent: the main chart's style and scale, no volume). */
  view?: PanelView;
  /** US03: loading, on screen, nothing to show (and why), or failed. */
  load?: PanelLoad;
  recoveryIssue?: string;
}

export type SplitLayoutId = '1' | '2h' | '2v' | '4' | '6' | '8';

export const SPLIT_LAYOUTS: ReadonlyArray<{
  id: SplitLayoutId;
  label: string;
  panels: number;
  name: string;
}> = [
  { id: '1', label: '▢', panels: 0, name: '1 chart' },
  { id: '2h', label: '◫', panels: 1, name: '2 charts side by side' },
  { id: '2v', label: '⊟', panels: 1, name: '2 charts stacked' },
  { id: '4', label: '⊞', panels: 3, name: '4 charts' },
  { id: '6', label: '⊟⊞', panels: 5, name: '6 charts' },
  { id: '8', label: '⊞⊞', panels: 7, name: '8 charts' },
];

/** Page size of a panel's history request. */
const PAGE = 1500;

export interface SplitPanelsDeps {
  /** Absent on the legacy path. Null when market data is unavailable. */
  readScope?: () => string | null;
  /** Detach the linked chart's script subscriptions with its candle reads. */
  retirePanel?: (id: string) => void;
  refused?: (symbol: string) => void;
  feed: {
    getBars(
      symbol: string,
      resolution: TvResolution,
      from: number,
      to: number,
      count: number,
      signal?: AbortSignal,
      current?: () => boolean,
    ): Promise<{ bars: Bar[] }>;
    learnSession(symbol: string, signal?: AbortSignal, current?: () => boolean): Promise<unknown>;
    invalidate?(symbol?: string): void;
    gridOf(symbol: string): BarGrid;
  };
  /** Whether a timeframe is on the engine's session grid (its bars carry their session). */
  isSessionResolution(resolution: TvResolution): boolean;
  /** Why a series has no bars, in words (the main chart's "no data" text). */
  noDataMessage(symbol: string, resolution: TvResolution): string;
  /** The symbols new panels open on, besides those `taken` (US03: the broker's, then the catalogue's). */
  candidates(taken: string[]): string[];
  mainSymbol(): string;
  mainResolution(): TvResolution;
  /** The panel chart host at `index` (scroll-back tells it the page landed). */
  hostAt(index: number): { historyLoaded(): void } | undefined;
  /** The engine's clock. */
  now(): number;
  calendarOf(symbol: string): TradingCalendar | null;
  /** A symbol's trading-calendar code (C1, then the catalogue), for its Exchange-sessions study. */
  calendarCodeOf(symbol: string): string | null;
  loadCalendar(code: string): Promise<ExchangeSessions | null>;
  /** With symbol / interval sync on, the charts linked to `id` follow it (CC-I5). */
  linkSymbol(id: string, symbol: string): void;
  linkInterval(id: string, resolution: string): void;
}

/**
 * US02 (from ChartAnalysisPageComponent, behaviour unchanged): the split view's other charts — the arrangement, each
 * panel's series, bars, legend, own look and load state, scroll-back, live prices, and the Exchange sessions their
 * studies read. The page keeps what ties them to the main chart (focus, link groups, their studies and scripts).
 */
export class SplitPanelsController {
  readonly layout = signal<SplitLayoutId>('1');
  readonly panels = signal<ComparePanel[]>([]);
  /** Each split panel's legend: the bar under its crosshair (CC-12). */
  readonly legends = signal<Record<string, LegendSnapshot>>({});
  /** US03: Pre / Regular / Post sessions by calendar code (loaded once per code). */
  private readonly calendars = signal<Record<string, ExchangeSessions | null>>({});

  constructor(private readonly deps: SplitPanelsDeps) {}

  private focusRefusals?: Set<string>;
  // Keep the existing rooms and prices while the hosts are detached.
  // A temporary layout can reuse a pane id, so never merge by id on Return.
  private readonly heldPanels = signal<ComparePanel[]>([]);
  /** A refusal can replace a detached pane before the next saved-script notification. */
  readonly focusPanels = this.heldPanels.asReadonly();
  readonly recoveryIssue = computed(() =>
    this.panels()
      .map((p) => p.recoveryIssue)
      .filter(Boolean)
      .join(' '),
  );
  readonly focusSymbols = computed(() =>
    this.heldPanels()
      .filter((p) => p.bars.length)
      .map((p) => p.symbol.toUpperCase()),
  );

  /** A superseded layout no longer subscribes to its detached symbols. */
  discardFocus(): void {
    this.focusRefusals = undefined;
    this.heldPanels.set([]);
  }

  /** Focus detaches the hosts. Neither a pending scroll nor a temporary
   * pane reusing an id may publish into their replacements on Return. */
  holdForFocus(): () => void {
    this.syncScope();
    const charts = this.panels();
    const generation = this.generation;
    const refused = (this.focusRefusals = new Set<string>());
    if (this.deps.readScope && this.scope !== null) this.heldPanels.set(charts);
    this.cancelReads();
    return () => {
      if (this.focusRefusals !== refused) return;
      this.syncScope();
      this.cancelReads();
      const held = this.heldPanels();
      this.discardFocus();
      this.panels.set(
        (held.length ? held : charts).map((c) => {
          if (generation !== this.generation || this.scope === null || refused.has(c.symbol))
            return this.unavailable(
              c,
              'Candle access changed during Focus. Retry to load candles.',
            );
          if (c.load?.kind === 'loading')
            return this.unavailable(c, 'Loading stopped during Focus. Retry to load candles.');
          return c;
        }),
      );
    };
  }

  private readonly series = new Map<string, AbortController>();
  private readonly initial = new Map<string, SecondaryLoad>();
  private readonly pages = new Map<string, { abort: AbortController; finish: () => void }>();
  private scope?: string | null;
  private generation = 0;

  private retire(id: string): void {
    this.initial.delete(id);
    this.deps.retirePanel?.(id);
    this.series.get(id)?.abort();
    this.series.delete(id);
    const page = this.pages.get(id);
    if (page) {
      page.abort.abort();
      page.finish();
    }
    if (this.legends()[id]) {
      const rest = { ...this.legends() };
      delete rest[id];
      this.legends.set(rest);
    }
  }

  /** A layout replacement can reuse ids. Retire its reads before attaching the new hosts. */
  cancelReads(): void {
    if (!this.deps.readScope) return;
    // A held pane returned from Focus can have scripts without a candle request.
    const ids = new Set([...this.series.keys(), ...this.pages.keys()]);
    for (const panel of this.panels()) ids.add(panel.id);
    for (const id of ids) this.retire(id);
    this.legends.set({});
  }

  private unavailable(p: ComparePanel, message: string): ComparePanel {
    return {
      ...p,
      bars: [],
      scripts: freshRuns(p.scripts),
      recoveryIssue: undefined,
      historyComplete: false,
      load: { kind: 'error', message },
    };
  }

  /** Resets readers without fetching anything from a display or permission change. */
  syncScope(): void {
    if (!this.deps.readScope) return;
    const scope = this.deps.readScope();
    if (scope === this.scope) return;
    const initial = this.scope === undefined;
    this.scope = scope;
    if (initial && scope !== null) return;
    this.generation++;
    this.heldPanels.set([]);
    this.cancelReads();
    this.calendars.set({});
    const message =
      scope === null
        ? 'Candle access is unavailable. Requires marketdata.read.'
        : 'The candle reader changed. Retry to load candles.';
    this.panels.update((list) => list.map((p) => this.unavailable(p, message)));
  }

  private current(panel: ComparePanel, abort: AbortController): boolean {
    return (
      !abort.signal.aborted &&
      this.scope !== null &&
      this.scope === this.deps.readScope?.() &&
      this.panels().some(
        (p) => p.id === panel.id && p.symbol === panel.symbol && p.resolution === panel.resolution,
      )
    );
  }

  /** Refuse a previous reader's pane even before the scope effect clears its bars. */
  currentReader(): string | null {
    const reader = this.deps.readScope?.();
    return reader && reader === this.scope ? reader : null;
  }

  setLayout(id: SplitLayoutId): void {
    this.layout.set(id);
    const wanted = SPLIT_LAYOUTS.find((l) => l.id === id)?.panels ?? 0;
    const current = this.panels();
    if (current.length === wanted) return;

    if (current.length > wanted) {
      if (this.deps.readScope) for (const p of current.slice(wanted)) this.retire(p.id);
      this.panels.set(current.slice(0, wanted));
      return;
    }
    // New panels open on a different symbol from the primary chart: two
    // identical charts side by side is never what the operator wanted.
    const main = this.deps.mainSymbol();
    const candidates = this.deps.candidates([main, ...current.map((p) => p.symbol)]);
    const added: ComparePanel[] = [];
    for (let i = current.length; i < wanted; i++) {
      const symbol = candidates[i - current.length] ?? main;
      added.push({
        id: `p${Date.now().toString(36)}${i}`,
        symbol,
        resolution: this.deps.mainResolution(),
        bars: [],
        indicators: [],
        link: 0,
        scripts: [],
      });
    }
    this.panels.set([...current, ...added]);
    for (const panel of added) void this.load(panel.id);
  }

  /**
   * A panel's bars (US03): says it is loading, then shows them — or why there are none, or that the request failed,
   * with a retry (a failure used to leave an empty panel saying nothing). An answer for a series the panel has left
   * meanwhile is dropped.
   */
  async load(id: string): Promise<void> {
    this.syncScope();
    const panel = this.panels().find((p) => p.id === id);
    if (!panel) return;
    const { symbol, resolution } = panel;
    let state = panel.load;
    const land = (patch: Partial<ComparePanel>): void => {
      state = patch.load;
      this.panels.update((list) =>
        list.map((p) =>
          p.id === id && p.symbol === symbol && p.resolution === resolution
            ? { ...p, ...patch }
            : p,
        ),
      );
    };
    let guard: [signal?: AbortSignal, current?: () => boolean] = [];
    let initial: SecondaryLoad | undefined;
    if (this.deps.readScope) {
      this.retire(id);
      if (this.scope === null) {
        land(this.unavailable(panel, 'Candle access is unavailable.'));
        return;
      }
      const abort = new AbortController();
      this.series.set(id, abort);
      initial = new SecondaryLoad(symbol, resolution);
      this.initial.set(id, initial);
      guard = [
        abort.signal,
        () => this.current(panel, abort) && this.panels().find((p) => p.id === id)?.load === state,
      ];
      land({
        bars: [],
        recoveryIssue: undefined,
        historyComplete: false,
        load: { kind: 'loading' },
      });
    } else land({ load: { kind: 'loading' } });
    // As on the main chart: the stored grid's candles carry no session (nor the C1 facts), so they are asked for once.
    if (!this.deps.isSessionResolution(resolution))
      void this.deps.feed.learnSession(symbol, ...guard);
    try {
      const { bars } = await this.deps.feed.getBars(
        symbol,
        resolution,
        0,
        Date.now(),
        PAGE,
        ...guard,
      );
      if (guard[1]?.() === false) return;
      const accepted =
        initial?.accept(
          bars,
          this.ticks,
          this.deps.calendarOf(symbol),
          this.deps.feed.gridOf(symbol),
        ) ?? bars;
      land({
        bars: accepted,
        load: bars.length
          ? { kind: 'ready' }
          : { kind: 'empty', message: this.deps.noDataMessage(symbol, resolution) },
      });
      if (accepted.length) initial?.publish(() => this.readySeries(id)[0]);
    } catch (e) {
      if (guard[1]?.() === false) return;
      if (this.deps.readScope && candleDenial(e)) {
        this.refused(id, e);
        return;
      }
      land({ bars: [], load: { kind: 'error', message: panelLoadError(e) } });
    } finally {
      if (initial && this.initial.get(id) === initial) this.initial.delete(id);
    }
  }

  private refused(id: string, error: unknown): void {
    const panel = this.panels().find((p) => p.id === id);
    if (!panel) return;
    this.refuseSymbol(panel.symbol, error);
  }

  private refuseSymbol(symbol: string, error: unknown): void {
    this.deps.feed.invalidate?.(symbol);
    this.deny(symbol, candleDenial(error)?.entitlement ?? undefined);
    this.deps.refused?.(symbol);
  }

  deny(symbol: string, message = 'Candle access is unavailable.'): void {
    this.focusRefusals?.add(symbol);
    if (this.focusRefusals)
      this.heldPanels.update((list) =>
        list.map((p) => (p.symbol === symbol ? this.unavailable(p, message) : p)),
      );
    if (!this.panels().some((p) => p.symbol === symbol)) return;
    for (const p of this.panels()) if (p.symbol === symbol) this.retire(p.id);
    this.panels.update((list) =>
      list.map((p) => (p.symbol === symbol ? this.unavailable(p, message) : p)),
    );
  }

  /**
   * Scroll-back on a split panel (CC-12: panels held their first 1,500 bars and never loaded more):
   * the page before its oldest bar, prepended; an empty page is the start of its history.
   */
  async loadOlder(id: string): Promise<void> {
    this.syncScope();
    if (this.pages.has(id)) return;
    const index = this.panels().findIndex((p) => p.id === id);
    const panel = this.panels()[index];
    const host = () => this.deps.hostAt(index);
    if (!panel?.bars.length || panel.historyComplete || this.scope === null) {
      host()?.historyLoaded();
      return;
    }
    const oldest = panel.bars[0].time;
    let guard: [signal?: AbortSignal, current?: () => boolean] = [];
    let finish = () => host()?.historyLoaded();
    if (this.deps.readScope) {
      const abort = new AbortController();
      const owner = host();
      finish = () => {
        if (this.pages.get(id)?.abort !== abort) return;
        this.pages.delete(id);
        owner?.historyLoaded();
      };
      this.pages.set(id, { abort, finish });
      guard = [
        abort.signal,
        () =>
          this.current(panel, abort) &&
          this.panels().find((p) => p.id === id)?.bars[0]?.time === oldest,
      ];
    }
    try {
      const { bars } = await this.deps.feed.getBars(
        panel.symbol,
        panel.resolution,
        0,
        oldest - 1,
        PAGE,
        ...guard,
      );
      if (guard[1]?.() === false) return;
      const older = bars.filter((b) => b.time < oldest);
      this.panels.update((list) =>
        list.map((p) => {
          // A panel switched meanwhile has bars of its own.
          if (p.id !== id || p.symbol !== panel.symbol || p.resolution !== panel.resolution)
            return p;
          return older.length
            ? { ...p, bars: [...older, ...p.bars.filter((b) => b.time >= oldest)] }
            : { ...p, historyComplete: true };
        }),
      );
    } catch (error) {
      if (guard[1]?.() && candleDenial(error)) this.refused(id, error);
      // Unreachable: the panel keeps what it has, and the next scroll to the edge asks again.
    } finally {
      finish();
    }
  }

  onLegend(id: string, snapshot: LegendSnapshot): void {
    if (
      this.deps.readScope &&
      (this.scope !== this.deps.readScope() ||
        !this.panels().some((p) => p.id === id && p.bars.length))
    )
      return;
    this.legends.update((all) => ({ ...all, [id]: snapshot }));
  }

  setSymbol(id: string, symbol: string, propagate = true): void {
    if (propagate) this.deps.linkSymbol(id, symbol.toUpperCase());
    this.panels.update((list) =>
      list.map((p) =>
        p.id === id
          ? { ...p, symbol: symbol.toUpperCase(), bars: [], scripts: freshRuns(p.scripts) }
          : p,
      ),
    );
    void this.load(id);
  }

  setResolution(id: string, resolution: string, propagate = true): void {
    if (propagate) this.deps.linkInterval(id, resolution);
    this.panels.update((list) =>
      list.map((p) =>
        p.id === id
          ? {
              ...p,
              resolution: resolution as TvResolution,
              bars: [],
              scripts: freshRuns(p.scripts),
            }
          : p,
      ),
    );
    void this.load(id);
  }

  /** US03: one of a panel's own settings; '' follows the main chart again. */
  setView<K extends keyof PanelView>(
    id: string,
    key: K,
    value: PanelView[K] | '' | undefined,
  ): void {
    this.panels.update((list) =>
      list.map((p) =>
        p.id === id ? { ...p, view: withView(p.view, key, value === '' ? undefined : value) } : p,
      ),
    );
  }

  private readonly ticks = new SecondaryTicks();

  recoverySeries(): (RecoverySeries | SecondaryLoad)[] {
    return this.currentReader() ? [...this.readySeries(), ...this.initial.values()] : [];
  }

  private readySeries(newlyLoaded?: string): RecoverySeries[] {
    const reader = this.currentReader(),
      generation = this.generation;
    if (!reader) return [];
    const targets: RecoverySeries[] = [];
    const panels =
      newlyLoaded === undefined
        ? [...this.panels(), ...this.heldPanels()]
        : this.panels().filter((p) => p.id === newlyLoaded);
    for (const panel of panels) {
      if (!panel.bars.length || (panel.load && panel.load.kind !== 'ready')) continue;
      const { symbol, resolution, id, load } = panel;
      const clock = this.ticks.clock(panel.bars[panel.bars.length - 1]);
      const find = () => {
        if (this.currentReader() !== reader || generation !== this.generation) return;
        for (const list of [this.panels, this.heldPanels]) {
          const match = list().find(
            (p) =>
              p.id === id &&
              p.load === load &&
              p.symbol === symbol &&
              p.resolution === resolution &&
              p.bars.length &&
              this.ticks.clock(p.bars[p.bars.length - 1]) === clock,
          );
          if (match) return { list, match };
        }
        return;
      };
      targets.push({
        symbol,
        resolution,
        ticks: this.ticks,
        read: () => find()?.match.bars,
        land: (bars, recoveryIssue) => {
          const owner = find();
          if (owner)
            owner.list.update((list) =>
              list.map((p) => (p === owner.match ? { ...p, bars, recoveryIssue } : p)),
            );
        },
        refused: (error) => this.refuseSymbol(symbol, error),
      });
    }
    return targets;
  }
  /** A live price moves the split panels that show its symbol (CC-12: they were static). */
  applyTick(tick: PriceTick): void {
    if (this.deps.readScope && (this.scope === null || this.scope !== this.deps.readScope()))
      return;
    const symbol = tick?.symbol?.toUpperCase();
    const price = tickPrice(tick);
    if (!symbol || price === null) return;
    for (const load of this.initial.values()) {
      if (load.symbol.toUpperCase() === symbol) load.observe(tick, price, this.deps.now());
    }
    const apply = (panels: ComparePanel[]) => {
      if (!panels.some((p) => p.symbol.toUpperCase() === symbol && p.bars.length)) return panels;
      const now = this.deps.now();
      return panels.map((p) => {
        if (p.symbol.toUpperCase() !== symbol || !p.bars.length) return p;
        // Chart live v2: the bid range since the previous push widens the bar the panel already had.
        const next = this.ticks.apply(
          p.bars,
          tick,
          price,
          now,
          p.resolution,
          this.deps.calendarOf(symbol),
          this.deps.feed.gridOf(symbol),
          !!this.deps.readScope,
        );
        return next ? { ...p, bars: next } : p;
      });
    };
    this.panels.update(apply);
    if (this.focusRefusals && this.deps.readScope) this.heldPanels.update(apply);
  }

  /** US03: a panel symbol's Pre / Regular / Post sessions, once its calendar has loaded. */
  exchangeSessionsOf(symbol: string): ExchangeSessions | null {
    const code = this.deps.calendarCodeOf(symbol);
    return code ? (this.calendars()[code] ?? null) : null;
  }

  /** Load the calendars the panels' symbols need, once per code (the page runs this in an effect). */
  loadCalendars(): void {
    if (this.deps.readScope?.() === null) return;
    const codes = new Set<string>();
    for (const p of this.panels()) {
      const code = this.deps.calendarCodeOf(p.symbol);
      if (code) codes.add(code);
    }
    untracked(() => {
      const generation = this.generation;
      const scope = this.deps.readScope?.();
      const have = this.calendars();
      for (const code of codes) {
        if (code in have) continue;
        this.calendars.update((all) => ({ ...all, [code]: null }));
        void this.deps.loadCalendar(code).then((cal) => {
          if (generation === this.generation && scope === this.deps.readScope?.())
            this.calendars.update((all) => ({ ...all, [code]: cal }));
        });
      }
    });
  }
}
