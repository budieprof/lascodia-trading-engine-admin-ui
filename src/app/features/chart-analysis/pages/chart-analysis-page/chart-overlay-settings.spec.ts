import { describe, expect, it } from 'vitest';

import { DEFAULT_ORDER_FLOW } from '../../orderflow/orderflow.types';
import { DEFAULT_LAYER_GROUPS } from '../../overlays/layer-groups';
import { ChartOverlaySettings } from './chart-overlay-settings';

// US02b: the overlay settings moved out of the page. Their defaults are the page's old field initialisers, and the
// multibook pick keeps its rules (save → restore is pinned in chart-analysis-page.overlays-persist.spec).

describe('ChartOverlaySettings', () => {
  it('starts at the chart’s defaults', () => {
    const o = new ChartOverlaySettings();
    expect(o.snapshot()).toEqual({
      showPositions: false,
      showOrders: false,
      showOverlays: false,
      showVolumeProfile: false,
      volumeProfileMode: 'visible',
      showSupportResistance: false,
      showStructure: false,
      showEvents: true,
      minEventImpact: 'Medium',
      showBlackout: true,
      showClosedTrades: false,
      tradeLinesFit: false,
      showWatches: true,
      vpNakedPocs: false,
      vpDeveloping: false,
      orderFlow: DEFAULT_ORDER_FLOW,
    });
    expect(o.layerGroups()).toBe(DEFAULT_LAYER_GROUPS);
    expect(o.anyTradeOverlay()).toBe(false);
  });

  it('trade lines stay out of the price fit unless chosen under the new key (2026-11-29)', () => {
    const o = new ChartOverlaySettings();
    // a layout saved before the flip stored the old default — not a choice
    o.restore({ fitTradeLines: true }, undefined);
    expect(o.fitTradeLines()).toBe(false);
    o.restore({ tradeLinesFit: true }, undefined);
    expect(o.fitTradeLines()).toBe(true);
    expect(o.snapshot().tradeLinesFit).toBe(true);
    o.restore({}, undefined);
    expect(o.fitTradeLines()).toBe(false);
  });

  it('order-flow edits are clamped as before; a consolidated subset says which sources are in', () => {
    const o = new ChartOverlaySettings();
    o.setHeatmapOpacity(3);
    expect(o.orderFlow().heatmapOpacity).toBe(1);
    o.toggleOrderFlow('cvd');
    expect(o.orderFlow().cvd).toBe(true);
    o.setOrderFlowSource('');
    expect(o.orderFlow().sourceId).toBeNull();
    expect(o.consolidatedHas('any')).toBe(true);
    o.setOrderFlowSource('consolidated:a,b');
    expect(o.isConsolidatedPick()).toBe(true);
    expect(o.consolidatedHas('a')).toBe(true);
    expect(o.consolidatedHas('c')).toBe(false);
  });
});

it('round-trips script fade choices, v2 mirrors and the exact previous scope without saving a temporary fit', () => {
  const o = new ChartOverlaySettings();
  o.restoreDisplay({ fit: 'candles', strategyFilter: { ids: [44, 29], scope: { paper: false } } });
  o.isolateStrategy(1208);
  expect(o.snapshot().paperStrategies).toEqual([1208]);
  o.restoreStrategyFilter();
  expect(o.display().strategyFilter).toEqual({ ids: [44, 29], scope: { paper: false } });
  o.setStrategyFilter({ ids: [44] });
  expect(o.display().strategyFilter).toEqual({ ids: [44] });
  o.temporaryFit.set('orders');
  expect(o.fit()).toBe('orders');
  expect(o.display().fit).toBe('candles');
  expect(o.snapshot().tradeLinesFit).toBe(false);
  o.setFit('all');
  expect(o.snapshot().tradeLinesFit).toBe(true);
  expect(o.temporaryFit()).toBeNull();
  o.setDensity('external', 'off');
  o.setDensity('account', 'off');
  expect(o.display().density).toBeUndefined();
  o.setScriptFade('mine:1', true);
  o.setScriptFade('mine:2', true);
  o.setScriptFade('mine:1', false);
  o.setFade(false);
  expect(o.display().fade).toEqual({ on: false, scripts: ['mine:2'] });
  const reopened = new ChartOverlaySettings();
  reopened.restoreDisplay(o.display());
  expect(reopened.display()).toEqual(o.display());
});
