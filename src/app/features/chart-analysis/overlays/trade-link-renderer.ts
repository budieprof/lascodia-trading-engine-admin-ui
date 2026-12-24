import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { ISeriesApi, ISeriesPrimitive, SeriesType, Time } from 'lightweight-charts';

/**
 * A closed trade's path on the chart (2026-12-03, operator: "a line connecting the paper entry with exit"): a dashed
 * segment from the entry (time, price) to the exit (time, price), green for a win, red for a loss, with a dot at each
 * end. Derived from engine state like {@link OverlayRenderer}'s lines: never selectable, draggable or persisted.
 */
export interface TradeLink {
  recordId?: number;
  /** UTC ms. */
  fromTime: number;
  fromPrice: number;
  /** UTC ms. */
  toTime: number;
  toPrice: number;
  color: string;
}

export class TradeLinkRenderer implements ISeriesPrimitive<Time> {
  private links: TradeLink[] = [];
  private requestUpdate?: () => void;
  private opacity = 1;

  /**
   * @param x The x coordinate of a UTC instant on the time scale — inside its bar, by how far into the bar it fell —
   *   or null when it is outside the loaded bars.
   */
  constructor(
    private readonly series: () => ISeriesApi<SeriesType> | null,
    private readonly x: (utcMs: number) => number | null,
    private readonly alpha?: (link: TradeLink) => number,
  ) {}

  attached(param: { requestUpdate: () => void }): void {
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.requestUpdate = undefined;
  }

  setLinks(links: readonly TradeLink[]): void {
    this.links = [...links];
    this.requestUpdate?.();
  }

  /** The Trades layer group's opacity, 0..1. */
  setOpacity(opacity: number): void {
    if (opacity === this.opacity) return;
    this.opacity = opacity;
    this.requestUpdate?.();
  }

  updateAllViews(): void {
    /* projected per frame in draw() */
  }

  paneViews() {
    return [
      {
        zOrder: () => 'top' as const,
        renderer: () => ({ draw: (target: CanvasRenderingTarget2D) => this.draw(target) }),
      },
    ];
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const series = this.series();
    if (!series || this.links.length === 0 || this.opacity <= 0) return;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.save();
      ctx.globalAlpha = this.opacity;
      ctx.lineWidth = 1.5;
      for (const l of this.links) {
        const x1 = this.x(l.fromTime);
        const x2 = this.x(l.toTime);
        const y1 = series.priceToCoordinate(l.fromPrice);
        const y2 = series.priceToCoordinate(l.toPrice);
        if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
        if (this.alpha) ctx.globalAlpha = this.opacity * this.alpha(l);
        ctx.strokeStyle = l.color;
        ctx.fillStyle = l.color;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const [x, y] of [
          [x1, y1],
          [x2, y2],
        ] as const) {
          ctx.beginPath();
          ctx.arc(x, y, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    });
  }
}

/**
 * Where an instant sits inside its bar, as a fraction of the bar from its open (0) to its close (1) — so an entry at
 * 09:53 and an exit at 09:58 on the same M15 bar are drawn apart instead of on one vertical line. Clamped to the bar.
 */
export function fractionIntoBar(open: number, close: number, t: number): number {
  if (!(close > open)) return 0.5;
  return Math.min(1, Math.max(0, (t - open) / (close - open)));
}
