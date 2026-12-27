import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import type { OrderDto } from '@core/api/api.types';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { NotificationService } from '@core/notifications/notification.service';
import { declareSignalIo } from '@shared/testing/jit-signal-io';

import type { ChartPosition } from '../overlays/trade-layer';
import { instrumentFacts } from '../datafeed/instrument-facts';
import { ChartTradingComponent } from './chart-trading.component';
import type { OrderEntryMovePreview, PositionChangePreview } from './manual-trading.types';
import type { TradeLine } from './trade-lines';

const EURUSD_PAIR = {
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
};
const EURUSD_FACTS = instrumentFacts('EURUSD', { pair: EURUSD_PAIR });

declareSignalIo(ChartTradingComponent, {
  inputs: [
    'host',
    'symbol',
    'precision',
    'facts',
    'quote',
    'positions',
    'orders',
    'accountIds',
    'open',
    'prefill',
  ],
  outputs: ['submitted', 'changed', 'openChange'],
});

const BASE = 'http://test/api/v1/lascodia-trading-engine';
const ok = <T>(data: T, code = '00') => ({
  data,
  status: true,
  message: 'Successful',
  responseCode: code,
});

const POSITION = {
  id: 501,
  tradingAccountId: 17,
  symbol: 'EURUSD',
  direction: 'Long',
  openLots: 0.5,
  averageEntryPrice: 1.1,
  stopLoss: 1.097,
  takeProfit: 1.106,
} as ChartPosition;

const ORDER = {
  id: 601,
  tradingAccountId: 17,
  symbol: 'EURUSD',
  orderType: 'Buy',
  executionType: 'Limit',
  quantity: 0.2,
  price: 1.095,
  stopLoss: 1.092,
  takeProfit: 1.101,
  status: 'Submitted',
} as OrderDto;

function preview(over: Partial<PositionChangePreview> = {}): PositionChangePreview {
  return {
    positionId: 501,
    tradingAccountId: 17,
    accountId: '134646967',
    accountName: 'Real 27',
    accountType: 'Real',
    currency: 'USD',
    symbol: 'EURUSD',
    isLong: true,
    openLots: 0.5,
    entry: 1.1,
    initialStop: 1.097,
    currentStop: 1.097,
    currentTarget: 1.106,
    triggerPrice: 1.1,
    pipSize: 0.0001,
    pipValuePerLot: 10,
    atr: null,
    newStop: null,
    stopDistancePips: null,
    stopDistanceAtr: null,
    pnlAtNewStop: null,
    rAtNewStop: null,
    newTarget: null,
    pnlAtNewTarget: null,
    rAtNewTarget: null,
    closeLots: null,
    closePnl: null,
    gates: [
      {
        key: 'eaRoute',
        name: 'Account EA',
        passed: true,
        blocking: true,
        detail: 'Sent through the EA',
      },
    ],
    canApply: true,
    refusedReason: null,
    ...over,
  };
}

function entryPreview(over: Partial<OrderEntryMovePreview> = {}): OrderEntryMovePreview {
  return {
    orderId: 601,
    tradingAccountId: 17,
    accountId: '107699364',
    accountName: 'Demo 17',
    accountType: 'Demo',
    currency: 'USD',
    symbol: 'EURUSD',
    isBuy: true,
    orderKind: 'Limit',
    lots: 0.2,
    currentPrice: 1.095,
    currentStop: 1.092,
    currentTarget: 1.101,
    newPrice: 1.096,
    newStop: 1.093,
    newTarget: 1.102,
    bid: 1.1,
    ask: 1.1001,
    pipSize: 0.0001,
    pipValuePerLot: 10,
    atr: null,
    distanceFromMarketPips: 41,
    stopDistancePips: 30,
    stopDistanceAtr: 1.5,
    riskAtStop: 60,
    rewardAtTarget: 120,
    targetR: 2,
    gates: [
      {
        key: 'side',
        name: 'Entry side',
        passed: true,
        blocking: true,
        detail: 'The entry stays on its side',
      },
    ],
    canApply: true,
    refusedReason: null,
    refusedGate: null,
    ...over,
  };
}

describe('ChartTradingComponent (SP-I3)', () => {
  let fixture: ComponentFixture<ChartTradingComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let changed: number;
  const notify = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };

  /** The primitive's callbacks, as a drag or a click on the chart would call them. */
  const drag = (line: Partial<TradeLine>, price: number) =>
    (
      fixture.componentInstance as unknown as {
        onLineMoved(m: { line: TradeLine; price: number }): void;
      }
    ).onLineMoved({
      line: line as TradeLine,
      price,
    });
  const click = (line: Partial<TradeLine>) =>
    (fixture.componentInstance as unknown as { onLineClicked(l: TradeLine): void }).onLineClicked(
      line as TradeLine,
    );
  const byId = <T extends Element>(id: string) => el.querySelector(`[data-testid="${id}"]`) as T;

  beforeAll(() => {
    // jsdom has no modal dialogs.
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    proto['showModal'] ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto['close'] ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  });

  beforeEach(() => {
    vi.useFakeTimers();
    Object.values(notify).forEach((f) => f.mockReset());
    TestBed.configureTestingModule({
      imports: [ChartTradingComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: NotificationService, useValue: notify },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ChartTradingComponent);
    fixture.componentRef.setInput('symbol', 'EURUSD');
    fixture.componentRef.setInput('precision', 5);
    fixture.componentRef.setInput('facts', EURUSD_FACTS);
    fixture.componentRef.setInput('quote', { bid: 1.1, ask: 1.1001, at: Date.now() });
    fixture.componentRef.setInput('positions', [POSITION]);
    fixture.componentRef.setInput('orders', [ORDER]);
    fixture.componentRef.setInput('accountIds', [17]);
    changed = 0;
    fixture.componentInstance.changed.subscribe(() => changed++);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  });

  /** The open OCO pairs the chart reads with its orders (C8); none unless a test answers otherwise. */
  const flushOco = (groups: unknown[] = []) =>
    http
      .match((r) => r.method === 'GET' && r.url.startsWith(`${BASE}/order/oco`))
      .forEach((r) => r.flush(ok(groups)));

  afterEach(() => {
    flushOco();
    fixture.destroy();
    http.verify();
    vi.useRealTimers();
  });

  it('asks before moving a stop, sends it through the EA with a correlation id, and keeps it pending until the EA answers', () => {
    drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
    fixture.detectChanges();

    const pv = http.expectOne(`${BASE}/position/501/change-preview`);
    expect(pv.request.body).toEqual({ stopLoss: 1.0975 });
    expect(byId('move-unchecked')).toBeNull();
    pv.flush(
      ok(
        preview({
          newStop: 1.0975,
          stopDistancePips: 25,
          stopDistanceAtr: 1.25,
          pnlAtNewStop: -125,
          rAtNewStop: -0.83,
        }),
      ),
    );
    fixture.detectChanges();
    expect(byId('trade-action-dialog').textContent).toContain('real money');
    expect(byId('trade-action-dialog').textContent).toContain('-125.00 USD');

    byId<HTMLButtonElement>('trade-action-apply').click();
    const mod = http.expectOne(`${BASE}/position/501/modify-sl-tp`);
    expect(mod.request.body).toMatchObject({
      stopLoss: 1.0975,
      takeProfit: null,
      brokerRouteOnly: true,
    });
    const cid = (mod.request.body as { correlationId: string }).correlationId;
    expect(cid).toMatch(/^chart-[0-9a-f]{20}$/);
    mod.flush(ok('Queued'));
    expect(fixture.componentInstance.pending()).toHaveLength(1);

    // The EA refuses it: the reason is shown and the trade layer re-read (the engine restored the broker's stop).
    vi.advanceTimersByTime(1600);
    http
      .expectOne(`${BASE}/position/command-status?correlationId=${cid}`)
      .flush(ok({ acknowledged: true, succeeded: false, result: 'Invalid stops' }));
    expect(fixture.componentInstance.pending()).toHaveLength(0);
    expect(notify.error).toHaveBeenCalledWith(expect.stringContaining('Invalid stops'));
    expect(changed).toBeGreaterThanOrEqual(2);
  });

  it('keeps Apply off when the engine refuses the change, and says why', () => {
    drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0995);
    fixture.detectChanges();
    http.expectOne(`${BASE}/position/501/change-preview`).flush(
      ok(
        preview({
          canApply: false,
          refusedReason: 'The new stop is 0.25 ATR from the current bid',
          gates: [
            {
              key: 'stopGuard',
              name: 'Stop distance',
              passed: false,
              blocking: true,
              detail: 'The new stop is 0.25 ATR from the current bid',
            },
          ],
        }),
      ),
    );
    fixture.detectChanges();
    expect(byId<HTMLButtonElement>('trade-action-apply').disabled).toBe(true);
    expect(byId('trade-action-dialog').textContent).toContain('0.25 ATR');
  });

  it('refuses a stop dragged through the price before asking anyone', () => {
    drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.1002);
    expect(notify.warning).toHaveBeenCalledWith(expect.stringContaining('below'));
    http.expectNone(`${BASE}/position/501/change-preview`);
  });

  it.each([
    ['over 5 s old', 5_001, 's old'],
    ['without a time', null, 'no usable time'],
  ])(
    'a stop dragged on a quote %s is not judged on it: the engine is asked, with the warning beside it',
    (_, age, why) => {
      const at = age === null ? undefined : Date.now() - age;
      fixture.componentRef.setInput('quote', { bid: 1.1, ask: 1.1001, at });
      // Through the old bid: the chart cannot say so, the engine decides.
      drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.1002);
      fixture.detectChanges();
      const pv = http.expectOne(`${BASE}/position/501/change-preview`);
      expect(pv.request.body).toEqual({ stopLoss: 1.1002 });
      expect(byId('move-unchecked').textContent).toContain(why);
      pv.flush(ok(preview({ canApply: false, refusedReason: 'at or through the current bid' })));
      fixture.detectChanges();
      expect(byId('move-unchecked')).not.toBeNull();
      expect(byId<HTMLButtonElement>('trade-action-apply').disabled).toBe(true);
      expect(notify.warning).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['over 5 s old', 5_001],
    ['without a time', null],
  ])(
    'a target dragged on a quote %s waits: the engine may not be able to check it either',
    (_, age) => {
      const at = age === null ? undefined : Date.now() - age;
      fixture.componentRef.setInput('quote', { bid: 1.1, ask: 1.1001, at });
      drag({ kind: 'positionTarget', refId: 501, price: 1.106 }, 1.108);
      expect(notify.warning).toHaveBeenCalledWith(
        expect.stringContaining('engine may not be able to check'),
      );
      http.expectNone(`${BASE}/position/501/change-preview`);
    },
  );

  it('measures the ticket’s brackets from the engine’s entry once the quote is old, with no new quote', () => {
    const chart = fixture.componentInstance as any;
    chart.manualTicketVisible = () => true;
    chart.ticket.set({ ...chart.ticket(), direction: 'Buy', atMarket: true });
    chart.ticketPreview.set({ direction: 'Buy', entry: 1.2 });
    expect(chart.bracketEntry()).toBe(1.1001);
    vi.advanceTimersByTime(6_000);
    expect(chart.bracketEntry()).toBe(1.2);
    chart.ticketPreview.set(null);
    expect(chart.bracketEntry()).toBeNull();
  });

  it('an old quote does not hold back a close', () => {
    fixture.componentRef.setInput('quote', { bid: 1.1, ask: 1.1001, at: Date.now() - 600_000 });
    click({ kind: 'positionEntry', refId: 501, price: 1.1 });
    http.expectOne(`${BASE}/position/501/change-preview`);
    expect(notify.warning).not.toHaveBeenCalled();
  });

  it("snaps a partial close to the instrument step and sends it at the step's decimals (UI04)", () => {
    // A 0.001 MT5 lot step: the old 2-decimal rounding sent 0.02 for 0.015.
    fixture.componentRef.setInput(
      'facts',
      instrumentFacts('EURUSD', { pair: { ...EURUSD_PAIR, lotStep: 0.001, minLotSize: 0.001 } }),
    );
    fixture.detectChanges();
    click({ kind: 'positionEntry', refId: 501, price: 1.1 });
    fixture.detectChanges();
    http
      .expectOne(`${BASE}/position/501/change-preview`)
      .flush(ok(preview({ closeLots: 0.5, closePnl: 0 })));
    fixture.detectChanges();
    const lots = byId<HTMLInputElement>('close-lots');
    lots.value = '0.0159';
    lots.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const pv = http.expectOne(`${BASE}/position/501/change-preview`);
    expect(pv.request.body).toEqual({ closeLots: 0.015 });
    pv.flush(ok(preview({ closeLots: 0.015, closePnl: 0 })));
    fixture.detectChanges();
    byId<HTMLButtonElement>('trade-action-apply').click();
    const close = http.expectOne(`${BASE}/position/501/close`);
    expect(close.request.body).toMatchObject({ id: 501, closeLots: 0.015 });
    close.flush(ok('PartialClose'));
  });

  it('an invalid or below-step close quantity turns Apply off until a valid one is re-checked', () => {
    fixture.componentRef.setInput(
      'facts',
      instrumentFacts('EURUSD', { pair: { ...EURUSD_PAIR, lotStep: 0.01, minLotSize: 0.01 } }),
    );
    fixture.detectChanges();
    click({ kind: 'positionEntry', refId: 501, price: 1.1 });
    fixture.detectChanges();
    http
      .expectOne(`${BASE}/position/501/change-preview`)
      .flush(ok(preview({ closeLots: 0.5, closePnl: 0 })));
    fixture.detectChanges();
    expect(byId<HTMLButtonElement>('trade-action-apply').disabled).toBe(false);
    const lots = byId<HTMLInputElement>('close-lots');
    // Below one step: no preview, and the full-close answer no longer enables Apply.
    lots.value = '0.001';
    lots.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    http.expectNone(`${BASE}/position/501/change-preview`);
    expect(byId<HTMLButtonElement>('trade-action-apply').disabled).toBe(true);
    // Not a number at all: the same.
    lots.value = '';
    lots.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    http.expectNone(`${BASE}/position/501/change-preview`);
    expect(byId<HTMLButtonElement>('trade-action-apply').disabled).toBe(true);
    // A valid quantity is checked again; Apply returns only with its answer.
    lots.value = '0.2';
    lots.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(byId<HTMLButtonElement>('trade-action-apply').disabled).toBe(true);
    http
      .expectOne(`${BASE}/position/501/change-preview`)
      .flush(ok(preview({ closeLots: 0.2, closePnl: 0 })));
    fixture.detectChanges();
    expect(byId<HTMLButtonElement>('trade-action-apply').disabled).toBe(false);
  });

  it('closes part of a position from its entry line at the live price', () => {
    click({ kind: 'positionEntry', refId: 501, price: 1.1 });
    fixture.detectChanges();
    http
      .expectOne(`${BASE}/position/501/change-preview`)
      .flush(ok(preview({ closeLots: 0.5, closePnl: 0 })));
    fixture.detectChanges();

    const lots = byId<HTMLInputElement>('close-lots');
    lots.value = '0.2';
    lots.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const pv = http.expectOne(`${BASE}/position/501/change-preview`);
    expect(pv.request.body).toEqual({ closeLots: 0.2 });
    pv.flush(ok(preview({ closeLots: 0.2, closePnl: 0 })));
    fixture.detectChanges();

    byId<HTMLButtonElement>('trade-action-apply').click();
    const close = http.expectOne(`${BASE}/position/501/close`);
    expect(close.request.body).toMatchObject({
      id: 501,
      closePrice: 1.1,
      closeLots: 0.2,
      brokerRouteOnly: true,
    });
    close.flush(ok('PartialClose'));
    expect(fixture.componentInstance.pending()[0]).toMatchObject({ kind: 'close', refId: 501 });
  });

  it('cancels a working order from its price line; without an EA command it settles as done', () => {
    click({ kind: 'orderPrice', refId: 601, price: 1.095 });
    fixture.detectChanges();
    byId<HTMLButtonElement>('trade-action-apply').click();
    const req = http.expectOne((r) =>
      r.url.startsWith(`${BASE}/order/601/cancel?correlationId=chart-`),
    );
    req.flush(ok(null));
    expect(fixture.componentInstance.pending()).toHaveLength(1);

    const none = {
      data: null,
      status: false,
      message: 'No EA command carries this correlation id',
      responseCode: '-14',
    };
    // Inside the grace period a missing command is not yet "engine-side only": still pending.
    vi.advanceTimersByTime(1600);
    http.expectOne((x) => x.url.includes('/position/command-status')).flush(none);
    expect(fixture.componentInstance.pending()).toHaveLength(1);
    // After it, the change was engine-side only (no broker ticket): done.
    vi.advanceTimersByTime(4600);
    http.expectOne((x) => x.url.includes('/position/command-status')).flush(none);
    expect(fixture.componentInstance.pending()).toHaveLength(0);
    expect(notify.success).toHaveBeenCalled();
  });

  it('a refused send leaves the line where it was and shows the reason in the dialog', () => {
    drag({ kind: 'positionTarget', refId: 501, price: 1.106 }, 1.108);
    fixture.detectChanges();
    http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview({ newTarget: 1.108 })));
    fixture.detectChanges();
    byId<HTMLButtonElement>('trade-action-apply').click();
    http.expectOne(`${BASE}/position/501/modify-sl-tp`).flush({
      data: 'NoBrokerRoute',
      status: false,
      message: 'No active EA for account 17 on EURUSD',
      responseCode: '-11',
    });
    fixture.detectChanges();
    expect(fixture.componentInstance.pending()).toHaveLength(0);
    expect(byId('trade-action-error').textContent).toContain('No active EA');
  });
  it('moves a working order’s entry with its stop and target, after the engine’s check, pending until the EA answers', () => {
    drag({ kind: 'orderPrice', refId: 601, price: 1.095, clickable: true, draggable: true }, 1.096);
    fixture.detectChanges();

    const pv = http.expectOne(`${BASE}/order/601/move-preview`);
    expect(pv.request.body).toEqual({ price: 1.096, stopLoss: 1.093, takeProfit: 1.102 });
    pv.flush(ok(entryPreview()));
    fixture.detectChanges();
    const text = byId('trade-action-dialog').textContent ?? '';
    expect(text).toContain('Move the working order');
    expect(text).toContain('41.0 pips from the ask');
    expect(text).toContain('60.00 USD');
    expect(text).toContain('2.00R');

    // Keep the stop and target where they are: the engine is asked again with them.
    const box = byId<HTMLInputElement>('entry-with-brackets');
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const again = http.expectOne(`${BASE}/order/601/move-preview`);
    expect(again.request.body).toEqual({ price: 1.096, stopLoss: 1.092, takeProfit: 1.101 });
    again.flush(ok(entryPreview({ newStop: 1.092, newTarget: 1.101 })));
    fixture.detectChanges();

    byId<HTMLButtonElement>('trade-action-apply').click();
    const move = http.expectOne(`${BASE}/order/601/move-entry`);
    expect(move.request.body).toMatchObject({ price: 1.096, stopLoss: 1.092, takeProfit: 1.101 });
    const cid = (move.request.body as { correlationId: string }).correlationId;
    expect(cid).toMatch(/^chart-[0-9a-f]{20}$/);
    move.flush(ok(null));
    expect(fixture.componentInstance.pending()).toEqual([
      expect.objectContaining({ kind: 'orderEntry', refId: 601, price: 1.096 }),
    ]);

    vi.advanceTimersByTime(1600);
    http
      .expectOne(`${BASE}/position/command-status?correlationId=${cid}`)
      .flush(ok({ acknowledged: true, succeeded: true, result: 'order modify: broker confirmed' }));
    expect(fixture.componentInstance.pending()).toHaveLength(0);
    expect(notify.success).toHaveBeenCalledWith(expect.stringContaining('Entry at 1.096'));
  });

  it('keeps Apply off for an entry move the engine would refuse, with its reason', () => {
    drag(
      { kind: 'orderPrice', refId: 601, price: 1.095, clickable: true, draggable: true },
      1.0965,
    );
    fixture.detectChanges();
    http.expectOne(`${BASE}/order/601/move-preview`).flush(
      ok(
        entryPreview({
          canApply: false,
          refusedGate: 'eaVersion',
          refusedReason: 'The EA runs v8.47.249; moving an order’s entry needs v8.47.250 or later.',
          gates: [
            {
              key: 'eaVersion',
              name: 'EA build',
              passed: false,
              blocking: true,
              detail: 'The EA runs v8.47.249; moving an order’s entry needs v8.47.250 or later.',
            },
          ],
        }),
      ),
    );
    fixture.detectChanges();
    expect(byId<HTMLButtonElement>('trade-action-apply').disabled).toBe(true);
    expect(byId('trade-action-dialog').textContent).toContain('needs v8.47.250');
  });

  // ── OCO pairs (C8) ─────────────────────────────────────────────────────────

  const PAIR = {
    id: 12,
    tradingAccountId: 17,
    symbol: 'EURUSD',
    status: 'Active',
    filledLeg: null,
    note: null,
    cancelRequested: false,
    createdAtUtc: '2026-10-23T12:00:00Z',
    updatedAtUtc: '2026-10-23T12:00:00Z',
    closedAtUtc: null,
    legs: [
      {
        leg: 1,
        tradeSignalId: 901,
        orderId: 601,
        direction: 'Buy',
        entryPrice: 1.095,
        stopLoss: 1.092,
        takeProfit: 1.101,
        phase: 'OrderWorking',
        detail: '',
      },
      {
        leg: 2,
        tradeSignalId: 902,
        orderId: null,
        direction: 'Sell',
        entryPrice: 1.105,
        stopLoss: 1.108,
        takeProfit: 1.099,
        phase: 'SignalWorking',
        detail: '',
      },
    ],
  };

  it('reads the account’s open OCO pairs for the symbol and cancels a leg’s order as the pair', () => {
    const read = http.expectOne((r) => r.url.startsWith(`${BASE}/order/oco`));
    expect(read.request.url).toContain('symbol=EURUSD');
    expect(read.request.url).toContain('tradingAccountId=17');
    read.flush(ok([PAIR]));
    fixture.detectChanges();

    click({ kind: 'orderPrice', refId: 601, price: 1.095 });
    fixture.detectChanges();
    expect(byId('trade-action-dialog').textContent).toContain('Cancel the OCO pair #12');
    byId<HTMLButtonElement>('trade-action-apply').click();

    const del = http.expectOne(`${BASE}/order/oco/12`);
    expect(del.request.method).toBe('DELETE');
    del.flush(ok({ ...PAIR, status: 'Cancelling', cancelRequested: true }));
    expect(notify.success).toHaveBeenCalled();
    expect(changed).toBeGreaterThan(0);
    // No single-order cancel was sent.
    http.expectNone((r) => r.url.includes('/order/601/cancel'));
  });

  it('a click on a leg still waiting as a signal also asks to cancel the pair', () => {
    http.expectOne((r) => r.url.startsWith(`${BASE}/order/oco`)).flush(ok([PAIR]));
    fixture.detectChanges();

    click({ kind: 'ocoLeg', refId: 12, price: 1.105 });
    fixture.detectChanges();
    expect(byId('trade-action-dialog').textContent).toContain('Leg 2: Sell');
  });
});
