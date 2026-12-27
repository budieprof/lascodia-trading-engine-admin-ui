import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';

import { ChartKeyboard, type ChartKeyboardDeps } from './chart-keyboard';

// The chart page's keyboard shortcuts — b10-ui: ChartKeyboard, built over just the page members it reads (these cases
// were in chart-analysis-page.dock.spec, driving the page's onKeydown on a prototype-built page).

function keyed(
  over: Record<string, unknown> = {},
  host: ChartKeyboardDeps['host'] = () => undefined,
  deps: Partial<ChartKeyboardDeps> = {},
) {
  const page = {
    dockTab: signal<string | null>(null),
    setDockMode: vi.fn(),
    replayActive: signal(false),
    replay: { step: vi.fn(), togglePlay: vi.fn() },
    paletteOpen: signal(false),
    technicalsOpen: signal(false),
    seasonalsOpen: signal(false),
    tool: signal<string | null>(null),
    magnet: signal(false),
    magnetMenuOpen: signal(false),
    railFlyout: signal<string | null>(null),
    drawingMenu: signal<unknown>(null),
    openMenu: signal<string | null>(null),
    layoutMenuOpen: signal(false),
    symbolMenuOpen: signal(false),
    invertScale: signal(false),
    scaleMode: signal('normal'),
    resetScales: vi.fn(),
    openStudiesDialog: vi.fn(),
    layoutActions: { takeSnapshot: vi.fn() },
    chartUndo: { undo: vi.fn(), redo: vi.fn() },
    drawings: {
      selectedId: signal<string | null>('drawing:1'),
      selectedIds: () => new Set(['drawing:1']),
      removeSelectedUnlocked: vi.fn(),
      remove: vi.fn(),
      undo: vi.fn(),
      redo: vi.fn(),
      copy: vi.fn(),
      hasClipboard: false,
    },
    ...over,
  };
  const openIntervalBox = vi.fn();
  const kb = new ChartKeyboard({ page: page as never, host, openIntervalBox, ...deps });
  return { kb, p: page, openIntervalBox };
}
const key = (k: string, target: Partial<HTMLElement>, init: KeyboardEventInit = {}) => {
  const ev = new KeyboardEvent('keydown', { key: k, cancelable: true, ...init });
  Object.defineProperty(ev, 'target', { value: target });
  return ev;
};
// jsdom implements no isContentEditable, so the editor's content is described, not rendered.
const editor = { tagName: 'DIV', isContentEditable: true };
const chart = { tagName: 'DIV', isContentEditable: false };

describe('chart page — keyboard shortcuts leave the Pine editor’s typing alone', () => {
  it.each(['ctrlKey', 'metaKey'] as const)(
    'keeps %s+Shift+K inside text fields without opening either palette',
    (modifier) => {
      const root = document.body.appendChild(document.createElement('div'));
      root.innerHTML =
        '<input><textarea></textarea><div contenteditable="true"></div><app-mode-picker><input></app-mode-picker>';
      const editor = root.querySelector('div')!;
      Object.defineProperty(editor, 'isContentEditable', { value: true });
      const { kb, p } = keyed({}, undefined, { stepPane: vi.fn() });
      root.addEventListener('keydown', (ev) => kb.onKeydown(ev));
      const shell = vi.fn();
      document.addEventListener('keydown', shell);
      try {
        for (const target of root.querySelectorAll('input, textarea, div')) {
          const ev = new KeyboardEvent('keydown', {
            key: 'K',
            [modifier]: true,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          });
          target.dispatchEvent(ev);
          expect(ev.defaultPrevented).toBe(false);
        }
        expect(p.paletteOpen()).toBe(false);
        expect(shell).not.toHaveBeenCalled();
        editor.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'k', [modifier]: true, bubbles: true }),
        );
        expect(shell).toHaveBeenCalledOnce();
      } finally {
        document.removeEventListener('keydown', shell);
        root.remove();
      }
    },
  );

  it('respects a handled, composing or held chart palette key before opening on a fresh press', () => {
    const { kb, p } = keyed({}, undefined, { stepPane: vi.fn() });
    for (const state of ['handled', 'composition', 'held', 'fresh']) {
      const ev = key('K', document.createElement('div'), {
        ctrlKey: true,
        shiftKey: true,
        repeat: state === 'held',
        isComposing: state === 'composition',
      });
      if (state === 'handled') ev.preventDefault();
      const stop = vi.spyOn(ev, 'stopPropagation');
      kb.onKeydown(ev);
      expect(p.paletteOpen(), state).toBe(state === 'fresh');
      expect(stop).toHaveBeenCalled();
    }
  });

  it('keeps the legacy editor path for Ctrl+Shift+K when readability is off', () => {
    const { kb, p } = keyed();
    const ev = key('K', editor, { ctrlKey: true, shiftKey: true });
    const stop = vi.spyOn(ev, 'stopPropagation');
    kb.onKeydown(ev);
    expect(stop).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(false);
    expect(p.paletteOpen()).toBe(false);
  });

  it('routes Shift+Enter from a focused trade before finishing a drawing, leaving editor keys alone', () => {
    const host = {
      inspectFocusedMark: vi.fn(() => true),
      finishDrawing: vi.fn(),
      cancelDrawing: vi.fn(),
      pasteDrawing: vi.fn(),
      nudgeSelectedDrawing: vi.fn(),
    };
    const { kb } = keyed({ tool: signal('path') }, () => host);
    const ev = key('Enter', chart, { shiftKey: true });
    kb.onKeydown(key('Enter', editor, { shiftKey: true }));
    kb.onKeydown(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(host.inspectFocusedMark.mock.calls).toEqual([[chart]]);
    expect(host.finishDrawing).not.toHaveBeenCalled();
    kb.onKeydown(key('Enter', chart));
    expect(host.finishDrawing).toHaveBeenCalledOnce();
    for (const mod of [
      { ctrlKey: true },
      { altKey: true },
      { repeat: true },
      { isComposing: true },
    ])
      kb.onKeydown(key('Enter', chart, { shiftKey: true, ...mod }));
    expect(host.inspectFocusedMark).toHaveBeenCalledOnce();
  });

  it('typing "m" in the editor does not toggle the magnet; on the chart it does', () => {
    const { kb, p } = keyed();
    kb.onKeydown(key('m', editor));
    expect(p.magnet()).toBe(false);
    kb.onKeydown(key('m', chart));
    expect(p.magnet()).toBe(true);
  });

  it('Backspace in the editor does not delete the selected drawing', () => {
    const { kb, p } = keyed();
    const ev = key('Backspace', editor);
    kb.onKeydown(ev);
    expect(p.drawings.removeSelectedUnlocked).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(false);
  });

  it('Ctrl+Shift+K on the chart opens its command palette — not the console’s (CC-I11)', () => {
    const { kb, p } = keyed();
    const ev = key('K', chart, { ctrlKey: true, shiftKey: true });
    const stop = vi.spyOn(ev, 'stopPropagation');
    kb.onKeydown(ev);
    expect(p.paletteOpen()).toBe(true);
    expect(stop).toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(true);
  });

  it('TradingView’s Alt keys drive the scale; "/" opens the indicators (CC-I11)', () => {
    const { kb, p } = keyed();
    kb.onKeydown(key('®', chart, { altKey: true, code: 'KeyR' }));
    expect(p.resetScales).toHaveBeenCalled();
    kb.onKeydown(key('ˆ', chart, { altKey: true, code: 'KeyI' }));
    expect(p.invertScale()).toBe(true);
    kb.onKeydown(key('¬', chart, { altKey: true, code: 'KeyL' }));
    expect(p.scaleMode()).toBe('log');
    kb.onKeydown(key('¬', chart, { altKey: true, code: 'KeyL' }));
    expect(p.scaleMode()).toBe('normal');
    kb.onKeydown(key('/', chart));
    expect(p.openStudiesDialog).toHaveBeenCalled();
    // Typing "/" in the editor stays text.
    kb.onKeydown(key('/', editor));
    expect(p.openStudiesDialog).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+Z in the editor undoes text, not a drawing', () => {
    const { kb, p } = keyed();
    kb.onKeydown(key('z', editor, { ctrlKey: true }));
    expect(p.drawings.undo).not.toHaveBeenCalled();
    expect(p.chartUndo.undo).not.toHaveBeenCalled();
  });
});

describe('chart page — keyboard shortcuts on the chart', () => {
  it('Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y go to the one undo history', () => {
    const { kb, p } = keyed();
    kb.onKeydown(key('z', chart, { ctrlKey: true }));
    expect(p.chartUndo.undo).toHaveBeenCalledTimes(1);
    kb.onKeydown(key('z', chart, { ctrlKey: true, shiftKey: true }));
    kb.onKeydown(key('y', chart, { metaKey: true }));
    expect(p.chartUndo.redo).toHaveBeenCalledTimes(2);
  });

  it('Ctrl+Shift+M maximises an open dock — even while typing in the editor', () => {
    const { kb, p } = keyed({ dockTab: signal('editor') });
    const ev = key('M', editor, { ctrlKey: true, shiftKey: true });
    kb.onKeydown(ev);
    expect(p.setDockMode).toHaveBeenCalledWith('max');
    expect(ev.defaultPrevented).toBe(true);
  });

  it('Esc closes an open toolbar menu first, then drops the tool and the selection', () => {
    const { kb, p } = keyed({ openMenu: signal('interval'), tool: signal('trendline') });
    const first = key('Escape', chart);
    kb.onKeydown(first);
    expect(p.openMenu()).toBeNull();
    expect(p.tool()).toBe('trendline');
    expect(first.defaultPrevented).toBe(true);
    kb.onKeydown(key('Escape', chart));
    expect(p.tool()).toBeNull();
    expect(p.drawings.selectedId()).toBeNull();
  });

  it('Delete removes the selected unlocked drawings; a digit opens the interval box', () => {
    const { kb, p, openIntervalBox } = keyed();
    kb.onKeydown(key('Delete', chart));
    expect(p.drawings.removeSelectedUnlocked).toHaveBeenCalled();
    kb.onKeydown(key('4', chart));
    expect(openIntervalBox).toHaveBeenCalledWith('4');
  });

  it('with Bar Replay on, Shift+arrows step and Shift+↓ plays', () => {
    const { kb, p } = keyed({ replayActive: signal(true) });
    kb.onKeydown(key('ArrowRight', chart, { shiftKey: true }));
    kb.onKeydown(key('ArrowLeft', chart, { shiftKey: true }));
    kb.onKeydown(key('ArrowDown', chart, { shiftKey: true }));
    expect(p.replay.step).toHaveBeenNthCalledWith(1, 1);
    expect(p.replay.step).toHaveBeenNthCalledWith(2, -1);
    expect(p.replay.togglePlay).toHaveBeenCalled();
  });

  it('the Technicals view swallows chart keys; Esc returns to the chart', () => {
    const { kb, p } = keyed({ technicalsOpen: signal(true) });
    kb.onKeydown(key('m', chart));
    expect(p.magnet()).toBe(false);
    kb.onKeydown(key('Escape', chart));
    expect(p.technicalsOpen()).toBe(false);
  });
});

describe('chart page — keys inside the chart grid', () => {
  const grid = () => {
    const el = document.createElement('div');
    el.innerHTML =
      '<div class="chart-grid"><div class="chart-area primary"><i tabindex="0"></i></div>' +
      '<div class="chart-area compare own"><i tabindex="0"></i></div>' +
      '<div class="chart-area compare" data-drawing-copies=""><i tabindex="0"></i></div>' +
      '<div role="dialog"><i></i></div><input /></div><b></b>';
    return (selector: string) => el.querySelector<HTMLElement>(selector)!;
  };
  // As the page answers: only inside the grid, and not in a dialog.
  const stepper = () =>
    vi.fn(
      (_: 1 | -1, target: HTMLElement | null) =>
        !!target?.closest('.chart-grid') && !target.closest('[role="dialog"]'),
    );

  it('F6 and Shift+F6 step through the charts from inside the grid', () => {
    const at = grid();
    const stepPane = stepper();
    const { kb } = keyed({}, undefined, { stepPane });
    for (const [shiftKey, dir] of [
      [false, 1],
      [true, -1],
    ] as const) {
      const ev = key('F6', at('.primary i'), { shiftKey });
      kb.onKeydown(ev);
      expect(stepPane).toHaveBeenLastCalledWith(dir, at('.primary i'));
      expect(ev.defaultPrevented).toBe(true);
    }
  });

  it('leaves button and dialog keys to display controls while a drawing is selected', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <div class="tb-split-menu"><button>Sync time range</button></div>
      <div class="tb-more-anchor"><button>More</button><div role="menu"><button>Chart commands</button><button>Undo history</button></div></div>
      <div class="layout-menu"><button>Save layout with links</button></div>
      <app-layout-conflict><button>Keep both</button></app-layout-conflict>
      <app-undo-list><button>Now</button></app-undo-list>
      <app-mode-picker><button>Focus on this chart</button></app-mode-picker>
      <app-workspace-strip><button>Administration</button></app-workspace-strip>
      <app-chart-overlays-menu><button>Show all</button></app-chart-overlays-menu>
      <app-exposure-strip><button>Show</button></app-exposure-strip>
      <app-mark-inspector><button>Focus</button></app-mark-inspector>
      <app-trade-inspector><button>Close</button></app-trade-inspector>
      <app-data-quality-chip><button>Details</button></app-data-quality-chip>
    `;
    const host = { finishDrawing: vi.fn(() => true), nudgeSelectedDrawing: vi.fn(() => true) };
    const { kb, p, openIntervalBox } = keyed(
      { tool: signal('path'), dockTab: signal('editor') },
      () => host as never,
      { stepPane: stepper() },
    );
    for (const button of root.querySelectorAll('button')) {
      for (const k of ['Delete', 'Backspace', 'ArrowRight', 'Enter', '4', 'm', '/']) {
        const ev = key(k, button);
        kb.onKeydown(ev);
        expect(ev.defaultPrevented, button.textContent + ' ' + k).toBe(false);
      }
      p.chartUndo.undo.mockClear();
      kb.onKeydown(key('z', button, { ctrlKey: true }));
      // A plain button leaves undo to the chart; menus, dialogs and lists keep it.
      const plain = !!button.closest(
        'app-mode-picker, app-workspace-strip, app-exposure-strip, app-data-quality-chip',
      );
      expect(p.chartUndo.undo, button.textContent ?? '').toHaveBeenCalledTimes(plain ? 1 : 0);
      kb.onKeydown(key('m', button, { ctrlKey: true, shiftKey: true }));
      expect(p.magnet(), button.textContent ?? '').toBe(false);
    }
    expect(p.drawings.removeSelectedUnlocked).not.toHaveBeenCalled();
    expect(host.nudgeSelectedDrawing).not.toHaveBeenCalled();
    expect(host.finishDrawing).not.toHaveBeenCalled();
    expect(p.setDockMode).not.toHaveBeenCalled();
    expect(p.openStudiesDialog).not.toHaveBeenCalled();
    expect(openIntervalBox).not.toHaveBeenCalled();
  });

  it.each([
    ['app-mode-picker', '<button aria-haspopup="menu" aria-expanded="false">No mode</button>'],
    ['app-workspace-strip', '<button aria-haspopup="dialog">Administration</button>'],
    ['app-exposure-strip', '<button aria-expanded="true">Collapse exposure</button>'],
    ['app-data-quality-chip', '<button aria-haspopup="dialog" aria-expanded="false">1</button>'],
  ])(
    'on a plain button of %s copy, paste, undo, redo and Escape reach the chart; keys that edit the selection do not',
    (name, html) => {
      const page = document.createElement('app-chart-analysis-page');
      page.innerHTML = '<' + name + '>' + html + '</' + name + '>';
      const button = page.querySelector('button')!;
      const host = {
        cancelDrawing: vi.fn(() => false),
        finishDrawing: vi.fn(() => true),
        nudgeSelectedDrawing: vi.fn(() => true),
        pasteDrawing: vi.fn(),
      };
      const { kb, p } = keyed({}, () => host as never, { stepPane: stepper() });
      p.drawings.hasClipboard = true;
      for (const k of ['Delete', 'Backspace', 'Enter', 'ArrowLeft']) kb.onKeydown(key(k, button));
      for (const k of ['c', 'v', 'z', 'y']) kb.onKeydown(key(k, button, { ctrlKey: true }));
      expect(p.drawings.removeSelectedUnlocked).not.toHaveBeenCalled();
      expect(host.nudgeSelectedDrawing).not.toHaveBeenCalled();
      expect(p.drawings.copy.mock.calls).toEqual([['drawing:1']]);
      expect(host.pasteDrawing).toHaveBeenCalledOnce();
      expect(p.chartUndo.undo).toHaveBeenCalledOnce();
      expect(p.chartUndo.redo).toHaveBeenCalledOnce();
      expect(p.drawings.selectedId()).toBe('drawing:1');

      const ev = key('Escape', button);
      kb.onKeydown(ev);
      expect(ev.defaultPrevented).toBe(true);
      expect(p.drawings.selectedId()).toBeNull();
    },
  );

  it('an open menu, popover or dialog keeps the first Escape; the selection stays', () => {
    const page = document.createElement('app-chart-analysis-page');
    page.innerHTML = `
      <app-mode-picker>
        <button id="trigger" aria-haspopup="menu" aria-expanded="true">No mode</button>
        <div role="menu"><button id="item">Focus on this chart</button></div>
      </app-mode-picker>
      <app-exposure-strip><button id="other">Collapse exposure</button></app-exposure-strip>
      <app-layout-conflict><button id="conflict">Keep both</button></app-layout-conflict>
      <app-trade-inspector><button id="inspector">Close</button></app-trade-inspector>
    `;
    const button = (id: string) => page.querySelector<HTMLElement>('#' + id)!;
    const { kb, p } = keyed({}, undefined, { stepPane: stepper() });
    for (const id of ['trigger', 'item', 'other', 'conflict', 'inspector']) {
      const ev = key('Escape', button(id));
      kb.onKeydown(ev);
      // Not consumed: the popup's own listener closes it.
      expect(ev.defaultPrevented, id).toBe(false);
      expect(p.drawings.selectedId(), id).toBe('drawing:1');
    }
    // An open popup and its trigger keep the shortcuts too.
    p.drawings.hasClipboard = true;
    for (const id of ['trigger', 'item', 'conflict', 'inspector'])
      for (const k of ['c', 'v', 'z', 'y']) {
        const ev = key(k, button(id), { ctrlKey: true });
        kb.onKeydown(ev);
        expect(ev.defaultPrevented, id + ' ' + k).toBe(false);
      }
    expect(p.chartUndo.undo).not.toHaveBeenCalled();
    expect(p.chartUndo.redo).not.toHaveBeenCalled();
    expect(p.drawings.copy).not.toHaveBeenCalled();
    // Closed again: the next Escape is the chart's, and the page's own toolbar menu closes first.
    button('trigger').setAttribute('aria-expanded', 'false');
    p.openMenu.set('style');
    kb.onKeydown(key('Escape', button('trigger')));
    expect(p.openMenu()).toBeNull();
    expect(p.drawings.selectedId()).toBe('drawing:1');
    kb.onKeydown(key('Escape', button('trigger')));
    expect(p.drawings.selectedId()).toBeNull();
  });

  const toolbar = () => {
    const page = document.createElement('app-chart-analysis-page');
    page.innerHTML = `<header class="toolbar">
      <div><button id="symbol" aria-expanded="false">EURUSD</button>
        <div class="menu symbol-menu"><input /><button>USDJPY</button></div></div>
      <div class="tb-menu-anchor"><button id="interval" aria-expanded="false">1h</button>
        <div class="tb-menu"><input /><button>1 day</button></div></div>
      <div role="dialog"><button>Indicators</button></div>
      <app-chart-overlays-menu><button id="overlays">Chart overlays</button></app-chart-overlays-menu>
      <button id="zoom">Zoom in</button></header>
      <button id="mode" aria-haspopup="menu" aria-expanded="false">No mode</button>`;
    return page;
  };
  const chartHost = () => ({
    cancelDrawing: vi.fn(() => false),
    finishDrawing: vi.fn(() => true),
    nudgeSelectedDrawing: vi.fn(() => true),
    pasteDrawing: vi.fn(),
  });

  it('a toolbar button keeps Enter, Delete and the arrows; the other chart keys still work there', () => {
    const page = toolbar();
    const host = chartHost();
    const stepPane = vi.fn((_dir: 1 | -1, _target: HTMLElement | null) => true);
    const { kb, p, openIntervalBox } = keyed(
      { tool: signal<string | null>('path'), dockTab: signal('editor') },
      () => host as never,
      { stepPane },
    );
    const zoom = page.querySelector<HTMLElement>('#zoom')!;
    for (const k of ['Enter', 'Delete', 'Backspace', 'ArrowDown', 'ArrowLeft']) {
      const ev = key(k, zoom);
      kb.onKeydown(ev);
      expect(ev.defaultPrevented, k).toBe(false);
    }
    expect(host.finishDrawing).not.toHaveBeenCalled();
    expect(host.nudgeSelectedDrawing).not.toHaveBeenCalled();
    expect(p.drawings.removeSelectedUnlocked).not.toHaveBeenCalled();

    p.drawings.hasClipboard = true;
    for (const k of ['c', 'v', 'z', 'y']) kb.onKeydown(key(k, zoom, { ctrlKey: true }));
    expect(p.drawings.copy.mock.calls).toEqual([['drawing:1']]);
    expect(host.pasteDrawing).toHaveBeenCalledOnce();
    expect(p.chartUndo.undo).toHaveBeenCalledOnce();
    expect(p.chartUndo.redo).toHaveBeenCalledOnce();
    kb.onKeydown(key('z', page.querySelector<HTMLElement>('#overlays')!, { ctrlKey: true }));
    expect(p.chartUndo.undo).toHaveBeenCalledTimes(2);
    kb.onKeydown(key('F6', zoom));
    expect(stepPane.mock.calls).toEqual([[1, zoom]]);
    kb.onKeydown(key('m', zoom, { ctrlKey: true, shiftKey: true }));
    expect(p.setDockMode).toHaveBeenCalledWith('max');
    kb.onKeydown(key('4', zoom));
    expect(openIntervalBox).toHaveBeenCalledWith('4');

    const escape = key('Escape', zoom);
    kb.onKeydown(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(p.tool()).toBeNull();
    expect(p.drawings.selectedId()).toBeNull();
  });

  it('a toolbar menu keeps every key inside it', () => {
    const page = toolbar();
    const host = chartHost();
    const { kb, p } = keyed({ dockTab: signal('editor') }, () => host as never, {
      stepPane: stepper(),
    });
    p.drawings.hasClipboard = true;
    const inside = page.querySelectorAll<HTMLElement>(
      '.menu *, .tb-menu *, [role="dialog"] button',
    );
    expect(inside).toHaveLength(5);
    for (const control of inside) {
      for (const k of ['Enter', 'Delete', 'Backspace', 'ArrowDown', 'Escape', '/', '4', 'F6']) {
        const ev = key(k, control);
        kb.onKeydown(ev);
        expect(ev.defaultPrevented, control.outerHTML + ' ' + k).toBe(false);
      }
      for (const k of ['c', 'v', 'z', 'y']) kb.onKeydown(key(k, control, { ctrlKey: true }));
      kb.onKeydown(key('K', control, { metaKey: true, shiftKey: true }));
      kb.onKeydown(key('m', control, { ctrlKey: true, shiftKey: true }));
    }
    expect(p.drawings.selectedId()).toBe('drawing:1');
    expect(p.drawings.copy).not.toHaveBeenCalled();
    expect(host.pasteDrawing).not.toHaveBeenCalled();
    expect(p.chartUndo.undo).not.toHaveBeenCalled();
    expect(p.chartUndo.redo).not.toHaveBeenCalled();
    expect(p.paletteOpen()).toBe(false);
    expect(p.setDockMode).not.toHaveBeenCalled();
  });

  it.each([
    ['openMenu', 'interval', null],
    ['symbolMenuOpen', true, false],
    ['layoutMenuOpen', true, false],
  ] as const)(
    'with %s, Escape on a toolbar button closes the menu first and the selection next',
    (menu, open, closed) => {
      const page = toolbar();
      const { kb, p } = keyed({}, () => chartHost() as never, { stepPane: stepper() });
      const trigger = page.querySelector<HTMLElement>('#interval')!;
      (p[menu] as { set(v: unknown): void }).set(open);
      kb.onKeydown(key('z', trigger, { ctrlKey: true }));
      expect(p.chartUndo.undo).not.toHaveBeenCalled();
      kb.onKeydown(key('K', trigger, { metaKey: true, shiftKey: true }));
      expect(p.paletteOpen()).toBe(true);
      const first = key('Escape', trigger);
      kb.onKeydown(first);
      expect(first.defaultPrevented).toBe(true);
      expect(p[menu]()).toBe(closed);
      expect(p.drawings.selectedId()).toBe('drawing:1');
      kb.onKeydown(key('Escape', trigger));
      expect(p.drawings.selectedId()).toBeNull();
    },
  );

  it('Escape on a toolbar button is left to a popup that is not a page menu', () => {
    const page = toolbar();
    const { kb, p } = keyed({}, () => chartHost() as never, { stepPane: stepper() });
    page.querySelector('#mode')!.setAttribute('aria-expanded', 'true');
    const ev = key('Escape', page.querySelector<HTMLElement>('#zoom')!);
    kb.onKeydown(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(p.drawings.selectedId()).toBe('drawing:1');
  });

  it('keeps the existing toolbar key path with readability disabled', () => {
    const { kb, p } = keyed();
    kb.onKeydown(key('Delete', toolbar().querySelector<HTMLElement>('#zoom')!));
    expect(p.drawings.removeSelectedUnlocked).toHaveBeenCalledOnce();
  });

  it('allows scrolling and F6 in linked pane controls without nudging or deleting a drawing', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <div class="chart-grid"><div class="chart-area compare">
        <div class="panel-bar"><button>Vol</button></div>
        <app-linked-pane-status><div tabindex="0"></div></app-linked-pane-status>
      </div></div>
    `;
    const details = root.querySelector<HTMLElement>('[tabindex]')!;
    const volume = root.querySelector('button')!;
    const nudgeSelectedDrawing = vi.fn(() => true);
    const stepPane = stepper();
    const { kb, p } = keyed({}, () => ({ nudgeSelectedDrawing }) as never, { stepPane });
    for (const target of [details, volume]) {
      for (const k of ['ArrowLeft', 'ArrowRight', 'Delete']) {
        const ev = key(k, target);
        kb.onKeydown(ev);
        expect(ev.defaultPrevented).toBe(false);
      }
      kb.onKeydown(key('F6', target));
      kb.onKeydown(key('F6', target, { shiftKey: true }));
    }
    expect(nudgeSelectedDrawing).not.toHaveBeenCalled();
    expect(p.drawings.removeSelectedUnlocked).not.toHaveBeenCalled();
    expect(stepPane.mock.calls).toEqual([
      [1, details],
      [-1, details],
      [1, volume],
      [-1, volume],
    ]);
  });

  it.each([[true], [false]])(
    'on a panel strip button Escape clears the selection and no key edits it (readability %s)',
    (readability) => {
      const root = document.createElement('app-chart-panel-strip');
      const button = root.appendChild(document.createElement('button'));
      const host = {
        cancelDrawing: vi.fn(() => false),
        finishDrawing: vi.fn(() => true),
        nudgeSelectedDrawing: vi.fn(() => true),
        pasteDrawing: vi.fn(),
      };
      const { kb, p } = keyed(
        { tool: signal('path') },
        () => host as never,
        readability ? { stepPane: stepper() } : {},
      );
      for (const k of ['Delete', 'Backspace', 'Enter', 'ArrowLeft', 'ArrowUp']) {
        const ev = key(k, button);
        kb.onKeydown(ev);
        expect(ev.defaultPrevented, k).toBe(false);
      }
      expect(p.drawings.removeSelectedUnlocked).not.toHaveBeenCalled();
      expect(host.finishDrawing).not.toHaveBeenCalled();
      expect(host.nudgeSelectedDrawing).not.toHaveBeenCalled();
      expect(p.drawings.selectedId()).toBe('drawing:1');

      // Copy, paste, undo and redo are asked for by name: they work here as anywhere on the chart.
      p.drawings.hasClipboard = true;
      kb.onKeydown(key('c', button, { ctrlKey: true }));
      kb.onKeydown(key('v', button, { ctrlKey: true }));
      kb.onKeydown(key('z', button, { ctrlKey: true }));
      kb.onKeydown(key('y', button, { ctrlKey: true }));
      expect(p.drawings.copy.mock.calls).toEqual([['drawing:1']]);
      expect(host.pasteDrawing).toHaveBeenCalledOnce();
      expect(p.chartUndo.undo).toHaveBeenCalledOnce();
      expect(p.chartUndo.redo).toHaveBeenCalledOnce();

      p.replayActive.set(true);
      kb.onKeydown(key('ArrowRight', button, { shiftKey: true }));
      expect(p.replay.step).toHaveBeenCalledOnce();

      // An open menu takes the first Escape; the selection goes on the next.
      p.openMenu.set('style');
      kb.onKeydown(key('Escape', button));
      expect(p.openMenu()).toBeNull();
      expect(p.drawings.selectedId()).toBe('drawing:1');
      kb.onKeydown(key('Escape', button));
      expect(p.drawings.selectedId()).toBeNull();
    },
  );

  it('keeps the existing split menu key path with readability disabled', () => {
    const root = document.createElement('div');
    root.className = 'tb-split-menu';
    const button = root.appendChild(document.createElement('button'));
    const { kb, p } = keyed();
    kb.onKeydown(key('m', button));
    expect(p.magnet()).toBe(true);
  });

  it('keeps the original More trigger shortcut handling with readability disabled', () => {
    const root = document.createElement('div');
    root.className = 'tb-more-anchor';
    const more = root.appendChild(document.createElement('button'));
    const { kb, p } = keyed();
    kb.onKeydown(key('m', more));
    expect(p.magnet()).toBe(true);
  });

  it.each([
    ['outside the grid', 'b', 1],
    ['in a dialog', '[role=dialog] i', 1],
    ['in a text field', 'input', 0],
  ])('F6 %s stays the browser’s', (_, selector, asked) => {
    const stepPane = stepper();
    const { kb } = keyed({}, undefined, { stepPane });
    const ev = key('F6', grid()(selector));
    kb.onKeydown(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(stepPane).toHaveBeenCalledTimes(asked);
  });

  const keys: [string, KeyboardEventInit][] = [
    ['Delete', {}],
    ['Backspace', {}],
    ['c', { ctrlKey: true }],
    ['v', { ctrlKey: true }],
    ['z', { ctrlKey: true }],
    ['z', { ctrlKey: true, shiftKey: true }],
    ['y', { ctrlKey: true }],
  ];
  const press = (selector: string, [k, init]: (typeof keys)[number]) => {
    const pasteDrawing = vi.fn();
    const { kb, p } = keyed({}, () => ({ pasteDrawing }) as never, { stepPane: stepper() });
    p.drawings.hasClipboard = true;
    kb.onKeydown(key(k, grid()(selector), init));
    const { drawings: d, chartUndo: u } = p;
    return [d.removeSelectedUnlocked, d.copy, pasteDrawing, u.undo, u.redo].map(
      (f) => f.mock.calls.length,
    );
  };

  it.each(keys)('%s %o works in a pane with its own drawings as on the main chart', (...k) => {
    const main = press('.primary i', k);
    expect(main.reduce((a, b) => a + b)).toBe(1);
    expect(press('.own i', k)).toEqual(main);
  });

  it.each(keys)('%s %o does nothing in a pane that shows read-only copies', (...k) => {
    expect(press('[data-drawing-copies] i', k)).toEqual([0, 0, 0, 0, 0]);
  });

  it('Enter and the arrows act on a drawing in a pane with its own, not in one with copies', () => {
    const calls = (selector: string) => {
      const host = {
        finishDrawing: vi.fn(),
        nudgeSelectedDrawing: vi.fn(),
        inspectFocusedMark: vi.fn(() => false),
      };
      const deps = { stepPane: stepper() };
      const { kb } = keyed({ tool: signal('path') }, () => host as never, deps);
      for (const k of ['Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])
        kb.onKeydown(key(k, grid()(selector)));
      return [host.finishDrawing, host.nudgeSelectedDrawing].map((f) => f.mock.calls.length);
    };
    expect(calls('.own i')).toEqual([1, 4]);
    expect(calls('[data-drawing-copies] i')).toEqual([0, 0]);
  });

  it('Shift+arrows still drive Bar Replay in a pane with copies', () => {
    const { kb, p } = keyed({ replayActive: signal(true) }, undefined, { stepPane: stepper() });
    for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowDown'])
      kb.onKeydown(key(k, grid()('[data-drawing-copies] i'), { shiftKey: true }));
    expect(p.replay.step.mock.calls).toEqual([[1], [-1]]);
    expect(p.replay.togglePlay).toHaveBeenCalledOnce();
  });
});
