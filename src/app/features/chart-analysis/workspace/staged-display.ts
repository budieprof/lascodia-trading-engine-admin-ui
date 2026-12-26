import { appStorage } from '@core/storage/app-storage';
import { migrateWorkspaceState, type ChartWorkspaceState } from './workspace-state';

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
  display: ChartWorkspaceState['display'];
  overlays: Pick<Overlays, (typeof mirrors)[number]>;
  layerGroups?: ChartWorkspaceState['layerGroups'];
  sidePane?: NonNullable<ChartWorkspaceState['panel']>['sidePane'];
  trades?: NonNullable<ChartWorkspaceState['layerGroups']>['groups']['trades'];
}

/** Keep only the display projection across layout switches. In particular, a
 * stale view, script or drawing can never be reinstated from this cache. */
export function stageDisplay(
  id: number,
  version: number,
  state: ChartWorkspaceState,
  modes = false,
): void {
  const staged: StagedDisplay = {
    version,
    display: state.display,
    overlays: Object.fromEntries(mirrors.map((k) => [k, state.overlays?.[k]])),
    ...(modes ? { layerGroups: state.layerGroups, sidePane: state.panel?.sidePane } : {}),
    trades: state.layerGroups?.groups.trades,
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
    // A later revision cannot consume an older entry.
  }
}

export function stagedDisplay(
  id: number,
  version: number,
  server: ChartWorkspaceState,
  modes = false,
): ChartWorkspaceState | null {
  try {
    const raw = appStorage.getItem(key(id));
    if (!raw) return null;
    const saved = JSON.parse(raw) as StagedDisplay;
    if (saved.version !== version || !saved.overlays || !saved.display) return null;
    const state = migrateWorkspaceState(server, true);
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
      ...state,
      display: saved.display,
      ...(modes && saved.sidePane ? { panel: { ...state.panel, sidePane: saved.sidePane } } : {}),
      overlays,
      ...(state.layerGroups || saved.trades || (modes && saved.layerGroups)
        ? { layerGroups: { v: 1, ...state.layerGroups, groups } }
        : {}),
    };
  } catch {
    return null;
  }
}
