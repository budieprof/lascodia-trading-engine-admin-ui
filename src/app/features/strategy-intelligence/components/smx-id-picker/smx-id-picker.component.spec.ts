import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { SmxIdPickerComponent } from './smx-id-picker.component';

const API = 'http://test/api/v1/lascodia-trading-engine';

@Component({
  standalone: true,
  imports: [FormsModule, SmxIdPickerComponent],
  template: `
    <form>
      <app-smx-id-picker kind="strategy" label="Strategy" name="sid" [(ngModel)]="value" testId="pk" />
    </form>
  `,
})
class HostComponent {
  value = '';
}

const strategies = (rows: { id: number; name: string }[]) => ({
  status: true,
  responseCode: '00',
  data: { data: rows.map((r) => ({ ...r, symbol: 'EURUSD', timeframe: 'H1', status: 'Active' })), pager: {} },
});

describe('app-smx-id-picker — the kit rk-combobox over the SMX list reads, the typed id always working', () => {
  beforeAll(async () => resolveJitResources());
  let f: ComponentFixture<HostComponent> | null = null;
  let http: HttpTestingController | null = null;
  afterEach(() => {
    vi.useRealTimers();
    http?.verify();
    f?.destroy();
    f = null;
    TestBed.resetTestingModule();
  });

  async function render(...permissions: string[]): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        provideAuthWithPermissions(...permissions),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    f = TestBed.createComponent(HostComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }
  const box = (el: HTMLElement) => el.querySelector('[data-testid="pk"]') as HTMLInputElement;
  const type = (el: HTMLElement, v: string) => {
    box(el).value = v;
    box(el).dispatchEvent(new Event('input'));
  };

  it('is a labelled combobox; typing an id sets the value without any read', async () => {
    const el = await render('strategies.read');
    const input = box(el);
    // A thin wrapper since kit v4: the combobox is the kit's.
    expect(el.querySelector('rk-combobox')).not.toBeNull();
    expect(input.getAttribute('role')).toBe('combobox');
    expect(el.querySelector(`label[for="${input.id}"]`)!.textContent).toBe('Strategy');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    type(el, '42');
    f!.detectChanges();
    expect(f!.componentInstance.value).toBe('42');
    http!.expectNone(`${API}/strategy/list`);
  });

  it('focus reads the newest strategies; a name search is the engine’s (debounced); a pick sets the id and shows the name', async () => {
    const el = await render('strategies.read');
    vi.useFakeTimers();
    box(el).dispatchEvent(new Event('focus'));
    f!.detectChanges();
    http!.expectOne(`${API}/strategy/list`).flush(strategies([{ id: 42, name: 'EURUSD breakout' }, { id: 41, name: 'Gold carry' }]));
    f!.detectChanges();
    expect(box(el).getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelectorAll('[role="option"]').length).toBe(2);
    type(el, 'gold');
    f!.detectChanges();
    http!.expectNone(`${API}/strategy/list`);
    vi.advanceTimersByTime(260);
    const search = http!.expectOne(`${API}/strategy/list`);
    expect(search.request.body.filter).toEqual({ search: 'gold' });
    search.flush(strategies([{ id: 41, name: 'Gold carry' }]));
    f!.detectChanges();
    box(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    f!.detectChanges();
    expect(box(el).getAttribute('aria-activedescendant')).toContain('-0');
    box(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    f!.detectChanges();
    vi.useRealTimers();
    await f!.whenStable();
    expect(f!.componentInstance.value).toBe('41');
    expect(box(el).value).toBe('41');
    expect(el.querySelector('[data-testid="pk-note"]')!.textContent).toContain('Gold carry · #41');
    expect(box(el).getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape closes the list only (it does not reach a drawer or dialog around the form)', async () => {
    const el = await render('strategies.read');
    box(el).dispatchEvent(new Event('focus'));
    f!.detectChanges();
    http!.expectOne(`${API}/strategy/list`).flush(strategies([{ id: 42, name: 'EURUSD breakout' }]));
    f!.detectChanges();
    const outer = vi.fn();
    el.addEventListener('keydown', outer);
    box(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    f!.detectChanges();
    expect(box(el).getAttribute('aria-expanded')).toBe('false');
    expect(outer).not.toHaveBeenCalled();
  });

  it('without strategies.read: no read, the note names the key and the box stays a typed-id box', async () => {
    const el = await render();
    box(el).dispatchEvent(new Event('focus'));
    f!.detectChanges();
    http!.expectNone(`${API}/strategy/list`);
    expect(el.querySelector('[data-testid="pk-note"]')!.textContent).toContain('strategies.read');
    expect(el.querySelector('[role="listbox"]')).toBeNull();
    type(el, '7');
    f!.detectChanges();
    expect(f!.componentInstance.value).toBe('7');
  });

  it('a failed read is said with Retry, never as an empty list; Retry reads again', async () => {
    const el = await render('strategies.read');
    box(el).dispatchEvent(new Event('focus'));
    f!.detectChanges();
    http!.expectOne(`${API}/strategy/list`).flush('boom', { status: 500, statusText: 'Server Error' });
    f!.detectChanges();
    const note = el.querySelector('[data-testid="pk-note"]')!;
    expect(note.textContent).toContain('type the id instead');
    expect(el.querySelector('[role="listbox"]')).toBeNull();
    (note.querySelector('button') as HTMLButtonElement).click();
    f!.detectChanges();
    http!.expectOne(`${API}/strategy/list`).flush(strategies([]));
    f!.detectChanges();
    expect(el.textContent).toContain('No strategies you can see.');
  });
});
