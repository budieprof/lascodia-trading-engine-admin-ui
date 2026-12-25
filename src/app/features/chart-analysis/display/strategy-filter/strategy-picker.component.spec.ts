import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Subject, of, throwError } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { StrategiesService } from '@core/services/strategies.service';
import { StrategyPickerComponent } from './strategy-picker.component';

function setup(allowed = true) {
  const getById = vi.fn();
  const list = vi.fn();
  const scope = signal('71');
  const permission = signal(allowed);
  const identity = signal({ tenantId: 1, userKey: 'u1' });
  TestBed.configureTestingModule({
    imports: [StrategyPickerComponent],
    providers: [
      {
        provide: AuthService,
        useValue: {
          hasPermission: (key: string) => key === 'strategies.read' && permission(),
          storageIdentity: identity,
        },
      },
      { provide: AccountScopeService, useValue: { accountIdsKey: scope } },
      { provide: StrategiesService, useValue: { getById, list } },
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
  return {
    fixture,
    root,
    changed,
    dismissed,
    lookedUp,
    isolated,
    type,
    getById,
    list,
    permission,
    scope,
    identity,
  };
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
    const { fixture, root, type, getById, lookedUp, changed, list } = setup();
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
    expect(list).not.toHaveBeenCalled();
  });

  it('honours a missing permission and Escape', () => {
    const { root, dismissed, getById, list } = setup(false);
    vi.advanceTimersByTime(500);
    expect(list).not.toHaveBeenCalled();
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
  const remote = { id: 8001, symbol: 'eurusd', name: 'Break Orbit', scriptSource: 'private' };
  const page = (data: unknown[], totalItemCount = data.length) => ({
    status: true,
    data: { data, pager: { totalItemCount } },
  });

  it('shows local matches immediately, then merges scoped results without duplicates or lost counts', () => {
    const { type, root, list, getById, fixture, lookedUp, isolated } = setup();
    const result = new Subject();
    list.mockReturnValueOnce(result);
    type('br');
    vi.advanceTimersByTime(249);
    type(' break ');
    expect(root.textContent).toContain('10 paper trades');
    vi.advanceTimersByTime(249);
    expect(list).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(list).toHaveBeenCalledExactlyOnceWith({
      currentPage: 1,
      itemCountPerPage: 100,
      filter: { search: 'break', symbol: 'EURUSD' },
      sortBy: 'name',
      sortDirection: 'asc',
    });
    expect(root.textContent).toContain('Searching');
    result.next(
      page(
        [
          remote,
          { ...remote, id: 8002, symbol: 'GBPUSD' },
          { ...remote, id: 1208, name: 'Breakout' },
          remote,
        ],
        110,
      ),
    );
    fixture.detectChanges();
    const hits = [...root.querySelectorAll('.row')];
    expect(hits).toHaveLength(2);
    expect(hits[0].textContent).toContain('10 paper trades');
    expect(hits[1].textContent).toContain('Break Orbit');
    expect(root.textContent).toContain('capped');
    expect(lookedUp).not.toHaveBeenCalled();
    hits[1].querySelector<HTMLButtonElement>('button')!.click();
    expect(lookedUp).toHaveBeenCalledExactlyOnceWith({ id: 8001, name: 'Break Orbit' });
    expect(isolated).toHaveBeenCalledExactlyOnceWith(8001);
    expect(getById).not.toHaveBeenCalled();
  });

  it('retries an empty legacy search once in uppercase and remembers a checked remote match', () => {
    const { type, list, fixture, lookedUp, changed, root } = setup();
    list.mockReturnValueOnce(of(page([]))).mockReturnValueOnce(of(page([remote])));
    type('orbit');
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    expect(list.mock.calls.map(([request]) => request.filter.search)).toEqual(['orbit', 'ORBIT']);
    root.querySelector<HTMLInputElement>('.row input')!.click();
    expect(lookedUp).toHaveBeenCalledExactlyOnceWith({ id: 8001, name: 'Break Orbit' });
    expect(changed).toHaveBeenCalledExactlyOnceWith({ ids: [9999, 8001] });
    type('ORBIT');
    list.mockReturnValueOnce(of(page([])));
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    expect(list).toHaveBeenCalledTimes(3);
    expect(root.textContent).toContain('No matching');
  });

  it('aborts both search tiers on edits, including a pending uppercase retry, and on dismissal', () => {
    const { list, type, fixture, root } = setup();
    const pending = [new Subject(), new Subject(), new Subject()];
    list
      .mockReturnValueOnce(pending[0])
      .mockReturnValueOnce(of(page([])))
      .mockReturnValueOnce(pending[1])
      .mockReturnValueOnce(pending[2]);
    type('orbit');
    vi.advanceTimersByTime(250);
    expect(pending[0].observed).toBe(true);
    type('other');
    expect(pending[0].observed).toBe(false);
    vi.advanceTimersByTime(250);
    expect(pending[1].observed).toBe(true);
    type('');
    expect(pending[1].observed).toBe(false);
    pending[0].next(page([remote]));
    pending[1].next(page([remote]));
    fixture.detectChanges();
    expect(root.textContent).not.toContain('Break Orbit');
    type('break');
    vi.advanceTimersByTime(250);
    expect(pending[2].observed).toBe(true);
    fixture.destroy();
    expect(pending[2].observed).toBe(false);
  });

  it('drops stale results on scope, identity, permission and symbol changes, including replay', () => {
    const { list, type, scope, identity, permission, fixture, root } = setup();
    type('orbit');
    for (const reset of [
      () => scope.set('72'),
      () => identity.set({ tenantId: 2, userKey: 'u2' }),
      () => fixture.componentRef.setInput('symbol', 'GBPUSD'),
      () => fixture.componentRef.setInput('symbol', ''),
    ]) {
      const pending = new Subject();
      list.mockReturnValueOnce(pending);
      vi.advanceTimersByTime(250);
      expect(pending.observed).toBe(true);
      pending.next(page([{ ...remote, symbol: fixture.componentInstance.symbol() }]));
      fixture.detectChanges();
      expect(root.textContent).toContain('Break Orbit');
      reset();
      fixture.detectChanges();
      expect(pending.observed).toBe(false);
      expect(root.textContent).not.toContain('Break Orbit');
    }
    vi.advanceTimersByTime(500);
    fixture.componentRef.setInput('symbol', 'EURUSD');
    fixture.detectChanges();
    permission.set(false);
    fixture.detectChanges();
    vi.advanceTimersByTime(500);
    expect(list).toHaveBeenCalledTimes(4);
    expect(root.querySelector('input')).toBeNull();
  });

  it.each([
    [403, 'strategies.read'],
    [404, 'not available on this engine'],
    [500, 'unavailable'],
  ] as const)(
    'preserves local matches and selected IDs on HTTP %s without retry',
    (status, notice) => {
      const { type, list, fixture, changed, root } = setup();
      list.mockReturnValueOnce(throwError(() => ({ status })));
      type('break');
      vi.advanceTimersByTime(250);
      fixture.detectChanges();
      expect(root.textContent).toContain(notice);
      expect(root.textContent).toContain('10 paper trades');
      expect(list).toHaveBeenCalledOnce();
      expect(changed).not.toHaveBeenCalled();
    },
  );

  it('never probes invalid numeric IDs, empty text or a query cleared within 250 ms', () => {
    const { type, list, getById } = setup();
    type('orbit');
    for (const value of ['', '   ', '#', '#0', '99999999999999999999999']) {
      type(value);
      vi.advanceTimersByTime(300);
    }
    expect(list).not.toHaveBeenCalled();
    expect(getById).not.toHaveBeenCalled();
  });

  it('keeps a refused id hidden when the list returns an older name for it', () => {
    const { fixture, type, root, list, getById, lookedUp, changed } = setup();
    getById.mockReturnValueOnce(of({ status: false, responseCode: '-14' }));
    type('9999');
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    const refused = { id: 9999, name: null, unavailable: true };
    expect(lookedUp).toHaveBeenCalledExactlyOnceWith(refused);
    fixture.componentRef.setInput('candidates', [refused]);
    list.mockReturnValueOnce(of(page([{ ...remote, id: 9999 }])));
    type('orbit');
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    expect(root.textContent).not.toContain('Break Orbit');
    type('');
    expect(root.textContent).toContain('#9999 · not found or hidden');
    expect(root.querySelector<HTMLInputElement>('.row input')!.checked).toBe(true);
    expect(changed).not.toHaveBeenCalled();
  });

  it('keeps the loaded names on a refused list envelope and never retries it', () => {
    const { fixture, list, type, root } = setup();
    list.mockReturnValueOnce(of({ status: false, responseCode: '-403' }));
    type('break');
    vi.advanceTimersByTime(250);
    fixture.detectChanges();
    expect(root.textContent).toContain('strategies.read');
    expect(root.textContent).toContain('10 paper trades');
    expect(list).toHaveBeenCalledOnce();
  });
});
