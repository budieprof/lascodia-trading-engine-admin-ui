import type { Page } from '@playwright/test';
import type { IChartApi, Logical, ISeriesApi, SeriesType } from 'lightweight-charts';
import type {
  ChartDisplayLayer,
  ChartDisplayData,
} from '../../src/app/features/chart-analysis/display/chart-display-layer';
import type { FrameResult } from '../../src/app/features/chart-analysis/display/display-frame';
import type { DisplayHits } from '../../src/app/features/chart-analysis/overlays/overlay-hits';
import type { ChartOverlaySettings } from '../../src/app/features/chart-analysis/pages/chart-analysis-page/chart-overlay-settings';
import type { ChartScriptLayer } from '../../src/app/features/chart-analysis/scripts/script-layers';
import type { FitMode } from '../../src/app/features/chart-analysis/display/display-state';
import type { PriceOverlay } from '../../src/app/features/chart-analysis/overlays/overlay-renderer';
import {
  DENSE_CANDLES,
  DENSE_PAPER,
} from '../../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';

// Observe the actual Angular dev build. No debug surface is shipped in the console.
interface Host {
  chart: IChartApi;
  price: ISeriesApi<SeriesType>;
  volume: ISeriesApi<'Histogram'>;
  readable(): Pick<ChartDisplayLayer, 'inspection'> & {
    lastFrame: FrameResult;
    hits: DisplayHits;
    frame: { history: ReadonlyMap<string, { level: string }> };
  };
  displayData(): ChartDisplayData | null;
  overlays(): PriceOverlay[];
  markers(): { time: number; price?: number }[];
  scriptResults(): ChartScriptLayer[];
  scriptLayers: {
    list(): {
      mainLayers: { hits: { x: number; y: number; w: number; h: number; trades?: number[] }[] };
    }[];
  };
}
interface ChartPage {
  resolution(): string;
  barsFor(): { resolution: string } | null;
  scriptRuns(): { item: { key: string }; resolution: string }[];
  engine: {
    formingByKey: Map<string, number | null>;
    scriptRepaints(): ReadonlyMap<string, string>;
    warmSessions: { all(): unknown[] };
    resyncing: { size: number };
  };
  liveQuote(): { bid: number } | null;
  subscribedSymbols: Set<string>;
  realtime: { messages: { observers: unknown[] }; standing: Map<string, unknown> };
  scheduler: { jobs: Map<string, unknown> };
  workspace: {
    flush(): Promise<void>;
    refreshIfNewer(): Promise<void>;
    active(): { id: number | null };
  };
  overlaySettings: ChartOverlaySettings;
  chooseFit(mode: FitMode): void;
  scaleMode: { set(mode: 'normal' | 'log' | 'percent' | 'indexed'): void };
  invertScale: { set(value: boolean): void };
  theme: { setTheme(theme: 'light' | 'dark'): void };
  tradeLayers: { paperTrades(): unknown[]; openPositions(): unknown[]; workingOrders(): unknown[] };
}

export const anchors = DENSE_PAPER.flatMap((row) =>
  (['entry', 'exit'] as const).map((kind) => {
    const timeMs = Date.parse((kind === 'entry' ? row.entryAt : row.closedAt)!);
    const index = DENSE_CANDLES.findIndex(
      (bar) => Date.parse(bar.timestamp) === Math.floor(timeMs / 3600000) * 3600000,
    );
    return {
      id: 'paper:paper:' + row.id + ':' + kind,
      timeMs,
      index,
      price: kind === 'entry' ? row.entryPrice : row.exitPrice,
    };
  }),
);

export async function instrumentChart(page: Page, measureAxis = false) {
  return page.evaluateHandle((capture) => {
    const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
    const host = ng.getComponent(document.querySelector('app-chart-host')!) as Host;
    const chartPage = ng.getComponent(
      document.querySelector('app-chart-analysis-page')!,
    ) as ChartPage;
    const settle = async () => {
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
    };
    // Two labels of one canvas overlap when their centres are closer than half their heights together.
    const overlaps = (rows: { text: string; y: number; height: number }[], height: number) =>
      rows.flatMap((a, i) =>
        a.y < 0 || a.y > height
          ? []
          : rows
              .slice(i + 1)
              .filter((b) => Math.abs(a.y - b.y) < (a.height + b.height) / 2)
              .map((b) => 'axis collision ' + a.text + ' ' + b.text + ' at ' + a.y + '/' + b.y),
      );
    // LWC draws numeric price chips on the axis canvas outside the pane.
    // Measure its paint calls too, independently of console placement metadata.
    const axis = new WeakMap<
      HTMLCanvasElement,
      { frame: number | null; rows: { text: string; y: number; height: number }[] }
    >();
    if (!capture) return { host, chartPage, settle, axis, overlaps };
    const context = CanvasRenderingContext2D.prototype;
    // LWC can repaint twice during a single animation frame. Its opaque
    // background replaces the previous pixels, including all old labels.
    const fill = context.fillRect;
    context.fillRect = function (x, y, w, h) {
      if (
        this.globalCompositeOperation === 'copy' &&
        !x &&
        !y &&
        w === this.canvas.width &&
        h === this.canvas.height
      )
        axis.delete(this.canvas);
      fill.call(this, x, y, w, h);
    };
    // The upper canvas, which holds the crosshair's label, is wiped with clearRect instead.
    const clear = context.clearRect;
    context.clearRect = function (x, y, w, h) {
      if (!x && !y && w === this.canvas.width && h === this.canvas.height) axis.delete(this.canvas);
      clear.call(this, x, y, w, h);
    };
    const paint = context.fillText;
    context.fillText = function (text, x, y, ...rest) {
      paint.call(this, text, x, y, ...rest);
      if (!/^\d+\.\d{5}$/.test(text) && !/^(?:\d+:|Stale|Delayed|Live)/i.test(text)) return;
      const frame = document.timeline.currentTime as number;
      let last = axis.get(this.canvas);
      if (!last || last.frame !== frame) {
        last = { frame, rows: [] };
        axis.set(this.canvas, last);
      }
      const matrix = this.getTransform();
      const metrics = this.measureText(text);
      last.rows.push({
        text,
        y: y * matrix.d + matrix.f,
        height: (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent) * matrix.d,
      });
    };
    return { host, chartPage, settle, axis, overlaps };
  }, measureAxis);
}

export type Probe = Awaited<ReturnType<typeof instrumentChart>>;

export function snapshot(probe: Probe) {
  return probe.evaluate(async ({ host, settle, axis, overlaps }, inputs) => {
    await settle();
    const chart = host.chart;
    const pane = chart.paneSize(0);
    const scale = chart.timeScale();
    const left = chart.priceScale('left').width();
    const plot = document.querySelector('app-chart-host .chart-host')!.getBoundingClientRect();
    const { lastFrame: frame, hits, inspection } = host.readable();
    const expected = inputs
      .filter(({ index }) => {
        const x = scale.logicalToCoordinate(index as Logical);
        return x != null && x >= 0 && x <= pane.width;
      })
      .map(({ id }) => id)
      .sort();
    const members = hits.marks.flatMap((hit) => hit.cluster.members.map(({ mark }) => mark.id));
    const hidden = frame.hidden.map((m) => m.id);
    const boxes = frame.placed.map(({ request, box }) => ({ id: request.id, ...box }));
    const errors: string[] = [];
    // The 22 px lane and its two-pixel gap must survive a resize, including
    // changes in the strip's height once the hidden count arrives.
    const lane = pane.height * host.volume.priceScale().options().scaleMargins.bottom;
    if (Math.abs(lane - 24) > 0.001) errors.push('volume lane reserved ' + lane + ' px');
    const strip = document.querySelector('[data-testid=exposure-strip]')!;
    const bounds = strip.getBoundingClientRect();
    const summary = [...strip.querySelectorAll('.summary > *, .warnings > *, :scope > button')].map(
      (el) => el.getBoundingClientRect(),
    );
    if (!summary.length || bounds.bottom > plot.top)
      errors.push('exposure strip covers the plot or is empty');
    for (const [i, a] of summary.entries()) {
      if (
        a.left < 0 ||
        a.right > innerWidth ||
        !a.width ||
        !a.height ||
        a.top < bounds.top ||
        a.bottom > bounds.bottom
      )
        errors.push('clipped exposure or warning ' + i);
      for (const b of summary.slice(i + 1))
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
          errors.push('exposure or warning overlap ' + i);
    }
    const chips: string[] = [];
    for (const canvas of document.querySelectorAll<HTMLCanvasElement>('app-chart-host canvas')) {
      const rect = canvas.getBoundingClientRect();
      if (rect.left < plot.left + left + pane.width - 1 || !rect.height) continue;
      // Plain scale ticks are background text, overpainted by the opaque
      // chips. Include the last close, Pine high, warnings and every live tag.
      const foreground = new Set([
        ...hits.lines.map((h) => h.line.price.toFixed(5)),
        '1.14856',
        '1.14891',
      ]);
      const rows = (axis.get(canvas)?.rows ?? []).filter(
        (row) => !row.text.includes('.') || foreground.has(row.text),
      );
      chips.push(...rows.filter((r) => r.y >= 0 && r.y <= canvas.height).map((r) => r.text));
      errors.push(...overlaps(rows, canvas.height));
    }
    for (const text of ['1.14856', '1.14891'])
      if (!chips.includes(text)) errors.push('missing close or Pine chip ' + text);
    for (const { line } of hits.lines)
      if (!chips.includes(line.price.toFixed(5))) errors.push('missing axis chip ' + line.price);
    const current = inspection();
    const inspector = document.querySelector('app-mark-inspector')?.getBoundingClientRect();
    if (inspector) {
      const box = {
        id: 'inspector',
        x: inspector.left - plot.left - left,
        y: inspector.top - plot.top,
        width: inspector.width,
        height: inspector.height,
      };
      boxes.push(box);
      const anchor = inputs.find((item) => item.id === current?.focus);
      if (anchor) {
        const x = scale.logicalToCoordinate(anchor.index as Logical)!;
        const bar = host.price.dataByIndex(anchor.index) as { high: number; low: number };
        const y1 = host.price.priceToCoordinate(bar.high)!;
        const y2 = host.price.priceToCoordinate(bar.low)!;
        if (
          box.x <= x &&
          x <= box.x + box.width &&
          box.y < Math.max(y1, y2) &&
          box.y + box.height > Math.min(y1, y2)
        )
          errors.push('inspector obscures wick');
      }
    }
    for (const [i, a] of boxes.entries()) {
      if (a.x < 0 || a.y < 0 || a.x + a.width > pane.width || a.y + a.height > pane.height)
        errors.push('clipped ' + a.id);
      for (const b of boxes.slice(i + 1))
        if (
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height
        )
          errors.push(a.id + ' overlaps ' + b.id);
    }
    for (const { request, icon, leader } of frame.placed) {
      if (request.priority <= 2 && (icon || !request.text))
        errors.push('missing text ' + request.id);
      if (leader && Math.hypot(leader.x - request.x, leader.y - request.y) > 24)
        errors.push('leader ' + request.id);
    }
    for (const req of frame.requiredOverflow) errors.push('required overflow ' + req.id);
    if (
      current?.focus &&
      current.pinned &&
      !frame.placed.some(({ request }) => request.priority === 2 && request.id === current.focus)
    )
      errors.push('missing selected ' + current.focus);
    const lines = [
      ...hits.lines.filter((hit) => hit.box).map((hit) => hit.line),
      ...hits.edges.map((hit) => hit.indicator.line),
    ];
    const target = hits.marks.find((hit) =>
      hit.cluster.members.some(({ mark }) => mark.id === 'paper:paper:7001:entry'),
    );
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      spacing: scale.options().barSpacing,
      errors,
      chips,
      debug: frame.requiredOverflow.length
        ? {
            missing: frame.requiredOverflow,
            placed: frame.placed.filter((r) => r.request.priority === 1),
          }
        : undefined,
      expected,
      recovered: [...members, ...hidden].sort(),
      hidden: hidden.length,
      prices: lines.map((line) => line.price).sort(),
      selected: current?.focus,
      pinned: !!current?.pinned,
      point: target && {
        x: plot.x + left + target.x + target.width / 2,
        y: plot.y + target.y + target.height / 2,
      },
    };
  }, anchors);
}
