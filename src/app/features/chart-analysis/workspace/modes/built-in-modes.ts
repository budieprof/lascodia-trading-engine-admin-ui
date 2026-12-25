import type { DensityChoice } from '../../display/display-state';
import { MARK_SOURCES, type MarkSource } from '../../display/mark-model';
import {
  DEFAULT_LAYER_GROUPS,
  type LayerGroupId,
  type LayerGroupState,
} from '../../overlays/layer-groups';
import {
  defaultDensity,
  withExposureFloor,
  type BuiltInModeId,
  type ChartMode,
  type ModeBundle,
  type ModeDisplay,
} from './chart-mode';

/**
 * The six named modes of roadmap §3. Each is only a bundle of display preferences (chart-mode.ts). The roadmap's
 * companion panes that are not side panes (object tree, Strategy Tester, Pine tools, depth ladder) are opened where
 * they live today; a mode does not open the dock.
 */
function bundle(spec: {
  density?: Partial<Record<MarkSource, DensityChoice>>;
  fade?: boolean;
  fit?: ModeDisplay['fit'];
  stripCollapsed?: boolean;
  groups?: Partial<Record<LayerGroupId, LayerGroupState>>;
  sidePane?: ModeBundle['sidePane'];
}): ModeBundle {
  const density = {} as Record<MarkSource, DensityChoice>;
  for (const s of MARK_SOURCES) density[s] = spec.density?.[s] ?? defaultDensity(s);
  return withExposureFloor({
    display: {
      density,
      fade: spec.fade ?? true,
      fit: spec.fit ?? 'candles',
      exposureStripCollapsed: spec.stripCollapsed ?? false,
    },
    layerGroups: { ...DEFAULT_LAYER_GROUPS, ...spec.groups },
    sidePane: spec.sidePane ?? 'none',
  });
}

const HIDDEN: LayerGroupState = { visible: false, opacity: 1 };
const FAINT: LayerGroupState = { visible: true, opacity: 0.6 };

export const BUILT_IN_MODES: Readonly<Record<BuiltInModeId, ChartMode>> = {
  clean: {
    id: 'clean',
    name: 'Clean',
    summary: 'Candles and current price; trades as markers; exposure summary stays on one line',
    builtIn: true,
    bundle: bundle({
      density: {
        account: 'markers',
        external: 'markers',
        paper: 'markers',
        closed: 'markers',
        timeline: 'markers',
        replay: 'markers',
        events: 'markers',
      },
      stripCollapsed: true,
      groups: { structure: HIDDEN, profiles: HIDDEN, flow: HIDDEN, events: HIDDEN },
    }),
  },
  technical: {
    id: 'technical',
    name: 'Technical',
    summary: 'Indicators, drawings, market structure and profiles; data window beside the chart',
    builtIn: true,
    bundle: bundle({
      density: {
        paper: 'compact',
        closed: 'compact',
        timeline: 'compact',
        replay: 'compact',
        events: 'markers',
      },
      groups: { flow: HIDDEN },
      sidePane: 'datawindow',
    }),
  },
  trading: {
    id: 'trading',
    name: 'Trading',
    summary:
      'Account positions, pending orders and protections in full; the scale includes active orders',
    builtIn: true,
    bundle: bundle({
      density: {
        account: 'full',
        external: 'full',
        paper: 'markers',
        closed: 'markers',
        timeline: 'off',
        replay: 'off',
        events: 'markers',
      },
      fit: 'orders',
      groups: { structure: HIDDEN, profiles: HIDDEN, flow: HIDDEN, events: FAINT },
      sidePane: 'details',
    }),
  },
  strategy: {
    id: 'strategy',
    name: 'Strategy',
    summary:
      'Signals, entries and exits of the strategy in full; the scale fits every visible layer',
    builtIn: true,
    bundle: bundle({
      density: { paper: 'full', closed: 'compact', timeline: 'full', events: 'markers' },
      fit: 'all',
      groups: { structure: HIDDEN, profiles: HIDDEN, flow: HIDDEN },
      sidePane: 'datawindow',
    }),
  },
  research: {
    id: 'research',
    name: 'Research',
    summary: 'Structure, profiles and events for reading a range; news beside the chart',
    builtIn: true,
    bundle: bundle({ groups: { flow: HIDDEN }, sidePane: 'news' }),
  },
  orderflow: {
    id: 'orderflow',
    name: 'Order Flow',
    summary: 'Footprint, volume profile and liquidity layers; trades as markers',
    builtIn: true,
    bundle: bundle({
      density: {
        paper: 'markers',
        closed: 'markers',
        timeline: 'markers',
        replay: 'markers',
        events: 'markers',
      },
      groups: { structure: HIDDEN, events: FAINT },
    }),
  },
};
