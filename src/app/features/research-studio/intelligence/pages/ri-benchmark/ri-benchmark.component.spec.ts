import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiBenchmarkPageComponent } from './ri-benchmark.component';
import { RI_URL, ok, paged, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riBenchRun, riEvalCase, riSuite } from '../../testing/ri-fixtures-judgment';

const SUITES = `${RI_URL}/benchmark/suites`;
const RUNS = (page = 1) => `${RI_URL}/benchmark/runs/list?currentPage=${page}&itemCountPerPage=20`;
const EVALS = `${RI_URL}/evals/cases`;
/** Engine gaps/ri: the newest completed run is its own read (never the first completed row on the page). */
const LATEST = (suite?: string) =>
  `${RI_URL}/benchmark/runs/list?${suite ? `suite=${suite}&` : ''}status=Completed&currentPage=1&itemCountPerPage=1`;

const button = (p: RoutedPage, text: string) =>
  [...p.el().ownerDocument.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

describe('RiBenchmarkPageComponent (suites, runs, eval cases, POST benchmark/runs)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(perms = ['intel.read']): Promise<void> {
    p = await routedPage(RiBenchmarkPageComponent, 'benchmark', '/ri/benchmark', perms);
  }

  function flushAll(
    runs = ok(
      paged(
        [
          riBenchRun(),
          riBenchRun({
            id: 5,
            status: 'Running',
            metrics: {},
            casesScored: 10,
            exitCriteriaMet: false,
          }),
        ],
        25,
      ),
    ),
  ): void {
    p.http.expectOne(SUITES).flush(ok([riSuite()]));
    p.http.expectOne(RUNS()).flush(runs);
    p.http.expectOne(LATEST()).flush(ok(paged([riBenchRun()])));
    p.http.expectOne(EVALS).flush(ok([riEvalCase()]));
  }

  it('suites with sealed vs retired; runs with denominators; the eval catalogue; no start without intel.admin', async () => {
    await open();
    flushAll();
    await p.render();
    const suite = p.q('ri-bench-suite-decision-memory')!;
    expect(suite.textContent).toContain('62 (20 held out)');
    expect(p.q('ri-bench-controls-decision-memory')!.textContent).toContain('12');
    // Variants read as words, not enum names.
    expect(suite.textContent).toContain('No-match control 12');
    expect(suite.textContent).not.toContain('NoMatchControl 12');
    expect(p.q('ri-bench-sealed')!.textContent).toContain('322 sealed · 0 retired');
    expect(p.q('ri-bench-replenish')).toBeNull();
    const run = p.q('ri-bench-run-4')!;
    expect(run.textContent).toContain('261/289');
    expect(run.textContent).toContain('90.3 %');
    expect(run.textContent).toContain('Exit criteria met');
    // The run says which suite it used, its mode in words, tokens and its held-out share.
    expect(run.textContent).toContain('decision-memory v1');
    expect(run.textContent).toContain('Offline (recorded)');
    expect(run.textContent).toContain('86/94');
    expect(run.textContent).toContain('UTC');
    expect(run.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/benchmark/runs/4',
    );
    expect(p.q('ri-bench-run-5')!.textContent).toContain('—');
    expect(p.q('ri-bench-evals')!.textContent).toContain('designer.differentiate.01');
    expect(p.q('ri-bench-start')).toBeNull();
    // Without the key the optional override is named, not silently absent.
    expect(p.q('ri-bench-start-needs')!.textContent).toContain('intel.admin');
    // One page shell; the KPI strip reads the latest completed run.
    expect(p.q('ri-bench-kpi-topfive')!.textContent).toContain('261/289');
    expect(p.q('ri-bench-trend')).not.toBeNull();
  });

  it('a missing top-five rate is shown as missing, never 0.0 %', async () => {
    await open();
    const base = riBenchRun();
    flushAll(
      ok(
        paged([
          riBenchRun({ id: 6, metrics: { ...base.metrics, topFiveRate: undefined } }),
          riBenchRun({ id: 4 }),
        ]),
      ),
    );
    await p.render();
    expect(p.q('ri-bench-rate-6')!.textContent).toContain('rate not recorded');
    expect(p.q('ri-bench-rate-6')!.textContent).not.toContain('0.0 %');
    expect(p.q('ri-bench-rate-4')!.textContent).toContain('90.3 %');
  });

  it('one Refresh re-reads every list; a failed quiet refresh keeps the rows and says so', async () => {
    await open();
    flushAll();
    await p.render();
    const refresh = [...p.el().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Refresh'),
    )!;
    refresh.click();
    p.http.expectOne(SUITES).flush(ok([riSuite()]));
    p.http.expectOne(RUNS()).flush(refused('The engine is busy.', '-11'));
    p.http.expectOne(LATEST()).flush(ok(paged([riBenchRun()])));
    p.http.expectOne(EVALS).flush(ok([riEvalCase()]));
    await p.render();
    expect(p.q('ri-bench-run-4')).not.toBeNull();
    expect(p.q('ri-stale')!.textContent).toContain('The engine is busy.');
  });

  it('a missing top-five rate is shown as missing, never 0.0 %', async () => {
    await open();
    const base = riBenchRun();
    flushAll(
      ok(
        paged([
          riBenchRun({ id: 6, metrics: { ...base.metrics, topFiveRate: undefined } }),
          riBenchRun({ id: 4 }),
        ]),
      ),
    );
    await p.render();
    expect(p.q('ri-bench-rate-6')!.textContent).toContain('rate not recorded');
    expect(p.q('ri-bench-rate-6')!.textContent).not.toContain('0.0 %');
    expect(p.q('ri-bench-rate-4')!.textContent).toContain('90.3 %');
  });

  it("the latest completed run is the engine's, not the page's; the suite filter is sent and kept in the URL", async () => {
    await open();
    // The page holds only a running run; the KPI still reads the newest completed run the engine sends.
    flushAll(ok(paged([riBenchRun({ id: 5, status: 'Running', metrics: {} })], 1)));
    await p.render();
    expect(p.q('ri-bench-kpi-topfive')!.textContent).toContain('261/289');
    expect(p.q('ri-bench-kpi-topfive')!.closest('li')!.textContent).toContain('run #4');
    typeInto(p.q('ri-bench-suite'), 'decision-memory');
    await p.render();
    p.http
      .expectOne(
        `${RI_URL}/benchmark/runs/list?suite=decision-memory&currentPage=1&itemCountPerPage=20`,
      )
      .flush(ok(paged([riBenchRun()])));
    p.http.expectOne(LATEST('decision-memory')).flush(ok(paged([])));
    await p.render();
    expect(p.q('ri-bench-kpi-topfive')!.closest('li')!.textContent).toContain(
      'no completed run · suite decision-memory',
    );
  });

  it('a suite below its sealed minimum says it needs replenishing; paging', async () => {
    await open();
    p.http
      .expectOne(SUITES)
      .flush(ok([riSuite({ sealedCases: 150, retiredCases: 172, needsReplenishing: true })]));
    p.http.expectOne(RUNS()).flush(ok(paged([riBenchRun()], 25)));
    p.http.expectOne(LATEST()).flush(ok(paged([])));
    p.http.expectOne(EVALS).flush(ok([]));
    await p.render();
    expect(p.q('ri-bench-replenish')!.textContent).toContain('below 200 sealed');
    expect(p.q('rs-panel-empty')!.textContent).toContain('No eval case');
    p.q('ri-bench-next')!.click();
    p.http.expectOne(RUNS(2)).flush(ok(paged([riBenchRun({ id: 1 })], 25, 2)));
    await p.render();
  });

  it('intel.admin: an offline run is confirmed and sends the command; the queued id is announced', async () => {
    await open(['intel.read', 'intel.admin']);
    flushAll();
    await p.render();
    typeInto(p.q('ri-bench-label'), 'nightly');
    await p.render();
    p.q('ri-bench-start-open')!.click();
    await p.render();
    p.http.expectNone(`${RI_URL}/benchmark/runs`);
    button(p, 'Start run').click();
    const req = p.http.expectOne(`${RI_URL}/benchmark/runs`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      mode: 'offline',
      retrieval: 'relatedWork',
      label: 'nightly',
      mandateId: null,
    });
    req.flush(ok(9, 'Benchmark run queued.'));
    await p.render();
    p.http.expectOne(RUNS()).flush(ok(paged([riBenchRun({ id: 9, status: 'Running' })])));
    p.http.expectOne(LATEST()).flush(ok(paged([riBenchRun()])));
    await p.render();
    expect(p.q('ri-benchmark-notice')!.textContent).toContain('#9 queued');
    expect(p.q('ri-benchmark-notice-link')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/benchmark/runs/9',
    );
  });

  it('intel.admin: a real-model run needs a mandate and the typed word SPEND; the engine’s refusal stays in the dialog', async () => {
    await open(['intel.read', 'intel.admin']);
    flushAll();
    await p.render();
    typeInto(p.q('ri-bench-mode'), 'realModel');
    await p.render();
    expect((p.q('ri-bench-start-open') as HTMLButtonElement).disabled).toBe(true);
    typeInto(p.q('ri-bench-mandate'), '12');
    typeInto(p.q('ri-bench-retrieval'), 'memorySearch');
    await p.render();
    p.q('ri-bench-start-open')!.click();
    await p.render();
    expect(button(p, 'Start run').disabled).toBe(true);
    typeInto(p.el().ownerDocument.querySelector('[data-testid="typed-confirm"]'), 'SPEND');
    await p.render();
    button(p, 'Start run').click();
    const req = p.http.expectOne(`${RI_URL}/benchmark/runs`);
    expect(req.request.body).toEqual({
      mode: 'realModel',
      retrieval: 'memorySearch',
      label: null,
      mandateId: 12,
    });
    req.flush(
      refused(
        'The real-model benchmark runner is off (ResearchJudgmentOptions:RealModelBenchmarkEnabled).',
        '-11',
      ),
    );
    await p.render();
    expect(
      p.el().ownerDocument.querySelector('[data-testid="ri-bench-start-error"]')!.textContent,
    ).toContain('runner is off');
  });

  it('failures are their own states (forbidden suites, refused runs)', async () => {
    await open();
    p.http.expectOne(SUITES).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    p.http.expectOne(RUNS()).flush(refused('Bad page.', '-11'));
    p.http.expectOne(LATEST()).flush(refused('Bad page.', '-11'));
    p.http.expectOne(EVALS).flush(ok([riEvalCase()]));
    await p.render();
    expect(p.q('rs-panel-forbidden')).not.toBeNull();
    expect(p.q('rs-panel-error')!.textContent).toContain('Bad page.');
  });
});
