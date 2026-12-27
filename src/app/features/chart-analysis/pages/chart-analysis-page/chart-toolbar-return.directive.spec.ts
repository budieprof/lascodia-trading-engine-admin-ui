import { ElementRef, Injector, runInInjectionContext, signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChartToolbarReturnDirective } from './chart-toolbar-return.directive';

describe('C11 focus return after resizing with a dialog open', () => {
  const page = document.createElement('div');
  afterEach(() => page.remove());

  function setup() {
    page.className = 'chart-page';
    page.innerHTML = `
      <header class="toolbar">
        <button class="tb-wide" data-tb-action="history">History</button>
        <button class="tb-wide" data-tb-action="settings">Settings</button>
        <button class="tb-more">More</button>
        <button class="tb-wide" data-tb-action="compare">Compare</button>
      </header>
      <button>Chart</button>
      <div role="dialog"><button>Step</button></div>`;
    document.body.appendChild(page);
    const [history, settings, more, compare, chart, step] = page.querySelectorAll('button');
    const panel = page.querySelector('[role="dialog"]')!;
    const clicked = vi.fn();
    page.querySelector('header')!.addEventListener('click', clicked);
    for (const button of [more, settings, history, compare]) {
      vi.spyOn(button, 'getClientRects').mockImplementation(
        () => (button.hidden ? [] : [new DOMRect(0, 0, 34, 34)]) as unknown as DOMRectList,
      );
    }
    function open(from: HTMLButtonElement, action: 'history' | 'settings' | 'compare' | null) {
      from.focus();
      const injector = Injector.create({
        providers: [{ provide: ElementRef, useValue: new ElementRef(panel) }],
      });
      const directive = runInInjectionContext(injector, () => new ChartToolbarReturnDirective());
      Object.assign(directive, { appChartToolbarReturn: signal(action) });
      directive.ngOnInit();
      step.focus();
      return async () => {
        injector.destroy();
        panel.remove();
        await Promise.resolve();
      };
    }
    return { history, settings, more, compare, chart, step, clicked, open };
  }

  it('returns from history to More when the wide trigger was folded away', async () => {
    const s = setup();
    const close = s.open(s.history, 'history');
    s.history.hidden = true;
    expect(document.activeElement).toBe(s.step);
    await close();
    expect(document.activeElement).toBe(s.more);
    expect(s.clicked).not.toHaveBeenCalled();
  });

  it.each(['history', 'settings', 'compare'] as const)(
    'returns to %s after More has disappeared',
    async (key) => {
      const s = setup();
      const close = s.open(s.more, key);
      s.more.hidden = true;
      await close();
      expect(document.activeElement).toBe(s[key]);
      expect(s.clicked).not.toHaveBeenCalled();
    },
  );

  it('never takes focus from the chart or another control on close', async () => {
    const s = setup();
    const close = s.open(s.more, 'history');
    s.more.hidden = true;
    s.chart.focus();
    await close();
    expect(document.activeElement).toBe(s.chart);
  });

  it('does not redirect a palette or history opened from outside the toolbar', async () => {
    const s = setup();
    const close = s.open(s.chart, 'history');
    s.chart.hidden = true;
    await close();
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves return focus to the original dialog with the flag off', async () => {
    const s = setup();
    const close = s.open(s.history, null);
    s.history.hidden = true;
    await close();
    expect(document.activeElement).toBe(document.body);
  });
});
