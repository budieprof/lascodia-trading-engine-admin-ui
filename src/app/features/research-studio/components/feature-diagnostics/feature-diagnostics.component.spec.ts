import { expectTableFocus } from '../../testing/table-focus';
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

import { FeatureDiagnosticsComponent } from './feature-diagnostics.component';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  data,
  status: true,
  message,
  responseCode: '00',
});
const fail = (message: string, responseCode: string, data: unknown = null) => ({
  data,
  status: false,
  message,
  responseCode,
});
const settle = () => new Promise((r) => setTimeout(r, 0));

const STUDY_JSON =
  '{ "schemaVersion": 1, "name": "s", "dataset": { "symbol": "EURUSD", "timeframe": "H1" } }';
const corr = (rho: number | null, lo: number | null, hi: number | null) => ({
  n: 1000,
  rho,
  ciLow: lo,
  ciHigh: hi,
  method: 'Spearman, block bootstrap 95%',
});

const REPORT = {
  valid: true,
  diagnostics: [],
  dataset: null,
  inputs: null,
  contracts: [],
  report: {
    developmentCutoffUtc: '2024-01-01T00:00:00Z',
    firstDecisionUtc: '2017-01-02T00:00:00Z',
    lastDecisionUtc: '2023-12-29T23:00:00Z',
    decisionRows: 40000,
    resolvedOutcomes: 39000,
    horizons: [1, 24],
    notes: ['Development data only.'],
    redundancy: [
      { a: 'momentum', b: 'compression', n: 39000, spearman: 0.97, pearson: 0.95, redundant: true },
    ],
    features: [
      {
        name: 'momentum',
        decisionRows: 40000,
        present: 39900,
        missing: 100,
        zeros: 3,
        firstUtc: null,
        lastUtc: null,
        distribution: {
          mean: 0,
          std: 1,
          skew: 0,
          excessKurtosis: 0,
          p01: -2,
          p05: -1.6,
          p25: -0.6,
          median: 0,
          p75: 0.6,
          p95: 1.6,
          p99: 2,
          histogram: [
            { lower: -2, upper: 0, count: 20000 },
            { lower: 0, upper: 2, count: 19900 },
          ],
        },
        missingRuns: 1,
        longestMissing: [
          { fromUtc: '2020-03-02T00:00:00Z', toUtc: '2020-03-06T00:00:00Z', bars: 100 },
        ],
        outliers: 4,
        largestOutliers: [{ timeUtc: '2020-03-09T00:00:00Z', value: 9.1, robustZ: 11 }],
        vsNetR: corr(0.04, 0.02, 0.06),
        vsLabel: corr(0.01, -0.01, 0.03),
        byTime: [{ group: '2018', fromUtc: null, toUtc: null, estimate: corr(0.05, 0.01, 0.09) }],
        byRegime: [
          { group: 'Trending', fromUtc: null, toUtc: null, estimate: corr(0.06, 0.02, 0.1) },
        ],
        decayByHorizon: [
          { group: 'h24', fromUtc: null, toUtc: null, estimate: corr(0.02, -0.01, 0.05) },
        ],
      },
    ],
  },
};

describe('FeatureDiagnosticsComponent (W4)', () => {
  let fixture: ComponentFixture<FeatureDiagnosticsComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(opts: { readOnly?: boolean; permissions?: string[] } = {}): void {
    TestBed.configureTestingModule({
      imports: [FeatureDiagnosticsComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...(opts.permissions ?? ['studio.read', 'studio.edit'])),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FeatureDiagnosticsComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('studyJson', STUDY_JSON);
    fixture.componentRef.setInput('featureSource', '//@version=6');
    fixture.componentRef.setInput('readOnly', opts.readOnly ?? false);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  const req = (path: string, method = 'GET'): TestRequest =>
    http.expectOne((r) => r.method === method && r.url.split('?')[0] === `${BASE}${path}`);
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  async function diagnose(horizons = '1, 24'): Promise<TestRequest> {
    const h = q('rs-fd-horizons') as HTMLInputElement;
    h.value = horizons;
    h.dispatchEvent(new Event('input'));
    await render();
    (q('rs-fd-run') as HTMLButtonElement).click();
    await render();
    return req('/studies/7/feature-diagnostics', 'POST');
  }

  // JIT serves `styleUrl` SCSS unresolved: resolve it as empty (the specs check behaviour, not styles).
  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));
  afterEach(() => http.verify());

  it('makes the summary and redundancy tables reachable by keyboard', async () => {
    setup();
    (await diagnose()).flush(ok(REPORT));
    await render();
    expectTableFocus(q('rs-fd-summary'), 'Feature diagnostics');
    expectTableFocus(q('rs-fd-redundancy'), 'Feature redundancy');
  });

  it('does nothing until asked (an audited command), then posts the draft and the horizons', async () => {
    setup();
    http.expectNone(`${BASE}/studies/7/feature-diagnostics`);
    const post = await diagnose();
    expect(post.request.body).toEqual({
      studyJson: STUDY_JSON,
      featureSource: '//@version=6',
      horizons: [1, 24],
    });
    expect(q('rs-panel-loading')).not.toBeNull();
    post.flush(ok(REPORT));
    await render();
    const summary = q('rs-fd-summary')!;
    expect(summary.textContent).toContain('momentum');
    expect(q('rs-fd-detail')!.textContent).toContain('momentum');
    expect(q('rs-fd-redundancy')!.textContent).toContain('compression');
  });

  it('refuses malformed horizons before asking the engine', async () => {
    setup();
    const h = q('rs-fd-horizons') as HTMLInputElement;
    h.value = '1, abc';
    h.dispatchEvent(new Event('input'));
    await render();
    expect((q('rs-fd-run') as HTMLButtonElement).disabled).toBe(true);
    expect(el.textContent).toContain('Horizons are positive whole numbers');
  });

  it('shows a refusal as an error, a 403 as forbidden and an operator switch as disabled', async () => {
    setup();
    (await diagnose()).flush(fail('The feature program does not compile.', '-11'));
    await render();
    expect(q('rs-panel-error')!.textContent).toContain('does not compile');
    (await diagnose()).flush(
      { status: false, message: 'denied', responseCode: '-403', data: null },
      { status: 403, statusText: 'Forbidden' },
    );
    await render();
    expect(q('rs-panel-forbidden')).not.toBeNull();
    (await diagnose()).flush(
      fail("Research Studio 'previews' is disabled by a platform operator.", '-503'),
      { status: 503, statusText: 'Service Unavailable' },
    );
    await render();
    expect(q('rs-panel-disabled')).not.toBeNull();
    expect(q('rs-panel-empty')).toBeNull();
  });

  it('offers no diagnosis read-only or without studio.edit', async () => {
    setup({ readOnly: true });
    expect(q('rs-fd-run')).toBeNull();
    expect(el.textContent).toContain('need studio.edit on a study you can write');
  });
});
