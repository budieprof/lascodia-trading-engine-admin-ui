import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiBenchmarkPageComponent } from './pi-benchmark.component';
import { PI_URL, ok, paged } from '../../testing/pi-fixtures';
import { piBenchmarkRun, piBenchmarkSuite } from '../../testing/pi-investigate-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiBenchmarkPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiBenchmarkPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function open(permissions: string[]) {
    s = setupPi(PiBenchmarkPageComponent, { permissions });
    s.http.expectOne(`${PI_URL}/benchmark/suite`).flush(ok(piBenchmarkSuite()));
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/benchmark/runs`))
      .flush(ok(paged([piBenchmarkRun()])));
    return s;
  }

  it('suite with denominators, RI-10 cases blocked, the bar labelled a plan default', async () => {
    const t = open(['portfolio.read']);
    await t.render();
    expect(t.q('pi-bm-suite')!.textContent).toContain('13 / 13');
    expect(t.q('pi-bm-ri10')!.textContent).toContain('scored: no');
    expect(t.el.textContent).toContain('plan default');
    expect(t.q('pi-bm-new')).toBeNull();
  });

  it('a real-model run needs portfolio.admin, a mandate and the typed word', async () => {
    const t = open(['portfolio.read', 'portfolio.admin']);
    await t.render();
    const c = t.fixture.componentInstance;
    c.mode = 'realModel';
    c.review();
    expect(c.formProblems()).toEqual(['A real-model run names the mandate it is charged to.']);
    c.mandateText = '44';
    c.review();
    expect(c.confirming()).toBe(true);
    c.start();
    t.http.expectNone(`${PI_URL}/benchmark/runs`);
    c.typed.set('RUN');
    c.start();
    const post = t.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${PI_URL}/benchmark/runs`,
    );
    expect(post.request.body).toEqual({ mode: 'realModel', mandateId: 44, label: null });
    post.flush(ok(32, 'Benchmark run queued.'));
    t.http.expectOne((r) => r.url.startsWith(`${PI_URL}/benchmark/runs?`)).flush(ok(paged([])));
    await t.render();
    expect(t.q('pi-bm-notice')!.textContent).toContain('Benchmark run queued.');
  });
});
