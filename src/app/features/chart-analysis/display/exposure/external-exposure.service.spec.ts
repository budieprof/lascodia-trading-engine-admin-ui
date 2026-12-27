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
import { externalLines } from '../../overlays/trade-layer';
import { externalInspectorRow } from '../inspector/inspector-model';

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

  it('rejects an older snapshot per account while another advances and keeps one price through details', () => {
    const { ids, summary, list } = setup();
    ids.set([71, 72]);
    const older = {
      id: 71,
      externalExposure: {
        ...DENSE_EXTERNAL,
        asOfMs: DENSE_NOW - 74000,
        isStale: true,
        positions: [],
      },
    };
    const next = {
      id: 72,
      externalExposure: { ...DENSE_EXTERNAL, asOfMs: DENSE_NOW - 1000, positions: [] },
    };
    list.mockReturnValueOnce(of(page(account, { ...account, id: 72 })));
    TestBed.tick();
    expect(summary().external).toBe(2);
    list.mockReturnValueOnce(of(page(older, next)));
    vi.advanceTimersByTime(15000);
    const held = summary();
    expect(held).toMatchObject({ external: 1, elsewhere: 1, stale: true });
    expect(held.warnings.join(' ')).toContain('External snapshot 74 s old · stale');
    expect(held.warnings.join(' ')).toContain('last known');
    const lines = externalLines(held.externalEntries, 'EURUSD', () => true);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      overlayId: 'external:71:9002',
      price: 1.14849,
      external: { asOfMs: DENSE_EXTERNAL.asOfMs, stale: true },
    });
    const detail = externalInspectorRow(lines[0].external!, {
      nowMs: DENSE_NOW,
      zone: 'UTC',
      strategiesReadable: false,
    });
    expect(detail?.fields).toContainEqual({
      name: 'Snapshot',
      value: expect.stringContaining('5 s ago · stale'),
    });
    list.mockReturnValueOnce(of(page({ ...next, id: 71 }, next)));
    vi.advanceTimersByTime(15000);
    expect(summary()).toMatchObject({ external: 0, elsewhere: 0, stale: false, warnings: [] });
  });

  it('uses the newest duplicate account page row in either order and ignores unselected accounts', () => {
    const { list, summary, feed } = setup();
    const older = {
      id: 71,
      externalExposure: { ...DENSE_EXTERNAL, asOfMs: DENSE_NOW - 10000, positions: [] },
    };
    list.mockReturnValueOnce(of(page(account, older, { ...account, id: 73 })));
    TestBed.tick();
    expect(summary().external).toBe(1);
    expect(feed()).toEqual({ kind: 'ready', rows: [account], capped: false });
    list.mockReturnValueOnce(of(page(older, account)));
    vi.advanceTimersByTime(15000);
    expect(feed()).toEqual({ kind: 'ready', rows: [account], capped: false });
  });

  it('keeps the last known line visibly stale through failure and a late poll but never across a missing account', () => {
    const { list, summary } = setup();
    TestBed.tick();
    list.mockReturnValueOnce(throwError(() => ({ status: 503 })));
    vi.advanceTimersByTime(15000);
    expect(summary().externalEntries[0].stale).toBe(true);
    list.mockReturnValueOnce(
      of(page({ id: 71, externalExposure: { ...DENSE_EXTERNAL, asOfMs: 0, positions: [] } })),
    );
    vi.advanceTimersByTime(15000);
    expect(summary().externalEntries[0].position).toEqual(DENSE_EXTERNAL.positions[0]);
    expect(summary().warnings.join(' ')).toContain('age unknown');
    list.mockReturnValueOnce(of(page({ ...account, id: 72 })));
    vi.advanceTimersByTime(15000);
    expect(summary().externalEntries).toEqual([]);
    expect(summary().external).toBeUndefined();
    expect(summary().warnings.join(' ')).toContain('not reported');
  });

  it('supersedes a pending poll on reconnect and keeps the visibility and permission gates', () => {
    const { feed, list, summary, allowed } = setup();
    TestBed.tick();
    const poll = new Subject<unknown>();
    list.mockReturnValueOnce(poll);
    vi.advanceTimersByTime(15000);
    expect(poll.observed).toBe(true);
    const recovered = {
      ...DENSE_EXTERNAL,
      asOfMs: DENSE_NOW,
      positions: [{ ...DENSE_EXTERNAL.positions[0], volume: 0.07 }],
    };
    list.mockReturnValueOnce(of(page({ id: 71, externalExposure: recovered })));
    feed.refresh();
    expect(poll.observed).toBe(false);
    poll.next(page(account));
    expect(summary().messages).toContain('EXT 1 on EURUSD · 0.07 lots short');
    expect(list).toHaveBeenCalledTimes(3);
    const visible = vi.spyOn(document, 'visibilityState', 'get');
    visible.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    feed.refresh();
    vi.advanceTimersByTime(45000);
    expect(list).toHaveBeenCalledTimes(3);
    visible.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(list).toHaveBeenCalledTimes(4);
    allowed.set(false);
    TestBed.tick();
    feed.refresh();
    expect(list).toHaveBeenCalledTimes(4);
    expect(feed().kind).toBe('hidden');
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
