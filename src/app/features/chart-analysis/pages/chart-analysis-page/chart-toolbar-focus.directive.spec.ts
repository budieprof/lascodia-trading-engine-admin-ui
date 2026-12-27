import { ElementRef, Injector, runInInjectionContext, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChartToolbarFocusDirective } from './chart-toolbar-focus.directive';

describe('C11 toolbar focus when More folds and unfolds', () => {
  let cleanup: () => void;
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function setup(enabled = true) {
    const root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = `
      <header class="toolbar">
        <button class="tb-btn">Interval</button>
        <button class="tb-btn tb-wide" data-tb-action="zoom-in">Zoom in</button>
        <button class="tb-btn tb-wide" data-tb-action="settings">Chart settings</button>
        <div class="tb-more-anchor">
          <button class="tb-more" aria-expanded="false">More</button>
          <div role="menu">
            <button role="menuitem">Chart commands</button>
            <button role="menuitem" data-tb-action="zoom-in">Zoom in</button>
          </div>
        </div>
      </header>
      <button>Outside</button>`;
    const toolbar = root.querySelector('header')!;
    const [interval, zoom, settings, more, commands, item, outside] =
      root.querySelectorAll('button');
    let narrow = false;
    // CSS can fold the focused button before or after the browser sends focusout.
    for (const el of [toolbar, ...toolbar.querySelectorAll('button')]) {
      vi.spyOn(el, 'getClientRects').mockImplementation(() => {
        const visible = el.closest('.tb-more-anchor') ? narrow : !el.matches('.tb-wide') || !narrow;
        return (visible ? [new DOMRect(0, 0, 34, 34)] : []) as unknown as DOMRectList;
      });
    }
    const observe = vi.fn();
    const disconnect = vi.fn();
    let resize: () => void = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resize = cb;
        }
        observe = observe;
        disconnect = disconnect;
      },
    );
    const injector = Injector.create({
      providers: [{ provide: ElementRef, useValue: new ElementRef(toolbar) }],
    });
    const focus = runInInjectionContext(injector, () => new ChartToolbarFocusDirective());
    Object.assign(focus, { appChartToolbarFocus: signal(enabled) });
    const closed = vi.fn(() => more.setAttribute('aria-expanded', 'false'));
    focus.moreHidden.subscribe(closed);
    const clicked = vi.fn();
    toolbar.addEventListener('click', clicked);
    focus.ngAfterViewInit();
    resize();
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
      focus,
      toolbar,
      interval,
      zoom,
      settings,
      more,
      commands,
      item,
      outside,
      clicked,
      closed,
      observe,
      disconnect,
      destroy,
      fold(value: boolean, beforeResize?: () => void) {
        narrow = value;
        beforeResize?.();
        resize();
      },
    };
  }

  it.each([true, false])('follows a folded action in both directions, early blur %s', (early) => {
    const s = setup();
    s.zoom.focus();
    s.fold(true, () => {
      if (early) s.zoom.blur();
    });
    expect(document.activeElement).toBe(s.more);
    s.fold(false, () => {
      if (early) s.more.blur();
    });
    expect(document.activeElement).toBe(s.zoom);
    expect(s.clicked).not.toHaveBeenCalled();
    expect(s.closed).not.toHaveBeenCalled();
  });

  it('closes a hidden More menu and focuses the wide equivalent without activating it', () => {
    const s = setup();
    s.fold(true);
    s.more.setAttribute('aria-expanded', 'true');
    s.item.focus();
    s.fold(false, () => s.item.blur());
    expect(document.activeElement).toBe(s.zoom);
    s.fold(false);
    expect(s.closed).toHaveBeenCalledOnce();
    expect(s.clicked).not.toHaveBeenCalled();
  });

  it('uses Chart settings for More itself, commands without a peer or a disabled peer', () => {
    const s = setup();
    s.zoom.disabled = true;
    for (const button of [s.more, s.commands, s.item]) {
      s.fold(true);
      button.focus();
      s.fold(false);
      expect(document.activeElement).toBe(s.settings);
    }
    expect(s.clicked).not.toHaveBeenCalled();
  });

  it('dismisses the hidden menu without stealing focus after Tab leaves it', () => {
    const s = setup();
    s.fold(true);
    s.more.setAttribute('aria-expanded', 'true');
    s.item.focus();
    s.outside.focus();
    s.fold(false);
    expect(s.closed).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(s.outside);
    s.interval.focus();
    s.fold(true);
    expect(document.activeElement).toBe(s.interval);
  });

  it('leaves an intentional blur alone and stops tracking the toolbar on destroy', () => {
    const s = setup();
    expect(s.observe).toHaveBeenCalledWith(s.toolbar);
    s.zoom.focus();
    s.zoom.blur();
    s.fold(true);
    expect(document.activeElement).toBe(document.body);
    s.destroy();
    expect(s.disconnect).toHaveBeenCalledOnce();
  });

  it('does not install a resize observer or change keyboard focus with the flag off', () => {
    const s = setup(false);
    s.zoom.focus();
    s.fold(true);
    expect(s.observe).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(s.zoom);
    expect(s.closed).not.toHaveBeenCalled();
  });

  it('fits pickers below the wrapped toolbar and releases their insets when it unfolds', () => {
    const s = setup();
    s.toolbar.style.flexWrap = 'nowrap';
    s.fold(true);
    expect(s.focus.pickerStyles()).toBeNull();
    s.interval.focus();
    s.toolbar.style.flexWrap = 'wrap';
    s.fold(true);
    expect(s.focus.pickerStyles()).toMatchObject({
      left: '4px',
      right: '4px',
      'max-width': 'calc(100% - 8px)',
      'max-height': 'min(480px, 58dvh)',
    });
    s.toolbar.style.flexWrap = 'nowrap';
    s.fold(true);
    expect(s.focus.pickerStyles()).toBeNull();
    expect(document.activeElement).toBe(s.interval);
    expect(s.closed).not.toHaveBeenCalled();
  });

  it('keeps the original picker positioning when the flag is off', () => {
    const s = setup(false);
    s.toolbar.style.flexWrap = 'wrap';
    s.fold(true);
    expect(s.focus.pickerStyles()).toBeNull();
  });
});
