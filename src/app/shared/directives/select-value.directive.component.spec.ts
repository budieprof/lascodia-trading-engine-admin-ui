import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { SelectValueDirective } from './select-value.directive';

@Component({
  selector: 'app-select-value-host',
  imports: [SelectValueDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <select [appSelectValue]="value()" (change)="pick($any($event.target).value)">
      @if (placeholder()) {
        <option value="">Choose…</option>
      }
      <optgroup label="Group">
        @for (o of options(); track o) {
          <option [value]="o">{{ o }} min</option>
        }
      </optgroup>
    </select>
  `,
})
class HostComponent {
  readonly value = signal<string | number | null>(5);
  readonly options = signal<(string | number)[]>([1, 5, 15]);
  readonly placeholder = signal(false);
  readonly accept = signal(true);
  picks: string[] = [];
  pick(v: string): void {
    this.picks.push(v);
    if (this.accept()) this.value.set(v);
  }
}

describe('SelectValueDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  let cmp: HostComponent;
  const box = () => (fixture.nativeElement as HTMLElement).querySelector('select')!;
  const shown = () => box().selectedOptions[0]?.textContent?.trim() ?? null;
  const pick = (v: string) => {
    box().value = v;
    box().dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    cmp = fixture.componentInstance;
  });

  it('shows the value in use at first render, not the first option', () => {
    fixture.detectChanges();
    expect(shown()).toBe('5 min');
    expect(box().options.length).toBe(3);
  });

  it('follows the value, and options that arrive, are reordered or go', () => {
    cmp.options.set([]);
    fixture.detectChanges();
    expect(shown()).toBe('5');
    cmp.options.set([1, 5, 15]);
    fixture.detectChanges();
    expect(shown()).toBe('5 min');
    expect(box().options.length).toBe(3);
    cmp.options.set([15, 1, 5]);
    fixture.detectChanges();
    expect(shown()).toBe('5 min');
    cmp.value.set(15);
    fixture.detectChanges();
    expect(shown()).toBe('15 min');
    cmp.options.set([1, 5]);
    fixture.detectChanges();
    expect(shown()).toBe('15 (not in the list)');
  });

  it('names a value that is not listed; it cannot be picked and goes once a listed one is', () => {
    cmp.value.set('H2');
    fixture.detectChanges();
    expect(shown()).toBe('H2 (not in the list)');
    expect(box().value).toBe('H2');
    expect(box().selectedOptions[0].disabled).toBe(true);
    pick('1');
    expect(cmp.picks).toEqual(['1']);
    expect(shown()).toBe('1 min');
    expect(box().options.length).toBe(3);
  });

  it('no value shows the empty option, or an empty box without one', () => {
    cmp.value.set(null);
    fixture.detectChanges();
    expect(box().selectedIndex).toBe(-1);
    cmp.placeholder.set(true);
    fixture.detectChanges();
    expect(shown()).toBe('Choose…');
  });

  it('goes back to the value in use when the component refuses a pick', () => {
    cmp.accept.set(false);
    fixture.detectChanges();
    pick('15');
    expect(cmp.picks).toEqual(['15']);
    expect(shown()).toBe('5 min');
  });

  it('a pick the component takes stays', () => {
    fixture.detectChanges();
    pick('15');
    expect(cmp.value()).toBe('15');
    expect(shown()).toBe('15 min');
  });
});
