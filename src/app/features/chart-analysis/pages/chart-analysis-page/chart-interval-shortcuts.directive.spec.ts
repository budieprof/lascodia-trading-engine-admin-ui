import { ElementRef, Injector, runInInjectionContext, signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { ChartIntervalShortcutsDirective } from './chart-interval-shortcuts.directive';
import { RESOLUTION_GROUPS } from './chart-page.config';

describe('C11 interval shortcuts', () => {
  const all = Object.freeze(
    RESOLUTION_GROUPS.flatMap((group) => group.items.map((item) => item.id)),
  );

  function setup() {
    const toolbar = document.body.appendChild(document.createElement('header'));
    const trigger = toolbar.appendChild(document.createElement('button'));
    const row = toolbar.appendChild(document.createElement('div'));
    const outside = toolbar.appendChild(document.createElement('button'));
    const injector = Injector.create({
      providers: [{ provide: ElementRef, useValue: new ElementRef(row) }],
    });
    const observed = vi.fn();
    const disconnected = vi.fn();
    let resize!: (width: number) => void;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          resize = (width) => cb([{ contentRect: { width } } as ResizeObserverEntry], this);
        }
        observe = observed;
        unobserve = vi.fn();
        disconnect = disconnected;
      },
    );
    const favourites = signal(all);
    const shortcuts = runInInjectionContext(injector, () => new ChartIntervalShortcutsDirective());
    Object.assign(shortcuts, {
      appChartIntervalShortcuts: favourites,
      returnFocus: signal(trigger),
    });
    return {
      favourites,
      shortcuts,
      trigger,
      row,
      outside,
      observed,
      disconnected,
      resize,
      destroy: () => {
        injector.destroy();
        toolbar.remove();
        vi.unstubAllGlobals();
      },
    };
  }

  it('fits only whole buttons as the remaining space changes, without editing the saved list', () => {
    const s = setup();
    try {
      const width = s.shortcuts.slotWidth;
      expect(s.observed).toHaveBeenCalledWith(s.row);
      expect(s.shortcuts.visible()).toEqual([]);
      for (let count = 1; count <= all.length; count++) {
        s.resize(count * width - 0.25);
        expect(s.shortcuts.visible()).toEqual(all.slice(0, count - 1));
        s.resize(count * width);
        expect(s.shortcuts.visible()).toEqual(all.slice(0, count));
      }
      s.resize(0);
      expect(s.shortcuts.visible()).toEqual([]);
      s.resize(2 * width);
      expect(s.shortcuts.visible()).toEqual(all.slice(0, 2));
      expect(s.favourites()).toBe(all);
      s.favourites.set(['60']);
      expect(s.shortcuts.visible()).toEqual(['60']);
    } finally {
      s.destroy();
    }
    expect(s.disconnected).toHaveBeenCalledOnce();
  });

  it('returns focus only when the focused shortcut is about to disappear', () => {
    const s = setup();
    try {
      const width = s.shortcuts.slotWidth;
      s.resize(3 * width);
      s.row.innerHTML = '<button>1m</button><button>2m</button><button>3m</button>';
      const second = s.row.querySelectorAll('button')[1];
      second.focus();
      s.resize(2 * width);
      expect(document.activeElement).toBe(second);
      s.resize(2 * width - 1);
      expect(document.activeElement).toBe(s.trigger);
      s.outside.focus();
      s.resize(0);
      expect(document.activeElement).toBe(s.outside);
    } finally {
      s.destroy();
    }
  });
});
