import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { ChartBottomBarComponent } from './chart-bottom-bar.component';

const PRESETS = [
  { id: '1D', title: '1 day in 1 minute intervals' },
  { id: '5D', title: '5 days in 5 minute intervals' },
  { id: 'All', title: 'All data in 1 month intervals' },
];
const ZONES = [
  { id: 'UTC', label: 'UTC' },
  { id: 'America/New_York', label: 'New York' },
];

describe('ChartBottomBarComponent', () => {
  let fixture: ComponentFixture<ChartBottomBarComponent>;
  let bar: ChartBottomBarComponent;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const buttons = (sel = 'button'): HTMLButtonElement[] =>
    [...el().querySelectorAll(sel)] as HTMLButtonElement[];
  const byText = (text: string, sel = 'button'): HTMLButtonElement =>
    buttons(sel).find((b) => b.textContent!.replace(/\s+/g, ' ').trim() === text)!;
  const spy = <T>(out: { subscribe(fn: (v: T) => void): unknown }) => {
    const fn = vi.fn();
    out.subscribe(fn);
    return fn;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ChartBottomBarComponent] });
    fixture = TestBed.createComponent(ChartBottomBarComponent);
    bar = fixture.componentInstance;
    const state = {
      presets: PRESETS,
      barCount: 1501,
      clock: '16:32:43',
      zone: 'UTC',
      timezone: 'UTC',
      timezones: ZONES,
      scaleMode: 'normal',
      autoScaleOn: true,
      dockTab: null,
      hasStrategy: false,
      menu: null,
    };
    for (const [key, value] of Object.entries(state)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  });

  const set = (key: string, value: unknown): void => {
    fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };

  it('adds a three-way fit selector only for an enabled page without switching scale mode or resetting', () => {
    const change = spy(bar.fitChange);
    const reset = spy(bar.autoScale);
    const scale = spy(bar.scaleModeChange);
    expect(el().querySelector('[data-testid="chart-fit"]')).toBeNull();
    set('fitMode', 'orders');
    const control = el().querySelector<HTMLSelectElement>('[data-testid="chart-fit"]')!;
    expect(control.value).toBe('orders');
    expect([...control.options].map((option) => option.value)).toEqual([
      'candles',
      'orders',
      'all',
    ]);
    control.value = 'candles';
    control.dispatchEvent(new Event('change'));
    expect(change).toHaveBeenCalledExactlyOnceWith('candles');
    expect(reset).not.toHaveBeenCalled();
    expect(scale).not.toHaveBeenCalled();
  });

  it('shows the page’s values: bars loaded and the clock on the chart’s zone', () => {
    expect(el().querySelector('.bb-status')!.textContent!.trim()).toBe('1501 bars');
    expect(el().querySelector('.bb-clock')!.textContent!.replace(/\s+/g, ' ').trim()).toBe(
      '16:32:43 UTC',
    );
  });

  it('a preset asks the page for its range', () => {
    const range = spy(bar.range);
    byText('5D').click();
    expect(range).toHaveBeenCalledWith('5D');
  });

  it('the Range button hands the page its click, and its menu picks a preset', () => {
    const toggle = spy(bar.menuToggle);
    const range = spy(bar.range);
    el().querySelector<HTMLButtonElement>('.bb-range-btn')!.click();
    expect(toggle).toHaveBeenCalledWith({ menu: 'range', event: expect.any(MouseEvent) });
    expect(el().querySelector('.bb-menu')).toBeNull(); // the page decides what is open

    set('menu', 'range');
    const items = buttons('.bb-menu .bb-menu-item');
    expect(items.map((b) => b.querySelector('b')!.textContent)).toEqual(['1D', '5D', 'All']);
    expect(items[2].textContent).toContain('All data in 1 month intervals');
    items[2].click();
    expect(range).toHaveBeenCalledWith('All');
  });

  it('the clock opens the zones, the chart’s own marked, and a pick goes to the page', () => {
    const toggle = spy(bar.menuToggle);
    const zone = spy(bar.timezoneChange);
    el().querySelector<HTMLButtonElement>('.bb-clock')!.click();
    expect(toggle).toHaveBeenCalledWith({ menu: 'tz', event: expect.any(MouseEvent) });

    set('menu', 'tz');
    const items = buttons('.bb-menu-tz .bb-menu-item');
    expect(items.map((b) => b.classList.contains('selected'))).toEqual([true, false]);
    items[1].click();
    expect(zone).toHaveBeenCalledWith('America/New_York');
  });

  it('lets Tab leave a menu and dismisses it once on Escape, restoring the trigger', () => {
    const dismiss = spy(bar.menuDismiss);
    const trigger = el().querySelector<HTMLButtonElement>('.bb-range-btn')!;
    trigger.focus();
    set('menu', 'range');
    const item = buttons('.bb-menu .bb-menu-item')[0];
    item.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    item.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dismiss).toHaveBeenCalledTimes(1);
    set('menu', null);
    expect(document.activeElement).toBe(trigger);
  });

  it('a click inside an open menu stays in it (the page closes menus on a document click)', () => {
    set('menu', 'tz');
    const reached = vi.fn();
    document.addEventListener('click', reached);
    buttons('.bb-menu-tz .bb-menu-item')[0].click();
    expect(reached).not.toHaveBeenCalled();
    byText('Pine Editor').click(); // any other click does reach it
    document.removeEventListener('click', reached);
    expect(reached).toHaveBeenCalledTimes(1);
  });

  it('the dock’s tabs: each asks for its panel, the open one is marked', () => {
    const editor = spy(bar.editor);
    const tester = spy(bar.tester);
    byText('Pine Editor').click();
    byText('Strategy Tester').click();
    expect(editor).toHaveBeenCalledTimes(1);
    expect(tester).toHaveBeenCalledTimes(1);
    expect(byText('Strategy Tester').title).toBe('Add a strategy to the chart to test it');

    set('dockTab', 'tester');
    set('hasStrategy', true);
    expect(byText('Strategy Tester').classList.contains('active')).toBe(true);
    expect(byText('Pine Editor').classList.contains('active')).toBe(false);
    expect(byText('Strategy Tester').title).toBe('Strategy Tester');
  });

  it('the scale buttons toggle their mode, and auto fits the price scale', () => {
    const mode = spy(bar.scaleModeChange);
    const auto = spy(bar.autoScale);
    byText('%').click();
    byText('log').click();
    expect(mode.mock.calls).toEqual([['percent'], ['log']]);
    expect(byText('auto').classList.contains('on')).toBe(true);

    set('scaleMode', 'log');
    expect(byText('log').classList.contains('on')).toBe(true);
    byText('log').click();
    byText('auto').click();
    expect(mode).toHaveBeenLastCalledWith('normal');
    expect(auto).toHaveBeenCalledTimes(1);
  });

  it('auto is lit by the chart’s real autoscale, whatever the mode (CC-19)', () => {
    set('scaleMode', 'log');
    expect(byText('auto').classList.contains('on')).toBe(true);
    // The operator dragged the price scale: the chart reports autoscale off.
    set('autoScaleOn', false);
    expect(byText('auto').classList.contains('on')).toBe(false);
    expect(byText('log').classList.contains('on')).toBe(true);
    set('scaleMode', 'normal');
    expect(byText('auto').classList.contains('on')).toBe(false);
  });

  it('go to date hands the page the day picked', () => {
    const go = spy(bar.goToDate);
    const input = el().querySelector<HTMLInputElement>('.bb-goto input[type="date"]')!;
    input.value = '2026-10-02';
    input.dispatchEvent(new Event('change'));
    expect(go).toHaveBeenCalledWith('2026-10-02');
  });
});
