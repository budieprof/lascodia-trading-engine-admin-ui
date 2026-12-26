import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  IChartApi,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';

import type { ChartSelection } from '../chart-lab.contracts';
import { axisFrame, logicalAtUtc, type AxisFrame } from './time-map';

/** Horizontal extent of a selection: half a bar before its first bar to half a bar after its last. Pure. */
export function bandXs(
  frame: AxisFrame,
  sel: Pick<ChartSelection, 'fromMs' | 'toMs'>,
): { x1: number; x2: number } | null {
  const a = logicalAtUtc(frame.timesSec, frame.shiftMs, sel.fromMs);
  const b = logicalAtUtc(frame.timesSec, frame.shiftMs, sel.toMs);
  if (a === null || b === null) return null;
  const x1 = frame.xAt(a - 0.5);
  const x2 = frame.xAt(b + 0.5);
  if (x1 === null || x2 === null) return null;
  return { x1: Math.min(x1, x2), x2: Math.max(x1, x2) };
}

export const BAND_LABEL = 'Selection · development data';

/**
 * P2-A · the selection band on the price series: the window, and the price band when one was picked (else the full
 * pane height). Display only.
 */
export class SelectionBandPrimitive implements ISeriesPrimitive<Time> {
  private sel: ChartSelection | null = null;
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

  set(sel: ChartSelection | null): void {
    this.sel = sel;
    this.requestUpdate?.();
  }

  current(): ChartSelection | null {
    return this.sel;
  }

  updateAllViews(): void {
    /* projected per frame */
  }

  paneViews() {
    return [
      {
        zOrder: () => 'bottom' as const,
        renderer: () => ({
          draw: () => undefined,
          drawBackground: (t: CanvasRenderingTarget2D) => this.draw(t),
        }),
      },
    ];
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const sel = this.sel;
    if (!sel) return;
    const frame = axisFrame(this.chart, this.series, this.visibleRangeMs);
    if (!frame) return;
    const xs = bandXs(frame, sel);
    if (!xs) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      let y1 = 0;
      let y2 = mediaSize.height;
      if (sel.priceLow !== null && sel.priceHigh !== null && this.series) {
        const a = this.series.priceToCoordinate(sel.priceHigh);
        const b = this.series.priceToCoordinate(sel.priceLow);
        if (a !== null && b !== null) {
          y1 = Math.min(a, b);
          y2 = Math.max(a, b);
        }
      }
      const x1 = Math.max(0, xs.x1);
      const x2 = Math.min(mediaSize.width, xs.x2);
      if (x2 <= x1) return;
      ctx.save();
      ctx.fillStyle = 'rgba(41, 98, 255, 0.10)';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      ctx.strokeStyle = 'rgba(41, 98, 255, 0.55)';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(x1 + 0.5, y1 + 0.5, x2 - x1 - 1, y2 - y1 - 1);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(41, 98, 255, 0.9)';
      ctx.font = '11px sans-serif';
      ctx.textBaseline = 'top';
      if (x2 - x1 > 60) ctx.fillText(BAND_LABEL, x1 + 4, y1 + 4, x2 - x1 - 8);
      ctx.restore();
    });
  }
}
