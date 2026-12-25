import { describe, expect, it } from 'vitest';

import { DEFAULT_LAYER_GROUPS } from '../../overlays/layer-groups';
import { MARK_SOURCES } from '../../display/mark-model';
import { BUILT_IN_MODES } from './built-in-modes';
import {
  BUILT_IN_MODE_IDS,
  TRADES_MIN_OPACITY,
  applyMode,
  captureMode,
  diffMode,
  isModeModified,
  persistBundle,
  restoreBundle,
  sameBundle,
  withExposureFloor,
  type ModeBundle,
  type ModeTarget,
} from './chart-mode';

const PLAIN: ModeTarget = { display: {}, layerGroups: DEFAULT_LAYER_GROUPS, sidePane: 'none' };

describe('chart modes (C09)', () => {
  it('captures the defaults when nothing is chosen: exposure Full, the rest Auto', () => {
    const b = captureMode(PLAIN);
    expect(b.display.density.account).toBe('full');
    expect(b.display.density.external).toBe('full');
    expect(b.display.density.paper).toBe('auto');
    expect(b.display).toMatchObject({ fade: true, fit: 'candles', exposureStripCollapsed: false });
  });

  it('applies a mode and then reads as exactly that mode', () => {
    for (const id of BUILT_IN_MODE_IDS) {
      const after = applyMode(PLAIN, BUILT_IN_MODES[id]);
      expect(diffMode(after, BUILT_IN_MODES[id])).toEqual([]);
      expect(isModeModified(after, BUILT_IN_MODES[id])).toBe(false);
    }
  });

  it('keeps the strategy filter and per-script fade opt-ins: a mode never selects records', () => {
    const target: ModeTarget = {
      ...PLAIN,
      display: {
        strategyFilter: { ids: [7, 9], scope: { paper: true } },
        fade: { on: false, scripts: ['mine:1'] },
      },
    };
    const after = applyMode(target, BUILT_IN_MODES.trading);
    expect(after.display.strategyFilter).toEqual({ ids: [7, 9], scope: { paper: true } });
    expect(after.display.fade).toEqual({ on: true, scripts: ['mine:1'] });
  });

  it('writes density sparse, as P0 does: a source at its default is left out', () => {
    const after = applyMode(PLAIN, BUILT_IN_MODES.research);
    expect(after.display.density).toBeUndefined();
    const trading = applyMode(PLAIN, BUILT_IN_MODES.trading);
    expect(trading.display.density).not.toHaveProperty('account');
    expect(trading.display.density?.timeline).toBe('off');
  });

  it('lists every difference in words, and flags the chart as modified', () => {
    const after = applyMode(PLAIN, BUILT_IN_MODES.clean);
    const changed: ModeTarget = {
      ...after,
      sidePane: 'news',
      layerGroups: { ...after.layerGroups, structure: { visible: true, opacity: 0.5 } },
      display: { ...after.display, fit: 'all' },
    };
    const diff = diffMode(changed, BUILT_IN_MODES.clean);
    expect(diff.map((d) => d.key)).toEqual(['fit', 'group.structure', 'sidePane']);
    expect(diff[0]).toMatchObject({
      mode: 'Fit visible candles',
      current: 'Fit all visible layers',
    });
    expect(diff[1]).toMatchObject({ mode: 'Hidden', current: 'Shown at 50%' });
    expect(diff[2]).toMatchObject({ label: 'Side pane', mode: 'Closed', current: 'News' });
    expect(isModeModified(changed, BUILT_IN_MODES.clean)).toBe(true);
  });

  it('ignores the opacity of a hidden group (both read "Hidden")', () => {
    const after = applyMode(PLAIN, BUILT_IN_MODES.clean);
    const changed = {
      ...after,
      layerGroups: { ...after.layerGroups, flow: { visible: false, opacity: 0.3 } },
    };
    expect(diffMode(changed, BUILT_IN_MODES.clean)).toEqual([]);
  });

  describe('exposure floor (D-CH5)', () => {
    const hiding: ModeBundle = {
      ...captureMode(PLAIN),
      display: {
        ...captureMode(PLAIN).display,
        density: Object.fromEntries(
          MARK_SOURCES.map((s) => [s, 'off']),
        ) as ModeBundle['display']['density'],
      },
      layerGroups: { ...DEFAULT_LAYER_GROUPS, trades: { visible: false, opacity: 0.1 } },
    };

    it('never lets a bundle hide account or external exposure or the Trades group', () => {
      const b = withExposureFloor(hiding);
      expect(b.display.density.account).toBe('markers');
      expect(b.display.density.external).toBe('markers');
      expect(b.display.density.paper).toBe('off');
      expect(b.layerGroups.trades).toEqual({ visible: true, opacity: TRADES_MIN_OPACITY });
    });

    it('applying such a bundle still shows exposure', () => {
      const after = applyMode(PLAIN, { bundle: hiding });
      expect(after.display.density?.account).toBe('markers');
      expect(after.layerGroups.trades.visible).toBe(true);
    });

    it('holds in every built-in mode', () => {
      for (const id of BUILT_IN_MODE_IDS) {
        const b = BUILT_IN_MODES[id].bundle;
        expect(b.display.density.account).not.toBe('off');
        expect(b.display.density.external).not.toBe('off');
        expect(b.layerGroups.trades.visible).toBe(true);
        expect(b.layerGroups.trades.opacity).toBeGreaterThanOrEqual(TRADES_MIN_OPACITY);
        expect(withExposureFloor(b)).toBe(b);
      }
    });

    it('is applied when a stored bundle is read back', () => {
      const b = restoreBundle(persistBundle(hiding));
      expect(b.display.density.account).toBe('markers');
      expect(b.layerGroups.trades.visible).toBe(true);
    });
  });

  it('round-trips a bundle and reads garbage as the defaults', () => {
    const b = BUILT_IN_MODES.trading.bundle;
    expect(sameBundle(restoreBundle(JSON.parse(JSON.stringify(persistBundle(b)))), b)).toBe(true);
    const junk = restoreBundle({
      display: { density: { paper: 'loud' }, fit: 'x' },
      sidePane: 'nope',
    });
    expect(junk.display.density.paper).toBe('auto');
    expect(junk.display.fit).toBe('candles');
    expect(junk.sidePane).toBe('none');
    expect(restoreBundle(null).layerGroups).toEqual(DEFAULT_LAYER_GROUPS);
  });

  it('gives each built-in a name and a one-line summary', () => {
    expect(BUILT_IN_MODE_IDS.map((id) => BUILT_IN_MODES[id].name)).toEqual([
      'Clean',
      'Technical',
      'Trading',
      'Strategy',
      'Research',
      'Order Flow',
    ]);
    for (const id of BUILT_IN_MODE_IDS)
      expect(BUILT_IN_MODES[id].summary.length).toBeGreaterThan(10);
  });
});
