import { Injector, signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { ChartDrawingsService } from '@core/services/chart-drawings.service';
import { appStorage } from '@core/storage/app-storage';
import { DrawingController } from '../../drawings/drawing-controller';
import { DrawingStore } from '../../drawings/drawing-store.service';
import { DrawingGroups } from '../../drawings/ui/drawing-groups.service';
import { DEFAULT_STYLE } from '../../drawings/model';
import {
  SplitPanelsController,
  type ComparePanel,
  type SplitPanelsDeps,
} from '../../compare/split-panels.controller';
import type { WorkspaceScript } from '../../workspace/workspace-state';
import { ChartUndoController } from './chart-undo-controller';
import { MainScriptAttachments } from './main-script-attachments';
import { ChartAnalysisPageComponent } from './chart-analysis-page.component';
import { ChartLinkedCharts, type ChartLinkedChartsDeps } from './chart-linked-charts';

function setup(other = 'GBPUSD', copies = false) {
  const injector = Injector.create({
    providers: [
      DrawingStore,
      DrawingGroups,
      {
        provide: FeatureFlagsService,
        useValue: { isOn: (key: string) => key === 'chart-readability' },
      },
      {
        provide: ChartDrawingsService,
        useValue: {
          list: () => of({ status: true, data: [] }),
          sync: () => of({ status: true, data: [] }),
          syncOnUnload: vi.fn(),
        },
      },
    ],
  });
  const store = injector.get(DrawingStore);
  store.setScope('EURUSD', '60');
  const add = (symbol: string) =>
    store.add('horizontal-line', [{ time: 1000, price: 10 }], DEFAULT_STYLE, {
      symbol,
      resolution: '60',
    });
  const a = add('EURUSD');
  const b = add(other || 'EURUSD');
  const panels = signal<ComparePanel[]>(
    other
      ? [
          {
            id: 'linked',
            symbol: other,
            resolution: '15',
            link: 1,
            bars: [],
            scripts: [],
            indicators: [],
          },
        ]
      : [],
  );
  const host = (symbol: string, resolution: string) => {
    const controller = new DrawingController(
      store,
      () => 2,
      () => ({ symbol, resolution }),
    );
    controller.bindSeries({
      attachPrimitive: vi.fn(),
      priceToCoordinate: (value: number) => 100 - value,
      coordinateToPrice: (value: number) => 100 - value,
    } as never);
    return {
      focusChart: vi.fn(),
      pasteDrawing: vi.fn(() => true),
      nudgeSelectedDrawing: vi.fn((bars: number, pixels: number) => {
        controller.sync(store.forSymbol(symbol), store.selectedId(), store.selectedIds());
        return controller.nudgeSelected(bars, pixels);
      }),
    };
  };
  const main = host('EURUSD', '60'),
    panel = host(other, '15');
  const deps = {
    symbol: signal('EURUSD'),
    resolution: signal('60'),
    mainLink: signal(1),
    comparePanels: panels,
    drawingSync: signal(copies),
    drawingStore: store,
    host: () => main,
    panelHosts: () => [panel],
  };
  const linked = new ChartLinkedCharts(deps as unknown as ChartLinkedChartsDeps);
  const page = Object.create(ChartAnalysisPageComponent.prototype) as ChartAnalysisPageComponent;
  Object.assign(page, {
    ...deps,
    drawings: store,
    linked,
    readability: true,
    technicalsOpen: signal(false),
    seasonalsOpen: signal(false),
    dockTab: signal(null),
    replayActive: signal(false),
    openStudiesDialog: vi.fn(),
    openIntervalBox: vi.fn(),
    resetScales: vi.fn(),
  });
  const keyboard = page['createKeyboard']();
  const grid = document.createElement('div');
  grid.className = 'chart-grid';
  const target = document.createElement('div');
  target.className = 'chart-area';
  grid.append(target);
  const key = (key: string, init: KeyboardEventInit = {}) => {
    target.toggleAttribute('data-drawing-copies', linked.showsCopies(linked.activePane()));
    const event = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
    Object.defineProperty(event, 'target', { value: target });
    keyboard.onKeydown(event);
    return event.defaultPrevented;
  };
  return { page, store, a, b, linked, key, panels, main, panel, deps };
}

beforeEach(() => {
  vi.useFakeTimers();
  appStorage.setIdentity({ userKey: 'u87', tenantId: 5 });
  appStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  appStorage.setIdentity(null);
});

describe('C14 · editing drawings on the active chart', () => {
  describe.each(['', 'GBPUSD'])('list selection with secondary symbol "%s"', (other) => {
    it.each(['hidden', 'interval'])(
      'deletes the selected %s drawing on the same chart and keeps locks',
      (stage) => {
        const { store, linked, key, a } = setup(other);
        const locked = store.add('horizontal-line', [{ time: 1000, price: 15 }], DEFAULT_STYLE);
        store.update(locked.id, { locked: true });
        store.update(a.id, stage === 'hidden' ? { hidden: true } : { visibleOn: ['15'] });
        linked.activate('main');
        store.selectMany([locked.id, a.id]);
        linked.activate('main');
        expect.soft(store.selectedIds().size).toBe(2);
        expect(key('Delete')).toBe(true);
        expect(store.forSymbol(a.symbol).map((d) => d.id)).not.toContain(a.id);
        expect(store.forSymbol(a.symbol).map((d) => d.id)).toContain(locked.id);
      },
    );
    it('protects a selection across a real interval change before the page effect runs', () => {
      const { store, linked, key, deps, a } = setup(other);
      linked.activate('main');
      store.update(a.id, { visibleOn: ['60'] });
      store.selectedId.set(a.id);
      deps.resolution.set('15');
      key('Delete');
      expect(store.forSymbol(a.symbol).map((d) => d.id)).toContain(a.id);
      expect(store.selectedIds().size).toBe(0);
    });
  });

  it.each(['close', 'copies', 'switch'])(
    'protects the old drawing before effects run after %s',
    (stage) => {
      const { store, linked, panels, key, b, deps } = setup(
        stage === 'copies' ? 'EURUSD' : 'GBPUSD',
      );
      linked.activate('linked');
      store.selectedId.set(b.id);
      if (stage === 'close') panels.set([]);
      else if (stage === 'copies') deps.drawingSync.set(true);
      else panels.update((all) => all.map((p) => ({ ...p, symbol: 'USDJPY' })));
      key('Delete');
      expect(store.forSymbol(b.symbol)).toContainEqual(b);
      expect(store.selectedId()).toBeNull();
    },
  );
  it.each(['main', 'linked'])('F6 away from %s cannot delete its drawing', (from) => {
    const { store, linked, key, a, b } = setup();
    linked.activate(from);
    store.selectedId.set(from === 'main' ? a.id : b.id);
    expect(key('F6', { shiftKey: from === 'linked' })).toBe(true);
    expect(linked.activePane()).toBe(from === 'main' ? 'linked' : 'main');
    key('Delete');
    expect(store.forSymbol(a.symbol)).toEqual([a]);
    expect(store.forSymbol(b.symbol)).toEqual([b]);
    expect(store.selectedIds().size).toBe(0);
  });

  it.each(['before', 'after'])('keeps the clicked drawing selected %s pane activation', (order) => {
    const { store, linked, key, a, b } = setup();
    store.selectedId.set(a.id);
    if (order === 'before') store.selectedId.set(b.id);
    linked.activate('linked');
    if (order === 'after') store.selectedId.set(b.id);
    key('Delete');
    expect(store.forSymbol(a.symbol)).toEqual([a]);
    expect(store.forSymbol(b.symbol)).toEqual([]);
  });

  it('retains only editable members when activation follows an additive click', () => {
    const { store, linked, key, a, b } = setup();
    store.selectMany([a.id, b.id]);
    linked.activate('linked');
    expect([...store.selectedIds()]).toEqual([b.id]);
    key('Backspace');
    expect(store.forSymbol(a.symbol)).toEqual([a]);
    expect(store.forSymbol(b.symbol)).toEqual([]);
  });

  it.each(['main', 'linked'])('nudges through the %s chart controller', (pane) => {
    const { store, linked, key, a, b, main, panel } = setup(pane === 'main' ? '' : 'GBPUSD');
    const target = pane === 'main' ? a : b;
    linked.activate(pane);
    store.selectedId.set(target.id);
    expect(key('ArrowUp')).toBe(true);
    expect(store.forSymbol(target.symbol).find((d) => d.id === target.id)?.points[0].price).toBe(
      11,
    );
    expect((pane === 'main' ? main : panel).nudgeSelectedDrawing).toHaveBeenCalledExactlyOnceWith(
      0,
      -1,
    );
    expect((pane === 'main' ? panel : main).nudgeSelectedDrawing).not.toHaveBeenCalled();
  });

  it.each(['same', 'timeframe', 'copies', 'locked'])(
    'respects drawing visibility and locks (%s)',
    (stage) => {
      const { store, key, a } = setup('EURUSD', stage === 'copies');
      if (stage === 'timeframe') store.update(a.id, { visibleOn: ['60'] });
      if (stage === 'locked') store.update(a.id, { locked: true });
      store.selectedId.set(a.id);
      key('F6');
      if (stage === 'copies' || stage === 'timeframe') expect(store.selectedId()).toBeNull();
      key('Delete');
      expect(store.forSymbol('EURUSD').some((d) => d.id === a.id)).toBe(stage !== 'same');
    },
  );

  it('keeps paste, studies, intervals and Alt shortcuts on main', () => {
    const { store, key, a, main, panel, page } = setup();
    store.copy(a.id);
    key('F6');
    key('v', { ctrlKey: true });
    key('/');
    key('5');
    key('r', { altKey: true, code: 'KeyR' });
    expect(main.pasteDrawing).toHaveBeenCalledOnce();
    expect(panel.pasteDrawing).not.toHaveBeenCalled();
    expect(page.openStudiesDialog).toHaveBeenCalledOnce();
    expect(page['openIntervalBox']).toHaveBeenCalledWith('5');
    expect(page.resetScales).toHaveBeenCalledOnce();
  });
});

function history(other = 'GBPUSD', copies = false) {
  const fixture = setup(other, copies);
  const { store, page, linked, deps } = fixture;
  const scripts = signal<WorkspaceScript[]>([
    { key: 'mine:5', name: 'Line', kind: 'indicator', source: 'mine', values: { length: 8 } },
  ]);
  const settings = vi.fn(),
    run = vi.fn(),
    remove = vi.fn();
  const undo = new ChartUndoController({
    captureState: () => ({ v: 2, scripts: scripts() }),
    symbol: deps.symbol,
    drawings: store,
    restored: () => true,
    applyingState: () => false,
    active: signal([]),
    workspaceScripts: scripts,
    labelFor: () => '',
    applyChartSettings: settings,
    runScript: run,
    removeScriptFromChart: remove,
    savedScripts: () => [],
    attachments: new MainScriptAttachments(),
    drawingSymbols: () => linked.editableDrawingSymbols(),
  });
  Object.assign(page, { chartUndo: undo });
  store.undoHook = {
    recorded: (symbol) => undo.recordDrawing(symbol),
    dropped: (symbol) => undo.undoHistory.dropDrawing(symbol),
  };
  undo.noteUndoable(undo.undoableState());
  const move = (id: string, price: number) => store.update(id, { points: [{ time: 1000, price }] });
  const price = (symbol: string) => store.forSymbol(symbol)[0]?.points[0].price;
  return { ...fixture, undo, settings, run, remove, scripts, move, price };
}

describe('C13 and C14 · drawing history for visible editable symbols', () => {
  it.each(['delete', 'move'])(
    'takes back the linked %s before the main edit and never changes scripts',
    (action) => {
      const { store, undo, a, b, key, move, price, settings, run, remove, scripts } = history();
      const original = scripts();
      move(a.id, 15);
      key('F6');
      store.selectedId.set(b.id);
      key(action === 'delete' ? 'Delete' : 'ArrowUp');
      const edited = action === 'delete' ? undefined : 11;
      expect(price(b.symbol)).toBe(edited);
      key('z', { ctrlKey: true });
      expect.soft(price(a.symbol)).toBe(15);
      expect.soft(store.forSymbol(b.symbol)).toEqual([b]);
      expect(store.scope()).toEqual({ symbol: 'EURUSD', resolution: '60' });
      expect(undo.canRedo()).toBe(true);
      key('z', { ctrlKey: true, shiftKey: true });
      expect(price(a.symbol)).toBe(15);
      expect(price(b.symbol)).toBe(edited);
      expect(scripts()).toBe(original);
      for (const call of [settings, run, remove]) expect(call).not.toHaveBeenCalled();
    },
  );

  it('jumps over interleaved edits without taking back the other symbol twice', () => {
    const { undo, a, b, move, price, store } = history();
    move(b.id, 12);
    move(a.id, 15);
    move(b.id, 17);
    const values = () => [price(a.symbol), price(b.symbol)];
    expect(undo.undoList().rows.map((r) => r.label)).toEqual([
      'Start of history',
      'Drawing on GBPUSD',
      'Drawing on EURUSD',
      'Drawing on GBPUSD',
    ]);
    expect(undo.undoList().newestFirst).toBe(true);
    store.selectedId.set(a.id);
    undo.undo();
    expect(values()).toEqual([15, 12]);
    expect(store.selectedId()).toBe(a.id);
    undo.undo();
    expect(values()).toEqual([10, 12]);
    undo.jumpTo(0);
    expect(values()).toEqual([10, 10]);
    undo.jumpTo(3);
    expect(values()).toEqual([15, 17]);
    expect(undo.canRedo()).toBe(false);
  });

  it.each(['closed', 'Focus', 'changed symbol'])(
    'skips and retains a drawing step while the linked pane is hidden (%s)',
    (stage) => {
      const { panels, undo, move, price, a, b } = history();
      move(a.id, 11);
      move(b.id, 12);
      const held = panels();
      const split = new SplitPanelsController({ readScope: () => 'reader' } as SplitPanelsDeps);
      Object.assign(split, { panels });
      const restore = stage === 'Focus' ? split.holdForFocus() : () => panels.set(held);
      panels.set(stage === 'changed symbol' ? held.map((p) => ({ ...p, symbol: 'USDJPY' })) : []);
      if (stage === 'Focus') expect(split.focusPanels()).toEqual(held);
      expect(undo.undoList().waiting).toBe(1);
      undo.undo();
      expect(price(a.symbol)).toBe(10);
      expect(price(b.symbol)).toBe(12);
      expect(undo.canUndo()).toBe(false);
      restore();
      expect(undo.canUndo()).toBe(true);
      expect(undo.undoList().waiting).toBe(0);
      undo.undo();
      expect(price(b.symbol)).toBe(10);
      undo.redo();
      expect(price(b.symbol)).toBe(12);
      undo.redo();
      expect(price(a.symbol)).toBe(11);
    },
  );

  it('skips expired linked snapshots without losing an older main step', () => {
    const { a, b, undo, move, price } = history();
    move(a.id, 16);
    for (let i = 1; i <= 52; i++) move(b.id, 10 + i);
    expect.soft(undo.undoList().current).toBe(51);
    for (let i = 0; i < 50; i++) undo.undo();
    expect(price(b.symbol)).toBe(12);
    undo.undo();
    expect(price(a.symbol)).toBe(10);
    expect(undo.canUndo()).toBe(false);
  });

  it('skips a hidden Redo until its chart returns', () => {
    const { panels, undo, move, price, b } = history();
    move(b.id, 21);
    undo.undo();
    const held = panels();
    panels.set([]);
    expect(undo.canRedo()).toBe(false);
    undo.redo();
    expect(price(b.symbol)).toBe(10);
    panels.set(held);
    expect(undo.canRedo()).toBe(true);
    undo.redo();
    expect(price(b.symbol)).toBe(21);
  });

  it('commits an earlier pending script burst before a linked drawing step', () => {
    const { move, b, scripts, undo, key, price, settings } = history();
    scripts.set([{ ...scripts()[0], values: { length: 22 } }]);
    undo.noteUndoable(undo.undoableState());
    move(b.id, 25);
    key('z', { ctrlKey: true });
    expect(settings).not.toHaveBeenCalled();
    expect(price(b.symbol)).toBe(10);
    expect(undo.undoList().current).toBe(1);
  });

  it.each(['alone', 'copies', 'same symbol'])('records one step per edit (%s)', (stage) => {
    const { a, move, undo, store, price, key } = history(
      stage === 'alone' ? '' : 'EURUSD',
      stage === 'copies',
    );
    move(a.id, 14);
    if (stage === 'copies') {
      key('F6');
      key('z', { ctrlKey: true });
      expect(price(a.symbol)).toBe(14);
      key('F6');
    }
    expect(undo.undoList().current).toBe(1);
    key('z', { ctrlKey: true });
    expect(price(a.symbol)).toBe(10);
    expect(undo.canUndo()).toBe(false);
    key('y', { ctrlKey: true });
    expect(price(a.symbol)).toBe(14);
    expect(store.scope().symbol).toBe(a.symbol);
  });
});
