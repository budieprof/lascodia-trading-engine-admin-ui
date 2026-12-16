import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SUPPRESS_ERROR_TOAST } from '@core/api/api.service';
import { ApiError } from '@core/api/api.types';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { MarketDataSourcesApiService } from './md-sources-api.service';

ensureTestBed();

const BASE = 'http://engine.test/api/v1/lascodia-trading-engine';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });

describe('MarketDataSourcesApiService feed health', () => {
  let api: MarketDataSourcesApiService;
  let ctl: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://engine.test' } },
      ],
    });
    api = TestBed.inject(MarketDataSourcesApiService);
    ctl = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    ctl.verify();
    TestBed.resetTestingModule();
  });

  it('reads the feed-health report quietly and unwraps the envelope', async () => {
    const report = { generatedAtUtc: '2026-12-07T10:00:00Z', ok: 1, symbols: [], instances: [] };
    const got = firstValueFrom(api.feedHealth());
    const req = ctl.expectOne(`${BASE}/admin/md/sources/feed-health`);
    expect(req.request.method).toBe('GET');
    expect(req.request.context.get(SUPPRESS_ERROR_TOAST)).toBe(true);
    req.flush(ok(report));
    expect(await got).toEqual(report);
  });

  it('turns a refusal into an ApiError', async () => {
    const got = firstValueFrom(api.feedHealth());
    ctl
      .expectOne(`${BASE}/admin/md/sources/feed-health`)
      .flush({ data: null, status: false, message: 'nope', responseCode: '-11' });
    await expect(got).rejects.toBeInstanceOf(ApiError);
  });
});
