import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  IChartApi,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';

import type { WindowBand } from './results-model';
import { TimeProjector, type ZoneShift } from './time-projection';

/**
 * The investigation's trials on this symbol as faint window bands, each labelled with its trial id and the engine's
 * trade count (P2-C). Bands arrive already clipped at the information cut (`resultMarks`).
 */
export class TrialWindowsPrimitive implements ISeriesPrimitive<Time> {
  private bands: readonly WindowBand[] = [];
  private requestUpdate?: () => void;
  private readonly projector: TimeProjector;

  constructor(
    shiftMs: ZoneShift = () => 0,
    private readonly colour: () => string = () => '#5c7cfa',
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

  set(bands: readonly WindowBand[]): void {
    this.bands = bands;
    this.requestUpdate?.();
  }

  current(): readonly WindowBand[] {
    return this.bands;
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
          drawBackground: (target: CanvasRenderingTarget2D) => this.draw(target),
        }),
      },
    ];
  }

  private draw(target: CanvasRenderingTarget2D): void {
    if (this.bands.length === 0) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save();
      ctx.font = '10px sans-serif';
      this.bands.forEach((b, i) => {
        const x0 = this.projector.x(b.fromMs);
        const x1 = this.projector.x(b.toMs);
        if (x0 === null || x1 === null) return;
        const left = Math.min(x0, x1);
        ctx.globalAlpha = 0.05;
        ctx.fillStyle = this.colour();
        ctx.fillRect(left, 0, Math.abs(x1 - x0), mediaSize.height);
        ctx.globalAlpha = 0.6;
        // Stagger the labels so overlapping trials stay readable.
        ctx.fillText(b.label, left + 3, mediaSize.height - 16 - (i % 4) * 12);
      });
      ctx.restore();
    });
  }
}
