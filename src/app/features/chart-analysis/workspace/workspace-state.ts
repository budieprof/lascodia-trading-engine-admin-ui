import type { PanelView } from '../compare/split-panels';
import type { ComparePanel } from '../compare/split-panels.controller';
import type { ActiveIndicator, ChartStyle, ChartViewState } from '../chart/chart-host.component';
import type { OrderFlowSettings } from '../orderflow/orderflow.types';
import type { TvResolution } from '../datafeed/resolution';
import type {
  ChartScriptItem,
  ChartScriptSource,
  SavedChartScript,
} from '../scripts/chart-script.service';
import type { ScriptInputValues } from '@core/api/scripting.types';
import type { ScriptDisplaySettings } from '../scripts/script-display';
import type { LegacyChartLayout } from './layout-store.service';
import type { ChartAppearance } from '../chart/appearance';
import type { CompareSeriesSpec } from '../compare/compare-series';
import type { PersistedLayerGroups } from '../overlays/layer-groups';
import type { DisplayState } from '../display/display-state';

/** A Pine script on the chart, as a layout restores it. */
export interface WorkspaceScript {
  key: string;
  source: ChartScriptSource;
  name: string;
  kind: 'indicator' | 'strategy';
  /** Inline source — the fallback when a saved script or example can no longer be found. */
  pineSource?: string;
  editorSavedId?: string;
  editorSavedRevision?: string;
  strategyId?: number;
  /** Its input overrides (Settings): only the inputs that differ from their defaults. */
  values: ScriptInputValues;
  /** How it is shown (eye, Style, Visibility): only what differs from the defaults (PC-01/PC-13). */
  display?: Partial<ScriptDisplaySettings>;
}

/** A script on the chart as its layout saves it: how to find it again, and its input overrides. */
export function workspaceScriptOf(run: {
  item: ChartScriptItem;
  values: ScriptInputValues;
  display?: Partial<ScriptDisplaySettings>;
}): WorkspaceScript {
  const { item } = run;
  return {
    key: item.key,
    source: item.source,
    name: item.name,
    kind: item.kind,
    ...(item.pineSource !== undefined ? { pineSource: item.pineSource } : {}),
    ...(item.editorSavedId ? { editorSavedId: item.editorSavedId } : {}),
    ...(item.editorSavedId && item.editorSavedRevision
      ? { editorSavedRevision: item.editorSavedRevision }
      : {}),
    ...(item.strategyId !== undefined ? { strategyId: item.strategyId } : {}),
    values: run.values,
    ...(run.display && Object.keys(run.display).length ? { display: run.display } : {}),
  };
}

/**
 * A layout's script as the chart runs it again: a "My scripts" entry as its newest saved version,
 * anything else (or a saved script since deleted) from the layout's inline copy. It runs with the
 * layout's own values — that copy's settings — not the saved script's default inputs.
 */
export function restoredScriptItem(
  w: WorkspaceScript,
  saved: readonly SavedChartScript[],
): ChartScriptItem {
  const savedId = w.source === 'mine' && w.key.startsWith('mine:') ? w.key.slice(5) : null;
  const latest = savedId ? saved.find((x) => x.id === savedId) : null;
  const pineSource = latest?.source ?? w.pineSource;
  return {
    key: w.key,
    source: w.source,
    name: latest?.name ?? w.name,
    description: '',
    kind: latest?.kind ?? w.kind,
    ...(w.strategyId !== undefined ? { strategyId: w.strategyId } : {}),
    ...(w.key.startsWith('editor:') &&
    w.source === 'mine' &&
    typeof w.editorSavedId === 'string' &&
    /^[1-9]\d*$/.test(w.editorSavedId)
      ? {
          editorSavedId: w.editorSavedId,
          ...(typeof w.editorSavedRevision === 'string' && w.editorSavedRevision
            ? { editorSavedRevision: w.editorSavedRevision }
            : {}),
        }
      : {}),
    ...(pineSource !== undefined ? { pineSource } : {}),
  };
}

/** The other charts of a multi-chart layout (CC-I5): each its own series, studies and scripts. */
export interface ChartPanelState {
  symbol: string;
  resolution: string;
  /** Its own built-in studies. */
  indicators?: ActiveIndicator[];
  /** Its own Pine scripts (indicators). */
  scripts?: WorkspaceScript[];
  /** Its link group, 1 … 3 (absent or 0: not linked): charts in one group follow each other (`sync`). */
  link?: number;
  /** US03: its own style / scale / volume; absent fields follow the main chart (volume: off). */
  view?: PanelView;
}

/** Layout capture keeps linked definitions and inputs, never bars or reader metadata. */
export function panelStates(panels: readonly ComparePanel[]): ChartPanelState[] {
  return panels.map((p) => ({
    symbol: p.symbol,
    resolution: p.resolution,
    ...(p.indicators.length
      ? { indicators: p.indicators.map((i) => ({ ...i, params: { ...i.params } })) }
      : {}),
    ...(p.scripts.length
      ? { scripts: p.scripts.map((s) => workspaceScriptOf({ item: s.item, values: s.values })) }
      : {}),
    ...(p.link ? { link: p.link } : {}),
    ...(p.view ? { view: { ...p.view } } : {}),
  }));
}

/** What linked charts follow of each other (CC-I5); absent: symbol and interval no, crosshair and time yes. */
export interface ChartSync {
  symbol?: boolean;
  interval?: boolean;
  crosshair?: boolean;
  time?: boolean;
  /** C14. Only show compatible main-chart drawings when explicitly enabled. */
  drawings?: boolean;
}

export type ResolvedChartSync = Required<Omit<ChartSync, 'drawings'>> & Pick<ChartSync, 'drawings'>;

/** R0 still creates v2 layouts. The display writer is enabled separately after R0 ships. */
export const WORKSPACE_VERSION = 2;
export const DISPLAY_WORKSPACE_VERSION = 3;

/**
 * Everything a chart-analysis workspace restores (engine `ChartLayout.state`). Versioned with
 * `v`; every field but `v` is optional so an older or partial state still applies.
 *
 * v2 (CC-I5, multi-chart): the main chart keeps every v1 field at the top level; the layout's other charts are
 * `charts` (each with its own studies, scripts and link group), with `link` / `sync` for the main chart's group and
 * what linked charts follow. v1's `split.panels` (symbol and timeframe only) become `charts` ({@link migrateWorkspaceState}).
 */
export interface ChartWorkspaceState {
  /** Positive integer. Newer writers can add fields which this reader must carry through. */
  v: number;
  /** v3. A v2 capture cannot edit these preferences. */
  display?: DisplayState;
  symbol?: string;
  resolution?: TvResolution;
  style?: ChartStyle;
  showVolume?: boolean;
  scaleMode?: 'normal' | 'log' | 'percent' | 'indexed';
  /** The price scale upside down (default off). */
  invertScale?: boolean;
  /** The side the price scale sits on (default right). */
  scaleSide?: 'right' | 'left';
  /** Session-break lines on intraday charts (default off). */
  sessionBreaks?: boolean;
  /** Countdown to bar close on the price scale (default on). */
  countdown?: boolean;
  /** Candle colours, grid lines, background over the theme's (CC-I11 chart settings); absent: the theme's. */
  appearance?: ChartAppearance;
  /** Compare overlays and synthetic series (CC-I12); absent: none. */
  compare?: CompareSeriesSpec[];
  /**
   * Layout memory per symbol (CC-I11): `on` — a symbol switched to opens on the timeframe and zoom it was left on;
   * `symbols` — what each was left on (`workspace/symbol-memory.ts`). Absent: off.
   */
  symbolMemory?: {
    on?: boolean;
    symbols?: Record<string, { resolution: string; view?: ChartViewState }>;
  };
  timezone?: string;
  /** How the price-based styles are built (CC-I10); absent: ATR × 1, no wicks, 3 lines. */
  priceBased?: {
    boxMethod?: 'atr' | 'pips';
    boxSizeAtr?: number;
    boxPips?: number;
    renkoWicks?: boolean;
    lineBreakLines?: number;
    /** Point & Figure's reversal in boxes (CC-I10); absent: 3. */
    pnfReversal?: number;
  };
  indicators?: ActiveIndicator[];
  scripts?: WorkspaceScript[];
  view?: ChartViewState | null;
  overlays?: {
    /** Open-position lines. Absent in layouts saved before the split: follow showOverlays. */
    showPositions?: boolean;
    /** Pending (working) order lines. Absent before the split: follow showOverlays. */
    showOrders?: boolean;
    /** Trade-signal markers + martingale rungs (before the split: all trade overlays). */
    showOverlays?: boolean;
    showVolumeProfile?: boolean;
    volumeProfileMode?: string;
    showSupportResistance?: boolean;
    showStructure?: boolean;
    showEvents?: boolean;
    minEventImpact?: 'High' | 'Medium' | 'Low';
    /** Shade the news blackout around Tier-1 events (default on). */
    showBlackout?: boolean;
    /** Fill markers of closed trades (default off). */
    showClosedTrades?: boolean;
    /** Whose paper trades are drawn: strategy ids (default: every strategy's). */
    paperStrategies?: number[];
    /** Whether the trade lines widen the price scale's fit (default off since 2026-11-29). */
    tradeLinesFit?: boolean;
    /** Before 2026-11-29 (default on); no longer read — it held the old default, not a choice. */
    fitTradeLines?: boolean;
    /** Watch / monitor marks and lines (default on). */
    showWatches?: boolean;
    /** The volume profile's naked POCs (default off, PR-2). */
    vpNakedPocs?: boolean;
    /** The volume profile's developing POC / VAH / VAL (default off, PR-3). */
    vpDeveloping?: boolean;
    /** Order-flow layers (heatmap, CVD, footprint, spread ribbon, fills); absent: all off. */
    orderFlow?: Partial<OrderFlowSettings>;
  };
  /** The split view: its arrangement — and, in v1, each comparison panel's series (CC-12; v2: `charts`). */
  split?: {
    layout?: string;
    panels?: { symbol: string; resolution: string }[];
  };
  /** v2: the layout's other charts, in order (CC-I5). */
  charts?: ChartPanelState[];
  /** Layer groups' show/hide and opacity (PR-5, `overlays/layer-groups.ts`); absent: all shown, defaults. */
  layerGroups?: PersistedLayerGroups;
  /** v2: the main chart's link group (1 … 3; absent or 0: not linked). */
  link?: number;
  /** v2: what linked charts follow of each other. */
  sync?: ChartSync;
  panel?: {
    watchlistOpen?: boolean;
    width?: number;
    sidePane?: 'none' | 'details' | 'news' | 'calendar' | 'datawindow';
    calendarAll?: boolean;
    calendarMinImpact?: 'Low' | 'Medium' | 'High';
  };
  dock?: {
    editorOpen?: boolean;
    testerOpen?: boolean;
    preference?: 'editor' | 'tester';
    editorKey?: string | null;
    /** The editor's unsaved buffer. */
    editorText?: string | null;
    /**
     * The operator removed the script the editor showed: it opens on the starter template until it
     * is pointed at a script again, rather than on the chart's strategy or newest script. Written
     * only when set; a layout without it is not cleared.
     */
    editorCleared?: boolean;
  };
}

/** How the price-based styles are built, as the page holds it (CC-I10). */
export interface PriceBasedSettings {
  boxMethod: 'atr' | 'pips';
  boxSizeAtr: number;
  boxPips: number;
  renkoWicks: boolean;
  lineBreakLines: number;
  pnfReversal: number;
}

/**
 * A layout's price-based settings with the chart's defaults for anything missing or out of range: a
 * layout saved before they existed opens Renko as it always did (1 × ATR, no wicks, 3 lines).
 */
export function restoredPriceBased(pb: ChartWorkspaceState['priceBased']): PriceBasedSettings {
  const positive = (v: number | undefined, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;
  const lines = pb?.lineBreakLines;
  const rev = pb?.pnfReversal;
  return {
    boxMethod: pb?.boxMethod === 'pips' ? 'pips' : 'atr',
    boxSizeAtr: positive(pb?.boxSizeAtr, 1),
    boxPips: positive(pb?.boxPips, 10),
    renkoWicks: pb?.renkoWicks === true,
    lineBreakLines: typeof lines === 'number' && lines >= 1 && lines <= 10 ? Math.round(lines) : 3,
    pnfReversal: typeof rev === 'number' && rev >= 1 && rev <= 10 ? Math.round(rev) : 3,
  };
}

/** The Pine Editor and Strategy Tester dock, as the page holds it. */
export interface DockView {
  editorOpen: boolean;
  testerOpen: boolean;
  preference: 'editor' | 'tester';
  /** The chart script the editor shows (its run key); null when it is unlinked. */
  editorKey: string | null;
  /** The editor's unsaved buffer. */
  editorText: string | null;
  /** Unlinked by removing its script: it opens blank (see `ChartWorkspaceState.dock`). */
  editorCleared: boolean;
}

/** The dock as a layout saves it. */
export function dockStateOf(v: DockView): NonNullable<ChartWorkspaceState['dock']> {
  return {
    editorOpen: v.editorOpen,
    testerOpen: v.testerOpen,
    preference: v.preference,
    editorKey: v.editorKey,
    editorText: v.editorText,
    ...(v.editorCleared ? { editorCleared: true } : {}),
  };
}

/**
 * A layout's dock as the page restores it, with the chart's defaults for whatever the layout leaves
 * out — a new layout, or one saved before a field existed, opens the dock as it always did.
 */
export function restoredDock(d: ChartWorkspaceState['dock']): DockView {
  return {
    editorOpen: d?.editorOpen ?? false,
    testerOpen: d?.testerOpen ?? true,
    preference: d?.preference ?? 'tester',
    editorKey: d?.editorKey ?? null,
    editorText: d?.editorText ?? null,
    editorCleared: d?.editorCleared === true,
  };
}

/** A layout an older build saved in localStorage, as a workspace state. */
export function legacyToState(l: LegacyChartLayout): ChartWorkspaceState {
  return {
    v: 1,
    symbol: l.symbol,
    resolution: l.resolution,
    style: l.style,
    showVolume: l.showVolume,
    scaleMode: l.scaleMode,
    timezone: l.timezone,
    indicators: l.indicators,
  };
}

export function isWorkspaceState(x: unknown): x is ChartWorkspaceState {
  if (!x || typeof x !== 'object' || Array.isArray(x) || !Object.hasOwn(x, 'v')) return false;
  const { v } = x as { v?: unknown };
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

/** Only v1 needs split panels moved into charts. Never run this step on a newer layout. */
function migrateSplit(s: ChartWorkspaceState): ChartWorkspaceState {
  const { split, ...rest } = s;
  const charts: ChartPanelState[] = (split?.panels ?? [])
    .filter((p) => p && typeof p.symbol === 'string' && typeof p.resolution === 'string')
    .map((p) => ({ symbol: p.symbol, resolution: p.resolution }));
  return {
    ...rest,
    v: 2,
    ...(split
      ? { split: { ...(split.layout !== undefined ? { layout: split.layout } : {}) } }
      : {}),
    ...(charts.length ? { charts } : {}),
  };
}

/** Keep the v2 mirrors in place. The old fitTradeLines key was a default, never a choice. */
export function migrateWorkspaceState(
  s: ChartWorkspaceState,
  readability = false,
): ChartWorkspaceState {
  const state = s.v === 1 ? migrateSplit(s) : s;
  if (!readability || state.v >= DISPLAY_WORKSPACE_VERSION) return state;
  return {
    ...state,
    v: DISPLAY_WORKSPACE_VERSION,
    display: {
      fit: state.overlays?.tradeLinesFit === true ? 'all' : 'candles',
      strategyFilter: { ids: [...(state.overlays?.paperStrategies ?? [])] },
      ...state.display,
    },
  };
}

function record(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

/**
 * The page rebuilds its snapshot from signals. Keep fields it never captured, including
 * inside surviving scripts and studies. An optional key that the page previously captured
 * and now omits was deliberately cleared (e.g. Show all). Arrays belong to the new snapshot,
 * with metadata matched by stable id, or pane slot for the ordered charts array.
 */
function carryFields(saved: unknown, previous: unknown, next: unknown, field: string): unknown {
  if (Array.isArray(saved) && Array.isArray(next)) {
    const key =
      field === 'scripts'
        ? 'key'
        : field === 'indicators'
          ? 'uid'
          : field === 'compare'
            ? 'id'
            : null;
    if (!key && field !== 'charts') return next;
    const byId = (rows: unknown[], item: unknown, index: number) =>
      key && record(item) ? rows.find((row) => record(row) && row[key] === item[key]) : rows[index];
    return next.map((item, i) =>
      carryFields(
        byId(saved, item, i),
        Array.isArray(previous) ? byId(previous, item, i) : undefined,
        item,
        '',
      ),
    );
  }
  if (!record(saved) || !record(next)) return next;
  const before = record(previous) ? previous : {};
  const out = { ...saved, ...next };
  for (const key of Object.keys(before)) {
    if (Object.hasOwn(next, key)) continue;
    // Clearing the last visible option (e.g. a custom colour) can omit its
    // entire parent. Retain any sibling options owned by the newer client.
    if (record(saved[key]) && record(before[key])) {
      const extras = carryFields(saved[key], before[key], {}, key) as Record<string, unknown>;
      if (Object.keys(extras).length) {
        out[key] = extras;
        continue;
      }
    }
    delete out[key];
  }
  for (const [key, value] of Object.entries(next)) {
    if (Object.hasOwn(saved, key)) out[key] = carryFields(saved[key], before[key], value, key);
  }
  return out;
}

/** Merge at the persistence boundary so opaque fields never become page settings or undo steps. */
export function workspaceForSave(
  saved: ChartWorkspaceState | null,
  previous: ChartWorkspaceState | null,
  capture: ChartWorkspaceState,
): ChartWorkspaceState {
  if (!saved || saved.v < DISPLAY_WORKSPACE_VERSION) return capture;
  const state = carryFields(saved, previous, capture, '') as ChartWorkspaceState;
  state.v = Math.max(saved.v, capture.v);
  if (capture.v < DISPLAY_WORKSPACE_VERSION && Object.hasOwn(saved, 'display')) {
    state.display = saved.display;
  }
  return state;
}

/** A link group as a layout may hold it: 1 … 3, else 0 (not linked). */
export function linkGroupOf(raw: unknown): number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 3 ? raw : 0;
}

/** What linked charts follow, with the defaults for what a layout leaves out. */
export function restoredSync(raw: ChartSync | undefined, readability = false): ResolvedChartSync {
  return {
    symbol: raw?.symbol === true,
    interval: raw?.interval === true,
    crosshair: raw?.crosshair !== false,
    time: raw?.time !== false,
    ...(readability ? { drawings: raw?.drawings === true } : {}),
  };
}
