import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { of, throwError } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { Permission } from '@core/auth/permissions.generated';
import { NotificationService } from '@core/notifications/notification.service';
import { MarketDataApiService } from '@core/realtime/marketdata-api.service';
import { MarketDataStreamService } from '@core/realtime/marketdata-stream.service';
import { MdSourceStream } from '@core/realtime/marketdata-stream';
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
import type { OcoGroup } from '../trading/manual-trading.types';
import { LadderArmingService } from './ladder-arming.service';
import type { LadderOrder } from './ladder-model';
import { LadderPanelComponent } from './ladder-panel.component';

/**
 * `ladder-live-edit-safety`: every write the ladder can send, with the switch on and off. Every request is answered by
 * HttpTestingController: nothing leaves the test.
 */

declareSignalIo(LadderPanelComponent, { inputs: ['symbol', 'digits', 'facts', 'quote'] });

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
}

function setup(o: Options = {}) {
  const account = o.account ?? 17;
  const state = {
    orders: [row({ tradingAccountId: account, ...o.order })],
    groups: o.groups ?? [],
    readFails: false,
  };
  const accounts = signal([
    { id: account, accountId: '1', accountName: `Desk ${account}`, accountType: o.type ?? 'Demo' },
  ]);
  const notify = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  const stream = new MdSourceStream('EURUSD', 'mock');
  stream.book.apply({ t: 1, k: 'S', b: [[1.1, 1e6]], a: [[1.10002, 1e6]] });
  stream.lastFrameAt = Date.now();
  TestBed.configureTestingModule({
    imports: [LadderPanelComponent],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideAuthWithPermissions(...(o.permissions ?? ALL)),
      {
        provide: RUNTIME_CONFIG,
        useValue: {
          apiBaseUrl: 'http://test',
          featureFlags: {
            'ladder-live-edit-safety': o.on ?? true,
            'chart-live-order-editing': o.chart ?? LISTS,
          },
        },
      },
      {
        provide: MarketDataStreamService,
        useValue: {
          usable: () => true,
          watch: () => ({
            version: signal(0),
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
          accountStrip: () =>
            state.readFails
              ? throwError(() => new Error('down'))
              : of({
                  ordersOnSymbol: [...state.orders],
                  signalsOnSymbol: [],
                  positionsOnSymbol: [],
                }),
        },
      },
      {
        provide: AccountScopeService,
        useValue: { accounts, liveAccounts: accounts, effectiveSelectedId: signal(account) },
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
        .forEach((r) => !r.cancelled && r.flush(ok(state.groups)));
      await Promise.resolve();
      fixture.detectChanges();
    }
  };
  /** Advances the clock with a live quote each second. */
  const advance = async (seconds: number, fresh = true) => {
    for (let i = 0; i < seconds; i++) {
      vi.advanceTimersByTime(1000);
      if (fresh) quoteNow();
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

    it('no answer = unknown, and it can be cancelled again', async () => {
      (await open()).error(new ProgressEvent('error'));
      await t.settle();
      expect(t.records()).toContain('Outcome unknown');
      await t.clickX();
      expect(t.confirmButton()!.disabled).toBe(false);
    });
  });

  describe.each([true, false])('new orders are the same with the switch %s', (on) => {
    const place = (url: string) => t.writes().filter((r) => r.request.url.endsWith(url));
    const atr = { atr: { value: 0.001 }, canSubmit: true, gates: [], account: {} };
    const answerPreviews = async () => {
      for (let i = 0; i < 4; i++) {
        t.http
          .match((r) => r.url.endsWith('/trade-signal/preview'))
          .forEach((r) => r.flush(ok(atr)));
        await t.settle();
      }
    };
    const submits = () =>
      vi.spyOn((t.c as unknown as { trading: { submit(r: unknown): unknown } }).trading, 'submit');

    // Account 28 is on no list: the live-edit gate must not reach new orders.
    beforeEach(async () => {
      await start({ on, account: 28, type: 'Real' });
      t.set('quote', null);
      t.c.setMode('Live');
      await t.settle();
    });
    const cell = async (price: number, column: 'bid' | 'ask', shiftKey = false) => {
      t.byId(`${column}-${Math.round(price * 1e5)}`)!.dispatchEvent(
        new MouseEvent('click', { shiftKey }),
      );
      await t.settle();
    };
    /** Clicks a cell and lets the engine's previews answer. */
    const previewed = async (go: () => Promise<void>) => {
      const n = t.http.match((r) => r.url.endsWith('/trade-signal/preview'));
      expect(n).toEqual([]);
      await go();
      t.http.match((r) => r.url.endsWith('/trade-signal/preview')).forEach((r) => r.flush(ok(atr)));
      await t.settle();
      await answerPreviews();
    };

    it('limit and market orders: the dialog, or one click when armed', async () => {
      const submit = submits().mockReturnValue(of(ok({ tradeSignalId: 5 })));
      await previewed(() => cell(1.09985, 'bid'));
      expect(submit).not.toHaveBeenCalled();
      expect(t.confirmButton()!.textContent).toContain('Send live order');
      await t.confirm();
      expect(submit).toHaveBeenCalledTimes(1);
      await arm();
      await previewed(() => cell(1.09983, 'bid'));
      expect(submit).toHaveBeenCalledTimes(2);
      await previewed(async () => {
        t.byId('ladder-buy-mkt')!.click();
        await t.settle();
      });
      expect(submit).toHaveBeenCalledTimes(3);
      expect(t.byId('ladder-dialog')).toBeNull();
      expect(t.byId('ladder-records')).toBeNull();
    });

    it('an OCO pair: the dialog, or the second click when armed', async () => {
      await previewed(async () => {
        t.byId('ladder-oco')!.click();
        await t.settle();
        await cell(1.09985, 'bid');
        await cell(1.1001, 'ask');
      });
      expect(place('/order/oco')).toEqual([]);
      await t.confirm();
      place('/order/oco')[0].flush(ok({ message: 'made' }));
      await t.settle();
      await arm();
      await previewed(async () => {
        t.byId('ladder-oco')!.click();
        await t.settle();
        await cell(1.09985, 'bid');
        await cell(1.1001, 'ask');
      });
      expect(place('/order/oco')).toHaveLength(1);
    });
  });
});
