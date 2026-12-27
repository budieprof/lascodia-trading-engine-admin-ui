import { Injector, runInInjectionContext } from '@angular/core';
import { Subject, of } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import { ChartDrawingsService, type ChartDrawingDto } from '@core/services/chart-drawings.service';
import { DrawingGroups } from './ui/drawing-groups.service';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { DrawingController } from './drawing-controller';
import { DrawingStore, fromDto } from './drawing-store.service';
import type { Bar } from '../datafeed/candle-feed.service';

/**
 * Drawing on the studies' panes (DR-07 / DR-I10). The chart is faked to the parts the controller reads: two panes
 * stacked in a container (price 0–300 px, RSI 300–450 px, a script pane 450–520 px), a time scale of 10 px per H1
 * bar, and a scale per pane.
 */
const T0 = Date.UTC(2026, 9, 5, 0);
const H = 3_600_000;
const bars: Bar[] = Array.from({ length: 50 }, (_, i) => ({
  time: T0 + i * H,
  open: 1.1,
  high: 1.11,
  low: 1.09,
  close: 1.1,
  volume: 1,
}));

function rect(top: number, height: number): DOMRect {
  return {
    left: 0,
    top,
    right: 800,
    bottom: top + height,
    width: 800,
    height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function fakeSeries(paneIndex: number, toPrice: (y: number) => number, toY: (p: number) => number) {
  const attached: unknown[] = [];
  const series = {
    attached,
    coordinateToPrice: (y: number) => toPrice(y),
    priceToCoordinate: (p: number) => toY(p),
    getPane: () => ({ paneIndex: () => paneIndex }),
    attachPrimitive: (p: unknown) => attached.push(p),
    detachPrimitive: (p: unknown) => attached.splice(attached.indexOf(p), 1),
    options: () => ({ priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }),
  };
  return series;
}

function setup(
  readability = false,
  pending?: Subject<{ status: boolean; data: ChartDrawingDto[] }>,
) {
  localStorage.clear();
  const injector = Injector.create({
    providers: [
      {
        provide: FeatureFlagsService,
        useValue: { isOn: (key: string) => key === 'chart-readability' && readability },
      },
      { provide: DrawingGroups, useValue: new DrawingGroups() },
      {
        provide: ChartDrawingsService,
        useValue: {
          list: () => pending ?? of({ status: true, data: [] }),
          sync: () => of({ status: true, data: [] }),
          syncOnUnload: () => undefined,
        },
      },
      { provide: RealtimeService, useValue: { on: () => new Subject().asObservable() } },
    ],
  });
  const store = runInInjectionContext(injector, () => new DrawingStore());
  store.setScope('EURUSD', '60');

  // Price pane: y 0..300 ↔ 1.20..0.90; RSI pane: y 0..150 ↔ 100..0.
  const price = fakeSeries(
    0,
    (y) => 1.2 - y * 0.001,
    (p) => (1.2 - p) / 0.001,
  );
  let rsi = fakeSeries(
    1,
    (y) => 100 - (y * 100) / 150,
    (v) => ((100 - v) * 150) / 100,
  );
  const panes = [rect(0, 300), rect(300, 150), rect(450, 70)].map((r, i) => ({
    paneIndex: () => i,
    getHTMLElement: () => ({ getBoundingClientRect: () => r }) as unknown as HTMLElement,
  }));
  const chart = {
    panes: () => panes,
    priceScale: () => ({ width: () => 0 }),
    timeScale: () => ({
      width: () => 740,
      options: () => ({ barSpacing: 10 }),
      coordinateToTime: (x: number) => (T0 + Math.round(x / 10) * H) / 1000,
      timeToCoordinate: (t: number) => ((t * 1000 - T0) / H) * 10,
    }),
    applyOptions: () => undefined,
  } as unknown as IChartApi;

  const container = document.createElement('div');
  container.getBoundingClientRect = () => rect(0, 520);
  Object.assign(container, {
    setPointerCapture: () => undefined,
    releasePointerCapture: () => undefined,
  });
  document.body.appendChild(container);

  const controller = new DrawingController(
    store,
    () => 5,
    () => ({ symbol: 'EURUSD', resolution: '60' }),
  );
  controller.attach(chart, container);
  controller.bindSeries(price as unknown as ISeriesApi<SeriesType>);
  controller.bars = bars;
  controller.paneHost = {
    keyAt: (i) => (i === 1 ? 'rsi-1' : null),
    seriesFor: (uid) => (uid === 'rsi-1' ? (rsi as unknown as ISeriesApi<SeriesType>) : null),
  };
  const click = (x: number, y: number) => {
    for (const type of ['pointerdown', 'pointerup']) {
      container.dispatchEvent(
        new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }),
      );
    }
  };
  const swapRsi = () => {
    rsi = fakeSeries(
      1,
      (y) => 100 - (y * 100) / 150,
      (v) => ((100 - v) * 150) / 100,
    );
    return rsi;
  };
  const move = (x: number, y: number, modifiers: MouseEventInit = {}) =>
    container.dispatchEvent(
      new MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true, ...modifiers }),
    );
  return {
    store,
    controller,
    container,
    click,
    move,
    price,
    rsi: () => rsi,
    swapRsi,
    groups: injector.get(DrawingGroups),
  };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('drawing on the studies panes (DR-07 / DR-I10)', () => {
  it.each(['shiftKey', 'ctrlKey', 'metaKey'])(
    'does not add a different symbol during a %s click',
    (modifier) => {
      const { store, controller, container, click } = setup(true);
      controller.setTool('horizontal-line');
      click(100, 100);
      controller.setTool(null);
      const local = store.symbolDrawings()[0];
      const other = store.add(local.kind, local.points, local.style, {
        symbol: 'GBPUSD',
        resolution: '60',
      });
      store.selectedId.set(other.id);
      controller.sync([local], other.id);
      for (const type of ['pointerdown', 'pointerup'])
        container.dispatchEvent(
          new MouseEvent(type, { clientX: 100, clientY: 100, bubbles: true, [modifier]: true }),
        );
      expect([...store.selectedIds()]).toEqual([local.id]);
      expect(controller.deleteSelected()).toBe(true);
      expect(store.forSymbol('GBPUSD')).toEqual([other]);
      expect(store.symbolDrawings()).toEqual([]);
    },
  );
  it('renders a linked copy with no handles, hit target, drag or keyboard edit and restores editing on detach', () => {
    const { store, controller, container, click, move } = setup(true);
    controller.setTool('horizontal-line');
    click(100, 100);
    controller.setTool(null);
    const original = store.symbolDrawings()[0];
    const snapshot = JSON.stringify(original);
    store.selectedId.set(original.id);
    controller.sync([original], original.id, new Set([original.id]), true);
    const renderer = controller.primitive as unknown as {
      drawings: unknown[];
      selectedId: string | null;
      alsoSelected: ReadonlySet<string>;
    };
    expect(renderer.drawings[0]).toBe(original);
    expect(renderer.selectedId).toBeNull();
    expect(renderer.alsoSelected.size).toBe(0);
    expect(controller.nudgeSelected(1, 1)).toBe(false);
    expect(controller.deleteSelected()).toBe(false);
    store.copy(original.id);
    expect(controller.paste()).toBeNull();
    store.selectedId.set(null);
    container.dispatchEvent(
      new MouseEvent('pointerdown', { clientX: 100, clientY: 100, bubbles: true }),
    );
    move(150, 130);
    container.dispatchEvent(
      new MouseEvent('pointerup', { clientX: 150, clientY: 130, bubbles: true }),
    );
    expect(store.selectedId()).toBeNull();
    expect(JSON.stringify(store.symbolDrawings()[0])).toBe(snapshot);
    controller.sync([original], null);
    click(100, 100);
    expect(store.selectedId()).toBe(original.id);
  });

  it('a click on the RSI pane places the drawing there, in RSI units', () => {
    const { store, controller, click } = setup();
    controller.setTool('horizontal-line');
    // 75 px into the RSI pane (y 375 in the container) is RSI 50 — read through the price series it was 0.825.
    click(100, 375);
    const d = store.symbolDrawings()[0];
    expect(d.pane).toBe('rsi-1');
    expect(d.points[0].price).toBeCloseTo(50, 9);
    expect(d.points[0].time).toBe(T0 + 10 * H);
  });

  it('a click on the price pane places it on the price pane as before', () => {
    const { store, controller, click } = setup();
    controller.setTool('trend-line');
    click(100, 100);
    click(200, 150);
    const d = store.symbolDrawings()[0];
    expect(d.pane).toBeUndefined();
    expect(d.points.map((p) => +p.price.toFixed(6))).toEqual([1.1, 1.05]);
  });

  it('a drawing begun in a pane stays in it: the second anchor is read on that pane even off it', () => {
    const { store, controller, click } = setup();
    controller.setTool('trend-line');
    click(100, 330); // RSI 80
    click(200, 120); // over the price pane — still the RSI's scale: y −180 → RSI 220
    const d = store.symbolDrawings()[0];
    expect(d.pane).toBe('rsi-1');
    expect(d.points[0].price).toBeCloseTo(80, 9);
    expect(d.points[1].price).toBeCloseTo(220, 9);
  });

  it('places nothing on a pane drawings cannot go in, nor a price-only tool off the price pane', () => {
    const { store, controller, click } = setup();
    controller.setTool('horizontal-line');
    click(100, 480); // the script pane
    expect(store.symbolDrawings()).toHaveLength(0);
    controller.setTool('long-position');
    click(100, 375); // the RSI pane
    expect(store.symbolDrawings()).toHaveLength(0);
  });

  it('paints a pane drawing with a renderer on the study series, and follows the series when it is made again', () => {
    const { store, controller, click, price, rsi, swapRsi } = setup();
    controller.setTool('horizontal-line');
    click(100, 375);
    controller.sync(store.symbolDrawings(), null);
    expect(rsi().attached).toHaveLength(1);
    expect(price.attached).toHaveLength(1); // the price pane's own renderer
    const old = rsi();
    const fresh = swapRsi();
    controller.rebindPanes();
    expect(old.attached).toHaveLength(0);
    expect(fresh.attached).toHaveLength(1);
  });

  it('selects a pane drawing by a click on it, not by a click at the same height on the price pane', () => {
    const { store, controller, click } = setup();
    controller.setTool('horizontal-line');
    click(100, 375);
    const id = store.symbolDrawings()[0].id;
    controller.sync(store.symbolDrawings(), null);
    store.selectedId.set(null);
    click(300, 75); // the same 75 px, on the price pane
    expect(store.selectedId()).toBeNull();
    click(300, 375);
    expect(store.selectedId()).toBe(id);
  });

  it('keeps the pane through the engine (inside the options, never as a tool option)', () => {
    const row = {
      id: 1,
      clientId: 'd1',
      symbol: 'EURUSD',
      resolution: '60',
      kind: 'horizontal-line',
      pointsJson: JSON.stringify([{ time: T0, price: 50 }]),
      styleJson: JSON.stringify({ color: '#2962FF', width: 1, dash: 'solid', fill: null }),
      locked: false,
      createdAt: new Date(T0).toISOString(),
      updatedAt: new Date(T0).toISOString(),
      optionsJson: JSON.stringify({ $pane: 'rsi-1', showPrice: true }),
    } satisfies ChartDrawingDto;
    const d = fromDto(row)!;
    expect(d.pane).toBe('rsi-1');
    expect(d.options).toEqual({ showPrice: true });
    const bare = fromDto({ ...row, optionsJson: JSON.stringify({ $pane: 'rsi-1' }) })!;
    expect(bare.options).toBeUndefined();
  });

  it('places Anchored Text at its share of the pane and moves it by the pointer\u2019s share (DR-I12)', () => {
    const { store, controller, click, container } = setup();
    controller.setTool('anchored-text');
    click(200, 150);
    const d = store.symbolDrawings()[0];
    // The price pane's plot area: 740 px wide (the time scale), 300 px tall.
    expect(d.options?.['ax']).toBeCloseTo(200 / 740, 9);
    expect(d.options?.['ay']).toBeCloseTo(150 / 300, 9);
    controller.sync(store.symbolDrawings(), null);
    const at = (type: string, x: number, y: number, buttons = 0) =>
      container.dispatchEvent(
        new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons, bubbles: true }),
      );
    at('pointerdown', 204, 156, 1);
    at('pointermove', 278, 186, 1);
    at('pointerup', 278, 186);
    const moved = store.symbolDrawings()[0];
    expect(moved.options?.['ax']).toBeCloseTo(200 / 740 + 74 / 740, 9);
    expect(moved.options?.['ay']).toBeCloseTo(0.5 + 30 / 300, 9);
    // Its bar and price did not move: it is fixed to the pane, not to the chart.
    expect(moved.points).toEqual(d.points);
  });
});

describe('C13 drawing feedback and group clicks', () => {
  it('previews a magnet on the bar, honors Ctrl and clears on miss, cancellation, leave and commit', () => {
    const { controller, click, move, store, container } = setup(true);
    controller.magnetMode = 'weak';
    controller.setTool('trend-line');
    move(101, 86);
    expect(controller.lastSnap()).toMatchObject({
      feedback: { kind: 'ohlc', field: 'high', price: 1.11, time: T0 + 10 * H },
      at: { x: 100, labelOnLeft: false },
    });
    expect(controller.lastSnap()!.at.y).toBeCloseTo(90);
    move(101, 86, { ctrlKey: true });
    expect(controller.lastSnap()).toBeNull();
    move(101, 86);
    move(101, 230);
    expect(controller.lastSnap()).toBeNull();
    for (const event of ['pointerleave', 'pointercancel']) {
      move(101, 86);
      expect(controller.lastSnap()).toBeTruthy();
      container.dispatchEvent(new MouseEvent(event));
      expect(controller.lastSnap()).toBeNull();
    }
    click(101, 86);
    controller.magnetMode = 'strong';
    move(401, 240);
    expect(controller.lastSnap()).toMatchObject({
      feedback: { field: 'low' },
      at: { x: 400, labelOnLeft: true },
    });
    click(401, 240);
    expect(controller.lastSnap()).toBeNull();
    expect(store.symbolDrawings()[0].points).toEqual([
      { time: T0 + 10 * H, price: 1.11 },
      { time: T0 + 40 * H, price: 1.09 },
    ]);
  });

  it('projects Shift feedback inside a study pane without a price magnet', () => {
    const { controller, click, move } = setup(true);
    controller.magnetMode = 'strong';
    controller.setTool('trend-line');
    click(100, 400);
    move(150, 350);
    expect(controller.lastSnap()).toBeNull();
    move(150, 350, { shiftKey: true });
    expect(controller.lastSnap()).toMatchObject({
      feedback: { kind: 'angle', degrees: 45 },
      at: { x: 150 },
    });
    expect(controller.lastSnap()!.at.y).toBeCloseTo(350);
    controller.cancelPending();
    expect(controller.lastSnap()).toBeNull();
  });

  it('keeps the magnet and Shift coordinates identical with feedback off and on, including handle edits', () => {
    const draw = (enabled: boolean) => {
      const { controller, store, container, click, move } = setup(enabled);
      controller.setTool('trend-line');
      controller.magnetMode = 'strong';
      move(100, 78);
      expect(!!controller.lastSnap()).toBe(enabled);
      click(100, 78);
      move(200, 180, { shiftKey: true });
      expect(controller.lastSnap()?.feedback ?? null).toEqual(
        enabled ? { kind: 'angle', degrees: -45 } : null,
      );
      container.dispatchEvent(
        new MouseEvent('pointerdown', { clientX: 200, clientY: 180, shiftKey: true }),
      );
      container.dispatchEvent(
        new MouseEvent('pointerup', { clientX: 200, clientY: 180, shiftKey: true }),
      );
      const original = store.symbolDrawings()[0];
      controller.sync([original], original.id);
      container.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 90 }));
      move(120, 115, { buttons: 1 });
      expect(!!controller.lastSnap()).toBe(enabled);
      container.dispatchEvent(new MouseEvent('pointerup', { clientX: 120, clientY: 115 }));
      expect(controller.lastSnap()).toBeNull();
      expect(store.symbolDrawings()[0].points[0]).toEqual({ time: T0 + 12 * H, price: 1.09 });
      return [original.points, store.symbolDrawings()[0].points];
    };
    expect(draw(true)).toEqual(draw(false));
  });

  it('moves a mixed group in each pane’s units as one undo step and leaves fixed text prices alone', () => {
    const { controller, store, click, container, move, groups } = setup(true);
    for (const y of [50, 375]) {
      controller.setTool('horizontal-line');
      click(100, y);
    }
    controller.setTool('anchored-text');
    click(200, 150);
    const original = store.symbolDrawings();
    groups.group(
      'EURUSD',
      original.map((d) => d.id),
    );
    store.selectedId.set(null);
    controller.sync(original, null);
    container.dispatchEvent(new MouseEvent('pointerdown', { clientX: 300, clientY: 375 }));
    expect(store.selectedIds().size).toBe(3);
    move(320, 390, { buttons: 1 });
    container.dispatchEvent(new MouseEvent('pointerup', { clientX: 320, clientY: 390 }));
    const [line, rsi, text] = store.symbolDrawings();
    expect(line.points[0].price).toBeCloseTo(1.135, 8);
    expect(rsi.points[0].price).toBeCloseTo(40, 8);
    expect(line.points[0].time).toBe(T0 + 12 * H);
    expect(text.points).toEqual(original[2].points);
    expect(text.options?.['ax']).toBeCloseTo(220 / 740, 8);
    expect(text.options?.['ay']).toBeCloseTo(165 / 300, 8);
    store.undo();
    expect(store.symbolDrawings()).toEqual(original);
  });

  for (const enabled of [true, false]) {
    it('uses the visible group with the clicked line primary, readability ' + enabled, () => {
      const { controller, store, click, groups } = setup(enabled);
      for (const y of [50, 100, 150]) {
        controller.setTool('horizontal-line');
        click(100, y);
      }
      const [a, b, c] = store.symbolDrawings();
      groups.group('EURUSD', [a.id, b.id, c.id]);
      controller.sync([a, b, { ...c, hidden: true }], null);
      store.selectedId.set(null);
      click(300, 50);
      expect(store.selectedId()).toBe(a.id);
      expect([...store.selectedIds()]).toEqual(enabled ? [b.id, a.id] : [a.id]);
      click(300, 100);
      expect(store.selectedId()).toBe(b.id);
      expect([...store.selectedIds()]).toEqual(enabled ? [a.id, b.id] : [b.id]);
      click(300, 250);
      expect(store.selectedIds().size).toBe(0);
    });

    it(
      'prunes only after successful hydration, retaining local edits and other symbols, readability ' +
        enabled,
      () => {
        const list = new Subject<{ status: boolean; data: ChartDrawingDto[] }>();
        const { store, controller, click, groups } = setup(enabled, list);
        controller.setTool('horizontal-line');
        click(100, 50);
        const id = store.symbolDrawings()[0].id;
        groups.group('EURUSD', [id, 'gone']);
        groups.group('GBPUSD', ['a', 'b']);
        list.next({ status: false, data: [] });
        expect(groups.forSymbol('EURUSD')[0].ids).toEqual([id, 'gone']);
        list.next({ status: true, data: [] });
        expect(groups.forSymbol('EURUSD')[0].ids).toEqual(enabled ? [id] : [id, 'gone']);
        expect(groups.forSymbol('GBPUSD')[0].ids).toEqual(['a', 'b']);
      },
    );
  }
});
