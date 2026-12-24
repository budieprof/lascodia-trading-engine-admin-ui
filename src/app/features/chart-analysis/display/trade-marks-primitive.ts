import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { ISeriesPrimitive, Time } from 'lightweight-charts';
import type { FrameResult } from './display-frame';
import type { MarkCluster } from './clusters';
import type { Pane } from './placement/placement';
import type { Rect } from './mark-model';

export const MARK_FONT = '11px -apple-system, system-ui, sans-serif';
export interface MarkPalette {
  readonly surface: string;
  readonly ink: string;
  readonly selection: string;
}
export interface MarkHit extends Rect {
  readonly type: 'mark' | 'cluster';
  readonly cluster: MarkCluster;
}

function symbol(cluster: MarkCluster): string {
  const mark = cluster.primary.mark;
  if (mark.annotation) return mark.annotation.glyph;
  if (mark.kind === 'exit') return '●';
  return mark.side === 'buy' ? '▲' : '▼';
}

/** The primitive paints only marks. OverlayRenderer consumes the same solve for line labels. */
export function paintTradeMarks(
  ctx: CanvasRenderingContext2D,
  pane: Pane,
  result: FrameResult,
  palette: MarkPalette,
): MarkHit[] {
  const hits: MarkHit[] = [];
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, pane.width, pane.height);
  ctx.clip();
  ctx.font = MARK_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { request, box, icon, leader } of result.placed) {
    const glyph = result.glyphs.get(request.id);
    if (!glyph) continue;
    const { alpha, cluster, selected } = glyph;
    const mark = cluster.primary.mark;
    const { x, y, width, height } = box;
    const multiple = cluster.members.length > 1;
    const hollow = mark.sourceClass !== 'broker';
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = mark.color;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    if (leader) {
      ctx.beginPath();
      ctx.moveTo(request.x, request.y);
      ctx.lineTo(leader.x, leader.y);
      ctx.stroke();
    }
    const text =
      icon || !request.text
        ? symbol(cluster)
        : multiple
          ? request.text
          : symbol(cluster) + ' ' + request.text;
    ctx.fillStyle = hollow ? palette.surface : mark.color;
    ctx.fillRect(x, y, width, height);
    ctx.lineWidth = selected ? 2 : 1;
    ctx.strokeStyle = selected ? palette.selection : mark.color;
    if (mark.sourceClass === 'external') ctx.setLineDash([1, 2]);
    const d = ctx.lineWidth / 2;
    ctx.strokeRect(x + d, y + d, width - 2 * d, height - 2 * d);
    ctx.fillStyle = hollow ? palette.ink : palette.surface;
    ctx.fillText(text, x + width / 2, y + height / 2, width - 2);
    hits.push({ ...box, type: multiple ? 'cluster' : 'mark', cluster });
  }
  ctx.restore();
  return hits;
}

export class TradeMarksPrimitive implements ISeriesPrimitive<Time> {
  private update?: () => void;
  constructor(
    private readonly frame: (pane: Pane) => FrameResult | null,
    private readonly palette: () => MarkPalette,
    private readonly publish: (hits: readonly MarkHit[]) => void,
  ) {}

  attached({ requestUpdate }: { requestUpdate: () => void }): void {
    this.update = requestUpdate;
  }
  detached(): void {
    this.update = undefined;
    this.publish([]);
  }
  refresh(): void {
    this.update?.();
  }
  paneViews() {
    return [
      {
        zOrder: () => 'top' as const,
        renderer: () => ({
          draw: (target: CanvasRenderingTarget2D) => {
            target.useMediaCoordinateSpace(({ context, mediaSize }) => {
              const result = this.frame(mediaSize);
              this.publish(
                result ? paintTradeMarks(context, mediaSize, result, this.palette()) : [],
              );
            });
          },
        }),
      },
    ];
  }
}
