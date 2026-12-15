import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SUPPRESS_ERROR_TOAST } from '@core/api/api.service';
import { ApiError } from '@core/api/api.types';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { MarketDataIntegrityApiService } from './md-integrity-api.service';

ensureTestBed();

const BASE = 'http://engine.test/api/v1/lascodia-trading-engine/admin/md';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });

describe('MarketDataIntegrityApiService', () => {
  let api: MarketDataIntegrityApiService;
  let ctl: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://engine.test' } },
      ],
    });
    api = TestBed.inject(MarketDataIntegrityApiService);
    ctl = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    ctl.verify();
    TestBed.resetTestingModule();
  });

  it('reads the live state quietly, optionally for one symbol', async () => {
    const all = firstValueFrom(api.state());
    const req = ctl.expectOne(`${BASE}/live-price-fallback/state`);
    expect(req.request.method).toBe('GET');
    expect(req.request.context.get(SUPPRESS_ERROR_TOAST)).toBe(true);
    req.flush(ok({ isLeader: true, symbols: [] }));
    expect((await all).isLeader).toBe(true);

    const one = firstValueFrom(api.state(' EURUSD '));
    ctl.expectOne(`${BASE}/live-price-fallback/state?symbol=EURUSD`).flush(ok({ symbols: [] }));
    await one;
  });

  it('pages episodes, runs and violations with a NESTED filter', async () => {
    const ep = firstValueFrom(
      api.episodes({
        currentPage: 2,
        itemCountPerPage: 25,
        filter: { symbol: 'EURUSD', openOnly: true },
      }),
    );
    const r1 = ctl.expectOne(`${BASE}/live-price-fallback/episodes/list`);
    expect(r1.request.method).toBe('POST');
    expect(r1.request.body).toEqual({
      currentPage: 2,
      itemCountPerPage: 25,
      filter: { symbol: 'EURUSD', openOnly: true },
    });
    r1.flush(ok({ pager: { totalItemCount: 0 }, data: [] }));
    await ep;

    const runs = firstValueFrom(
      api.runs({ currentPage: 1, itemCountPerPage: 20, filter: { manual: true } }),
    );
    const r2 = ctl.expectOne(`${BASE}/reconciliation/runs/list`);
    expect(r2.request.body.filter).toEqual({ manual: true });
    r2.flush(ok({ pager: { totalItemCount: 0 }, data: [] }));
    await runs;

    const vio = firstValueFrom(
      api.violations({ currentPage: 1, itemCountPerPage: 25, filter: { status: 'Unresolved' } }),
    );
    const r3 = ctl.expectOne(`${BASE}/reconciliation/violations/list`);
    expect(r3.request.body.filter).toEqual({ status: 'Unresolved' });
    r3.flush(ok({ pager: { totalItemCount: 0 }, data: [] }));
    await vio;
  });

  it('sends every change with its reason to the contract routes', async () => {
    const calls: [() => Promise<unknown>, string, string, unknown][] = [
      [
        () => firstValueFrom(api.pause({ symbol: 'EURUSD', minutes: 30, reason: 'feed late' })),
        'POST',
        '/live-price-fallback/pause',
        { symbol: 'EURUSD', minutes: 30, reason: 'feed late' },
      ],
      [
        () =>
          firstValueFrom(
            api.pin({ symbol: 'EURUSD', sourceId: 'mt5-x', minutes: 30, reason: 'prefer x' }),
          ),
        'POST',
        '/live-price-fallback/pin',
        { symbol: 'EURUSD', sourceId: 'mt5-x', minutes: 30, reason: 'prefer x' },
      ],
      [
        () => firstValueFrom(api.clearOverride(7, 'done now')),
        'POST',
        '/live-price-fallback/overrides/7/clear',
        { reason: 'done now' },
      ],
      [
        () => firstValueFrom(api.runNow({ symbol: 'EURUSD', reason: 'check it' })),
        'POST',
        '/reconciliation/runs',
        { symbol: 'EURUSD', reason: 'check it' },
      ],
      [
        () => firstValueFrom(api.acknowledge(3, 'on it now')),
        'POST',
        '/reconciliation/violations/3/acknowledge',
        { reason: 'on it now' },
      ],
      [
        () => firstValueFrom(api.resolve(3, 'fixed upstream')),
        'POST',
        '/reconciliation/violations/3/resolve',
        { reason: 'fixed upstream' },
      ],
      [
        () =>
          firstValueFrom(api.saveSettings({ reason: 'tighter', changes: [], symbolOverrides: [] })),
        'PUT',
        '/live-price-fallback/settings',
        { reason: 'tighter', changes: [], symbolOverrides: [] },
      ],
    ];
    for (const [call, method, path, body] of calls) {
      const done = call();
      const req = ctl.expectOne(`${BASE}${path}`);
      expect(req.request.method).toBe(method);
      expect(req.request.body).toEqual(body);
      req.flush(ok(method === 'PUT' ? [] : { id: 1 }));
      await done;
    }
  });

  it('lists overrides, with history on request', async () => {
    const a = firstValueFrom(api.overrides());
    ctl.expectOne(`${BASE}/live-price-fallback/overrides?limit=100`).flush(ok([]));
    expect(await a).toEqual([]);
    const b = firstValueFrom(api.overrides(true, 50));
    ctl
      .expectOne(`${BASE}/live-price-fallback/overrides?includeInactive=true&limit=50`)
      .flush(ok(null));
    expect(await b).toEqual([]);
  });

  it('turns a status-false envelope into an ApiError', async () => {
    const got = firstValueFrom(api.overview());
    ctl
      .expectOne(`${BASE}/reconciliation/overview`)
      .flush({ data: null, status: false, message: 'nope', responseCode: '-11' });
    await expect(got).rejects.toBeInstanceOf(ApiError);
  });
});
