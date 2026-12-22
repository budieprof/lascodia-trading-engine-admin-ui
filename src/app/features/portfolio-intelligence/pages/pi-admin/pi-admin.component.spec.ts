import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { signal } from '@angular/core';
import type { TestRequest } from '@angular/common/http/testing';

import { AuthService } from '@core/auth/auth.service';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAdminPageComponent } from './pi-admin.component';
import { PI_URL, ok, piStatus, refused, typeInto } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const STATUS = `${PI_URL}/admin/status`;

/** A portfolio.admin acting in another organisation than House (tenant 5). */
const notHouse = {
  provide: AuthService,
  useValue: {
    hasPermission: () => true,
    hasAnyPermission: () => true,
    activeTenant: signal({ id: 5, slug: 'acme', name: 'Acme', kind: 'Standard' }).asReadonly(),
    permissions: signal(['portfolio.admin']).asReadonly(),
  },
};

describe('PiAdminPageComponent (portfolio.admin: status and kill switch)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAdminPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  async function openWith(status = piStatus({ paused: false, globalPaused: false }), extra = {}) {
    s = setupPi(PiAdminPageComponent, { permissions: ['portfolio.admin'], ...extra });
    s.http.expectOne(STATUS).flush(ok(status));
    await s.render();
  }

  it('shows the switch, capture, breaker, backlog and timelines', async () => {
    s = setupPi(PiAdminPageComponent, { permissions: ['portfolio.admin'] });
    expect(s.q('rs-panel-loading')).not.toBeNull();
    s.http.expectOne(STATUS).flush(ok(piStatus({ captureBreakerOpen: true, enabled: false })));
    await s.render();
    expect(s.q('pi-admin-enabled')!.textContent).toContain('Off');
    expect(s.q('pi-admin-capture')!.textContent).toContain('OPEN');
    expect(s.q('pi-admin-backlog')!.textContent).toContain('2 pending, 0 parked');
  });

  it('an engine without the switch (no paused state) says "not available yet" and offers no control', async () => {
    await openWith(piStatus());
    expect(s!.q('pi-admin-pause-unavailable')!.textContent).toContain('Not available yet');
    expect(s!.q('pi-admin-tenant-toggle')).toBeNull();
    expect(s!.q('pi-admin-global-toggle')).toBeNull();
  });

  it('pausing the organisation needs a reason AND the typed word; the body names the scope', async () => {
    await openWith();
    expect(s!.q('pi-admin-tenant-paused')!.textContent).toContain('Running');
    s!.q('pi-admin-tenant-toggle')!.click();
    await s!.render();
    s!.http.expectNone(`${PI_URL}/admin/pause`);
    typeInto(s!.q('rs-reason'), 'Investigating a bad reconciliation');
    await s!.render();
    const confirm = s!.q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    typeInto(s!.q('typed-confirm'), 'pause');
    await s!.render();
    expect(confirm.disabled).toBe(true); // exact word only
    typeInto(s!.q('typed-confirm'), 'PAUSE');
    await s!.render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await s!.render();
    const req = s!.http.expectOne(`${PI_URL}/admin/pause`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      scope: 'tenant',
      reason: 'Investigating a bad reconciliation',
    });
    req.flush(
      ok(piStatus({ paused: true, pausedReason: 'Investigating a bad reconciliation' }), 'Paused.'),
    );
    await s!.render();
    s!.http
      .expectOne(STATUS)
      .flush(ok(piStatus({ paused: true, pausedReason: 'Investigating a bad reconciliation' })));
    await s!.render();
    expect(s!.q('pi-admin-notice')!.textContent).toContain('Paused.');
    expect(s!.q('pi-admin-tenant-paused')!.textContent).toContain('PAUSED');
    expect(s!.q('pi-admin-tenant-toggle')!.textContent).toContain('Resume this organisation');
  });

  it('resuming needs the word RESUME and posts to admin/resume', async () => {
    await openWith(piStatus({ paused: true, pausedReason: 'x', globalPaused: false }));
    s!.q('pi-admin-tenant-toggle')!.click();
    await s!.render();
    expect(s!.el.textContent).toContain('Type RESUME to confirm');
    typeInto(s!.q('rs-reason'), 'Reconciliation fixed');
    typeInto(s!.q('typed-confirm'), 'RESUME');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s!.render();
    const req = s!.http.expectOne(`${PI_URL}/admin/resume`);
    expect(req.request.body).toEqual({ scope: 'tenant', reason: 'Reconciliation fixed' });
    req.flush(ok(piStatus({ paused: false })));
    await s!.render();
    s!.http.expectOne(STATUS).flush(ok(piStatus({ paused: false })));
    await s!.render();
    expect(s!.q('pi-admin-notice')!.textContent).toContain('Resumed.');
  });

  it('platform-wide is offered in House only', async () => {
    await openWith();
    expect(s!.q('pi-admin-global-toggle')).not.toBeNull();
    s!.q('pi-admin-global-toggle')!.click();
    await s!.render();
    typeInto(s!.q('rs-reason'), 'Platform incident 42');
    typeInto(s!.q('typed-confirm'), 'PAUSE');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s!.render();
    s!.http
      .expectOne(`${PI_URL}/admin/pause`)
      .flush(refused('Only House may pause platform-wide.', '-403'), {
        status: 403,
        statusText: 'Forbidden',
      });
    await s!.render();
    expect(s!.q('rs-reason-error')!.textContent).toContain('Only House');
    expect(s!.q('rs-reason-dialog')).not.toBeNull();
    teardown(s);
    s = null;
    await openWith(piStatus({ paused: false, globalPaused: false }), { providers: [notHouse] });
    expect(s!.q('pi-admin-tenant-toggle')).not.toBeNull();
    expect(s!.q('pi-admin-global-toggle')).toBeNull();
    // the platform-wide STATE is shown to every organisation (read-only outside House)
    expect(s!.q('pi-admin-global-paused')!.textContent).toContain('operated from House');
  });

  it('the EFFECTIVE state: a platform-wide pause is shown to every organisation and never as "running"', async () => {
    // engine contract: `paused` is this organisation's own switch only; `pause` carries the effective state
    await openWith(
      piStatus({
        paused: false,
        globalPaused: true,
        globalPausedReason: 'Platform drill',
        pause: {
          paused: true,
          scope: 'global',
          tenantPaused: false,
          tenantReason: null,
          tenantPausedBy: null,
          tenantPausedAtUtc: null,
          globalPaused: true,
          globalReason: 'Platform drill',
          globalChangedBy: 'person:1',
          globalChangedAtUtc: '2026-12-22T09:00:00Z',
        },
      }),
      { providers: [notHouse] },
    );
    const eff = s!.q('pi-admin-effective')!;
    expect(eff.textContent).toContain('PAUSED platform-wide');
    expect(eff.textContent).toContain('Platform drill');
    expect(eff.className).toContain('bad');
    expect(s!.q('pi-admin-tenant-paused')!.textContent).toContain('Running');
    expect(s!.q('pi-admin-global-paused')!.textContent).toContain('PAUSED for every organisation');
    expect(s!.q('pi-admin-global-note')!.textContent).toContain('stays stopped');
    expect(s!.q('pi-admin-global-toggle')).toBeNull();
    // who and when of the platform-wide pause (brief A3), and the effective state in the title chip
    const kill = s!.q('pi-admin-kill')!.textContent!;
    expect(kill).toContain('person:1');
    expect(kill).toContain('2026-12-22 09:00 UTC');
    expect(s!.el.querySelector('.status')!.textContent).toContain('Paused platform-wide');
    teardown(s);
    s = null;
    // the same without `pause` (older payload): derived as paused OR globalPaused
    await openWith(piStatus({ paused: false, globalPaused: true }), { providers: [notHouse] });
    expect(s!.q('pi-admin-effective')!.textContent).toContain('PAUSED platform-wide');
    teardown(s);
    s = null;
    await openWith(piStatus({ paused: true, globalPaused: false, pausedReason: 'Org incident' }));
    expect(s!.q('pi-admin-effective')!.textContent).toContain('PAUSED for this organisation');
    teardown(s);
    s = null;
    await openWith();
    expect(s!.q('pi-admin-effective')!.textContent).toContain('Running');
  });

  for (const [how, flush] of [
    [
      'an envelope',
      (r: TestRequest) =>
        r.flush(
          refused('The switch changed at the same time; read admin/status and retry.', '-409'),
        ),
    ],
    [
      'HTTP 409',
      (r: TestRequest) =>
        r.flush(
          refused('The switch changed at the same time; read admin/status and retry.', '-409'),
          { status: 409, statusText: 'Conflict' },
        ),
    ],
  ] as const) {
    it(`a concurrent change (-409 as ${how}) closes the dialog, says so and re-reads the switch`, async () => {
      await openWith();
      s!.q('pi-admin-tenant-toggle')!.click();
      await s!.render();
      typeInto(s!.q('rs-reason'), 'Org incident');
      typeInto(s!.q('typed-confirm'), 'PAUSE');
      await s!.render();
      (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
      await s!.render();
      flush(s!.http.expectOne(`${PI_URL}/admin/pause`));
      await s!.render();
      expect(s!.q('rs-reason-dialog')).toBeNull();
      expect(s!.q('pi-admin-notice')!.textContent).toContain('changed at the same time');
      s!.http.expectOne(STATUS).flush(ok(piStatus({ paused: true, pausedReason: 'someone else' })));
      await s!.render();
      expect(s!.q('pi-admin-tenant-paused')!.textContent).toContain('PAUSED');
    });
  }

  it('-403 for platform-wide outside House (envelope) stays in the dialog with the engine’s words', async () => {
    await openWith();
    s!.q('pi-admin-global-toggle')!.click();
    await s!.render();
    typeInto(s!.q('rs-reason'), 'Platform incident 42');
    typeInto(s!.q('typed-confirm'), 'PAUSE');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s!.render();
    s!.http
      .expectOne(`${PI_URL}/admin/pause`)
      .flush(refused('The platform-wide pause is operated from House.', '-403'));
    await s!.render();
    expect(s!.q('rs-reason-error')!.textContent).toContain('operated from House');
    expect(s!.q('rs-reason-dialog')).not.toBeNull();
  });

  it('a write answering a plain 404 means the route is not served: not available yet, nothing changed', async () => {
    await openWith();
    s!.q('pi-admin-tenant-toggle')!.click();
    await s!.render();
    typeInto(s!.q('rs-reason'), 'Trying the switch');
    typeInto(s!.q('typed-confirm'), 'PAUSE');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s!.render();
    s!.http
      .expectOne(`${PI_URL}/admin/pause`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await s!.render();
    expect(s!.q('rs-reason-dialog')).toBeNull();
    expect(s!.q('pi-admin-notice')!.textContent).toContain('nothing was changed');
    expect(s!.q('pi-admin-pause-unavailable')).not.toBeNull();
  });

  it('a -202-approval is pending, not a failure', async () => {
    await openWith();
    s!.q('pi-admin-tenant-toggle')!.click();
    await s!.render();
    typeInto(s!.q('rs-reason'), 'Needs a second admin');
    typeInto(s!.q('typed-confirm'), 'PAUSE');
    await s!.render();
    (s!.q('rs-reason-confirm') as HTMLButtonElement).click();
    await s!.render();
    s!.http
      .expectOne(`${PI_URL}/admin/pause`)
      .flush(refused('Sent for approval.', '-202-approval'));
    await s!.render();
    expect(s!.q('pi-admin-notice')!.textContent).toContain('Sent for approval');
    expect(s!.q('rs-reason-dialog')).toBeNull();
  });

  it('an admin.paused push re-reads the status', async () => {
    s = setupPi(PiAdminPageComponent, { permissions: ['portfolio.admin'], withActivity: true });
    s.http.expectOne(STATUS).flush(ok(piStatus({ paused: false })));
    await s.render();
    s.activity.tickles.next({ views: ['admin'], cause: 'push', event: { kind: 'admin.paused' } });
    s.http.expectOne(STATUS).flush(ok(piStatus({ paused: true })));
    await s.render();
    expect(s.q('pi-admin-tenant-paused')!.textContent).toContain('PAUSED');
  });

  it('forbidden and disabled are distinct', async () => {
    s = setupPi(PiAdminPageComponent, { permissions: ['portfolio.admin'] });
    s.http.expectOne(STATUS).flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await s.render();
    expect(s.q('rs-panel-forbidden')).not.toBeNull();
    teardown(s);
    s = setupPi(PiAdminPageComponent, { permissions: ['portfolio.admin'] });
    s.http
      .expectOne(STATUS)
      .flush(refused('off', '-503'), { status: 503, statusText: 'Unavailable' });
    await s.render();
    expect(s.q('rs-panel-disabled')).not.toBeNull();
  });
});
