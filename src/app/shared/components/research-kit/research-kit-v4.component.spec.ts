import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { Subject, of, type Observable } from 'rxjs';

import { resolveJitResources } from '@shared/testing/jit-resources';

import {
  RkComboboxComponent,
  rkComboFilter,
  rkPositiveId,
  type RkComboResult,
  type RkComboSource,
} from './rk-combobox.component';
import { RkTimelineComponent, type RkTimelineActionEvent } from './rk-timeline.component';

const settle = () => new Promise((r) => setTimeout(r, 0));

const OPTIONS = [
  { id: 12, name: 'Compression breakout', detail: 'EURUSD H1 · Active' },
  { id: 31, name: 'London fade', detail: 'GBPUSD M15 · Paused' },
];

@Component({
  standalone: true,
  imports: [FormsModule, RkComboboxComponent],
  template: `
    <form>
      <rk-combobox
        label="Strategy"
        name="sid"
        testId="pk"
        [(ngModel)]="value"
        [source]="source"
        [permitted]="permitted()"
        [reloadKey]="key()"
      />
    </form>
  `,
})
class ComboHost {
  value = '';
  readonly permitted = signal(true);
  readonly key = signal<unknown>(1);
  loads = 0;
  answer: () => Observable<RkComboResult> = () => of({ status: 'ready', options: OPTIONS });
  readonly source: RkComboSource = {
    noun: 'strategy',
    plural: 'strategies',
    permission: 'strategies.read',
    why: 'it lists the strategies by name',
    load: () => {
      this.loads++;
      return this.answer();
    },
  };
}

function input(f: ComponentFixture<ComboHost>): HTMLInputElement {
  return (f.nativeElement as HTMLElement).querySelector('[data-testid="pk"]') as HTMLInputElement;
}

describe('Research kit v4', () => {
  beforeAll(async () => resolveJitResources());
  afterEach(() => TestBed.resetTestingModule());

  it('combobox pure rules: positive ids and every-word filtering', () => {
    expect(rkPositiveId(' #12 ')).toBe(12);
    expect(rkPositiveId('0')).toBeNull();
    expect(rkPositiveId('12a')).toBeNull();
    expect(rkComboFilter(OPTIONS, 'gbp fade').map((o) => o.id)).toEqual([31]);
    expect(rkComboFilter(OPTIONS, '')).toHaveLength(2);
  });

  it('combobox: reads lazily on focus, filters, picks with the keyboard, and the control holds the id as text', async () => {
    TestBed.configureTestingModule({ imports: [ComboHost] });
    const f = TestBed.createComponent(ComboHost);
    f.detectChanges();
    await settle();
    expect(f.componentInstance.loads).toBe(0);
    const box = input(f);
    expect(box.getAttribute('role')).toBe('combobox');
    box.dispatchEvent(new Event('focus'));
    f.detectChanges();
    await settle();
    expect(f.componentInstance.loads).toBe(1);
    box.value = 'london';
    box.dispatchEvent(new Event('input'));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('[role="option"]')).toHaveLength(1);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    f.detectChanges();
    await settle();
    expect(f.componentInstance.value).toBe('31');
    expect(el.querySelector('[data-testid="pk-note"]')!.textContent).toContain('London fade · #31');
    // A typed id is the value directly (the typed path always works).
    box.value = '99';
    box.dispatchEvent(new Event('input'));
    f.detectChanges();
    await settle();
    expect(f.componentInstance.value).toBe('99');
    expect(el.querySelector('[data-testid="pk-note"]')!.textContent).toContain(
      '#99 is not in the list read here',
    );
  });

  it('combobox: no permission names the key; a failure is a note with Retry, never an empty list; a new reloadKey re-reads', async () => {
    TestBed.configureTestingModule({ imports: [ComboHost] });
    const f = TestBed.createComponent(ComboHost);
    f.componentInstance.permitted.set(false);
    f.detectChanges();
    await settle();
    input(f).dispatchEvent(new Event('focus'));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="pk-note"]')!.textContent).toContain('strategies.read');
    expect(el.querySelector('[role="listbox"]')).toBeNull();
    expect(f.componentInstance.loads).toBe(0);

    f.componentInstance.permitted.set(true);
    const failing = new Subject<RkComboResult>();
    f.componentInstance.answer = () => failing;
    f.detectChanges();
    const combo = f.debugElement.query(By.directive(RkComboboxComponent))
      .componentInstance as RkComboboxComponent;
    combo.reload();
    failing.next({ status: 'error', message: 'engine busy' });
    f.detectChanges();
    expect(el.querySelector('[data-testid="pk-note"]')!.textContent).toContain('engine busy');
    expect(el.querySelector('[data-testid="pk-note"] button')!.textContent).toContain('Retry');
    expect(el.querySelector('[role="listbox"]')).toBeNull();

    f.componentInstance.answer = () => of({ status: 'ready', options: OPTIONS });
    combo.reload();
    f.detectChanges();
    const before = f.componentInstance.loads;
    f.componentInstance.key.set(2);
    f.detectChanges();
    await settle();
    input(f).dispatchEvent(new Event('focus'));
    f.detectChanges();
    await settle();
    expect(f.componentInstance.loads).toBe(before + 1);
  });

  it('timeline: entry action buttons report the entry and action; the selected entry is current', async () => {
    TestBed.configureTestingModule({
      imports: [RkTimelineComponent],
      providers: [provideRouter([])],
    });
    const f = TestBed.createComponent(RkTimelineComponent);
    f.componentRef.setInput('items', [
      {
        id: 1,
        at: '2026-12-20T08:00:00Z',
        title: 'Objection #8',
        selected: true,
        actions: [{ id: 'inspect', label: 'Inspect', testId: 'tl-inspect-1' }],
      },
      { id: 2, at: null, title: 'Resolution #61' },
    ]);
    let got: RkTimelineActionEvent | null = null;
    f.componentInstance.action.subscribe((e) => (got = e));
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    const items = el.querySelectorAll('li.it');
    expect(items[0].getAttribute('aria-current')).toBe('true');
    expect(items[1].getAttribute('aria-current')).toBeNull();
    const btn = el.querySelector('[data-testid="tl-inspect-1"]') as HTMLButtonElement;
    expect(btn.textContent).toContain('Inspect');
    btn.click();
    expect(got!.action.id).toBe('inspect');
    expect(got!.item.id).toBe(1);
  });
});
