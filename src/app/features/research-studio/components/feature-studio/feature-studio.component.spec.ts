import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { FeatureStudioComponent } from './feature-studio.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));

const STUDY_JSON = JSON.stringify(
  {
    schemaVersion: 1,
    name: 's',
    dataset: { symbol: 'EURUSD', timeframe: 'H1' },
    features: { sets: { control: ['momentum'] } },
    target: { type: 'longBarrierFirst', horizonBars: 24 },
    learners: [{ id: 'lin', type: 'Logistic' }],
  },
  null,
  2,
);

describe('FeatureStudioComponent (W4 shell)', () => {
  let fixture: ComponentFixture<FeatureStudioComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(): void {
    TestBed.configureTestingModule({
      imports: [FeatureStudioComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read', 'studio.edit'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FeatureStudioComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('studyJson', STUDY_JSON);
    fixture.componentRef.setInput('draftVersion', 3);
    fixture.componentRef.setInput('readOnly', false);
    fixture.componentRef.setInput('featureOutputs', ['momentum']);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const visible = (id: string) => !q(id)!.closest('[hidden]');
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }

  // JIT serves `styleUrl` SCSS unresolved: resolve it as empty (the specs check behaviour, not styles).
  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));
  afterEach(() => http.verify());

  it('opens on the target, loads only the catalogue, and keeps every section alive while switching', async () => {
    setup();
    http.expectOne(`${BASE}/target-catalog`).flush(
      ok({
        taskTypes: ['binary'],
        families: [],
        binaryLearners: [],
        valueLearners: [],
        expressionIdentifiers: {},
        expressionFutureOperators: {},
        expressionFunctions: {},
        sideInputKinds: [],
        sideInputFields: {},
        financingModes: [],
        featureTypes: [],
        notes: [],
      }),
    );
    await render();
    expect(q('rs-fs-target')!.getAttribute('aria-current')).toBe('true');
    expect(visible('rs-target-editor')).toBe(true);
    expect(visible('rs-feature-diagnostics')).toBe(false);

    q('rs-fs-diagnostics')!.click();
    await render();
    expect(visible('rs-feature-diagnostics')).toBe(true);
    expect(visible('rs-target-editor')).toBe(false);
    // Hidden, not destroyed: the target editor is still in the DOM with its state.
    expect(q('rs-target-editor')).not.toBeNull();

    // Diagnostics run on demand: showing the section asks the engine for nothing.
    http.expectNone((r) => r.url.includes('/feature-diagnostics'));
    q('rs-fs-mined')!.click();
    await render();
    expect(visible('rs-mined-features')).toBe(true);
    // Mined features load on their first visit, filtered on the study's market (no "List" click needed).
    const mined = http.expectOne((r) => r.url.includes('/mined-features'));
    expect(mined.request.params.get('symbol') ?? mined.request.urlWithParams).toContain('EURUSD');
    mined.flush(ok([]));
    q('rs-fs-metadata')!.click();
    await render();
    expect(visible('rs-feature-metadata')).toBe(true);
    // A second visit does not read again.
    q('rs-fs-mined')!.click();
    await render();
    http.expectNone((r) => r.url.includes('/mined-features'));
    q('rs-fs-metadata')!.click();
    await render();
    // The stored-inspections panel is created on its first visit and reads the engine then.
    expect(q('rs-inspections')).toBeNull();
    http.expectNone((r) => r.url.includes('/inspections'));
    q('rs-fs-inspections')!.click();
    await render();
    expect(visible('rs-inspections')).toBe(true);
    http
      .expectOne((r) => r.url.includes('/studies/7/inspections'))
      .flush({
        status: true,
        message: 'ok',
        responseCode: '00',
        data: {
          pager: {
            totalItemCount: 0,
            currentPage: 1,
            itemCountPerPage: 10,
            pageNo: 1,
            pageSize: 10,
            filter: null,
          },
          data: [],
        },
      });
    await render();
    expect(q('rs-panel-empty')).not.toBeNull();
  });

  it('keeps the section in the URL (?section=) and opens it from the URL', async () => {
    setup();
    http.expectOne(`${BASE}/target-catalog`).flush(ok({
        taskTypes: ['binary'],
        families: [],
        binaryLearners: [],
        valueLearners: [],
        expressionIdentifiers: {},
        expressionFutureOperators: {},
        expressionFunctions: {},
        sideInputKinds: [],
        sideInputFields: {},
        financingModes: [],
        featureTypes: [],
        notes: [],
      }));
    await render();
    const router = TestBed.inject(Router);
    q('rs-fs-diagnostics')!.click();
    await render();
    await fixture.whenStable();
    expect(router.url).toContain('section=diagnostics');
  });

  it('a "stored as inspection #N" link opens Past inspections on that record', async () => {
    setup();
    http.expectOne(`${BASE}/target-catalog`).flush(ok({
        taskTypes: ['binary'],
        families: [],
        binaryLearners: [],
        valueLearners: [],
        expressionIdentifiers: {},
        expressionFutureOperators: {},
        expressionFunctions: {},
        sideInputKinds: [],
        sideInputFields: {},
        financingModes: [],
        featureTypes: [],
        notes: [],
      }));
    await render();
    fixture.componentInstance.openInspection(12);
    await render();
    expect(q('rs-fs-inspections')!.getAttribute('aria-current')).toBe('true');
    http.expectOne((r) => r.url.includes('/studies/7/inspections')).flush(
      ok({
        pager: { totalItemCount: 0, currentPage: 1, itemCountPerPage: 10, pageNo: 1, pageSize: 10, filter: null },
        data: [],
      }),
    );
    http.expectOne((r) => r.url.endsWith('/inspections/12')).flush(ok(null));
    await render();
    expect(el.textContent).toContain('Past inspections');
  });
});
