import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '@core/auth/auth.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { TradingAccountsService } from '@core/services/trading-accounts.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import {
  DENSE_EXTERNAL,
  DENSE_NOW,
  DENSE_POSITION,
} from '../../overlays/__fixtures__/eurusd-h1-dense';
import { exposureSummary } from './exposure-model';
import { ExposureStripComponent } from './exposure-strip.component';
import { externalExposureFor } from './external-exposure.service';

const account = { id: 71, externalExposure: DENSE_EXTERNAL };
const response = {
  status: true,
  data: { data: [account, { ...account, id: 123 }], pager: { totalItemCount: 2 } },
};
function setup() {
  const list = vi.fn().mockReturnValue(of(response));
  const symbol = signal('EURUSD');
  const identity = signal({ userKey: 'u2', tenantId: 1 });
  const ids = signal([71]);
  const permitted = signal(true);
  const events = new Map<string, Subject<void>>();
  TestBed.configureTestingModule({
    imports: [ExposureStripComponent],
    providers: [
      {
        provide: AuthService,
        useValue: {
          storageIdentity: identity,
          hasPermission: (k: string) => k === 'accounts.read' && permitted(),
        },
      },
      {
        provide: AccountScopeService,
        useValue: {
          accountIds: ids,
          accountIdsKey: computed(() => ids().slice().sort().join(',')),
        },
      },
      {
        provide: RealtimeService,
        useValue: {
          on: (event: string) => {
            const stream = new Subject<void>();
            events.set(event, stream);
            return stream;
          },
        },
      },
      { provide: TradingAccountsService, useValue: { list } },
    ],
  });
  const read = TestBed.runInInjectionContext(() => externalExposureFor(symbol));
  return { list, symbol, ids, identity, permitted, events, read };
}

describe('external exposure on the chart', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('polls once per 15 seconds while visible, coalesces position events and tears down', () => {
    const { list, events, read, ids } = setup();
    TestBed.tick();
    expect(list).toHaveBeenCalledExactlyOnceWith({
      currentPage: 1,
      itemCountPerPage: 100,
      filter: { tradingAccountIds: [71] },
      sortBy: 'id',
      sortDirection: 'asc',
    });
    expect(read()).toEqual({ kind: 'ready', rows: [account], capped: false });
    ids.set([71]);
    TestBed.tick();
    vi.advanceTimersByTime(14_999);
    expect(list).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    expect(list).toHaveBeenCalledTimes(2);
    for (const name of ['positionOpened', 'positionClosed', 'positionLifecycleEvent'])
      events.get(name)!.next();
    vi.advanceTimersByTime(1);
    expect(list).toHaveBeenCalledTimes(3);
    const visible = vi.spyOn(document, 'visibilityState', 'get');
    visible.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(45_000);
    expect(list).toHaveBeenCalledTimes(3);
    visible.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(list).toHaveBeenCalledTimes(4);
    TestBed.resetTestingModule();
    vi.advanceTimersByTime(30_000);
    expect(list).toHaveBeenCalledTimes(4);
  });

  it('reads the scoped snapshot on an external change and retains the fallback poll', () => {
    const { list, events, read } = setup();
    TestBed.tick();
    const change = events.get('externalExposureChanged')!;
    change.next();
    vi.advanceTimersByTime(1);
    expect(list).toHaveBeenCalledTimes(2);
    expect(read()).toEqual({ kind: 'ready', rows: [account], capped: false });
    vi.advanceTimersByTime(15000);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('aborts old symbol, account and organisation reads, including when permission disappears', () => {
    const { list, symbol, ids, identity, permitted, read } = setup();
    const requests = Array.from({ length: 4 }, () => new Subject());
    for (const request of requests) list.mockReturnValueOnce(request);
    TestBed.tick();
    const changes = [
      () => symbol.set('GBPUSD'),
      () => ids.set([72]),
      () => identity.set({ userKey: 'u2', tenantId: 2 }),
      () => permitted.set(false),
    ];
    for (const [i, change] of changes.entries()) {
      expect(requests[i].observed).toBe(true);
      change();
      TestBed.tick();
      expect(requests[i].observed).toBe(false);
      requests[i].next(response);
      expect(read().kind).not.toBe('ready');
    }
    expect(read().kind).toBe('hidden');
    vi.advanceTimersByTime(30_000);
    expect(list).toHaveBeenCalledTimes(4);
  });

  it('retains only same-scope last known rows on failure and clears them on 403', () => {
    const { list, read, ids } = setup();
    TestBed.tick();
    list.mockReturnValueOnce(throwError(() => new Error('offline')));
    vi.advanceTimersByTime(15_000);
    expect(read()).toMatchObject({ kind: 'unavailable', previous: [account] });
    list.mockReturnValueOnce(throwError(() => ({ status: 403 })));
    vi.advanceTimersByTime(15_000);
    expect(read()).toEqual({ kind: 'hidden' });
    ids.set([]);
    TestBed.tick();
    expect(read()).toMatchObject({ kind: 'unavailable' });
    vi.advanceTimersByTime(15_000);
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('keeps warnings and both exposure counts in the collapsed strip without polling on clicks', () => {
    const { list } = setup();
    const fixture = TestBed.createComponent(ExposureStripComponent);
    fixture.componentRef.setInput(
      'summary',
      exposureSummary({
        symbol: 'EURUSD',
        accountIds: [71],
        nowMs: DENSE_NOW + 69_000,
        positions: { kind: 'ready', rows: [{ ...DENSE_POSITION, stopLoss: null }] },
        orders: { kind: 'ready', rows: [] },
        accounts: { kind: 'ready', rows: [account] },
        showPositions: false,
        showOrders: true,
        tradesVisible: true,
      }),
    );
    fixture.componentRef.setInput('symbol', 'EURUSD');
    fixture.componentRef.setInput('collapsed', true);
    const show = vi.fn(),
      collapse = vi.fn();
    fixture.componentInstance.show.subscribe(show);
    fixture.componentInstance.collapseChange.subscribe(collapse);
    fixture.detectChanges();
    TestBed.tick();
    const el: HTMLElement = fixture.nativeElement;
    for (const text of [
      'ACCT 1',
      'EXT 1',
      '1 external elsewhere',
      '74 s old · stale',
      'NO STOP',
      '2 positions hidden on chart',
    ])
      expect(el.textContent).toContain(text);
    el.querySelector<HTMLButtonElement>('.warnings button')!.click();
    el.querySelector<HTMLButtonElement>('button[aria-expanded=false]')!.click();
    expect(show).toHaveBeenCalledOnce();
    expect(collapse).toHaveBeenCalledWith(false);
    expect(list).toHaveBeenCalledOnce();
  });
});
