import { describe, expect, it } from 'vitest';
import { paintDrawings } from '@shared/pine-chart/lwc/paint-drawings';
import { linearProjection } from '@shared/pine-chart/lwc/projection';
import { FONT_DEFAULT } from '@shared/pine-chart/render/build-render-model';
import type { BoxDrawing, LabelDrawing } from '@shared/pine-chart/render/render-model';
import { RecordingContext, pathPoints } from '@shared/pine-chart/testing/recording-context';
import { pineObstacles, pineLabelBounds } from './pine-obstacles';

const p = linearProjection({ width: 400, height: 200 });
const bars = { high: () => 60, low: () => 40 };
const label: LabelDrawing = {
  id: 1,
  x: 17.5,
  y: 24,
  yloc: 'price',
  text: 'Some text\nBelow',
  color: 'blue',
  style: 'label_down',
  textColor: 'white',
  fontSize: 12,
  textAlign: 'center',
  tooltip: null,
  fontFamily: FONT_DEFAULT,
  bold: true,
  italic: true,
};
const box: BoxDrawing = {
  id: 10,
  left: 6,
  right: 8,
  top: 70,
  bottom: 56,
  extend: 'none',
  borderStyle: 'solid',
  borderColor: null,
  borderWidth: 0,
  bgColor: 'red',
  text: '',
  fontFamily: FONT_DEFAULT,
  bold: false,
  italic: false,
  fontSize: 12,
  textColor: 'white',
  hAlign: 'center',
  vAlign: 'center',
  wrap: false,
};
function project(labels: LabelDrawing[], boxes: BoxDrawing[] = []) {
  const drawings = { labels, boxes, polylines: [], lines: [], linefills: [] };
  const ctx = new RecordingContext();
  const before = JSON.stringify(drawings);
  const rects = pineObstacles({ markers: [], drawOrder: null, drawings }, bars, p, (font, text) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  });
  expect(JSON.stringify(drawings)).toBe(before);
  expect(ctx.ops).toHaveLength(0);
  paintDrawings(ctx.asCtx(), p, drawings, bars, []);
  return { rects, ctx };
}

describe('Pine drawing obstacles', () => {
  it.each(['price', 'abovebar', 'belowbar'] as const)(
    'contains every painted bubble, pointer and text anchor at %s',
    (yloc) => {
      const { rects, ctx } = project([{ ...label, yloc }]);
      expect(rects).toHaveLength(1);
      // RecordingContext records even the part above the canvas. Check the
      // complete path, then independently check what survives pane clipping.
      const r = pineLabelBounds({ ...label, yloc }, bars, p, (font, text) => {
        ctx.font = font;
        return ctx.measureText(text).width;
      })!;
      expect(rects[0]).toEqual({
        kind: 'pine',
        x: r.x,
        y: Math.max(0, r.y),
        width: r.width,
        height: r.y + r.height - Math.max(0, r.y),
      });
      if (yloc === 'abovebar') {
        expect(r.y).toBeLessThan(0);
        expect(rects[0].y).toBe(0);
        expect(rects[0].height).toBeCloseTo(p.y(60) - 3);
      }
      const points = ctx.fills().flatMap((op) => pathPoints(op.path));
      expect(points.length).toBeGreaterThan(3);
      for (const [x, y] of [...points, ...ctx.texts().map((t) => [t.x, t.y])]) {
        expect(x).toBeGreaterThanOrEqual(r.x);
        expect(x).toBeLessThanOrEqual(r.x + r.width);
        expect(y).toBeGreaterThanOrEqual(r.y);
        expect(y).toBeLessThanOrEqual(r.y + r.height);
      }
      if (yloc === 'belowbar') expect(r.y).toBe(p.y(40) + 3);
      if (yloc === 'abovebar') expect(r.y + r.height).toBeCloseTo(p.y(60) - 3);
    },
  );

  it('reserves the shape and its separate text even without a tooltip', () => {
    const {
      rects: [r],
      ctx,
    } = project([{ ...label, style: 'triangleup' }]);
    expect(r.y).toBeLessThan(p.y(24));
    expect(r.y + r.height).toBeGreaterThan(ctx.texts().at(-1)!.y);
  });

  it('clips extensions and respects borders on inverted and fractional boxes', () => {
    const { rects } = project(
      [],
      [
        { ...box, extend: 'both', top: 56, bottom: 70 },
        { ...box, left: 6.25, borderColor: 'blue', borderWidth: 3 },
      ],
    );
    expect(rects[0]).toEqual({ kind: 'pine', x: 0, y: 30, width: 400, height: 14 });
    expect(rects[1]).toEqual({ kind: 'pine', x: 62, y: 29, width: 21, height: 17 });
  });

  it('reserves unwrapped text beyond a narrow box and only the clip for wrapped text', () => {
    const text = 'Plan A exit';
    const { rects } = project(
      [],
      [
        { ...box, text },
        { ...box, text, wrap: true },
      ],
    );
    expect(rects[0].width).toBeCloseTo(text.length * 12 * 0.6);
    expect(rects[1]).toEqual({ kind: 'pine', x: 60, y: 30, width: 20, height: 14 });
  });

  it('ignores unprojectable, empty or off-screen drawings', () => {
    expect(
      project(
        [
          { ...label, y: null },
          { ...label, x: 500 },
          { ...label, color: null, textColor: null },
        ],
        [
          { ...box, left: 100, right: 101 },
          { ...box, bgColor: null },
        ],
      ).rects,
    ).toEqual([]);
  });
});
