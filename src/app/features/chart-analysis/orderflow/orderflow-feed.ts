import { DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { MarketDataApiService } from '@core/realtime/marketdata-api.service';
import {
  entitledIn,
  type MyMarketDataEntitlements,
} from '@core/market-data/md-entitlements.service';
import { MarketDataStreamService } from '@core/realtime/marketdata-stream.service';
import {
  consolidatedLabel,
  isConsolidatedId,
  sourceKinds,
  sourceLabel,
  type MdSource,
} from '@core/realtime/marketdata.types';
import { createWebGlHeatSurface } from './gl/heat-gl';
import type { StreamHeatSource } from './heatmap-primitive';
import { StreamHeatmap, streamHeatFits, streamWindowFor } from './stream-heatmap';
import { TradeFeed } from './trade-bubbles';
import { CmeFlowFeed, cmeBarsAsTickBars, cmeFootprintRows } from './cme-flow';
import type { CmeFlowLayerModel } from './cme-flow-primitive';
import { CmeSpotService } from '@core/realtime/cme-spot.service';
import { cmeSpotLabel, futuresSymbolOf } from '@core/realtime/cme-spot';
import type { TradeBubblesModel } from './trade-bubbles-primitive';
import type { Bar } from '../datafeed/candle-feed.service';
import { resolutionMs, type TvResolution } from '../datafeed/resolution';
import { formatUtcShort, shortInstance } from './canvas-text';
import { ChartFlowService } from './chart-flow.service';
import { joinFills, type FillMark } from './fills';
import type { FootprintBar, FootprintLayerModel } from './footprint-primitive';
import {
  clipHeatGrid,
  depthHalfSpan,
  buildHeatGrid,
  foldLiveSnapshot,
  formatBucket,
  heatNeedsFetch,
  heatWindowFor,
  type HeatGrid,
  type HeatWindow,
} from './heatmap-grid';
import { LiveDepthService, type LiveDepth } from './live-depth.service';
import type { FlowPaneModel, OrderFlowModel } from './orderflow-layers';
import type {
  FootprintRowDto,
  OrderFlowSettings,
  OrderFlowView,
  TickBarDto,
  TickBarsDto,
} from './orderflow.types';
import { utcMs } from '../panels/fx-fundamentals';
import {
  FOOTPRINT_MIN_BAR_PX,
  MAX_FLOW_BARS,
  MAX_FOOTPRINT_BARS,
  flowIndexes,
  footprintAllowed,
  footprintCells,
  footprintRowPoints,
  formatRowSize,
  formatRowTicks,
  medianBarRange,
  liquidityPulled,
  tickBarsRequest,
  barEnd,
} from './tick-flow';
import { entitlementRefusalMessage } from '@core/market-data/entitlement-refusal';
import type { InstrumentFacts } from '../datafeed/instrument-facts';
import { coverageNote, cvdTitle, flowOrigin, flowUnitWord, footprintCaption } from './flow-labels';
import {
  cryptoFlowLabel,
  formatFlowVolume,
  realFlowSource,
  realFlowUnit,
  sourceCarries,
  type RealFlowSource,
} from './flow-source';

/** Styles whose bars are built from price, not time: no time-keyed flow can be laid on them. */
export const PRICE_BASED_STYLES: ReadonlySet<string> = new Set([
  'renko',
  'kagi',
  'pnf',
  'line-break',
  'range',
]);

/** What the feed reads of the page. */
export interface OrderFlowFeedDeps {
  settings: () => OrderFlowSettings;
  symbol: () => string;
  resolution: () => string;
  /** The bars the chart plots (Bar Replay's view in replay), UTC opens ascending. */
  bars: () => readonly Bar[];
  /** The chart style (price-based styles get no flow). */
  style: () => string;
  /** What the chart shows (the host's `orderFlowLayers.view()`). */
  view: () => OrderFlowView | null;
  /** The header's account scope (fills are drawn for these accounts only) and its stable key. */
  accountIds: () => readonly number[];
  accountKey: () => string;
  /** Bar Replay's head instant (UTC ms), null when live: nothing after it is fetched or drawn. */
  replayClip: () => number | null;
  /** Digits and pip of the symbol. */
  precision: () => number;
  pipSize: () => number;
  /** Server time (UTC ms). */
  now: () => number;
  /** Whether the event-level WebGL heatmap can run here (default: a WebGL2 context can be made). */
  gpu?: () => boolean;
  /**
   * Tick replay: the footprint rows of [from, to] from the recorded ticks (the bar forming at the head follows the
   * head exactly); null outside tick replay.
   */
  tickFootprint?: (fromUtc: number, toUtc: number) => FootprintRowDto[] | null;
  /**
   * The symbol's instrument facts (ui-instrument): tick size, asset class, base coin, pinned candle source. Absent or
   * still resolving: the feed behaves as before (MT5 points, FX words).
   */
  facts?: () => InstrumentFacts | null;
}

let gpuProbe: boolean | null = null;
/** Whether this browser can run the WebGL2 heatmap (probed once). */
export function webGlHeatAvailable(): boolean {
  if (gpuProbe === null) {
    const s = createWebGlHeatSurface();
    gpuProbe = s !== null;
    s?.dispose();
  }
  return gpuProbe;
}

/** How the heatmap is drawn now: off, bucketed C1 snapshots (canvas 2D), or every book event (WebGL). */
export type HeatMode = 'none' | 'grid' | 'stream';

type LoadState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; message: string };

/** What a flow (C2) answer was asked for. */
interface FlowFetched {
  symbol: string;
  resolution: string;
  /** UTC opens of the first and last bar asked about, and the exclusive end of the last. */
  fromUtc: number;
  toUtc: number;
  endUtc: number;
  /** The newest bar the chart held then. */
  lastBarUtc: number;
  /** Footprint row height: MT5 points, or instrument ticks when `rowTicks` (C4, every non-MT5 symbol). */
  rowPoints?: number;
  rowTicks?: boolean;
  /** The price of one row unit when asked (the tick or the point). */
  rowUnit?: number;
}

/** The newest-first refresh while the live edge is on screen (ticks keep arriving). */
const LIVE_FLOW_REFRESH_MS = 30_000;
const LIVE_FILLS_REFRESH_MS = 60_000;
const DEBOUNCE_MS = 300;
/** A drawn depth band thinner than this (px) gets the "clearer on 15m and below" hint. */
const MIN_BAND_PX = 4;
/** A debounce never holds a fetch back longer than this (replay playing steps faster than the debounce). */
const MAX_DEBOUNCE_MS = 1_500;

/**
 * A source's feeds the organisation may not view (C6), as words; null when all may be (or entitlements are unknown).
 * C27: when the engine could not read the entitlements (`degraded`, only the default rule applies) the refusal says so,
 * so a temporary read failure is not mistaken for a licence decision.
 */
export function sourceRefusal(
  src: Pick<MdSource, 'feeds'>,
  me: MyMarketDataEntitlements | null,
): string | null {
  const lost = Object.values(src.feeds ?? {}).filter(
    (feed): feed is string => !!feed && entitledIn(me, feed, 'display') === false,
  );
  if (!lost.length) return null;
  const refusal = `not entitled to ${[...new Set(lost)].join(', ')}`;
  return me?.degraded
    ? `${refusal} (entitlements could not be read: only the default rule applies for now)`
    : refusal;
}

function errorText(e: unknown): string {
  // Not entitled (engine C6, `-403-entitlement`): the engine's reason names the feed — a state, not a fault.
  const notEntitled = entitlementRefusalMessage(e);
  if (notEntitled) return `not entitled. ${notEntitled}`;
  const m = (e as { message?: unknown })?.message;
  return typeof m === 'string' && m ? m : 'the engine did not answer';
}

/**
 * The page side of the order-flow layers: fetches what the visible window needs (C1 heatmap, C2 tick flow and
 * footprint, C3 fills), keeps the live book folded into the heatmap while the right edge is on screen, holds every
 * layer at the Bar Replay head, and builds the {@link OrderFlowModel} the chart host draws — including the notes that
 * say what each layer is built from and where its data stops.
 *
 * Construct in an injection context (a component field initializer).
 */
export class OrderFlowFeed {
  private readonly api = inject(ChartFlowService);
  private readonly liveDepth = inject(LiveDepthService);
  private readonly auth = inject(AuthService);
  private readonly mdApi = inject(MarketDataApiService);
  private readonly mdStream = inject(MarketDataStreamService);
  private readonly cmeSpot = inject(CmeSpotService);

  /** The market-data sources the caller is entitled to (C7), once a layer that uses them is on; null before. */
  readonly mdSources = signal<MdSource[] | null>(null);
  private sourcesAsked = false;
  /** Bumped when the stream layers' STATE changes (loading / ready / error / source) — not per frame. */
  private readonly streamState = signal(0);
  private streamStateKey = '';
  private readonly redrawListeners = new Set<() => void>();
  private readonly streamHeat = new StreamHeatmap({
    history: (r) => this.mdApi.history(r),
    watch: (spec) => this.mdStream.watch(spec),
    now: () => this.deps.now(),
    point: () => this.point(),
    changed: () => this.streamChanged(),
  });
  private readonly tradeFeed = new TradeFeed({
    history: (r) => this.mdApi.history(r),
    watch: (spec) => this.mdStream.watch(spec),
    now: () => this.deps.now(),
    changed: () => this.streamChanged(),
  });
  /** cme-tier2: the engine's analysis of the real CME tape + book for the window (md/orderflow). */
  private readonly cmeFlow = new CmeFlowFeed({
    orderFlow: (r, venue) =>
      venue === 'crypto' ? this.api.cryptoOrderFlow(r) : this.mdApi.orderFlow(r),
    now: () => this.deps.now(),
    changed: () => this.cmeChanged(),
  });
  /** Bumped when the CME answer or its state changes. */
  private readonly cmeState = signal(0);
  /** The event-level heatmap as the primitive pulls it. */
  private readonly streamSource: StreamHeatSource = {
    layer: () => this.streamHeat.layer(),
    label: 'Broker DOM',
  };

  private readonly heat = signal<{ window: HeatWindow; grid: HeatGrid } | null>(null);
  private readonly heatState = signal<LoadState>({ kind: 'idle' });
  /** The oldest snapshot the engine holds, per symbol, from its last answer. */
  private readonly oldestBySymbol = new Map<string, number | null>();
  private readonly flow = signal<{ span: FlowFetched; data: TickBarsDto } | null>(null);
  private readonly flowState = signal<LoadState>({ kind: 'idle' });
  private readonly foot = signal<{ span: FlowFetched; data: TickBarsDto } | null>(null);
  private readonly footState = signal<LoadState>({ kind: 'idle' });
  private readonly fillsData = signal<{
    key: string;
    fromUtc: number;
    toUtc: number;
    fills: FillMark[];
    hidden: number;
    truncated: boolean;
  } | null>(null);
  private readonly fillsState = signal<LoadState>({ kind: 'idle' });
  private readonly live = signal<LiveDepth | null>(null);
  private readonly seq = { heat: 0, flow: 0, foot: 0, fills: 0 };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private firstScheduled = 0;
  private lastFlowAt = 0;
  private lastFillsAt = 0;

  constructor(private readonly deps: OrderFlowFeedDeps) {
    // Anything the fetches depend on: refetch what no longer covers the view (debounced).
    effect(() => {
      const s = deps.settings();
      deps.symbol();
      deps.resolution();
      deps.view();
      deps.replayClip();
      deps.accountKey();
      deps.style();
      this.barsKey();
      if (!s.heatmap && !s.cvd && !s.ribbon && !s.footprint && !s.fills) return;
      untracked(() => this.schedule());
    });

    // The market-data sources, once a layer that names one is on — and the organisation's entitlements (C6), so the
    // picker can say which feeds are not licensed before anything is asked of them.
    effect(() => {
      const s = deps.settings();
      if (!(s.heatmap || s.trades || s.cmeFlow || s.cvd || s.footprint) || this.sourcesAsked)
        return;
      this.sourcesAsked = true;
      untracked(() => {
        void this.mdStream.entitlements.load();
        this.mdApi.sources().then(
          (list) => {
            this.mdSources.set(list);
            this.cmeSpot.setSources(list);
          },
          () => this.mdSources.set([]),
        );
      });
    });

    // The entitlements changed (the hub revoked a feed, `mdRevoked` → refresh): the source list the engine filters by
    // them is stale too — read it again, bypassing its cache.
    let lastEntitlements: unknown = undefined;
    effect(() => {
      const me = this.mdStream.entitlements.entitlements();
      untracked(() => {
        const first = lastEntitlements === undefined;
        lastEntitlements = me;
        if (first || !this.sourcesAsked) return;
        this.mdApi.sources(true).then(
          (list) => this.mdSources.set(list),
          () => undefined,
        );
      });
    });

    // A new symbol or source: the stream layers start over (an error for the old one must not stick). Declared before
    // the effects that fetch, so on a change it runs first.
    let seriesKey: string | null = null;
    effect(() => {
      const key = `${deps.symbol()}|${deps.settings().sourceId ?? ''}`;
      untracked(() => {
        const first = seriesKey === null;
        seriesKey = key;
        if (first) return;
        this.streamHeat.clear();
        this.tradeFeed.clear();
        this.cmeFlow.clear();
        this.cmeState.update((v) => v + 1);
        this.streamStateKey = '';
        this.streamState.update((v) => v + 1);
      });
    });

    // The event-level heatmap and the trade layer follow the view and the replay head at once (no debounce — the
    // tick replay moves the head every frame; a move inside the held window only advances the fold).
    effect(() => {
      const mode = this.heatMode();
      const view = deps.view();
      const clip = deps.replayClip();
      const symbol = deps.symbol();
      const sourceId = deps.settings().sourceId;
      untracked(() => {
        if (mode !== 'stream' || !view || !symbol) {
          if (mode !== 'stream') this.streamHeat.clear();
          return;
        }
        this.streamHeat.update({
          symbol,
          sourceId,
          view: this.streamView(view),
          head: clip,
          live: view.rightEdgeInView,
        });
      });
    });
    effect(() => {
      const s = deps.settings();
      const view = deps.view();
      const clip = deps.replayClip();
      const symbol = deps.symbol();
      const src = this.tradeSource();
      untracked(() => {
        if (!s.trades || !view || !symbol || !src) {
          this.tradeFeed.clear();
          return;
        }
        const w = streamWindowFor(this.streamView(view), clip ?? deps.now());
        if (!w) return;
        this.tradeFeed.update({
          symbol,
          sourceId: src.sourceId,
          fromUtc: w.fromUtc,
          toUtc: w.toUtc,
          head: clip,
          live: view.rightEdgeInView,
        });
      });
    });
    // cme-tier2: the CME analysis follows the visible bars (markers; the CVD pane / footprint when a CME source is picked).
    effect(() => {
      const want = this.cmeWanted();
      const view = deps.view();
      const clip = deps.replayClip();
      const symbol = deps.symbol();
      const src = this.realSource();
      const res = deps.resolution();
      untracked(() => {
        if (!want || !view || !symbol || !src) {
          if (this.cmeFlow.data || this.cmeFlow.state.kind !== 'idle') {
            this.cmeFlow.clear();
            this.cmeState.update((v) => v + 1);
          }
          return;
        }
        const barMs = resolutionMs(res as TvResolution) ?? 60_000;
        this.cmeFlow.update({
          symbol,
          sourceId: src.source.sourceId,
          venue: src.venue,
          fromUtc: view.fromUtc,
          toUtc: view.toUtc + barMs,
          // Analysis bars of at most an hour, summed into the chart's bars (a 2h / 4h / daily bar opens on an hour).
          barSeconds: Math.max(1, Math.min(3_600, Math.round(barMs / 1000))),
          live: view.rightEdgeInView && clip === null,
          head: clip,
        });
      });
    });
    const cmeTick = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const v = this.deps.view();
      if (!v?.rightEdgeInView || this.deps.replayClip() !== null || !this.cmeWanted()) return;
      const src = this.realSource();
      const symbol = this.deps.symbol();
      if (!src || !symbol) return;
      const barMs = resolutionMs(this.deps.resolution() as TvResolution) ?? 60_000;
      this.cmeFlow.update({
        symbol,
        sourceId: src.source.sourceId,
        venue: src.venue,
        fromUtc: v.fromUtc,
        toUtc: v.toUtc + barMs,
        barSeconds: Math.max(1, Math.min(3_600, Math.round(barMs / 1000))),
        live: true,
        head: null,
      });
    }, 5_000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(cmeTick);
      this.cmeFlow.clear();
    });

    // The live book: one shared 1.5 s poll, only while the BUCKETED heatmap is on, the newest bar is on screen and not
    // in replay (the event-level layer has its own stream). A boolean, so a pan that keeps the right edge in view does
    // not drop and re-open the poll.
    const wantLive = computed(
      () =>
        this.heatMode() === 'grid' &&
        deps.view()?.rightEdgeInView === true &&
        deps.replayClip() === null &&
        // UF03: the poll folds a broker DOM; a venue symbol's grid is the venue's book (C5) and is not mixed with it.
        !this.venueSymbol(),
    );
    effect((onCleanup) => {
      const want = wantLive();
      const symbol = deps.symbol();
      if (!want || !symbol) return;
      const watch = this.liveDepth.watch(symbol);
      untracked(() => this.live.set(watch));
      onCleanup(() => {
        watch.release();
        if (untracked(() => this.live()) === watch) this.live.set(null);
      });
    });
    effect(() => {
      const snap = this.live()?.snapshot();
      if (!snap) return;
      untracked(() => {
        const h = this.heat();
        if (!h || this.deps.replayClip() !== null) return;
        const grid = foldLiveSnapshot(h.grid, snap);
        if (grid !== h.grid) this.heat.set({ window: h.window, grid });
      });
    });

    // At the live edge the newest bar keeps filling with ticks: re-read the flow now and then.
    const tick = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const v = this.deps.view();
      if (!v?.rightEdgeInView || this.deps.replayClip() !== null) return;
      const s = this.deps.settings();
      const now = Date.now();
      const flowDue =
        (s.cvd || s.ribbon || s.footprint) && now - this.lastFlowAt >= LIVE_FLOW_REFRESH_MS;
      const fillsDue = s.fills && now - this.lastFillsAt >= LIVE_FILLS_REFRESH_MS;
      if (flowDue || fillsDue) this.refresh({ flow: flowDue, fills: fillsDue });
    }, 5_000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      clearTimeout(this.timer);
      this.streamHeat.dispose();
      this.tradeFeed.clear();
      this.redrawListeners.clear();
      this.seq.heat++;
      this.seq.flow++;
      this.seq.foot++;
      this.seq.fills++;
    });
  }

  /** The bars' extent: a new bar or more history changes it, a tick inside the forming bar does not. */
  private readonly barsKey = computed(() => {
    const bars = this.deps.bars();
    return `${bars.length}|${bars[0]?.time}|${bars.at(-1)?.time}`;
  });

  /** How the heatmap is drawn for this view (see {@link HeatMode}). */
  readonly heatMode = computed<HeatMode>(() => {
    const s = this.deps.settings();
    const v = this.deps.view();
    if (!s.heatmap) return 'none';
    if (!v || !(this.deps.gpu ?? webGlHeatAvailable)()) return 'grid';
    this.streamState();
    const cap = this.deps.replayClip() ?? this.deps.now();
    if (!streamHeatFits(this.streamView(v, cap))) return 'grid';
    // No event-level book for this symbol / window (none stored, not entitled): the bucketed snapshots instead.
    if (this.streamHeat.state.kind === 'error') return 'grid';
    return 'stream';
  });

  /** The view as the stream layers read it: at the live edge it reaches now (or the head). */
  private streamView(v: OrderFlowView, cap = this.deps.replayClip() ?? this.deps.now()) {
    return {
      fromUtc: v.fromUtc,
      toUtc: v.rightEdgeInView ? Math.max(v.toUtc, cap) : v.toUtc,
      widthPx: v.widthPx,
      pricePerPx: v.pricePerPx,
    };
  }

  /**
   * Why a source is not usable for display (a feed of it the organisation is not entitled to, per `md/entitlements/me`),
   * or null — unknown entitlements never refuse (the data call itself says so).
   */
  sourceNotEntitled(src: MdSource): string | null {
    return sourceRefusal(src, this.mdStream.entitlements.entitlements());
  }

  /** The facts when known and settled (null while the instrument is resolving or without facts). */
  private factsNow(): InstrumentFacts | null {
    const f = this.deps.facts?.() ?? null;
    return f && !f.resolving ? f : null;
  }

  /** A symbol with instrument facts but no MT5 pair row: its depth is a venue's book, never a broker DOM. */
  private readonly venueSymbol = computed(() => {
    const f = this.factsNow();
    return !!f && f.origin !== 'pair';
  });

  /** "Broker DOM depth" (FX / MT5, as always) or "Depth" (a venue symbol, before its source is known). */
  private depthWord(): string {
    return this.venueSymbol() ? 'Depth' : 'Broker DOM depth';
  }

  /** The symbol's pinned candle source id (C2 `candleSource`), e.g. `crypto-coinbase`; null for MT5 / unknown. */
  private readonly pinnedSourceId = computed(
    () => this.factsNow()?.instrument.candleSource?.id ?? null,
  );

  /**
   * The source the trade layer reads: one that publishes trades AND carries this symbol — the picked one, else the
   * symbol's own (pinned) venue, else the first. A crypto exchange's tape on an FX chart would only ever be empty.
   */
  readonly tradeSource = computed<MdSource | null>(() => {
    const list = this.mdSources() ?? [];
    const symbol = this.deps.symbol();
    const withTrades = list.filter(
      (s) => sourceKinds(s).includes('trades') && sourceCarries(s, symbol),
    );
    const picked = this.deps.settings().sourceId;
    const pinned = this.pinnedSourceId();
    return (
      withTrades.find((s) => s.sourceId === picked) ??
      withTrades.find((s) => s.sourceId === pinned) ??
      withTrades[0] ??
      null
    );
  });

  /**
   * UF01: the REAL order-flow source the analysis reads (see {@link realFlowSource}) — a CME futures source mapping this
   * symbol (`md/orderflow`) or a crypto exchange streaming it (`md/crypto/orderflow`). The picked one drives the CVD pane
   * and the footprint too. Null without one (or before md/sources answered).
   */
  readonly realSource = computed<RealFlowSource | null>(() =>
    realFlowSource(
      this.mdSources(),
      this.deps.symbol(),
      this.deps.settings().sourceId,
      this.pinnedSourceId(),
    ),
  );

  /** The CVD pane / footprint show the REAL aggressor delta: a CME / crypto source is picked and the layer is on. */
  private readonly cmeDrivesFlow = computed(() => {
    const s = this.deps.settings();
    return this.realSource()?.picked === true && (s.cvd || s.footprint);
  });

  /** The size word of the real source's volumes: `contracts` (CME) or the base coin (`BTC`). */
  private realUnit(src: RealFlowSource): string {
    return realFlowUnit(src, this.factsNow()?.instrument.baseCurrency ?? null);
  }

  /** "CME order flow" / "Exchange order flow". */
  private realWord(src: RealFlowSource | null): string {
    return src?.venue === 'crypto' ? 'Exchange order flow' : 'CME order flow';
  }

  /** Whether the CME analysis is needed at all (markers on, or it drives the CVD / footprint). */
  private readonly cmeWanted = computed(() => this.deps.settings().cmeFlow || this.cmeDrivesFlow());

  private cmeChanged(): void {
    this.cmeState.update((v) => v + 1);
    for (const l of this.redrawListeners) l();
  }

  /** "CME 6E 6EZ6 (futures, basis-adjusted)" / "Coinbase BTC-USD (exchange trades)" for the analysis on screen. */
  private cmeLabel(): string {
    const src = this.realSource();
    const d = this.cmeFlow.data;
    if (!src) return 'CME';
    if (src.venue === 'crypto' || !src.spec) return cryptoFlowLabel(src.source, this.deps.symbol());
    return cmeSpotLabel(
      src.spec.sourceSymbol,
      d?.spot.basisAdjusted ?? false,
      d?.contracts.at(-1) ?? src.spec.frontContract,
    );
  }

  /** C26 reads only the already active feeds. Opening details never starts a watch. */
  tickDelay(sourceId?: string | null): number | null {
    if (!sourceId || this.heatMode() !== 'stream') return null;
    this.streamState();
    return this.streamHeat.tickDelay(this.deps.symbol(), sourceId);
  }

  cmeQualityLabel(): string | null {
    const symbol = this.deps.symbol();
    const settings = this.deps.settings();
    if (this.cmeWanted()) {
      this.cmeState();
      const data = this.cmeFlow.data;
      const src = this.realSource();
      if (
        src?.venue === 'cme' &&
        src.spec &&
        this.cmeFlow.state.kind === 'ready' &&
        data?.symbol.toUpperCase() === symbol.toUpperCase() &&
        data.sourceId === src.source.sourceId
      )
        return this.cmeLabel();
    }
    this.streamState();
    const heat = this.heatMode() === 'stream' ? this.streamHeat.sourceId() : null;
    const trades =
      settings.trades && this.tradeFeed.state.kind === 'ready' ? this.tradeFeed.sourceId : null;
    for (const id of [heat, trades]) {
      if (!id) continue;
      const source = this.mdSources()?.find((s) => s.sourceId === id);
      const spec = futuresSymbolOf(source, symbol);
      if (spec)
        return cmeSpotLabel(
          spec.sourceSymbol,
          this.cmeSpot.stateOf(symbol, id)?.mapping.basis != null,
          spec.frontContract,
        );
    }
    return null;
  }

  /** The real order-flow markers layer (CME or a crypto exchange) + its captions. */
  private cmeLayer(): { model: CmeFlowLayerModel | null; lines: string[] } {
    this.cmeState();
    const symbol = this.deps.symbol();
    const fxLike = this.factsNow()?.isFx ?? true;
    if (this.mdSources() === null)
      return {
        model: null,
        lines: [`${fxLike ? 'CME' : 'Exchange'} order flow: loading sources…`],
      };
    const src = this.realSource();
    if (!src)
      return {
        model: null,
        lines: [
          fxLike
            ? `CME order flow: no CME source you are entitled to carries ${symbol} (needs cme-trades / cme-l2 and an enabled CME feed)`
            : `Exchange order flow: no CME or crypto exchange source you are entitled to carries ${symbol} — real trades come only from those feeds`,
        ],
      };
    const word = this.realWord(src);
    const crypto = src.venue === 'crypto';
    const unit = this.realUnit(src);
    const st = this.cmeFlow.state;
    if (st.kind === 'error') return { model: null, lines: [`${word} unavailable — ${st.message}`] };
    if (st.kind === 'idle' && st.message) return { model: null, lines: [st.message] };
    const d = this.cmeFlow.data;
    const label = this.cmeLabel();
    const lines: string[] = [];
    if (!d)
      lines.push(
        `${word} — ${label}: ${st.kind === 'loading' ? 'loading…' : 'waiting for the chart'}`,
      );
    else {
      const th = d.thresholds;
      const large = crypto ? formatFlowVolume(th.largeLotContracts) : th.largeLotContracts;
      lines.push(
        `${word} — ${label}: ◆ large lots ≥ ${large} ${unit} (${d.largeLots.length}), ↗ sweeps ≥ ${th.sweepMinLevels} levels (${d.sweeps.length})` +
          (d.bookAnalysed
            ? `, ICE iceberg-like (${d.icebergs.length}), ABS absorption (${d.absorptions.length})`
            : ' · book not analysed (window > 2 h)'),
      );
      if (d.bookAnalysed)
        lines.push(
          crypto
            ? 'Iceberg-like = traded beyond what the level showed while refilling; an aggregated L2 book has no order ids, so a refill may be a new order'
            : 'Iceberg-like = traded beyond what the level showed while refilling; MBP-10 cannot prove a hidden order (MBO can)',
        );
      if (crypto) {
        if (!d.bars.length)
          lines.push(`No ${sourceLabel(src.source)} trades for ${symbol} in this window`);
        else
          lines.push(
            `Thresholds are notional, converted to ${unit} at the window's volume-weighted price`,
          );
      } else if (!d.spot.basisAdjusted)
        lines.push(
          'CME basis not estimated yet for this window: futures prices sit at their premium to spot',
        );
    }
    return {
      model: {
        feed: this.cmeFlow,
        label,
        show: { large: true, sweeps: true, levels: true },
        clipUtc: this.deps.replayClip(),
        ...(crypto ? { sizeUnit: unit, book: 'L2' as const } : {}),
      },
      lines,
    };
  }

  /** A stream layer changed: redraw now; re-derive the captions only when its state changed. */
  private streamChanged(): void {
    for (const l of this.redrawListeners) l();
    const h = this.streamHeat.state;
    const t = this.tradeFeed.state;
    const key = `${h.kind}|${h.kind === 'error' ? h.message : ''}|${this.streamHeat.sourceId()}|${this.streamHeat.note()}|${t.kind}|${t.kind === 'error' ? t.message : ''}`;
    if (key !== this.streamStateKey) {
      this.streamStateKey = key;
      this.streamState.update((v) => v + 1);
    }
  }

  private readonly redrawSub = (fn: () => void) => this.subscribeRedraw(fn);

  /** Register a redraw callback (the chart's layers: stream data advanced). Returns the unsubscribe. */
  subscribeRedraw(fn: () => void): () => void {
    this.redrawListeners.add(fn);
    return () => this.redrawListeners.delete(fn);
  }

  /** Whether the fills layer can be read with this session's permissions. */
  readonly canReadFills = computed(() => this.auth.hasPermission(Permission.AccessOperator));

  private schedule(): void {
    const now = Date.now();
    if (this.timer !== undefined && now - this.firstScheduled < MAX_DEBOUNCE_MS) {
      clearTimeout(this.timer);
    } else if (this.timer === undefined) {
      this.firstScheduled = now;
    } else {
      return; // held long enough: let the pending one fire
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.refresh({});
    }, DEBOUNCE_MS);
  }

  /** The bars to ask about: in replay, none that opens at or after the head. */
  private barsNow(): readonly Bar[] {
    const bars = this.deps.bars();
    const clip = this.deps.replayClip();
    if (clip === null || !bars.length || bars[bars.length - 1].time < clip) return bars;
    let n = bars.length;
    while (n > 0 && bars[n - 1].time >= clip) n--;
    return bars.slice(0, n);
  }

  /** The newest-bar cap of every fetch: the replay head, else now. */
  private cap(): number {
    return this.deps.replayClip() ?? this.deps.now();
  }

  private point(): number {
    return 10 ** -Math.max(0, Math.trunc(this.deps.precision()));
  }

  /** Fetch what the view needs and what is held does not cover; `force` re-reads a layer even when covered. */
  private refresh(force: { flow?: boolean; fills?: boolean }): void {
    const s = this.deps.settings();
    const view = this.deps.view();
    const symbol = this.deps.symbol();
    if (!view || !symbol) return;
    const priceBased = PRICE_BASED_STYLES.has(this.deps.style());
    if (s.heatmap && this.heatMode() === 'grid') this.refreshHeat(symbol, view);
    if ((s.cvd || s.ribbon) && !priceBased) this.refreshFlow(symbol, view, force.flow === true);
    if (s.footprint && !priceBased) this.refreshFootprint(symbol, view, force.flow === true);
    if (s.fills && this.canReadFills()) this.refreshFills(symbol, view, force.fills === true);
  }

  // ── OF-1 heatmap ─────────────────────────────────────────────────────────

  private refreshHeat(symbol: string, view: OrderFlowView): void {
    const oldest = this.oldestBySymbol.get(symbol.toUpperCase()) ?? null;
    const span = {
      fromUtc: view.fromUtc,
      toUtc: Math.max(view.toUtc, view.fromUtc + 60_000),
      widthPx: view.widthPx,
    };
    const cap = this.cap();
    const wanted = heatWindowFor(
      symbol,
      view.rightEdgeInView ? { ...span, toUtc: cap } : span,
      cap,
      oldest,
    );
    const held = this.heat();
    if (!heatNeedsFetch(held?.grid.symbol === symbol ? held.window : null, wanted) || !wanted)
      return;
    const n = ++this.seq.heat;
    this.heatState.set({ kind: 'loading' });
    this.api.heatmap(symbol, wanted.fromUtc, wanted.toUtc, wanted.buckets).then(
      (dto) => {
        if (n !== this.seq.heat) return;
        const grid = buildHeatGrid(dto, this.point());
        this.oldestBySymbol.set(symbol.toUpperCase(), grid.oldestAvailableUtc);
        this.heat.set({ window: wanted, grid });
        this.heatState.set({ kind: 'idle' });
      },
      (e) => {
        if (n !== this.seq.heat) return;
        this.heatState.set({ kind: 'error', message: errorText(e) });
      },
    );
  }

  // ── OF-2 / OF-4 tick flow ────────────────────────────────────────────────

  /** Whether a held flow answer still covers the view (same series, both visible ends, the newest bar). */
  private covers(
    held: FlowFetched | null,
    view: OrderFlowView,
    bars: readonly Bar[],
    symbol: string,
  ): boolean {
    if (!held || held.symbol !== symbol || held.resolution !== this.deps.resolution()) return false;
    if (view.fromUtc < held.fromUtc || view.toUtc > held.toUtc) return false;
    if (view.rightEdgeInView && held.lastBarUtc !== bars.at(-1)?.time) return false;
    const clip = this.deps.replayClip();
    // In replay an answer that reaches past the head would show ticks from the future.
    return clip === null || held.endUtc <= clip;
  }

  private refreshFlow(symbol: string, view: OrderFlowView, force: boolean): void {
    const bars = this.barsNow();
    if (!force && this.covers(this.flow()?.span ?? null, view, bars, symbol)) return;
    const idx = flowIndexes(view, bars.length, MAX_FLOW_BARS);
    if (!idx) return;
    const barMs = resolutionMs(this.deps.resolution() as TvResolution);
    const cap = this.cap();
    const req = tickBarsRequest(symbol, bars, idx, barMs, cap, null);
    if (!req) return;
    const span: FlowFetched = {
      symbol,
      resolution: this.deps.resolution(),
      fromUtc: bars[idx.from].time,
      toUtc: bars[idx.to].time,
      endUtc: barEnd(bars, idx.to, barMs, cap),
      lastBarUtc: bars.at(-1)!.time,
    };
    const n = ++this.seq.flow;
    this.lastFlowAt = Date.now();
    this.flowState.set({ kind: 'loading' });
    this.api.tickBars(req).then(
      (data) => {
        if (n !== this.seq.flow) return;
        this.flow.set({ span, data });
        this.flowState.set({ kind: 'idle' });
      },
      (e) => {
        if (n !== this.seq.flow) return;
        this.flowState.set({ kind: 'error', message: errorText(e) });
      },
    );
  }

  // ── OF-3 footprint ───────────────────────────────────────────────────────

  /** The footprint's bars for the view: the visible ones ± half again, when wide enough and inside the C2 limits. */
  private footprintSpan(
    view: OrderFlowView,
    bars: readonly Bar[],
  ): { from: number; to: number; endUtc: number; allowed: boolean } | null {
    if (bars.length === 0) return null;
    const visible = view.toIndex - view.fromIndex + 1;
    const from = Math.max(0, view.fromIndex - Math.ceil(visible / 2));
    const to = Math.min(bars.length - 1, view.toIndex + Math.ceil(visible / 2));
    const barMs = resolutionMs(this.deps.resolution() as TvResolution);
    const endUtc = barEnd(bars, to, barMs, this.cap());
    const count = to - from + 1;
    return {
      from,
      to,
      endUtc,
      allowed: count <= MAX_FOOTPRINT_BARS && footprintAllowed(count, bars[from].time, endUtc),
    };
  }

  /**
   * The footprint's row size: the operator's, or adaptive — about ten rows across the median visible bar, the held
   * size kept while it still gives 6–16 (a small zoom or pan re-asks nothing).
   */
  private rowPointsFor(
    view: OrderFlowView,
    bars: readonly Bar[],
    held: FlowFetched | null,
  ): number {
    const manual = this.deps.settings().footprintRowPoints;
    if (manual !== null) return manual;
    const ticks = this.rowsInTicks();
    const sameSeries =
      held?.symbol === this.deps.symbol() &&
      held?.resolution === this.deps.resolution() &&
      (held?.rowTicks ?? false) === ticks;
    return footprintRowPoints(
      medianBarRange(bars, view.fromIndex, view.toIndex),
      this.rowUnitPrice(ticks),
      sameSeries ? (held?.rowPoints ?? null) : null,
    );
  }

  /**
   * UF02: footprint rows are counted in the instrument's TICKS (C4 `footprintRowTicks`) for every symbol that is not an
   * MT5 pair; an MT5 symbol (and a chart whose instrument is still resolving) keeps MT5 points, exactly as before.
   */
  private rowsInTicks(): boolean {
    const f = this.factsNow();
    return !!f && f.origin !== 'pair' && f.tickSize > 0;
  }

  /** The price of one row unit: the instrument tick, else the MT5 point. */
  private rowUnitPrice(ticks: boolean): number {
    return ticks ? this.factsNow()!.tickSize : this.point();
  }

  private refreshFootprint(symbol: string, view: OrderFlowView, force: boolean): void {
    if (view.barSpacing < FOOTPRINT_MIN_BAR_PX) return;
    const bars = this.barsNow();
    const span = this.footprintSpan(view, bars);
    if (!span?.allowed) return;
    const held = this.foot()?.span ?? null;
    const rowPoints = this.rowPointsFor(view, bars, held);
    const rowTicks = this.rowsInTicks();
    if (
      !force &&
      held?.rowPoints === rowPoints &&
      (held?.rowTicks ?? false) === rowTicks &&
      this.covers(held, view, bars, symbol)
    )
      return;
    const barMs = resolutionMs(this.deps.resolution() as TvResolution);
    const req = tickBarsRequest(
      symbol,
      bars,
      span,
      barMs,
      this.cap(),
      rowTicks ? { rowTicks: rowPoints } : { rowPoints },
    );
    if (!req) return;
    const fetched: FlowFetched = {
      symbol,
      resolution: this.deps.resolution(),
      fromUtc: bars[span.from].time,
      toUtc: bars[span.to].time,
      endUtc: span.endUtc,
      lastBarUtc: bars.at(-1)!.time,
      rowPoints,
      ...(rowTicks ? { rowTicks: true, rowUnit: this.rowUnitPrice(true) } : {}),
    };
    const n = ++this.seq.foot;
    this.footState.set({ kind: 'loading' });
    this.api.tickBars(req).then(
      (data) => {
        if (n !== this.seq.foot) return;
        this.foot.set({ span: fetched, data });
        this.footState.set({ kind: 'idle' });
      },
      (e) => {
        if (n !== this.seq.foot) return;
        this.footState.set({ kind: 'error', message: errorText(e) });
      },
    );
  }

  // ── OF-6 fills ───────────────────────────────────────────────────────────

  private refreshFills(symbol: string, view: OrderFlowView, force: boolean): void {
    const key = `${symbol}|${this.deps.accountKey()}`;
    const held = this.fillsData();
    const cap = this.cap();
    const toUtc = view.rightEdgeInView
      ? cap
      : Math.min(cap, view.toUtc + (view.toUtc - view.fromUtc) * 0.25);
    if (!force && held?.key === key && view.fromUtc >= held.fromUtc && toUtc <= held.toUtc + 60_000)
      return;
    const fromUtc = view.fromUtc - (view.toUtc - view.fromUtc) * 0.25;
    const accountIds = [...this.deps.accountIds()];
    const pip = this.deps.pipSize();
    const point = this.point();
    const n = ++this.seq.fills;
    this.lastFillsAt = Date.now();
    this.fillsState.set({ kind: 'loading' });
    this.api.fills(symbol, fromUtc, toUtc, accountIds).then(
      (r) => {
        if (n !== this.seq.fills) return;
        const joined = joinFills(r.logs, r.orders, symbol, fromUtc, toUtc, pip, point);
        this.fillsData.set({ key, fromUtc, toUtc, ...joined, truncated: r.truncated });
        this.fillsState.set({ kind: 'idle' });
      },
      (e) => {
        if (n !== this.seq.fills) return;
        this.fillsState.set({ kind: 'error', message: errorText(e) });
      },
    );
  }

  // ── The model ───────────────────────────────────────────────────────────

  /** The flow answer for this series, cut at the replay head (null when it reaches past it). */
  private readonly flowBars = computed<{
    bars: TickBarDto[];
    coverage: number | null;
    fromUtc: number;
    dto: TickBarsDto;
  } | null>(
    () => {
      const f = this.flow();
      const symbol = this.deps.symbol();
      if (!f || f.span.symbol !== symbol || f.span.resolution !== this.deps.resolution())
        return null;
      const clip = this.deps.replayClip();
      if (clip !== null && f.span.endUtc > clip) return null;
      const coverage = f.data.tickCoverageFromUtc ? utcMs(f.data.tickCoverageFromUtc) : NaN;
      return {
        bars: f.data.bars,
        coverage: Number.isFinite(coverage) ? coverage : null,
        fromUtc: f.span.fromUtc,
        dto: f.data,
      };
    },
    // The same answer stays the same value while the replay head moves, so the panes are not rewritten per step.
    { equal: (a, b) => a === b || (a !== null && b !== null && a.bars === b.bars) },
  );

  /** The ribbon's "liquidity pulled" flags, once per answer. */
  private readonly pulled = computed(() => {
    const f = this.flowBars();
    return f ? liquidityPulled(f.bars) : [];
  });

  private stateNote(state: LoadState, what: string): string | null {
    if (state.kind === 'loading') return `${what}: loading…`;
    if (state.kind === 'error') return `${what} unavailable — ${state.message}`;
    return null;
  }

  /** The label of a source id (its registry display name), else the id. */
  private labelOf(sourceId: string | null): string {
    if (!sourceId) return 'broker';
    if (isConsolidatedId(sourceId)) return consolidatedLabel(sourceId, this.mdSources());
    const src = this.mdSources()?.find((s) => s.sourceId === sourceId);
    return src ? sourceLabel(src) : sourceId;
  }

  private streamCaptions(): { model: OrderFlowModel['heatmap']; lines: string[] } {
    this.streamState();
    const st = this.streamHeat.state;
    const sourceId = this.streamHeat.sourceId();
    if (st.kind === 'loading' && !sourceId)
      return { model: null, lines: [`${this.depthWord()}: loading every book event…`] };
    if (st.kind === 'idle' && !sourceId)
      return { model: null, lines: [`${this.depthWord()}: waiting for the chart`] };
    const src = this.mdSources()?.find((s) => s.sourceId === sourceId) ?? null;
    const live =
      this.deps.replayClip() === null && this.deps.view()?.rightEdgeInView ? ' · live' : '';
    if (isConsolidatedId(sourceId)) {
      // Multibook: every entitled source combined by the engine — say exactly what the colours mean.
      this.streamSource.label = 'Consolidated book';
      const lines = [
        `${this.labelOf(sourceId)}: consolidated book, every change (event-level, WebGL)${live}${st.kind === 'loading' ? ' · loading…' : ''}`,
        'Spot prices (CME basis-adjusted); sizes in base-currency units summed across sources; a source silent for 15 s is left out',
      ];
      const note = this.streamHeat.note();
      if (note) lines.push(note);
      return {
        model: { stream: this.streamSource, opacity: this.deps.settings().heatmapOpacity },
        lines,
      };
    }
    const kind =
      src?.kind === 'CmeFutures'
        ? 'CME'
        : src?.kind === 'FixVenue' || src?.kind === 'CryptoExchange'
          ? 'Venue'
          : 'Broker';
    this.streamSource.label = `${this.labelOf(sourceId)} ${kind === 'Broker' ? 'DOM' : 'book'}`;
    const futures = futuresSymbolOf(src, this.deps.symbol());
    const spotState =
      futures && sourceId ? this.cmeSpot.stateOf(this.deps.symbol(), sourceId) : null;
    const who = futures
      ? cmeSpotLabel(futures.sourceSymbol, spotState?.mapping.basis != null, futures.frontContract)
      : this.labelOf(sourceId);
    const lines = [
      `${kind} depth — ${who}, every book event (event-level, WebGL)${live}${st.kind === 'loading' ? ' · loading…' : ''}`,
      futures
        ? `Sizes in contracts of ${futures.contractSize.toLocaleString('en-US')} ${futures.contractCurrency}${futures.priceTransform === 'Invert' ? '; prices inverted (1 / futures) with the book sides swapped' : ''}; CME book history is kept 400 days`
        : src?.kind === 'CryptoExchange'
          ? `Sizes in ${this.factsNow()?.instrument.baseCurrency ?? 'coins'} (the exchange's L2 book, aggregated per price); book history is kept 90 days`
          : `Sizes as the source reports them${src?.sizeUnit ? ` (registered unit: ${src.sizeUnit})` : ''}; book history is kept 90 days`,
    ];
    const note = this.streamHeat.note();
    if (note) lines.push(note);
    return {
      model: { stream: this.streamSource, opacity: this.deps.settings().heatmapOpacity },
      lines,
    };
  }

  private tradeLayer(): { model: TradeBubblesModel | null; lines: string[] } {
    this.streamState();
    const symbol = this.deps.symbol();
    if (this.mdSources() === null) return { model: null, lines: ['Trades: loading sources…'] };
    const src = this.tradeSource();
    if (!src)
      return {
        model: null,
        lines: [
          `Trades: no source you are entitled to publishes trades for ${symbol} (spot FX brokers have no tape; CME / venue feeds do)`,
        ],
      };
    const v = this.deps.view();
    if (v && !streamHeatFits(this.streamView(v)))
      return { model: null, lines: ['Trades: zoom in to 2 h or less to see each trade'] };
    const st = this.tradeFeed.state;
    if (st.kind === 'error') return { model: null, lines: [`Trades unavailable — ${st.message}`] };
    const min = this.deps.settings().tradeMinSize;
    const futures = futuresSymbolOf(src, symbol);
    const spotState = futures ? this.cmeSpot.stateOf(symbol, src.sourceId) : null;
    const crypto = src.kind === 'CryptoExchange';
    const label = futures
      ? cmeSpotLabel(futures.sourceSymbol, spotState?.mapping.basis != null, futures.frontContract)
      : crypto
        ? cryptoFlowLabel(src, symbol)
        : sourceLabel(src);
    const unit = futures
      ? ' (contracts)'
      : crypto
        ? ` (${realFlowUnit({ venue: 'crypto' }, this.factsNow()?.instrument.baseCurrency ?? null)})`
        : '';
    const lines = [
      `Trades — ${label}, each print: size = area${unit}, green buyer- / red seller-initiated${min > 0 ? `, ≥ ${min}` : ''}${st.kind === 'loading' ? ' · loading…' : ''}`,
    ];
    return {
      model: {
        feed: this.tradeFeed,
        label,
        minSize: min,
        clipUtc: this.deps.replayClip(),
      },
      lines,
    };
  }

  private heatCaptions(view: OrderFlowView | null): {
    model: OrderFlowModel['heatmap'];
    lines: string[];
  } {
    if (this.heatMode() === 'stream') return this.streamCaptions();
    const symbol = this.deps.symbol();
    const lines: string[] = [];
    const h = this.heat();
    const note = this.stateNote(this.heatState(), this.depthWord());
    if (!h || h.grid.symbol !== symbol) {
      lines.push(note ?? `${this.depthWord()}: waiting for the chart`);
      return { model: null, lines };
    }
    if (h.grid.source?.kind === 'venue') return this.venueHeatCaptions(h.grid, view, note);
    if (h.grid.oldestAvailableUtc === null) {
      lines.push(
        this.venueSymbol()
          ? `Depth — no book stored for ${symbol}: no MT5 broker streams it and no venue book was found`
          : `Broker DOM depth — none stored for ${symbol} (no EA streams its book)`,
      );
      return { model: null, lines };
    }
    const grid = clipHeatGrid(h.grid, this.deps.replayClip());
    const sources = grid.sources.map(shortInstance).join(', ') || 'no reporting EA';
    const live = this.live() !== null && this.deps.replayClip() === null ? ' · live' : '';
    lines.push(
      `Broker DOM depth — ${sources}, sampled every ${formatBucket(grid.bucketMs)}${live}`,
    );
    if (grid.oldestAvailableUtc !== null && view && view.fromUtc < grid.oldestAvailableUtc)
      lines.push(
        `Depth history starts ${formatUtcShort(grid.oldestAvailableUtc)} (order books are kept 7 days)`,
      );
    if (grid.columns.length === 0) lines.push('No broker depth captured in this window');
    else if (view?.pricePerPx) {
      // A broker DOM is often ~10 levels, about a pip each side: on 1h that is a few px under the candles.
      const halfSpan = depthHalfSpan(grid);
      if (halfSpan > 0 && (2 * halfSpan) / view.pricePerPx < MIN_BAND_PX) {
        const pips = halfSpan / this.deps.pipSize();
        lines.push(
          `Broker depth spans only ±${pips < 10 ? pips.toFixed(1) : Math.round(pips)} pips — clearer on 15m and below`,
        );
      }
    }
    if (note && this.heatState().kind === 'error') lines.push(note);
    return { model: { grid, opacity: this.deps.settings().heatmapOpacity }, lines };
  }

  /**
   * UF03 / C5: the bucketed heatmap of a VENUE's book (the symbol's source in the market-data store): named by the venue,
   * sizes in the instrument's unit, and only the span the engine read (≤ 2 h before the window's end) — buckets before it
   * were not read, which is not the same as "no book".
   */
  private venueHeatCaptions(
    g: HeatGrid,
    view: OrderFlowView | null,
    note: string | null,
  ): { model: OrderFlowModel['heatmap']; lines: string[] } {
    const name = g.source?.label || g.source?.id || 'venue';
    const unit = this.factsNow()?.instrument.baseCurrency ?? null;
    const lines: string[] = [];
    if (g.oldestAvailableUtc === null) {
      lines.push(`${name} book — none stored for ${this.deps.symbol()}`);
      return { model: null, lines };
    }
    const grid = clipHeatGrid(g, this.deps.replayClip());
    lines.push(
      `${name} book (venue L2) — last book in each ${formatBucket(grid.bucketMs)}${unit ? `, sizes in ${unit}` : ''}`,
    );
    if (grid.readFromUtc != null && view && view.fromUtc < grid.readFromUtc)
      lines.push(
        `Read from ${formatUtcShort(grid.readFromUtc)} only (venue books are read 2 h at a time): earlier buckets were not read — zoom in or pan to see them`,
      );
    else if (view && view.fromUtc < g.oldestAvailableUtc)
      lines.push(`${name} book history starts ${formatUtcShort(g.oldestAvailableUtc)}`);
    if (grid.columns.length === 0) lines.push(`No ${name} book in this window`);
    if (note && this.heatState().kind === 'error') lines.push(note);
    return { model: { grid, opacity: this.deps.settings().heatmapOpacity }, lines };
  }

  private footprintModel(view: OrderFlowView | null): {
    model: FootprintLayerModel | null;
    lines: string[];
  } {
    if (!view) return { model: null, lines: [] };
    if (view.barSpacing < FOOTPRINT_MIN_BAR_PX)
      return { model: null, lines: ['Zoom in to see the footprint'] };
    if (this.cmeDrivesFlow()) return this.cmeFootprint(view);
    const bars = this.barsNow();
    const span = this.footprintSpan(view, bars);
    if (span && !span.allowed)
      return {
        model: null,
        lines: [
          'Footprint needs a window of 3 days and 500 bars at most — use a shorter timeframe',
        ],
      };
    const f = this.foot();
    const symbol = this.deps.symbol();
    const clip = this.deps.replayClip();
    const note = this.stateNote(this.footState(), 'Footprint');
    if (
      !f ||
      f.span.symbol !== symbol ||
      f.span.resolution !== this.deps.resolution() ||
      (clip !== null && f.span.endUtc > clip)
    )
      return { model: null, lines: note ? [note] : [] };
    const rowPrice = (f.span.rowPoints ?? 10) * (f.span.rowUnit ?? this.point());
    const out: FootprintBar[] = [];
    let candleOnly = 0;
    f.data.bars.forEach((b, i) => {
      if (b.source !== 'ticks' || !b.footprint?.length) {
        if (b.source !== 'ticks') candleOnly++;
        return;
      }
      const t = utcMs(b.t);
      const next = f.data.bars[i + 1];
      const end = next ? utcMs(next.t) : f.span.endUtc;
      out.push({ t, end, cells: footprintCells(b.footprint, rowPrice) });
    });
    // Tick replay: the bar forming at the head, from the recorded ticks up to the head (C2 answers stop before it).
    const clipNow = this.deps.replayClip();
    const forming = bars.at(-1);
    // UF07: the tape's tick-rule counts only complete a tick-count footprint — never one of traded volume.
    const countsOnly = flowOrigin(f.data) === 'tickRuleQuotes';
    let formingSkipped = false;
    if (
      this.deps.tickFootprint &&
      clipNow !== null &&
      forming &&
      forming.time <= clipNow &&
      !countsOnly
    )
      formingSkipped = this.deps.tickFootprint(forming.time, clipNow) !== null;
    if (
      this.deps.tickFootprint &&
      clipNow !== null &&
      forming &&
      forming.time <= clipNow &&
      countsOnly
    ) {
      const rowsNow = this.deps.tickFootprint(forming.time, clipNow);
      if (rowsNow) {
        const at = out.findIndex((b) => b.t === forming.time);
        const fb: FootprintBar = {
          t: forming.time,
          end: Math.max(clipNow, forming.time + 1),
          cells: footprintCells(rowsNow, rowPrice),
        };
        if (at >= 0) out[at] = fb;
        else out.push(fb);
      }
    }
    const rows = f.span.rowTicks
      ? formatRowTicks(f.span.rowPoints ?? 10)
      : formatRowSize(f.span.rowPoints ?? 10, this.point(), this.deps.pipSize());
    const mode = this.deps.settings().footprintRowPoints === null ? ' (auto)' : '';
    const base = this.factsNow()?.instrument.baseCurrency ?? null;
    // UF02: real aggressor trades vs the estimated tick rule, named in the caption; traded volume gets a fraction.
    const lines = [footprintCaption(f.data, `rows of ${rows}${mode}`, base)];
    if (candleOnly > 0)
      lines.push(
        `${candleOnly} bar${candleOnly === 1 ? '' : 's'} without retained ticks: no footprint`,
      );
    if (note && this.footState().kind === 'error') lines.push(note);
    if (formingSkipped)
      lines.push(
        'The bar forming at the replay head has no footprint: the recorded tape holds quotes, this footprint traded volume',
      );
    const volume = flowOrigin(f.data) !== 'tickRuleQuotes';
    if (volume)
      lines.push(
        `Cells in ${flowUnitWord(f.data, base)}; ${f.data.source?.label ?? 'venue'} trades are read for the last 24 h`,
      );
    return {
      model: { bars: out, rowPrice, ...(volume ? { format: formatFlowVolume } : {}) },
      lines,
    };
  }

  /** cme-tier2 / UF01: the CVD pane from the REAL aggressor delta (a CME or crypto exchange source is picked). */
  private cmeCvdPane(): FlowPaneModel {
    this.cmeState();
    const st = this.cmeFlow.state;
    const d = this.cmeFlow.data;
    const src = this.realSource();
    const crypto = src?.venue === 'crypto';
    const title = `Real aggressor delta (CVD) — ${this.cmeLabel()}, ${src ? this.realUnit(src) : 'contracts'}`;
    if (st.kind === 'error') return { bars: [], notes: [`unavailable — ${st.message}`], title };
    if (st.kind === 'idle' && st.message) return { bars: [], notes: [st.message], title };
    if (!d)
      return {
        bars: [],
        notes: [st.kind === 'loading' ? 'loading…' : 'waiting for the chart'],
        title,
      };
    const bars = this.deps.bars();
    const barMs = resolutionMs(this.deps.resolution() as TvResolution) ?? 60_000;
    const notes = [
      crypto
        ? `from the first bar of the window; the exchange's own aggressor side of each trade, not a tick rule`
        : `from ${d.cvdAnchor === 'session' ? 'the CME session open' : 'the first bar of the window'}; CME's own aggressor flag, not a tick rule`,
    ];
    if (d.spot.inverted)
      notes.push(
        'inverted contract: a buyer of the future sells the spot pair (delta sign follows the spot pair)',
      );
    return {
      bars: cmeBarsAsTickBars(
        d,
        bars.map((b) => b.time),
        barMs,
      ),
      notes,
      title,
    };
  }

  /** cme-tier2 / UF01: the footprint from the REAL prints (CME contracts in spot terms, or a crypto exchange's coins). */
  private cmeFootprint(view: OrderFlowView): {
    model: FootprintLayerModel | null;
    lines: string[];
  } {
    this.cmeState();
    const d = this.cmeFlow.data;
    const st = this.cmeFlow.state;
    const src = this.realSource();
    const crypto = src?.venue === 'crypto';
    const word = crypto ? 'Exchange footprint' : 'CME footprint';
    if (st.kind === 'error') return { model: null, lines: [`${word} unavailable — ${st.message}`] };
    if (!d || !src)
      return {
        model: null,
        lines: [st.kind === 'loading' ? `${word}: loading…` : `${word}: waiting for the chart`],
      };
    const bars = this.barsNow();
    const barMs = resolutionMs(this.deps.resolution() as TvResolution) ?? 60_000;
    const manual = this.deps.settings().footprintRowPoints;
    let rowPrice: number;
    let rowText = '';
    if (crypto || !src.spec) {
      // Rows in the instrument's ticks: the operator's count, else about ten rows across a typical visible bar.
      const tick = this.factsNow()?.tickSize ?? this.point();
      const n =
        manual ?? footprintRowPoints(medianBarRange(bars, view.fromIndex, view.toIndex), tick);
      rowPrice = n * tick;
      rowText = `, rows of ${n} tick${n === 1 ? '' : 's'}${manual === null ? ' (auto)' : ''}`;
    } else {
      // Row = one CME tick in spot terms (inverted: dp ≈ tick × spot²), or the operator's rows when set.
      const last = d.bars.at(-1)?.c ?? 0;
      const tick =
        src.spec.priceTransform === 'Invert' ? src.spec.tickSize * last * last : src.spec.tickSize;
      rowPrice = manual !== null ? manual * this.point() : tick > 0 ? tick : this.point() * 5;
    }
    const out: FootprintBar[] = [];
    for (let i = 0; i < bars.length; i++) {
      const t = bars[i].time;
      if (t + barMs < view.fromUtc || t > view.toUtc) continue;
      const end = i + 1 < bars.length ? bars[i + 1].time : t + barMs;
      const rows = cmeFootprintRows(d.bars, t, end);
      if (rows) out.push({ t, end, cells: footprintCells(rows, rowPrice) });
    }
    return {
      model: { bars: out, rowPrice, ...(crypto ? { format: formatFlowVolume } : {}) },
      lines: [
        `Footprint — ${this.cmeLabel()}: real aggressor ${this.realUnit(src)} (sell × buy) per price${rowText}; shaded: 3:1 diagonal imbalance`,
      ],
    };
  }

  private flowPane(kind: 'cvd' | 'ribbon'): FlowPaneModel {
    if (kind === 'cvd' && this.cmeDrivesFlow()) return this.cmeCvdPane();
    if (PRICE_BASED_STYLES.has(this.deps.style()))
      return {
        bars: [],
        notes: ['not available on price-based styles (Renko, Kagi, P&F, Line break, Range)'],
      };
    const f = this.flowBars();
    const note = this.stateNote(this.flowState(), 'tick flow');
    const notes: string[] = [];
    if (!f) return { bars: [], notes: note ? [note] : ['waiting for the chart'] };
    const cover = coverageNote(f.dto, kind, f.coverage, f.fromUtc, formatUtcShort);
    if (cover) notes.push(cover);
    if (kind === 'ribbon') notes.push('● liquidity pulled: spread ≥ 2× median while ticks spike');
    if (note && this.flowState().kind === 'error') notes.push(note);
    // UF02: the title says whether the delta is real (trades) or estimated (tick rule), and its unit.
    return kind === 'ribbon'
      ? { bars: f.bars, pulled: this.pulled(), notes }
      : {
          bars: f.bars,
          notes,
          title: cvdTitle(f.dto, this.factsNow()?.instrument.baseCurrency ?? null),
        };
  }

  /** The panes' models, recomputed only when their answer or load state changes — not on a pan. */
  private readonly cvdPane = computed(() => this.flowPane('cvd'));
  private readonly ribbonPane = computed(() => this.flowPane('ribbon'));

  private fillsLayer(): { fills: FillMark[]; lines: string[] } {
    if (!this.canReadFills())
      return {
        fills: [],
        lines: ['Fills & slippage need the operator permission (execution quality log)'],
      };
    const symbol = this.deps.symbol();
    const d = this.fillsData();
    const note = this.stateNote(this.fillsState(), 'Fills & slippage');
    if (!d || d.key !== `${symbol}|${this.deps.accountKey()}`)
      return { fills: [], lines: note ? [note] : [] };
    if (this.deps.accountIds().length === 0)
      return { fills: [], lines: ['Fills & slippage: no account selected in the header'] };
    const clip = this.deps.replayClip();
    const fills = clip === null ? d.fills : d.fills.filter((f) => f.time <= clip);
    const parts = [
      `Fills & slippage — ${fills.length} fill${fills.length === 1 ? '' : 's'} (execution quality log, accounts in scope)`,
    ];
    if (d.hidden > 0) parts.push(`${d.hidden} of other accounts hidden`);
    if (d.truncated) parts.push('newest 200 only');
    const lines = [parts.join(' · ')];
    if (note && this.fillsState().kind === 'error') lines.push(note);
    return { fills, lines };
  }

  /** What the chart host draws; null with every order-flow layer off. */
  readonly model = computed<OrderFlowModel | null>(() => {
    const s = this.deps.settings();
    if (!s.heatmap && !s.cvd && !s.ribbon && !s.footprint && !s.fills && !s.trades && !s.cmeFlow)
      return null;
    const view = this.deps.view();
    const captions: string[] = [];
    let trades: TradeBubblesModel | null = null;
    let heatmap: OrderFlowModel['heatmap'] = null;
    let footprint: FootprintLayerModel | null = null;
    let fills: FillMark[] = [];
    if (s.heatmap) {
      const h = this.heatCaptions(view);
      heatmap = h.model;
      captions.push(...h.lines);
    }
    if (s.footprint) {
      if (PRICE_BASED_STYLES.has(this.deps.style()))
        captions.push('Footprint: not available on price-based styles');
      else {
        const f = this.footprintModel(view);
        footprint = f.model;
        captions.push(...f.lines);
      }
    }
    if (s.fills) {
      const f = this.fillsLayer();
      fills = f.fills;
      captions.push(...f.lines);
    }
    if (s.trades) {
      const t = this.tradeLayer();
      trades = t.model;
      captions.push(...t.lines);
    }
    let cme: CmeFlowLayerModel | null = null;
    if (s.cmeFlow) {
      const c = this.cmeLayer();
      cme = c.model;
      captions.push(...c.lines);
    }
    return {
      trades,
      cme,
      subscribeRedraw: this.redrawSub,
      heatmap,
      footprint,
      fills,
      captions,
      cvd: s.cvd ? this.cvdPane() : null,
      ribbon: s.ribbon ? this.ribbonPane() : null,
    };
  });
}
