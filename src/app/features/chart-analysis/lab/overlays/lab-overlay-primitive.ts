import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  IChartApi,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';

import { xAtLogical } from '../../chart/time-x';
import {
  freshnessWord,
  logicalAt,
  zoneShiftMs,
  type FreshnessStrip,
  type OverlayBand,
} from './overlay-geometry';

/**
 * P2-D · one research-ledger overlay on the price pane: the freshness strip (bottom) or the exposure / laboratory-trial
 * window bands (top). It draws what the component hands it (already cut at the replay head) and nothing else.
 * "Windows already looked at": the ledger's information, never a result.
 */

export type LabOverlayLayer =
  | { kind: 'freshness'; strip: FreshnessStrip }
  | { kind: 'exposure' | 'lab-trials'; bands: readonly OverlayBand[] };

/** Freshness state colours (fill, translucent so bars stay readable). */
const STATE_FILL: Record<string, string> = {
  Untouched: 'rgba(38,166,154,0.45)',
  DevelopmentUsed: 'rgba(255,167,38,0.55)',
  Spent: 'rgba(239,83,80,0.6)',
};
const BAND_FILL = { exposure: 'rgba(41,98,255,0.32)', 'lab-trials': 'rgba(171,71,188,0.36)' };
const BAND_STROKE = { exposure: 'rgba(41,98,255,0.85)', 'lab-trials': 'rgba(171,71,188,0.9)' };

/** Strip geometry (px). The bottom 24 px stay free for the economic-event lane. */
export const STRIP = { bottomGap: 24, laneHeight: 5, laneGap: 1 } as const;
export const BANDS = { top: 6, laneHeight: 9, laneGap: 2, stackGap: 6 } as const;

export class LabOverlayPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate?: () => void;
  private layer: LabOverlayLayer;

  /**
   * @param visibleFromUtcMs the port's UTC time of the first visible bar (to read the display-zone shift).
   * @param stackOffset bands only: how many lanes of another band overlay sit above this one.
   */
  constructor(
    layer: LabOverlayLayer,
    private readonly visibleFromUtcMs: () => number | null,
    private readonly stackOffset: () => number = () => 0,
  ) {
    this.layer = layer;
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = undefined;
  }

  set(layer: LabOverlayLayer): void {
    this.layer = layer;
    this.requestUpdate?.();
  }

  current(): LabOverlayLayer {
    return this.layer;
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
    const scale = this.chart?.timeScale();
    const series = this.series;
    if (!scale || !series) return;
    const seconds = series.data().map((d) => Number(d.time));
    const logical = scale.getVisibleLogicalRange();
    if (!logical || seconds.length < 2) return;
    const shift = zoneShiftMs(seconds, logical.from, this.visibleFromUtcMs());
    const xOf = (ms: number): number | null => {
      const l = logicalAt(seconds, shift, ms);
      return l === null ? null : xAtLogical(scale, l);
    };
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save();
      ctx.font = '10px sans-serif';
      ctx.textBaseline = 'middle';
      if (this.layer.kind === 'freshness') this.drawStrip(ctx, mediaSize, this.layer.strip, xOf);
      else this.drawBands(ctx, mediaSize, this.layer.kind, this.layer.bands, xOf);
      ctx.restore();
    });
  }

  private drawStrip(
    ctx: CanvasRenderingContext2D,
    size: { width: number; height: number },
    strip: FreshnessStrip,
    xOf: (ms: number) => number | null,
  ): void {
    const lanes = strip.lanes.length;
    if (lanes === 0) return;
    const bottom = size.height - STRIP.bottomGap;
    for (const c of strip.cells) {
      const x0 = xOf(c.fromMs);
      const x1 = xOf(c.toMs);
      if (x0 === null || x1 === null || x1 < 0 || x0 > size.width) continue;
      const lane = strip.lanes.indexOf(c.lane);
      const y = bottom - (lanes - lane) * (STRIP.laneHeight + STRIP.laneGap);
      const left = Math.max(0, x0);
      const w = Math.max(1, Math.min(size.width, x1) - left - 1);
      ctx.fillStyle = STATE_FILL[c.state] ?? 'rgba(120,123,134,0.45)';
      ctx.fillRect(left, y, w, STRIP.laneHeight);
      if (c.lowerBound) {
        ctx.strokeStyle = 'rgba(120,123,134,0.9)';
        ctx.setLineDash([2, 2]);
        ctx.strokeRect(left + 0.5, y + 0.5, w - 1, STRIP.laneHeight - 1);
        ctx.setLineDash([]);
      }
      if (c.confirmationSpent) {
        // Confirmation-spent mark: a dark tick at the month's start.
        ctx.fillStyle = 'rgba(183,28,28,0.95)';
        ctx.fillRect(left, y - 2, 2, STRIP.laneHeight + 4);
      }
      if (lane === lanes - 1 && w > 90) {
        ctx.fillStyle = 'rgba(120,123,134,0.95)';
        ctx.fillText(freshnessWord(c.state, c.trials), left + 3, y + STRIP.laneHeight + 7);
      }
    }
  }

  private drawBands(
    ctx: CanvasRenderingContext2D,
    size: { width: number; height: number },
    kind: 'exposure' | 'lab-trials',
    bands: readonly OverlayBand[],
    xOf: (ms: number) => number | null,
  ): void {
    const offset = this.stackOffset();
    const top =
      BANDS.top + (offset > 0 ? offset * (BANDS.laneHeight + BANDS.laneGap) + BANDS.stackGap : 0);
    for (const b of bands) {
      const x0 = xOf(b.fromMs);
      const x1 = xOf(b.toMs);
      if (x0 === null || x1 === null || x1 < 0 || x0 > size.width) continue;
      const y = top + b.lane * (BANDS.laneHeight + BANDS.laneGap);
      const left = Math.max(0, x0);
      const w = Math.max(2, Math.min(size.width, x1) - left);
      ctx.fillStyle = BAND_FILL[kind];
      ctx.fillRect(left, y, w, BANDS.laneHeight);
      ctx.strokeStyle = BAND_STROKE[kind];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left + 0.5, y);
      ctx.lineTo(left + 0.5, y + BANDS.laneHeight);
      if (!b.clipped) {
        ctx.moveTo(left + w - 0.5, y);
        ctx.lineTo(left + w - 0.5, y + BANDS.laneHeight);
      }
      ctx.stroke();
      const text = `${b.producerKind} · ${b.trialCount} trial${b.trialCount === 1 ? '' : 's'}`;
      if (w > ctx.measureText(text).width + 6) {
        ctx.fillStyle = BAND_STROKE[kind];
        ctx.fillText(text, left + 3, y + BANDS.laneHeight / 2);
      }
    }
  }
}
