import {
  cutInstant,
  cutValue,
  isLive,
  LIVE_CUT,
  type InformationCut,
} from '../replay/cut/information-cut';
import { ChartDisplayLayer, type ChartDisplayData } from '../display/chart-display-layer';
import { ReplayStatusComponent } from '../replay/replay-status.component';
import type { ReplayStatus } from '../replay/replay-status';
import { CandleHighlight, candleIndex } from '../display/inspector/candle-highlight';
import { markReplay } from '../replay/replay-selection';
import type { ReplayTradeSelection } from '../replay/replay-navigation';
import {
  isInspectable,
  type InspectorPage,
  type InspectorRecord,
} from '../display/inspector/inspector-model';
import { MarkInspectorComponent } from '../display/inspector/mark-inspector.component';
import type { Obstacle } from '../display/mark-model';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  NgZone,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
  OnDestroy,
} from '@angular/core';
import { appearanceKey, applyAppearance, gridVisibility, type ChartAppearance } from './appearance';
import { ServerClock } from '@core/time/server-clock';
import { BarCountdownPrimitive, axisLabelHeight } from './bar-countdown-primitive';
import { qualityAgeLabel, type QuoteState } from '../datafeed/quality/data-quality';
import { FeedAgePrimitive } from './feed-age-primitive';
import {
  FEED_AGE_REFRESH_MS,
  feedAgeColors,
  feedAgeLabel,
  type FeedAgeClock,
} from '../datafeed/feed-age';
import { countdownText } from './bar-countdown';
import { labelTextColor, lastValueLabelColor, opaqueOver } from './axis-label-color';
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  MismatchDirection,
  PriceScaleMode,
  createChartEx,
  createSeriesMarkers,
  type CandlestickData,
  type ChartOptions,
  type DeepPartial,
  type AutoscaleInfo,
  type IChartApi,
  type ITimeScaleApi,
  type IPaneApi,
  type ISeriesApi,
  type Logical,
  type ISeriesMarkersPluginApi,
  type ISeriesPrimitive,
  type MouseEventParams,
  type SeriesMarker,
  type SeriesType,
  type TickMarkType,
  type Time,
} from 'lightweight-charts';
import {
  TradingDateTimeScale,
  formatTradingDate,
  labelsByTradingDate,
  tradingDateOf,
  tradingDateTick,
  tradingDatesByPlottedTime,
} from './trading-date';
import { ThemeService } from '@core/theme/theme.service';
import type { Bar } from '../datafeed/candle-feed.service';
import { TradingCalendar, tradingMsBetween, type SessionSpec } from '../datafeed/session-calendar';
import {
  aheadKey,
  indicatorById,
  indicatorLabel,
  type IndicatorDef,
  type PlotSpec,
} from '../indicators/registry';
import type { DayOf, Maybe, Ohlc } from '../indicators/math';
import { aheadTimes } from '../indicators/ahead-times';
import { FillPrimitive } from '../indicators/fill-primitive';
import {
  effectivePlot,
  joinClosed,
  padResults,
  parseStudySource,
  plotColorAt,
  sourceBars,
  studyOrder,
  type ColorBy,
  type StudySettings,
} from '../indicators/study-settings';
import { isShownOn } from '../drawings/drawing-ops';
import {
  autoFib,
  higherTimeframe,
  htfLevels,
  scoredTrendlines,
  type AutoAnalysisSettings,
} from '../overlays/auto-analysis';
import { HiLoSeries, HlcAreaSeries, KagiSeries, PnfSeries, VolCandleSeries } from './custom-series';
import {
  boxUnit,
  toKagi,
  toRangeBars,
  toLineBreak,
  toPointAndFigure,
  toRenko,
} from './price-transforms';
import {
  asTime,
  barPaint,
  firstChangedValue,
  ohlcRows,
  ohlcvRows,
  plottedSeconds,
  priceRowsFrom,
  samePriceRow,
  valueRowsFrom,
  volumeRowsFrom,
  type GapPolicy,
  type PriceRow,
  type RowPalette,
  type ValueRow,
  type VolumeRow,
} from './chart-rows';
import {
  PlottedBars,
  barContaining,
  indexAtTime,
  isPrepend,
  lastIndexAtTime,
  type PlotTransform,
  type PlotUpdate,
} from './plotted-bars';
import { StudyBarsMirror, StudyTailEngine } from './study-tail';
import { SeriesSync, sameValueRow, type SyncTarget } from './series-sync';
import { xAtLogical } from './time-x';
import { formatResolution, resolutionMs, type TvResolution } from '../datafeed/resolution';
import { distanceUnitLabel, resolveInstrument } from '@core/instruments/instrument-math';
import type { InstrumentFacts } from '../datafeed/instrument-facts';
import { DrawingStore } from '../drawings/drawing-store.service';
import { SnapIndicatorComponent } from '../drawings/ui/snap-indicator.component';
import { DrawingController } from '../drawings/drawing-controller';
import type { MagnetMode } from '../drawings/drawing-ops';
import { matchBarOf } from '../workspace/linking/bar-match';
import { MAIN_CHART_KEYS } from '../workspace/linking/pane-chrome';
import type { Drawing, DrawingKind } from '../drawings/model';
import { OverlayRenderer, type PriceOverlay } from '../overlays/overlay-renderer';
import {
  TradeLinkRenderer,
  fractionIntoBar,
  type TradeLink,
} from '../overlays/trade-link-renderer';
import { AnalysisOverlayRenderer } from '../overlays/analysis-overlay-renderer';
import {
  periodProfiles,
  profileWithValueArea,
  type VolumeProfileMode,
  supportResistance,
} from '../overlays/analysis-overlays';
import { marketStructure } from '../overlays/market-structure';
import {
  DEFAULT_PROFILE_EXTRAS,
  profileExtras,
  type ProfileExtrasSettings,
} from '../overlays/profile-levels';
import { provenanceOf } from '../overlays/provenance';
import type { AlertableLevel } from '../overlays/overlay-hits';
import {
  DEFAULT_LAYER_GROUPS,
  effectiveOpacity,
  type LayerGroupsState,
} from '../overlays/layer-groups';
import {
  placeProvenanceTip,
  ProvenanceTipComponent,
  type ProvenanceTip,
} from '../overlays/provenance-tip.component';
import { timezoneOffsetMinutes } from '../workspace/layout-store.service';
import {
  EVENT_LANE_HEIGHT,
  EventMarksRenderer,
  type EventMark,
} from '../overlays/event-marks-renderer';
import { formatEventTime, groupCard, type EventCard } from '../overlays/chart-events';
import { SessionBreaksRenderer, sessionBreakIndexes, utcDay } from '../overlays/session-breaks';
import { changeText, formatStudyValue, formatVolume } from './legend-format';
import { digitsFormat, studyDigits } from '../indicators/study-format';
import type { ExchangeSessions } from '../indicators/exchange-sessions';
import type { VolumeKind } from '../datafeed/chart-facts';
import { paintLegend, paintTable, placeTable, stackTables, type LegendRun } from './snapshot';
import { plottedFrame, visibleOutputs } from './export/export-plots';
import type { ExportTarget, PriceFrame } from './export/export-data';
import { ValueProviders, type DataWindowSection, type ValueProvider } from './value-providers';
import type { UpcomingEconomicEvent } from '@core/services/economic-calendar.service';
import { ProfileRenderer } from '../profiles/profile-renderer';
import { computeProfileStudy } from '../profiles/profile-studies';
import { StudyBarsService } from '../indicators/study-bars.service';
import { profileResolutionFor, timeRangeIndices, withChartTail } from '../profiles/profile-bars';
import { PatternRenderer } from '../patterns/pattern-renderer';
import {
  detectCandlestickPatterns,
  type CandleTrendFilter,
} from '../patterns/candlestick-patterns';
import { detectChartPatterns } from '../patterns/chart-patterns';
import { ScriptLayers, type ChartScriptLayer } from '../scripts/script-layers';
import { scriptRenderModel } from '../scripts/script-model-cache';
import { styleRenderModel } from '../scripts/script-display';
import {
  placeTooltip,
  topHit,
  type ChartPick,
  type ScriptHit,
  type ScriptTooltip,
} from '../scripts/script-hover';
import { ScriptStatusLineComponent } from '../scripts/script-status-line.component';
import type { ScriptAction, ScriptStatusRow } from '../scripts/script-status';
import { outputRowsAt } from '@shared/pine-chart/render/legend';
import {
  DEFAULT_RIGHT_OFFSET,
  marginCap,
  marginMovesView,
  mergeBarColors,
  restoredRightOffset,
  sameBarColors,
  savedRightOffset,
  scriptRightOffset,
} from '../scripts/run-on-host';
import { ResizeView, type TimeView } from './resize-view';
import {
  PineTableOverlayComponent,
  type KeyedTable,
} from '@shared/pine-chart/components/pine-table-overlay.component';
import { alignToBars, sumToBars, type PanePoint } from '../panels/fx-fundamentals';
import { ALL_PATTERNS, profileIdOf, studyKind, studySubId } from '../studies';
import { OrderFlowLayers, type OrderFlowModel } from '../orderflow/orderflow-layers';

/**
 * Chart styles the toolbar can switch between — the 18 of TradingView's
 * `ChartStyle` enum that apply to this data.
 *
 * The last four are price-based rather than time-based: they rebuild the bar
 * array (see `price-transforms.ts`) instead of re-skinning it.
 */
export type ChartStyle =
  | 'candles'
  | 'hollow'
  | 'bars'
  | 'line'
  | 'area'
  | 'baseline'
  | 'heikin-ashi'
  | 'hlc-bars'
  | 'hilo'
  | 'vol-candle'
  | 'column'
  | 'line-markers'
  | 'stepline'
  | 'hlc-area'
  | 'renko'
  | 'kagi'
  | 'pnf'
  | 'line-break'
  | 'range';

/** The price scale's modes (TradingView's Regular, Logarithmic, Percent, Indexed to 100). */
export type ScaleMode = 'normal' | 'log' | 'percent' | 'indexed';

/** Styles whose bars are built from price movement, not time. */
/** Styles whose last-value label is the line colour rather than the bar's up/down colour. */
const LINE_LIKE: ReadonlySet<ChartStyle> = new Set<ChartStyle>([
  'line',
  'area',
  'baseline',
  'stepline',
  'line-markers',
  'hlc-area',
  'column',
]);

const PRICE_BASED: ReadonlySet<ChartStyle> = new Set<ChartStyle>([
  'renko',
  'kagi',
  'pnf',
  'line-break',
  'range',
]);

/**
 * Styles a script's `barcolor()` recolours: those drawn from each time bar's own OHLC (Heikin-Ashi
 * recomputes them one for one). Lines, areas and columns show no bar to colour, and the
 * price-based styles' bricks are not the script's bars.
 */
const BAR_COLOR_STYLES: ReadonlySet<ChartStyle> = new Set<ChartStyle>([
  'candles',
  'hollow',
  'heikin-ashi',
  'bars',
  'hlc-bars',
  'hilo',
  'vol-candle',
]);

/**
 * The price series. Includes 'Histogram' because the Column style plots the close as bars on the
 * price scale — it is a price series here, not the volume overlay.
 */
type PriceSeries = ISeriesApi<
  'Candlestick' | 'Bar' | 'Line' | 'Area' | 'Baseline' | 'Histogram' | 'Custom'
>;

/** A pane of externally fetched series (FX fundamentals). */
export interface ExternalPane {
  uid: string;
  lines: {
    title: string;
    color: string;
    points: PanePoint[];
    precision?: number;
    /** `sum`: points are a flow summed per bar (liquidations), not a level held until the next (UA03). */
    aggregate?: 'sum';
    /** UA08: drawn as bars (funding instants, liquidations) instead of a line. */
    kind?: 'histogram';
  }[];
  /** Why the pane drew nothing or only part (UA03) — the studies strip shows it; the chart ignores it. */
  note?: string | null;
  /**
   * Where it draws: its own pane below (default), or on the price pane on the price's scale (`price`, CC-I12 compare
   * overlays — the percent scale rebases each line at the first bar on screen).
   */
  target?: 'pane' | 'price';
  /** Step lines (default: values hold until the next, as policy rates do); false for prices. */
  stepped?: boolean;
}

/** An indicator the operator has added to this chart. */
/** Zoom, scroll and pane heights of a chart, as layouts save them. */
export interface ChartViewState {
  barSpacing: number;
  /** Bars from the realtime edge (negative = scrolled back). */
  rightOffset: number;
  /** Height of each pane in px, main pane first. */
  paneHeights: number[];
}

export interface ActiveIndicator extends StudySettings {
  /** Instance id — an indicator can be added more than once with different inputs. */
  uid: string;
  defId: string;
  params: Record<string, number | string>;
  visible: boolean;
}

/** What the legend shows for the bar under the crosshair. */
export interface LegendSnapshot {
  time: number | null;
  /**
   * The bar's trading date as the chart prints it on 1D/1W/1M ("Tue 6 Oct 2026"); null where its
   * `time` prints as a clock time.
   */
  dateLabel?: string | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  /** Close minus the previous bar's close (null on the first bar). */
  change?: number | null;
  changePct: number | null;
  indicators: Array<{
    uid: string;
    label: string;
    values: Array<{ title: string; value: number | null; color: string }>;
    /** Decimals the values print with (UA10); absent = FX's legacy formats. */
    digits?: number | null;
  }>;
}

export type {
  DataWindowContext,
  DataWindowRow,
  DataWindowSection,
  ValueProvider,
} from './value-providers';

/** One plot of a study on the chart, and what was last written to it. */
interface IndicatorPlotSeries {
  key: string;
  api: ISeriesApi<'Line' | 'Histogram'>;
  color: string;
  title: string;
  gaps: GapPolicy;
  /** A `markers` plot: its shapes, through the markers plugin on its (invisible) series. */
  markers: {
    api: ISeriesMarkersPluginApi<Time>;
    spec: NonNullable<PlotSpec['marker']>;
    last: string;
  } | null;
  sync: SeriesSync<ValueRow>;
  /** The values its rows were built from. */
  values: Maybe[];
  /** Each bar coloured by its value (DR-I4); the colours the rows carry. */
  colorBy?: ColorBy;
}

/** A study's series on the chart (CC-I1: kept across ticks; only their tails are written). */
interface IndicatorSeries {
  uid: string;
  /** The inputs the series show; other inputs recompute every value. */
  paramsKey: string;
  /** Where the series draw ({@link ChartHostComponent.placeKeyOf}): a change makes them again elsewhere. */
  placeKey: string;
  /** Which plots are drawn and how, the levels, the fill: a change makes them again in the same pane. */
  styleKey: string;
  /** The plots' colours and widths: a change is applied to the series as they are. */
  paintKey: string;
  /** Drawn on the price pane, on its scale (takes the symbol's precision). */
  overlay: boolean;
  series: IndicatorPlotSeries[];
  /** The band / cloud fills, on the first plot's series. */
  fill: FillPrimitive | null;
  /** Decimals its values and pane axis print with (UA10, {@link studyDigits}); null = FX's legacy formats. */
  digits?: number | null;
}

/** An external pane's line on the chart, kept across ticks (CC-02). */
/** Uids of the external lines drawn on the price pane, on the price's scale. */
type PriceExternal = Set<string>;

/** How many pages of older bars a chart loads for one span a linked chart asked for. */
const MAX_SYNCED_PAGES = 3;

interface ExternalLineSeries {
  api: ISeriesApi<'Line' | 'Histogram'>;
  sync: SeriesSync<ValueRow>;
  /** The points it was sampled from; new points re-sample every bar. */
  points: readonly PanePoint[];
  values: Maybe[];
  aggregate?: 'sum';
}

/**
 * The chart surface: Lightweight Charts v5 wrapped for Angular.
 *
 * Owns the chart instance, the price and volume series, and one pane per
 * pane-target indicator. Deliberately dumb about *where bars come from* — it
 * takes `bars` as an input and raises `loadMore` when the operator scrolls past
 * the start of what it holds — so the page can own fetching, caching and live
 * updates without this component knowing about HTTP or SignalR.
 */
@Component({
  selector: 'app-chart-host',
  host: { '[class.linked-pane]': 'linkFeedback()', '[class.replay-pane]': '!!paneStatus()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MarkInspectorComponent,
    ReplayStatusComponent,
    PineTableOverlayComponent,
    ScriptStatusLineComponent,
    SnapIndicatorComponent,
    ProvenanceTipComponent,
  ],
  template: `<div
      class="chart-host"
      #container
      [attr.tabindex]="displayData() || linkFeedback() ? 0 : null"
      [attr.aria-label]="
        displayData()
          ? 'Chart. Alt plus left or right bracket steps through marks. Enter opens details.' +
            (tradeInspector() ? ' Shift plus Enter opens the trade inspector.' : '')
          : linkFeedback()
            ? 'Comparison chart, ' +
              symbol() +
              ' ' +
              intervalWords(resolution()) +
              '. F6 moves to the next chart. Shift plus F6 moves back. ' +
              mainChartKeys
            : null
      "
      [attr.role]="displayData() || linkFeedback() ? 'group' : null"
      [attr.aria-keyshortcuts]="chartShortcuts()"
    ></div>
    @if (drawingFeedback) {
      <app-snap-indicator
        [at]="lastSnap()?.at ?? null"
        [feedback]="lastSnap()?.feedback ?? null"
        [formatPrice]="snapPrice"
      />
    }
    @if (paneStatus(); as status) {
      <app-replay-status
        [overlay]="true"
        [status]="status"
        [formatTime]="replayFormatTime()"
        [linkedResolution]="linkedResolution()"
        [linkedClosedMs]="bars().at(-1)?.time ?? null"
      />
    }
    @if (readable(); as layer) {
      <span class="sr-only" role="status" aria-live="polite" data-testid="mark-announcement">{{
        layer.announcement()
      }}</span>
      @if (layer.inspection(); as inspection) {
        <app-mark-inspector
          [box]="inspection.box"
          [page]="inspection.page"
          [currentPage]="currentInspectorPage"
          [pinned]="inspection.pinned"
          [filtered]="!!displayData()?.preferences?.strategyFilter?.ids?.length"
          (changePage)="layer.page($event)"
          (focusMark)="layer.focus($event)"
          (dismiss)="layer.close()"
          (isolate)="layer.close(); isolateStrategy.emit($event)"
          (showAll)="layer.close(); clearFilter.emit()"
          (tradeDetail)="layer.close(); inspectTrade.emit($event)"
          [canReplay]="replayCheck()"
          (replayTrade)="replayMark(layer, $event)"
          [canInspect]="inspectCheck()"
          (inspect)="openTradeInspector(layer, $event)"
        />
      }
    }
    @for (o of scriptTables(); track o.key) {
      <div
        class="script-tables"
        [attr.data-pane]="o.paneIndex"
        [style.top.px]="o.top"
        [style.left.px]="o.left"
        [style.width.px]="o.width"
        [style.height.px]="o.height"
      >
        <app-pine-table-overlay
          [tables]="o.tables"
          [paneWidth]="o.width"
          [paneHeight]="o.height"
          [pointer]="tablePointer()?.paneIndex === o.paneIndex ? tablePointer() : null"
          [topLeftOffset]="o.topLeftOffset"
          [topLeftExtent]="o.topLeftExtent"
        />
      </div>
    }
    @for (row of scriptPaneRows(); track row.key) {
      <div
        class="script-status"
        [style.top.px]="(row.top ?? 0) + 4"
        [style.left.px]="scriptRowLeft()"
      >
        <app-script-status-line
          [expandable]="!!displayData()"
          [row]="row"
          (action)="scriptAction.emit($event)"
        />
      </div>
    }
    @if (scriptTip(); as t) {
      <div
        class="script-tip"
        role="tooltip"
        data-testid="script-tooltip"
        [class.flip-x]="t.flipX"
        [class.flip-y]="t.flipY"
        [style.left.px]="t.left"
        [style.top.px]="t.top"
      >
        {{ t.text }}
      </div>
    }
    @if (picking(); as what) {
      <div class="pick-hint" role="status" data-testid="pick-hint">
        Click on the chart to set the {{ what }} · Esc to cancel
      </div>
    }
    @if (inlineEdit(); as ie) {
      <textarea
        class="inline-edit"
        [style.left.px]="ie.rect.x"
        [style.top.px]="ie.rect.y"
        [style.width.px]="ie.rect.w"
        [style.height.px]="ie.rect.h"
        [value]="ie.value"
        (keydown)="onInlineKey($event)"
        (blur)="commitInline($any($event.target).value)"
        aria-label="Edit text"
        autofocus
      ></textarea>
    }
    @if (holdTip(); as tip) {
      <div
        class="hold-tip"
        [style.left.px]="tip.x"
        [style.top.px]="tip.y"
        role="tooltip"
        aria-live="polite"
      >
        <div class="row date">{{ tip.date }}</div>
        @for (r of tip.rows; track r.label) {
          <div class="row">
            <span>{{ r.label }}</span><b [style.color]="r.color">{{ r.value }}</b>
          </div>
        }
      </div>
    }
    @if (eventTip(); as tip) {
      <div
        class="hold-tip event-tip"
        [style.left.px]="tip.x"
        [style.top.px]="tip.y"
        role="tooltip"
        aria-live="polite"
        data-testid="event-tip"
      >
        <div class="event-head">
          <span class="event-ccy" [class]="'event-' + tip.card.impact.toLowerCase()">{{
            tip.card.currency
          }}</span>
          <b>{{ tip.card.title }}</b>
        </div>
        <div class="row date">{{ tip.card.when }} · {{ tip.card.impact }} impact</div>
        @for (r of tip.card.rows; track r.label) {
          <div class="row">
            <span>{{ r.label }}</span><b>{{ r.value }}</b>
          </div>
        }
        @if (tip.card.surprise) {
          <div class="event-surprise">{{ tip.card.surprise }}</div>
        }
        @for (note of tip.card.replayNotes; track note) {
          <div class="event-surprise">{{ note }}</div>
        }
        @if (informationCut().basis === 'live') {
          <div class="row date">Click for the event's reading</div>
        }
      </div>
    }
    <app-provenance-tip [tip]="provenanceTip()" />`,
  styles: [
    `
      .inline-edit {
        position: absolute;
        z-index: 30;
        min-width: 60px;
        min-height: 22px;
        padding: 2px 4px;
        box-sizing: border-box;
        resize: none;
        font: inherit;
        font-size: 13px;
        color: var(--tv-ink, #131722);
        background: var(--tv-bg, #fff);
        border: 1px solid #2962ff;
        border-radius: 2px;
        outline: none;
      }
      /* An overlay in each pane, with its own measured row so even a
         wrapped strip cannot cover a candle, volume bar or axis label. */
      :host(.replay-pane) {
        position: absolute;
        inset: 0;
        display: grid;
        grid-template: minmax(0, 1fr) auto / minmax(0, 1fr);
      }
      :host(.linked-pane) {
        position: absolute;
        --link-band: 26px;
        inset: 0 0 var(--link-band);
      }
      @media (max-width: 767px) {
        :host(.linked-pane) {
          --link-band: 44px;
        }
      }
      :host(.replay-pane) .chart-host {
        grid-area: 1 / 1 / 2 / 2;
      }
      .chart-host:focus-visible {
        outline: 2px solid var(--rk-focus);
        outline-offset: -2px;
      }
      .chart-host {
        position: absolute;
        inset: 0;
      }
      .script-tables {
        position: absolute;
        z-index: 5;
        pointer-events: none;
      }
      .script-status {
        position: absolute;
        z-index: 6;
        max-width: calc(100% - 120px);
        pointer-events: none;
      }
      .script-tip {
        position: absolute;
        z-index: 31;
        max-width: 320px;
        padding: 6px 8px;
        border-radius: 6px;
        background: rgba(19, 23, 34, 0.92);
        color: #fff;
        font-size: 12px;
        line-height: 1.4;
        white-space: pre-wrap;
        pointer-events: none;
      }
      .script-tip.flip-x {
        transform: translateX(-100%);
      }
      .script-tip.flip-y {
        transform: translateY(-100%);
      }
      .script-tip.flip-x.flip-y {
        transform: translate(-100%, -100%);
      }
      .pick-hint {
        position: absolute;
        z-index: 32;
        top: 8px;
        left: 50%;
        transform: translateX(-50%);
        padding: 6px 12px;
        border-radius: 6px;
        background: rgba(19, 23, 34, 0.92);
        color: #fff;
        font-size: 13px;
        white-space: nowrap;
        pointer-events: none;
      }
      .hold-tip {
        position: absolute;
        z-index: 30;
        min-width: 170px;
        padding: 8px 10px;
        background: var(--surface, #fff);
        border: 1px solid var(--border, #e6e9ef);
        border-radius: 6px;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.14);
        font-size: 12px;
        pointer-events: none;
      }
      .hold-tip .row {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        line-height: 20px;
      }
      .hold-tip .date {
        color: var(--text-muted, #787b86);
      }
      .hold-tip b {
        font-weight: 500;
        font-variant-numeric: tabular-nums;
      }
      .event-tip {
        width: 240px;
      }
      .event-head {
        display: flex;
        align-items: baseline;
        gap: 6px;
        margin-bottom: 2px;
        line-height: 18px;
      }
      .event-ccy {
        flex: none;
        padding: 0 4px;
        border-radius: 3px;
        color: #fff;
        font-size: 11px;
        background: #787b86;
      }
      .event-ccy.event-high {
        background: #ef5350;
      }
      .event-ccy.event-medium {
        background: #ffa726;
      }
      .event-surprise {
        margin-top: 2px;
        line-height: 18px;
        font-weight: 500;
      }
    `,
  ],
})
export class ChartHostComponent implements OnDestroy {
  private readonly theme = inject(ThemeService);
  private readonly drawings = inject(DrawingStore);
  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly controller = new DrawingController(
    this.drawings,
    () => this.precision(),
    () => ({ symbol: this.symbol(), resolution: this.resolution() }),
    (t) => t + this.timezoneShiftMs(t),
    (t) => t - this.timezoneShiftMs(t),
  );

  protected readonly drawingFeedback = this.drawings.readability;
  protected readonly lastSnap = this.controller.lastSnap.asReadonly();
  protected readonly snapPrice = (price: number) => price.toFixed(this.precision());

  readonly bars = input.required<Bar[]>();
  readonly informationCut = input<InformationCut>(LIVE_CUT);
  readonly paneStatus = input<ReplayStatus | null>(null);
  readonly replayFormatTime = input<((ms: number, precise: boolean) => string) | null>(null);
  readonly linkedResolution = input<string | null>(null);
  /**
   * Which series `bars` hold (`symbol|resolution`), as the page knows it once they have LANDED — the
   * page's symbol switches before the new bars arrive. A change rebuilds every series rather than
   * diffing one instrument's bars against another's, and re-measures the price-based box. Empty:
   * this chart's symbol and resolution.
   */
  readonly dataKey = input<string>('');
  readonly style = input<ChartStyle>('candles');
  readonly showVolume = input<boolean>(true);
  /** Volume-by-price histogram down the right edge, with POC and value area. */
  readonly showVolumeProfile = input<boolean>(false);
  /** Visible range (one profile, right edge) or one profile per session / week / month. */
  readonly volumeProfileMode = input<VolumeProfileMode>('visible');
  /** Auto-detected support/resistance from swing pivots. */
  readonly showSupportResistance = input<boolean>(false);
  /** Balance range, value area, stop pools and the events that formed them. */
  readonly showStructure = input<boolean>(false);
  /** The volume profile's naked POCs and developing POC / VA (PR-2, PR-3). */
  readonly profileExtras = input<ProfileExtrasSettings>(DEFAULT_PROFILE_EXTRAS);
  /** Layer groups' show/hide and opacity (PR-5): structure, profiles, events and trade lines here. */
  readonly layerGroups = input<LayerGroupsState>(DEFAULT_LAYER_GROUPS);
  readonly indicators = input<ActiveIndicator[]>([]);
  /** Auto analysis (DR-I11): scored trendlines, higher-timeframe levels, the zig-zag Fib; null = off. */
  readonly autoAnalysis = input<AutoAnalysisSettings | null>(null);
  /** What a new Long / Short Position tool is filled with (DR-I9): the account's and the symbol's facts. */
  readonly positionFacts = input<Record<string, unknown> | null>(null);
  readonly precision = input<number>(5);
  /**
   * The symbol's instrument facts (UI01): the price scale's min move is its TICK (0.25 on ES), not a point, and the
   * structure overlay speaks its distance unit. Null: a point at {@link precision}, as before.
   */
  readonly facts = input<InstrumentFacts | null>(null);
  /** UA02: the instrument's own Pre / Regular / Post sessions (engine calendar), for the session studies and profiles. */
  readonly exchangeSessions = input<ExchangeSessions | null>(null);
  /** UA07: what the bars' volume counts (C1 `volumeKind`), for the Volume study's quote-notional measure. */
  readonly volumeKind = input<VolumeKind | null>(null);
  /**
   * One display unit in price: the page's {@link pipSize}, else the facts' (split panels), else none — a legend then
   * shows the change in price only, never a guessed FX pip (UI02).
   */
  private unitSize(): number | null {
    return this.pipSize() ?? this.facts()?.distanceUnit ?? null;
  }
  /** The price scale's min move: the instrument's tick when its facts are for this precision, else one point. */
  private readonly minMove = computed(() => {
    const p = this.precision();
    const f = this.facts();
    return f && f.precision === p && f.tickSize > 0 ? f.tickSize : 1 / 10 ** p;
  });
  /** Armed drawing tool, or null for the cursor. */
  readonly tool = input<DrawingKind | null>(null);
  /** TradingView magnet: off / weak / strong (Ctrl/Cmd inverts it while drawing). */
  readonly magnet = input<MagnetMode>('off');
  /** TV "Stay in drawing mode": keep the tool armed after a drawing completes. */
  readonly stayInDrawingMode = input<boolean>(false);
  /** Price scale mode — normal, logarithmic, percentage or indexed to 100 (CC-I9). */
  readonly scaleMode = input<ScaleMode>('normal');
  /** Turn the price scale upside down (TradingView's "Invert scale"). */
  readonly invertScale = input<boolean>(false);
  /** Which side the price scale sits on; the studies on the price pane move with it. */
  readonly scaleSide = input<'right' | 'left'>('right');
  /** Lines where each trading day begins on an intraday chart (17:00 New York for FX). */
  readonly sessionBreaks = input<boolean>(false);
  /** Engine-derived price levels: position entry/SL/TP and pending orders. */
  readonly overlays = input<PriceOverlay[]>([]);
  readonly displayData = input<ChartDisplayData | null>(null);
  readonly linkFeedback = input(false);
  protected readonly intervalWords = formatResolution;
  protected readonly mainChartKeys = MAIN_CHART_KEYS;
  /** Null uses the independent, editable symbol store. An empty projection still suppresses shared-store copies. */
  readonly linkedDrawings = input<readonly Drawing[] | null>(null);
  protected readonly chartShortcuts = computed(
    () =>
      [
        this.displayData() && this.tradeInspector() ? 'Shift+Enter' : '',
        this.linkFeedback() ? 'F6 Shift+F6' : '',
      ]
        .filter(Boolean)
        .join(' ') || null,
  );
  readonly includeOrders = output<void>();
  readonly isolateStrategy = output<number>();
  readonly clearFilter = output<void>();
  protected readonly readable = signal<ChartDisplayLayer | null>(null);
  // A live tick inside the same bar doesn't change what the inspector can show.
  private readonly displayCut = computed(() =>
    isLive(this.informationCut()) ? this.lastBarEnd() : this.informationCut().until,
  );
  readonly hiddenMarks = computed(() => this.readable()?.hiddenCount() ?? 0);
  readonly requiredOverflow = computed(() => this.readable()?.overflowCount() ?? 0);
  inspectHidden(): void {
    this.readable()?.hidden();
  }
  private readonly fitOverlay = (base: () => AutoscaleInfo | null) =>
    this.displayData()?.fit === 'all' ? base() : null;
  /** Whether those lines widen the price scale's fit (CC-10); off keeps the candles' own range. */
  readonly fitTradeLines = input<boolean>(false);
  /** Bar markers for trade signals, fills and economic events. */
  readonly markers = input<ChartMarker[]>([]);
  /** Closed trades' entry → exit segments (paper trades, 2026-12-03). */
  readonly tradeLinks = input<TradeLink[]>([]);
  /** IANA zone for the time axis; bar data itself stays UTC. */
  readonly timezone = input<string>('UTC');
  /** Economic events on the time axis. Times are UTC; placed on the display clock between bars. */
  readonly events = input<EventMark[]>([]);
  readonly minEventImpact = input<'High' | 'Medium' | 'Low'>('Medium');
  /**
   * Spans to shade (UTC ms): the news blackout around Tier-1 events — the window live refuses new
   * entries in (`GET economic-event/news-blackout`). Empty: no shading.
   */
  readonly eventBands = input<{ from: number; to: number }[]>([]);
  /** Multiplier on the ATR-derived Renko / P&F / Kagi / Range box size. */
  readonly boxSizeAtr = input<number>(1);
  /**
   * How the price-based box is sized (TradingView's "box size assignment method"): `atr` — a multiple
   * of ATR(14), measured once at load; `pips` — a fixed number of pips (`boxPips`), "Traditional".
   */
  readonly boxMethod = input<'atr' | 'pips'>('atr');
  readonly boxPips = input<number>(10);
  /** One pip in price (the page knows the symbol's asset class); null: from {@link precision}. */
  readonly pipSize = input<number | null>(null);
  /** Renko "Show wicks": the furthest price traded against each brick before it formed. */
  readonly renkoWicks = input<boolean>(false);
  /** Line break: how many lines a reversal must break (TradingView's default 3). */
  readonly lineBreakLines = input<number>(3);
  /** Point & Figure: boxes a close must move against a column to start the next one (CC-I10). */
  readonly pnfReversal = input<number>(3);
  /** Which chart this panel is, so it renders only its own drawings. */
  readonly symbol = input<string>('');
  /** Bars of other symbols, keyed by symbol, for compare studies (correlation, spread…). */
  readonly compareBars = input<Record<string, Bar[]>>({});
  /**
   * Pine indicator / strategy runs to paint on this chart, by key, in the order they were added
   * (a later script's barcolor() wins), each with its display settings (eye, trades on chart, …).
   */
  readonly scriptResults = input<ChartScriptLayer[]>([]);
  private readonly fadedScripts = computed(() => {
    const fade = this.displayData()?.preferences.fade;
    return fade?.on !== false && fade?.scripts?.length ? fade.scripts : null;
  });
  /** Externally sourced series (FX fundamentals), each in its own pane. */
  readonly externalPanes = input<ExternalPane[]>([]);
  /** The order-flow layers to draw (heatmap, footprint, fills, CVD and spread panes — `orderflow/`); null: none. */
  readonly orderFlow = input<OrderFlowModel | null>(null);
  readonly resolution = input<string>('');
  /**
   * The symbol's session as the engine reports it (`scripting/chart-bars`): the trading days the
   * day-based studies count in — the session VWAP, daily pivots, the Day / Week / Month anchors,
   * session and periodic profiles. Null: UTC days.
   */
  readonly session = input<SessionSpec | null>(null);
  /**
   * The bars reach back to the start of the engine's history: scrolling to the left edge stops
   * asking for more (CC-14 — every pan to the edge used to fetch again, for nothing).
   */
  readonly historyComplete = input<boolean>(false);
  /** The data window is open: it is filled on every crosshair move (CC-I6), and only then. */
  readonly dataWindowOpen = input(false);
  /** TradingView's countdown to bar close under the last-price label. */
  readonly showCountdown = input(true);
  /** Candle colours, grid lines and background over the theme's palette (CC-I11 chart settings); null: the theme's. */
  readonly appearance = input<ChartAppearance | null>(null);
  /**
   * Where the page's floating legend ends, in px from the top of the container the chart sits in (the page measures
   * it, `appMeasuredBottom`): the price pane's top-left script tables go below it. Null: no legend.
   */
  readonly legendBottom = input<number | null>(null);
  /**
   * Where the legend ends across, in px from the left of the container the chart sits in: a top-center or top-right
   * table that would reach left of it goes below the legend too (a wide legend on a narrow chart). Null: unknown.
   */
  readonly legendRight = input<number | null>(null);
  /** When the last live price arrived (client ms); null = no live feed. Stale ⇒ no countdown. */
  readonly liveAt = input<number | null>(null);
  /**
   * Chart live v2: the chart symbol's last price and the engine-clock skew, for the feed-age label under the last
   * price. A plain object the page updates on every tick — read by a timer here, never a signal, so a tick runs no
   * change detection. Null: no label.
   */
  readonly feedAge = input<FeedAgeClock | null>(null);
  /** The market of the chart's symbol is closed: the feed-age label says so instead of turning red. */
  readonly marketClosed = input<boolean>(false);
  readonly quoteState = input<QuoteState | null>(null);

  /** Raised when the visible range reaches the oldest bar we hold. */
  /** Arrow-key nudge of the selected drawing (bars sideways, pixels vertically). */
  nudgeSelectedDrawing(bars: number, pixels: number): boolean {
    return this.controller.nudgeSelected(bars, pixels);
  }

  /** Paste the copied drawing onto this chart. */
  pasteDrawing(): boolean {
    return this.controller.paste() !== null;
  }

  /** Inline text editor over a drawing (double-click on a text-bearing tool). */
  readonly inlineEdit = signal<{
    id: string;
    rect: { x: number; y: number; w: number; h: number };
    value: string;
    commit: (v: string) => Partial<Drawing>;
  } | null>(null);

  onInlineKey(ev: KeyboardEvent): void {
    ev.stopPropagation(); // the page's shortcuts must not see typing
    if (ev.key === 'Escape') this.inlineEdit.set(null);
    else if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      this.commitInline((ev.target as HTMLTextAreaElement).value);
    }
  }

  commitInline(value: string): void {
    const ie = this.inlineEdit();
    if (!ie) return;
    this.inlineEdit.set(null);
    if (value !== ie.value) this.controller.applyInlineEdit(ie.id, ie.commit(value));
  }

  /** Finish a multi-click drawing (Enter). */
  finishDrawing(): boolean {
    return this.controller.finishPending();
  }

  /** Abandon a drawing in progress. Returns whether one was. */
  cancelDrawing(): boolean {
    const was = this.controller.isPlacing;
    this.controller.cancelPending();
    return was;
  }

  readonly loadMore = output<void>();
  /** Crosshair readout for the legend; null time means "latest bar". */
  readonly legend = output<LegendSnapshot>();
  /** Raised when a drawing tool finishes, so the toolbar can disarm. */
  readonly toolComplete = output<void>();
  /** Double-click on a drawing — open its Settings dialog. */
  readonly drawingSettings = output<string>();
  /** Right-click on a drawing — open the drawing context menu (client coords). */
  readonly drawingContextMenu = output<{ id: string; clientX: number; clientY: number }>();
  /** Zoom/scroll or a pane resize settled — the page auto-saves {@link viewState}. */
  readonly viewChanged = output<void>();
  /** Device sizes may settle after the time range, e.g. when exposure wraps on a symbol switch. */
  readonly paneSizesChanged = output<number[]>();
  /**
   * The operator moved the crosshair (CC-I5 linked charts): the open (UTC ms) of the bar under it, or null when the
   * pointer left the chart. Crosshairs set from another chart ({@link syncCrosshair}) are not reported back.
   */
  readonly crosshairSync = output<number | null>();
  /** The operator panned or zoomed (CC-I5 linked charts): the first and last bar on screen (UTC opens). */
  readonly rangeSync = output<{ fromMs: number; toMs: number }>();
  /** An economic event's flag (or the next-event chip) was clicked: open its reading. */
  readonly eventOpen = output<UpcomingEconomicEvent>();
  /**
   * Whether the price scale fits the visible bars on its own (TradingView's "auto"), as the chart
   * really is — dragging the scale turns it off, a double-click or "auto" back on (CC-19: the button
   * lit whenever the mode was "normal").
   */
  readonly autoScaleChange = output<boolean>();
  /**
   * A strategy's fill arrow was clicked on the chart: the run's key and the trades the arrow stands
   * for (one, or several merged into one order) — the Strategy Tester selects that row (PC-I5).
   */
  readonly inspectTrade = output<{ scriptKey: string; tradeIndex: number }>();
  /** P1-INSP (C16): offer the full trade inspector from the mark popover; the page turns it on behind chart-readability. */
  readonly tradeInspector = input(false);
  readonly replayTrades = input(false);
  readonly replayTrade = output<ReplayTradeSelection>();
  /** P1-INSP: the operator asked for the full trade inspector on this record. */
  readonly inspectRecord = output<InspectorRecord>();
  readonly scriptTradeClick = output<{ key: string; trades: readonly number[] }>();
  /** A script's status line asked for something: hide/show, Settings, source, remove, a line. */
  readonly scriptAction = output<ScriptAction>();
  readonly scriptSeriesPick = output<{ key: string; seriesKey: string }>();

  highlightScript(key: string, seriesKey: string | null): void {
    if (seriesKey && !this.readable()) return;
    this.scriptLayers.get(key)?.highlight(seriesKey);
  }

  private chart: IChartApi | null = null;
  private price: PriceSeries | null = null;
  private volume: ISeriesApi<'Histogram'> | null = null;
  private indicatorSeries: IndicatorSeries[] = [];
  /**
   * The rows on the price and volume series, kept by {@link SeriesSync}: a tick is one `update()` of
   * the forming bar, not the whole series re-sent — and the price series is replaced only when the
   * style changes (CC-I1). Before, every tick removed and re-added it, re-sent every row and
   * re-rendered every script, marker and pane.
   */
  private readonly priceSync = new SeriesSync<PriceRow>(null, samePriceRow);
  private readonly volumeSync = new SeriesSync<VolumeRow>(null, sameValueRow);
  /** The style the price series was CREATED for (a style change replaces it). */
  private seriesStyle: ChartStyle | null = null;
  /** The appearance the price series was made with ({@link appearanceKey}): a new one replaces the series. */
  private seriesLook = '';
  /** The script colours the price rows were built with ({@link adoptRepaintedRows}). */
  private rowsColors: (string | null)[] | null = null;
  /** The bars as plotted, kept in step from the first bar that changed. */
  private readonly plotter = new PlottedBars();
  /**
   * The price-based styles' box (Renko brick, P&F box, range size) in price, measured once per series
   * and style from the bars that had closed (CC-16): TradingView sizes an ATR box at load and keeps
   * it, rather than letting the forming bar move every brick on each tick.
   */
  private box: { key: string; unit: number } | null = null;
  /** Bumped on every change of the plotted bars: the studies' cache is keyed on it. */
  private dataVersion = 0;
  /**
   * The bar time (plotted seconds) the crosshair rests on, or null when it is off the chart: the
   * legend re-reads that bar after a tick instead of jumping to the newest one (CC-04).
   */
  private crosshairTime: number | null = null;
  /** Keep the requested UTC instant even when it currently falls in a gap. */
  private linkedUtc: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private readonly loadMorePending = signal(false);
  /**
   * Press-and-hold values tooltip, as TradingView's "Values tooltip on long press": hold the
   * pointer still on the chart and the bar under it opens in a card that follows the
   * crosshair until release. A drag before the delay is a pan and never opens it.
   */
  readonly holdTip = signal<{
    x: number;
    y: number;
    date: string;
    rows: Array<{ label: string; value: string; color: string }>;
  } | null>(null);
  /** The economic event under the pointer, as a card above its flag (CC-I2). */
  readonly eventTip = signal<{ x: number; y: number; card: EventCard } | null>(null);
  /** "How was this computed?" for the derived layer under the pointer (PR-4). */
  readonly provenanceTip = signal<ProvenanceTip | null>(null);
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private holdOrigin: { x: number; y: number } | null = null;
  private holding = false;
  private lastSnapshot: LegendSnapshot | null = null;
  private lastPointer = { x: 0, y: 0 };

  private holdBoundTo: HTMLElement | null = null;
  private bindHold(el: HTMLElement): void {
    if (this.holdBoundTo === el) return;
    this.holdBoundTo = el;
    const pos = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    el.addEventListener('pointerdown', (ev) => {
      // An armed drawing tool owns the press; so does any button but the primary.
      if (ev.button !== 0 || this.tool() !== null) return;
      this.cancelHold();
      this.holdOrigin = pos(ev);
      this.lastPointer = this.holdOrigin;
      this.holdTimer = setTimeout(() => {
        this.holdTimer = null;
        this.holding = true;
        this.renderHoldTip();
      }, 350);
    });
    el.addEventListener('pointermove', (ev) => {
      const p = pos(ev);
      this.lastPointer = p;
      if (this.holdTimer && this.holdOrigin) {
        if (Math.hypot(p.x - this.holdOrigin.x, p.y - this.holdOrigin.y) > 5) this.cancelHold();
      } else if (this.holding) {
        this.renderHoldTip();
      }
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
      el.addEventListener(type, () => this.cancelHold());
    }
  }

  private cancelHold(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.holdOrigin = null;
    this.holding = false;
    this.holdTip.set(null);
  }

  private renderHoldTip(): void {
    const s = this.lastSnapshot;
    if (!this.holding || !s || s.time === null) return;
    const dp = this.precision();
    const fmt = (v: number | null) => (v === null ? '—' : v.toFixed(dp));
    const change = s.close !== null && s.open !== null ? s.close - s.open : null;
    const pct = change !== null && s.open ? (change / s.open) * 100 : null;
    const up = change === null || change >= 0;
    const tone = up ? '#089981' : '#F23645';
    // The snapshot's time is the plotted one, already on the display clock.
    const date = s.dateLabel ?? new Date(s.time).toISOString().replace('T', ' ').slice(0, 16);
    const rows = [
      { label: 'Open', value: fmt(s.open), color: tone },
      { label: 'High', value: fmt(s.high), color: tone },
      { label: 'Low', value: fmt(s.low), color: tone },
      { label: 'Close', value: fmt(s.close), color: tone },
      {
        label: 'Change',
        value:
          change === null
            ? '—'
            : `${change >= 0 ? '+' : ''}${change.toFixed(dp)} (${(pct ?? 0) >= 0 ? '+' : ''}${(pct ?? 0).toFixed(2)}%)`,
        color: tone,
      },
      { label: 'Vol', value: s.volume === null ? '—' : s.volume.toLocaleString(), color: tone },
      ...s.indicators.flatMap((ind) =>
        ind.values.map((v) => ({
          label: ind.values.length > 1 ? `${ind.label} ${v.title}` : ind.label,
          value: v.value === null ? '—' : v.value.toFixed(ind.digits ?? Math.min(dp, 4)),
          color: v.color,
        })),
      ),
    ];
    // Beside the pointer, flipped to the other side near the right/bottom edges so the card
    // never covers the candle being read or runs off the pane.
    const el = this.container().nativeElement;
    const W = 200;
    const H = 24 + rows.length * 20;
    const { x, y } = this.lastPointer;
    const left = x + 16 + W > el.clientWidth ? x - 16 - W : x + 16;
    const top = Math.max(4, Math.min(y - H / 2, el.clientHeight - H - 4));
    this.holdTip.set({ x: left, y: top, date, rows });
  }

  /** Bars currently on the chart, for legend lookups by time. */
  private plotted: Bar[] = [];
  /** {@link plotted} before the display zone's shift: the same bars, one for one, at their UTC times. */
  private plottedUtc: Bar[] = [];
  // Link captions follow the exact unshifted series, including synthetic bricks.
  // Publish the plotter's array by reference. A tick never copies history.
  private readonly linkSeries = signal<readonly Bar[]>([]);
  readonly linkedBars = this.linkSeries.asReadonly();

  /** The session's identity, so an equal spec from a later answer changes nothing downstream. */
  private readonly sessionKey = computed(() => {
    const s = this.session();
    // UD01: the engine's closures (holidays, early closes) are part of the calendar's identity.
    return s ? `${s.session}|${s.timeZone}|${s.closures?.length ?? 0}` : '';
  });
  /** The symbol's trading days; null without a session — the studies then count UTC days. */
  private readonly calendar = computed(() => {
    const [session, timeZone] = this.sessionKey().split('|');
    const closures = untracked(() => this.session()?.closures);
    return session ? new TradingCalendar({ session, timeZone, closures }) : null;
  });

  /**
   * The trading day of a PLOTTED bar time. Studies run on the plotted bars, whose times the display
   * zone shifted, while a trading day is a property of the instant: each time goes back to its bar's
   * UTC time first, so a session VWAP resets at 17:00 New York whatever zone the axis is drawn in.
   * Undefined without a session: the studies' own UTC days.
   */
  private plottedDayOf(): DayOf | undefined {
    const calendar = this.calendar();
    if (!calendar) return undefined;
    if (this.timezone() === 'UTC') return calendar.dayOf;
    // US01: a lookup by binary search (the last bar at that time), not a map of every bar rebuilt per tick.
    const plotted = this.plotted;
    const utc = this.plottedUtc;
    return (t) => {
      const i = lastIndexAtTime(plotted, t);
      return calendar.dayOf(i >= 0 ? (utc[i]?.time ?? t) : t - this.timezoneShiftMs(t));
    };
  }
  /**
   * On 1D/1W/1M, each plotted bar's trading date (00:00 UTC ms) by its plotted time in seconds — what
   * the time axis, the crosshair, the legend and the hold tooltip print for it. Empty otherwise.
   */
  private tradingDates = new Map<number, number>();
  /** The resolution the time axis's tick labels were last formatted for. */
  private labelsFor: string | null = null;
  /** Tick labels on 1D/1W/1M: year, month or day of the bar's trading date. Null: the library's own. */
  private readonly tickMarkFormatter = (time: Time, type: TickMarkType): string | null => {
    const date = typeof time === 'number' ? this.tradingDateAt(time) : null;
    return date === null ? null : tradingDateTick(date, type);
  };

  /**
   * The trading date of whatever is plotted at `seconds` on 1D/1W/1M — a bar's from the engine's open
   * and close; anything else plotted there (a script's slot past the last bar, a price-based brick)
   * by the open it stands for. Null on a resolution labelled by clock time.
   */
  private tradingDateAt(seconds: number): number | null {
    const resolution = this.resolution();
    if (!labelsByTradingDate(resolution)) return null;
    const known = this.tradingDates.get(seconds);
    if (known !== undefined) return known;
    const plotted = seconds * 1000;
    return tradingDateOf({ time: plotted - this.timezoneShiftMs(plotted) }, resolution);
  }
  private readonly countdown = new BarCountdownPrimitive(() => !!this.displayData());
  private readonly serverClock = inject(ServerClock);
  private readonly zone = inject(NgZone);
  private countdownTimer: ReturnType<typeof setInterval> | undefined;
  private readonly feedAgeLabelView = new FeedAgePrimitive(() => !!this.displayData());
  private feedAgeTimer: ReturnType<typeof setInterval> | undefined;
  /** Whether the countdown label shows (the feed-age label then sits under it). */
  private countdownShown = false;

  /**
   * One cheap tick: text + colour into the primitive, which repaints the axis label only. Runs
   * outside Angular (no change detection) and skips hidden tabs.
   */
  private tickCountdown(): void {
    if (typeof document !== 'undefined' && document.hidden) return;
    const raw = this.bars();
    const last = raw[raw.length - 1];
    const shown = this.plotted[this.plotted.length - 1];
    const text =
      this.showCountdown() && last && shown
        ? countdownText(
            this.resolution(),
            this.style(),
            last.time,
            this.serverClock.now(),
            this.liveAt(),
            // The session grid's bars carry the engine's close for their period (2h … 1M).
            last.closeTime ?? null,
          )
        : null;
    const p = this.palette(this.theme.theme() === 'dark');
    const lineLike = LINE_LIKE.has(this.style());
    // The last-value label above takes the last bar's colour, a script's barcolor() included — but
    // not on hollow candles, where that colour paints only the border and wick.
    const scripted =
      this.priceStyle === 'hollow' ? null : (this.barColors?.[this.plotted.length - 1] ?? null);
    const up = (shown?.close ?? 0) >= (shown?.open ?? 0);
    // A faded bar's colour as it shows over the canvas: the label is opaque, as the one above it.
    const color = opaqueOver(lineLike ? p.line : (scripted ?? (up ? p.up : p.down)), p.background);
    const price = shown ? shown.close : null;
    this.countdown.set(text, price, color, labelTextColor(color), axisLabelHeight(12));
    this.countdownShown = text !== null && price !== null;
  }

  /**
   * Chart live v2: the feed-age label — text, tone and place — at most every {@link FEED_AGE_REFRESH_MS}, outside
   * Angular, skipped in a hidden tab; an unchanged label repaints nothing ({@link FeedAgePrimitive.set}).
   */
  private tickFeedAge(): void {
    if (typeof document !== 'undefined' && document.hidden) return;
    const clock = this.feedAge();
    const shown = this.plotted[this.plotted.length - 1];
    const state = this.quoteState();
    const age = clock && shown ? clock.ageMs(Date.now(), this.serverClock.skewMs()) : null;
    const label =
      clock && shown
        ? state
          ? qualityAgeLabel(age, state)
          : feedAgeLabel(age, this.marketClosed())
        : null;
    const colors = feedAgeColors(label?.tone ?? 'fresh', this.theme.theme() === 'dark');
    const height = axisLabelHeight(12);
    this.feedAgeLabelView.set(
      label?.text ?? null,
      shown ? shown.close : null,
      colors.back,
      colors.text,
      height * (this.countdownShown ? 2 : 1),
    );
  }

  /** The `priceLineColor` the price series was last given ('' = the library's own colouring). */
  private lastValueColor = '';

  /**
   * The series' own last-value label is the colour of the bar it labels — the last one on screen,
   * as the library picks it (`lastValueData`: the visible range's right edge, nearest bar to its
   * left) — and the library drops that colour's alpha: a script's faded bar got a full-strength
   * label. A translucent colour is laid over the canvas instead, through `priceLineColor` (the
   * label's colour, and the price line's); an opaque one, or none, leaves the library to it.
   * After every new series, a change of the scripts' colours, and every pan or zoom.
   */
  private syncLastValueLabel(): void {
    const series = this.price;
    const range = this.chart?.timeScale().getVisibleLogicalRange();
    if (!series || !range) return;
    const bar = series.dataByIndex(Math.ceil(range.to), MismatchDirection.NearestLeft);
    const barColor = bar && 'color' in bar ? (bar.color as string | undefined) : undefined;
    const color = lastValueLabelColor(
      barColor,
      this.palette(this.theme.theme() === 'dark').background,
    );
    if (color === this.lastValueColor) return;
    this.lastValueColor = color;
    series.applyOptions({ priceLineColor: color });
  }
  private readonly overlayRenderer = new OverlayRenderer(
    () => this.price,
    () => this.precision(),
  );
  /** Entry → exit segments, each end at its instant's place inside its bar (pinned like the markers). */
  private readonly tradeLinkRenderer = new TradeLinkRenderer(
    () => this.price,
    (utcMs) => this.xInsideBar(utcMs),
    (link) => this.readable()?.historyOpacity(link.toTime, false, link.recordId) ?? 1,
  );
  private readonly analysisRenderer = new AnalysisOverlayRenderer(
    () => this.price,
    () => this.precision(),
    (ms) => {
      const x = this.chart?.timeScale().timeToCoordinate(asTime(ms + this.timezoneShiftMs(ms)));
      return x === null || x === undefined ? null : Number(x);
    },
  );
  private markerApi: ISeriesMarkersPluginApi<Time> | null = null;
  private readonly sessionBreaksRenderer = new SessionBreaksRenderer(
    () => this.chart,
    () => this.theme.theme() === 'dark',
  );
  private readonly eventDisplay = () => {
    const layer = this.readable();
    return layer
      ? { level: layer.eventLevel(), alpha: (time: number) => layer.historyOpacity(time, true) }
      : undefined;
  };
  private readonly eventRenderer = new EventMarksRenderer(
    (ms) => this.eventX(ms),
    () => cutInstant(this.informationCut()) ?? this.serverClock.now(),
    this.eventDisplay,
  );
  /**
   * The event lane on the lowest pane when that is not the price pane (PR-6): flags only — the lines and
   * blackout bands stay on the price pane. `eventLane` is where it is attached.
   */
  private readonly eventLaneRenderer = new EventMarksRenderer(
    (ms) => this.eventX(ms),
    () => cutInstant(this.informationCut()) ?? this.serverClock.now(),
    this.eventDisplay,
  );
  private eventLane: { index: number; el: HTMLElement | null; pane: IPaneApi<Time> } | null = null;
  /** The volume series the lane's bottom margin was last applied to, and that margin. */
  private laneMargin: { series: ISeriesApi<'Histogram'> | null; bottom: number } = {
    series: null,
    bottom: 0,
  };
  /** One renderer per active profile study, keyed by the study's uid. */
  private profileRenderers = new Map<string, ProfileRenderer>();
  /** Every active pattern study paints through this one renderer. */
  private readonly patternRenderer = new PatternRenderer(
    () => this.price,
    // Patterns run on the PLOTTED bars, whose times are already zone-shifted.
    (ms) => {
      const x = this.chart?.timeScale().timeToCoordinate(asTime(ms));
      return x === null || x === undefined ? null : Number(x);
    },
    () => this.theme.theme() === 'dark',
  );
  /** UTC ms → x, for studies computed on the unshifted bars. */
  private readonly utcToX = (ms: number): number | null => {
    const x = this.chart?.timeScale().timeToCoordinate(asTime(ms + this.timezoneShiftMs(ms)));
    return x === null || x === undefined ? null : Number(x);
  };

  constructor() {
    this.zone.runOutsideAngular(() => {
      this.countdownTimer = setInterval(() => this.tickCountdown(), 1000);
      this.feedAgeTimer = setInterval(() => this.tickFeedAge(), FEED_AGE_REFRESH_MS);
    });
    // The data window's own sections go through the registry like any other provider's.
    this.registerValueProvider('bar', this.barValues);
    this.registerValueProvider('studies', this.studyValues);
    // The Pine scripts' values at the bar (PC-I2): in the data window and the CSV export.
    this.registerValueProvider('scripts', this.scriptValues);

    // The legend grew or shrank: the top-left script tables move with it.
    effect(() => {
      this.legendBottom();
      this.legendRight();
      untracked(() => {
        if (this.scriptTables().length) this.layoutScriptTables();
      });
    });

    // A stationary pointer does not move on rewind. Cards, holds and the
    // data window must still lose the old frame before new values are read.
    effect(() => {
      if (isLive(this.informationCut())) return;
      untracked(() => {
        this.cancelHold();
        this.eventTip.set(null);
        this.provenanceTip.set(null);
        this.scriptTip.set(null);
        this.dataWindow.set([]);
      });
    });
    // Opening the data window fills it at once, for the bar the legend shows.
    effect(() => {
      if (this.dataWindowOpen()) untracked(() => this.emitLegend());
    });
    // The route flag is fixed for this chart's lifetime. Only the primary
    // enabled chart binds primitives or capture listeners.
    effect(() => {
      const data = this.displayData();
      if (this.highlight && data?.context !== this.highlight.context)
        untracked(() => this.clearHighlight());
      if (!data) return;
      this.displayCut();
      this.timezone();
      const lines = this.overlays();
      const opacity = effectiveOpacity(this.layerGroups(), 'trades');
      const container = this.container().nativeElement;
      untracked(() => {
        const layer =
          this.readable() ??
          new ChartDisplayLayer({
            element: this.hostEl.nativeElement,
            container,
            overlay: this.overlayRenderer,
            drawing: {
              armed: () => this.controller.activeTool !== null,
              pointer: (ev) => this.controller.placementPointer(ev),
            },
            chart: () => this.chart,
            price: () => this.price,
            bars: () => this.plottedUtc,
            cut: this.displayCut,
            zone: () => this.timezone(),
            side: () => this.scaleSide(),
            palette: () => {
              const palette = this.palette(this.theme.theme() === 'dark');
              return { surface: palette.background, ink: palette.text, selection: '#2962ff' };
            },
            obstacles: (pane, left, measure) => {
              const result: Obstacle[] = [];
              const width = (this.legendRight() ?? 0) - this.hostEl.nativeElement.offsetLeft - left;
              const height = (this.legendBottom() ?? 0) - this.hostEl.nativeElement.offsetTop;
              if (width > 0 && height > 0)
                result.push({ kind: 'legend', x: 0, y: 0, width, height });
              if (
                !this.eventLane &&
                this.displayData()?.preferences.density?.events !== 'off' &&
                this.events().length &&
                effectiveOpacity(this.layerGroups(), 'events') > 0
              )
                result.push({
                  kind: 'events',
                  x: 0,
                  y: pane.height - EVENT_LANE_HEIGHT,
                  width: pane.width,
                  height: EVENT_LANE_HEIGHT,
                });
              for (const script of this.scriptLayers.list())
                result.push(...script.obstacles(pane.width, pane.height, measure));
              return result;
            },
            fitOrders: () => this.includeOrders.emit(),
          });
        this.readable.set(layer);
        layer.update(data, lines, opacity);
      });
    });
    effect(() => {
      if (!untracked(this.displayData)) return;
      this.legendBottom();
      this.legendRight();
      this.scaleSide();
      this.scaleMode();
      this.invertScale();
      this.events();
      this.scriptsVersion();
      this.theme.theme();
      untracked(() => this.readable()?.invalidate());
    });
    effect(() => {
      const fit = this.displayData()?.fit;
      if (!fit) return;
      untracked(() => {
        this.markerApi?.applyOptions?.({ autoScale: fit === 'all' });
        for (const study of this.indicatorSeries) {
          if (study.overlay)
            for (const plot of study.series)
              plot.markers?.api.applyOptions?.({ autoScale: fit === 'all' });
        }
      });
    });

    // Create once the view exists, then keep it in step with inputs. Each
    // effect reads exactly one input and does its work untracked, so changing
    // the bar set never rebuilds the indicator panes and vice versa.
    effect(() => {
      const el = this.container().nativeElement;
      const dark = this.theme.theme() === 'dark';
      this.appearance();
      untracked(() => (this.chart ? this.retheme(dark) : this.rebuildChart(el, dark)));
    });

    // The bars and everything drawn from them, by the least the chart has to redraw (CC-I1): a tick
    // rewrites the forming bar's rows on the price, volume and study series; a new series, style,
    // time zone, theme or box size, or history loaded on the left, rebuilds them (syncData).
    effect(() => {
      this.bars();
      this.dataKey();
      this.style();
      this.timezone();
      this.boxSizeAtr();
      this.boxMethod();
      this.boxPips();
      this.pipSize();
      this.renkoWicks();
      this.lineBreakLines();
      this.pnfReversal();
      this.theme.theme();
      this.appearance();
      untracked(() => this.syncData());
    });

    effect(() => {
      const show = this.showVolume();
      untracked(() => {
        this.syncVolumeSeries(show);
        this.syncEventLane();
      });
    });

    effect(() => {
      const precision = this.precision();
      this.minMove();
      untracked(() => this.applyPrecision(precision));
    });

    // Studies: their inputs, and the trading days the day-based ones count in (they recount when the
    // symbol's session becomes known). A change of the chart's own bars reaches them through syncData,
    // which writes only their tails.
    effect(() => {
      const active = this.indicators();
      this.calendar();
      this.exchangeSessions();
      this.volumeKind();
      untracked(() => this.applyStudies(active));
    });

    // The other symbols' bars the compare studies read: they follow those symbols' live prices and
    // scroll-back (CC-13), so only the series are rewritten here — not the patterns and profiles.
    effect(() => {
      this.compareBars();
      untracked(() => this.applyIndicators(this.indicators(), this.plotted.length));
    });

    // Drawing state → renderer. Reads the store's signals so any mutation
    // (add, drag, style change, undo) repaints without the page wiring an
    // explicit refresh for each one.
    effect(() => {
      // Filtered by THIS panel's symbol rather than the store's single global scope: in a split
      // layout every panel is on screen at once, and a global set would paint one panel's
      // trendlines onto another. Drawings belong to the symbol (DR-01 / DR-I2) — the controller
      // keeps those whose Visibility shows them on this panel's timeframe.
      const copies = this.linkedDrawings();
      if (copies !== null) {
        this.resolution();
        untracked(() => this.controller.sync(copies, null, undefined, true));
        return;
      }
      const all = this.drawings.hidden() ? [] : this.drawings.allDrawings();
      const symbol = this.symbol();
      const selected = this.drawings.selectedId();
      const selectedIds = this.drawings.selectedIds();
      this.resolution();
      untracked(() => {
        this.drawings.ensureSymbol(symbol);
        // US07: drawings are kept under the instrument's key (a contract's continuous root).
        const key = this.drawings.keyOf(symbol);
        this.controller.sync(
          all.filter((d) => d.symbol === key),
          selected,
          selectedIds,
        );
      });
    });

    // Finer bars for the profile studies, or a higher timeframe's for a multi-timeframe study, landed: profile
    // and compute again with them (DR-I7 / DR-I5). The other studies answer from their cache.
    effect(() => {
      this.profileBars.version();
      untracked(() => {
        this.applyProfiles(this.indicators());
        this.applyIndicators(this.indicators(), this.plotted.length);
        // The higher timeframe's bars for the auto-analysis levels (DR-I11).
        if (this.autoAnalysis()?.htfLevels) this.recomputeAnalysis();
      });
    });

    if (this.drawingFeedback)
      effect(() => {
        this.symbol();
        this.resolution();
        this.magnet();
        this.controller.clearSnap();
      });

    effect(() => {
      const tool = this.tool();
      const magnet = this.magnet();
      const stay = this.stayInDrawingMode();
      const bars = this.bars();
      untracked(() => {
        this.controller.magnetMode = magnet;
        this.controller.stayInDrawingMode = stay;
        this.controller.bars = bars;
        if (this.controller.activeTool !== tool) this.controller.setTool(tool);
      });
    });

    effect(() => {
      const mode = this.scaleMode();
      const invert = this.invertScale();
      const side = this.scaleSide();
      untracked(() => this.applyScale(mode, invert, side));
    });

    effect(() => {
      this.sessionBreaks();
      this.calendar();
      untracked(() => this.syncSessionBreaks());
    });

    // Pine runs: synced when their results or settings change (and the symbol's precision, which
    // their values print with), and on a rebuild (syncData) — never on a tick (the contract with
    // pine-chart). Ticks write the forming bar's row, which carries its barcolor (priceRowsFrom),
    // and reach the scripts' panes as an anchor update (ScriptLayers).
    effect(() => {
      const layers = this.scriptResults();
      this.fadedScripts();
      this.precision();
      untracked(() => {
        this.applyScripts(layers);
        this.adoptRepaintedRows();
        if (!isLive(this.informationCut()) && this.dataWindowOpen()) this.emitLegend();
      });
    });

    // Fundamentals panes: their series live as long as their study (CC-02), so a pane keeps the
    // height and place the operator gave it; the bars reach them through syncData.
    effect(() => {
      const panes = this.externalPanes();
      untracked(() => this.applyExternalPanes(panes));
    });

    // Order flow (orderflow/): its primitives ride on the price series, its panes follow the bars (syncData).
    effect(() => {
      const model = this.orderFlow();
      untracked(() => this.orderFlowLayers.setModel(model));
    });

    effect(() => {
      const overlays = this.overlays();
      untracked(() => this.overlayRenderer.setOverlays(overlays));
    });

    effect(() => {
      const fit = this.fitTradeLines();
      untracked(() => this.overlayRenderer.setFit(fit));
    });

    // Analytical overlays. Recomputed when the toggles change, after ticks (syncData, throttled) and
    // — via `onVisibleRangeChanged` — whenever the operator pans or zooms.
    effect(() => {
      this.showVolumeProfile();
      this.volumeProfileMode();
      this.showSupportResistance();
      this.showStructure();
      this.profileExtras();
      this.autoAnalysis();
      this.calendar();
      untracked(() => this.recomputeAnalysis());
    });

    effect(() => {
      const markers = this.markers();
      untracked(() => this.applyMarkers(markers));
    });

    effect(() => {
      const links = this.tradeLinks();
      untracked(() => this.tradeLinkRenderer.setLinks(links));
    });

    // Events are placed by their UTC instant between bars (eventX), so a zone change moves them with
    // the bars and needs nothing here.
    effect(() => {
      const events = this.events();
      const minImpact = this.minEventImpact();
      untracked(() => {
        this.eventRenderer.setMarks(events, minImpact);
        this.eventLaneRenderer.setMarks(events, minImpact);
        this.syncEventLane();
      });
    });

    effect(() => {
      const bands = this.eventBands();
      untracked(() => this.eventRenderer.setBands(bands));
    });

    // Layer groups (PR-5): each renderer draws at its group's opacity, 0 when the group is hidden.
    effect(() => {
      const groups = this.layerGroups();
      untracked(() => {
        this.analysisRenderer.setOpacity({
          structure: effectiveOpacity(groups, 'structure'),
          profiles: effectiveOpacity(groups, 'profiles'),
        });
        for (const r of this.profileRenderers.values())
          r.setOpacity(effectiveOpacity(groups, 'profiles'));
        this.eventRenderer.setOpacity(effectiveOpacity(groups, 'events'));
        this.eventLaneRenderer.setOpacity(effectiveOpacity(groups, 'events'));
        this.syncEventLane();
        this.overlayRenderer.setOpacity(effectiveOpacity(groups, 'trades'));
        this.tradeLinkRenderer.setOpacity(effectiveOpacity(groups, 'trades'));
        this.orderFlowLayers.setGroupOpacity(effectiveOpacity(groups, 'flow'));
      });
    });
  }

  ngOnDestroy(): void {
    this.clearHighlight();
    if (this.passiveRangeFrame !== null) cancelAnimationFrame(this.passiveRangeFrame);
    this.readable()?.destroy();
    cancelAnimationFrame(this.rangeSyncFrame);
    cancelAnimationFrame(this.rangeSyncHold);
    cancelAnimationFrame(this.resizeFrame);
    clearInterval(this.countdownTimer);
    clearInterval(this.feedAgeTimer);
    clearTimeout(this.marginTimer);
    if (this.tailStudiesTimer !== null) clearTimeout(this.tailStudiesTimer);
    this.cancelGlide();
    this.cancelPick();
    this.scriptLayers.dispose();
    this.orderFlowLayers.dispose();
    cancelAnimationFrame(this.tablesFrame);
    this.paneObserver?.disconnect();
    this.resizeObserver?.disconnect();
    this.controller.detach();
    this.chart?.remove();
    this.chart = null;
  }

  /**
   * The price scale: its side, mode and direction (CC-I9). Percentage and indexed-to-100 are
   * relative to the first visible bar, which is why switching mode rescales rather than re-fetching.
   * The price series and the studies drawn on its scale move to the chosen side together; the
   * volume overlay keeps its own scale.
   */
  private applyScale(mode: ScaleMode, invert: boolean, side: 'right' | 'left'): void {
    const chart = this.chart;
    if (!chart) return;
    chart.applyOptions({
      leftPriceScale: { visible: side === 'left' },
      rightPriceScale: { visible: side === 'right' },
    });
    this.price?.applyOptions({ priceScaleId: side });
    for (const s of this.indicatorSeries)
      if (s.overlay) for (const plot of s.series) plot.api.applyOptions({ priceScaleId: side });
    // The compare overlays share the price's scale (CC-I12).
    for (const uid of this.priceExternal)
      for (const l of this.externalSeries.get(uid) ?? [])
        l.api.applyOptions({ priceScaleId: side });
    chart.priceScale(side).applyOptions({
      mode:
        mode === 'log'
          ? PriceScaleMode.Logarithmic
          : mode === 'percent'
            ? PriceScaleMode.Percentage
            : mode === 'indexed'
              ? PriceScaleMode.IndexedTo100
              : PriceScaleMode.Normal,
      invertScale: invert,
    });
    this.syncScriptScales();
    this.checkAutoScale();
  }

  /** The autoscale state as last reported ({@link autoScaleChange}). */
  private autoScaleOn: boolean | null = null;

  /** Report the price scale's real autoscale state when it changed. */
  private checkAutoScale(): void {
    const on = this.chart?.priceScale(this.scaleSide()).options().autoScale;
    if (on === undefined || on === this.autoScaleOn) return;
    this.autoScaleOn = on;
    this.autoScaleChange.emit(on);
  }

  /** Session breaks on the plotted bars: intraday only, on the symbol's trading days. */
  private syncSessionBreaks(): void {
    const resolution = this.resolution();
    const intraday = !['1D', '1W', '1M'].includes(resolution) && !PRICE_BASED.has(this.style());
    if (!this.sessionBreaks() || !intraday || this.plottedUtc.length < 2) {
      this.sessionBreaksRenderer.setBreaks([]);
      return;
    }
    const dayOf = this.calendar()?.dayOf ?? utcDay;
    this.sessionBreaksRenderer.setBreaks(
      sessionBreakIndexes(
        this.plottedUtc.map((b) => b.time),
        dayOf,
      ),
    );
    this.syncPaneBreaks();
  }

  /** The session breaks on the panes below the price pane, one renderer per pane (their element tells them apart). */
  private paneBreaks: {
    el: HTMLElement | null;
    pane: IPaneApi<Time>;
    renderer: SessionBreaksRenderer;
  }[] = [];

  /**
   * Session breaks across the study and script panes, not only the price pane: a renderer on each pane below it,
   * drawing the price pane's breaks. Panes come and go with studies and scripts; the renderers follow (nothing is
   * re-attached while the panes stay the same, so a tick costs a comparison).
   */
  private syncPaneBreaks(): void {
    const chart = this.chart;
    if (!chart) return;
    const panes = chart.panes().slice(1);
    const same =
      panes.length === this.paneBreaks.length &&
      panes.every((p, i) => p.getHTMLElement() === this.paneBreaks[i].el);
    if (!same) {
      for (const b of this.paneBreaks) {
        try {
          b.pane.detachPrimitive(b.renderer);
        } catch {
          // Its pane went with a study.
        }
      }
      this.paneBreaks = panes.map((pane) => {
        const renderer = new SessionBreaksRenderer(
          () => this.chart,
          () => this.theme.theme() === 'dark',
        );
        pane.attachPrimitive(renderer);
        return { el: pane.getHTMLElement(), pane, renderer };
      });
    }
    const breaks = this.sessionBreaksRenderer.breaks();
    for (const b of this.paneBreaks) b.renderer.setBreaks(breaks);
    this.syncEventLane();
  }

  /**
   * Recompute the analytical overlays for the VISIBLE window.
   *
   * <p>Not the loaded window. The chart holds 1500 bars — nearly three months of EURUSD
   * hourly — while the operator is usually looking at ten days of it, so profiling
   * everything loaded described mostly off-screen data: the POC landed at 1.14323 from a
   * range the visible candles never touched. A profile is a statement about the window you
   * are looking at, and an operator reasonably reads it as one.</p>
   *
   * <p>Falls back to all loaded bars only when the library cannot report a range yet, which
   * is the first frame before the scale settles.</p>
   */
  private recomputeAnalysis(): void {
    const bars = this.bars();
    const wantProfile = this.showVolumeProfile();
    const wantLevels = this.showSupportResistance();
    const wantStructure = this.showStructure();
    const auto = this.autoAnalysis();
    const wantAuto = !!auto && (auto.trendlines || auto.htfLevels || auto.autoFib);
    if (!wantProfile && !wantLevels && !wantStructure && !wantAuto) {
      this.analysisRenderer.setProfile(null);
      this.analysisRenderer.setPeriodProfiles([]);
      this.analysisRenderer.setLevels([]);
      this.analysisRenderer.setStructure(null);
      this.analysisRenderer.setAuto(null);
      this.analysisRenderer.setProfileExtras(null);
      return;
    }

    const window = this.visibleBars(bars);
    const mode = this.volumeProfileMode();
    this.analysisRenderer.setProfile(
      wantProfile && mode === 'visible' ? profileWithValueArea(window) : null,
    );
    // Period profiles cover every loaded bar — the renderer culls off-screen periods, and
    // re-slicing on pan would split a session in two at the viewport edge. Their sessions, weeks
    // and months are the symbol's trading ones (on the unshifted bars, where a day is an instant's).
    const dayOf = this.calendar()?.dayOf;
    const periods = wantProfile && mode !== 'visible' ? periodProfiles(bars, mode, { dayOf }) : [];
    this.analysisRenderer.setPeriodProfiles(periods);
    this.analysisRenderer.setProfileExtras(
      wantProfile ? profileExtras(bars, periods, mode, this.profileExtras(), dayOf) : null,
    );
    this.analysisRenderer.setLevels(wantLevels ? supportResistance(window) : []);
    this.analysisRenderer.setStructure(
      wantStructure
        ? marketStructure(window, {
            pipSize: this.pipSize(),
            unitLabel:
              this.facts()?.distanceLabel ?? distanceUnitLabel(resolveInstrument(this.symbol())),
            precision: this.precision(),
          })
        : null,
    );
    this.analysisRenderer.setAuto(wantAuto && auto ? this.autoAnalysisOf(auto, window) : null);
  }

  /**
   * Auto analysis (DR-I11) for the bars on screen: their trendlines and zig-zag Fib, and the next higher timeframe's
   * S/R levels over the same span (its bars loaded through StudyBarsService; none until they land).
   */
  private autoAnalysisOf(auto: AutoAnalysisSettings, window: readonly Bar[]) {
    let htf: ReturnType<typeof htfLevels> = [];
    const tf = auto.htfLevels ? higherTimeframe(this.resolution()) : null;
    if (tf && window.length) {
      const tfMs = resolutionMs(tf) ?? 0;
      // The higher timeframe's last 150 bars up to the window's end: its levels as of now.
      const to = window[window.length - 1].time;
      const from = to - tfMs * 150;
      this.profileBars.ensure(this.symbol(), tf, from, to);
      const htfBars = this.profileBars.bars(this.symbol(), tf, from, to);
      htf = htfBars.length >= 30 ? htfLevels(htfBars, formatResolution(tf)) : [];
    }
    return {
      trendlines: auto.trendlines ? scoredTrendlines(window) : [],
      htf,
      fib: auto.autoFib ? autoFib(window) : null,
    };
  }

  /**
   * The bars on screen — the window the analysis overlays describe. The assistant's levels read the
   * same window (CC-21: they were computed on every loaded bar while the chart drew the visible ones).
   */
  visibleWindow(): Bar[] {
    return this.visibleBars(this.bars());
  }

  // ── Linked charts (CC-I5): crosshair and time range ────────────────────────

  /** The UTC open of the plotted bar at `seconds` (the time scale's, zone-shifted); null when there is none. */
  private utcAtPlottedSeconds(seconds: number): number | null {
    const i = this.plottedIndexAtSeconds(seconds);
    return i === null ? null : (this.plottedUtc[i]?.time ?? null);
  }

  /** The index of the last plotted bar at or before `seconds`; null before the first. */
  private plottedIndexAtSeconds(seconds: number): number | null {
    const bars = this.plotted;
    let lo = 0;
    let hi = bars.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (Math.floor(bars[mid].time / 1000) <= seconds) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 ? lo - 1 : null;
  }

  /**
   * Put the crosshair on the bar containing `utcMs` (another chart's crosshair moved), or take it off (null). The
   * legend follows it as it does the pointer.
   */
  syncCrosshair(utcMs: number | null): void {
    const following = this.linkedUtc !== null;
    this.linkedUtc = this.linkFeedback() ? utcMs : null;
    const chart = this.chart;
    const series = this.price;
    if (!chart || !series) return;
    if (utcMs === null) {
      chart.clearCrosshairPosition();
      if (following) {
        this.crosshairTime = null;
        this.emitLegend();
      }
      return;
    }
    if (this.linkedUtc !== null) {
      const previous = this.crosshairTime;
      this.positionLinkedCursor(this.linkedUtc);
      // Lightweight Charts suppresses move events for synthetic positions.
      if (!following || previous !== this.crosshairTime) this.emitLegend();
      return;
    }
    const utc = this.plottedUtc;
    let lo = 0;
    let hi = utc.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (utc[mid].time <= utcMs) lo = mid + 1;
      else hi = mid;
    }
    const bar = this.plotted[lo - 1];
    if (!bar) chart.clearCrosshairPosition();
    else chart.setCrosshairPosition(bar.close, asTime(bar.time), series);
  }

  /** Match unshifted UTC opens, then position at the target's own displayed time and close. */
  private positionLinkedCursor(utcMs: number): void {
    if (!this.chart || !this.price) return;
    const match = matchBarOf(this.plottedUtc, utcMs, resolutionMs(this.resolution()));
    const bar = match.kind === 'match' ? this.plotted[match.index] : undefined;
    if (!bar) {
      this.crosshairTime = null;
      this.chart.clearCrosshairPosition();
      return;
    }
    const time = asTime(bar.time);
    this.crosshairTime = time as number;
    this.chart.setCrosshairPosition(bar.close, time, this.price);
  }

  /** Set from another chart: the next range changes are that, not the operator's. */
  private rangeFromSync = false;
  private rangeSyncHold = 0;
  /** The span a linked chart last asked for and the pages loaded for it, until the operator moves this chart. */
  private syncedRange: { fromMs: number; toMs: number; pages: number } | null = null;
  private rangeSyncFrame = 0;

  /** Report the range on screen to linked charts, once per frame of a pan — not one set from another chart. */
  private scheduleRangeSync(): void {
    if (this.rangeFromSync) return;
    cancelAnimationFrame(this.rangeSyncFrame);
    this.rangeSyncFrame = requestAnimationFrame(() => {
      const range = this.chart?.timeScale().getVisibleLogicalRange();
      const utc = this.plottedUtc;
      if (!range || utc.length === 0) return;
      const from = utc[Math.max(0, Math.min(utc.length - 1, Math.floor(range.from)))].time;
      const to = utc[Math.max(0, Math.min(utc.length - 1, Math.ceil(range.to)))].time;
      if (to > from) this.rangeSync.emit({ fromMs: from, toMs: to });
    });
  }

  /** P1-REPLAY (C23): the time window on screen (UTC ms), so leaving replay can return to the live view; null before data. */
  visibleRangeMs(): { fromMs: number; toMs: number } | null {
    const range = this.chart?.timeScale().getVisibleLogicalRange();
    const utc = this.plottedUtc;
    if (!range || utc.length === 0) return null;
    const fromMs = utc[Math.max(0, Math.min(utc.length - 1, Math.floor(range.from)))].time;
    const toMs = utc[Math.max(0, Math.min(utc.length - 1, Math.ceil(range.to)))].time;
    return toMs > fromMs ? { fromMs, toMs } : null;
  }

  private highlight?: { context: string; release: () => void };
  private passiveRangeFrame: number | null = null;

  /** C18: jump to the recorded mismatch, at the current zoom. This is a
   * temporary inspection, so it must not page history or save a layout. */
  revealTime(timeMs: number): boolean {
    const layer = this.readable();
    const data = this.displayData();
    const scale = this.chart?.timeScale();
    const range = scale?.getVisibleLogicalRange();
    if (
      !layer ||
      !data ||
      !this.tradeInspector() ||
      !scale ||
      !range ||
      PRICE_BASED.has(this.style())
    )
      return false;
    const i = candleIndex(this.bars(), timeMs, this.resolution(), this.informationCut().until);
    const bar = this.plotted[i];
    if (!bar || this.plottedUtc[i]?.time !== this.bars()[i]?.time) return false;
    const logical = scale.timeToIndex(asTime(bar.time), false);
    if (logical === null) return false;

    this.cancelGlide();
    this.clearHighlight();
    layer.close(false);
    const open = this.plottedUtc[i].time;
    const colour =
      getComputedStyle(this.container().nativeElement).getPropertyValue('--rk-focus').trim() ||
      '#2962ff';
    const marker = new CandleHighlight(open, this.utcToX, () => scale.options().barSpacing, colour);
    const detach = this.attachPricePrimitive(marker);
    const listeners = new AbortController();
    const opts = { capture: true, signal: listeners.signal };
    const el = this.container().nativeElement;
    const clear = () => this.clearHighlight();
    el.addEventListener('pointerdown', clear, opts);
    el.addEventListener('wheel', clear, { ...opts, passive: true });
    this.hostEl.nativeElement.addEventListener(
      'keydown',
      (ev: KeyboardEvent) => {
        if (ev.target !== el) return;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          clear();
        } else if (ev.altKey && (ev.code === 'BracketLeft' || ev.code === 'BracketRight')) clear();
      },
      opts,
    );
    const message =
      'Highlighted candle · ' + new Date(open).toISOString() + ' · Escape clears the highlight';
    layer.announcement.set(message);
    this.highlight = {
      context: data.context,
      release: () => {
        listeners.abort();
        detach();
        if (layer.announcement() === message) layer.announcement.set('');
      },
    };
    // The chart reports this programmatic range on its next frame. Like a
    // linked move, it must not propagate back through the live workspace.
    this.holdDisplayRange();
    const half = (range.to - range.from) / 2;
    scale.setVisibleLogicalRange({ from: logical - half, to: logical + half });
    return true;
  }

  /** Library range callbacks caused by a display resize must not request history, save a zoom or
   * feed pixel rounding back from a linked pane. Each actual resize renews the hold to the next paint. */
  holdDisplayRange(): void {
    clearTimeout(this.viewTimer);
    cancelAnimationFrame(this.rangeSyncFrame);
    if (this.passiveRangeFrame !== null) cancelAnimationFrame(this.passiveRangeFrame);
    this.passiveRangeFrame = requestAnimationFrame(() => {
      this.passiveRangeFrame = requestAnimationFrame(() => (this.passiveRangeFrame = null));
    });
  }

  private clearHighlight(): void {
    this.highlight?.release();
    this.highlight = undefined;
  }

  selectedMark(): string | null {
    const selection = this.readable()?.inspection();
    return selection?.pinned ? (selection.focus ?? selection.ids[0] ?? null) : null;
  }

  restoreMark(id: string | null): void {
    this.readable()?.restore(id);
  }

  protected readonly currentInspectorPage = (page: InspectorPage) =>
    this.readable()?.currentPage(page, this.displayData()) ?? false;

  /** Focus back on the chart (its keyboard group), e.g. when a side panel opened from it closes. */
  focusChart(): void {
    this.container().nativeElement.focus({ preventScroll: true });
  }

  protected readonly replayCheck = computed(() => {
    const layer = this.readable();
    return layer && this.replayTrades() ? (id: string) => !!markReplay(layer.record(id)) : null;
  });

  protected replayMark(layer: ChartDisplayLayer, id: string): void {
    if (!this.replayTrades()) return;
    const record = layer.record(id);
    const trade = markReplay(record);
    if (!trade || record?.mark.symbol.toUpperCase() !== this.symbol().toUpperCase()) return;
    layer.close();
    this.replayTrade.emit(trade);
  }

  /** Shift+Enter belongs only to the keyboard group that owns the preview. */
  inspectFocusedMark(target: EventTarget | null): boolean {
    const layer = this.readable();
    if (!layer || !this.tradeInspector() || target !== this.container().nativeElement) return false;
    const record = layer.focusedTrade(this.displayData());
    if (!record) return false;
    layer.close(false);
    this.inspectRecord.emit(record);
    return true;
  }

  /** P1-INSP: which popover rows offer the full trade inspector (null: none, chart-readability off). */
  protected readonly inspectCheck = computed(() => {
    const layer = this.readable();
    return layer && this.tradeInspector() ? (id: string) => isInspectable(layer.record(id)) : null;
  });

  /** P1-INSP: read the record before the popover closes (the Strategy Tester rows live on the open inspection). */
  protected openTradeInspector(layer: ChartDisplayLayer, id: string): void {
    const record = layer.record(id);
    if (!this.tradeInspector() || !record || !isInspectable(record)) return;
    layer.close(false);
    this.inspectRecord.emit(record);
  }

  /** Show [fromMs, toMs] (UTC) because a linked chart moved there; not reported back. */
  syncRange(fromMs: number, toMs: number): void {
    this.holdRangeSync();
    this.syncedRange = { fromMs, toMs, pages: 0 };
    this.setVisibleRange(fromMs, toMs);
  }

  /** A late page still belongs to this series, but the former link no longer owns its view. */
  clearLinkedRange(): void {
    this.syncedRange = null;
  }

  /**
   * The range changes of the next two frames are a linked chart's: not reported back. Unlike
   * {@link holdDisplayRange} they still load older bars and save the view. Each one renews the hold, or a
   * drag's second move would be reported back when the first one's hold ran out.
   */
  private holdRangeSync(): void {
    this.rangeFromSync = true;
    cancelAnimationFrame(this.rangeSyncFrame);
    cancelAnimationFrame(this.rangeSyncHold);
    // The library reports the change on its next frame: the flag holds until the one after.
    this.rangeSyncHold = requestAnimationFrame(() => {
      this.rangeSyncHold = requestAnimationFrame(() => (this.rangeFromSync = false));
    });
  }

  /** The slice of `bars` currently on screen. */
  private visibleBars(bars: readonly Bar[]): Bar[] {
    const range = this.chart?.timeScale().getVisibleLogicalRange();
    if (!range || bars.length === 0) return [...bars];
    // The logical range runs past both ends when the chart has whitespace margins, so it is
    // clamped rather than trusted as an index.
    const from = Math.max(0, Math.floor(range.from));
    const to = Math.min(bars.length, Math.ceil(range.to) + 1);
    const slice = bars.slice(from, to);
    // A handful of bars produces a profile of noise and no usable pivots; showing the whole
    // window is a better answer than showing nonsense.
    return slice.length >= 20 ? slice : [...bars];
  }

  /**
   * Recompute the overlays after the pan settles.
   *
   * <p>`subscribeVisibleLogicalRangeChange` fires on every frame of a drag. The profile is
   * O(bars) and the pivot scan O(bars × lookback), so doing this per frame is what turns a
   * smooth pan into a stutter.</p>
   */
  private analysisTimer: ReturnType<typeof setTimeout> | null = null;
  private scheduleAnalysis(): void {
    if (
      !this.showVolumeProfile() &&
      !this.showSupportResistance() &&
      !this.showStructure() &&
      !this.autoAnalysis()
    )
      return;
    if (this.analysisTimer !== null) clearTimeout(this.analysisTimer);
    this.analysisTimer = setTimeout(() => {
      this.analysisTimer = null;
      this.recomputeAnalysis();
    }, 120);
  }

  private readonly resizeView = new ResizeView();
  private resizeFrame = 0;
  private settlingView = false;

  private timeView(scale: ITimeScaleApi<Time>): TimeView {
    return { spacing: scale.options().barSpacing, position: scale.scrollPosition() };
  }

  /**
   * Sets zoom and scroll in one go. The library applies them one after the other on its next draw;
   * the ranges it reports until then are nobody's view.
   */
  private putView(view: TimeView): void {
    const scale = this.chart?.timeScale();
    if (!scale) return;
    this.settlingView = true;
    this.resizeView.put(view, scale.width(), this.plotted.length);
    scale.applyOptions({ barSpacing: view.spacing });
    scale.scrollToPosition(view.position, false);
    // Asked for after the library's own frame, so it runs once that has drawn.
    cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame = 0;
    this.scheduleFollowWidth();
  }

  /** Puts back the zoom and scroll a narrower chart cut, once there is room for them again. */
  private followWidth(): void {
    const scale = this.chart?.timeScale();
    if (!scale || this.settlingView || this.plotted.length === 0) return;
    if (this.resizeView.changed(this.timeView(scale), scale.width(), this.plotted.length))
      this.scheduleFollowWidth();
  }

  /**
   * One frame at a time, and never put off: the library may draw the next width before a frame asked
   * for later, and that width would then be taken for one drawn together with the view put before.
   */
  private scheduleFollowWidth(): void {
    if (this.resizeFrame) return;
    this.resizeFrame = requestAnimationFrame(() => {
      this.resizeFrame = 0;
      const settled = this.settlingView;
      this.settlingView = false;
      const scale = this.chart?.timeScale();
      if (!scale || this.plotted.length === 0) return;
      const now = this.timeView(scale);
      const back = this.resizeView.changed(now, scale.width(), this.plotted.length);
      if (back) this.putView(this.resizeView.view ?? back);
      // The ranges reported meanwhile were passed over; the script margin follows the new zoom.
      else if (settled) this.scheduleMarginSync();
    });
  }

  private viewTimer: ReturnType<typeof setTimeout> | undefined;
  private scheduleViewChanged(): void {
    clearTimeout(this.viewTimer);
    this.viewTimer = setTimeout(() => this.viewChanged.emit(), 400);
  }

  /**
   * Zoom, scroll and pane heights, as a layout saves them. Zoom is the bar spacing and the scroll
   * is the offset from the realtime edge (TradingView keeps the same): an absolute time window
   * would reopen tomorrow on yesterday's bars.
   */
  viewState(): ChartViewState | null {
    if (!this.chart) return null;
    const scale = this.chart.timeScale();
    const options = scale.options();
    // Sitting at the live edge of a margin the scripts opened saves as the default live edge: the
    // margin is theirs, not a scroll the operator chose (syncScriptMargin).
    // A chart too narrow for the operator's zoom shows less of it; a layout saves the zoom itself.
    const held = this.settlingView ? this.resizeView.view : this.resizeView.held;
    const position = savedRightOffset(
      held?.position ?? scale.scrollPosition(),
      options.rightOffset,
    );
    return {
      barSpacing: held?.spacing ?? options.barSpacing,
      rightOffset: Math.round(position * 100) / 100,
      paneHeights: this.chart.panes().map((p) => p.getHeight()),
    };
  }

  /** Re-apply a saved {@link viewState}; panes not created yet keep their default height. */
  applyViewState(v: ChartViewState | null | undefined): boolean {
    if (!this.chart || !v) return false;
    // Replay exit restores a live view even if the previous linked span is still
    // paging. Its eventual response can extend history but must not move this view.
    if (this.linkFeedback()) this.clearLinkedRange();
    const scale = this.chart.timeScale();
    const zoomed = Number.isFinite(v.barSpacing) && v.barSpacing > 0;
    const scrolled = Number.isFinite(v.rightOffset);
    if (zoomed || scrolled) {
      const now = this.resizeView.view ?? this.timeView(scale);
      this.putView({
        spacing: zoomed ? v.barSpacing : now.spacing,
        position: scrolled
          ? restoredRightOffset(v.rightOffset, scale.options().rightOffset)
          : now.position,
      });
    }
    if (this.displayData()) {
      const heights = v.paneHeights;
      this.pendingSizes =
        Array.isArray(heights) &&
        heights.length > 1 &&
        heights.every((h) => Number.isFinite(h) && h > 0)
          ? { heights, symbol: this.symbol(), resolution: this.resolution() }
          : null;
      this.restorePaneSizes();
      return true;
    }
    const panes = this.chart.panes();
    (v.paneHeights ?? []).forEach((h, i) => {
      if (i > 0 && panes[i] && Number.isFinite(h) && h > 20) panes[i].setHeight(h);
    });
    return true;
  }

  private pendingSizes: { heights: number[]; symbol: string; resolution: string } | null = null;

  /** LWC setHeight redistributes every other pane, undoing earlier calls. Restore
   * all ratios at once, preserving the total stretch for studies added later. */
  private restorePaneSizes(): boolean {
    const pending = this.pendingSizes;
    if (!this.chart || !pending) return false;
    const panes = this.chart.panes();
    if (
      pending.symbol !== this.symbol() ||
      pending.resolution !== this.resolution() ||
      panes.length > pending.heights.length
    ) {
      this.pendingSizes = null;
      return false;
    }
    if (panes.length < pending.heights.length) return true;
    const total = pending.heights.reduce((sum, h) => sum + h, 0);
    const stretch = panes.reduce((sum, pane) => sum + pane.getStretchFactor(), 0);
    this.pendingSizes = null;
    if (!Number.isFinite(total) || !(stretch > 0)) return false;
    panes.forEach((pane, i) => pane.setStretchFactor((stretch * pending.heights[i]) / total));
    return true;
  }

  /** Scroll to the most recent bar. */
  scrollToRealtime(): void {
    this.chart?.timeScale().scrollToRealTime();
  }

  fitContent(): void {
    this.chart?.timeScale().fitContent();
  }

  /**
   * Show the window between two instants (ms), inclusive.
   *
   * <p>The library takes SECONDS on the time scale while everything in this feature is
   * milliseconds, and the conversion is the kind of thing that silently shows 1970 when it
   * is forgotten. Returns false when the chart is not up yet so a caller can say so rather
   * than reporting a move that did not happen.</p>
   */
  setVisibleRange(fromMs: number, toMs: number): boolean {
    const scale = this.chart?.timeScale();
    if (!scale) return false;
    const from = Math.min(fromMs, toMs);
    const to = Math.max(fromMs, toMs);
    // By bar index, on the display clock (CC-15): the bars' times are zone-shifted, so a window of
    // UTC seconds landed hours off on a New York axis — and between bars, or past the last one,
    // the time scale has no time to land on.
    const a = this.logicalAtMs(from);
    const b = this.logicalAtMs(to);
    if (a !== null && b !== null && b > a) {
      scale.setVisibleLogicalRange({ from: a as Logical, to: b as Logical });
      return true;
    }
    try {
      scale.setVisibleRange({
        from: Math.floor((from + this.timezoneShiftMs(from)) / 1000) as unknown as Time,
        to: Math.floor((to + this.timezoneShiftMs(to)) / 1000) as unknown as Time,
      });
      return true;
    } catch {
      // The library throws when the range holds no data at all.
      return false;
    }
  }

  /**
   * Glide the time axis to [fromMs, toMs] (UTC): the visible logical range is interpolated
   * frame by frame with an ease-in-out curve, so the chart pans and zooms in one continuous
   * motion instead of jumping. A new call continues from wherever the current glide is; grabbing
   * the chart cancels it; reduced-motion users get the jump.
   */
  /**
   * Pan, without zooming, so [fromMs, toMs] is centred: the visible span stays the operator's
   * own. Glides like `glideToRange`.
   */
  panToRange(fromMs: number, toMs: number): boolean {
    const range = this.chart?.timeScale().getVisibleLogicalRange();
    const a = this.logicalAtMs(Math.min(fromMs, toMs));
    const b = this.logicalAtMs(Math.max(fromMs, toMs));
    if (!range || a === null || b === null) return false;
    const half = (range.to - range.from) / 2;
    const mid = (a + b) / 2;
    return this.glideToLogical(mid - half, mid + half);
  }

  /** Zoom the time axis about the centre of the view: factor < 1 zooms in, > 1 out. */
  zoomBy(factor: number): void {
    const range = this.chart?.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const mid = (range.from + range.to) / 2;
    const half = Math.max(5, ((range.to - range.from) / 2) * factor);
    this.glideToLogical(mid - half, mid + half, 220);
  }

  glideToRange(fromMs: number, toMs: number, durationMs = 520): boolean {
    const scale = this.chart?.timeScale();
    const start = scale?.getVisibleLogicalRange();
    const a = this.logicalAtMs(Math.min(fromMs, toMs));
    const b = this.logicalAtMs(Math.max(fromMs, toMs));
    if (!scale || !start || a === null || b === null) return this.setVisibleRange(fromMs, toMs);
    return this.glideToLogical(a, b, durationMs);
  }

  private glideToLogical(a: number, b: number, durationMs = 520): boolean {
    const scale = this.chart?.timeScale();
    const start = scale?.getVisibleLogicalRange();
    if (!scale || !start) return false;
    this.cancelGlide();
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      scale.setVisibleLogicalRange({ from: a, to: b });
      return true;
    }
    const s0 = start.from;
    const s1 = start.to;
    const t0 = performance.now();
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / durationMs);
      const e = ease(k);
      scale.setVisibleLogicalRange({ from: s0 + (a - s0) * e, to: s1 + (b - s1) * e });
      this.glideFrame = k < 1 ? requestAnimationFrame(step) : null;
    };
    this.glideFrame = requestAnimationFrame(step);
    // The operator taking hold of the chart ends the glide where it is.
    const el = this.container().nativeElement;
    const stop = () => this.cancelGlide();
    el.addEventListener('pointerdown', stop, { once: true });
    el.addEventListener('wheel', stop, { once: true, passive: true });
    this.glideCleanup = () => {
      el.removeEventListener('pointerdown', stop);
      el.removeEventListener('wheel', stop);
    };
    return true;
  }

  private glideFrame: number | null = null;
  private glideCleanup: (() => void) | null = null;

  private cancelGlide(): void {
    if (this.glideFrame !== null) cancelAnimationFrame(this.glideFrame);
    this.glideFrame = null;
    this.glideCleanup?.();
    this.glideCleanup = null;
  }

  /**
   * Fractional bar index of a UTC instant on the plotted (zone-shifted) bars: between two bars by
   * time; before the first by the average bar width; past the last one — an upcoming economic event —
   * inside the forming bar by its own span, and beyond it by the TRADING time to it in bars of this
   * resolution (the symbol's session, when known), so Monday's release lands on Monday's bar rather
   * than two days' worth of bars past Friday's.
   */
  private logicalAtMs(utcMs: number): number | null {
    const bars = this.plotted;
    if (bars.length < 2) return null;
    const t = utcMs + this.timezoneShiftMs(utcMs);
    const last = bars.length - 1;
    const avg = (bars[last].time - bars[0].time) / last || 3_600_000;
    if (t <= bars[0].time) return (t - bars[0].time) / avg;
    if (t >= bars[last].time) {
      const lastUtc = this.plottedUtc[last]?.time ?? utcMs;
      const step = resolutionMs(this.resolution()) ?? avg;
      const end = this.lastBarEnd();
      if (!Number.isFinite(end) || end <= lastUtc) return last + (utcMs - lastUtc) / step;
      if (utcMs < end) return last + (utcMs - lastUtc) / (end - lastUtc);
      // Weeks and months are counted on the calendar: their bars span the weekends anyway.
      const calendar =
        this.resolution() === '1W' || this.resolution() === '1M' ? null : this.calendar();
      const span = calendar ? tradingMsBetween(calendar, end, utcMs) : utcMs - end;
      return last + 1 + span / step;
    }
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].time <= t) lo = mid;
      else hi = mid;
    }
    return lo + (t - bars[lo].time) / (bars[hi].time - bars[lo].time);
  }

  /** UTC ms → x on the price pane: an economic event's place, between bars or past the last one. */
  private eventX(utcMs: number): number | null {
    const logical = this.logicalAtMs(utcMs);
    const scale = this.chart?.timeScale();
    return logical === null || !scale ? null : xAtLogical(scale, logical);
  }

  /**
   * The event card under the pointer (CC-I2), above its flag; none elsewhere. From the crosshair's
   * point on the price pane.
   */
  private updateEventTip(point: { x: number; y: number } | undefined, paneIndex?: number): void {
    const cut = this.informationCut();
    const group = point ? this.eventGroupAt(point, paneIndex) : null;
    // Hit regions may still describe the previous paint. Only use the current projected event objects.
    const marks = isLive(cut)
      ? group
      : group?.filter((m) => this.events().includes(m) && cutValue(cut, m.time, m).shown);
    if (!marks?.length) {
      if (this.eventTip()) this.eventTip.set(null);
      return;
    }
    const mark = marks[0];
    const timeOf = (m: EventMark) =>
      formatEventTime(m.time, Math.round(this.timezoneShiftMs(m.time) / 60_000));
    const card = groupCard(marks, timeOf(mark), cutInstant(cut) ?? this.serverClock.now(), timeOf);
    const el = this.container().nativeElement;
    const height =
      92 + card.rows.length * 20 + (card.surprise ? 18 : 0) + (card.replayNotes?.length ?? 0) * 54;
    // The lane may sit on a lower pane: its point is in that pane's coordinates.
    const top = this.paneTop(paneIndex ?? 0);
    const x = Math.max(4, Math.min(point!.x + 10, el.clientWidth - 248));
    const y = Math.max(4, top + point!.y - height - 12);
    this.eventTip.set({ x, y, card });
  }

  /** The events of the flag (or next-event chip) under a pane point: the price pane's, or the lane's (PR-6). */
  private eventGroupAt(point: { x: number; y: number }, paneIndex?: number): EventMark[] | null {
    const index = paneIndex ?? 0;
    if (index === 0) return this.eventRenderer.hitGroup(point.x, point.y);
    return this.eventLane?.index === index
      ? this.eventLaneRenderer.hitGroup(point.x, point.y)
      : null;
  }

  /** A pane's top in the container (px). */
  private paneTop(index: number): number {
    if (index === 0) return 0;
    const pane = this.chart?.panes()[index]?.getHTMLElement()?.getBoundingClientRect();
    const host = this.container().nativeElement.getBoundingClientRect();
    return pane ? pane.top - host.top : 0;
  }

  /**
   * The event lane goes on the lowest pane, just above the time axis (PR-6): the price pane's renderer draws it
   * when the price pane is the only one; otherwise the lane renderer moves to the lowest pane. Volume shares the
   * price pane, so while the lane is there the volume's scale gets a bottom margin of the lane's height — the flags
   * no longer sit on the volume bars. Runs when panes come and go, on resize, and when events or volume change.
   */
  private syncEventLane(): void {
    const chart = this.chart;
    if (!chart) return;
    const panes = chart.panes();
    const last = panes.length - 1;
    const onPrice = last <= 0;
    this.eventRenderer.setLane(onPrice);
    const el = onPrice ? null : (panes[last].getHTMLElement() ?? null);
    if (!onPrice && (this.eventLane?.index !== last || this.eventLane.el !== el)) {
      this.detachEventLane();
      panes[last].attachPrimitive(this.eventLaneRenderer);
      this.eventLane = { index: last, el, pane: panes[last] };
      this.eventLaneRenderer.setLines(false);
    } else if (onPrice) {
      this.detachEventLane();
    }
    const height = chart.paneSize(0).height;
    const reserve =
      onPrice &&
      untracked(this.events).length > 0 &&
      effectiveOpacity(untracked(this.layerGroups), 'events') > 0 &&
      height > 0;
    const bottom = reserve ? Math.min(0.15, (EVENT_LANE_HEIGHT + 2) / height) : 0;
    if (
      this.volume &&
      (this.laneMargin.series !== this.volume || this.laneMargin.bottom !== bottom)
    ) {
      this.volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom } });
      this.laneMargin = { series: this.volume, bottom };
    }
  }

  private detachEventLane(): void {
    if (!this.eventLane) return;
    try {
      this.eventLane.pane.detachPrimitive(this.eventLaneRenderer);
    } catch {
      // Its pane went with a study.
    }
    this.eventLane = null;
  }

  /**
   * The provenance card of the derived layer under the pointer (PR-4) — structure, profiles, S/R, auto
   * analysis — on the price pane, unless an event's card is showing.
   */
  private updateProvenanceTip(
    point: { x: number; y: number } | undefined,
    paneIndex?: number,
  ): void {
    const hit =
      point && (paneIndex ?? 0) === 0 && !this.eventTip()
        ? this.analysisRenderer.hit(point.x, point.y)
        : null;
    if (!hit) {
      if (this.provenanceTip()) this.provenanceTip.set(null);
      return;
    }
    const card = provenanceOf(hit.key, hit.facts);
    const el = this.container().nativeElement;
    const at = placeProvenanceTip(point!, card, el.clientWidth, el.clientHeight);
    const now = this.provenanceTip();
    if (now && now.x === at.x && now.y === at.y && now.card.title === card.title) return;
    this.provenanceTip.set({ ...at, card });
  }

  /** Show the most recent `count` bars. */
  showLastBars(count: number): boolean {
    const scale = this.chart?.timeScale();
    // The plotted bars: on a price-based style the time scale's slots are its bricks.
    const total = this.plotted.length;
    if (!scale || total === 0) return false;
    const from = Math.max(0, total - count);
    scale.setVisibleLogicalRange({ from, to: total - 1 });
    return true;
  }

  /** The palette the chart draws with: the theme's, with the chart's appearance settings over it (CC-I11). */
  private palette(dark: boolean) {
    return applyAppearance(this.themePalette(dark), this.appearance());
  }

  /**
   * TradingView's 2026 chart palette.
   *
   * Light: white canvas, #131722 text, near-invisible #F0F3FA grid, #E0E3EB
   * scale borders. Dark: TradingView's current dark canvas is the neutral
   * #0F0F0F (it moved off the old blue-grey #131722 in the 2023 redesign) with
   * #DBDBDB text, #1F1F1F grid and #2E2E2E borders. Candles use TradingView's
   * current default pair #089981 / #F23645 for body, wick and border alike;
   * volume is the same pair at 50% alpha. The crosshair is a dashed #9598A1
   * line whose axis labels sit on a dark #131722 chip in light mode and a
   * #363A45 chip in dark mode, as TradingView draws them.
   */
  private themePalette(dark: boolean) {
    return {
      background: dark ? '#0F0F0F' : '#FFFFFF',
      text: dark ? '#DBDBDB' : '#131722',
      grid: dark ? '#1F1F1F' : '#F0F3FA',
      border: dark ? '#2E2E2E' : '#E0E3EB',
      up: '#089981',
      down: '#F23645',
      volumeUp: 'rgba(8,153,129,0.5)',
      volumeDown: 'rgba(242,54,69,0.5)',
      crosshair: '#9598A1',
      crosshairLabel: dark ? '#363A45' : '#131722',
      line: '#2962FF',
    };
  }

  /**
   * Re-colour the live chart for a theme switch, in place. It used to be torn
   * down and recreated, which threw away the operator's zoom and scroll — and
   * Lightweight Charts 5.2 can request a frame while destroying itself that then
   * lands on its disposed canvases ("Object is disposed", the second time the
   * theme was switched).
   */
  private retheme(dark: boolean): void {
    if (!this.chart) return;
    const p = this.palette(dark);
    const g = gridVisibility(this.appearance());
    this.chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: p.background },
        textColor: p.text,
        panes: { separatorColor: p.border, separatorHoverColor: p.border },
      },
      grid: {
        vertLines: { color: p.grid, visible: g.vert },
        horzLines: { color: p.grid, visible: g.horz },
      },
      rightPriceScale: { borderColor: p.border },
      leftPriceScale: { borderColor: p.border },
      timeScale: { borderColor: p.border },
      crosshair: {
        vertLine: { color: p.crosshair, labelBackgroundColor: p.crosshairLabel },
        horzLine: { color: p.crosshair, labelBackgroundColor: p.crosshairLabel },
      },
    });
    // The series keep their rows: the up/down colours are the same in both themes. The labels drawn
    // over the canvas (last value, countdown) blend with the background, and the data effect,
    // which tracks the theme, rebuilds what is drawn from the bars.
  }

  private rebuildChart(el: HTMLElement, dark: boolean): void {
    this.chart?.remove();
    // Every series handle died with that chart. Left set, syncData below would hand
    // the old price series to the NEW chart's removeSeries, which throws "Value
    // is undefined" for a series it never owned — a theme switch then left the
    // chart empty — and the old volume series would be written to, not re-added.
    this.price = null;
    this.volume = null;
    this.markerApi = null;
    this.paneBreaks = [];
    this.eventLane = null;
    this.laneMargin = { series: null, bottom: 0 };
    this.indicatorSeries = [];
    this.externalSeries.clear();
    this.priceExternal.clear();
    this.seriesStyle = null;
    this.seriesLook = '';
    this.priceSync.attach(null);
    this.volumeSync.attach(null);
    this.plotter.reset();
    this.plotKey = null;
    const p = this.palette(dark);

    // The library's time scale, but weighing and labelling 1D/1W/1M bars by trading date — the
    // bars' times stay their opens (see trading-date.ts).
    const timeScale = new TradingDateTimeScale();
    timeScale.source = {
      dateAt: (seconds) => this.tradingDateAt(seconds),
      resolution: () => this.resolution(),
    };
    // This chart's labels are not formatted yet, whatever an earlier chart's were.
    this.labelsFor = null;
    // Leave room below the last price for stacked account and external
    // chips. LWC otherwise shifts the last price back into the upper stack.
    const bottomMargin = this.displayData() ? 0.15 : 0.08;
    const options: DeepPartial<ChartOptions> = {
      // createChart()'s one default, which createChartEx() leaves to its caller.
      localization: { dateFormat: "dd MMM 'yy" },
      layout: {
        background: { type: ColorType.Solid, color: p.background },
        textColor: p.text,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif",
        fontSize: 12,
        attributionLogo: false,
        panes: { separatorColor: p.border, separatorHoverColor: p.border, enableResize: true },
      },
      grid: {
        vertLines: { color: p.grid, visible: gridVisibility(this.appearance()).vert },
        horzLines: { color: p.grid, visible: gridVisibility(this.appearance()).horz },
      },
      rightPriceScale: { borderColor: p.border, scaleMargins: { top: 0.1, bottom: bottomMargin } },
      leftPriceScale: { borderColor: p.border, scaleMargins: { top: 0.1, bottom: bottomMargin } },
      timeScale: {
        borderColor: p.border,
        timeVisible: true,
        secondsVisible: false,
        // TradingView's defaults: ~5 bars of empty space right of the last bar,
        // 6px per bar. Scripts drawing into the future widen the margin (syncScriptMargin).
        rightOffset: DEFAULT_RIGHT_OFFSET,
        barSpacing: 6,
        tickMarkFormatter: this.tickMarkFormatter,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: p.crosshair,
          width: 1,
          labelBackgroundColor: p.crosshairLabel,
          style: LineStyle.Dashed,
        },
        horzLine: {
          color: p.crosshair,
          width: 1,
          labelBackgroundColor: p.crosshairLabel,
          style: LineStyle.Dashed,
        },
      },
      autoSize: false,
      handleScroll: true,
      handleScale: true,
    };
    // createChart() is createChartEx() with the library's own time scale; the chart is the same.
    this.chart = createChartEx<Time, TradingDateTimeScale>(
      el,
      timeScale,
      options,
    ) as unknown as IChartApi;
    // The price pane stays when its last series goes: with volume off and only pane studies on, the
    // style switch's old price series used to be the pane's last, the library deleted the pane, and
    // the candles came back in the first study's pane (CC-03). syncData also adds the new series
    // before it removes the old one.
    this.chart.panes()[0]?.setPreserveEmptyPane(true);

    this.sizeToContainer(el);
    this.resizeObserver?.disconnect();
    this.resizeObserver = new ResizeObserver((entries) => {
      if (entries.some((entry) => entry.target === el)) {
        if (this.passiveRangeFrame !== null) this.holdDisplayRange();
        // A resize changes the number of visible bars. The follower may have stopped
        // short of the requested dates, so its new span must not drive the leader.
        if (this.linkFeedback() && this.syncedRange) this.holdRangeSync();
        this.sizeToContainer(el);
      }
      this.layoutScriptTables();
      this.syncEventLane();
      if (this.displayData() && this.chart && !this.restorePaneSizes()) {
        const panes = this.chart.panes();
        if (panes.length > 1) this.paneSizesChanged.emit(panes.map((pane) => pane.getHeight()));
      }
    });
    this.resizeObserver.observe(el);
    // LWC applies a resize on its next draw. The exposure strip can wrap as
    // marks arrive, so the container callback still sees the previous pane
    // height. Recompute the volume margin once the price row itself resizes.
    const priceRow = this.displayData() && this.chart.panes()[0]?.getHTMLElement();
    if (priceRow) this.resizeObserver.observe(priceRow);

    this.chart.subscribeCrosshairMove((param) => {
      if (this.linkedUtc !== null && !param.sourceEvent) return;
      this.linkedUtc = null;
      // Remembered so a tick re-reads the bar under the pointer rather than the newest (CC-04).
      this.crosshairTime =
        param.point && param.time !== undefined && param.time !== null
          ? (param.time as number)
          : null;
      this.emitLegend();
      this.updateEventTip(param.point, param.paneIndex);
      this.updateProvenanceTip(param.point, param.paneIndex);
      // Only the operator's own moves go to linked charts (a set position has no source event).
      if (param.sourceEvent && this.crosshairTime !== null)
        this.crosshairSync.emit(this.utcAtPlottedSeconds(this.crosshairTime));
      else if (param.sourceEvent && this.linkFeedback()) this.crosshairSync.emit(null);
    });
    el.addEventListener('mouseleave', () => this.crosshairSync.emit(null));
    // An event's flag (or the next-event chip) opens its reading; an armed drawing tool owns clicks.
    this.chart.subscribeClick((param) => {
      if (!param.point || this.tool() !== null) return;
      const mark = this.eventGroupAt(param.point, param.paneIndex)?.[0];
      // Only an economic release has a reading to open (UA01: market events, expiries and funding show their card).
      if (mark?.event && isLive(this.informationCut())) this.eventOpen.emit(mark.event);
    });
    this.bindHold(el);

    this.controller.attach(this.chart, el);
    // Drawings on the built-in studies' panes (DR-07 / DR-I10): which study a pane is, and its scale.
    this.controller.paneHost = {
      keyAt: (paneIndex) => this.studyAtPane(paneIndex),
      seriesFor: (uid) =>
        (this.indicatorSeries.find((s) => s.uid === uid)?.series[0]?.api as
          ISeriesApi<SeriesType> | undefined) ?? null,
    };
    this.controller.positionDefaults = () => this.positionFacts();
    this.controller.onToolComplete = () => this.toolComplete.emit();
    this.controller.onEditRequest = (id) => this.drawingSettings.emit(id);
    this.controller.onInlineEdit = (e) => {
      this.inlineEdit.set(e);
      // Focus once rendered; the textarea is created by the signal change.
      setTimeout(() =>
        (
          this.container().nativeElement.parentElement?.querySelector(
            '.inline-edit',
          ) as HTMLTextAreaElement | null
        )?.select(),
      );
    };
    this.controller.onDrawingContextMenu = (e) => this.drawingContextMenu.emit(e);
    this.controller.magnetMode = this.magnet();
    this.controller.stayInDrawingMode = this.stayInDrawingMode();
    this.controller.bars = this.bars();

    // Infinite history: when the left edge reaches the oldest bar we hold, ask
    // the page for more. The pending flag matters — the range fires on every
    // frame of a drag, and without it one flick queues dozens of fetches.
    this.chart.timeScale().subscribeSizeChange((width) => {
      this.resizeView.resized(width, this.plotted.length);
      if (width > 0) this.scheduleFollowWidth();
    });
    this.chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (!range || this.plotted.length === 0) return;
      this.followWidth();
      if (!this.rangeFromSync) this.syncedRange = null;
      if (
        this.passiveRangeFrame === null &&
        range.from < 10 &&
        (this.syncedRange?.pages ?? 0) < MAX_SYNCED_PAGES &&
        !this.loadMorePending() &&
        !this.historyComplete()
      ) {
        this.loadMorePending.set(true);
        this.loadMore.emit();
      }
      // The analytical overlays describe the VISIBLE window, so panning and zooming change
      // what they say. Debounced: this fires on every frame of a drag, and recomputing a
      // profile per frame would make the pan stutter.
      this.scheduleAnalysis();
      this.scheduleVisibleProfiles();
      if (this.passiveRangeFrame === null) this.scheduleViewChanged();
      this.scheduleMarginSync();
      // The last-value label moves to the last bar on screen, and takes that bar's colour.
      this.syncLastValueLabel();
      if (this.passiveRangeFrame === null) this.scheduleRangeSync();
    });
    // Pane separators are dragged with the pointer; heights have no change event of their own.
    if (this.displayData())
      el.addEventListener('pointerdown', () => (this.pendingSizes = null), true);
    el.addEventListener('pointerup', () => this.scheduleViewChanged());
    // The price scale's autoscale has no change event either: dragging or wheeling the scale turns
    // it off, a double-click on it back on. Read it after each, once the chart has handled it.
    for (const type of ['pointerup', 'wheel', 'dblclick'] as const)
      el.addEventListener(type, () => requestAnimationFrame(() => this.checkAutoScale()), {
        passive: true,
      });

    this.syncVolumeSeries(this.showVolume());
    this.syncData();
    this.applyStudies(this.indicators());
    this.applyExternalPanes(this.externalPanes());
  }

  /**
   * Shift bar times into the display timezone.
   *
   * Lightweight Charts has no timezone setting — it draws the instants it is
   * given — so the axis is moved by offsetting the times. The offset is
   * computed per bar at that bar's own instant, because a fixed offset would
   * be an hour wrong either side of a DST change, which is exactly where an
   * operator cross-checking a session open would notice.
   */
  private timezoneShiftMs(atMs: number): number {
    const zone = this.timezone();
    return zone === 'UTC' ? 0 : timezoneOffsetMinutes(zone, atMs) * 60_000;
  }

  private shiftForTimezone(bars: Bar[], zone: string): Bar[] {
    if (zone === 'UTC' || bars.length === 0) return bars;
    return bars.map((b) => ({
      ...b,
      time: b.time + timezoneOffsetMinutes(zone, b.time) * 60_000,
    }));
  }

  paintedRecords(data: ChartDisplayData): InspectorRecord[] | null {
    return this.readable()?.exportRecords(data) ?? null;
  }

  /** C40. Capture a consistent plotted frame. A pending input update may
   * still leave the previous series in the renderer. Do not export it. */
  reviewFrame(target: ExportTarget, allowScripts: boolean): PriceFrame | null {
    if (
      !this.chart ||
      !this.readable() ||
      this.plotter.raw !== this.bars() ||
      this.plottedUtc.length !== this.plotted.length
    )
      return null;
    const range = this.chart.timeScale().getVisibleLogicalRange();
    const cut = this.informationCut();
    if (target !== 'csv') return plottedFrame(target, cut, this.plottedUtc, range, () => []);

    // Take the series actually drawn. The legacy data-window provider also
    // includes individual plots switched off in Style or Visibility.
    const studies = this.indicators().flatMap((item) => {
      if (!item.visible || !isShownOn({ visibleOn: item.visibleOn }, this.resolution())) return [];
      const def = indicatorById(item.defId);
      const held = this.indicatorSeries.find((s) => s.uid === item.uid);
      if (
        !def ||
        !held ||
        held.paramsKey !== JSON.stringify(item.params) ||
        held.styleKey !== this.styleKeyOf(item, def)
      )
        return [];
      return [{ id: 'study:' + item.uid, title: def.name, plots: held.series }];
    });
    const scripts = allowScripts
      ? this.scriptResults().flatMap((layer) => {
          const r = this.scriptLayers.get(layer.key);
          if (
            layer.suspended ||
            !r?.drawn() ||
            !r.aligned() ||
            !r.renderModel ||
            r.current !== layer.result ||
            (layer.display && JSON.stringify(layer.display) !== JSON.stringify(r.settings))
          )
            return [];
          return [{ id: 'script:' + layer.key, renderer: r, model: visibleOutputs(r.renderModel) }];
        })
      : [];
    return plottedFrame(target, cut, this.plottedUtc, range, (index) => [
      ...studies.map((s) => ({
        id: s.id,
        title: s.title,
        rows: s.plots.map((p) => ({ label: p.title, value: '', raw: p.values[index] ?? null })),
      })),
      ...scripts.flatMap((s) => {
        const logical = s.renderer.runLogical(index);
        return logical === null || logical < 0 || logical >= s.model.timeline.length
          ? []
          : [
              {
                id: s.id,
                title: 'Pine',
                rows: outputRowsAt(s.model, logical).map(({ raw }) => ({
                  label: '',
                  value: '',
                  raw,
                })),
              },
            ];
      }),
    ]);
  }

  /**
   * The chart as an image (CC-22): the library's own screenshot of every pane, scale and primitive
   * (`takeScreenshot`) under a title band, with the legend and the scripts' tables — HTML over the
   * canvas, so laid out and drawn here from their layout — painted in. Null when the chart is not
   * drawn or the browser will not render it; the caller says so rather than reporting a save that
   * did not happen.
   */
  snapshotCanvas(title: string): HTMLCanvasElement | null {
    const chart = this.chart;
    const el = this.container().nativeElement;
    if (!chart || el.clientWidth === 0) return null;
    let shot: HTMLCanvasElement;
    try {
      shot = chart.takeScreenshot(true, false);
    } catch {
      return null;
    }
    if (!shot.width || !shot.height) return null;
    const ratio = shot.width / el.clientWidth;
    const BAND = 28;
    const out = document.createElement('canvas');
    out.width = shot.width;
    out.height = shot.height + Math.round(BAND * ratio);
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    const p = this.palette(this.theme.theme() === 'dark');
    ctx.fillStyle = p.background;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(shot, 0, Math.round(BAND * ratio));
    ctx.scale(ratio, ratio);

    const font = "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";
    ctx.fillStyle = p.text;
    ctx.font = `600 13px ${font}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 10, BAND / 2);
    const stamp = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    ctx.font = `12px ${font}`;
    ctx.textAlign = 'right';
    ctx.fillText(stamp, el.clientWidth - 10, BAND / 2);
    ctx.textAlign = 'left';

    // The scripts' tables, where they sit over their panes.
    const measure = (text: string, cellFont: string) => {
      ctx.font = cellFont;
      return ctx.measureText(text).width;
    };
    // Laid out as the chart shows them: tables at one anchor stack one under the other, the top-left
    // ones below the legend.
    for (const pane of this.scriptTables())
      for (const placed of stackTables(
        pane.tables
          .filter((t) => t.cells.length > 0)
          .map((t) => placeTable(t, pane.width, pane.height, measure)),
        pane.tables.filter((t) => t.cells.length > 0).map((t) => String(t.position)),
        pane.width,
        pane.height,
        pane.topLeftOffset,
      ))
        paintTable(ctx, placed, pane.left, BAND + pane.top);

    paintLegend(ctx, this.legendRuns(p.text), 12, BAND + 8, `12px ${font}`, 18);
    return out;
  }

  /** The legend as text runs: prices in the bar's colour, then each study's values in theirs. */
  private legendRuns(ink: string): LegendRun[][] {
    const s = this.lastSnapshot;
    if (!s || s.close === null || s.open === null) return [];
    const dp = this.precision();
    const tone = s.close >= s.open ? '#089981' : '#F23645';
    const price = (v: number | null) => (v === null ? '—' : v.toFixed(dp));
    const change = changeText(s.change ?? null, s.changePct, this.unitSize(), dp, this.facts());
    const lines: LegendRun[][] = [
      [
        { text: `O ${price(s.open)}`, color: tone },
        { text: `H ${price(s.high)}`, color: tone },
        { text: `L ${price(s.low)}`, color: tone },
        { text: `C ${price(s.close)}`, color: tone },
        ...(change ? [{ text: change, color: tone }] : []),
        { text: `Vol ${formatVolume(s.volume)}`, color: ink },
      ],
    ];
    for (const ind of s.indicators)
      lines.push([
        { text: ind.label, color: ink },
        ...ind.values.map((v) => ({
          text: v.value === null ? '—' : v.value.toFixed(ind.digits ?? Math.min(dp, 4)),
          color: v.color,
        })),
      ]);
    return lines;
  }

  /**
   * The chart's data as rows for a CSV export (CC-I7): each plotted bar's UTC time and prices, then
   * every value the data window lists for it — the studies' plots, and the scripts' once pine-chart
   * registers them — one column per value, named "Section · value".
   */
  exportRows(): (string | number | null)[][] {
    const columns: string[] = [];
    const index = new Map<string, number>();
    const body: (string | number | null)[][] = [];
    const precision = this.precision();
    this.plotted.forEach((bar, i) => {
      const utcTime = this.plottedUtc[i]?.time ?? bar.time;
      const values = new Map<number, string | number | null>();
      for (const section of this.valueProviders.collect({ index: i, bar, utcTime, precision })) {
        if (section.id === 'bar') continue;
        for (const row of section.rows) {
          const name = `${section.title} · ${row.label}`;
          let col = index.get(name);
          if (col === undefined) {
            col = columns.length;
            columns.push(name);
            index.set(name, col);
          }
          values.set(col, row.raw !== undefined ? row.raw : row.value);
        }
      }
      body.push([
        new Date(utcTime).toISOString(),
        bar.open,
        bar.high,
        bar.low,
        bar.close,
        bar.volume,
        ...columns.map((_, c) => values.get(c) ?? null),
      ]);
    });
    const header = ['time (UTC)', 'open', 'high', 'low', 'close', 'volume', ...columns];
    // Rows written before a column first appeared are shorter: pad them to the header.
    return [header, ...body.map((r) => [...r, ...new Array(header.length - r.length).fill(null)])];
  }

  /** Price at a y offset inside the chart, for click-to-act features. */
  priceAtY(y: number): number | null {
    return this.price?.coordinateToPrice(y) ?? null;
  }

  /**
   * The derived level — a profile's POC / VAH / VAL, a naked POC, a range edge — drawn under (x, y) of the
   * chart area, with its exact price (PR-7: "Add alert at <level>"); null when the point is on none.
   */
  derivedLevelAt(x: number, y: number): AlertableLevel | null {
    let left = 0;
    try {
      if (this.scaleSide() === 'left') left = this.chart?.priceScale('left').width() ?? 0;
    } catch {
      left = 0;
    }
    return this.analysisRenderer.levelAt(x - left, y);
  }

  /**
   * Primitives other features hang on the price series (the chart alert lines). Kept here so they are re-attached
   * every time the series is rebuilt (style change, new bars) — primitives live on the series, not the chart.
   */
  private readonly extraPricePrimitives = new Set<ISeriesPrimitive<Time>>();

  /** Attach `primitive` to the price series, now and after every rebuild. Returns the detach function. */
  attachPricePrimitive(primitive: ISeriesPrimitive<Time>): () => void {
    this.extraPricePrimitives.add(primitive);
    this.price?.attachPrimitive(primitive);
    return () => {
      this.extraPricePrimitives.delete(primitive);
      try {
        this.price?.detachPrimitive(primitive);
      } catch {
        /* the series it was on has been replaced */
      }
    };
  }

  /**
   * The order-flow layers (orderflow/): price-pane primitives hung through {@link attachPricePrimitive}, the CVD and
   * spread panes, and the visible window the page fetches for (`view`).
   */
  readonly orderFlowLayers = new OrderFlowLayers({
    chart: () => this.chart,
    price: () => this.price,
    attachPricePrimitive: (p) => this.attachPricePrimitive(p),
    logicalAt: (ms) => this.logicalAtMs(ms),
    plotted: () => this.plotted,
    plottedUtc: () => this.plottedUtc,
    dark: () => this.theme.theme() === 'dark',
    precision: () => this.precision(),
    // The CVD / spread panes come and go with their toggles: the session breaks and the event lane follow them.
    panesChanged: () => this.syncPaneBreaks(),
  });

  /**
   * Fit the price axis to the visible data, leaving the time window — and the scale's mode: log,
   * percent, indexed — alone (TradingView's "auto"; CC-19: it used to switch the mode to normal).
   */
  autoScalePrice(): void {
    this.chart?.priceScale(this.scaleSide()).applyOptions({ autoScale: true });
    this.checkAutoScale();
  }

  /** Reset both scales to fit the data, as double-clicking the axis does. */
  resetScales(): void {
    this.chart?.timeScale().fitContent();
    this.autoScalePrice();
  }

  private sizeToContainer(el: HTMLElement): void {
    if (!this.chart) return;
    const { clientWidth, clientHeight } = el;
    if (clientWidth > 0 && clientHeight > 0) {
      this.chart.resize(clientWidth, clientHeight);
    }
  }

  /** Called by the page once new history has been prepended. */
  historyLoaded(): void {
    this.loadMorePending.set(false);
  }

  /** The key the plotted bars were last built under (series, style, zone, theme, box). */
  private plotKey: string | null = null;

  /**
   * Keep every series drawn from the bars in step with them, by the least the chart has to redraw
   * (CC-I1).
   *
   * <ul>
   *   <li>A tick or a minute resync changes the newest bar or two: the plotted bars are redone from
   *       the first bar that changed (`PlottedBars`), and each series is written from there — one
   *       `update()` of the forming bar on the price, volume and study series, nothing re-sent.</li>
   *   <li>A new series (`dataKey`), style, time zone, theme or box size, or history loaded on the
   *       left: every bar is redone and re-sent, and what hangs off the bars (studies, markers,
   *       scripts) is redrawn. Only a style change replaces the price series — its type is
   *       structural in Lightweight Charts — and the new one is added before the old goes, so the
   *       price pane never empties (CC-03).</li>
   * </ul>
   *
   * <p>Scripts are re-rendered on a rebuild and when their results change, never on a tick (the
   * contract with pine-chart): their `barcolor()` is in the price rows, so the forming bar keeps its
   * colour through `update()`.</p>
   */
  private syncData(): void {
    const chart = this.chart;
    if (!chart) return;
    const raw = this.bars();
    const style = this.style();
    const zone = this.timezone();
    const dark = this.theme.theme() === 'dark';
    const series = this.dataKey() || `${this.symbol()}|${this.resolution()}`;
    const unit = PRICE_BASED.has(style) ? this.boxUnitFor(raw, series, style) : null;
    // What else a price-based style is built with: Renko's wicks, Line break's lines.
    const shape =
      style === 'renko'
        ? `wicks:${this.renkoWicks()}`
        : style === 'line-break'
          ? `lines:${this.lineBreakLines()}`
          : style === 'pnf'
            ? `reversal:${this.pnfReversal()}`
            : '';
    const look = appearanceKey(this.appearance());
    const key = `${series}|${style}|${zone}|${dark ? 'dark' : 'light'}|${unit ?? ''}|${shape}|${look}`;
    // Another of the effect's inputs re-ran it with nothing changed.
    if (raw === this.plotter.raw && key === this.plotKey) return;

    if (this.highlight && key !== this.plotKey) this.clearHighlight();
    if (key !== this.plotKey) this.syncedRange = null;
    // Older bars for a span a linked chart asked for: that span was placed by counting bars, and moves once they are
    // here. Put it back, and do not send the move to the chart the operator set. Each time it is still further back it
    // asks for another page, so a span far away (a year, on M1) is given up after a few: the view then stays as it is.
    const synced = isPrepend(this.plotter.raw, raw) ? this.syncedRange : null;
    const restore = !!synced && (++synced.pages < MAX_SYNCED_PAGES || raw[0].time <= synced.fromMs);
    // A bar that opens moves the view too: that is not the operator either.
    if (this.syncedRange && raw.length !== this.plotter.raw.length) this.holdRangeSync();
    const update = this.plotter.update(
      raw,
      key,
      this.plotTransform(style, unit ?? 0),
      zone === 'UTC' ? null : (t) => this.timezoneShiftMs(t),
    );
    this.plotKey = key;
    this.plotted = this.plotter.plotted;
    this.plottedUtc = this.plotter.utc;
    this.linkSeries.set(this.plottedUtc);
    this.dataVersion++;
    // US01: the studies' bars follow from the first changed bar; their states resume from there.
    this.studyMirror.update(this.plotted, this.plottedUtc, update.rebuild ? 0 : update.from);
    if (update.rebuild) this.studyTail.reset();
    else this.studyTail.barsChanged(update.from);
    // Before the series are written: the time scale weighs and labels their times by these.
    this.labelTradingDates(raw, update);

    const replaced = this.ensurePriceSeries(style);
    const full = update.rebuild || replaced;
    if (full) {
      // The scripts' colours on these bars, from the runs on the chart now (pine-chart's handles
      // read no chart state); the re-render below brings any change with it.
      this.barColors = this.scriptBarColors(style, this.plotted);
      if (style === 'baseline') this.applyBaseline();
    }
    this.priceStyle = style;
    this.writePriceRows(full ? 0 : update.from);
    this.writeVolumeRows(full ? 0 : update.from);

    if (full) {
      const active = this.indicators();
      this.applyIndicators(active, 0);
      this.applyPatterns(active);
      this.applyProfiles(active);
      this.recomputeAnalysis();
      this.applyMarkers(this.markers());
      this.writeExternalPanes(0);
      this.applyScripts();
      this.adoptRepaintedRows();
    } else {
      this.applyIndicators(this.indicators(), update.from);
      this.writeExternalPanes(update.from);
      // A bar opened (or replay moved): markers outside the range may be in it now.
      if (this.markersFor !== this.markerRangeKey()) this.applyMarkers(this.markers());
      this.scheduleTailStudies();
    }
    if (full || this.breaksFor !== this.plottedUtc.length) {
      this.breaksFor = this.plottedUtc.length;
      this.syncSessionBreaks();
    }
    this.tickCountdown();
    this.syncLastValueLabel();
    if (this.linkedUtc !== null) this.positionLinkedCursor(this.linkedUtc);
    this.emitLegend();
    this.orderFlowLayers.barsChanged();
    if (synced && restore) this.setVisibleRange(synced.fromMs, synced.toMs);
  }

  /** The bar count the session breaks were last found for: a tick changes no day. */
  private breaksFor = -1;

  /** How the bars of `style` are plotted; `unit` is a price-based style's box. */
  private plotTransform(style: ChartStyle, unit: number): PlotTransform {
    if (style === 'heikin-ashi') return { kind: 'heikin-ashi' };
    if (!PRICE_BASED.has(style)) return { kind: 'none' };
    return { kind: 'full', build: (raw) => this.priceBasedBars(raw as Bar[], style, unit) };
  }

  /**
   * The price-based styles' box in price (CC-I10). By ATR: `boxSizeAtr` × ATR(14) of the bars that
   * had CLOSED when the series loaded (`boxBase`), kept until the series, the style or the multiplier
   * changes (CC-16) — re-measured per tick it moved with the forming bar and redrew every brick. By
   * pips ("Traditional"): `boxPips` pips, the same on every timeframe.
   */
  private boxUnitFor(raw: readonly Bar[], series: string, style: ChartStyle): number {
    const method = this.boxMethod();
    const opts = {
      method,
      bars: raw,
      atrMultiple: this.boxSizeAtr(),
      pips: this.boxPips(),
      pipSize: this.unitSize() ?? 10 ** -this.precision(),
    };
    if (method === 'pips') return boxUnit(opts);
    const key = `${series}|${style}|${this.boxSizeAtr()}`;
    if (this.box?.key === key) return this.box.unit;
    const unit = boxUnit(opts);
    // Not remembered before the bars arrive: the first real ones measure it.
    if (raw.length > 0) this.box = { key, unit };
    return unit;
  }

  /**
   * Rebuild the bar array for styles that are not time-based, with a box of `unit` (price).
   *
   * By ATR, brick and box sizes follow the timeframe: a 10-pip brick is reasonable on EURUSD H1 and
   * absurd on the same pair's D1. Line break takes no box: a reversal breaks `lineBreakLines` lines.
   */
  private priceBasedBars(bars: Bar[], style: ChartStyle, unit: number): Bar[] {
    if (bars.length === 0) return [];
    if (style === 'line-break')
      return toLineBreak(bars, Math.max(1, Math.round(this.lineBreakLines())));
    if (!(unit > 0)) return [];
    switch (style) {
      case 'renko':
        return toRenko(bars, unit, { wicks: this.renkoWicks() });
      case 'pnf':
        return toPointAndFigure(bars, unit, this.pnfReversal());
      case 'kagi':
        // The reversal amount is the box: ATR(14) at the default multiplier, TradingView's default.
        return toKagi(bars, unit);
      case 'range':
        return toRangeBars(bars, unit);
      default:
        return bars;
    }
  }

  /** The trading dates the time scale labels 1D/1W/1M bars by: all of them on a rebuild, else the changed tail. */
  private labelTradingDates(raw: readonly Bar[], update: PlotUpdate): void {
    const chart = this.chart;
    if (!chart) return;
    const resolution = this.resolution();
    const shift = (t: number) => this.timezoneShiftMs(t);
    if (update.rebuild) {
      this.tradingDates = tradingDatesByPlottedTime(raw, resolution, shift);
    } else {
      for (const [seconds, date] of tradingDatesByPlottedTime(
        raw.slice(update.fromRaw),
        resolution,
        shift,
      ))
        this.tradingDates.set(seconds, date);
    }
    if (this.labelsFor !== resolution) {
      this.labelsFor = resolution;
      // The library caches tick labels by time: re-setting the formatter clears them, so a switch
      // to or from 1D/1W/1M relabels every tick.
      chart.applyOptions({ timeScale: { tickMarkFormatter: this.tickMarkFormatter } });
    }
  }

  /**
   * Make the price series the one `style` needs. A style change REPLACES it (series type is part of
   * the chart's structure, not an option); everything hung on it — drawings, overlays, alert lines,
   * profiles, markers — moves to the new one. Returns whether it was replaced.
   */
  private ensurePriceSeries(style: ChartStyle): boolean {
    const chart = this.chart;
    const look = appearanceKey(this.appearance());
    if (!chart || (this.price && this.seriesStyle === style && this.seriesLook === look))
      return false;
    const old = this.price;
    const next = this.createPriceSeries(chart, style);
    next.applyOptions({ priceScaleId: this.scaleSide() });
    this.price = next;
    this.seriesStyle = style;
    this.seriesLook = look;
    this.priceSync.attach(next as unknown as SyncTarget<PriceRow>);
    // Added before the old one goes, so pane 0 is never empty in between (CC-03); just above the
    // volume overlay, so studies draw over the candles as TradingView draws them.
    if (old) {
      try {
        chart.removeSeries(old);
      } catch {
        // Went with a rebuilt chart.
      }
    }
    next.setSeriesOrder(this.volume ? 1 : 0);
    this.attachToPriceSeries();
    return true;
  }

  /** A new price series for `style`, empty — {@link writePriceRows} fills it. */
  private createPriceSeries(chart: IChartApi, style: ChartStyle): PriceSeries {
    const p = this.palette(this.theme.theme() === 'dark');
    const precision = this.precision();
    const priceFormat = { type: 'price' as const, precision, minMove: this.minMove() };
    // TradingView's last-price line: dotted, in the series colour (the
    // library colours it per the last bar's direction for OHLC series), with
    // the value chip on the axis.
    const lastPrice = {
      lastValueVisible: true,
      priceLineVisible: true,
      priceLineStyle: LineStyle.Dotted,
      priceLineWidth: 1 as const,
    };
    switch (style) {
      case 'pnf':
      case 'kagi':
        // X / O columns on the box grid, and Kagi's thick / thin line (custom-series.ts, CC-I10).
        return chart.addCustomSeries(style === 'pnf' ? new PnfSeries() : new KagiSeries(), {
          upColor: p.up,
          downColor: p.down,
          priceFormat,
          ...lastPrice,
        });
      case 'line':
        return chart.addSeries(LineSeries, {
          color: p.line,
          lineWidth: 2,
          priceFormat,
          ...lastPrice,
        });
      case 'stepline':
        return chart.addSeries(LineSeries, {
          color: p.line,
          lineWidth: 2,
          lineType: 1, // with-steps
          priceFormat,
          ...lastPrice,
        });
      case 'line-markers':
        return chart.addSeries(LineSeries, {
          color: p.line,
          lineWidth: 2,
          pointMarkersVisible: true,
          priceFormat,
          ...lastPrice,
        });
      case 'area':
        return chart.addSeries(AreaSeries, {
          lineColor: p.line,
          topColor: 'rgba(41,98,255,0.28)',
          bottomColor: 'rgba(41,98,255,0)',
          priceFormat,
          ...lastPrice,
        });
      case 'hlc-area':
        // TradingView's HLC area: the high and low lines, the close, and the bands between them
        // (custom-series.ts). It was the Area series under another name until 2026-10 (CC-23).
        return chart.addCustomSeries(new HlcAreaSeries(), {
          upColor: p.up,
          downColor: p.down,
          priceFormat,
          ...lastPrice,
        });
      case 'baseline':
        return chart.addSeries(BaselineSeries, {
          baseValue: { type: 'price', price: this.baselinePrice() },
          topLineColor: p.up,
          topFillColor1: 'rgba(8,153,129,0.28)',
          topFillColor2: 'rgba(8,153,129,0.05)',
          bottomLineColor: p.down,
          bottomFillColor1: 'rgba(242,54,69,0.05)',
          bottomFillColor2: 'rgba(242,54,69,0.28)',
          lineWidth: 2,
          priceFormat,
          ...lastPrice,
        });
      case 'bars':
      case 'hlc-bars':
        // Dropping the open tick is what makes a bar series HLC bars. True
        // HiLo (no ticks at all) is the custom series below.
        return chart.addSeries(BarSeries, {
          upColor: p.up,
          downColor: p.down,
          openVisible: style !== 'hlc-bars',
          thinBars: style !== 'hlc-bars',
          priceFormat,
          ...lastPrice,
        });
      case 'hilo':
      case 'vol-candle':
        // The two styles with no built-in series: HiLo draws the range with
        // neither tick, and VolCandle varies body width by volume. Both are
        // custom series — see custom-series.ts.
        return chart.addCustomSeries(style === 'hilo' ? new HiLoSeries() : new VolCandleSeries(), {
          upColor: p.up,
          downColor: p.down,
          priceFormat,
          ...lastPrice,
        });
      case 'column':
        return chart.addSeries(HistogramSeries, { color: p.up, priceFormat, ...lastPrice });
      default: {
        const hollow = style === 'hollow';
        return chart.addSeries(CandlestickSeries, {
          upColor: hollow ? 'rgba(0,0,0,0)' : p.up,
          downColor: hollow ? 'rgba(0,0,0,0)' : p.down,
          borderUpColor: p.up,
          borderDownColor: p.down,
          wickUpColor: p.up,
          wickDownColor: p.down,
          priceFormat,
          ...lastPrice,
        });
      }
    }
  }

  /**
   * TradingView's baseline defaults to the price at 50% of the visible price range. Lightweight
   * Charts' base value is a fixed price, so the midpoint of the loaded bars' high/low range stands
   * in for it.
   */
  private baselinePrice(): number {
    let lo = Infinity;
    let hi = -Infinity;
    for (const b of this.plotted) {
      lo = Math.min(lo, b.low);
      hi = Math.max(hi, b.high);
    }
    return this.plotted.length ? (lo + hi) / 2 : 0;
  }

  /** Re-centre the baseline on new bars (another series, history loaded). */
  private applyBaseline(): void {
    if (this.seriesStyle !== 'baseline') return;
    (this.price as unknown as ISeriesApi<'Baseline'> | null)?.applyOptions({
      baseValue: { type: 'price', price: this.baselinePrice() },
    });
  }

  /**
   * Everything that lives on the price series rather than the chart, onto the price series: drawings,
   * trade overlays, analysis, economic events, patterns, the bar countdown, other features' primitives
   * (alert lines), the profile studies and the markers. After every replacement of the series.
   */
  private attachToPriceSeries(): void {
    if (!this.price) return;
    this.controller.bindSeries(this.price);
    const copies = this.linkedDrawings();
    if (copies !== null) this.controller.sync(copies, null, undefined, true);
    else
      this.controller.sync(
        this.drawings.forSymbol(this.symbol()),
        this.drawings.selectedId(),
        this.drawings.selectedIds(),
      );
    const layer = this.readable();
    if (layer) this.price.attachPrimitive(this.tradeLinkRenderer);
    this.price.attachPrimitive(this.overlayRenderer);
    if (layer) {
      this.price.attachPrimitive(layer.marks);
      this.price.attachPrimitive(layer.edges);
      layer.invalidate();
    }
    if (!layer) this.price.attachPrimitive(this.tradeLinkRenderer);
    this.price.attachPrimitive(this.analysisRenderer);
    this.price.attachPrimitive(this.eventRenderer);
    this.price.attachPrimitive(this.patternRenderer);
    this.price.attachPrimitive(this.countdown);
    this.price.attachPrimitive(this.feedAgeLabelView);
    this.price.attachPrimitive(this.sessionBreaksRenderer);
    for (const primitive of this.extraPricePrimitives) this.price.attachPrimitive(primitive);
    for (const r of this.profileRenderers.values()) this.price.attachPrimitive(r);
    this.lastValueColor = ''; // a new series starts on the library's own colouring
    this.markerApi = this.displayData() ? null : createSeriesMarkers(this.price, []);
    this.markersFor = '';
  }

  /** The palette's bar colours (the same in both themes). */
  private rowPalette(): RowPalette {
    return this.palette(this.theme.theme() === 'dark');
  }

  /**
   * Write the price rows from plotted bar `from` on (0: all), with the scripts' colours. New colours
   * rebuild every row: the colour is part of each.
   */
  private writePriceRows(from: number): void {
    const style = this.seriesStyle;
    if (!this.price || !style) return;
    const colors = this.barColors;
    const all = from === 0 || colors !== this.rowsColors;
    const rows = priceRowsFrom(
      style,
      this.plotted,
      colors,
      this.rowPalette(),
      all ? 0 : from,
      this.priceSync.rows(),
    );
    this.rowsColors = colors;
    this.priceSync.apply(rows);
  }

  /**
   * The scripts re-painted the price series (pine-chart's `refreshBarColors`, from `applyScripts`):
   * it holds this chart's plotted bars in the scripts' new colours. Take those rows as written, so
   * the next tick is diffed against what is really on the series.
   */
  private adoptRepaintedRows(): void {
    const style = this.seriesStyle;
    if (!this.price || !style || this.barColors === this.rowsColors) return;
    this.priceSync.adopt(
      priceRowsFrom(style, this.plotted, this.barColors, this.rowPalette(), 0, []),
    );
    this.rowsColors = this.barColors;
  }

  private writeVolumeRows(from: number): void {
    if (!this.volume) return;
    this.volumeSync.apply(
      volumeRowsFrom(this.plotted, this.rowPalette(), from, this.volumeSync.rows()),
    );
  }

  /** Volume on or off: its series is added or removed, never re-made on a tick. */
  private syncVolumeSeries(show: boolean): void {
    const chart = this.chart;
    if (!chart) return;
    if (show && !this.volume) {
      this.volume = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
        // The overlay's own last value ("17") and price line belong to no price scale anyone reads,
        // and sat on the price axis among the prices (CC-08).
        lastValueVisible: false,
        priceLineVisible: false,
      });
      // Pin volume to the bottom fifth of the price pane, the way TradingView
      // overlays it, rather than giving it a pane and halving the chart.
      this.volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      // Behind the candles.
      this.volume.setSeriesOrder(0);
      this.volumeSync.attach(this.volume as unknown as SyncTarget<VolumeRow>);
      this.writeVolumeRows(0);
    } else if (!show && this.volume) {
      try {
        chart.removeSeries(this.volume);
      } catch {
        // Went with a rebuilt chart.
      }
      this.volume = null;
      this.volumeSync.attach(null);
    }
  }

  /** The symbol's decimals on the price scale and every study drawn on it. */
  /**
   * UA10: a non-FX study's decimals — the instrument's on the price pane, by magnitude in its own pane (BTC MACD 2,
   * AAPL MACD 3) — applied to its series when they change. FX (and a chart without facts) keeps its formats untouched.
   */
  private applyStudyDigits(target: IndicatorSeries, computed: Record<string, Maybe[]>): void {
    const facts = this.facts();
    const digits = studyDigits({
      overlay: target.overlay,
      precision: this.precision(),
      isFx: !facts || facts.isFx,
      values: target.series.map((s) => computed[s.key] ?? []),
    });
    if (digits === (target.digits ?? null)) return;
    target.digits = digits;
    if (digits === null || target.overlay) return;
    for (const plot of target.series) plot.api.applyOptions({ priceFormat: digitsFormat(digits) });
  }

  private applyPrecision(precision: number): void {
    const priceFormat = { type: 'price' as const, precision, minMove: this.minMove() };
    this.price?.applyOptions({ priceFormat });
    for (const s of this.indicatorSeries)
      if (s.overlay) for (const plot of s.series) plot.api.applyOptions({ priceFormat });
  }

  /** What the markers were last pinned to: the bar count and the newest bar. */
  private markersFor = '';
  private markerRangeKey(): string {
    const last = this.plottedUtc[this.plottedUtc.length - 1];
    return `${this.plottedUtc.length}|${last?.time ?? ''}|${this.lastBarEnd()}`;
  }

  /**
   * When the newest input bar's period ends (UTC ms): the session grid says so per bar; on the stored
   * grid it is a fixed width. Markers and events past it are outside the loaded range — in replay,
   * past the head.
   */
  /**
   * The x of a UTC instant: its bar (pinned as the markers are) plus how far into the bar it fell, in bar spacings —
   * null outside the loaded bars.
   */
  private xInsideBar(utcMs: number): number | null {
    const utc = this.plottedUtc;
    const ts = this.chart?.timeScale();
    if (!ts || utc.length === 0) return null;
    const lastEnd = this.lastBarEnd();
    const i = barContaining(utc, utcMs, lastEnd);
    if (i < 0) return null;
    const x = ts.timeToCoordinate(asTime(this.plotted[i].time));
    if (x === null || x === undefined) return null;
    const close = i + 1 < utc.length ? utc[i + 1].time : lastEnd;
    const spacing = ts.options().barSpacing;
    return Number(x) + (fractionIntoBar(utc[i].time, close, utcMs) - 0.5) * spacing;
  }

  private lastBarEnd(): number {
    const raw = this.bars();
    const last = raw[raw.length - 1];
    if (!last) return -Infinity;
    if (last.closeTime !== undefined && Number.isFinite(last.closeTime)) return last.closeTime;
    const step = resolutionMs(this.resolution());
    return step ? last.time + step : Infinity;
  }

  /**
   * After ticks, the studies that scan the whole window (patterns, profiles, the analysis overlays)
   * are recomputed once the ticks pause for 400 ms — not on each — and only when one is on.
   */
  private tailStudiesTimer: ReturnType<typeof setTimeout> | null = null;
  private scheduleTailStudies(): void {
    if (this.tailStudiesTimer !== null) return;
    const scanning =
      this.indicators().some((a) => a.visible && studyKind(a.defId) !== 'indicator') ||
      this.showVolumeProfile() ||
      this.showSupportResistance() ||
      this.showStructure() ||
      !!this.autoAnalysis();
    if (!scanning) return;
    this.tailStudiesTimer = setTimeout(() => {
      this.tailStudiesTimer = null;
      const active = this.indicators();
      this.applyPatterns(active);
      this.applyProfiles(active);
      this.recomputeAnalysis();
    }, 400);
  }

  /**
   * Bar markers for signals, fills and martingale rungs.
   *
   * Pinned to the bar the instant belongs to — the last plotted bar that opened at or before it, on
   * the bars' UTC times — and drawn at that bar's PLOTTED time, so they follow the display time zone
   * like the bars do (CC-05: they sat on UTC times, four H1 bars late on a New York axis). An instant
   * before the first bar or after the end of the last is dropped rather than stacked on the edge bar
   * (CC-06) — in replay, that is everything after the head.
   */
  private applyMarkers(markers: ChartMarker[]): void {
    if (!this.markerApi) return;
    const utc = this.plottedUtc;
    const plotted = this.plotted;
    this.markersFor = this.markerRangeKey();
    if (utc.length === 0) {
      this.markerApi.setMarkers([]);
      return;
    }
    const lastEnd = this.lastBarEnd();
    const pinned: SeriesMarker<Time>[] = [];
    for (const m of markers) {
      const i = barContaining(utc, m.time, lastEnd);
      if (i < 0) continue;
      pinned.push(
        m.price !== undefined && Number.isFinite(m.price)
          ? {
              time: asTime(plotted[i].time),
              position:
                m.position === 'aboveBar'
                  ? 'atPriceTop'
                  : m.position === 'belowBar'
                    ? 'atPriceBottom'
                    : 'atPriceMiddle',
              price: m.price,
              color: m.color,
              shape: m.shape,
              text: m.text,
            }
          : {
              time: asTime(plotted[i].time),
              position: m.position,
              color: m.color,
              shape: m.shape,
              text: m.text,
            },
      );
    }
    pinned.sort((a, b) => (a.time as number) - (b.time as number));
    this.markerApi.setMarkers(pinned);
  }

  /** The studies of `active`: their series, the patterns and the profiles. */
  private applyStudies(active: ActiveIndicator[]): void {
    // The bars' times are unchanged here: each plot is rewritten from its first changed value.
    this.applyIndicators(active, this.plotted.length);
    this.applyPatterns(active);
    this.applyProfiles(active);
  }

  /**
   * Keep every visible study's series in step (CC-I1): values are recomputed (cached per change of
   * the bars), and each plot is written from the first bar whose value — or time — changed: a tick
   * is an `update()` of the forming bar's value, not every value re-sent. `timesFrom`: the first
   * plotted bar whose TIME changed (0 on a rebuild).
   */
  private applyIndicators(active: ActiveIndicator[], timesFrom: number): void {
    if (!this.chart) return;

    // A study whose source is another study is computed (and its pane made) after that one (DR-I5) — a hidden
    // source still feeds it; one whose Visibility leaves out this timeframe is not drawn here (DR-I4).
    const resolution = this.resolution();
    const { order, broken } = studyOrder(active);
    this.studyBroken = broken;
    const drawn = order.filter(
      (a) => a.visible && isShownOn({ visibleOn: a.visibleOn }, resolution),
    );
    this.studyDrawn = new Set(drawn.map((a) => a.uid));

    // Drop series for indicators that are gone, hidden or off this timeframe, or whose place changed — and the
    // studies drawn in a dropped one's pane with it, so they follow it into the pane it is made in again.
    const wanted = new Map(drawn.map((a) => [a.uid, a]));
    const dropped = new Set<string>();
    let more = true;
    while (more) {
      more = false;
      for (const held of [...this.indicatorSeries]) {
        const item = wanted.get(held.uid);
        const def = item ? indicatorById(item.defId) : undefined;
        const host = item ? parseStudySource(item.params['source'])?.uid : undefined;
        if (
          !item ||
          !def ||
          held.placeKey !== this.placeKeyOf(item, def) ||
          (host && dropped.has(host))
        ) {
          this.removeIndicatorSeries(held);
          dropped.add(held.uid);
          more = true;
        }
      }
    }

    const bars = this.studyBars();
    for (const item of drawn) {
      const def = indicatorById(item.defId);
      if (!def) continue;
      const computed = this.computeFor(item, def, bars);
      let target = this.indicatorSeries.find((s) => s.uid === item.uid) ?? null;
      if (target && target.styleKey !== this.styleKeyOf(item, def)) {
        // Plots switched on or off, drawn another way, levels or fill changed: made again in the same pane — the
        // new series first, so the pane (and its place and height) never empties.
        const pane = this.paneIndexOf(target);
        const fresh = this.createIndicatorSeries(item, def, pane);
        this.removeIndicatorSeries(target);
        target = fresh;
      } else if (target && target.paintKey !== this.paintKeyOf(item, def)) {
        this.repaintIndicatorSeries(target, item, def);
      }
      target ??= this.createIndicatorSeries(item, def);
      if (!target) continue;
      target.paramsKey = JSON.stringify(item.params);
      // US01: values a tail computation updated in place changed from its `from` on, nowhere before.
      const tailFrom = this.tailFrom.get(computed);
      this.tailFrom.delete(computed);

      for (const s of target.series) {
        const values = computed[s.key] ?? [];
        const changed =
          tailFrom !== undefined && s.values === values
            ? tailFrom
            : firstChangedValue(s.values, values);
        const from = Math.min(timesFrom, changed);
        s.values = values;
        const rows = valueRowsFrom(this.plotted, values, s.gaps, from, s.sync.rows());
        if (s.colorBy) this.colorRows(rows, values, from, s.colorBy);
        // Values past the last bar (the cloud ahead, the shifted Alligator) on the bars still to come.
        const ahead = computed[aheadKey(s.key)];
        s.sync.apply(ahead?.length ? rows.concat(this.aheadRows(ahead, s.gaps)) : rows);
        if (s.markers) this.writePlotMarkers(s, values);
      }
      if (target.fill) this.writeFills(target.fill, def, computed);
      this.applyStudyDigits(target, computed);
    }

    // Drawings in a study's pane follow its series when they are made again; session breaks reach a new pane.
    this.controller.rebindPanes();
    this.syncPaneBreaks();
    this.emitLegend();
  }

  /**
   * The built-in study a pane (index > 0) belongs to — the one drawn there on its own, not one drawn in it on another
   * study's plot — for the drawings made in it (DR-07). Null for a pane with none (a script's, a fundamentals pane).
   */
  private studyAtPane(paneIndex: number): string | null {
    let fallback: string | null = null;
    for (const held of this.indicatorSeries) {
      if (this.paneIndexOf(held) !== paneIndex) continue;
      const item = this.indicators().find((a) => a.uid === held.uid);
      const def = item ? indicatorById(item.defId) : undefined;
      if (item && def && !this.studyPlace(item, def).host) return held.uid;
      fallback ??= held.uid;
    }
    return fallback;
  }

  /** Studies whose source reference was dropped (gone, or a loop): computed on `close`. */
  private studyBroken = new Set<string>();
  /** The studies drawn on this timeframe (visible, and shown here). */
  private studyDrawn = new Set<string>();

  /** The study whose plot `item` reads (DR-I5), when that reference holds. */
  private sourceStudy(item: ActiveIndicator): ActiveIndicator | undefined {
    if (this.studyBroken.has(item.uid)) return undefined;
    const ref = parseStudySource(item.params['source']);
    return ref ? this.indicators().find((a) => a.uid === ref.uid) : undefined;
  }

  /**
   * Where a study draws. An oscillator (a `pane` study) has its own units, so its own pane, whatever it reads. A
   * study in its input's units (an average, a band) on another study's plot draws where that one draws — in its
   * pane, on its scale: an SMA of RSI under the RSI — and, while that one is hidden, where it would draw (the price
   * pane when the chain starts on price, else a pane of its own). `host` is the drawn study it shares a pane with.
   */
  private studyPlace(
    item: ActiveIndicator,
    def: IndicatorDef,
  ): { host?: string; overlay: boolean } {
    if (def.target !== 'overlay') return { overlay: false };
    let source = this.sourceStudy(item);
    if (!source) return { overlay: true };
    if (this.studyDrawn.has(source.uid)) return { host: source.uid, overlay: false };
    // The hidden chain's first study that is not itself on a study decides.
    for (let hops = 0; hops < 32; hops++) {
      const next = this.sourceStudy(source);
      if (!next) break;
      source = next;
    }
    return { overlay: indicatorById(source.defId)?.target === 'overlay' };
  }

  /** Where a study's series draw ({@link studyPlace}), and which study it is. */
  private placeKeyOf(item: ActiveIndicator, def: IndicatorDef): string {
    return JSON.stringify([this.studyPlace(item, def), def.id]);
  }

  /** Which plots are drawn and how, the levels and the fill (inputs only change values; colours, {@link paintKeyOf}). */
  private styleKeyOf(item: ActiveIndicator, def: IndicatorDef): string {
    const plots = def.plots
      .map((p) => effectivePlot(p, item.style))
      .filter((p) => p.visible)
      .map((p) => `${p.key}:${p.kind}`);
    return JSON.stringify([plots, item.style?.levels ?? null, item.style?.fill ?? null]);
  }

  /** The drawn plots' colours and widths. */
  private paintKeyOf(item: ActiveIndicator, def: IndicatorDef): string {
    return JSON.stringify(
      def.plots
        .map((p) => effectivePlot(p, item.style))
        .filter((p) => p.visible)
        .map((p) => [p.color, p.lineWidth ?? null]),
    );
  }

  /** A study's new colours and widths, on its series as they are (no new series, no new pane). */
  private repaintIndicatorSeries(
    target: IndicatorSeries,
    item: ActiveIndicator,
    def: IndicatorDef,
  ): void {
    const plots = new Map(def.plots.map((p) => [p.key, effectivePlot(p, item.style)]));
    for (const s of target.series) {
      const plot = plots.get(s.key);
      if (!plot) continue;
      s.color = plot.color;
      try {
        s.api.applyOptions(
          plot.kind === 'histogram'
            ? { color: plot.color }
            : { color: plot.color, lineWidth: (plot.lineWidth ?? 1) as DeepPartial<1 | 2 | 3 | 4> },
        );
      } catch {
        // Went with a rebuilt chart.
      }
      // Markers carry the plot's colour: write them again.
      if (s.markers) s.markers.last = '';
    }
    target.paintKey = this.paintKeyOf(item, def);
  }

  /** The pane a study's series are in; undefined when they have none any more. */
  private paneIndexOf(held: IndicatorSeries): number | undefined {
    try {
      return held.series[0]?.api.getPane().paneIndex();
    } catch {
      return undefined;
    }
  }

  /** Per-bar colours on the rows written from `from` (the rows before keep theirs). */
  private colorRows(rows: ValueRow[], values: readonly Maybe[], from: number, by: ColorBy): void {
    if (!rows.length) return;
    const start =
      from < this.plotted.length ? (asTime(this.plotted[from].time) as number) : Infinity;
    let i = this.plotted.length - 1;
    for (let r = rows.length - 1; r >= 0; r--) {
      const row = rows[r] as ValueRow & { color?: string };
      const t = row.time as number;
      if (t < start) break;
      while (i > 0 && (asTime(this.plotted[i].time) as number) > t) i--;
      if (row.value === undefined) continue;
      // US01: coloured bar by bar for the rows written now, not the whole history.
      const color = plotColorAt(by, values, this.plotted, i);
      if (color) row.color = color;
    }
  }

  private fillTimes: { version: number; times: number[] } | null = null;

  /** The band / cloud fills of a study, over its bars and the values past the last bar. */
  private writeFills(
    fill: FillPrimitive,
    def: IndicatorDef,
    computed: Record<string, Maybe[]>,
  ): void {
    // The bars' times in seconds, once per change of the bars for every study with a fill.
    if (this.fillTimes?.version !== this.dataVersion)
      this.fillTimes = {
        version: this.dataVersion,
        times: this.plotted.map((b) => asTime(b.time) as number),
      };
    const times = this.fillTimes.times;
    const models = (def.fills ?? []).map((f) => {
      const aheadA = computed[aheadKey(f.a)] ?? [];
      const aheadB = computed[aheadKey(f.b)] ?? [];
      const ahead = this.aheadRows(
        new Array<Maybe>(Math.max(aheadA.length, aheadB.length)).fill(0),
        'break',
      ).map((r) => r.time as number);
      // US01: without values ahead, the arrays as they are (no copy of the whole history per tick).
      return {
        times: ahead.length ? [...times, ...ahead] : times,
        a: aheadA.length ? [...(computed[f.a] ?? []), ...aheadA] : (computed[f.a] ?? []),
        b: aheadB.length ? [...(computed[f.b] ?? []), ...aheadB] : (computed[f.b] ?? []),
        color: f.color,
        colorBelow: f.colorBelow,
      };
    });
    fill.setFills(models);
  }

  /**
   * Rows for a study's values past the last bar, at the open times of the bars still to come on the symbol's
   * trading time ({@link aheadTimes} — what `logicalAtMs` counts upcoming events by), shifted into the display
   * zone like the bars.
   */
  private aheadRows(values: readonly Maybe[], gaps: GapPolicy): ValueRow[] {
    const last = this.plottedUtc[this.plottedUtc.length - 1];
    const lastPlotted = this.plotted[this.plotted.length - 1];
    const step = resolutionMs(this.resolution());
    if (!last || !lastPlotted || !step) return [];
    const calendar =
      this.resolution() === '1W' || this.resolution() === '1M' ? null : this.calendar();
    const times = aheadTimes(last, step, values.length, calendar);
    const rows: ValueRow[] = [];
    let prev = asTime(lastPlotted.time) as number;
    times.forEach((utc, k) => {
      let time = asTime(utc + this.timezoneShiftMs(utc)) as number;
      if (time <= prev) time = prev + 1; // strictly after the row before, as the library requires
      prev = time;
      const v = values[k];
      if (v === null || v === undefined || !Number.isFinite(v)) {
        if (gaps === 'break') rows.push({ time: time as Time });
      } else rows.push({ time: time as Time, value: v });
    });
    return rows;
  }

  /** A `markers` plot's shapes: one per bar with a value, at that value. */
  private writePlotMarkers(s: IndicatorPlotSeries, values: readonly Maybe[]): void {
    const markers = s.markers;
    if (!markers) return;
    const out: SeriesMarker<Time>[] = [];
    for (let i = 0; i < this.plotted.length; i++) {
      const v = values[i];
      if (v === null || v === undefined || !Number.isFinite(v)) continue;
      out.push({
        time: asTime(this.plotted[i].time),
        position: markers.spec.position === 'above' ? 'atPriceTop' : 'atPriceBottom',
        price: v,
        shape: markers.spec.shape,
        color: s.color,
        size: 0.6,
      });
    }
    // Most ticks leave every fractal where it was.
    const key = out.map((m) => `${m.time as number}:${m.price}`).join(',');
    if (key === markers.last) return;
    markers.last = key;
    markers.api.setMarkers(out);
  }

  /** The plotted bars as the study maths takes them, kept in step from the first changed bar (US01). */
  private readonly studyMirror = new StudyBarsMirror();
  private studyBars(): Ohlc[] {
    return this.studyMirror.ohlc;
  }

  /**
   * US01: the built-ins with a tail kernel resume from their state before the newest bar, so a tick costs one
   * bar of their maths, not the whole history ({@link StudyTailEngine}; identical values, `study-tail.spec.ts`).
   */
  private readonly studyTail = new StudyTailEngine();
  /** The first bar a tail computation may have changed, per values record, until its series are written. */
  private readonly tailFrom = new WeakMap<object, number>();

  /** Each study's values per change of the bars ({@link dataVersion}), inputs and context. */
  private computedCache = new Map<string, Record<string, Maybe[]>>();
  private computedFor = -1;

  private computeFor(
    item: ActiveIndicator,
    def: IndicatorDef,
    ohlc: Ohlc[],
  ): Record<string, Maybe[]> {
    if (this.computedFor !== this.dataVersion) {
      this.computedCache.clear();
      this.computedFor = this.dataVersion;
    }
    // Compare studies also depend on the other symbol's bars, so those are part of the key; the
    // day-based ones, on the trading days they count in; a study on another study, on that one's inputs; a
    // multi-timeframe one, on the higher timeframe's bars.
    const symbol = def.needsCompare ? String(item.params['symbol'] ?? '').toUpperCase() : '';
    const compare = symbol ? this.compareBars()[symbol] : undefined;
    const ref = this.studyBroken.has(item.uid) ? null : parseStudySource(item.params['source']);
    const dep = ref ? this.indicators().find((a) => a.uid === ref.uid) : undefined;
    const depDef = dep ? indicatorById(dep.defId) : undefined;
    // A timeframe not above the chart's is the chart's own.
    const htf =
      !ref &&
      item.timeframe &&
      (resolutionMs(item.timeframe) ?? 0) > (resolutionMs(this.resolution()) ?? Infinity)
        ? item.timeframe
        : '';
    const cacheKey = `${item.uid}:${JSON.stringify(item.params)}:${symbol}:${compare?.length ?? 0}:${compare?.[compare.length - 1]?.close ?? ''}:${this.sessionKey()}:${dep ? JSON.stringify(dep.params) + (dep.timeframe ?? '') : ''}:${htf}:${htf ? this.profileBars.version() : ''}:${this.exchangeSessions()?.code ?? ''}:${this.volumeKind() ?? ''}`;
    const hit = this.computedCache.get(cacheKey);
    if (hit) return hit;
    const context = {
      // Same zone shift as the plotted bars, or alignByTime would pair the wrong bars.
      ...(compare ? { compareBars: this.shiftForTimezone(compare, this.timezone()) } : {}),
      tradingDay: this.plottedDayOf(),
      // What reads the clock itself (the sessions) needs the bars' real instants, not the display zone's.
      utcTimes: this.studyUtcTimes(),
      barIntervalMs: resolutionMs(this.resolution()) ?? undefined,
      tradingDaysPerYear: this.tradingDaysPerYear(),
      everyDay: this.tradesEveryDay(),
      exchangeSessions: this.exchangeSessions(),
      volumeKind: this.volumeKind(),
    };
    let computed: Record<string, Maybe[]>;
    if (dep && depDef && ref) {
      // Indicator on indicator (DR-I5): the source study's plot, as bars, from its first value.
      const values = this.computeFor(dep, depDef, ohlc)[ref.plot] ?? [];
      const src = sourceBars(ohlc, values);
      const results = def.compute(
        src.bars,
        { ...item.params, source: 'close' },
        { ...context, utcTimes: context.utcTimes.slice(src.offset) },
      );
      computed = padResults(results, src.offset);
    } else if (htf) {
      computed = this.computeOnHigherTimeframe(item, def, htf);
    } else {
      const tail = this.studyTail.compute(cacheKey, def.id, item.params, ohlc, context);
      if (tail) {
        // The same arrays, written from `from` on: the series are written from there (applyIndicators).
        computed = tail.values;
        this.tailFrom.set(computed, Math.min(this.tailFrom.get(computed) ?? Infinity, tail.from));
      } else computed = def.compute(ohlc, item.params, context);
    }
    this.computedCache.set(cacheKey, computed);
    return computed;
  }

  /**
   * A built-in computed on a HIGHER timeframe's bars (DR-I5) — with 500 of them before the chart's first bar to
   * warm up — and joined onto the chart's bars on CLOSED bars only ({@link joinClosed}): the higher bar still
   * forming is left out, so nothing repaints. Empty (no values) until those bars have loaded.
   */
  private computeOnHigherTimeframe(
    item: ActiveIndicator,
    def: IndicatorDef,
    tf: TvResolution,
  ): Record<string, Maybe[]> {
    const chartMs = resolutionMs(this.resolution()) ?? 0;
    const htfMs = resolutionMs(tf) ?? 0;
    const utc = this.plottedUtc;
    const from = (utc[0]?.time ?? 0) - htfMs * 500;
    const to = (utc[utc.length - 1]?.time ?? 0) + chartMs;
    if (utc.length) this.profileBars.ensure(this.symbol(), tf, from, to);
    const htf = utc.length ? this.profileBars.bars(this.symbol(), tf, from, to) : [];
    const out: Record<string, Maybe[]> = {};
    if (!htf.length) {
      for (const p of def.plots) out[p.key] = utc.map((): Maybe => null);
      return out;
    }
    const results = def.compute(htf, item.params, {
      tradingDay: this.calendar()?.dayOf,
      utcTimes: htf.map((b) => b.time),
      barIntervalMs: htfMs,
      tradingDaysPerYear: this.tradingDaysPerYear(),
      everyDay: this.tradesEveryDay(),
      exchangeSessions: this.exchangeSessions(),
      volumeKind: this.volumeKind(),
    });
    const now = this.serverClock.now();
    const htfClose = htf.map((b) => b.closeTime ?? b.time + htfMs);
    const chartClose = utc.map((b) => b.closeTime ?? b.time + chartMs);
    for (const p of def.plots) {
      const values = (results[p.key] ?? []).map((v, j) => (htfClose[j] > now ? null : v));
      out[p.key] = joinClosed(chartClose, htfClose, values);
    }
    return out;
  }

  /** {@link plottedUtc}'s times, kept in step with the bars (US01). */
  private studyUtcTimes(): number[] {
    return this.studyMirror.utcTimes;
  }

  /** UA02: the symbol's calendar is known and trades all seven days (crypto) — never assumed without a calendar. */
  private tradesEveryDay(): boolean {
    return !!this.calendar() && this.tradingDaysPerYear() === 365;
  }

  /** The symbol's trading days a year (Historical Volatility): 5 a week → 260, every day → 365. */
  private tradingDaysPerYear(): number {
    const calendar = this.calendar();
    if (!calendar) return 365;
    const monday = Date.UTC(2026, 0, 5);
    let days = 0;
    for (let d = 0; d < 7; d++) if (calendar.isTradingDay(monday + d * 86_400_000)) days++;
    return days >= 7 ? 365 : days * 52;
  }

  /** External panes' lines by pane uid: made once, kept across ticks (CC-02). */
  private readonly externalSeries = new Map<string, ExternalLineSeries[]>();
  private readonly priceExternal: PriceExternal = new Set();

  /**
   * The fundamentals panes. A pane is made when its study arrives and removed when it goes; its
   * series stay in between, so a resized pane keeps its height and its place (CC-02: every tick
   * removed and re-added them at the bottom at their default height, and a saved layout's heights
   * were overwritten). New points re-sample the line; the bars reach it through syncData.
   */
  private applyExternalPanes(panes: ExternalPane[]): void {
    const chart = this.chart;
    if (!chart) return;
    const byUid = new Map(panes.map((p) => [p.uid, p]));
    for (const [uid, lines] of [...this.externalSeries]) {
      const pane = byUid.get(uid);
      if (
        pane &&
        pane.lines.length === lines.length &&
        (pane.target === 'price') === this.priceExternal.has(uid)
      )
        continue;
      this.priceExternal.delete(uid);
      for (const l of lines) {
        try {
          chart.removeSeries(l.api);
        } catch {
          // Went with a rebuilt chart.
        }
      }
      this.externalSeries.delete(uid);
    }
    for (const pane of panes) {
      let lines = this.externalSeries.get(pane.uid);
      if (!lines) {
        const onPrice = pane.target === 'price';
        const paneIndex = onPrice ? 0 : chart.panes().length;
        if (onPrice) this.priceExternal.add(pane.uid);
        lines = pane.lines.map((line) => {
          const format = {
            type: 'price' as const,
            precision: line.precision ?? 2,
            minMove: 10 ** -(line.precision ?? 2),
          };
          const api: ISeriesApi<'Line' | 'Histogram'> =
            line.kind === 'histogram'
              ? chart.addSeries(
                  HistogramSeries,
                  {
                    color: line.color,
                    ...(onPrice && this.displayData()
                      ? { autoscaleInfoProvider: this.fitOverlay }
                      : {}),
                    priceLineVisible: false,
                    title: line.title,
                    priceFormat: format,
                  },
                  paneIndex,
                )
              : chart.addSeries(
                  LineSeries,
                  {
                    color: line.color,
                    ...(onPrice && this.displayData()
                      ? { autoscaleInfoProvider: this.fitOverlay }
                      : {}),
                    lineWidth: 2,
                    // Policy rates, swaps and roll-ups are step functions: a value holds until the next.
                    lineType: pane.stepped === false ? LineType.Simple : LineType.WithSteps,
                    priceLineVisible: false,
                    title: line.title,
                    ...(onPrice ? { priceScaleId: this.scaleSide() } : {}),
                    priceFormat: format,
                  },
                  paneIndex,
                );
          return {
            api,
            sync: new SeriesSync<ValueRow>(api as unknown as SyncTarget<ValueRow>, sameValueRow),
            points: [],
            values: [],
          };
        });
        this.externalSeries.set(pane.uid, lines);
      }
      pane.lines.forEach((line, i) => {
        const held = lines[i];
        held.api.applyOptions({ color: line.color, title: line.title });
        if (held.points !== line.points) {
          held.points = line.points;
          held.aggregate = line.aggregate;
          this.writeExternalLine(held, 0);
        }
      });
    }
  }

  /** Every external line, written from plotted bar `from` on (the bars changed). */
  private writeExternalPanes(from: number): void {
    for (const lines of this.externalSeries.values())
      for (const l of lines) this.writeExternalLine(l, from);
  }

  /**
   * One external line, sampled onto the chart's own bars: every distinct time a series carries
   * becomes a slot on the SHARED time axis, so a feed with its own cadence (news roll-ups every few
   * minutes) would otherwise wedge thousands of slots between the bars and squash them.
   */
  private writeExternalLine(l: ExternalLineSeries, timesFrom: number): void {
    const values =
      l.aggregate === 'sum'
        ? sumToBars(l.points, this.plottedUtc)
        : alignToBars(l.points, this.plottedUtc);
    const from = Math.min(timesFrom, firstChangedValue(l.values, values));
    l.values = values;
    l.sync.apply(valueRowsFrom(this.plotted, values, 'join', from, l.sync.rows()));
  }

  /**
   * The Pine scripts drawn on this chart, by key (PC-04/PC-I3): persistent renderers whose panes
   * and anchors live as long as their script, synced by {@link applyScripts}.
   */
  private readonly scriptLayers = new ScriptLayers(
    {
      chart: () => this.chart,
      price: () => this.price,
      fitMode: () => this.displayData()?.fit ?? null,
      readable: () => !!this.displayData(),
      shiftMs: (ms) => this.timezoneShiftMs(ms),
      hostTimes: () => {
        const plotted = this.plotted;
        return { length: plotted.length, at: (i) => Math.floor(plotted[i].time / 1000) };
      },
      priceSide: () => this.scaleSide(),
      tableMarginPx: (paneIndex) => this.tableMarginPx.get(paneIndex) ?? 0,
    },
    // The run's render model, with its Style settings applied on the client (PC-01, PC-I4), its
    // tables read over this chart's background (PC-I11).
    (result, display, key) => {
      const model = scriptRenderModel(result, this.precision());
      const background = this.palette(this.theme.theme() === 'dark').background;
      return model
        ? styleRenderModel(
            model,
            display,
            result.run?.outputs ?? null,
            background,
            this.fadedScripts()?.includes(key),
          )
        : null;
    },
  );
  /** Pine tables of the runs on the chart, one entry per pane, placed over that pane's plot area. */
  readonly scriptTables = signal<
    {
      key: string;
      paneIndex: number;
      top: number;
      left: number;
      width: number;
      height: number;
      /** Each keyed by its script, as two scripts' tables share a pane. */
      tables: readonly KeyedTable[];
      /** Px kept free above the top-left corner's tables: the legend or a status line is there. */
      topLeftOffset: number;
      /** Px from the pane's left where that top-left content ends (0: unknown / none). */
      topLeftExtent: number;
    }[]
  >([]);
  /** The pointer over a pane (pane px): the table under it fades (PC-I11). */
  readonly tablePointer = signal<{ paneIndex: number; x: number; y: number } | null>(null);
  private paneObserver: ResizeObserver | null = null;
  private tablesFrame = 0;

  /**
   * Re-place what sits over the script panes — their tables and their status lines — after a
   * render, a resize, or a pane being dragged taller.
   */
  private layoutScriptTables(): void {
    cancelAnimationFrame(this.tablesFrame);
    this.tablesFrame = requestAnimationFrame(() => {
      const chart = this.chart;
      const byPane = new Map<number, KeyedTable[]>();
      const scriptPanes = new Set<number>();
      for (const h of this.scriptLayers.list()) {
        for (const p of h.tables())
          byPane.set(p.paneIndex, [
            ...(byPane.get(p.paneIndex) ?? []),
            ...p.tables.map((t) => ({ ...t, key: `${h.key}:${t.id}` })),
          ]);
        const own = h.scriptPaneIndex();
        if (own > 0) scriptPanes.add(own);
      }
      if (!chart || (byPane.size === 0 && scriptPanes.size === 0)) {
        if (this.scriptTables().length) this.scriptTables.set([]);
        if (this.scriptPaneTops().size) this.scriptPaneTops.set(new Map());
        this.reserveTableMargins();
        return;
      }
      const host = this.container().nativeElement.getBoundingClientRect();
      let left = 0;
      try {
        left = chart.priceScale('left').width();
      } catch {
        left = 0;
      }
      const panes = chart.panes();
      const topOf = (index: number): number => {
        const r = panes[index]?.getHTMLElement()?.getBoundingClientRect();
        return r ? r.top - host.top : 0;
      };
      // The top-left corner's tables go below what sits there: the page's legend over the price
      // pane (its OHLC line, studies and overlay scripts' status lines) — as far down as the page
      // says it reaches (`legendBottom`) — and a pane script's status line.
      const legendEnd = this.legendBottom();
      const legendBottom =
        legendEnd === null
          ? 0
          : Math.max(
              0,
              legendEnd - (this.hostEl.nativeElement as HTMLElement).offsetTop - topOf(0),
            );
      // …and how far across it reaches, in the pane's px: the other top corners' tables go below it only when they
      // would reach left of that.
      const legendEnd2 = this.legendRight();
      const legendRight =
        legendEnd2 === null || legendBottom === 0
          ? 0
          : Math.max(0, legendEnd2 - (this.hostEl.nativeElement as HTMLElement).offsetLeft - left);
      const out: ReturnType<typeof this.scriptTables> = [];
      for (const [index, tables] of byPane) {
        if (!panes[index]) continue;
        const size = chart.paneSize(index);
        out.push({
          key: `pane-${index}`,
          paneIndex: index,
          top: topOf(index),
          left,
          width: size.width,
          height: size.height,
          tables,
          topLeftOffset: index === 0 ? legendBottom : scriptPanes.has(index) ? 22 : 0,
          topLeftExtent: index === 0 ? legendRight : 0,
        });
      }
      // Script panes take the session breaks too.
      this.syncPaneBreaks();
      this.scriptTables.set(out);
      // Once the tables are on screen: room for them under the top of their panes.
      requestAnimationFrame(() => this.reserveTableMargins());
      // Each script pane's status line sits at its top-left (PC-I2).
      const tops = new Map<number, number>();
      for (const index of scriptPanes) if (panes[index]) tops.set(index, topOf(index));
      const before = this.scriptPaneTops();
      if (tops.size !== before.size || [...tops].some(([i, t]) => before.get(i) !== t))
        this.scriptPaneTops.set(tops);
      if (this.scriptRowLeft() !== left + 8) this.scriptRowLeft.set(left + 8);
      // Pane separators can be dragged with no chart event; watch the pane rows themselves. (The
      // legend's height arrives as `legendBottom`.)
      this.paneObserver?.disconnect();
      this.paneObserver ??= new ResizeObserver(() => this.layoutScriptTables());
      for (const p of panes) {
        const row = p.getHTMLElement();
        if (row) this.paneObserver.observe(row);
      }
    });
  }

  private readonly hostEl = inject(ElementRef<HTMLElement>);
  /** Px the price scale keeps clear under each pane's top tables, by pane index. */
  private tableMarginPx = new Map<number, number>();

  /**
   * Room under the tables anchored at the top of a pane (PC-I11): the scripts' own autoscale asks
   * the pane's price scale for that much more top margin (in px, beyond its own 10 %), so the bars
   * and plots do not run under a dashboard — at most 40 % of the pane, in 4 px steps so a table
   * whose text changes a little on a re-run does not make the scale twitch. The scale's options
   * are not touched: a pane made later starts with the chart's margins.
   */
  private reserveTableMargins(): void {
    const next = new Map<number, number>();
    const root = this.hostEl.nativeElement as HTMLElement;
    for (const o of this.scriptTables()) {
      const wrap = root.querySelector(`.script-tables[data-pane="${o.paneIndex}"]`);
      if (!wrap || o.height <= 0) continue;
      const top = wrap.getBoundingClientRect().top;
      let bottom = 0;
      for (const g of wrap.querySelectorAll('.pine-tables[data-position^="top"]'))
        bottom = Math.max(bottom, g.getBoundingClientRect().bottom - top);
      const px = Math.min(o.height * 0.4, bottom + 6 - o.height * 0.1);
      if (bottom > 0 && px > 0) next.set(o.paneIndex, Math.ceil(px / 4) * 4);
    }
    const same =
      next.size === this.tableMarginPx.size &&
      [...next].every(([i, px]) => this.tableMarginPx.get(i) === px);
    if (same) return;
    this.tableMarginPx = next;
    // The scale takes the new margin at its next autoscale: a full update.
    for (const r of this.scriptLayers.list()) r.redraw();
  }

  /**
   * Bring the Pine scripts on the chart in line with `layers` (default: the input) by the least
   * change (ScriptLayers): cheap and idempotent, so the chart may call it on every rebuild — a new
   * series, style, zone, theme or history — and on every change of the results. Scripts that stay
   * keep their panes, heights and anchors; only their drawings take the new result.
   */
  applyScripts(layers: readonly ChartScriptLayer[] = this.scriptResults()): void {
    if (!this.chart || !this.price) return;
    this.watchScriptEvents();
    // In the order the scripts were added: a later script's barcolor() wins (mergeBarColors).
    // Their models print at the symbol's precision and read their tables over the theme's
    // background: a change of either restyles them all.
    const style = `${this.precision()}|${this.theme.theme()}`;
    const fade = this.fadedScripts();
    if (this.displayData()) this.scriptTip.set(null);
    this.scriptLayers.sync(layers, fade ? style + '|' + JSON.stringify(fade) : style);
    this.scriptsVersion.update((v) => v + 1);
    this.syncScriptAxes();
    this.refreshBarColors();
    this.syncScriptMargin();
    this.layoutScriptTables();
  }

  // ── Status lines and the data window (PC-I2) ──────────────────────────────

  /** The host bar under the crosshair, for the scripts' values; null at rest (their last bar). */
  private readonly scriptCrosshair = signal<number | null>(null);
  /** Bumped by every sync: the status lines read the renderers again. */
  private readonly scriptsVersion = signal(0);
  /** Each script pane's top in the host's px, by pane index (its status line's place). */
  private readonly scriptPaneTops = signal<ReadonlyMap<number, number>>(new Map());
  /** The status lines' left edge: past a left price scale. */
  readonly scriptRowLeft = signal(8);

  /**
   * Every script's status line at the crosshair (its last bar at rest): title, inputs and failure
   * from the page (its layer's label), values from its render model at the bar. Overlay scripts'
   * rows are for the page's legend (`pane: 'main'`); a pane script's sits over its own pane.
   */
  readonly scriptStatus = computed<ScriptStatusRow[]>(() => {
    this.scriptsVersion();
    const logical = this.scriptCrosshair();
    const tops = this.scriptPaneTops();
    const out: ScriptStatusRow[] = [];
    for (const layer of this.scriptResults()) {
      const r = this.scriptLayers.get(layer.key);
      if (!r) continue;
      const known =
        logical === null ||
        cutValue(this.informationCut(), this.plottedUtc[logical]?.time, logical).shown;
      const status = known && r.drawn() ? r.statusAt(logical) : null;
      const paneIndex = r.scriptPaneIndex();
      const row = {
        key: layer.key,
        title: layer.label?.title ?? r.renderModel?.title ?? 'Script',
        inputs: layer.label?.inputs ?? '',
        visible: layer.display?.visible !== false,
        failure: layer.label?.failure ?? null,
        note: layer.suspended ?? layer.note ?? null,
      };
      out.push(
        paneIndex > 0
          ? {
              ...row,
              pane: 'script',
              paneIndex,
              values: status?.script ?? [],
              top: tops.get(paneIndex) ?? null,
            }
          : { ...row, pane: 'main', paneIndex: 0, values: status?.main ?? [], top: null },
      );
    }
    return out;
  });
  /** The rows chart-host draws itself: over their own panes, once laid out. */
  readonly scriptPaneRows = computed(() =>
    this.scriptStatus().filter((r) => r.pane === 'script' && r.top !== null),
  );

  /**
   * The scripts' status lines at a host bar (null: at rest) — for the chart's data window and
   * anything else that reads a bar the crosshair is not on.
   */
  scriptStatusAt(
    hostLogical: number | null,
  ): { key: string; title: string; values: ScriptStatusRow['values'] }[] {
    return this.scriptLayers.list().flatMap((r) => {
      const s = r.drawn() ? r.statusAt(hostLogical) : null;
      if (!s) return [];
      const title = r.renderModel?.title ?? 'Script';
      return [{ key: r.key, title, values: [...s.main, ...(s.script ?? [])] }];
    });
  }

  /** The scripts' outputs at the data window's bar: one section per script, raw numbers kept for CSV. */
  private readonly scriptValues: ValueProvider = ({ index }) => {
    const out: DataWindowSection[] = [];
    for (const r of this.scriptLayers.list()) {
      const model = r.renderModel;
      const logical = r.drawn() ? r.runLogical(index) : null;
      if (!model || logical === null) continue;
      const rows = outputRowsAt(model, logical);
      if (!rows.length) continue;
      out.push({
        id: `script:${r.key}`,
        title: model.title,
        rows: rows.map((row) => ({
          label: row.label,
          value: row.value,
          ...(row.color ? { color: row.color } : {}),
          raw: row.raw,
        })),
      });
    }
    return out;
  };

  /** The tooltip of the script drawing under the pointer (PC-10): a label's `tooltip`, a fill's. */
  readonly scriptTip = signal<ScriptTooltip | null>(null);
  /** The chart whose pointer events the scripts follow (a rebuilt chart is followed again). */
  private scriptEventsChart: IChartApi | null = null;

  private watchScriptEvents(): void {
    const chart = this.chart;
    if (!chart || chart === this.scriptEventsChart) return;
    this.scriptEventsChart = chart;
    chart.subscribeCrosshairMove((param) => this.onScriptPointer(param));
    chart.subscribeClick((param) => this.onScriptClick(param));
  }

  /**
   * The drawing under the pointer, by the regions the scripts' primitives recorded as they painted
   * (pane-relative px). They were collected for this but never read: tooltips never showed (PC-10).
   */
  private scriptHitAt(param: MouseEventParams<Time>): ScriptHit | null {
    if (!param.point || param.paneIndex === undefined || this.scriptLayers.size === 0) return null;
    if (!isLive(this.informationCut())) {
      const t =
        param.logical == null ? undefined : this.plottedUtc[Math.round(param.logical)]?.time;
      if (!cutValue(this.informationCut(), t, param.point).shown) return null;
    }
    return topHit(this.scriptLayers.list(), param.paneIndex, param.point.x, param.point.y);
  }

  private onScriptPointer(param: MouseEventParams<Time>): void {
    // The bar the scripts' status lines read (their last bar once the pointer leaves the chart).
    const logical =
      param.point && param.logical !== undefined && this.scriptLayers.size
        ? Math.round(param.logical as number)
        : null;
    if (logical !== this.scriptCrosshair()) this.scriptCrosshair.set(logical);
    // A table under the pointer fades so the bars under it can be read (PC-I11).
    if (this.scriptTables().length) {
      const p =
        param.point && param.paneIndex !== undefined
          ? { paneIndex: param.paneIndex, x: param.point.x, y: param.point.y }
          : null;
      const cur = this.tablePointer();
      if (p?.paneIndex !== cur?.paneIndex || p?.x !== cur?.x || p?.y !== cur?.y)
        this.tablePointer.set(p);
    } else if (this.tablePointer()) this.tablePointer.set(null);
    const found = this.scriptHitAt(param);
    let tip: ScriptTooltip | null = null;
    if (found && param.point && param.paneIndex !== undefined) {
      const el = this.container().nativeElement;
      const row = this.chart?.panes()[param.paneIndex]?.getHTMLElement();
      const paneTop = row ? row.getBoundingClientRect().top - el.getBoundingClientRect().top : 0;
      tip = placeTooltip(
        found.hit.tooltip,
        param.point.x,
        paneTop + param.point.y,
        el.clientWidth,
        el.clientHeight,
      );
    }
    const cur = this.scriptTip();
    if (cur?.text !== tip?.text || cur?.left !== tip?.left || cur?.top !== tip?.top)
      this.scriptTip.set(tip);
  }

  private onScriptClick(param: MouseEventParams<Time>): void {
    // An armed drawing tool owns clicks.
    if (this.tool() !== null) return;
    const found = this.scriptHitAt(param);
    if (!found?.hit.trades?.length) {
      const { point, paneIndex, logical } = param;
      if (
        found ||
        !this.readable() ||
        !point ||
        paneIndex == null ||
        this.picking() ||
        this.eventGroupAt(point, paneIndex)?.length ||
        this.readable()?.inspection()
      )
        return;
      const time = logical == null ? undefined : this.plottedUtc[Math.round(logical)]?.time;
      if (!isLive(this.informationCut()) && !cutValue(this.informationCut(), time, point).shown)
        return;
      for (const script of [...this.scriptLayers.list()].reverse()) {
        const seriesKey = script.seriesAt(paneIndex, point.x, point.y);
        if (seriesKey) {
          this.scriptSeriesPick.emit({ key: script.key, seriesKey });
          return;
        }
      }
      return;
    }
    const layer = this.readable();
    if (layer) {
      const data = this.displayData();
      if (
        !data?.tester ||
        this.scriptLayers.get(found.key)?.current?.strategy !== data.tester.strategy
      )
        return;
      const time =
        param.logical == null ? undefined : this.plottedUtc[Math.round(param.logical)]?.time;
      layer.inspectTester(found.key, found.hit.trades, time, data);
    } else this.scriptTradeClick.emit({ key: found.key, trades: found.hit.trades });
  }

  // ── Pick on chart: a script's time / price input (PC-I12) ──────────────────

  /** What the next click on the chart sets for a script input; null when nothing is asked. */
  readonly picking = signal<'time' | 'price' | null>(null);
  private pickDone: ((p: ChartPick | null) => void) | null = null;
  private pickOff: (() => void) | null = null;

  /**
   * The next click on the price pane, for a script's `input.time` / `input.price`: the bar under it
   * (its open, UTC ms) and the price there, to the symbol's precision. Esc — or another pick —
   * cancels it (null). The click is the pick's alone: drawings, the hold tooltip, event flags and
   * the scripts' own click handling never see it. The crosshair keeps moving meanwhile, so the
   * operator sees the bar and the price the click will take.
   */
  pickPoint(kind: 'time' | 'price'): Promise<ChartPick | null> {
    this.cancelPick();
    if (!this.chart || !this.price) return Promise.resolve(null);
    const el = this.container().nativeElement;
    return new Promise<ChartPick | null>((resolve) => {
      this.pickDone = resolve;
      this.picking.set(kind);
      const swallow = (ev: Event) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      const down = (ev: PointerEvent) => {
        swallow(ev);
        if (ev.button !== 0) return;
        const p = this.pickAt(ev.clientX, ev.clientY);
        if (p) this.endPick(p);
      };
      const key = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape') return;
        swallow(ev);
        this.endPick(null);
      };
      const swallowed = ['mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'pointerup'];
      el.addEventListener('pointerdown', down, true);
      for (const type of swallowed)
        el.addEventListener(type, swallow, { capture: true, passive: false });
      document.addEventListener('keydown', key, true);
      this.pickOff = () => {
        el.removeEventListener('pointerdown', down, true);
        for (const type of swallowed) el.removeEventListener(type, swallow, true);
        document.removeEventListener('keydown', key, true);
      };
    });
  }

  /** Stop a pick on its way (its script's dialog closed): it answers null. */
  cancelPick(): void {
    if (this.pickDone) this.endPick(null);
  }

  private endPick(p: ChartPick | null): void {
    const done = this.pickDone;
    this.pickDone = null;
    this.pickOff?.();
    this.pickOff = null;
    this.picking.set(null);
    done?.(p);
  }

  /** The bar and the price at a viewport point on the price pane; null off it. */
  private pickAt(clientX: number, clientY: number): ChartPick | null {
    const chart = this.chart;
    const price = this.price;
    const row = chart?.panes()[0]?.getHTMLElement();
    if (!chart || !price || !row || !this.plottedUtc.length) return null;
    const r = row.getBoundingClientRect();
    // The plot area: right of a left price scale, inside the time scale's width.
    const x = clientX - r.left - chart.priceScale('left').width();
    const y = clientY - r.top;
    if (y < 0 || y > r.height || x < 0 || x > chart.timeScale().width()) return null;
    const logical = chart.timeScale().coordinateToLogical(x);
    const value = price.coordinateToPrice(y);
    if (logical === null || value === null || !Number.isFinite(value)) return null;
    const bars = this.plottedUtc;
    const bar = bars[Math.max(0, Math.min(bars.length - 1, Math.round(logical)))];
    return { time: bar.time, price: Number(value.toFixed(this.precision())) };
  }

  /** The price axes the scripts' own scales are on (`scale.left` / `scale.right`, PC-I10). */
  private scriptAxes = new Set<'left' | 'right'>();

  /**
   * Show the price axis on a side a script's own scale is on (`scale.left` while the price is on
   * the right, and the reverse) — and hide it again when no script needs it; the price's own side
   * is the chart's (applyScale). Scripts that follow the chart's side move with it.
   */
  private syncScriptAxes(force = false): void {
    const chart = this.chart;
    if (!chart) return;
    const need = this.scriptLayers.axisSides();
    const side = this.scaleSide();
    const same =
      need.size === this.scriptAxes.size && [...need].every((s) => this.scriptAxes.has(s));
    if (same && !force) return;
    // Nothing needed now or before: the chart's own scale settings stand as they are.
    if (need.size === 0 && this.scriptAxes.size === 0) return;
    this.scriptAxes = need;
    chart.applyOptions({
      leftPriceScale: { visible: side === 'left' || need.has('left') },
      rightPriceScale: { visible: side === 'right' || need.has('right') },
    });
  }

  /**
   * The price moved sides, or its axes were set again (applyScale): the scripts that follow the
   * chart's side move with it, and the axes their own scales are on stay shown.
   */
  private syncScriptScales(): void {
    if (this.scriptLayers.size === 0 && this.scriptAxes.size === 0) return;
    this.scriptLayers.syncScales();
    this.syncScriptAxes(true);
  }

  /** barcolor() per plotted bar as the price series draws it; null = the style's own colours. */
  private barColors: (string | null)[] | null = null;
  /** The style the price series was built for (the style input can be ahead of it mid-update). */
  private priceStyle: ChartStyle | null = null;

  /**
   * The scripts' barcolor() on `plotted`, a later-added script winning; null when none colours a
   * bar or the style has no time bars of its own to colour ({@link BAR_COLOR_STYLES}).
   */
  private scriptBarColors(style: ChartStyle, plotted: readonly Bar[]): (string | null)[] | null {
    if (!BAR_COLOR_STYLES.has(style) || this.scriptLayers.size === 0) return null;
    const times = plottedSeconds(plotted);
    return mergeBarColors(this.scriptLayers.list().map((h) => h.barColors(times)));
  }

  /**
   * Re-draw the bars when the scripts' colours changed without the bars changing — a run came
   * back, a script was added or removed. A tick goes through applyData, which builds them in.
   */
  private refreshBarColors(): void {
    const style = this.priceStyle;
    if (!this.price || !style || !BAR_COLOR_STYLES.has(style)) return;
    const colors = this.scriptBarColors(style, this.plotted);
    if (sameBarColors(colors, this.barColors)) return;
    this.barColors = colors;
    const rows =
      style === 'hilo' || style === 'vol-candle'
        ? ohlcvRows(this.plotted, colors)
        : ohlcRows(this.plotted, colors, barPaint(style));
    // Same bars, same times: the view and every primitive on the series stay as they are.
    this.price.setData(rows as CandlestickData<Time>[]);
    this.tickCountdown(); // the last bar's colour may have changed with them
    this.syncLastValueLabel();
  }

  /**
   * Room right of the last bar for what the scripts draw ahead of it (labels, lines and boxes in
   * the future, positive plot offsets, and labels' text — a label_left bubble runs its whole width
   * right of its anchor, so labels near the last bar count too): the furthest plus two bars, capped
   * (scriptRightOffset); the default again once nothing reaches past the last bar.
   *
   * <p>It is the time scale's own `rightOffset` that changes, so "scroll to realtime" and "fit"
   * keep the room. The view follows only at the live edge: an operator who scrolled into history,
   * or set the space themselves, keeps their view (marginMovesView), and a layout never saves the
   * margin as their scroll (viewState).</p>
   */
  private syncScriptMargin(): void {
    const scale = this.chart?.timeScale();
    if (!scale) return;
    const { rightOffset: current, barSpacing } = scale.options();
    // Labels' text is px wide, so how many bars it takes depends on the zoom: a zoom re-syncs.
    this.marginSpacing = barSpacing;
    let reach = 0;
    if (this.scriptLayers.size) {
      const times = plottedSeconds(this.plotted);
      for (const h of this.scriptLayers.list())
        reach = Math.max(reach, h.futureBars(times, barSpacing));
    }
    const next = scriptRightOffset(current, reach, marginCap(scale.width(), barSpacing));
    if (next === current) return;
    const position = scale.scrollPosition();
    // Setting the option scrolls to it as well; put a view that is not ours to move back.
    scale.applyOptions({ rightOffset: next });
    if (!marginMovesView(current, next, position)) scale.scrollToPosition(position, false);
  }

  /** The bar spacing the margin was last fitted at. */
  private marginSpacing = 0;
  private marginTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Re-fit the margin once a zoom settles (not on every frame of a pinch or wheel, which would fight
   * the gesture). Pans leave the spacing alone and cost nothing here.
   */
  private scheduleMarginSync(): void {
    const spacing = this.chart?.timeScale().options().barSpacing;
    if (!this.scriptLayers.size || spacing === undefined || spacing === this.marginSpacing) return;
    // Not the operator's zoom: the margin would be fitted to it, and would move the view.
    if (this.resizeView.held) return;
    clearTimeout(this.marginTimer);
    this.marginTimer = setTimeout(() => this.syncScriptMargin(), 150);
  }

  /** Candlestick + chart-pattern studies → the shared pattern renderer. */
  private applyPatterns(active: ActiveIndicator[]): void {
    const bars = this.plotted;
    // Per-timeframe Visibility (DR-I4) as for the built-ins.
    const resolution = this.resolution();
    const studies = active.filter(
      (a) =>
        a.visible &&
        studyKind(a.defId) !== 'indicator' &&
        isShownOn({ visibleOn: a.visibleOn }, resolution),
    );
    const candles = studies.filter((a) => studyKind(a.defId) === 'candle-pattern');
    const charts = studies.filter((a) => studyKind(a.defId) === 'chart-pattern');
    this.patternRenderer.setBars(bars);

    const candleHits = candles.flatMap((a) => {
      const sub = studySubId(a.defId);
      return detectCandlestickPatterns(bars, {
        ids: sub === ALL_PATTERNS ? undefined : [sub],
        trend: (a.params['trend'] as CandleTrendFilter) ?? 'sma50',
      });
    });
    // Two studies can cover the same pattern ("All" plus one specific); mark each bar once.
    const seen = new Set<string>();
    this.patternRenderer.setCandlestickHits(
      candleHits.filter((h) => {
        const k = `${h.index}:${h.id}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }),
    );

    const chartHits = charts.flatMap((a) => {
      const sub = studySubId(a.defId);
      return detectChartPatterns(bars, {
        ids: sub === ALL_PATTERNS ? undefined : [sub],
        pivotDepth: Number(a.params['pivotDepth'] ?? 5),
        tolerance: Number(a.params['tolerance'] ?? 0.1),
        maxPerType: Number(a.params['maxPerType'] ?? 3),
      });
    });
    const seenChart = new Set<string>();
    this.patternRenderer.setChartPatterns(
      chartHits.filter((h) => {
        const k = `${h.id}:${h.startIndex}:${h.endIndex}`;
        if (seenChart.has(k)) return false;
        seenChart.add(k);
        return true;
      }),
    );
  }

  /**
   * Profile studies. Computed on the UNSHIFTED bars, because session windows are
   * defined on the UTC clock; drawn through `utcToX`, which applies the shift.
   */
  private applyProfiles(active: ActiveIndicator[]): void {
    if (!this.price) return;
    const resolution = this.resolution();
    const wanted = active.filter(
      (a) =>
        a.visible &&
        studyKind(a.defId) === 'profile' &&
        isShownOn({ visibleOn: a.visibleOn }, resolution),
    );
    const keep = new Set(wanted.map((a) => a.uid));
    for (const [uid, r] of [...this.profileRenderers]) {
      if (!keep.has(uid)) {
        this.price.detachPrimitive(r);
        this.profileRenderers.delete(uid);
      }
    }
    const bars = this.bars();
    const range = this.chart?.timeScale().getVisibleLogicalRange() ?? null;
    const checkpoints = bars.map((b) => b.time);
    for (const a of wanted) {
      let r = this.profileRenderers.get(a.uid);
      if (!r) {
        // Snapped to the chart bar holding an instant: profiles built from finer bars start and end inside one.
        r = new ProfileRenderer(() => this.price, this.utcToBarX);
        r.setOpacity(effectiveOpacity(untracked(this.layerGroups), 'profiles'));
        this.price.attachPrimitive(r);
        this.profileRenderers.set(a.uid, r);
      }
      const id = profileIdOf(a.defId);
      const input = this.profileInput(id, a.params, bars);
      // The visible range is in chart bars; on finer bars it is the same stretch of time.
      let visible: { from: number; to: number } | null = range
        ? { from: range.from, to: range.to }
        : null;
      if (visible && input.lowerMs) visible = timeRangeIndices(input.bars, bars, visible);
      r.setModel(
        computeProfileStudy(id, input.bars, a.params, visible, this.calendar() ?? undefined, {
          checkpoints,
          lowerTimeframeMs: input.lowerMs,
          everyDay: this.tradesEveryDay(),
          exchangeSessions: this.exchangeSessions(),
        }),
      );
    }
  }

  private readonly profileBars = inject(StudyBarsService);

  /**
   * The bars a profile study is built from (DR-I7 / DR-20): the chart's range at a LOWER timeframe when one fits
   * ({@link profileResolutionFor}; for TPO, one no wider than its bracket), with the chart's own bars for the part the
   * finer bars do not reach yet. TPO takes only the finer bars — a coarse bar would put all its letters in one
   * bracket. Until finer bars have loaded: the chart's own (TPO then says why it draws nothing).
   */
  private profileInput(
    id: ReturnType<typeof profileIdOf>,
    params: Record<string, number | string>,
    bars: readonly Bar[],
  ): { bars: Bar[]; lowerMs: number } {
    const chartMs = resolutionMs(this.resolution());
    if (!bars.length || !chartMs) return { bars: [...bars], lowerMs: 0 };
    const from = bars[0].time;
    const to = bars[bars.length - 1].time + chartMs;
    const bracketMs = (Number(params['bracketMinutes']) || 30) * 60_000;
    const ltf = profileResolutionFor(this.resolution(), to - from, {
      maxMs: id === 'tpo' ? bracketMs : undefined,
    });
    if (!ltf) return { bars: [...bars], lowerMs: 0 };
    this.profileBars.ensure(this.symbol(), ltf, from, to);
    const lower = this.profileBars.bars(this.symbol(), ltf, from, to);
    if (!lower.length) return { bars: [...bars], lowerMs: 0 };
    const ltfMs = resolutionMs(ltf) ?? 0;
    if (id === 'tpo') return { bars: lower, lowerMs: ltfMs };
    const head = bars.filter((b) => b.time + chartMs <= lower[0].time);
    return { bars: [...head, ...withChartTail(lower, bars)], lowerMs: ltfMs };
  }

  /** UTC ms → x of the chart bar holding it; null before the first bar. */
  private readonly utcToBarX = (ms: number): number | null => {
    const utc = this.plottedUtc;
    if (!utc.length || ms < utc[0].time) return null;
    let lo = 0;
    let hi = utc.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (utc[mid].time <= ms) lo = mid;
      else hi = mid - 1;
    }
    const x = this.chart?.timeScale().timeToCoordinate(asTime(this.plotted[lo].time));
    return x === null || x === undefined ? null : Number(x);
  };

  /** The visible-range profile follows pans; debounced like the analysis overlays. */
  private profileTimer: ReturnType<typeof setTimeout> | null = null;
  private scheduleVisibleProfiles(): void {
    if (!this.indicators().some((a) => a.visible && a.defId === 'profile:vp-visible')) return;
    if (this.profileTimer !== null) clearTimeout(this.profileTimer);
    this.profileTimer = setTimeout(() => {
      this.profileTimer = null;
      this.applyProfiles(this.indicators());
    }, 120);
  }

  private createIndicatorSeries(
    item: ActiveIndicator,
    def: IndicatorDef,
    inPane?: number,
  ): IndicatorSeries | null {
    const chart = this.chart;
    if (!chart) return null;
    // Overlays live on the price pane (0); everything else gets its own pane, which is what makes RSI and MACD
    // behave like TradingView studies rather than lines squashed onto the price scale. A study on another study's
    // plot draws in that study's pane (an SMA of RSI under the RSI), on its scale ({@link studyPlace}).
    // Made again in place: the pane it was in.
    const place = this.studyPlace(item, def);
    const host = place.host ? this.indicatorSeries.find((s) => s.uid === place.host) : undefined;
    const hostPane = inPane ?? (host ? this.paneIndexOf(host) : undefined);
    const overlay = hostPane !== undefined ? hostPane === 0 : place.overlay;
    const paneIndex = hostPane ?? (overlay ? 0 : chart.panes().length);
    // An overlay shares the price scale; without the symbol's precision the axis
    // falls back to the library default of 2 decimals (1.14 for EURUSD).
    const overlayFormat = overlay
      ? {
          priceFormat: {
            type: 'price' as const,
            precision: this.precision(),
            minMove: this.minMove(),
          },
        }
      : {};

    // The Style tab's overrides; a plot switched off is not drawn at all (DR-I4).
    const plots = def.plots.map((p) => effectivePlot(p, item.style)).filter((p) => p.visible);
    const series = plots.map((plot): IndicatorPlotSeries => {
      const markers = plot.kind === 'markers';
      // A dot per value, never a line (Parabolic SAR — a joined line drew a vertical stroke at each flip).
      const points = plot.kind === 'points';
      const api =
        plot.kind === 'histogram'
          ? chart.addSeries(
              HistogramSeries,
              {
                color: plot.color,
                ...(overlay && this.displayData()
                  ? { autoscaleInfoProvider: this.fitOverlay }
                  : {}),
                priceFormat: { type: 'price', precision: 5, minMove: 0.00001 },
                // TradingView's indicator defaults: the last value as a chip on the pane's scale, no price line.
                lastValueVisible: true,
                priceLineVisible: false,
              },
              paneIndex,
            )
          : chart.addSeries(
              LineSeries,
              {
                color: plot.color,
                ...(overlay && this.displayData()
                  ? { autoscaleInfoProvider: this.fitOverlay }
                  : {}),
                // TradingView draws built-in indicator lines 1px unless the study says otherwise.
                lineWidth: (plot.lineWidth ?? 1) as DeepPartial<1 | 2 | 3 | 4>,
                priceLineVisible: false,
                // Every plot's last value sits on its pane's scale (MACD: Hist, MACD and Signal), as on TradingView.
                lastValueVisible: !markers,
                // A markers plot draws only its shapes: the series carries the values (for the
                // legend and the autoscale) with no line of its own (DR-17).
                ...(markers ? { lineVisible: false, crosshairMarkerVisible: false } : {}),
                ...(points
                  ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2 }
                  : {}),
                ...overlayFormat,
                // On the price's own scale, whichever side it sits on.
                ...(overlay ? { priceScaleId: this.scaleSide() } : {}),
              },
              paneIndex,
            );
      return {
        key: plot.key,
        api: api as ISeriesApi<'Line' | 'Histogram'>,
        color: plot.color,
        title: plot.title,
        gaps: markers || points ? 'break' : (plot.gaps ?? 'join'),
        markers:
          markers && plot.marker
            ? {
                api: createSeriesMarkers(api, [], {
                  autoScale: !overlay || !this.displayData() || this.displayData()?.fit === 'all',
                }),
                spec: plot.marker,
                last: '',
              }
            : null,
        sync: new SeriesSync<ValueRow>(api as unknown as SyncTarget<ValueRow>, sameValueRow),
        values: [],
        ...(plot.colorBy && plot.kind !== 'markers' ? { colorBy: plot.colorBy } : {}),
      };
    });

    // Reference levels (RSI 30/70, MACD zero) as price lines on the first plot — the Style tab's when it has any.
    const levels = (item.style?.levels ?? def.levels ?? []).filter(
      (l) => (l as { visible?: boolean }).visible !== false,
    );
    if (levels.length && series.length) {
      for (const level of levels) {
        series[0].api.createPriceLine({
          price: level.value,
          color: level.color,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: '',
        });
      }
    }

    // The band / cloud, when both of its plots are drawn and the Style tab has not switched it off.
    let fill: FillPrimitive | null = null;
    const shown = new Set(series.map((s) => s.key));
    if (
      series.length &&
      item.style?.fill !== false &&
      def.fills?.some((f) => shown.has(f.a) && shown.has(f.b))
    ) {
      const first = series[0].api;
      fill = new FillPrimitive(
        () => first as unknown as ISeriesApi<SeriesType>,
        (t) => {
          const x = this.chart?.timeScale().timeToCoordinate(t as Time);
          return x === null || x === undefined ? null : Number(x);
        },
      );
      first.attachPrimitive(fill);
    }

    const entry: IndicatorSeries = {
      uid: item.uid,
      paramsKey: JSON.stringify(item.params),
      placeKey: this.placeKeyOf(item, def),
      styleKey: this.styleKeyOf(item, def),
      paintKey: this.paintKeyOf(item, def),
      overlay,
      series,
      fill,
    };
    this.indicatorSeries.push(entry);
    return entry;
  }

  private removeIndicatorSeries(held: IndicatorSeries): void {
    if (!this.chart) return;
    try {
      if (held.fill) held.series[0]?.api.detachPrimitive(held.fill);
    } catch {
      // Went with its series.
    }
    for (const s of held.series) {
      try {
        s.markers?.api.detach();
        this.chart.removeSeries(s.api);
      } catch {
        // Series already detached with its pane; nothing to undo.
      }
    }
    this.indicatorSeries = this.indicatorSeries.filter((s) => s !== held);
  }

  /**
   * Build the legend for the bar under the crosshair, or for the last bar when the pointer is away —
   * which is what TradingView shows at rest. After a tick it re-reads the bar the pointer still
   * rests on ({@link crosshairTime}); it used to jump back to the newest bar every second (CC-04).
   */
  private emitLegend(): void {
    const bars = this.plotted;
    const under = this.crosshairTime === null ? -1 : indexAtTime(bars, this.crosshairTime * 1000);
    const index = under >= 0 ? under : bars.length - 1;
    const value = cutValue(this.informationCut(), this.plottedUtc[index]?.time, bars[index]);
    const gap = this.linkedUtc !== null && this.crosshairTime === null;
    if (gap || bars.length === 0 || !value.shown) {
      if (gap || !isLive(this.informationCut())) this.dataWindow.set([]);
      this.emitSnapshot({
        time: null,
        open: null,
        high: null,
        low: null,
        close: null,
        volume: null,
        changePct: null,
        indicators: [],
      });
      return;
    }

    const bar = value.value;
    const prev = index > 0 ? bars[index - 1] : null;
    const ohlc = this.studyBars();

    const indicators = this.indicators()
      .filter((a) => a.visible)
      .map((item) => {
        const def = indicatorById(item.defId);
        if (!def) return null;
        const computed = this.computeFor(item, def, ohlc);
        return {
          uid: item.uid,
          label: indicatorLabel(def, item.params),
          values: def.plots.map((plot) => ({
            title: plot.title,
            value: computed[plot.key]?.[index] ?? null,
            color: plot.color,
          })),
          digits: this.indicatorSeries.find((x) => x.uid === item.uid)?.digits ?? null,
        };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);

    const tradingDate = this.tradingDateAt(Math.floor(bar.time / 1000));
    this.emitSnapshot({
      time: bar.time,
      dateLabel: tradingDate === null ? null : formatTradingDate(tradingDate, this.resolution()),
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
      change: prev ? bar.close - prev.close : null,
      changePct: prev && prev.close !== 0 ? ((bar.close - prev.close) / prev.close) * 100 : null,
      indicators,
    });
    if (this.dataWindowOpen()) this.fillDataWindow(index);
  }

  // ── Data window (CC-I6) ──────────────────────────────────────────────────

  /** Every value at the crosshair, section by section, in the order the providers registered. */
  readonly dataWindow = signal<DataWindowSection[]>([]);
  private readonly valueProviders = new ValueProviders();

  /**
   * List `provider`'s sections in the data window under `id`, after the chart's own (the bar, the
   * studies); registering an id again replaces it. Returns the function that takes it out again.
   * This is how the scripts' plots reach the data window.
   */
  registerValueProvider(id: string, provider: ValueProvider): () => void {
    return this.valueProviders.register(id, provider);
  }

  private fillDataWindow(index: number): void {
    const bar = this.plotted[index];
    this.dataWindow.set(
      bar
        ? this.valueProviders.collect({
            index,
            bar,
            utcTime: this.plottedUtc[index]?.time ?? bar.time,
            precision: this.precision(),
          })
        : [],
    );
  }

  /** The bar itself: its date, prices, change and volume. */
  private readonly barValues: ValueProvider = ({ index, bar, utcTime, precision }) => {
    const prev = index > 0 ? this.plotted[index - 1] : null;
    const change = prev ? bar.close - prev.close : null;
    const pct = prev && prev.close !== 0 ? ((bar.close - prev.close) / prev.close) * 100 : null;
    const tradingDate = this.tradingDateAt(Math.floor(bar.time / 1000));
    const when =
      tradingDate === null
        ? formatEventTime(utcTime, Math.round(this.timezoneShiftMs(utcTime) / 60_000))
        : formatTradingDate(tradingDate, this.resolution());
    const price = (v: number) => v.toFixed(precision);
    return [
      {
        id: 'bar',
        title: this.symbol() || 'Bar',
        rows: [
          { label: tradingDate === null ? 'Time' : 'Date', value: when },
          { label: 'Open', value: price(bar.open) },
          { label: 'High', value: price(bar.high) },
          { label: 'Low', value: price(bar.low) },
          { label: 'Close', value: price(bar.close) },
          {
            label: 'Change',
            value: changeText(change, pct, this.unitSize(), precision, this.facts()) ?? '—',
          },
          { label: 'Volume', value: formatVolume(bar.volume) },
        ],
      },
    ];
  };

  /** Each visible study's plots at the bar. */
  private readonly studyValues: ValueProvider = ({ index, precision }) => {
    const ohlc = this.studyBars();
    const out: DataWindowSection[] = [];
    for (const item of this.indicators()) {
      if (!item.visible) continue;
      const def = indicatorById(item.defId);
      if (!def) continue;
      const computed = this.computeFor(item, def, ohlc);
      out.push({
        id: `study:${item.uid}`,
        title: indicatorLabel(def, item.params),
        rows: def.plots.map((plot) => ({
          label: plot.title,
          value: formatStudyValue(computed[plot.key]?.[index], def.target === 'overlay', precision),
          color: plot.color,
          raw: computed[plot.key]?.[index] ?? null,
        })),
      });
    }
    return out;
  };

  private emitSnapshot(snap: LegendSnapshot): void {
    this.lastSnapshot = snap;
    this.legend.emit(snap);
    if (this.holding) this.renderHoldTip();
  }
}

/** A marker pinned to a bar — trade signals, fills, economic events. */
export interface ChartMarker {
  /** Unprojected source metadata for inspection. The legacy renderer ignores it. */
  recordId?: string | number;
  sourceTime?: number;
  time: number;
  position: 'aboveBar' | 'belowBar' | 'inBar';
  shape: 'circle' | 'square' | 'arrowUp' | 'arrowDown';
  color: string;
  text: string;
  /**
   * Pin the marker to this price instead of the bar's high / low (2026-12-03: a paper fill drawn at its fill price,
   * not above or below the candle): aboveBar → just above the price, belowBar → just below, inBar → on it.
   */
  price?: number;
}
