import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';

import {
  LAB_URL,
  labAttribution,
  labCoalitionsDto,
  labInvestigation,
  labSettingsOn,
  labSummary,
  labSyntheticSetSummaries,
  labSyntheticSets,
} from '../testing/lab-fixtures';
import { LabApiService, labQuery } from './lab-api.service';

ensureTestBed();

describe('LabApiService — the alpha-lab routes (plan §5.9)', () => {
  let api: LabApiService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    api = TestBed.inject(LabApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('query strings drop empty values', () => {
    expect(labQuery({ a: '', b: null, c: 2, d: 'x y' })).toBe('?c=2&d=x%20y');
    expect(labQuery({})).toBe('');
  });

  it('GET investigations: flat filters, newest first, mapped rows', () => {
    let got: unknown;
    api
      .investigations({ kind: 'Calibration', currentPage: 2 })
      .subscribe((r) => (got = r.data?.data[0].kind));
    const req = http.expectOne(
      `${LAB_URL}/investigations?kind=Calibration&currentPage=2&itemCountPerPage=25&sortBy=createdAtUtc&sortDirection=desc`,
    );
    expect(req.request.method).toBe('GET');
    req.flush(ok(paged([labSummary()])));
    expect(got).toBe('FailureAttribution');
  });

  it('GET investigations/{id} maps the record; a refusal keeps the envelope with no data', () => {
    let ids: number[] | undefined;
    api.investigation(21).subscribe((r) => (ids = r.data?.attributionIds));
    http.expectOne(`${LAB_URL}/investigations/21`).flush(ok(labInvestigation()));
    expect(ids).toEqual([7]);
    let code: string | null = null;
    api.investigation(99).subscribe((r) => (code = r.responseCode));
    http.expectOne(`${LAB_URL}/investigations/99`).flush(refused('Not found', '-14'));
    expect(code).toBe('-14');
  });

  it('POST cancel sends the reason and the version read', () => {
    api.cancel(21, 'stop the replay', 4).subscribe();
    const req = http.expectOne(`${LAB_URL}/investigations/21/cancel`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ reason: 'stop the replay', expectedVersion: 4 });
    req.flush(ok(true));
  });

  it('PUT settings sends only what it is given', () => {
    api.saveSettings({ calibrationEnabled: false, reason: 'incident' }).subscribe();
    const req = http.expectOne(`${LAB_URL}/settings`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ calibrationEnabled: false, reason: 'incident' });
    req.flush(ok(labSettingsOn()));
  });

  it('trials, attribution, coalitions, sets and calibrations read their routes', () => {
    api.trials(21, 2, 50).subscribe();
    http
      .expectOne(`${LAB_URL}/investigations/21/trials?currentPage=2&itemCountPerPage=50`)
      .flush(ok(paged([])));
    let n = 0;
    api.attribution(7).subscribe((r) => (n = r.data?.shares.length ?? -1));
    http.expectOne(`${LAB_URL}/attributions/7`).flush(ok(labAttribution()));
    expect(n).toBe(6);
    let count = 0;
    api.coalitions(7).subscribe((r) => (count = r.data?.length ?? -1));
    http.expectOne(`${LAB_URL}/attributions/7/coalitions`).flush(ok(labCoalitionsDto()));
    expect(count).toBe(64);
    let sets = 0;
    api.syntheticSets().subscribe((r) => (sets = r.data?.data.length ?? -1));
    http
      .expectOne(`${LAB_URL}/synthetic-sets?currentPage=1&itemCountPerPage=20`)
      .flush(ok(paged(labSyntheticSetSummaries())));
    expect(sets).toBe(1);
    api.syntheticSet(3).subscribe();
    http.expectOne(`${LAB_URL}/synthetic-sets/3`).flush(ok(labSyntheticSets()[0]));
    api.calibration(3).subscribe();
    http.expectOne(`${LAB_URL}/calibrations/3`).flush(refused('off', '-503'));
  });
});
