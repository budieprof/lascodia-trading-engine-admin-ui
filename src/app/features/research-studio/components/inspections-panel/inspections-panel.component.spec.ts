import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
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

import { InspectionsPanelComponent } from './inspections-panel.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));

const summary = (id: number, kind: string) => ({
  id,
  studyId: 7,
  kind,
  draftVersion: 3,
  symbol: 'EURUSD',
  inputDigest: 'inputdigest0000',
  dataDigest: 'datadigest00000',
  summary:
    kind === 'TargetPreview' ? '20 decisions, event rate 0.40' : '2 features, 1 redundant pair',
  rowCount: 20,
  serverMilliseconds: 184.2,
  sizeBytes: 2048,
  resultDigest: 'resultdigest000000000',
  createdBy: 'ana',
  createdAtUtc: '2026-12-15T10:00:00Z',
  expiresAtUtc: '2027-01-14T10:00:00Z',
});

const page = (rows: unknown[], total: number, currentPage = 1) => ({
  pager: {
    totalItemCount: total,
    currentPage,
    itemCountPerPage: 10,
    pageNo: currentPage,
    pageSize: 10,
    filter: null,
  },
  data: rows,
});

describe('InspectionsPanelComponent (W11c read-back)', () => {
  let fixture: ComponentFixture<InspectionsPanelComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(): void {
    TestBed.configureTestingModule({
      imports: [InspectionsPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(InspectionsPanelComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const list = (): TestRequest =>
    http.expectOne((r) => r.method === 'GET' && r.url.startsWith(`${BASE}/studies/7/inspections`));
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }

  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));
  afterEach(() => http.verify());

  it('lists stored inspections page by page, newest first', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    const first = list();
    expect(first.request.url).toContain('currentPage=1');
    expect(first.request.url).toContain('itemCountPerPage=10');
    first.flush(ok(page([summary(5, 'TargetPreview'), summary(4, 'FeatureDiagnostics')], 12)));
    await render();
    expect(q('rs-ins-table')!.textContent).toContain('20 decisions, event rate 0.40');
    expect(q('rs-ins-table')!.textContent).toContain('of 12');
    (q('rs-ins-next') as HTMLButtonElement).click();
    const second = list();
    expect(second.request.url).toContain('currentPage=2');
    second.flush(ok(page([summary(3, 'TargetPreview')], 12, 2)));
    await render();
    expect((q('rs-ins-next') as HTMLButtonElement).disabled).toBe(true);
  });

  it('filters by kind, and an empty answer is empty, a refusal is forbidden', async () => {
    setup();
    list().flush(ok(page([], 0)));
    await render();
    expect(q('rs-panel-empty')).not.toBeNull();
    const sel = q('rs-ins-kind') as HTMLSelectElement;
    sel.value = sel.options[2].value;
    sel.dispatchEvent(new Event('change'));
    const r = list();
    expect(r.request.url).toContain('kind=TargetPreview');
    r.flush(
      {
        status: false,
        data: null,
        message: 'Your share does not include licensed inputs.',
        responseCode: '-403',
      },
      { status: 403, statusText: 'Forbidden' },
    );
    await render();
    expect(q('rs-panel-forbidden')!.textContent).toContain('licensed inputs');
  });

  it('opens a stored target preview and a stored diagnostics report with the same report UI', async () => {
    setup();
    list().flush(ok(page([summary(5, 'TargetPreview'), summary(4, 'FeatureDiagnostics')], 2)));
    await render();
    (q('rs-ins-open-5') as HTMLButtonElement).click();
    http.expectOne(`${BASE}/inspections/5`).flush(
      ok({
        inspection: summary(5, 'TargetPreview'),
        featureDiagnostics: null,
        targetPreview: {
          valid: true,
          diagnostics: [],
          symbol: 'EURUSD',
          taskType: 'binary',
          classMap: null,
          labels: null,
          rows: [
            {
              decisionIndex: 1,
              anchorUtc: '2024-01-01T20:00:00Z',
              earliestEntryUtc: null,
              entryPrice: 1.1,
              profitBarrier: 1.2,
              stopBarrier: 1.0,
              eventLevel: null,
              expiryUtc: null,
              path: [],
              outcome: 'Stop',
              label: 0,
              className: null,
              value: null,
              netR: -1,
              reason: 'stop first',
              finalObservationUtc: null,
              costs: null,
              atr: 0.003,
              resolveIndex: null,
              resolveBarOpenUtc: null,
              inputs: [],
            },
          ],
          separation: null,
          costs: null,
          truncated: false,
          note: 'Development data only.',
          inspectionId: 5,
        },
      }),
    );
    await render();
    expect(q('rs-ins-detail')!.textContent).toContain('resultdigest0000');
    expect(q('rs-te-rows')!.textContent).toContain('Stop');

    (q('rs-ins-open-4') as HTMLButtonElement).click();
    http.expectOne(`${BASE}/inspections/4`).flush(
      ok({
        inspection: summary(4, 'FeatureDiagnostics'),
        targetPreview: null,
        featureDiagnostics: {
          valid: true,
          diagnostics: [],
          dataset: null,
          report: null,
          inputs: null,
          contracts: [],
          inspectionId: 4,
        },
      }),
    );
    await render();
    expect(q('rs-feature-diagnostics')).not.toBeNull();
    // Stored: no run controls.
    expect(q('rs-fd-run')).toBeNull();
  });

  it('a stored answer the engine cannot verify is an error, not a blank report', async () => {
    setup();
    list().flush(ok(page([summary(5, 'TargetPreview')], 1)));
    await render();
    (q('rs-ins-open-5') as HTMLButtonElement).click();
    http.expectOne(`${BASE}/inspections/5`).flush({
      status: false,
      data: null,
      message: 'The stored inspection failed its SHA-256 check.',
      responseCode: '-11',
    });
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('SHA-256');
  });
});
