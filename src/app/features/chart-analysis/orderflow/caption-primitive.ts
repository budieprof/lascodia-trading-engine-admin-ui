import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { ISeriesPrimitive, Time } from 'lightweight-charts';

import {
  BADGE_GAP,
  OF_FONT,
  badgeColour,
  badgeWidth,
  drawBadge,
  drawCaptionRows,
} from './canvas-text';
import { captionRows, type CaptionRow } from './flow-captions';

/** The economic-event flag strip at the bottom of the price pane: captions sit above it. */
const FLAG_STRIP = 30;

/**
 * What each order-flow layer is built from, and where its data stops, as text on the chart (data honesty): "Broker DOM
 * depth — <instance>, sampled every 5 min", "Depth history starts …", "Zoom in to see the footprint". On the price pane
 * the lines stack up from above the event flags; in an order-flow pane the first line is the pane's title, top left.
 *
 * C27: a line that reports a state (loading, no data, partial, delayed, not entitled, stale, unavailable, not
 * basis-adjusted, capped, not shown) is drawn with its badge word first ({@link captionRows}), so the states read apart
 * and colour is never the only signal. The words themselves are the feed's, unchanged.
 */
export class CaptionPrimitive implements ISeriesPrimitive<Time> {
  private lines: readonly string[] = [];
  private requestUpdate?: () => void;

  constructor(
    private readonly place: 'price' | 'pane',
    private readonly dark: () => boolean,
  ) {}

  attached(param: { requestUpdate: () => void }): void {
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.requestUpdate = undefined;
  }

  setLines(lines: readonly string[]): void {
    if (lines.length === this.lines.length && lines.every((l, i) => l === this.lines[i])) return;
    this.lines = [...lines];
    this.rows = captionRows(this.lines, { title: this.place === 'pane' });
    this.requestUpdate?.();
  }

  /** The rows drawn now (text, badge, tone): what the caption says, for tests and hit checks. */
  captionRows(): readonly CaptionRow[] {
    return this.rows;
  }

  private rows: readonly CaptionRow[] = [];

  updateAllViews(): void {
    /* drawn per frame */
  }

  private readonly views = [
    {
      zOrder: () => 'top' as const,
      renderer: () => ({ draw: (target: CanvasRenderingTarget2D) => this.draw(target) }),
    },
  ];

  paneViews() {
    return this.views;
  }

  private draw(target: CanvasRenderingTarget2D): void {
    if (this.rows.length === 0) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const dark = this.dark();
      if (this.place === 'price') {
        drawCaptionRows(ctx, this.rows, mediaSize.height - FLAG_STRIP, dark, 8, mediaSize.width);
        return;
      }
      // A pane: its title in the top-left corner, notes after it on the same line when they fit, else below.
      ctx.save();
      ctx.font = OF_FONT;
      ctx.textBaseline = 'top';
      const [title, ...notes] = this.rows;
      ctx.fillStyle = dark ? '#d1d4dc' : '#131722';
      ctx.fillText(title.text, 8, 6);
      let x = 8 + ctx.measureText(title.text).width + 12;
      let y = 6;
      for (const n of notes) {
        const lead = n.badge ? badgeWidth(ctx, n.badge) + BADGE_GAP : 0;
        const w = lead + ctx.measureText(n.text).width;
        if (x + w > mediaSize.width - 70) {
          x = 8;
          y += 15;
        }
        if (n.badge) drawBadge(ctx, x, y - 1, n.badge, n.tone, dark);
        ctx.textBaseline = 'top';
        ctx.fillStyle = n.badge && n.tone !== 'quiet' ? badgeColour(n.tone, dark) : '#787b86';
        ctx.fillText(n.text, x + lead, y);
        x += w + 12;
      }
      ctx.restore();
    });
  }
}
