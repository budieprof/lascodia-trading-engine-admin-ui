import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { NotificationService } from '@core/notifications/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { AccountScopeService } from '@core/scope/account-scope.service';

import { appStorage, setStorageIdentity } from '@core/storage/app-storage';
import { OrderTicketComponent } from './order-ticket.component';
import { ManualTradingService } from './manual-trading.service';
import type { ManualTradePreview, ManualTradeRequest, TradeGate } from './manual-trading.types';
import { DEFAULT_TICKET, ticketRequest, type TicketState } from './ticket-model';

const BASE = 'http://test/api/v1/lascodia-trading-engine';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });

const ACCOUNT = { id: 17, accountId: '107699364', accountName: 'Demo 17', accountType: 'Demo' };

function preview(
  over: Partial<ManualTradePreview> = {},
  gates: TradeGate[] = [],
): ManualTradePreview {
  return {
    canSubmit: true,
    refusedReason: null,
    mode: 'Paper',
    account: {
      id: 17,
      accountId: '107699364',
      accountName: 'Demo 17',
      accountType: 'Demo',
      currency: 'USD',
      equity: 10_000,
      balance: 10_000,
      riskProfileId: 4,
      riskProfileName: 'RP4',
    },
    manualStrategyId: null,
    symbol: 'EURUSD',
    direction: 'Buy',
    digits: 5,
    pipSize: 0.0001,
    quote: { bid: 1.1, ask: 1.1001, spreadPips: 1, ageSeconds: 1 },
    entry: 1.1001,
    entryAtMarket: true,
    stopLoss: 1.0971,
    takeProfit: 1.1061,
    stopPips: 30,
    targetPips: 60,
    rewardRisk: 2,
    atr: {
      value: 0.002,
      pips: 20,
      timeframe: 'H1',
      period: 14,
      minStopMultiple: 1,
      minStopLevel: 1.0981,
      stopInAtr: 1.5,
    },
    lots: 0.33,
    lotsAfterRiskCheck: 0.32,
    pipValuePerLot: 10,
    riskMoney: 96,
    riskPctOfEquity: 0.96,
    rewardMoney: 192,
    swap: null,
    exposure: null,
    gates: gates.length
      ? gates
      : [
          {
            key: 'tier2',
            name: 'Account risk check (Tier 2)',
            passed: true,
            blocking: true,
            detail: 'ok',
          },
        ],
    notes: [],
    ...over,
  };
}

/**
 * P1-LINK (C14) trade-target guard behind `chart-link-trade-guard`. Mocked HTTP only: every request is answered (or
 * asserted absent) by HttpTestingController, nothing reaches an engine.
 */
describe('OrderTicketComponent — link trade-target guard', () => {
  let fixture: ComponentFixture<OrderTicketComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const notify = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  const byId = <T extends Element>(id: string) => el.querySelector(`[data-testid="${id}"]`) as T;
  const scopeSelected = signal<number | null>(17);

  function setup(guard: boolean): void {
    TestBed.configureTestingModule({
      imports: [OrderTicketComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: RUNTIME_CONFIG,
          useValue: {
            apiBaseUrl: 'http://test',
            featureFlags: guard ? { 'chart-link-trade-guard': true } : {},
          },
        },
        { provide: NotificationService, useValue: notify },
        {
          provide: AuthService,
          useValue: {
            activeTenant: signal({ id: 71, name: 'Desk A' }),
            hasPermission: (key: string) => key === Permission.AccessTrader,
          },
        },
        {
          provide: AccountScopeService,
          useValue: {
            accountIds: signal([17]),
            liveAccounts: signal([ACCOUNT]),
            accounts: signal([ACCOUNT]),
            effectiveSelectedId: scopeSelected,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  function render(inputs: Record<string, unknown> = {}, state: Partial<TicketState> = {}): void {
    fixture = TestBed.createComponent(OrderTicketComponent);
    fixture.componentRef.setInput('symbol', 'EURUSD');
    fixture.componentRef.setInput('precision', 5);
    fixture.componentRef.setInput('quote', { bid: 1.1, ask: 1.1001 });
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.componentRef.setInput('state', {
      ...DEFAULT_TICKET,
      stop: 1.0971,
      target: 1.1061,
      ...state,
    });
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  function answerPreview(): void {
    vi.advanceTimersByTime(400);
    http.expectOne(`${BASE}/trade-signal/preview`).flush(ok(preview()));
    fixture.detectChanges();
  }

  const submitButton = () => byId<HTMLButtonElement>('ticket-submit');
  const why = () => byId('ticket-why')?.textContent?.trim() ?? '';

  beforeEach(() => {
    setStorageIdentity({ userKey: 'u8', tenantId: 71 });
    scopeSelected.set(17);
    vi.useFakeTimers();
    Object.values(notify).forEach((f) => f.mockReset());
  });

  afterEach(() => {
    fixture?.destroy();
    setStorageIdentity(null);
    http.verify();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('flag off: no pane selected, replay on — the ticket submits exactly as before', () => {
    setup(false);
    render({ activePaneId: null, replay: true, synthetic: false });
    expect(fixture.componentInstance.linkGuard).toBe(false);
    expect(fixture.componentInstance.linkTarget()).toBeNull();
    answerPreview();
    expect(submitButton().disabled).toBe(false);
    submitButton().click();
    const req = http.expectOne(`${BASE}/trade-signal/manual`);
    // Exactly the request the ticket always sent (plus the service's idempotency id): the guard adds nothing.
    expect(req.request.body).toEqual({
      ...ticketRequest(fixture.componentInstance.state(), 'EURUSD'),
      submissionId: expect.any(String),
    });
    req.flush(ok({ mode: 'Paper', paperExecutionId: 1, preview: preview(), message: 'ok' }));
  });

  it('flag on: without a selected chart Submit stays off and says why', () => {
    setup(true);
    render({ activePaneId: null });
    answerPreview();
    expect(submitButton().disabled).toBe(true);
    expect(why()).toContain('needs a selected chart');
    http.expectNone(`${BASE}/trade-signal/manual`);
  });

  it('flag on: the selected main chart and the scope account submit', () => {
    setup(true);
    render({ activePaneId: 'main' });
    answerPreview();
    expect(submitButton().disabled).toBe(false);
    submitButton().click();
    const req = http.expectOne(`${BASE}/trade-signal/manual`);
    expect(req.request.body).toMatchObject({ tradingAccountId: 17, symbol: 'EURUSD' });
    req.flush(ok({ mode: 'Paper', paperExecutionId: 1, preview: preview(), message: 'ok' }));
  });

  it('flag on: a linked pane, Bar Replay or a symbol change since opening is refused', () => {
    setup(true);
    render({ activePaneId: 'p1' });
    answerPreview();
    expect(why()).toContain('chart p1 is selected');
    expect(submitButton().disabled).toBe(true);
    fixture.componentRef.setInput('activePaneId', 'main');
    fixture.componentRef.setInput('replay', true);
    fixture.detectChanges();
    expect(why()).toContain('Bar Replay');
    fixture.componentRef.setInput('replay', false);
    fixture.componentRef.setInput('symbol', 'GBPUSD');
    fixture.detectChanges();
    answerPreview();
    expect(why()).toContain('is for EURUSD');
    expect(submitButton().disabled).toBe(true);
    http.expectNone(`${BASE}/trade-signal/manual`);
  });

  it('flag on: the only live account, filled in, submits with no extra step (owner decision)', () => {
    scopeSelected.set(null);
    setup(true);
    render({ activePaneId: 'main' });
    answerPreview();
    expect(why()).toBe('');
    expect(submitButton().disabled).toBe(false);
    submitButton().click();
    const req = http.expectOne(`${BASE}/trade-signal/manual`);
    expect(req.request.body).toMatchObject({ tradingAccountId: 17, symbol: 'EURUSD' });
    req.flush(ok({ mode: 'Paper', paperExecutionId: 1, preview: preview(), message: 'ok' }));
  });

  it('flag on: the last check before sending refuses a request that no longer matches the target', () => {
    setup(true);
    render({ activePaneId: 'main' });
    answerPreview();
    const cmp = fixture.componentInstance as unknown as { linkTarget: () => unknown };
    const real = cmp.linkTarget;
    cmp.linkTarget = () => ({ ok: true, paneId: 'main', symbol: 'GBPUSD', accountId: 17 });
    submitButton().click();
    expect(notify.warning).toHaveBeenCalledWith(
      'The order is for EURUSD, but GBPUSD is selected. Nothing was sent.',
    );
    http.expectNone(`${BASE}/trade-signal/manual`);
    cmp.linkTarget = real;
  });
});
