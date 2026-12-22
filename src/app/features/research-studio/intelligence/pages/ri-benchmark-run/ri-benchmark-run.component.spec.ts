import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiBenchmarkRunPageComponent } from './ri-benchmark-run.component';
import { RI_URL, ok, paged, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import {
  riBenchResult,
  riBenchResultScrubbed,
  riBenchRun,
} from '../../testing/ri-fixtures-judgment';

const RUN = `${RI_URL}/benchmark/runs/4`;
const RESULTS = (extra = '', page = 1) =>
  `${RI_URL}/benchmark/runs/4/results?${extra}currentPage=${page}&itemCountPerPage=50`;

describe('RiBenchmarkRunPageComponent (GET benchmark/runs/{id} + results)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(perms = ['intel.read'], url = '/ri/benchmark/runs/4'): Promise<void> {
    p = await routedPage(RiBenchmarkRunPageComponent, 'benchmark/runs/:id', url, perms);
  }

  it('the run’s identity and every metric with its denominator; held-out separately; per variant', async () => {
    await open();
    p.http.expectOne(RUN).flush(ok(riBenchRun()));
    p.http.expectOne(RESULTS()).flush(ok(paged([riBenchResultScrubbed()], 322, 1, 50)));
    await p.render();
    expect(p.q('ri-brun-main')!.textContent).toContain('related-v3');
    expect(p.q('ri-brun-main')!.textContent).toContain('ri-designer-bench-v2');
    expect(p.q('ri-brun-exit')!.textContent).toContain('met');
    const m = p.q('ri-brun-metrics')!.textContent!;
    expect(m).toContain('261/289 (90.3 %)');
    expect(m).toContain('86/94');
    expect(m).toContain('191/322');
    expect(m).toContain('9/12');
    const v = p.q('ri-brun-variants')!.textContent!;
    expect(v).toContain('No-match control');
    expect(v).toContain('0/0 (no cases)');
    // Times are UTC and say so; tokens, mandate and duration are facts; the trail leads back to the benchmark.
    expect(p.q('ri-brun-main')!.textContent).toContain('UTC');
    const trail = p.el().querySelector('nav[aria-label="Related records"]')!;
    expect(trail.textContent).toContain('decision-memory v1');
    expect(p.q('ri-brun-links')!.textContent).toContain('#17');
  });

  it('a running run shows its progress; filters come from the URL', async () => {
    await open(['intel.read'], '/ri/benchmark/runs/4?passed=false&variant=MisleadingTitle');
    p.http
      .expectOne(RUN)
      .flush(ok(riBenchRun({ status: 'Running', casesScored: 40, completedAtUtc: null })));
    p.http
      .expectOne(RESULTS('passed=false&variant=MisleadingTitle&'))
      .flush(ok(paged([riBenchResultScrubbed({ passed: false })], 1)));
    await p.render();
    expect(p.q('ri-brun-progress')!.textContent).toContain('40 of 322');
    expect(p.q('ri-brun-main')!.textContent).toContain('still running');
    expect(p.q('ri-brun-case-901')!.textContent).toContain('f01');
  });

  it('a queued run has no metrics yet (its own sentence, not zeros)', async () => {
    await open();
    p.http
      .expectOne(RUN)
      .flush(
        ok(riBenchRun({ status: 'Running', metrics: {}, casesScored: 0, exitCriteriaMet: false })),
      );
    p.http.expectOne(RESULTS()).flush(ok(paged([])));
    await p.render();
    expect(p.el().textContent).toContain('No metrics yet');
    expect(p.q('ri-brun-metrics')).toBeNull();
  });

  it('pass / variant filters go to the route as flat parameters; paging', async () => {
    await open();
    p.http.expectOne(RUN).flush(ok(riBenchRun()));
    p.http.expectOne(RESULTS()).flush(ok(paged([riBenchResultScrubbed()], 120, 1, 50)));
    await p.render();
    typeInto(p.q('ri-brun-passed'), 'false');
    await p.render();
    p.http
      .expectOne(RESULTS('passed=false&'))
      .flush(ok(paged([riBenchResultScrubbed({ passed: false })], 120)));
    await p.render();
    typeInto(p.q('ri-brun-variant'), 'MisleadingTitle');
    await p.render();
    p.http
      .expectOne(RESULTS('passed=false&variant=MisleadingTitle&'))
      .flush(ok(paged([riBenchResultScrubbed()], 120)));
    await p.render();
    p.q('ri-brun-next')!.click();
    p.http
      .expectOne(RESULTS('passed=false&variant=MisleadingTitle&', 2))
      .flush(ok(paged([], 120, 2)));
    await p.render();
  });

  it('LEAK CHECK: without intel.admin the case question / expectation / detail never render — "admin only"', async () => {
    await open();
    p.http.expectOne(RUN).flush(ok(riBenchRun()));
    // Even a response that (wrongly) carried sealed material is scrubbed before render.
    p.http
      .expectOne(RESULTS())
      .flush(ok(paged([riBenchResult(), riBenchResultScrubbed({ id: 902 })])));
    await p.render();
    expect(p.q('ri-brun-sealed-note')).not.toBeNull();
    expect(p.el().textContent).not.toContain('SEALED-CASE-QUESTION');
    expect(p.el().textContent).not.toContain('T19');
    expect(
      p.q('ri-brun-case-901')!.querySelector('[data-testid="ri-brun-admin-only"]'),
    ).not.toBeNull();
    expect(p.q('ri-brun-detail-901')).toBeNull();
  });

  it('intel.admin sees the sealed details (question as untrusted text, failures, expectation)', async () => {
    await open(['intel.read', 'intel.admin']);
    p.http.expectOne(RUN).flush(ok(riBenchRun()));
    p.http.expectOne(RESULTS()).flush(
      ok(
        paged([
          riBenchResult({
            passed: false,
            failures: ['harness: said differentiate, registered nothing'],
          }),
        ]),
      ),
    );
    await p.render();
    const d = p.q('ri-brun-detail-901')!;
    expect(d.querySelector('[data-testid="ri-untrusted"]')!.textContent).toContain(
      'SEALED-CASE-QUESTION',
    );
    expect(d.textContent).toContain('harness: said differentiate');
    expect(d.textContent).toContain('T19');
    expect(p.q('ri-brun-sealed-note')).toBeNull();
  });

  it('a missing run reads as not found and its results are not asked twice; a bad id calls nothing', async () => {
    await open();
    p.http.expectOne(RUN).flush(refused('Benchmark run not found.', '-14'));
    p.http.expectOne(RESULTS()).flush(refused('Benchmark run not found.', '-14'));
    await p.render();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
    TestBed.resetTestingModule();
    await open(['intel.read'], '/ri/benchmark/runs/x');
    await p.render();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
  });
});
