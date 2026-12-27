import { ElementRef, Injector, runInInjectionContext, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChartOverlayMenuFocusDirective } from './chart-overlay-menu-focus.directive';

describe('C37 Chart overlays scroll position', () => {
  let cleanup: () => void;
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function setup(enabled = true) {
    const root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = `
      <button>Chart overlays</button>
      <div role="dialog">
        <button>Filter strategy fills</button>
        <section role="dialog"><input type="search"></section>
        <details open><summary>Label density and fading</summary><select></select></details>
      </div>`;
    const menu = root.querySelector('div')!;
    const [outside, filter] = root.querySelectorAll('button');
    const search = menu.querySelector('input')!;
    const density = menu.querySelector('select')!;
    let height = 400;
    Object.defineProperty(menu, 'clientHeight', { get: () => height });
    vi.spyOn(menu, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(4, 130, 360, height),
    );
    for (const [control, offset] of [
      [filter, 370],
      [search, 450],
      [density, 640],
    ] as const) {
      vi.spyOn(control, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(10, 130 + offset - menu.scrollTop, 140, 26),
      );
    }
    const disconnect = vi.fn();
    const observe = vi.fn();
    let resized: () => void = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resized = cb;
        }
        observe = observe;
        disconnect = disconnect;
      },
    );
    const injector = Injector.create({
      providers: [{ provide: ElementRef, useValue: new ElementRef(menu) }],
    });
    const directive = runInInjectionContext(injector, () => new ChartOverlayMenuFocusDirective());
    Object.assign(directive, { appChartOverlayMenuFocus: signal(enabled) });
    directive.ngAfterViewInit();
    let destroyed = false;
    const destroy = () => {
      if (!destroyed) injector.destroy();
      destroyed = true;
    };
    cleanup = () => {
      destroy();
      root.remove();
    };
    return {
      menu,
      filter,
      search,
      density,
      outside,
      disconnect,
      observe,
      destroy,
      resize(next: number) {
        height = next;
        resized();
      },
    };
  }

  it('reveals the nested search and its return button without scrolling the page', () => {
    const { menu, filter, search } = setup();
    filter.focus();
    expect(menu.scrollTop).toBe(0);
    search.focus({ preventScroll: true });
    expect(menu.scrollTop).toBe(80);
    expect(document.activeElement).toBe(search);
    menu.scrollTop = 500;
    filter.focus({ preventScroll: true });
    expect(menu.scrollTop).toBe(366);
    expect(document.activeElement).toBe(filter);
    expect(window.scrollY).toBe(0);
  });

  it('keeps the density select in view on shrink and leaves it in place on growth', () => {
    const { menu, density, outside, resize, observe } = setup();
    menu.scrollTop = 270;
    density.focus();
    resize(300);
    expect(menu.scrollTop).toBe(370);
    expect(observe).toHaveBeenCalledWith(menu);
    resize(480);
    expect(menu.scrollTop).toBe(370);
    outside.focus();
    resize(180);
    expect(menu.scrollTop).toBe(370);
    expect(document.activeElement).toBe(outside);
  });

  it('stops tracking on dismissal', () => {
    const { menu, search, disconnect, destroy } = setup();
    destroy();
    search.focus({ preventScroll: true });
    expect(menu.scrollTop).toBe(0);
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('leaves the original menu alone with readability off', () => {
    const { menu, search, observe, resize } = setup(false);
    search.focus({ preventScroll: true });
    resize(250);
    expect(observe).not.toHaveBeenCalled();
    expect(menu.scrollTop).toBe(0);
  });
});
