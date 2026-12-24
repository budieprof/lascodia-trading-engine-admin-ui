import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Subject, of, throwError } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { StrategiesService } from '@core/services/strategies.service';
import { StrategyPickerComponent } from './strategy-picker.component';

function setup(allowed = true) {
  const getById = vi.fn();
  TestBed.configureTestingModule({
    imports: [StrategyPickerComponent],
    providers: [
      {
        provide: AuthService,
        useValue: { hasPermission: (key: string) => key === 'strategies.read' && allowed },
      },
      { provide: StrategiesService, useValue: { getById } },
    ],
  });
  const fixture = TestBed.createComponent(StrategyPickerComponent);
  fixture.componentRef.setInput('symbol', 'EURUSD');
  fixture.componentRef.setInput('filter', { ids: [9999] });
  fixture.componentRef.setInput('candidates', [{ id: 1208, name: 'Breakout', paperTrades: 10 }]);
  const changed = vi.fn();
  const dismissed = vi.fn();
  const lookedUp = vi.fn();
  const isolated = vi.fn();
  fixture.componentInstance.isolate.subscribe(isolated);
  fixture.componentInstance.changeFilter.subscribe(changed);
  fixture.componentInstance.dismiss.subscribe(dismissed);
  fixture.componentInstance.lookedUp.subscribe(lookedUp);
  fixture.detectChanges();
  const root: HTMLElement = fixture.nativeElement;
  const type = (value: string) => {
    const input = root.querySelector<HTMLInputElement>('input[type=search]')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  return { fixture, root, changed, dismissed, lookedUp, isolated, type, getById };
}

describe('strategy picker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('keeps hidden selections when adding to them and emits only a choice on isolate and clear', () => {
    const { root, type, changed, dismissed, isolated, getById } = setup();
    expect(root.textContent).toContain('#9999 · not found or hidden');
    type('break');
    root.querySelector<HTMLInputElement>('.row input')!.click();
    expect(changed).toHaveBeenCalledWith({ ids: [9999, 1208] });
    root.querySelector<HTMLButtonElement>('.row button')!.click();
    expect(isolated).toHaveBeenCalledExactlyOnceWith(1208);
    expect(changed).toHaveBeenCalledOnce();
    expect(dismissed).toHaveBeenCalledTimes(1);
    root.querySelector<HTMLButtonElement>('header button')!.click();
    expect(changed).toHaveBeenLastCalledWith({ ids: [] });
    expect(getById).not.toHaveBeenCalled();
  });

  it('debounces numeric GET, cancels the old response and shows a refused id without widening', () => {
    const { fixture, root, type, getById, lookedUp, changed } = setup();
    const delayed = new Subject();
    getById.mockReturnValueOnce(delayed).mockReturnValueOnce(throwError(() => ({ status: 403 })));
    type('#1');
    vi.advanceTimersByTime(249);
    expect(getById).not.toHaveBeenCalled();
    type('#123');
    vi.advanceTimersByTime(250);
    expect(getById).toHaveBeenCalledExactlyOnceWith(123);
    expect(delayed.observed).toBe(true);
    type('9999');
    expect(delayed.observed).toBe(false);
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    expect(lookedUp).toHaveBeenCalledExactlyOnceWith({ id: 9999, name: null, unavailable: true });
    expect(root.textContent).toContain('#9999 · not found or hidden');
    expect(changed).not.toHaveBeenCalled();
  });

  it('honours a missing permission and Escape', () => {
    const { root, dismissed, getById } = setup(false);
    expect(root.textContent).toContain('strategies.read');
    expect(root.textContent).not.toContain('Breakout');
    expect(root.querySelector('input')).toBeNull();
    root
      .querySelector('section')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dismissed).toHaveBeenCalledOnce();
    expect(getById).not.toHaveBeenCalled();
  });

  it('adds only matching symbol results and preserves ids when toggling scope', () => {
    const { root, getById, type, changed, lookedUp, fixture } = setup();
    getById
      .mockReturnValueOnce(of({ status: true, data: { id: 33, symbol: 'GBPUSD', name: 'Other' } }))
      .mockReturnValueOnce(of({ status: true, data: { id: 34, symbol: 'EURUSD', name: 'Scalp' } }));
    type('33');
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    expect(lookedUp).not.toHaveBeenCalled();
    expect(root.textContent).toContain('different symbol');
    type('34');
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    expect(root.textContent).toContain('Scalp');
    root.querySelector<HTMLInputElement>('fieldset input')!.click();
    expect(changed).toHaveBeenCalledWith({
      ids: [9999],
      scope: { paper: false, backtest: true, script: true, account: false },
    });
  });
});
