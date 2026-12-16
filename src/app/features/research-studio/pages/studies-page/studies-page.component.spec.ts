import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { StudiesPageComponent } from './studies-page.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));

const CENSUS = {
  studioTrials: 0,
  studioSearchVariants: 0,
  importedTrials: 0,
  families: 0,
  ledgers: [],
  note: 'n',
};
const SHARED = [
  {
    studyId: 11,
    studyName: 'Bo’s carry study',
    scope: 'Run',
    subjectId: 41,
    rights: ['Source'],
    grantedBy: 'bo',
    grantedAtUtc: '2026-12-15T10:00:00Z',
    expiresAtUtc: null,
  },
];
const STUDY = {
  id: 7,
  name: 'Compression beyond momentum',
  description: null,
  symbol: 'EURUSD',
  timeframe: 'H1',
  latestRevisionNumber: 2,
  isArchived: false,
  createdBy: 'ana',
  createdAtUtc: '2026-12-01T00:00:00Z',
  updatedAtUtc: '2026-12-15T00:00:00Z',
  runCount: 1,
  trialCount: 1,
  lastRunStatus: 'Completed',
  lastRunQueuedAtUtc: null,
  visibility: 'Private',
  ownerAdminUserId: 1,
  quarantineId: null,
  quarantineReason: null,
  openQuarantineCount: 2,
  quarantineStatus: 'PartiallyQuarantined',
};

describe('StudiesPageComponent (W8 visibility, shared with me, links)', () => {
  let fixture: ComponentFixture<StudiesPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [StudiesPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(StudiesPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  async function listRequest(): Promise<TestRequest> {
    await render();
    return http.expectOne(`${BASE}/studies/list`);
  }

  afterEach(() => http.verify());

  it('lists studies with visibility and owner columns, and what is shared with me', async () => {
    setup('studio.read');
    http.expectOne(`${BASE}/census`).flush(ok(CENSUS));
    http.expectOne(`${BASE}/shared-with-me`).flush(ok(SHARED));
    const list = await listRequest();
    expect(list.request.body).toMatchObject({
      filter: expect.objectContaining({ includeArchived: false }),
      sortBy: 'UpdatedAtUtc',
      sortDirection: 'desc',
    });
    list.flush(
      ok({
        pager: {
          totalItemCount: 1,
          currentPage: 1,
          itemCountPerPage: 25,
          pageNo: 1,
          pageSize: 25,
          filter: null,
        },
        data: [STUDY],
      }),
    );
    await render();
    const headers = Array.from(el.querySelectorAll('.ag-header-cell-text'), (h) =>
      h.textContent?.trim(),
    );
    expect(headers).toContain('Visibility');
    expect(headers).toContain('Owner');
    expect(headers).toContain('Quarantine');
    expect(el.querySelector('.ag-center-cols-container')!.textContent).toContain(
      'Partly quarantined (2)',
    );
    const shared = q('rs-shared-11')!;
    expect(shared.textContent).toContain('Bo’s carry study');
    expect(shared.textContent).toContain('Run #41');
    expect(shared.textContent).toContain('Source');
  });

  it('a refused study list is an error with Retry — never "No studies yet"', async () => {
    setup('studio.read');
    http.expectOne(`${BASE}/census`).flush(ok(CENSUS));
    http.expectOne(`${BASE}/shared-with-me`).flush(ok([]));
    (await listRequest()).flush({
      status: false,
      data: null,
      message: 'Research Studio is unavailable.',
      responseCode: '-11',
    });
    await render();
    expect(el.textContent).toContain('Research Studio is unavailable.');
    expect(el.textContent).not.toContain('No studies yet');
    expect(q('rs-shared-with-me')!.querySelector('[data-testid="rs-panel-empty"]')).not.toBeNull();
  });

  it('a failed shared-with-me read is an error, not "Nothing is shared with you"', async () => {
    setup('studio.read');
    http.expectOne(`${BASE}/census`).flush(ok(CENSUS));
    http
      .expectOne(`${BASE}/shared-with-me`)
      .flush(
        { status: false, data: null, message: 'Forbidden', responseCode: '-403' },
        { status: 403, statusText: 'Forbidden' },
      );
    (await listRequest()).flush(ok({ pager: { totalItemCount: 0 }, data: [] }));
    await render();
    const box = q('rs-shared-with-me')!;
    expect(box.querySelector('[data-testid="rs-panel-forbidden"]')).not.toBeNull();
    expect(box.querySelector('[data-testid="rs-panel-empty"]')).toBeNull();
  });

  it('links to the Studio pages; operations only with platform.research.manage', async () => {
    setup('studio.read');
    http.expectOne(`${BASE}/census`).flush(ok(CENSUS));
    http.expectOne(`${BASE}/shared-with-me`).flush(ok([]));
    (await listRequest()).flush(ok({ pager: { totalItemCount: 0 }, data: [] }));
    await render();
    expect(q('rs-link-bindings')).not.toBeNull();
    expect(q('rs-link-governance')).not.toBeNull();
    expect(q('rs-link-usability')).not.toBeNull();
    expect(q('rs-link-ops')).toBeNull();
  });

  it('shows the operations link to a platform operator', async () => {
    setup('studio.read', 'platform.research.manage');
    http.expectOne(`${BASE}/census`).flush(ok(CENSUS));
    http.expectOne(`${BASE}/shared-with-me`).flush(ok([]));
    (await listRequest()).flush(ok({ pager: { totalItemCount: 0 }, data: [] }));
    await render();
    expect(q('rs-link-ops')).not.toBeNull();
  });
});
