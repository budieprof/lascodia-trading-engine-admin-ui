import { describe, expect, it, vi } from 'vitest';
import { RecordingContext } from '@shared/pine-chart/testing/recording-context';
import type { PriceOverlay } from '../overlays/overlay-renderer';
import {
  edgeIndicators,
  EdgeIndicatorsPrimitive,
  paintIndicators,
} from './edge-indicators-primitive';
import { placeLabels } from './placement/placement';
import { LabelMetrics } from './placement/text-metrics';
import { overlaps } from './placement/grid';

const pane = { width: 640, height: 360 };
const palette = { surface: '#fff', ink: '#111', selection: '#235' };
const facts = { precision: 5, distanceUnit: 0.0001, distanceLabel: 'pips' };
const metrics = new LabelMetrics((_, text) => text.length * 6);
const measure = (text: string, cap: number) => metrics.label('11px', text, cap);
const scale = {
  priceToCoordinate: (price: number) => (1.0828 - price) * 10000,
  coordinateToPrice: (y: number) => 1.0828 - y / 10000,
};
const target: PriceOverlay = Object.freeze({
  overlayId: 'position:23:target',
  price: 1.0912,
  label: 'TP',
  kind: 'target',
  source: 'account',
  color: '#0a0',
  timeMs: 517,
});
const external: PriceOverlay = Object.freeze({
  overlayId: 'external:1:4',
  price: 1.045,
  label: 'EXT',
  kind: 'entry',
  source: 'external',
  color: '#721',
});

describe('edge indicators', () => {
  it('puts only off-screen exposure on the price edge and keeps the actual record', () => {
    const lines: PriceOverlay[] = [
      target,
      external,
      { ...target, price: 1.064 },
      { ...target, price: 1.0828 },
      { ...target, source: 'paper' },
      { ...target, source: undefined },
      { ...external, price: NaN },
    ];
    const result = edgeIndicators(lines, pane, scale, facts, measure);
    expect(result.map((r) => r.text)).toEqual([
      '▼ EXT 1.04500 · 18 pips',
      '▲ ACCT TP 1.09120 · 84 pips',
    ]);
    expect(result[0].line).toBe(external);
    expect(result[1].line).toBe(target);
    expect(result[0].y).toBeGreaterThan(result[1].y);
    expect(result.every((r) => r.priority === 1)).toBe(true);
  });

  it('uses the actual inverted non-linear projection and instrument units', () => {
    const inverted = {
      priceToCoordinate: (price: number) => Math.log(price / 100) * 10000,
      coordinateToPrice: (y: number) => 100 * Math.exp(y / 10000),
    };
    const line: PriceOverlay = { ...target, kind: 'order', price: 99.5 };
    const [item] = edgeIndicators(
      [line],
      pane,
      inverted,
      { precision: 2, distanceUnit: 0.25, distanceLabel: 'ticks' },
      measure,
    );
    expect(item.text).toBe('▲ ACCT Pending 99.50 · 2 ticks');
    expect(item.line.price).toBe(99.5);
  });

  it('keeps the full accessible price and says when the edge distance is unknown', () => {
    const [item] = edgeIndicators(
      [target],
      { ...pane, width: 116 },
      { ...scale, coordinateToPrice: () => null },
      facts,
      measure,
    );
    expect(item.text).toMatch(/…$/);
    expect(item.description).toBe('▲ ACCT TP 1.09120 · distance unknown');
    expect(
      edgeIndicators([target], pane, { ...scale, priceToCoordinate: () => null }, facts, measure),
    ).toEqual([]);
  });

  it('solves every chip with the other required labels, independent of input order', () => {
    const lines = Array.from({ length: 7 }, (_, i) => ({ ...target, overlayId: 'tp:' + i }));
    const indicators = edgeIndicators(lines, pane, scale, facts, measure);
    expect(edgeIndicators([...lines].reverse(), pane, scale, facts, measure)).toEqual(indicators);
    const tag = { ...indicators[0], id: 'regular', text: 'SL', y: 9, timeMs: 1 };
    const placement = placeLabels(pane, [...indicators, tag], []);
    expect(placement.requiredOverflow).toEqual([]);
    for (const [i, item] of placement.placed.entries()) {
      for (const previous of placement.placed.slice(0, i))
        expect(overlaps(item.box, previous.box)).toBe(false);
    }
    const context = new RecordingContext();
    const hits = paintIndicators(context.asCtx(), { indicators, placement }, palette);
    expect(hits.map((h) => h.indicator.line)).toEqual(lines);
    expect(context.texts().map((t) => t.text)).toEqual(indicators.map((item) => item.text));
    expect(hits[0].y).toBeGreaterThan(0);
    expect(hits[0]).toMatchObject({ ...placement.placed[1].box, type: 'edge' });
  });

  it.each([
    [target, '▲ ACCT TP 1.09120'],
    [{ ...target, kind: 'stop' as const, price: 1.0412 }, '▼ ACCT SL 1.04120'],
  ])('drops only the distance beside a wide legend: %#', (line, short) => {
    const indicators = edgeIndicators([line], pane, scale, facts, measure);
    const [item] = indicators;
    expect(item.width).toBeGreaterThan(155);
    // The legend leaves 155 px at the edge and reaches past every row the solver may use.
    const legend = { x: 0, y: 0, width: pane.width - 6 - 155, height: pane.height };
    const placement = placeLabels(pane, indicators, [{ ...legend, kind: 'legend' }]);
    expect(placement.requiredOverflow).toEqual([]);
    expect(placement.placed).toHaveLength(1);
    const { box } = placement.placed[0];
    expect(overlaps(box, legend)).toBe(false);
    const context = new RecordingContext();
    const hits = paintIndicators(context.asCtx(), { indicators, placement }, palette);
    expect(context.texts().map((t) => t.text)).toEqual([short]);
    expect(short.length * 6).toBeLessThanOrEqual(box.width - 4);
    expect(hits[0].indicator.description).toContain(short + ' · ');
  });

  it('has no short form when even that would cut the price', () => {
    const [item] = edgeIndicators([target], { ...pane, width: 100 }, scale, facts, measure);
    expect(item.compact).toBeUndefined();
  });

  it('retains overflow for keyboard access without inventing a pointer target', () => {
    const tiny = { width: 100, height: 12 };
    const indicators = edgeIndicators([target], tiny, scale, facts, measure);
    const placement = placeLabels(tiny, indicators, []);
    expect(placement.requiredOverflow).toEqual(indicators);
    const ctx = new RecordingContext();
    expect(paintIndicators(ctx.asCtx(), { indicators, placement }, palette)).toEqual([]);
    const publish = vi.fn();
    new EdgeIndicatorsPrimitive(
      () => null,
      () => palette,
      publish,
    ).detached();
    expect(publish).toHaveBeenCalledExactlyOnceWith([]);
  });
});
