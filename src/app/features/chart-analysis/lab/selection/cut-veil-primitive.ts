import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  IChartApi,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';

import { axisFrame, firstBarAfter, type AxisFrame } from './time-map';

export const VEIL_LABEL = "After this selection's clock: hidden";

/**
 * Left edge of the veil: half a bar before the first bar that opens after the cut. `null` = no bar after the cut, so
 * nothing to hide. Without an axis frame the veil covers the whole pane (fail closed: nothing after the cut leaks).
 */
export function veilStartX(frame: AxisFrame | null, cutoffMs: number): number | null {
  if (!frame) return 0;
  const i = firstBarAfter(frame.timesSec, frame.shiftMs, cutoffMs);
  if (i >= frame.timesSec.length) return null;
  const x = frame.xAt(i - 0.5);
  return x === null ? 0 : Math.max(0, x);
}

/**
 * P2-A · an opaque veil over every bar after a reopened selection's `clockCutoffMs` (P2-PLAN rule 4). Drawn on top of
 * the series in the chart's own background colour, so nothing after the cut is readable.
 */
export class CutVeilPrimitive implements ISeriesPrimitive<Time> {
  private cutoffMs: number | null = null;
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate?: () => void;

  constructor(private readonly visibleRangeMs: () => { fromMs: number; toMs: number } | null) {}

  attached(p: SeriesAttachedParameter<Time>): void {
    this.chart = p.chart;
    this.series = p.series;
    this.requestUpdate = p.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = undefined;
  }

  set(cutoffMs: number | null): void {
    this.cutoffMs = cutoffMs;
    this.requestUpdate?.();
  }

  current(): number | null {
    return this.cutoffMs;
  }

  updateAllViews(): void {
    /* projected per frame */
  }

  paneViews() {
    return [
      {
        zOrder: () => 'top' as const,
        renderer: () => ({ draw: (t: CanvasRenderingTarget2D) => this.draw(t) }),
      },
    ];
  }

  private colours(): { bg: string; text: string } {
    const layout = this.chart?.options().layout;
    const bg = layout?.background;
    const solid =
      bg && bg.type === 'solid' && bg.color && !/rgba|transparent/i.test(bg.color)
        ? bg.color
        : null;
    return { bg: solid ?? '#ffffff', text: layout?.textColor ?? '#787b86' };
  }

  private draw(target: CanvasRenderingTarget2D): void {
    if (this.cutoffMs === null) return;
    const start = veilStartX(
      axisFrame(this.chart, this.series, this.visibleRangeMs),
      this.cutoffMs,
    );
    if (start === null) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      if (start >= mediaSize.width) return;
      const { bg, text } = this.colours();
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.fillStyle = bg;
      ctx.fillRect(start, 0, mediaSize.width - start, mediaSize.height);
      ctx.strokeStyle = text;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(start) + 0.5, 0);
      ctx.lineTo(Math.round(start) + 0.5, mediaSize.height);
      ctx.stroke();
      const w = mediaSize.width - start;
      if (w > 40) {
        ctx.fillStyle = text;
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(VEIL_LABEL, start + w / 2, mediaSize.height / 2, w - 12);
      }
      ctx.restore();
    });
  }
}
