import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';

import { LAB_URL, labAttribution } from '../testing/lab-fixtures';
import { LabCommandsService } from './lab-commands.service';

ensureTestBed();

describe('LabCommandsService — open and attribute (P2-B, shared with the Studio)', () => {
  let svc: LabCommandsService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    svc = TestBed.inject(LabCommandsService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('POST investigations sends exactly the members set and maps the open result', () => {
    let got: unknown;
    svc
      .openInvestigation({
        questionId: 41,
        mandateId: 5,
        designRecordId: 12,
        kind: 'FailureAttribution',
        subjectKind: 'Strategy',
        subjectId: 1208,
        windowFromUtc: '2026-11-02T00:00:00.000Z',
        windowToUtc: '2026-11-09T00:00:00.000Z',
        requestKey: 'chart:0123456789abcdef:Strategy:1208',
        comparisonCampaignId: undefined,
      })
      .subscribe((r) => (got = r.data));
    const req = http.expectOne(`${LAB_URL}/investigations`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      questionId: 41,
      mandateId: 5,
      designRecordId: 12,
      kind: 'FailureAttribution',
      subjectKind: 'Strategy',
      subjectId: 1208,
      windowFromUtc: '2026-11-02T00:00:00.000Z',
      windowToUtc: '2026-11-09T00:00:00.000Z',
      requestKey: 'chart:0123456789abcdef:Strategy:1208',
    });
    req.flush(
      ok({ investigationId: 88, status: 'Queued', reason: null, existing: false }, 'Opened'),
    );
    expect(got).toEqual({ investigationId: 88, status: 'Queued', reason: null, existing: false });
  });

  it('a duplicate is answered -11 WITH the stored Refused record: the record is kept', () => {
    let got: { code: string | null; data: unknown } | undefined;
    svc
      .openInvestigation({
        questionId: 41,
        mandateId: 5,
        designRecordId: 12,
        kind: 'FailureAttribution',
        subjectKind: 'Strategy',
        subjectId: 1208,
      })
      .subscribe((r) => (got = { code: r.responseCode, data: r.data }));
    http.expectOne(`${LAB_URL}/investigations`).flush({
      status: false,
      responseCode: '-11',
      message: 'Refused: duplicate of finding:77',
      data: {
        investigationId: 89,
        status: 'Refused',
        reason: 'duplicate of finding:77',
        existing: false,
      },
    });
    expect(got).toEqual({
      code: '-11',
      data: {
        investigationId: 89,
        status: 'Refused',
        reason: 'duplicate of finding:77',
        existing: false,
      },
    });
  });

  it('POST attributions sends the body as given and maps the answer through attributionOf', () => {
    let id: number | undefined;
    svc
      .attribute({
        subjectKind: 'Strategy',
        subjectId: 1208,
        investigationId: 21,
        fromUtc: '2026-11-02T00:00:00.000Z',
        toUtc: '2026-11-09T00:00:00.000Z',
        requestKey: 'chart:0123456789abcdef:Strategy:1208',
      })
      .subscribe((r) => (id = r.data?.attributionId));
    const req = http.expectOne(`${LAB_URL}/attributions`);
    expect(req.request.body).toEqual({
      subjectKind: 'Strategy',
      subjectId: 1208,
      investigationId: 21,
      fromUtc: '2026-11-02T00:00:00.000Z',
      toUtc: '2026-11-09T00:00:00.000Z',
      requestKey: 'chart:0123456789abcdef:Strategy:1208',
    });
    req.flush(ok(labAttribution()));
    expect(id).toBe(7);
  });

  it('E11: `existing` is mapped (false when an older engine does not send it)', () => {
    const got: boolean[] = [];
    svc
      .attribute({
        subjectKind: 'Strategy',
        subjectId: 9,
        fromUtc: 'a',
        toUtc: 'b',
        requestKey: 'k',
      })
      .subscribe((r) => got.push(r.data!.existing));
    http.expectOne(`${LAB_URL}/attributions`).flush(ok({ ...labAttribution(), existing: true }));
    svc
      .attribute({ subjectKind: 'Strategy', subjectId: 9, fromUtc: 'a', toUtc: 'b' })
      .subscribe((r) => got.push(r.data!.existing));
    http.expectOne(`${LAB_URL}/attributions`).flush(ok(labAttribution()));
    expect(got).toEqual([true, false]);
  });

  it('a refused attribution passes through with no data and the engine message', () => {
    let got: { msg: string | null; data: unknown } | undefined;
    svc
      .attribute({ subjectKind: 'Strategy', subjectId: 9, fromUtc: 'a', toUtc: 'b' })
      .subscribe((r) => (got = { msg: r.message, data: r.data }));
    http
      .expectOne(`${LAB_URL}/attributions`)
      .flush(refused('subject.live-strategy: strategy 9 trades live', '-11'));
    expect(got).toEqual({ msg: 'subject.live-strategy: strategy 9 trades live', data: null });
  });
});
