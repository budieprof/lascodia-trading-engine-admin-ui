import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { ISeriesPrimitive, Time } from 'lightweight-charts';
import type { InstrumentFacts } from '../datafeed/instrument-facts';
import { distanceIn } from '../datafeed/instrument-facts';
import type { PriceOverlay } from '../overlays/overlay-renderer';
import type { PlacementRequest, Rect } from './mark-model';
import type { Pane, Placement } from './placement/placement';
import { MARK_FONT, type MarkPalette } from './trade-marks-primitive';

interface EdgeScale {
  priceToCoordinate(price: number): number | null;
  coordinateToPrice(y: number): number | null;
}

export interface EdgeIndicator extends PlacementRequest {
  readonly line: PriceOverlay;
  /** Keep the whole description for keyboard navigation even in a narrow pane. */
  readonly description: string;
}

export interface EdgeHit extends Rect {
  readonly type: 'edge';
  readonly indicator: EdgeIndicator;
}

export interface EdgeFrame {
  readonly indicators: readonly EdgeIndicator[];
  readonly placement: Placement;
}

const HEIGHT = 18;
const NAMES = { entry: 'Entry', order: 'Pending', target: 'TP', stop: 'SL' };

/** Use the series' own mapping in both directions. Inverting the axis swaps the
 * edges. Percent / log transforms must never be approximated from a pixel delta. */
export function edgeIndicators(
  lines: readonly PriceOverlay[],
  pane: Pane,
  scale: EdgeScale,
  facts: Pick<InstrumentFacts, 'precision' | 'distanceUnit' | 'distanceLabel'>,
  measure: (text: string, cap: number) => { text: string; width: number },
): EdgeIndicator[] {
  const requests: EdgeIndicator[] = [];
  if (pane.width <= 0 || pane.height <= 0) return requests;
  for (const line of lines) {
    if (!line.overlayId || (line.source !== 'account' && line.source !== 'external')) continue;
    if (!Number.isFinite(line.price)) continue;
    const y = scale.priceToCoordinate(line.price);
    if (y === null || !Number.isFinite(y) || (y >= 0 && y <= pane.height)) continue;
    const top = y < 0;
    const edge = scale.coordinateToPrice(top ? 0 : pane.height);
    const delta = edge === null ? NaN : distanceIn(facts, Math.abs(edge - line.price));
    const distance =
      Number.isFinite(delta) && facts.distanceLabel
        ? (delta < 0.1 && delta > 0 ? '<0.1' : String(+delta.toFixed(1))) +
          ' ' +
          facts.distanceLabel
        : 'distance unknown';
    const kind = line.source === 'external' ? 'EXT' : 'ACCT ' + NAMES[line.kind];
    const short = (top ? '▲ ' : '▼ ') + kind + ' ' + line.price.toFixed(facts.precision);
    const description = short + ' · ' + distance;
    const cap = Math.max(1, Math.min(220, pane.width - 22));
    const label = measure(description, cap);
    // Beside a wide legend only the distance may go. A price that is cut off is no label.
    const compact = measure(short, cap);
    requests.push({
      id: 'edge:' + line.overlayId,
      line,
      timeMs: line.timeMs ?? line.external?.asOfMs ?? 0,
      priority: 1,
      description,
      text: label.text,
      ...(compact.text === short
        ? { compact: { text: compact.text, width: compact.width + 10 } }
        : {}),
      side: 'right',
      x: pane.width - 6,
      y: top ? HEIGHT / 2 : pane.height - HEIGHT / 2,
      width: label.width + 10,
      height: HEIGHT,
    });
  }
  // Pack inward from the right before submitting to the same solver as price
  // tags and history. A dense group can use more than one row along an edge.
  requests.sort((a, b) => a.timeMs - b.timeMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const top = { right: pane.width - 6, row: 0 };
  const bottom = { ...top };
  return requests.map((request) => {
    const edge = request.y === HEIGHT / 2 ? top : bottom;
    if (edge.right - request.width < 0) {
      edge.right = pane.width - 6;
      edge.row++;
    }
    const x = edge.right;
    edge.right -= request.width + 3;
    const y = request.y + (edge === top ? 1 : -1) * edge.row * HEIGHT;
    return { ...request, x, y };
  });
}

export function paintIndicators(
  ctx: CanvasRenderingContext2D,
  frame: EdgeFrame,
  palette: MarkPalette,
): EdgeHit[] {
  const hits: EdgeHit[] = [];
  if (!frame.indicators.length) return hits;
  const byId = new Map(frame.indicators.map((indicator) => [indicator.id, indicator]));
  ctx.save();
  ctx.font = MARK_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { request, box } of frame.placement.placed) {
    const indicator = byId.get(request.id);
    if (!indicator) continue;
    const { x, y, width, height } = box;
    ctx.fillStyle = palette.surface;
    ctx.fillRect(x, y, width, height);
    ctx.setLineDash(indicator.line.source === 'external' ? [1, 2] : []);
    ctx.strokeStyle = indicator.line.color;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    ctx.fillStyle = palette.ink;
    // The solver may have placed the short form.
    ctx.fillText(request.text, x + width / 2, y + height / 2, width - 4);
    hits.push({ ...box, type: 'edge', indicator });
  }
  ctx.restore();
  return hits;
}

/** Edge hits are view navigation only. They are never passed to the line editor. */
export class EdgeIndicatorsPrimitive implements ISeriesPrimitive<Time> {
  constructor(
    private readonly frame: (pane: Pane) => EdgeFrame | null,
    private readonly palette: () => MarkPalette,
    private readonly publish: (hits: readonly EdgeHit[]) => void,
  ) {}

  detached(): void {
    this.publish([]);
  }

  paneViews() {
    return [
      {
        zOrder: () => 'top' as const,
        renderer: () => ({
          draw: (target: CanvasRenderingTarget2D) => {
            target.useMediaCoordinateSpace(({ context, mediaSize }) => {
              const frame = this.frame(mediaSize);
              this.publish(frame ? paintIndicators(context, frame, this.palette()) : []);
            });
          },
        }),
      },
    ];
  }
}
