import { SavedScriptEntries } from './saved-script-entries';
import { MainScriptAttachments, type MainScript } from './main-script-attachments';
import {
  admits,
  cutBars,
  cutContext,
  cutInstant,
  cutPreamble,
  cutRecords,
  isLive,
  LIVE_CUT,
  ownBarEnd,
} from '../../replay/cut/information-cut';
import {
  inspectorRecordsAt,
  lastPineClose,
  replayTradesAt,
  runKnownAt,
} from '../../replay/cut/chart-projections';
import { passesImpact } from '../../overlays/chart-events';
import type { ChartDisplayData } from '../../display/chart-display-layer';
import { chartRecords } from '../../display/inspector/chart-records';
import type { InspectorRecord } from '../../display/inspector/inspector-model';
import { TradeInspectorComponent } from '../../display/trade-inspector/trade-inspector.component';
import { CHART_LAB_FLAG } from '../../lab/chart-lab.contracts';
import { ChartLabPanelComponent } from '../../lab/chart-lab-panel.component';
import { chartLabPort } from '../../lab/chart-lab-port';
import { subjectFromRecord } from '../../display/trade-inspector/trade-inspector-subject';
import { tradeInspectorSelection } from '../../display/trade-inspector/trade-inspector-selection';
import { testerTradeFacts } from '../../scripts/trade-detail';
import { RecentDrawingTools } from '../../drawings/search/recent-tools.service';
import { UndoListComponent } from '../../workspace/undo-list/undo-list.component';
import { ModePickerComponent } from '../../workspace/modes/mode-picker.component';
import { ModeStore } from '../../workspace/modes/mode-store.service';
import { ChartLayoutsService, type ChartLayoutDto } from '@core/services/chart-layouts.service';
import { LayoutPreviewComponent } from '../../workspace/layout-versions/layout-preview.component';
import {
  LayoutPreviewLoader,
  type LayoutPreview,
} from '../../workspace/layout-versions/layout-preview';
import { FocusSession } from '../../workspace/modes/focus-session';
import { nextScriptAttachment, type SavedSource } from '../../scripts/script-attachment';
import { ChartShell } from '../../workspace/modes/chart-shell';
import { WorkspaceStripComponent } from '../../workspace/modes/workspace-strip.component';
import { WorkspaceResizerComponent } from '../../workspace/modes/workspace-resizer.component';
import { identityChips } from '../../workspace/modes/immersive-workspace';
import { applyMode, diffMode, type ModeTarget } from '../../workspace/modes/chart-mode';
import { LayoutConflictComponent } from '../../workspace/layout-versions/layout-conflict.component';
import {
  chartScriptRevisionReader,
  strategyRevisionReader,
  repaintJump,
  errorJump,
  outputSources,
  sourceDigest,
  sourceIdentity,
} from '../../scripts/diagnostics';
import { askName, confirmDelete } from '../../dialog/chart-dialogs';
import { candleDenial } from '../../datafeed/candle-access';
import { RequestSequencer } from '../../datafeed/quality/request-sequencer';
import { dataQuality, type DataQuality } from '../../datafeed/quality/data-quality';
import { knownDailyBreakFor, MissingIntervalsMemo } from '../../datafeed/quality/missing-intervals';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { ExposureStripComponent } from '../../display/exposure/exposure-strip.component';
import { externalExposureFor } from '../../display/exposure/external-exposure.service';
import { exposureSummary, type ExposureSummary } from '../../display/exposure/exposure-model';
import { strategyCatalogueFor } from '../../display/strategy-filter/strategy-catalogue';
import {
  PAPER_CAP,
  strategyCandidates,
  strategyChip,
} from '../../display/strategy-filter/strategy-filter';
import { withGroupVisible } from '../../overlays/layer-groups';
import type { FitMode } from '../../display/display-state';
import { ClickBoundaryDirective } from '@shared/directives/click-boundary.directive';
import { consolidatedId, isConsolidatedId, type MdSource } from '@core/realtime/marketdata.types';
import {
  ChangeDetectionStrategy,
  afterNextRender,
  Injector,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  forwardRef,
  inject,
  isDevMode,
  signal,
  linkedSignal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, type ParamMap } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import {
  clampSize,
  loadDockLayout,
  saveDockLayout,
  type DockLayout,
  type DockMode,
} from './dock-layout';
import { CurrencyPairsService } from '@core/services/currency-pairs.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import type { CurrencyPairDto } from '@core/api/api.types';
import { CandleFeedService, type Bar } from '../../datafeed/candle-feed.service';
import { barCloseMs, sameSeries, type SeriesId } from '../../scripts/live-bar';
import { ThemeService } from '@core/theme/theme.service';

import {
  SUPPORTED_RESOLUTIONS,
  formatResolution,
  isSessionResolution,
  isSupportedResolution,
  parseInterval,
  resolutionMs,
  type TvResolution,
} from '../../datafeed/resolution';
import { currentDayBars, isCurrentPeriod } from '../../datafeed/session-bars';
import { TradingCalendar, type SessionSpec } from '../../datafeed/session-calendar';
import {
  quoteClientMs,
  tickPrice,
  tickRange,
  tickTimeMs,
  type PriceTick,
} from '../../datafeed/live-tick';
import { FeedAgeClock } from '../../datafeed/feed-age';
import { ServerClock } from '@core/time/server-clock';
import { tradingDateLabel } from '../../chart/trading-date';
import { priceScaleFor } from '../../datafeed/symbol-info';
import {
  decimalsOfPrices,
  instrumentFacts,
  sameFacts,
  type InstrumentFacts,
} from '../../datafeed/instrument-facts';
import { InstrumentsService } from '@core/instruments/instruments.service';
import { venueInstrumentFor } from '@features/venues/venues.logic';
import type { InstrumentDto } from '@core/instruments/instrument.types';
import { InstrumentIconComponent } from '../../watchlist/instrument-icon.component';
import { changeText, formatVolume } from '../../chart/legend-format';
import { StrategiesService } from '@core/services/strategies.service';
import { ChartIconComponent } from '../../icons/chart-icon.component';
import { DrawingToolbarComponent } from '../../drawings/ui/drawing-toolbar.component';
import type { ZOrderOp } from '../../drawings/drawing-ops';
import {
  WatchlistPanelComponent,
  type WatchHeadline,
} from '../../watchlist/watchlist-panel.component';
import { TechnicalsViewComponent } from '../../panels/technicals-view.component';
import { SeasonalsViewComponent } from '../../panels/seasonals-view.component';
import { NewsAnalysisModalComponent } from '../../panels/news-analysis-modal.component';
import type { StudyRef } from '../../panels/technicals';
import { IndicatorsDialogComponent } from '../../dialog/indicators-dialog.component';
import type { DialogItem, DialogTab } from '../../dialog/dialog-items';
import { studyDefaults, studyDialogItems, studyKind, studyLabel, studyMeta } from '../../studies';
import { FxFundamentalsService } from '../../panels/fx-fundamentals.service';
import { DailyBarsService } from '../../panels/daily-bars.service';
import type { ChartViewState } from '../../chart/chart-host.component';
import { ChartFundamentalsLoader } from './chart-fundamentals-loader';
import {
  auditTime,
  defaultIfEmpty,
  EMPTY,
  filter,
  finalize,
  map,
  merge,
  take,
  type Observable,
  Subscription,
} from 'rxjs';
import {
  ChartScriptService,
  editorRunKey,
  savedScriptId,
  startingValues,
  type ChartScriptCatalog,
  type ChartScriptItem,
  type SavedChartScript,
} from '../../scripts/chart-script.service';
import type { ScriptChip } from '../../scripts/script-chip.component';
import {
  displayOverrides,
  resolveDisplay,
  styleOutputsOf,
  type ScriptDisplaySettings,
} from '../../scripts/script-display';
import { scriptRenderModel } from '../../scripts/script-model-cache';

import { ScriptingRealtimeService } from '@core/realtime/scripting-realtime.service';
import {
  changedScriptKey,
  refreshedItem,
  savedIdOfKey,
  type ChartScriptChanged,
  type LatestChartScript,
} from '../../scripts/script-changes';
import { ScriptingService, toScriptingError } from '@core/services/scripting.service';
import type { ScriptSessionFrame, StrategyScriptRevisionField } from '@core/api/scripting.types';
import {
  ChartScriptAlertFormComponent,
  type ScriptAlertTarget,
} from '../../alerts/chart-script-alert-form.component';
import type { ChartScriptAlertDto } from '../../alerts/chart-script-alerts.types';
import {
  ScriptSettingsDialogComponent,
  type InputPick,
} from '../../scripts/script-settings-dialog.component';
import { ChartBottomBarComponent } from './chart-bottom-bar.component';
import type { ChartScriptResult, ChartTrade } from '../../scripts/chart-script.model';
import { tradeWindow } from '../../scripts/trade-detail';
import { chartPineAdapter } from '../../scripts/chart-pine-adapter';
import {
  detectScriptKind,
  runTimeframeFor,
  scriptBasisOf,
  type ScriptBasis,
} from '../../scripts/chart-script.model';
import {
  pineAssistCommands,
  pineEditorFacts,
  type PineEditorAdapter,
} from '@shared/pine-assist/pine-assist';
import { firstValueFrom } from 'rxjs';
import { MarketDataService } from '@core/services/market-data.service';
import { AssistantDockService } from '@core/assistant/assistant-dock.service';
import type { ScriptInputValues } from '@core/api/scripting.types';
import { parseSavedInputs, sameInputValues } from '@features/scripting/pine/pine-inputs';
import { ScriptSettings } from '../../scripts/script-settings';
import {
  StrategyTesterPanelComponent,
  type TradeReveal,
} from '../../scripts/strategy-tester-panel.component';
import {
  ScriptLogsPanelComponent,
  type LogsRunRequest,
} from '../../scripts/script-logs-panel.component';
import { backtestTimeframeOf, type DeepBacktestTarget } from '../../scripts/tester-trades';
import { UndoNoticeComponent } from '../../scripts/undo-notice.component';

import {
  REPLAY_AHEAD,
  chartScriptLayers,
  hiddenOnTimeframe,
  replayLag,
  sameLayers,
  type ChartScriptLayer,
} from '../../scripts/script-layers';
import { inputsSummary, type ScriptAction } from '../../scripts/script-status';
import {
  ScriptEditorPanelComponent,
  type ScriptEditorSubmit,
} from '../../scripts/script-editor-panel.component';
import { INDICATORS, indicatorById } from '../../indicators/registry';
import {
  ChartHostComponent,
  type ActiveIndicator,
  type ChartStyle,
  type LegendSnapshot,
  type ScaleMode,
} from '../../chart/chart-host.component';
import { DrawingStore } from '../../drawings/drawing-store.service';
import { PositionsService } from '@core/services/positions.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { ChartEventsService } from '../../overlays/chart-events.service';
import { ChartEventsState } from './chart-events-state';
import { ChartAlertsService } from '../../alerts/chart-alerts.service';
import { MarketPanesService } from '../../panels/market-panes.service';
import { volumeStudyNote } from '../../indicators/volume-labels';
import {
  exchangeSessionsNote,
  exchangeSessionsOf,
  type ExchangeSessions,
} from '../../indicators/exchange-sessions';
import { ChartAlertFormComponent } from '../../alerts/chart-alert-form.component';
import { ChartAlertManagerComponent } from '../../alerts/chart-alert-manager.component';
import { ObjectTreeComponent } from '../../drawings/ui/object-tree.component';
import {
  StudySettingsDialogComponent,
  type StudyPick,
} from '../../indicators/study-settings-dialog.component';
import { DrawingFavorites } from '../../drawings/drawing-favorites.service';
import { FavoritesBarComponent } from '../../drawings/ui/favorites-bar.component';
import { PatternScorecardDialogComponent } from '../../patterns/scorecard-dialog.component';
import type { CandleTrendFilter } from '../../patterns/candlestick-patterns';
import type { AutoAnalysisSettings } from '../../overlays/auto-analysis';
import { positionAccountFacts, positionOrderPrefill } from '../../drawings/position-link';
import { parseStudyInput, parseStudySource } from '../../indicators/study-settings';
import { ChartAlertsController } from './chart-alerts-controller';
import { OrdersService } from '@core/services/orders.service';
import { MartingaleService } from '@core/services/martingale.service';
import { PaperTradingService } from '@core/services/paper-trading.service';
import { NewsIntelService } from '@core/services/news-intel.service';
import { NotificationService } from '@core/notifications/notification.service';
import { PageContextService } from '@core/assistant/page-context.service';
import { UiCommandService } from '@core/assistant/ui-command.service';
import { chartCommands } from '../../chart-commands';
import {
  profileWithValueArea,
  supportResistance,
  VOLUME_PROFILE_MODES,
  type VolumeProfileMode,
} from '../../overlays/analysis-overlays';
import { marketStructure } from '../../overlays/market-structure';
import type { AlertableLevel } from '../../overlays/overlay-hits';
import { TradeSignalsService } from '@core/services/trade-signals.service';
import {
  closedTradeMarkers,
  paperTradeLines,
  readableTradeLines,
  paperTradeLinks,
  paperTradeMarkers,
  concernsSymbol,
  orderLines,
  positionLines,
  type LiveQuote,
} from '../../overlays/trade-layer';
import type { ChartMarker } from '../../chart/chart-host.component';
import {
  CHART_TIMEZONES,
  timezoneOffsetMinutes,
  ChartLayoutStore,
} from '../../workspace/layout-store.service';
import { ChartWorkspaceSync } from '../../workspace/workspace-sync.service';
import { EconomicEventModalComponent } from '../../panels/economic-event-modal.component';
import { headlineAge, type NewsArticleIngestedPayload } from '../../panels/news-pane';
import { ChartNewsPane } from './chart-news-pane';
import { ReplayController } from '../../replay/replay-controller';
import { ChartDrawingRailComponent } from './chart-drawing-rail.component';
import { ChartPanelStripComponent } from './chart-panel-strip.component';
import { ChartLegendComponent } from './chart-legend.component';
import { ChartIntervalShortcutsDirective } from './chart-interval-shortcuts.directive';
import { ChartToolbarFocusDirective } from './chart-toolbar-focus.directive';
import { ChartToolbarReturnDirective } from './chart-toolbar-return.directive';
import { ChartOverlaysMenuComponent } from './chart-overlays-menu.component';
import { ChartContextMenusComponent } from './chart-context-menus.component';
import { ChartSidePaneComponent } from './chart-side-pane.component';
import { ChartStudiesStripComponent } from './chart-studies-strip.component';
import type { UiCommand } from '@core/assistant/ui-command.types';
import { buildPaletteActions, type PaletteAction } from '../../palette/chart-palette';
import { ChartPaletteComponent } from '../../palette/chart-palette.component';
import {
  comparePanes,
  compareSymbolsOf,
  compareTitle,
  restoredCompare,
  type CompareSeriesSpec,
} from '../../compare/compare-series';
import { CompareDialogComponent } from '../../compare/compare-dialog.component';
import { ownsPanelScript, panelScriptRows, sharedRun } from '../../workspace/chart-panels';
import { restoredAppearance, type ChartAppearance } from '../../chart/appearance';
import {
  recalled,
  rememberSymbol,
  restoredSymbolMemory,
  type SymbolMemory,
} from '../../workspace/symbol-memory';
import {
  ChartSettingsDialogComponent,
  type ChartSettings,
} from '../../chart/chart-settings-dialog.component';
import { ScriptDialogService } from '@features/scripting/shared/script-dialog.service';
import { ChartLayoutActions } from './chart-layout-actions';
import { exportAccessKey, exportSource } from '../../chart/export/export-access';
import { exportFills, type ExportTarget } from '../../chart/export/export-data';
import { ExportReview, type ExportScope } from '../../chart/export/export-review';
import { ExportPreviewComponent } from '../../chart/export/export-preview.component';
import type { UndoableChart } from '../../workspace/undo-history';
import { ReplayScriptSessions } from '../../replay/replay-script-sessions';
import { ScriptingRunService } from '@shared/pine-chart/api/scripting-run.service';

import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import type { ReplayTradeSelection } from '../../replay/replay-navigation';
import { ReplayPanelComponent } from '../../replay/replay-panel.component';
import { ChartPanelsState } from '../../panels/side/chart-panels-state.service';
import type { SidePanel } from '../../panels/side/chart-panels.types';
import { ChartPrefsService } from '../../workspace/chart-prefs.service';
import { ChartTradingComponent } from '../../trading/chart-trading.component';
import { ChartAnalysisComponent } from '../../analysis/chart-analysis.component';
import { ChartTradeTimeline } from './chart-trade-timeline';
import { ScriptStrategyService } from '@features/scripting/api/script-strategy.service';
import type { TicketPrefill } from '../../trading/ticket-model';
import {
  WORKSPACE_VERSION,
  DISPLAY_WORKSPACE_VERSION,
  dockStateOf,
  linkGroupOf,
  migrateWorkspaceState,
  panelStates,
  restoredDock,
  restoredPriceBased,
  restoredScriptItem,
  restoredSync,
  workspaceScriptOf,
  type ChartPanelState,
  type ResolvedChartSync,
  type ChartWorkspaceState,
  type DockView,
  type WorkspaceScript,
} from '../../workspace/workspace-state';
import { drawingTemplates } from '../../drawings/drawing-templates';
import {
  DEFAULT_STYLE,
  TOOLS,
  toolFor,
  type DashStyle,
  type Drawing,
  type DrawingKind,
} from '../../drawings/model';
import { appStorage } from '@core/storage/app-storage';
import { OrderFlowFeed } from '../../orderflow/orderflow-feed';
import { footprintRowChoices } from '../../orderflow/tick-flow';
import { sourceCarries } from '../../orderflow/flow-source';
import type { OrderBookSnapshot } from '../../panels/side/chart-panels.types';
import { bookToSnapshot } from '../../orderflow/stream-depth';
import { footprintRowsFromTape } from '../../replay/tick-replay';
import { MarketDataApiService } from '@core/realtime/marketdata-api.service';
import { replayClipUtc } from '../../orderflow/orderflow-replay';
import { orderFlowCount } from '../../orderflow/orderflow.types';

const PAUSED_PINE = 'Paused; reload to update';
const BEFORE_SAVE = 'Showing the version before the last save.';

function savedSource(
  id: number,
  detail: Observable<LatestChartScript & { id?: number }>,
  fallback: ChartScriptItem['kind'] = 'indicator',
): Observable<SavedSource> {
  return detail.pipe(
    map((dto) => ({
      id: String(dto.id ?? id),
      name: dto.name,
      source: dto.pineSource,
      kind: dto.kind === 'strategy' || dto.kind === 'indicator' ? dto.kind : fallback,
    })),
  );
}

type ScriptDefinition = Pick<ChartScriptRun, 'reader' | 'item' | 'values' | 'display'>;

/** A replaced strategy is outside the live list. Its Undo notice must
 * distinguish no notification from a save missed during a candle outage. */
interface StrategySource {
  grant: object;
  version?: number | null;
}

/** A Pine script's latest run on the chart. */
export interface ChartScriptRun {
  /** In-memory revision of the verified saved text at dispatch. */
  savedVersion?: number;
  item: ChartScriptItem;
  /** Reader at request time. Kept in memory only. */
  reader?: string | null;
  result: ChartScriptResult;
  /**
   * The input overrides the script runs with. Set from its Settings dialog at once, so while a
   * run with new values is in flight they are ahead of `result`; every later run takes them.
   */
  values: ScriptInputValues;
  /** Inputs that produced the result, even while a settings change is pending. */
  landedInputs?: ScriptInputValues;
  /** A null value denotes engine defaults, even if Settings changed during the run. */
  landedProperties?: ChartScriptItem['strategyProperties'] | null;
  /** The series the run was computed over. */
  symbol: string;
  resolution: TvResolution;
  /** Bars this run asked for — history loaded past it triggers a re-run. */
  requestedBars: number;
  /** How it is shown (eye, Style, Visibility): what differs from the defaults; saved with the layout. */
  display?: Partial<ScriptDisplaySettings>;
  /** When this run landed (client ms): how old the chart's run is when a re-run fails. */
  landedAt?: number;
  /** The bars it was computed on (PC-09): Heikin-Ashi or standard; absent = standard. */
  chartType?: ScriptBasis;
  /**
   * The Bar Replay head it was run to — that bar's open, Unix ms (PC-08): its last bar is at or
   * before it. Absent: run to now.
   */
  until?: number;
}

interface StoredVersion {
  id: string | number;
  source?: string;
  revision?: string | null;
  latestVersion?: number | null;
}

/** One of a multi-chart layout's other charts (CC-12, CC-I5). */
export type { ComparePanel } from '../../compare/split-panels.controller';

import {
  RESOLUTION_GROUPS,
  STYLE_GROUPS,
  STYLE_STUDY,
  CHART_STYLES,
  PAGE_BARS,
  MAX_SCRIPT_BARS,
  PAPER_TRADES_REFRESH_MS,
  WATCHLIST_OPEN_KEY,
  DOCK_WIDTH_KEY,
  loadDockWidth,
  loadWatchlistOpen,
  type ToolbarMenu,
  type StyleChoice,
} from './chart-page.config';
import { ChartSessionStore } from './chart-session-store';
import {
  legMinute,
  rejoinMinute,
  type JoinedPrint,
  type RecoveredLegs,
} from '../../datafeed/synthetic-recovery';
import { ChartTimeNavigator } from './chart-time-navigator';
import { ChartOverlaySettings } from './chart-overlay-settings';
import { ChartDrawingTools } from './chart-drawing-tools';
import { ChartDockState } from './chart-dock-state';
import { ChartEditorState } from './chart-editor-state';
import {
  ChartScriptEngine,
  type RunOutcome,
  type ScriptEngineHost,
  type ScriptUpdate,
} from './chart-script-engine';
import { ChartCompareState } from './chart-compare-state';
import { freshRuns, normaliseView, withAlpha } from './chart-page.helpers';
import { MarketSessionService } from '../../datafeed/market-session.service';
import { volumeUnitTag, type VolumeKind } from '../../datafeed/chart-facts';
import { FuturesRollsService } from '../../datafeed/futures-rolls.service';
import { ChartSeriesAdjustments } from './chart-series-adjustments';
import { intervalNote, noDataMessage } from '../../datafeed/data-availability';
import {
  panelCandidates,
  panelLook,
  panelSymbolGroups,
  PANEL_SCALES,
  restoredPanelView,
  type PanelView,
} from '../../compare/split-panels';
import { LinkedPaneStatusComponent } from '../../workspace/linking/linked-pane-status.component';
import type { LinkedDrawings } from '../../workspace/linking/linked-drawings';
import { PanelStateComponent } from '../../compare/panel-state.component';
import {
  SPLIT_LAYOUTS,
  SplitPanelsController,
  type ComparePanel,
  type SplitLayoutId,
} from '../../compare/split-panels.controller';
import { ChartAnnouncer } from './chart-announcer';
import { TradeLayersLoader } from './trade-layers-loader';
import { ChartScheduler, browserSchedulerEnv } from './chart-scheduler';
import { ChartCatchUp, browserCatchUpEnv, type CatchUpReason } from './chart-catch-up';
import { SecondaryRecovery } from '../../datafeed/secondary-recovery';
import {
  ASSET_CLASS_NAME,
  AssetClassDefaultsService,
  defaultOnSwitch,
} from '../../workspace/asset-class-defaults';
import {
  parseSynthetic,
  syntheticNotice,
  syntheticSymbol,
  syntheticTitle,
  SyntheticTicks,
  type SyntheticSpec,
} from '../../compare/synthetic';
import { ChartSymbolSearch } from './chart-symbol-search';
import { ChartLinkedCharts } from './chart-linked-charts';
import { ChartUndoController } from './chart-undo-controller';
import { ChartKeyboard, type ChartKeyboardDeps } from './chart-keyboard';
import { marketView, type MarketView } from '../../datafeed/market-status';
import {
  instrumentDescription,
  instrumentKindLabel,
  symbolChips,
  type SymbolChip,
} from '../../datafeed/symbol-chips';

/** Re-exported for existing importers; the function lives in chart-page.helpers.ts. */
export { normaliseView };

@Component({
  selector: 'app-chart-analysis-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ClickBoundaryDirective,
    TradeInspectorComponent,
    ChartLabPanelComponent,
    UndoListComponent,
    ModePickerComponent,
    LayoutPreviewComponent,
    WorkspaceStripComponent,
    WorkspaceResizerComponent,
    LayoutConflictComponent,
    ExportPreviewComponent,
    FormsModule,
    PanelStateComponent,
    LinkedPaneStatusComponent,
    InstrumentIconComponent,
    DecimalPipe,
    NgTemplateOutlet,
    ModalA11yDirective,
    ChartHostComponent,
    ChartTradingComponent,
    ChartAnalysisComponent,
    IndicatorsDialogComponent,
    ChartIconComponent,
    DrawingToolbarComponent,
    WatchlistPanelComponent,
    StrategyTesterPanelComponent,
    ScriptLogsPanelComponent,
    ScriptEditorPanelComponent,
    ScriptSettingsDialogComponent,
    ChartBottomBarComponent,
    TechnicalsViewComponent,
    SeasonalsViewComponent,
    NewsAnalysisModalComponent,
    EconomicEventModalComponent,
    UndoNoticeComponent,
    ChartAlertFormComponent,
    ChartAlertManagerComponent,
    ObjectTreeComponent,
    StudySettingsDialogComponent,
    FavoritesBarComponent,
    PatternScorecardDialogComponent,
    ChartScriptAlertFormComponent,
    ReplayPanelComponent,
    ChartSettingsDialogComponent,
    ChartPaletteComponent,
    CompareDialogComponent,
    ChartOverlaysMenuComponent,
    ChartIntervalShortcutsDirective,
    ChartToolbarFocusDirective,
    ChartToolbarReturnDirective,
    ExposureStripComponent,
    ChartDrawingRailComponent,
    ChartPanelStripComponent,
    ChartLegendComponent,
    ChartContextMenusComponent,
    ChartSidePaneComponent,
    ChartStudiesStripComponent,
  ],
  // The template's sections (rail, strip, legend, menus, side pane, studies) render this page's state.
  // US02: each template section gets its slice of the page, not the page.
  providers: [
    // US02b: the main series, for the sections that show it.
    {
      provide: ChartSessionStore,
      useFactory: (page: ChartAnalysisPageComponent) => page.session,
      deps: [forwardRef(() => ChartAnalysisPageComponent)],
    },
    {
      provide: ChartOverlaySettings,
      useFactory: (page: ChartAnalysisPageComponent) => page.overlaySettings,
      deps: [forwardRef(() => ChartAnalysisPageComponent)],
    },
    {
      provide: ChartDrawingTools,
      useFactory: (page: ChartAnalysisPageComponent) => page.drawingTools,
      deps: [forwardRef(() => ChartAnalysisPageComponent)],
    },
  ],
  templateUrl: './chart-analysis-page.component.html',
  styleUrl: './chart-analysis-page.component.scss',
  host: {
    '(keydown)': 'keyboard.onKeydown($event)',
    '(document:click)': 'closeRailFlyout()',
    tabindex: '0',
    // The shell gives a fill-height page the height its breadcrumbs leave (LayoutComponent).
    class: 'fill-height',
  },
})
export class ChartAnalysisPageComponent {
  readonly readability = inject(FeatureFlagsService).isOn('chart-readability');
  /** P2 (plan docs/chart-impl/P2-PLAN.md): the laboratory entry point, behind `chart-lab` (default off). */
  readonly chartLab = inject(FeatureFlagsService).isOn(CHART_LAB_FLAG);
  /** P2: the page as the lab tabs see it — reads and `goTo` only (`lab/chart-lab-port.ts`). */
  readonly labPort = this.createLabPort();
  private createLabPort() {
    return chartLabPort({
      host: () => this.host(),
      symbol: () => this.symbol(),
      resolution: () => this.resolution(),
      timezone: () => this.timezone(),
      replayHeadMs: () => {
        if (!this.replayActive()) return null;
        const closed = this.replayHead();
        if (!this.readability || closed !== null) return closed;
        // The port takes an inclusive instant and treats null as live.
        // With no candles or tick clock, admit nothing. Its refusal
        // formats a UTC date, so use the earliest representable Date.
        return this.replay.tickHead() ?? -8_640_000_000_000_000;
      },
      isolatedStrategyIds: () => this.overlaySettings.paperStrategyIds(),
      selectSymbol: (s) => this.selectSymbol(s),
      selectResolution: (r) => this.selectResolution(r),
    });
  }

  /** Editor and Tester jumps need a closed bar. Null disables their limit. */
  replayBarLimitMs(): number | null {
    const head = this.replayHead();
    return this.readability && this.replayActive() ? (head ?? Number.MIN_SAFE_INTEGER) : head;
  }

  /** One exclusive UTC boundary, including within a forming bar. Legacy paths keep their old cuts. */
  readonly informationCut = computed(() => (this.readability ? this.replay.cut() : LIVE_CUT));
  readonly replayLimited = computed(() => !isLive(this.informationCut()));
  readonly replayPreamble = computed(() => cutPreamble(this.informationCut()));
  readonly observedBars = computed(() =>
    this.replayLimited()
      ? cutContext(this.informationCut(), this.displayBars(), (b) => b.time)
      : this.bars(),
  );
  private readonly observedTrades = computed(() =>
    replayTradesAt(this.informationCut(), this.replay.trades()),
  );
  private knownRun(result: ChartScriptResult, series?: SeriesId): boolean {
    if (!this.replayLimited()) return true;
    const held = this.session.barsFor();
    if (!held || (series && !sameSeries(held, series))) return false;
    return runKnownAt(
      this.informationCut(),
      result,
      this.replayHead(),
      lastPineClose(result, this.session.bars(), held.resolution),
    );
  }
  private closedBars(bars: Bar[], resolution: string, symbol: string): Bar[] {
    const step = resolutionMs(resolution) ?? NaN;
    const cut = this.informationCut();
    return cutBars(cut, bars, (b) => {
      const end = ownBarEnd(b, step);
      if (end <= cut.until || b.closeTime !== undefined || isSessionResolution(resolution))
        return end;
      // An exchange may close partway through a stored hour. Only its
      // own calendar can shorten the bar, never a future bar's open.
      const grid = this.feed.gridOf(symbol);
      const session = grid.kind === 'session' ? grid.calendar.periodAt(b.time) : null;
      return session ? Math.min(end, session.close) : end;
    });
  }
  /** P1-LINK trade-target guard (own flag, default off): the order ticket trades only from the selected main chart. */
  readonly linkTradeGuard = inject(FeatureFlagsService).isOn('chart-link-trade-guard');
  private readonly displayAuth = inject(AuthService);
  private readonly pairs = inject(CurrencyPairsService);
  /** The instrument catalogue (multi-asset WS7): the symbol search lists every asset class it holds. */
  private readonly instruments = inject(InstrumentsService);
  private readonly feed = inject(CandleFeedService);
  private readonly realtime = inject(RealtimeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pageContext = inject(PageContextService);
  private readonly uiCommands = inject(UiCommandService);
  private readonly chartScripts = inject(ChartScriptService);
  private readonly theme = inject(ThemeService);
  /** b9-maint: the fundamental studies' panes ({@link ChartFundamentalsLoader}). */
  private readonly fundamentalPanes = new ChartFundamentalsLoader({
    paneScope: () => this.paneScope(),
    bars: () => this.bars(),
    scriptError: () => this.scriptError,
    fundamentals: inject(FxFundamentalsService),
    dailyBars: inject(DailyBarsService),
    marketPanes: inject(MarketPanesService),
    destroyRef: this.destroyRef,
  });
  /**
   * The engine's clock, for "is the newest bar's period still open" on the session grid: its
   * periods' opens and closes are the engine's instants, and a browser clock a few seconds off would
   * roll a bar early or late (the countdown reads the same clock).
   */
  private readonly serverClock = inject(ServerClock);
  private readonly mdApi = inject(MarketDataApiService);
  /** PC-I1: warm sessions' frames (`/api/hubs/scripting`), and their resync and end calls. */
  private readonly scriptHub = inject(ScriptingRealtimeService);
  private readonly scriptingApi = inject(ScriptingService);

  /** Fetched FX-fundamental series, keyed by the study's uid. */
  readonly externalPanes = this.fundamentalPanes.panes;

  private readonly drawingRail = viewChild(ChartDrawingRailComponent);
  private readonly host = viewChild<ChartHostComponent>('host');

  readonly resolutions = SUPPORTED_RESOLUTIONS;
  /** The catalogue row of `symbol` (C2), or null while unknown / not in the master. */
  private catalogueRow(symbol: string): InstrumentDto | null {
    return this.instruments.lookupState(symbol) === 'found' ? this.instruments.get(symbol) : null;
  }
  /** UD10: the interval menu's note for `resolution` on this symbol — "no data yet", "no stored bars" — or null. */
  intervalNote(resolution: TvResolution): string | null {
    const symbol = this.symbol();
    return intervalNote({
      instrument: this.catalogueRow(symbol),
      firstBarMs: this.feed.firstBarOf(symbol, resolution),
    });
  }
  readonly resolutionLabel = (r: TvResolution) => formatResolution(r);
  readonly chartStyles = CHART_STYLES;
  readonly chartStyleGroups = STYLE_GROUPS;
  readonly resolutionGroups = RESOLUTION_GROUPS;

  /** One open toolbar menu at a time, as in TradingView. */
  readonly openMenu = signal<ToolbarMenu | null>(null);

  // ── Intervals (CC-I8) ────────────────────────────────────────────────────

  /** Starred intervals, shown as buttons beside the interval menu (synced chart preference). */
  readonly favouriteIntervals = signal<TvResolution[]>(
    readPref<TvResolution[]>('favouriteIntervals', []),
  );
  isFavourite(r: TvResolution): boolean {
    return this.favouriteIntervals().includes(r);
  }
  toggleFavourite(r: TvResolution, ev: Event): void {
    ev.stopPropagation();
    const order = (x: TvResolution) => resolutionMs(x) ?? Number.MAX_SAFE_INTEGER;
    const next = this.isFavourite(r)
      ? this.favouriteIntervals().filter((x) => x !== r)
      : [...this.favouriteIntervals(), r].sort((a, b) => order(a) - order(b));
    this.favouriteIntervals.set(next);
    writePref('favouriteIntervals', next);
  }

  /** The interval being typed (TradingView's "change interval": type 45, 3h, 2D on the chart). */
  readonly intervalDraft = signal('');
  readonly intervalError = signal<string | null>(null);
  private readonly intervalInput = viewChild<ElementRef<HTMLInputElement>>('intervalInput');

  /** Apply the typed interval: any the engine can lay out, not only the menu's. */
  submitInterval(): void {
    const parsed = parseInterval(this.intervalDraft());
    if (typeof parsed === 'string') {
      this.intervalDraft.set('');
      this.intervalError.set(null);
      this.openMenu.set(null);
      this.selectResolution(parsed);
      return;
    }
    this.intervalError.set(parsed?.error ?? 'Not an interval: try 45, 3h, 2D or 1W.');
  }

  /** A digit typed on the chart opens the interval box with it, as on TradingView. */
  private openIntervalBox(first: string): void {
    this.intervalDraft.set(first);
    this.intervalError.set(null);
    this.openMenu.set('interval');
    setTimeout(() => {
      const el = this.intervalInput()?.nativeElement;
      el?.focus();
      el?.setSelectionRange(first.length, first.length);
    });
  }
  toggleMenu(menu: ToolbarMenu, ev: Event): void {
    ev.stopPropagation();
    this.layoutMenuOpen.set(false);
    this.symbolMenuOpen.set(false);
    this.openMenu.set(this.openMenu() === menu ? null : menu);
  }

  /** The symbol search and the layouts menu: one toolbar menu open at a time, as with {@link toggleMenu}. */
  toggleSymbolMenu(ev: Event): void {
    ev.stopPropagation();
    const open = !this.symbolMenuOpen();
    this.closeRailFlyout();
    this.symbolMenuOpen.set(open);
  }

  toggleLayoutMenu(ev: Event): void {
    ev.stopPropagation();
    const open = !this.layoutMenuOpen();
    this.closeRailFlyout();
    if (this.readability) this.preview.set(null);
    this.layoutMenuOpen.set(open);
  }

  readonly styleLabel = computed(
    () => CHART_STYLES.find((s) => s.id === this.style())?.label ?? this.style(),
  );

  isStyleSelected(id: StyleChoice): boolean {
    const study = STYLE_STUDY[id];
    return study ? this.active().some((a) => a.defId === study) : this.style() === id;
  }

  pickStyle(id: StyleChoice): void {
    const study = STYLE_STUDY[id];
    if (study) {
      const existing = this.active().find((a) => a.defId === study);
      if (existing) this.removeIndicator(existing.uid);
      else this.addIndicator(study);
    } else {
      this.style.set(id as ChartStyle);
    }
    this.openMenu.set(null);
  }

  readonly overlayCount = computed(
    () =>
      [
        this.showPositions(),
        this.showOrders(),
        this.showOverlays(),
        this.showEvents(),
        this.showVolumeProfile(),
        this.showSupportResistance(),
        this.showStructure(),
        this.deltaOn(),
      ].filter(Boolean).length + orderFlowCount(this.orderFlow()),
  );

  /** b9-maint: price alerts — form, manager, alert lines ({@link ChartAlertsController}); the template reads `alerts`. */
  readonly alerts = new ChartAlertsController({
    symbol: () => this.symbol(),
    resolution: () => this.resolution(),
    logScale: () => this.scaleMode() === 'log',
    precision: () => this.precision(),
    host: () => this.host(),
    contextMenu: () => this.contextMenu(),
    closeContextMenu: () => this.contextMenu.set(null),
    openAlertMenu: () => this.openMenu.set('alert'),
    closeMenus: () => this.openMenu.set(null),
    toggleAlertMenu: (ev) => this.toggleMenu('alert', ev),
    alertMoveDialog: () => this.alertMoveDialog(),
    queryParamMap: this.route.queryParamMap,
    drawings: inject(DrawingStore),
    chartAlerts: inject(ChartAlertsService),
    notify: inject(NotificationService),
    destroyRef: this.destroyRef,
  });

  toggleEditor(): void {
    if (this.dockTab() === 'editor') {
      this.editorOpen.set(false);
      return;
    }
    // Opening the editor shows the script on the chart, as TradingView does.
    this.openScriptSource(this.editorKey());
  }

  toggleTester(): void {
    this.dock.toggleTester();
  }

  closeTester(): void {
    this.dock.closeTester();
  }

  /** "auto": fit the price scale to the visible bars, keeping its mode — log stays log (CC-19). */
  autoScale(): void {
    this.host()?.autoScalePrice();
  }

  /** Bottom-bar clock on the chart's timezone, ticking each second like TradingView's. */
  readonly clock = signal('');
  readonly timezoneShort = computed(() => {
    const zone = this.timezone();
    if (zone === 'UTC') return 'UTC';
    const offset = timezoneOffsetMinutes(zone, Date.now());
    const sign = offset >= 0 ? '+' : '−';
    const h = Math.floor(Math.abs(offset) / 60);
    const m = Math.abs(offset) % 60;
    return `(UTC${sign}${h}${m ? ':' + String(m).padStart(2, '0') : ''})`;
  });
  private tickClock(): void {
    const zone = this.timezone();
    const now = Date.now();
    const shifted = new Date(
      now + (zone === 'UTC' ? 0 : timezoneOffsetMinutes(zone, now) * 60_000),
    );
    this.clock.set(shifted.toISOString().slice(11, 19));
  }

  readonly currentLayoutName = computed(() => this.workspace.active().name);
  /**
   * US06: the page's periodic work (clock, headline age, market-status clock, script re-runs, forming-bar resync) on
   * one timer that stops while the tab is hidden and catches up when it shows ({@link ChartScheduler}).
   */
  private readonly scheduler = (() => {
    const s = new ChartScheduler(browserSchedulerEnv());
    inject(DestroyRef).onDestroy(() => s.dispose());
    return s;
  })();
  readonly catalogue = INDICATORS;

  readonly symbols = signal<CurrencyPairDto[]>([]);
  /**
   * US02b: the main series — symbol, timeframe, bars and whose they are, the forming bar, live prices, scroll-back —
   * lives in {@link ChartSessionStore}; the page reads it under the names it always had.
   */
  readonly session: ChartSessionStore = new ChartSessionStore({
    recovery: this.readability
      ? {
          scope: () => this.recoveryScope(),
          reader: () => this.recoveryReader(),
          navigationReader: () => this.navigationReader(),
          live: () => !this.replayActive() && !document.hidden,
          settling: () => this.catchUp?.settling ?? false,
          delayMinutes: () => this.quoteDelay() ?? 0,
          feedNow: (minutes = this.quoteDelay() ?? 0) =>
            this.serverClock.now() - Math.max(0, minutes) * 60_000,
          failed: (error, source) => this.recoveryFailed(error, source),
          reconcileLegs: (legs, staleBefore) => this.reconcileLegs(legs, staleBefore),
        }
      : undefined,
    feed: this.feed,
    host: () => this.host(),
    replay: () => this.replay,
    loadEvents: (extend) => this.loadEvents(extend),
    extendCompareBars: (oldestMs) => this.extendCompareBars(oldestMs),
  });
  /** US02b: the overlay settings saved with a layout ({@link ChartOverlaySettings}); aliased below under their names. */
  readonly overlaySettings = new ChartOverlaySettings();
  readonly symbol = this.session.symbol;
  readonly resolution = this.session.resolution;
  readonly style = signal<ChartStyle>('candles');
  readonly showVolume = signal(true);
  readonly bars = this.session.bars;
  /** The symbol and resolution `bars` hold ({@link ChartSessionStore.barsFor}). */
  private readonly barsFor = this.session.barsFor;
  readonly dataKey = this.session.dataKey;
  readonly historyComplete = this.session.historyComplete;
  readonly sessionSpec = this.session.sessionSpec;
  private readonly tradingCalendar = this.session.tradingCalendar;
  readonly loading = this.session.loading;
  readonly error = this.session.error;
  readonly active = signal<ActiveIndicator[]>([]);
  readonly legend = signal<LegendSnapshot | null>(null);
  private createScriptAccess() {
    // The catalog, editor and Settings follow the same grant as Pine Logs.
    // Keep candle access separate so losing it alone still allows paused edits.
    return computed(() =>
      this.readability
        ? { reader: this.readerIdentity(), allowed: this.chartScripts.savedReadAllowed() }
        : undefined,
    );
  }
  protected readonly scriptAccess = this.createScriptAccess();
  // Retire hovered descriptions and pending Delete confirmations with the catalog.
  readonly indicatorMenuOpen = linkedSignal({
    source: this.scriptAccess,
    computation: (): boolean => false,
  });
  readonly dialogTab = signal<DialogTab>('indicators');

  /** Pine scripts + strategies the dialog can add; fetched when the dialog first opens. */
  readonly scriptCatalog = this.createScriptCatalog();

  private createScriptCatalog() {
    // Revoke only the affected group. A regrant requires a fresh lookup.
    const source = () => ({
      access: this.scriptAccess(),
      strategy: this.readability && this.chartScripts.strategyReadAllowed(),
    });
    return linkedSignal<ReturnType<typeof source>, ChartScriptCatalog | null>({
      source,
      computation: (now, prev) => {
        if (!prev?.value || prev.source.access?.reader !== now.access?.reader) return null;
        if (
          (now.strategy && !prev.source.strategy) ||
          (now.access?.allowed && !prev.source.access?.allowed)
        )
          return null;
        const mine = now.access?.allowed ? prev.value.mine : [];
        const strategies = now.strategy ? prev.value.strategies : [];
        if (!mine.length && !strategies.length && !prev.value.examples?.length) return null;
        return {
          ...prev.value,
          mine,
          strategies,
          strategiesError: now.strategy
            ? prev.value.strategiesError
            : 'Engine strategies need strategies.read.',
          mineError: now.access?.allowed ? prev.value.mineError : 'My scripts need access.viewer.',
        };
      },
    });
  }
  readonly dialogItems = computed<DialogItem[]>(() => {
    const items = studyDialogItems(this.paneScope());
    const cat = this.scriptCatalog();
    if (cat) {
      for (const it of cat.mine)
        items.push({
          kind: it.kind === 'strategy' ? 'strategy' : 'script',
          id: it.key,
          name: it.name,
          description: it.description,
          category: it.kind === 'strategy' ? 'My scripts' : 'My scripts',
          tag: 'Pine',
          deletable: !this.readability || this.chartScripts.savedWriteAllowed(),
        });
      for (const it of cat.strategies)
        items.push({
          kind: 'strategy',
          id: it.key,
          name: it.name,
          description: it.description,
          category: 'Engine strategies',
          tag: [it.symbol, it.timeframe].filter(Boolean).join(' '),
        });
      for (const it of cat.examples)
        items.push({
          kind: it.kind === 'strategy' ? 'strategy' : 'script',
          id: it.key,
          name: it.name,
          description: it.description,
          category: 'Built-in examples',
          tag: 'Pine',
        });
    }
    return items;
  });

  /** Pine runs on the chart (indicators and at most one strategy, like TradingView). */
  readonly attachments = new MainScriptAttachments();
  readonly scriptRuns = this.attachments.runs;
  private readonly restoringScripts = this.attachments.restoring;
  /** An older page can be refused while the current window is still
   * displayed. Its plots are read-only, never shared or scheduled. */
  private readonly heldPinePlots = this.attachments.held;
  /**
   * U13 (fu-ui): which panel the dock shows (editor / tester / Pine Logs) and the tester / logs actions. The page's
   * members of the same names below are aliases of its signals.
   */
  readonly dock = new ChartDockState<ChartScriptRun>({
    scriptRuns: () => this.scriptRuns(),
    strategyRun: () => this.strategyRun(),
  });
  /**
   * U13 (fu-ui): every Pine run on the chart — explicit and quiet re-runs, Bar Replay steps, landing, failures, warm
   * sessions — {@link ChartScriptEngine}. The page's members of the same names are aliases / delegates.
   */
  readonly engine = new ChartScriptEngine(this.engineHost());
  /**
   * The runs drawn on the chart: those computed for its symbol and resolution, once its bars are
   * that series. Through a switch the previous runs' plots, drawings and tables go at once, and the
   * new runs wait for the new bars — "Running script…" shows meanwhile.
   */
  readonly scriptResults = computed(() => this.pineLayers(), { equal: sameLayers });

  private pineLayers(): ChartScriptLayer[] {
    const failures = this.scriptFailures();
    const active = this.scriptRuns();
    const held =
      this.readability && !active.length && this.candleRefusal() ? this.heldPinePlots() : [];
    const reader = held.length ? this.secondaryReader() : null;
    const runs = reader ? held.filter((r) => r.reader === reader) : active;
    const layers = chartScriptLayers(
      this.readability
        ? runs.filter((run) => this.canRestartScript(run) || this.beforeSave(run))
        : runs,
      {
        chart: { symbol: this.symbol(), resolution: this.resolution() },
        bars: this.barsFor(),
        basis: this.chartBasis(),
        unavailable: this.scriptsUnavailable(),
        replayHead: this.replayHead(),
      },
      // What each status line prints besides its values (PC-I2).
      (run) => ({
        title: run.result.title || run.item.name,
        inputs: inputsSummary(run.result.inputs, run.values),
        failure: failures.get(run.item.key) ?? null,
      }),
    );
    // A note changes only the status line. Suspending the layer would erase the plot.
    for (const layer of layers) {
      if (reader) layer.note = PAUSED_PINE;
      else if (
        this.readability &&
        !layer.suspended &&
        this.attachments.withheld(layer.key, layer.result)?.grant
      )
        layer.note = [BEFORE_SAVE, layer.note].filter(Boolean).join(' ');
    }
    return !this.replayLimited()
      ? layers
      : layers.map((layer) =>
          this.replayingTrade()
            ? { ...layer, suspended: 'Paused during trade replay', note: null }
            : this.knownRun(layer.result)
              ? layer
              : { ...layer, suspended: REPLAY_AHEAD },
        );
  }
  /** The overlay scripts' status lines, for the price pane's legend (PC-I2). */
  readonly legendScriptRows = computed(
    () =>
      this.host()
        ?.scriptStatus()
        .filter((r) => r.pane === 'main') ?? [],
  );

  /** A status line (or chip) asked for something of a script. */
  onScriptAction(a: ScriptAction): void {
    switch (a.kind) {
      case 'visibility':
        this.toggleScriptVisible(a.key);
        break;
      case 'settings':
        this.settings.open(a.key);
        break;
      case 'source':
        this.openScriptSource(a.key);
        break;
      case 'outputSource':
        this.showOutput(a);
        break;
      case 'logs':
        this.openLogs(a.key);
        break;
      case 'remove':
        this.removeScriptFromChart(a.key);
        break;
      case 'openAt':
        this.openScriptAt(a.key, a.where);
        break;
    }
  }
  /**
   * The bars runs are computed on for the chart's style (PC-09, PC-I8): Heikin-Ashi or standard;
   * null on a price-based style, which runs cannot be placed on.
   */
  readonly chartBasis = computed(() => scriptBasisOf(this.style()));
  /** "Not available on Renko charts" — why no script is drawn on this chart type; null when they are. */
  readonly scriptsUnavailable = computed(() =>
    this.chartBasis() === null
      ? `Not available on ${CHART_STYLES.find((s) => s.id === this.style())?.label ?? this.style()} charts`
      : null,
  );
  readonly strategyRun = computed(
    () => this.scriptRuns().find((r) => r.result.kind === 'strategy') ?? null,
  );
  /**
   * Why the Strategy Tester holds its report back: in Bar Replay the strategy's run reaches past
   * the head — its trades would be bars the chart has not reached (PC-08).
   */
  readonly testerSuspended = computed(() => this.testerSuspension());
  private testerSuspension(): string | null {
    const run = this.strategyRun();
    if (this.readability && run && !this.canRestartScript(run) && !this.beforeSave(run))
      return 'Strategy report paused until the script is verified.';
    return run && (!this.knownRun(run.result, run) || replayLag(run, this.replayHead()) === 'ahead')
      ? this.replayingTrade()
        ? 'Trade replay uses loaded bars. The live report returns when you exit replay.'
        : REPLAY_AHEAD
      : null;
  }
  protected testerResult(): ChartScriptResult | null {
    return (this.readability || this.replayLimited()) && this.testerSuspended()
      ? null
      : (this.strategyRun()?.result ?? null);
  }

  protected testerVersionNote(): string | null {
    const run = this.strategyRun();
    return run && this.beforeSave(run) && !this.testerSuspended()
      ? this.earlierResultMessage(run.item)
      : null;
  }
  /** Scripts with an explicit run in flight, by key, with its ticket — the engine's ({@link ChartScriptEngine}). */
  private readonly runningKeys = this.engine.runningKeys;
  readonly scriptRunning = computed(() => this.runningKeys().size > 0);
  /**
   * The chart's non-script notices (an FX-fundamentals pane that could not load, a study with no
   * data). A Pine script's failure is its own, on its chip ({@link scriptFailures}).
   */
  readonly scriptError = signal<string | null>(null);
  // The engine's run state ({@link ChartScriptEngine}): failures (PC-05, PC-13), scripts whose first run has not
  // landed, busy waits (C5) and "Update on chart" in flight — aliases.
  readonly scriptFailures = this.engine.scriptFailures;
  private readonly pendingScripts = this.engine.pendingScripts;
  private readonly waitingScripts = this.engine.waitingScripts;
  private readonly scriptUpdates = this.engine.scriptUpdates;

  /** The studies row's Pine chips: the scripts on the chart, then those still on their way. */
  readonly scriptChips = computed<ScriptChip[]>(() => {
    const running = this.runningKeys();
    const waiting = this.waitingScripts();
    const failures = this.scriptFailures();
    const updates = this.scriptUpdates();
    const updating = new Set(updates.keys());
    const viaUpdate = new Set(updates.values());
    const unavailable = this.replayingTrade()
      ? 'Paused during trade replay'
      : this.scriptsUnavailable();
    const head = this.replayHead();
    const repaints = this.scriptRepaints();
    const warm = this.warmKeys();
    const chip = (
      key: string,
      name: string,
      kind: ScriptChip['kind'],
      placed: boolean,
      run: ChartScriptRun | null,
    ): ScriptChip => {
      const visible = resolveDisplay(run?.display).visible;
      const failure = failures.get(key) ?? null;
      return {
        key,
        name,
        kind,
        placed,
        visible,
        running: running.has(key) || updating.has(key),
        waitingUntil: waiting.get(key) ?? null,
        failure,
        lastGoodMs: run?.landedAt ?? null,
        unavailable:
          unavailable ??
          (run ? hiddenOnTimeframe(resolveDisplay(run.display), this.resolution()) : null),
        // Its run to the replay head is due — not for a hidden indicator (it is not run while
        // hidden), nor after a failed one (its badge says so), nor where scripts cannot sit.
        replay:
          run && !failure && !unavailable && (visible || kind === 'strategy')
            ? replayLag(run, head)
            : null,
        repaint:
          this.readability && this.replayLimited() && this.repaintTime(key) === null
            ? null
            : (repaints.get(key) ?? null),
        ...(this.readability && repaints.has(key)
          ? { repaintJump: this.repaintTime(key) !== null }
          : {}),
        warm: warm.has(key),
      };
    };
    const runs = this.scriptRuns();
    const out = runs.map((r) =>
      chip(r.item.key, r.result.title || r.item.name, r.result.kind, true, r),
    );
    for (const [key, p] of this.pendingScripts()) {
      // An edit on its way shows on the chip of the script it updates.
      if (viaUpdate.has(key) || runs.some((r) => r.item.key === key)) continue;
      out.push(chip(key, p.item.name, p.item.kind, false, null));
    }
    return out;
  });
  // The dock's open state — aliases of {@link dock} (ChartDockState).
  readonly testerOpen = this.dock.testerOpen;
  readonly testerPrompt = this.dock.testerPrompt;
  readonly testerShown = this.dock.testerShown;
  readonly editorOpen = this.dock.editorOpen;

  // ── Pine Editor ↔ chart script (TradingView: the editor shows the script on the chart) ──
  private readonly strategies = inject(StrategiesService);
  /**
   * U13 (fu-ui): which chart script the editor shows, its draft and assistant text — {@link ChartEditorState}. The
   * members of the same names below are aliases of its signals.
   */
  readonly editor = new ChartEditorState<ChartScriptItem, ChartScriptRun>({
    reader: this.readability ? () => this.readerIdentity() || null : undefined,
    canRead: this.readability ? () => !!this.scriptAccess()?.allowed : undefined,
    canReadStrategy: this.readability ? () => this.chartScripts.strategyReadAllowed() : undefined,
    scriptRuns: () => this.scriptRuns(),
    pendingScripts: () => this.pendingScripts(),
    dock: {
      editorOpen: this.dock.editorOpen,
      frontDock: (which) => this.frontDock(which),
    },
    fetchStrategySource: (id, done) =>
      this.strategies
        .getById(id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (res) => done(res?.data?.scriptSource ?? ''),
          error: () => done(''),
        }),
  });
  /** The chart script the editor is showing (its run key), or null for a new script. */
  readonly editorKey = this.editor.editorKey;
  /** Engine strategy sources, fetched once per id. */
  private readonly strategySources = this.editor.strategySources;
  readonly editorTarget = this.editor.editorTarget;
  /** P1-PINE (C25): the chart's run of the script the editor shows, so an error row can jump to its bar. */
  readonly editorChartResult = computed(() => {
    const key = this.editorTarget()?.key;
    const run = key ? this.scriptRuns().find((r) => r.item.key === key) : null;
    return run && this.knownRun(run.result, run) ? run.result : null;
  });
  /** Set when the shown script was removed: the editor opens on the starter template ({@link ChartEditorState}). */
  private readonly editorCleared = this.editor.editorCleared;

  /** Point the editor at a chart script, loading an engine strategy's source when needed. */
  openScriptSource(key: string | null): void {
    if (this.readability && !this.scriptAccess()?.allowed) {
      this.notify.error('Pine Editor needs access.viewer.');
      return;
    }
    if (
      this.readability &&
      key?.startsWith('strategy:') &&
      !this.chartScripts.strategyReadAllowed()
    ) {
      this.notify.error('Strategy source needs strategies.read.');
      return;
    }
    this.editor.openScriptSource(key);
  }
  // ── The assistant's view of the Pine Editor (`pine.*` / `strategy.*` page commands) ──
  /** The editor's current text, for the script it shows — kept here so it reads even with the tester in front. */
  private readonly editorDraft = this.editor.editorDraft;
  /** Text the assistant wrote, pushed into the editor (a new seq applies it). */
  readonly assistSource = this.editor.assistSource;

  onEditorSource(text: string): void {
    this.editor.onEditorSource(text);
  }

  private draftText(): string {
    return this.editor.draftText();
  }

  private writeDraft(text: string): void {
    this.editor.writeDraft(text);
  }

  private readonly scriptEditor = viewChild(ScriptEditorPanelComponent);
  private readonly marketData = inject(MarketDataService);
  private readonly assistantDock = inject(AssistantDockService);

  private readonly pineAdapter: PineEditorAdapter = chartPineAdapter({
    editorName: () => this.editorTarget()?.name ?? null,
    draft: () => this.draftText(),
    writeDraft: (t) => this.writeDraft(t),
    openEditor: () => {
      if (!this.editorOpen()) this.openScriptSource(this.editorKey());
      this.frontDock('editor');
    },
    compile: async (source) => {
      const r = await firstValueFrom(
        this.chartScripts.compile(source, this.symbol(), this.resolution()),
      );
      this.scriptEditor()?.showCompile(r);
      return r;
    },
    runDraft: (source) => new Promise((resolve) => this.runDraftOnChart(source, resolve)),
    currentRun: () => {
      const run =
        this.scriptRuns().find((r) => r.item.key === this.editorKey()) ?? this.strategyRun();
      return run && this.knownRun(run.result, run)
        ? { result: run.result, values: run.values }
        : null;
    },
    rerun: (values) =>
      new Promise((resolve) => {
        const run =
          this.scriptRuns().find((r) => r.item.key === this.editorKey()) ?? this.strategyRun();
        if (!run) resolve({ error: 'Nothing is running on the chart.' });
        else this.runScript(run.item, values, true, resolve);
      }),
    focusTrade: (t) => this.focusTrade(t),
    pricePrecision: () => this.precision(),
    readBuffer: async (name) => {
      const id = this.assistantDock.conversationId();
      return id ? firstValueFrom(this.marketData.getAssistantBuffer(id, name)) : null;
    },
  });

  // Which panel is in the dock's front — aliases of {@link dock} (ChartDockState).
  readonly dockPreference = this.dock.dockPreference;
  readonly logsFront = this.dock.logsFront;
  readonly logsKey = this.dock.logsKey;
  readonly logsRun = computed(() => this.currentLogsRun());

  private currentLogsRun(): ChartScriptRun | null {
    const run = this.dock.logsRun();
    if (run && !this.canRestartScript(run)) return null;
    return run && this.knownRun(run.result, run) ? run : null;
  }
  /** P1-PINE (C25): the console's digest of the logged run's source text (undefined while it is computed). */
  private readonly logsDigest = signal<{ text: string; digest: string | null } | null>(null);
  private readonly logsDigestEffect = effect((onCleanup) => {
    const text = this.readability ? (this.logsRun()?.item.pineSource ?? null) : null;
    if (text === null) {
      this.logsDigest.set(null);
      return;
    }
    if (untracked(this.logsDigest)?.text === text) return;
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });
    void sourceDigest(text).then((digest) => {
      if (!cancelled) this.logsDigest.set({ text, digest });
    });
  });

  // A fresh frame of the same script must not restart a version GET or lose the comparison.
  private readonly historyKey = computed(() => {
    const item = this.readability && !this.replayLimited() ? this.logsRun()?.item : null;
    if (!item) return null;
    if (item.strategyId != null)
      return this.chartScripts.strategyReadAllowed() ? item.strategyId : null;
    if (!this.scriptAccess()?.allowed) return null;
    return item.source === 'mine' && /^mine:[1-9]\d*$/.test(item.key) ? item.key.slice(5) : null;
  });
  readonly historyReader = computed(() => {
    const id = this.historyKey();
    if (id === null) return null;
    this.candleScope();
    return typeof id === 'number'
      ? strategyRevisionReader(this.strategies, id)
      : chartScriptRevisionReader(this.chartScripts, id);
  });
  private readonly logPanel = viewChild(ScriptLogsPanelComponent);
  // The engine does not echo a run revision. Read the saved record separately,
  // without refreshing the editor catalogue or attempting its legacy migration.
  private readonly storedVersion = signal<StoredVersion | null>(null);
  private readonly readStoredVersion = effect((onCleanup) => {
    const id = this.historyKey();
    this.storedVersion.set(null);
    if (id === null || this.logPanel()?.tab() !== 'diagnostics') return;
    this.candleScope();
    const read: Observable<StoredVersion | null> =
      typeof id === 'number'
        ? this.strategies.getById(id).pipe(
            map((res) => {
              const row = res?.data as StrategyScriptRevisionField | null;
              return res?.status && res.data?.id === id && row
                ? { id, revision: row.scriptRevision }
                : null;
            }),
          )
        : this.scriptingApi.getChartScript(Number(id)).pipe(
            map((row) =>
              String(row.id) === id
                ? {
                    id,
                    revision: row.revision,
                    source: row.pineSource,
                    latestVersion: row.latestVersion,
                  }
                : null,
            ),
          );
    const sub = read.subscribe({
      next: (row) => this.storedVersion.set(row),
      error: () => this.storedVersion.set(null),
    });
    onCleanup(() => sub.unsubscribe());
  });

  private readonly highlightOutput = effect((onCleanup) => {
    if (!this.readability) return;
    const key = this.logsRun()?.item.key;
    const series = this.logPanel()?.focusedSeries();
    const host = this.host();
    if (!key || !series || !host) return;
    host.highlightScript(key, series);
    onCleanup(() => host.highlightScript(key, null));
  });
  /** C25: what exactly the logged script is — source digest, revision, inputs, outputs and its error's bar. */
  readonly logsDiagnostics = computed(() => {
    const lr = this.readability ? this.logsRun() : null;
    if (!lr || !this.canShowRun(lr)) return null;
    const source = lr.item.strategyId != null ? null : (lr.item.pineSource ?? null);
    const version = this.storedVersion();
    const saved = version && version.id === this.historyKey() ? version : null;
    const values = lr.landedInputs ?? lr.values;
    const d = this.logsDigest();
    const head = this.replayActive() ? this.replayHead() : null;
    return {
      current: {
        label: 'On the chart now',
        name: lr.item.name,
        source,
        inputs: values,
        revision: saved?.source === source ? (saved.revision ?? null) : null,
        result: lr.result,
      },
      identity: sourceIdentity(
        {
          name: lr.item.name,
          origin: lr.item.key.startsWith('editor:') ? 'editor' : lr.item.source,
          revision: saved?.revision,
          versionNumber: saved?.latestVersion,
          matchesSaved: saved && source !== null ? saved.source === source : null,
          source,
          values,
          resolution: lr.resolution,
          chartType: lr.chartType,
          until: head,
        },
        lr.result,
        source !== null && d?.text === source ? d.digest : undefined,
      ),
      outputs: outputSources(lr.result.run),
      error: errorJump(lr.result, head),
    };
  });
  readonly dockTab = this.dock.dockTab;
  // Keep the Tester mounted (tab, inputs and scroll state), but give the
  // chart its space back while the selected trade's report is withheld.
  readonly foldTester = computed(() => this.replayingTrade() && this.dockTab() === 'tester');
  readonly dockTabs = this.dock.dockTabs;

  /** Bring the editor or the tester to the dock's front (Pine Logs goes behind). */
  frontDock(which: 'editor' | 'tester'): void {
    this.dock.frontDock(which);
  }

  // ── Dock layout: the Pine Editor / Strategy Tester / Pine Logs panel docked below the chart, maximised over it
  //    (a strip of the live chart stays visible above), or beside it full height — sizes drag-adjustable, the choice
  //    remembered in this browser. Full screen is the chart page's own (the dock is inside it). ──
  readonly dockMode = signal<DockMode>(loadDockLayout().mode);
  /** Docked: the panel's height (px). */
  readonly dockHeight = signal(loadDockLayout().height);
  /** Maximised: the height of the live chart strip kept above the panel (px). */
  readonly dockChartStrip = signal(loadDockLayout().strip);
  /** Beside: the panel's width (px). */
  readonly dockSideWidth = signal(loadDockLayout().side);
  private readonly persistDockLayout = effect(() => {
    const layout: DockLayout = {
      mode: this.dockMode(),
      height: this.dockHeight(),
      strip: this.dockChartStrip(),
      side: this.dockSideWidth(),
    };
    if (this.readability && (this.shell.on() || this.focusSession.active())) return;
    saveDockLayout(layout);
  });

  /** The watchlist was open when the panel went beside the chart: it comes back when the panel leaves. */
  private watchlistBeforeSide = false;
  /** The panel opening (or closing) in a remembered Beside layout folds (or restores) the watchlist the same way. */
  private readonly foldWatchlistBeside = effect(() => {
    const open = !!this.dockTab();
    untracked(() => {
      if (this.dockMode() !== 'side') return;
      if (open && this.watchlistOpen()) {
        this.watchlistBeforeSide = true;
        this.watchlistOpen.set(false);
      } else if (!open && this.watchlistBeforeSide) {
        this.watchlistOpen.set(true);
        this.watchlistBeforeSide = false;
      }
    });
  });

  /**
   * A layout button: pressing Maximise or Beside again goes back to docked. Beside folds the watchlist away (code,
   * chart and watchlist do not fit side by side) and brings it back after; the strip still reopens it meanwhile.
   */
  setDockMode(mode: DockMode): void {
    if (this.readability && (this.shell.on() || this.isFullscreen() || this.focusSession.active()))
      this.holdDisplayRanges();
    const from = this.dockMode();
    const to = from === mode ? 'docked' : mode;
    if (to === 'side' && from !== 'side') {
      this.watchlistBeforeSide = this.watchlistOpen();
      this.watchlistOpen.set(false);
    } else if (from === 'side' && to !== 'side' && this.watchlistBeforeSide) {
      this.watchlistOpen.set(true);
      this.watchlistBeforeSide = false;
    }
    this.dockMode.set(to);
  }

  /**
   * Drag the dock's edge: its height (docked), the chart strip above it (maximised) or its width (beside). Sizes
   * are clamped so the chart and the panel both stay usable.
   */
  startPanelResize(ev: PointerEvent): void {
    const page = document.querySelector('.chart-page');
    if (!page || ev.button !== 0) return;
    ev.preventDefault();
    const box = page.getBoundingClientRect();
    const bodyTop = page.querySelector('.chart-body')?.getBoundingClientRect().top ?? box.top;
    const mode = this.dockMode();
    const move = (e: PointerEvent): void => {
      if (mode === 'side')
        this.dockSideWidth.set(clampSize(box.right - e.clientX, 360, box.width - 320));
      else if (mode === 'max')
        this.dockChartStrip.set(clampSize(e.clientY - bodyTop, 80, box.height - 260));
      else this.dockHeight.set(clampSize(box.bottom - e.clientY, 140, box.height - 200));
    };
    // No text selection and the resize cursor everywhere while dragging (the pointer leaves the thin handle).
    const body = document.body.style;
    const before = { cursor: body.cursor, select: body.userSelect };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      body.cursor = before.cursor;
      body.userSelect = before.select;
    };
    body.cursor = mode === 'side' ? 'ew-resize' : 'ns-resize';
    body.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** A dock tab clicked. */
  showDock(id: 'editor' | 'tester' | 'logs'): void {
    this.dock.showDock(id);
  }

  /** Recheck the run and the replay head at dispatch as well as when rendering the chip. */
  private repaintTime(key: string): number | null {
    const run = this.scriptRuns().find((r) => r.item.key === key);
    const finding = this.engine.repaintFindings.get(key);
    if (!finding || !run || !this.canShowRun(run)) return null;
    return repaintJump(finding, this.replayHead()).timeMs;
  }

  showRepaint(key: string): void {
    if (!this.readability) return;
    const time = this.repaintTime(key);
    if (time !== null) this.focusBar(time);
  }

  private canShowRun(run: ChartScriptRun): boolean {
    return (
      run.symbol === this.symbol() &&
      run.resolution === this.resolution() &&
      (run.chartType ?? 'standard') === this.chartBasis() &&
      this.knownRun(run.result, run)
    );
  }

  private outputTrigger: HTMLElement | null = null;
  readonly selectedOutput = signal<{ key: string; seriesKey: string } | null>(null);
  showOutput(pick: { key: string; seriesKey: string }): void {
    if (!this.readability) return;
    const run = this.scriptRuns().find((r) => r.item.key === pick.key);
    if (
      !run ||
      !this.canShowRun(run) ||
      !outputSources(run.result.run).some((o) => o.seriesKey === pick.seriesKey)
    )
      return;
    const trigger = document.activeElement;
    this.openLogs(pick.key);
    if (trigger instanceof HTMLElement && trigger.matches('app-script-status-line button.val'))
      this.outputTrigger = trigger;
    this.selectedOutput.set(pick);
  }

  openLogs(key: string): void {
    if (this.readability) {
      this.outputTrigger = null;
      this.holdDisplayRanges();
      this.selectedOutput.set(null);
    }
    this.dock.openLogs(key);
  }

  closeLogs(): void {
    if (this.readability) {
      this.holdDisplayRanges();
      if (this.selectedOutput()) {
        const trigger = this.outputTrigger;
        afterNextRender(
          () => {
            if (trigger?.isConnected) trigger.focus({ preventScroll: true });
            else this.host()?.focusChart();
          },
          { injector: this.pageInjector },
        );
      }
      this.outputTrigger = null;
      this.selectedOutput.set(null);
    }
    this.dock.closeLogs();
  }

  /**
   * How the script whose logs are shown was run, for its trace and profile runs: the same window,
   * bars and inputs — to the same Bar Replay head when it was run to one.
   */
  readonly logsRequest = computed<LogsRunRequest | null>(() => {
    const r = this.logsRun();
    if (!r) return null;
    const until = r.until;
    const head =
      until === undefined ? null : (this.bars().find((b) => b.time === until) ?? { time: until });
    return {
      item: r.item,
      symbol: r.symbol,
      resolution: r.resolution,
      values: r.values,
      lastBars: r.requestedBars,
      opts: {
        chartType: r.chartType ?? 'standard',
        toMs: head ? barCloseMs(head, r.resolution) : null,
      },
    };
  });

  /** A bar the Pine Logs point at (UTC ms): panned into view, the zoom kept. */
  focusBar(timeMs: number): void {
    if (this.readability) {
      if (this.replayLimited() && timeMs > (this.replayHead() ?? -Infinity)) return;
      if (!this.host()?.revealTime(timeMs))
        this.notify.warning(
          'No loaded candle covers this bar. Check the chart interval and history.',
        );
      return;
    }
    const step = resolutionMs(this.resolution()) ?? 3_600_000;
    this.host()?.panToRange(timeMs - 20 * step, timeMs + 20 * step);
  }

  /**
   * P1-E / C22 (the alert manager offers it only with `chart-live-order-editing` on): "Show the bar on the chart" on an
   * alert fire — its bar panned into view, the zoom kept; a fire on another symbol only says so (nothing switches).
   */
  onAlertFireJump(fire: { symbol: string; barTimeMs: number }): void {
    if (fire.symbol.toUpperCase() !== this.symbol().toUpperCase()) {
      this.notify.info(`That alert fired on ${fire.symbol}. Open ${fire.symbol} to see its bar.`);
      return;
    }
    this.focusBar(fire.barTimeMs);
  }

  /** Other symbols' bars for compare studies, keyed by symbol. */
  /** Compare overlays + compare studies' other symbols (CC-I12, CC-13) — U13: {@link ChartCompareState}. */
  private readonly compareState: ChartCompareState = new ChartCompareState({
    feed: this.feed,
    readScope: this.readability ? () => this.secondaryScope!() : undefined,
    selection: this.readability
      ? () => JSON.stringify([this.symbol(), this.resolution(), this.compareSymbols()])
      : undefined,
    refused: (symbol) => this.secondaryRefusal(symbol, 'compare'),
    resolution: () => this.resolution(),
    oldestBarTime: () => this.bars()[0]?.time,
    now: () => this.serverClock.now(),
    calendarOf: (symbol) => this.calendarOf(symbol),
    gridOf: (symbol) => this.feed.gridOf(symbol),
    scaleMode: () => this.scaleMode,
    notify: (text) => this.notify.info(text),
  });
  readonly compareBars = this.compareState.bars;
  readonly compareIssue = this.readability
    ? computed(() =>
        [this.compareState.issue(), this.split.recoveryIssue()].filter(Boolean).join(' '),
      )
    : this.compareState.issue;
  readonly observedCompare = computed(() => {
    const others = this.compareBars();
    return !this.replayLimited()
      ? others
      : Object.fromEntries(
          Object.entries(others).map(([key, bars]) => [
            key,
            this.closedBars(bars, this.resolution(), key),
          ]),
        );
  });
  private readonly compareSymbols = computed(() => {
    const out = new Set<string>();
    for (const a of this.active()) {
      if (!a.visible || !indicatorById(a.defId)?.needsCompare) continue;
      const sym = String(a.params['symbol'] ?? '').toUpperCase();
      if (sym && sym !== this.symbol().toUpperCase()) out.add(sym);
    }
    // The compare overlays' and synthetic series' symbols (CC-I12) load the same way.
    for (const sym of compareSymbolsOf(this.compareSeries(), this.symbol())) out.add(sym);
    return [...out].sort();
  });
  readonly symbolMenuOpen = signal(false);
  readonly symbolQuery = signal('');

  // ── Drawings ─────────────────────────────────────────────────────────────
  readonly drawings = inject(DrawingStore);
  private readonly positions = inject(PositionsService);
  private readonly accountScope = inject(AccountScopeService);
  private readonly signals = inject(TradeSignalsService);

  /**
   * Engine state drawn on the chart, each layer held and refreshed on its own: the symbol's open
   * positions, working orders and closed positions as the engine last sent them, and the signal and
   * martingale-rung markers. The position lines are re-drawn from these on every live price (their
   * P&L), never re-fetched for it.
   */
  private readonly liveSymbol = computed(() =>
    this.replayActive() || this.synthetic() ? '' : this.symbol(),
  );
  private readonly readerIdentity = computed(() => {
    const id = this.displayAuth.storageIdentity();
    return id ? JSON.stringify([id.tenantId, id.userKey]) : '';
  });
  private readonly displayIdentity = computed(() =>
    this.liveSymbol() ? this.readerIdentity() : '',
  );
  // Candle reads remain valid when replay opens. Unlike live exposure, their
  // scope does not depend on the visibility of live layers.
  private readonly candleScope = computed(() =>
    JSON.stringify([
      this.readerIdentity(),
      this.accountScope.accountIdsKey(),
      this.symbol(),
      this.resolution(),
    ]),
  );
  private readonly candleRequests = this.readability ? new RequestSequencer() : null;
  /** Market candles belong to the signed-in reader. The account list
   * populating after startup changes the book, never these series. */
  private readonly secondaryScope = this.readability
    ? computed(() => this.secondaryReader())
    : undefined;
  private secondaryReader(): string | null {
    const reader = this.readerIdentity();
    return reader && this.canReadCandles() ? reader : null;
  }
  private candleAbort?: AbortController;
  private readonly candleRefusal = signal<string | null>(null);
  private readonly exportReader = signal('');
  private candleAccessVersion = 0;
  private selectedCandleReader?: string;
  private readonly liveSourceId = signal<string | null>(null);
  private latestPrint?: number;
  // The order cutoff may include closed minutes. Only a real push dates a quote.
  private legPrints?: Map<
    string,
    { time: number; tick: boolean; quotedAt?: number; delayMs?: number; minute?: Bar }
  >;
  private readonly quoteDelay = signal<number | null>(null);
  readonly strategiesOnChart = this.readability ? strategyCatalogueFor(this.liveSymbol) : null;
  private readonly externalAccounts = this.readability
    ? externalExposureFor(this.liveSymbol)
    : null;
  private readonly tradeLayers = new TradeLayersLoader({
    readability: this.readability
      ? {
          identity: this.displayIdentity,
          resolution: this.resolution,
          orders: () => this.displayAuth.hasPermission(Permission.OrdersRead),
          paper: () => this.displayAuth.hasPermission(Permission.StrategiesRead),
        }
      : undefined,
    symbol: () => this.symbol(),
    accountScope: this.accountScope,
    showPositions: () => this.showPositions(),
    showOrders: () => this.showOrders(),
    showClosedTrades: () => this.showClosedTrades(),
    showOverlays: () => this.showOverlays(),
    inTradeScope: () => this.inTradeScope(),
    positions: this.positions,
    orders: inject(OrdersService),
    signals: this.signals,
    martingale: inject(MartingaleService),
    paper: inject(PaperTradingService),
    destroyRef: this.destroyRef,
  });
  // Reading the full book for the strip must never add a hidden line to the order editor.
  protected readonly openPositions = computed(() =>
    this.readability &&
    (!this.liveSymbol() ||
      !this.showPositions() ||
      !this.overlaySettings.layerGroupOpacity('trades'))
      ? []
      : this.tradeLayers.openPositions(),
  );
  protected readonly workingOrders = computed(() =>
    this.readability &&
    (!this.liveSymbol() || !this.showOrders() || !this.overlaySettings.layerGroupOpacity('trades'))
      ? []
      : this.tradeLayers.workingOrders(),
  );
  readonly exposure = computed(
    () => {
      if (!this.externalAccounts) return null;
      if (!this.liveSymbol()) {
        // The live book postdates the replay head. Keep the strip and hidden
        // history access, but never imply a zero balance or expose future data.
        const message = this.replayActive()
          ? 'Bar replay · live exposure unavailable in replay'
          : 'Live exposure unavailable for this chart type';
        return {
          compact: [],
          messages: [],
          warnings: [message],
          stale: false,
          hiddenPositions: 0,
          hiddenOrders: 0,
          duplicateTickets: 0,
          externalEntries: [],
        } satisfies ExposureSummary;
      }
      this.clock();
      return exposureSummary({
        symbol: this.symbol(),
        nowMs: Date.now(),
        accountIds: this.accountScope.accountIds(),
        positions: this.tradeLayers.positionFeed(),
        orders: this.tradeLayers.orderFeed(),
        accounts: this.externalAccounts(),
        tradesVisible: this.overlaySettings.layerGroupOpacity('trades') > 0,
        showPositions: this.showPositions(),
        showOrders: this.showOrders(),
      });
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );

  readonly pickerData = computed(() => {
    if (!this.strategiesOnChart) return null;
    const allowed = this.liveSymbol() && this.strategiesOnChart.allowed();
    const paper = allowed ? this.tradeLayers.paperTrades() : [];
    const selected = allowed ? this.tradeLayers.isolatedPaper() : null;
    const candidates = allowed
      ? strategyCandidates(
          this.symbol(),
          selected
            ? [
                ...paper.filter(
                  (row) => !this.overlaySettings.paperStrategyIds().includes(row.strategyId),
                ),
                ...selected.rows,
              ]
            : paper,
          this.tradeTimeline.data(),
          this.strategiesOnChart.candidates(),
        )
      : [];
    return {
      symbol: this.liveSymbol(),
      candidates,
      chip: strategyChip(
        this.overlaySettings.strategyFilter(),
        candidates,
        allowed ? (selected?.received ?? this.tradeLayers.paperReceived()) : 0,
      ),
      notice: this.liveSymbol()
        ? this.strategiesOnChart.notice()
        : 'Live strategy catalogue unavailable in this view',
    };
  });
  readonly historyNotice = computed(() =>
    [this.tradeLayers.paperNotice(), this.showClosedTrades() ? this.tradeLayers.closedNotice() : '']
      .filter(Boolean)
      .join(' · '),
  );
  readonly unavailableIds = computed(
    () =>
      new Set(
        this.pickerData()
          ?.candidates.filter((item) => item.unavailable)
          .map((item) => item.id) ?? [],
      ),
  );

  revealExposure(): void {
    this.overlaySettings.layerGroups.update((groups) => withGroupVisible(groups, 'trades', true));
    this.showPositions.set(true);
    this.showOrders.set(true);
  }

  chooseFit(fit: FitMode): void {
    this.overlaySettings.setFit(fit);
    this.host()?.autoScalePrice();
  }
  private readonly closedPositions = this.tradeLayers.closedPositions;
  private readonly signalMarkers = this.tradeLayers.signalMarkers;
  private readonly rungMarkers = this.tradeLayers.rungMarkers;
  /** The symbol's paper trades, narrowed to the strategies picked in the overlays menu (none picked = all). */
  private readonly paperTrades = computed(() => {
    const ids = this.overlaySettings.paperStrategyIds();
    const rows = this.tradeLayers.paperTrades();
    if (this.readability) {
      if (!this.liveSymbol() || !this.strategiesOnChart?.allowed()) return [];
      if (this.overlaySettings.strategyScope()?.paper === false) return rows;
      const hidden = this.unavailableIds();
      const source = this.tradeLayers.isolatedPaper()?.rows ?? rows;
      return ids.length
        ? source.filter((t) => ids.includes(t.strategyId) && !hidden.has(t.strategyId))
        : rows;
    }
    return ids.length ? rows.filter((t) => ids.includes(t.strategyId)) : rows;
  });
  /** The chart symbol's live quote (bid and ask), for the open positions' P&L at the exit side. */
  protected readonly liveQuote = signal<LiveQuote | null>(null);

  /** The account scope, as a filter: only the selected account's positions and orders are drawn. */
  private inTradeScope(): (accountId: number | null | undefined) => boolean {
    const ids = this.accountScope.accountIds();
    return (id) => id != null && ids.includes(id);
  }

  private readonly positionOverlays = computed(() =>
    this.showPositions()
      ? positionLines(
          this.openPositions(),
          this.symbol(),
          this.inTradeScope(),
          this.liveQuote(),
          this.facts(),
          (id) => this.accountScope.accounts().find((a) => a.id === id)?.currency ?? null,
        )
      : [],
  );
  private readonly orderOverlays = computed(() =>
    this.showOrders() ? orderLines(this.workingOrders(), this.symbol(), this.inTradeScope()) : [],
  );
  private readonly closedTradeMarkers = computed(() =>
    this.showClosedTrades()
      ? closedTradeMarkers(this.closedPositions(), this.symbol(), this.inTradeScope(), this.facts())
      : [],
  );

  /** Strategies' paper trades (2026-12-03): open ones as lines with the positions, all as markers with the closed trades. */
  private readonly paperOverlays = computed(() =>
    this.showPositions()
      ? paperTradeLines(this.paperTrades(), this.symbol(), this.facts().quantityDecimals)
      : [],
  );
  private readonly paperMarkers = computed(() =>
    this.showClosedTrades() || this.showPositions()
      ? paperTradeMarkers(this.paperTrades(), this.symbol(), this.facts())
      : [],
  );

  /** Closed paper trades' entry → exit segments (with the markers' toggles). */
  readonly paperLinks = computed(() =>
    (this.showClosedTrades() || this.showPositions()) &&
    (!this.readability || this.overlaySettings.display().density?.paper !== 'off')
      ? paperTradeLinks(this.paperTrades(), this.symbol(), this.readability)
      : [],
  );

  private readonly displayRecords = computed(() =>
    inspectorRecordsAt(this.informationCut(), this.sourceRecords()),
  );
  private readonly sourceRecords = computed(() =>
    chartRecords({
      symbol: this.symbol(),
      units: this.facts(),
      inScope: this.inTradeScope(),
      currencyOf: (id) => this.accountScope.accounts().find((a) => a.id === id)?.currency ?? null,
      paper: this.showPositions() || this.showClosedTrades() ? this.paperTrades() : [],
      closed: this.showClosedTrades() ? this.closedPositions() : [],
      timeline:
        this.showTradeTimeline() && this.strategiesOnChart?.allowed()
          ? this.tradeTimeline.data()
          : null,
      replay: this.replayActive() ? this.observedTrades() : null,
      annotations: {
        Signal: this.signalMarkers(),
        Rung: this.rungMarkers(),
        Analysis: this.analysisMarkers(),
        Rollover: this.rollMarkers(),
      },
    }),
  );

  private readonly inspectorSource = computed(() => {
    const run = this.strategyRun();
    const strategy = run?.result.strategy;
    if (
      !strategy ||
      !run ||
      this.testerSuspended() ||
      run.symbol !== this.symbol() ||
      run.resolution !== this.resolution() ||
      !this.scriptResults().some((s) => s.key === run.item.key && !s.suspended)
    )
      return undefined;
    return {
      key: run.item.key,
      symbol: run.symbol,
      strategyId: run.item.strategyId ?? undefined,
      strategy,
    };
  });
  private readonly inspectorSelection = tradeInspectorSelection<ChartScriptRun>(() => {
    const display = this.chartDisplay();
    if (!display) return null;
    return {
      // Replay intentionally has no live identity in the display context.
      context: JSON.stringify([display.context, this.readerIdentity(), this.informationCut()]),
      permissions: this.displayAuth.permissions(),
      records: display.records,
      paper: this.paperTrades(),
      closed: this.closedPositions(),
      timeline: this.tradeTimeline.data()?.fills,
      run: display.tester ? this.strategyRun() : null,
    };
  });
  readonly inspectorDetail = this.inspectorSelection.detail;
  readonly activeInspectorDetail = computed(() => {
    const detail = this.inspectorDetail();
    return detail && detail.run === this.strategyRun() && this.inspectorSource() ? detail : null;
  });

  inspectTrade({ scriptKey, tradeIndex }: { scriptKey: string; tradeIndex: number }): void {
    const run = this.strategyRun();
    if (!this.readability || !run || this.inspectorSource()?.key !== scriptKey) return;
    const trade = run.result.strategy?.trades.find((t) => t.number === tradeIndex);
    if (trade) this.inspectorDetail.set({ run, trade });
  }

  /** P1-REPLAY (C23): where the replay jumps land — decisions and fills already on the chart, not replay's own fills. */
  readonly replayJumpTargets = computed(() => {
    if (!this.readability || !this.replayActive()) return { decisions: [], fills: [] };
    const decisions: number[] = [];
    for (const m of this.signalMarkers()) {
      const t = m.sourceTime ?? m.time;
      if (Number.isFinite(t)) decisions.push(t);
    }
    for (const t of this.strategyRun()?.result.strategy?.report.trades ?? []) {
      if (t.entryTime !== null) decisions.push(t.entryTime);
      if (t.exitTime !== null) decisions.push(t.exitTime);
    }
    const fills: number[] = [];
    for (const r of this.displayRecords().values())
      if (r.mark.source !== 'events' && r.mark.source !== 'replay') fills.push(r.mark.timeMs);
    const sorted = (xs: number[]) => [...new Set(xs.filter(Number.isFinite))].sort((a, b) => a - b);
    return { decisions: sorted(decisions), fills: sorted(fills) };
  });
  /** A trade always belongs to the loaded series. Never replace an active paper session. */
  readonly canReplayTrade = computed(
    () =>
      this.readability &&
      !this.replayActive() &&
      sameSeries(this.barsFor(), {
        symbol: this.symbol(),
        resolution: this.resolution(),
      }),
  );
  readonly canReplayTester = computed(
    () => this.canReplayTrade() && sameSeries(this.strategyRun(), this.barsFor()),
  );

  replayTrade(trade: ReplayTradeSelection): void {
    if (this.canReplayTrade()) void this.timeNav.startReplayAtMs(trade.openedAt, trade);
  }

  /** The controller stores UTC instants. Shift each instant separately (including across DST). */
  readonly replayFormatTime = (ms: number, precise: boolean): string => {
    const zone = this.timezone();
    const shifted = ms + (zone === 'UTC' ? 0 : timezoneOffsetMinutes(zone, ms) * 60_000);
    return this.formatTime(shifted, precise);
  };

  /** P1-INSP (C16–C18): the trade the full inspector explains; null closes it. Only behind chart-readability. */
  readonly tradeInspectorSubject = this.inspectorSelection.subject;

  /** The host's "Open trade inspector": a subject from the record's ids, or the P0 popover stays all there is. */
  openTradeInspector(record: InspectorRecord): void {
    if (!this.readability) return;
    if (record.tester) {
      if (this.inspectorSource()?.key !== record.tester.scriptKey) return;
    } else if (this.displayRecords().get(record.mark.id) !== record) return;
    const replaying = this.replayActive();
    const cut = this.informationCut();
    const until = cut.until;
    // An outstanding click from a previous frame cannot reopen a live lookup in replay.
    if (
      !isLive(cut) &&
      (!admits(cut, record.mark.timeMs) || (!record.tester && record.mark.source !== 'replay'))
    )
      return;
    const subject = subjectFromRecord(record, {
      timeline: this.tradeTimeline.data(),
      paper: this.paperTrades(),
      replay: replaying ? this.observedTrades() : null,
      tester: (key, n) => {
        const run = this.strategyRun();
        if (!run || run.item.key !== key || !this.knownRun(run.result, run)) return null;
        const trade = run.result.strategy?.trades.find((t) => t.number === n);
        return trade
          ? testerTradeFacts(run.result, trade, { series: true, precision: this.precision() })
          : null;
      },
      currencyOf: (id) => this.accountScope.accounts().find((a) => a.id === id)?.currency ?? null,
      pipSize: this.pipSize(),
      priceDecimals: this.precision(),
      cutMs: Number.isFinite(until) ? until : undefined,
    });
    if (subject)
      this.tradeInspectorSubject.set({
        ...subject,
        timelineAccounts:
          !replaying && this.displayAuth.hasPermission(Permission.OrdersRead)
            ? [...this.accountScope.accountIds()]
            : [],
      });
  }

  revealMismatch(timeMs: number): void {
    const subject = this.tradeInspectorSubject();
    if (
      !this.readability ||
      !subject ||
      subject.symbol.toUpperCase() !== this.symbol().toUpperCase() ||
      !sameSeries(this.barsFor(), { symbol: this.symbol(), resolution: this.resolution() })
    )
      return;
    if (!this.host()?.revealTime(timeMs)) {
      this.notify.warning(
        'No loaded candle covers the mismatch on this chart. Check the interval and loaded history.',
      );
      return;
    }
    // The dock can cover the entire plot on small screens.
    this.closeTradeInspector();
  }

  closeTradeInspector(): void {
    this.tradeInspectorSubject.set(null);
    this.host()?.focusChart();
  }

  readonly chartDisplay = computed<ChartDisplayData | null>(() =>
    this.readability
      ? {
          context: JSON.stringify([
            this.displayIdentity(),
            this.accountScope.accountIdsKey(),
            this.symbol(),
            this.resolution(),
            this.replayLimited() ? this.informationCut().until : null,
          ]),
          preferences: this.overlaySettings.display(),
          fit: this.overlaySettings.fit(),
          tester: this.inspectorSource(),
          records: this.displayRecords(),
          unavailable: this.unavailableIds(),
          eventOpacity: this.overlaySettings.layerGroupOpacity('events'),
          units: this.facts(),
          strategiesReadable: !!this.strategiesOnChart?.allowed(),
        }
      : null,
  );

  temporaryOrdersFit(): void {
    this.overlaySettings.temporaryFit.set('orders');
    this.host()?.autoScalePrice();
  }

  readonly overlays = computed(() =>
    this.readability
      ? !this.liveSymbol()
        ? []
        : readableTradeLines({
            symbol: this.symbol(),
            positions: this.showPositions() ? this.tradeLayers.openPositions() : [],
            orders: this.showOrders() ? this.tradeLayers.workingOrders() : [],
            paper:
              this.showPositions() && this.overlaySettings.display().density?.paper !== 'off'
                ? this.paperTrades()
                : [],
            external: this.showPositions() ? (this.exposure()?.externalEntries ?? []) : [],
            inScope: this.inTradeScope(),
            quote: this.liveQuote(),
            units: this.facts(),
            currencyOf: (id) =>
              this.accountScope.accounts().find((a) => a.id === id)?.currency ?? null,
          })
      : [...this.positionOverlays(), ...this.orderOverlays(), ...this.paperOverlays()],
  );
  readonly markers = computed(() =>
    this.readability
      ? []
      : [
          ...this.signalMarkers(),
          ...this.rungMarkers(),
          ...this.closedTradeMarkers(),
          ...this.paperMarkers(),
          ...this.tradeTimeline.markers(),
          ...this.analysisMarkers(),
          ...this.replay.markers(),
          ...this.rollMarkers(),
        ],
  );

  // ── SP-I5 (analysis): the analysis panel, its plan / watch overlay and the watches' fire markers ──
  /** The analysis panel is open (its overlay stays drawn when it is closed). */
  readonly analysisOpen = signal(false);
  /** The symbol's watches' fires, touches, call-offs and script steps (`app-chart-analysis` fills it). */
  readonly analysisMarkers = signal<ChartMarker[]>([]);
  /** Watches and monitors on the chart — fire / step / call-off marks and their price lines (overlays menu; saved with the layout). */
  readonly showWatchMarks = this.overlaySettings.showWatchMarks;
  /** A trade an analysis proposed, opened in the order ticket (paper, at market — nothing is sent until Submit). */
  onAnalysisTicket(prefill: TicketPrefill): void {
    this.ticketPrefill.set({ ...prefill });
  }

  // ── BX-1 (trading): the chart strategy's trade timeline — backtest, live session, paper and broker fills ──
  /** b9-maint: {@link ChartTradeTimeline}. */
  private readonly tradeTimeline = new ChartTradeTimeline({
    readability: this.readability
      ? {
          identity: this.readerIdentity,
          strategies: () => this.displayAuth.hasPermission(Permission.StrategiesRead),
          orders: () => this.displayAuth.hasPermission(Permission.OrdersRead),
          accountIdsKey: () => this.accountScope.accountIdsKey(),
          accountIds: () => this.accountScope.accountIds(),
        }
      : undefined,
    cut: this.informationCut,
    // A computed, as before: the timeline reloads when the strategy changes, not on every run of it.
    strategyId: computed(() => this.strategyRun()?.item.strategyId ?? null),
    symbol: () => this.symbol(),
    bars: () => this.bars(),
    scriptStrategies: inject(ScriptStrategyService),
  });
  /** The timeline is drawn (overlays menu "Trade timeline"); it needs an engine strategy script on the chart. */
  readonly showTradeTimeline = this.tradeTimeline.show;
  /** What the drawn timeline holds, or why nothing is drawn (the overlays menu shows it). */
  readonly tradeTimelineInfo = this.tradeTimeline.info;
  /** Trade layers, each its own toggle ({@link ChartOverlaySettings}). */
  readonly showPositions = this.overlaySettings.showPositions;
  readonly showOrders = this.overlaySettings.showOrders;
  readonly showOverlays = this.overlaySettings.showOverlays;
  readonly showClosedTrades = this.overlaySettings.showClosedTrades;
  readonly fitTradeLines = this.overlaySettings.fitTradeLines;
  readonly anyTradeOverlay = this.overlaySettings.anyTradeOverlay;

  // ── Analytical overlays ──────────────────────────────────────────────────
  //
  // Derived from the loaded bars, not fetched. The chart host computes them; these are the
  // toggles the toolbar drives.
  readonly showVolumeProfile = this.overlaySettings.showVolumeProfile;
  readonly volumeProfileMode = this.overlaySettings.volumeProfileMode;
  readonly vpMenuOpen = signal(false);
  readonly showSupportResistance = this.overlaySettings.showSupportResistance;
  readonly showStructure = this.overlaySettings.showStructure;
  readonly profileExtras = this.overlaySettings.profileExtras;

  /** Layer groups (PR-5), saved with the layout. */
  readonly layerGroups = this.overlaySettings.layerGroups;

  /** The estimated-delta study, which is a PANE study rather than a price overlay. */
  readonly deltaOn = computed(() => this.active().some((i) => i.defId === 'est-delta'));

  toggleDelta(): void {
    const existing = this.active().find((i) => i.defId === 'est-delta');
    if (existing) this.removeIndicator(existing.uid);
    else this.addIndicator('est-delta');
  }

  // ── Order flow (orderflow/): broker DOM heatmap, tick delta, footprint, spread ribbon, fills ──
  readonly orderFlow = this.overlaySettings.orderFlow;
  /** Multibook: the sources the consolidated heatmap may combine (every entitled source with a book). */
  readonly consolidatableSources = computed(() =>
    (this.orderFlowFeed.mdSources() ?? []).filter((s) => !!s.feeds?.book || !!s.feeds?.ticks),
  );
  /** Multibook: turn one source in or out of the consolidated heatmap (at least one stays in). */
  toggleConsolidatedSource(sourceId: string): void {
    const all = this.consolidatableSources().map((s) => s.sourceId);
    const current = all.filter((s) => this.overlaySettings.consolidatedHas(s));
    const next = current.includes(sourceId)
      ? current.filter((s) => s !== sourceId)
      : [...current, sourceId];
    if (!next.length) return;
    this.overlaySettings.setOrderFlowSource(consolidatedId(all, next));
  }
  /** Tick replay's book at the head for the depth panel (undefined outside tick replay). */
  readonly tickReplayBook = computed<OrderBookSnapshot | null | undefined>(() => {
    const head = this.replay.tickHead();
    const tick = this.replay.tick;
    if (head === null || !tick) return undefined;
    tick.version();
    const tape = tick.tape;
    if (!tape) return null;
    return bookToSnapshot(this.symbol(), tape.sourceId ?? 'recording', tape.bookAt(head));
  });
  /** Footprint rows: adaptive (about ten rows a typical bar) or a fixed height — MT5 points, else instrument ticks (UF02). */
  readonly footprintRowUnit = computed<'points' | 'ticks'>(() => {
    const f = this.facts();
    return !f.resolving && f.origin !== 'pair' && f.tickSize > 0 ? 'ticks' : 'points';
  });
  readonly footprintRowChoices = computed(() => footprintRowChoices(this.footprintRowUnit()));
  /** Bar Replay's head instant: every order-flow layer, and the depth panel, stop there (OF-5). Null when live. */
  readonly orderFlowReplayClip = computed(() => {
    if (!this.replay.active()) return null;
    // Book and tick readers use inclusive as-of instants.
    if (this.replayLimited()) return cutInstant(this.informationCut());
    // Tick replay: the head is an exact instant — every layer stops there.
    const tickHead = this.replay.tickHead();
    if (tickHead !== null) return tickHead;
    const intrabar = this.replay.cursor().sub !== null ? this.replay.intrabarSource() : null;
    const unit = resolutionMs(intrabar ?? this.resolution());
    return replayClipUtc(this.replay.headBar(), unit);
  });
  readonly orderFlowFeed = new OrderFlowFeed({
    settings: () => this.orderFlow(),
    symbol: () => this.symbol(),
    resolution: () => this.resolution(),
    bars: () => this.displayBars(),
    style: () => this.style(),
    view: () => this.host()?.orderFlowLayers.view() ?? null,
    accountIds: () => this.accountScope.accountIds(),
    accountKey: () => this.accountScope.accountIdsKey(),
    replayClip: () => this.orderFlowReplayClip(),
    precision: () => this.precision(),
    pipSize: () => this.pipSize(),
    now: () => this.serverClock.now(),
    facts: () => this.facts(),
    tickFootprint: (from, to) => {
      const tick = this.replay.tick;
      if (!tick || this.replay.tickHead() === null || !tick.tape) return null;
      tick.version();
      return footprintRowsFromTape(tick.tape, from, to);
    },
  });
  private readonly orders = inject(OrdersService);
  private readonly martingale = inject(MartingaleService);

  readonly showEvents = this.overlaySettings.showEvents;
  readonly minEventImpact = this.overlaySettings.minEventImpact;
  /** Shade the news blackout around Tier-1 events (CC-I2); saved with the layout. */
  readonly showBlackout = this.overlaySettings.showBlackout;
  /** b9-maint: economic events, blackout shading and event relevance ({@link ChartEventsState}); aliased below. */
  readonly eventsState = new ChartEventsState({
    cut: this.informationCut,
    symbol: () => this.symbol(),
    facts: () => this.facts(),
    currentPair: () => this.currentPair(),
    bars: () => this.bars(),
    replayActive: () => this.replayActive(),
    displayBars: () => this.displayBars(),
    showEvents: this.overlaySettings.showEvents,
    minEventImpact: this.overlaySettings.minEventImpact,
    showBlackout: () => this.showBlackout(),
    feed: this.feed,
    instruments: this.instruments,
    eventsFeed: inject(ChartEventsService),
  });
  /** Economic events on the time axis. */
  readonly events = this.eventsState.events;
  readonly blackout = this.eventsState.blackout;
  readonly eventRelevance = this.eventsState.eventRelevance;
  readonly paneScope = this.eventsState.paneScope;
  readonly exchangeSessions = this.eventsState.exchangeSessions;
  readonly technicalsSessionWords = this.eventsState.technicalsSessionWords;
  readonly pairCurrencies = this.eventsState.pairCurrencies;
  readonly chartEvents = this.eventsState.chartEvents;
  readonly hiddenEvents = computed(() =>
    this.readability && this.overlaySettings.display().density?.events === 'off'
      ? this.chartEvents()
          .filter((event) => passesImpact(event.impact, this.minEventImpact()))
          .map(
            (event) =>
              new Date(event.time).toISOString() + ' · ' + event.currency + ' · ' + event.title,
          )
      : [],
  );
  readonly hiddenMarks = computed(() => this.host()?.hiddenMarks() ?? 0);
  readonly requiredOverflow = computed(() => this.host()?.requiredOverflow() ?? 0);
  inspectHidden(): void {
    this.host()?.inspectHidden();
  }
  readonly blackoutTitle = this.eventsState.blackoutTitle;
  readonly eventBands = this.eventsState.eventBands;
  /**
   * The line under a study in the studies strip: why a pane is empty (UA03) — the engine's reason or "FX pairs only".
   */
  /** {@link studyNote} bound to the page, for the studies strip's input. */
  readonly studyNoteOf = (item: ActiveIndicator): string | null => this.studyNote(item);
  studyNote(item: ActiveIndicator): string | null {
    if (item.defId === 'exchange-sessions')
      return exchangeSessionsNote(this.exchangeSessions(), this.symbol());
    const pane = this.externalPanes().find((p) => p.uid === item.uid)?.note;
    if (pane) return pane;
    // UA07: a volume study says what its volume is (and that a delta is estimated). Only once C1 has said it.
    if (!this.feed.factsOf(this.symbol())) return null;
    return volumeStudyNote(
      item.defId,
      this.volumeKind(),
      this.facts().instrument.baseCurrency,
      item.params,
    );
  }
  // ── Watchlist ────────────────────────────────────────────────────────────
  //
  // Prices come from the same throttled `priceUpdated` stream the chart uses,
  // so the panel costs one extra map rather than 23 more polls.
  readonly watchlistOpen = signal(loadWatchlistOpen());
  readonly dockWidth = signal(loadDockWidth());
  /** Symbols the watchlist panel shows, for the live-price subscription. */
  readonly watchlistSymbols = signal<string[]>([]);
  readonly liveBids = computed(() => {
    const out: Record<string, number> = {};
    for (const [sym, q] of Object.entries(this.prices())) out[sym] = q.bid;
    return out;
  });
  /** Ticks every 30 s while the tab is visible, so the headline's age keeps moving (SP-11: it was computed once). */
  private readonly headlineClock = signal(Date.now());
  private readonly headlineTick = this.scheduler.every('headline-age', 30_000, () =>
    this.headlineClock.set(Date.now()),
  );
  readonly watchHeadline = computed<WatchHeadline | null>(() => {
    const a = this.articles()[0];
    if (!a) return null;
    return {
      title: a.title,
      source: a.sourceName,
      at: headlineAge(a.publishedAtUtc, this.headlineClock()),
    };
  });
  /** The SP-I9 side panels (notes, broker depth, sentiment, account), one at a time beside the page's own panes. */
  readonly chartPanels = inject(ChartPanelsState);
  /** The symbol's exchange-traded instrument (fundamentals rail button), or null for every MT5 symbol. */
  readonly venueInstrument = computed(() => venueInstrumentFor(this.symbol()));

  // ── Technicals view ("More technicals") ──────────────────────────────────
  // Laid over the chart area rather than replacing it, so the chart stays
  // mounted and "Back to chart" returns to exactly the same state.
  readonly technicalsOpen = signal(false);
  /** "More seasonals": the Seasonals view, laid over the chart the same way. */
  readonly seasonalsOpen = signal(false);
  readonly currentPair = computed(() =>
    this.symbols().find((p) => (p.symbol ?? '').toUpperCase() === this.symbol().toUpperCase()),
  );

  /** A Technicals row's indicator, with that row's inputs, onto the chart — then show the chart. */
  addStudyFromTechnicals(study: StudyRef): void {
    this.addIndicator(study.id, study.params);
    this.technicalsOpen.set(false);
  }

  // ── Side panes: Details and News ─────────────────────────────────────────
  /** b9-maint: the side panes, calendar filters and news ({@link ChartNewsPane}); aliased below. */
  readonly newsPane = new ChartNewsPane({
    symbol: () => this.symbol(),
    symbols: () => this.symbols(),
    eventRelevance: () => this.eventRelevance(),
    pairCurrencies: () => this.pairCurrencies(),
    details: () => this.details(),
    watchlistOpen: () => this.watchlistOpen(),
    chartPanels: this.chartPanels,
    newsIntel: inject(NewsIntelService),
    destroyRef: this.destroyRef,
  });
  readonly sidePane = this.newsPane.sidePane;
  readonly calendarAll = this.newsPane.calendarAll;
  readonly calendarMinImpact = this.newsPane.calendarMinImpact;
  readonly calendarEvent = this.newsPane.calendarEvent;
  readonly calendarCurrencies = this.newsPane.calendarCurrencies;
  readonly articles = this.newsPane.articles;
  readonly newsAnalysis = this.newsPane.newsAnalysis;
  readonly newsLoading = this.newsPane.newsLoading;
  readonly newsFocus = this.newsPane.newsFocus;

  /**
   * Symbol facts for the Details pane, assembled from what the console already
   * knows rather than a new endpoint: the pair's own metadata, the loaded bar
   * range, and the session's move — the 17:00 New York session on every
   * timeframe once the symbol's session is known, the UTC day on 1m … 1h
   * before then (`currentDayBars`).
   */
  readonly details = computed(() => {
    const symbol = this.symbol();
    const pair = this.symbols().find((p) => (p.symbol ?? '').toUpperCase() === symbol);
    const bars = this.observedBars();
    const first = bars[0];
    const last = bars[bars.length - 1];
    const today = currentDayBars(bars, this.tradingCalendar()?.dayOf);
    const dayOpen = today[0]?.open ?? null;
    // Bug b1-2 / UI leftover: an equity or index CFD's pair row reads "USD / USD · Forex"; the description, the kind
    // and the sizing come from the instrument facts (FX: the pair's own numbers, as before).
    const f = this.facts();
    return {
      symbol,
      isFx: f.isFx,
      description: instrumentDescription(f.instrument) ?? symbol,
      kind: instrumentKindLabel(f.instrument, this.feed.factsOf(symbol)?.assetClass),
      quantityUnit: f.quantityUnit,
      base: pair?.baseCurrency ?? f.instrument.baseCurrency ?? '—',
      quote: pair?.quoteCurrency ?? f.quoteCurrency ?? '—',
      digits: f.precision,
      contractSize: f.isFx ? (pair?.contractSize ?? null) : f.contractValue,
      minLot: f.isFx ? (pair?.minLotSize ?? null) : f.minQuantity,
      maxLot: f.isFx ? (pair?.maxLotSize ?? null) : f.maxQuantity,
      lotStep: f.isFx ? (pair?.lotStep ?? null) : f.quantityStep,
      bars: bars.length,
      from: first ? this.barTimeLabel(first) : '—',
      to: last ? this.barTimeLabel(last) : '—',
      last: last?.close ?? null,
      dayOpen,
      dayHigh: today.length ? Math.max(...today.map((b) => b.high)) : null,
      dayLow: today.length ? Math.min(...today.map((b) => b.low)) : null,
      dayChangePct:
        dayOpen && last && dayOpen !== 0 ? ((last.close - dayOpen) / dayOpen) * 100 : null,
    };
  });
  readonly prices = signal<Record<string, { bid: number; prev: number }>>({});

  // ── Bar replay (CC-I4) ───────────────────────────────────────────────────
  //
  // Replay is a VIEW over the loaded bars: it shows a prefix of them, and with intrabar steps the
  // next bar forming from its 1m (1h above a day) bars. Everything downstream — indicators, the
  // legend, drawings — follows the plotted bars, so they rewind for free and an indicator cannot
  // see bars from the future. Its paper trades stay in this tab (`replay/paper-broker.ts`).
  readonly replay = this.createReplay();

  private createReplay(): ReplayController {
    // The selector can lead the candles through a pending or failed reload.
    // Both replay feeds must follow the series they will be folded into.
    const replaySymbol = () =>
      (this.readability ? this.session.barsFor()?.symbol : undefined) ?? this.symbol();
    // Keep the main chart's precision and distance hints for a held
    // instrument. Never take them from the incoming symbol's ticket.
    const heldFacts = computed(() => {
      const symbol = replaySymbol();
      if (symbol === this.symbol()) return null;
      return instrumentFacts(symbol, {
        pair:
          this.symbols().find((p) => (p.symbol ?? '').toUpperCase() === symbol.toUpperCase()) ??
          null,
        refPrice: () => this.bars().at(-1)?.close ?? null,
        digitsHint: () =>
          decimalsOfPrices(
            this.bars()
              .slice(-50)
              .map((b) => b.close),
          ),
      });
    });
    return new ReplayController({
      readability: this.readability,
      bars: () => this.bars(),
      heldResolution: () => this.session.barsFor()?.resolution,
      resolution: () => this.resolution(),
      digits: () => heldFacts()?.precision ?? this.precision(),
      // UI03: the instrument's own money — 100 000 per FX lot as always, tick value ÷ tick off FX, inverse in the coin.
      symbolFacts: () => {
        const f = heldFacts() ?? this.facts();
        return {
          pipSize: f.distanceUnit,
          unitLabel: f.distanceLabel,
          valuePerPrice: f.valuePerPrice,
          inverse: f.inverse,
          contractValue: f.contractValue,
        };
      },
      fetchIntrabar: (resolution, fromMs, toMs, count) =>
        this.feed.getBars(replaySymbol(), resolution, fromMs, toMs, count).then((r) => r.bars),
      tickData: {
        history: (req) => this.mdApi.history(req),
        symbol: replaySymbol,
        // The consolidated book has no tick tape: tick replay then reads the automatic source.
        sourceId: (): string | null => {
          const s = this.orderFlow().sourceId;
          if (isConsolidatedId(s)) return null;
          // UF07: a picked source that does not carry this symbol (a crypto exchange on an FX chart) → automatic.
          const list: readonly MdSource[] = this.orderFlowFeed.mdSources() ?? [];
          const src = list.find((x) => x.sourceId === s);
          return src && !sourceCarries(src, replaySymbol()) ? null : s;
        },
        now: () => this.serverClock.now(),
      },
    });
  }

  readonly replayActive = this.replay.active;
  readonly replayingTrade = computed(() => this.readability && !!this.replay.tradeFocus());
  readonly replayIndex = this.replay.index;
  readonly replayPlaying = this.replay.playing;
  readonly replaySpeed = this.replay.speed;

  /** What the chart actually plots — the full series, or the replay's bars. */
  readonly displayBars = this.replay.view;

  readonly replayAtEnd = this.replay.atEnd;
  /** The last closed bar, null outside replay and before the first close. */
  readonly replayClosedHead = this.replay.closedHead;
  /**
   * Bar Replay's head: the open (Unix ms) of the last closed bar, if any. The
   * scripts run to it (PC-08, PC-I8) — never a bar past it, nor the bar forming from intrabar steps.
   */
  readonly replayHead = computed(() => this.replayClosedHead()?.time ?? null);
  /** b9-maint: range presets, go-to-date and Bar Replay's controls ({@link ChartTimeNavigator}); the template reads `timeNav`. */
  readonly timeNav = new ChartTimeNavigator({
    bars: () => this.bars(),
    historyComplete: () => this.historyComplete(),
    resolution: () => this.resolution(),
    timezone: () => this.timezone(),
    host: () => this.host(),
    loadOlder: (current) => this.session.loadOlder(current),
    captureHistoryScope: this.readability ? () => this.session.captureHistoryScope() : undefined,
    historyReady: () =>
      sameSeries(this.session.barsFor(), { symbol: this.symbol(), resolution: this.resolution() }),
    selectResolution: (r) => this.selectResolution(r),
    replay: this.replay,
    stopReplayRuns: () => this.engine.replayRuns.stopAll(),
    barTimeLabel: (bar) => this.barTimeLabel(bar),
    formatTime: (ms) => this.formatTime(ms),
    notify: inject(NotificationService),
    restoreLiveViewport: this.readability,
    captureLinkedViews: this.readability ? () => this.captureLinkedViews() : undefined,
  });
  /** The indicators' engine replay sessions: a head moving forward executes only the new bars (CC-I4). */
  private readonly replayScripts = new ReplayScriptSessions(
    inject(ScriptingRunService),
    this.readability ? () => this.secondaryReader() : undefined,
  );
  /** US02b: the drawing-tool state (armed tool, magnet, stay-in-drawing, the rail's families and flyouts). */
  private readonly recentTools = this.readability ? inject(RecentDrawingTools) : null;
  readonly drawingTools = new ChartDrawingTools({
    readPref,
    writePref,
    favorites: inject(DrawingFavorites),
    noteRecent: (kind) => this.recentTools?.note(kind),
  });
  readonly tools = this.drawingTools.tools;
  readonly tool = this.drawingTools.tool;
  readonly magnet = this.drawingTools.magnet;
  readonly magnetMenuOpen = this.drawingTools.magnetMenuOpen;
  /** What the chart applies: off, or the chosen strength. */
  readonly magnetMode = this.drawingTools.magnetMode;
  /** TV "Stay in drawing mode". */
  readonly stayInDrawing = this.drawingTools.stayInDrawing;
  /** Group whose rail flyout is open, or null. */
  readonly railFlyout = this.drawingTools.railFlyout;
  /** Drawing whose Settings dialog is open. */
  readonly settingsFor = signal<string | null>(null);
  /** Built-in study whose Settings dialog is open (DR-I4). */
  readonly studySettingsFor = signal<string | null>(null);
  readonly studySettingsStudy = computed(
    () => this.active().find((i) => i.uid === this.studySettingsFor()) ?? null,
  );
  /**
   * What a new Long / Short Position is placed with (DR-I9): the account in scope (one account, or the only live
   * one), its equity and currency, and this symbol's contract size, pip and quote→account rate.
   */
  readonly positionFacts = computed(() => {
    const selected = this.accountScope.selected();
    const live = this.accountScope.liveAccounts();
    const account =
      typeof selected === 'number'
        ? (this.accountScope.accounts().find((a) => a.id === selected) ?? null)
        : live.length === 1
          ? live[0]
          : null;
    // US07: the instrument's facts (UI01), not the pair's contract size — a non-pair symbol had no money at all.
    const facts = positionAccountFacts({
      account,
      facts: this.facts(),
      price: this.bars().at(-1)?.close ?? 0,
    });
    return facts ? { ...facts } : null;
  });
  /** SP-I4 (trading): the order ticket is open, and the values a "Stage…" opens it with. */
  readonly ticketOpen = signal(false);
  /** The account scope's ids, for the chart's trading lines (the same filter the trade layer draws with). */
  readonly accountIdsInScope = computed(() => this.accountScope.accountIds());
  /** P1-E / H3: the scope's accounts with their type, for the chart's live-edit Demo-only gate. */
  protected readonly scopeAccounts = computed(() => this.accountScope.accounts());
  /** P1-E: completed reads of the open positions / working orders (unknown-outcome holds wait for two). */
  protected readonly positionsReadSeq = computed(() => this.tradeLayers.positionsReadSeq());
  protected readonly ordersReadSeq = computed(() => this.tradeLayers.ordersReadSeq());
  readonly ticketPrefill = signal<TicketPrefill | null>(null);

  /** A ticket went through: the trade layers show the new position / order once the engine reports it. */
  onTicketSubmitted(): void {
    this.scheduleTradeRefresh({ symbol: this.symbol() });
  }

  /** SP-I3: a position or order was changed from the chart (or a change was refused): re-read the trade layers. */
  onChartTradeChanged(): void {
    this.loadTradingOverlays();
  }

  /**
   * "Stage…" on a Long / Short Position (DR-I9 → SP-I4): the order ticket opens with the tool's side, stop and target,
   * in paper at market (the drawn entry is kept for a live "At price" order). The chart sends nothing until Submit,
   * and the engine judges the ticket again then.
   */
  stageOrder(id: string): void {
    const d = this.drawings.allDrawings().find((x) => x.id === id);
    const prefill = d ? positionOrderPrefill(d, this.symbol()) : null;
    if (!prefill?.direction) return;
    this.ticketPrefill.set({
      direction: prefill.direction,
      entry: prefill.entryPrice ?? null,
      stop: prefill.stopLoss ?? null,
      target: prefill.takeProfit ?? null,
    });
  }

  /** The studies' names by uid (the object tree names the pane a drawing is in, DR-I10). */
  readonly studyLabels = computed(() =>
    Object.fromEntries(this.active().map((i) => [i.uid, this.labelFor(i)])),
  );
  private readonly studyDialog = viewChild(StudySettingsDialogComponent);
  /** Right-click menu on a drawing (page-relative coordinates). */
  readonly drawingMenu = signal<{ id: string; x: number; y: number } | null>(null);
  readonly scaleMode = signal<ScaleMode>('normal');
  /** TradingView's "Invert scale" (CC-I9). */
  readonly invertScale = signal(false);
  /** The side the price scale sits on (CC-I9). */
  readonly scaleSide = signal<'right' | 'left'>('right');
  /** Whether the price scale fits the visible bars on its own, as the chart reports it (CC-19). */
  readonly autoScaleOn = signal(true);
  /** Lines where each trading day begins on intraday charts (CC-I9), saved with the layout. */
  readonly sessionBreaks = signal(false);
  /** TradingView's countdown to bar close under the last-price label (saved with the layout). */
  readonly showCountdown = signal(true);
  /** When this chart's symbol last had a live price (client ms): a silent feed hides the countdown. */
  readonly liveAt = signal<number | null>(null);
  /**
   * Chart live v2: the chart symbol's last price for the feed-age label ("0.3 s ago"). Not a signal on purpose — every
   * tick updates it and the chart host reads it from its own timer outside Angular, so ticks cause no change detection.
   */
  readonly feedAge = new FeedAgeClock();
  readonly objectTreeOpen = signal(false);
  readonly dashOptions: DashStyle[] = ['solid', 'dashed', 'dotted'];

  // ── Workspace: layouts, templates, timezone, chrome ──────────────────────
  readonly layoutStore = inject(ChartLayoutStore);
  /** US07: per asset class, the timeframe and study template a symbol of that class opens with (opt-in). */
  readonly classDefaults = inject(AssetClassDefaultsService);
  readonly assetClassName = ASSET_CLASS_NAME;
  /** US07: the chart symbol's asset class, as the instrument facts say (null while resolving). */
  readonly symbolClass_ = computed(() => (this.facts().resolving ? null : this.facts().assetClass));
  /** US07: this class's default (the templates menu shows and edits it). */
  readonly classDefault = computed(() => {
    const cls = this.symbolClass_();
    return cls ? (this.classDefaults.defaults()[cls] ?? null) : null;
  });

  /** US07: use the current timeframe (or, again, none) for every symbol of this class. */
  toggleClassResolution(): void {
    const cls = this.symbolClass_();
    if (!cls) return;
    const on = this.classDefault()?.resolution === this.resolution();
    this.classDefaults.set(cls, 'resolution', on ? undefined : this.resolution());
  }

  /** US07: open every symbol of this class with `templateId` (or, again, with none). */
  toggleClassTemplate(templateId: string, ev: Event): void {
    ev.stopPropagation();
    const cls = this.symbolClass_();
    if (!cls) return;
    const on = this.classDefault()?.templateId === templateId;
    this.classDefaults.set(cls, 'templateId', on ? undefined : templateId);
  }
  readonly timezones = CHART_TIMEZONES;
  readonly timezone = signal<string>('UTC');
  readonly layoutMenuOpen = signal(false);
  readonly contextMenu = signal<{
    x: number;
    y: number;
    price: number | null;
    /** A derived level under the click (PR-7): its alert is offered at the level's exact price. */
    level?: AlertableLevel | null;
  } | null>(null);
  private readonly notify = inject(NotificationService);
  /** The page's questions (names, deletions) in the console's dialog, not the browser's (CC-I11). */
  private readonly dialogs = inject(ScriptDialogService);
  /**
   * Whether the page is fullscreen, as the browser says (CC-20): leaving with Esc fires only
   * `fullscreenchange`, so the button stayed lit and the assistant read the wrong state.
   */
  readonly isFullscreen = signal(false);
  private readonly followFullscreen = (() => {
    if (typeof document === 'undefined') return;
    const sync = () => {
      if (this.readability) this.holdDisplayRanges();
      this.isFullscreen.set(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', sync);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('fullscreenchange', sync));
  })();

  /**
   * Box size for the price-based styles, as a multiple of ATR.
   *
   * An absolute price would be useless across timeframes — 10 pips is a
   * sensible Renko brick on H1 and absurd on D1 — so the operator scales the
   * ATR-derived default rather than replacing it.
   */
  readonly boxSizeAtr = signal(1);
  /**
   * The price-based styles' box (CC-I10): by ATR (`boxSizeAtr` × ATR(14), measured at load) or in pips
   * (`boxPips`, TradingView's "Traditional"). Saved with the layout.
   */
  readonly boxMethod = signal<'atr' | 'pips'>('atr');
  readonly boxPips = signal(10);
  /** Renko's "Show wicks". */
  readonly renkoWicks = signal(false);
  /** Line break: lines a reversal must break. */
  readonly lineBreakLines = signal(3);
  /** Point & Figure: the reversal, in boxes (CC-I10; TradingView's default 3). */
  readonly pnfReversal = signal(3);
  /** One display unit of this symbol, in price: the pip on FX (ten points on fractional quotes), else its tick/point. */
  readonly pipSize = computed(() => this.facts().distanceUnit);

  /**
   * Where the symbol's market stands (UD08): the ENGINE's session state (`MarketSessionService`, read at the next
   * open / close, paused while hidden) — pre / regular / post / break / closed with a countdown — plus what only the
   * chart sees: a stale feed, prices arriving while the calendar says closed, the closure's name. It replaced a guess
   * from the newest bar's age with FX rules (crypto "closed" on a quiet minute). Without an engine answer the old
   * reading from the data remains, labelled as such ({@link marketView}).
   */
  private readonly marketSessions = inject(MarketSessionService);
  private readonly marketWatch = effect((onCleanup) => {
    const symbol = this.symbol();
    onCleanup(untracked(() => this.watchMarkets(symbol)));
  });
  private watchMarkets(symbol: string): () => void {
    const pair = this.readability && parseSynthetic(symbol);
    if (!pair) return this.marketSessions.watch(symbol);
    const first = this.marketSessions.watch(pair.a);
    const second = this.marketSessions.watch(pair.b);
    return () => {
      first();
      second();
    };
  }
  /** Re-evaluated every 30 s, so "Feed stale" and the data fallback follow the clock without a tick. */
  private readonly marketClock = (() => {
    const now = signal(Date.now());
    this.scheduler.every('market-clock', 30_000, () => now.set(Date.now()));
    return now;
  })();
  /** P1-DATA (C26): the quote-age row follows a 5 s clock (only behind chart-readability). */
  private readonly qualityClock = (() => {
    const now = signal(Date.now());
    if (this.readability) this.scheduler.every('quality-clock', 5_000, () => now.set(Date.now()));
    return now;
  })();
  private readonly gapsMemo = new MissingIntervalsMemo();
  /** P1-DATA (C26): one worded data-quality model for the chart; null with chart-readability off. */
  readonly dataQuality = computed<DataQuality | null>(() => {
    if (!this.readability) return null;
    const symbol = this.symbol();
    const resolution = this.resolution();
    const bars = this.observedBars();
    const facts = this.feed.factsOf(symbol);
    const nowMs = Math.max(this.qualityClock(), this.liveAt() ?? 0);
    const stored = this.session.lastStoredBarTime;
    const forming = stored === null ? 0 : bars.filter((b) => b.time > stored).length;
    const zone = this.timezone();
    const replaying = this.replayActive();
    const liveSourceId = replaying ? null : this.liveSourceId();
    const sourceId = liveSourceId ?? facts?.source?.id;
    return dataQuality({
      symbol,
      resolution,
      intervalLabel: this.resolutionLabel(resolution),
      source: facts?.source,
      liveSourceId,
      delayedMinutes: replaying
        ? null
        : (this.quoteDelay() ?? this.orderFlowFeed.tickDelay(sourceId)),
      notEntitled: this.candleRefusal(),
      cmeLabel: replaying ? null : this.orderFlowFeed.cmeQualityLabel(),
      volumeKind: facts?.volumeKind ?? null,
      market: this.marketView(),
      feedAgeMs: this.feedAge.ageMs(nowMs, this.serverClock.skewMs()),
      olderLeg: this.feedAge.olderLeg,
      replay: replaying,
      gaps: this.gapsMemo.read({
        bars,
        resolution,
        calendar: this.calendarOf(symbol),
        headMs: replaying ? this.replayHead() : null,
        lastForming: forming > 0,
        // CME metals break daily 17:00–18:00 New York; the engine's session (1700-1700) does not say so yet.
        dailyBreak: knownDailyBreakFor(symbol),
      }),
      formingBars: forming,
      chartTimezone: zone,
      chartTimezoneLabel: this.timezones.find((t) => t.id === zone)?.label ?? null,
      session: this.sessionSpec(),
      facts: this.facts(),
      style: this.style(),
      scriptsOnChart: this.scriptResults().length,
      nowMs,
    });
  });
  readonly marketView = computed<MarketView>(() => this.readMarketView());
  private readMarketView(): MarketView {
    const symbol = this.symbol();
    const bars = this.observedBars();
    const last = bars[bars.length - 1];
    const step = resolutionMs(this.resolution()) ?? 60_000;
    const pair = this.readability && parseSynthetic(symbol);
    const state = pair ? undefined : this.marketSessions.stateOf(symbol);
    const leg = (name: string) => {
      const print = this.legPrints?.get(name)?.quotedAt;
      return {
        symbol: name,
        state: this.marketSessions.stateOf(name),
        liveAt: print === undefined ? undefined : print - this.serverClock.skewMs(),
      };
    };
    return marketView({
      state,
      legs: pair ? [leg(pair.a), leg(pair.b)] : undefined,
      calendarCode: pair
        ? null
        : (state?.calendarCode ?? this.feed.factsOf(symbol)?.calendarCode ?? null),
      closures: pair ? null : (this.sessionSpec()?.closures ?? null),
      liveAt: this.liveAt() ?? 0,
      lastBarEnd: last ? (last.closeTime ?? last.time + step) : null,
      nowMs: Math.max(this.marketClock(), this.liveAt() ?? 0),
    });
  }
  // ── UD11: continuous futures (adjusted / raw, roll markers) and equity adjustment ──
  readonly seriesAdjustments = new ChartSeriesAdjustments({
    symbol: () => this.symbol(),
    bars: () => this.bars(),
    precision: () => this.precision(),
    assetClass: () => this.facts().assetClass,
    selectSymbol: (symbol) => this.selectSymbol(symbol),
    reload: () => this.reload(),
    feed: this.feed,
    futuresRolls: inject(FuturesRollsService),
  });
  readonly rollMarkers = this.seriesAdjustments.rollMarkers;
  readonly seriesOptions = this.seriesAdjustments.seriesOptions;

  /** The legend's three-state tone (kept for older bindings): open / closed / stale. */
  readonly marketStatus = computed<'open' | 'closed' | 'stale'>(() => this.marketView().tone);

  /** US05: the polite live region's message (symbol + market state on a change, the price at most every 30 s). */
  readonly liveMessage = signal('');
  private readonly announcer = new ChartAnnouncer();
  private readonly announce = effect(() => {
    const close = this.observedBars().at(-1)?.close;
    const input = {
      symbol: this.synthetic() ? syntheticTitle(this.synthetic()!) : this.symbol(),
      interval: this.resolutionLabel(this.resolution()),
      market: this.marketView().label || null,
      price: close === undefined ? null : close.toFixed(this.precision()),
    };
    untracked(() => {
      const message = this.announcer.next(input, Date.now());
      if (message) this.liveMessage.set(message);
    });
  });
  /** What the bars are (UD07): kind, source, exchange, contract, perpetual, volume unit, adjustment. */
  readonly symbolChips = computed((): SymbolChip[] => {
    // US04: a spread / ratio symbol says what it is and how it was built.
    const syn = this.synthetic();
    if (syn)
      return [
        {
          id: 'synthetic',
          text: syn.kind === 'ratio' ? 'Synthetic ratio' : 'Synthetic spread',
          title:
            this.syntheticNote() ?? syntheticNotice(syn, { carriedA: 0, carriedB: 0, dropped: 0 }),
        },
      ];
    return symbolChips(
      this.feed.factsOf(this.symbol()),
      this.catalogueRow(this.symbol()),
      this.marketClock(),
    );
  });

  /** US04: the main symbol as a spread / ratio of two symbols (`RATIO(A,B)`, `SPREAD(A,B,m)`), or null. */
  readonly synthetic = computed(() => parseSynthetic(this.symbol()));
  /** US04: what the synthetic was built from (the legs held as of each bar), for its chip. */
  readonly syntheticNote = signal<string | null>(null);
  /** US04: the synthetic's live price from its legs' ticks. */
  private syntheticTicks = new SyntheticTicks();

  /** US04: open a compare dialog's ratio / spread as the main chart's symbol. */
  openSynthetic(spec: SyntheticSpec): void {
    this.selectSymbol(syntheticSymbol(spec));
  }

  // ── Split view ───────────────────────────────────────────────────────────
  //
  // The primary chart keeps every tool. Comparison panels are their own charts
  // with their own symbol, timeframe, bars and drawings — drawings are scoped
  // per symbol+timeframe, so each panel renders only its own.
  /** US02: the split view's other charts ({@link SplitPanelsController}); the page keeps their ties to the main chart. */
  readonly split = new SplitPanelsController({
    readScope: this.secondaryScope,
    retirePanel: this.readability ? (id) => this.linked.retirePanel(id) : undefined,
    refused: (symbol) => this.secondaryRefusal(symbol, 'panel'),
    feed: this.feed,
    isSessionResolution: (r) => isSessionResolution(r),
    noDataMessage: (symbol, r) =>
      noDataMessage(symbol, this.resolutionLabel(r), this.catalogueRow(symbol)),
    candidates: (taken) => panelCandidates(this.symbols(), this.instruments.all(), taken),
    mainSymbol: () => this.symbol(),
    mainResolution: () => this.resolution(),
    hostAt: (index) => this.panelHosts()[index],
    now: () => this.serverClock.now(),
    calendarOf: (symbol) => this.calendarOf(symbol),
    calendarCodeOf: (symbol) =>
      this.feed.factsOf(symbol)?.calendarCode ??
      this.panelFacts(symbol).instrument.tradingCalendarCode ??
      null,
    loadCalendar: (code) =>
      this.instruments.calendar(code).then((cal) => (cal ? exchangeSessionsOf(cal) : null)),
    linkSymbol: (id, symbol) => this.linked.linkSymbol(id, symbol),
    linkInterval: (id, r) => this.linked.linkInterval(id, r),
  });
  readonly splitLayout = this.split.layout;
  readonly comparePanels = this.split.panels;
  // Keep the controller's complete history intact for paging, swaps and return to live.
  readonly visiblePanels = computed(() => this.projectPanels());
  private projectPanels() {
    const panels = this.comparePanels();
    const limited = this.replayLimited();
    if (!limited && (!this.readability || !panels.some((p) => p.scripts.length))) return panels;
    const reader = this.readability ? this.readerIdentity() : undefined;
    return panels.map((panel) => {
      const scripts = panelScriptRows(panel.scripts, reader, (item, script) => {
        const reason = this.scriptDenial(item);
        if (reason || !this.linked?.needsSavedRefresh?.(script)) return reason;
        if (this.failedFocusMain(script))
          return 'Paused · the saved script could not be read. Reload to retry.';
        return (
          (script.ranTo !== null ? script.error : this.scriptFailures().get(item.key)?.message) ??
          'Paused · waiting for the saved script.'
        );
      });
      if (!limited && scripts === panel.scripts) return panel;
      return {
        ...panel,
        scripts,
        bars: limited ? this.closedBars(panel.bars, panel.resolution, panel.symbol) : panel.bars,
      };
    });
  }
  readonly visiblePanelLayers = computed(() => this.projectPanelLayers());
  private projectPanelLayers() {
    const layers = this.linked.panelLayerMap();
    if (!this.replayLimited()) return layers;
    const visible = new Map<string, ChartScriptLayer[]>();
    for (const panel of this.visiblePanels()) {
      const head = panel.bars.at(-1)?.time ?? null;
      visible.set(
        panel.id,
        (layers.get(panel.id) ?? []).filter((l) =>
          runKnownAt(
            this.informationCut(),
            l.result,
            head,
            lastPineClose(l.result, panel.bars, panel.resolution),
          ),
        ),
      );
    }
    return visible;
  }
  readonly splitLayouts = SPLIT_LAYOUTS;

  /**
   * The left rail, grouped as TradingView groups it: one button per family, the rest of the
   * family in a flyout. Fifty-odd single buttons in a column was a scroll hunt.
   */
  // ── Auto analysis (DR-I11) ────────────────────────────────────────────────────
  /** Which auto-analysis layers are on (a synced chart preference). */
  readonly autoAnalysis = signal<AutoAnalysisSettings>({
    trendlines: false,
    htfLevels: false,
    autoFib: false,
    ...readPref<Partial<AutoAnalysisSettings>>('autoAnalysis', {}),
  });
  readonly autoAnalysisOn = computed(() => {
    const a = this.autoAnalysis();
    return a.trendlines || a.htfLevels || a.autoFib;
  });
  readonly autoAnalysisLayers: { id: keyof AutoAnalysisSettings; label: string; hint: string }[] = [
    {
      id: 'trendlines',
      label: 'Trendlines',
      hint: 'Fitted trendlines, scored by touches, age and recency',
    },
    {
      id: 'htfLevels',
      label: 'HTF levels',
      hint: "The next higher timeframe's support and resistance",
    },
    { id: 'autoFib', label: 'Auto Fib', hint: 'Fibonacci retracement of the last zig-zag leg' },
  ];

  /** The menu's main switch: all layers on, or all off. */
  toggleAutoAnalysis(): void {
    const on = !this.autoAnalysisOn();
    this.setAutoAnalysis({ trendlines: on, htfLevels: on, autoFib: on });
  }

  toggleAutoLayer(id: keyof AutoAnalysisSettings): void {
    this.setAutoAnalysis({ ...this.autoAnalysis(), [id]: !this.autoAnalysis()[id] });
  }

  private setAutoAnalysis(next: AutoAnalysisSettings): void {
    this.autoAnalysis.set(next);
    writePref('autoAnalysis', next);
  }

  // ── Pattern & structure scorecard (DR-I8) ─────────────────────────────────────
  readonly scorecardOpen = signal(false);
  /** The live spread (ask − bid), for the scorecard's cost; null before a quote. */
  readonly liveSpread = computed(() => {
    const q = this.liveQuote();
    return q && q.ask !== null && q.ask > q.bid ? q.ask - q.bid : null;
  });
  /** The candlestick studies' trend filter (the first one's), as the scorecard reads them. */
  readonly scorecardTrend = computed<CandleTrendFilter>(() => {
    const c = this.active().find((a) => studyKind(a.defId) === 'candle-pattern');
    return c?.params['trend'] === 'none' ? 'none' : 'sma50';
  });
  /** The chart-pattern study's swing size (the first one's), else 5. */
  readonly scorecardDepth = computed(() => {
    const c = this.active().find((a) => studyKind(a.defId) === 'chart-pattern');
    const d = Number(c?.params['pivotDepth'] ?? 5);
    return Number.isFinite(d) && d >= 1 ? d : 5;
  });

  openScorecard(): void {
    this.openMenu.set(null);
    this.scorecardOpen.set(true);
  }

  /**
   * A scorecard row exported as a Pine strategy (DR-I8): a NEW, unsaved script in the Pine Editor — nothing is saved,
   * added to the chart or run until the operator does it.
   */
  openPineDraft(d: { name: string; source: string }): void {
    if (this.readability && !this.scriptAccess()?.allowed) {
      this.notify.error('Pine Editor needs access.viewer.');
      return;
    }
    this.scorecardOpen.set(false);
    this.assistSource.set(null);
    this.editorKey.set(null);
    this.editorCleared.set(true);
    this.editorDraft.set({ key: null, text: d.source });
    this.editor.pushAssist(d.source);
    this.editorOpen.set(true);
    this.frontDock('editor');
    this.notify.success(`${d.name} is in the Pine Editor as an unsaved draft.`);
  }

  /** The favourite drawing tools (DR-I12): starred in the flyouts, on the Favourites bar. */
  readonly favoriteTools = inject(DrawingFavorites);

  closeRailFlyout(): void {
    this.railFlyout.set(null);
    this.magnetMenuOpen.set(false);
    this.drawingMenu.set(null);
    this.vpMenuOpen.set(false);
    this.openMenu.set(null);
    this.layoutMenuOpen.set(false);
    this.symbolMenuOpen.set(false);
  }

  setVolumeProfileMode(mode: VolumeProfileMode): void {
    this.volumeProfileMode.set(mode);
    this.showVolumeProfile.set(true);
    this.vpMenuOpen.set(false);
  }

  volumeProfileModeLabel(): string {
    return VOLUME_PROFILE_MODES.find((m) => m.id === this.volumeProfileMode())?.label ?? '';
  }

  /** The chart symbol's instrument facts (UI01): the ONE source of precision, tick, distance unit, sizing, ticket. */
  readonly facts = computed(
    () =>
      instrumentFacts(this.symbol(), {
        pair: this.currentPair() ?? null,
        // US04: a synthetic is no instrument — never looked up, and (as while resolving) no ticket, ladder or proposal
        // can place anything on it.
        lookup: this.synthetic() ? 'resolving' : this.instruments.lookupState(this.symbol()),
        refPrice: () => this.bars().at(-1)?.close ?? null,
        digitsHint: () =>
          decimalsOfPrices(
            this.bars()
              .slice(-50)
              .map((b) => b.close),
          ),
      }),
    { equal: sameFacts },
  );

  readonly precision = computed(() => this.facts().precision);

  readonly priceScale = computed(() => priceScaleFor(this.precision()));

  /** The bars on screen (the chart's visible window), or every loaded bar before it is up. */
  private visibleBars(): Bar[] {
    const window = this.host()?.visibleWindow();
    if (!this.replayLimited()) return window ?? this.bars();
    // Use the current replay view even if the host has yet to repaint a rewind.
    if (!window?.length) return this.observedBars();
    return this.observedBars().filter(
      (b) => b.time >= window[0].time && b.time <= window.at(-1)!.time,
    );
  }

  /** The search's asset-class filter (null = all); the chips show only when the catalogue holds more than FX. */
  /** b9-maint: the symbol search's lists ({@link ChartSymbolSearch}); the template reads it as `symbolSearch`. */
  readonly symbolSearch = new ChartSymbolSearch({
    open: () => this.symbolMenuOpen(),
    query: () => this.symbolQuery(),
    symbols: () => this.symbols(),
    selectSymbol: (symbol) => this.selectSymbol(symbol),
    instruments: this.instruments,
    destroyRef: this.destroyRef,
  });

  /** Legend colour follows the bar's direction, as on TradingView. */
  readonly legendUp = computed(() => {
    const l = this.legend();
    return l?.close != null && l?.open != null ? l.close >= l.open : true;
  });

  /**
   * Symbols this page currently holds a live-price subscription for.
   *
   * The hub rooms are PER-SYMBOL (`SubscribePrice` / `UnsubscribePrice`), not
   * per-route, so a chart that never subscribes receives whatever ticks other
   * pages happen to have joined — which is why the watchlist showed a dash for
   * every price. Tracking the set lets the diff below subscribe and
   * unsubscribe only what actually changed.
   */
  private readonly subscribedSymbols = new Set<string>();

  readonly workspace = inject(ChartWorkspaceSync);
  private readonly prefs = inject(ChartPrefsService);

  constructor() {
    this.loadSymbols();

    // ── Workspace: restore, then auto-save every change (engine `chart/layouts`). ──
    // The route resolver settled the engine's preferences and active layout before this render.
    drawingTemplates.useStorage(this.prefs.storage);
    prefsRef = this.prefs;
    this.layoutStore.reload();
    if (this.readability) this.modeStore.reload();
    this.classDefaults.reload();
    this.favoriteTools.reload();
    this.drawingTools.reloadPrefs();
    const deepLink = !!this.route.snapshot.paramMap.get('symbol');
    // A conflict can be resolved or a layout switched before "My scripts" arrives.
    // Restore only the latest choice, with the newest saved scripts available.
    const seenSeq = this.workspace.incoming()?.seq ?? 0;
    const scriptsReady = signal(!this.readability);
    // A saved arrangement can ask for candles before the main series' first reload.
    if (this.secondaryScope?.()) this.selectCandleReader();
    this.chartScripts
      .loadSaved()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.readability) {
          scriptsReady.set(true);
          if ((this.workspace.incoming()?.seq ?? 0) > seenSeq) return;
        }
        this.applyState(this.workspace.initialState, deepLink);
      });
    if (this.readability && isDevMode()) {
      const duplicates = computed(() => this.exposure()?.duplicateTickets ?? 0);
      effect(() => {
        const count = duplicates();
        if (count) console.debug('Chart exposure · duplicate tickets skipped', count);
      });
    }
    // Trades & signals follow the header's account selection: switching account redraws the
    // positions, working orders and martingale rungs for that account only. Depend on the KEY —
    // accountIds() is rebuilt on the scope service's 30 s refresh and would loop — and keep the
    // body untracked (loadTradingOverlays reads accountIds() itself).
    effect(() => {
      this.accountScope.accountIdsKey();
      if (this.readability) {
        this.displayIdentity();
        this.displayAuth.hasPermission(Permission.OrdersRead);
        this.displayAuth.hasPermission(Permission.StrategiesRead);
        // Symbol and interval already reload the book in reload(). Subscribe
        // here only to identity/scope, including while replay hides live data.
        this.readerIdentity();
        if (untracked(() => this.followCandleScope())) return;
      }
      if (!this.returningFocus) untracked(() => this.loadTradingOverlays());
    });
    if (this.readability) {
      effect(() => {
        this.secondaryScope?.();
        untracked(() => {
          this.split.syncScope();
          this.compareState.syncScope();
        });
      });
      effect(() => {
        if (!this.canReadCandles()) untracked(() => this.revokeCandleAccess());
      });
      effect(() => {
        if (this.replayActive())
          untracked(() => {
            this.session.cancelLiveRecovery();
            this.secondaryRecovery?.cancel();
          });
      });
      effect(() => this.secondaryRecovery?.prune());
      this.destroyRef.onDestroy(() => {
        this.secondaryRecovery?.cancel();
        this.split.cancelReads();
        this.compareState.cancelReads();
        this.session.cancelRecovery(true);
        this.candleRequests?.dispose();
        this.candleAbort?.abort();
      });
      effect(() => {
        const ids =
          this.overlaySettings.strategyScope()?.paper === false
            ? []
            : this.overlaySettings.paperStrategyIds();
        untracked(() => this.tradeLayers.selectPaper(ids));
      });
    }
    // Each trade toggle (menu, assistant command, restored layout) loads or clears its own layer.
    effect(() => {
      if (this.readability) {
        this.showOverlays();
        if (!this.returningFocus) untracked(() => this.tradeLayers.loadSignals());
        return;
      }
      this.showPositions();
      this.showOrders();
      this.showOverlays();
      this.showClosedTrades();
      untracked(() => this.loadTradingOverlays());
    });
    effect(() => {
      if (!scriptsReady()) return;
      const incoming = this.workspace.incoming();
      if (incoming && incoming.seq > seenSeq)
        untracked(() => {
          this.applyState(incoming.state);
        });
    });
    effect(() => {
      const state = this.captureState();
      // Nothing saves before the saved state was applied, nor while applying it.
      if (
        !this.restored ||
        this.applyingState ||
        (this.readability && (this.focusSession.holdsSave() || this.returningFocus))
      )
        return;
      untracked(() => this.workspace.markDirty(state));
    });
    // CC-I11: one undo history. Drawing steps arrive from the drawing store; studies, scripts and chart settings are
    // recorded here as the operator changes them (a burst of changes within half a second is one step).
    this.drawings.undoHook = {
      recorded: (symbol) => this.chartUndo.recordDrawing(symbol),
      dropped: (symbol) => this.chartUndo.undoHistory.dropDrawing(symbol),
    };
    this.destroyRef.onDestroy(() => {
      this.drawings.undoHook = null;
      this.chartUndo.dispose();
    });
    effect(() => {
      this.chartUndo.syncReader();
      const now = this.chartUndo.undoableState();
      if (!this.readability || (!this.focusSession.active() && !this.returningFocus))
        untracked(() => this.chartUndo.noteUndoable(now));
    });
    if (this.readability)
      effect(() => {
        this.readerIdentity();
        this.accountScope.accountIdsKey();
        this.symbol();
        this.liveSourceId.set(null);
        this.latestPrint = undefined;
        this.quoteDelay.set(null);
      });
    // A live price belongs to one symbol: a switch waits for the new symbol's first tick.
    effect(() => {
      this.symbol();
      untracked(() => {
        this.liveAt.set(null);
        if (this.readability) this.overlaySettings.temporaryFit.set(null);
        this.liveQuote.set(null);
        if (!(this.readability && this.returningFocus && this.synthetic())) this.feedAge.reset();
      });
    });
    // Leaving the page (route change) saves what is pending.
    this.destroyRef.onDestroy(() => void this.workspace.flush());

    // FX-fundamental studies: fetched per symbol, drawn as their own panes.
    effect(() => {
      const items = this.active().filter((a) => a.visible && studyKind(a.defId) === 'fundamental');
      const symbol = this.symbol();
      this.paneScope();
      if (!this.returningFocus) untracked(() => this.loadFundamentals(items, symbol));
    });

    this.watchPanelScripts();

    // Compare studies need the other symbol's bars on the same resolution.
    effect(() => {
      const symbols = this.compareSymbols();
      const resolution = this.resolution();
      if (!this.returningFocus) untracked(() => void this.loadCompareBars(symbols, resolution));
    });

    this.watchScriptSeries();
    if (this.readability) {
      this.watchSavedLibrary();
      this.watchPinePermissions();
    }

    this.watchScriptBasis();

    // The quiet re-runs below (the minute timer, the forming bar, a theme switch) go through
    // `runScheduler`: one run per script in flight — an explicit run counts — spaced by its round
    // trip, held while the tab is hidden.
    const resumeReruns = () => this.runScheduler.resume();
    document.addEventListener('visibilitychange', resumeReruns);
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', resumeReruns);
      this.engine.disposeRuns();
      this.discardScriptSession();
    });
    const rerunScripts = (filter: (r: ChartScriptRun) => boolean) => this.rerunScripts(filter);

    // Chart live v2: a hub reconnect or the tab showing again catches the chart up at once — the forming bar (and, on
    // 1m, the minutes closed meanwhile), every warm session's state, the scripts the hub does not keep current, the
    // paper trades, and after a trading-hub reconnect the trade layers whose events may have been missed.
    this.catchUp = this.createCatchUp(rerunScripts);
    this.destroyRef.onDestroy(() => this.catchUp?.dispose());

    this.watchScriptHistory();

    // Keep runs live. The engine runs the forming bar (folded from closed M1 candles) as the realtime bar,
    // so a run is current to the minute it was made — and only then: left alone, the overlay falls a bar
    // behind the chart every period. Re-run once a minute, the M1 cadence the forming bar moves at; not
    // during replay. Strategies (which backtest closed bars) are kept current by this alone. Through
    // the scheduler like every other re-run: a slow script's minute re-run used to start beside its
    // live re-run still in flight.
    this.scheduler.every('script-reruns', 60_000, () => {
      if (this.replayActive()) return;
      // PC-I1: a script whose warm session the hub keeps current is not run again — it is asked what changed instead
      // (a quiet market pushes nothing, and this is how a session that ended is found).
      rerunScripts((r) => !this.warmCovered(r.item.key));
      for (const s of this.warmSessions.all()) if (this.warmCovered(s.key)) this.resyncWarm(s.key);
    });

    this.watchLivePine();

    // `chart.bg_color` / `chart.fg_color` answer with the theme a run was requested in (every run
    // sends it): a theme switch re-runs the scripts on the chart, quietly, so whatever they draw in
    // the chart's colours follows the chart.
    let runTheme = this.theme.theme();
    effect(() => {
      const theme = this.theme.theme();
      untracked(() => {
        if (theme === runTheme) return;
        runTheme = theme;
        rerunScripts(() => true);
      });
    });

    this.watchReplayRuns();

    // The enhanced dialog cancels only its own click on destroy. Keep the
    // original page-wide cancellation for the original chart.
    if (!this.readability) {
      effect(() => {
        if (this.settings.run() === null) untracked(() => this.host()?.cancelPick());
      });
    }

    // Tell the assistant what this page is showing, and what it may do to it.
    //
    // Both halves matter. Without the FACTS the assistant cannot see the chart at all, and
    // its only honest answer about a study or a style is a guess at how charting widgets
    // usually work — which is how it came to describe controls (an "eye / gear / ×" cluster)
    // that this build does not have. Without the COMMANDS it can describe the chart
    // perfectly and still not change it, because chart state is client-side and every other
    // action it can take is an engine endpoint.
    this.pageContext.publish(() => ({
      headline:
        (this.replayPreamble() ? this.replayPreamble() + ' ' : '') +
        `Chart analysis — ${this.symbol()} ${this.resolutionLabel(this.resolution())}, ${this.style()}, ${this.active().length} stud${this.active().length === 1 ? 'y' : 'ies'}`,
      record: { kind: 'symbol', id: this.symbol(), label: this.symbol() },
      filters: {
        timeframe: this.resolution(),
        style: this.style(),
        scaleMode: this.scaleMode(),
        timezone: this.timezone(),
        splitLayout: this.splitLayout(),
        volume: this.showVolume(),
        tradeOverlays: this.anyTradeOverlay(),
        positions: this.showPositions(),
        pendingOrders: this.showOrders(),
        signals: this.showOverlays(),
        economicEvents: this.showEvents(),
        magnet: this.magnet(),
        replay: this.replayActive(),
        ...(!this.replayLimited() && (this.editorOpen() || this.scriptRuns().length)
          ? pineEditorFacts(this.pineAdapter)
          : {}),
      },
      figures: {
        barsLoaded: this.observedBars().length,
        drawings: this.drawings.visible().length,
        studies:
          this.active()
            .map((i) => this.labelFor(i))
            .join(', ') || '(none)',
        lastBarUtc: this.observedBars().at(-1)?.time
          ? new Date(this.observedBars().at(-1)!.time).toISOString()
          : null,
      },
      ids: { studies: this.active().map((i) => i.uid) },
    }));

    // The Pine Editor: the assistant reads, edits, compiles and runs the operator's script live.
    this.uiCommands.register(pineAssistCommands(this.pineAdapter), this.destroyRef);

    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const host = this;
    this.chartCommandList = chartCommands({
      display: this.readability
        ? {
            searchDrawingTools: () => {
              this.closeRailFlyout();
              this.drawingRail()?.openToolSearch();
            },
            undoHistory: () => {
              this.closeRailFlyout();
              this.drawingRail()?.closeToolSearch();
              this.openMenu.set('history');
            },
            fit: (mode) => this.chooseFit(mode),
            density: (source, level) => this.overlaySettings.setDensity(source, level),
            fade: (on) => this.overlaySettings.setFade(on),
            isolate: (id) => {
              if (!this.strategiesOnChart?.allowed()) return false;
              this.overlaySettings.isolateStrategy(id);
              return true;
            },
            showAll: () =>
              this.overlaySettings.setStrategyFilter({
                ids: [],
                scope: this.overlaySettings.strategyScope(),
              }),
          }
        : undefined,
      symbol: this.symbol,
      resolution: this.resolution,
      style: this.style,
      showVolume: this.showVolume,
      // The assistant's single "trades" switch drives all three layers.
      showOverlays: Object.assign(() => host.anyTradeOverlay(), {
        set: (v: boolean) => {
          host.showPositions.set(v);
          host.showOrders.set(v);
          host.showOverlays.set(v);
        },
      }),
      showPositions: this.showPositions,
      showOrders: this.showOrders,
      showSignals: this.showOverlays,
      showEvents: this.showEvents,
      magnet: this.magnet,
      scaleMode: this.scaleMode,
      timezone: this.timezone,
      splitLayout: this.splitLayout,
      active: this.active,
      boxSizeAtr: this.boxSizeAtr,
      drawingCount: () => this.drawings.visible().length,
      selectSymbol: (s) => this.selectSymbol(s),
      selectResolution: (r) => this.selectResolution(r as TvResolution),
      addIndicator: (id) => this.addIndicator(id),
      removeIndicator: (uid) => this.removeIndicator(uid),
      toggleIndicator: (uid) => this.toggleIndicator(uid),
      setIndicatorParam: (uid, key, value) => this.setParam(uid, key, String(value)),
      setSplitLayout: (id) => this.setSplitLayout(id),
      selectTool: (kind) => this.tool.set(kind),
      clearDrawings: () => this.drawings.clearVisible(),
      takeSnapshot: () => this.layoutActions.takeSnapshot(),
      knownSymbols: () =>
        this.symbols()
          .map((p) => p.symbol ?? '')
          .filter(Boolean),
      timezones: () => this.timezones,
      bars: () => this.observedBars(),
      drawings: () => this.drawings.visible(),
      addDrawing: (kind, points, color) =>
        this.drawings.add(kind, points, {
          ...DEFAULT_STYLE,
          ...(toolFor(kind)?.defaultStyle ?? {}),
          ...(color ? { color } : {}),
        }).id,
      removeDrawing: (id) => this.drawings.remove(id),
      styleDrawing: (id, patch) => this.drawings.updateStyle(id, patch),
      setVisibleRange: (from, to) => this.host()?.setVisibleRange(from, to) ?? false,
      showLastBars: (n) => this.host()?.showLastBars(n) ?? false,
      fitContent: () => this.host()?.fitContent(),
      scrollToRealtime: () => this.host()?.scrollToRealtime(),
      resetScales: () => this.resetScales(),

      layouts: () =>
        this.workspace.layouts().map((l) => ({
          id: String(l.id),
          name: l.name,
          symbol: l.isActive ? this.symbol() : '',
          resolution: l.isActive ? this.resolution() : '',
        })),
      // The toolbar asks for names in a dialog, which nothing outside the browser can answer —
      // so the workspace is called directly with the given name.
      saveLayout: (name) => {
        void this.workspace.duplicate(name);
        return '';
      },
      applyLayout: (id) => void this.workspace.switchTo(Number(id)),
      removeLayout: (id) => void this.workspace.remove(Number(id)),
      studyTemplates: () =>
        this.layoutStore.templates().map((t) => ({
          id: t.id,
          name: t.name,
          count: t.indicators.length,
        })),
      saveStudyTemplate: (name) => {
        if (this.active().length === 0) return false;
        this.layoutStore.saveTemplate(name, this.active());
        return true;
      },
      applyStudyTemplate: (id) => {
        const found = this.layoutStore.templates().find((t) => t.id === id);
        if (found) this.layoutActions.applyTemplate(found);
      },
      removeStudyTemplate: (id) => this.layoutStore.removeTemplate(id),

      replay: () => ({
        active: this.replayActive(),
        index: this.replayIndex(),
        total: this.observedBars().length,
        playing: this.replayPlaying(),
        speed: this.replaySpeed(),
      }),
      startReplay: () => this.timeNav.startReplay(),
      exitReplay: () => this.timeNav.exitReplay(),
      stepReplay: (d) => this.timeNav.stepReplay(d),
      toggleReplayPlay: () => this.timeNav.toggleReplayPlay(),
      setReplaySpeed: (x) => this.timeNav.setReplaySpeed(String(x)),
      setReplayIndex: (i) => this.timeNav.setReplayIndex(String(i)),

      loadOlder: () => this.loadOlder(),
      eventImpact: () => this.minEventImpact(),
      setEventImpact: (v) => {
        this.minEventImpact.set(v);
        this.loadEvents();
      },
      sidePane: () => this.sidePane(),
      setSidePane: (v) => {
        // openSidePane TOGGLES, which cannot express "open the news pane" when it is
        // already open. Set the state outright and fire the same load it would have.
        this.sidePane.set(v);
        if (v === 'news') this.loadNews();
      },
      watchlistOpen: this.watchlistOpen,
      objectTreeOpen: this.objectTreeOpen,
      toggleFullscreen: () => this.layoutActions.toggleFullscreen(),
      isFullscreen: () => this.isFullscreen(),
      showVolumeProfile: this.showVolumeProfile,
      showSupportResistance: this.showSupportResistance,
      showStructure: this.showStructure,
      // The window on screen — what the chart's own overlays describe (CC-21: these read every
      // loaded bar while the chart drew the visible ones, so the assistant quoted other levels).
      structureSummary: () =>
        marketStructure(this.visibleBars(), {
          pipSize: this.pipSize(),
          unitLabel: this.facts().distanceLabel,
          precision: this.precision(),
        }).summary,
      // Computed on demand rather than held in a signal: the assistant asks rarely, and a
      // second copy of this would be a second thing that can disagree with the chart.
      srLevels: () => supportResistance(this.visibleBars()),
      volumeProfile: () => {
        const p = profileWithValueArea(this.visibleBars());
        return p
          ? { poc: p.poc, valueAreaLow: p.valueAreaLow, valueAreaHigh: p.valueAreaHigh }
          : null;
      },
    });
    // The same commands drive the operator's command palette (CC-I11).
    this.uiCommands.register(this.chartCommandList, this.destroyRef);

    // Keep the live-price subscriptions in step with what is on screen: the
    // primary chart, every comparison panel, and — only while it is open —
    // the watchlist. The watchlist costs 23 rooms, which is the honest price
    // of a live watchlist and why it is not subscribed when closed.
    effect(() => {
      const wanted = new Set<string>([
        this.symbol().toUpperCase(),
        ...this.comparePanels().map((p) => p.symbol.toUpperCase()),
        ...(this.readability ? this.split.focusSymbols() : []),
        ...(this.readability ? this.compareState.focusSymbols() : []),
        // A compare study's other symbol follows its live price (CC-13).
        ...this.compareSymbols(),
        ...(this.watchlistOpen() ? this.watchlistSymbols() : []),
      ]);
      wanted.delete('');
      untracked(() => this.syncPriceSubscriptions(wanted));
    });

    // PC-I1: warm sessions' frames, and a resync after the scripting hub came back (frames may have been missed).
    this.scriptHub.frames$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((frame) => this.onScriptFrame(frame));
    // The catch-up resyncs every warm session (and re-reads the forming bar the frames sit on).
    this.scriptHub.reconnected$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.catchUp?.reconnected('scripting'));
    this.destroyRef.onDestroy(() => {
      for (const s of this.warmSessions.all()) this.releaseWarm(s.key);
    });
    // EV-1: a headline labelled for the pair's currencies re-reads the news pane (and the watchlist's headline).
    this.newsPane.followIngested(
      this.realtime.on<NewsArticleIngestedPayload>('newsArticleIngested'),
    );

    // UA01: the instrument resolved after the events were read (catalogue lookup, the first chart-bars answer): ask again.
    effect(() => {
      this.eventRelevance();
      untracked(() => {
        if (!this.returningFocus && this.eventsState.holdsEventsFor(this.symbol()))
          this.loadEvents();
      });
    });
    // Ticking clock, and presets applied once their interval's bars are in.
    this.tickClock();
    this.scheduler.every('clock', 1_000, () => this.tickClock());
    effect(() => {
      this.bars();
      this.timezone();
      untracked(() => {
        this.tickClock();
        queueMicrotask(() => {
          this.timeNav.flushPendingRange();
          this.flushPendingView();
        });
      });
    });

    // Remember the dock state, and keep the headline under the watchlist on the current symbol.
    effect(() => {
      const open = this.watchlistOpen();
      try {
        if (this.readability && (this.shell.on() || this.focusSession.active())) return;
        appStorage.setItem(WATCHLIST_OPEN_KEY, open ? '1' : '0');
      } catch {
        // Per-viewer convenience only.
      }
    });
    effect(() => {
      const open = this.watchlistOpen();
      this.symbol();
      this.symbols();
      if (open && this.sidePane() !== 'news') untracked(() => this.loadNews());
    });

    this.destroyRef.onDestroy(() => {
      for (const symbol of this.subscribedSymbols) {
        void this.realtime.invoke('UnsubscribePrice', symbol).catch(() => undefined);
      }
      this.subscribedSymbols.clear();
    });
    // A running replay interval would outlive the page and keep stepping a
    // chart nobody is looking at.
    this.destroyRef.onDestroy(() => {
      this.replay.pause();
      this.engine.replayRuns.stopAll();
    });

    // Deep link: /chart-analysis/EURUSD?tf=60 so a chart can be linked to from
    // a position or a signal without the operator re-selecting anything.
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => this.followRoute(params));

    // A script on the chart was saved, restored or published elsewhere (another tab, the assistant, the API): it runs
    // its new state now, with the chart's own inputs — it used to change only when the page was reloaded.
    this.realtime
      .on<ChartScriptChanged>('chartScriptChanged')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => this.onChartScriptChanged(e));
    // A push missed while the connection was down: every saved script on the chart is checked once it is back.
    let wasConnected = this.realtime.isConnected();
    let everConnected = wasConnected;
    effect(() => {
      const connected = this.realtime.isConnected();
      untracked(() => {
        if (this.readability && !connected && wasConnected) this.interruptSecondary();
        if (connected && !wasConnected) {
          this.recheckSavedScripts();
          // Chart live v2: prices and trade events pushed while it was down are lost — catch up (not on the first
          // connect: the page's own load is current).
          if (everConnected) this.catchUp?.reconnected('trading');
        }
        wasConnected = connected;
        everConnected ||= connected;
      });
    });

    // Live price → update the forming bar. The engine throttles these, so this
    // is a repaint of the last candle rather than a tick stream.
    this.realtime
      .on<PriceTick>('priceUpdated')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((tick) => {
        this.applyTick(tick);
        this.applyCompareTick(tick);
        this.applyPanelTick(tick);
        this.recordQuote(tick);
      });

    // The trade layers follow the engine (CC-09): a fill, a position opening, changing or closing, a
    // new working order or signal reloads them — they used to load once per symbol and never follow.
    for (const event of [
      'orderCreated',
      'orderFilled',
      'positionOpened',
      'positionClosed',
      'positionLifecycleEvent',
      'tradeSignalCreated',
    ] as const) {
      this.realtime
        .on<unknown>(event)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((payload) => this.scheduleTradeRefresh(payload));
    }
    this.destroyRef.onDestroy(() => clearTimeout(this.tradeRefreshTimer));
    if (this.readability) {
      // No signal or script reload for a broker price/stops update. Engines
      // without these events retain the lifecycle and reconnect paths above.
      merge(
        this.realtime.on('positionUpdated'),
        this.realtime.on('orderCancelled'),
        this.realtime.on('orderModified'),
      )
        .pipe(
          filter((payload) => !!this.liveSymbol() && concernsSymbol(payload, this.liveSymbol())),
          auditTime(400),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe(() => this.tradeLayers.refreshBook());
    }

    // Re-read the forming bar every minute — folded from M1 on 1m … 1h, the engine's newest bars on
    // the session grid. Ticks arrive throttled to ~1 Hz, so a spike between two of them never reaches
    // the live bar's high or low; and a bar that closed while the page was open was built entirely
    // from those throttled ticks. One small request a minute keeps the newest candle honest without
    // waiting for a reload.
    // US06: on the page's scheduler — not while the tab is hidden; re-read at once when it shows again.
    this.scheduler.every('forming-resync', 60_000, () => void this.session.syncFormingBars());
    // Paper fills raise no realtime trade event: the symbol's paper trades are re-read on the page's scheduler (held
    // while the tab is hidden) — every few seconds, so a paper entry or exit shows while the operator watches.
    this.scheduler.every('paper-trades', PAPER_TRADES_REFRESH_MS, () =>
      this.tradeLayers.loadPaper(),
    );
  }

  /** Chart live v2: reconnect / tab-shown catch-up ({@link ChartCatchUp}). */
  private catchUp: ChartCatchUp | null = null;
  private readonly secondaryRecovery = this.readability ? new SecondaryRecovery() : null;

  private secondarySeries() {
    return [...this.split.recoverySeries(), ...this.compareState.recoverySeries()];
  }

  private interruptSecondary(): void {
    if (this.replayActive()) {
      this.secondaryRecovery?.cancel();
      return;
    }
    this.secondaryRecovery?.interrupt(this.secondarySeries());
  }

  // A first layout calculation and a run bounded by replay both lack
  // a live result to share. Wait only for an equivalent main calculation.
  // The completed result must still pass the full sharing checks.
  private waitsForMainRun(panel: ComparePanel, script: ComparePanel['scripts'][number]): boolean {
    if (this.failedFocusMain(script)) return true;
    const pending = this.pendingScripts().get(script.item.key);
    const active = pending
      ? undefined
      : this.scriptRuns().find((r) => r.item.key === script.item.key);
    const row = pending ?? active;
    if (!row || pending?.update) return false;
    if (!this.attachments.retry(row.item)) {
      // On replay exit only visible indicators and strategies are
      // scheduled back to live. A hidden main indicator cannot supply it.
      if (
        !active ||
        active.until === undefined ||
        !this.canRestartScript(active) ||
        !sameSeries(active, { symbol: this.symbol(), resolution: this.resolution() }) ||
        (active.result.kind !== 'strategy' && !resolveDisplay(active.display).visible)
      )
        return false;
    }
    return (
      !!row.reader &&
      row.reader === script.reader &&
      row.symbol.toUpperCase() === panel.symbol.toUpperCase() &&
      row.resolution === panel.resolution &&
      this.chartBasis() === 'standard' &&
      row.item.source === script.item.source &&
      row.item.strategyId === script.item.strategyId &&
      JSON.stringify(row.item.strategyProperties) ===
        JSON.stringify(script.item.strategyProperties) &&
      JSON.stringify(row.values) === JSON.stringify(script.values)
    );
  }

  private watchPanelScripts(): void {
    // The other charts' scripts (CC-I5) run when their chart has bars and again at each new bar — not per tick —
    // unless the main chart's identical run covers them.
    effect(() => {
      if (this.readability) {
        this.scriptAccess();
        this.chartScripts.strategyReadAllowed();
        untracked(() => this.linked.pauseDeniedScripts());
      }
      // Panel-only runs always read up to live. On exit, recheck the
      // current panels and sources once, including changes during replay.
      if (this.readability && this.replayActive()) {
        untracked(() => this.linked.pausePanelRuns());
        return;
      }
      const panels = this.comparePanels();
      const main = this.scriptRuns();
      if (this.readability && panels.length) {
        this.pendingScripts();
        this.chartBasis();
      }
      if (this.returningFocus) return;
      untracked(() => {
        const retried = new Set<number>();
        for (const p of panels) {
          const last = p.bars.at(-1)?.time;
          if (last === undefined) continue;
          for (const s of p.scripts) {
            if (this.scriptDenial(s.item) || s.ranTo === last) continue;
            if (this.readability && this.linked.needsSavedRefresh(s)) {
              if (this.waitsForMainRun(p, s)) continue;
              // The failed bar is already marked ranTo. Retry just once
              // on the next bar, including when two panes share the id.
              const id = savedIdOfKey(s.item.key);
              if (id !== null && s.ranTo !== null && !retried.has(id)) {
                retried.add(id);
                this.entries?.retryFailed(id);
              }
            } else {
              const reader = this.readability ? this.split.currentReader() : undefined;
              if (sharedRun(main, s, p.symbol, p.resolution, reader)) continue;
            }
            this.linked.runPanelScript(p.id, s.item.key);
          }
        }
      });
    });
  }

  private watchLivePine(): void {
    // TradingView behaviour: an indicator's last value sits on the forming bar and moves with it.
    // Every change to the chart's newest bar (a tick, an M1 resync, a new period opening) re-runs
    // the indicators on this chart with that bar as `liveBar` — never two in flight per script, at
    // least 2 s apart and 4× the last run's round trip apart for a slow script (a heavy one ran
    // back to back: 40 runs of ~600 KB in 98 s), and not at all while the tab is hidden: the ticks
    // that arrive meanwhile collapse into one run when it is shown again.
    effect(() => {
      const bars = this.bars();
      const last = bars[bars.length - 1];
      // Track the newest bar's identity and values only.
      const sig = last ? `${last.time}|${last.open}|${last.high}|${last.low}|${last.close}` : '';
      untracked(() => {
        // A hidden tab still requests: the scheduler holds them until it is visible.
        if (!sig || this.replayActive() || this.returningFocus) return;
        const waiting = this.waitingPine;
        if (waiting) {
          // Consume the first nonempty join once, before starting a run.
          // The live effect may race navigation, a refusal or a fresh load.
          this.waitingPine = undefined;
          if (
            waiting.request !== this.session.requested ||
            !sameSeries(waiting.request, {
              symbol: this.symbol(),
              resolution: this.resolution(),
            }) ||
            waiting.grant !== this.navigationReader() ||
            !this.recoveryReader()
          )
            return;
          if (this.attachments.waitingReader !== undefined || this.attachments.hasRetries) {
            this.resumePine();
            return;
          }
        }
        // PC-I1: a warm session's frames keep its script current: no run per tick for it.
        this.rerunScripts((r) => r.result.kind !== 'strategy' && !this.warmCovered(r.item.key));
      });
    });
  }

  private watchScriptHistory(): void {
    // A first run can land after a history page. Watch both, but don't
    // restart the debounce on every new price, plot value or eye toggle.
    const extension = computed(
      () => {
        const chart = { symbol: this.symbol(), resolution: this.resolution() };
        if (!sameSeries(this.barsFor(), chart)) return null;
        const want = Math.min(this.bars().length, MAX_SCRIPT_BARS);
        // A second script may land after the first has failed to
        // extend. Only the keys needing history matter, not their order.
        let keys: Set<string> | undefined;
        for (const r of this.scriptRuns()) {
          if (r.requestedBars < want && sameSeries(r, chart)) (keys ??= new Set()).add(r.item.key);
        }
        return keys ? { ...chart, want, keys } : null;
      },
      {
        equal: (a, b) =>
          a === b ||
          (!!a &&
            !!b &&
            sameSeries(a, b) &&
            a.want === b.want &&
            a.keys.size === b.keys.size &&
            [...a.keys].every((key) => b.keys.has(key))),
      },
    );
    // Each key gets one extension for this history size. A failed
    // extension must not be retried by another script's wait timer.
    const attempted = new Set<string>();
    let previous: ReturnType<typeof extension> = null;
    let extendTimer: ReturnType<typeof setTimeout> | undefined;
    this.destroyRef.onDestroy(() => clearTimeout(extendTimer));
    effect(() => {
      // A restored short result may have the same target as the one
      // whose debounce was cancelled on departure.
      if (this.readability) this.attachments?.restoredSeries();
      const target = this.readability ? extension() : null;
      const want = this.readability
        ? (target?.want ?? 0)
        : Math.min(this.bars().length, MAX_SCRIPT_BARS);
      untracked(() => {
        clearTimeout(extendTimer);
        if (!target || !previous || !sameSeries(previous, target) || target.want !== previous.want)
          attempted.clear();
        previous = target;
        if (this.returningFocus) return;
        if (!this.scriptRuns().some((r) => r.requestedBars < want)) return;
        const extend = (): void => {
          // The timer may fire before the page's effects see a switch or Return.
          if (target && (this.returningFocus || extension() !== target)) return;
          if (this.replayingTrade()) return;
          const chart = { symbol: this.symbol(), resolution: this.resolution() };
          const short = this.scriptRuns().filter(
            (r) =>
              sameSeries(r, chart) &&
              r.requestedBars < want &&
              !attempted.has(r.item.key) &&
              this.canRestartScript(r),
          );
          // A run in flight (live re-runs included) has not recorded its window yet: wait for it
          // rather than start a second one beside it — or abort it.
          if (short.some((r) => this.runsInFlight.has(r.item.key))) {
            extendTimer = setTimeout(extend, 600);
            if (!target) return;
          }
          for (const r of short) {
            if (target && this.runsInFlight.has(r.item.key)) continue;
            attempted.add(r.item.key);
            this.runScript(r.item, r.values, true);
          }
        };
        extendTimer = setTimeout(extend, 600);
      });
    });
  }

  /** Automatic reruns can race the reader and permission effects. A paused
   * row gets exactly one restart from permission recovery. */
  private canRestartScript(row: { item: ChartScriptItem; reader?: string | null }): boolean {
    if (!this.readability) return true;
    return (
      ownsPanelScript(row, this.scriptAccess?.()?.reader) &&
      !this.scriptDenial(row.item) &&
      !this.attachments.retry(row.item)
    );
  }

  // PC-09 follows the bars on screen. A price-based style suspends the
  // plots until the chart returns to standard or Heikin-Ashi candles.
  private watchScriptBasis(): void {
    effect(() => {
      const basis = this.chartBasis();
      if (this.returningFocus || basis === null) return;
      untracked(() => {
        this.moveSavedCalculations();
        for (const r of this.scriptRuns())
          if ((r.chartType ?? 'standard') !== basis && this.canRestartScript(r))
            this.runScript(r.item, r.values, true);
      });
    });
  }

  private watchSavedLibrary(): void {
    const owner = this.readerIdentity();
    let wasAllowed = !!this.scriptAccess()?.allowed;
    effect(() => {
      const access = this.scriptAccess();
      const allowed = !!owner && access?.reader === owner && access.allowed;
      const reload = allowed && !wasAllowed;
      wasAllowed = allowed;
      // Never reapply the workspace or trigger legacy uploads on a grant change.
      if (reload)
        untracked(() =>
          this.chartScripts.loadSaved(true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(),
        );
    });
  }

  private watchScriptSeries(): void {
    let previous: SeriesId | undefined;
    let restored = this.attachments?.restoredSeries();
    effect(() => {
      const series = { symbol: this.symbol(), resolution: this.resolution() };
      const revision = this.attachments?.restoredSeries();
      const returning = revision !== restored;
      restored = revision;
      const same = previous?.symbol === series.symbol && previous.resolution === series.resolution;
      const moved = !!previous && !same;
      previous = series;
      if (this.returningFocus || (same && !returning)) return;
      untracked(() => {
        if (returning) this.engine.restoreSeries(() => this.reconcileSeries(series, false, true));
        else this.reconcileSeries(series, moved, false);
      });
    });
  }

  private reconcileSeries(series: SeriesId, moved: boolean, returning: boolean): void {
    const changed = (row: SeriesId) =>
      row.symbol !== series.symbol || row.resolution !== series.resolution;
    if (returning) {
      for (const w of this.restoringScripts()) {
        const row = this.attachments.find(w.key);
        const definition = row?.definition;
        if (
          !definition ||
          definition.workspace !== w ||
          definition.reader !== this.readerIdentity() ||
          row?.pending ||
          definition.proposal ||
          this.engine.runsInFlight.has(w.key)
        )
          continue;
        if (!this.navigationReader()) {
          const id = savedIdOfKey(w.key);
          if (id !== null) this.entries?.discard(id);
          this.markSavedRefresh([w]);
          continue;
        }
        const item = definition.item;
        if (!item || definition.refresh || this.scriptDenial(item)) this.restorePineScript(w);
        else this.runScript(item, w.values ?? {}, true);
      }
    }
    this.moveSavedCalculations();
    const runs = this.scriptRuns();
    if (runs.some(changed)) {
      for (const r of runs)
        if ((!this.readability || changed(r)) && this.canRestartScript(r))
          this.runScript(r.item, r.values, true);
    }
    for (const p of this.pendingScripts().values()) {
      const row = this.attachments.find(p.item.key);
      const failed = this.readability && this.engine.failedAddition(p.item.key);
      // A reselected series can already match while its candle load is
      // pending. Return retires that load and its old first-close wait.
      if (
        returning &&
        (failed ||
          row?.close ||
          row?.requestedVersion !== undefined ||
          this.engine.runsInFlight.has(p.item.key))
      )
        continue;
      if (
        (returning || changed(p) || (failed && moved && !row?.definition)) &&
        this.canRestartScript(p)
      ) {
        if (returning) this.runScript(p.item, p.values, false, undefined, undefined, p.update);
        else this.resumeScript(p.item, p.values, p.update);
      }
    }
  }

  /**
   * Quiet re-runs of the scripts on this chart (`filter`: which of them). A hidden indicator is not
   * kept current — nothing of it shows — and runs again when shown (toggleScriptVisible); a hidden
   * strategy is, for its Strategy Tester.
   */
  private rerunScripts(filter: (r: ChartScriptRun) => boolean): void {
    // Not on a chart type runs cannot sit on (a price-based style): nothing of them shows there.
    if (this.chartBasis() === null) return;
    const chart = { symbol: this.symbol(), resolution: this.resolution() };
    for (const r of this.scriptRuns()) {
      const hidden = r.result.kind !== 'strategy' && !resolveDisplay(r.display).visible;
      if (sameSeries(r, chart) && !hidden && this.canRestartScript(r) && filter(r))
        this.runScheduler.request(r.item.key);
    }
  }

  /** Null runs live. Undefined waits for a close on the selected series. */
  private scriptRunLimit(): number | null | undefined {
    if (!this.readability) return this.replayHead();
    if (!this.replayActive()) return null;
    const held = this.barsFor();
    if (held && !sameSeries(held, { symbol: this.symbol(), resolution: this.resolution() }))
      return undefined;
    return this.replayHead() ?? undefined;
  }

  private watchReplayRuns(): void {
    // Bar Replay (PC-08, PC-I8): the scripts run to the head — on the bars the chart shows, never
    // one past them — when replay starts and each time the head moves; leaving replay runs them to
    // now again. Quiet re-runs through the scheduler: stepping or playing faster than a run comes
    // back collapses into one run to wherever the head is when it starts. Meanwhile a run past the
    // head shows nothing (its future would be on the chart) and one short of it shows as far as it
    // goes (scriptResults).
    // Undefined means replay is before its first close. Null is live.
    let replayedTo: number | null | undefined = null;
    effect(() => {
      const head = this.scriptRunLimit();
      if (head === undefined) {
        replayedTo = undefined;
        const closed = this.replayHead() !== null;
        untracked(() => {
          if (!this.returningFocus && !this.replayingTrade()) this.moveSavedCalculations();
          this.engine.refreshReplayWait(closed);
        });
        return;
      }
      untracked(() => {
        // A selected trade plays entirely from held data. The information cut
        // suspends future results while the original live runs remain intact.
        if (this.replayingTrade() || head === replayedTo) return;
        const waiting = replayedTo === undefined;
        replayedTo = head;
        // Return restores the held runs with the candles. A display
        // action must not schedule a fresh Pine run at the restored head.
        if (this.returningFocus) return;
        this.moveSavedCalculations();
        const resumed = waiting ? this.engine.resumeAfterClose() : null;
        this.rerunScripts((r) => !resumed?.has(r.item.key) && (r.until ?? null) !== head);
      });
    });
  }

  private createCatchUp(
    rerunScripts: (filter: (r: ChartScriptRun) => boolean) => void,
    env = browserCatchUpEnv(),
  ): ChartCatchUp {
    return new ChartCatchUp(
      env,
      (reasons) => this.runCatchUp(reasons, rerunScripts),
      this.readability
        ? () => {
            const hidden = env.hidden();
            this.session.cancelLiveRecovery(hidden ? undefined : 'reconnect');
            if (hidden) this.interruptSecondary();
          }
        : undefined,
      this.readability ? () => this.session.captureWakeMinute() : undefined,
    );
  }

  /** What a catch-up does ({@link ChartCatchUp}); `rerunScripts` is the constructor's quiet re-run of scripts. */
  private runCatchUp(
    reasons: ReadonlySet<CatchUpReason>,
    rerunScripts: (filter: (r: ChartScriptRun) => boolean) => void,
  ): void {
    if (this.replayActive()) return;
    // The forming bar, read now (the minute resync could be up to a minute away); on 1m the minutes closed meanwhile.
    void this.session.syncFormingBars(true);
    if (reasons.has('trading-reconnected') || reasons.has('visible')) {
      const reader = this.secondaryScope?.();
      this.secondaryRecovery?.recover(
        this.feed,
        this.secondarySeries(),
        () =>
          !this.destroyRef.destroyed &&
          !this.replayActive() &&
          !!reader &&
          this.secondaryScope?.() === reader &&
          (typeof document === 'undefined' || !document.hidden),
        () => this.serverClock.now(),
      );
    }
    // Indicators: a warm session is asked for what changed (frames may have been missed); the others run again —
    // through the run scheduler, one at a time per script.
    for (const s of this.warmSessions.all()) this.resyncWarm(s.key);
    rerunScripts((r) => r.result.kind !== 'strategy' && !this.warmCovered(r.item.key));
    // Paper trades raise no realtime event: re-read them (one small request). Fills, positions and signals do: after
    // the trading hub was down, those events may be lost too.
    if (this.readability && reasons.has('trading-reconnected')) {
      // The account poller already refreshed on visibility. The full book
      // load includes paper, so a separate GET would be cancelled at once.
      if (!reasons.has('visible')) this.externalAccounts?.refresh();
      this.loadTradingOverlays();
      return;
    }
    this.tradeLayers.loadPaper();
    if (reasons.has('trading-reconnected') && (this.anyTradeOverlay() || this.showClosedTrades()))
      this.loadTradingOverlays();
  }

  /** US02: the trade layers' loads ({@link TradeLayersLoader}). */
  private loadTradingOverlays(): void {
    this.tradeLayers.load();
  }

  /**
   * The engine reported a fill, a position change or a new signal: reload the trade layers once the
   * burst settles (a fill brings orderFilled, positionOpened and a lifecycle event together). Events
   * that name another symbol are not this chart's.
   */
  private tradeRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  private scheduleTradeRefresh(payload: unknown): void {
    if (!this.readability && !this.anyTradeOverlay() && !this.showClosedTrades()) return;
    if (!concernsSymbol(payload, this.symbol())) return;
    clearTimeout(this.tradeRefreshTimer);
    this.tradeRefreshTimer = setTimeout(() => this.loadTradingOverlays(), 400);
  }

  setBoxSize(raw: string): void {
    const value = Number(raw);
    if (Number.isFinite(value) && value > 0) this.boxSizeAtr.set(value);
  }

  setBoxPips(raw: string): void {
    const value = Number(raw);
    if (Number.isFinite(value) && value > 0) this.boxPips.set(value);
  }

  setPnfReversal(raw: string): void {
    const value = Math.round(Number(raw));
    if (Number.isFinite(value) && value >= 1 && value <= 10) this.pnfReversal.set(value);
  }

  setLineBreakLines(raw: string): void {
    const value = Math.round(Number(raw));
    if (Number.isFinite(value) && value >= 1 && value <= 10) this.lineBreakLines.set(value);
  }

  /**
   * The price-based styles that take a box — Renko's brick, Point & Figure's box, Kagi's reversal,
   * Range's range — so the box control appears. Line break takes none; it has its lines (CC-17: the
   * box was shown for Line break, which ignores it, and hidden for Range, which uses it).
   */
  readonly boxStyle = computed(() => ['renko', 'kagi', 'pnf', 'range'].includes(this.style()));
  /** What the box is called on the current style. */
  readonly boxLabel = computed(() =>
    this.style() === 'kagi' ? 'Reversal' : this.style() === 'range' ? 'Range' : 'Box size',
  );

  /** b9-maint: {@link ChartEventsState.loadEvents} (the history pager, the session store and the specs call it here). */
  private loadEvents(extend = false): void {
    this.eventsState.loadEvents(extend);
  }

  toggleEvents(): void {
    this.eventsState.toggleEvents();
  }

  cycleEventImpact(): void {
    this.eventsState.cycleEventImpact();
  }

  openSidePane(pane: 'details' | 'news' | 'calendar' | 'datawindow'): void {
    this.newsPane.openSidePane(pane);
  }

  openPanel(panel: SidePanel): void {
    this.newsPane.openPanel(panel);
  }

  private loadNews(): void {
    this.newsPane.loadNews();
  }

  /**
   * Keep the watchlist's last price and a reference for the change column.
   *
   * `prev` is seeded once per symbol and then left alone, so the percentage is
   * the move since this page opened rather than since the previous tick — a
   * per-tick delta reads as permanent noise around zero.
   */
  private recordQuote(tick: PriceTick): void {
    const symbol = tick?.symbol?.toUpperCase();
    // UD05: a venue's last trade (its bid/ask may be null); MT5 the bid, as before.
    const bid = tickPrice(tick);
    if (!symbol || typeof bid !== 'number' || !Number.isFinite(bid)) return;
    this.prices.update((map) => ({
      ...map,
      [symbol]: { bid, prev: map[symbol]?.prev ?? bid },
    }));
  }

  private syncPriceSubscriptions(wanted: Set<string>): void {
    for (const symbol of [...this.subscribedSymbols]) {
      if (wanted.has(symbol)) continue;
      this.subscribedSymbols.delete(symbol);
      // Failures are ignored on purpose: the hub drops a connection's groups
      // automatically on disconnect, so a missed unsubscribe costs nothing.
      void this.realtime
        .leave(`price:${symbol}`, 'UnsubscribePrice', symbol)
        .catch(() => undefined);
    }
    for (const symbol of wanted) {
      if (this.subscribedSymbols.has(symbol)) continue;
      this.subscribedSymbols.add(symbol);
      // `join`, not `invoke`: the subscription is recorded and applied when the hub is up, and
      // re-applied after a reconnect. A plain invoke resolves with undefined when the connection
      // is not yet Connected — so the re-arm below never ran, the symbol stayed marked as
      // subscribed, and the page received no prices for the rest of its life. That is invisible on
      // localhost, where the hub connects before the chart asks, and reliable through a tunnel,
      // where it does not.
      void this.realtime.join(`price:${symbol}`, 'SubscribePrice', symbol).catch(() => {
        this.subscribedSymbols.delete(symbol);
      });
    }
  }

  private loadSymbols(): void {
    void this.instruments.load();
    this.pairs
      .list({ currentPage: 1, itemCountPerPage: 200, filter: {} })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        if (!res?.status || !res.data) return;
        const rows = (res.data.data ?? []).filter((p) => p.isActive && p.symbol);
        this.symbols.set(rows);
      });
  }

  /**
   * The URL's symbol and timeframe onto the chart: a deep link, or a link to another symbol
   * followed while the chart is open. The chart's own switches navigate as well
   * ({@link selectSymbol}), and come back here with the series the switch is already loading —
   * loading it a second time sent every history and forming-bar request of a symbol switch twice
   * (`reload` starts by invalidating the feed's cache, so the second load shared nothing).
   */
  private followRoute(params: ParamMap): void {
    const symbol = params.get('symbol')?.toUpperCase() || this.symbol();
    const tf = this.route.snapshot.queryParamMap.get('tf');
    const resolution = tf && isSupportedResolution(tf) ? (tf as TvResolution) : this.resolution();
    if (sameSeries(this.session.requested, { symbol, resolution })) return;
    this.symbol.set(symbol);
    this.resolution.set(resolution);
    void this.reload();
  }

  async reload(accountRetry = false): Promise<void> {
    const symbol = this.symbol();
    const resolution = this.resolution();
    const legacyAnchor = this.readability ? null : this.replayHead();
    // A series comparison alone admits a late A after A → B → A, or
    // an older refresh of A. Guard successes, refusals and loading cleanup.
    const requests = this.candleRequests;
    if (requests && !this.canReadCandles()) {
      this.revokeCandleAccess();
      return;
    }
    requests?.select(this.candleScope());
    const ticket = requests?.begin('bars');
    if (ticket) {
      this.selectCandleReader();
      this.candleAbort?.abort();
      this.candleAbort = new AbortController();
      if (this.candleRefusal()) this.attachments.hold([]);
      this.candleRefusal.set(null);
    }
    const selected = () =>
      this.session.isCurrent(symbol, resolution) &&
      (!ticket || (requests!.isCurrent(ticket) && ticket.key === this.candleScope()));
    // Preserve even the argument list for the legacy feed.
    const signal = this.candleAbort?.signal;
    const cancellation = (valid: () => boolean): [signal?: AbortSignal, current?: () => boolean] =>
      signal ? [signal, () => valid() && this.canReadCandles()] : [];
    this.session.beginLoad(symbol, resolution, accountRetry);
    // Returning to held bars starts a new load even when the selection
    // key matches. Only the hours lookup can outlive that replacement.
    const load = this.session.requested;
    const current = () => selected() && (!ticket || this.session.requested === load);
    // Drawings belong to a symbol AND timeframe, so the scope has to move with
    // the chart before any drawing is read or written.
    this.drawings.setScope(symbol, resolution);
    this.loadTradingOverlays();
    // The symbol's session, which the day-based studies count trading days by, comes with every
    // session-grid load; the stored grid's candles carry none, so it is asked for once beside them.
    if (!isSessionResolution(resolution) && !parseSynthetic(symbol))
      void this.feed.learnSession(symbol, ...cancellation(selected));
    const now = Date.now();
    try {
      const { bars, synthetic } = await this.feed.getBars(
        symbol,
        resolution,
        0,
        now,
        PAGE_BARS,
        ...cancellation(current),
      );
      // Landing after a switch, these would go on screen under the next symbol's name.
      if (!current()) return;
      if (ticket && !this.canReadCandles()) {
        this.revokeCandleAccess();
        return;
      }
      // Replay can start or move while the request waits. Capture the
      // opening and the clock just before replacing the held series so
      // a rewind survives and an old recording cannot cross symbols.
      // The refused series is empty. Its stored time becomes usable only on
      // a successful, non-empty reload and before any Pine run can resume.
      const heldClock =
        this.readability && this.replayActive() && bars.length ? this.replay.reloadClock() : null;
      const replayAnchor = this.readability
        ? (heldClock?.opening ?? this.replayHead())
        : legacyAnchor;
      const firstTick =
        heldClock?.opening === null
          ? heldClock.clock
          : this.readability && this.replayActive()
            ? this.replay.firstTickTime()
            : null;
      const replayClock =
        this.readability && replayAnchor !== null
          ? (heldClock?.clock ?? this.replay.tickHead() ?? this.replay.cut().until)
          : null;
      this.session.acceptBars(symbol, resolution, bars);
      if (this.readability) this.exportReader.set(this.readerIdentity());
      // US04: a synthetic's legs seed its live price; its chip says how it was built.
      const syn = parseSynthetic(symbol);
      const build = ticket
        ? synthetic
        : syn
          ? this.feed.syntheticBuildOf(symbol, resolution)
          : null;
      this.syntheticTicks.reset(syn, build?.lastA ?? null, build?.lastB ?? null);
      this.legPrints = undefined;
      if (this.readability && syn) this.feedAge.reset();
      this.syntheticNote.set(syn && build ? syntheticNotice(syn, build) : null);
      if (this.replayActive()) {
        if (firstTick !== null) void this.timeNav.reanchorReplay(firstTick, true);
        else if (replayAnchor !== null && replayClock !== null)
          void this.timeNav.reanchorReplay(replayAnchor, heldClock?.tick ?? false, replayClock);
        else if (replayAnchor !== null) void this.timeNav.reanchorReplay(replayAnchor);
      }
      if (ticket && (synthetic?.waiting || synthetic?.gaps?.length))
        this.session.resetFormingState(bars, resolution, synthetic.waiting, synthetic.gaps);
      else this.session.resetFormingState(bars, resolution);
      if (ticket && syn) this.restorePendingLegs(syn, synthetic?.seedThrough);
      // After the bars, so the calendar window matches what is on screen.
      this.loadEvents();
      if (ticket) {
        const grant =
          !bars.length &&
          synthetic?.waiting &&
          (this.attachments.waitingReader || this.attachments.hasRetries)
            ? this.navigationReader()
            : null;
        this.waitingPine = grant && load ? { request: load, grant } : undefined;
        if (bars.length) this.resumePine();
      }
      if (bars.length === 0 && !(ticket && synthetic?.waiting)) {
        // UD10: why there is nothing — "no data yet (no source enabled)" from the catalogue — never a blank chart.
        this.error.set(
          noDataMessage(symbol, this.resolutionLabel(resolution), this.catalogueRow(symbol)),
        );
      }
    } catch (e) {
      if (current()) {
        if (ticket && !this.canReadCandles()) {
          this.revokeCandleAccess();
          return;
        }
        if (ticket && this.recoveryFailed(e)) return;
        this.error.set(
          e instanceof Error && e.message
            ? `Could not load candles: ${e.message}`
            : 'Could not load candles.',
        );
      }
    } finally {
      if (current()) {
        this.loading.set(false);
        this.host()?.historyLoaded();
      }
    }
  }

  /** The account can change before the first candles arrive, and its list
   * fills just after the page opens. Replace only that pending load: a loaded
   * chart needs no new POST. True when the load was started again. */
  private followCandleScope(): boolean {
    // A refusal disposes the request ticket, but a reader change must
    // still retire the saved time, even if the first reader comes back.
    if (!this.candleRequests?.current) {
      if (
        this.selectedCandleReader !== undefined &&
        this.selectedCandleReader !== this.readerIdentity()
      )
        this.replay?.discardFocusClock?.();
      return false;
    }
    const scope = this.candleScope();
    if (this.candleRequests.current === scope) return false;
    this.selectCandleReader();
    // A pending history page shares the busy bit, but only a pending
    // main load needs to be reissued for the new selection.
    const navigating = this.session.followCandleScope();
    if (this.loading() && !navigating) {
      void this.reload(true);
      return true;
    }
    this.candleRequests.select(scope);
    this.candleAbort?.abort();
    this.relearnSession();
    return false;
  }

  /** After an account change or a return from Focus. Both cancel a pending
   * lookup of the main symbol's session, and nothing else on the stored grid
   * asks for it. The session does not depend on the account, only on the
   * reader. The feed sends nothing if it is known. */
  private relearnSession(): void {
    const symbol = this.symbol();
    const resolution = this.resolution();
    const reader = this.readerIdentity();
    if (
      isSessionResolution(resolution) ||
      parseSynthetic(symbol) ||
      reader !== this.exportReader() ||
      !this.canReadCandles()
    )
      return;
    this.candleAbort = new AbortController();
    void this.feed.learnSession(
      symbol,
      this.candleAbort.signal,
      () =>
        this.session.isCurrent(symbol, resolution) &&
        reader === this.readerIdentity() &&
        this.canReadCandles(),
    );
  }

  private canReadCandles(): boolean {
    return (
      this.displayAuth.isAuthenticated() &&
      this.displayAuth.hasPermission(Permission.MarketdataRead)
    );
  }

  private secondaryRefusal(symbol: string, source: 'panel' | 'compare'): void {
    if (source === 'panel') this.compareState.deny(symbol);
    else this.split.deny(symbol);
    // The secondary reader already invalidated this symbol in the
    // feed. Do not retire other instruments' pending candle reads.
    if (symbol === this.symbol()) this.suspendMainCandles(null);
    else if (symbol === this.focusSession.current()?.returnTo.symbol) this.session.discardFocus();
  }

  private recoveryFailed(error: unknown, source?: 'history'): boolean {
    const denial = candleDenial(error);
    if (!denial) return false;
    // An entitlement limit on older history does not retract the
    // current reader's accepted window. A general denial still does.
    const plots = source === 'history' && denial.entitlement ? this.scriptRuns() : null;
    // A panel losing a shared main result would otherwise start its
    // own calculation on the very instrument that was refused.
    this.split.deny(this.symbol(), denial.entitlement ?? undefined);
    this.compareState.deny(this.symbol());
    this.revokeCandleAccess(denial.entitlement);
    if (plots?.length) this.attachments.hold(plots);
    return true;
  }

  private selectCandleReader(): void {
    const reader = this.readerIdentity();
    // Even a switch back to the original reader must not revive an old
    // return point. The account list can change under the same reader.
    if (this.selectedCandleReader !== undefined && this.selectedCandleReader !== reader) {
      this.replay?.discardFocusClock?.();
      this.candleAccessVersion++;
      // A → B → A without an accepted B page still holds A's original
      // bars. Their old grant cannot authorise recovery or export again.
      if (this.exportReader() === reader) this.exportReader.set('');
      this.suspendPine();
    }
    this.selectedCandleReader = reader;
    if (this.feed.selectReader(reader, this.accountScope.accountIdsKey())) {
      // Switching accounts does not re-read an already loaded series. Its
      // next live join must wait for a fresh print on each leg.
      this.syntheticTicks = new SyntheticTicks();
      this.syntheticTicks.reset(parseSynthetic(this.symbol()));
      this.legPrints = undefined;
    }
  }

  /** Replace only prices superseded by closed minutes. A surviving print
   * must join with the recovered opposite price, even on rollover. */
  private reconcileLegs(legs: RecoveredLegs, staleBefore = -Infinity): JoinedPrint | null {
    const spec = this.synthetic();
    if (!spec) return null;
    const before = this.syntheticTicks.value();
    const prints = (this.legPrints ??= new Map());
    let at = -Infinity;
    for (const [i, symbol] of [spec.a, spec.b].entries()) {
      const seen = prints.get(symbol);
      const through = legs.coverage[i];
      if (seen?.tick && seen.time >= through && seen.time + (seen.delayMs ?? 0) >= staleBefore) {
        at = Math.max(at, seen.time);
      } else {
        this.syntheticTicks.price(symbol, legs.prices[i]);
        // An exclusive cutoff rejects older pushes, but is not a quote
        // timestamp and must never advance the other leg's print.
        prints.set(symbol, {
          time: Math.max(seen?.time ?? -Infinity, through),
          tick: false,
          quotedAt: seen?.quotedAt,
        });
      }
    }
    const price = this.syntheticTicks.value();
    if (price === null || !Number.isFinite(at)) return null;
    const corrected = price !== before;
    const minute = rejoinMinute(spec, prints.get(spec.a)?.minute, prints.get(spec.b)?.minute, legs);
    return { price, at, corrected, minute };
  }

  private recordPairAge(spec: SyntheticSpec): void {
    const { a, b } = spec;
    this.feedAge.recordPair(
      a,
      this.legPrints?.get(a)?.quotedAt,
      b,
      this.legPrints?.get(b)?.quotedAt,
    );
  }

  private restorePendingLegs(spec: SyntheticSpec, through?: readonly [number, number]): void {
    const legs = this.session.takeLegs();
    if (!legs?.size) return;
    const now = this.serverClock.now();
    const current: number[] = [];
    const prints = (this.legPrints ??= new Map());
    for (const [i, symbol] of [spec.a, spec.b].entries()) {
      const print = legs.get(symbol);
      const cutoff = through?.[i] ?? -Infinity;
      if (!print || print.at < cutoff || print.at < now - print.delayMs - 60_000) {
        if (Number.isFinite(cutoff)) prints.set(symbol, { time: cutoff, tick: false });
        continue;
      }
      this.syntheticTicks.price(symbol, print.price);
      prints.set(symbol, {
        time: print.at,
        tick: true,
        quotedAt: print.at,
        delayMs: print.delayMs,
        minute: print.minute,
      });
      if (Math.floor(print.at / 60_000) === Math.floor((now - print.delayMs) / 60_000))
        current.push(print.at);
    }
    this.recordPairAge(spec);
    // No new M1 rows may exist yet. Two current, independent pushes
    // suffice, but never estimate a session boundary or fill a gap.
    if (current.length !== 2 || this.session.waitingForLeg()) return;
    const at = Math.max(...current);
    const price = this.syntheticTicks.value();
    if (
      price === null ||
      (isSessionResolution(this.resolution()) && !isCurrentPeriod(this.session.bars().at(-1), at))
    )
      return;
    this.session.applyPrice(price, at);
  }

  private holdSyntheticTicks(): () => void {
    const ticks = this.syntheticTicks;
    const resume = ticks.holdForFocus();
    const prints = this.legPrints && new Map(this.legPrints);
    return () => {
      // Reader changes replace the tracker, even on a switch back to A.
      if (this.syntheticTicks !== ticks || !this.recoveryScope()) {
        this.syntheticTicks.reset(parseSynthetic(this.symbol()));
        this.legPrints = undefined;
        this.feedAge.reset();
        return;
      }
      resume();
      this.legPrints = prints;
      const spec = this.synthetic();
      if (spec) this.recordPairAge(spec);
    };
  }

  private revokeCandleAccess(entitlement: string | null = null): void {
    this.feed.selectReader(null);
    this.suspendMainCandles(entitlement);
  }

  private suspendMainCandles(entitlement: string | null): void {
    this.syntheticTicks = new SyntheticTicks();
    if (this.legPrints) this.feedAge.reset();
    this.legPrints = undefined;
    this.candleAccessVersion++;
    this.exportReader.set('');
    this.candleRefusal.set(entitlement);
    this.error.set(entitlement ?? 'Candle access is unavailable. Reload when access returns.');
    this.candleRequests?.dispose();
    this.candleAbort?.abort();
    this.session.cancelRecovery();
    this.suspendPine();
    if (this.loading()) {
      this.loading.set(false);
      this.host()?.historyLoaded();
    }
  }

  // Keep the layout's source, inputs and display settings, without the
  // calculations, diagnostics or subscriptions for the previous candles.
  private waitingPine?: { request: SeriesId; grant: string };

  private pauseRun(item: ChartScriptItem, values: ScriptInputValues, update?: ScriptUpdate): void {
    // An input change can beat the reader-change effect. Retire the old
    // work first, but keep any plots already held for an older-history refusal.
    if (this.scriptRuns().length) this.suspendPine();
    const reader = this.readerIdentity();
    const owner = this.attachments.waitingReader;
    if (owner !== undefined && owner !== reader) return;
    const target = update?.replaces ?? item.key;
    const prior = this.attachments.find(target)?.definition;
    if (prior && update?.replaces) {
      const workspace = { ...prior.workspace, values };
      this.attachments.stage(workspace, reader);
      this.attachments.updateDefinition(workspace, { proposal: item });
      return;
    }
    const requested = workspaceScriptOf({ item, values, display: prior?.workspace.display });
    this.attachments.stage(requested, reader, item);
    if (update && this.editorKey() === null) this.editorKey.set(item.key);
  }

  readonly pausedScripts = computed(() => this.pinePauseRows());

  private scriptDenial(item: ChartScriptItem): string | null {
    if (!this.readability || !this.scriptAccess?.()) return null;
    if (item.strategyId != null)
      return this.chartScripts.strategyReadAllowed() ? null : 'Paused · needs strategies.read';
    if ((item.key.startsWith('mine:') || item.editorSavedId) && !this.scriptAccess()?.allowed)
      return 'Paused · needs access.viewer';
    return null;
  }

  // A save leaves its last successful plots readable only under the
  // uninterrupted grant that received the change. This never authorises
  // a quiet rerun, a shared layer or a report after a permission change.
  private beforeSave(run: ChartScriptRun): boolean {
    if (!this.readability || !this.attachments.retry(run.item)) return false;
    const access = this.scriptAccess();
    return (
      !!access?.allowed &&
      run.reader === access.reader &&
      !this.scriptDenial(run.item) &&
      this.attachments.withheld(run.item.key, run.result)?.grant === access
    );
  }

  private earlierResultMessage(item: ChartScriptItem): string {
    const failure = this.scriptFailures().get(item.key);
    if (!failure) return BEFORE_SAVE;
    const advice = failure.scriptError ? 'Correct and save the script.' : 'Reload to retry.';
    return [BEFORE_SAVE, failure.message, this.attachments.calculation(item) ? advice : '']
      .join(' ')
      .trim();
  }

  private entries?: SavedScriptEntries;
  private get savedEntries(): SavedScriptEntries {
    return (this.entries ??= new SavedScriptEntries(() => this.scriptAccess?.()));
  }

  private savedVersion(item: ChartScriptItem): number | undefined {
    const id = savedIdOfKey(item.key);
    if (id === null) return;
    const entry = this.entries?.get(id);
    if (entry?.latest && entry.latest.source === item.pineSource) return entry.revision;
    return;
  }

  private savedEntry(id: number) {
    return this.savedEntries.request(id, () => this.chartScripts.latest(String(id)));
  }

  private recoveryFor(item: ChartScriptItem) {
    const id = savedIdOfKey(item.key);
    const target = id === null ? undefined : this.entries?.get(id)?.recovery;
    return target && target.attachment === this.attachments.find(item.key)?.attachment
      ? target
      : undefined;
  }

  private paneConfirmation(script: ComparePanel['scripts'][number]) {
    const held = script.confirmation;
    return held && held.attachment === script.attachment && held.access === this.scriptAccess()
      ? held
      : undefined;
  }

  // A failed same-series confirmation belongs to the waiting pane.
  // The main indicator can keep receiving prices. Its next result is
  // still the unverified revision and cannot release the pane.
  private failedFocusMain(script: ComparePanel['scripts'][number]): ChartScriptRun | undefined {
    const held = this.paneConfirmation(script);
    if (!held?.retry) return;
    return this.scriptRuns().find((r) => r.item === held.retry && r.reader === script.reader);
  }

  private returningPaneSource(
    script: ComparePanel['scripts'][number],
  ): Observable<SavedSource> | undefined {
    const id = savedIdOfKey(script.item.key);
    if (id === null) return;
    if (script.confirmation && script.attachment !== script.confirmation.attachment) {
      if (!this.comparePanels().some((panel) => panel.scripts.includes(script))) return;
      return this.savedEntries.freshForAttachment(id, this.chartScripts.latest(String(id)));
    }
    if (this.paneConfirmation(script) || this.linked.needsSavedRefresh(script))
      return this.savedEntry(id).source;
    return;
  }

  // While candles are unavailable the layout owns these definitions.
  // Keep missed grants and save notifications with that exact attachment.
  // A reconnect can have missed any save. No private text is stored here.
  private markSavedRefresh(scripts: WorkspaceScript[], changed?: string): void {
    const access = this.scriptAccess?.();
    if (!access || access.reader !== (this.attachments.waitingReader ?? this.readerIdentity()))
      return;
    for (const w of scripts) {
      const id = savedIdOfKey(w.key);
      const definition = this.attachments.definition(w);
      if (id === null || !definition) continue;
      if (
        !access.allowed ||
        changed === 'all' ||
        changed === w.key ||
        this.attachments.find(w.key)?.retry
      )
        this.attachments.updateDefinition(w, { refresh: true });
    }
  }

  /** Only a candle stop hands an open save to the waiting definition.
   * A notification for a different id must leave every live target alone. */
  private waitForCandles(scripts: WorkspaceScript[], reader: string): void {
    this.attachments.restore(scripts, reader, true);
    this.markSavedRefresh(scripts);
    if (!reader || reader !== this.scriptAccess?.()?.reader) return;
    for (const w of scripts) {
      const id = savedIdOfKey(w.key);
      const definition = this.attachments.definition(w);
      if (id === null || !definition) continue;
      // A save can have failed before Return discarded the original
      // candles. A reload must check it before running the older text.
      const entry = this.entries?.get(id);
      if (entry?.failed && entry.notifiedMain === this.attachments.find(w.key)?.attachment)
        this.attachments.updateDefinition(w, { refresh: true });
    }
  }

  private liveScriptKeys(): string[] {
    const keys = this.attachments.rows().map((row) => row.key);
    for (const panel of this.comparePanels?.() ?? [])
      for (const script of panel.scripts) keys.push(script.item.key);
    return keys;
  }

  // An entry may outlive a main chip while another pane, Undo or the
  // active Focus return point still needs it. Only retain those ids.
  private pruneSavedEntries(live = this.liveScriptKeys()): void {
    const ids = new Set<number>();
    const retain = (key: string) => {
      const id = savedIdOfKey(key);
      if (id !== null) ids.add(id);
    };
    for (const key of live) retain(key);
    for (const run of this.focusResults ?? []) retain(run.item.key);
    for (const panel of this.split?.focusPanels?.() ?? [])
      for (const script of panel.scripts) retain(script.item.key);
    const undo = this.replacedNotice?.()?.previous;
    if (undo) retain(undo.item.key);
    for (const key of this.chartUndo?.retainedScriptKeys?.() ?? []) retain(key);
    untracked(() => this.entries?.clear(ids));
  }

  private watchPinePermissions(): void {
    // Prices and run transitions can replace rows without changing
    // membership. Only a membership or Undo change needs a history scan.
    const live = computed(() => this.liveScriptKeys(), {
      equal: (a, b) => a.length === b.length && a.every((key, i) => key === b[i]),
    });
    effect(() => this.pruneSavedEntries(live()));
    effect(() => {
      const access = this.scriptAccess();
      this.chartScripts.strategyReadAllowed();
      this.scriptRuns();
      this.pendingScripts();
      untracked(() => {
        if (this.focusResults?.some((r) => r.reader && r.reader !== access?.reader))
          this.focusResults = this.focusResults.filter(
            (r) => !r.reader || r.reader === access?.reader,
          );
        this.syncPinePermissions();
      });
    });
  }

  private retryMovedRecovery(item: ChartScriptItem, until: number | null): boolean {
    if (
      !this.readability ||
      !this.attachments.hasRetries ||
      this.returningFocus ||
      this.replayingTrade?.()
    )
      return false;
    const row =
      this.scriptRuns().find((run) => run.item.key === item.key) ??
      this.pendingScripts().get(item.key);
    if (!row?.reader || row.reader !== this.readerIdentity()) return false;
    const attempt = this.attachments.calculation(row.item);
    if (attempt?.item !== item) return false;
    // A busy retry takes the head again when it sends the request.
    if (attempt.until !== until) this.attachments.calculate(row.item, { ...attempt, until });
    return this.moveSavedCalculation(row.item, row.reader, row.values);
  }

  // The displayed row can still describe the chart before an A → B → A
  // switch. A first layout run has no completed row to compare at all.
  private moveSavedCalculations(): void {
    if (!this.readability || !this.attachments.hasRetries) return;
    const reader = this.readerIdentity();
    if (!reader) return;
    for (const row of [...this.scriptRuns(), ...this.pendingScripts().values()]) {
      if (row.reader === reader && !this.scriptDenial(row.item))
        this.moveSavedCalculation(row.item, reader, row.values);
    }
  }

  private moveSavedCalculation(
    item: ChartScriptItem,
    reader: string,
    values: ScriptInputValues,
  ): boolean {
    const attempt = this.attachments.calculation(item);
    if (!attempt) return false;
    const head = this.scriptRunLimit();
    // Forward playback can finish the shorter run and catch up through
    // the scheduler. Rewind, entry and exit invalidate the old boundary.
    if (
      attempt.series?.symbol === this.symbol() &&
      attempt.series.resolution === this.resolution() &&
      attempt.basis === (this.chartBasis() ?? 'standard') &&
      (attempt.until === head || (head != null && attempt.until != null && attempt.until < head))
    )
      return false;
    // A later save may be reading while this calculation is still in
    // flight. Once the chart moves, retire the obsolete calculation
    // and let that same lookup supply the new series and replay head.
    const id = savedIdOfKey(item.key);
    const entry = id === null ? undefined : this.entries?.get(id);
    if (
      id !== null &&
      entry &&
      this.attachments.find(item.key)?.requestedVersion === entry.version
    ) {
      this.waitForSavedRead(item, reader);
      if (!this.waitingPine && this.navigationReader())
        this.resumeSavedScript(item, id, reader, entry.source);
      return true;
    }
    if (this.waitingPine || !this.navigationReader()) {
      if (attempt.series)
        this.engine.pauseForPermission(item.key, 'Waiting for the selected candles.');
      if (attempt.series) this.attachments.calculate(item, { ...attempt, series: null });
    } else this.calculateSavedScript(item, attempt.item, reader, values);
    return true;
  }

  private calculateSavedScript(
    item: ChartScriptItem,
    latest: ChartScriptItem,
    reader: string,
    values: ScriptInputValues,
  ): void {
    // Commit the verified proposal to this occurrence before dispatch.
    // A first run will adopt its item. An existing row keeps its last plots.
    const first = !this.attachments.retry(item);
    this.attachments.calculate(item, {
      item: latest,
      series: { symbol: this.symbol(), resolution: this.resolution() },
      basis: this.chartBasis() ?? 'standard',
      until: this.scriptRunLimit(),
    });
    if (first) {
      const previous = this.scriptRuns().find((r) => r.item === item);
      if (previous) {
        const access = this.scriptAccess();
        this.attachments.withhold(
          item.key,
          previous.result,
          access?.allowed && access.reader === reader ? access : undefined,
        );
        // Invalidate the main and linked projections of the old row.
        this.attachments.invalidate();
      }
    }
    this.runScript(latest, values, true);
  }

  // A private script can have changed while push notifications were
  // inaccessible. Keep the row paused through the detail read. A chart
  // copy intentionally runs its submitted text and never comes here.
  private resumeSavedScript(
    item: ChartScriptItem,
    id: number,
    reader: string,
    replacement?: Observable<SavedSource>,
    confirm?: ChartScriptRun,
  ): void {
    const access = this.scriptAccess();
    if (!access?.allowed || access.reader !== reader) return;
    if (!replacement) {
      // A pane may already have retried a failed detail on its next bar.
      // Join its read or take its answer. A failed calculation, however,
      // asks for a fresh check of the source it actually calculated.
      this.entries?.retryFailed(id);
      if (this.attachments.calculation(item) && !this.entries?.get(id)?.reading)
        this.entries?.discard(id);
    }
    const attachment = this.attachments.find(item.key)?.attachment;
    if (attachment === undefined || this.attachments.owner(item) !== reader) return;
    const entry = this.savedEntry(id);
    const previous = entry.recovery;
    if (previous) {
      if (!replacement && previous.attachment === attachment) return;
      if (previous.attachment === attachment) confirm ??= previous.confirm;
      previous.read.unsubscribe();
    }
    // Recovery takes the main row's place in an open notification.
    // Other panes still receive that same answer, once each.
    this.attachments.read(item);
    const source = replacement ?? entry.source;
    const target = { read: new Subscription(), confirm, attachment };
    entry.recovery = target;
    const attached = () => {
      const live = this.attachments.find(item.key);
      const row = live?.run ?? live?.pending;
      if (
        entry.recovery === target &&
        live?.attachment === attachment &&
        access === this.scriptAccess() &&
        this.entries?.get(id) === entry &&
        reader === this.readerIdentity() &&
        row?.reader === reader
      )
        return row;
      return;
    };
    const failed = (error?: unknown) => {
      const row = attached();
      if (!row) return;
      if (
        target.confirm &&
        'result' in row &&
        row.result === target.confirm.result &&
        this.navigationReader() &&
        !this.waitingPine
      ) {
        // A second Focus may have detached the pane that requested
        // this confirmation. Its own number still owns the failure.
        for (const panel of [...this.comparePanels(), ...(this.split?.focusPanels?.() ?? [])]) {
          for (const script of panel.scripts) {
            const held = this.paneConfirmation(script);
            if (
              held &&
              script.item.key === item.key &&
              script.reader === reader &&
              this.linked.needsSavedRefresh(script)
            )
              held.retry = row.item;
          }
        }
        this.attachments.finishRetry(row.item);
        this.attachments.confirm(row.item.key, row.result);
        this.attachments.invalidate();
        this.comparePanels.update((panels) => [...panels]);
        return;
      }
      const reason = toScriptingError(error, '');
      this.engine.setFailure(item.key, {
        kind: 'error',
        message: reason.isNotFound
          ? 'Paused · the saved script was deleted or is no longer shared with you.'
          : reason.httpStatus === 403
            ? 'Paused · the saved script is no longer shared with you.'
            : 'Paused · the saved script could not be read. Reload to retry.',
        where: null,
        unit: null,
        callStack: [],
        atMs: Date.now(),
      });
    };
    target.read.add(
      source
        .pipe(
          take(1),
          defaultIfEmpty(null),
          takeUntilDestroyed(this.destroyRef),
          finalize(() => {
            if (entry.recovery === target) entry.recovery = undefined;
          }),
        )
        .subscribe({
          next: (saved) => {
            const row = attached();
            if (!row) return;
            if (
              !this.navigationReader() ||
              this.waitingPine ||
              saved?.id !== String(id) ||
              !saved.source
            ) {
              failed();
              return;
            }
            const detail = { name: saved.name, pineSource: saved.source, kind: saved.kind };
            this.verifyStrategySource(row.item.key, entry.version);
            const latest = refreshedItem(row.item, detail) ?? row.item;
            // A quiet result can land while the detail is open. An echo
            // can also confirm that result if the effective settings and
            // the replay boundary still match the confirmed definition.
            const confirm = target.confirm;
            if (
              confirm &&
              'result' in row &&
              latest === confirm.item &&
              (row.result === confirm.result
                ? row.values === confirm.values
                : this.sameRunSettings(row, confirm) &&
                  sameInputValues(row.values, confirm.values)) &&
              sameSeries(row, { symbol: this.symbol(), resolution: this.resolution() }) &&
              (row.chartType ?? 'standard') === (this.chartBasis() ?? 'standard') &&
              (row.until ?? null) === this.scriptRunLimit()
            ) {
              this.attachments.finishRetry(row.item);
              this.attachments.confirm(row.item.key, row.result);
              this.attachments.invalidate();
              return;
            }
            this.calculateSavedScript(row.item, latest, reader, row.values);
          },
          error: failed,
        }),
    );
  }

  private syncPinePermissions(retry = false): void {
    this.entries?.sync();
    const reader = this.readerIdentity();
    if (reader && !this.scriptAccess()?.allowed && this.restoringScripts().length)
      this.markSavedRefresh(this.restoringScripts());
    const rows = [...this.scriptRuns(), ...this.pendingScripts().values()];
    if (!reader) return;
    for (const row of rows) {
      if (row.reader !== reader) continue;
      const item = row.item;
      const reason = this.scriptDenial(item);
      const proposal = this.attachments.retry(item);
      const failedRead =
        proposal?.kind === 'read' && this.attachments.find(item.key)?.state === 'failed';
      if (reason) {
        this.recoveryFor(item)?.read.unsubscribe();
        if (failedRead || proposal?.kind !== 'read') {
          this.attachments.read(item);
          this.engine.pauseForPermission(item.key, reason);
        }
      } else if (proposal && !this.returningFocus && this.canResumeSavedRead()) {
        const id = savedIdOfKey(item.key);
        if (id !== null) {
          if (retry && this.moveSavedCalculation(item, reader, row.values)) continue;
          if (this.attachments.calculation(item) && (!retry || this.runningKeys().has(item.key)))
            continue;
          if (!retry && failedRead) continue;
          this.resumeSavedScript(item, id, reader);
          continue;
        }
        this.attachments.finishRetry(item);
        this.resumeScript(item, row.values, 'update' in row ? row.update : undefined);
      }
    }
  }

  private pinePauseRows(): string[] {
    if (!this.readability) return [];
    const scripts = this.restoringScripts();
    if (this.attachments.waitingReader === undefined || !scripts.length) {
      if (!this.scriptAccess?.()) return [];
      return [...this.scriptRuns(), ...this.pendingScripts().values()].flatMap((row) => {
        let reason = this.scriptDenial(row.item);
        if (!reason && this.attachments.retry(row.item)) {
          const failure = this.scriptFailures().get(row.item.key);
          const attempt = this.attachments.calculation(row.item);
          if ('result' in row && this.beforeSave(row)) reason = this.earlierResultMessage(row.item);
          else if (attempt?.series === null) reason = 'Paused · waiting for the selected candles.';
          else if (attempt)
            reason = failure
              ? failure.scriptError
                ? `Paused · ${failure.message} Correct and save the script. If the update is missed, select Reload.`
                : `Paused · ${failure.message} Reload to retry.`
              : 'Paused · calculating the saved script.';
          else reason = failure?.message ?? 'Paused · reading the saved script.';
        }
        return reason && row.reader && row.reader === this.readerIdentity()
          ? [row.item.name + ' · ' + reason]
          : [];
      });
    }
    // Never show a previous reader's script names to the next reader.
    if (!this.attachments.waitingReader || this.attachments.waitingReader !== this.readerIdentity())
      return ['Scripts paused. Return to the original reader and select Reload.'];
    return scripts.map(
      (w) => (this.attachments.definition(w)?.proposal?.name ?? w.name) + ' · ' + PAUSED_PINE,
    );
  }

  private suspendedPineReader(): string {
    // Sign-in can change before the first candle selection effect.
    // A current identity cannot authorise a previous reader's script.
    if (this.readability) {
      let owner: string | undefined;
      for (const row of [...this.scriptRuns(), ...(this.pendingScripts?.().values() ?? [])]) {
        if (!row.reader) continue;
        if (owner && owner !== row.reader) return '';
        owner = row.reader;
      }
      if (owner) return owner;
    }
    return this.selectedCandleReader ?? this.readerIdentity();
  }

  private suspendPine(): void {
    this.attachments.hold([]);
    const scripts = this.acceptedScripts();
    const owner = this.attachments.waitingReader ?? this.suspendedPineReader();
    if (scripts.length) {
      const pending = this.pendingScripts?.();
      this.waitForCandles(scripts, owner);
      for (const { reader, item, update } of pending?.values() ?? []) {
        if (reader !== owner || !update?.rejected || !update.replaces) continue;
        const target = this.attachments.find(update.replaces)?.definition;
        if (target) this.attachments.updateDefinition(target.workspace, { proposal: item });
      }
    }
    // A refused symbol does not revoke the reader's other panes. Record
    // the waiting rows before ending reads on a full loss of access.
    this.entries?.suspendMain(() => !!this.secondaryReader());
    this.engine.suspendForAccess();
    this.replacedNotice.set(null);
  }

  private restorePine(
    scripts: WorkspaceScript[],
    proposals?: ReadonlyMap<string, ChartScriptItem>,
  ): void {
    if (this.readability) this.attachments.hold([]);
    const reader = this.readability ? this.readerIdentity() : undefined;
    this.attachments.restore(scripts, reader);
    for (const [key, proposal] of proposals ?? []) {
      const definition = this.attachments.find(key)?.definition;
      if (definition) this.attachments.updateDefinition(definition.workspace, { proposal });
    }
    this.startDefinitions(scripts);
  }

  private startDefinitions(scripts: WorkspaceScript[]): void {
    if (this.readability && scripts.length && !this.navigationReader()) {
      this.markSavedRefresh(scripts);
      return;
    }
    if (scripts.some((w) => this.attachments.definition(w)?.proposal))
      this.markSavedRefresh(scripts);
    for (const w of scripts) {
      const definition = this.attachments.definition(w);
      const edit = definition?.proposal;
      if (edit) this.attachments.updateDefinition(w, { proposal: undefined });
      this.restorePineScript(w, edit);
    }
  }

  private updateRestoringScript(
    w: WorkspaceScript,
    reader: string | null | undefined,
  ): ScriptUpdate {
    return {
      replaces: w.key,
      rejected: () => {
        // The original can need a different permission from the edit.
        if (
          this.readerIdentity() === reader &&
          this.navigationReader() &&
          this.restoringScripts().includes(w)
        )
          this.restorePineScript(w);
      },
    };
  }

  private restorePineScript(
    w: WorkspaceScript,
    edit?: ChartScriptItem,
    pending?: Observable<SavedSource>,
  ): void {
    const accepted = restoredScriptItem(w, this.chartScripts.savedScripts());
    const values = w.values ?? {};
    const reader = this.readability ? this.readerIdentity() : undefined;
    const definition = this.attachments.definition(w);
    if (!definition) return;
    if (
      reader &&
      reader === definition.reader &&
      accepted.kind === 'strategy' &&
      definition.item?.strategyProperties
    )
      accepted.strategyProperties = definition.item.strategyProperties;
    this.attachments.updateDefinition(w, { item: accepted, reader });
    const item = edit ?? accepted;
    const update = edit ? this.updateRestoringScript(w, reader) : undefined;
    const refresh = !edit && definition.refresh ? savedIdOfKey(w.key) : null;
    const denied = reader && this.scriptDenial(item);
    if (reader && (denied || refresh !== null)) {
      // Keep a first run even if the grant returns before the permission
      // effect runs. An Update still has to replace or restore its target.
      this.attachments.request(
        { reader, item, values, update, symbol: this.symbol(), resolution: this.resolution() },
        update?.replaces,
      );
      this.attachments.read(item);
      if (!denied && refresh !== null) {
        if (!this.waitingPine && this.navigationReader())
          this.resumeSavedScript(item, refresh, reader, pending);
        else if (pending) this.entries?.discard(refresh);
      }
      return;
    }
    this.resumeScript(item, values, update);
  }

  private resumeScript(
    item: ChartScriptItem,
    values: ScriptInputValues,
    update?: ScriptUpdate,
  ): void {
    if (update) this.runScript(item, values, true, undefined, undefined, update);
    else this.runScript(item, values, true);
  }

  /** Only an accepted candle page for the same reader can resume a layout.
   * A retry that is pending or failed must not replay an old calculation. */
  private resumePine(): void {
    if (
      this.readability &&
      this.attachments.waitingReader === undefined &&
      this.comparePanels?.().length &&
      this.navigationReader()
    ) {
      const retry = new Set<number>();
      for (const panel of this.comparePanels())
        for (const script of panel.scripts) {
          const id = savedIdOfKey(script.item.key);
          if (id !== null && this.failedFocusMain(script)) retry.add(id);
        }
      for (const id of retry) this.refreshSavedScript(id);
    }
    // Pine permission may have returned while the first candle read was
    // still pending. Its effect cannot restart a row without candle access.
    if (this.attachments.waitingReader === undefined && this.attachments.hasRetries) {
      this.syncPinePermissions(true);
      return;
    }
    if (!this.attachments.waitingReader || this.attachments.waitingReader !== this.readerIdentity())
      return;
    this.startDefinitions(this.restoringScripts());
  }

  // A refusal while in Focus also invalidates the reader of the held bars,
  // even if a different series loaded successfully in the meantime.
  private holdCandleReader(): () => boolean {
    const version = this.candleAccessVersion;
    const reader = this.readerIdentity();
    const loaded = this.exportReader() === reader && this.canReadCandles();
    return () => {
      const allowed =
        loaded &&
        !!reader &&
        reader === this.readerIdentity() &&
        version === this.candleAccessVersion &&
        this.canReadCandles();
      this.exportReader.set(allowed ? reader : '');
      return allowed;
    };
  }

  /** A jump can wait for the first candles or use retained candles after
   * a failed refresh. It cannot cross a denial or a change of reader. */
  private navigationReader(): string | null {
    const reader = this.secondaryReader();
    if (
      !reader ||
      this.destroyRef.destroyed ||
      this.candleRefusal() ||
      (this.session.requested && !this.candleRequests?.current) ||
      (this.session.bars().length && reader !== this.exportReader())
    )
      return null;
    return JSON.stringify([reader, this.candleAccessVersion]);
  }

  /** A market read can outlive the account list filling. It still needs
   * the same signed-in reader and permission as the displayed candles. */
  private recoveryReader(): string | null {
    const reader = this.secondaryReader();
    return !this.destroyRef.destroyed &&
      reader &&
      reader === this.exportReader() &&
      !this.candleRefusal() &&
      !this.error() &&
      this.candleRequests?.current
      ? reader
      : null;
  }

  private recoveryScope(): string | null {
    const scope = this.candleScope();
    return this.candleRequests?.current === scope && this.recoveryReader() ? scope : null;
  }

  /** Scroll-back paging (CC-11, CC-14) — {@link ChartSessionStore.loadOlder}. */
  loadOlder(): Promise<void> {
    return this.session.loadOlder();
  }

  private legDelayMs(tick: PriceTick): number {
    return tick.delayedMinutes && Number.isFinite(tick.delayedMinutes)
      ? Math.max(0, tick.delayedMinutes) * 60_000
      : 0;
  }

  private applyTick(tick: PriceTick): void {
    if (!tick?.symbol) return;
    const spec = this.synthetic();
    if (spec && this.candleRequests && this.session.awaitingHistory) {
      const symbol = tick.symbol.toUpperCase();
      if (
        (symbol !== spec.a && symbol !== spec.b) ||
        this.destroyRef.destroyed ||
        this.candleRequests.current !== this.candleScope() ||
        !this.canReadCandles()
      )
        return;
      const now = this.serverClock.now();
      const at = quoteClientMs(tick, 0, now);
      const delay = this.legDelayMs(tick);
      const price = tickPrice(tick);
      if (at !== undefined && at >= now - delay - 60_000 && price !== null)
        this.session.stageLeg(symbol, price, at, delay);
      return;
    }
    const syntheticLeg = spec && this.syntheticTicks.isLeg(tick.symbol);
    if (!syntheticLeg && tick.symbol.toUpperCase() !== this.symbol().toUpperCase()) return;
    // Selection signals may have changed before the cancellation effect runs.
    if (syntheticLeg && this.candleRequests && !this.recoveryScope()) return;
    // Compare the engine's UTC instants before the broker clock fallback can
    // make an old quote look current. The order quote still sees the push.
    const now = this.serverClock.now();
    let observed = this.readability ? quoteClientMs(tick, 0, now) : undefined;
    const legKey = syntheticLeg ? tick.symbol.toUpperCase() : null;
    const previous = legKey ? this.legPrints?.get(legKey)?.time : this.latestPrint;
    const late = observed !== undefined && previous !== undefined && observed < previous;
    const stale =
      observed !== undefined &&
      !(Number(tick.delayedMinutes) > 0) &&
      tickTimeMs({ timeUtc: observed }, now) !== observed;
    // US04: a leg of the synthetic main series moves it (its price from both legs' latest).
    if (legKey) {
      if (late || stale) return;
      const leg = tickPrice(tick);
      if (leg === null) return;
      if (observed !== undefined) {
        // The two clocks advance independently. Only this leg's previous
        // print can rule it out, and the join belongs to the later instant.
        const prints = (this.legPrints ??= new Map());
        const minute =
          this.candleRequests && this.resolution() === '1'
            ? legMinute(prints.get(legKey)?.minute, observed, leg)
            : undefined;
        prints.set(legKey, {
          time: observed,
          tick: true,
          quotedAt: observed,
          delayMs: this.legDelayMs(tick),
          minute,
        });
        for (const print of prints.values())
          if (print.tick) observed = Math.max(observed, print.time);
      } else if (this.readability) {
        const previousPrint = this.legPrints?.get(legKey);
        if (previousPrint) this.legPrints?.set(legKey, { ...previousPrint, quotedAt: undefined });
      }
      const price = this.syntheticTicks.price(tick.symbol, leg);
      if (price === null) return;
      tick = { symbol: this.symbol(), bid: price, timeUtc: observed ?? tick.timeUtc };
    }
    // UD04/UD05: MT5 = the bid (bid bars, unchanged); a venue = its last trade / mid. Placed at the tick's own time.
    const price = tickPrice(tick);
    if (price === null) return;
    const at = observed ?? tickTimeMs(tick, now);
    if (!late) {
      if (!legKey && observed !== undefined) this.latestPrint = observed;
      this.liveAt.set(stale ? at - this.serverClock.skewMs() : Date.now());
      if (legKey && spec && this.readability) this.recordPairAge(spec);
      else
        this.feedAge.record(
          observed === undefined ? tick : { ...tick, timeUtc: observed },
          Date.now(),
          this.serverClock.skewMs(),
        );
    }
    if (this.readability && !late) {
      this.liveSourceId.set(tick.sourceId?.trim() || null);
      this.quoteDelay.set(tick.delayedMinutes ?? null);
    }
    // The open positions' P&L reads both sides: a long exits at the bid, a short at the ask.
    const ask = typeof tick.ask === 'number' && Number.isFinite(tick.ask) ? tick.ask : null;
    const bid = typeof tick.bid === 'number' && Number.isFinite(tick.bid) ? tick.bid : price;
    // P1-E review 2 M5: the quote's age is the tick's own time (server clock), moved onto this browser's clock — not
    // when it arrived. No time on the tick = no age: live editing treats that quote as stale.
    this.liveQuote.set({ bid, ask, at: quoteClientMs(tick, this.serverClock.skewMs()) });

    // Chart live v2: the push's wick (the bid range of every tick since the previous push) widens the forming bar.
    if (late || stale) return;
    this.session.applyPrice(price, at, tickRange(tick, price));
  }

  // ── Toolbar actions ──────────────────────────────────────────────────────

  startDockResize(ev: PointerEvent): void {
    ev.preventDefault();
    const startX = ev.clientX;
    // From the width on screen: the dock is capped at 40% of the chart (the SCSS), so a narrow
    // chart shows less than the remembered width and a drag from it would jump.
    const shown = (ev.currentTarget as HTMLElement | null)?.parentElement?.getBoundingClientRect()
      .width;
    const startW = shown ? Math.round(shown) : this.dockWidth();
    const move = (e: PointerEvent) =>
      this.dockWidth.set(Math.min(640, Math.max(240, startW + (startX - e.clientX))));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      try {
        appStorage.setItem(DOCK_WIDTH_KEY, String(this.dockWidth()));
      } catch {
        // Per-viewer convenience only.
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /** Switch the main chart's symbol — and, with symbol sync on, the charts linked to it (CC-I5). */
  selectSymbol(symbol: string, propagate = true): void {
    this.symbolMenuOpen.set(false);
    this.symbolQuery.set('');
    if (symbol === this.symbol()) return;
    // Layout memory per symbol (CC-I11): the symbol left is remembered as it is; the one switched to opens as it was left.
    this.symbolMemory.update((m) =>
      rememberSymbol(m, this.symbol(), {
        resolution: this.resolution(),
        ...(this.viewSnapshot() ? { view: this.viewSnapshot()! } : {}),
      }),
    );
    const memory = this.rememberPerSymbol() ? recalled(this.symbolMemory(), symbol) : null;
    if (memory && isSupportedResolution(memory.resolution)) this.resolution.set(memory.resolution);
    // US07: a symbol of another asset class opens with that class's default, when the operator set one.
    const classDefault = defaultOnSwitch(
      this.classDefaults.defaults(),
      this.facts().resolving ? null : this.facts().assetClass,
      this.panelFacts(symbol).resolving ? null : this.panelFacts(symbol).assetClass,
      !!memory,
    );
    if (classDefault?.resolution) this.resolution.set(classDefault.resolution);
    const classTemplate = classDefault?.templateId
      ? this.layoutStore.templates().find((t) => t.id === classDefault.templateId)
      : undefined;
    if (classTemplate) this.active.set(this.layoutStore.instantiate(classTemplate));
    if (memory?.view) {
      this.pendingView = memory.view;
      this.pendingViewFor = { symbol, resolution: this.resolution() };
    }
    this.symbol.set(symbol);
    if (!this.readability || !this.focusSession.active())
      void this.router.navigate(['/chart-analysis', symbol], {
        queryParams: { tf: this.resolution() },
        replaceUrl: true,
      });
    void this.reload();
    if (propagate) this.linked.linkSymbol('main', symbol);
  }

  /** Switch the main chart's timeframe — and, with interval sync on, the charts linked to it (CC-I5). */
  selectResolution(r: TvResolution, propagate = true): void {
    if (r === this.resolution()) return;
    if (propagate) this.linked.linkInterval('main', r);
    this.resolution.set(r);
    if (!this.readability || !this.focusSession.active())
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { tf: r },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    void this.reload();
  }

  /** Compare studies' other symbols' bars — {@link ChartCompareState}. */
  private loadCompareBars(symbols: string[], resolution: TvResolution): Promise<void> {
    return this.compareState.loadBars(symbols, resolution);
  }

  private extendCompareBars(oldestMs: number): Promise<void> {
    return this.compareState.extendBars(oldestMs);
  }

  private applyCompareTick(tick: PriceTick): void {
    this.compareState.applyTick(tick);
  }

  /** A live price moves the split panels that show its symbol (CC-12: they were static). */
  private applyPanelTick(tick: PriceTick): void {
    this.split.applyTick(tick);
  }

  /** A symbol's trading calendar, once the engine has reported its session. */
  private readonly calendars = new Map<string | SessionSpec, TradingCalendar>();
  private calendarOf(symbol: string): TradingCalendar | null {
    const spec = this.feed.sessionOf(symbol);
    if (!spec) return null;
    const key = this.readability ? spec : `${spec.session}|${spec.timeZone}`;
    let calendar = this.calendars.get(key);
    if (!calendar) {
      calendar = new TradingCalendar(spec);
      if (this.readability && this.calendars.size >= 32) this.calendars.clear();
      this.calendars.set(key, calendar);
    }
    return calendar;
  }

  private loadFundamentals(items: ActiveIndicator[], symbol: string): void {
    this.fundamentalPanes.load(items, symbol);
  }

  openStudiesDialog(tab: DialogTab = 'indicators'): void {
    this.dialogTab.set(tab);
    this.indicatorMenuOpen.set(true);
    if (!this.scriptCatalog()) this.onEditorSaved();
  }

  private scriptItemByKey(key: string): ChartScriptItem | null {
    const cat = this.scriptCatalog();
    if (!cat) return null;
    return [...cat.mine, ...cat.strategies, ...cat.examples].find((i) => i.key === key) ?? null;
  }

  /** Delete a "My scripts" entry (saved script or unsaved draft) confirmed in the dialog. */
  onDialogDelete(item: DialogItem): void {
    const script = this.scriptItemByKey(item.id);
    if (!script || script.source !== 'mine') return;
    const id = script.key.slice('mine:'.length);
    const viewer = this.readability ? this.chartScripts.editorAccess() : undefined;
    this.chartScripts
      .deleteScript(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (viewer && !viewer()) return;
          this.scriptCatalog.update((cat) =>
            cat ? { ...cat, mine: cat.mine.filter((m) => m.key !== script.key) } : cat,
          );
          this.notify.success(`Deleted “${script.name}”.`);
        },
        error: (e: Error) => {
          if (!viewer || viewer()) this.notify.error(e?.message || 'Deleting the script failed.');
        },
      });
  }

  onDialogPick(item: DialogItem): void {
    if (item.kind === 'strategy' || item.kind === 'script') {
      const script = this.scriptItemByKey(item.id);
      // A saved script starts with its default inputs; one already on the chart keeps its own.
      if (script && !this.pickSavedProposal(script))
        this.runScript(
          script,
          this.scriptRuns().find((r) => r.item.key === script.key)?.values ??
            this.pausedDefinition(script.key)?.values ??
            startingValues(script, this.chartScripts.savedScripts()),
        );
      this.indicatorMenuOpen.set(false);
      return;
    }
    if (!studyMeta(item.id)) {
      // Listed for completeness (e.g. COT) but there is no data behind it.
      this.scriptError.set(`${item.name}: ${item.description ?? 'not available'}`);
      this.indicatorMenuOpen.set(false);
      return;
    }
    this.addIndicator(item.id);
  }

  /** A catalog copy cannot supersede an attached script's newer
   * verification. Keep an open calculation or retry the failed proposal. */
  private pickSavedProposal(script: ChartScriptItem): boolean {
    if (!this.readability) return false;
    const id = savedIdOfKey(script.key);
    if (id === null) return false;
    const row = this.attachments.find(script.key);
    if (!row || (!row.retry && row.requestedVersion === undefined)) return false;
    const current = row.run ?? row.pending;
    if (!current) return false;
    const reader = current.reader;
    if (!reader || reader !== this.readerIdentity()) return true;
    if (row.retry?.kind === 'calculate' && row.requestedVersion === undefined) {
      if (
        row.state === 'failed' &&
        !this.engine.runsInFlight.has(row.key) &&
        !this.scriptDenial(current.item) &&
        !this.waitingPine &&
        this.navigationReader()
      )
        this.calculateSavedScript(current.item, row.retry.request.item, reader, current.values);
      return true;
    }
    this.joinSavedRead(current.item, id, reader);
    return true;
  }

  // The reader can still own the previous window during a same-series
  // refresh. Only the accepted page can release a pending verification.
  private canResumeSavedRead(): boolean {
    return !this.waitingPine && !this.session?.awaitingHistory && !!this.navigationReader();
  }

  private joinSavedRead(item: ChartScriptItem, id: number, reader: string): void {
    const recovery = this.recoveryFor(item);
    // This explicit request must leave a retry on failure, even if
    // the previous result could have continued on a missed push.
    if (recovery) recovery.confirm = undefined;
    else if (this.entries?.get(id)?.reading) {
      const run = this.attachments.find(item.key)?.run;
      if (run) this.attachments.withhold(item.key, run.result, this.scriptAccess());
      // Hand the row off from the notification even during Reload. Once
      // candles arrive, resumePine joins the read or uses its verified answer.
      if (this.canResumeSavedRead()) this.resumeSavedScript(item, id, reader);
      else this.attachments.read(item);
    }
  }

  // ── U13 (fu-ui): the script-run engine is ChartScriptEngine ({@link engine}); these delegate to it. ──
  /** What the engine reads and drives on the page: getters, so it can be built before the page's later fields. */
  private engineHost(): ScriptEngineHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const page = this;
    return {
      attachments: this.attachments,
      get scriptRuns() {
        return page.scriptRuns;
      },
      get symbol() {
        return page.symbol;
      },
      get resolution() {
        return page.resolution;
      },
      get chartBasis() {
        return page.chartBasis;
      },
      get bars() {
        return page.bars;
      },
      get barsFor() {
        return page.barsFor;
      },
      get replayingTrade() {
        return page.replayingTrade;
      },
      diagnostics: this.readability,
      readability: this.readability,
      runReader: this.readability
        ? () => (this.navigationReader() ? this.readerIdentity() : null)
        : undefined,
      sessionReader: this.readability ? () => this.secondaryReader() : undefined,
      savedVersion: this.readability ? (item) => this.savedVersion(item) : undefined,
      retryMovedRecovery: this.readability
        ? (item, until) => this.retryMovedRecovery(item, until)
        : undefined,
      canRestartScript: this.readability ? (run) => this.canRestartScript(run) : undefined,
      scriptDenial: this.readability ? (item) => this.scriptDenial(item) : undefined,
      pauseRun: (item, values, update) => this.pauseRun(item, values, update),
      scheduler: this.scheduler,
      get returningFocus() {
        return page.returningFocus;
      },
      get replayActive() {
        return page.replayActive;
      },
      get replayClosedHead() {
        return page.replayClosedHead;
      },
      get replayHead() {
        return page.replayHead;
      },
      get replay() {
        return page.replay;
      },
      get replayScripts() {
        return page.replayScripts;
      },
      get serverClock() {
        return page.serverClock;
      },
      get chartScripts() {
        return page.chartScripts;
      },
      get scriptHub() {
        return page.scriptHub;
      },
      get scriptingApi() {
        return page.scriptingApi;
      },
      get destroyRef() {
        return page.destroyRef;
      },
      get scriptEditor() {
        return page.scriptEditor;
      },
      get notify() {
        return page.notify;
      },
      get restoringScripts() {
        return page.restoringScripts;
      },
      get settings() {
        return page.settings;
      },
      get editorKey() {
        return page.editorKey;
      },
      get editorDraft() {
        return page.editorDraft;
      },
      get logsKey() {
        return page.logsKey;
      },
      get testerOpen() {
        return page.testerOpen;
      },
      frontDock: (which) => page.frontDock(which),
      offerUndoReplace: (previous, replacement) => page.offerUndoReplace(previous, replacement),
      replaceRestoringStrategy: (replacement) => page.replaceRestoringStrategy(replacement),
    };
  }

  /** The run scheduler and runs in flight — aliases of the engine's. */
  private readonly runScheduler = this.engine.runScheduler;
  private readonly runsInFlight = this.engine.runsInFlight;

  private rerunQuietly(key: string, ticket: number): void {
    this.engine.rerunQuietly(key, ticket);
  }

  /** Run a Pine script/strategy over the loaded window and paint it ({@link ChartScriptEngine.runScript}). */
  /**
   * `chartScriptChanged`: the runs of that script — on this chart and the other charts of the layout — run its new state
   * with their own inputs. A saved script's newest source is read first (the push carries none); one already current is
   * left alone. A strategy runs by id, so it simply runs again. "My scripts" is re-read when the picker has it.
   */
  onChartScriptChanged(e: ChartScriptChanged): void {
    const key = changedScriptKey(e);
    if (!key) return;
    this.announceSave(key);
    const id = savedIdOfKey(key);
    this.entries?.sync();
    if (
      this.readability &&
      !(savedIdOfKey(key) === null
        ? this.chartScripts.strategyReadAllowed()
        : this.scriptAccess()?.allowed)
    )
      return;
    const reader = this.readability ? this.secondaryReader() : undefined;
    if (reader === null) {
      if (id !== null) {
        this.entries?.discard(id);
        this.deferSavedChange(key);
      }
      return;
    }
    const attached = this.chartScriptRows().filter((row) => row.item.key === key);
    // A paused row can retain a private id. It cannot authorise even a
    // lookup, including a catalog refresh triggered by the same push.
    if (attached.length && !attached.some((row) => ownsPanelScript(row, reader))) {
      if (id !== null) this.entries?.discard(id);
      return;
    }
    if (this.scriptCatalog()) this.onEditorSaved();
    if (id === null) {
      for (const r of this.scriptRuns())
        if (r.item.key === key && ownsPanelScript(r, reader))
          this.runScript(r.item, r.values, true);
      this.linked.rerunChangedScript(key, () => null, true);
      return;
    }
    if (attached.length) this.refreshSavedScript(id);
    else this.entries?.discard(id);
  }

  // A notification or the end of a lookup can beat the candle access
  // effect. Pause the affected rows before suspension captures the layout.
  private deferSavedChange(
    key?: string,
    attached: (item: ChartScriptItem) => boolean = () => true,
    panelAttached?: (script: ComparePanel['scripts'][number]) => boolean,
  ): void {
    const reader = this.readerIdentity();
    if (!reader) return;
    for (const row of this.refreshableMainScripts()) {
      const item = row.item;
      if (
        row.reader !== reader ||
        (key && item.key !== key) ||
        savedIdOfKey(item.key) === null ||
        !attached(item)
      )
        continue;
      this.waitForSavedRead(item, reader);
    }
    this.linked.deferSavedRefresh(reader, key, { attached: panelAttached });
  }

  private refreshableMainScripts() {
    const runs = this.scriptRuns();
    if (!this.readability || !this.pendingScripts().size) return runs;
    // A layout has no completed row until its first calculation lands.
    // An explicit editor Update owns its text and replacement target.
    const pending = [...this.pendingScripts().values()].filter(
      (row) => !row.update && savedIdOfKey(row.item.key) !== null,
    );
    return [...runs, ...pending];
  }

  private chartScriptRows() {
    return [
      ...this.refreshableMainScripts(),
      ...this.comparePanels().flatMap((panel) => panel.scripts),
    ];
  }

  /** Every saved script on the chart, checked against the engine (after a reconnect: a push may have been missed). */
  private recheckSavedScripts(): void {
    this.announceSave();
    this.entries?.sync();
    if (this.readability && !this.scriptAccess()?.allowed) return;
    const reader = this.readability ? this.secondaryReader() : undefined;
    if (reader === null) {
      this.entries?.clear();
      this.deferSavedChange();
      return;
    }
    const ids = new Set<number>();
    for (const row of this.chartScriptRows()) {
      if (!ownsPanelScript(row, reader)) continue;
      const id = savedIdOfKey(row.item.key);
      if (id !== null) ids.add(id);
    }
    this.entries?.clear(ids);
    for (const id of ids) this.refreshSavedScript(id);
  }

  // Properties replace the item object. Carry exactly this attachment
  // through the read and calculation, without admitting an editor Update
  // or a fresh attachment of the same saved id.
  private savedPropertiesChanged(previous: ChartScriptItem, next: ChartScriptItem): void {
    const id = savedIdOfKey(previous.key);
    if (id === null) return;
    if (
      !this.attachments.retry(previous) ||
      this.attachments.owner(previous) !== this.readerIdentity()
    )
      return;
    const attempt = this.attachments.calculation(previous);
    if (!attempt) return;
    const { strategyProperties: _old, ...source } = attempt.item;
    // An identical response reuses the held item. Keep the edited
    // identity too, so a later save still follows this calculation.
    const verified =
      attempt.item === previous
        ? next
        : next.strategyProperties
          ? { ...source, strategyProperties: next.strategyProperties }
          : source;
    this.attachments.calculate(previous, { ...attempt, item: verified });
  }

  // Without accepted candles, an announced save owns the next lookup.
  // Retire both a pending detail and an already verified calculation.
  // The pause is consumed once by resumePine on the first accepted bar.
  private waitForSavedRead(item: ChartScriptItem, reader: string, confirm?: ChartScriptRun): void {
    this.recoveryFor(item)?.read.unsubscribe();
    if (this.attachments.owner(item) !== reader) return;
    this.attachments.read(item, confirm);
    this.engine.pauseForPermission(item.key, 'Waiting for the saved script.');
  }

  /** Read saved script `id` as the engine has it now and run it wherever the chart shows an older source. */
  private refreshSavedScript(id: number): void {
    const key = `mine:${id}`;
    const reads = this.readability ? this.savedEntries : null;
    const prior = reads?.get(id);
    const live = reads ? this.attachments.find(key) : undefined;
    const last = live?.run;
    const revision =
      prior?.verifiedText ??
      (last?.item.pineSource && last.reader === this.readerIdentity()
        ? { source: last.item.pineSource, revision: last.savedVersion }
        : undefined);
    const previous = prior?.recovery;
    reads?.discard(id);
    const access = reads ? this.scriptAccess() : undefined;
    if (reads && !access?.allowed) return;
    const reader = reads ? this.secondaryReader() : undefined;
    if (reader === null) return;
    const row = reads
      ? this.refreshableMainScripts().find((r) => r.item.key === key && ownsPanelScript(r, reader))
      : undefined;
    if (this.returningFocus && reader && reads) {
      // A push can beat the restored chart's first paint. The live
      // targets will share the newest entry once that paint completes.
      if (row) {
        const confirm =
          live?.retry?.kind === 'read'
            ? live.retry.confirm
            : live?.requestedVersion !== undefined
              ? live.run
              : undefined;
        this.waitForSavedRead(row.item, reader, confirm);
      }
      this.linked.deferSavedRefresh(reader, key);
      this.confirmReturningPanes(key, reader);
      return;
    }
    if (row && reader && this.waitingPine) {
      const prior = this.scriptRuns().find((r) => r.item === row.item);
      if (prior && access?.allowed && !this.attachments.retry(row.item)) {
        this.attachments.withhold(key, prior.result, access);
        this.attachments.invalidate();
      }
      this.waitForSavedRead(row.item, reader);
    }
    let confirm =
      previous && previous.attachment === this.attachments.find(key)?.attachment
        ? previous.confirm
        : undefined;
    if (row && reader && access) {
      for (const panel of this.comparePanels())
        for (const script of panel.scripts) {
          const failed = this.failedFocusMain(script);
          if (!failed || failed.item !== row.item) continue;
          confirm = failed;
          delete script.confirmation!.retry;
        }
      if (confirm) {
        this.attachments.read(confirm.item);
        this.attachments.withhold(key, confirm.result, access);
        this.attachments.invalidate();
      }
    }
    const calculating =
      row && this.attachments.calculation(row.item) && this.runningKeys().has(key);
    const recovering = row && this.attachments.retry(row.item) && !calculating;
    const main = recovering ? null : row?.item;
    // Finishing or retrying a candle load replaces the panel's load
    // state. The same attached script still needs the newly saved source.
    const copies = reads
      ? this.comparePanels().flatMap((panel) =>
          panel.scripts
            .filter((s) => s.item.key === key && ownsPanelScript(s, reader))
            .map((s) => {
              const recovering = this.linked.needsSavedRefresh(s);
              return {
                id: panel.id,
                item: s.item,
                attachment: s.attachment,
                values: s.values,
                recovering,
                waiting: recovering && this.waitsForMainRun(panel, s),
              };
            }),
        )
      : null;
    // A newer notification supersedes the recovery lookup immediately.
    // Share its one GET across attached panes. Even identical text must
    // release a pause, while ordinary save echoes still do nothing.
    const needsRecovery = recovering || copies?.some((copy) => copy.recovering);
    const fallback = row?.item.kind ?? copies?.[0]?.item.kind;
    const entry = reads?.request(
      id,
      () =>
        needsRecovery
          ? this.chartScripts.latest(String(id))
          : savedSource(id, this.scriptingApi.getChartScript(id), fallback),
      revision,
    );
    if (entry && row) entry.notifiedMain = this.attachments.find(key)?.attachment;
    if (entry && needsRecovery) {
      if (recovering && reader && this.canResumeSavedRead())
        this.resumeSavedScript(row.item, id, reader, entry.source, confirm);
      for (const copy of copies ?? [])
        if (copy.recovering && !copy.waiting)
          this.linked.runPanelScript(copy.id, key, entry.source);
    }
    if (reads && !main && !copies?.some((copy) => !copy.recovering)) return;
    if (main && entry) this.attachments.awaitSave(key, entry.version);
    const ownsMain = () =>
      !!entry && this.attachments.find(key)?.requestedVersion === entry.version;
    const shared = entry
      ? entry.source.pipe(
          map((saved) => ({ name: saved.name, pineSource: saved.source, kind: saved.kind })),
        )
      : this.scriptingApi.getChartScript(id);
    const read = shared.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (dto) => {
        if (
          !dto?.pineSource ||
          (reads && (reader !== this.secondaryReader() || access !== this.scriptAccess()))
        )
          return;
        const latest = { name: dto.name, pineSource: dto.pineSource, kind: dto.kind };
        if (entry) this.verifyStrategySource(key, entry.version);
        for (const r of this.refreshableMainScripts()) {
          if (r.item.key !== key || (reads && (!ownsMain() || !ownsPanelScript(r, reader))))
            continue;
          const calculating = reader && this.attachments.calculation(r.item)?.item;
          if (calculating && reader) {
            const next = refreshedItem(calculating, latest);
            if (next || !this.runningKeys().has(key))
              this.calculateSavedScript(r.item, next ?? calculating, reader, r.values);
            continue;
          }
          const item = refreshedItem(r.item, latest);
          if (item) {
            if (reader) this.calculateSavedScript(r.item, item, reader, r.values);
            else this.runScript(item, r.values, true);
          }
        }
        if (copies) {
          this.linked.rerunChangedScript(
            key,
            (item) => refreshedItem(item, latest),
            false,
            (p, s) =>
              copies.some(
                (c) =>
                  c.id === p.id &&
                  // A matching pane may have accepted the first main
                  // result while this newer saved version was being read.
                  (c.recovering
                    ? c.attachment !== undefined && this.linked.followsMain(s)
                    : c.item === s.item && !this.linked.needsSavedRefresh(s)) &&
                  (c.attachment !== undefined
                    ? c.attachment === s.attachment
                    : c.values === s.values),
              ),
          );
        } else this.linked.rerunChangedScript(key, (item) => refreshedItem(item, latest));
      },
      // Unreadable now (deleted, unshared, the engine away): the chart keeps the state it runs.
      error: () => {},
    });
    if (entry) {
      entry.notification = read;
      read.add(() => {
        if (entry.notification === read) entry.notification = undefined;
        const active = ownsMain();
        if (active) this.attachments.finishSave(key, entry.version);
        if (
          !this.destroyRef.destroyed &&
          reader &&
          reader === this.readerIdentity() &&
          !this.secondaryReader()
        ) {
          this.deferSavedChange(
            key,
            () => active,
            (script) =>
              !!copies?.some((copy) =>
                copy.attachment !== undefined
                  ? copy.attachment === script.attachment
                  : copy.item === script.item && copy.values === script.values,
              ),
          );
        }
      });
    }
  }

  runScript(
    item: ChartScriptItem,
    values: ScriptInputValues,
    replace = false,
    done?: (r: RunOutcome) => void,
    quiet?: number,
    update?: ScriptUpdate,
  ): void {
    // Settings has already stored the inputs on the row. While a read
    // is pending it will pick them up on arrival. Once verified, only
    // that text may restart, even if the row still shows an older run.
    if (
      this.readability &&
      !update &&
      this.attachments.retry(item) &&
      savedIdOfKey(item.key) !== null
    ) {
      const verified = this.attachments.calculation(item);
      if (
        !verified ||
        quiet !== undefined ||
        this.attachments.owner(item) !== this.readerIdentity()
      ) {
        if (quiet !== undefined) this.runScheduler.cancel(item.key);
        done?.({ error: 'Paused · waiting for the saved script.' });
        return;
      }
      item = verified.item;
    }
    // A same-key Update supersedes the first calculation of an editor
    // copy. Keep the last successful definition as its rejection path.
    if (this.readability && update?.replaces === item.key && !update.rejected) {
      const w = this.pausedDefinition(item.key);
      if (w) update = this.updateRestoringScript(w, this.readerIdentity());
    }
    this.engine.runScript(item, values, replace, done, quiet, update);
  }

  // ── PC-I1 warm sessions · PC-I9 realtime truthfulness — the engine's ({@link engine}); aliases + delegates ──
  private readonly warmSessions = this.engine.warmSessions;
  /** The scripts their warm session keeps current — the chip's live mark. */
  readonly warmKeys = this.engine.warmKeys;
  /** PC-I9: per script, the first repaint seen — its chip says it until the script leaves the chart. */
  readonly scriptRepaints = this.engine.scriptRepaints;

  private warmCovered(key: string): boolean {
    return this.engine.warmCovered(key);
  }

  private forgetTruth(key: string): void {
    this.engine.forgetTruth(key);
  }

  private releaseWarm(key: string): void {
    this.engine.releaseWarm(key);
  }

  private onScriptFrame(frame: ScriptSessionFrame): void {
    this.engine.onScriptFrame(frame);
  }

  private resyncWarm(key: string): void {
    this.engine.resyncWarm(key);
  }

  // ── PC-I14 alerts on a script ────────────

  /** "Create alert on <script>" (PC-I14): the alert form for a script on the chart, in a dialog. */
  readonly scriptAlertTarget = signal<ScriptAlertTarget | null>(null);
  private readonly scriptAlertDialog =
    viewChild<ElementRef<HTMLDialogElement>>('scriptAlertDialog');

  openScriptAlert(key: string): void {
    const run = this.scriptRuns().find((r) => r.item.key === key);
    if (!run) return;
    const id = savedScriptId(run.item);
    if (id === null) {
      this.notify.warning(
        run.item.source === 'strategy'
          ? `“${run.item.name}” is an engine strategy: its alerts are set on the strategy (its Live tab).`
          : `Save “${run.item.name}” to My scripts first: an alert runs a saved copy of the script, whether or not this chart is open.`,
      );
      return;
    }
    const source = run.item.pineSource ?? '';
    this.scriptAlertTarget.set({
      chartScriptId: Number(id),
      scriptName: run.result.title || run.item.name,
      alertConditions: (run.result.run?.outputs?.alertConditions ?? [])
        .map((a) => a.title)
        .filter(Boolean),
      // A library it imports may call alert() too: the engine checks and says so when it does not.
      callsAlert: /(?<![\w.])alert\s*\(/.test(source) || /^\s*import\s+/m.test(source),
      isStrategy: run.result.kind === 'strategy',
      symbol: this.symbol(),
      timeframe: runTimeframeFor(this.resolution()),
      inputs: Object.keys(run.values).length ? { ...run.values } : null,
    });
    queueMicrotask(() => this.scriptAlertDialog()?.nativeElement.showModal());
  }

  closeScriptAlert(saved?: ChartScriptAlertDto): void {
    this.scriptAlertDialog()?.nativeElement.close();
    this.scriptAlertTarget.set(null);
    if (saved)
      this.notify.success(
        `Alert “${saved.displayName}” armed — the engine watches it whether or not this chart is open.`,
      );
  }

  // Failures, pending / waiting / "Update on chart" state, aborts — the engine's ({@link engine}).
  private dropFailure(key: string): void {
    this.engine.dropFailure(key);
  }

  private dropPending(key: string): void {
    this.engine.dropPending(key);
  }

  private clearWaiting(key: string): void {
    this.engine.clearWaiting(key);
  }

  private abortRun(key: string, why: string): void {
    this.engine.abortRun(key, why);
  }

  private abortAllRuns(why: string): void {
    this.engine.abortAllRuns(why);
  }

  /** The eye on a script's chip or status line: hide it or show it again — no re-run to hide. */
  toggleScriptVisible(key: string): void {
    const run = this.scriptRuns().find((r) => r.item.key === key);
    if (!run) return;
    const visible = !resolveDisplay(run.display).visible;
    this.setScriptDisplay(key, { visible });
    // A hidden indicator is not kept current: shown again, it catches up.
    if (visible) this.runScheduler.request(key);
  }

  /**
   * Change how a script on the chart is shown (the eye, its Style and Visibility tabs): applied on
   * the client to its render model — no re-run — and saved with the layout (PC-01, PC-13).
   */
  setScriptDisplay(key: string, patch: Partial<ScriptDisplaySettings>): void {
    this.attachments.updateRuns((runs) =>
      runs.map((r) =>
        r.item.key !== key
          ? r
          : { ...r, display: displayOverrides(resolveDisplay({ ...r.display, ...patch })) },
      ),
    );
  }

  /** A failure's "Line N": the script in the Pine Editor, at that line (PC-I7). */
  openScriptAt(key: string, where: { line: number; column: number }): void {
    this.openScriptSource(key);
    // The editor shows the script's text first (a fresh panel renders a frame later).
    const reveal = (tries: number): void => {
      const editor = this.scriptEditor();
      if (editor) editor.revealLine(where.line, where.column);
      else if (tries > 0) setTimeout(() => reveal(tries - 1), 50);
    };
    setTimeout(() => reveal(10), 0);
  }

  /** The trades the Strategy Tester is asked to show (a fill arrow clicked on the chart). */
  readonly testerReveal = signal<TradeReveal | null>(null);

  /**
   * A strategy's fill arrow clicked on the chart (PC-I5): its trades, selected on the Strategy
   * Tester's List of trades — opened if it was not.
   */
  onScriptTradeClick(e: { key: string; trades: readonly number[] }): void {
    if (this.strategyRun()?.item.key !== e.key || !e.trades.length) return;
    this.testerOpen.set(true);
    this.frontDock('tester');
    this.testerReveal.set({ numbers: e.trades, seq: (this.testerReveal()?.seq ?? 0) + 1 });
  }

  /**
   * The engine strategy on the chart, as "Deep backtest…" queues it: its own market and timeframe,
   * the chart's as overrides. Null for a script that is not an engine strategy.
   */
  readonly deepBacktestTarget = computed<DeepBacktestTarget | null>(() => {
    const item = this.strategyRun()?.item;
    if (!item || item.strategyId === undefined || item.strategyId === null) return null;
    const chartTimeframe = backtestTimeframeOf(this.resolution());
    return {
      strategyId: item.strategyId,
      strategySymbol: item.symbol || this.symbol(),
      strategyTimeframe: item.timeframe || chartTimeframe || 'H1',
      chartSymbol: this.symbol(),
      chartTimeframe,
    };
  });

  /** Frame a strategy trade on the chart (List of trades click), TradingView-style. */
  focusTrade(t: ChartTrade): void {
    const step = (resolutionMs(this.resolution()) ?? 3_600_000) / 1000;
    const w = tradeWindow(t, step, Math.floor(Date.now() / 1000));
    // Pan only: the operator's zoom is theirs (the toolbar has zoom buttons).
    this.host()?.panToRange(w.fromMs, w.toMs);
  }

  zoomChart(factor: number): void {
    this.host()?.zoomBy(factor);
  }

  /**
   * The Strategy Tester's Re-run: as its Settings apply them — the strategy's values from now on (the
   * live re-runs and the saved layout take them at once), and a run with them.
   */
  rerunStrategy(values: ScriptInputValues): void {
    const run = this.strategyRun();
    if (run) this.settings.apply(run.item.key, values);
  }

  /**
   * The Strategy Tester's inputs, with the defaults the strategy runs on: an engine strategy's
   * stored inputs in place of its source's, as its Settings dialog shows them. Null while those are
   * read. Compared by content: each live re-run brings an equal copy.
   */
  readonly testerInputs = computed(() => this.settings.inputsOf(this.strategyRun()), {
    equal: (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b),
  });

  removeScript(key: string): void {
    const id = savedIdOfKey(key);
    const recovery = id === null ? undefined : this.entries?.get(id)?.recovery;
    if (recovery?.attachment === this.attachments.find(key)?.attachment)
      recovery?.read.unsubscribe();
    // Its run in flight must not bring it back, nor a re-run waiting to start — nor an edit of it
    // still on its way ("Update on chart").
    // A grant change can retire the running request before its chip is
    // removed. In that case the pending edit still knows its target.
    const pending = this.pendingScripts();
    const edit =
      this.scriptUpdates().get(key) ??
      (this.readability
        ? [...pending.values()].find((row) => row.update?.replaces === key)?.item.key
        : undefined);
    if (edit && edit !== key) {
      this.abortRun(edit, 'The script it updates was removed from the chart.');
      this.runScheduler.cancel(edit);
      this.dropPending(edit);
    }
    this.abortRun(key, 'The script was removed from the chart.');
    this.runScheduler.cancel(key);
    this.releaseWarm(key);
    this.forgetTruth(key);
    const update = pending.get(key)?.update;
    const original = update?.rejected ? update.replaces : null;
    if (original && original !== key) this.attachments.remove(original);
    this.dropPending(key);
    this.dropFailure(key);
    this.clearWaiting(key);
    // Its Pine Logs close with it (added back later, it does not reopen them).
    if (this.logsKey() === key) this.closeLogs();
    this.attachments.remove(key);
    if (this.readability) this.pruneSavedEntries();
  }

  /**
   * Shown when a strategy the operator added took the place of the one on the chart (one strategy at
   * a time): what happened, and Undo — which puts the previous one back with its own inputs and takes
   * the new one off.
   */
  readonly replacedNotice = signal<{
    message: string;
    previous: Pick<ChartScriptRun, 'item' | 'values' | 'display' | 'reader'> & {
      source?: StrategySource;
    };
    replacementKey: string;
  } | null>(null);

  // An accepted definition owns a layout slot even before its first
  // result. A pending editor proposal does not own that slot yet.
  private restoringDefinition(w: WorkspaceScript): ScriptDefinition | undefined {
    const pending = this.pendingScripts().get(w.key);
    const prior = (!pending?.update && pending) || this.attachments.definition(w);
    if (prior?.reader && prior.item)
      return {
        reader: prior.reader,
        item: prior.item,
        values: pending?.values ?? w.values ?? {},
        display: w.display,
      };
    return undefined;
  }

  private replaceRestoringStrategy(replacement: ChartScriptRun): void {
    const reader = replacement.reader;
    if (!reader || reader !== this.readerIdentity()) return;
    for (const w of this.restoringScripts()) {
      if (w.kind !== 'strategy' || w.key === replacement.item.key) continue;
      const prior = this.restoringDefinition(w);
      if (prior?.reader !== reader) continue;
      this.offerUndoReplace(prior, replacement);
      this.removeScript(w.key);
      return;
    }
  }

  private offerUndoReplace(
    previous: ScriptDefinition & {
      result?: ChartScriptResult;
    },
    replacement: ChartScriptRun,
  ): void {
    const name = (r: { item: ChartScriptItem; result?: ChartScriptResult }) =>
      r.result?.title || r.item.name;
    this.replacedNotice.set({
      message: `Replaced ${name(previous)} with ${name(replacement)}: one strategy at a time on the chart`,
      previous: {
        item: previous.item,
        values: previous.values,
        display: previous.display,
        reader: previous.reader,
        source: this.readability ? this.strategySource(previous) : undefined,
      },
      replacementKey: replacement.item.key,
    });
  }

  // A saved lookup follows only the original attachment and viewer
  // grant through Undo or the move back to the original Focus series.
  private pendingSavedSource(item: ChartScriptItem): Observable<SavedSource> | undefined {
    const id = savedIdOfKey(item.key);
    if (id === null) return;
    const entry = this.entries?.get(id);
    if (entry?.notification) return entry.source;
    return;
  }

  /** The notice's Undo: the strategy that was replaced comes back, the one that replaced it goes. */
  undoReplace(): void {
    const notice = this.replacedNotice();
    if (!notice) return;
    const { reader, item, values, display, source } = notice.previous;
    if (this.readability && reader && reader !== this.readerIdentity()) {
      this.replacedNotice.set(null);
      return;
    }
    // Undo owns the previous revision through removal of the replacement.
    this.removeScript(notice.replacementKey);
    this.replacedNotice.set(null);
    if (this.readability && reader) {
      const id = savedIdOfKey(item.key);
      const entry = id === null ? undefined : this.entries?.get(id);
      const verified =
        source && source.grant === this.scriptAccess() && entry?.version === source.version;
      const detail = verified ? entry?.latest : undefined;
      const latest = detail
        ? { name: detail.name, pineSource: detail.source, kind: detail.kind }
        : source && (source.grant !== this.scriptAccess() || source.version !== undefined)
          ? null
          : undefined;
      const next = latest ? (refreshedItem(item, latest) ?? item) : item;
      const w = workspaceScriptOf({ item: next, values, display });
      this.attachments.stage(w, reader, next, true);
      if (latest === null) {
        this.attachments.updateDefinition(w, { refresh: true });
        this.restorePineScript(w, undefined, this.pendingSavedSource(item));
      } else this.runScript(next, values, true);
      return;
    }
    // A run like a layout's restore: it lands in the tester already open, with no notice of its own.
    this.runScript(notice.previous.item, notice.previous.values, true);
  }

  /**
   * The chip's Remove: the operator takes the script off the chart. When the Pine Editor shows it
   * — in front, behind the tester or closed — the editor goes with it: closed and unlinked, its
   * draft and any text the assistant wrote into it dropped (unsaved edits too: the script was
   * removed), so the next open starts from the starter template. Removing any other script leaves
   * the editor exactly as it is. Its Settings close too.
   *
   * <p>Not part of {@link removeScript}: "Update on chart" and the assistant's run replace the
   * script the editor shows through it, and the editor follows them to the edited copy.</p>
   */
  removeScriptFromChart(key: string): void {
    if (this.settings.run()?.item.key === key) this.settings.close();
    this.removeScript(key);
    if (this.editorKey() !== key) return;
    this.editorOpen.set(false);
    this.editorKey.set(null);
    this.editorDraft.set(null);
    this.assistSource.set(null);
    this.editorCleared.set(true);
  }

  private pausedDefinition(key: string | null | undefined): WorkspaceScript | null {
    if (!this.readability || !key) return null;
    const w = this.restoringScripts().find((w) => w.key === key);
    if (!w) return null;
    // The editor can submit between Return and the series watcher's
    // first run. Its target and inputs already belong to this layout.
    const owner = this.attachments.definition(w)?.reader ?? this.attachments.waitingReader;
    return owner && owner === this.readerIdentity() ? w : null;
  }

  /** A script's input overrides on the chart, or on its way there (none when it is neither). */
  private scriptValues(key: string | null | undefined): ScriptInputValues {
    return (
      this.scriptRuns().find((r) => r.item.key === key)?.values ??
      (key ? this.pendingScripts().get(key)?.values : undefined) ??
      this.pausedDefinition(key)?.values ??
      {}
    );
  }

  /**
   * The editor's "Add to chart" / "Update on chart". An edit of a script on the chart runs FIRST
   * and takes the edited script's place only once it lands (PC-06): when it does not compile or
   * fails at run time, the script on the chart stays as it was and the editor marks why — it used
   * to be removed first and lost. Its inputs carry over; those the edit removed or retyped are
   * dropped by the run. The run's key is the edit's own (PC-07: every editor script used to share
   * `editor:current`, so adding a second replaced the first), or the saved script's when the text is
   * exactly what is saved.
   */
  onEditorAdd(submit: ScriptEditorSubmit): void {
    const target = this.editorTarget() ?? this.pausedDefinition(this.editorKey());
    const values = this.scriptValues(target?.key);
    const key = editorRunKey(target, submit.source, this.chartScripts.savedScripts());
    const item = this.chartScripts.itemForSource(submit.source, submit.kind, submit.name, key);
    if (this.readability && key.startsWith('editor:') && submit.editorSavedId) {
      item.editorSavedId = submit.editorSavedId;
      if (submit.editorSavedRevision) item.editorSavedRevision = submit.editorSavedRevision;
    }
    if (this.readability) this.scriptEditor?.()?.trackChartKey?.(key);
    this.editorCleared.set(false); // it shows a chart script again
    this.runScript(item, values, false, undefined, undefined, { replaces: target?.key ?? null });
  }

  /**
   * The assistant's `pine.run`, as "Update on chart": the edited copy replaces the script the
   * editor shows once it lands, keeps its inputs, and the editor follows it.
   */
  private runDraftOnChart(source: string, done: (r: RunOutcome) => void): void {
    const target = this.editorTarget() ?? this.pausedDefinition(this.editorKey());
    const values = this.scriptValues(target?.key);
    const key = editorRunKey(target, source, this.chartScripts.savedScripts());
    const item = this.chartScripts.itemForSource(
      source,
      detectScriptKind(source),
      target?.name ?? 'Untitled script',
      key,
    );
    if (this.readability && key.startsWith('editor:')) {
      const editor = this.scriptEditor?.();
      const binding = editor?.chartBinding?.();
      const id =
        binding?.editorSavedId ??
        target?.editorSavedId ??
        target?.key.match(/^mine:([1-9]\d*)$/)?.[1];
      if (id) {
        item.editorSavedId = id;
        const revision = binding ? binding.editorSavedRevision : target?.editorSavedRevision;
        if (revision) item.editorSavedRevision = revision;
      }
      editor?.trackChartKey?.(key);
    }
    this.editorCleared.set(false);
    this.editorDraft.set({ key: this.editorKey(), text: source });
    this.runScript(item, values, false, done, undefined, { replaces: target?.key ?? null });
  }

  /** The open Settings dialog's display settings (its Style and Visibility tabs). */
  readonly settingsDisplay = computed(
    () => {
      const run = this.settings.run();
      return run ? resolveDisplay(run.display) : null;
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  /** The outputs its Style tab lists, as the run draws them before any style (their own colours). */
  readonly settingsOutputs = computed(
    () => {
      const run = this.settings.run();
      const model = run ? scriptRenderModel(run.result, this.precision()) : null;
      return model ? styleOutputsOf(model) : [];
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  readonly settingsHasTables = computed(() => {
    const model = this.settings.run()?.result.run?.outputs;
    return (model?.tables.length ?? 0) > 0;
  });

  /** A Pine script's Settings dialog (TradingView's study Settings): its inputs, applied live. */
  readonly settings = new ScriptSettings(this.attachments, {
    propertiesChanged: this.readability
      ? (previous, next) => this.savedPropertiesChanged(previous, next)
      : undefined,
    reader: this.readability ? () => this.readerIdentity() || null : undefined,
    canRead: this.readability ? () => !!this.scriptAccess()?.allowed : undefined,
    canReadStrategy: this.readability ? () => this.chartScripts.strategyReadAllowed() : undefined,
    canWrite: this.readability ? () => this.chartScripts.savedWriteAllowed() : undefined,
    run: (item, values) => this.runScript(item, values, true),
    storedInputs: (id) =>
      this.strategies.getById(id).pipe(
        map((res) => parseSavedInputs(res?.data?.scriptInputs)),
        takeUntilDestroyed(this.destroyRef),
      ),
    saveDefault: (id, values) =>
      this.chartScripts.saveDefaultInputs(id, values).pipe(takeUntilDestroyed(this.destroyRef)),
    notify: (kind, message) =>
      kind === 'success' ? this.notify.success(message) : this.notify.error(message),
    // Named input templates live with the chart preferences the engine syncs (PC-I12).
    prefs: this.prefs.storage,
  });
  /** The open Settings dialog (a picked time or price goes back to it). */
  private readonly settingsDialog = viewChild(ScriptSettingsDialogComponent);
  /** A time or price input can be picked on the chart: there is one. */
  readonly canPickOnChart = computed(() => !!this.host());
  /** The symbols a script's `input.symbol` suggests: the console's currency pairs (PC-11). */
  readonly scriptSymbols = computed(() =>
    this.symbols()
      .map((p) => p.symbol)
      .filter((s): s is string => !!s),
  );

  /**
   * A time or price input picked on the chart (PC-I12, PC-11): the dialog has stepped aside; the
   * chart takes the next click (Esc cancels) and the dialog the value — the bar's open for a time,
   * the price for a price.
   */
  async onScriptPick(
    req: InputPick,
    dialog: ScriptSettingsDialogComponent,
    opening: number,
  ): Promise<void> {
    const host = this.host();
    if (!this.readability) {
      const point = host ? await host.pickPoint(req.kind) : null;
      this.settingsDialog()?.finishPick(
        point === null ? null : req.kind === 'price' ? point.price : point.time,
      );
      return;
    }
    const item = this.settings.run()?.item;
    const ownsPick = () =>
      opening === this.settings.dialogId() &&
      item === this.settings.run()?.item &&
      !dialog.pickLifetime.aborted &&
      dialog.picking() === req;
    if (!item || !ownsPick()) return;
    const access = this.scriptAccess();
    const chart = this.dataKey();
    // During a switch the selection, loaded bars and rendered host can
    // each refer to a different series. Never apply a point from that gap.
    const current = () =>
      host === this.host() &&
      chart === host?.dataKey() &&
      chart === this.dataKey() &&
      chart === this.symbol() + '|' + this.resolution() &&
      access === this.scriptAccess();
    const point = host && current() ? await host.pickPoint(req.kind, dialog.pickLifetime) : null;
    if (!ownsPick() || dialog !== this.settingsDialog()) return;
    dialog.finishPick(
      current() && point ? (req.kind === 'price' ? point.price : point.time) : null,
    );
  }

  readonly bindSavedCopy = (key: string, s: SavedChartScript) => this.saveChartCopy(key, s);
  private saveChartCopy(
    key: string,
    s: Pick<SavedChartScript, 'id'> & Partial<Pick<SavedChartScript, 'source' | 'revision'>>,
  ): void {
    // Saving a chart copy updates its editing target only. The chart
    // keeps the source the operator last submitted with Update on chart.
    const access = this.scriptAccess?.();
    if (
      this.readability &&
      access?.allowed &&
      key.startsWith('editor:') &&
      !this.destroyRef.destroyed
    ) {
      const bind = (item: ChartScriptItem): ChartScriptItem => ({
        ...item,
        editorSavedId: s.id,
        editorSavedRevision:
          s.source !== undefined && item.pineSource === s.source
            ? (s.revision ?? undefined)
            : item.editorSavedId === s.id
              ? item.editorSavedRevision
              : undefined,
      });
      this.attachments.updateRuns((rows) =>
        rows.map((row) =>
          row.item.key === key && (!row.reader || row.reader === access.reader)
            ? { ...row, item: bind(row.item) }
            : row,
        ),
      );
      const pending = this.pendingScripts().get(key);
      if (pending && (!pending.reader || pending.reader === access.reader))
        this.attachments.request(
          { ...pending, item: bind(pending.item) },
          pending.update?.replaces,
        );
    }
  }
  onEditorSaved(id?: string): void {
    const key = this.readability && id ? this.editorTarget()?.key : undefined;
    if (key && id)
      this.saveChartCopy(key, this.chartScripts.savedScripts().find((s) => s.id === id) ?? { id });
    // A completed Save or Restore has already updated the local library.
    // Report it without another request if operator access was lost.
    if (id && this.readability && !this.chartScripts.savedWriteAllowed()) return;
    // Refresh "My scripts" in the dialog.
    const access = this.readability ? this.scriptAccess() : undefined;
    this.chartScripts
      .listItems()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((cat) => {
        if (!this.readability || access === this.scriptAccess()) this.scriptCatalog.set(cat);
      });
  }

  /** Add a study; `params` override its defaults. The same study with the same inputs is not added twice. */
  addIndicator(defId: string, params?: Record<string, number | string>): void {
    if (!studyMeta(defId)) return;
    const merged = { ...studyDefaults(defId), ...params };
    const same = (a: Record<string, number | string>) =>
      Object.keys(merged).every((k) => a[k] === merged[k]);
    if (params && this.active().some((i) => i.defId === defId && same(i.params))) {
      this.indicatorMenuOpen.set(false);
      return;
    }
    this.active.update((list) => [
      ...list,
      {
        uid: `${defId}-${Date.now().toString(36)}-${list.length}`,
        defId,
        params: merged,
        visible: true,
      },
    ]);
    this.indicatorMenuOpen.set(false);
  }

  removeIndicator(uid: string): void {
    // Studies read from its plots go back to the close (DR-I5), rather than keeping a reference to nothing.
    this.active.update((list) =>
      list
        .filter((i) => i.uid !== uid)
        .map((i) =>
          parseStudySource(i.params['source'])?.uid === uid
            ? { ...i, params: { ...i.params, source: 'close' } }
            : i,
        ),
    );
    if (this.studySettingsFor() === uid) this.studySettingsFor.set(null);
  }

  /** A study as its Settings dialog left it (live preview; Cancel sends back the one it opened with). */
  replaceStudy(next: ActiveIndicator): void {
    this.active.update((list) => list.map((i) => (i.uid === next.uid ? next : i)));
  }

  /** The Settings dialog asks for a time on the chart (DR-22): the next click's bar. */
  async onStudyPick(req: StudyPick): Promise<void> {
    const host = this.host();
    const point = host ? await host.pickPoint(req.kind) : null;
    this.studyDialog()?.finishPick(point === null ? null : point.time);
  }

  /** A time input picked straight from the studies bar (DR-22: it was typed as UTC milliseconds). */
  async pickStudyTime(uid: string, key: string): Promise<void> {
    const host = this.host();
    const point = host ? await host.pickPoint('time') : null;
    if (point !== null) this.setParam(uid, key, String(point.time));
  }

  toggleIndicator(uid: string): void {
    this.active.update((list) =>
      list.map((i) => (i.uid === uid ? { ...i, visible: !i.visible } : i)),
    );
  }

  setParam(uid: string, key: string, raw: string): void {
    const item = this.active().find((i) => i.uid === uid);
    const input = item ? studyMeta(item.defId)?.inputs.find((i) => i.key === key) : undefined;
    // By the input's type (DR-16: a Source went through Number and became NaN, so 38 built-ins were stuck on close);
    // a value the input does not take is ignored.
    const value = parseStudyInput(input, raw);
    if (value === null) return;
    this.active.update((list) =>
      list.map((i) => {
        if (i.uid !== uid) return i;
        const next: ActiveIndicator = { ...i, params: { ...i.params, [key]: value } };
        // On another study's plot it is on that one's bars: no timeframe of its own.
        if (key === 'source' && parseStudySource(value)) delete next.timeframe;
        return next;
      }),
    );
  }

  labelFor(item: ActiveIndicator): string {
    return studyLabel(item.defId, item.params);
  }

  onLegend(snapshot: LegendSnapshot): void {
    this.legend.set(snapshot);
  }

  /** The legend's change from the previous close: "−0.00002 / −0.2 pip (−0.00%)" (CC-18). */
  readonly legendChange = computed(() => {
    const l = this.legend();
    return l
      ? changeText(l.change ?? null, l.changePct, this.pipSize(), this.precision(), this.facts())
      : null;
  });
  /** The legend's bar time: its date label, else its open on the chart's display clock ({@link formatTime}). */
  readonly legendTime = computed(() => {
    const l = this.legend();
    return l ? (l.dateLabel ?? this.formatTime(l.time)) : '';
  });
  readonly legendVolume = computed(() => {
    const v = this.legend()?.volume;
    return v === null || v === undefined ? null : formatVolume(v);
  });
  /**
   * UD06: what the volume counts (C1 `volumeKind`): MT5 tick volume, the coin, contracts, shares. Studies read it
   * from here (ui-analysis labels them); null before a chart-bars answer / from an engine before C1.
   */
  readonly volumeKind = computed(() => this.feed.factsOf(this.symbol())?.volumeKind ?? null);
  /** The legend's tag after "Vol": `ticks`, `BTC`, `contracts`, `shares`; "unit?" when the engine said it is unknown. */
  readonly legendVolumeUnit = computed(() => {
    const facts = this.feed.factsOf(this.symbol());
    if (!facts) return null;
    return volumeUnitTag(facts.volumeKind, this.facts().instrument.baseCurrency) ?? 'unit?';
  });

  /** The data window's sections at the crosshair (CC-I6), from the chart's value providers. */
  readonly dataWindowSections = computed(() => this.host()?.dataWindow() ?? []);

  // ── Split view ───────────────────────────────────────────────────────────

  setSplitLayout(id: SplitLayoutId): void {
    this.split.setLayout(id);
  }

  private loadPanel(id: string): Promise<void> {
    return this.split.load(id);
  }

  /** US03: ask again for a panel that failed or had nothing. */
  retryPanel(id: string): void {
    void this.split.load(id);
  }

  /** US03: the symbols a panel's select offers — the broker's, then the catalogue's chartable instruments. */
  readonly panelSymbolChoices = computed(() =>
    panelSymbolGroups(this.symbols(), this.instruments.all()),
  );
  readonly panelSymbolKnown = computed(
    () => new Set(this.panelSymbolChoices().flatMap((g) => g.options.map((o) => o.symbol))),
  );

  readonly panelScales = PANEL_SCALES;

  /** US03: what a panel draws — its own style / scale / volume over the main chart's. */
  panelLook(panel: ComparePanel) {
    return panelLook(panel.view, { style: this.style(), scaleMode: this.scaleMode() });
  }

  setPanelView<K extends keyof PanelView>(
    id: string,
    key: K,
    value: PanelView[K] | '' | undefined,
  ): void {
    this.split.setView(id, key, value);
  }

  /** US03: a panel symbol's trading session (the day-based studies, the time axis), as the main chart has its own. */
  panelSession(symbol: string): SessionSpec | null {
    return this.feed.sessionOf(symbol);
  }

  /** US03 (UA02/UA07 on panels): what a panel's volume counts, for its studies. */
  panelVolumeKind(symbol: string): VolumeKind | null {
    return this.feed.factsOf(symbol)?.volumeKind ?? null;
  }

  panelExchangeSessions(symbol: string): ExchangeSessions | null {
    return this.split.exchangeSessionsOf(symbol);
  }
  private readonly panelCalendarsLoad = effect(() => this.split.loadCalendars());

  /** The split panels' chart hosts, in panel order. */
  private readonly panelHosts = viewChildren<ChartHostComponent>('panelHost');

  loadPanelOlder(id: string): Promise<void> {
    return this.split.loadOlder(id);
  }

  readonly panelLegends = this.split.legends;
  onPanelLegend(id: string, snapshot: LegendSnapshot): void {
    this.split.onLegend(id, snapshot);
  }

  setPanelSymbol(id: string, symbol: string, propagate = true): void {
    this.split.setSymbol(id, symbol, propagate);
  }

  setPanelResolution(id: string, resolution: string, propagate = true): void {
    this.split.setResolution(id, resolution, propagate);
  }

  /** Promote a comparison panel to the primary chart. */
  focusPanel(id: string): void {
    const panel = this.comparePanels().find((p) => p.id === id);
    if (!panel) return;
    const previous = { symbol: this.symbol(), resolution: this.resolution() };
    this.comparePanels.update((list) =>
      list.map((p) =>
        p.id === id ? { ...p, ...previous, bars: [], scripts: freshRuns(p.scripts) } : p,
      ),
    );
    this.symbol.set(panel.symbol);
    this.resolution.set(panel.resolution);
    void this.reload();
    void this.loadPanel(id);
  }

  panelPrecision(symbol: string): number {
    return this.panelFacts(symbol).precision;
  }

  private readonly panelFactsMemo = new Map<string, InstrumentFacts>();
  /** A split panel's instrument facts (UI01), the same object while nothing in them changed. */
  panelFacts(symbol: string): InstrumentFacts {
    const key = symbol.toUpperCase();
    const next = instrumentFacts(key, {
      pair: this.symbols().find((p) => (p.symbol ?? '').toUpperCase() === key) ?? null,
      lookup: this.instruments.lookupState(key),
    });
    const prev = this.panelFactsMemo.get(key);
    if (prev && sameFacts(prev, next)) return prev;
    this.panelFactsMemo.set(key, next);
    return next;
  }

  // ── Workspace actions ────────────────────────────────────────────────────

  /**
   * The split layout as a layout saves it (CC-12: it was not saved): the arrangement and each
   * panel's symbol and timeframe — not their bars, which move with every tick.
   */
  private readonly splitState = computed(() => ({ layout: this.splitLayout() }), {
    equal: (a, b) => a.layout === b.layout,
  });

  /** The other charts as the layout saves them (v2 `charts`): series, studies, link — not their bars. */
  private readonly panelStates = computed(() => panelStates(this.comparePanels()), {
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });

  /** The main chart's link group (CC-I5): 1 … 3, 0 not linked. */
  readonly mainLink = signal(0);
  /** What linked charts follow of each other (CC-I5). */
  readonly chartSync = signal<ResolvedChartSync>(restoredSync(undefined, this.readability));

  // ── Linked charts and the other charts' studies / scripts (CC-I5) ──────────
  /** b10-ui: link groups + sync, and each other chart's studies / scripts ({@link ChartLinkedCharts}); the template reads `linked`. */
  readonly linked = new ChartLinkedCharts({
    attachments: this.attachments,
    scriptRemoved: this.readability ? () => this.pruneSavedEntries() : undefined,
    savedVersion: this.readability ? (item) => this.savedVersion(item) : undefined,
    returningSource: this.readability ? (script) => this.returningPaneSource(script) : undefined,
    scriptDenial: this.readability ? (item) => this.scriptDenial(item) : undefined,
    readScope: this.readability ? () => this.split.currentReader() : undefined,
    readerIdentity: this.readability ? this.readerIdentity : undefined,
    replayActive: this.readability ? this.replayActive : undefined,
    // P1-LINK (C14): gap words need the main bars; only behind chart-readability.
    mainBars: this.readability ? this.observedBars : undefined,
    visiblePanels: this.readability ? this.visiblePanels : undefined,
    formatTime: this.readability ? (ms) => this.replayFormatTime(ms, false) : undefined,
    drawingSync: this.readability ? () => this.chartSync().drawings === true : undefined,
    drawingStore: this.readability ? this.drawings : undefined,
    comparePanels: this.comparePanels,
    mainLink: this.mainLink,
    chartSync: this.chartSync,
    symbol: () => this.symbol(),
    resolution: () => this.resolution(),
    host: () => this.host(),
    panelHosts: () => this.panelHosts(),
    selectSymbol: (symbol, propagate) => this.selectSymbol(symbol, propagate),
    selectResolution: (r, propagate) => this.selectResolution(r, propagate),
    setPanelSymbol: (id, symbol, propagate) => this.setPanelSymbol(id, symbol, propagate),
    setPanelResolution: (id, r, propagate) => this.setPanelResolution(id, r, propagate),
    scriptCatalog: () => this.scriptCatalog(),
    warning: (message) => this.notify.warning(message),
    scriptRuns: () => this.scriptRuns(),
    chartScripts: this.chartScripts,
    destroyRef: this.destroyRef,
  });

  /** A change of series invalidates both the source time and any coverage text. */
  private readonly linkContext = computed(() => {
    if (!this.readability || this.linked.panes().length < 2) return null;
    return JSON.stringify([this.linked.panes(), this.timezone(), this.informationCut().until]);
  });
  private readonly resetLinkFeedback = effect(() => {
    if (!this.readability) return;
    this.linkContext();
    untracked(() => this.linked.resetFeedback());
  });

  private readonly followDrawingPane = effect(() => {
    if (!this.readability) return;
    // A symbol, interval, sync or layout change can retire the active pane
    // without a focus event. Ordinary drawing edits do not drive this effect.
    this.linked.panes();
    this.linked.showsCopies(this.linked.activePane());
    untracked(() => this.linked.retainActiveSelection());
  });

  /** Project from the main instrument without creating, selecting or saving a copy. */
  protected readonly panelDrawings = computed(() => {
    const projections = new Map<string, LinkedDrawings>();
    if (!this.readability || this.linked.panes().length < 2) return projections;
    const cut = this.informationCut();
    const source =
      this.chartSync().drawings && !this.drawings.hidden()
        ? this.drawings
            .symbolDrawings()
            .filter((d) => !d.hidden && d.points.every((p) => admits(cut, p.time)))
        : [];
    for (const pane of this.linked.panes().slice(1)) {
      projections.set(pane.id, this.linked.linkedDrawingsFor(pane.id, source));
    }
    return projections;
  });

  /** Null: the pane shows its symbol's own drawings, editable. */
  protected linkedCopies(id: string): readonly Drawing[] | null {
    if (!this.linked.showsCopies(id)) return null;
    return this.panelDrawings().get(id)?.shown ?? [];
  }

  private stepChart(dir: 1 | -1, target: HTMLElement | null): boolean {
    if (
      !this.comparePanels().length ||
      !target?.closest('.chart-grid') ||
      target.closest('[role="dialog"],[role="menu"]')
    )
      return false;
    this.linked.stepActive(dir);
    const id = this.linked.activePane();
    const index = this.comparePanels().findIndex((p) => p.id === id);
    (id === 'main' ? this.host() : this.panelHosts()[index])?.focusChart();
    return true;
  }

  /** A layout's split view, restored: the arrangement, then each other chart's series and studies, loaded. */
  private restoreSplit(
    split: ChartWorkspaceState['split'],
    charts: ChartPanelState[] | undefined,
  ): void {
    const layout = this.splitLayouts.find((l) => l.id === split?.layout)?.id ?? '1';
    const wanted = this.splitLayouts.find((l) => l.id === layout)?.panels ?? 0;
    const saved: ComparePanel[] = (charts ?? []).slice(0, wanted).map((p, i) => ({
      id: `p${Date.now().toString(36)}${i}`,
      symbol: p.symbol.toUpperCase(),
      resolution: isSupportedResolution(p.resolution)
        ? (p.resolution as TvResolution)
        : this.resolution(),
      bars: [],
      indicators: (p.indicators ?? []).map((ind) => ({ ...ind, params: { ...ind.params } })),
      link: linkGroupOf(p.link),
      ...(p.view ? { view: restoredPanelView(p.view) } : {}),
      scripts: (p.scripts ?? []).map((w) => ({
        ...(this.readability
          ? { reader: this.readerIdentity(), attachment: nextScriptAttachment() }
          : {}),
        item: restoredScriptItem(w, this.chartScripts.savedScripts()),
        values: { ...w.values },
        result: null,
        error: null,
        ranTo: null,
      })),
    }));
    if (this.readability) this.split.cancelReads();
    this.comparePanels.set(saved);
    // The arrangement; a layout saved with fewer panels than it shows gets the rest as new ones.
    this.setSplitLayout(layout);
    for (const panel of saved) void this.loadPanel(panel.id);
  }

  /** The whole chart set-up, as the engine saves it (`ChartLayout.state`). */
  captureState(): ChartWorkspaceState {
    const priorShell = this.readability ? this.shell.state().before : null;
    return {
      v: this.readability ? DISPLAY_WORKSPACE_VERSION : WORKSPACE_VERSION,
      ...(this.readability ? { display: this.overlaySettings.display() } : {}),
      symbol: this.symbol(),
      resolution: this.resolution(),
      style: this.style(),
      showVolume: this.showVolume(),
      scaleMode: this.scaleMode(),
      invertScale: this.invertScale(),
      scaleSide: this.scaleSide(),
      sessionBreaks: this.sessionBreaks(),
      countdown: this.showCountdown(),
      ...(this.appearance() ? { appearance: { ...this.appearance()! } } : {}),
      ...(this.compareSeries().length
        ? { compare: this.compareSeries().map((c) => ({ ...c })) }
        : {}),
      ...(this.rememberPerSymbol() || Object.keys(this.symbolMemory()).length
        ? { symbolMemory: { on: this.rememberPerSymbol(), symbols: this.symbolMemory() } }
        : {}),
      timezone: this.timezone(),
      priceBased: {
        boxMethod: this.boxMethod(),
        boxSizeAtr: this.boxSizeAtr(),
        boxPips: this.boxPips(),
        renkoWicks: this.renkoWicks(),
        lineBreakLines: this.lineBreakLines(),
        pnfReversal: this.pnfReversal(),
      },
      indicators: this.active().map((i) => ({ ...i, params: { ...i.params } })),
      scripts: this.savedScriptsState(),
      view: this.viewSnapshot() ?? this.pendingView ?? null,
      overlays: this.overlaySettings.snapshot(),
      layerGroups: this.overlaySettings.persistedLayerGroups(),
      split: this.splitState(),
      ...(this.panelStates().length ? { charts: this.panelStates() } : {}),
      ...(this.mainLink() ? { link: this.mainLink() } : {}),
      sync: this.chartSync(),
      panel: {
        watchlistOpen: priorShell?.watchlistOpen ?? this.watchlistOpen(),
        width: this.dockWidth(),
        sidePane: priorShell?.sidePane ?? this.sidePane(),
        calendarAll: this.calendarAll(),
        calendarMinImpact: this.calendarMinImpact(),
      },
      dock: dockStateOf(this.dockView()),
    };
  }

  /** The Pine Editor and Strategy Tester dock as it stands, for the layout. */
  private dockView(): DockView {
    return {
      editorOpen: this.editorOpen(),
      testerOpen: this.testerOpen(),
      preference: this.dockPreference(),
      editorKey: this.editorKey(),
      editorText: this.editorDraft()?.text ?? null,
      editorCleared: this.editorCleared(),
    };
  }

  /** A layout's dock, after its scripts were started again ({@link applyState}). */
  private applyDock(d: DockView): void {
    this.testerOpen.set(d.testerOpen);
    this.testerPrompt.set(false);
    this.frontDock(d.preference);
    this.editorOpen.set(false);
    // Removed with its script before the layout was saved: unlinked, the editor still opens blank.
    this.editorCleared.set(d.editorCleared);
    if (d.editorCleared) this.editorKey.set(null);
    if (d.editorOpen) {
      this.editorKey.set(d.editorKey);
      this.editorOpen.set(true);
      if (d.editorText) {
        this.editorDraft.set({ key: d.editorKey, text: d.editorText });
        this.editor.pushAssist(d.editorText);
      }
    }
  }

  // The serialized layout sorts by key. Preserve the actual order on
  // the chart while waiting for this reader's next accepted candle page.
  private acceptedScripts(reader?: string): WorkspaceScript[] {
    return this.attachments.rows().flatMap(({ run, definition }) => {
      if (reader !== undefined && (run ?? definition)?.reader !== reader) return [];
      return run ? [workspaceScriptOf(run)] : definition ? [definition.workspace] : [];
    });
  }

  /** Scripts on the chart plus restored ones still running, in a stable order. */
  private workspaceScripts(): WorkspaceScript[] {
    return this.acceptedScripts().sort((a, b) => a.key.localeCompare(b.key));
  }

  // ── Chart settings dialog (CC-I11) ───────────────────────────────────────

  /** Candle colours, grid lines and background over the theme's; null: the theme's look. */
  readonly appearance = signal<ChartAppearance | null>(null);
  /** How far down the floating legend reaches (px in the chart area): the chart keeps its top-left tables below it. */
  readonly legendBottom = signal<number | null>(null);
  /** How far across the floating legend reaches (px in the chart area): top tables that would cover it go below it. */
  readonly legendRight = signal<number | null>(null);
  readonly chartSettingsOpen = signal(false);
  /** Layout memory per symbol (CC-I11): on, and what each symbol was left on. */
  readonly rememberPerSymbol = signal(false);
  readonly symbolMemory = signal<SymbolMemory>({});

  /** The chart's settings as the dialog edits them. */
  chartSettings(): ChartSettings {
    return {
      appearance: this.appearance(),
      rememberPerSymbol: this.rememberPerSymbol(),
      showVolume: this.showVolume(),
      countdown: this.showCountdown(),
      scaleMode: this.scaleMode(),
      invertScale: this.invertScale(),
      scaleSide: this.scaleSide(),
      timezone: this.timezone(),
      sessionBreaks: this.sessionBreaks(),
      showEvents: this.showEvents(),
      minEventImpact: this.minEventImpact(),
      showBlackout: this.showBlackout(),
      showPositions: this.showPositions(),
      showOrders: this.showOrders(),
      showOverlays: this.showOverlays(),
      showClosedTrades: this.showClosedTrades(),
      fitTradeLines: this.fitTradeLines(),
    };
  }

  /** The dialog's edit (or its Cancel putting the opening settings back), applied at once. */
  applySettingsFromDialog(s: ChartSettings): void {
    this.appearance.set(restoredAppearance(s.appearance));
    this.rememberPerSymbol.set(s.rememberPerSymbol);
    this.showVolume.set(s.showVolume);
    this.showCountdown.set(s.countdown);
    this.scaleMode.set(s.scaleMode);
    this.invertScale.set(s.invertScale);
    this.scaleSide.set(s.scaleSide);
    this.timezone.set(s.timezone);
    this.sessionBreaks.set(s.sessionBreaks);
    this.showEvents.set(s.showEvents);
    this.minEventImpact.set(s.minEventImpact);
    this.showBlackout.set(s.showBlackout);
    this.showPositions.set(s.showPositions);
    this.showOrders.set(s.showOrders);
    this.showOverlays.set(s.showOverlays);
    this.showClosedTrades.set(s.showClosedTrades);
    this.fitTradeLines.set(s.fitTradeLines);
  }

  // ── Compare overlays and synthetic series (CC-I12) ───────────────────────

  readonly compareSeries = this.compareState.series;
  readonly compareOpen = signal(false);
  readonly compareTitleOf = compareTitle;
  readonly symbolNames = computed(() =>
    this.symbols()
      .map((p) => p.symbol ?? '')
      .filter((s) => !!s),
  );
  /** The compare lines, from the chart's bars and the other symbols' (live, extended on scroll-back). */
  private readonly comparePaneList = computed(() => {
    const specs = this.compareSeries();
    if (!specs.length) return [];
    const own = this.symbol().toUpperCase();
    const bars = this.observedBars();
    const others = this.observedCompare();
    const digits = new Map(
      this.symbols().map((p) => [p.symbol ?? '', Math.trunc(p.decimalPlaces) || 5]),
    );
    return comparePanes(
      specs,
      (sym) => (sym === own ? bars : others[sym]),
      // A pair's digits as before; any other symbol at its instrument's precision (US04), not 5.
      (sym) => digits.get(sym) ?? this.panelFacts(sym).precision,
      (sym) => this.joinCalendarOf(sym),
    );
  });
  /**
   * US04: the calendar a compare leg trades on, for the join — every FX pair the same (so FX legs join exactly as
   * before), else the instrument's calendar (C1, then the catalogue), else its own (unknown: joined as of).
   */
  private joinCalendarOf(symbol: string): string {
    const facts = this.panelFacts(symbol);
    if (facts.isFx) return 'fx';
    return (
      this.feed.factsOf(symbol)?.calendarCode ??
      facts.instrument.tradingCalendarCode ??
      `own:${symbol}`
    );
  }

  /** What the chart draws in panes of their own or over the price: the fundamentals and the compare series. */
  readonly chartExternalPanes = computed(() => [
    ...this.externalPanes().map((pane) =>
      !this.replayLimited()
        ? pane
        : {
            ...pane,
            lines: pane.lines.map((line) => ({
              ...line,
              points: cutRecords(this.informationCut(), line.points, (point) => point.time),
            })),
          },
    ),
    ...this.comparePaneList(),
  ]);

  /** US04: what the compare dialog offers — the broker's symbols, then the catalogue's chartable instruments. */
  readonly compareSymbolNames = computed(() =>
    this.panelSymbolChoices().flatMap((g) => g.options.map((o) => o.symbol)),
  );

  /** US04: a ratio / spread from the compare dialog, charted as the main symbol. */
  openCompareAsChart(spec: CompareSeriesSpec): void {
    const [a, b] = spec.symbols.map((x) => x.toUpperCase());
    if (!a || !b || (spec.kind !== 'ratio' && spec.kind !== 'spread')) return;
    this.compareOpen.set(false);
    this.openSynthetic({
      kind: spec.kind,
      a,
      b,
      mult: spec.kind === 'spread' ? (spec.mult ?? 1) : 1,
    });
  }

  /** Add a compare series (the scale rule: {@link ChartCompareState.add}). */
  addCompare(spec: CompareSeriesSpec): void {
    this.compareState.add(spec);
  }

  removeCompare(id: string): void {
    this.compareState.remove(id);
  }

  // ── Command palette (CC-I11) ─────────────────────────────────────────────

  /** The chart's commands (the assistant's), which the palette offers too. */
  private chartCommandList: UiCommand[] = [];
  readonly paletteOpen = signal(false);
  /** Palette entries run lately, newest first (this page's session). */
  readonly paletteRecent = signal<string[]>([]);
  readonly paletteActions = computed(() =>
    this.paletteOpen()
      ? buildPaletteActions(this.chartCommandList, {
          strategies: this.pickerData()?.candidates.filter((c) => !c.unavailable),
          symbols: this.symbols()
            .map((p) => p.symbol ?? '')
            .filter((s) => !!s),
          indicators: INDICATORS.map((d) => ({ id: d.id, name: d.name })),
          active: this.active().map((i) => ({ uid: i.uid, label: this.labelFor(i) })),
          tools: TOOLS.map((t) => ({ label: t.label })),
          timezones: this.timezones,
          styleLabel: (id) => CHART_STYLES.find((s) => s.id === id)?.label ?? id,
        })
      : [],
  );

  /** Run a palette entry through its chart command — asking first for one that destroys work — and say what happened. */
  async runPaletteAction(a: PaletteAction): Promise<void> {
    this.paletteOpen.set(false);
    const cmd = this.chartCommandList.find((c) => c.id === a.commandId);
    if (!cmd) return;
    if (
      a.confirm &&
      !(await this.dialogs.confirm({
        title: `${a.title}?`,
        message: cmd.description,
        confirmLabel: 'Go ahead',
        tone: 'danger',
      }))
    )
      return;
    this.paletteRecent.update((l) => [a.id, ...l.filter((id) => id !== a.id)].slice(0, 8));
    try {
      const r = await cmd.run(a.args);
      if (r.ok) this.notify.success(r.message);
      else this.notify.error(r.message);
    } catch (e) {
      this.notify.error(e instanceof Error && e.message ? e.message : `${a.title} failed.`);
    }
  }

  /** Zoom/scroll/pane heights waiting for the chart's first data. */
  private pendingView: ChartWorkspaceState['view'] = null;
  /** The series a pending view is for (a symbol's remembered zoom); null: whatever loads next. */
  private pendingViewFor: SeriesId | null = null;
  /** True while a saved state is being applied, so applying it does not save it back. */
  private applyingState = false;
  /** Set once the saved state (or the defaults) has been applied; nothing saves before. */
  private restored = false;
  /** Restored scripts whose run has not come back yet — still part of the layout. */

  // ── One undo history (CC-I11) ────────────────────────────────────────────

  private restoreUndoScript(w: WorkspaceScript): void {
    // An older first run or quiet refresh can still be in flight.
    // Retire it locally without cancelling a shared detail subscription.
    this.engine.pauseForPermission(w.key, 'The script inputs changed.');
    const run = this.attachments.find(w.key)?.run;
    if (run) {
      const id = savedIdOfKey(w.key);
      if (id !== null && run.reader) this.joinSavedRead(run.item, id, run.reader);
      return;
    }
    this.startDefinitions([w]);
    const pending = this.pendingScripts().get(w.key);
    if (!pending?.reader || !this.recoveryFor(pending.item)) return;
    // Undo can join a notification that started with just a pane.
    // Equivalent panes now follow the restored main calculation. The
    // original notification still serves independent inputs and series.
    const matching = new Set(
      this.comparePanels().flatMap((panel) =>
        panel.scripts.filter((s) => s.item.key === w.key && this.waitsForMainRun(panel, s)),
      ),
    );
    if (matching.size)
      this.linked.deferSavedRefresh(pending.reader, w.key, { attached: (s) => matching.has(s) });
  }

  /** b10-ui: the undo history, undo / redo and their titles ({@link ChartUndoController}); the template reads `chartUndo`. */
  readonly chartUndo = new ChartUndoController({
    readerIdentity: this.readability ? this.readerIdentity : undefined,
    drawingSymbols: this.readability ? this.linked.editableDrawingSymbols : undefined,
    restoreSavedScript: this.readability ? (w) => this.restoreUndoScript(w) : undefined,
    captureState: () => this.captureState(),
    symbol: () => this.symbol(),
    drawings: this.drawings,
    restored: () => this.restored,
    applyingState: () => this.applyingState,
    labelFor: (i) => this.labelFor(i),
    applyChartSettings: (s) => this.applyChartSettings(s),
    active: this.active,
    workspaceScripts: () => this.workspaceScripts(),
    removeScriptFromChart: (key) => this.removeScriptFromChart(key),
    attachments: this.attachments,
    runScript: (item, values, replace) => this.runScript(item, values, replace),
    savedScripts: () => this.chartScripts.savedScripts(),
  });

  /**
   * Apply a saved workspace. Missing fields fall back to the chart's defaults, so a new layout
   * (`{ v: 1 }`) opens a clean chart. `keepSymbol` lets a deep link's symbol/timeframe win.
   */
  applyState(
    st: ChartWorkspaceState | null,
    keepSymbol = false,
    intent: 'load' | 'edit' = 'load',
  ): void {
    // v1 layouts (one chart and split panels) read as v2 (CC-I5): nothing is lost.
    const s = migrateWorkspaceState(st ?? { v: WORKSPACE_VERSION }, this.readability);
    const edited = this.readability && intent === 'edit' ? this.workspace.active() : null;
    let applied = false;
    this.applyingState = true;
    try {
      if (this.readability) {
        this.retireLayoutWork();
        if (intent === 'load' && this.shell.on()) this.toggleImmersive();
      }
      const symbolBefore = this.symbol();
      const resBefore = this.resolution();
      if (!keepSymbol) {
        this.symbol.set(s.symbol ?? 'EURUSD');
        if (s.resolution && isSupportedResolution(s.resolution)) this.resolution.set(s.resolution);
        else this.resolution.set('60');
      }
      this.applyChartSettings(s);
      this.rememberPerSymbol.set(s.symbolMemory?.on === true);
      this.symbolMemory.set(restoredSymbolMemory(s.symbolMemory?.symbols));
      this.active.set((s.indicators ?? []).map((i) => ({ ...i, params: { ...i.params } })));
      const p = s.panel ?? {};
      if (p.watchlistOpen !== undefined) this.watchlistOpen.set(p.watchlistOpen);
      if (p.width && p.width >= 240 && p.width <= 640) this.dockWidth.set(p.width);
      this.sidePane.set(p.sidePane ?? 'none');
      this.calendarAll.set(p.calendarAll ?? false);
      this.calendarMinImpact.set(p.calendarMinImpact ?? 'Low');
      this.pendingView = s.view ?? null;
      this.pendingViewFor = null;
      this.viewSnapshot.set(s.view ? normaliseView(s.view) : null);
      this.mainLink.set(linkGroupOf(s.link));
      this.chartSync.set(restoredSync(s.sync, this.readability));
      this.restoreSplit(s.split, s.charts);

      // Pine scripts: the newest saved version of "My scripts", else the inline copy. Runs of the
      // layout being replaced that are still in flight must not land on this one, nor an Undo for
      // a strategy it replaced.
      this.abortAllRuns('The chart layout was replaced.');
      this.replacedNotice.set(null);
      this.restorePine(s.scripts ?? []);
      this.applyDock(restoredDock(s.dock));
      if (!keepSymbol && (this.symbol() !== symbolBefore || this.resolution() !== resBefore))
        void this.reload();
      else queueMicrotask(() => this.flushPendingView());
      applied = true;
    } finally {
      // Loads and switches never write themselves back. A confirmed reset or
      // restore is an edit of the open layout, subject to the usual display-only rules.
      queueMicrotask(() => {
        if (!edited) this.workspace.rebase(this.captureState());
        else if (applied && this.workspace.active() === edited)
          this.workspace.markDirty(this.captureState());
        this.applyingState = false;
        this.restored = true;
        // Another layout's chart: its steps are not this one's to undo (drawing steps stay, they are per symbol).
        this.chartUndo.rebase();
      });
    }
  }

  /**
   * A layout's chart settings — style, volume, scales, session breaks, countdown, zone, price-based boxes, overlays —
   * with the chart's defaults for whatever it leaves out (a layout, or an undo step: CC-I11).
   */
  private applyChartSettings(s: UndoableChart['settings']): void {
    this.style.set(s.style ?? 'candles');
    this.showVolume.set(s.showVolume ?? true);
    this.scaleMode.set(s.scaleMode ?? 'normal');
    this.invertScale.set(s.invertScale === true);
    this.scaleSide.set(s.scaleSide === 'left' ? 'left' : 'right');
    this.sessionBreaks.set(s.sessionBreaks === true);
    this.showCountdown.set(s.countdown ?? true);
    this.appearance.set(restoredAppearance(s.appearance));
    this.compareSeries.set(restoredCompare(s.compare));
    this.timezone.set(s.timezone ?? 'UTC');
    const pb = restoredPriceBased(s.priceBased);
    this.boxMethod.set(pb.boxMethod);
    this.boxSizeAtr.set(pb.boxSizeAtr);
    this.boxPips.set(pb.boxPips);
    this.renkoWicks.set(pb.renkoWicks);
    this.lineBreakLines.set(pb.lineBreakLines);
    this.pnfReversal.set(pb.pnfReversal);
    this.overlaySettings.restore(s.overlays, s.layerGroups);
    if (this.readability) this.overlaySettings.restoreDisplay(s.display);
  }

  private flushPendingView(): void {
    const v = this.pendingView;
    const host = this.host();
    if (!v || !host || !this.bars().length) return;
    // A remembered zoom waits for its symbol's bars, not the ones still on screen.
    if (this.pendingViewFor && !sameSeries(this.barsFor(), this.pendingViewFor)) return;
    this.pendingView = null;
    this.pendingViewFor = null;
    host.applyViewState(v);
    // The readable host waits for the saved panes through its resize observer.
    if (!this.readability)
      setTimeout(() => host.applyViewState({ ...v, barSpacing: NaN, rightOffset: NaN }), 1_200);
  }

  /** A resize alone must never capture a transient time range or cause a layout write. */
  onPaneSizesChanged(heights: number[]): void {
    if (
      !this.readability ||
      !this.restored ||
      this.applyingState ||
      this.pendingView ||
      this.replayLimited()
    )
      return;
    if (heights.some((h) => !Number.isFinite(h) || h <= 0)) return;
    this.viewSnapshot.update((v) =>
      v ? { ...v, paneHeights: heights.map((h) => Math.round(h)) } : v,
    );
  }

  /** Auto-save trigger for changes no signal sees (zoom, scroll, pane resize). */
  onViewChanged(): void {
    // A linked range can settle on a different pixel spacing as replay clips
    // its bars. That transient viewport must never dirty the live layout.
    if (!this.restored || this.applyingState || this.pendingView || this.replayLimited()) return;
    const v = this.host()?.viewState();
    if (v) this.viewSnapshot.set(normaliseView(v));
  }

  /**
   * The zoom / scroll / pane heights as last set by the operator. A signal updated only by
   * {@link onViewChanged}, so unrelated re-reads of the state (a live script re-run every 2 s)
   * never pick up a drifting value and save again — that kept the header on "Saving…".
   */
  private readonly viewSnapshot = signal<ChartViewState | null>(null, {
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });

  /**
   * The scripts as a layout saves them, changing only when the list or inputs change — not on every
   * live re-run of a script's result.
   */
  private readonly savedScriptsState = computed(() => this.workspaceScripts(), {
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });

  // ── Layout menu (server-backed), templates, exports, fullscreen ─────────────
  /** b9-maint: {@link ChartLayoutActions}; the template and the assistant's commands call it as `layoutActions`. */
  // ── P1-MODES (C09): chart modes, behind chart-readability ──
  readonly modeStore = inject(ModeStore);
  private readonly pageElement = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Each series gets its own fractional zoom and live-edge offset back. A range
   * emitted while the full history reappears would overwrite the main restore. */
  private captureLinkedViews(): (() => void) | null {
    if (!this.comparePanels().length) return null;
    const views = new Map(
      this.comparePanels().map(({ id, symbol, resolution }, i) => [
        id,
        { symbol, resolution, view: this.panelHosts()[i]?.viewState() },
      ]),
    );
    return () => {
      this.holdCurrentRanges();
      afterNextRender(
        () => {
          if (this.replay.active()) return;
          this.holdCurrentRanges();
          this.comparePanels().forEach((panel, i) => {
            const saved = views.get(panel.id);
            if (saved?.view && sameSeries(saved, panel))
              this.panelHosts()[i]?.applyViewState(saved.view);
          });
        },
        { injector: this.pageInjector },
      );
    };
  }

  private holdDisplayRanges(): void {
    // Cancel any queued echo now and guard the actual DOM change. Angular may commit
    // the new dock width after both animation frames of the first hold have elapsed.
    this.holdCurrentRanges();
    afterNextRender(() => this.holdCurrentRanges(), { injector: this.pageInjector });
  }

  private holdCurrentRanges(): void {
    this.host()?.holdDisplayRange();
    for (const host of this.panelHosts()) host.holdDisplayRange();
  }
  readonly shell = new ChartShell(() => this.holdDisplayRanges());
  readonly focusSession = new FocusSession();
  private readonly focusMode = signal<string | null>(null);
  private readonly pageInjector = inject(Injector);
  // Only results travel with the candle snapshot. The split controller
  // owns the current detached panes, including replacements after a refusal.
  private focusResults?: ChartScriptRun[];

  private strategySource(row: ScriptDefinition): StrategySource | undefined {
    const grant = this.scriptAccess?.();
    const id = savedIdOfKey(row.item.key);
    if (id === null || !grant?.reader || grant.reader !== row.reader) return;
    const entry = this.entries?.get(id);
    const live = this.attachments.find(row.item.key);
    const unchecked =
      !grant.allowed ||
      live?.requestedVersion !== undefined ||
      live?.retry?.kind === 'read' ||
      live?.definition?.refresh ||
      (entry?.failed && entry.notifiedMain === live?.attachment);
    return {
      grant,
      version: unchecked ? null : live?.retry ? (entry?.version ?? null) : undefined,
    };
  }

  private announceSave(key?: string): void {
    if (!this.readability) return;
    if (this.attachments.waitingReader || this.returningFocus)
      this.markSavedRefresh(this.restoringScripts(), key ?? 'all');
    const access = this.scriptAccess?.();
    if (!access?.reader) return;
    const previous = this.replacedNotice?.()?.previous;
    if (
      previous?.reader === access.reader &&
      previous.source &&
      (!key || previous.item.key === key)
    )
      previous.source.version = null;
    for (const panel of this.split?.focusPanels?.() ?? []) {
      for (const script of panel.scripts) {
        if (
          script.reader !== access.reader ||
          (key && script.item.key !== key) ||
          savedIdOfKey(script.item.key) === null
        )
          continue;
        script.attachment ??= nextScriptAttachment();
        script.execution = { attachment: script.attachment, source: 'refresh', state: 'reading' };
        script.confirmation = undefined;
      }
    }
  }

  private verifyStrategySource(key: string, version: number): void {
    const previous = this.replacedNotice?.()?.previous;
    if (previous?.source && previous.item.key === key && previous.reader === this.readerIdentity())
      previous.source.version = version;
  }

  private sameRunSettings(prior: ChartScriptRun, run: ChartScriptRun): boolean {
    const properties =
      prior.landedProperties === undefined ? prior.item.strategyProperties : prior.landedProperties;
    return (
      sameInputValues(prior.landedInputs ?? prior.values, run.values) &&
      sameInputValues({ ...properties }, { ...run.item.strategyProperties })
    );
  }

  // Compare the actual inputs of the result. Settings may already have
  // changed on the active definition while its new run is in flight.
  private focusResult(
    run: ChartScriptRun,
    prior: ChartScriptRun | undefined,
    head: number | null | undefined,
    grant: unknown,
    failed: boolean,
  ): ChartScriptRun | undefined {
    if (!prior || failed || prior.reader !== run.reader || grant !== this.scriptAccess?.()) return;
    if (
      prior.symbol !== this.symbol() ||
      prior.resolution !== this.resolution() ||
      (prior.until ?? null) !== head ||
      (prior.chartType ?? 'standard') !== (this.chartBasis?.() ?? 'standard')
    )
      return;
    if (
      (prior.savedVersion !== undefined &&
        run.savedVersion !== undefined &&
        prior.savedVersion !== run.savedVersion) ||
      prior.item.pineSource !== run.item.pineSource ||
      prior.item.kind !== run.item.kind ||
      prior.item.source !== run.item.source ||
      prior.item.strategyId !== run.item.strategyId ||
      prior.item.editorSavedId !== run.item.editorSavedId ||
      prior.item.editorSavedRevision !== run.item.editorSavedRevision ||
      !this.sameRunSettings(prior, run)
    )
      return;
    if (
      prior.display === run.display &&
      JSON.stringify(prior.item) === JSON.stringify(run.item) &&
      JSON.stringify(prior.values) === JSON.stringify(run.values)
    )
      return prior;
    return { ...prior, item: run.item, values: run.values, display: run.display };
  }

  /** A newer verification can keep the original plots in place while
   * the answer is pending. They are never shared or silently adopted as
   * the new result. An interrupted grant forbids even the local preview. */
  private returnedResult(
    row: MainScript,
    held: ChartScriptRun | undefined,
    head: number | null | undefined,
    grant: object | undefined,
  ): ChartScriptRun | undefined {
    const { run, key, retry, failure } = row;
    if (!run || (run.reader && run.reader !== this.readerIdentity())) return;
    const id = savedIdOfKey(key);
    if (id !== null && run.reader) {
      const sameGrant = grant === this.scriptAccess?.();
      const saved = this.entries?.get(id);
      const changed =
        saved?.notifiedMain === row.attachment &&
        saved.latest &&
        (saved.latest.source !== held?.item.pineSource || saved.revision !== held.savedVersion);
      if (!sameGrant || changed || retry || this.unconfirmedSave(key)) {
        if (!sameGrant && saved?.latest) this.entries?.discard(id);
        if (
          !held ||
          held.reader !== run.reader ||
          (held.until ?? null) !== head ||
          (held.chartType ?? 'standard') !== (this.chartBasis?.() ?? 'standard') ||
          !this.sameRunSettings(held, run)
        )
          return;
        this.recoveryFor(run.item)?.read.unsubscribe();
        const visible = sameGrant && (!retry || this.beforeSave(run));
        this.attachments.read(run.item);
        this.attachments.withhold(key, run.result, visible ? grant : undefined);
        return held.display === run.display ? held : { ...held, display: run.display };
      }
    }
    return (
      this.focusResult(run, held, head, grant, !!failure) ??
      (run !== held ? this.focusResult(run, run, head, grant, !!failure) : undefined)
    );
  }

  /** Save the accepted definition in its slot before paint. Only the
   * series watcher can start it, using the settings that are live then. */
  private stageSeriesDefinition(row: ScriptDefinition): void {
    const { item, values, display } = row;
    const live = this.attachments.find(item.key);
    const refresh = this.unconfirmedSave(item.key) || live?.definition?.refresh;
    const verified = live?.retry?.kind === 'calculate' ? live.retry.request.item : item;
    const w = workspaceScriptOf({ item: verified, values, display });
    this.attachments.stage(w, row.reader ?? this.readerIdentity(), verified);
    this.attachments.updateDefinition(w, {
      proposal: undefined,
      refresh,
    });
  }

  /** Only the current occurrence can consume a failed notification. */
  private unconfirmedSave(key: string): boolean {
    const id = savedIdOfKey(key);
    if (id === null) return false;
    const row = this.attachments.find(key);
    const entry = this.entries?.get(id);
    return (
      !!row &&
      (row.requestedVersion !== undefined ||
        row.retry?.kind === 'read' ||
        (!!entry?.failed && entry.notifiedMain === row.attachment))
    );
  }

  /** Reconcile detached copies with the current list before publishing
   * any layer. A same-series confirmation can release a matching result
   * without a calculation. Its failure belongs to the waiting pane. */
  private prepareReturnedPanes(stayed: boolean, grant: unknown): void {
    const access = this.scriptAccess?.();
    if (!access?.reader) return;
    const reader = access.reader;
    const panels = this.comparePanels();
    const keys = new Set<string>();
    for (const panel of panels)
      for (const script of panel.scripts)
        if (script.reader === reader && (access !== grant || this.linked.needsSavedRefresh(script)))
          keys.add(script.item.key);
    for (const run of this.scriptRuns()) {
      const key = run.item.key;
      if (run.reader !== reader || !stayed || !this.unconfirmedSave(key)) continue;
      const retry = this.attachments.retry(run.item);
      if (
        (retry && retry.kind !== 'read') ||
        (!keys.has(key) && !this.engine.runsInFlight.has(key))
      )
        continue;
      const confirm =
        this.recoveryFor(run.item)?.confirm ?? (this.canRestartScript(run) ? run : undefined);
      if (!confirm) continue;
      this.attachments.read(run.item, confirm);
      this.attachments.withhold(key, run.result, access);
      this.attachments.invalidate();
    }
    for (const key of keys) {
      const id = savedIdOfKey(key);
      if (id === null) continue;
      if (access !== grant && this.entries?.get(id)?.latest) this.entries.discard(id);
      const detail = this.entries?.get(id)?.latest;
      const run = this.attachments.find(key)?.run;
      const current =
        run &&
        run.reader === reader &&
        detail &&
        run.item.pineSource === detail.source &&
        this.canRestartScript(run)
          ? run.result
          : undefined;
      this.linked.deferSavedRefresh(reader, key, {
        current,
        latest: detail && { name: detail.name, pineSource: detail.source, kind: detail.kind },
      });
      this.confirmReturningPanes(key, reader);
    }
  }

  private confirmReturningPanes(key: string, reader: string): void {
    const access = this.scriptAccess();
    if (!access?.allowed || access.reader !== reader) return;
    for (const panel of this.comparePanels()) {
      const script = panel.scripts.find((s) => s.reader === reader && s.item.key === key);
      if (!script?.attachment || !this.linked.needsSavedRefresh(script)) continue;
      script.confirmation = {
        access,
        original: script.item,
        attachment: script.attachment,
        retry: this.paneConfirmation(script)?.retry,
      };
    }
  }

  /** No captured restart work. Recheck number, access and the shared
   * request on the live rows after render, including a save during paint. */
  private resumeReturnedReads(): void {
    const reader = this.secondaryReader?.();
    if (!reader || !this.scriptAccess?.()?.allowed) return;
    for (const row of this.attachments.rows()) {
      const current = row.run ?? row.pending;
      if (
        !current ||
        current.reader !== reader ||
        row.retry?.kind !== 'read' ||
        this.waitingPine ||
        !this.navigationReader() ||
        this.recoveryFor(current.item)
      )
        continue;
      const id = savedIdOfKey(row.key);
      if (id === null) continue;
      const confirm = row.retry.confirm;
      const failed = confirm && this.entries?.get(id)?.failed;
      if (!failed) this.entries?.retryFailed(id);
      this.resumeSavedScript(
        current.item,
        id,
        reader,
        failed ? EMPTY : this.savedEntry(id).source,
        confirm,
      );
    }
    for (const panel of this.comparePanels())
      for (const script of panel.scripts) {
        if (
          script.reader !== reader ||
          !this.linked.needsSavedRefresh(script) ||
          this.waitsForMainRun(panel, script)
        )
          continue;
        const key = script.item.key;
        const id = savedIdOfKey(key);
        if (id === null) continue;
        const main = this.attachments.find(key);
        const notified = this.entries?.get(id)?.notifiedMain;
        this.entries?.retryFailed(id);
        const source = this.returningPaneSource(script);
        this.linked.runPanelScript(
          panel.id,
          key,
          source,
          !main || (notified !== undefined && notified !== main.attachment),
        );
      }
  }

  private returningFocus = false;
  private resumeFocus: (() => void) | null = null;
  private focusRender?: ReturnType<typeof afterNextRender>;

  // Both a server layout and a confirmed local restore supersede the
  // return point. Cancel the render as well as the reads: a late reply
  // could otherwise be recorded by a new Focus with the same script id.
  private retireLayoutWork(): void {
    this.replay?.discardFocusClock?.();
    if (this.focusSession.active()) {
      this.session.discardFocus();
      this.split.discardFocus();
      this.compareState.discardFocus();
      this.focusSession.keep();
    }
    this.discardScriptSession();
  }

  private discardScriptSession(): void {
    this.resumeFocus = null;
    this.focusRender?.destroy();
    this.focusRender = undefined;
    this.returningFocus = false;
    this.focusResults = undefined;
    this.entries?.clear();
  }

  /** A temporary, single-chart view. Hold the original data in memory. Applying a saved layout here
   * would re-read candles, compile Pine and replace the editor. None belongs to a display action. */
  enterFocus(): void {
    if (!this.readability || this.focusSession.active() || !this.restored || this.returningFocus)
      return;
    this.layoutMenuOpen.set(false);
    const root = this.pageElement.nativeElement;
    const series = { symbol: this.symbol(), resolution: this.resolution() };
    if (this.loading() || !sameSeries(this.barsFor(), series)) {
      this.notify.warning('Wait for the chart to finish loading before entering Focus.');
      return;
    }
    const active = this.linked.activePaneChosen() ? this.linked.activePane() : null;
    const charts = this.comparePanels(),
      layout = this.splitLayout(),
      mainLink = this.mainLink(),
      sync = this.chartSync();
    const saved = this.captureState();
    const remembered = this.symbolMemory(),
      resolution = this.resolution(),
      watchlist = this.watchlistOpen(),
      panel = this.chartPanels.open();
    const drawings = [...this.drawings.selectedIds()],
      mark = this.host()?.selectedMark() ?? null;
    const ids = ['.wl-body', '.side-pane', '.draw-rail', '.chart-body', '.object-tree'];
    const scroll = Object.fromEntries(
      ids.map((selector) => [selector, root.querySelector(selector)?.scrollTop ?? 0]),
    );
    const view = this.viewSnapshot();
    const previousFilter = this.overlaySettings.previousStrategyFilter();
    const modeId = this.activeMode()?.id ?? null;
    const tracker = this.syntheticTicks;
    const pair = this.synthetic();
    const focusReader = this.readerIdentity();
    let restoreReplay = this.replay.holdForFocus();
    let restoreTicks = this.holdSyntheticTicks();
    this.focusResults = this.scriptRuns();
    let note = this.syntheticNote();
    let grant = this.scriptAccess?.();
    const resumeCandles = this.session.holdForFocus(() => {
      // Replay can move and a spread can refresh inside Focus. Keep the
      // results that went with these bars so Return never has to run Pine.
      this.focusResults = this.scriptRuns();
      grant = this.scriptAccess?.();
      note = this.syntheticNote();
      restoreReplay = this.replay.holdForFocus();
      // Snapshot both prices and their clocks alongside the departing
      // bars. A change of account or reader invalidates the old tracker.
      if (pair && this.syntheticTicks === tracker) restoreTicks = this.holdSyntheticTicks();
    });
    const restoreReader = this.holdCandleReader();
    const resumeEvents = this.eventsState.holdForFocus(),
      resumeBook = this.tradeLayers.holdForFocus();
    const resumeCompare = this.compareState.holdForFocus(),
      resumeSplit = this.split.holdForFocus(),
      resumePanes = this.fundamentalPanes.holdForFocus();
    this.holdDisplayRanges();
    this.focusMode.set(modeId);
    this.focusSession.enter(
      {
        ...series,
        view: this.host()?.viewState() ?? view,
        paneOrder: ['main', ...charts.map((c) => c.id)],
        selection: this.drawings.selectedId(),
        scroll,
        display: this.modeTarget(),
        modeId,
      },
      'Focus on ' + series.symbol,
    );
    this.resumeFocus = () => {
      const point = this.focusSession.leave();
      if (!point) return;
      this.returningFocus = true;
      const switched = this.symbol() !== point.symbol || this.resolution() !== resolution;
      const replayAnchor = this.replayHead();
      this.symbol.set(point.symbol);
      this.resolution.set(resolution);
      this.applyChartSettings(saved);
      this.active.set(saved.indicators ?? []);
      this.overlaySettings.previousStrategyFilter.set(previousFilter);
      this.applyModeTarget(point.display);
      this.watchlistOpen.set(watchlist);
      if (panel !== this.chartPanels.open()) {
        this.chartPanels.close();
        if (panel) this.chartPanels.toggle(panel);
      }
      this.dockWidth.set(saved.panel?.width ?? this.dockWidth());
      this.calendarAll.set(saved.panel?.calendarAll ?? false);
      this.calendarMinImpact.set(saved.panel?.calendarMinImpact ?? 'Low');
      this.symbolMemory.set(remembered);
      this.rememberPerSymbol.set(saved.symbolMemory?.on === true);
      this.splitLayout.set(layout);
      resumeSplit();
      this.mainLink.set(mainLink);
      this.chartSync.set(sync);
      this.pendingView = null;
      this.pendingViewFor = null;
      this.viewSnapshot.set(view);
      // The user can select the original series again before Return.
      // Until that load succeeds, the previous candles are still visible.
      const foreign = !sameSeries(this.barsFor(), series);
      const runs = this.focusResults ?? [];
      this.focusResults = undefined;
      // Return can beat the reader-change effect, even on the same empty chart.
      if (!focusReader || focusReader !== this.readerIdentity()) this.replay?.discardFocusClock?.();
      if (switched || foreign) {
        if (switched) {
          this.candleAbort?.abort();
          this.candleRequests?.select(this.candleScope());
        }
        const interrupted = this.loading();
        const allowed = restoreReader();
        const resumed = allowed && resumeCandles();
        if (!resumed) {
          // Replay resolves its anchor against the installed bars. A refused
          // snapshot must never take an index from the temporary series.
          this.exportReader.set('');
          this.session.discardFocus();
          this.session.resumeHeld(point.symbol, resolution, [], null);
        }
        if (foreign || !resumed) restoreReplay(replayAnchor, !resumed);
        restoreTicks();
        const head = this.scriptRunLimit();
        // The list at Return decides membership. A held result is evidence
        // for a calculation, never authority to add or replace a script.
        const retained: ChartScriptRun[] = [];
        const waiting: ScriptDefinition[] = [];
        const keep = new Set<string>();
        if (resumed)
          for (const entry of this.attachments.rows()) {
            const { key, run, definition, pending } = entry;
            const held = runs.find((r) => r.item.key === key);
            if (run) {
              const result = this.returnedResult(entry, held, head, grant);
              if (result) retained.push(result);
              else if (!run.reader || run.reader === this.readerIdentity()) waiting.push(run);
              continue;
            }
            if (definition) {
              const original = this.restoringDefinition(definition.workspace);
              if (original?.reader === this.readerIdentity()) waiting.push(original);
              continue;
            }
            if (
              !pending ||
              pending.update?.replaces ||
              (pending.reader && pending.reader !== this.readerIdentity())
            )
              continue;
            // Only an interrupted rerun can resume an accepted result.
            // A re-addition must first succeed in its own right, even
            // when its inputs match a removed occurrence exactly.
            if (
              pending.rerun &&
              held &&
              !entry.retry &&
              !this.unconfirmedSave(key) &&
              this.focusResult(
                { ...held, item: pending.item, values: pending.values, reader: pending.reader },
                held,
                head,
                grant,
                !!entry.failure,
              )
            ) {
              retained.push(held);
              continue;
            }
            keep.add(key);
            if (this.unconfirmedSave(key)) this.attachments.read(pending.item);
          }
        this.engine.retireForFocus(switched || !resumed, runs, keep);
        if (resumed) {
          this.candleRefusal.set(null);
          for (const row of waiting) this.stageSeriesDefinition(row);
          this.attachments.setRuns(retained);
          if (switched) this.relearnSession();
          this.syntheticNote.set(note);
        } else {
          this.error.set(
            this.candleRefusal() ??
              (allowed
                ? 'Saved candles are unavailable. Reload to read this chart.'
                : 'Candle access changed. Reload to read this chart.'),
          );
          this.attachments.hold([]);
          const reader = this.readerIdentity();
          const scripts = reader ? this.acceptedScripts(reader) : [];
          this.waitForCandles(scripts, reader);
          this.syntheticNote.set(null);
        }
        // Return replaces the load. Its cancelled callback no longer owns
        // the host's left-edge latch, and no new page will release it.
        if (interrupted) this.host()?.historyLoaded();
        if (switched) {
          this.drawings.setScope(point.symbol, resolution);
          resumeBook();
        }
      } else this.session.discardFocus();
      this.prepareReturnedPanes(!switched && !foreign, grant);
      resumeEvents();
      resumeCompare();
      resumePanes();
      const present = new Set(this.drawings.symbolDrawings().map((d) => d.id));
      this.drawings.selectMany(drawings.filter((id) => present.has(id)));
      if (point.selection) this.drawings.focusInSelection(point.selection);
      this.focusRender = afterNextRender(
        () => {
          this.focusRender = undefined;
          this.holdCurrentRanges();
          this.host()?.applyViewState(point.view);
          this.host()?.restoreMark(mark);
          const panelIndex = this.comparePanels().findIndex((c) => c.id === active);
          (this.panelHosts()[panelIndex] ?? this.host())?.focusChart();
          // focusin normally chooses a pane. A previously implicit main must remain implicit.
          this.linked.restoreActivePane(active);
          for (const [selector, top] of Object.entries(point.scroll)) {
            const node = root.querySelector(selector);
            if (node) node.scrollTop = top;
          }
          this.returningFocus = false;
          this.pruneSavedEntries();
          this.engine.restoreSeries(() => this.resumeReturnedReads());
          this.attachments.restoredSeries.update((n) => n + 1);
        },
        { injector: this.pageInjector },
      );
    };
    this.watchlistOpen.set(false);
    this.sidePane.set('none');
    this.chartPanels.open.set(null);
    this.splitLayout.set('1');
    this.comparePanels.set([]);
    this.host()?.focusChart();
  }
  returnFromFocus(): void {
    if (!this.readability) return;
    this.holdDisplayRanges();
    this.resumeFocus?.();
    this.resumeFocus = null;
  }
  readonly identity = computed(() => {
    const scope = this.accountScope;
    const id = scope.effectiveSelectedId();
    const ids = scope.accountIds();
    const account = scope
      .liveAccounts()
      .find((a) => a.id === (id ?? (ids.length === 1 ? ids[0] : null)));
    const aggregate = scope.isAggregateReal() ? 'All real' : 'All real and paper';
    const active = this.activeMode();
    return identityChips({
      account: account
        ? {
            name:
              (id === null ? aggregate + ' · ' : '') +
              (account.accountName || account.accountId || '#' + account.id),
            type: account.isPaper ? 'Paper' : String(account.accountType || 'Type unavailable'),
          }
        : ids.length
          ? {
              name: aggregate,
              type: String(ids.length),
            }
          : null,
      accountMissing: 'scope unavailable or empty',
      mode: active ? { name: active.name, modified: !!this.modeDifferences().length } : null,
      replayAt: this.replayActive() ? this.timeNav.replayTime() || 'unknown time' : null,
      focusLabel: this.focusSession.active() ? 'Focus · layout saving paused' : null,
    });
  });
  private readonly layoutsApi = inject(ChartLayoutsService);
  private readonly previews = new LayoutPreviewLoader((id) => this.layoutsApi.get(id));
  readonly preview = signal<{ row: ChartLayoutDto; card: LayoutPreview | null } | null>(null);
  async previewLayout(row: ChartLayoutDto): Promise<void> {
    if (!this.readability || this.preview()?.row === row) return;
    const menu = this.pageElement.nativeElement.querySelector<HTMLElement>('.layout-menu');
    if (menu) {
      const box = menu.getBoundingClientRect();
      menu.style.setProperty('--preview-left', Math.max(4, box.left - 290) + 'px');
      menu.style.setProperty('--preview-top', box.top + 'px');
    }
    const target = { row, card: null };
    this.preview.set(target);
    const card = await this.previews.load(row, this.modeStore.activeFor(row.id)?.name ?? null);
    if (this.preview() === target) this.preview.set({ row, card });
  }
  toggleImmersive(): void {
    if (!this.readability) return;
    this.layoutMenuOpen.set(false);
    this.holdDisplayRanges();
    if (!this.shell.on()) {
      this.shell.enter(
        {
          fullscreen: this.isFullscreen(),
          watchlistOpen: this.watchlistOpen(),
          sidePane: this.sidePane(),
          dockMode: this.dockMode(),
        },
        this.pageElement.nativeElement,
      );
      return;
    }
    if (this.focusSession.active()) this.returnFromFocus();
    const before = this.shell.exit();
    if (!before) return;
    this.watchlistOpen.set(before.watchlistOpen);
    this.sidePane.set(before.sidePane);
    this.dockMode.set(before.dockMode);
    if (before.fullscreen !== this.isFullscreen()) void this.layoutActions.toggleFullscreen();
  }
  readonly modeTarget = computed<ModeTarget>(() => ({
    display: this.overlaySettings.preferences(),
    layerGroups: this.overlaySettings.layerGroups(),
    sidePane: this.newsPane.sidePane(),
  }));
  readonly activeMode = computed(() =>
    !this.readability
      ? null
      : this.focusSession.active()
        ? (this.modeStore.modes().find((m) => m.id === this.focusMode()) ?? null)
        : this.modeStore.activeFor(this.workspace.active().id),
  );
  readonly modeDifferences = computed(() =>
    this.activeMode() ? diffMode(this.modeTarget(), this.activeMode()!) : [],
  );
  readonly customisedModeIds = computed(() =>
    this.modeStore
      .modes()
      .filter((m) => this.modeStore.isCustomised(m.id))
      .map((m) => m.id),
  );

  /** Put the open layout in a mode: the page applies the returned state like any display change. */
  selectMode(modeId: string): void {
    if (!this.readability) return;
    if (this.focusSession.active()) {
      const mode = this.modeStore.modes().find((m) => m.id === modeId);
      if (mode) {
        this.focusMode.set(mode.id);
        this.applyModeTarget(applyMode(this.modeTarget(), mode));
      }
      return;
    }
    const sw = this.modeStore.switchTo(this.workspace.active().id, modeId, this.modeTarget());
    if (sw) this.applyModeTarget(sw.after);
  }

  clearMode(): void {
    if (this.focusSession.active()) this.focusMode.set(null);
    else if (this.readability) this.modeStore.clear(this.workspace.active().id);
  }

  private applyModeTarget(t: ModeTarget): void {
    this.holdDisplayRanges();
    this.overlaySettings.preferences.set(t.display);
    this.overlaySettings.temporaryFit.set(null);
    this.overlaySettings.fitTradeLines.set(t.display.fit === 'all');
    this.overlaySettings.layerGroups.set(t.layerGroups);
    const pane = this.newsPane.sidePane();
    if (t.sidePane === pane) return;
    if (t.sidePane === 'none') this.newsPane.sidePane.set('none');
    else this.newsPane.openSidePane(t.sidePane);
  }

  async saveModeAsNew(): Promise<void> {
    const name = await askName(this.dialogs, {
      title: 'Save as new mode',
      label: 'Mode name',
      value: this.activeMode()?.name ?? 'My mode',
      confirmLabel: 'Save',
    });
    if (name === null) return;
    const r = this.modeStore.saveAsNew(this.workspace.active().id, name, this.modeTarget());
    if ('error' in r) this.notify.warning(r.error);
  }

  duplicateMode(modeId: string): void {
    const r = this.modeStore.duplicate(modeId);
    if ('error' in r) this.notify.warning(r.error);
  }

  resetMode(modeId: string): void {
    const mode = this.modeStore.reset(modeId);
    if (mode && this.activeMode()?.id === modeId) this.selectMode(modeId);
  }

  removeMode(modeId: string): void {
    const mode = this.modeStore.modes().find((m) => m.id === modeId);
    void confirmDelete(this.dialogs, `mode “${mode?.name ?? modeId}”`).then((yes) => {
      if (yes) this.modeStore.remove(modeId);
    });
  }

  /** Review is local to this page. Keep the legacy host, assistant and
   * clipboard paths unchanged while chart readability is disabled. */
  readonly exportReview = this.readability
    ? new ExportReview(
        () => this.exportScope(),
        (target) => this.exportFrame(target),
        this.notify,
      )
    : null;

  private exportScope(): ExportScope | null {
    const host = this.host();
    if (!host || this.destroyRef.destroyed) return null;
    const auth = this.displayAuth;
    const symbol = this.symbol();
    const resolution = this.resolution();
    const cut = this.informationCut();
    const key = exportAccessKey({
      reader: this.readerIdentity(),
      loadedBy: this.exportReader(),
      signedIn: auth.isAuthenticated(),
      marketData: auth.hasPermission(Permission.MarketdataRead),
      permissions: auth.permissions(),
      accounts: this.accountScope.accountIdsKey(),
      loading: this.loading(),
      refused: !!this.candleRefusal() || !!this.error(),
      seriesMatches: sameSeries(this.barsFor(), { symbol, resolution }),
      replay: this.replayActive(),
      cut,
    });
    if (!key) return null;
    const display = this.chartDisplay();
    if (!display) return null;
    const tick = cut.basis === 'tick' ? this.replay.tick : null;
    tick?.version();
    const context = {
      symbol,
      interval: this.resolutionLabel(resolution),
      style: this.styleLabel(),
      zone: this.timezone(),
      cut,
      source: exportSource(
        cut,
        this.feed.factsOf(symbol)?.source,
        isLive(cut) ? this.liveSourceId() : null,
        tick?.tape?.sourceId ?? null,
      ),
    };
    const access = {
      display,
      accounts: this.accountScope.accountIds(),
      tradesVisible: this.overlaySettings.layerGroupOpacity('trades') > 0,
      closed:
        isLive(cut) &&
        this.showClosedTrades() &&
        auth.hasPermission(Permission.OrdersRead) &&
        (!this.tradeLayers.closedNotice() ||
          this.tradeLayers.closedNotice() === 'Closed trades capped'),
      paper:
        isLive(cut) &&
        (this.showClosedTrades() || this.showPositions()) &&
        auth.hasPermission(Permission.StrategiesRead) &&
        !this.tradeLayers.paperNotice(),
    };
    const painted = host.paintedRecords(display);
    return {
      host,
      context,
      runs: this.exportScriptsAllowed()
        ? this.scriptResults()
            .filter((s) => !s.suspended && s.display?.visible !== false)
            .map((s) => s.result)
        : [],
      key: JSON.stringify([
        key,
        resolution,
        this.style(),
        this.workspace.active().id,
        display.preferences,
        display.context,
        display.strategiesReadable,
        Array.from(display.unavailable ?? []).sort((a, b) => a - b),
        access.tradesVisible,
        access.closed,
        access.paper,
        this.active(),
        this.exportScriptsAllowed(),
        this.scriptResults().map((s) => [s.key, s.display, !!s.suspended]),
      ]),
      paintPending: painted === null,
      fills: painted === null ? [] : exportFills(context, access, painted),
    };
  }

  private exportScriptsAllowed(): boolean {
    return (
      this.displayAuth.hasPermission(Permission.AccessViewer) &&
      this.displayAuth.hasPermission(Permission.StrategiesRead)
    );
  }

  protected readonly exportNotice = computed(() => {
    if (!this.liveSymbol()) return '';
    const rows = this.tradeLayers.isolatedPaper()?.received ?? this.tradeLayers.paperReceived();
    const capped = this.strategiesOnChart?.allowed() && rows >= PAPER_CAP;
    return [
      this.historyNotice(),
      capped ? 'Paper history is limited to the newest ' + PAPER_CAP + ' trades.' : '',
    ]
      .filter(Boolean)
      .join(' · ');
  });

  private exportFrame(target: ExportTarget) {
    const host = this.host();
    if (
      !host ||
      host.symbol() !== this.symbol() ||
      host.resolution() !== this.resolution() ||
      host.bars() !== this.displayBars() ||
      host.dataKey() !== this.dataKey() ||
      host.informationCut() !== this.informationCut() ||
      host.timezone() !== this.timezone() ||
      host.style() !== this.style() ||
      host.indicators() !== this.active() ||
      host.scriptResults() !== this.scriptResults()
    )
      return null;
    return host.reviewFrame(target, this.exportScriptsAllowed());
  }

  readonly layoutActions = new ChartLayoutActions({
    layoutMenuOpen: this.layoutMenuOpen,
    active: this.active,
    isFullscreen: this.isFullscreen,
    // The snapshot's title: symbol, timeframe and style, as the chart's title reads.
    title: () =>
      `${this.symbol()} · ${this.resolutionLabel(this.resolution())} · ${this.styleLabel()}`,
    fileStem: () => `${this.symbol()}-${this.resolutionLabel(this.resolution())}`,
    reviewExport: this.exportReview
      ? (target) => {
          // A context-menu action removes its own focus target before the
          // dialog can return focus. The chart remains a keyboard destination.
          if (
            this.pageElement.nativeElement.ownerDocument.activeElement?.closest(
              'app-chart-context-menus',
            )
          )
            this.host()?.focusChart();
          return this.exportReview!.start(target);
        }
      : undefined,
    closeContextMenu: () => this.contextMenu.set(null),
    host: () => this.host(),
    workspace: this.workspace,
    layoutStore: this.layoutStore,
    dialogs: this.dialogs,
    notify: this.notify,
    // P1-MODES (C15): reset / restore and the per-layout clean-up, only behind chart-readability.
    layoutState: this.readability
      ? { capture: () => this.captureState(), apply: (s) => this.applyState(s, false, 'edit') }
      : undefined,
    layoutRemoved: this.readability
      ? (id) => {
          this.modeStore.layoutRemoved(id);
          this.previews.forget(id);
          this.preview.set(null);
        }
      : undefined,
    beforeFullscreen: this.readability ? () => this.holdDisplayRanges() : undefined,
    editorBuffer: this.readability
      ? {
          read: () => this.editorDraft()?.text ?? null,
          restore: (text) => {
            if (text === null) return;
            this.editorDraft.set({ key: this.editorKey(), text });
            this.editor.pushAssist(text);
          },
        }
      : undefined,
  });

  openContextMenu(ev: MouseEvent): void {
    ev.preventDefault();
    const host = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const y = ev.clientY - host.top;
    // The price under the cursor is captured HERE, while the pointer position
    // is still meaningful. Reading it when the menu item is clicked would
    // measure wherever the pointer had drifted to by then.
    const x = ev.clientX - host.left;
    this.contextMenu.set({
      x,
      y,
      price: this.host()?.priceAtY(y) ?? null,
      level: this.host()?.derivedLevelAt(x, y) ?? null,
    });
  }

  /**
   * "Add alert at POC 1.16234" (PR-7): the right-clicked profile or structure level's exact price into the
   * same alert form as "Add alert at …" — nothing is armed until the operator saves it.
   */
  /** The bell links and the alert lines (their effects keep this place in the page's effect order). */
  private readonly alertEffects = this.alerts.connect();
  private readonly alertMoveDialog = viewChild<ElementRef<HTMLDialogElement>>('alertMoveDialog');

  closeContextMenu(): void {
    this.contextMenu.set(null);
  }

  resetScales(): void {
    this.host()?.resetScales();
    this.contextMenu.set(null);
  }

  clearDrawingsFromMenu(): void {
    this.drawings.clearVisible();
    this.contextMenu.set(null);
  }

  // ── Drawing actions ──────────────────────────────────────────────────────

  selectTool(kind: DrawingKind | null): void {
    this.drawingTools.selectTool(kind);
  }

  /** The chart disarms the tool itself once a drawing completes. */
  onToolComplete(): void {
    this.tool.set(null);
  }

  toolLabel(kind: DrawingKind): string {
    return toolFor(kind)?.label ?? kind;
  }

  removeDrawing(id: string): void {
    this.drawings.remove(id);
  }

  selectDrawing(id: string): void {
    this.drawings.selectedId.set(id);
  }

  setDrawingColor(id: string, color: string): void {
    this.drawings.updateStyle(id, { color });
  }

  setDrawingWidth(id: string, raw: string): void {
    const width = Number(raw);
    if (Number.isFinite(width)) this.drawings.updateStyle(id, { width });
  }

  setDrawingDash(id: string, dash: string): void {
    this.drawings.updateStyle(id, { dash: dash as DashStyle });
  }

  setDrawingText(id: string, text: string): void {
    this.drawings.updateStyle(id, { text });
  }

  toggleDrawingFill(id: string, current: string | null): void {
    // Toggling fill has to preserve the drawing's own colour, not snap back to
    // the default blue, or restyling a shape loses the styling twice over.
    const selected = this.drawings.selected();
    const base = selected?.style.color ?? '#2962FF';
    this.drawings.updateStyle(id, { fill: current ? null : withAlpha(base, 0.15) });
  }

  openDrawingMenu(e: { id: string; clientX: number; clientY: number }, area: HTMLElement): void {
    this.contextMenu.set(null);
    const r = area.getBoundingClientRect();
    this.drawingMenu.set({ id: e.id, x: e.clientX - r.left, y: e.clientY - r.top });
  }

  /** Drawing context-menu / More-menu actions (TradingView's set). */
  drawingAction(
    id: string,
    action: 'settings' | 'clone' | 'copy' | 'hide' | 'lock' | 'remove' | ZOrderOp,
  ): void {
    this.drawingMenu.set(null);
    switch (action) {
      case 'settings':
        this.settingsFor.set(id);
        break;
      case 'clone': {
        const c = this.drawings.clone(id);
        if (c) this.drawings.selectedId.set(c.id);
        break;
      }
      case 'copy':
        this.drawings.copy(id);
        break;
      case 'hide':
        this.drawings.setHidden(id, true);
        this.drawings.selectedId.set(null);
        break;
      case 'lock':
        this.drawings.toggleLock(id);
        break;
      case 'remove':
        this.drawings.remove(id);
        break;
      default:
        this.drawings.reorder(id, action);
    }
  }

  /**
   * b10-ui: the keyboard shortcuts ({@link ChartKeyboard}); the host's `(keydown)` binding calls `keyboard.onKeydown`.
   * Bound on the host rather than on `document` so typing in the symbol search or an indicator input never deletes the
   * selected drawing.
   */
  readonly keyboard = this.createKeyboard();

  private createKeyboard() {
    const deps: ChartKeyboardDeps = {
      stepPane: this.readability ? (dir, target) => this.stepChart(dir, target) : undefined,
      page: this,
      host: () => this.host(),
      openIntervalBox: (first) => this.openIntervalBox(first),
    };
    const main = new ChartKeyboard(deps);
    if (!this.readability) return main;
    // Only drawing nudges need a different scale. Keep the normal shortcut
    // checks (including replay, text fields and dialogs) in ChartKeyboard.
    const arrows = new ChartKeyboard({
      ...deps,
      host: () => {
        const id = this.linked.activePane();
        if (id === 'main') return this.host();
        if (this.linked.showsCopies(id)) return undefined;
        return this.panelHosts()[this.comparePanels().findIndex((p) => p.id === id)];
      },
    });
    return {
      onKeydown: (event: KeyboardEvent) => {
        const arrow = event.key.startsWith('Arrow');
        if (arrow || event.key === 'Delete' || event.key === 'Backspace')
          this.linked.retainActiveSelection();
        (arrow ? arrows : main).onKeydown(event);
      },
    };
  }

  drawingLabel(d: Drawing): string {
    return toolFor(d.kind)?.label ?? d.kind;
  }

  /**
   * Format a plotted bar time for the legend.
   *
   * The times reaching here are already shifted into the display timezone (the
   * chart has no timezone of its own, so the shift is applied to the data), so
   * this formats them as wall-clock and labels them with the zone actually in
   * use. Hardcoding " UTC" was wrong in both directions: it claimed UTC while
   * showing New York's clock.
   */
  formatTime(ms: number | null, precise = false): string {
    if (ms === null) return '';
    const zone = this.timezone();
    const label = this.timezones.find((t) => t.id === zone)?.label ?? zone;
    return (
      new Date(ms)
        .toISOString()
        .replace('T', ' ')
        .slice(0, precise ? 23 : 16) + ` ${label}`
    );
  }

  /**
   * How the page prints one of the chart's bars (the Details pane, the replay head): its trading
   * date on 1D/1W/1M — a calendar date, so no clock time and no time zone — else its open on the
   * chart's display clock. These bars are the page's own, in UTC: handed to `formatTime` as they
   * were, their UTC clock was printed under the display zone's name.
   */
  barTimeLabel(bar: Bar): string {
    const date = tradingDateLabel(bar, this.resolution());
    if (date !== null) return date;
    const zone = this.timezone();
    const shift = zone === 'UTC' ? 0 : timezoneOffsetMinutes(zone, bar.time) * 60_000;
    return this.formatTime(bar.time + shift);
  }
}

/** Small per-browser drawing preferences (magnet strength, stay-in-drawing). */
function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = appStorage.getItem(`lascodia.chart.pref.${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

let prefsRef: ChartPrefsService | null = null;
function writePref(key: string, value: unknown): void {
  // Synced across machines (engine `chart/preferences`); the cache is localStorage.
  if (prefsRef) prefsRef.setItem(`lascodia.chart.pref.${key}`, JSON.stringify(value));
  else
    try {
      appStorage.setItem(`lascodia.chart.pref.${key}`, JSON.stringify(value));
    } catch {
      /* preference not remembered */
    }
}
