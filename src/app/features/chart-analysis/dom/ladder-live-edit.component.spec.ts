import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { NEVER, Subject, delay, firstValueFrom, of, throwError } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { Permission } from '@core/auth/permissions.generated';
import { NotificationService } from '@core/notifications/notification.service';
import { MarketDataApiService } from '@core/realtime/marketdata-api.service';
import { MarketDataStreamService } from '@core/realtime/marketdata-stream.service';
import { MdSourceStream } from '@core/realtime/marketdata-stream';
import { appStorage, setStorageIdentity } from '@core/storage/app-storage';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { VenuesApiService } from '@features/venues/venues-api.service';
import { declareSignalIo } from '@shared/testing/jit-signal-io';

import { instrumentFacts } from '../datafeed/instrument-facts';
import { LiveDepthService } from '../orderflow/live-depth.service';
import { ChartPanelsService } from '../panels/side/chart-panels.service';
import type { StripOrder } from '../panels/side/chart-panels.types';
import { ChartPendingService } from '../trading/chart-pending.service';
import { ManualTradingService, SubmissionNotSent } from '../trading/manual-trading.service';
import type { OcoGroup } from '../trading/manual-trading.types';
import {
  ARM_IDLE_STORAGE_KEY,
  LadderArmingService,
  ONE_CLICK_AVAILABLE,
  ONE_CLICK_OFF_TEXT,
} from './ladder-arming.service';
import { LadderLiveEditService, ordersListKey } from './ladder-live-edit.service';
import type { NewOrderScope } from './new-order-holds';
import { fakeLocks } from './new-order-holds.testing';
import type { LadderOrder } from './ladder-model';
import { LadderPanelComponent } from './ladder-panel.component';

/**
 * `ladder-live-edit-safety`: every write the ladder can send, with the switch on and off. Every request is answered by
 * HttpTestingController: nothing leaves the test.
 */

declareSignalIo(LadderPanelComponent, {
  inputs: ['symbol', 'digits', 'facts', 'quote', 'activePaneId', 'replay', 'synthetic'],
});

const FACTS = instrumentFacts('EURUSD', {
  pair: {
    id: 1,
    symbol: 'EURUSD',
    baseCurrency: 'EUR',
    quoteCurrency: 'USD',
    decimalPlaces: 5,
    contractSize: 100_000,
    minLotSize: 0.01,
    maxLotSize: 100,
    lotStep: 0.01,
    isActive: true,
    assetClass: 'FxMajor',
  },
});

const row = (over: Partial<StripOrder> = {}): StripOrder => ({
  id: 601,
  tradingAccountId: 17,
  symbol: 'EURUSD',
  side: 'Buy',
  executionType: 'Limit',
  status: 'Submitted',
  lots: 0.2,
  price: 1.0999,
  stopLoss: 1.0969,
  takeProfit: 1.1059,
  tradeSignalId: null,
  createdAt: '2026-12-24T10:00:00Z',
  ...over,
});

const pair = (over: Partial<OcoGroup> = {}): OcoGroup =>
  ({
    id: 12,
    tradingAccountId: 17,
    symbol: 'EURUSD',
    status: 'Active',
    legs: [
      { leg: 1, tradeSignalId: 1, orderId: 601 },
      { leg: 2, tradeSignalId: 2, orderId: 602 },
    ],
    ...over,
  }) as OcoGroup;

const ok = (data: unknown, over: object = {}) => ({
  status: true,
  responseCode: '00',
  message: 'Successful',
  data,
  ...over,
});
const no = (message: string, responseCode = '-11') => ({
  status: false,
  responseCode,
  message,
  data: null,
});
const LISTS = { enabled: true, accounts: [17], realAccounts: [27] };
const ALL = [Permission.AccessTrader, Permission.OrdersCancel, Permission.OrdersModify];

interface Options {
  on?: boolean;
  account?: number;
  type?: string;
  chart?: unknown;
  permissions?: string[];
  order?: Partial<StripOrder>;
  groups?: OcoGroup[];
  /** Replaces the ladder's own rule in the config (`null` = the key is missing). */
  rule?: unknown;
  /** False: one-click trading switched off for everyone, so that it cannot be armed. */
  oneClick?: boolean;
}

function setup(o: Options = {}) {
  const account = o.account ?? 17;
  const state = {
    orders: [row({ tradingAccountId: account, ...o.order })],
    groups: o.groups ?? [],
    readFails: false,
    /** Seconds each orders read takes. */
    readSeconds: 0,
    readsStarted: 0,
    pairsFail: false,
  };
  const accounts = signal([
    { id: account, accountId: '1', accountName: `Desk ${account}`, accountType: o.type ?? 'Demo' },
    { id: 24, accountId: '2', accountName: 'Desk 24', accountType: 'Demo' },
  ]);
  const notify = {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    sticky: vi.fn(),
  };
  const stream = new MdSourceStream('EURUSD', 'mock');
  stream.book.apply({ t: Date.now(), k: 'S', b: [[1.1, 1e6]], a: [[1.10002, 1e6]] });
  stream.lastFrameAt = Date.now();
  const bookVersion = signal(0);
  /** The feed's last price is this old; a frame has just arrived, so only the price's own time tells. */
  const bookAged = (seconds: number) => {
    stream.book.t = Date.now() - seconds * 1000;
    stream.lastFrameAt = Date.now();
    bookVersion.update((v) => v + 1);
  };
  /** The market's own price, which the rows follow. */
  const market = (bid: number, ask: number) => {
    stream.book.apply({ t: Date.now(), k: 'S', b: [[bid, 1e6]], a: [[ask, 1e6]] });
    bookAged(0);
  };
  TestBed.configureTestingModule({
    imports: [LadderPanelComponent],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideAuthWithPermissions(...(o.permissions ?? ALL)),
      ...(o.oneClick === false ? [{ provide: ONE_CLICK_AVAILABLE, useValue: false }] : []),
      {
        provide: RUNTIME_CONFIG,
        useValue: {
          apiBaseUrl: 'http://test',
          featureFlags: {
            ...(o.rule === null ? {} : { 'ladder-live-edit-safety': o.rule ?? o.on ?? true }),
            'chart-link-trade-guard': true,
            'chart-live-order-editing': o.chart ?? LISTS,
          },
        },
      },
      {
        provide: MarketDataStreamService,
        useValue: {
          usable: () => true,
          watch: () => ({
            version: bookVersion,
            status: signal({ state: 'connected', denied: [], deniedReasons: {} }),
            streams: () => [stream],
            onFrame: () => () => undefined,
            release: () => undefined,
          }),
          entitlements: { load: async () => null, isEntitled: () => null },
        },
      },
      {
        provide: LiveDepthService,
        useValue: {
          watch: () => ({
            snapshot: signal(null),
            error: signal(null),
            via: signal('poll'),
            release: () => undefined,
          }),
        },
      },
      {
        provide: MarketDataApiService,
        useValue: { history: async () => ({ sources: [] }), sources: async () => [] },
      },
      {
        provide: ChartPanelsService,
        useValue: {
          accountStrip: () => {
            state.readsStarted++;
            if (state.readFails) return throwError(() => new Error('down'));
            const strip = of({
              ordersOnSymbol: [...state.orders],
              signalsOnSymbol: [],
              positionsOnSymbol: [],
            });
            return state.readSeconds ? strip.pipe(delay(state.readSeconds * 1000)) : strip;
          },
        },
      },
      {
        provide: AccountScopeService,
        useValue: {
          accounts,
          liveAccounts: accounts,
          accountIds: () => accounts().map((a) => a.id),
          effectiveSelectedId: signal(account),
        },
      },
      { provide: NotificationService, useValue: notify },
      { provide: VenuesApiService, useValue: {} },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture: ComponentFixture<LadderPanelComponent> =
    TestBed.createComponent(LadderPanelComponent);
  const set = (k: string, v: unknown) => fixture.componentRef.setInput(k, v);
  set('symbol', 'EURUSD');
  set('digits', 5);
  set('facts', FACTS);
  set('activePaneId', 'main');
  const quoteNow = (bid = 1.1, ask = 1.10002, at = Date.now()) => set('quote', { bid, ask, at });
  quoteNow();
  const el = fixture.nativeElement as HTMLElement;
  const c = fixture.componentInstance;
  const byId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  /** Lets promises and renders run, answering the OCO list reads on the way. */
  const settle = async () => {
    for (let i = 0; i < 12; i++) {
      http
        .match((r) => r.method === 'GET' && r.url.includes('/order/oco'))
        .forEach((r) => {
          if (r.cancelled) return;
          if (state.pairsFail) r.flush('', { status: 500, statusText: 'x' });
          else r.flush(ok(state.groups));
        });
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();
    }
  };
  /** Advances the clock with a live quote and book each second. */
  const advance = async (seconds: number, fresh = true) => {
    for (let i = 0; i < seconds; i++) {
      vi.advanceTimersByTime(1000);
      if (fresh) {
        quoteNow();
        bookAged(0);
      }
      await settle();
    }
  };
  /** Drags the order's chip to the row of `price`. */
  const drop = async (price: number, id = 601) => {
    const target = el.querySelector(`[data-index="${Math.round(price * 1e5)}"]`);
    expect(target, `row ${price}`).not.toBeNull();
    const doc = document as unknown as { elementFromPoint: unknown };
    doc.elementFromPoint = () => target;
    const order = c
      .rows()
      .flatMap((r) => [...r.buys, ...r.sells])
      .find((x) => x.id === id)!;
    c.startDrag({ preventDefault: () => undefined } as PointerEvent, order);
    void c.onDrop({ clientX: 0, clientY: 0 } as PointerEvent);
    await settle();
  };
  const chip = (): LadderOrder => c.rows().flatMap((r) => [...r.buys, ...r.sells])[0];
  const clickX = async () => {
    el.querySelector<HTMLButtonElement>('.chip .x')!.click();
    await settle();
  };
  const confirmButton = () => byId('ladder-confirm') as HTMLButtonElement | null;
  const confirm = async () => {
    confirmButton()!.click();
    await settle();
  };
  const writes = () =>
    http.match((r) => r.method !== 'GET' && !r.url.endsWith('move-preview')) as TestRequest[];
  const previewOf = (over: object = {}) => {
    const req = http.expectOne((r) => r.url.endsWith('/order/601/move-preview'));
    req.flush(
      ok({
        orderId: 601,
        accountType: o.type ?? 'Demo',
        currency: 'USD',
        lots: 0.2,
        currentPrice: 1.0999,
        currentStop: 1.0969,
        currentTarget: 1.1059,
        newPrice: 1.09985,
        newStop: 1.09685,
        newTarget: 1.10585,
        pipSize: 0.0001,
        pipValuePerLot: 10,
        riskAtStop: 60,
        rewardAtTarget: 120,
        gates: [],
        canApply: true,
        refusedReason: null,
        ...over,
      }),
    );
    return req;
  };
  return {
    fixture,
    http,
    el,
    c,
    state,
    accounts,
    notify,
    set,
    quoteNow,
    bookAged,
    market,
    byId,
    settle,
    advance,
    drop,
    chip,
    clickX,
    confirm,
    confirmButton,
    writes,
    previewOf,
    records: () => byId('ladder-records')?.textContent ?? '',
  };
}

describe('LadderPanelComponent moves and cancels', () => {
  beforeEach(() => {
    localStorage.clear();
    setStorageIdentity({ userKey: 'u1', tenantId: 1 });
    vi.stubGlobal('navigator', { ...navigator, onLine: true, locks: fakeLocks() });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  let t: ReturnType<typeof setup>;
  const start = async (o: Options = {}) => {
    t = setup(o);
    await t.settle();
    return t;
  };
  const arm = async () => {
    TestBed.inject(LadderArmingService).arm(t.c.accountId()!, 'EURUSD');
    await t.settle();
  };
  /** A checked move of order 601 from 1.09990 to 1.099850, ready to confirm. */
  const readyMove = async () => {
    await t.drop(1.09985);
    t.previewOf();
    await t.settle();
  };

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    TestBed.inject(LadderArmingService).disarm();
    t.fixture.destroy();
    // Any write a test did not expect fails here.
    t.http.match((r) => r.method === 'GET');
    t.http.verify();
    delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
    vi.useRealTimers();
  });

  describe('switch off: as before', () => {
    it('a move needs only the engine preview: no account list, no quote age, no records', async () => {
      await start({ on: false, account: 99, type: 'Real' });
      t.quoteNow(1.1, 1.10002, Date.now() - 60_000);
      await t.drop(1.09985);
      t.previewOf();
      await t.settle();
      expect(t.byId('ladder-edit')).toBeNull();
      expect(t.confirmButton()!.textContent).toContain('Move the order');
      await t.confirm();
      const [w] = t.writes();
      expect(w.request.url).toContain('/order/601/move-entry');
      expect(w.request.body).toMatchObject({
        price: 1.09985,
        stopLoss: 1.09685,
        takeProfit: 1.10585,
      });
      w.flush(ok('x'));
      await t.settle();
      expect(t.notify.success).toHaveBeenCalledWith(
        'Move of order 601 to 1.09985 sent; the order changes when the EA confirms.',
      );
      expect(t.byId('ladder-records')).toBeNull();
      await t.advance(4);
      t.http.expectNone((r) => r.url.includes('command-status'));
    });

    it('armed: a drop moves at once and × cancels at once', async () => {
      await start({ on: false });
      await arm();
      await t.drop(1.09985);
      expect(t.byId('ladder-dialog')).toBeNull();
      let [w] = t.writes();
      expect(w.request.url).toContain('/move-entry');
      w.flush(ok('x'));
      await t.settle();
      await t.clickX();
      [w] = t.writes();
      expect(w.request.url).toContain('/order/601/cancel');
      w.flush(ok('Cancelling'));
      await t.settle();
    });

    it('cancel and OCO cancel keep their dialog and their words', async () => {
      await start({ on: false, groups: [pair()] });
      await t.clickX();
      expect(t.byId('ladder-dialog')!.textContent).toContain('Cancel the OCO pair');
      expect(t.byId('ladder-cancel-account')).toBeNull();
      await t.confirm();
      const [w] = t.writes();
      expect([w.request.method, w.request.url]).toEqual([
        'DELETE',
        expect.stringContaining('/order/oco/12'),
      ]);
      w.error(new ProgressEvent('error'));
      await t.settle();
      expect(t.byId('ladder-dialog-error')!.textContent).toContain('The cancel was not sent');
    });
  });

  describe('the boxes show what the ladder uses', () => {
    const box = (id: string) => t.byId(id) as HTMLSelectElement;
    const shown = (id: string) => box(id).selectedOptions[0]?.textContent?.trim();
    const pick = async (id: string, value: string) => {
      box(id).value = value;
      box(id).dispatchEvent(new Event('change'));
      await t.settle();
    };
    const desk = (id: number) => ({
      id,
      accountId: String(id),
      accountName: `Desk ${id}`,
      accountType: 'Demo',
    });
    afterEach(() => appStorage.removeItem(ARM_IDLE_STORAGE_KEY));

    it('account: from the first paint, and after a change', async () => {
      await start();
      expect(t.c.accountId()).toBe(17);
      expect(shown('ladder-account')).toContain('Desk 17');
      await pick('ladder-account', '24');
      expect(t.c.accountId()).toBe(24);
      expect(shown('ladder-account')).toContain('Desk 24');
      t.c.setAccount('17');
      await t.settle();
      expect(shown('ladder-account')).toContain('Desk 17');
      await pick('ladder-account', '');
      expect(shown('ladder-account')).toBe('Account…');
    });

    it('account: when the list arrives late, changes order, or no longer has it', async () => {
      t = setup();
      t.accounts.set([]);
      await t.settle();
      expect(t.c.accountId()).toBe(17);
      expect(shown('ladder-account')).toBe('Account #17 (not available now)');
      t.accounts.set([desk(24), desk(17)]);
      await t.settle();
      expect(shown('ladder-account')).toContain('Desk 17');
      t.accounts.set([desk(17), desk(30), desk(24)]);
      await t.settle();
      expect(shown('ladder-account')).toContain('Desk 17');
      t.accounts.set([desk(24)]);
      await t.settle();
      expect(t.c.accountId()).toBe(17);
      expect(shown('ladder-account')).toBe('Account #17 (not available now)');
      t.accounts.set([desk(24), desk(17)]);
      await t.settle();
      expect(shown('ladder-account')).toContain('Desk 17');
      expect(box('ladder-account').options).toHaveLength(3);
    });

    it('idle time: the default, a stored choice, and a stored value that is not a choice', async () => {
      await start();
      expect(t.c.arming.idleMinutes()).toBe(5);
      expect(shown('ladder-arm-idle')).toBe('idle 5 min');
      await pick('ladder-arm-idle', '1');
      expect(t.c.arming.idleMinutes()).toBe(1);
      expect(shown('ladder-arm-idle')).toBe('idle 1 min');
      for (const [stored, used] of [
        ['10', 10],
        ['7', 5],
        ['', 5],
      ] as const) {
        t.fixture.destroy();
        TestBed.resetTestingModule();
        appStorage.setItem(ARM_IDLE_STORAGE_KEY, stored);
        await start();
        expect(t.c.arming.idleMinutes()).toBe(used);
        expect(shown('ladder-arm-idle')).toBe(`idle ${used} min`);
      }
    });

    it('zoom: from the first paint, and after a change', async () => {
      t = setup();
      t.c.rowTicks.set(10);
      await t.settle();
      expect(shown('ladder-zoom')).toBe('10');
      await pick('ladder-zoom', '25');
      expect(t.c.rowTicks()).toBe(25);
      expect(shown('ladder-zoom')).toBe('25');
      t.c.setRowTicks('1');
      await t.settle();
      expect(shown('ladder-zoom')).toBe('1');
    });
  });

  describe('move', () => {
    it('shows old and new values and the account, sends once confirmed and is done only when the EA says so', async () => {
      await start();
      await readyMove();
      expect(t.byId('ladder-edit-account')!.textContent).toContain('Desk 17 (#17) · Demo');
      expect(t.byId('ladder-real-marker')).toBeNull();
      expect(t.byId('ladder-edit-entry')!.textContent).toMatch(/1\.09990\s*1\.09985/);
      expect(t.byId('ladder-edit-stop')!.textContent).toMatch(/1\.09690\s*1\.09685/);
      expect(t.byId('ladder-edit-target')!.textContent).toMatch(/1\.10590\s*1\.10585/);
      expect(t.writes()).toEqual([]);
      await t.confirm();
      const [w, ...more] = t.writes();
      expect(more).toEqual([]);
      expect(w.request.body).toMatchObject({
        price: 1.09985,
        stopLoss: 1.09685,
        takeProfit: 1.10585,
      });
      w.flush(ok('x'));
      await t.settle();
      expect(t.byId('ladder-dialog')).toBeNull();
      expect(t.records()).toContain('waiting for the EA');
      await t.advance(2);
      t.http
        .expectOne((r) => r.url.includes('command-status'))
        .flush(ok({ acknowledged: true, succeeded: true, result: 'done' }));
      await t.settle();
      expect(t.records()).toContain('Confirmed by the EA');
    });

    it('one-click does not skip the confirmation', async () => {
      await start();
      await arm();
      await readyMove();
      expect(t.byId('ladder-edit')).not.toBeNull();
      expect(t.writes()).toEqual([]);
    });

    it('a listed REAL account is marked and its button says so', async () => {
      await start({ account: 27, type: 'Real' });
      await readyMove();
      expect(t.byId('ladder-real-marker')!.textContent).toBe('REAL ACCOUNT');
      expect(t.confirmButton()!.textContent!.trim()).toBe('Apply to real account');
      expect(t.confirmButton()!.disabled).toBe(false);
    });

    it.each([
      ['a real account not on the list', { account: 28, type: 'Real' }, '#28 is not enabled'],
      ['a listed demo that reads Real', { account: 17, type: 'Real' }, 'limited to Demo'],
      ['a listed real that reads Demo', { account: 27, type: 'Demo' }, 'mismatch'],
      ['the chart switch off', { chart: { ...LISTS, enabled: false } }, 'switched off'],
      ['a partly filled order', { order: { status: 'PartialFill' } }, 'working at the broker'],
    ])('refuses %s before asking the engine', async (_n, o, why) => {
      await start(o as Options);
      await t.drop(1.09985);
      t.http.expectNone((r) => r.url.endsWith('move-preview'));
      expect(t.byId('ladder-edit-problems')!.textContent).toContain(why);
      expect(t.confirmButton()!.disabled).toBe(true);
      await t.c.confirm();
      expect(t.writes()).toEqual([]);
    });

    it('a preview that names another account type is not trusted', async () => {
      await start();
      await t.drop(1.09985);
      t.previewOf({ accountType: 'Real' });
      await t.settle();
      expect(t.byId('ladder-edit-problems')!.textContent).toContain('is not known');
      expect(t.confirmButton()!.disabled).toBe(true);
    });

    it('a missing, undated or stale quote refuses it; a quote that ages in the dialog turns it off', async () => {
      await start();
      for (const q of [null, { bid: 1.1, ask: 1.10002 }]) {
        t.set('quote', q);
        await t.drop(1.09985);
        expect(t.byId('ladder-edit-problems')!.textContent).toContain('side of the market');
        t.c.closeAction();
        await t.settle();
      }
      t.quoteNow();
      await readyMove();
      expect(t.confirmButton()!.disabled).toBe(false);
      await t.advance(7, false);
      expect(t.byId('ladder-edit-problems')!.textContent).toContain('s old');
      expect(t.confirmButton()!.disabled).toBe(true);
    });

    it('the state is judged again at the click, not at the last tick', async () => {
      await start();
      await readyMove();
      // The quote is 6 s old now, but the panel's clock has not ticked.
      vi.setSystemTime(Date.now() + 6_000);
      expect(t.confirmButton()!.disabled).toBe(false);
      await t.confirm();
      expect(t.writes()).toEqual([]);
      expect(t.byId('ladder-dialog-error')!.textContent).toContain('s old');
    });

    it('an order that changed, a price that moved or a check over 30 s needs a new check', async () => {
      await start();
      await readyMove();
      t.state.orders = [row({ stopLoss: 1.0965 })];
      await t.advance(3);
      expect(t.byId('ladder-edit-stale')!.textContent).toContain('The order changed');
      expect(t.confirmButton()!.disabled).toBe(true);
      t.byId('ladder-edit-recheck')!.click();
      await t.settle();
      // The new check uses the order as it is now.
      expect(t.previewOf().request.body.stopLoss).toBeCloseTo(1.09645, 5);
      await t.settle();
      expect(t.confirmButton()!.disabled).toBe(false);
      t.quoteNow(1.1003, 1.10032);
      await t.settle();
      expect(t.byId('ladder-edit-stale')!.textContent).toContain('ticks since the check');
      t.quoteNow();
      await t.advance(31);
      expect(t.byId('ladder-edit-stale')!.textContent).toContain('more than 30 s old');
    });

    it('a double click sends one move', async () => {
      await start();
      await readyMove();
      void t.c.confirm();
      void t.c.confirm();
      await t.settle();
      const sent = t.writes();
      expect(sent).toHaveLength(1);
      sent[0].flush(ok('x'));
      await t.settle();
      // And none while it waits for the EA.
      await t.drop(1.09983);
      expect(t.byId('ladder-dialog')).toBeNull();
      expect(t.byId('ladder-hint')!.textContent).toContain('still waiting');
    });

    it('a refusal keeps the dialog, says why and needs a new check', async () => {
      await start();
      await readyMove();
      await t.confirm();
      t.writes()[0].flush(no('Stop too close'));
      await t.settle();
      expect(t.byId('ladder-dialog-error')!.textContent).toContain('Stop too close');
      expect(t.confirmButton()!.disabled).toBe(true);
      expect(t.records()).toContain('Refused');
    });

    it('no answer = unknown, and the order is held until two more reads have completed', async () => {
      await start();
      await readyMove();
      t.state.readFails = true;
      await t.confirm();
      t.writes()[0].error(new ProgressEvent('error'));
      await t.settle();
      expect(t.records()).toContain('Outcome unknown');
      expect(t.records()).toContain('may or may not have been applied');
      // Failed reads do not count.
      await t.advance(10);
      await t.drop(1.09985);
      expect(t.byId('ladder-hint')!.textContent).toContain('unknown');
      expect(t.byId('ladder-dialog')).toBeNull();
      // Dismissing the record does not lift the hold either.
      t.el.querySelector<HTMLButtonElement>('[aria-label="Dismiss"]')!.click();
      t.state.readFails = false;
      await t.advance(3);
      await t.drop(1.09985);
      expect(t.byId('ladder-dialog')).toBeNull();
      await t.advance(3);
      await readyMove();
      expect(t.confirmButton()!.disabled).toBe(false);
    });

    it.each([
      'order modify: no broker confirmation within 30000 ms',
      'EA restarted before the broker confirmed the trade request - check',
      'Execution failed',
      'order modify: ',
      '',
    ])('EA failure "%s" is unknown, not a refusal', async (result) => {
      await start();
      await readyMove();
      await t.confirm();
      t.writes()[0].flush(ok('x'));
      await t.advance(2);
      t.http
        .expectOne((r) => r.url.includes('command-status'))
        .flush(ok({ acknowledged: true, succeeded: false, result }));
      await t.settle();
      expect(t.records()).toContain('Outcome unknown');
      expect(t.notify.error).not.toHaveBeenCalled();
    });

    it('a real broker refusal is reported as one', async () => {
      await start();
      await readyMove();
      await t.confirm();
      t.writes()[0].flush(ok('x'));
      await t.advance(2);
      t.http
        .expectOne((r) => r.url.includes('command-status'))
        .flush(ok({ acknowledged: true, succeeded: false, result: 'order modify: invalid stops' }));
      await t.settle();
      expect(t.records()).toContain('invalid stops');
      expect(t.records()).toContain('Refused');
    });

    it('an unanswered change survives closing and reopening the panel', async () => {
      await start();
      await readyMove();
      await t.confirm();
      t.writes()[0].flush(ok('x'));
      await t.settle();
      t.fixture.destroy();
      const again = TestBed.createComponent(LadderPanelComponent);
      again.componentRef.setInput('symbol', 'EURUSD');
      again.detectChanges();
      expect(again.nativeElement.textContent).toContain('waiting for the EA');
      again.destroy();
    });

    it('is refused while the chart has an unsettled change for the same order', async () => {
      await start();
      TestBed.inject(ChartPendingService).pending.set([
        {
          correlationId: 'c',
          kind: 'orderStop',
          refId: 601,
          price: 1,
          label: 'O·SL',
          startedAt: Date.now(),
        },
      ]);
      await t.drop(1.09985);
      expect(t.byId('ladder-hint')!.textContent).toContain('sent from the chart');
    });

    it('the switch flipping drops an open dialog', async () => {
      await start();
      await readyMove();
      TestBed.inject(FeatureFlagsService).set('ladder-live-edit-safety', false);
      await t.settle();
      expect(t.byId('ladder-dialog')).toBeNull();
    });
  });

  describe('cancel', () => {
    it('works on a real account outside every list with no quote, and names and marks it', async () => {
      await start({ account: 28, type: 'Real', chart: false });
      t.set('quote', null);
      await t.clickX();
      expect(t.byId('ladder-cancel-account')!.textContent).toContain('Desk 28 (#28) · Real');
      expect(t.byId('ladder-real-marker')!.textContent).toBe('REAL ACCOUNT');
      expect(t.confirmButton()!.textContent).toContain('on the real account');
      expect(t.confirmButton()!.disabled).toBe(false);
      await t.confirm();
      const [w] = t.writes();
      expect(w.request.url).toContain('/order/601/cancel');
      w.flush(ok('Cancelling', { message: 'Cancel sent to the EA' }));
      await t.settle();
      expect(t.records()).toContain('waiting for the EA');
      expect(t.records()).toContain('REAL ACCOUNT');
    });

    it('works when the account is not in the account list at all', async () => {
      await start();
      t.accounts.set([]);
      await t.clickX();
      expect(t.byId('ladder-cancel-account')!.textContent).toContain('type not known');
      await t.confirm();
      t.writes()[0].flush(ok('Cancelled'));
      await t.settle();
      expect(t.records()).toContain('no broker order');
    });

    it('armed: × cancels at once, and a second × sends nothing more', async () => {
      await start();
      await arm();
      t.c.askCancel(t.chip());
      t.c.askCancel(t.chip());
      await t.settle();
      const sent = t.writes();
      expect(sent).toHaveLength(1);
      expect(t.byId('ladder-hint')!.textContent).toContain('already been sent');
      sent[0].flush(ok('Cancelling'));
      await t.settle();
      expect(t.records()).toContain('Desk 17 (#17) · Demo');
    });

    it('a double click in the dialog sends one cancel', async () => {
      await start();
      await t.clickX();
      void t.c.confirm();
      void t.c.confirm();
      await t.settle();
      const sent = t.writes();
      expect(sent).toHaveLength(1);
      sent[0].flush(ok('Cancelling'));
      await t.settle();
      expect(t.byId('ladder-dialog')).toBeNull();
    });

    it('an unknown outcome is said, never "not sent", and the person can cancel again at once', async () => {
      await start();
      await t.clickX();
      await t.confirm();
      t.writes()[0].error(new ProgressEvent('error'));
      await t.settle();
      expect(t.records()).toContain('may or may not have been applied');
      await t.clickX();
      expect(t.confirmButton()!.disabled).toBe(false);
      await t.confirm();
      t.writes()[0].flush(ok('Cancelling'));
      await t.settle();
    });

    it('a cancel the EA never answers says so after two minutes and can be sent again', async () => {
      await start();
      await t.clickX();
      await t.confirm();
      t.writes()[0].flush(ok('Cancelling'));
      for (let i = 0; i < 125; i++) {
        await t.advance(1);
        t.http
          .match((r) => r.url.includes('command-status'))
          .forEach((r) => r.flush(ok({ acknowledged: false })));
      }
      expect(t.records()).toContain('No answer from the EA in two minutes');
      await t.clickX();
      expect(t.confirmButton()!.disabled).toBe(false);
    });

    it('is not held up by a new order that is still being sent', async () => {
      await start();
      t.c.busy.set(true);
      t.c.inFlight.set(true);
      await t.clickX();
      await t.confirm();
      expect(t.writes()).toHaveLength(1);
    });

    it('is possible while a move of the same order is unknown', async () => {
      await start();
      await readyMove();
      await t.confirm();
      t.writes()[0].error(new ProgressEvent('error'));
      await t.settle();
      await t.clickX();
      await t.confirm();
      expect(t.writes()).toHaveLength(1);
    });

    it('keeps its permission check', async () => {
      await start({ permissions: [Permission.AccessTrader] });
      await t.clickX();
      expect(t.byId('ladder-hint')!.textContent).toContain(Permission.OrdersCancel);
      expect(t.byId('ladder-dialog')).toBeNull();
    });
  });

  describe('OCO cancel', () => {
    const open = async (o: Options = {}) => {
      await start({ account: 28, type: 'Real', groups: [pair({ tradingAccountId: 28 })], ...o });
      await t.clickX();
      await t.confirm();
      return t.writes()[0];
    };

    it('names the real account, sends one DELETE and does not call "accepted" done', async () => {
      const w = await open();
      expect([w.request.method, w.request.url]).toEqual([
        'DELETE',
        expect.stringContaining('/order/oco/12'),
      ]);
      w.flush(ok(pair({ status: 'Cancelling' })));
      await t.settle();
      expect(t.records()).toContain('Desk 28 (#28) · Real');
      expect(t.records()).toContain('waiting for the legs');
      await t.clickX();
      expect(t.byId('ladder-hint')!.textContent).toContain('already been sent');
      t.state.groups = [];
      await t.advance(3);
      expect(t.records()).toContain('no longer lists the pair as open');
    });

    it('a pair that had already filled is a warning, not a success', async () => {
      (await open()).flush(
        ok(pair({ status: 'Completed' }), { message: 'OCO 12 is already Completed.' }),
      );
      await t.settle();
      expect(t.notify.success).not.toHaveBeenCalled();
      expect(t.notify.warning).toHaveBeenCalledWith(expect.stringContaining('Completed'));
    });

    it('recorded but not carried out (-206): not a refusal, not done, and it can be cancelled again', async () => {
      const said = 'OCO 12: the cancel is recorded, but not carried out yet for leg 2.';
      (await open()).flush({ ...no(said, '-206'), data: pair({ status: 'NeedsAttention' }) });
      await t.settle();
      expect(t.records()).toContain('not settled: check MT5 before trying again');
      expect(t.records()).toContain(said);
      expect(t.records()).not.toContain('Refused');
      expect(t.byId('ladder-dialog')).toBeNull();
      expect(t.notify.success).not.toHaveBeenCalled();
      expect(t.notify.warning).toHaveBeenCalledWith(expect.stringContaining(said));
      await t.clickX();
      expect(t.confirmButton()!.disabled).toBe(false);
    });

    it('no answer = unknown, and it can be cancelled again', async () => {
      (await open()).error(new ProgressEvent('error'));
      await t.settle();
      expect(t.records()).toContain('Outcome unknown');
      await t.clickX();
      expect(t.confirmButton()!.disabled).toBe(false);
    });
  });

  describe('new orders', () => {
    const ATR = { atr: { value: 0.001 }, canSubmit: true, gates: [], account: {} };
    const previews = () => t.http.match((r) => r.url.endsWith('/trade-signal/preview'));
    const answerPreviews = async () => {
      for (let i = 0; i < 4; i++) {
        previews().forEach((r) => r.flush(ok(ATR)));
        await t.settle();
      }
    };
    const ocoPosts = () => t.writes().filter((r) => r.request.url.endsWith('/order/oco'));
    const cell = async (price: number, column: 'bid' | 'ask', shiftKey = false) => {
      t.byId(`${column}-${Math.round(price * 1e5)}`)!.dispatchEvent(
        new MouseEvent('click', { shiftKey }),
      );
      await t.settle();
    };
    const buyMarket = async () => {
      t.byId('ladder-buy-mkt')!.click();
      await t.settle();
    };
    const ocoClicks = async () => {
      t.byId('ladder-oco')!.click();
      await t.settle();
      await cell(1.09985, 'bid');
      await cell(1.1001, 'ask');
    };
    /** `submit` reserves an id in storage under a lock: replaced, so only the ladder is under test. */
    let submit: ReturnType<typeof vi.fn>;
    const live = async (o: Options = {}) => {
      await start(o);
      submit = vi.fn(() => of(ok({ tradeSignalId: 5 })));
      (t.c as unknown as { trading: { submit: unknown } }).trading.submit = submit;
      t.c.setMode('Live');
      await t.settle();
    };
    /** The two changes an operator can make while something is under way. */
    const change = {
      account: () => t.c.setAccount('24'),
      symbol: () => t.set('symbol', 'GBPUSD'),
    };
    const said = () =>
      [...t.notify.warning.mock.calls.map((c) => c[0]), t.byId('ladder-hint')?.textContent]
        .filter(Boolean)
        .join(' ');

    describe.each([
      ['Demo', 17, true],
      ['Demo', 17, false],
      ['Real', 27, true],
      ['Real', 27, false],
    ])('one-click switched off, on a %s account (#%s, safety switch %s)', (type, account, on) => {
      const switchedOff = () => live({ on, account, type, oneClick: false });
      /** The arming dialog, opened past its button, and its own confirm button. */
      const confirmArming = async () => {
        const ctx = (t.c as unknown as { context(): never }).context();
        t.c.action.set({ type: 'arm', ctx });
        await t.c.confirm();
        await t.settle();
      };
      /** An arming that exists anyway, past the button and the service's own arm(). */
      const forced = async () => {
        const at = Date.now();
        const s = TestBed.inject(LadderArmingService) as unknown as {
          state: { set(a: object): void };
        };
        s.state.set({ accountId: account, symbol: 'EURUSD', armedAt: at, lastActivityAt: at });
        await t.settle();
      };

      it('cannot be armed, and says why below the rows', async () => {
        await switchedOff();
        const button = t.byId('ladder-arm') as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        expect(button.title).toBe(ONE_CLICK_OFF_TEXT);
        const text = t.byId('ladder-one-click-off')!;
        expect(text.textContent).toBe(ONE_CLICK_OFF_TEXT);
        expect(button.getAttribute('aria-describedby')).toBe(text.id);
        const rows = t.byId('ladder-grid')!;
        expect(rows.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        t.c.askArm();
        await arm();
        // Nor by the dialog's own button, were it open.
        await confirmArming();
        expect(TestBed.inject(LadderArmingService).arming()).toBeNull();
        expect(t.byId('ladder-armed')).toBeNull();
      });

      it('were one-click available, the same steps would arm it', async () => {
        await live({ on, account, type });
        await confirmArming();
        expect(TestBed.inject(LadderArmingService).isArmedFor(account, 'EURUSD')).toBe(true);
      });

      it('an arming that is there anyway sends nothing: every order, pair, cancel and move asks', async () => {
        await switchedOff();
        await forced();
        expect(t.byId('ladder-armed')).toBeNull();
        const asked = async (label: string) => {
          await answerPreviews();
          expect(t.byId('ladder-dialog'), label).not.toBeNull();
          expect(submit, label).not.toHaveBeenCalled();
          expect(t.writes(), label).toEqual([]);
          t.c.closeAction();
          await forced();
        };
        await cell(1.09985, 'bid');
        await answerPreviews();
        expect(t.byId('ladder-dialog')!.textContent).toContain('1.09985');
        await asked('price');
        await buyMarket();
        await asked('market');
        await ocoClicks();
        await asked('pair');
        await t.clickX();
        await asked('cancel');
        await t.drop(1.09985);
        t.previewOf();
        await t.settle();
        await asked('move');
      });
    });

    describe.each([true, false])('the rows move under the pointer, switch %s', (on) => {
      let top: number;
      let under: Element | null;
      const el = (id: string) => t.byId(id)!;
      const bid = (price: number) => el(`bid-${Math.round(price * 1e5)}`);
      const event = (type: string, on: Element, x: number, y: number, pointerType = 'mouse') => {
        const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, detail: 1 });
        Object.defineProperty(e, 'pointerType', { value: pointerType });
        on.dispatchEvent(e);
      };
      /** The person moves the pointer onto `target`. */
      const aimAt = (target: Element, x = 950, y = 700) => {
        under = target;
        event('pointermove', target, x, y);
      };
      /** Press and click where the pointer rests: on whatever lies there. */
      const press = async (pointerType = 'mouse', x = 950, y = 700) => {
        event('pointerdown', under!, x, y, pointerType);
        event('click', under!, x, y, pointerType);
        await t.settle();
        await answerPreviews();
      };
      /** A notice above the page: the rows go down by `by` px and `to` lies under the pointer. */
      const shift = async (to: Element, by = 40.5) => {
        top += by;
        under = to;
        event('pointermove', to, 950, 700);
        await t.settle();
      };
      const begin = async (armed: boolean, o: Options = {}) => {
        await live({ on, ...o });
        top = 500;
        el('ladder-grid').getBoundingClientRect = () => ({ top, left: 900 }) as DOMRect;
        (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => under;
        if (armed) await arm();
        // The ATR is there before the first click.
        await cell(1.09985, 'bid');
        await answerPreviews();
        t.c.closeAction();
        await t.settle();
        submit.mockClear();
      };
      const nothingSent = () => {
        expect(submit).not.toHaveBeenCalled();
        expect(t.writes()).toEqual([]);
      };

      it('armed: an aimed row is sent, once', async () => {
        await begin(true);
        aimAt(bid(1.09985));
        await t.advance(2);
        await press();
        expect(submit).toHaveBeenCalledTimes(1);
        expect(submit.mock.calls[0][0]).toMatchObject({ entryPrice: 1.09985 });
      });

      it.each([-2_000, 2_000])(
        'armed: a system clock that jumps by %s ms does not touch the wait after a shift',
        async (by) => {
          await begin(true);
          aimAt(bid(1.09985));
          await shift(bid(1.09987));
          aimAt(bid(1.09986), 950, 740);
          // From here on the clock is wrong, for the click and for the one after the wait.
          vi.setSystemTime(Date.now() + by);
          await press('mouse', 950, 740);
          nothingSent();
          await t.advance(2);
          await press('mouse', 950, 740);
          expect(submit).toHaveBeenCalledTimes(1);
          expect(submit.mock.calls[0][0]).toMatchObject({ entryPrice: 1.09986 });
        },
      );

      it.each([0, 5])('armed: another row after %s s is not sent, and is named', async (s) => {
        await begin(true);
        aimAt(bid(1.09985));
        await t.advance(2);
        await shift(bid(1.09987));
        await t.advance(s);
        await press();
        nothingSent();
        expect(el('ladder-hint').textContent).toContain('bid 1.09987');
        expect(t.byId('ladder-dialog')).toBeNull();
      });

      it('armed: 1 px is no new aim; a row away is one', async () => {
        await begin(true);
        aimAt(bid(1.09985));
        await t.advance(2);
        await shift(bid(1.09987));
        await t.advance(5);
        aimAt(bid(1.09987), 951, 700);
        await press('mouse', 951, 700);
        nothingSent();
        aimAt(bid(1.09986), 951, 720);
        await press('mouse', 951, 720);
        expect(submit).toHaveBeenCalledTimes(1);
        expect(submit.mock.calls[0][0]).toMatchObject({ entryPrice: 1.09986 });
      });

      it('armed: a second click on the row the refusal named is sent, a double click is not', async () => {
        await begin(true);
        aimAt(bid(1.09985));
        await t.advance(2);
        await shift(bid(1.09987));
        await t.advance(5);
        await press();
        await press();
        nothingSent();
        await t.advance(2);
        await press();
        expect(submit).toHaveBeenCalledTimes(1);
      });

      it('armed: touch waits a second after a shift', async () => {
        await begin(true);
        aimAt(bid(1.09985));
        await shift(bid(1.09987));
        await press('touch');
        nothingSent();
        await t.advance(2);
        await press('touch');
        expect(submit).toHaveBeenCalledTimes(1);
      });

      it('armed: the market buttons', async () => {
        await begin(true);
        aimAt(el('ladder-sell-mkt'));
        await t.advance(2);
        await shift(el('ladder-buy-mkt'));
        await t.advance(5);
        await press();
        nothingSent();
        expect(el('ladder-hint').textContent).toContain('Buy at market');
      });

      it('armed: a cross that was not aimed at cancels nothing', async () => {
        await begin(true);
        aimAt(bid(1.09985));
        await t.advance(2);
        await shift(t.el.querySelector('.chip .x')!);
        await t.advance(5);
        await press();
        nothingSent();
        expect(el('ladder-hint').textContent).toContain('cancel order 601');
      });

      it('a dialog for another row than the aimed one says so, for the aimed one it does not', async () => {
        await begin(false);
        aimAt(bid(1.09985));
        await t.advance(2);
        await press();
        expect(el('ladder-dialog').textContent).toContain('1.09985');
        expect(t.byId('ladder-dialog-surprise')).toBeNull();
        t.c.closeAction();
        await t.settle();
        aimAt(bid(1.09985), 950, 640);
        await t.advance(2);
        under = bid(1.09987);
        top += 40.5;
        await press('mouse', 950, 640);
        const said = el('ladder-dialog-surprise').textContent;
        expect(said).toContain('This is for bid 1.09987');
        expect(said).toContain('not for bid 1.09985');
        nothingSent();
      });

      it.each([true, false])(
        'the rows wait while the pointer is over them (armed %s)',
        async (armed) => {
          await begin(armed);
          aimAt(bid(1.09985));
          await t.settle();
          const first = t.c.rows()[0].index;
          t.market(1.1003, 1.10032);
          await t.settle();
          expect(t.c.rows()[0].index).toBe(first);
          expect(t.byId('ladder-away')).not.toBeNull();
          t.c.recentre();
          await t.settle();
          expect(t.c.rows()[0].index).toBe(first + 30);
          expect(t.byId('ladder-away')).toBeNull();
        },
      );

      it('armed: the second leg of a pair', async () => {
        await begin(true);
        el('ladder-oco').click();
        await t.settle();
        aimAt(bid(1.09985));
        await t.advance(2);
        await press();
        const ask = (price: number) => el(`ask-${Math.round(price * 1e5)}`);
        aimAt(ask(1.1001), 950, 640);
        await t.advance(2);
        top += 40.5;
        under = ask(1.10012);
        await press('mouse', 950, 640);
        expect(ocoPosts()).toEqual([]);
        nothingSent();
        expect(el('ladder-hint').textContent).toContain('ask 1.10012');
      });

      it('a pair started unarmed is dropped by arming: its second leg sends nothing', async () => {
        await begin(false);
        el('ladder-oco').click();
        await t.settle();
        aimAt(bid(1.09985));
        await t.advance(2);
        await press();
        expect(t.c.ocoFirst()).not.toBeNull();
        const ctx = (t.c as unknown as { context(): never }).context();
        t.c.action.set({ type: 'arm', ctx });
        await t.c.confirm();
        await t.settle();
        expect(t.byId('ladder-armed')).not.toBeNull();
        const told = t.byId('ladder-hint')?.textContent;
        aimAt(el('ask-110010'), 950, 640);
        await t.advance(2);
        await press('mouse', 950, 640);
        expect(ocoPosts()).toEqual([]);
        nothingSent();
        expect(told).toContain('OCO pair was dropped');
      });

      it('armed: the person scrolls the rows, and the next click waits too', async () => {
        await begin(true);
        aimAt(bid(1.09985));
        await t.advance(2);
        t.c.onWheel(new WheelEvent('wheel', { deltaY: 1 }));
        await t.settle();
        under = bid(1.09983);
        await press();
        nothingSent();
        await t.advance(2);
        await press();
        expect(submit).toHaveBeenCalledTimes(1);
        expect(submit.mock.calls[0][0]).toMatchObject({ entryPrice: 1.09983 });
      });

      it('the cancel dialog for another order than the aimed one says so', async () => {
        await begin(false);
        aimAt(bid(1.09985));
        await t.advance(2);
        top += 40.5;
        under = t.el.querySelector('.chip .x')!;
        await press();
        expect(el('ladder-dialog-surprise').textContent).toContain('cancel order 601');
        nothingSent();
      });

      it('armed, a drop: only on the row the pointer was moved to', async () => {
        await begin(true);
        const chip = t.el.querySelector('.chip')!;
        aimAt(chip, 900, 640);
        await t.advance(2);
        event('pointerdown', chip, 900, 640);
        aimAt(bid(1.09985));
        await t.advance(2);
        top += 40.5;
        under = bid(1.09983);
        event('pointerup', under, 950, 700);
        await t.settle();
        if (on) {
          // Always a dialog with this switch, armed or not; it names the price.
          expect(el('ladder-dialog').textContent).toContain('1.09983');
          t.previewOf();
          await t.settle();
        } else expect(el('ladder-hint').textContent).toContain('row 1.09983');
        nothingSent();
      });

      it('a message above the rows takes no place of its own', async () => {
        await begin(false);
        const say = el('ladder-say');
        const lines = say.parentElement!.children.length;
        t.c.hint.set('A message.');
        await t.settle();
        expect(say.contains(el('ladder-hint'))).toBe(true);
        expect(say.parentElement!.children.length).toBe(lines);
      });

      it('keys: the focused cell keeps its price when the rows shift, and Enter sends that price', async () => {
        await begin(true);
        const cellEl = bid(1.09985);
        cellEl.focus();
        const first = t.c.rows()[0].index;
        t.market(1.10003, 1.10005);
        t.c.recentre();
        await t.settle();
        expect(t.c.rows()[0].index).toBe(first + 3);
        expect(document.activeElement).toBe(cellEl);
        expect(cellEl.getAttribute('data-testid')).toBe('bid-109985');
        cellEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await t.settle();
        await answerPreviews();
        expect(submit).toHaveBeenCalledTimes(1);
        expect(submit.mock.calls[0][0]).toMatchObject({ entryPrice: 1.09985 });
      });
    });

    describe.each([true, false])('with the switch %s', (on) => {
      it('limit and market orders: the dialog, or one click when armed on a listed account', async () => {
        await live({ on });
        await cell(1.09985, 'bid');
        await answerPreviews();
        expect(submit).not.toHaveBeenCalled();
        expect(t.confirmButton()!.textContent).toContain('Send live order');
        await t.confirm();
        expect(submit).toHaveBeenCalledTimes(1);
        await arm();
        await cell(1.09983, 'bid');
        await answerPreviews();
        expect(submit).toHaveBeenCalledTimes(2);
        await buyMarket();
        await answerPreviews();
        expect(submit).toHaveBeenCalledTimes(3);
        expect(t.byId('ladder-dialog')).toBeNull();
      });

      it('an OCO pair: the dialog, or the second click when armed', async () => {
        await live({ on });
        await ocoClicks();
        await answerPreviews();
        expect(ocoPosts()).toEqual([]);
        await t.confirm();
        ocoPosts()[0].flush(ok({ message: 'made' }));
        await t.settle();
        await arm();
        await ocoClicks();
        await answerPreviews();
        expect(ocoPosts()).toHaveLength(1);
      });

      it.each([false, true])(
        'every order says the kind that was clicked (armed %s)',
        async (one) => {
          await live({ on });
          const go = async () => {
            await answerPreviews();
            if (!one) await t.confirm();
          };
          for (const [price, column, shift, kind] of [
            [1.09985, 'bid', false, 'Limit'],
            [1.1001, 'ask', false, 'Limit'],
            [1.1001, 'ask', true, 'Stop'],
            [1.09985, 'bid', true, 'Stop'],
          ] as const) {
            if (one) await arm();
            submit.mockClear();
            await cell(price, column, shift);
            await go();
            expect(submit).toHaveBeenCalledTimes(1);
            expect(submit.mock.calls[0][0]).toMatchObject({
              entryPrice: price,
              expectedEntryType: kind,
            });
          }
          submit.mockClear();
          await buyMarket();
          await go();
          expect(submit.mock.calls[0][0]).not.toHaveProperty('expectedEntryType');
          await ocoClicks();
          await go();
          const [pair] = ocoPosts();
          expect(
            pair.request.body.legs.map((l: { expectedEntryType?: string }) => l.expectedEntryType),
          ).toEqual(['Limit', 'Limit']);
        },
      );

      it.each([false, true])(
        'old prices start no new order, and say so (armed %s)',
        async (one) => {
          await live({ on });
          if (one) await arm();
          t.bookAged(11);
          await t.settle();
          for (const click of [() => cell(1.09985, 'bid'), buyMarket]) {
            await click();
            expect(t.byId('ladder-hint')!.textContent).toContain('11 s old (over 10 s)');
          }
          expect(previews()).toEqual([]);
          expect(t.byId('ladder-dialog')).toBeNull();
          expect(submit).not.toHaveBeenCalled();
          // A new price: the same click works.
          t.bookAged(0);
          await t.settle();
          await cell(1.09985, 'bid');
          await answerPreviews();
          if (!one) await t.confirm();
          expect(submit).toHaveBeenCalledTimes(1);
        },
      );

      it.each(['limit', 'market', 'oco'] as const)(
        'prices that went old behind the dialog: Confirm sends nothing (%s)',
        async (kind) => {
          await live({ on });
          if (kind === 'oco') await ocoClicks();
          else if (kind === 'limit') await cell(1.09985, 'bid');
          else await buyMarket();
          await answerPreviews();
          t.bookAged(11);
          await t.settle();
          await t.confirm();
          expect(submit).not.toHaveBeenCalled();
          expect(ocoPosts()).toEqual([]);
          expect(t.byId('ladder-dialog-error')!.textContent).toContain('Wait for a new price');
          t.bookAged(0);
          await t.settle();
          await t.confirm();
          expect(submit.mock.calls.length + ocoPosts().length).toBe(1);
        },
      );
    });

    it('prices without a usable time start no new order', async () => {
      await live();
      t.bookAged(-60);
      await t.settle();
      await cell(1.09985, 'bid');
      expect(t.byId('ladder-hint')!.textContent).toContain('no usable time');
      expect(previews()).toEqual([]);
    });

    it('old prices never hold back a cancel', async () => {
      await start();
      t.bookAged(600);
      await t.settle();
      await t.clickX();
      await t.confirm();
      expect(t.writes().map((w) => w.request.url)).toEqual([
        expect.stringContaining('/order/601/cancel'),
      ]);
    });

    describe('the account', () => {
      it.each([
        ['an unlisted Demo', 28, 'Demo'],
        ['an unlisted Real', 28, 'Real'],
        ['a listed id of the wrong type', 17, 'Real'],
      ])('%s: a confirmed order goes, one-click never does', async (_, account, type) => {
        await live({ account, type });
        t.byId('ladder-arm')!.click();
        await t.settle();
        expect(t.byId('ladder-dialog')).toBeNull();
        expect(t.byId('ladder-hint')!.textContent).toContain('One-click is not available');

        // Even if it were armed some other way, the click gets the dialog.
        await arm();
        await cell(1.09985, 'bid');
        await answerPreviews();
        expect(submit).not.toHaveBeenCalled();
        expect(TestBed.inject(LadderArmingService).armed()).toBe(false);
        expect(t.byId('ladder-order-account')!.textContent).toContain(
          `Desk ${account} (#${account}) · ${type}`,
        );
        expect(!!t.byId('ladder-real-marker')).toBe(type === 'Real');
        await t.confirm();
        expect(submit).toHaveBeenCalledTimes(1);

        await arm();
        await ocoClicks();
        await answerPreviews();
        expect(ocoPosts()).toEqual([]);
        expect(t.byId('ladder-order-account')!.textContent).toContain(`(#${account})`);
      });

      it('the listed real account 27 can be armed, by name', async () => {
        await live({ account: 27, type: 'Real' });
        t.byId('ladder-arm')!.click();
        await t.settle();
        expect(t.byId('ladder-order-account')!.textContent).toContain('Desk 27 (#27) · Real');
        expect(t.byId('ladder-order-account')!.textContent).toContain('EURUSD');
        await t.confirm();
        expect(TestBed.inject(LadderArmingService).isArmedFor(27, 'EURUSD')).toBe(true);
      });

      it('with live order editing switched off nothing is one-click', async () => {
        await live({ chart: { ...LISTS, enabled: false } });
        t.byId('ladder-arm')!.click();
        await t.settle();
        expect(t.byId('ladder-hint')!.textContent).toContain('One-click is not available');
      });
    });

    describe('the trade-target guard of the order ticket', () => {
      it.each([
        ['Bar Replay', 'replay', true, 'Bar Replay'],
        ['a spread', 'synthetic', true, 'spread or ratio'],
        ['another chart selected', 'activePaneId', 'p2', 'is selected'],
      ])('%s: nothing starts', async (_, input, value, words) => {
        await live();
        await arm();
        t.set(input, value);
        await t.settle();
        await cell(1.09985, 'bid');
        expect(t.byId('ladder-hint')!.textContent).toContain(words);
        await buyMarket();
        t.byId('ladder-oco')!.click();
        await t.settle();
        expect(t.c.ocoMode()).toBe(false);
        t.c.disarm();
        t.byId('ladder-arm')?.click();
        await t.settle();
        expect(previews()).toEqual([]);
        expect(t.byId('ladder-dialog')).toBeNull();
        expect(submit).not.toHaveBeenCalled();
      });

      it('is judged again when the dialog is confirmed', async () => {
        await live();
        await cell(1.09985, 'bid');
        await answerPreviews();
        t.set('replay', true);
        await t.confirm();
        expect(submit).not.toHaveBeenCalled();
        expect(t.byId('ladder-dialog-error')!.textContent).toContain('Bar Replay');
      });
    });

    describe.each(['account', 'symbol'] as const)('the %s changes', (what) => {
      it.each(['single', 'oco'] as const)(
        'with the %s dialog open: it closes, nothing is sent',
        async (kind) => {
          await live();
          if (kind === 'single') await cell(1.09985, 'bid');
          else await ocoClicks();
          await answerPreviews();
          expect(t.byId('ladder-dialog')).not.toBeNull();
          change[what]();
          await t.settle();
          expect(t.byId('ladder-dialog')).toBeNull();
          expect(said()).toContain('Nothing was sent');
          expect(submit).not.toHaveBeenCalled();
          expect(ocoPosts()).toEqual([]);
        },
      );

      it.each(['single', 'oco'] as const)(
        'at the very moment of Confirm (%s): nothing is sent',
        async (kind) => {
          await live();
          if (kind === 'single') await cell(1.09985, 'bid');
          else await ocoClicks();
          await answerPreviews();
          // No render in between: the effect that closes the dialog has not run.
          change[what]();
          void t.c.confirm();
          await t.settle();
          expect(submit).not.toHaveBeenCalled();
          expect(ocoPosts()).toEqual([]);
          expect(said()).toContain('Nothing was sent');
        },
      );

      it.each([
        ['single', false],
        ['single', true],
        ['oco', false],
        ['oco', true],
      ] as const)(
        'during the ATR lookup (%s, armed %s): nothing opens or goes',
        async (kind, armed) => {
          await live();
          if (armed) await arm();
          if (kind === 'single') await cell(1.09985, 'bid');
          else await ocoClicks();
          change[what]();
          await t.settle();
          await answerPreviews();
          expect(t.byId('ladder-dialog')).toBeNull();
          expect(submit).not.toHaveBeenCalled();
          expect(ocoPosts()).toEqual([]);
          expect(said()).toContain('Nothing was sent');
        },
      );

      it('between the two OCO legs: leg 1 is dropped', async () => {
        await live();
        t.byId('ladder-oco')!.click();
        await t.settle();
        await cell(1.09985, 'bid');
        change[what]();
        await t.settle();
        expect(t.c.ocoFirst()).toBeNull();
      });

      it('mid-drag: the drop does nothing', async () => {
        await start();
        const order = t.chip();
        const target = t.el.querySelector('[data-index="109985"]');
        (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => target;
        t.c.startDrag({ preventDefault: () => undefined } as PointerEvent, order);
        change[what]();
        void t.c.onDrop({ clientX: 0, clientY: 0 } as PointerEvent);
        await t.settle();
        expect(t.byId('ladder-dialog')).toBeNull();
        expect(t.http.match((r) => r.url.endsWith('move-preview'))).toEqual([]);
        expect(said()).toContain('Nothing was sent');
      });

      it.each(['move', 'cancel'] as const)('with a %s dialog open: it closes', async (kind) => {
        await start();
        if (kind === 'move') await readyMove();
        else await t.clickX();
        change[what]();
        void t.c.confirm();
        await t.settle();
        expect(t.byId('ladder-dialog')).toBeNull();
        expect(t.writes()).toEqual([]);
      });
    });

    it('changed and changed back during the lookup is a change too', async () => {
      await live();
      await cell(1.09985, 'bid');
      t.c.setAccount('24');
      await t.settle();
      t.c.setAccount('17');
      await t.settle();
      await answerPreviews();
      expect(t.byId('ladder-dialog')).toBeNull();
      expect(submit).not.toHaveBeenCalled();
    });

    it('a slow order never replaces a cancel dialog opened meanwhile', async () => {
      await live();
      await cell(1.09985, 'bid');
      await t.clickX();
      await answerPreviews();
      expect(t.confirmButton()!.textContent).toContain('Cancel the order');
      expect(said()).toContain('another dialog');
    });

    describe('no answer', () => {
      it.each([
        ['a lost connection', () => ocoPosts()[0].error(new ProgressEvent('error'))],
        ['a gateway timeout', () => ocoPosts()[0].flush('', { status: 504, statusText: 'x' })],
        [
          '20 s of silence, then a dropped connection',
          async () => {
            const [w] = ocoPosts();
            await t.advance(21);
            w.error(new ProgressEvent('error'));
          },
        ],
      ])(
        'OCO, %s: unknown, one-click off, a repeat held to the four-minute limit',
        async (_, lose) => {
          await live();
          await arm();
          t.state.readFails = true;
          await ocoClicks();
          await answerPreviews();
          await lose();
          await t.settle();
          const message = t.notify.sticky.mock.calls[0][1] as string;
          expect(message).toContain('may or may not have been created');
          expect(message).toContain('Desk 17 (#17) · Demo');
          expect(JSON.stringify(Object.values(t.notify).map((f) => f.mock.calls))).not.toMatch(
            /not sent/i,
          );
          expect(TestBed.inject(LadderArmingService).armed()).toBe(false);
          expect(t.byId('ladder-dialog')).toBeNull();
          expect(t.records()).toContain('Outcome unknown');

          // The orders cannot be read: a repeat stays held.
          t.byId('ladder-oco')!.click();
          await t.settle();
          expect(t.c.ocoMode()).toBe(false);
          expect(t.byId('ladder-hint')!.textContent).toContain('The last OCO pair');
          // The engine may still be working on it: re-reads do not release it before the limit.
          t.state.readFails = false;
          await t.advance(60);
          t.byId('ladder-oco')!.click();
          await t.settle();
          expect(t.c.ocoMode()).toBe(false);
          await t.advance(100);
          t.byId('ladder-oco')!.click();
          await t.settle();
          expect(t.c.ocoMode()).toBe(false);
          await t.advance(90);
          expect(t.records()).toContain('within four minutes');
          expect(t.records()).toContain('in MT5');
          t.writes();
          await ocoClicks();
          await answerPreviews();
          await t.confirm();
          expect(ocoPosts()).toHaveLength(1);
        },
      );

      it('a late OCO answer replaces the guess', async () => {
        await live();
        await ocoClicks();
        await answerPreviews();
        await t.confirm();
        const [w] = ocoPosts();
        await t.advance(21);
        // The dialog gave up waiting and closed while the request is still open.
        expect(t.byId('ladder-dialog')).toBeNull();
        w.flush(ok({ message: 'OCO 12 created' }));
        await t.settle();
        expect(t.records()).toContain('answered late');
        expect(t.notify.sticky).toHaveBeenCalledWith(
          'success',
          expect.stringContaining('OCO 12 created'),
        );
      });

      describe('the engine answers that the pair failed', () => {
        const preview = (over: object = {}) => ({ canSubmit: true, entryAtMarket: false, ...over });
        const failed = (over: object = {}) => {
          const message = 'Leg 2 was refused: too close to 1.1000. Leg 1 was withdrawn again.';
          const data = { group: null, refusedLeg: 2, previews: [preview(), preview()], message };
          return { ...no(message), data: { ...data, ...over } };
        };
        const send = async () => {
          await live();
          await ocoClicks();
          await answerPreviews();
          await t.confirm();
          return ocoPosts()[0];
        };

        it.each([0, 21])(
          'leg 2 refused, answered after %s s: leg 1 may still work, and the orders are listed',
          async (seconds) => {
            const w = await send();
            await t.advance(seconds);
            t.state.orders = [row({ id: 777, side: 'Buy', price: 1.09985, status: 'Pending' })];
            await t.advance(1);
            w.flush(failed());
            await t.settle();
            expect(t.byId('ladder-dialog')).toBeNull();
            const text = t.records();
            expect(text).toContain('One of its two orders may still be working');
            expect(text).toContain('too close to 1.1000');
            const all = text + JSON.stringify(t.notify.sticky.mock.calls);
            expect(all).not.toContain('withdrawn');
            await t.advance(8);
            expect(t.byId('ladder-record-orders')!.textContent).toContain('Buy at 1.09985');
            expect(t.byId('ladder-record-orders')!.textContent).toContain('777');
            expect(t.el.querySelectorAll('[data-testid="ladder-records"] li')).toHaveLength(1);
          },
        );

        it.each([
          ['-206', false],
          ['-409-submission', true],
        ])(
          'code %s: not settled and never a refusal; a repeat held: %s, and it carries the same ID',
          async (code, held) => {
            const w = await send();
            const id = w.request.body.submissionId;
            expect(id).toBeTruthy();
            w.flush(no('Leg 1 (signal 9) is being cancelled.', code as string));
            await t.settle();
            expect(t.byId('ladder-dialog')).toBeNull();
            expect(t.records()).toContain('not settled: check MT5 before trying again');
            expect(t.records()).toContain('Leg 1 (signal 9) is being cancelled.');
            expect(t.records()).not.toMatch(/refused/i);
            expect(t.notify.error).not.toHaveBeenCalled();
            expect(t.notify.sticky).toHaveBeenCalledWith(
              'warning',
              expect.stringContaining('check MT5 before trying again'),
            );
            if (held) {
              t.byId('ladder-oco')!.click();
              await t.settle();
              expect(t.c.ocoMode()).toBe(false);
              expect(t.byId('ladder-hint')!.textContent).toContain('The last OCO pair');
              await t.advance(250);
            }
            await ocoClicks();
            await answerPreviews();
            await t.confirm();
            const [repeat] = ocoPosts();
            expect(repeat.request.body).toEqual(w.request.body);
          },
        );

        it('nothing is left of the pair: an ordinary refusal, and the next one gets a new ID', async () => {
          const w = await send();
          const id = w.request.body.submissionId;
          w.flush(failed({ submissionId: id }));
          await t.settle();
          expect(t.byId('ladder-dialog-error')!.textContent).toContain('too close to 1.1000');
          expect(t.byId('ladder-records')).toBeNull();
          await t.confirm();
          expect(ocoPosts()[0].request.body.submissionId).not.toBe(id);
        });

        it('orders read before the answer are not shown as the state after it', async () => {
          const w = await send();
          t.state.readFails = true;
          await t.advance(1);
          w.flush(failed());
          await t.settle();
          expect(t.byId('ladder-record-orders')!.textContent).toContain('reading them');
          t.state.readFails = false;
          t.state.orders = [];
          await t.advance(8);
          expect(t.byId('ladder-record-orders')!.textContent).toContain('none in the last read');
          t.c.setAccount('24');
          await t.settle();
          expect(t.byId('ladder-record-orders')!.textContent).toContain('choose account #17');
        });

        it('refused by a preview: nothing was sent, so the dialog shows the refusal', async () => {
          const w = await send();
          const message = 'Leg 2 (Sell at 1.1001) would be refused: spread';
          w.flush({
            ...no(message),
            data: { refusedLeg: 2, previews: [preview(), preview({ canSubmit: false })], message },
          });
          await t.settle();
          expect(t.byId('ladder-dialog')!.textContent).toContain('would be refused: spread');
          expect(t.byId('ladder-records')).toBeNull();
        });
      });

      it('a single order: said as unknown, and a stuck one frees the ladder after 20 s', async () => {
        await live();
        submit.mockReturnValue(NEVER);
        await cell(1.09985, 'bid');
        await answerPreviews();
        await t.confirm();
        t.c.closeAction();
        await t.settle();
        expect(t.byId('ladder-dialog')).not.toBeNull();
        await t.advance(21);
        expect(t.byId('ladder-dialog')).toBeNull();
        expect(t.notify.sticky).toHaveBeenCalledWith(
          'warning',
          expect.stringContaining('outcome unknown'),
        );
        expect(t.c.inFlight()).toBe(false);
      });

      describe.each(['oco', 'single'] as const)('a repeat of a hung %s order', (kind) => {
        let first: Subject<unknown> | TestRequest;
        const click = () => (kind === 'oco' ? ocoClicks() : buyMarket());
        const sendHung = async () => {
          await live();
          if (kind === 'single') {
            first = new Subject<unknown>();
            submit.mockReturnValueOnce(first);
          }
          await click();
          await answerPreviews();
          await t.confirm();
          if (kind === 'oco') first = ocoPosts()[0];
        };
        const answer = async (res: unknown) => {
          if (first instanceof Subject) {
            first.next(res);
            first.complete();
          } else first.flush(res as object);
          await t.settle();
        };
        const sent = () => (kind === 'oco' ? ocoPosts().length : submit.mock.calls.length - 1);
        const refusedRepeat = async (words: string) => {
          if (kind === 'oco') {
            t.byId('ladder-oco')!.click();
            await t.settle();
            expect(t.c.ocoMode()).toBe(false);
          } else await click();
          await answerPreviews();
          expect(t.byId('ladder-dialog')).toBeNull();
          expect(t.byId('ladder-hint')!.textContent).toContain(words);
          expect(sent()).toBe(0);
        };

        it('stays held while the first is open, however often the orders are read; a late success ends it', async () => {
          await sendHung();
          await t.advance(21);
          // Two re-reads used to lift the hold here.
          await t.advance(15);
          await refusedRepeat('has not been answered yet');
          await t.advance(60);
          await refusedRepeat('has not been answered yet');

          await answer(ok({ message: 'made at last' }));
          expect(t.records()).toContain('answered late');
          expect(t.notify.sticky).toHaveBeenLastCalledWith(
            'success',
            expect.stringContaining('made at last'),
          );
          // A deliberate second order is possible again, through its own dialog.
          await click();
          await answerPreviews();
          expect(t.byId('ladder-dialog')).not.toBeNull();
          expect(sent()).toBe(0);
        });

        it('is released after its limit and re-reads, with the words to check MT5', async () => {
          await sendHung();
          await t.advance(kind === 'oco' ? 230 : 110);
          await refusedRepeat('has not been answered yet');
          t.state.readFails = true;
          await t.advance(20);
          await refusedRepeat('in MT5');
          t.state.readFails = false;
          await t.advance(8);
          expect(t.records()).toContain('in MT5');
          await click();
          await answerPreviews();
          expect(t.byId('ladder-dialog')).not.toBeNull();
        });

        it('stays held when the ladder is closed and opened again before any answer', async () => {
          await sendHung();
          const svc = TestBed.inject(LadderLiveEditService);
          const order: NewOrderScope = {
            listKey: ordersListKey(17, 'EURUSD'),
            mode: 'Live',
            what: kind === 'oco' ? 'oco' : 'Buy',
          };
          t.fixture.destroy();
          expect(svc.newOrderBlock(order)).toContain('has not been answered yet');
          const refused = no('Refused after all.');
          if (first instanceof Subject) first.next(refused);
          else first.flush(refused);
          for (let k = 0; k < 12; k++) await Promise.resolve();
          expect(svc.newOrderBlock(order)).toBeNull();
        });
      });

      it('an unknown buy holds buys and pairs, not a sell, another symbol, account or mode', async () => {
        await live();
        submit.mockReturnValueOnce(NEVER);
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        await t.advance(21);
        const svc = TestBed.inject(LadderLiveEditService);
        const held = (
          account: number,
          symbol: string,
          what: NewOrderScope['what'],
          mode: NewOrderScope['mode'] = 'Live',
        ) => svc.newOrderBlock({ listKey: ordersListKey(account, symbol), mode, what }) !== null;
        expect(held(17, 'EURUSD', 'Buy')).toBe(true);
        expect(held(17, 'EURUSD', 'Sell')).toBe(false);
        expect(held(17, 'GBPUSD', 'Buy')).toBe(false);
        expect(held(24, 'EURUSD', 'Buy')).toBe(false);
        expect(held(17, 'EURUSD', 'Buy', 'Paper')).toBe(false);
        // On the ladder itself.
        t.byId('ladder-oco')!.click();
        await t.settle();
        expect(t.c.ocoMode()).toBe(false);
        expect(t.byId('ladder-hint')!.textContent).toContain('The last Buy order');
        expect(t.byId('ladder-hint')!.textContent).toContain('read twice more');
        t.c.setMode('Paper');
        await t.settle();
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).not.toBeNull();
      });

      it('an unknown Paper order does not hold a Live one', async () => {
        await live();
        t.c.setMode('Paper');
        await t.settle();
        submit.mockReturnValueOnce(NEVER);
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        await t.advance(21);
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).toBeNull();
        t.c.setMode('Live');
        await t.settle();
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).not.toBeNull();
      });

      it('an unknown pair holds a buy and a sell', async () => {
        await live();
        await ocoClicks();
        await answerPreviews();
        await t.confirm();
        ocoPosts()[0].error(new ProgressEvent('error'));
        await t.settle();
        for (const side of ['buy', 'sell']) {
          t.byId(`ladder-${side}-mkt`)!.click();
          await t.settle();
          await answerPreviews();
          expect(t.byId('ladder-dialog')).toBeNull();
          expect(t.byId('ladder-hint')!.textContent).toContain('The last OCO pair');
        }
        await cell(1.09985, 'bid');
        await answerPreviews();
        expect(t.byId('ladder-dialog')).toBeNull();
        expect(submit).not.toHaveBeenCalled();
      });

      it.each([
        ['status 0', { status: 0 }],
        ['status 502', { status: 502 }],
        ['an answer without yes or no', new Error('Submission outcome unknown')],
      ])('a single order, %s: held to the limit', async (_, error) => {
        await live();
        submit.mockReturnValueOnce(throwError(() => error));
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        await t.advance(100);
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).toBeNull();
        expect(t.byId('ladder-hint')!.textContent).toContain('has not been answered yet');
        await t.advance(30);
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).not.toBeNull();
      });

      it('reads of 5 s, slower than the 3 s timer, still release the hold', async () => {
        await live();
        submit.mockReturnValueOnce(throwError(() => ({ status: 0 })));
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        t.state.readSeconds = 5;
        const before = t.state.readsStarted;
        await t.advance(119);
        // One at a time: at most one per 5 s, not one per 3 s.
        expect(t.state.readsStarted - before).toBeLessThanOrEqual(25);
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).toBeNull();
        await t.advance(20);
        expect(t.records()).toContain('in MT5');
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).not.toBeNull();
      });

      it('a read that hangs is overtaken', async () => {
        await live();
        t.state.readSeconds = 1000;
        await t.advance(4);
        t.state.readSeconds = 0;
        const before = t.state.readsStarted;
        t.state.orders = [row({ id: 777, tradingAccountId: 17 })];
        // Never sooner than 6 s, and an order placed meanwhile shows within one timer step of that.
        await t.advance(4);
        expect(t.state.readsStarted).toBe(before);
        await t.advance(5);
        expect(t.state.readsStarted).toBeGreaterThan(before);
        expect(t.chip().id).toBe(777);
      });

      it('after a send, a hanging read is overtaken after 3 s', async () => {
        await live();
        t.state.readSeconds = 1000;
        await t.advance(3);
        t.state.readSeconds = 0;
        const before = t.state.readsStarted;
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        expect(t.state.readsStarted).toBe(before);
        await t.advance(4);
        expect(t.state.readsStarted).toBeGreaterThan(before);
      });

      describe('an overtaken read', () => {
        type Read = Subject<unknown>;
        const strip = (id: number) => ({
          ordersOnSymbol: [row({ id, tradingAccountId: 17 })],
          signalsOnSymbol: [],
          positionsOnSymbol: [],
        });
        /** Two reads open at once: the first was overtaken by the second. */
        const two = async (): Promise<[Read, Read]> => {
          await live();
          const opened: Read[] = [];
          vi.spyOn(
            TestBed.inject(ChartPanelsService) as unknown as { accountStrip(): unknown },
            'accountStrip',
          ).mockImplementation(() => {
            const r = new Subject<unknown>();
            opened.push(r);
            return r;
          });
          await t.advance(10);
          expect(opened).toHaveLength(2);
          return [opened[0], opened[1]];
        };
        const answer = async (r: Read, id: number) => {
          r.next(strip(id));
          r.complete();
          await t.settle();
        };

        it('that answers first is shown, then replaced by the newer one', async () => {
          const [old, fresh] = await two();
          await answer(old, 701);
          expect(t.chip().id).toBe(701);
          await answer(fresh, 702);
          expect(t.chip().id).toBe(702);
        });

        it('that answers after the newer one is ignored', async () => {
          const [old, fresh] = await two();
          await answer(fresh, 702);
          await answer(old, 701);
          expect(t.chip().id).toBe(702);
        });
      });

      it('a pair list that hangs does not keep the orders off the ladder', async () => {
        await live();
        vi.spyOn(TestBed.inject(ManualTradingService), 'ocoGroups').mockReturnValue(NEVER);
        t.state.orders = [row({ id: 777, tradingAccountId: 17 })];
        await t.advance(10);
        expect(t.chip().id).toBe(777);
      });

      it('a buy and a sell both unknown: a pair waits for both', async () => {
        await live();
        const buy = new Subject<unknown>();
        const sell = new Subject<unknown>();
        submit.mockReturnValueOnce(buy).mockReturnValueOnce(sell);
        for (const side of ['buy', 'sell']) {
          t.byId(`ladder-${side}-mkt`)!.click();
          await t.settle();
          await answerPreviews();
          await t.confirm();
          await t.advance(21);
        }
        expect(submit).toHaveBeenCalledTimes(2);
        const pair = async () => {
          t.byId('ladder-oco')!.click();
          await t.settle();
          return t.c.ocoMode();
        };
        expect(await pair()).toBe(false);
        buy.next(ok({ message: 'made' }));
        await t.settle();
        expect(await pair()).toBe(false);
        expect(t.byId('ladder-hint')!.textContent).toContain('The last Sell order');
        sell.next(no('Refused.'));
        await t.settle();
        expect(await pair()).toBe(true);
      });

      describe('a pair without an answer while the pair list cannot be read', () => {
        const buy = async () => {
          await buyMarket();
          await answerPreviews();
          return t.byId('ladder-dialog') !== null;
        };
        const unknownPair = async () => {
          await live();
          await ocoClicks();
          await answerPreviews();
          await t.confirm();
          t.state.orders = [];
          t.state.pairsFail = true;
          ocoPosts()[0].error(new ProgressEvent('error'));
          await t.settle();
        };

        it('says so, and ends after ten minutes when no leg shows', async () => {
          await unknownPair();
          await t.advance(250);
          expect(await buy()).toBe(false);
          expect(t.byId('ladder-hint')!.textContent).toContain('list of pairs could not be read');
          expect(t.byId('ladder-hint')!.textContent).toContain('MT5');
          await t.advance(340);
          expect(await buy()).toBe(false);
          await t.advance(20);
          expect(t.records()).toContain('list of pairs could not be read');
          expect(await buy()).toBe(true);
        });

        it('stays while an order made since then shows, whatever its price', async () => {
          await unknownPair();
          const made = new Date(Date.now() + 1000).toISOString().replace('Z', '');
          t.state.orders = [row({ id: 801, tradingAccountId: 17, price: 1.0987, createdAt: made })];
          await t.advance(640);
          expect(await buy()).toBe(false);
          t.state.orders = [];
          await t.advance(10);
          expect(await buy()).toBe(true);
        });

        it('ends sooner when the list can be read again', async () => {
          await unknownPair();
          await t.advance(250);
          t.state.pairsFail = false;
          await t.advance(8);
          expect(await buy()).toBe(true);
        });
      });

      it('the person changes between reserving the id and sending: no request', async () => {
        await start();
        try {
          setStorageIdentity({ userKey: 'u1', tenantId: 1 });
          vi.stubGlobal('navigator', {
            onLine: true,
            locks: {
              request: async (_: string, run: () => unknown) => {
                const id = run();
                setStorageIdentity({ userKey: 'u2', tenantId: 1 });
                return id;
              },
            },
          });
          await expect(
            firstValueFrom(
              TestBed.inject(ManualTradingService).submit({
                tradingAccountId: 17,
                symbol: 'EURUSD',
                direction: 'Buy',
                entryPrice: null,
                stopLoss: 1,
                takeProfit: 2,
                mode: 'Live',
              }),
            ),
          ).rejects.toThrow('Nothing was sent this time');
          expect(t.writes()).toEqual([]);
        } finally {
          vi.unstubAllGlobals();
          localStorage.clear();
          setStorageIdentity(null);
        }
      });

      it('an order stopped in the browser is said as such: no record, no hold', async () => {
        await live();
        await arm();
        submit.mockReturnValueOnce(
          throwError(() => new SubmissionNotSent('This attempt was blocked.')),
        );
        await buyMarket();
        await answerPreviews();
        expect(t.notify.error).toHaveBeenCalledWith('This attempt was blocked.');
        expect(t.notify.sticky).not.toHaveBeenCalled();
        expect(t.records()).not.toContain('may or may not');
        expect(TestBed.inject(LadderArmingService).armed()).toBe(false);
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).not.toBeNull();
      });

      it('the submission service itself says when nothing left the browser', async () => {
        await start();
        // Nobody signed in: no id can be kept, so no request may be made.
        setStorageIdentity(null);
        const error = await firstValueFrom(
          TestBed.inject(ManualTradingService).submit({
            tradingAccountId: 17,
            symbol: 'EURUSD',
            direction: 'Buy',
            entryPrice: null,
            stopLoss: 1,
            takeProfit: 2,
            mode: 'Live',
          }),
        ).then(
          () => null,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(SubmissionNotSent);
        expect(t.writes()).toEqual([]);
      });

      it('a hung check does not trap the operator in the dialog', async () => {
        await live();
        await buyMarket();
        previews().forEach((r) => r.flush(ok(ATR)));
        await t.settle();
        expect(t.c.busy()).toBe(true);
        t.c.closeAction();
        await t.settle();
        expect(t.byId('ladder-dialog')).toBeNull();
        await t.clickX();
        expect(t.confirmButton()!.disabled).toBe(false);
        // The hung check's answer comes at last: the open cancel dialog is not replaced by it.
        await answerPreviews();
        expect(t.confirmButton()!.textContent).toContain('Cancel the order');
        expect(submit).not.toHaveBeenCalled();
      });
    });

    describe('a reload, another tab, and a browser that cannot store', () => {
      const reload = async () => {
        t.fixture.destroy();
        TestBed.resetTestingModule();
        await live();
      };

      it('a reload while an order is being sent keeps the hold and shows it', async () => {
        await live();
        submit.mockReturnValueOnce(NEVER);
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        expect(submit).toHaveBeenCalledTimes(1);
        await reload();
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).toBeNull();
        expect(t.byId('ladder-hint')!.textContent).toContain('has not been answered yet');
        await t.advance(25);
        expect(t.records()).toContain('Buy order on EURUSD (Live), sent');
        expect(t.records()).toContain('Desk 17 (#17) · Demo');
        expect(t.records()).toContain('Outcome unknown');
        await t.advance(110);
        expect(t.records()).toContain('in MT5');
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).not.toBeNull();
        expect(submit).not.toHaveBeenCalled();
      });

      it('an order answered in time leaves nothing behind for the next load', async () => {
        await live();
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        expect(Object.keys(localStorage).filter((k) => k.includes('ladderNewOrder.'))).toEqual([]);
      });

      it.each([
        ['a late success', () => ok({ message: 'made' })],
        ['a late refusal', () => no('Refused.')],
      ])('%s after the person changed is shown to nobody', async (_, res) => {
        await live();
        const late = new Subject<unknown>();
        submit.mockReturnValueOnce(late);
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        await t.advance(21);
        Object.values(t.notify).forEach((f) => f.mockClear());
        setStorageIdentity({ userKey: 'u2', tenantId: 1 });
        late.next(res());
        await t.settle();
        for (const f of Object.values(t.notify)) expect(f).not.toHaveBeenCalled();
        await t.advance(3);
        expect(t.records()).toBe('');
        // Nor are they held by it.
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).not.toBeNull();
      });

      it('a cancel answered late after the person changed is shown to nobody', async () => {
        await start();
        await t.clickX();
        await t.confirm();
        const [w] = t.writes();
        await t.advance(21);
        Object.values(t.notify).forEach((f) => f.mockClear());
        setStorageIdentity({ userKey: 'u1', tenantId: 2 });
        w.flush(no('Already cancelled.'));
        await t.settle();
        for (const f of Object.values(t.notify)) expect(f).not.toHaveBeenCalled();
      });

      it('another tab sent meanwhile: the confirmed order is refused in its dialog', async () => {
        await live();
        await buyMarket();
        await answerPreviews();
        const other = TestBed.runInInjectionContext(() => new LadderLiveEditService());
        const scope: NewOrderScope = {
          listKey: ordersListKey(17, 'EURUSD'),
          mode: 'Live',
          what: 'oco',
        };
        expect(await other.holdNewOrder(scope, 'other-tab')).toBeNull();
        await t.confirm();
        expect(submit).not.toHaveBeenCalled();
        expect(t.byId('ladder-dialog-error')!.textContent).toContain('The last OCO pair');
        // Its record, and what became of it.
        await t.advance(25);
        expect(t.records()).toContain('OCO pair on EURUSD');
        other.newOrderAnswered('other-tab', { status: true, message: 'made' });
        await t.advance(3);
        expect(t.records()).toContain('in another tab');
      });

      it('disarmed or switched while waiting for the lock: not sent, and no hold is left', async () => {
        await live();
        await arm();
        let grant!: () => void;
        const gate = new Promise<void>((r) => (grant = r));
        vi.stubGlobal('navigator', {
          onLine: true,
          locks: {
            request: async (_: string, __: unknown, run: () => unknown) => (await gate, run()),
          },
        });
        await buyMarket();
        await answerPreviews();
        t.c.disarm();
        grant();
        await t.settle();
        expect(submit).not.toHaveBeenCalled();
        expect(t.notify.error).toHaveBeenCalledWith(expect.stringContaining('Nothing was sent'));
        expect(Object.keys(localStorage).filter((k) => k.includes('ladderNewOrder.'))).toEqual([]);
      });

      /** Presses send and stops at the browser's lock; the answer grants it. */
      const atTheLock = async (start: () => Promise<void>) => {
        let grant!: () => void;
        const gate = new Promise<void>((r) => (grant = r));
        vi.stubGlobal('navigator', {
          onLine: true,
          locks: {
            request: async (_: string, __: unknown, run: () => unknown) => (await gate, run()),
          },
        });
        await start();
        await answerPreviews();
        await t.confirm();
        return async () => {
          grant();
          await t.settle();
        };
      };
      const stored = () => Object.keys(localStorage).filter((k) => k.includes('ladderNewOrder.'));

      it.each(['single', 'oco'] as const)(
        'the price passes a pending order while waiting for the lock: not sent (%s)',
        async (kind) => {
          await live();
          const grant = await atTheLock(() =>
            kind === 'oco' ? ocoClicks() : cell(1.09985, 'bid'),
          );
          (t.c as unknown as { view: () => { quote: object } }).view = () => ({
            quote: { bid: 1.0995, ask: 1.09952 },
          });
          await grant();
          expect(submit).not.toHaveBeenCalled();
          expect(ocoPosts()).toEqual([]);
          expect(t.byId('ladder-dialog-error')!.textContent).toContain('the price moved');
          expect(t.byId('ladder-dialog-error')!.textContent).toContain('must stay below the ask');
          expect(stored()).toEqual([]);
        },
      );

      it('the switch flips while waiting for the lock: not sent', async () => {
        await live();
        const grant = await atTheLock(buyMarket);
        (t.c as unknown as { safety: () => boolean }).safety = () => false;
        await grant();
        expect(submit).not.toHaveBeenCalled();
        expect(stored()).toEqual([]);
      });

      it('a 401 on the order, which signs the person out: no hold is left, and it is said', async () => {
        await live();
        const answer = new Subject<unknown>();
        submit.mockReturnValueOnce(answer);
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        expect(stored()).toHaveLength(1);
        setStorageIdentity(null);
        answer.error({ status: 401, error: null });
        await t.settle();
        expect(stored()).toEqual([]);
        expect(t.notify.sticky).toHaveBeenCalledWith(
          'warning',
          expect.stringContaining('It was not placed'),
        );
      });

      it('cleared in another tab while the order is still being sent: kept here until its answer', async () => {
        await live();
        const answer = new Subject<unknown>();
        submit.mockReturnValueOnce(answer);
        await buyMarket();
        await answerPreviews();
        await t.confirm();
        // Reads that fail cannot end the hold.
        t.state.readFails = true;
        await t.advance(125);
        const other = TestBed.runInInjectionContext(() => new LadderLiveEditService());
        other.attach()();
        const [hold] = other.clearable();
        other.clearByHand(hold.cid);
        expect(other.clearable()).toEqual([]);
        await t.advance(3);
        expect(t.byId('ladder-hold')).not.toBeNull();
        await buyMarket();
        expect(t.byId('ladder-hint')!.textContent).toContain(
          'The last Buy order was never answered',
        );
        answer.next(ok({ message: 'made' }));
        await t.advance(3);
        expect(t.byId('ladder-hold')).toBeNull();
        expect(t.records()).toContain('answered late');
      });

      it('a pair held by newer orders is cleared by hand, in two steps, after four minutes', async () => {
        await live();
        await ocoClicks();
        await answerPreviews();
        await t.confirm();
        expect(ocoPosts()).toHaveLength(1);
        t.state.pairsFail = true;
        t.state.orders = [row({ createdAt: new Date(Date.now() + 1_000_000).toISOString() })];
        await t.advance(230);
        expect(t.byId('ladder-hold')).toBeNull();
        await t.advance(20);
        t.byId('ladder-hold-clear')!.click();
        await t.settle();
        expect(stored()).toHaveLength(1);
        t.byId('ladder-hold-confirm')!.click();
        await t.settle();
        expect(stored()).toEqual([]);
        expect(t.byId('ladder-hold')).toBeNull();
        expect(t.records()).toContain('Cleared by hand at');
        await buyMarket();
        await answerPreviews();
        expect(t.byId('ladder-dialog')).not.toBeNull();
      });

      it.each(['storage', 'locks'] as const)(
        'without %s only new orders are refused',
        async (missing) => {
          await live();
          if (missing === 'locks') vi.stubGlobal('navigator', { onLine: true });
          else
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
              throw new DOMException('blocked', 'QuotaExceededError');
            });
          await buyMarket();
          await answerPreviews();
          await t.confirm();
          expect(submit).not.toHaveBeenCalled();
          expect(t.byId('ladder-dialog-error')!.textContent).toContain('The order was not sent');
          t.c.closeAction();
          await t.settle();

          // A move and a cancel do not ask for either.
          await readyMove();
          await t.confirm();
          const [move] = t.writes();
          expect(move.request.url).toContain('/order/601/move-entry');
          move.flush(no('Refused.'));
          await t.settle();
          t.c.closeAction();
          await t.settle();
          await t.clickX();
          await t.confirm();
          expect(t.writes().map((w) => w.request.url)).toEqual([
            expect.stringContaining('/order/601/cancel'),
          ]);
        },
      );
    });

    it('a definite 4xx is a refusal, not "no answer"', async () => {
      await live();
      await ocoClicks();
      await answerPreviews();
      await t.confirm();
      ocoPosts()[0].flush(no('Not allowed here.', '-403'), { status: 403, statusText: 'x' });
      await t.settle();
      expect(t.byId('ladder-dialog-error')!.textContent).toContain('Not allowed here.');
      expect(t.notify.sticky).not.toHaveBeenCalled();
      t.c.closeAction();
      submit.mockReturnValue(throwError(() => ({ status: 403, error: no('No order for you.') })));
      await cell(1.09985, 'bid');
      await answerPreviews();
      await t.confirm();
      expect(t.byId('ladder-dialog-error')!.textContent).toContain('No order for you.');
    });

    it.each(['single', 'oco'] as const)('a 4xx switches one-click off (%s)', async (kind) => {
      await live();
      await arm();
      if (kind === 'single') {
        submit.mockReturnValueOnce(throwError(() => ({ status: 403, error: no('No.') })));
        await buyMarket();
        await answerPreviews();
      } else {
        await ocoClicks();
        await answerPreviews();
        ocoPosts()[0].flush(no('No.'), { status: 403, statusText: 'x' });
        await t.settle();
      }
      expect(t.notify.error).toHaveBeenCalledWith('No.');
      expect(TestBed.inject(LadderArmingService).armed()).toBe(false);
      expect(TestBed.inject(LadderArmingService).lastDisarm()?.reason).toContain('refused');
      await buyMarket();
      await answerPreviews();
      expect(t.byId('ladder-dialog')).not.toBeNull();
    });

    it('a held Enter is one click', async () => {
      await live();
      await arm();
      const key = (repeat: boolean) =>
        new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true });
      const bid = t.byId('bid-109985')!;
      bid.dispatchEvent(key(true));
      await t.settle();
      expect(previews()).toEqual([]);
      const held = key(true);
      t.byId('ladder-buy-mkt')!.dispatchEvent(held);
      expect(held.defaultPrevented).toBe(true);
      const first = key(false);
      t.byId('ladder-buy-mkt')!.dispatchEvent(first);
      expect(first.defaultPrevented).toBe(false);
    });
  });

  describe('a hung or refused change', () => {
    it('a cancel stuck for 20 s becomes unknown and can be sent again; its late answer is taken', async () => {
      await start();
      await t.clickX();
      await t.confirm();
      const [hung] = t.writes();
      await t.clickX();
      expect(t.byId('ladder-hint')!.textContent).toContain('already been sent');
      await t.advance(21);
      expect(t.records()).toContain('Outcome unknown');
      expect(t.byId('ladder-dialog')).toBeNull();
      await t.clickX();
      expect(t.confirmButton()!.disabled).toBe(false);
      await t.confirm();
      expect(t.writes()).toHaveLength(1);
      hung.flush(no('Order 601 is already cancelled.'));
      await t.settle();
      expect(t.records()).toContain('already cancelled');
    });

    it('a cancel is possible while a move hangs', async () => {
      await start();
      await readyMove();
      await t.confirm();
      expect(t.writes()).toHaveLength(1);
      t.c.closeAction();
      await t.settle();
      await t.clickX();
      await t.confirm();
      expect(t.writes().map((w) => w.request.url)).toEqual([
        expect.stringContaining('/order/601/cancel'),
      ]);
    });

    it('a 4xx on a move or a cancel is a refusal and holds nothing', async () => {
      await start();
      await t.clickX();
      await t.confirm();
      t.writes()[0].flush(no('Already filled.', '-409'), { status: 409, statusText: 'x' });
      await t.settle();
      expect(t.byId('ladder-dialog-error')!.textContent).toContain('Already filled.');
      expect(t.records()).toContain('Refused');
    });
  });

  describe('the switch itself', () => {
    it.each([null, 'yes', {}, { enabled: 'false' }, [], { enabled: true }])(
      'rule %j: the safe rules',
      async (rule) => {
        await start({ rule });
        expect(t.c.safety()).toBe(true);
      },
    );
    it.each([false, { enabled: false }])('rule %j: the old ladder', async (rule) => {
      await start({ rule });
      expect(t.c.safety()).toBe(false);
    });
  });
});
