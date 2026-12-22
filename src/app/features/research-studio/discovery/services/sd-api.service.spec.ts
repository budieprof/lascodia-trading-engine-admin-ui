import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { SD_URL, sdDesign } from '../testing/sd-fixtures';
import { SdApiService, sdQuery } from './sd-api.service';

describe('SdApiService — the plan §5.15 routes', () => {
  let api: SdApiService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    api = TestBed.inject(SdApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('query strings drop empty values', () => {
    expect(sdQuery({ a: 1, b: '', c: null, d: 'x y' })).toBe('?a=1&d=x%20y');
    expect(sdQuery({})).toBe('');
  });

  it('reads', () => {
    const reads: [() => unknown, string][] = [
      [() => api.settings().subscribe(), `${SD_URL}/settings`],
      [() => api.allowance().subscribe(), `${SD_URL}/allowance`],
      [() => api.catalogue().subscribe(), `${SD_URL}/catalogue`],
      [() => api.design(31).subscribe(), `${SD_URL}/designs/31`],
      [() => api.compare(31, 30).subscribe(), `${SD_URL}/designs/31/compare/30`],
      [() => api.campaign(7).subscribe(), `${SD_URL}/campaigns/7`],
      [() => api.families(7).subscribe(), `${SD_URL}/campaigns/7/families`],
      [() => api.family(7, 2).subscribe(), `${SD_URL}/campaigns/7/families/2`],
      [() => api.shortlist(7).subscribe(), `${SD_URL}/campaigns/7/shortlist`],
      [() => api.report(7).subscribe(), `${SD_URL}/campaigns/7/report`],
      [() => api.confirmation(9).subscribe(), `${SD_URL}/confirmations/9`],
      [() => api.handoff(4).subscribe(), `${SD_URL}/handoffs/4`],
    ];
    for (const [call, url] of reads) {
      call();
      const req = http.expectOne(url);
      expect(req.request.method).toBe('GET');
      req.flush(ok(null));
    }
  });

  it('paged lists send their filters flat', () => {
    api.campaigns({ status: 'Active', currentPage: 2 }).subscribe();
    http
      .expectOne(`${SD_URL}/campaigns?status=Active&currentPage=2&itemCountPerPage=25`)
      .flush(ok(null));
    api.attempts(7, { outcome: 'rejected', familyId: 2, search: 'SD2001' }).subscribe();
    http
      .expectOne(
        `${SD_URL}/campaigns/7/attempts?outcome=rejected&familyId=2&search=SD2001&currentPage=1&itemCountPerPage=50`,
      )
      .flush(ok(null));
  });

  it('writes go to their routes with their bodies (no reason field: none is sent)', () => {
    api.lifecycle(7, 'pause').subscribe();
    let r = http.expectOne(`${SD_URL}/campaigns/7/pause`);
    expect(r.request.method).toBe('POST');
    expect(r.request.body).toEqual({});
    r.flush(ok(true));
    api.fork(7, '{"schema":"sd-space/1"}').subscribe();
    r = http.expectOne(`${SD_URL}/campaigns/7/fork`);
    expect(r.request.body).toEqual({ designSpaceJson: '{"schema":"sd-space/1"}' });
    r.flush(ok(8));
    api.revise(31, sdDesign()).subscribe();
    r = http.expectOne(`${SD_URL}/designs/31/revisions`);
    expect(r.request.body.design.schema).toBe('sd-rule/1');
    r.flush(ok(null));
    api.evaluate(31).subscribe();
    http
      .expectOne((x) => x.method === 'POST' && x.url === `${SD_URL}/designs/31/evaluate`)
      .flush(ok(null));
    api.saveSettings({ enabled: true }).subscribe();
    r = http.expectOne(`${SD_URL}/settings`);
    expect(r.request.method).toBe('PUT');
    r.flush(ok(null));
  });

  it('the replay package is a blob; a JSON answer is the engine refusing', async () => {
    let refused: unknown = null;
    api.replayPackage(31).subscribe({ error: (e) => (refused = e) });
    http
      .expectOne(`${SD_URL}/designs/31/replay-package`)
      .flush(new Blob(['{"status":false}'], { type: 'application/json' }), {
        headers: { 'Content-Type': 'application/json' },
      });
    expect(refused).not.toBeNull();
    let name = '';
    api.replayPackage(31).subscribe((f) => (name = f.fileName));
    http
      .expectOne(`${SD_URL}/designs/31/replay-package`)
      .flush(new Blob(['zip']), { headers: { 'Content-Type': 'application/zip' } });
    expect(name).toBe('sd-design-31-replay.zip');
  });
});
