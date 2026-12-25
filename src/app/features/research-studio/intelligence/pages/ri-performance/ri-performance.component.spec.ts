import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiPerformancePageComponent } from './ri-performance.component';
import { riForecastRecord } from '../../testing/ri-fixtures-final';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riAutonomyChange,
  riPerformance,
  settle,
  typeInto,
} from '../../testing/ri-fixtures';

const PERF = `${RI_URL}/performance?window=30`;
const FORECASTS = `${RI_URL}/director/forecasts?currentPage=1&itemCountPerPage=20`;
const ROLES = `${RI_URL}/agent-roles`;
const CHANGES = `${RI_URL}/autonomy/changes?take=100`;
const HISTORY = `${RI_URL}/director/forecast-history?currentPage=1&itemCountPerPage=50`;
const ROLE = {
  role: 'Researcher',
  templateId: 'ri-researcher-v1',
  promptVersion: 'ri-researcher-v1+9f3e',
  llmPurpose: 'ResearchDesigner',
  deepTier: true,
  deliverableTools: [],
  allowedTools: ['memory.search'],
  identityLevel: 'L2',
};

describe('RiPerformancePageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiPerformancePageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(): void {
    TestBed.configureTestingModule({
      imports: [RiPerformancePageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('intel.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiPerformancePageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows the latest record per subject with formatted metrics, roles, forecasts and level changes', async () => {
    setup();
    expect(q('rs-panel-loading')).not.toBeNull();
    http.expectOne(PERF).flush(
      ok([
        riPerformance({
          id: 1,
          windowEndUtc: '2026-12-15T00:00:00Z',
          metricsJson: '{"resolvedQuestions":1}',
        }),
        riPerformance({ id: 2 }),
        riPerformance({
          id: 3,
          subject: 'Programme',
          subjectKey: '3',
          metricsJson: '{"replicationRate":0.5}',
        }),
      ]),
    );
    http.expectOne(FORECASTS).flush(ok(paged([])));
    http.expectOne(HISTORY).flush(ok(paged([])));
    http.expectOne(ROLES).flush(ok([ROLE]));
    http.expectOne(CHANGES).flush(ok([riAutonomyChange()]));
    await render();
    const researcher = q('ri-performance-record-AgentRole-Researcher')!;
    expect(researcher.textContent).toContain('Critic–rule agreement');
    expect(researcher.textContent).toContain('85.0 %');
    expect(researcher.textContent).toContain('$1.25');
    expect(researcher.textContent).toContain('6');
    // Both windows of the researcher are kept (the trend), the latest leads the matrix.
    expect(q('ri-performance-trend-AgentRole-Researcher')!.textContent!.trim()).toBe('2');
    expect(q('ri-performance-matrix')!.querySelector('thead')!.textContent).toContain('(%)');
    expect(q('ri-performance-record-Programme-3')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/programmes/3',
    );
    // An agent role opens its runs.
    expect(researcher.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/agents?role=Researcher',
    );
    // A metric the subject did not record is "—", never 0.
    expect(q('ri-performance-record-Programme-3')!.textContent).toContain('—');
    expect(q('ri-performance-roles')!.textContent).toContain('Deep');
    expect(q('ri-performance-roles')!.textContent).toContain('ri-researcher-v1');
    const changes = q('ri-performance-changes')!.textContent!;
    expect(changes).toContain('L1');
    expect(changes).toContain('L2 — development runs');
    expect(changes).toContain('Promoted');
    expect(q('rs-panel-empty')!.textContent).toContain('No forecasts');
  });

  it('the subject and window filters re-read the records', async () => {
    setup();
    http.expectOne(PERF).flush(ok([]));
    http.expectOne(FORECASTS).flush(ok(paged([])));
    http.expectOne(HISTORY).flush(ok(paged([])));
    http.expectOne(ROLES).flush(ok([]));
    http.expectOne(CHANGES).flush(ok([]));
    await render();
    typeInto(q('ri-performance-subject'), 'Method');
    await render();
    http.expectOne(`${RI_URL}/performance?subject=Method&window=30`).flush(ok([]));
    await render();
    expect(el.textContent).toContain('No performance records in this window');
  });

  it('the forecasts page with a total, decision value and UTC times; a missing actual is not scored yet', async () => {
    setup();
    http.expectOne(PERF).flush(ok([]));
    http.expectOne(FORECASTS).flush(
      ok(
        paged(
          [
            {
              id: 9,
              investigationId: 21,
              forecastComputeSeconds: 600,
              forecastLlmTokens: 120_000,
              forecastExposureBuckets: 2,
              forecastDecisionChangeProbability: 0.4,
              decisionValue: 0.8,
              exploration: true,
              rank: 1,
              actualComputeSeconds: null,
              actualLlmTokens: null,
              actualExposureBuckets: null,
              decisionChanged: null,
              computeLogError: null,
              decisionBrier: null,
              createdAtUtc: '2026-12-16T08:00:00Z',
              scoredAtUtc: null,
            },
          ],
          41,
          1,
          20,
        ),
      ),
    );
    http.expectOne(HISTORY).flush(ok(paged([])));
    http.expectOne(ROLES).flush(ok([]));
    http.expectOne(CHANGES).flush(ok([]));
    await render();
    const row = q('ri-performance-forecast-9')!;
    expect(row.textContent).toContain('0.8');
    expect(row.textContent).toContain('exploration');
    expect(row.textContent).toContain('not scored yet');
    expect(row.textContent).toContain('16 Dec 2026, 08:00 UTC');
    expect(q('ri-performance-forecasts-pager')!.textContent).toContain('Showing 1–1 of 41');
    const next = [...q('ri-performance-forecasts-pager')!.querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'Next',
    )!;
    next.click();
    http
      .expectOne(`${RI_URL}/director/forecasts?currentPage=2&itemCountPerPage=20`)
      .flush(ok(paged([], 41, 2, 20)));
    await render();
  });

  it('errors, forbidden and missing routes keep their own states', async () => {
    setup();
    http.expectOne(PERF).flush(refused('boom', '-500'));
    http.expectOne(FORECASTS).flush(ok(paged([])));
    http.expectOne(HISTORY).flush(refused('Unknown phase.', '-11'));
    http.expectOne(ROLES).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    http.expectOne(CHANGES).flush(ok([]));
    await render();
    expect(el.querySelectorAll('[data-testid="rs-panel-error"]').length).toBe(2);
    expect(el.textContent).toContain('Unknown phase.');
    expect(q('rs-panel-forbidden')).not.toBeNull();
    expect(q('ri-pending')).toBeNull();
  });

  it('the Director forecast history: predicted vs actual, durability, phase and awaiting filters, paging', async () => {
    setup();
    http.expectOne(PERF).flush(ok([]));
    http.expectOne(FORECASTS).flush(ok(paged([])));
    http.expectOne(HISTORY).flush(
      ok(
        paged(
          [
            riForecastRecord(),
            riForecastRecord({
              id: 302,
              phase: 'LaterEvidence',
              actualComputeSeconds: 5400,
              priorDecisionRetained: false,
              durability: 'Overturned',
            }),
          ],
          120,
          1,
          50,
        ),
      ),
    );
    http.expectOne(ROLES).flush(ok([]));
    http.expectOne(CHANGES).flush(ok([]));
    await render();
    const first = q('ri-performance-hist-301')!;
    expect(first.textContent).toContain('35 %');
    expect(first.textContent).toContain('selected');
    expect(first.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/investigations/21',
    );
    expect(first.textContent).toContain('UTC');
    const later = q('ri-performance-hist-302')!;
    expect(later.textContent).toContain('Overturned');
    expect(later.querySelector('.t-bad')).not.toBeNull();
    // The record's question, decision and payload open beside the table.
    (first.querySelector('th button') as HTMLButtonElement).click();
    await render();
    const detail = q('ri-performance-hist-detail')!;
    expect(detail.textContent).toContain('Keep momentum only');
    expect(detail.textContent).toContain('14');
    expect(detail.textContent).toContain('ranked first');
    typeInto(q('ri-performance-phase'), 'Closure');
    await render();
    http
      .expectOne(
        `${RI_URL}/director/forecast-history?phase=Closure&currentPage=1&itemCountPerPage=50`,
      )
      .flush(ok(paged([riForecastRecord({ phase: 'Closure' })], 120, 1, 50)));
    await render();
    (q('ri-performance-awaiting') as HTMLInputElement).click();
    await render();
    http
      .expectOne(
        `${RI_URL}/director/forecast-history?phase=Closure&awaitingEvidence=true&currentPage=1&itemCountPerPage=50`,
      )
      .flush(ok(paged([riForecastRecord({ phase: 'Closure' })], 120, 1, 50)));
    await render();
    const next = [...q('ri-performance-history-pager')!.querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'Next',
    )!;
    next.click();
    http
      .expectOne(
        `${RI_URL}/director/forecast-history?phase=Closure&awaitingEvidence=true&currentPage=2&itemCountPerPage=50`,
      )
      .flush(ok(paged([], 120, 2, 50)));
    await render();
  });
});
