import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SUPPRESS_ERROR_TOAST } from '@core/api/api.service';
import { ApiError } from '@core/api/api.types';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { SwapPolicyApiService } from './swap-policy-api.service';

ensureTestBed();

const BASE = 'http://engine.test/api/v1/lascodia-trading-engine/trading-account';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});

describe('SwapPolicyApiService (engine B3)', () => {
  let api: SwapPolicyApiService;
  let ctl: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://engine.test' } },
      ],
    });
    api = TestBed.inject(SwapPolicyApiService);
    ctl = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    ctl.verify();
    TestBed.resetTestingModule();
  });

  it('lists with the criteria in a nested filter, quietly', async () => {
    const got = firstValueFrom(api.list(2, 50, { pendingOnly: true, brokerServer: '  ' }));
    const req = ctl.expectOne(`${BASE}/swap-policy/list`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      currentPage: 2,
      itemCountPerPage: 50,
      filter: { pendingOnly: true },
    });
    expect(req.request.context.get(SUPPRESS_ERROR_TOAST)).toBe(true);
    req.flush(ok({ pager: { totalItemCount: 0 }, data: [] }));
    expect((await got).data).toEqual([]);
  });

  it('reads one account and its suggestions', async () => {
    const one = firstValueFrom(api.get(7));
    ctl.expectOne(`${BASE}/7/swap-policy`).flush(ok({ tradingAccountId: 7, policy: 'Standard' }));
    expect((await one).tradingAccountId).toBe(7);

    const list = firstValueFrom(api.suggestions(7));
    ctl.expectOne(`${BASE}/7/swap-policy/suggestions`).flush(ok(null));
    expect(await list).toEqual([]);
  });

  it('sets the policy and keeps the engine message', async () => {
    const got = firstValueFrom(
      api.set(7, {
        policy: 'Custom',
        overrides: [{ symbol: 'EURUSD', swapLong: -2, swapShort: 0 }],
        note: 'n',
      }),
    );
    const req = ctl.expectOne(`${BASE}/7/swap-policy`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body.policy).toBe('Custom');
    req.flush(
      ok({ tradingAccountId: 7, policy: 'Custom' }, 'Swap policy saved. Backtest evidence …'),
    );
    expect((await got).message).toMatch(/Swap policy saved/);
  });

  it('detects, confirms and dismisses on their routes', async () => {
    const d = firstValueFrom(api.detect(7, { lookbackDays: 90, minPositions: null }));
    const dr = ctl.expectOne(`${BASE}/7/swap-policy/detect`);
    expect(dr.request.method).toBe('POST');
    expect(dr.request.body).toEqual({ lookbackDays: 90, minPositions: null });
    dr.flush(ok({ outcome: 'Stored', suggestionId: 3 }));
    expect((await d).data.outcome).toBe('Stored');

    const c = firstValueFrom(api.confirm(7, 3, 'checked'));
    const cr = ctl.expectOne(`${BASE}/7/swap-policy/suggestions/3/confirm`);
    expect(cr.request.body).toEqual({ note: 'checked' });
    cr.flush(ok({ tradingAccountId: 7, policy: 'SwapFree' }));
    expect((await c).data.policy).toBe('SwapFree');

    const x = firstValueFrom(api.dismiss(7, 3, null));
    ctl.expectOne(`${BASE}/7/swap-policy/suggestions/3/dismiss`).flush(ok(true));
    expect((await x).data).toBe(true);
  });

  it('turns a refusal into an ApiError with the engine words', async () => {
    const got = firstValueFrom(api.confirm(7, 3, null));
    ctl
      .expectOne(`${BASE}/7/swap-policy/suggestions/3/confirm`)
      .flush({
        data: null,
        status: false,
        message: 'The suggestion is Dismissed, not pending.',
        responseCode: '-11',
      });
    const err = await got.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toMatch(/not pending/);
  });
});
