import { isDevMode, signal } from '@angular/core';
import type { IChartApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts';
import { barContaining } from '../chart/plotted-bars';
import type { Bar } from '../datafeed/candle-feed.service';
import type { InstrumentFacts } from '../datafeed/instrument-facts';
import {
  testerSelection,
  type TesterSelection,
  type TesterSource,
} from './inspector/tester-records';
import {
  displayHitAt,
  displayMask,
  type DisplayHitRegion,
  type DisplayHits,
} from '../overlays/overlay-hits';
import type { OverlayRenderer, PriceOverlay } from '../overlays/overlay-renderer';
import { ageAlpha } from './fade';
import { densityFor, type DensityReading } from './density';
import { DisplayFrame, type FrameResult } from './display-frame';
import type { DisplayState, FitMode } from './display-state';
import {
  EdgeIndicatorsPrimitive,
  edgeIndicators,
  type EdgeIndicator,
} from './edge-indicators-primitive';
import {
  externalInspectorRow,
  inspectorBox,
  inspectorPage,
  isInspectable,
  navigationTargets,
  type InspectorRecord,
  type InspectorPage,
  type InspectorRow,
} from './inspector/inspector-model';
import type { DisplayMark, Obstacle, Rect } from './mark-model';
import { LabelMetrics } from './placement/text-metrics';
import type { Pane, PlacedLabel } from './placement/placement';
import { MARK_FONT, TradeMarksPrimitive, type MarkPalette } from './trade-marks-primitive';

export interface ChartDisplayData {
  readonly context: string;
  readonly eventOpacity?: number;
  readonly tester?: TesterSource;
  readonly records: ReadonlyMap<string, InspectorRecord>;
  readonly preferences: DisplayState;
  readonly fit: FitMode;
  readonly units: Pick<InstrumentFacts, 'precision' | 'distanceUnit' | 'distanceLabel'>;
  readonly unavailable: ReadonlySet<number>;
  readonly strategiesReadable: boolean;
}

interface Host {
  element: HTMLElement;
  container: HTMLElement;
  chart(): IChartApi | null;
  price(): ISeriesApi<SeriesType, Time> | null;
  bars(): readonly Bar[];
  cut(): number;
  zone(): string;
  side(): 'left' | 'right';
  palette(): MarkPalette;
  obstacles(pane: Pane, left: number, measure: (font: string, text: string) => number): Obstacle[];
  overlay: OverlayRenderer;
  drawing?: { armed(): boolean; pointer(ev: PointerEvent): void };
  fitOrders(): void;
}

interface Inspection {
  exposureId?: string;
  tester?: TesterSelection;
  ids: string[];
  page: InspectorPage;
  box: Rect;
  pinned: boolean;
  focus?: string;
}

const emptyHits = (): DisplayHits => ({ marks: [], lines: [], edges: [] });

/** One instance per enabled primary chart. No injected services or order API.
 * All three renderers consult this solve, including when a series is replaced. */
export class ChartDisplayLayer {
  private readonly frame = new DisplayFrame(isDevMode());
  private readonly canvas = document.createElement('canvas').getContext('2d')!;
  private readonly metrics = new LabelMetrics((font, text) => {
    this.canvas.font = font;
    return this.canvas.measureText(text).width;
  }, document.fonts);
  private readonly measure = (font: string, text: string) => this.metrics.width(font, text);
  private readonly label = (text: string, cap?: number) => this.metrics.label(MARK_FONT, text, cap);
  private hits: DisplayHits = emptyHits();
  private retired?: (x: number, y: number) => boolean;
  private historyPending = true;
  private readonly paintedDisplay = signal<ChartDisplayData | null>(null);
  private cutMs?: number;
  private zone?: string;
  private data!: ChartDisplayData;
  private lines: readonly PriceOverlay[] = [];
  private opacity = 1;
  private indicators: readonly EdgeIndicator[] = [];
  private readonly density = new Map<'account' | 'paper' | 'external' | 'events', DensityReading>();
  private revision = 0;
  private lastKey = '';
  private lastFrame: FrameResult | null = null;
  private readonly listeners = new AbortController();
  private hoverTimer?: ReturnType<typeof setTimeout>;
  private hoverId = '';
  private keyboardId = '';
  private edgePreview?: EdgeIndicator;
  private navigation?: ReturnType<typeof navigationTargets>;
  private navigationRange = '';
  private press?:
    | { id: number; x: number; y: number; hit: DisplayHitRegion | null }
    | { id: number; drawing: true };
  private swallowClick = false;
  readonly inspection = signal<Inspection | null>(null);
  readonly announcement = signal('');
  readonly hiddenCount = signal(0);
  readonly overflowCount = signal(0);
  readonly marks: TradeMarksPrimitive;
  readonly edges: EdgeIndicatorsPrimitive;

  constructor(private readonly host: Host) {
    this.marks = new TradeMarksPrimitive(
      (pane) => this.placed(pane),
      host.palette,
      (marks) => {
        if (this.historyPending && marks.length) this.navigation = undefined;
        this.historyPending = false;
        this.retired = undefined;
        this.hits = { ...this.hits, marks };
        this.paintedDisplay.set(this.data);
      },
    );
    this.edges = new EdgeIndicatorsPrimitive(
      (pane) => {
        const placement = this.placed(pane);
        return placement ? { placement, indicators: this.indicators } : null;
      },
      host.palette,
      (edges) => (this.hits = { ...this.hits, edges }),
    );
    host.overlay.bindPlacement({
      placed: (pane) => this.placed(pane),
      publish: (lines) => (this.hits = { ...this.hits, lines }),
    });
    const opts = { capture: true, signal: this.listeners.signal };
    // The editable primitive registers on the chart container in capture phase.
    // Listen on its ancestor so ordering cannot depend on series attachment.
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const)
      host.element.addEventListener(type, (ev) => this.pointer(ev), opts);
    for (const type of [
      'click',
      'dblclick',
      'mousedown',
      'mouseup',
      'contextmenu',
      'touchstart',
      'touchmove',
      'touchend',
      'touchcancel',
    ] as const)
      host.element.addEventListener(
        type,
        (ev) => {
          if (!host.container.contains(ev.target as Node)) return;
          if (
            this.press ||
            this.swallowClick ||
            ('clientX' in ev && this.hit(ev.clientX, ev.clientY))
          )
            this.consume(ev);
        },
        { ...opts, passive: false },
      );
    host.container.addEventListener('pointerleave', () => this.cancelHover(), opts);
    host.container.addEventListener('keydown', (ev) => this.key(ev), opts);
    document.fonts?.addEventListener('loadingdone', () => this.invalidate(), {
      signal: opts.signal,
    });
  }

  update(data: ChartDisplayData, lines: readonly PriceOverlay[], opacity: number): void {
    const cutMs = this.host.cut();
    const zone = this.host.zone();
    const refreshRows =
      this.data?.records !== data.records ||
      this.data?.units.precision !== data.units.precision ||
      this.cutMs !== cutMs ||
      this.zone !== zone;
    if (
      this.data?.context !== data.context ||
      this.data.strategiesReadable !== data.strategiesReadable
    ) {
      this.close(false);
      if (this.press && 'hit' in this.press) this.press.hit = null;
      this.retired ??= displayMask(this.hits);
      this.indicators = [];
      this.historyPending = true;
      this.announcement.set('');
      this.hiddenCount.set(0);
      this.overflowCount.set(0);
      this.density.clear();
      this.hits = emptyHits();
      this.lastFrame = null;
    }
    if (
      this.data?.records !== data.records ||
      this.cutMs !== cutMs ||
      this.data?.preferences !== data.preferences ||
      this.data?.eventOpacity !== data.eventOpacity ||
      this.data?.unavailable !== data.unavailable ||
      opacity !== this.opacity
    ) {
      // The old glyphs still intercept pointer events until the next paint,
      // but may no longer be opened or traversed after a filter change.
      this.historyPending = true;
      this.navigation = undefined;
      this.lastFrame = null;
      this.cancelHover();
      const preview = this.inspection();
      if (preview && !preview.pinned && !preview.exposureId) this.close(false);
    }
    const tester = this.inspection()?.tester;
    if (tester && !tester.current(data.tester, cutMs)) this.close(false);
    if (this.data?.preferences.strategyFilter !== data.preferences.strategyFilter)
      this.close(false);
    if (this.data?.records !== data.records) {
      this.frame.setRecords(Array.from(data.records.values(), (r) => r.mark));
    }
    if (
      this.data?.preferences !== data.preferences ||
      this.data?.eventOpacity !== data.eventOpacity ||
      this.data?.unavailable !== data.unavailable ||
      this.opacity !== opacity
    )
      this.frame.setState(data.preferences, opacity, data.unavailable, data.eventOpacity);
    if (this.historyPending || data !== this.data) this.paintedDisplay.set(null);
    this.data = data;
    this.cutMs = cutMs;
    this.zone = zone;
    this.lines = lines;
    this.opacity = opacity;
    // Cancel the target, retaining capture through release and synthetic click.
    if (this.press && 'hit' in this.press && this.press.hit && !this.currentHit(this.press.hit))
      this.press.hit = null;
    if (refreshRows) this.refreshHistory();
    this.refreshExposure();
    this.host.overlay.setFitMode(data.fit);
    this.lastKey = '';
    this.marks.refresh();
  }

  invalidate(): void {
    this.revision++;
    this.lastKey = '';
    this.marks.refresh();
  }

  private left(): number {
    return this.host.chart()?.priceScale('left').width() ?? 0;
  }

  private placed(pane: Pane): FrameResult | null {
    const price = this.host.price(),
      chart = this.host.chart();
    const bars = this.host.bars();
    const scale = chart?.timeScale();
    const range = scale?.getVisibleLogicalRange();
    if (!this.data || !price || !scale || !range || !bars.length) return null;
    const cutMs = this.host.cut();
    const head = bars.length - 1;
    const barSpacing = scale.options().barSpacing;
    const pixelRatio = window.devicePixelRatio || 1;
    // An ordinary tick moves the close. Use two prices fixed for the life of
    // this bar so only actual scale changes invalidate the projected history.
    const base = bars[head].open;
    const a = price.priceToCoordinate(base);
    const b = price.priceToCoordinate(base + (this.data.units.distanceUnit || 1));
    if (a === null || b === null) return null;
    const key = [
      pane.width,
      pane.height,
      range.from,
      range.to,
      barSpacing,
      a,
      b,
      cutMs,
      head,
      pixelRatio,
      this.revision,
    ].join('/');
    if (this.lastFrame && key === this.lastKey) return this.lastFrame;
    const rangeKey = [range.from, range.to, barSpacing, head, cutMs].join('/');
    if (rangeKey !== this.navigationRange) {
      this.navigation = undefined;
      this.navigationRange = rangeKey;
    }
    this.metrics.setPixelRatio(pixelRatio);
    const obstacles = this.host.obstacles(pane, this.left(), this.measure);
    const inspection = this.inspection();

    this.indicators =
      this.opacity > 0 ? edgeIndicators(this.lines, pane, price, this.data.units, this.label) : [];
    this.frame.setPriceTags([
      ...this.host.overlay.priceTags(pane, this.host.side(), this.label, {
        account: this.level('account', barSpacing),
        external: this.level('external', barSpacing),
        paper: this.level('paper', barSpacing),
      }),
      ...this.indicators,
    ]);
    const project = (mark: DisplayMark) => {
      const index = barContaining(bars, mark.timeMs, cutMs);
      if (index < 0) return null;
      const x = scale.logicalToCoordinate(index as Parameters<typeof scale.logicalToCoordinate>[0]);
      const y = price.priceToCoordinate(
        mark.price ?? (mark.barSide === 'above' ? bars[index].high : bars[index].low),
      );
      return x === null || y === null ? null : { x, y, index };
    };
    const result = this.frame.placed({
      ...pane,
      from: range.from,
      to: range.to,
      referenceY: [a, b],
      pixelRatio,
      barSpacing,
      head,
      cutMs,
      project,
      measure: this.label,
      obstacles,
      inspector: inspection
        ? (required) => this.inspectorPlacement(inspection, required, obstacles)
        : undefined,
      obstacleRevision: this.revision,
    });
    this.lastKey = key;
    this.lastFrame = result;
    if (inspection && result.inspector) {
      const { x, y, width, height } = result.inspector;
      const old = inspection.box;
      const left = x + this.left();
      if (left !== old.x || y !== old.y || width !== old.width || height !== old.height)
        this.inspection.set({ ...inspection, box: { x: left, y, width, height } });
    }
    this.hiddenCount.set(result.hidden.length);
    this.overflowCount.set(result.requiredOverflow.length);
    return result;
  }

  private level(source: 'account' | 'external' | 'paper' | 'events', spacing: number) {
    const level = densityFor(
      source,
      this.data.preferences.density?.[source],
      spacing,
      this.density.get(source),
    );
    this.density.set(source, level);
    return level.level;
  }

  eventLevel() {
    return this.level('events', this.host.chart()?.timeScale().options().barSpacing ?? 0);
  }

  historyOpacity(timeMs: number, event: boolean, recordId?: number): number {
    if (this.data.preferences.fade?.on === false) return 1;
    const focus = this.inspection()?.focus;
    const mark = focus ? this.data.records.get(focus)?.mark : null;
    if (!event && mark?.source === 'paper' && mark.recordId === recordId) return 1;
    const bars = this.host.bars();
    const index = barContaining(bars, timeMs, this.host.cut());
    return index < 0 ? 1 : ageAlpha(bars.length - 1 - index, event);
  }

  private hit(clientX: number, clientY: number): DisplayHitRegion | 'retired' | null {
    const pane = this.host.chart()?.paneSize(0);
    if (!pane) return null;
    const rect = this.host.container.getBoundingClientRect();
    const x = clientX - rect.left - this.left(),
      y = clientY - rect.top;
    if (x < 0 || y < 0 || x > pane.width || y > pane.height) return null;
    return this.retired?.(x, y) ? 'retired' : displayHitAt(this.hits, x, y);
  }

  private consume(ev: Event): void {
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }

  private pointer(ev: PointerEvent): void {
    if (!this.host.container.contains(ev.target as Node)) return;
    // Only the first finger can begin an inspection or placement. A pinch
    // over a mark cancels its tap but keeps the mark's capture until release.
    // On bare chart space leave the native touch stream to Lightweight Charts.
    if (ev.pointerType === 'touch' && !ev.isPrimary) {
      if (this.press && 'hit' in this.press) this.press.hit = null;
      ev.stopImmediatePropagation();
      return;
    }
    if (ev.type === 'pointerdown') {
      this.swallowClick = false;
      // A tool can snap directly over an order or a historical mark. Keep
      // the whole gesture above editable listeners even if the tool finishes
      // on pointerdown. The controller still owns all placement decisions.
      if (ev.button === 0 && this.host.drawing?.armed()) {
        this.consume(ev);
        this.close(false);
        this.press = { id: ev.pointerId, drawing: true };
        this.host.drawing.pointer(ev);
        return;
      }
      const hit = this.hit(ev.clientX, ev.clientY);
      if (!hit) {
        this.close(false);
        return;
      }
      this.consume(ev);
      this.cancelHover();
      this.press = {
        id: ev.pointerId,
        x: ev.clientX,
        y: ev.clientY,
        hit: hit !== 'retired' && this.currentHit(hit) ? hit : null,
      };
      this.host.container.setPointerCapture?.(ev.pointerId);
      return;
    }
    if (this.press && this.press.id === ev.pointerId) {
      this.consume(ev);
      if ('drawing' in this.press) {
        if (ev.type !== 'pointermove') this.press = undefined;
        this.host.drawing?.pointer(ev);
        return;
      }
      // Keep capture until release, but a drag cannot become a tap by
      // returning to the mark or the fit chip it started on.
      const { x, y } = this.press;
      if (Math.hypot(ev.clientX - x, ev.clientY - y) > 5) this.press.hit = null;
      if (ev.type === 'pointermove') return;
      const { hit } = this.press;
      this.press = undefined;
      this.swallowClick = true;
      if (ev.type === 'pointerup' && hit) this.open(hit, true);
      return;
    }
    if (ev.type !== 'pointermove' || ev.buttons || this.inspection()?.pinned) return;
    if (this.host.drawing?.armed()) {
      this.cancelHover();
      return;
    }
    const hit = this.hit(ev.clientX, ev.clientY);
    const id = hit && hit !== 'retired' && this.currentHit(hit) && this.id(hit);
    if (id && this.hoverId === id) return;
    this.cancelHover();
    if (!hit || hit === 'retired' || !id) return;
    this.hoverId = id;
    this.hoverTimer = setTimeout(() => this.open(hit, false), 150);
  }

  private id(hit: DisplayHitRegion): string | undefined {
    if (hit.type === 'edge') return hit.indicator.id;
    if (hit.type === 'exposure') return hit.line.overlayId;
    return hit.cluster.primary.mark.id;
  }

  private cancelHover(): void {
    clearTimeout(this.hoverTimer);
    if (this.hoverId && !this.inspection()?.pinned) this.close(false);
    this.hoverId = '';
  }

  /** A poll can deliver new inputs before the host or canvas has updated.
   * Null waits for that paint. An empty painted frame really has no fills. */
  exportRecords(data: ChartDisplayData): InspectorRecord[] | null {
    if (this.paintedDisplay() !== data || this.historyPending || this.host.cut() !== this.cutMs)
      return null;
    return this.paintedRecords(data);
  }

  /** C40. An earlier paint can still be intercepting clicks. Never give
   * those hits, suppressed marks or the inspector's hidden list to an export. */
  paintedRecords(data: ChartDisplayData): InspectorRecord[] {
    if (
      data !== this.data ||
      this.historyPending ||
      this.host.cut() !== this.cutMs ||
      this.opacity <= 0
    )
      return [];
    const records: InspectorRecord[] = [];
    for (const hit of this.hits.marks) {
      for (const { mark } of hit.cluster.members) {
        const record = data.records.get(mark.id);
        if (record?.mark === mark && mark.timeMs < this.host.cut()) records.push(record);
      }
    }
    return records;
  }

  /** The first row is the one shown and announced in a keyboard preview.
   * A cluster's representative can be a different fill (usually the newest).
   * Never use a stale id after a hover, series change or filter update. */
  focusedTrade(data: ChartDisplayData | null = this.data): InspectorRecord | undefined {
    const preview = this.inspection();
    if (
      data !== this.data ||
      this.host.cut() !== this.cutMs ||
      !this.keyboardId ||
      this.hoverId ||
      this.historyPending ||
      !preview ||
      preview.pinned ||
      preview.focus !== this.keyboardId
    )
      return undefined;
    const row = preview.page.rows[0];
    const record = row && this.data.records.get(row.id);
    return record && isInspectable(record) && record.mark.timeMs < this.host.cut()
      ? record
      : undefined;
  }

  private key(ev: KeyboardEvent): void {
    if (ev.altKey && (ev.code === 'BracketRight' || ev.code === 'BracketLeft')) {
      this.consume(ev);
      this.cancelHover();
      // A preview is itself an obstacle. Keep the pre-preview hit list for
      // the traversal so moving it cannot delete the next target.
      const list = (this.navigation ??= navigationTargets(
        this.historyPending ? { ...this.hits, marks: [] } : this.hits,
      ));
      if (!list.length) {
        this.navigation = undefined;
        this.announcement.set('No marks in view');
        return;
      }
      const index = list.findIndex((t) => t.id === this.keyboardId);
      const next = ev.code === 'BracketRight' ? index + 1 : index < 0 ? list.length - 1 : index - 1;
      const item = list[(next + list.length) % list.length];
      this.keyboardId = item.id;
      this.open(item.region, false);
    } else if (ev.key === 'Enter' && this.keyboardId) {
      // Let the page shortcut inspect a trade. A non-trade (e.g. an
      // exposure edge) must never receive this as a plain Enter.
      if (ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        if (ev.repeat || ev.isComposing || !this.focusedTrade()) this.consume(ev);
        return;
      }
      this.consume(ev);
      if (this.pinPreview()) return;
      const target = (this.navigation ?? navigationTargets(this.hits)).find(
        (t) => t.id === this.keyboardId,
      );
      if (target) this.open(target.region, true);
    } else if (ev.key === 'Escape' && (this.inspection() || this.edgePreview)) {
      this.consume(ev);
      this.close();
    }
  }

  /** Enter pins the marks the preview shows and announced. A resize solves the
   * pane again, and the preview itself can then take its mark's place or the
   * mark can join another group, so the hit list may no longer have this id. */
  private pinPreview(): boolean {
    const preview = this.inspection();
    if (
      !preview ||
      preview.pinned ||
      preview.exposureId ||
      this.hoverId ||
      this.historyPending ||
      preview.focus !== this.keyboardId
    )
      return false;
    const { ids, focus } = preview;
    this.show(inspectorPage(ids, this.data.records, this.context()), ids, true, { focus });
    return true;
  }

  private context() {
    return {
      zone: this.host.zone(),
      nowMs: Date.now(),
      strategiesReadable: this.data.strategiesReadable,
      cutMs: this.host.cut(),
      priceDecimals: this.data.units.precision,
    };
  }

  // A painted hit can outlive a poll, permission change or layer toggle.
  // Keep blocking the old pixels until repaint. Only read the current line.
  private liveLine(id?: string): PriceOverlay | undefined {
    return id && this.opacity > 0 ? this.lines.find((line) => line.overlayId === id) : undefined;
  }

  private exposureRow(line: PriceOverlay): InspectorRow | null {
    // Live snapshots can postdate the last weekend bar. Replay has no live lines.
    if (line.external)
      return externalInspectorRow(line.external, { ...this.context(), cutMs: undefined });
    return {
      id: line.overlayId!,
      recordId: String(line.recordId ?? line.overlayId),
      badge: line.source === 'account' ? 'Account' : 'Paper',
      summary: line.label,
      fields: [
        { name: 'Price', value: String(line.price) },
        ...(line.pnl ? [{ name: 'P&L', value: line.pnl }] : []),
      ],
    };
  }

  private currentEdge({ line }: EdgeIndicator): boolean {
    return this.liveLine(line.overlayId)?.price === line.price;
  }

  private currentHit(hit: DisplayHitRegion): boolean {
    if (hit.type === 'edge') return this.currentEdge(hit.indicator);
    if (hit.type === 'exposure') return !!this.liveLine(hit.line.overlayId);
    return !this.historyPending;
  }

  private refreshHistory(): void {
    const current = this.inspection();
    if (!current || current.exposureId) return;
    // IDs can survive a correction or a change of price precision. Replace
    // the text in place so the pin, page and keyboard focus stay put.
    const page = inspectorPage(
      current.ids,
      current.tester?.rows ?? this.data.records,
      this.context(),
      current.page.index,
    );
    if (page.total !== current.ids.length) {
      this.close(false);
      return;
    }
    this.inspection.set({ ...current, page });
    this.announcePage(page);
  }

  private refreshExposure(): void {
    if (this.edgePreview && !this.currentEdge(this.edgePreview)) this.close(false);
    const current = this.inspection();
    if (!current?.exposureId) return;
    const line = this.liveLine(current.exposureId);
    const row = line && this.exposureRow(line);
    if (!row) {
      this.close(false);
      return;
    }
    const page = { ...current.page, rows: [row] };
    this.inspection.set({ ...current, page });
    this.announcePage(page);
  }

  private open(hit: DisplayHitRegion, pinned: boolean): void {
    if (hit.type === 'edge') {
      if (!this.currentEdge(hit.indicator)) return;
      this.edgePreview = hit.indicator;
      this.inspection.set(null);
      this.frame.setFocus({});
      this.invalidate();
      this.announcement.set(hit.indicator.description + ' · Enter to include active orders');
      if (pinned) {
        this.close();
        this.host.fitOrders();
        this.announcement.set('Including active orders for this view only');
      }
      return;
    }
    if (hit.type === 'exposure') {
      const line = this.liveLine(hit.line.overlayId);
      const row = line && this.exposureRow(line);
      if (!row) return;
      this.show({ total: 1, start: 0, index: 0, lastPage: 0, rows: [row] }, [], pinned, {
        exposureId: row.id,
      });
    } else {
      if (this.historyPending) return;
      const ids = hit.cluster.members.map((m) => m.mark.id);
      this.show(inspectorPage(ids, this.data.records, this.context()), ids, pinned, {
        focus: this.id(hit),
      });
    }
  }

  private inspectorPlacement(
    { page, pinned, focus, tester }: Pick<Inspection, 'page' | 'pinned' | 'focus' | 'tester'>,
    required: readonly PlacedLabel[],
    obstacles: readonly Obstacle[],
  ): Obstacle | null {
    const chart = this.host.chart(),
      price = this.host.price();
    if (!chart || !price || !page.total) return null;
    const pane = chart.paneSize(0);
    const scale = chart.timeScale();
    const mark = focus && (tester?.rows ?? this.data.records).get(focus)?.mark;
    const i = mark ? barContaining(this.host.bars(), mark.timeMs, this.host.cut()) : -1;
    const bar = this.host.bars()[i];
    const w = scale.options().barSpacing;
    const x = bar
      ? scale.logicalToCoordinate(i as Parameters<typeof scale.logicalToCoordinate>[0])
      : null;
    const hi = bar ? price.priceToCoordinate(bar.high) : null;
    const lo = bar ? price.priceToCoordinate(bar.low) : null;
    const candle =
      x != null && hi != null && lo != null
        ? { x: x - w / 2, width: w, y: Math.min(hi, lo), height: Math.abs(hi - lo) }
        : { x: 0, y: 0, width: 0, height: pane.height };
    return inspectorBox(
      pane,
      candle,
      {
        width: 324,
        height: page.total > 1 && pinned ? 370 : 255,
      },
      [
        ...required.filter((label) => label.request.priority <= 2).map((label) => label.box),
        ...obstacles.filter((r) => r.kind !== 'pine' && r.kind !== 'events'),
      ],
    );
  }

  inspectTester(
    scriptKey: string,
    numbers: readonly number[],
    bar: number | undefined,
    data: ChartDisplayData = this.data,
  ): void {
    if (data !== this.data || this.cutMs !== this.host.cut()) return;
    const source = this.data.tester;
    if (!source || source.key !== scriptKey) return;
    const tester = testerSelection(source, numbers, bar, this.host.cut());
    const rows = tester.rows;
    const ids = [...rows.keys()];
    if (!ids.length) return;
    this.show(inspectorPage(ids, rows, this.context()), ids, true, {
      focus: ids[0],
      tester,
    });
  }

  private announcePage(page: InspectorPage): void {
    const row = page.rows[0];
    this.announcement.set(
      [
        page.total === 1 ? '1 mark' : page.total + ' marks',
        row.badge,
        row.summary,
        '#' + row.recordId,
      ].join(' · '),
    );
  }

  private show(
    page: InspectorPage,
    ids: string[],
    pinned: boolean,
    { focus, tester, exposureId }: Pick<Inspection, 'focus' | 'tester' | 'exposureId'> = {},
  ): void {
    const mark = focus && this.data.records.get(focus)?.mark;
    const box = this.inspectorPlacement(
      { page, pinned, focus, tester },
      this.lastFrame?.placed ?? [],
      [],
    );
    if (!box) return;
    this.edgePreview = undefined;
    if (pinned && !this.inspection()?.pinned) this.host.container.focus({ preventScroll: true });
    this.inspection.set({
      page,
      ids,
      pinned,
      exposureId,
      focus,
      tester,
      box: { ...box, x: box.x + this.left() },
    });
    this.announcePage(page);
    const markIds = new Set<string>();
    if (mark) {
      for (const row of this.data.records.values()) {
        const other = row.mark;
        if (
          other.source === mark.source &&
          other.sourceClass === mark.sourceClass &&
          other.recordId === mark.recordId
        )
          markIds.add(other.id);
      }
    }
    this.frame.setFocus(
      pinned ? { selected: focus, linked: markIds } : { hovered: focus, linked: markIds },
    );
    this.invalidate();
  }

  hidden(): void {
    const ids = this.lastFrame?.hidden.map((record) => record.id) ?? [];
    this.show(inspectorPage(ids, this.data.records, this.context()), ids, true);
  }

  focus(id: string): void {
    if (!this.record(id)) return;
    const tester = this.inspection()?.tester;
    this.show(inspectorPage([id], tester?.rows ?? this.data.records, this.context()), [id], true, {
      focus: id,
      tester,
    });
  }

  page(index: number): void {
    const current = this.inspection();
    if (!current) return;
    this.show(
      inspectorPage(current.ids, current.tester?.rows ?? this.data.records, this.context(), index),
      current.ids,
      true,
      { focus: current.focus, tester: current.tester },
    );
  }

  /** Focus mode restores a saved selection explicitly. A delayed row action
   * may never take this path, even if another account reused its mark id. */
  restore(id: string | null): void {
    this.close(false);
    if (!id || !this.data?.records.has(id)) return;
    this.show(inspectorPage([id], this.data.records, this.context()), [id], true, { focus: id });
  }

  /** Check both sides of the host effect. An input can change before update()
   * runs, and a button can outlive its page until the next DOM render. */
  currentPage(page: InspectorPage, data: ChartDisplayData | null): boolean {
    const current = this.inspection();
    return (
      !!current?.pinned &&
      current.page === page &&
      data === this.data &&
      this.cutMs === this.host.cut() &&
      (!current.tester || current.tester.current(this.data.tester, this.cutMs))
    );
  }

  record(id: string): InspectorRecord | undefined {
    const current = this.inspection();
    if (
      !current?.pinned ||
      this.host.cut() !== this.cutMs ||
      !current.page.rows.some((row) => row.id === id)
    )
      return undefined;
    return (current.tester?.rows ?? this.data.records).get(id);
  }

  close(restore = true): void {
    clearTimeout(this.hoverTimer);
    this.hoverId = '';
    this.keyboardId = '';
    this.navigation = undefined;
    if (this.edgePreview || this.inspection()) this.announcement.set('');
    this.edgePreview = undefined;
    if (this.inspection()) {
      this.inspection.set(null);
      this.frame.setFocus({});
      this.invalidate();
      if (restore) this.host.container.focus({ preventScroll: true });
    }
  }

  destroy(): void {
    this.paintedDisplay.set(null);
    clearTimeout(this.hoverTimer);
    this.listeners.abort();
    this.metrics.destroy();
    this.host.overlay.bindPlacement(undefined);
  }
}
