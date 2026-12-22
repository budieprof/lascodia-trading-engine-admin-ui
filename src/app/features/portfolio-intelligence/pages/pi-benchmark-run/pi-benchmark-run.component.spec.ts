import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiBenchmarkRunPageComponent } from './pi-benchmark-run.component';
import { PI_URL, ok, paged } from '../../testing/pi-fixtures';
import { piBenchmarkRun, piCaseResult } from '../../testing/pi-investigate-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const isResults = (r: { url: string }) => r.url.startsWith(`${PI_URL}/benchmark/runs/31/results`);

describe('PiBenchmarkRunPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiBenchmarkRunPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function open(run = piBenchmarkRun()) {
    s = setupPi(PiBenchmarkRunPageComponent, { params: { id: String(run.id) } });
    s.http.expectOne(`${PI_URL}/benchmark/runs/${run.id}`).flush(ok(run));
    return s;
  }

  it('pass rate against the plan-default bar, scores with denominators, families as filters of the cases', async () => {
    const t = open();
    await t.render();
    t.http.expectOne(isResults).flush(ok(paged([piCaseResult()])));
    await t.render();
    expect(t.q('pi-bmr-passrate')!.textContent).toContain('92.3 %');
    expect(t.q('pi-bmr-bar')!.textContent).toContain('At or above the bar');
    expect(t.q('pi-bmr-scored')!.textContent).toContain('26 / 28');
    expect(t.q('pi-bmr-family-commission-from-memory')!.textContent).toContain('4 / 5');
    expect(t.q('pi-bmr-blocked')!.textContent).toContain('scoped-stop-reopen');
    expect(t.el.textContent).toContain('plan default');
    (t.q('pi-bmr-family-joint-losses') as HTMLButtonElement).click();
    const req = t.http.expectOne(isResults);
    expect(req.request.url).toContain('family=joint-losses');
    req.flush(ok(paged([])));
  });

  it('a run without scores: "not scored", never "below"; a missing count is "not recorded"', async () => {
    const t = open(piBenchmarkRun({ status: 'Running', metrics: null, completedAtUtc: null }));
    await t.render();
    t.http.expectOne(isResults).flush(ok(paged([])));
    await t.render();
    expect(t.q('pi-bmr-passrate')!.textContent).toContain('not scored');
    expect(t.q('pi-bmr-bar')!.textContent).toContain('Not scored');
    expect(t.el.textContent).not.toContain('Below the bar');
    expect(t.el.textContent).toContain('Scores appear when the run ends.');
    expect(t.el.textContent).toContain('not recorded');
  });

  it('Refresh re-reads the run and its cases', async () => {
    const t = open();
    await t.render();
    t.http.expectOne(isResults).flush(ok(paged([])));
    await t.render();
    t.fixture.componentInstance.refresh();
    t.http.expectOne(`${PI_URL}/benchmark/runs/31`).flush(ok(piBenchmarkRun()));
    t.http.expectOne(isResults).flush(ok(paged([])));
  });

  it('an id that is not a number reads hidden-or-missing with no engine call', async () => {
    s = setupPi(PiBenchmarkRunPageComponent, { params: { id: 'x' } });
    await s.render();
    expect(s.q('pi-bmr-invalid')!.textContent).toContain('“x” is not a benchmark run id.');
  });
});
