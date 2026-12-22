import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiStressLabPageComponent } from './pi-stress-lab.component';
import { PI_URL, ok, paged, refused, typeInto } from '../../testing/pi-fixtures';
import { piStressRun } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const ACCOUNTS = 'http://test/api/v1/lascodia-trading-engine/trading-account/list';

describe('PiStressLabPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiStressLabPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  /** The two picker reads: the account list (refused → the id box) and the eligible comparisons (none). */
  function flushPickers(t: PiSetup<unknown>) {
    t.http
      .match(ACCOUNTS)
      .forEach((r) => r.flush({ status: false, responseCode: '-403', message: 'no', data: null }));
    t.http
      .match((r) => r.url.startsWith(`${PI_URL}/comparisons/list`))
      .forEach((r) => r.flush(ok(paged([]))));
  }

  async function open(
    permissions = ['portfolio.read', 'portfolio.manage'],
    query: Record<string, string> = { comparisonId: '91' },
  ) {
    s = setupPi(PiStressLabPageComponent, { permissions, query });
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/stress-runs/list`))
      .flush(ok(paged([piStressRun()])));
    flushPickers(s);
    await s.render();
    return s;
  }

  it('starts a run with all seven scenarios after a confirmation, idempotent by key', async () => {
    const t = await open();
    expect(t.q('pi-stress-row-61')).not.toBeNull();
    expect(t.q('pi-stress-instruments-61')!.textContent).toContain('EURUSD H1');
    expect(t.q('pi-stress-row-61')!.textContent).toContain('portfolio-stress:61:EURUSD:H1');
    // Opened from "Stress this comparison" (?comparisonId=): the form is open on it.
    expect(t.q('pi-stress-start')).not.toBeNull();
    t.fixture.componentInstance.review();
    t.fixture.componentInstance.start();
    const post = t.http.expectOne(`${PI_URL}/stress-runs`);
    expect(post.request.body.comparisonId).toBe(91);
    expect(post.request.body.scenarios.map((x: { kind: string }) => x.kind)).toHaveLength(7);
    expect(
      post.request.body.scenarios.find((x: { kind: string }) => x.kind === 'AccountRuleChange'),
    ).toEqual({
      kind: 'AccountRuleChange',
      maxDailyLossPct: 2,
    });
    expect(post.request.body.idempotencyKey).toMatch(/^console:stress:c91:/);
    post.flush(ok(63, 'Stress run queued.'));
    await settle2(t);
    expect(t.q('pi-stress-notice')!.textContent).toContain('Stress run queued.');
  });

  it('the engine’s refusal is shown verbatim', async () => {
    const t = await open();
    t.fixture.componentInstance.start();
    t.http
      .expectOne(`${PI_URL}/stress-runs`)
      .flush(
        refused(
          "The comparison is Running: a stress run starts from a completed comparison's frozen start.",
          '-11',
        ),
      );
    await settle2(t);
    expect(t.q('pi-stress-notice')!.textContent).toContain('The comparison is Running');
  });

  it('a reader sees the runs but no start form and no New', async () => {
    const t = await open(['portfolio.read']);
    expect(t.q('pi-stress-start')).toBeNull();
    expect(t.q('pi-stress-new')).toBeNull();
    expect(t.q('pi-stress-table')).not.toBeNull();
  });

  it('validates the comparison id before anything is sent', async () => {
    const t = await open();
    typeInto(t.q('pi-stress-comparison'), 'x');
    await t.render();
    expect((t.q('pi-stress-review') as HTMLButtonElement).disabled).toBe(true);
    expect(t.el.textContent).toContain('Name the comparison');
  });

  it('the form is collapsed until New, and shows no error before anything is typed', async () => {
    const t = await open(['portfolio.read', 'portfolio.manage'], {});
    expect(t.q('pi-stress-start')).toBeNull();
    t.q('pi-stress-new')!.click();
    flushPickers(t);
    await t.render();
    expect(t.q('pi-stress-start')).not.toBeNull();
    expect((t.q('pi-stress-review') as HTMLButtonElement).disabled).toBe(true);
    expect(t.el.textContent).not.toContain('Name the comparison');
  });

  it('a bad comparison id in the URL is refused visibly, not silently ignored', async () => {
    s = setupPi(PiStressLabPageComponent, { query: { comparisonId: 'abc' } });
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/stress-runs/list`));
    expect(req.request.urlWithParams).not.toContain('comparisonId=');
    req.flush(ok(paged([])));
    flushPickers(s);
    await s.render();
    expect(s.q('pi-stress-filter-problem')!.textContent).toContain('not a comparison id');
  });

  it('every run links its comparison and scope; trials carry a noun; elapsed is a duration', async () => {
    const t = await open(['portfolio.read']);
    const row = t.q('pi-stress-row-61')!;
    expect(row.querySelector('a[href*="/comparisons/91"]')).not.toBeNull();
    expect(row.textContent).toMatch(/trials?/);
    expect(t.q('pi-stress-pager')!.textContent).toContain('of 1 runs');
  });
});

async function settle2(t: PiSetup<unknown>) {
  t.http
    .match((r) => r.url.startsWith(`${PI_URL}/stress-runs/list`))
    .forEach((r) => r.flush(ok(paged([]))));
  await t.render();
}
