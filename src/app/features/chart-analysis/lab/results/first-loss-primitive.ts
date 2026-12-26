import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  IChartApi,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';

import type { ChainTick, LossMark, WindowBand } from './results-model';
import { TimeProjector, type ZoneShift } from './time-projection';

export interface FirstLossMarks {
  band: WindowBand | null;
  mark: LossMark | null;
  ticks: readonly ChainTick[];
}

export const NO_FIRST_LOSS: FirstLossMarks = { band: null, mark: null, ticks: [] };

/**
 * The attribution on the price pane (P2-C): its window as a band, the first-loss mark at the engine's
 * `firstFillDivergenceUtc` with its label, and the displaced-trade chain's instants as small ticks. Draws exactly the
 * marks it is given — `resultMarks` already clipped them at the information cut.
 */
export class FirstLossPrimitive implements ISeriesPrimitive<Time> {
  private marks: FirstLossMarks = NO_FIRST_LOSS;
  private requestUpdate?: () => void;
  private readonly projector: TimeProjector;

  constructor(
    shiftMs: ZoneShift = () => 0,
    private readonly colour: () => string = () => '#d9480f',
  ) {
    this.projector = new TimeProjector(shiftMs);
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.projector.bind(param.chart as IChartApi, param.series as ISeriesApi<SeriesType>);
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.projector.bind(null, null);
    this.requestUpdate = undefined;
  }

  set(marks: FirstLossMarks): void {
    this.marks = marks;
    this.requestUpdate?.();
  }

  current(): FirstLossMarks {
    return this.marks;
  }

  updateAllViews(): void {
    /* projected per frame */
  }

  paneViews() {
    return [
      {
        zOrder: () => 'top' as const,
        renderer: () => ({
          draw: (target: CanvasRenderingTarget2D) => this.drawMarks(target),
          drawBackground: (target: CanvasRenderingTarget2D) => this.drawBand(target),
        }),
      },
    ];
  }

  private drawBand(target: CanvasRenderingTarget2D): void {
    const b = this.marks.band;
    if (!b) return;
    const x0 = this.projector.x(b.fromMs);
    const x1 = this.projector.x(b.toMs);
    if (x0 === null || x1 === null) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save();
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = this.colour();
      ctx.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), mediaSize.height);
      ctx.globalAlpha = 0.9;
      ctx.font = '11px sans-serif';
      ctx.fillText(
        b.label + (b.clipped ? ' · cut at the information cut' : ''),
        Math.min(x0, x1) + 4,
        14,
      );
      ctx.restore();
    });
  }

  private drawMarks(target: CanvasRenderingTarget2D): void {
    const { mark, ticks } = this.marks;
    if (!mark && ticks.length === 0) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save();
      ctx.strokeStyle = this.colour();
      ctx.fillStyle = this.colour();
      ctx.lineWidth = 1;
      for (const t of ticks) {
        const x = this.projector.x(t.atMs);
        if (x === null) continue;
        const px = Math.round(x) + 0.5;
        ctx.beginPath();
        ctx.moveTo(px, mediaSize.height - 10);
        ctx.lineTo(px, mediaSize.height);
        ctx.stroke();
      }
      if (mark) {
        const x = this.projector.x(mark.atMs);
        if (x !== null) {
          const px = Math.round(x) + 0.5;
          ctx.setLineDash([5, 3]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(px, 0);
          ctx.lineTo(px, mediaSize.height);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(px - 5, 22);
          ctx.lineTo(px + 5, 22);
          ctx.lineTo(px, 30);
          ctx.closePath();
          ctx.fill();
          ctx.font = '600 11px sans-serif';
          ctx.fillText(mark.label, px + 7, 30);
        }
      }
      ctx.restore();
    });
  }
}
