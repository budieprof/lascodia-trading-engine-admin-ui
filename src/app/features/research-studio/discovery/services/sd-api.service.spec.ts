import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import type { Observable } from 'rxjs';

import { retryInterceptor } from '@core/api/retry.interceptor';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import {
  SD_URL,
  sdAttempt,
  sdDesign,
  sdDesignWire,
  sdFamilyDetail,
  sdReport,
  sdShortlist,
} from '../testing/sd-fixtures';
import { SdApiService, sdQuery } from './sd-api.service';

ensureTestBed();

describe('SdApiService — the routes the engine serves', () => {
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
      [
        () =>
          api
            .compare(31, 30, { fromUtc: '2024-01-01T00:00:00Z', toUtc: '2025-01-01T00:00:00Z' })
            .subscribe(),
        `${SD_URL}/designs/31/compare/30?fromUtc=2024-01-01T00%3A00%3A00Z&toUtc=2025-01-01T00%3A00%3A00Z`,
      ],
      [() => api.campaign(7).subscribe(), `${SD_URL}/campaigns/7`],
      [() => api.families(7).subscribe(), `${SD_URL}/campaigns/7/families`],
      [() => api.family(2).subscribe(), `${SD_URL}/families/2`],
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
    api.fork(7, { schema: 'sd-space/1' }).subscribe();
    r = http.expectOne(`${SD_URL}/campaigns/7/fork`);
    expect(r.request.body).toEqual({ designSpace: { schema: 'sd-space/1' } });
    r.flush(ok(8));
    api.replay(7, 'key-1').subscribe();
    r = http.expectOne(`${SD_URL}/campaigns/7/replay`);
    expect(r.request.method).toBe('POST');
    expect(r.request.body).toEqual({ requestKey: 'key-1' });
    r.flush(ok({ replayCampaignId: 9, created: true, message: null }));
    api.revise(31, sdDesign()).subscribe();
    r = http.expectOne(`${SD_URL}/designs/31/revisions`);
    expect(r.request.body.design.schema).toBe('sd-rule/1');
    r.flush(ok(null));
    api
      .evaluate(31, { fromUtc: '2024-01-01T00:00:00Z', toUtc: '2025-01-01T00:00:00Z' })
      .subscribe();
    r = http.expectOne((x) => x.method === 'POST' && x.url === `${SD_URL}/designs/31/evaluate`);
    expect(r.request.body).toEqual({
      fromUtc: '2024-01-01T00:00:00Z',
      toUtc: '2025-01-01T00:00:00Z',
    });
    r.flush(ok(null));
    api.saveSettings({ enabled: true, reason: 'opt in' }).subscribe();
    r = http.expectOne(`${SD_URL}/settings`);
    expect(r.request.method).toBe('PUT');
    expect(r.request.body).toEqual({ enabled: true, reason: 'opt in' });
    r.flush(ok(null));
    api
      .commission({
        startingPoint: 'Discover',
        questionId: 41,
        designRecordId: 12,
        mandateId: 5,
        designSpace: { schema: 'sd-space/1' },
        selectionRule: { schema: 'sd-select/1' },
        parentStrategyId: null,
      })
      .subscribe();
    r = http.expectOne((x) => x.method === 'POST' && x.url === `${SD_URL}/campaigns`);
    expect(r.request.body.designSpace).toEqual({ schema: 'sd-space/1' });
    r.flush(ok(null));
  });

  it('stored-JSON fields are mapped to the view types', () => {
    let design: unknown = null;
    api.design(31).subscribe((r) => (design = r.data));
    http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
    expect(design).toMatchObject({
      design: { locks: { locks: [{ blockId: 'entry.trigger', kind: 'Dependency' }] } },
      lockFingerprints: [{ blockId: 'entry.trigger', dependencySymbols: ['rangeHigh'] }],
      blockSpans: { 'entry.trigger': { startLine: 8, endLine: 11 } },
    });
    let attempts: unknown = null;
    api.attempts(7).subscribe((r) => (attempts = r.data?.data));
    http
      .expectOne((x) => x.url.startsWith(`${SD_URL}/campaigns/7/attempts`))
      .flush(
        ok({
          pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 1 },
          data: [sdAttempt()],
        }),
      );
    expect(attempts).toMatchObject([
      { parentAttemptIds: [100], developmentMetrics: { trades: 118 } },
    ]);
    let family: unknown = null;
    api.family(2).subscribe((r) => (family = r.data));
    http.expectOne(`${SD_URL}/families/2`).flush(ok(sdFamilyDetail()));
    expect(family).toMatchObject({
      members: [{ developmentMetrics: { trades: 118 } }],
      membersShown: 1,
    });
    let shortlist: unknown = null;
    api.shortlist(7).subscribe((r) => (shortlist = r.data));
    http.expectOne(`${SD_URL}/campaigns/7/shortlist`).flush(ok(sdShortlist()));
    expect(shortlist).toMatchObject({
      rule: { shortlist: { method: 'pareto', maxEntries: 8 } },
      entries: [
        {
          constraints: [{ key: 'minTrades', op: '>=', value: 100, actual: 118, passed: true }, {}],
        },
      ],
    });
    let report: unknown = null;
    api.report(7).subscribe((r) => (report = r.data));
    http.expectOne(`${SD_URL}/campaigns/7/report`).flush(ok(sdReport()));
    expect(report).toMatchObject({
      portfolio: null,
      forecast: null,
      finalistDevelopment: { pooled: { trades: 118 } },
    });
  });

  it('the replay package is a blob with its manifest digest header; a JSON answer is the engine refusing', async () => {
    let refused: unknown = null;
    api.replayPackage(31).subscribe({ error: (e) => (refused = e) });
    http
      .expectOne(`${SD_URL}/designs/31/replay-package`)
      .flush(new Blob(['{"status":false}'], { type: 'application/json' }), {
        headers: { 'Content-Type': 'application/json' },
      });
    expect(refused).not.toBeNull();
    let name = '';
    let digest: string | null | undefined = null;
    api.replayPackage(31).subscribe((f) => {
      name = f.fileName;
      digest = f.manifestSha256;
    });
    http.expectOne(`${SD_URL}/designs/31/replay-package`).flush(new Blob(['zip']), {
      headers: { 'Content-Type': 'application/zip', 'X-Manifest-SHA256': 'm4n1f3st' },
    });
    expect(name).toBe('sd-design-31-replay.zip');
    expect(digest).toBe('m4n1f3st');
  });
});

describe('SdApiService — a GET that runs designs is sent once', () => {
  let api: SdApiService;
  let http: HttpTestingController;
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([retryInterceptor])),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    api = TestBed.inject(SdApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  const fail = { status: 503, statusText: 'Service Unavailable' };
  const failures: [string, (r: TestRequest) => void][] = [
    ['503', (r) => r.flush(r.request.responseType === 'blob' ? new Blob(['down']) : 'down', fail)],
    ['network error', (r) => r.error(new ProgressEvent('error'))],
  ];
  const calls: [string, string, number, () => Observable<unknown>][] = [
    [
      'compare',
      '/compare/30',
      1,
      () => api.compare(31, 30, { fromUtc: '2024-01-01T00:00:00Z', toUtc: '2025-01-01T00:00:00Z' }),
    ],
    ['replay package', '/replay-package', 1, () => api.replayPackage(31)],
    // The control: the interceptor is in place and repeats an ordinary read twice.
    ['design', '/designs/31', 3, () => api.design(31)],
  ];
  for (const [failure, answer] of failures)
    for (const [name, path, requests, call] of calls)
      it(`${name} after a ${failure}: ${requests} request(s)`, () => {
        let errors = 0;
        call().subscribe({ error: () => errors++ });
        let sent = 0;
        for (let round = 0; round < 5; round++) {
          for (const r of http.match((q) => q.url.includes(path))) {
            sent++;
            answer(r);
          }
          vi.advanceTimersByTime(10_000);
        }
        expect(sent).toBe(requests);
        expect(errors).toBe(1);
      });
});
