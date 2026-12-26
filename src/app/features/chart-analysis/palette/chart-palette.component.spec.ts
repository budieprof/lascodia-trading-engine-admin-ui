import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';

import { ChartPaletteComponent } from './chart-palette.component';
import type { PaletteAction } from './chart-palette';

const action = (title: string, confirm = false): PaletteAction => ({
  id: title,
  title,
  detail: '',
  keywords: '',
  commandId: 'chart.x',
  args: {},
  confirm,
});

function render(actions: PaletteAction[], enabled = false) {
  TestBed.configureTestingModule({ imports: [ChartPaletteComponent] });
  const fixture = TestBed.createComponent(ChartPaletteComponent);
  const cmp = fixture.componentInstance;
  (cmp as any).actions = signal(actions);
  (cmp as any).recent = signal([]);
  (cmp as any).readability = signal(enabled);
  const run = vi.fn();
  cmp.run.subscribe(run);
  fixture.detectChanges();
  return { fixture, cmp, run, host: fixture.nativeElement as HTMLElement };
}

const key = (k: string) => new KeyboardEvent('keydown', { key: k });

describe('ChartPaletteComponent (CC-I11)', () => {
  it('keeps shortcut help out of the legacy palette', () => {
    const { host, cmp, fixture } = render([action('Take a snapshot')]);
    cmp.toggleShortcuts();
    fixture.detectChanges();
    expect(host.querySelector('.cp-hint button, #cp-shortcuts')).toBeNull();
    expect(host.querySelector('[role="combobox"]')).not.toBeNull();
    expect(host.querySelector('.cp-hint')?.textContent).toBe(
      '↑ ↓ to choose · Enter to run · Esc to close',
    );
  });

  it('filters shortcuts without running a command or losing the command selection', () => {
    const first = action('Volume: on');
    const second = action('Volume: off');
    const { host, fixture, cmp, run } = render([first, second], true);
    const input = host.querySelector('input')!;
    const toggle = host.querySelector('button')!;
    const pageKey = vi.fn();
    host.addEventListener('keydown', pageKey);
    const press = (key: string, target: HTMLElement = input, options: KeyboardEventInit = {}) => {
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }),
      );
      fixture.detectChanges();
    };
    cmp.onQuery('volume');
    press('ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe('cp-1');
    press('Enter', input, { isComposing: true });
    toggle.click();
    fixture.detectChanges();
    expect(input.getAttribute('role')).toBe('searchbox');
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    expect(host.querySelector('[role="option"]')).toBeNull();
    cmp.onQuery('trade inspector');
    press('Enter');
    expect(host.querySelectorAll('kbd')).toHaveLength(1);
    expect(host.querySelector('kbd')?.textContent).toBe('Shift+Enter');
    cmp.onQuery('zzz');
    press('ArrowDown');
    expect(host.querySelector('[role="status"]')?.textContent).toContain('No matching');
    press('Delete', toggle);
    press('k', toggle, { ctrlKey: true, shiftKey: true });
    expect(pageKey).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    toggle.click();
    fixture.detectChanges();
    expect(input.value).toBe('volume');
    expect(input.getAttribute('aria-activedescendant')).toBe('cp-1');
    press('Enter', input, { repeat: true });
    expect(run).not.toHaveBeenCalled();
    press('Enter');
    expect(run).toHaveBeenCalledExactlyOnceWith(second);
  });

  it('dismisses shortcut help once with Escape without reaching the chart', () => {
    const { host, fixture, cmp, run } = render([action('Remove all drawings', true)], true);
    const closed = vi.fn();
    cmp.closed.subscribe(closed);
    host.querySelector('button')!.click();
    fixture.detectChanges();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    host.querySelector('input')!.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(closed).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
  });

  it('filters as the operator types and runs the chosen entry with Enter', () => {
    const { fixture, cmp, run, host } = render([
      action('Timeframe: 1h'),
      action('Timeframe: 4h'),
      action('Style: Renko'),
    ]);
    cmp.onQuery('timeframe');
    fixture.detectChanges();
    expect([...host.querySelectorAll('.cp-title')].map((e) => e.textContent)).toEqual([
      'Timeframe: 1h',
      'Timeframe: 4h',
    ]);
    cmp.onKey(key('ArrowDown'));
    cmp.onKey(key('Enter'));
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ title: 'Timeframe: 4h' }));
  });

  it('says when nothing matches, and marks entries that ask first', () => {
    const { fixture, cmp, host } = render([action('Remove all drawings', true)]);
    fixture.detectChanges();
    expect(host.querySelector('.cp-warn')?.textContent).toContain('asks first');
    cmp.onQuery('zzz');
    fixture.detectChanges();
    expect(host.querySelector('.cp-empty')?.textContent).toContain('No chart command matches');
  });
});
