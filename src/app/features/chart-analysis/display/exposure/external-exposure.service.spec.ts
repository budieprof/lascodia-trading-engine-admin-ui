import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@core/auth/auth.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { TradingAccountsService } from '@core/services/trading-accounts.service';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { DENSE_EXTERNAL, DENSE_NOW } from '../../overlays/__fixtures__/eurusd-h1-dense';
import { exposureSummary, type ExposureAccount } from './exposure-model';
import { externalExposureFor } from './external-exposure.service';

ensureTestBed();
const account = { id: 71, externalExposure: DENSE_EXTERNAL };
const page = (...rows: ExposureAccount[]) => ({
  status: true,
  data: { data: rows, pager: { totalItemCount: rows.length } },
});
function setup() {
  const list = vi.fn().mockReturnValue(of(page(account)));
  const symbol = signal('EURUSD');
  const identity = signal({ tenantId: 1, userKey: 'u' });
  const ids = signal([71]);
  const allowed = signal(true);
  const connected = signal(true);
  const messages = new Map<string, Subject<unknown>>();
  TestBed.configureTestingModule({
    providers: [
      {
        provide: AuthService,
        useValue: {
          storageIdentity: identity,
          hasPermission: (key: string) => key === 'accounts.read' && allowed(),
        },
      },
      {
        provide: AccountScopeService,
        useValue: { accountIds: ids, accountIdsKey: computed(() => ids().join(',')) },
      },
      { provide: TradingAccountsService, useValue: { list } },
      {
        provide: RealtimeService,
        useValue: {
          isConnected: connected,
          on: (event: string) => {
            const channel = new Subject<unknown>();
            messages.set(event, channel);
            return channel;
          },
        },
      },
    ],
  });
  const feed = TestBed.runInInjectionContext(() => externalExposureFor(symbol));
  const summary = () =>
    exposureSummary({
      symbol: symbol(),
      accountIds: ids(),
      nowMs: DENSE_NOW,
      accounts: feed(),
      positions: { kind: 'ready', rows: [] },
      orders: { kind: 'ready', rows: [] },
      tradesVisible: true,
      showPositions: true,
      showOrders: true,
    });
  return { feed, summary, list, symbol, identity, ids, allowed, connected, messages };
}

describe('chart external exposure refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(DENSE_NOW);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each(['permission', 'replay', 'empty accounts'])(
    'requires a fresh answer on return from %s even when the scope key repeats',
    (reason) => {
      const { list, feed, allowed, symbol, ids } = setup();
      TestBed.tick();
      expect(feed().kind).toBe('ready');
      if (reason === 'permission') allowed.set(false);
      if (reason === 'replay') symbol.set('');
      if (reason === 'empty accounts') ids.set([]);
      TestBed.tick();
      expect(feed().kind).not.toBe('ready');
      const pending = new Subject<unknown>();
      list.mockReturnValueOnce(pending);
      allowed.set(true);
      symbol.set('EURUSD');
      ids.set([71]);
      TestBed.tick();
      expect(feed()).toEqual({ kind: 'loading' });
      pending.error({ status: 500 });
      expect(feed()).toMatchObject({ kind: 'unavailable' });
      expect(feed()).not.toHaveProperty('previous', [account]);
    },
  );

  it('cancels the first A in A to B to A and keeps a late denial out of the new A', () => {
    const { list, ids, feed } = setup();
    const [a, b, last] = [new Subject<unknown>(), new Subject<unknown>(), new Subject<unknown>()];
    list.mockReturnValueOnce(a).mockReturnValueOnce(b).mockReturnValueOnce(last);
    TestBed.tick();
    ids.set([72]);
    TestBed.tick();
    ids.set([71]);
    TestBed.tick();
    expect([a.observed, b.observed, last.observed]).toEqual([false, false, true]);
    last.next(page(account));
    a.error({ status: 403 });
    b.next(page({ ...account, id: 72 }));
    expect(feed()).toEqual({ kind: 'ready', rows: [account], capped: false });
  });

  it.each(['-14', '403', '-403', '401'])('drops last known rows on denial %s', (responseCode) => {
    const { list, feed, summary } = setup();
    TestBed.tick();
    list.mockReturnValueOnce(of({ status: false, responseCode }));
    vi.advanceTimersByTime(15000);
    expect(feed()).toEqual({ kind: 'hidden' });
    list.mockReturnValueOnce(throwError(() => ({ status: 500 })));
    vi.advanceTimersByTime(15000);
    expect(summary().externalEntries).toEqual([]);
    expect(summary().external).toBeUndefined();
  });
});
