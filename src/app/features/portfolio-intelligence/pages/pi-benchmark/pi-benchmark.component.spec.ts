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
    (t.q('pi-bm-new') as HTMLButtonElement).click();
    await t.render();
    expect(t.q('pi-bm-mode')).not.toBeNull();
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
    expect(post.request.body).toMatchObject({ mode: 'realModel', mandateId: 44, label: null });
    // Contract §13: one key per opening of the confirmation — a retry (a lost answer) reuses it, a new opening does not.
    const key = post.request.body.idempotencyKey;
    expect(key).toMatch(/^console:pi:benchmark-run:/);
    post.flush({ data: null, status: false, message: 'in progress', responseCode: '-409' });
    expect(c.dialogError()).toBe('Changed since you read it — reload. (in progress)');
    c.start();
    const again = t.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${PI_URL}/benchmark/runs`,
    );
    expect(again.request.body.idempotencyKey).toBe(key);
    again.flush(ok(32, 'Benchmark run queued.'));
    t.http.expectOne((r) => r.url.startsWith(`${PI_URL}/benchmark/runs?`)).flush(ok(paged([])));
    await t.render();
    expect(t.q('pi-bm-notice')!.textContent).toContain('Benchmark run queued.');
  });

  it('KPIs carry denominators; a run without a pass rate is "not scored", never "below"; the mandate is a link', async () => {
    s = setupPi(PiBenchmarkPageComponent, { permissions: ['portfolio.read'] });
    s.http
      .expectOne(`${PI_URL}/benchmark/suite`)
      .flush(ok(piBenchmarkSuite({ needsReplenishing: true })));
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/benchmark/runs`))
      .flush(
        ok(
          paged(
            [
              piBenchmarkRun(),
              piBenchmarkRun({ id: 32, status: 'Running', metrics: null, completedAtUtc: null }),
            ],
            41,
          ),
        ),
      );
    await s.render();
    expect(s.q('pi-bm-kpi-cases')!.textContent).toContain('13 of 13');
    expect(s.q('pi-bm-replenish')!.textContent).toContain('Needs replenishing');
    expect(s.q('pi-bm-rate-31')!.textContent).toContain('92.3 %');
    expect(s.q('pi-bm-rate-32')!.textContent).toContain('Not scored');
    expect(s.q('pi-bm-rate-32')!.textContent).not.toContain('below');
    expect(s.q('pi-bm-run-31')!.textContent).toContain('mandate #44');
    expect(s.q('pi-bm-run-32')!.textContent).toContain('not finished');
    expect(s.q('pi-bm-pager')!.textContent).toContain('Showing 1–2 of 41');
  });
});
