import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import type { OrderDto } from '@core/api/api.types';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { NotificationService } from '@core/notifications/notification.service';
import { declareSignalIo } from '@shared/testing/jit-signal-io';

import type { ChartPosition } from '../overlays/trade-layer';
import { instrumentFacts } from '../datafeed/instrument-facts';
import { ChartTradingComponent } from './chart-trading.component';
import { LIVE_ORDER_EDITING_FLAG, PREVIEW_MAX_AGE_MS } from './live-order-edit';
import type { OrderEntryMovePreview, PositionChangePreview } from './manual-trading.types';
import type { TradeLine } from './trade-lines';

/**
 * P1-E live order editing (switch `chart-live-order-editing`). Every write here is answered by HttpTestingController:
 * nothing leaves the test.
 */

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
    'accounts',
    'positionsRead',
    'ordersRead',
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
  brokerOrderId: '77',
} as OrderDto;

function preview(over: Partial<PositionChangePreview> = {}): PositionChangePreview {
  return {
    positionId: 501,
    tradingAccountId: 17,
    accountId: '107699364',
    accountName: 'Demo 17',
    accountType: 'Demo',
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
    newStop: 1.0975,
    stopDistancePips: 25,
    stopDistanceAtr: 1.25,
    pnlAtNewStop: -125,
    rAtNewStop: -0.83,
    newTarget: null,
    pnlAtNewTarget: null,
    rAtNewTarget: null,
    closeLots: null,
    closePnl: null,
    gates: [],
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
    gates: [],
    canApply: true,
    refusedReason: null,
    refusedGate: null,
    ...over,
  };
}

function setup(flag: boolean) {
  const notify = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({
    imports: [ChartTradingComponent],
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      {
        provide: RUNTIME_CONFIG,
        useValue: {
          apiBaseUrl: 'http://test',
          featureFlags: {
            [LIVE_ORDER_EDITING_FLAG]: flag
              ? { enabled: true, accounts: [17] }
              : { enabled: false },
          },
        },
      },
      { provide: NotificationService, useValue: notify },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture: ComponentFixture<ChartTradingComponent> =
    TestBed.createComponent(ChartTradingComponent);
  const ref = fixture.componentRef;
  ref.setInput('symbol', 'EURUSD');
  ref.setInput('precision', 5);
  ref.setInput('facts', EURUSD_FACTS);
  ref.setInput('quote', { bid: 1.1, ask: 1.1001, at: Date.now() });
  ref.setInput('positions', [POSITION]);
  ref.setInput('orders', [ORDER]);
  ref.setInput('accountIds', [17]);
  ref.setInput('accounts', [{ id: 17, accountName: 'Demo 17', accountType: 'Demo' }]);
  const state = { changed: 0 };
  fixture.componentInstance.changed.subscribe(() => state.changed++);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const c = fixture.componentInstance as unknown as {
    onLineMoved(m: { line: TradeLine; price: number }): void;
    allLines(): TradeLine[];
  };
  const drag = (line: Partial<TradeLine>, price: number) => {
    c.onLineMoved({ line: line as TradeLine, price });
    fixture.detectChanges();
  };
  const byId = <T extends Element>(id: string) =>
    el.querySelector(`[data-testid="${id}"]`) as T | null;
  const applyButton = () => byId<HTMLButtonElement>('trade-action-apply')!;
  const flushOco = () =>
    http
      .match((r) => r.method === 'GET' && r.url.startsWith(`${BASE}/order/oco`))
      .forEach((r) => r.flush(ok([])));
  const click = (line: Partial<TradeLine>) => {
    (fixture.componentInstance as unknown as { onLineClicked(l: TradeLine): void }).onLineClicked(
      line as TradeLine,
    );
    fixture.detectChanges();
  };
  return {
    fixture,
    http,
    el,
    drag,
    click,
    byId,
    applyButton,
    notify,
    state,
    flushOco,
    lines: () => c.allLines(),
  };
}

describe('ChartTradingComponent live order editing (P1-E)', () => {
  let t: ReturnType<typeof setup>;

  beforeAll(() => {
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    proto['showModal'] ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto['close'] ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  });

  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    t.flushOco();
    t.fixture.destroy();
    t.http.verify();
    vi.useRealTimers();
  });

  describe('switch off', () => {
    beforeEach(() => (t = setup(false)));

    it('keeps the drag exactly as before: no checks section, no proposed line, the old side warning', () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      expect(t.byId('live-edit')).toBeNull();
      expect(t.lines().some((l) => l.key.startsWith('proposal:'))).toBe(false);
      expect(t.applyButton().disabled).toBe(false);
      t.fixture.componentInstance.closeAction();

      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.1002);
      expect(t.notify.warning).toHaveBeenCalledWith(expect.stringContaining('below'));
      t.http.expectNone(`${BASE}/position/501/change-preview`);
      expect(t.byId('live-edit-records')).toBeNull();
      t.fixture.componentInstance.closeAction();

      t.click({ kind: 'positionEntry', refId: 501, price: 1.1 });
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, closeLots: 0.5, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.byId('live-close')).toBeNull();
    });
  });

  describe('switch off (close and entry move)', () => {
    beforeEach(() => (t = setup(false)));

    it('closes exactly as before: no account gate, no live-close checks, no records', () => {
      t.fixture.componentRef.setInput('accounts', [
        { id: 17, accountName: 'Real 17', accountType: 'Real' },
      ]);
      t.fixture.detectChanges();
      t.click({ kind: 'positionEntry', refId: 501, price: 1.1 });
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ accountType: 'Real', newStop: null, closeLots: 0.5, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.byId('live-close')).toBeNull();
      expect(t.byId('live-close-account')).toBeNull();
      expect(t.applyButton().disabled).toBe(false);
      t.applyButton().click();
      const close = t.http.expectOne(`${BASE}/position/501/close`);
      expect(close.request.body).toMatchObject({ closeLots: 0.5, brokerRouteOnly: true });
      close.flush(ok('Closed'));
      t.fixture.detectChanges();
      expect(t.byId('live-edit-records')).toBeNull();
    });

    it('moves an entry exactly as before: no side check, digits rounding, no records', () => {
      t.drag({ kind: 'orderPrice', refId: 601, price: 1.095 }, 1.096);
      expect(t.byId('live-edit')).toBeNull();
      const pv = t.http.expectOne(`${BASE}/order/601/move-preview`);
      expect(pv.request.body).toEqual({ price: 1.096, stopLoss: 1.093, takeProfit: 1.102 });
      pv.flush(ok(entryPreview()));
      t.fixture.detectChanges();
      t.applyButton().click();
      const mv = t.http.expectOne(`${BASE}/order/601/move-entry`);
      expect(mv.request.body).toMatchObject({ price: 1.096, stopLoss: 1.093, takeProfit: 1.102 });
      mv.flush(ok('Queued'));
      t.fixture.detectChanges();
      expect(t.byId('live-edit-records')).toBeNull();
    });
  });

  describe('switch on', () => {
    beforeEach(() => (t = setup(true)));

    it('shows old and new values and risk, sends through modify-sl-tp only after Apply, and follows the EA', () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097, label: 'SL' }, 1.0975);
      // A proposed line is drawn while the dialog is open; nothing is sent yet.
      expect(t.lines().find((l) => l.key.startsWith('proposal:'))?.label).toContain('not sent');
      expect(t.applyButton().disabled).toBe(true);
      const pv = t.http.expectOne(`${BASE}/position/501/change-preview`);
      expect(pv.request.body).toEqual({ stopLoss: 1.0975 });
      pv.flush(ok(preview()));
      t.fixture.detectChanges();

      expect(t.byId('live-edit-old')!.textContent).toContain('1.09700');
      expect(t.byId('live-edit-new')!.textContent).toContain('1.09750');
      const risk = t.byId('live-edit-risk')!.textContent!;
      expect(risk).toContain('-150.00 USD');
      expect(risk).toContain('-125.00 USD');
      expect(t.byId('live-edit-checked')).not.toBeNull();
      expect(t.applyButton().disabled).toBe(false);

      t.applyButton().click();
      t.fixture.detectChanges();
      const mod = t.http.expectOne(`${BASE}/position/501/modify-sl-tp`);
      expect(mod.request.method).toBe('POST');
      expect(mod.request.body).toMatchObject({
        stopLoss: 1.0975,
        takeProfit: null,
        brokerRouteOnly: true,
      });
      const cid = (mod.request.body as { correlationId: string }).correlationId;
      mod.flush(ok('Queued'));
      t.fixture.detectChanges();
      const records = () => t.byId('live-edit-records')!;
      expect(records().textContent).toContain('Stop loss 1.09700 → 1.09750');
      expect(records().textContent).toContain('waiting for the EA');

      vi.advanceTimersByTime(1600);
      t.http
        .expectOne(`${BASE}/position/command-status?correlationId=${cid}`)
        .flush(ok({ acknowledged: true, succeeded: true, result: null }));
      t.fixture.detectChanges();
      expect(records().textContent).toContain('Confirmed by the EA');
    });

    it('lists the failed checks and asks the engine nothing while one fails', () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.1002);
      expect(t.byId('live-edit-problems')!.textContent).toContain('below the bid 1.10000');
      expect(t.applyButton().disabled).toBe(true);
      expect(t.notify.warning).not.toHaveBeenCalled();
      t.http.expectNone(`${BASE}/position/501/change-preview`);
      t.fixture.componentInstance.closeAction();

      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.097505);
      expect(t.byId('live-edit-problems')!.textContent).toContain("not on EURUSD's price step");
      t.http.expectNone(`${BASE}/position/501/change-preview`);
    });

    it('refuses to edit a symbol whose specification is only guessed', () => {
      t.fixture.componentRef.setInput('facts', { ...EURUSD_FACTS, origin: 'guess' });
      t.fixture.detectChanges();
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      expect(t.byId('live-edit-problems')!.textContent).toContain('only guessed');
      t.http.expectNone(`${BASE}/position/501/change-preview`);
    });

    it('goes stale when the price moves, the position changes or the check ages, and a new check clears it', () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      expect(t.applyButton().disabled).toBe(false);

      t.fixture.componentRef.setInput('quote', { bid: 1.1003, ask: 1.1004, at: Date.now() });
      t.fixture.detectChanges();
      expect(t.byId('live-edit-stale')!.textContent).toContain('moved 30 ticks');
      expect(t.applyButton().disabled).toBe(true);

      t.byId<HTMLButtonElement>('live-edit-recheck')!.click();
      t.fixture.detectChanges();
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      expect(t.byId('live-edit-stale')).toBeNull();
      expect(t.applyButton().disabled).toBe(false);

      t.fixture.componentRef.setInput('positions', [{ ...POSITION, openLots: 0.3 }]);
      t.fixture.detectChanges();
      expect(t.byId('live-edit-stale')!.textContent).toContain('position changed');
      expect(t.applyButton().disabled).toBe(true);
      t.fixture.componentRef.setInput('positions', [POSITION]);
      t.fixture.detectChanges();
      expect(t.applyButton().disabled).toBe(false);

      vi.advanceTimersByTime(PREVIEW_MAX_AGE_MS + 1_000);
      t.http
        .match((r) => r.url.includes('/position/command-status'))
        .forEach((r) => r.flush(ok(null)));
      // A fresh quote at the same price: only the check's age is at issue.
      t.fixture.componentRef.setInput('quote', { bid: 1.1, ask: 1.1001, at: Date.now() });
      t.fixture.detectChanges();
      expect(t.byId('live-edit-stale')!.textContent).toContain('30 s old');
      expect(t.applyButton().disabled).toBe(true);
    });

    it('keeps a refusal visible, keeps no optimistic state and needs a new check', () => {
      t.drag({ kind: 'positionTarget', refId: 501, price: 1.106 }, 1.108);
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, newTarget: 1.108, pnlAtNewTarget: 400 })));
      t.fixture.detectChanges();
      t.applyButton().click();
      t.http.expectOne(`${BASE}/position/501/modify-sl-tp`).flush({
        status: false,
        responseCode: '-11',
        message: 'No EA carries this account',
        data: null,
      });
      t.fixture.detectChanges();
      expect(t.byId('trade-action-error')!.textContent).toContain('No EA carries this account');
      expect(t.byId('live-edit-records')!.textContent).toContain('Refused');
      expect(t.fixture.componentInstance.pending()).toHaveLength(0);
      expect(t.applyButton().disabled).toBe(true);
      expect(t.state.changed).toBeGreaterThan(0);
    });

    it('calls an unanswered send unknown, re-reads the broker and needs a new check', () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      t.applyButton().click();
      t.http
        .expectOne(`${BASE}/position/501/modify-sl-tp`)
        .flush('gone', { status: 502, statusText: 'Bad Gateway' });
      t.fixture.detectChanges();
      expect(t.byId('trade-action-error')!.textContent).toContain(
        'may or may not have been applied',
      );
      expect(t.byId('live-edit-stale')!.textContent).toContain(
        'outcome of the last send is unknown',
      );
      expect(t.byId('live-edit-records')!.textContent).toContain('Outcome unknown');
      expect(t.applyButton().disabled).toBe(true);
      expect(t.fixture.componentInstance.pending()).toHaveLength(0);
      expect(t.state.changed).toBeGreaterThan(0);
    });

    it('re-runs the check, debounced, when the proposed level is typed', () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      expect(t.applyButton().disabled).toBe(false);

      const level = t.byId<HTMLInputElement>('live-edit-level')!;
      const type = (v: string) => {
        level.value = v;
        level.dispatchEvent(new Event('input'));
        t.fixture.detectChanges();
      };
      type('1.0976');
      type('1.097623');
      // The old check is void at once; nothing is asked while typing.
      expect(t.applyButton().disabled).toBe(true);
      t.http.expectNone(`${BASE}/position/501/change-preview`);
      vi.advanceTimersByTime(400);
      const pv = t.http.expectOne(`${BASE}/position/501/change-preview`);
      // Snapped to the tick.
      expect(pv.request.body).toEqual({ stopLoss: 1.09762 });
      pv.flush(ok(preview({ newStop: 1.09762 })));
      t.fixture.detectChanges();
      expect(t.byId('live-edit-new')!.textContent).toContain('1.09762');
      expect(t.applyButton().disabled).toBe(false);

      type('1.1005');
      vi.advanceTimersByTime(400);
      t.fixture.detectChanges();
      t.http.expectNone(`${BASE}/position/501/change-preview`);
      expect(t.byId('live-edit-problems')!.textContent).toContain('below the bid');
      expect(t.applyButton().disabled).toBe(true);
    });

    const closeFlow = (ackResult: string | null) => {
      t.click({ kind: 'positionEntry', refId: 501, price: 1.1 });
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, closeLots: 0.5, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.byId('live-close-remaining')!.textContent).toContain('full close');
      const lots = t.byId<HTMLInputElement>('close-lots')!;
      lots.value = '0.2';
      lots.dispatchEvent(new Event('change'));
      t.fixture.detectChanges();
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, closeLots: 0.2, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.byId('live-close-remaining')!.textContent).toContain('0.3');
      expect(t.byId('live-close-protection')!.textContent).toContain('1.09700');
      expect(t.byId('live-close-linked')!.textContent).toContain('1 working');
      expect(t.byId('live-close-targets')!.textContent).toContain('More than one take-profit');
      t.applyButton().click();
      const close = t.http.expectOne(`${BASE}/position/501/close`);
      expect(close.request.body).toMatchObject({ closeLots: 0.2, brokerRouteOnly: true });
      const cid = (close.request.body as { correlationId: string }).correlationId;
      close.flush(ok('Closed'));
      t.fixture.detectChanges();
      vi.advanceTimersByTime(1600);
      t.http
        .expectOne(`${BASE}/position/command-status?correlationId=${cid}`)
        .flush(ok({ acknowledged: true, succeeded: true, result: ackResult }));
      t.fixture.detectChanges();
      // H1: judged from the broker data in the acknowledgement; the engine's position row is never re-read as proof.
      t.http.expectNone(`${BASE}/position/501`);
      return t.byId('live-edit-records')!.textContent!;
    };

    it('confirms a partial close only from the broker volume in the EA acknowledgement', () => {
      const text = closeFlow('close: position reduced to 0.3000 lots');
      expect(text).toContain('Close 0.2');
      expect(text).toContain('Confirmed by the EA');
      expect(text).toContain('The broker reports 0.3');
    });

    it('says when the broker closed only part of it', () => {
      const text = closeFlow('close: position reduced to 0.4000 lots');
      expect(text).toContain('Partly done');
      expect(text).toContain('The broker reports 0.4');
    });

    it('calls a position the broker reports gone after a PARTIAL close unexpected', () => {
      const text = closeFlow('close: position closed');
      expect(text).toContain('Outcome unknown');
      expect(text).toContain('only 0.2 of 0.5');
    });

    it("words a volume-less confirmation as the engine's record, not a broker fact", () => {
      const text = closeFlow('close: broker confirmed');
      expect(text).toContain('did not report the remaining volume');
      expect(text).toContain("The engine's record shows");
    });

    /** Opens the close dialog for the whole position with a passing preview. */
    const flushOcoNow = () => {
      t.flushOco();
      t.fixture.detectChanges();
    };

    const openClose = () => {
      t.click({ kind: 'positionEntry', refId: 501, price: 1.1 });
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, closeLots: 0.5, closePnl: 0 })));
      t.fixture.detectChanges();
    };

    it('H2 / review 2 M1: an unknown-outcome close closes the dialog and blocks the position for two re-reads', () => {
      openClose();
      t.applyButton().click();
      t.http
        .expectOne(`${BASE}/position/501/close`)
        .flush('gone', { status: 504, statusText: 'Gateway Timeout' });
      t.fixture.detectChanges();
      // The dialog is gone; the record says the outcome is unknown.
      expect(t.fixture.componentInstance.action()).toBeNull();
      expect(t.byId('live-edit-records')!.textContent).toContain('Outcome unknown');

      // Reopening while blocked offers nothing.
      openClose();
      expect(t.byId('live-close-blocked')).not.toBeNull();
      expect(t.applyButton().disabled).toBe(true);
      t.fixture.componentInstance.apply();
      t.http.expectNone(`${BASE}/position/501/close`);

      // A fresh list that is not a read releases nothing; a read that was already in flight lands: still blocked. The
      // next completed read releases it, and its old check is dropped, so a new preview is needed before Apply.
      t.fixture.componentRef.setInput('positions', [{ ...POSITION }]);
      t.fixture.detectChanges();
      expect(t.byId('live-close-blocked')).not.toBeNull();
      t.fixture.componentRef.setInput('positionsRead', 1);
      t.fixture.detectChanges();
      expect(t.byId('live-close-blocked')).not.toBeNull();
      t.fixture.componentRef.setInput('positionsRead', 2);
      t.fixture.detectChanges();
      expect(t.byId('live-close-blocked')).toBeNull();
      expect(t.applyButton().disabled).toBe(true);
      t.byId<HTMLButtonElement>('live-close-recheck')!.click();
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, closeLots: 0.5, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.applyButton().disabled).toBe(false);
    });

    it('review 2 M1: an unknown partial close cannot turn into a full close after the re-read', () => {
      openClose();
      (t.fixture.componentInstance as unknown as { setCloseLots(v: string): void }).setCloseLots(
        '0.25',
      );
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, closeLots: 0.25, closePnl: 0 })));
      t.fixture.detectChanges();
      t.applyButton().click();
      t.http
        .expectOne(`${BASE}/position/501/close`)
        .flush('gone', { status: 504, statusText: 'Gateway Timeout' });
      t.fixture.detectChanges();
      expect(t.fixture.componentInstance.action()).toBeNull();
      // The close did reach the engine: its record now shows 0.25 open; two re-reads land.
      t.fixture.componentRef.setInput('positions', [{ ...POSITION, openLots: 0.25 }]);
      t.fixture.componentRef.setInput('positionsRead', 1);
      t.fixture.detectChanges();
      t.fixture.componentRef.setInput('positions', [{ ...POSITION, openLots: 0.25 }]);
      t.fixture.componentRef.setInput('positionsRead', 2);
      t.fixture.detectChanges();
      t.http.expectNone(`${BASE}/position/501/close`);
      // A new close needs a new dialog; a preview made for the old quantity does not pass.
      t.click({ kind: 'positionEntry', refId: 501, price: 1.1 });
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ openLots: 0.5, newStop: null, closeLots: 0.25, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.byId('live-close-stale')!.textContent).toContain(
        'made for 0.5 open; the list shows 0.25',
      );
      expect(t.applyButton().disabled).toBe(true);
    });

    it('H2: shows AlreadyClosing as skipped, not confirmed, and waits for nothing', () => {
      openClose();
      t.applyButton().click();
      t.http.expectOne(`${BASE}/position/501/close`).flush(ok('AlreadyClosing'));
      t.fixture.detectChanges();
      const text = t.byId('live-edit-records')!.textContent!;
      expect(text).toContain('Skipped: a close is already pending');
      expect(text).not.toContain('Confirmed');
      expect(t.fixture.componentInstance.pending()).toHaveLength(0);
      vi.advanceTimersByTime(1600);
      t.http.expectNone((r) => r.url.includes('command-status'));
    });

    it('H3: names the account in every edit dialog, an order stop included', () => {
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      expect(t.byId('live-edit-account')!.textContent).toContain('Demo 17 (#17) · Demo');
      t.fixture.componentInstance.closeAction();
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      expect(t.byId('live-edit-account')!.textContent).toContain('(#17) · Demo');
    });

    it('H3: refuses an edit on a non-Demo account, from the preview or the account list', () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ accountType: 'Real' })));
      t.fixture.detectChanges();
      // The list says Demo, the engine says Real: a disagreement is "not known" — refused either way.
      expect(t.byId('live-edit-account-problem')!.textContent).toContain('not known');
      expect(t.applyButton().disabled).toBe(true);
      t.fixture.componentInstance.closeAction();

      t.fixture.componentRef.setInput('accounts', [
        { id: 17, accountName: 'Real 17', accountType: 'Real' },
      ]);
      t.fixture.detectChanges();
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      expect(t.byId('live-edit-account-problem')!.textContent).toContain(
        'limited to Demo accounts',
      );
      expect(t.applyButton().disabled).toBe(true);
      t.applyButton().click();
      t.http.expectNone(`${BASE}/order/601/modify`);
      t.fixture.componentInstance.closeAction();

      t.click({ kind: 'positionEntry', refId: 501, price: 1.1 });
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ accountType: 'Real', newStop: null, closeLots: 0.5, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.byId('live-close-account-problem')!.textContent).toContain(
        'limited to Demo accounts',
      );
      expect(t.applyButton().disabled).toBe(true);
    });

    it('H3: refuses an order edit whose account type is unknown', () => {
      t.fixture.componentRef.setInput('accounts', []);
      t.fixture.detectChanges();
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      expect(t.byId('live-edit-account-problem')!.textContent).toContain('not known');
      expect(t.applyButton().disabled).toBe(true);
    });

    it('M1: a stalled quote (over 5 s old, or with no time) cannot decide the side of the market', () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      expect(t.applyButton().disabled).toBe(false);
      // The feed stalls: no new quote for 6 s.
      vi.advanceTimersByTime(6_000);
      t.fixture.detectChanges();
      expect(t.byId('live-edit-problems')!.textContent).toMatch(/live quote is \d+ s old/);
      expect(t.applyButton().disabled).toBe(true);
      t.fixture.componentInstance.closeAction();

      t.fixture.componentRef.setInput('quote', { bid: 1.1, ask: 1.1001 });
      t.fixture.detectChanges();
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      expect(t.byId('live-edit-problems')!.textContent).toContain('carries no usable time');
      t.http.expectNone(`${BASE}/position/501/change-preview`);
    });

    it("M2 / short: a short position's stop needs the ask and refuses when it is missing", () => {
      t.fixture.componentRef.setInput('positions', [
        { ...POSITION, direction: 'Short', stopLoss: 1.104, takeProfit: 1.094 },
      ]);
      t.fixture.componentRef.setInput('quote', { bid: 1.1, ask: null, at: Date.now() });
      t.fixture.detectChanges();
      t.drag({ kind: 'positionStop', refId: 501, price: 1.104 }, 1.1035);
      expect(t.byId('live-edit-problems')!.textContent).toContain('ask is not known');
      t.http.expectNone(`${BASE}/position/501/change-preview`);
      t.fixture.componentInstance.closeAction();

      t.fixture.componentRef.setInput('quote', { bid: 1.1, ask: 1.1001, at: Date.now() });
      t.fixture.detectChanges();
      // Below the ask: there a short's stop would close at once.
      t.drag({ kind: 'positionStop', refId: 501, price: 1.104 }, 1.1001);
      expect(t.byId('live-edit-problems')!.textContent).toContain('above the ask 1.10010');
      t.fixture.componentInstance.closeAction();
      t.drag({ kind: 'positionStop', refId: 501, price: 1.104 }, 1.1035);
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ isLong: false, newStop: 1.1035, currentStop: 1.104 })));
      t.fixture.detectChanges();
      expect(t.applyButton().disabled).toBe(false);
    });

    it('sell: a sell limit entry stays above the bid', () => {
      t.fixture.componentRef.setInput('orders', [
        { ...ORDER, orderType: 'Sell', price: 1.105, stopLoss: 1.108, takeProfit: 1.099 },
      ]);
      t.fixture.detectChanges();
      t.drag({ kind: 'orderPrice', refId: 601, price: 1.105 }, 1.0999);
      expect(t.byId('live-edit-problems')!.textContent).toContain(
        'sell limit must stay above the bid',
      );
      t.http.expectNone(`${BASE}/order/601/move-preview`);
      t.fixture.componentInstance.closeAction();
      t.drag({ kind: 'orderPrice', refId: 601, price: 1.105 }, 1.106);
      const pv = t.http.expectOne(`${BASE}/order/601/move-preview`);
      expect(pv.request.body).toEqual({ price: 1.106, stopLoss: 1.109, takeProfit: 1.1 });
      pv.flush(ok(entryPreview({ isBuy: false })));
    });

    it("M3: a broker refusal is worded as the engine's record, never as what the broker holds", () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      t.applyButton().click();
      const mod = t.http.expectOne(`${BASE}/position/501/modify-sl-tp`);
      const cid = (mod.request.body as { correlationId: string }).correlationId;
      mod.flush(ok('Queued'));
      vi.advanceTimersByTime(1600);
      t.http
        .expectOne(`${BASE}/position/command-status?correlationId=${cid}`)
        .flush(ok({ acknowledged: true, succeeded: false, result: 'Invalid stops' }));
      t.fixture.detectChanges();
      const records = t.byId('live-edit-records')!.textContent!;
      expect(records).toContain("the engine's record");
      expect(records).not.toContain('what the broker holds');
      expect(t.notify.error).toHaveBeenCalledWith(expect.stringContaining("the engine's record"));
    });

    const drainStatus = (
      answer: unknown = ok({ acknowledged: false, succeeded: null, result: null }),
    ) =>
      t.http
        .match((r) => r.url.includes('/position/command-status'))
        .forEach((r) => r.flush(answer as object));

    const sendStop = () => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      t.applyButton().click();
      t.http.expectOne(`${BASE}/position/501/modify-sl-tp`).flush(ok('Queued'));
      t.fixture.detectChanges();
    };

    it('M4: a timed-out change keeps blocking its line until it is answered or dismissed', () => {
      sendStop();
      for (let i = 0; i < 82; i++) {
        vi.advanceTimersByTime(1_500);
        drainStatus();
      }
      t.fixture.detectChanges();
      expect(t.byId('live-edit-records')!.textContent).toContain(
        'No answer from the EA in two minutes',
      );
      expect(t.fixture.componentInstance.pending()).toHaveLength(1);
      expect(t.lines().some((l) => l.key === 'pos:501:stop')).toBe(false);
      // Still asked about after the timeout.
      vi.advanceTimersByTime(1_500);
      expect(t.http.match((r) => r.url.includes('/position/command-status')).length).toBe(1);

      const dismiss = t.el.querySelector<HTMLButtonElement>('.le-rec-x')!;
      dismiss.click();
      t.fixture.detectChanges();
      expect(t.fixture.componentInstance.pending()).toHaveLength(0);
      expect(t.lines().some((l) => l.key === 'pos:501:stop')).toBe(true);
    });

    it('M5: a change with no EA command is "saved in the engine", never confirmed by the EA', () => {
      sendStop();
      vi.advanceTimersByTime(1_500);
      drainStatus({ status: false, responseCode: '-14', message: 'No command', data: null });
      vi.advanceTimersByTime(6_000);
      drainStatus({ status: false, responseCode: '-14', message: 'No command', data: null });
      t.fixture.detectChanges();
      const text = t.byId('live-edit-records')!.textContent!;
      expect(text).toContain('Saved in the engine (no broker order)');
      expect(text).not.toContain('Confirmed by the EA');
    });

    it('M5: an engine-only answer (01) is labelled saved in the engine', () => {
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      t.applyButton().click();
      t.http.expectOne(`${BASE}/order/601/modify`).flush(ok('Saved', '01'));
      t.fixture.detectChanges();
      expect(t.byId('live-edit-records')!.textContent).toContain(
        'Saved in the engine (no broker order)',
      );
    });

    it('L1: an entry move on a coarse tick sends exactly the levels it checked', () => {
      const quarter = { ...EURUSD_FACTS, tickSize: 0.25, precision: 2 };
      t.fixture.componentRef.setInput('facts', quarter);
      t.fixture.componentRef.setInput('precision', 2);
      t.fixture.componentRef.setInput('quote', { bid: 5010, ask: 5010.25, at: Date.now() });
      t.fixture.componentRef.setInput('orders', [
        { ...ORDER, price: 5000, stopLoss: 4990.1, takeProfit: 5020 },
      ]);
      t.fixture.detectChanges();
      t.drag({ kind: 'orderPrice', refId: 601, price: 5000 }, 5001);
      const pv = t.http.expectOne(`${BASE}/order/601/move-preview`);
      // The stop 4990.10 + 1 = 4991.10 is snapped to the quarter tick before it is checked and sent.
      expect(pv.request.body).toEqual({ price: 5001, stopLoss: 4991, takeProfit: 5021 });
      pv.flush(ok(entryPreview()));
      t.fixture.detectChanges();
      t.applyButton().click();
      const mv = t.http.expectOne(`${BASE}/order/601/move-entry`);
      expect(mv.request.body).toMatchObject({ price: 5001, stopLoss: 4991, takeProfit: 5021 });
      mv.flush(ok('Queued'));
    });

    it('L2: checks a partial close against the minimum and the lot step', () => {
      t.fixture.componentRef.setInput('facts', {
        ...EURUSD_FACTS,
        minQuantity: 0.1,
        quantityStep: 0.01,
      });
      t.fixture.detectChanges();
      openClose();
      const lots = t.byId<HTMLInputElement>('close-lots')!;
      lots.value = '0.45';
      lots.dispatchEvent(new Event('change'));
      t.fixture.detectChanges();
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, closeLots: 0.45, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.byId('live-close-problems')!.textContent).toContain('below the minimum');
      expect(t.applyButton().disabled).toBe(true);
    });

    it('L2: a close check older than 30 s must be made again', () => {
      openClose();
      expect(t.applyButton().disabled).toBe(false);
      vi.advanceTimersByTime(31_000);
      t.fixture.detectChanges();
      expect(t.byId('live-close-stale')!.textContent).toContain('30 s old');
      expect(t.applyButton().disabled).toBe(true);
      t.byId<HTMLButtonElement>('live-close-recheck')!.click();
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, closeLots: 0.5, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.applyButton().disabled).toBe(false);
    });

    it('scope change during a close: the check no longer holds', () => {
      openClose();
      t.fixture.componentRef.setInput('accountIds', [17, 18]);
      t.fixture.detectChanges();
      expect(t.byId('live-close-stale')!.textContent).toContain('account scope changed');
      expect(t.applyButton().disabled).toBe(true);
      t.applyButton().click();
      t.http.expectNone(`${BASE}/position/501/close`);
    });

    it('the switch flipped mid-flight drops the open dialog, so nothing checked under one rule set is sent under the other', () => {
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      expect(t.applyButton().disabled).toBe(false);
      TestBed.inject(FeatureFlagsService).set(LIVE_ORDER_EDITING_FLAG, false);
      t.fixture.detectChanges();
      expect(t.fixture.componentInstance.action()).toBeNull();
      expect(t.byId('trade-action-apply')).toBeNull();
      t.http.expectNone(`${BASE}/order/601/modify`);
      expect(t.notify.info).toHaveBeenCalledWith(expect.stringContaining('switched off'));
      // A change already sent keeps being followed with the switch off (the old path settles it).
      expect(t.byId('live-edit-records')).toBeNull();
    });

    it('Review 2 H1: a close fails closed when the position drops out of the list (Real account, scope change)', () => {
      t.fixture.componentRef.setInput('accounts', [
        { id: 17, accountName: 'Real 17', accountType: 'Real' },
      ]);
      t.fixture.detectChanges();
      t.click({ kind: 'positionEntry', refId: 501, price: 1.1 });
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ accountType: 'Real', newStop: null, closeLots: 0.5, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.applyButton().disabled).toBe(true);
      // The trade layer re-reads (scope change / refused read / list cap): the position is not in the list.
      t.fixture.componentRef.setInput('positions', []);
      t.fixture.detectChanges();
      vi.advanceTimersByTime(60_000);
      t.fixture.detectChanges();
      expect(t.byId('live-close-missing')).not.toBeNull();
      expect(t.applyButton().disabled).toBe(true);
      // Even a programmatic apply sends nothing.
      t.fixture.componentInstance.apply();
      t.http.expectNone(`${BASE}/position/501/close`);
    });

    const failWith = (result: string) => {
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http.expectOne(`${BASE}/position/501/change-preview`).flush(ok(preview()));
      t.fixture.detectChanges();
      t.applyButton().click();
      const mod = t.http.expectOne(`${BASE}/position/501/modify-sl-tp`);
      const cid = (mod.request.body as { correlationId: string }).correlationId;
      mod.flush(ok('Queued'));
      vi.advanceTimersByTime(1600);
      t.http
        .expectOne(`${BASE}/position/command-status?correlationId=${cid}`)
        .flush(ok({ acknowledged: true, succeeded: false, result }));
      t.fixture.detectChanges();
      return t.byId('live-edit-records')!.textContent!;
    };

    for (const result of [
      'SL/TP modify: no broker confirmation within 30000 ms',
      'EA restarted before the broker confirmed the trade request - check positions/orders for the actual outcome',
      'Execution failed',
      'order modify: ',
    ])
      it(`Review 2 H2: "${result.slice(0, 40)}…" is an unknown outcome that holds the line until two re-reads`, () => {
        const text = failWith(result);
        expect(text).toContain('Outcome unknown');
        expect(text).not.toContain('Refused');
        // Still blocked and no longer polled.
        expect(t.lines().some((l) => l.key === 'pos:501:stop')).toBe(false);
        vi.advanceTimersByTime(3_000);
        t.http.expectNone((r) => r.url.includes('/position/command-status'));
        // A fresh list that is not a read (a layer hidden and shown) releases nothing.
        t.fixture.componentRef.setInput('positions', [{ ...POSITION }]);
        t.fixture.componentRef.setInput('positions', [{ ...POSITION }]);
        t.fixture.detectChanges();
        expect(t.lines().some((l) => l.key === 'pos:501:stop')).toBe(false);
        // The first completed read may have been in flight: still blocked. The second releases it.
        t.fixture.componentRef.setInput('positionsRead', 1);
        t.fixture.detectChanges();
        expect(t.lines().some((l) => l.key === 'pos:501:stop')).toBe(false);
        t.fixture.componentRef.setInput('positionsRead', 2);
        t.fixture.detectChanges();
        expect(t.lines().some((l) => l.key === 'pos:501:stop')).toBe(true);
      });

    it('dismissing an "Outcome unknown" record keeps the hold until the two reads', () => {
      failWith('SL/TP modify: no broker confirmation within 30000 ms');
      t.el.querySelector<HTMLButtonElement>('.le-rec-x')!.click();
      t.fixture.detectChanges();
      expect(t.byId('live-edit-records')).toBeNull();
      expect(t.lines().some((l) => l.key === 'pos:501:stop')).toBe(false);
      t.fixture.componentRef.setInput('positionsRead', 1);
      t.fixture.detectChanges();
      expect(t.lines().some((l) => l.key === 'pos:501:stop')).toBe(false);
      t.fixture.componentRef.setInput('positionsRead', 2);
      t.fixture.detectChanges();
      expect(t.lines().some((l) => l.key === 'pos:501:stop')).toBe(true);
    });

    it('Review 2 H2: a failed FULL close says the engine retries it automatically', () => {
      openClose();
      t.applyButton().click();
      const close = t.http.expectOne(`${BASE}/position/501/close`);
      const cid = (close.request.body as { correlationId: string }).correlationId;
      close.flush(ok('Closed'));
      vi.advanceTimersByTime(1600);
      t.http.expectOne(`${BASE}/position/command-status?correlationId=${cid}`).flush(
        ok({
          acknowledged: true,
          succeeded: false,
          result: 'close: no broker confirmation within 30000 ms',
        }),
      );
      t.fixture.detectChanges();
      const text = t.byId('live-edit-records')!.textContent!;
      expect(text).toContain('Outcome unknown');
      expect(text).toContain('the engine retries the close automatically');
    });

    it('a genuine broker refusal is still refused', () => {
      expect(failWith('SL/TP modify: broker rejected')).toContain('Refused');
    });

    it('review 2 M2: the preview alone never passes the gate (no account-list row)', () => {
      t.fixture.componentRef.setInput('accounts', []);
      t.fixture.detectChanges();
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ accountType: 'Demo' })));
      t.fixture.detectChanges();
      expect(t.byId('live-edit-account-problem')!.textContent).toContain(
        'not known from the account list',
      );
      expect(t.applyButton().disabled).toBe(true);
    });

    it('review 2 M2: the account must be in the switch allow-list as well as Demo', () => {
      const flags = TestBed.inject(FeatureFlagsService);
      flags.set(LIVE_ORDER_EDITING_FLAG, { enabled: true, accounts: [99] } as never);
      t.fixture.detectChanges();
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      expect(t.byId('live-edit-account-problem')!.textContent).toContain('#17 is not enabled');
      expect(t.applyButton().disabled).toBe(true);
      t.fixture.componentInstance.closeAction();
      flags.set(LIVE_ORDER_EDITING_FLAG, { enabled: true, accounts: [] } as never);
      t.fixture.detectChanges();
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      expect(t.byId('live-edit-account-problem')!.textContent).toContain('lists no accounts');
      expect(t.applyButton().disabled).toBe(true);
    });

    it('review 2 M3: cancelling an order passes the same Demo + allow-list gate', () => {
      t.fixture.componentRef.setInput('accounts', [
        { id: 17, accountName: 'Real 17', accountType: 'Real' },
      ]);
      t.fixture.detectChanges();
      t.click({ kind: 'orderPrice', refId: 601, price: 1.095 });
      flushOcoNow();
      expect(t.byId('live-cancel-account')!.textContent).toContain('Real 17 (#17) · Real');
      expect(t.byId('live-cancel-account-problem')!.textContent).toContain('limited to Demo');
      expect(t.applyButton().disabled).toBe(true);
      t.fixture.componentInstance.apply();
      t.http.expectNone((r) => r.url.includes('/order/601/cancel'));
      t.fixture.componentInstance.closeAction();

      t.fixture.componentRef.setInput('accounts', [
        { id: 17, accountName: 'Demo 17', accountType: 'Demo' },
      ]);
      t.fixture.detectChanges();
      t.click({ kind: 'orderPrice', refId: 601, price: 1.095 });
      expect(t.byId('live-cancel-account-problem')).toBeNull();
      expect(t.applyButton().disabled).toBe(false);
    });

    it('review 2 M3: an OCO cancel on an account outside the allow-list is refused', () => {
      TestBed.inject(FeatureFlagsService).set(LIVE_ORDER_EDITING_FLAG, {
        enabled: true,
        accounts: [99],
      } as never);
      t.fixture.detectChanges();
      t.http
        .match((r) => r.method === 'GET' && r.url.startsWith(`${BASE}/order/oco`))
        .forEach((r) =>
          r.flush(
            ok([
              {
                id: 7,
                tradingAccountId: 17,
                symbol: 'EURUSD',
                status: 'Active',
                legs: [
                  {
                    leg: 1,
                    tradeSignalId: 1,
                    orderId: 601,
                    direction: 'Buy',
                    entryPrice: 1.095,
                    stopLoss: null,
                    takeProfit: null,
                    phase: 'OrderWorking',
                    detail: '',
                  },
                ],
              },
            ]),
          ),
        );
      t.fixture.detectChanges();
      t.click({ kind: 'ocoLeg', refId: 7, price: 1.095 });
      expect(t.byId('live-cancel-account-problem')!.textContent).toContain('#17 is not enabled');
      expect(t.applyButton().disabled).toBe(true);
      t.fixture.componentInstance.apply();
      t.http.expectNone((r) => r.method === 'DELETE');
    });

    it('review 2 L4: a close preview without a live price says so and sends nothing', () => {
      t.click({ kind: 'positionEntry', refId: 501, price: 1.1 });
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ newStop: null, closeLots: 0.5, closePnl: 0, triggerPrice: null })));
      t.fixture.detectChanges();
      expect(t.byId('live-close-no-price')!.textContent).toContain('no live price');
      expect(t.applyButton().disabled).toBe(true);
      t.fixture.componentInstance.apply();
      t.http.expectNone(`${BASE}/position/501/close`);
    });

    const realAccount17 = () => {
      TestBed.inject(FeatureFlagsService).set(LIVE_ORDER_EDITING_FLAG, {
        enabled: true,
        accounts: [],
        realAccounts: [17],
      } as never);
      t.fixture.componentRef.setInput('accounts', [
        { id: 17, accountName: 'Real 17', accountType: 'Real' },
      ]);
      t.fixture.detectChanges();
    };

    it('owner 2026-12-26: a stop move on a listed REAL account shows the marker and "Apply to real account"', () => {
      realAccount17();
      t.drag({ kind: 'positionStop', refId: 501, price: 1.097 }, 1.0975);
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ accountType: 'Real' })));
      t.fixture.detectChanges();
      expect(t.byId('live-edit-account')!.textContent).toContain('Real 17 (#17) · Real');
      expect(t.byId('real-account-marker')!.textContent).toContain('REAL ACCOUNT');
      expect(t.byId('live-edit-account-problem')).toBeNull();
      expect(t.applyButton().textContent).toContain('Apply to real account');
      expect(t.applyButton().disabled).toBe(false);
      t.applyButton().click();
      const mod = t.http.expectOne(`${BASE}/position/501/modify-sl-tp`);
      expect(mod.request.body).toMatchObject({ stopLoss: 1.0975, brokerRouteOnly: true });
      mod.flush(ok('Queued'));
    });

    it('owner 2026-12-26: close and cancel dialogs on a REAL account carry the marker and the real-account label', () => {
      realAccount17();
      t.click({ kind: 'positionEntry', refId: 501, price: 1.1 });
      t.http
        .expectOne(`${BASE}/position/501/change-preview`)
        .flush(ok(preview({ accountType: 'Real', newStop: null, closeLots: 0.5, closePnl: 0 })));
      t.fixture.detectChanges();
      expect(t.byId('real-account-marker')).not.toBeNull();
      expect(t.applyButton().textContent).toContain('Apply to real account');
      t.fixture.componentInstance.closeAction();
      t.click({ kind: 'orderPrice', refId: 601, price: 1.095 });
      t.fixture.detectChanges();
      expect(t.byId('live-cancel-account')!.textContent).toContain('Real 17');
      expect(t.byId('real-account-marker')).not.toBeNull();
      expect(t.applyButton().textContent).toContain('Apply to real account');
    });

    it('owner 2026-12-26: a real-listed account whose list type reads Demo is refused; a Demo dialog has no marker', () => {
      TestBed.inject(FeatureFlagsService).set(LIVE_ORDER_EDITING_FLAG, {
        enabled: true,
        accounts: [],
        realAccounts: [17],
      } as never);
      t.fixture.detectChanges();
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      expect(t.byId('live-edit-account-problem')!.textContent).toContain(
        'mismatch means something is wrong',
      );
      expect(t.byId('real-account-marker')).toBeNull();
      expect(t.applyButton().disabled).toBe(true);
      expect(t.applyButton().textContent).not.toContain('real account');
    });

    it('owner 2026-12-26: an unlisted REAL account is refused but still marked', () => {
      t.fixture.componentRef.setInput('accounts', [
        { id: 17, accountName: 'Real 17', accountType: 'Real' },
      ]);
      t.fixture.detectChanges();
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      expect(t.byId('real-account-marker')).not.toBeNull();
      expect(t.byId('live-edit-account-problem')!.textContent).toContain('limited to Demo');
      expect(t.applyButton().disabled).toBe(true);
      t.fixture.componentInstance.apply();
      t.http.expectNone(`${BASE}/order/601/modify`);
    });

    it("moves a working order's stop through order/{id}/modify with the chart's own check", () => {
      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.093);
      expect(t.byId('live-edit-risk')!.textContent).toContain('(estimate)');
      expect(t.applyButton().disabled).toBe(false);
      t.applyButton().click();
      const mod = t.http.expectOne(`${BASE}/order/601/modify`);
      expect(mod.request.method).toBe('PUT');
      expect(mod.request.body).toMatchObject({ stopLoss: 1.093, takeProfit: null });
      mod.flush(ok('Queued'));

      t.drag({ kind: 'orderStop', refId: 601, price: 1.092 }, 1.0955);
      expect(t.byId('live-edit-problems')!.textContent).toContain('below its entry');
      expect(t.applyButton().disabled).toBe(true);
    });

    it("moves a working order's entry through move-preview and move-entry, kept on its side", () => {
      t.drag({ kind: 'orderPrice', refId: 601, price: 1.095 }, 1.1002);
      expect(t.byId('live-edit-problems')!.textContent).toContain('buy limit must stay below');
      t.http.expectNone(`${BASE}/order/601/move-preview`);
      t.fixture.componentInstance.closeAction();

      t.drag({ kind: 'orderPrice', refId: 601, price: 1.095 }, 1.096);
      const pv = t.http.expectOne(`${BASE}/order/601/move-preview`);
      expect(pv.request.body).toEqual({ price: 1.096, stopLoss: 1.093, takeProfit: 1.102 });
      pv.flush(ok(entryPreview()));
      t.fixture.detectChanges();
      expect(t.byId('live-edit-old')!.textContent).toContain('1.09500');
      expect(t.byId('live-edit-new')!.textContent).toContain('1.09600');
      expect(t.applyButton().disabled).toBe(false);
      t.applyButton().click();
      const mv = t.http.expectOne(`${BASE}/order/601/move-entry`);
      expect(mv.request.body).toMatchObject({ price: 1.096, stopLoss: 1.093, takeProfit: 1.102 });
      mv.flush(ok('Queued'));
    });
  });

  describe('cancelling an OCO pair', () => {
    beforeEach(() => (t = setup(true)));

    it('a cancel that is only recorded (-206) is neither done nor refused', () => {
      const c = t.fixture.componentInstance as unknown as { openAction(a: unknown): void };
      c.openAction({
        type: 'ocoCancel',
        group: { id: 9, symbol: 'EURUSD', tradingAccountId: 17, state: 'Active', orders: [] },
      });
      t.fixture.detectChanges();
      t.applyButton().click();
      const said = 'OCO 9: the cancel is recorded, but not carried out yet for leg 2.';
      t.http
        .expectOne((q) => q.method === 'DELETE' && q.url.endsWith('/order/oco/9'))
        .flush({ status: false, responseCode: '-206', message: said, data: null });
      t.fixture.detectChanges();
      expect(t.byId('trade-action-error')).toBeNull();
      expect(t.notify.success).not.toHaveBeenCalled();
      const [text] = t.notify.warning.mock.calls[0];
      expect(text).toContain('check MT5 before trying again');
      expect(text).toContain(said);
      expect(t.state.changed).toBe(1);
      t.flushOco();
    });

    it.each([
      [0, null, 'may or may not have been cancelled'],
      [504, null, 'may or may not have been cancelled'],
      [409, { message: 'One leg already filled.' }, 'One leg already filled.'],
    ])('HTTP %s is worded for what is known', (status, body, words) => {
      const c = t.fixture.componentInstance as unknown as {
        openAction(a: unknown): void;
        send(...a: unknown[]): void;
      };
      c.openAction({
        type: 'ocoCancel',
        group: { id: 9, symbol: 'EURUSD', tradingAccountId: 17, state: 'Active', orders: [] },
      });
      t.fixture.detectChanges();
      t.applyButton().click();
      const r = t.http.expectOne((q) => q.method === 'DELETE' && q.url.endsWith('/order/oco/9'));
      if (status) r.flush(body, { status, statusText: 'x' });
      else r.error(new ProgressEvent('error'));
      t.fixture.detectChanges();
      const said = t.byId('trade-action-error')!.textContent!;
      expect(said).toContain(words);
      expect(said).not.toContain('not sent');
      expect(t.state.changed).toBe(1);
    });
  });
});
