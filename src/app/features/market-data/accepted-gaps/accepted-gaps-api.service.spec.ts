import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SUPPRESS_ERROR_TOAST } from '@core/api/api.service';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { AcceptedDataGapsApiService } from './accepted-gaps-api.service';

ensureTestBed();

const URL = 'http://engine.test/api/v1/lascodia-trading-engine/admin/md/accepted-gaps';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });

describe('AcceptedDataGapsApiService', () => {
  let api: AcceptedDataGapsApiService;
  let ctl: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://engine.test' } },
      ],
    });
    api = TestBed.inject(AcceptedDataGapsApiService);
    ctl = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    ctl.verify();
    TestBed.resetTestingModule();
  });

  it('lists quietly, one symbol and removed ones on request', async () => {
    const a = firstValueFrom(api.list());
    const r = ctl.expectOne(URL);
    expect(r.request.context.get(SUPPRESS_ERROR_TOAST)).toBe(true);
    r.flush(ok([]));
    expect(await a).toEqual([]);
    const b = firstValueFrom(api.list('eurusd', true));
    ctl.expectOne(`${URL}?symbol=EURUSD&includeRemoved=true`).flush(ok(null));
    expect(await b).toEqual([]);
  });

  it('adds with the body as the engine binds it and returns the id', async () => {
    const body = {
      symbol: 'EURUSD',
      timeframe: null,
      fromUtc: '2024-07-02T10:00:00.000Z',
      toUtc: '2024-07-02T14:00:00.000Z',
      reason: 'verified in MT5',
    };
    const got = firstValueFrom(api.add(body));
    const r = ctl.expectOne(URL);
    expect(r.request.method).toBe('POST');
    expect(r.request.body).toEqual(body);
    r.flush(ok(42));
    expect(await got).toBe(42);
  });

  it('removes with the reason in the query string', async () => {
    const got = firstValueFrom(api.remove(42, 'wrong range & retry'));
    const r = ctl.expectOne(`${URL}/42?reason=wrong%20range%20%26%20retry`);
    expect(r.request.method).toBe('DELETE');
    r.flush(ok(true));
    expect(await got).toBe(true);
  });
});
