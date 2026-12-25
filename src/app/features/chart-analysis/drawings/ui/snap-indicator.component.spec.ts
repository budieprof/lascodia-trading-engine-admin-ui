import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SnapIndicatorComponent } from './snap-indicator.component';

describe('SnapIndicatorComponent (C13 snapping feedback)', () => {
  beforeEach(() => TestBed.resetTestingModule());

  function mount() {
    TestBed.configureTestingModule({ imports: [SnapIndicatorComponent] });
    const f = TestBed.createComponent(SnapIndicatorComponent);
    f.detectChanges();
    return f;
  }

  it('shows nothing while nothing is snapped', () => {
    const f = mount();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="snap-label"]')).toBeNull();
    expect(el.querySelector('[role="status"]')!.textContent!.trim()).toBe('');
  });

  it('labels the snapped bar field with the instrument’s price, beside the point, and announces it', () => {
    const f = mount();
    f.componentRef.setInput('at', { x: 100, y: 50 });
    f.componentRef.setInput('feedback', { kind: 'ohlc', field: 'high', price: 1.0852, time: 0 });
    f.componentRef.setInput('formatPrice', (p: number) => p.toFixed(5));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const label = el.querySelector<HTMLElement>('[data-testid="snap-label"]')!;
    expect(label.textContent!.trim()).toBe('High 1.08520');
    expect(label.style.left).toBe('110px');
    expect(el.querySelector('[role="status"]')!.textContent).toBe('Snapped to High 1.08520');
  });

  it('labels an angle snap in degrees', () => {
    const f = mount();
    f.componentRef.setInput('at', { x: 0, y: 0 });
    f.componentRef.setInput('feedback', { kind: 'angle', degrees: 45 });
    f.detectChanges();
    expect(
      (f.nativeElement as HTMLElement)
        .querySelector('[data-testid="snap-label"]')!
        .textContent!.trim(),
    ).toBe('45°');
  });
});
