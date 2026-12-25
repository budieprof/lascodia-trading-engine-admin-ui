import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiApplicationPageComponent } from './pi-application.component';
import { PI_URL, ok, typeInto } from '../../testing/pi-fixtures';
import {
  APPLY_REFUSAL,
  piApplication,
  piAttempt,
  piRefusedApplication,
} from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const A = `${PI_URL}/applications/81`;

describe('PiApplicationPageComponent (PI-6 governed application)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiApplicationPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function open(permissions = ['portfolio.read']) {
    s = setupPi(PiApplicationPageComponent, { permissions, params: { id: '81' } });
  }

  it('labels the live account, shows multipliers ≤ 1.0, every recheck at apply time and the attempts', async () => {
    open();
    s!.http.expectOne(A).flush(ok(piApplication()));
    s!.http.expectOne(`${A}/attempts`).flush(ok([piAttempt()]));
    await s!.render();
    expect(s!.q('pi-app-live')!.textContent).toContain('IN EFFECT');
    expect(s!.q('pi-app-member-31')!.textContent).toContain('× 0.6');
    expect(s!.q('pi-app-member-31')!.textContent).toContain('reduce');
    expect(s!.q('pi-app-eligibility')!.textContent).toContain('only weights differ');
    expect(s!.q('pi-app-recheck-costModel')!.textContent).toContain('the cost model matches');
    expect(s!.q('pi-app-attempt-1')!.textContent).toContain('Applied');
    expect(s!.q('pi-app-revoke')).toBeNull();
  });

  it('a refused attempt shows the failing recheck and its defined response', async () => {
    open();
    s!.http.expectOne(A).flush(
      ok(
        piApplication({
          status: 'Superseded',
          failureKind: 'ConcurrentCapacityClaim',
          rechecks: {
            passed: false,
            items: [
              {
                key: 'concurrent',
                statement: 'no concurrent claim',
                passed: false,
                detail: 'v5 ≠ v4',
                failureKind: 'ConcurrentCapacityClaim',
              },
            ],
            failure: 'ConcurrentCapacityClaim',
            reason: 'the allocation changed after the decision',
            response: {
              response: 'Supersede and queue a fresh comparison against the resulting portfolio',
            },
          },
        }),
      ),
    );
    s!.http.expectOne(`${A}/attempts`).flush(ok([]));
    await s!.render();
    expect(s!.q('pi-app-rechecks')!.textContent).toContain('Refused by ConcurrentCapacityClaim');
    expect(s!.q('pi-app-response')!.textContent).toContain(
      'Supersede and queue a fresh comparison',
    );
    expect(s!.q('pi-app-failure')!.textContent).toContain('ConcurrentCapacityClaim');
  });

  it('portfolio.manage revokes with a reason and REVOKE; the engine’s answer is shown', async () => {
    open(['portfolio.read', 'portfolio.manage']);
    s!.http.expectOne(A).flush(ok(piApplication()));
    s!.http.expectOne(`${A}/attempts`).flush(ok([]));
    await s!.render();
    s!.q('pi-app-revoke')!.click();
    await s!.render();
    expect(s!.el.ownerDocument.body.textContent).toContain('Affects a LIVE account');
    expect(s!.q('rs-reason-cancel')!.hasAttribute('data-autofocus')).toBe(true);
    expect(s!.el.ownerDocument.body.textContent).not.toContain('Type REVOKE to confirm.');
    typeInto(s!.q('rs-reason'), 'Objective changed; back out');
    typeInto(s!.q('typed-confirm'), 'REVOKE');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s!.render();
    const post = s!.http.expectOne((r) => r.method === 'POST' && r.url === `${A}/revoke`);
    // Contract §13: the dialog's key (once per opening) and the version the page read.
    expect(post.request.body).toMatchObject({
      reason: 'Objective changed; back out',
      expectedVersion: 2,
    });
    expect(post.request.body.idempotencyKey).toMatch(/^console:pi:revoke:/);
    post.flush(ok(true, 'Already applied: its revert is queued (safe reversion).'));
    await s!.render();
    s!.http.expectOne(A).flush(ok(piApplication()));
    s!.http.expectOne(`${A}/attempts`).flush(ok([]));
    await s!.render();
    expect(s!.q('pi-app-notice')!.textContent).toContain('its revert is queued');
  });

  it('a -409 stays in the dialog as "changed since you read it — reload" (the page re-reads); a retry reuses the key', async () => {
    open(['portfolio.read', 'portfolio.manage']);
    s!.http.expectOne(A).flush(ok(piApplication()));
    s!.http.expectOne(`${A}/attempts`).flush(ok([]));
    await s!.render();
    s!.q('pi-app-revoke')!.click();
    await s!.render();
    typeInto(s!.q('rs-reason'), 'Objective changed; back out');
    typeInto(s!.q('typed-confirm'), 'REVOKE');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    const first = s!.http.expectOne((r) => r.method === 'POST' && r.url === `${A}/revoke`);
    const key = first.request.body.idempotencyKey;
    first.flush({
      data: null,
      status: false,
      message: 'the application changed',
      responseCode: '-409',
    });
    await s!.render();
    s!.http.expectOne(A).flush(ok(piApplication({ version: 3 })));
    s!.http.expectOne(`${A}/attempts`).flush(ok([]));
    await s!.render();
    expect(s!.el.ownerDocument.body.textContent).toContain(
      'Changed since you read it — reload. (the application changed)',
    );
    expect(s!.q('rs-reason-confirm')).not.toBeNull();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    const retry = s!.http.expectOne((r) => r.method === 'POST' && r.url === `${A}/revoke`);
    expect(retry.request.body.idempotencyKey).toBe(key);
    // The retry of the SAME confirmation keeps the version it was opened with.
    expect(retry.request.body.expectedVersion).toBe(2);
    retry.flush({ data: null, status: false, message: 'no', responseCode: '-11' });
  });

  it("the claim sits beside the row's capacity with its unit (contract §9)", async () => {
    open(['portfolio.read']);
    s!.http.expectOne(A).flush(ok(piApplication({ capacity: 0.95, eligibility: null })));
    s!.http.expectOne(`${A}/attempts`).flush(ok([]));
    await s!.render();
    const claim = s!.q('pi-app-claim')!.textContent!;
    expect(claim).toContain('1.0000 → 0.8667');
    expect(claim).toContain('of 0.9500 capacity (weight)');
  });

  it('an expired application offers no revoke', async () => {
    open(['portfolio.read', 'portfolio.manage']);
    s!.http.expectOne(A).flush(ok(piApplication({ status: 'Expired' })));
    s!.http.expectOne(`${A}/attempts`).flush(ok([]));
    await s!.render();
    expect(s!.q('pi-app-revoke')).toBeNull();
  });

  it('an apply-time refusal is shown in the engine’s words on the detail and its attempt (nothing inferred from the text)', async () => {
    s = setupPi(PiApplicationPageComponent, {
      permissions: ['portfolio.read', 'portfolio.manage'],
      params: { id: '83' },
    });
    s.http.expectOne(`${PI_URL}/applications/83`).flush(ok(piRefusedApplication()));
    s.http
      .expectOne(`${PI_URL}/applications/83/attempts`)
      .flush(ok(piRefusedApplication().attemptLog));
    await s.render();
    const r = s.q('pi-app-refusal')!;
    expect(r.textContent).toContain('Refused:');
    expect(r.textContent).toContain(APPLY_REFUSAL);
    expect(r.textContent).not.toContain('source comparison');
    expect(s.q('pi-app-attempt-reason-1')!.textContent).toContain('no longer holds P3');
    expect(s.q('pi-app-revoke')).toBeNull();
  });
});
