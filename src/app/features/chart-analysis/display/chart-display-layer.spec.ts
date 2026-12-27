import { afterEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { ExportReview } from '../chart/export/export-review';
import { exportFills } from '../chart/export/export-data';
import { LIVE_CUT } from '../replay/cut/information-cut';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import { RecordingContext } from '@shared/pine-chart/testing/recording-context';
import { OverlayRenderer, type PriceOverlay } from '../overlays/overlay-renderer';
import { ChartDisplayLayer, type ChartDisplayData } from './chart-display-layer';
import { chartRecords } from './inspector/chart-records';
import type { TesterSource } from './inspector/tester-records';
import { DENSE_EXTERNAL, DENSE_NOW, DENSE_PAPER } from '../overlays/__fixtures__/eurusd-h1-dense';
import { externalLines } from '../overlays/trade-layer';
import type { Bar } from '../datafeed/candle-feed.service';

const entry = DENSE_PAPER[0].entryPrice;
const pane = { width: 840, height: 440 };
const account: PriceOverlay = {
  overlayId: 'position:7:entry',
  timeMs: DENSE_NOW - 10000,
  source: 'account',
  price: entry,
  kind: 'entry',
  color: 'blue',
  label: 'ACCT',
};
const external = externalLines(
  [
    {
      accountId: 71,
      position: DENSE_EXTERNAL.positions[0],
      asOfMs: DENSE_NOW - 5000,
      stale: false,
    },
  ],
  'EURUSD',
  () => true,
)[0];
const units = { precision: 5, distanceUnit: 0.0001, distanceLabel: 'pips', quantityDecimals: 2 };
const data: ChartDisplayData = {
  context: 'EURUSD',
  unavailable: new Set(),
  strategiesReadable: true,
  units,
  preferences: {},
  fit: 'candles',
  records: chartRecords({
    symbol: 'EURUSD',
    paper: DENSE_PAPER.slice(0, 14),
    closed: [],
    timeline: null,
    replay: null,
    units,
    inScope: () => true,
    currencyOf: () => null,
  }),
};

function setup(
  lines: PriceOverlay[] = [],
  drawing?: { armed(): boolean; pointer(ev: PointerEvent): void },
) {
  const element = document.createElement('div'),
    container = document.createElement('div');
  container.tabIndex = 0;
  element.append(container);
  document.body.append(element);
  const ctx = new RecordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx.asCtx());
  const chart = {
    priceScale: () => ({ width: () => 34 }),
    timeScale: () => ({
      getVisibleLogicalRange: () => view.range,
      options: () => ({ barSpacing: 10 }),
      logicalToCoordinate: () => 270,
    }),
    paneSize: () => size,
  } as unknown as IChartApi;
  const price = {
    priceToCoordinate: (p: number) => 180 - (p - entry) * 10000,
    coordinateToPrice: (y: number) => (180 - y) / 10000 + entry,
  } as unknown as ISeriesApi<SeriesType>;
  const overlay = new OverlayRenderer(
    () => price,
    () => 5,
  );
  const fitOrders = vi.fn();
  const obstacles = vi.fn(() => []);
  const start = Date.parse(DENSE_PAPER[0].entryAt);
  const size = { ...pane };
  const view = { cut: start + 3600000, zone: 'UTC', range: { from: 0, to: 1 } };
  const layer = new ChartDisplayLayer({
    element,
    container,
    drawing,
    chart: () => chart,
    price: () => price,
    overlay,
    fitOrders,
    obstacles,
    bars: () => [
      { time: start, open: entry, high: entry + 0.001, low: entry - 0.001, close: entry } as Bar,
    ],
    cut: () => view.cut,
    zone: () => view.zone,
    side: () => 'right',
    palette: () => ({ surface: 'white', ink: 'black', selection: 'blue' }),
  });
  const target = {
    useMediaCoordinateSpace: (fn: (v: unknown) => void) =>
      fn({ context: ctx.asCtx(), mediaSize: size }),
  } as CanvasRenderingTarget2D;
  const draw = () => {
    for (const primitive of [overlay, layer.edges, layer.marks])
      primitive.paneViews()[0].renderer().draw(target);
  };
  layer.update(data, lines, 1);
  overlay.setOverlays(lines);
  draw();
  const pointer = (type: string, x: number, y: number) => {
    const event = new MouseEvent(type, {
      clientX: x + 34,
      clientY: y,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, 'pointerId', { value: 2 });
    return container.dispatchEvent(event);
  };
  const touch = (type: string, x: number, y: number, id = 17, primary = true) =>
    container.dispatchEvent(
      new PointerEvent(type, {
        pointerType: 'touch',
        pointerId: id,
        isPrimary: primary,
        clientX: x + 34,
        clientY: y,
        button: 0,
        buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
        bubbles: true,
        cancelable: true,
      }),
    );
  const key = (code: string, shiftKey = false) =>
    container.dispatchEvent(
      new KeyboardEvent('keydown', {
        code,
        key: code,
        shiftKey,
        bubbles: true,
        cancelable: true,
        altKey: code.startsWith('Bracket'),
      }),
    );
  return { layer, key, pointer, touch, ctx, fitOrders, container, obstacles, draw, view, size };
}
function pinnedTester() {
  const fixture = setup();
  const { layer, view } = fixture;
  const tester = {
    key: 'mine:9',
    symbol: 'EURUSD',
    strategyId: 1208,
    strategy: {
      metrics: { currency: 'USD' },
      report: {
        trades: [
          {
            number: 7,
            direction: 'long',
            entryTime: view.cut - 3000 + 123,
            entryPrice: 1.123456,
            exitTime: view.cut - 1000 + 456,
            exitPrice: 1.124567,
            qty: 500,
            profit: 73,
            isOpen: false,
          },
        ],
      },
    },
  } as unknown as TesterSource;
  const id = 'tester:mine:9:7';
  const input = { ...data, tester };
  layer.update(input, [], 1);
  layer.inspectTester(tester.key, [7], view.cut - 3000);
  expect(layer.inspection()?.page.rows[0].tester).toEqual({ scriptKey: tester.key, tradeIndex: 7 });
  return { ...fixture, id, tester, input };
}

function clusterCentre(ctx: RecordingContext) {
  const glyph = ctx.ops.find((op) => op.op === 'fillText' && op.text === '14▲');
  if (glyph?.op !== 'fillText') throw new Error('Missing 14-entry cluster');
  return glyph;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('readable price pane', () => {
  function paperReview() {
    const { layer, draw } = setup();
    const display = signal(data);
    const context = {
      symbol: 'EURUSD',
      interval: '1h',
      zone: 'UTC',
      style: 'Candles',
      source: 'MT5',
      cut: LIVE_CUT,
    };
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const review = new ExportReview(
      () => {
        const next = display();
        const painted = layer.exportRecords(next);
        const access = {
          display: next,
          accounts: [],
          tradesVisible: true,
          paper: true,
          closed: false,
        };
        return {
          key: next.context,
          host: layer,
          context,
          runs: [],
          paintPending: painted === null,
          fills: exportFills(context, access, painted ?? []),
        };
      },
      () => ({
        bars: [{ time: DENSE_NOW, open: 1, low: 1, high: 1, close: 1, volume: 1, values: [] }],
        columns: [],
      }),
      { success: vi.fn(), error: vi.fn() },
    );
    expect(review.start('csv').ok).toBe(true);
    expect(review.preview()!.fills).toBe(14);
    review.change(review.preview()!, 'fills');
    const shown = review.preview()!;
    const poll = (result: 'same' | 'changed' | 'empty') => {
      const paper = result === 'empty' ? [] : DENSE_PAPER.slice(0, 14).map((t) => ({ ...t }));
      if (result === 'changed') paper[0].entryPrice += 0.00001;
      const records = chartRecords({
        symbol: 'EURUSD',
        paper,
        closed: [],
        timeline: null,
        replay: null,
        units,
        inScope: () => true,
        currencyOf: () => null,
      });
      const next = { ...data, records };
      display.set(next);
      return () => layer.update(next, [], 1);
    };
    return { review, shown, draw, poll, click };
  }

  it('keeps a reviewed CSV across an identical paper poll and waits for the real marks paint before download', async () => {
    const { review, shown, draw, poll, click } = paperReview();
    const update = poll('same');
    expect(review.preview()).toBe(shown);
    update();
    expect(review.preview()).toBe(shown);
    await review.confirm(shown);
    expect(click).not.toHaveBeenCalled();
    expect(review.preview()).toBe(shown);
    draw();
    expect(review.preview()).toBe(shown);
    expect(review.preview()!.options.fills).toBe(true);
    await review.confirm(shown);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it.each(['changed', 'empty'] as const)(
    'retires %s paper fills on repaint without another input notification',
    async (result) => {
      const { review, shown, draw, poll, click } = paperReview();
      poll(result)();
      expect(review.preview()).toBe(shown);
      draw();
      expect(review.preview()).toBeNull();
      poll('same')();
      draw();
      expect(review.preview()).toBeNull();
      await review.confirm(shown);
      expect(click).not.toHaveBeenCalled();
    },
  );

  it('exports only the painted cluster and retires it before a new filter, cut or scope paints', () => {
    const { layer, view, draw } = setup();
    const shown = () => layer.paintedRecords(data);
    expect(shown().map((r) => r.mark.recordId)).toEqual(DENSE_PAPER.slice(0, 14).map((t) => t.id));
    expect(shown().every((r) => r.mark.kind === 'entry')).toBe(true);
    expect(layer.paintedRecords({ ...data, context: 'other' })).toEqual([]);
    const filtered = { ...data, preferences: { strategyFilter: { ids: [999999] } } };
    layer.update(filtered, [], 1);
    expect(shown()).toEqual([]);
    expect(layer.paintedRecords(filtered)).toEqual([]);
    draw();
    expect(layer.paintedRecords(filtered)).toEqual([]);
    layer.update(data, [], 1);
    expect(shown()).toEqual([]);
    draw();
    expect(shown()).toHaveLength(14);
    view.cut -= 3600000;
    expect(shown()).toEqual([]);
    layer.update(data, [], 1);
    draw();
    expect(shown()).toEqual([]);
    layer.destroy();
  });

  it('shares a single obstacle pass and steps to the exact 14-member cluster before the replay cut', () => {
    const { layer, key, obstacles, container } = setup();
    expect(obstacles).toHaveBeenCalledTimes(1);
    expect(key('BracketRight')).toBe(false);
    expect(layer.inspection()?.page.rows.map((r) => r.recordId)).toEqual(
      DENSE_PAPER.slice(0, 14).map((t) => String(t.id)),
    );
    expect(layer.inspection()?.pinned).toBe(false);
    key('Enter');
    expect(layer.inspection()?.pinned).toBe(true);
    layer.focus('paper:paper:7001:entry');
    expect(layer.inspection()?.page.total).toBe(1);
    key('Escape');
    expect(layer.inspection()).toBeNull();
    expect(document.activeElement).toBe(container);
    layer.destroy();
  });

  it('pins the previewed cluster with Enter after a resize leaves no room for its own mark', () => {
    const { layer, key, draw, ctx, size, view } = setup();
    key('BracketRight');
    const ids = layer.inspection()?.ids;
    expect(ids).toHaveLength(14);
    // The preview claims its space before the history marks, its own one included.
    size.height = 60;
    view.range = { from: 0, to: 2 };
    ctx.ops.length = 0;
    draw();
    expect(ctx.ops.some((op) => op.op === 'fillText' && op.text === '14▲')).toBe(false);
    expect(layer.inspection()?.pinned).toBe(false);
    key('Enter');
    expect(layer.inspection()?.pinned).toBe(true);
    expect(layer.inspection()?.ids).toEqual(ids);
    layer.destroy();
  });

  it('lets Shift+Enter reach the page for exactly the announced fill, never a stale or pinned preview', () => {
    const { layer, key } = setup();
    expect(layer.focusedTrade()).toBeUndefined();
    key('BracketRight');
    expect(layer.announcement()).toContain('#7001');
    expect(key('Enter', true)).toBe(true);
    expect(layer.focusedTrade()).toBe(data.records.get('paper:paper:7001:entry'));
    expect(layer.focusedTrade()?.mark.id).toBe('paper:paper:7001:entry');
    expect(layer.inspection()?.pinned).toBe(false);
    key('Enter');
    expect(layer.focusedTrade()).toBeUndefined();
    key('Escape');
    expect(layer.focusedTrade()).toBeUndefined();
    layer.destroy();
  });

  it('refreshes a pinned cluster and its announcement from corrected fills without moving focus', () => {
    const { layer, key, view } = setup();
    key('BracketRight');
    key('Enter');
    const id = 'paper:paper:7001:entry';
    const original = data.records.get(id)!;
    const records = new Map(data.records);
    const corrected = {
      ...original,
      mark: { ...original.mark, quantity: 0.73, price: 1.123456, strategyName: 'Corrected' },
      entry: { timeMs: original.mark.timeMs + 1, price: 1.123456 },
    };
    records.set(id, corrected);
    const control = document.createElement('button');
    document.body.append(control);
    control.focus();
    const next = { ...data, records };
    layer.update(next, [], 1);
    const row = layer.inspection()?.page.rows[0];
    expect(row?.summary).toContain('0.73');
    expect(row?.fields).toContainEqual({
      name: 'Strategy',
      value: expect.stringContaining('Corrected'),
    });
    expect(row?.fields).toContainEqual({
      name: 'Entry',
      value: expect.stringContaining('1.12346'),
    });
    expect(layer.announcement()).toContain(row!.summary);
    view.zone = 'Europe/Paris';
    layer.update(next, [], 1);
    expect(layer.inspection()?.page.rows[0].fields).toContainEqual({
      name: 'Entry',
      value: expect.stringContaining('Europe/Paris'),
    });
    layer.update({ ...next, units: { ...units, precision: 6 } }, [], 1);
    expect(layer.inspection()?.page.rows[0].fields).toContainEqual({
      name: 'Entry',
      value: expect.stringMatching(/1\.123456 .*Europe\/Paris/),
    });
    expect(layer.inspection()?.pinned).toBe(true);
    expect(layer.inspection()?.page.total).toBe(14);
    expect(document.activeElement).toBe(control);
    expect(layer.record(id)).toBe(corrected);
    expect(corrected.entry).toEqual({ timeMs: original.mark.timeMs + 1, price: 1.123456 });
    layer.destroy();
  });

  it('clears the whole pin and live region when a cluster member vanishes or reaches the cut', () => {
    const { layer, key, draw, view } = setup();
    key('BracketRight');
    key('Enter');
    const records = new Map(data.records);
    records.delete('paper:paper:7001:entry');
    layer.update({ ...data, records }, [], 1);
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    draw();
    key('BracketRight');
    key('Enter');
    expect(layer.inspection()?.page.total).toBe(13);
    view.cut = records.get('paper:paper:7014:entry')!.mark.timeMs;
    layer.update({ ...data, records }, [], 1);
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    layer.destroy();
  });

  it('requires a fresh keyboard choice when the previous cluster is hidden during repaint', () => {
    const { layer, key, draw } = setup();
    key('BracketRight');
    expect(layer.focusedTrade()?.mark.recordId).toBe(7001);
    layer.update({ ...data, preferences: { density: { paper: 'off' } } }, [], 1);
    key('Enter');
    draw();
    key('Enter', true);
    expect(layer.focusedTrade()).toBeUndefined();
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    layer.update(data, [], 1);
    draw();
    key('Enter');
    expect(layer.inspection()).toBeNull();
    key('BracketRight');
    expect(layer.focusedTrade()?.mark.recordId).toBe(7001);
    layer.destroy();
  });

  it('does not start a delayed hover on pixels waiting for a new history paint', () => {
    vi.useFakeTimers();
    const { layer, pointer, draw, ctx } = setup();
    const { x, y } = clusterCentre(ctx);
    pointer('pointermove', x, y);
    vi.advanceTimersByTime(149);
    layer.update({ ...data, records: new Map(data.records) }, [], 1);
    pointer('pointermove', x, y);
    draw();
    vi.advanceTimersByTime(150);
    expect(layer.inspection()).toBeNull();
    pointer('pointermove', x, y);
    vi.advanceTimersByTime(150);
    expect(layer.inspection()?.page.total).toBe(14);
    layer.destroy();
  });

  it.each(['before', 'during'])(
    'consumes a cluster touch begun %s refresh without opening reused IDs',
    (when) => {
      const { layer, touch, pointer, container, draw, ctx } = setup();
      const { x, y } = clusterCentre(ctx);
      const edit = vi.fn();
      for (const event of ['pointerdown', 'pointerup', 'click'])
        container.addEventListener(event, edit, true);
      if (when === 'before') touch('pointerdown', x, y);
      layer.update({ ...data, records: new Map(data.records) }, [], 1);
      if (when === 'during') touch('pointerdown', x, y);
      draw();
      touch('pointerup', x, y);
      pointer('click', x, y);
      expect(edit).not.toHaveBeenCalled();
      expect(layer.inspection()).toBeNull();
      touch('pointerdown', x, y);
      touch('pointerup', x, y);
      expect(layer.inspection()?.pinned).toBe(true);
      layer.destroy();
    },
  );

  it('keeps capture through a permission loss and ignores withdrawn pixels until repaint', () => {
    vi.useFakeTimers();
    const { layer, draw, key, pointer, touch, ctx, container } = setup();
    const { x, y } = clusterCentre(ctx);
    const edit = vi.fn();
    for (const event of ['pointerdown', 'pointerup', 'click'])
      container.addEventListener(event, edit, true);
    key('BracketRight');
    touch('pointerdown', x, y);
    layer.update({ ...data, strategiesReadable: false, records: new Map() }, [], 1);
    expect(layer.announcement()).toBe('');
    expect(layer.focusedTrade()).toBeUndefined();
    touch('pointerup', x, y);
    pointer('click', x, y);
    expect(edit).not.toHaveBeenCalled();
    // Another scope change before paint must not discard the read-only region.
    layer.update({ ...data, context: 'other account', records: new Map() }, [], 1);
    touch('pointerdown', x, y);
    touch('pointerup', x, y);
    pointer('pointermove', x, y);
    key('Enter');
    draw();
    vi.advanceTimersByTime(150);
    expect(edit).not.toHaveBeenCalled();
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    touch('pointerdown', x, y);
    touch('pointerup', x, y);
    expect(edit).toHaveBeenCalledTimes(2);
    layer.destroy();
  });

  it('protects the old external grab band and fit chip while switching to replay', () => {
    const target = { ...account, overlayId: 'tp', price: entry + 0.4 };
    const { layer, touch, draw, container, fitOrders } = setup([
      { ...external, price: entry },
      target,
    ]);
    const edit = vi.fn();
    container.addEventListener('pointerdown', edit, true);
    layer.update({ ...data, context: 'replay', records: new Map() }, [], 1);
    for (const [x, y] of [
      [75, 175],
      [75, 185],
      [820, 9],
    ]) {
      touch('pointerdown', x, y);
      touch('pointerup', x, y);
    }
    expect(edit).not.toHaveBeenCalled();
    expect(fitOrders).not.toHaveBeenCalled();
    expect(layer.inspection()).toBeNull();
    touch('pointerdown', 75, 186);
    touch('pointerup', 75, 186);
    expect(edit).toHaveBeenCalledOnce();
    draw();
    layer.destroy();
  });

  it.each([{ key: 'other script' }, { symbol: 'GBPUSD' }, { strategyId: 1209 }])(
    'drops a Tester pin on source change %j even when the report and trade numbers match',
    (change) => {
      const { layer, id, tester } = pinnedTester();
      layer.update({ ...data, tester: { ...tester, ...change } }, [], 1);
      expect(layer.inspection()).toBeNull();
      expect(layer.announcement()).toBe('');
      expect(layer.record(id)).toBeUndefined();
      layer.destroy();
    },
  );

  it('rejects a queued Pine hit when the host has received a replacement before the display effect', () => {
    const { layer, tester } = pinnedTester();
    layer.close();
    const next = { ...data, tester: { ...tester, strategy: { ...tester.strategy } } };
    layer.inspectTester(tester.key, [7], undefined, next);
    expect(layer.inspection()).toBeNull();
    layer.update(next, [], 1);
    layer.inspectTester(tester.key, [7], undefined, next);
    expect(layer.inspection()?.page.rows[0].tester?.tradeIndex).toBe(7);
    layer.destroy();
  });

  it('withdraws a Tester pin on a corrected report row even within one run', () => {
    const { layer, id, tester } = pinnedTester();
    layer.update({ ...data, tester: { ...tester } }, [], 1);
    expect(layer.record(id)?.pnl).toBe(73);
    tester.strategy.report.trades[0].profit = 42;
    layer.update({ ...data, tester }, [], 1);
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    layer.inspectTester(tester.key, [7], undefined);
    expect(layer.record(id)?.pnl).toBe(42);
    layer.update({ ...data, tester: { ...tester, strategy: { ...tester.strategy } } }, [], 1);
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    layer.destroy();
  });

  it('withdraws Tester detail at the exclusive exit boundary even on an entry hit', () => {
    const { layer, id, tester, view } = pinnedTester();
    const trade = tester.strategy.report.trades[0];
    expect(layer.record(id)?.mark.kind).toBe('entry');
    view.cut = trade.exitTime!;
    layer.update({ ...data, tester }, [], 1);
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    layer.inspectTester(tester.key, [7], trade.entryTime!);
    expect(layer.record(id)).toBeUndefined();
    layer.destroy();
  });

  it('reformats a surviving Tester pin without changing Pine and clears it on permission loss', () => {
    const { layer, id, tester, view } = pinnedTester();
    const before = JSON.stringify(tester);
    view.zone = 'Asia/Tokyo';
    layer.update({ ...data, tester, units: { ...units, precision: 6 } }, [], 1);
    expect(layer.inspection()?.page.rows[0].fields).toContainEqual({
      name: 'Entry',
      value: expect.stringMatching(/1\.123456 .*\.123 UTC .*Asia\/Tokyo/),
    });
    expect(JSON.stringify(tester)).toBe(before);
    layer.update({ ...data, tester, strategiesReadable: false }, [], 1);
    expect(layer.record(id)).toBeUndefined();
    expect(layer.announcement()).toBe('');
    layer.destroy();
  });

  it('limits row actions to the current pin and keeps explicit Focus restoration separate', () => {
    const { layer, key } = setup();
    const first = 'paper:paper:7001:entry',
      second = 'paper:paper:7002:entry';
    key('BracketRight');
    key('Enter');
    layer.focus(first);
    expect(layer.record(first)).toBe(data.records.get(first));
    expect(layer.record(second)).toBeUndefined();
    layer.focus(second);
    expect(layer.inspection()?.focus).toBe(first);
    layer.update({ ...data, context: 'new owner' }, [], 1);
    layer.focus(first);
    expect(layer.inspection()).toBeNull();
    expect(layer.record(first)).toBeUndefined();
    layer.restore(first);
    expect(layer.inspection()?.focus).toBe(first);
    layer.destroy();
  });

  it('rejects detail actions as soon as the cut moves, before the next display update', () => {
    const { layer, id, tester, view, input } = pinnedTester();
    const page = layer.inspection()!.page;
    expect(layer.currentPage(page, input)).toBe(true);
    view.cut = tester.strategy.report.trades[0].exitTime!;
    expect(layer.record(id)).toBeUndefined();
    expect(layer.currentPage(page, input)).toBe(false);
    layer.destroy();
  });

  it('rejects the old page between a same-ID correction and the next DOM paint', () => {
    const { layer, key } = setup();
    key('BracketRight');
    key('Enter');
    const old = layer.inspection()!.page;
    const next = { ...data, records: new Map(data.records) };
    expect(layer.currentPage(old, data)).toBe(true);
    expect(layer.currentPage(old, next)).toBe(false);
    layer.update(next, [], 1);
    expect(layer.currentPage(old, next)).toBe(false);
    expect(layer.currentPage(layer.inspection()!.page, next)).toBe(true);
    layer.destroy();
  });

  it('keeps drawing previews over exposure and account lines out of both the inspector and editable listeners', () => {
    vi.useFakeTimers();
    let armed = true;
    const placed = vi.fn();
    const { layer, container, pointer } = setup([account, { ...external, price: entry }], {
      armed: () => armed,
      pointer: (ev) => placed(ev.type),
    });
    const editable = vi.fn();
    for (const event of ['pointerdown', 'pointerup', 'click'])
      container.addEventListener(event, editable, true);
    pointer('pointermove', 75, 180);
    vi.advanceTimersByTime(200);
    expect(layer.inspection()).toBeNull();
    pointer('pointerdown', 75, 180);
    pointer('pointermove', 76, 181);
    armed = false;
    pointer('pointerup', 76, 181);
    pointer('click', 76, 181);
    expect(placed.mock.calls.flat()).toEqual(['pointerdown', 'pointermove', 'pointerup']);
    expect(layer.inspection()).toBeNull();
    expect(editable).not.toHaveBeenCalled();
    pointer('pointerdown', 75, 180);
    pointer('pointerup', 75, 180);
    expect(layer.inspection()?.page.rows[0].recordId).toBe('9002');
    expect(editable).not.toHaveBeenCalled();
    layer.destroy();
  });

  it('preempts an editable capture listener for an external drag, click and double click, only until detach', () => {
    const { layer, container, pointer } = setup([account, { ...external, price: entry }]);
    const order = vi.fn();
    for (const event of ['pointerdown', 'pointerup', 'dblclick'])
      container.addEventListener(event, order, true);
    pointer('pointerdown', 70, 185);
    pointer('pointermove', 72, 300);
    pointer('pointerup', 72, 300);
    expect(layer.inspection()).toBeNull();
    pointer('pointerdown', 75, 180);
    pointer('pointerup', 75, 180);
    pointer('dblclick', 75, 180);
    expect(order).not.toHaveBeenCalled();
    expect(layer.inspection()?.page.rows[0].recordId).toBe('9002');
    layer.destroy();
    pointer('pointerdown', 75, 180);
    expect(order).toHaveBeenCalledOnce();
  });

  it('never pins a mouse drag that returns to the external line, then opens on a plain click', () => {
    const { layer, pointer } = setup([{ ...external, price: entry }]);
    pointer('pointerdown', 75, 180);
    pointer('pointermove', 72, 300);
    pointer('pointermove', 75, 180);
    pointer('pointerup', 75, 180);
    pointer('click', 75, 180);
    expect(layer.inspection()).toBeNull();
    pointer('pointerdown', 75, 180);
    pointer('pointerup', 75, 180);
    expect(layer.inspection()?.page.rows[0].recordId).toBe('9002');
    layer.destroy();
  });

  it('never pins a touch drag that returns to the external line, but still inspects a hold', () => {
    vi.useFakeTimers();
    const { layer, touch, pointer, container } = setup([{ ...external, price: entry }]);
    const editable = vi.fn();
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'click', 'contextmenu'])
      container.addEventListener(type, editable, true);
    touch('pointerdown', 90, 180);
    touch('pointermove', 96, 180);
    touch('pointermove', 90, 180);
    touch('pointerup', 90, 180);
    pointer('click', 90, 180);
    expect(layer.inspection()).toBeNull();
    touch('pointerdown', 90, 180);
    vi.advanceTimersByTime(800);
    pointer('contextmenu', 90, 180);
    touch('pointermove', 93, 184);
    touch('pointerup', 93, 184);
    expect(layer.inspection()?.pinned).toBe(true);
    expect(layer.inspection()?.page.rows[0].recordId).toBe('9002');
    expect(editable).not.toHaveBeenCalled();
    layer.destroy();
  });

  it('does not fit orders on a cancelled or returning edge drag, then accepts one tap', () => {
    const { layer, touch, fitOrders } = setup([
      { ...account, overlayId: 'tp', kind: 'target', price: entry + 0.4 },
    ]);
    touch('pointerdown', 820, 9);
    touch('pointercancel', 820, 9);
    touch('pointerdown', 820, 9);
    touch('pointermove', 821, 50);
    touch('pointerup', 820, 9);
    expect(fitOrders).not.toHaveBeenCalled();
    touch('pointerdown', 820, 9);
    touch('pointerup', 820, 9);
    expect(fitOrders).toHaveBeenCalledOnce();
    layer.destroy();
  });

  it.each(['first', 'second', 'cancel'])(
    'owns the whole two-finger gesture on a read-only line when %s lifts first',
    (end) => {
      const { layer, touch, pointer, container } = setup([account, { ...external, price: entry }]);
      const reachedChart = vi.fn((event: Event) => event.type);
      for (const type of [
        'pointerdown',
        'pointermove',
        'pointerup',
        'pointercancel',
        'click',
        'contextmenu',
        'touchstart',
        'touchmove',
        'touchend',
        'touchcancel',
      ])
        container.addEventListener(type, reachedChart, true);
      const native = (name: string) =>
        container.dispatchEvent(new Event(name, { bubbles: true, cancelable: true }));
      touch('pointerdown', 90, 180);
      native('touchstart');
      touch('pointerdown', 90, 260, 18, false);
      native('touchstart');
      touch('pointermove', 90, 270, 18, false);
      native('touchmove');
      const liftPrimary = () => {
        touch('pointerup', 90, 180);
        native('touchend');
      };
      if (end === 'first') liftPrimary();
      touch(end === 'cancel' ? 'pointercancel' : 'pointerup', 90, 270, 18, false);
      native(end === 'cancel' ? 'touchcancel' : 'touchend');
      if (end !== 'first') liftPrimary();
      pointer('click', 90, 260);
      pointer('contextmenu', 90, 260);
      expect(reachedChart.mock.results.map((r) => r.value)).toEqual([]);
      expect(layer.inspection()).toBeNull();
      touch('pointerdown', 90, 180, 19);
      touch('pointerup', 90, 180, 19);
      expect(layer.inspection()?.page.rows[0].recordId).toBe('9002');
      layer.destroy();
    },
  );

  it('keeps a surface pinch native when the second finger lands on an edge or a line', () => {
    const { layer, touch, fitOrders, container } = setup([
      { ...external, price: entry },
      { ...account, overlayId: 'tp', kind: 'target', price: entry + 0.4 },
    ]);
    const editable = vi.fn((e: PointerEvent) => e.pointerId);
    const native = vi.fn((e: Event) => e.type);
    for (const type of ['pointerdown', 'pointermove', 'pointerup'] as const)
      container.addEventListener(type, editable, true);
    for (const type of ['touchstart', 'touchmove', 'touchend'])
      container.addEventListener(type, native, true);
    for (const [x, y] of [
      [820, 9],
      [70, 180],
      [70, 210],
    ]) {
      const stream = (type: string) =>
        container.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
      touch('pointerdown', 90, 80);
      stream('touchstart');
      touch('pointerdown', x, y, 23, false);
      stream('touchstart');
      touch('pointermove', x + 1, y, 23, false);
      stream('touchmove');
      touch('pointerup', x, y, 23, false);
      stream('touchend');
      touch('pointerup', 90, 80);
      stream('touchend');
      expect(editable.mock.results.map((r) => r.value)).toEqual([17, 17]);
      expect(native.mock.results.map((r) => r.value)).toEqual([
        'touchstart',
        'touchstart',
        'touchmove',
        'touchend',
        'touchend',
      ]);
      expect(fitOrders).not.toHaveBeenCalled();
      expect(layer.inspection()).toBeNull();
      native.mockClear();
      editable.mockClear();
    }
    layer.destroy();
    touch('pointerdown', 80, 180, 24, false);
    expect(editable).toHaveBeenCalledOnce();
  });

  it('never swaps a held mark for the second finger or forwards a second drawing point', () => {
    let armed = false;
    const draw = vi.fn((ev: PointerEvent) => ev.pointerId);
    const { layer, touch, fitOrders } = setup(
      [
        { ...external, price: entry },
        { ...account, overlayId: 'tp', kind: 'target', price: entry + 0.4 },
      ],
      { armed: () => armed, pointer: draw },
    );
    for (const drawing of [false, true]) {
      armed = drawing;
      touch('pointerdown', 90, 180);
      touch('pointerdown', 820, 9, 18, false);
      touch('pointerup', 820, 9, 18, false);
      touch('pointerup', 90, 180);
    }
    expect(fitOrders).not.toHaveBeenCalled();
    expect(layer.inspection()).toBeNull();
    expect(draw.mock.results.map((r) => r.value)).toEqual([17, 17]);
    layer.destroy();
  });

  it('resolves a held external tag against the newest account snapshot even before repaint', () => {
    const original = { ...external, price: entry };
    const { layer, touch } = setup([original]);
    touch('pointerdown', 90, 180);
    const observation = original.external!;
    const updated = {
      ...observation,
      position: { ...observation.position, volume: 0.07 },
      stale: true,
    };
    layer.update(data, [{ ...original, external: updated }], 1);
    touch('pointerup', 90, 180);
    const row = layer.inspection()?.page.rows[0];
    expect(row?.recordId).toBe('9002');
    expect(row?.summary).toContain('0.07 lots');
    expect(row?.fields.find((f) => f.name === 'Snapshot')?.value).toContain('stale');
    expect(layer.announcement()).toContain('0.07 lots');
    expect(observation.position.volume).toBe(0.15);
    layer.destroy();
  });

  it('refreshes a pinned line without taking focus and clears its announcement when removed', () => {
    const { layer, touch, container } = setup([account]);
    touch('pointerdown', 820, 180);
    touch('pointerup', 820, 180);
    expect(layer.inspection()?.pinned).toBe(true);
    const control = document.body.appendChild(document.createElement('button'));
    control.focus();
    const changed = { ...account, price: 1.125, label: 'ACCT 0.1 lots', pnl: '+3.00' };
    layer.update(data, [changed], 1);
    const row = layer.inspection()?.page.rows[0];
    expect(row?.fields).toEqual([
      { name: 'Price', value: '1.125' },
      { name: 'P&L', value: '+3.00' },
    ]);
    expect(layer.announcement()).toContain('0.1 lots');
    expect(layer.inspection()?.pinned).toBe(true);
    layer.update(data, [], 1);
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    expect(document.activeElement).toBe(control);
    expect(container.contains(control)).toBe(false);
    layer.destroy();
  });

  it('keeps a removed exposure inert through release, stale paint and a later return', () => {
    const line = { ...external, price: entry };
    const { layer, touch, container, pointer } = setup([line]);
    const editable = vi.fn();
    for (const type of ['pointerdown', 'pointerup', 'click'])
      container.addEventListener(type, editable, true);
    touch('pointerdown', 90, 180);
    layer.update(data, [], 1);
    layer.update(data, [line], 1);
    touch('pointerup', 90, 180);
    expect(layer.inspection()).toBeNull();
    layer.update(data, [], 1);
    touch('pointerdown', 90, 180);
    touch('pointerup', 90, 180);
    pointer('click', 90, 180);
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    expect(editable).not.toHaveBeenCalled();
    layer.destroy();
  });

  it('drops a keyboard exposure preview and its announcement when its source goes away', () => {
    const { layer, key } = setup([account]);
    key('BracketLeft');
    expect(layer.inspection()?.page.rows[0].badge).toBe('Account');
    expect(layer.announcement()).toContain('ACCT');
    layer.update(data, [account], 0);
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    key('Enter');
    expect(layer.inspection()).toBeNull();
    layer.destroy();
  });

  it('refuses a repriced or removed fit chip during keyboard preview and touch', () => {
    const target: PriceOverlay = {
      ...account,
      overlayId: 'tp',
      kind: 'target',
      price: entry + 0.4,
    };
    const { layer, key, touch, fitOrders } = setup([target]);
    key('BracketLeft');
    expect(layer.announcement()).toContain('ACCT TP');
    expect(key('Escape')).toBe(false);
    expect(layer.announcement()).toBe('');
    key('BracketLeft');
    expect(layer.announcement()).toContain('ACCT TP');
    layer.update(data, [{ ...target, price: entry }], 1);
    expect(layer.announcement()).toBe('');
    key('Enter');
    touch('pointerdown', 820, 9);
    touch('pointerup', 820, 9);
    expect(fitOrders).not.toHaveBeenCalled();
    layer.update(data, [target], 1);
    touch('pointerdown', 820, 9);
    layer.update(data, [], 1);
    layer.update(data, [target], 1);
    touch('pointerup', 820, 9);
    expect(fitOrders).not.toHaveBeenCalled();
    layer.destroy();
  });

  it('delays hover, drops a departed context and keeps the temporary orders fit out of preferences', () => {
    vi.useFakeTimers();
    const { layer, pointer, key, fitOrders } = setup([
      account,
      { ...account, overlayId: 'tp', kind: 'target', price: entry + 0.4 },
    ]);
    pointer('pointermove', 820, 180);
    vi.advanceTimersByTime(149);
    expect(layer.inspection()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(layer.inspection()?.pinned).toBe(false);
    pointer('pointermove', 40, 35);
    key('BracketLeft');
    expect(layer.inspection()?.page.rows[0].badge).toBe('Account');
    key('BracketLeft');
    expect(layer.announcement()).toContain('ACCT TP');
    expect(key('Enter', true)).toBe(false);
    expect(fitOrders).not.toHaveBeenCalled();
    key('Enter');
    expect(fitOrders).toHaveBeenCalledOnce();
    expect(data.preferences.fit).toBeUndefined();
    expect(layer.announcement()).toContain('this view only');
    layer.update({ ...data, context: 'GBPUSD' }, [], 1);
    expect(layer.inspection()).toBeNull();
    expect(layer.announcement()).toBe('');
    layer.destroy();
  });

  it('drops the previous traversal synchronously when an unknown-only filter replaces visible history', () => {
    const { layer, key, draw } = setup([account]);
    key('BracketRight');
    expect(layer.inspection()?.page.total).toBe(14);
    layer.update(
      { ...data, records: new Map(), preferences: { strategyFilter: { ids: [9999] } } },
      [account],
      1,
    );
    expect(layer.inspection()).toBeNull();
    expect(layer.focusedTrade()).toBeUndefined();
    // A keyboard shortcut can run before the chart requests its next animation frame.
    key('BracketLeft');
    expect(layer.inspection()?.page.rows[0].badge).toBe('Account');
    draw();
    key('BracketLeft');
    expect(layer.inspection()?.page.rows[0].badge).toBe('Account');
    expect(layer.announcement()).not.toContain('Paper');
    layer.destroy();
  });

  it('never loses the hidden history list or interprets its items as orders', () => {
    const { layer, draw } = setup();
    layer.update({ ...data, preferences: { density: { paper: 'off' } } }, [], 1);
    draw();
    expect(layer.hiddenCount()).toBe(14);
    layer.hidden();
    expect(layer.inspection()?.page.total).toBe(14);
    layer.destroy();
  });
});
