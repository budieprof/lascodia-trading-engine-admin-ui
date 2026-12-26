import { appStorage } from '@core/storage/app-storage';
import {
  linkGroupOf,
  restoredSync,
  migrateWorkspaceState,
  type ChartWorkspaceState,
} from './workspace-state';

const key = (layoutId: number) => 'lascodia.chart.stagedDisplay.v1.' + layoutId;
type Overlays = NonNullable<ChartWorkspaceState['overlays']>;
const mirrors = [
  'paperStrategies',
  'tradeLinesFit',
  'showPositions',
  'showOrders',
  'showClosedTrades',
] as const;
interface StagedDisplay {
  version: number;
  confirmed?: string;
  pendingLinks?: boolean;
  display: ChartWorkspaceState['display'];
  overlays: Pick<Overlays, (typeof mirrors)[number]>;
  layerGroups?: ChartWorkspaceState['layerGroups'];
  linking?: {
    sync: ChartWorkspaceState['sync'];
    link: number;
    charts: Pick<
      NonNullable<ChartWorkspaceState['charts']>[number],
      'symbol' | 'resolution' | 'link'
    >[];
  };
  sidePane?: NonNullable<ChartWorkspaceState['panel']>['sidePane'];
  trades?: NonNullable<ChartWorkspaceState['layerGroups']>['groups']['trades'];
}

function projection(state: ChartWorkspaceState, modes: boolean): Omit<StagedDisplay, 'version'> {
  return {
    display: state.display,
    overlays: Object.fromEntries(mirrors.map((k) => [k, state.overlays?.[k]])),
    ...(modes
      ? {
          layerGroups: state.layerGroups,
          sidePane: state.panel?.sidePane,
          linking: {
            sync: restoredSync(state.sync, true),
            link: linkGroupOf(state.link),
            charts: (state.charts ?? []).map(({ symbol, resolution, link }) => ({
              symbol,
              resolution,
              link: linkGroupOf(link),
            })),
          },
        }
      : {}),
    trades: state.layerGroups?.groups.trades,
  };
}

/** Activation advances the engine revision. Compare only the fields we
 * might reapply, including which charts the link switches refer to. */
export function displayBasis(state: ChartWorkspaceState): string | undefined {
  if (state.charts && (!Array.isArray(state.charts) || state.charts.some((c) => !c)))
    return undefined;
  return JSON.stringify([state.v, state.symbol, state.resolution, projection(state, true)]);
}

/** Keep only the display projection across layout switches. In particular, a
 * stale view, script or drawing can never be reinstated from this cache. */
export function stageDisplay(
  id: number,
  version: number,
  state: ChartWorkspaceState,
  modes = false,
  pendingLinks = false,
  confirmed?: string,
): void {
  const staged: StagedDisplay = {
    version,
    ...(pendingLinks ? { pendingLinks: true } : {}),
    ...(modes && confirmed ? { confirmed } : {}),
    ...projection(state, modes),
  };
  try {
    appStorage.setItem(key(id), JSON.stringify(staged));
  } catch {
    // The active workspace cache still holds the latest snapshot.
  }
}

export function forgetDisplay(id: number): void {
  try {
    appStorage.removeItem(key(id));
  } catch {
    // A pending link draft can only be offered for review against a newer revision.
  }
}

// Ignore implicit defaults and fields from future writers when deciding whether the
// operator has changed a group or sync switch.
export function linkSettings(state: ChartWorkspaceState): string {
  return JSON.stringify([
    linkGroupOf(state.link),
    restoredSync(state.sync, true),
    Array.isArray(state.charts) ? state.charts.map((chart) => linkGroupOf(chart?.link)) : [],
  ]);
}

export function stagedDisplay(
  id: number,
  version: number,
  server: ChartWorkspaceState,
  modes = false,
): { state: ChartWorkspaceState; version: number } | null {
  try {
    const raw = appStorage.getItem(key(id));
    if (!raw) return null;
    const saved = JSON.parse(raw) as StagedDisplay;
    const links = modes && saved.linking;
    const older = Number.isInteger(saved.version) && saved.version >= 0 && saved.version < version;
    const unchanged =
      older && modes && !!saved.confirmed && saved.confirmed === displayBasis(server);
    if (saved.version !== version && !unchanged && !(older && saved.pendingLinks && links))
      return null;
    if (!saved.overlays || (!saved.display && !links)) return null;
    const state = { ...migrateWorkspaceState(server, true) };
    if (links) {
      state.sync = { ...state.sync, ...restoredSync(links.sync, true) };
      state.link = linkGroupOf(links.link);
      state.charts = state.charts?.map((chart, i) => {
        const staged = links.charts?.[i];
        return staged && chart.symbol === staged.symbol && chart.resolution === staged.resolution
          ? { ...chart, link: linkGroupOf(staged.link) }
          : chart;
      });
    }
    // A newer remote revision always owns its contents. Offer only the outstanding
    // link choices on matching charts for conflict review, never a stale display.
    if (older && !unchanged) {
      if (linkSettings(state) !== linkSettings(server)) return { state, version: saved.version };
      // A second device has already saved this choice. Do not resurrect the draft
      // if a later revision changes groups again.
      forgetDisplay(id);
      return null;
    }
    const overlays = { ...state.overlays };
    for (const field of mirrors) {
      delete overlays[field];
      if (field in saved.overlays) Object.assign(overlays, { [field]: saved.overlays[field] });
    }
    const groups = { ...state.layerGroups?.groups };
    if (modes && saved.layerGroups) Object.assign(groups, saved.layerGroups.groups);
    if (saved.trades) groups.trades = saved.trades;
    else delete groups.trades;
    return {
      version,
      state: {
        ...state,
        display: saved.display,
        ...(modes && saved.sidePane ? { panel: { ...state.panel, sidePane: saved.sidePane } } : {}),
        overlays,
        ...(state.layerGroups || saved.trades || (modes && saved.layerGroups)
          ? { layerGroups: { v: 1, ...state.layerGroups, groups } }
          : {}),
      },
    };
  } catch {
    return null;
  }
}
