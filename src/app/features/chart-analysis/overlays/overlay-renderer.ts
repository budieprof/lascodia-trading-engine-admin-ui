import type { DensityLevel } from '../display/density';
import type { FitMode } from '../display/display-state';
import { contributes } from '../display/scale-fit';
import type { PlacementRequest, Rect } from '../display/mark-model';
import type { Pane, Placement } from '../display/placement/placement';
import type { ExternalEntry } from '../display/exposure/exposure-model';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  SeriesType,
  Time,
} from 'lightweight-charts';

/**
 * Trading overlays: the system's own state drawn on the price scale.
 *
 * This is the half of the chart a generic TradingView cannot give you — open
 * positions with their entry, stop and target, and pending orders — and in
 * Advanced Charts it needed the paid Trading Platform (`createPositionLine`
 * and `createOrderLine` moved there in v29). Here they are just another
 * primitive.
 *
 * Kept separate from `DrawingRenderer` on purpose: these lines are DERIVED
 * from engine state, not authored by the operator. They must never be
 * selectable, draggable, undoable or persisted, and mixing them into the
 * drawing store would make all four possible by accident.
 *
 * Laid out as TradingView's trading lines (CC-10): the label sits at the
 * RIGHT, next to the price axis, with the price itself as a chip ON the axis —
 * at x = 0 it covered the oldest candles and said nothing on the scale. An
 * entry line carries the position's live P&L.
 */

export type OverlayKind = 'entry' | 'stop' | 'target' | 'order';

export interface PriceOverlay {
  /** Readability metadata belongs to the display primitive, never to an order action. */
  overlayId?: string;
  recordId?: number | string;
  timeMs?: number;
  source?: 'account' | 'paper' | 'external';
  style?: 'external';
  external?: ExternalEntry;
  kind: OverlayKind;
  price: number;
  /** The line's name, e.g. `LONG 0.50` or `SL`. */
  label: string;
  color: string;
  /** An entry line's live P&L ("+12.4 pips · +0.62R · ≈ +12.40 USD"). */
  pnl?: string | null;
  /** Whether that P&L is a gain (its colour). */
  pnlUp?: boolean;
}

export interface LineHit {
  readonly line: PriceOverlay;
  readonly y: number;
  readonly box?: Rect;
}

export interface LinePlacement {
  placed(pane: Pane): Placement | null;
  publish(hits: readonly LineHit[]): void;
}

type MeasureLabel = (text: string, cap: number) => { text: string; width: number };

const KIND_ORDER: Record<OverlayKind, number> = { stop: 0, entry: 1, target: 2, order: 3 };

export class OverlayRenderer implements ISeriesPrimitive<Time> {
  private overlays: PriceOverlay[] = [];
  private requestUpdate?: () => void;
  private fit = false;
  private fitMode: FitMode | null = null;
  private placement?: LinePlacement;
  private axisViews?: readonly ISeriesPrimitiveAxisView[];
  /** The Trades layer group's opacity (PR-5); 0 hides the lines and their axis chips. */
  private opacity = 1;

  constructor(
    private readonly series: () => ISeriesApi<SeriesType> | null,
    private readonly precision: () => number,
  ) {}

  attached(param: { requestUpdate: () => void }): void {
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.placement?.publish([]);
    this.requestUpdate = undefined;
  }

  /** The host supplies the same lazy frame as the historical mark primitive.
   * With no frame connected the existing renderer is unchanged. */
  bindPlacement(placement?: LinePlacement): void {
    this.placement?.publish([]);
    this.placement = placement;
    this.axisViews = undefined;
    this.requestUpdate?.();
  }

  /** Generate before the shared solve, independently of which primitive draws first.
   * Offscreen levels go to the edge indicator layer, never a clamped price label. */
  priceTags(
    pane: Pane,
    side: 'left' | 'right',
    measure: MeasureLabel,
    levels?: Partial<Record<NonNullable<PriceOverlay['source']>, DensityLevel>>,
  ): PlacementRequest[] {
    const series = this.series();
    if (!series || this.opacity <= 0 || pane.width <= 22) return [];
    const out: PlacementRequest[] = [];
    for (const o of this.overlays) {
      if (!o.overlayId) continue;
      const y = series.priceToCoordinate(o.price);
      if (y === null || !Number.isFinite(y) || y < 0 || y > pane.height) continue;
      const level = o.source && levels?.[o.source];
      // Open risk keeps its source and missing-stop warning even at the marker floor.
      const short = o.source === 'external' ? 'EXT' : o.source === 'paper' ? 'PAPER' : 'ACCT';
      const marker =
        short +
        ' ' +
        { entry: '●', target: 'TP', stop: 'SL', order: '◆' }[o.kind] +
        (o.label.includes('NO STOP') ? ' · NO STOP' : '');
      const text =
        level === 'markers' || level === 'off'
          ? marker
          : level === 'compact'
            ? marker + ' ' + o.price.toFixed(this.precision())
            : o.label + (o.pnl ? ' · ' + o.pnl : '');
      const cap = Math.min(220, pane.width - 22);
      const label = measure(text, cap);
      const compact = measure(marker + ' ' + o.price.toFixed(this.precision()), cap);
      out.push({
        id: o.overlayId,
        // The snapshot has no entry time. Order it by the broker observation,
        // never expose this tie-break as an execution timestamp.
        timeMs: o.timeMs ?? o.external?.asOfMs ?? 0,
        priority: o.source === 'paper' ? 3 : 1,
        x: side === 'left' ? 6 : pane.width - 6,
        y,
        side,
        text: label.text,
        compact: { text: compact.text, width: compact.width + 10 },
        width: label.width + 10,
        height: 16,
      });
    }
    return out;
  }

  setOverlays(overlays: PriceOverlay[]): void {
    // Sorted so a stop and an entry at nearly the same price stack in a stable
    // order rather than flickering as the fetch order changes.
    this.axisViews = undefined;
    this.overlays = [...overlays].sort(
      (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.price - b.price,
    );
    this.requestUpdate?.();
  }

  /**
   * Whether the lines widen the price scale's fit (CC-10). On: a stop below the visible low is
   * kept on screen — the line the operator most needs to see. Off: a distant take-profit no
   * longer squashes the candles into a sliver; the lines show when the price range reaches them.
   */
  setFit(fit: boolean): void {
    if (fit === this.fit) return;
    this.fit = fit;
    this.requestUpdate?.();
  }

  /** Null retains the layout's legacy tradeLinesFit behaviour. */
  setFitMode(mode: FitMode | null): void {
    if (mode === this.fitMode) return;
    this.fitMode = mode;
    this.requestUpdate?.();
  }

  /** The Trades layer group's opacity, 0..1 (PR-5). */
  setOpacity(opacity: number): void {
    if (opacity === this.opacity) return;
    this.opacity = opacity;
    this.requestUpdate?.();
  }

  updateAllViews(): void {
    /* projected per frame in draw() */
  }

  autoscaleInfo() {
    if (this.fitMode) {
      if (this.opacity <= 0 || this.fitMode === 'candles') return null;
      let minValue = Infinity;
      let maxValue = -Infinity;
      for (const line of this.overlays) {
        if (!contributes(this.fitMode, line.source ?? 'history') || !Number.isFinite(line.price))
          continue;
        if (line.price < minValue) minValue = line.price;
        if (line.price > maxValue) maxValue = line.price;
      }
      return minValue <= maxValue ? { priceRange: { minValue, maxValue } } : null;
    }
    if (!this.fit || this.overlays.length === 0 || this.opacity <= 0) return null;
    const prices = this.overlays.map((o) => o.price);
    return {
      priceRange: { minValue: Math.min(...prices), maxValue: Math.max(...prices) },
    };
  }

  /** The lines' prices as chips on the price axis, in each line's colour. */
  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const series = this.series();
    if (!series || this.opacity <= 0) return [];
    // LWC stores the adjusted y on wrappers keyed by the *array* identity.
    // A fresh array between alignment and paint loses every collision offset.
    if (this.placement && this.axisViews) return this.axisViews;
    const dp = this.precision();
    // Read at paint time: the views may outlive a scroll or a zoom of the price scale.
    const y = (o: PriceOverlay) =>
      (this.placement ? this.series() : series)?.priceToCoordinate(o.price) ?? null;
    const views = this.overlays.map((o) => ({
      coordinate: () => y(o) ?? -1000,
      text: () => o.price.toFixed(this.placement ? this.precision() : dp),
      textColor: () => '#FFFFFF',
      backColor: () => o.color,
      visible: () => y(o) !== null,
      tickVisible: () => true,
    }));
    if (this.placement) this.axisViews = views;
    return views;
  }

  paneViews() {
    return [
      {
        zOrder: () => 'top' as const,
        renderer: () => ({
          draw: (target: CanvasRenderingTarget2D) => this.draw(target),
        }),
      },
    ];
  }

  private draw(target: CanvasRenderingTarget2D): void {
    const series = this.series();
    if (!series || this.overlays.length === 0 || this.opacity <= 0) {
      this.placement?.publish([]);
      return;
    }

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const w = mediaSize.width;
      const layout = this.placement?.placed(mediaSize);
      const tags = layout && new Map(layout.placed.map((p) => [p.request.id, p]));
      const hits: LineHit[] | undefined = this.placement ? [] : undefined;
      ctx.save();
      ctx.globalAlpha = this.opacity;
      ctx.font = '11px -apple-system, system-ui, sans-serif';
      ctx.textBaseline = 'middle';

      for (const o of this.overlays) {
        const y = series.priceToCoordinate(o.price);
        if (y === null) continue;

        ctx.strokeStyle = o.color;
        ctx.lineWidth = o.kind === 'entry' ? 2 : 1;
        // Stops and targets are dashed so they read as levels price has not
        // reached, while the entry is solid because it already happened.
        ctx.setLineDash(o.style === 'external' ? [1, 3] : o.kind === 'entry' ? [] : [5, 4]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
        ctx.setLineDash([]);

        if (tags && o.overlayId) {
          if (y < 0 || y > mediaSize.height) continue;
          const placed = tags.get(o.overlayId);
          hits?.push({ line: o, y, box: placed?.box });
          // Unplaceable labels stay in the frame overflow and the exposure list.
          if (!placed) continue;
          const { request, leader } = placed;
          if (leader) {
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(request.x, y);
            ctx.lineTo(leader.x, leader.y);
            ctx.stroke();
          }
          continue;
        }

        // The label at the right, against the axis (its price is the axis chip): name, then the
        // P&L in its own colour.
        const name = o.label;
        const pnl = o.pnl ?? '';
        const nameW = ctx.measureText(name).width;
        const pnlW = pnl ? ctx.measureText(pnl).width + 10 : 0;
        const boxW = nameW + 10 + pnlW;
        const x = Math.max(0, w - boxW - 6);
        ctx.fillStyle = o.color;
        ctx.fillRect(x, y - 8, nameW + 10, 16);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(name, x + 5, y);
        if (pnl) {
          const px = x + nameW + 10;
          ctx.fillStyle = o.pnlUp ? '#089981' : '#F23645';
          ctx.fillRect(px, y - 8, pnlW, 16);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(pnl, px + 5, y);
        }
      }
      // Paint opaque tags after every line and leader. A later, near-equal
      // price must never draw a dashed stroke through earlier required text.
      if (tags && hits)
        for (const { line, box } of hits) {
          if (!box) continue;
          const { request, icon } = tags.get(line.overlayId!)!;
          ctx.fillStyle = line.color;
          ctx.fillRect(box.x, box.y, box.width, box.height);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(icon ? '●' : request.text, box.x + (icon ? 1 : 5), box.y + box.height / 2);
        }
      ctx.restore();
      if (hits) this.placement?.publish(hits);
    });
  }
}
