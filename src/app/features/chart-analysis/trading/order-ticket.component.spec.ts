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
import { DEFAULT_TICKET, type TicketState } from './ticket-model';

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

describe('OrderTicketComponent (SP-I4)', () => {
  let fixture: ComponentFixture<OrderTicketComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const notify = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };

  const q = <T extends Element>(sel: string) => el.querySelector(sel) as T;
  const byId = <T extends Element>(id: string) => q<T>(`[data-testid="${id}"]`);

  function render(state: Partial<TicketState> = {}): void {
    fixture = TestBed.createComponent(OrderTicketComponent);
    fixture.componentRef.setInput('symbol', 'EURUSD');
    fixture.componentRef.setInput('precision', 5);
    fixture.componentRef.setInput('unitLabel', 'pips');
    fixture.componentRef.setInput('quote', { bid: 1.1, ask: 1.1001 });
    fixture.componentRef.setInput('state', { ...DEFAULT_TICKET, ...state });
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  /** Lets the debounce run and answers the preview it sends. */
  function answerPreview(
    body: ManualTradePreview | null,
    message = 'Successful',
  ): Record<string, unknown> {
    vi.advanceTimersByTime(400);
    const req = http.expectOne(`${BASE}/trade-signal/preview`);
    const sent = req.request.body as Record<string, unknown>;
    req.flush(body ? ok(body) : { data: null, status: false, message, responseCode: '-14' });
    fixture.detectChanges();
    return sent;
  }

  const scopeIds = signal([17]);
  const live = signal([ACCOUNT]);
  const selectedId = signal<number | null>(17);
  const permitted = signal(true);
  const tenant = signal({ id: 71, name: 'Desk A' });
  const identity = { userKey: 'u8', tenantId: 71 };

  beforeEach(() => {
    scopeIds.set([17]);
    live.set([ACCOUNT]);
    selectedId.set(17);
    permitted.set(true);
    tenant.set({ id: 71, name: 'Desk A' });
    setStorageIdentity(identity);
    vi.useFakeTimers();
    Object.values(notify).forEach((f) => f.mockReset());
    TestBed.configureTestingModule({
      imports: [OrderTicketComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: NotificationService, useValue: notify },
        {
          provide: AuthService,
          useValue: {
            activeTenant: tenant,
            hasPermission: (key: string) => key === Permission.AccessTrader && permitted(),
          },
        },
        {
          provide: AccountScopeService,
          useValue: {
            accountIds: scopeIds,
            liveAccounts: live,
            accounts: signal([ACCOUNT]),
            effectiveSelectedId: selectedId,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    fixture?.destroy();
    setStorageIdentity(null);
    http.verify();
    vi.useRealTimers();
  });

  it('defaults to the scope account and paper, and previews a market ticket without an entry price', () => {
    render();
    const sent = answerPreview(preview({ stopLoss: null, takeProfit: null }));
    expect(sent).toEqual({
      tradingAccountId: 17,
      symbol: 'EURUSD',
      direction: 'Buy',
      entryPrice: null,
      stopLoss: null,
      takeProfit: null,
      mode: 'Paper',
    });
    // The first answer with an ATR places the default brackets (1.5 ATR, 2R) and asks again.
    const again = answerPreview(preview());
    expect(again['stopLoss']).toBe(1.0971);
    expect(again['takeProfit']).toBe(1.1061);
    expect(byId('ticket-facts').textContent).toContain('0.32 lots');
    expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(false);
  });

  describe('the boxes show what the ticket uses', () => {
    const OTHER = { id: 12, accountId: '12', accountName: 'Other 12', accountType: 'Real' };
    const box = (id: string) => byId<HTMLSelectElement>(id);
    const shown = (id: string) => box(id).selectedOptions[0]?.textContent?.trim();
    const pick = (id: string, value: string) => {
      box(id).value = value;
      box(id).dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    beforeEach(() => {
      live.set([OTHER, ACCOUNT]);
      scopeIds.set([12, 17]);
      selectedId.set(null);
    });

    it('account: a ticket opened again on an account that is not first in the list', () => {
      render({ accountId: 17 });
      expect(shown('ticket-account')).toContain('Demo 17');
      expect(answerPreview(preview())['tradingAccountId']).toBe(17);
      pick('ticket-account', '12');
      expect(fixture.componentInstance.state().accountId).toBe(12);
      expect(shown('ticket-account')).toContain('Other 12');
    });

    it('account: when none is chosen, the list arrives late, or it leaves the scope', () => {
      live.set([]);
      render();
      expect(shown('ticket-account')).toBe('Choose an account');
      live.set([OTHER, ACCOUNT]);
      fixture.detectChanges();
      expect(shown('ticket-account')).toBe('Choose an account');
      selectedId.set(17);
      fixture.detectChanges();
      fixture.detectChanges();
      expect(fixture.componentInstance.state().accountId).toBe(17);
      expect(shown('ticket-account')).toContain('Demo 17');
      scopeIds.set([12]);
      fixture.detectChanges();
      expect(fixture.componentInstance.state().accountId).toBe(17);
      expect(shown('ticket-account')).toBe('Account #17 (not in scope now)');
      expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(true);
      scopeIds.set([12, 17]);
      fixture.detectChanges();
      expect(shown('ticket-account')).toContain('Demo 17');
    });

    it('execution: an algorithm chosen before, from the first paint and back from Paper', () => {
      render({ accountId: 17, mode: 'Live', algorithm: 'TWAP' });
      expect(shown('ticket-algo')).toBe('TWAP');
      pick('ticket-algo', 'Iceberg');
      expect(fixture.componentInstance.state().algorithm).toBe('Iceberg');
      fixture.componentInstance.setMode('Paper');
      fixture.detectChanges();
      expect(byId('ticket-algo')).toBeNull();
      byId<HTMLInputElement>('ticket-live').dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(shown('ticket-algo')).toBe('Iceberg');
    });
  });

  it('refuses a stop inside the ATR guard in the chart, before the engine is asked to send it', () => {
    render({ accountId: 17, stop: 1.0995, target: 1.106 });
    answerPreview(preview({ stopLoss: 1.0995 }));
    expect(byId('ticket-guard').textContent).toContain('ATR from the entry');
    expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(true);
  });

  it('shows the engine’s refusal and keeps Submit off', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061, mode: 'Live' });
    answerPreview(
      preview({ canSubmit: false, refusedReason: 'Real account: live off' }, [
        {
          key: 'mode',
          name: 'Live tickets',
          passed: false,
          blocking: true,
          detail: 'Real account: live off',
        },
        { key: 'eaSafety', name: 'Account EA', passed: true, blocking: true, detail: 'RUNNING' },
      ]),
    );
    expect(byId('ticket-why').textContent).toContain('Real account: live off');
    expect(byId('ticket-gates').textContent).toContain('Live tickets');
    expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(true);
  });

  it('submits paper at once', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061 });
    answerPreview(preview());
    byId<HTMLButtonElement>('ticket-submit').click();
    const req = http.expectOne(`${BASE}/trade-signal/manual`);
    expect(req.request.body).toMatchObject({ mode: 'Paper', stopLoss: 1.0971 });
    req.flush(
      ok({
        mode: 'Paper',
        tradeSignalId: null,
        paperExecutionId: 77,
        manualStrategyId: 9,
        preview: preview(),
        message: 'Paper trade 77 opened',
      }),
    );
    expect(notify.success).toHaveBeenCalledWith('Paper trade 77 opened');
  });

  it.each(['account', 'permission', 'organisation'])(
    'blocks a stale confirmation after a %s change',
    (change) => {
      render({ accountId: 17, stop: 1.0971, target: 1.1061, mode: 'Live' });
      answerPreview(preview({ mode: 'Live' }));
      expect(byId('ticket-context').textContent).toContain('Desk A · Live');
      byId<HTMLButtonElement>('ticket-submit').click();
      fixture.detectChanges();
      if (change === 'account') scopeIds.set([22]);
      if (change === 'permission') permitted.set(false);
      if (change === 'organisation') tenant.set({ id: 72, name: 'Desk B' });
      // Click before the next change detection pass.
      fixture.componentInstance.submit();
      fixture.detectChanges();
      expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(true);
      http.expectNone(`${BASE}/trade-signal/manual`);
    },
  );

  it('rejects an otherwise eligible preview for another account', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061 });
    answerPreview(preview({ account: { ...preview().account, id: 22 } }));
    expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(true);
    fixture.componentInstance.submit();
    http.expectNone(`${BASE}/trade-signal/manual`);
  });

  it('sends one request for a double click', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061 });
    answerPreview(preview());
    const button = byId<HTMLButtonElement>('ticket-submit');
    button.click();
    button.click();
    http.expectOne(`${BASE}/trade-signal/manual`).flush(ok({ mode: 'Paper', paperExecutionId: 1 }));
  });

  it('asks once more before a live order, naming the account and the size', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061, mode: 'Live' });
    answerPreview(preview({ mode: 'Live' }));
    byId<HTMLButtonElement>('ticket-submit').click();
    fixture.detectChanges();
    http.expectNone(`${BASE}/trade-signal/manual`);
    expect(byId('ticket-live-confirm').textContent).toContain(
      '0.32 lots EURUSD on Demo account 107699364',
    );
    byId<HTMLButtonElement>('ticket-confirm').click();
    const req = http.expectOne(`${BASE}/trade-signal/manual`);
    expect(req.request.body).toMatchObject({ mode: 'Live' });
    req.flush({
      data: { preview: preview({ canSubmit: false }) },
      status: false,
      message: 'Near-duplicate',
      responseCode: '-11',
    });
    expect(notify.error).toHaveBeenCalledWith('Near-duplicate');
  });

  it('warns on a lost live answer and reuses its UUID only after explicit reconfirmation', () => {
    const state = { accountId: 17, stop: 1.0971, target: 1.1061, mode: 'Live' } as const;
    const confirm = () => {
      byId<HTMLButtonElement>('ticket-submit').click();
      fixture.detectChanges();
      http.expectNone(`${BASE}/trade-signal/manual`);
      byId<HTMLButtonElement>('ticket-confirm').click();
      return http.expectOne(`${BASE}/trade-signal/manual`);
    };
    render(state);
    answerPreview(preview({ mode: 'Live' }));
    const first = confirm();
    const id = first.request.body.submissionId;
    expect(id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
    first.error(new ProgressEvent('timeout'));
    fixture.detectChanges();
    expect(notify.warning).toHaveBeenCalledWith(
      expect.stringMatching(/outcome unknown.*signals and orders/i),
    );
    expect(notify.error).not.toHaveBeenCalled();
    expect(byId('ticket-live-confirm')).toBeNull();
    fixture.componentInstance.submit(); // a stale Send click is not a new confirmation
    http.expectNone(`${BASE}/trade-signal/manual`);
    fixture.destroy();
    render(state);
    answerPreview(preview({ mode: 'Live' }));
    const busy = confirm();
    expect(busy.request.body.submissionId).toBe(id);
    busy.flush({
      data: null,
      status: false,
      message: 'In flight',
      responseCode: '-409-submission',
    });
    fixture.detectChanges();
    expect(notify.warning).toHaveBeenCalledTimes(2);
    const replay = confirm();
    expect(replay.request.body.submissionId).toBe(id);
    replay.flush(
      ok({ mode: 'Live', tradeSignalId: 55, preview: null, message: 'Existing signal 55' }),
    );
    expect(notify.success).toHaveBeenCalledWith('Existing signal 55');
    fixture.detectChanges();
    const next = confirm();
    expect(next.request.body.submissionId).not.toBe(id);
    next.flush({ data: null, status: false, responseCode: '-11', message: 'Refused' });
  });

  it('keeps ambiguous and cancelled tickets distinct by payload, and retires only the resolved ID', () => {
    const service = TestBed.inject(ManualTradingService);
    const ticket: ManualTradeRequest = {
      tradingAccountId: 17,
      symbol: 'EURUSD',
      direction: 'Sell',
      mode: 'Live',
      entryPrice: null,
      stopLoss: 1.11,
      takeProfit: null,
      executionAlgorithm: 'TWAP',
      algoSlices: 3,
    };
    const error = vi.fn();
    const post = (algoSlices: number) => {
      const sub = service.submit({ ...ticket, algoSlices }).subscribe({ error });
      const req = http.expectOne(`${BASE}/trade-signal/manual`);
      return { req, sub, id: req.request.body.submissionId };
    };
    const first = post(3);
    first.sub.unsubscribe();
    const changed = post(4);
    expect(changed.id).not.toBe(first.id);
    changed.req.flush({ data: null, status: false, responseCode: '-11', message: 'Invalid' });
    const replacement = post(4);
    expect(replacement.id).not.toBe(changed.id);
    replacement.req.flush(ok({ tradeSignalId: 91 }));
    const retry = post(3);
    expect(retry.id).toBe(first.id);
    retry.req.flush(ok({})); // no signal ID: malformed response, not a success
    expect(error).toHaveBeenCalledOnce();
    const retryAfterMalformed = post(3);
    expect(retryAfterMalformed.id).toBe(first.id);
    retryAfterMalformed.req.flush({
      data: null,
      status: false,
      responseCode: '-409-ticket',
      message: 'Check the original submission',
    });
    expect(error).toHaveBeenCalledTimes(2);
    const held = post(3);
    expect(held.id).toBe(first.id);
    held.req.flush({ data: { approvalId: 73 }, status: false, responseCode: '-202-approval' });
    const another = post(3);
    expect(another.id).not.toBe(first.id);
    another.req.flush(ok({ tradeSignalId: 11 }));
  });

  it('scopes pending IDs to the operator and tenant, even for simultaneous confirmations', async () => {
    const service = TestBed.inject(ManualTradingService);
    const ticket: ManualTradeRequest = {
      tradingAccountId: 17,
      symbol: 'EURUSD',
      direction: 'Buy',
      mode: 'Live',
      entryPrice: 1.1002,
      stopLoss: 1.097,
      takeProfit: null,
    };
    const post = async () => {
      service.submit(ticket).subscribe();
      await Promise.resolve();
      return http.expectOne(`${BASE}/trade-signal/manual`);
    };
    const request = vi.fn(async (_key: string, action: () => unknown) => action());
    vi.stubGlobal('navigator', { locks: { request } });
    try {
      const first = await post();
      const simultaneous = await post();
      const originalId = first.request.body.submissionId;
      expect(simultaneous.request.body.submissionId).toBe(originalId);
      setStorageIdentity({ ...identity, tenantId: 72 });
      const otherTenant = await post();
      expect(otherTenant.request.body.submissionId).not.toBe(originalId);
      otherTenant.flush(ok({ tradeSignalId: 43 }));
      setStorageIdentity({ ...identity, userKey: 'u9' });
      const otherOperator = await post();
      expect(otherOperator.request.body.submissionId).not.toBe(originalId);
      otherOperator.flush(ok({ tradeSignalId: 44 }));
      setStorageIdentity(identity);
      first.flush(ok({ tradeSignalId: 45 }));
      const next = await post();
      expect(next.request.body.submissionId).not.toBe(originalId);
      simultaneous.flush(ok({ tradeSignalId: 45 })); // delayed replay must not clear the new ID
      const retry = await post();
      expect(retry.request.body.submissionId).toBe(next.request.body.submissionId);
      next.flush(ok({ tradeSignalId: 46 }));
      retry.flush(ok({ tradeSignalId: 46 }));
      await Promise.resolve();
      expect(request).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('blocks submission if the browser cannot retain a retry ID', () => {
    render({ accountId: 17, stop: 1.096, target: 1.108 });
    answerPreview(preview({ stopLoss: 1.096, takeProfit: 1.108 }));
    const blocked = vi.spyOn(appStorage, 'setItem').mockImplementationOnce(() => {
      throw new Error('storage unavailable');
    });
    try {
      byId<HTMLButtonElement>('ticket-submit').click();
      http.expectNone(`${BASE}/trade-signal/manual`);
      expect(notify.warning).toHaveBeenCalledWith(expect.stringContaining('blocked'));
    } finally {
      blocked.mockRestore();
    }
  });

  it('Escape closes it without sending anything; focus starts on Close, never on Submit', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061 });
    answerPreview(preview()); // also runs the directive's initial-focus timer
    const active = document.activeElement as HTMLElement;
    expect(active.getAttribute('aria-label')).toBe('Close the ticket');
    expect(active).not.toBe(byId('ticket-submit'));
    // The dock is not a modal: the aliased appModalA11yTrap input must leave Tab alone.
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    active.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    active.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(closed).toHaveBeenCalledTimes(1);
    http.expectNone(`${BASE}/trade-signal/manual`);
  });

  it('does not close while a ticket is being sent: the engine’s answer must be seen', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061 });
    answerPreview(preview());
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    byId<HTMLButtonElement>('ticket-submit').click();
    const req = http.expectOne(`${BASE}/trade-signal/manual`);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(closed).not.toHaveBeenCalled();
    req.flush(ok({ mode: 'Paper', paperExecutionId: 1, preview: preview(), message: 'ok' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('never confirms or sends from a stale preview: an edit waits for the engine to check it', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061, mode: 'Live' });
    answerPreview(preview({ mode: 'Live' }));
    expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(false);
    // Edit inside the 350 ms debounce: the old preview is still on screen but answers another ticket.
    fixture.componentInstance.setPrice('target', '1.107');
    fixture.detectChanges();
    expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(true);
    fixture.componentInstance.askSubmit();
    fixture.detectChanges();
    expect(byId('ticket-live-confirm')).toBeNull();
    // The engine's answer for the edited ticket re-opens the way.
    const sent = answerPreview(preview({ mode: 'Live', takeProfit: 1.107 }));
    expect(sent['takeProfit']).toBe(1.107);
    expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(false);
  });

  it('a live confirm is void once the ticket changes: Send does nothing until re-checked', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061, mode: 'Live' });
    answerPreview(preview({ mode: 'Live' }));
    byId<HTMLButtonElement>('ticket-submit').click();
    fixture.detectChanges();
    expect(byId('ticket-live-confirm')).not.toBeNull();
    // Change the ticket without letting change detection close the confirm first, then send.
    fixture.componentInstance.setPrice('stop', '1.0961');
    fixture.componentInstance.submit();
    http.expectNone(`${BASE}/trade-signal/manual`);
    fixture.detectChanges();
    expect(byId('ticket-live-confirm')).toBeNull();
    answerPreview(preview({ mode: 'Live', stopLoss: 1.0961 }));
  });

  it('an "at price" ticket without an entry is never asked about or sent (it would be a market order)', () => {
    render({ accountId: 17, atMarket: false, entry: null, stop: 1.0971, target: 1.1061 });
    vi.advanceTimersByTime(400);
    http.expectNone(`${BASE}/trade-signal/preview`);
    fixture.detectChanges();
    expect(byId('ticket-why').textContent).toContain('Set the entry price');
    expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(true);
    fixture.componentInstance.submit();
    http.expectNone(`${BASE}/trade-signal/manual`);
  });

  describe('an order at a price says whether it is a limit or a stop', () => {
    const ticket = {
      accountId: 17,
      atMarket: false,
      entry: 1.099,
      stop: 1.096,
      target: 1.105,
      mode: 'Live',
    } as const;
    const checked = (bid: number, ask: number) =>
      preview({
        mode: 'Live',
        entry: 1.099,
        entryAtMarket: false,
        quote: { bid, ask, spreadPips: 1, ageSeconds: 1 },
      });

    it.each([
      ['Limit', 1.1, 1.1001],
      ['Stop', 1.098, 1.0981],
    ])('%s: shown, confirmed and sent', (kind, bid, ask) => {
      render(ticket);
      answerPreview(checked(bid, ask));
      expect(byId('ticket-order-type').textContent).toContain(`Buy ${kind}`);
      byId<HTMLButtonElement>('ticket-submit').click();
      fixture.detectChanges();
      expect(byId('ticket-live-confirm').textContent).toContain(`Live Buy ${kind} 0.32 lots`);
      byId<HTMLButtonElement>('ticket-confirm').click();
      const req = http.expectOne(`${BASE}/trade-signal/manual`);
      expect(req.request.body).toMatchObject({ entryPrice: 1.099, expectedEntryType: kind });
      req.flush(ok({ mode: 'Live', tradeSignalId: 5, message: 'ok' }));
    });

    it('the engine’s newer quote says the other kind: the confirmation is void, nothing is sent', () => {
      render(ticket);
      answerPreview(checked(1.1, 1.1001));
      byId<HTMLButtonElement>('ticket-submit').click();
      fixture.detectChanges();
      // A check that was on its way answers behind the open confirmation.
      fixture.componentInstance.preview.set(checked(1.098, 1.0981));
      fixture.componentInstance.submit();
      http.expectNone(`${BASE}/trade-signal/manual`);
      expect(notify.warning).toHaveBeenCalledWith(expect.stringContaining('no longer a Limit'));
      expect(fixture.componentInstance.confirmLive()).toBeNull();
    });

    it('a quote that does not decide it keeps Submit off', () => {
      render(ticket);
      answerPreview(checked(1.0989, 1.099));
      expect(byId('ticket-why').textContent).toContain('a limit or a stop');
      expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(true);
    });

    it('a market order names no kind', () => {
      render({ ...ticket, atMarket: true });
      answerPreview(preview({ mode: 'Live' }));
      expect(byId('ticket-order-type')).toBeNull();
      byId<HTMLButtonElement>('ticket-submit').click();
      fixture.detectChanges();
      byId<HTMLButtonElement>('ticket-confirm').click();
      const req = http.expectOne(`${BASE}/trade-signal/manual`);
      expect(req.request.body).not.toHaveProperty('expectedEntryType');
      req.flush(ok({ mode: 'Live', tradeSignalId: 5, message: 'ok' }));
    });
  });

  describe('an old chart price', () => {
    const quoteOf = (bid: number, at?: number) => {
      fixture.componentRef.setInput('quote', { bid, ask: bid + 0.0001, at });
      fixture.detectChanges();
    };
    const old = () => byId('ticket-quote-old')?.textContent ?? '';

    it('is said over 5 s, and without a time; the ticket can still be sent', () => {
      render({ accountId: 17, stop: 1.0971, target: 1.1061 });
      quoteOf(1.1, Date.now());
      expect(old()).toBe('');
      vi.advanceTimersByTime(5_000);
      fixture.detectChanges();
      expect(old()).toBe('');
      vi.advanceTimersByTime(1_000);
      fixture.detectChanges();
      expect(old()).toContain('6 s old');
      http.expectOne(`${BASE}/trade-signal/preview`).flush(ok(preview()));
      fixture.detectChanges();
      expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(false);
      quoteOf(1.1);
      expect(old()).toContain('carry no time');
      expect(byId<HTMLButtonElement>('ticket-submit').disabled).toBe(false);
    });

    it('is never said of a quote that just arrived, between two ticks of the ticket’s clock', () => {
      render({ accountId: 17, stop: 1.0971, target: 1.1061 });
      vi.advanceTimersByTime(900);
      // Priced 1.5 s ahead of this clock is fine; read at the ticket's last tick it would be over 2 s: "no time".
      quoteOf(1.1, Date.now() + 1_500);
      expect(old()).toBe('');
      http.match(`${BASE}/trade-signal/preview`);
    });

    it('sets no entry, stop or target: the engine’s price does', () => {
      render({ accountId: 17, stop: 1.0971, target: 1.1061 });
      quoteOf(1.2, Date.now() - 60_000);
      answerPreview(preview());
      expect(byId('ticket-guard')).toBeNull();
      const ticket = fixture.componentInstance;
      // Mirrored around the engine's 1.1001, not the chart's old 1.2.
      ticket.setDirection('Sell');
      expect(ticket.state()).toMatchObject({ stop: 1.1031, target: 1.0941 });
      ticket.setDirection('Buy');
      // The engine has not checked this edit yet, so no price is filled in.
      ticket.setAtMarket(false);
      expect(ticket.state().entry).toBeNull();
    });
  });

  it('a four-eyes hold (-202-approval) is not a refusal: no error, and the ticket resets', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061 });
    answerPreview(preview());
    byId<HTMLButtonElement>('ticket-submit').click();
    const req = http.expectOne(`${BASE}/trade-signal/manual`);
    req.flush(
      {
        data: { approvalId: 41, expiresAtUtc: '2026-11-17T10:00:00Z' },
        status: false,
        message: 'Awaiting approval',
        responseCode: '-202-approval',
      },
      { status: 202, statusText: 'Accepted' },
    );
    fixture.detectChanges();
    expect(notify.error).not.toHaveBeenCalled();
    const st = fixture.componentInstance.state();
    expect(st.stop).toBeNull();
    expect(st.target).toBeNull();
    expect(st.accountId).toBe(17);
    // The reset ticket is checked afresh.
    answerPreview(preview({ stopLoss: null, takeProfit: null }));
    answerPreview(preview());
  });

  it('mirrors the brackets when the side flips', () => {
    render({ accountId: 17, stop: 1.0971, target: 1.1061 });
    answerPreview(preview());
    byId<HTMLButtonElement>('ticket-sell').click();
    fixture.detectChanges();
    const sent = answerPreview(preview({ direction: 'Sell' }));
    expect(sent).toMatchObject({ direction: 'Sell', stopLoss: 1.1031, takeProfit: 1.0941 });
  });
});
