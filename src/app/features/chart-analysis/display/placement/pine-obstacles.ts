import { cssFont, splitLines } from '@shared/pine-chart/lwc/canvas-kit';
import { labelGeometry } from '@shared/pine-chart/lwc/paint-drawings';
import { markerFootprints, type BarLookup } from '@shared/pine-chart/lwc/paint-markers';
import type { Projection } from '@shared/pine-chart/lwc/projection';
import type { BoxDrawing, LabelDrawing, PaneModel } from '@shared/pine-chart/render/render-model';
import type { Obstacle, Rect } from '../mark-model';
import { paneObstacle } from './obstacles';

type Measure = (font: string, text: string) => number;
type Font = Pick<LabelDrawing, 'text' | 'fontFamily' | 'bold' | 'italic'>;

/** Same line spacing as canvas-kit.measureBlock. Use the chart's font cache,
 * including font-load invalidation, without touching the painter's canvas. */
function block(style: Font, size: number, measure: Measure) {
  const font = cssFont(size, style.fontFamily, style.bold, style.italic);
  const lines = splitLines(style.text);
  let width = 0;
  for (const line of lines) width = Math.max(width, measure(font, line));
  return { width, height: lines.length * Math.round(size * 1.25) };
}

/** Full canvas path bounds, before the pane clips off-screen points. */
export function pineLabelBounds(
  label: LabelDrawing,
  bars: BarLookup,
  p: Projection,
  measure: Measure,
): Rect | null {
  const x = p.x(label.x);
  if (!Number.isFinite(x) || x < -400 || x > p.width + 400) return null;
  const bar = Math.round(label.x);
  const y =
    label.yloc === 'abovebar'
      ? p.y(bars.high(bar)) - 3
      : label.yloc === 'belowbar'
        ? p.y(bars.low(bar)) + 3
        : label.y === null
          ? NaN
          : p.y(label.y);
  if (!Number.isFinite(y)) return null;
  const style =
    label.yloc === 'belowbar' && label.style === 'label_down' ? 'label_up' : label.style;
  const size = label.fontSize;
  const text = block(label, size, measure);
  const { box, pointer, shape, bubble } = labelGeometry(style, x, y, text.width, text.height, size);
  const visibleText = label.text && label.textColor;
  if (!visibleText && !(label.color && (bubble || shape))) return null;
  const pad = style === 'text_outline' && label.color ? Math.max(1, size / 10) : 0;
  let left = box.x - pad,
    top = box.y - pad;
  let right = box.x + box.w + pad,
    bottom = box.y + box.h + pad;
  if (label.color && pointer) {
    for (const point of pointer) {
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
  }
  if (label.color && shape) {
    const r = shape.size / 2 + 1;
    left = Math.min(left, shape.cx - r);
    top = Math.min(top, shape.cy - r);
    right = Math.max(right, shape.cx + r);
    bottom = Math.max(bottom, shape.cy + r);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function boxBounds(b: BoxDrawing, p: Projection, measure: Measure): Rect | null {
  let x = p.x(b.left),
    end = p.x(b.right);
  if (b.extend === 'left' || b.extend === 'both') x = Math.min(x, -2);
  if (b.extend === 'right' || b.extend === 'both') end = Math.max(end, p.width + 2);
  const a = p.y(b.top),
    z = p.y(b.bottom);
  if (![x, end, a, z].every(Number.isFinite) || end < -10 || x > p.width + 10) return null;
  const y = Math.min(a, z),
    h = Math.abs(z - a);
  const border = b.borderColor && b.borderWidth > 0 ? b.borderWidth : 0;
  if (!border && !b.bgColor && !(b.text && b.textColor)) return null;
  let left = Math.min(x, end),
    right = Math.max(x, end),
    top = y,
    bottom = y + h;
  if (border) {
    const inset = border % 2 === 1 ? 0.5 : 0;
    const bx = Math.round(x) + inset,
      by = Math.round(y) + inset;
    const ex = bx + Math.round(end - x);
    left = Math.min(left, Math.min(bx, ex) - border / 2);
    top = Math.min(top, by - border / 2);
    right = Math.max(right, Math.max(bx, ex) + border / 2);
    bottom = Math.max(bottom, by + Math.round(h) + border / 2);
  }
  // Wrapped text is clipped by paintBoxText. Unwrapped text can extend
  // beyond any side of a narrow box, even at the minimum auto font size.
  if (b.text && b.textColor && !b.wrap) {
    const innerW = Math.max(0, end - x - 6),
      innerH = Math.max(0, h - 6);
    let size = b.fontSize || 40;
    let text = block(b, size, measure);
    while (!b.fontSize && size > 6 && (text.width > innerW || text.height > innerH)) {
      size = Math.max(6, Math.floor(size * 0.85));
      text = block(b, size, measure);
    }
    const tx =
      x + 3 + (innerW - text.width) * (b.hAlign === 'left' ? 0 : b.hAlign === 'right' ? 1 : 0.5);
    const ty =
      y + 3 + (innerH - text.height) * (b.vAlign === 'top' ? 0 : b.vAlign === 'bottom' ? 1 : 0.5);
    left = Math.min(left, tx);
    right = Math.max(right, tx + text.width);
    top = Math.min(top, ty);
    bottom = Math.max(bottom, ty + text.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** One main-pane script, in the script's own logical and price scales.
 * Its marker stack is private to this run, including explicit plot order. */
export function pineObstacles(
  pane: Pick<PaneModel, 'markers' | 'drawOrder' | 'drawings'>,
  bars: BarLookup,
  p: Projection,
  measure: Measure,
): Obstacle[] {
  const bounds = { x: 0, y: 0, width: p.width, height: p.height };
  const obstacles: Obstacle[] = [];
  const add = (rect: Rect | null) => {
    const clipped = rect && paneObstacle('pine', bounds, rect);
    if (clipped) obstacles.push(clipped);
  };
  if (pane.markers.length) {
    const markers = pane.drawOrder
      ? pane.drawOrder.filter((r) => r.kind === 'marker').map((r) => pane.markers[r.index])
      : pane.markers;
    for (const rect of markerFootprints(markers, bars, p, measure)) add(rect);
  }
  for (const box of pane.drawings.boxes) add(boxBounds(box, p, measure));
  for (const label of pane.drawings.labels) add(pineLabelBounds(label, bars, p, measure));
  return obstacles;
}
