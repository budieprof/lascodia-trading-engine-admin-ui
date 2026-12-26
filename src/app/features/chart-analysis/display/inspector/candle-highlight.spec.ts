import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import { describe, expect, it } from 'vitest';
import { RecordingContext } from '@shared/pine-chart/testing/recording-context';
import type { Bar } from '../../datafeed/candle-feed.service';
import { CandleHighlight, candleIndex } from './candle-highlight';

const minute = 60000;
const bar = (time: number): Bar => ({ time, open: 2, high: 3, low: 1, close: 2, volume: 4 });
const bars = [bar(minute), bar(2 * minute), bar(5 * minute)];

describe('mismatched candle', () => {
  it('selects the containing UTC bar at full precision, without nearest-neighbour jumps', () => {
    const at = (ms: number) => candleIndex(bars, ms, '1', Infinity);
    expect(at(2 * minute - 1)).toBe(0);
    expect(at(2 * minute)).toBe(1);
    expect(at(5 * minute + 123)).toBe(2);
    for (const ms of [NaN, 0, 3 * minute, 5 * minute - 1, 6 * minute]) expect(at(ms)).toBe(-1);
  });

  it('respects both the explicit session close and the exclusive replay cut', () => {
    const session = [{ ...bar(minute), closeTime: 9 * minute }];
    expect(candleIndex(session, 9 * minute - 1, '1D', Infinity)).toBe(0);
    expect(candleIndex(session, 9 * minute, '1D', Infinity)).toBe(-1);
    expect(candleIndex(session, 4 * minute, '1D', 4 * minute)).toBe(-1);
    expect(candleIndex(session, 4 * minute - 1, '1D', 4 * minute)).toBe(0);
  });

  it('draws behind price at the current projected open and skips missing or offscreen bars', () => {
    const ctx = new RecordingContext();
    const target = {
      useMediaCoordinateSpace: (fn: (scope: unknown) => void) =>
        fn({ context: ctx.asCtx(), mediaSize: { width: 100, height: 60 } }),
    } as CanvasRenderingTarget2D;
    let x: number | null = 20;
    const view = new CandleHighlight(
      minute,
      (ms) => (ms === minute ? x : null),
      () => 10,
      'blue',
    ).paneViews()[0];
    expect(view.zOrder()).toBe('bottom');
    const paint = view.renderer();
    paint.draw(target);
    expect(ctx.ops[0]).toMatchObject({ op: 'fillRect', x: 15, w: 10, h: 60 });
    expect(ctx.ops[1]).toMatchObject({ op: 'stroke', dash: [5, 3], style: 'blue' });
    expect(ctx.globalAlpha).toBe(1);
    x = 75;
    paint.draw(target);
    expect(ctx.ops[2]).toMatchObject({ op: 'fillRect', x: 70 });
    x = null;
    paint.draw(target);
    x = -10;
    paint.draw(target);
    expect(ctx.ops).toHaveLength(4);
  });
});
