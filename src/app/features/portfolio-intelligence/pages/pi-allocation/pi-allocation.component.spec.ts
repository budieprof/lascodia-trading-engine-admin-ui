import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAllocationPageComponent } from './pi-allocation.component';
import { PI_URL, ok, refused, typeInto, paged } from '../../testing/pi-fixtures';
import { piAllocation } from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const AL = `${PI_URL}/accounts/7/allocation`;

describe('PiAllocationPageComponent (PI-6 per-account allocation)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAllocationPageComponent> | null = null;
  afterEach(() => {
    // feat/ri 16180fd31: the embedded propose-time refusals read GET applications/refusals (answered empty unless asserted)
    for (const r of s?.http.match((x) => x.url.includes('/applications/refusals')) ?? [])
      r.flush(ok(paged([])));
    teardown(s);
    s = null;
  });

  it('multipliers never above 1.0, the claim against capacity, the live change in effect; no revert without portfolio.admin', async () => {
    s = setupPi(PiAllocationPageComponent, { permissions: ['portfolio.read', 'portfolio.manage'] });
    s.http.expectOne(AL).flush(ok(piAllocation()));
    await s.render();
    // The live state is a labelled banner in words, not a pill.
    expect(s.q('pi-live-state')!.textContent).toContain('Live account: a change is in effect');
    expect(s.q('pi-al-live')!.textContent).toContain('Application #');
    expect(s.q('pi-al-claim')!.textContent).toContain('0.8667 of 1.0000');
    expect(s.q('pi-al-ov-31')!.textContent).toContain('× 0.6');
    expect(s.q('pi-al-revert')).toBeNull();
  });

  it('a multiplier outside [0, 1] is flagged as a broken invariant; a suspended expansion is shown', async () => {
    s = setupPi(PiAllocationPageComponent, { permissions: ['portfolio.read'] });
    s.http.expectOne(AL).flush(
      ok(
        piAllocation({
          overlay: [
            {
              strategyId: 31,
              memberKey: 'm',
              lotMultiplier: 1.2,
              applicationId: 81,
              stateVersion: 5,
              effectiveFromUtc: '2026-12-22T09:00:00Z',
            },
          ],
          expansionSuspendedAtUtc: '2026-12-22T10:00:00Z',
          expansionSuspendedReason: 'out-of-bounds revert',
        }),
      ),
    );
    await s.render();
    expect(s.q('pi-al-ov-31')!.textContent).toContain('engine invariant is broken');
    expect(s.q('pi-al-suspended')!.textContent).toContain('out-of-bounds revert');
  });

  it('portfolio.admin reverts with a reason and REVERT, the dialog key and the version read; a -409 stays in the dialog and the page re-reads', async () => {
    s = setupPi(PiAllocationPageComponent, { permissions: ['portfolio.read', 'portfolio.admin'] });
    s.http.expectOne(AL).flush(ok(piAllocation()));
    await s.render();
    s.q('pi-al-revert')!.click();
    await s.render();
    expect(s.q('rs-reason-cancel')!.hasAttribute('data-autofocus')).toBe(true);
    expect(s.el.ownerDocument.body.textContent).not.toContain('Type REVERT to confirm.');
    typeInto(s.q('rs-reason'), 'Back out the change');
    typeInto(s.q('typed-confirm'), 'REVERT');
    await s.render();
    (s.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s.render();
    const post = s.http.expectOne((r) => r.method === 'POST' && r.url === `${AL}/revert`);
    expect(post.request.body).toMatchObject({ reason: 'Back out the change', expectedVersion: 5 });
    expect(post.request.body.idempotencyKey).toMatch(/^console:pi:revert:/);
    const key = post.request.body.idempotencyKey;
    post.flush(refused('No Portfolio Intelligence change is in effect on this account.', '-409'));
    await s.render();
    s.http.expectOne(AL).flush(ok(piAllocation({ activeApplicationId: null, version: 6 })));
    await s.render();
    expect(s.el.ownerDocument.body.textContent).toContain(
      'Changed since you read it — reload. (No Portfolio Intelligence change is in effect on this account.)',
    );
    // A retry of the same confirmation reuses its key and the version it opened with.
    (s.q('rs-reason-confirm') as HTMLButtonElement).click();
    const retry = s.http.expectOne((r) => r.method === 'POST' && r.url === `${AL}/revert`);
    expect(retry.request.body.idempotencyKey).toBe(key);
    expect(retry.request.body.expectedVersion).toBe(5);
    retry.flush(refused('no', '-11'));
  });

  it('the claim with its capacity and share, baseline members visible, members as strategy links, refusals in their own section', async () => {
    s = setupPi(PiAllocationPageComponent, { permissions: ['portfolio.read'] });
    s.http.expectOne(AL).flush(ok(piAllocation()));
    await s.render();
    expect(s.q('pi-al-claim')!.textContent).toContain('0.8667 of 1.0000 capacity (86.7 %)');
    expect(s.q('pi-al-ov-31')!.querySelector('a[href="/strategies/31"]')).not.toBeNull();
    expect(s.q('pi-al-member-32')!.textContent).toContain('gbpusd-carry');
    expect(s.q('pi-al-member-32')!.querySelector('a[href="/strategies/32"]')).not.toBeNull();
    expect(s.q('pi-proposal-refusals')!.textContent).toContain('Refused at proposal');
  });

  it('nothing in effect: no live banner, said in words; a plain 404 is "not available yet"', async () => {
    s = setupPi(PiAllocationPageComponent, { permissions: ['portfolio.read', 'portfolio.admin'] });
    s.http.expectOne(AL).flush(ok(piAllocation({ activeApplicationId: null, overlay: [] })));
    await s.render();
    expect(s.q('pi-live-state')).toBeNull();
    expect(s.q('pi-al-no-live')!.textContent).toContain(
      'No change of Portfolio Intelligence is in effect',
    );
    expect(s.q('pi-al-revert')).toBeNull();
    for (const r of s.http.match((x) => x.url.includes('/applications/refusals')))
      r.flush(ok(paged([])));
    teardown(s);
    s = setupPi(PiAllocationPageComponent, { permissions: ['portfolio.read'] });
    s.http.expectOne(AL).flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-al-unavailable')!.textContent).toContain('governed application (PI-6)');
  });
});
