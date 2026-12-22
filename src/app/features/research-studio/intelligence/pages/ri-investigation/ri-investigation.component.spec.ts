import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiInvestigationPageComponent } from './ri-investigation.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riInvestigationDetail,
  settle,
} from '../../testing/ri-fixtures';
import { riTimeline } from '../../testing/ri-fixtures-stopping';
import { riBoundaryStopped } from '../../testing/ri-fixtures-method';
import {
  riBlindPass,
  riChallengePass,
  riDesign,
  riDesignSummary,
  riObjectionLookupFailed,
  riObjectionRegister,
  riResolution,
} from '../../testing/ri-fixtures-design';

// RI-9 inspector, RI-10 timeline and RI-12 boundary reads, answered empty unless a test asserts them.
/** The empty answer of each RI-9 / RI-10 read, in its real shape (a timeline is an object, the lists are pages). */
const emptyAnswer = (url: string) =>
  url.endsWith('/timeline')
    ? ok({ investigationId: 21, chain: [21], entries: [], currentSummary: null })
    : url.endsWith('/objections')
      ? ok({
          investigationId: 21,
          questionId: 41,
          findingIds: [],
          blocking: false,
          unresolved: false,
          evaluatedAtUtc: '2026-12-22T08:00:00Z',
          entries: [],
        })
      : ok(paged([]));

const RI9 =
  /\/(designs|critic-passes|critic-resolutions|boundary-checks)\/|\/investigations\/\d+\/(objections|timeline)$/;

const URL = `${RI_URL}/investigations/21`;

describe('RiInvestigationPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiInvestigationPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(id = '21'): void {
    TestBed.configureTestingModule({
      imports: [RiInvestigationPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('intel.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiInvestigationPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    // The RI-9 inspector reads designs, Critic passes and resolutions with every detail (asserted in its own test).
    for (const r of http?.match((req) => RI9.test(req.url)) ?? [])
      r.flush(emptyAnswer(r.request.url));
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows the investigation, deliverables as untrusted agent output, and the Critic disagreement', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(URL).flush(
      ok(
        riInvestigationDetail({
          forecasts: [
            {
              id: 1,
              investigationId: 21,
              forecastComputeSeconds: 600,
              forecastLlmTokens: 50_000,
              forecastExposureBuckets: 2,
              forecastDecisionChangeProbability: 0.3,
              decisionValue: 0.4,
              exploration: false,
              rank: 1,
              actualComputeSeconds: null,
              actualLlmTokens: null,
              actualExposureBuckets: null,
              decisionChanged: null,
              computeLogError: null,
              decisionBrier: null,
              createdAtUtc: '2026-12-16T00:00:00Z',
              scoredAtUtc: null,
            },
          ],
        }),
      ),
    );
    await render();
    expect(q('ri-investigation-stage')!.textContent).toContain('Analysing');
    const hrefs = [...q('ri-investigation-links')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs).toContain('/research-studio/intelligence/questions/41');
    expect(hrefs).toContain('/research-studio/intelligence/agents/77');
    expect(
      q('ri-investigation-deliverable-1')!.querySelector('[data-testid="ri-untrusted"]'),
    ).not.toBeNull();
    expect(q('ri-investigation-agreement-8')!.textContent).toContain('Disagrees');
    expect(q('ri-investigation-critiques')!.textContent).toContain('blocking');
    expect(q('ri-investigation-forecasts')!.textContent).toContain('not scored yet');
    expect(q('ri-investigation-confirmations')!.textContent).toContain('Requested');
  });

  it('embeds the RI-9 inspector: next decision, composed objection register, alternatives, spend, blind before challenge', async () => {
    setup();
    http.expectOne(URL).flush(ok(riInvestigationDetail()));
    await render();
    http
      .expectOne(
        (r) =>
          r.urlWithParams.startsWith(`${RI_URL}/designs/list?`) &&
          r.urlWithParams.includes('investigationId=21'),
      )
      .flush(ok(paged([riDesignSummary()])));
    http
      .expectOne(
        (r) =>
          r.urlWithParams.startsWith(`${RI_URL}/critic-passes/list?`) &&
          r.urlWithParams.includes('investigationId=21'),
      )
      .flush(ok(paged([riChallengePass(), riBlindPass()])));
    http
      .expectOne(
        (r) =>
          r.urlWithParams.startsWith(`${RI_URL}/critic-resolutions/list?`) &&
          r.urlWithParams.includes('investigationId=21'),
      )
      .flush(ok(paged([riResolution()])));
    http.expectOne(`${RI_URL}/investigations/21/objections`).flush(ok(riObjectionRegister()));
    await render();
    http.expectOne(`${RI_URL}/designs/3`).flush(ok(riDesign()));
    await render();
    expect(q('ri-insp-next')!.textContent).toContain('Design #3 is frozen');
    expect(q('ri-insp-next')!.textContent).toContain('withheld');
    // the ENGINE's register, scoped to the viewer: design plans with their reference state, never "unblocked"
    expect(q('ri-insp-register')!.textContent).toContain('Objections visible to you');
    expect(q('ri-insp-register-verdict')!.textContent).toContain(
      '3 blocking objection(s) visible to you',
    );
    expect(q('ri-insp-register-critique:8:0')).not.toBeNull();
    expect(q('ri-insp-register-resolution:61:1')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/critic-resolutions/61',
    );
    expect(q('ri-insp-register-ref-designPlan:3:2')!.textContent).toContain('Pending');
    expect(q('ri-insp-next')!.textContent).toContain('visible to you withhold the action');
    expect(q('ri-insp-rivals')!.textContent).toContain('Volatility regime');
    expect(q('ri-insp-outcomes')!.textContent).toContain('Adopt compression');
    expect(q('ri-insp-design-estimate')!.textContent).toContain('600 s');
    const iteration = q('ri-insp-iteration-1')!;
    const order = [...iteration.querySelectorAll('[data-testid^="ri-pass-"]')]
      .map((x) => x.getAttribute('data-testid'))
      .filter((t) => /^ri-pass-\d+$/.test(t ?? ''));
    expect(order).toEqual(['ri-pass-51', 'ri-pass-52']);
  });

  it('a failed register lookup is shown unresolved and blocking; a hidden register (-14) says hidden or missing', async () => {
    setup();
    http.expectOne(URL).flush(ok(riInvestigationDetail()));
    await render();
    http.expectOne(`${RI_URL}/investigations/21/objections`).flush(ok(riObjectionLookupFailed()));
    await render();
    expect(q('ri-insp-register-verdict')!.textContent).toContain('lookup failed');
    const row = q('ri-insp-register-lookup:0:0')!;
    expect(row.textContent).toContain('Unresolved');
    expect(row.textContent).toContain('blocking');
    expect(row.textContent).toContain('could not be evaluated');
    fixture.componentInstance.load();
    http.expectOne(URL).flush(ok(riInvestigationDetail()));
    await render();
    for (const r of http.match((req) => RI9.test(req.url) && !req.url.endsWith('/objections')))
      r.flush(emptyAnswer(r.request.url));
    http
      .expectOne(`${RI_URL}/investigations/21/objections`)
      .flush(refused('Investigation not found', '-14'));
    await render();
    expect(
      q('ri-insp-register')!.querySelector('[data-testid="rs-panel-notFound"]')!.textContent,
    ).toContain('hidden from you or does not exist');
  });

  it('embeds the RI-10 timeline: engine order, the correction beside its finding, the current decision', async () => {
    setup();
    http.expectOne(URL).flush(ok(riInvestigationDetail()));
    await render();
    http.expectOne(`${RI_URL}/investigations/21/timeline`).flush(ok(riTimeline()));
    await render();
    expect(q('ri-tl-summary')!.textContent).toContain('what would change it');
    const refs = [...el.querySelectorAll('[data-testid="ri-tl-entries"] > li')].map((li) =>
      li.getAttribute('data-ref'),
    );
    expect(refs.indexOf('design:4')).toBeLessThan(refs.indexOf('action:5'));
    expect(refs.indexOf('critique:8')).toBeLessThan(refs.indexOf('critique:8:resolution'));
    expect(refs).not.toContain('invalidation of finding:101');
    const finding = el.querySelector('[data-ref="finding:101"]')!;
    expect(
      finding.querySelector('[data-testid="ri-tl-correction-invalidation of finding:101"]'),
    ).not.toBeNull();
  });

  it('embeds the RI-12 decision boundary: the engine filters by the investigation (its question), each check linked', async () => {
    setup();
    http.expectOne(URL).flush(ok(riInvestigationDetail()));
    await render();
    const req = http.expectOne((r) =>
      r.urlWithParams.startsWith(`${RI_URL}/boundary-checks/list?`),
    );
    // feat/ri 16180fd31: server-side, never the newest page narrowed in the browser
    expect(req.request.urlWithParams).toContain('investigationId=21');
    req.flush(ok(paged([riBoundaryStopped()])));
    await render();
    expect(q('ri-insp-boundary-71')!.textContent).toContain('Stopped at objections');
    expect(q('ri-insp-boundary-71')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/boundary-checks/71',
    );
  });

  it('a hidden or missing investigation filters to an empty page: no boundary check for this question', async () => {
    setup();
    http.expectOne(URL).flush(ok(riInvestigationDetail()));
    await render();
    http
      .expectOne((r) => r.urlWithParams.startsWith(`${RI_URL}/boundary-checks/list?`))
      .flush(ok(paged([])));
    await render();
    expect(q('ri-insp-boundary-none')).not.toBeNull();
  });

  it('not found / not visible is its own state', async () => {
    setup();
    http
      .expectOne(URL)
      .flush(refused('Investigation not found', '-14'), { status: 404, statusText: 'Not Found' });
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
  });

  it('a plain 404 is the ordinary not-found state, never "not available yet"', async () => {
    setup();
    http.expectOne(URL).flush(null, { status: 404, statusText: 'Not Found' });
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
    expect(q('ri-pending')).toBeNull();
  });

  it('forbidden is its own state', async () => {
    setup();
    http.expectOne(URL).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await render();
    expect(q('rs-panel-forbidden')).not.toBeNull();
  });

  it('an invalid id never calls the engine', async () => {
    setup('abc');
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
  });
});
