import type { DensityChoice, DisplayState, FitMode } from '../../display/display-state';
import { MARK_SOURCES, type MarkSource } from '../../display/mark-model';
import {
  DEFAULT_LAYER_GROUPS,
  LAYER_GROUPS,
  restoreLayerGroups,
  type LayerGroupId,
  type LayerGroupsState,
  type PersistedLayerGroups,
} from '../../overlays/layer-groups';
import type { ChartSidePane } from '../../pages/chart-analysis-page/chart-news-pane';

/**
 * C09 · a chart mode (roadmap §3, plan §7): a NAMED BUNDLE of display preferences — the P0 `display` state's density,
 * fading, fit and exposure-strip choice, the five layer groups and the side pane. Nothing else.
 *
 * A mode applies display preferences only. It never changes a record, a price, Pine output, the account, execution
 * permission, live or paper routing, strategy inputs or risk policy. It never carries a strategy filter (that is a
 * record selection the operator made, and its account scope could hide exposure), nor the per-script fade opt-ins
 * (those name the layout's own scripts).
 *
 * The exposure floor (plan D-CH5) holds in every mode: account and external density never below Markers, and the
 * Trades layer group (position and pending-order lines) always shown, at no less than {@link TRADES_MIN_OPACITY}.
 * {@link withExposureFloor} enforces it on every bundle this module builds, reads or applies.
 */

/** The bundle's display part: the P0 display state without the strategy filter. */
export interface ModeDisplay {
  /** One choice per mark source; a source the bundle leaves out reads as its default. */
  density: Record<MarkSource, DensityChoice>;
  fade: boolean;
  fit: FitMode;
  exposureStripCollapsed: boolean;
}

export interface ModeBundle {
  display: ModeDisplay;
  layerGroups: LayerGroupsState;
  sidePane: ChartSidePane;
}

/** The part of the page's state a mode reads and writes. */
export interface ModeTarget {
  display: DisplayState;
  layerGroups: LayerGroupsState;
  sidePane: ChartSidePane;
}

export const BUILT_IN_MODE_IDS = [
  'clean',
  'technical',
  'trading',
  'strategy',
  'research',
  'orderflow',
] as const;
export type BuiltInModeId = (typeof BUILT_IN_MODE_IDS)[number];

export interface ChartMode {
  /** A built-in id, or `u_…` for a mode the operator made. */
  id: string;
  name: string;
  /** What the mode is for, one line (the picker's description). */
  summary: string;
  builtIn: boolean;
  /** A user mode made from another: the built-in it started from, for "Reset". */
  baseId?: BuiltInModeId;
  bundle: ModeBundle;
}

/** The Trades group never fades further than this in a mode: a faded position line is easy to miss. */
export const TRADES_MIN_OPACITY = 0.6;
const EXPOSURE_SOURCES: readonly MarkSource[] = ['account', 'external'];
const SIDE_PANES: readonly ChartSidePane[] = ['none', 'details', 'news', 'calendar', 'datawindow'];
const DENSITY_CHOICES: readonly DensityChoice[] = ['off', 'markers', 'compact', 'full', 'auto'];
const FIT_MODES: readonly FitMode[] = ['candles', 'orders', 'all'];

/** The density a source has when nothing chose one (`density.ts`): exposure Full, the rest Auto. */
export function defaultDensity(source: MarkSource): DensityChoice {
  return EXPOSURE_SOURCES.includes(source) ? 'full' : 'auto';
}

/** The plan's exposure floor on a bundle. Returns the same object when it already holds. */
export function withExposureFloor(bundle: ModeBundle): ModeBundle {
  const density = { ...bundle.display.density };
  let changed = false;
  for (const s of EXPOSURE_SOURCES) {
    if (density[s] === 'off') {
      density[s] = 'markers';
      changed = true;
    }
  }
  const trades = bundle.layerGroups.trades;
  const tradesOk = trades.visible && trades.opacity >= TRADES_MIN_OPACITY;
  if (!changed && tradesOk) return bundle;
  return {
    ...bundle,
    display: { ...bundle.display, density },
    layerGroups: tradesOk
      ? bundle.layerGroups
      : {
          ...bundle.layerGroups,
          trades: { visible: true, opacity: Math.max(trades.opacity, TRADES_MIN_OPACITY) },
        },
  };
}

/** The current state read as a bundle: what "Save as mode" keeps, and what a mode is compared with. */
export function captureMode(target: ModeTarget): ModeBundle {
  const d = target.display;
  const density = {} as Record<MarkSource, DensityChoice>;
  for (const s of MARK_SOURCES) density[s] = d.density?.[s] ?? defaultDensity(s);
  return {
    display: {
      density,
      fade: d.fade?.on !== false,
      fit: d.fit ?? 'candles',
      exposureStripCollapsed: d.exposureStrip?.collapsed === true,
    },
    layerGroups: target.layerGroups,
    sidePane: target.sidePane,
  };
}

/**
 * The page's state with a mode applied. Only the mode's keys change: the strategy filter and the per-script fade
 * opt-ins stay as they are; a source at its default density is written sparse (left out), as P0 writes it.
 */
export function applyMode(target: ModeTarget, mode: Pick<ChartMode, 'bundle'>): ModeTarget {
  const b = withExposureFloor(mode.bundle);
  const density: Partial<Record<MarkSource, DensityChoice>> = {};
  for (const s of MARK_SOURCES) {
    const choice = b.display.density[s] ?? defaultDensity(s);
    if (choice !== defaultDensity(s)) density[s] = choice;
  }
  const { density: _d, fade: oldFade, fit: _f, exposureStrip: _e, ...rest } = target.display;
  const display: DisplayState = {
    ...rest,
    ...(Object.keys(density).length ? { density } : {}),
    fade: { ...oldFade, on: b.display.fade },
    fit: b.display.fit,
    exposureStrip: { collapsed: b.display.exposureStripCollapsed },
  };
  return { display, layerGroups: b.layerGroups, sidePane: b.sidePane };
}

export type ModeDifferenceKey =
  `density.${MarkSource}` | 'fade' | 'fit' | 'exposureStrip' | `group.${LayerGroupId}` | 'sidePane';

/** One way the chart now differs from its mode, in words (the "modified" list). */
export interface ModeDifference {
  key: ModeDifferenceKey;
  label: string;
  /** What the mode says. */
  mode: string;
  /** What the chart shows now. */
  current: string;
}

const SOURCE_LABEL: Record<MarkSource, string> = {
  account: 'Account trades',
  external: 'External positions',
  paper: 'Paper trades',
  closed: 'Closed trades',
  timeline: 'Strategy timeline',
  replay: 'Replay fills',
  events: 'Economic events',
};
const DENSITY_LABEL: Record<DensityChoice, string> = {
  off: 'Off',
  markers: 'Markers',
  compact: 'Compact',
  full: 'Full',
  auto: 'Auto',
};
const FIT_LABEL: Record<FitMode, string> = {
  candles: 'Fit visible candles',
  orders: 'Include active orders',
  all: 'Fit all visible layers',
};
export const SIDE_PANE_LABEL: Record<ChartSidePane, string> = {
  none: 'Closed',
  details: 'Symbol details',
  news: 'News',
  calendar: 'Economic calendar',
  datawindow: 'Data window',
};

function groupWords(g: { visible: boolean; opacity: number }): string {
  return g.visible ? `Shown at ${Math.round(g.opacity * 100)}%` : 'Hidden';
}

/** Every way the chart differs from the mode, in a fixed order. Empty: the chart is exactly the mode. */
export function diffMode(target: ModeTarget, mode: Pick<ChartMode, 'bundle'>): ModeDifference[] {
  const want = withExposureFloor(mode.bundle);
  const have = captureMode(target);
  const out: ModeDifference[] = [];
  for (const s of MARK_SOURCES) {
    const m = want.display.density[s] ?? defaultDensity(s);
    const c = have.display.density[s];
    if (m !== c)
      out.push({
        key: `density.${s}`,
        label: `${SOURCE_LABEL[s]} density`,
        mode: DENSITY_LABEL[m],
        current: DENSITY_LABEL[c],
      });
  }
  if (want.display.fade !== have.display.fade)
    out.push({
      key: 'fade',
      label: 'Fade older trades',
      mode: want.display.fade ? 'On' : 'Off',
      current: have.display.fade ? 'On' : 'Off',
    });
  if (want.display.fit !== have.display.fit)
    out.push({
      key: 'fit',
      label: 'Price scale fit',
      mode: FIT_LABEL[want.display.fit],
      current: FIT_LABEL[have.display.fit],
    });
  if (want.display.exposureStripCollapsed !== have.display.exposureStripCollapsed)
    out.push({
      key: 'exposureStrip',
      label: 'Exposure strip',
      mode: want.display.exposureStripCollapsed ? 'One-line summary' : 'Expanded',
      current: have.display.exposureStripCollapsed ? 'One-line summary' : 'Expanded',
    });
  for (const { id, label } of LAYER_GROUPS) {
    const m = want.layerGroups[id];
    const c = have.layerGroups[id];
    if (m.visible !== c.visible || (m.visible && m.opacity !== c.opacity))
      out.push({
        key: `group.${id}`,
        label: `${label} layers`,
        mode: groupWords(m),
        current: groupWords(c),
      });
  }
  if (want.sidePane !== have.sidePane)
    out.push({
      key: 'sidePane',
      label: 'Side pane',
      mode: SIDE_PANE_LABEL[want.sidePane],
      current: SIDE_PANE_LABEL[have.sidePane],
    });
  return out;
}

export function isModeModified(target: ModeTarget, mode: Pick<ChartMode, 'bundle'>): boolean {
  return diffMode(target, mode).length > 0;
}

// ── Persistence ─────────────────────────────────────────────────────────────

/** A bundle as stored (synced preference): plain JSON, layer groups in their saved shape. */
export interface PersistedModeBundle {
  display: {
    density?: Partial<Record<MarkSource, DensityChoice>>;
    fade?: boolean;
    fit?: FitMode;
    exposureStripCollapsed?: boolean;
  };
  layerGroups?: PersistedLayerGroups;
  sidePane?: ChartSidePane;
}

export function persistBundle(b: ModeBundle): PersistedModeBundle {
  const groups: PersistedLayerGroups['groups'] = {};
  for (const { id } of LAYER_GROUPS)
    groups[id] = { visible: b.layerGroups[id].visible, opacity: b.layerGroups[id].opacity };
  return {
    display: {
      density: { ...b.display.density },
      fade: b.display.fade,
      fit: b.display.fit,
      exposureStripCollapsed: b.display.exposureStripCollapsed,
    },
    layerGroups: { v: 1, groups },
    sidePane: b.sidePane,
  };
}

/**
 * A stored bundle back, defaults for whatever is missing or malformed, the exposure floor applied — a bundle edited
 * by hand or by a newer build can never hide exposure here.
 */
export function restoreBundle(raw: unknown): ModeBundle {
  const r: Partial<PersistedModeBundle> =
    raw && typeof raw === 'object' ? (raw as Partial<PersistedModeBundle>) : {};
  const d: PersistedModeBundle['display'] =
    r.display && typeof r.display === 'object' ? r.display : {};
  const density = {} as Record<MarkSource, DensityChoice>;
  for (const s of MARK_SOURCES) {
    const v = d.density?.[s];
    density[s] = DENSITY_CHOICES.includes(v as DensityChoice)
      ? (v as DensityChoice)
      : defaultDensity(s);
  }
  return withExposureFloor({
    display: {
      density,
      fade: d.fade !== false,
      fit: FIT_MODES.includes(d.fit as FitMode) ? (d.fit as FitMode) : 'candles',
      exposureStripCollapsed: d.exposureStripCollapsed === true,
    },
    layerGroups: r.layerGroups ? restoreLayerGroups(r.layerGroups) : DEFAULT_LAYER_GROUPS,
    sidePane: SIDE_PANES.includes(r.sidePane as ChartSidePane)
      ? (r.sidePane as ChartSidePane)
      : 'none',
  });
}

export function sameBundle(a: ModeBundle, b: ModeBundle): boolean {
  return JSON.stringify(persistBundle(a)) === JSON.stringify(persistBundle(b));
}
