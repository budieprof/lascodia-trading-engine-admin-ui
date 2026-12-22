import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiBenchmarkResultsComponent } from './pi-benchmark-results.component';
import { PI_URL, ok, paged } from '../../testing/pi-fixtures';
import { piCaseResult, piSealedCaseResult } from '../../testing/pi-investigate-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiBenchmarkResultsComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiBenchmarkResultsComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('lists the failed cases first; inputs only when inputsVisible; absent expectation is "not shown"', async () => {
    s = setupPi(PiBenchmarkResultsComponent, { inputs: { runId: 31 } });
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/benchmark/runs/31/results`));
    expect(req.request.url).toContain('passed=false');
    req.flush(ok(paged([piCaseResult(), piSealedCaseResult()])));
    await s.render();
    const retired = 'commission-from-memory/one-fact-2';
    const sealed = 'renamed-duplicate/base';
    expect(s.q('pi-bmc-expected-' + retired)!.textContent).toContain('answer-from-memory');
    expect(s.q('pi-bmc-expected-' + sealed)!.textContent).toContain('not shown to this viewer');
    expect(s.q('pi-bmc-case-' + sealed)!.textContent).toContain('Provisional: not shown');
    // The failures and inputs open in the side panel / drawer.
    (s.q('pi-bmc-case-' + retired) as HTMLElement).click();
    await s.render();
    expect(s.q('pi-bmc-failures-' + retired)!.textContent).toContain('chose commission');
    expect(s.q('pi-bmc-inputs-' + retired)!.textContent).toContain('prior commission #12');
    (s.q('pi-bmc-case-' + sealed) as HTMLElement).click();
    await s.render();
    expect(s.q('pi-bmc-inputs-' + sealed)).toBeNull();
    expect(s.q('pi-bmc-sealed-' + sealed)!.textContent).toContain('never shown here');
  });

  it('filters by family and variant go to the engine', async () => {
    s = setupPi(PiBenchmarkResultsComponent, { inputs: { runId: 31 } });
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/benchmark/runs/31/results`))
      .flush(ok(paged([])));
    await s.render();
    const c = s.fixture.componentInstance;
    c.passed = '';
    c.family = 'renamed-duplicate';
    c.variant = 'PortfolioBase';
    c.apply();
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/benchmark/runs/31/results`));
    expect(req.request.url).not.toContain('passed=');
    expect(req.request.url).toContain('family=renamed-duplicate');
    expect(req.request.url).toContain('variant=PortfolioBase');
    req.flush(ok(paged([])));
  });

  it('the family filter picks from the families the run scored; a family bar filters to it', async () => {
    s = setupPi(PiBenchmarkResultsComponent, {
      inputs: { runId: 31, families: ['commission-from-memory', 'joint-losses'] },
    });
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/benchmark/runs/31/results`))
      .flush(ok(paged([])));
    await s.render();
    const sel = s.q('pi-bmc-family') as HTMLSelectElement;
    expect(sel.tagName).toBe('SELECT');
    expect(sel.textContent).toContain('Commission from memory');
    s.fixture.componentInstance.showFamily('joint-losses');
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/benchmark/runs/31/results`));
    expect(req.request.url).toContain('family=joint-losses');
    expect(req.request.url).not.toContain('passed=');
    req.flush(ok(paged([])));
  });
});
