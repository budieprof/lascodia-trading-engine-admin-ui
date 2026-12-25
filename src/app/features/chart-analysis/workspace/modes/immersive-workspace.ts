import { appStorage } from '@core/storage/app-storage';

import type { ChartSidePane } from '../../pages/chart-analysis-page/chart-news-pane';
import type { DockMode } from '../../pages/chart-analysis-page/dock-layout';

/**
 * C10 · the immersive trading workspace, as a model. It extends today's fullscreen and sidebar collapse into a
 * chart-first shell: the console's navigation folds into a drawer, the side rails and the bottom dock are resizable,
 * one action returns to exactly the shell the operator left, and the account and mode stay on screen all the while.
 *
 * Only the SHELL changes. Entering or leaving never touches the layout, the dock's contents (the Pine editor buffer is
 * the dock's, not the shell's) or any record. Rail and dock sizes belong to the screen: they stay in this browser
 * ({@link IMMERSIVE_SIZES_KEY}) and never go to the engine — the same rule as `device-sizes.ts`.
 */
export interface ShellSnapshot {
  /** The console's sidebar. */
  sidebarCollapsed: boolean;
  fullscreen: boolean;
  watchlistOpen: boolean;
  sidePane: ChartSidePane;
  dockMode: DockMode;
}

export interface ImmersiveState {
  on: boolean;
  /** The console's navigation, folded into a drawer while immersive. */
  adminDrawerOpen: boolean;
  /** The shell to return to; null while not immersive. */
  before: ShellSnapshot | null;
}

export const IMMERSIVE_OFF: ImmersiveState = { on: false, adminDrawerOpen: false, before: null };

/** Enter: the sidebar folds away, the rest of the shell is kept as it was. Entering twice keeps the first return point. */
export function enterImmersive(
  state: ImmersiveState,
  shell: ShellSnapshot,
): { state: ImmersiveState; shell: ShellSnapshot } {
  const before = state.on && state.before ? state.before : shell;
  return {
    state: { on: true, adminDrawerOpen: false, before },
    shell: { ...shell, sidebarCollapsed: true },
  };
}

/** The one-action return: exactly the shell before entering (or the current one when not immersive). */
export function exitImmersive(
  state: ImmersiveState,
  shell: ShellSnapshot,
): { state: ImmersiveState; shell: ShellSnapshot } {
  return { state: IMMERSIVE_OFF, shell: state.on && state.before ? state.before : shell };
}

export function toggleAdminDrawer(state: ImmersiveState, open?: boolean): ImmersiveState {
  if (!state.on) return state;
  return { ...state, adminDrawerOpen: open ?? !state.adminDrawerOpen };
}

// ── Sizes (device-local) ─────────────────────────────────────────────────────

export const IMMERSIVE_SIZES_KEY = 'lascodia.chart.immersiveSizes.v1';

export interface ImmersiveSizes {
  /** The drawing / tools rail, px. */
  leftRail: number;
  /** The watchlist / side pane rail, px. */
  rightRail: number;
  /** The bottom dock, px. */
  dock: number;
}

export const DEFAULT_IMMERSIVE_SIZES: ImmersiveSizes = { leftRail: 44, rightRail: 320, dock: 300 };
export const RAIL_MIN = { left: 36, right: 220 } as const;
export const DOCK_MIN = 120;
/** The chart keeps at least this share of the screen: a rail or dock can never bury it. */
export const CHART_MIN_SHARE = 0.4;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.round(Math.max(Math.min(v, max), Math.min(min, max)));
}

/** Sizes that fit the screen: each at least its minimum, and both rails together leaving the chart its share. */
export function fitSizes(
  s: ImmersiveSizes,
  viewport: { width: number; height: number },
): ImmersiveSizes {
  const railRoom = Math.max(0, viewport.width * (1 - CHART_MIN_SHARE));
  const leftRail = clamp(s.leftRail, RAIL_MIN.left, Math.max(RAIL_MIN.left, railRoom / 4));
  const rightRail = clamp(s.rightRail, RAIL_MIN.right, Math.max(0, railRoom - leftRail));
  const dock = clamp(s.dock, DOCK_MIN, viewport.height * (1 - CHART_MIN_SHARE));
  return { leftRail, rightRail, dock };
}

/** One rail or the dock dragged by `delta` px. */
export function resize(
  s: ImmersiveSizes,
  part: keyof ImmersiveSizes,
  delta: number,
  viewport: { width: number; height: number },
): ImmersiveSizes {
  return fitSizes({ ...s, [part]: s[part] + delta }, viewport);
}

export function loadImmersiveSizes(): ImmersiveSizes {
  try {
    const raw = JSON.parse(
      appStorage.getItem(IMMERSIVE_SIZES_KEY) ?? 'null',
    ) as Partial<ImmersiveSizes> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT_IMMERSIVE_SIZES;
    const num = (v: unknown, d: number) =>
      typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d;
    return {
      leftRail: num(raw.leftRail, DEFAULT_IMMERSIVE_SIZES.leftRail),
      rightRail: num(raw.rightRail, DEFAULT_IMMERSIVE_SIZES.rightRail),
      dock: num(raw.dock, DEFAULT_IMMERSIVE_SIZES.dock),
    };
  } catch {
    return DEFAULT_IMMERSIVE_SIZES;
  }
}

export function saveImmersiveSizes(s: ImmersiveSizes): void {
  try {
    appStorage.setItem(IMMERSIVE_SIZES_KEY, JSON.stringify(s));
  } catch {
    // Not remembered on this device.
  }
}

// ── What must stay on screen ─────────────────────────────────────────────────

export interface IdentityInput {
  /** The account in scope, as the header names it; null when none is selected or it could not be read. */
  account: { name: string; type: string | null } | null;
  /** Why there is no account, when there is none: "none selected", "could not be read". */
  accountMissing?: string;
  mode: { name: string; modified: boolean } | null;
  /** In Bar Replay: the head's time as the chart prints it. */
  replayAt?: string | null;
  focusLabel?: string | null;
}

export interface IdentityChip {
  key: 'account' | 'mode' | 'replay' | 'focus';
  text: string;
  tone: 'neutral' | 'warn';
}

/**
 * The account and mode, always in words, for the immersive shell's top strip. An unknown account is said ("Account
 * none selected"), never left blank; a modified mode says so; replay says it is not live.
 */
export function identityChips(i: IdentityInput): IdentityChip[] {
  const chips: IdentityChip[] = [];
  chips.push(
    i.account
      ? {
          key: 'account',
          text: `Account ${i.account.name}${i.account.type ? ` (${i.account.type})` : ''}`,
          tone: 'neutral',
        }
      : { key: 'account', text: `Account ${i.accountMissing ?? 'none selected'}`, tone: 'warn' },
  );
  chips.push({
    key: 'mode',
    text: i.mode ? `Mode ${i.mode.name}${i.mode.modified ? ' · modified' : ''}` : 'No mode',
    tone: 'neutral',
  });
  if (i.replayAt)
    chips.push({ key: 'replay', text: `Bar Replay at ${i.replayAt} · not live`, tone: 'warn' });
  if (i.focusLabel) chips.push({ key: 'focus', text: i.focusLabel, tone: 'neutral' });
  return chips;
}
