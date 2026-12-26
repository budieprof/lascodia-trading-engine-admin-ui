import { trackColor } from '@shared/pine-chart/core/color';
import { MarkerStacks, markerFootprints, paintMarkers } from '@shared/pine-chart/lwc/paint-markers';
import { paintCandles, paintHline, paintPlot } from '@shared/pine-chart/lwc/paint-series';
import type { Projection } from '@shared/pine-chart/lwc/projection';
import type { PaneModel, PineRenderModel } from '@shared/pine-chart/render/render-model';

function lookup(m: PineRenderModel, pane: PaneModel) {
  return pane.key !== 'main'
    ? null
    : {
        high: (i: number) => m.bars.high[i] ?? NaN,
        low: (i: number) => m.bars.low[i] ?? NaN,
      };
}

/**
 * Click only. Replay the actual series painters into a 7 px sample around the
 * pointer. This respects plot gaps, transparency, z order, stacks, candle wicks
 * and per-script scales without a hit map on every frame. Backgrounds and
 * fills leave the plot available to the chart. They remain in Script details.
 */
export function seriesAtPoint(
  m: PineRenderModel,
  pane: PaneModel,
  p: Projection,
  x: number,
  y: number,
): string | null {
  const sample = document.createElement('canvas');
  sample.width = sample.height = 7;
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const stacks = new MarkerStacks();
  const bars = lookup(m, pane);
  const left = Math.round(x) - 3,
    top = Math.round(y) - 3;
  ctx.translate(-left, -top);
  const order = pane.drawOrder ?? [
    ...pane.hlines.map((_, index) => ({ kind: 'hline' as const, index })),
    ...pane.series.map((_, index) => ({ kind: 'series' as const, index })),
    ...pane.markers.map((_, index) => ({ kind: 'marker' as const, index })),
  ];
  let key: string | null = null;
  for (const item of order) {
    if (item.kind === 'fill') continue;
    const layer =
      item.kind === 'series'
        ? pane.series[item.index]
        : item.kind === 'marker'
          ? pane.markers[item.index]
          : pane.hlines[item.index];
    if (!layer.display.pane) continue;
    ctx.clearRect(left, top, 7, 7);
    switch (layer.type) {
      case 'plot':
        paintPlot(ctx, p, layer);
        break;
      case 'candle':
        paintCandles(ctx, p, layer);
        break;
      case 'hline':
        paintHline(ctx, p, layer);
        break;
      case 'marker':
        paintMarkers(ctx, p, layer, bars, stacks);
        break;
    }
    const pixels = ctx.getImageData(0, 0, 7, 7).data;
    if (pixels.some((a, i) => i % 4 === 3 && a > 0)) key = layer.key;
  }
  return key;
}

/** Transient inspection rings in a separate view. No output, axis or style mutation. */
export function showSeries(
  ctx: CanvasRenderingContext2D,
  m: PineRenderModel,
  pane: PaneModel,
  p: Projection,
  key: string,
): void {
  const series = pane.series.find((s) => s.key === key && s.display.pane);
  const level = pane.hlines.find((h) => h.key === key && h.display.pane && h.color);
  const markers = pane.drawOrder
    ? pane.drawOrder.filter((i) => i.kind === 'marker').map((i) => pane.markers[i.index])
    : pane.markers;
  const index = markers.findIndex((r) => r.key === key && r.display.pane);
  if (!series && !level && index < 0) return;
  ctx.save();
  let last = -Infinity;
  const ring = (x: number, y: number) => {
    if (!(x >= 0 && x < p.width && y >= 0 && y < p.height) || x - last < 54) return;
    last = x;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#18254d';
    ctx.stroke();
  };
  if (level) {
    for (let x = 24; x < p.width; x += 80) ring(x, p.y(level.price));
  } else if (series) {
    const values = series.type === 'plot' ? series.values : series.close;
    const end = Math.min(values.length - 1, p.to - series.start);
    for (let i = Math.max(0, p.from - series.start); i <= end; i++) {
      if (!Number.isFinite(values[i]) || !trackColor(series.colors, i)) continue;
      ring(p.x(i + series.start), p.y(values[i]));
    }
  } else {
    const width = (font: string, text: string) => {
      ctx.font = font;
      return ctx.measureText(text).width;
    };
    const bars = lookup(m, pane);
    const skip = markerFootprints(markers.slice(0, index), bars, p, width).length;
    const boxes = markerFootprints(markers.slice(0, index + 1), bars, p, width);
    for (const box of boxes.slice(skip)) ring(box.x + box.width / 2, box.y + box.height / 2);
  }
  ctx.restore();
}
