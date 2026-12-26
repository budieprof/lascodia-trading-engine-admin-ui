import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { ISeriesPrimitive, Time } from 'lightweight-charts';
import { barContaining } from '../../chart/plotted-bars';
import type { Bar } from '../../datafeed/candle-feed.service';
import { barCloseMs } from '../../scripts/live-bar';

/** A fill can be inside a candle. Never round a gap, a future fill or an
 * unloaded instant onto the nearest available bar. */
export function candleIndex(
  bars: readonly Bar[],
  timeMs: number,
  resolution: string,
  until: number,
): number {
  const index = barContaining(bars, timeMs, until);
  return index >= 0 && timeMs < barCloseMs(bars[index], resolution) ? index : -1;
}

/** A pane-only backdrop. No hit region, data series, autoscale contribution or
 * replacement price colour. Reproject the recorded open on every paint. */
export class CandleHighlight implements ISeriesPrimitive<Time> {
  constructor(
    readonly openMs: number,
    private readonly coordinate: (openMs: number) => number | null,
    private readonly spacing: () => number,
    private readonly colour: string,
  ) {}

  paneViews() {
    return [
      {
        zOrder: () => 'bottom' as const,
        renderer: () => ({
          draw: (target: CanvasRenderingTarget2D) => {
            const x = this.coordinate(this.openMs);
            if (x === null || !Number.isFinite(x)) return;
            const half = Math.max(3, this.spacing() / 2);
            target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
              if (x < 0 || x >= width) return;
              ctx.save();
              ctx.fillStyle = this.colour;
              ctx.globalAlpha = 0.14;
              ctx.fillRect(x - half, 0, half * 2, height);
              ctx.globalAlpha = 1;
              ctx.strokeStyle = this.colour;
              ctx.lineWidth = 1.5;
              ctx.setLineDash([5, 3]);
              ctx.beginPath();
              for (const edge of [x - half, x + half]) {
                ctx.moveTo(edge, 0);
                ctx.lineTo(edge, height);
              }
              ctx.stroke();
              ctx.restore();
            });
          },
        }),
      },
    ];
  }
}
