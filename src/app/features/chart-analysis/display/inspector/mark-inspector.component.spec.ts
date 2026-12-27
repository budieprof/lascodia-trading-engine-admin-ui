import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkInspectorComponent } from './mark-inspector.component';
import type { InspectorPage, InspectorRow } from './inspector-model';

const row: InspectorRow = {
  id: 'entry:2',
  recordId: '2',
  badge: 'Tester · backtest',
  summary: 'EURUSD · Sell 0.1 lots · entry',
  fields: [{ name: 'Entry', value: '1.14000 · 2026-10-07 12:30:00 UTC' }],
  strategyId: 1208,
  tester: { scriptKey: 'K', tradeIndex: 0 },
};
const page: InspectorPage = { total: 1, index: 0, start: 0, lastPage: 0, rows: [row] };
function setup(pinned = true, model = page, grants = ['strategies.read']) {
  TestBed.configureTestingModule({
    imports: [MarkInspectorComponent],
    providers: [provideAuthWithPermissions(...grants)],
  });
  const fixture = TestBed.createComponent(MarkInspectorComponent);
  fixture.componentRef.setInput('page', model);
  fixture.componentRef.setInput('box', { x: 10, y: 20, width: 340, height: 390 });
  fixture.componentRef.setInput('pinned', pinned);
  fixture.componentRef.setInput('filtered', true);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const buttons = () => [...root.querySelectorAll('button')];
  const button = (text: string) => buttons().find((b) => b.textContent?.trim() === text)!;
  return { fixture, root, inspector: fixture.componentInstance, button, buttons };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('MarkInspectorComponent', () => {
  it('shows the same fill on hover without taking focus or offering any action', () => {
    const active = document.activeElement;
    const { root } = setup(false);
    expect(root.querySelector('[role=tooltip]')?.textContent).toContain('1.14000');
    expect(root.querySelector('button')).toBeNull();
    expect(document.activeElement).toBe(active);
  });

  it('inspects just the focused cluster member with Shift+Enter, once per press', () => {
    const second = { ...row, id: 'entry:3', recordId: '3' };
    const { fixture, inspector, button } = setup(true, { ...page, rows: [row, second], total: 2 });
    const inspect = vi.fn();
    inspector.inspect.subscribe(inspect);
    expect(button('Focus #3').hasAttribute('aria-keyshortcuts')).toBe(false);
    fixture.componentRef.setInput('canInspect', (id: string) => id === second.id);
    fixture.detectChanges();
    expect(button('Focus #2').hasAttribute('aria-keyshortcuts')).toBe(false);
    const focus = button('Focus #3');
    expect(focus.getAttribute('aria-keyshortcuts')).toBe('Shift+Enter');
    focus.focus();
    const press = (target: HTMLElement, repeat = false) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          shiftKey: true,
          repeat,
          bubbles: true,
          cancelable: true,
        }),
      );
    expect(press(focus)).toBe(false);
    press(focus, true);
    press(button('Focus #2'));
    expect(inspect.mock.calls).toEqual([[second.id]]);
  });

  it('refuses keyboard, clipboard and button actions after the rendered page has expired', () => {
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const rendered = { ...page, total: 60, lastPage: 1 };
    const { fixture, inspector, button, buttons } = setup(true, rendered);
    const called = vi.fn();
    inspector.isolate.subscribe(called);
    inspector.showAll.subscribe(called);
    inspector.tradeDetail.subscribe(called);
    inspector.focusMark.subscribe(called);
    inspector.inspect.subscribe(called);
    inspector.replayTrade.subscribe(called);
    inspector.changePage.subscribe(called);
    const current = vi.fn(() => false);
    fixture.componentRef.setInput('currentPage', current);
    fixture.componentRef.setInput('canInspect', () => true);
    fixture.componentRef.setInput('canReplay', () => true);
    fixture.detectChanges();
    for (const control of buttons()) if (control.textContent?.trim() !== 'Close') control.click();
    button('Focus #2').dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(current).toHaveBeenCalledWith(rendered);
    expect(called).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
  });

  it('offers replay only on eligible pinned rows and emits the exact mark id', () => {
    const { fixture, inspector, button } = setup();
    const replay = vi.fn();
    inspector.replayTrade.subscribe(replay);
    expect(button('Replay this trade')).toBeUndefined();
    fixture.componentRef.setInput('canReplay', (id: string) => id === row.id);
    fixture.detectChanges();
    button('Replay this trade').click();
    expect(replay).toHaveBeenCalledWith(row.id);
    fixture.componentRef.setInput('pinned', false);
    fixture.detectChanges();
    expect(button('Replay this trade')).toBeUndefined();
  });

  it('offers only local actions and stops pointer, click and double-click events at the chart boundary', () => {
    const { root, inspector, button, buttons } = setup();
    const leaked = vi.fn();
    const isolate = vi.fn(),
      detail = vi.fn(),
      all = vi.fn();
    inspector.isolate.subscribe(isolate);
    inspector.tradeDetail.subscribe(detail);
    inspector.showAll.subscribe(all);
    const events = [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'mousedown',
      'mouseup',
      'touchstart',
      'touchmove',
      'touchend',
      'touchcancel',
      'click',
      'dblclick',
      'wheel',
    ];
    for (const name of events) {
      root.parentElement!.addEventListener(name, leaked);
      const event = new Event(name, { bubbles: true, cancelable: true });
      root.querySelector('article')!.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(buttons().map((b) => b.textContent?.trim())).toEqual([
      'Close',
      'Only this strategy',
      'Show all',
      'Open in trade detail',
      'Copy ID',
    ]);
    button('Only this strategy').click();
    button('Show all').click();
    button('Open in trade detail').click();
    expect(isolate).toHaveBeenCalledExactlyOnceWith(1208);
    expect(detail).toHaveBeenCalledExactlyOnceWith(row.tester);
    expect(all).toHaveBeenCalledOnce();
    expect(leaked).not.toHaveBeenCalled();
    for (const name of events) root.parentElement!.removeEventListener(name, leaked);
  });

  it('hides strategy details and isolation if permission has gone since selection', () => {
    const rows = [{ ...row, fields: [{ name: 'Strategy', value: 'Private #1208' }] }];
    const { root, button } = setup(true, { ...page, rows }, []);
    expect(root.textContent).toContain('Hidden · needs strategies.read');
    expect(root.textContent).not.toContain('Private');
    expect(button('Only this strategy')).toBeUndefined();
  });

  it('leaves Tab free and returns focus to the chart on Escape', () => {
    vi.useFakeTimers();
    const chart = document.createElement('div');
    chart.tabIndex = 0;
    document.body.append(chart);
    try {
      chart.focus();
      const { fixture, inspector, button } = setup();
      const dismiss = vi.fn();
      inspector.dismiss.subscribe(dismiss);
      vi.advanceTimersByTime(1);
      const close = button('Close');
      expect(document.activeElement).toBe(close);
      const press = (key: string) =>
        close.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      expect(press('Tab')).toBe(true);
      expect(press('Escape')).toBe(false);
      expect(dismiss).toHaveBeenCalledOnce();
      fixture.destroy();
      expect(document.activeElement).toBe(chart);
    } finally {
      chart.remove();
    }
  });

  it.each([
    [324, 290, 'rows'],
    [170, 120, 'body'],
    [230, 82, 'dialog'],
  ] as const)(
    'returns to the top of the %s × %s inspector on paging or focus',
    (width, height, area) => {
      const { fixture, root, button } = setup(true, { ...page, total: 60, lastPage: 1 });
      fixture.componentRef.setInput('box', { width, height, x: 0, y: 0 });
      fixture.detectChanges();
      const dialog = root.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(dialog.dataset['scroll']).toBe(area);
      const scroll = area === 'dialog' ? dialog : dialog.querySelector<HTMLElement>('.' + area)!;
      for (const action of ['Show all 60', 'Focus #2']) {
        scroll.scrollTop = 80;
        button(action).click();
        expect(scroll.scrollTop).toBe(0);
        expect(document.activeElement).toBe(button('Close'));
      }
    },
  );

  it('lets a cluster member take focus and requests the remaining rows without rendering more than 50', () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({
      ...row,
      id: 'm' + i,
      recordId: String(i),
    }));
    const { inspector, root, button } = setup(true, { ...page, total: 60, lastPage: 1, rows });
    const focus = vi.fn(),
      more = vi.fn();
    inspector.focusMark.subscribe(focus);
    inspector.changePage.subscribe(more);
    expect(root.querySelectorAll('article')).toHaveLength(50);
    button('Focus #17').click();
    button('Show all 60').click();
    expect(focus).toHaveBeenCalledExactlyOnceWith('m17');
    expect(more).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('never announces a previous page’s clipboard result after the pin changes', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { fixture, root, button } = setup();
    button('Copy ID').click();
    fixture.componentRef.setInput('page', {
      ...page,
      rows: [{ ...row, id: 'entry:3', recordId: '3' }],
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(writeText.mock.calls).toEqual([['2']]);
    expect(root.querySelector('[role=status]')?.textContent).toBe('');
  });

  it('copies just the record id and leaves the id readable on clipboard failure', async () => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('denied'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { fixture, root, button } = setup();
    for (const text of ['Copied ID 2', 'Copy unavailable. ID 2']) {
      button('Copy ID').click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(root.querySelector('[role=status]')?.textContent).toContain(text);
    }
    expect(writeText.mock.calls).toEqual([['2'], ['2']]);
  });
});
