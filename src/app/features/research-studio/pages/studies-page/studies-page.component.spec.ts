import { afterEach, describe, expect, it } from 'vitest';
import type { GridApi } from 'ag-grid-community';

import { StatusPillCellComponent } from '@shared/components/data-table/cell-renderers/status-pill-cell.component';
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

import { realtimeStub } from '../../testing/realtime-stub';
import { StudiesPageComponent, studyStatusText } from './studies-page.component';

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
  let hub: ReturnType<typeof realtimeStub>;

  function setup(...permissions: string[]): void {
    hub = realtimeStub();
    TestBed.configureTestingModule({
      imports: [StudiesPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        hub.provider,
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

  it('Runs: the engine count with its kind/status breakdown as the accessible name; run activity re-reads the list (review fix)', async () => {
    setup('studio.read');
    http.expectOne(`${BASE}/census`).flush(ok(CENSUS));
    http.expectOne(`${BASE}/shared-with-me`).flush(ok([]));
    const page = (runCount: number, queued: number) =>
      ok({
        pager: {
          totalItemCount: 1,
          currentPage: 1,
          itemCountPerPage: 25,
          pageNo: 1,
          pageSize: 25,
          filter: null,
        },
        data: [
          {
            ...STUDY,
            runCount,
            runCounts: {
              development: runCount - 2,
              finalEvaluation: 1,
              reproduction: 1,
              queued,
              running: 0,
              completed: runCount - queued,
              failed: 0,
              cancelled: 0,
            },
          },
        ],
      });
    (await listRequest()).flush(page(6, 0));
    await render();
    let cell = q('rs-run-count')!;
    expect(cell.textContent?.trim()).toBe('6');
    expect(cell.getAttribute('aria-label')).toBe(
      '6 runs: 4 development, 1 final evaluation, 1 reproduction · 6 completed',
    );
    // Another tab queued two runs: the activity push re-reads the list (debounced) and the count follows.
    hub.push('researchStudioActivity', {
      eventId: 9,
      kind: 'run.queued',
      studyId: 7,
      summary: 'Run 8 queued',
    });
    hub.push('researchStudioActivity', {
      eventId: 10,
      kind: 'run.queued',
      studyId: 7,
      summary: 'Run 9 queued',
    });
    await settle(900);
    http.expectOne(`${BASE}/studies/list`).flush(page(8, 2));
    await render();
    cell = q('rs-run-count')!;
    expect(cell.textContent?.trim()).toBe('8');
    expect(cell.getAttribute('aria-label')).toContain('2 queued');
    // An unrelated kind does not re-read.
    hub.push('researchStudioActivity', {
      eventId: 11,
      kind: 'data.decisionInspected',
      studyId: 7,
      summary: 'x',
    });
    await settle(900);
    http.expectNone(`${BASE}/studies/list`);
    fixture.destroy();
  });

  it('marks archived studies in a named Status column (pill with an accessible label), not a bare checkbox', async () => {
    setup('studio.read');
    http.expectOne(`${BASE}/census`).flush(ok(CENSUS));
    http.expectOne(`${BASE}/shared-with-me`).flush(ok([]));
    (await listRequest()).flush(
      ok({
        pager: {
          totalItemCount: 2,
          currentPage: 1,
          itemCountPerPage: 25,
          pageNo: 1,
          pageSize: 25,
          filter: null,
        },
        data: [STUDY, { ...STUDY, id: 8, name: 'Old idea', isArchived: true }],
      }),
    );
    await render();
    const headers = Array.from(el.querySelectorAll('.ag-header-cell-text'), (h) =>
      h.textContent?.trim(),
    );
    expect(headers).toContain('Status');
    // jsdom has no layout: ag-grid paints only the first row once the Study column wraps (auto-height rows). The
    // painted row is read from the DOM; every row's Status through the grid; the Archived pill from the same renderer.
    const pills = Array.from(el.querySelectorAll('.ag-center-cols-container .pill'));
    const labels = pills.map((p) => p.getAttribute('aria-label') ?? '');
    expect(labels.some((l) => /Study status: Active/.test(l))).toBe(true);
    const api = (
      fixture.debugElement.query((d) => d.name === 'app-data-table')!.componentInstance as {
        gridApi: GridApi;
      }
    ).gridApi;
    const statuses: unknown[] = [];
    api.forEachNode((n) => statuses.push(api.getCellValue({ rowNode: n, colKey: 'isArchived' })));
    expect(statuses).toEqual(['Active', 'Archived']);
    const col = api.getColumnDef('isArchived')!;
    expect(col.cellRenderer).toBe(StatusPillCellComponent);
    const pill = new StatusPillCellComponent();
    pill.agInit({ value: 'Archived', ...(col.cellRendererParams as object) } as never);
    expect(pill.ariaLabel()).toBe('Study status: Archived');
    expect(el.querySelector('.ag-center-cols-container input[type="checkbox"]')).toBeNull();
    expect(studyStatusText({ isArchived: true })).toBe('Archived');
    expect(studyStatusText(undefined)).toBe('');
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
