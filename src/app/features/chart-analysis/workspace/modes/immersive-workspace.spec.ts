import { afterEach, describe, expect, it } from 'vitest';

import {
  CHART_MIN_SHARE,
  DEFAULT_IMMERSIVE_SIZES,
  DOCK_MIN,
  IMMERSIVE_OFF,
  IMMERSIVE_SIZES_KEY,
  RAIL_MIN,
  enterImmersive,
  exitImmersive,
  fitSizes,
  identityChips,
  loadImmersiveSizes,
  resize,
  saveImmersiveSizes,
  toggleAdminDrawer,
  type ShellSnapshot,
} from './immersive-workspace';

const SHELL: ShellSnapshot = {
  sidebarCollapsed: false,
  fullscreen: false,
  watchlistOpen: true,
  sidePane: 'news',
  dockMode: 'docked',
};
const VIEW = { width: 1440, height: 900 };

describe('immersive workspace (C10)', () => {
  afterEach(() => localStorage.clear());

  it('folds the sidebar away and returns to exactly the shell before, in one action', () => {
    const { state, shell } = enterImmersive(IMMERSIVE_OFF, SHELL);
    expect(state.on).toBe(true);
    expect(shell).toEqual({ ...SHELL, sidebarCollapsed: true });
    const changed = { ...shell, watchlistOpen: false, dockMode: 'max' as const };
    const back = exitImmersive(state, changed);
    expect(back.state).toEqual(IMMERSIVE_OFF);
    expect(back.shell).toEqual(SHELL);
  });

  it('entering twice keeps the first return point; leaving when not immersive changes nothing', () => {
    const first = enterImmersive(IMMERSIVE_OFF, SHELL);
    const again = enterImmersive(first.state, { ...first.shell, sidePane: 'none' });
    expect(exitImmersive(again.state, again.shell).shell).toEqual(SHELL);
    const other = { ...SHELL, fullscreen: true };
    expect(exitImmersive(IMMERSIVE_OFF, other).shell).toBe(other);
  });

  it('opens the administration drawer only while immersive', () => {
    expect(toggleAdminDrawer(IMMERSIVE_OFF)).toBe(IMMERSIVE_OFF);
    const { state } = enterImmersive(IMMERSIVE_OFF, SHELL);
    expect(toggleAdminDrawer(state).adminDrawerOpen).toBe(true);
    expect(toggleAdminDrawer(state, false).adminDrawerOpen).toBe(false);
  });

  it('keeps every rail and the dock within bounds, the chart its share', () => {
    const big = fitSizes({ leftRail: 5000, rightRail: 5000, dock: 5000 }, VIEW);
    expect(big.leftRail + big.rightRail).toBeLessThanOrEqual(
      VIEW.width * (1 - CHART_MIN_SHARE) + 1,
    );
    expect(big.dock).toBeLessThanOrEqual(VIEW.height * (1 - CHART_MIN_SHARE) + 1);
    const small = fitSizes({ leftRail: 0, rightRail: -5, dock: Number.NaN }, VIEW);
    expect(small).toEqual({ leftRail: RAIL_MIN.left, rightRail: RAIL_MIN.right, dock: DOCK_MIN });
    expect(resize(DEFAULT_IMMERSIVE_SIZES, 'dock', 40, VIEW).dock).toBe(
      DEFAULT_IMMERSIVE_SIZES.dock + 40,
    );
  });

  it('remembers sizes in this browser only, defaults for anything malformed', () => {
    expect(loadImmersiveSizes()).toEqual(DEFAULT_IMMERSIVE_SIZES);
    saveImmersiveSizes({ leftRail: 50, rightRail: 400, dock: 260 });
    expect(loadImmersiveSizes()).toEqual({ leftRail: 50, rightRail: 400, dock: 260 });
    localStorage.setItem(IMMERSIVE_SIZES_KEY, '{"leftRail":"wide","dock":-1}');
    expect(loadImmersiveSizes()).toEqual(DEFAULT_IMMERSIVE_SIZES);
  });

  it('always says the account and the mode, in words', () => {
    expect(
      identityChips({
        account: { name: 'Exness Real9', type: 'Real' },
        mode: { name: 'Trading', modified: true },
      }),
    ).toEqual([
      { key: 'account', text: 'Account Exness Real9 (Real)', tone: 'neutral' },
      { key: 'mode', text: 'Mode Trading · modified', tone: 'neutral' },
    ]);
    const none = identityChips({
      account: null,
      accountMissing: 'could not be read',
      mode: null,
      replayAt: '12 Dec 14:00',
    });
    expect(none.map((c) => c.text)).toEqual([
      'Account could not be read',
      'No mode',
      'Bar Replay at 12 Dec 14:00 · not live',
    ]);
    expect(none[0].tone).toBe('warn');
  });
});
