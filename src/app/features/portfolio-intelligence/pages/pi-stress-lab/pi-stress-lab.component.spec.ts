import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiStressLabPageComponent } from './pi-stress-lab.component';
import { PI_URL, ok, paged, refused, typeInto } from '../../testing/pi-fixtures';
import { piStressRun } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiStressLabPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiStressLabPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  async function open(permissions = ['portfolio.read', 'portfolio.manage']) {
    s = setupPi(PiStressLabPageComponent, { permissions, query: { comparisonId: '91' } });
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/stress-runs/list`))
      .flush(ok(paged([piStressRun()])));
    await s.render();
    return s;
  }

  it('starts a run with all seven scenarios after a confirmation, idempotent by key', async () => {
    const t = await open();
    expect(t.q('pi-stress-row-61')).not.toBeNull();
    expect(t.q('pi-stress-instruments-61')!.textContent).toContain('EURUSD H1');
    expect(t.q('pi-stress-row-61')!.textContent).toContain('portfolio-stress:61:EURUSD:H1');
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

  it('a reader sees the runs but no start form', async () => {
    const t = await open(['portfolio.read']);
    expect(t.q('pi-stress-start')).toBeNull();
    expect(t.q('pi-stress-table')).not.toBeNull();
  });

  it('validates the comparison id before anything is sent', async () => {
    const t = await open();
    typeInto(t.q('pi-stress-comparison'), 'x');
    await t.render();
    expect((t.q('pi-stress-review') as HTMLButtonElement).disabled).toBe(true);
  });
});

async function settle2(t: PiSetup<unknown>) {
  t.http
    .match((r) => r.url.startsWith(`${PI_URL}/stress-runs/list`))
    .forEach((r) => r.flush(ok(paged([]))));
  await t.render();
}
