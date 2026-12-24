import { describe, expect, it, vi } from 'vitest';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { ISeriesApi, SeriesType } from 'lightweight-charts';
import { RecordingContext, pathPoints } from '@shared/pine-chart/testing/recording-context';
import { placeLabels } from '../display/placement/placement';
import { overlaps } from '../display/placement/grid';
import { OverlayRenderer, type LineHit, type PriceOverlay } from './overlay-renderer';

const pane = { width: 640, height: 360 };
const measure = (text: string, cap: number) => ({ text, width: Math.min(cap, text.length * 6) });
const external: PriceOverlay = {
  overlayId: 'external:7:12',
  source: 'external',
  style: 'external',
  kind: 'entry',
  price: 1.1,
  label: 'EXT #12 Sell 0.15',
  color: '#7651ac',
};
const account: PriceOverlay = {
  overlayId: 'position:77:entry',
  source: 'account',
  kind: 'entry',
  price: 1.1,
  label: 'ACCT LONG 0.15',
  color: '#026623',
  timeMs: 10,
};
function setup() {
  const series = {
    priceToCoordinate: (price: number) => 100 + (price - 1.1) * 100000,
  } as ISeriesApi<SeriesType>;
  const renderer = new OverlayRenderer(
    () => series,
    () => 5,
  );
  const ctx = new RecordingContext();
  const draw = () =>
    renderer
      .paneViews()[0]
      .renderer()
      .draw({
        useMediaCoordinateSpace: (fn: (scope: unknown) => void) =>
          fn({ context: ctx.asCtx(), mediaSize: pane }),
      } as CanvasRenderingTarget2D);
  return { renderer, ctx, draw };
}

describe('price tag placement', () => {
  it.each(['left', 'right'] as const)(
    'keeps true price and dotted external line while moving the %s labels',
    (side) => {
      const { renderer, ctx, draw } = setup();
      renderer.setOverlays([
        external,
        account,
        { ...account, kind: 'target', overlayId: 'target', price: 1.5 },
      ]);
      const tags = renderer.priceTags(pane, side, measure);
      expect(tags).toHaveLength(2);
      expect(tags.map((tag) => tag.priority)).toEqual([1, 1]);
      expect(tags.map((tag) => tag.y)).toEqual([100, 100]);
      const solved = placeLabels(pane, tags, []);
      expect(solved.requiredOverflow).toEqual([]);
      expect(overlaps(solved.placed[0].box, solved.placed[1].box)).toBe(false);
      const publish = vi.fn<(items: readonly LineHit[]) => void>();
      renderer.bindPlacement({ placed: () => solved, publish });
      draw();
      const hits = publish.mock.calls[0][0];
      const firstLabel = ctx.ops.findIndex((op) => op.op === 'fillText');
      expect(firstLabel).toBeGreaterThan(0);
      expect(ctx.ops.slice(firstLabel).some((op) => op.op === 'stroke')).toBe(false);
      expect(hits.map((hit) => hit.y)).toEqual([100, 100]);
      expect(
        ctx
          .texts()
          .map(({ y }) => y)
          .sort(),
      ).toEqual([100, 84].sort());
      const line = ctx.strokes(external.color)[0];
      expect(line.dash).toEqual([1, 3]);
      expect(pathPoints(line.path)).toEqual([
        [0, 100],
        [640, 100],
      ]);
      expect(renderer.priceAxisViews()[0].coordinate()).toBe(100);
      expect(renderer.priceAxisViews()[0].text()).toBe('1.10000');
      for (const hit of hits) {
        expect(hit.box!.x).toBe(side === 'left' ? 6 : pane.width - 6 - hit.box!.width);
      }
      renderer.detached();
      expect(publish).toHaveBeenLastCalledWith([]);
    },
  );

  it('applies fit before scale transforms and leaves legacy fitting unchanged with no mode', () => {
    const { renderer } = setup();
    renderer.setOverlays([
      account,
      { ...external, price: 1.11 },
      { ...account, source: 'paper', price: 1.35 },
    ]);
    expect(renderer.autoscaleInfo()).toBeNull();
    renderer.setFit(true);
    const legacy = renderer.autoscaleInfo();
    expect(legacy?.priceRange.maxValue).toBe(1.35);
    renderer.setFitMode('candles');
    expect(renderer.autoscaleInfo()).toBeNull();
    renderer.setFitMode('orders');
    expect(renderer.autoscaleInfo()?.priceRange).toEqual({ minValue: 1.1, maxValue: 1.11 });
    renderer.setFitMode('all');
    expect(renderer.autoscaleInfo()).toEqual(legacy);
    renderer.setOpacity(0);
    expect(renderer.autoscaleInfo()).toBeNull();
    renderer.setOpacity(1);
    renderer.setFitMode(null);
    expect(renderer.autoscaleInfo()).toEqual(legacy);
  });

  it('keeps the default label and P&L paint path without binding a frame', () => {
    const { renderer, ctx, draw } = setup();
    renderer.setOverlays([
      {
        kind: 'entry',
        price: 1.1,
        label: 'LONG 0.50',
        color: '#087750',
        pnl: '+4.1p',
        pnlUp: true,
      },
    ]);
    draw();
    expect(ctx.texts().map(({ text, y }) => [text, y])).toEqual([
      ['LONG 0.50', 100],
      ['+4.1p', 100],
    ]);
    expect(ctx.strokes()[0].dash).toEqual([]);
    expect(renderer.priceTags(pane, 'right', measure)).toEqual([]);
  });
});

it('keeps source badges, stop warnings and true prices across the exposure density floor', () => {
  const { renderer } = setup();
  renderer.setOverlays([external, { ...account, label: 'ACCT LONG · NO STOP' }]);
  for (const level of ['off', 'markers', 'compact', 'full'] as const) {
    const tags = renderer.priceTags(pane, 'right', measure, { account: level, external: level });
    expect(tags).toHaveLength(2);
    expect(tags.every((t) => t.y === 100)).toBe(true);
    expect(tags.find((t) => t.id === account.overlayId)?.text).toMatch(/^ACCT .*NO STOP/);
    expect(tags.find((t) => t.id === external.overlayId)?.text).toMatch(/^EXT /);
    if (level === 'compact') expect(tags.every((t) => t.text.includes('1.10000'))).toBe(true);
  }
});

it('keeps axis view identity between LWC alignment and paint only while placement is enabled', () => {
  const { renderer } = setup();
  renderer.setOverlays([account, external]);
  renderer.bindPlacement({ placed: () => null, publish: () => {} });
  const first = renderer.priceAxisViews();
  expect(renderer.priceAxisViews()).toBe(first);
  expect(first.map((view) => view.coordinate())).toEqual([100, 100]);
  renderer.setOverlays([account]);
  expect(renderer.priceAxisViews()).not.toBe(first);
  expect(renderer.priceAxisViews()).toHaveLength(1);
  renderer.bindPlacement(undefined);
  expect(renderer.priceAxisViews()).not.toBe(renderer.priceAxisViews());
});
