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
import type { ComparePanel } from '../../compare/split-panels.controller';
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
