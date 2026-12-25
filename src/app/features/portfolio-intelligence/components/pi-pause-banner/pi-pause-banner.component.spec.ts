import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiPauseBannerComponent } from './pi-pause-banner.component';
import { PI_URL, ok, piPauseStatus, refused } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const URL = `${PI_URL}/pause-status`;

describe('PiPauseBannerComponent (PI shell run-state row, GET pause-status)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiPauseBannerComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  const setup = (permissions = ['portfolio.read']) =>
    setupPi(PiPauseBannerComponent, { permissions, withActivity: true });

  it('shows nothing while running', async () => {
    s = setup();
    s.http.expectOne(URL).flush(ok(piPauseStatus()));
    await s.render();
    expect(s.q('pi-pause-banner')).toBeNull();
  });

  it('a tenant pause: since the engine time (UTC), the engine note and its read time; no Admin link without portfolio.admin', async () => {
    s = setup();
    s.http.expectOne(URL).flush(
      ok(
        piPauseStatus({
          paused: true,
          scope: 'tenant',
          tenantPaused: true,
          tenantPausedAtUtc: '2026-12-17T06:30:00Z',
        }),
      ),
    );
    await s.render();
    expect(s.q('pi-pause-banner')).not.toBeNull();
    expect(s.q('pi-pause-since')!.textContent).toContain(
      'Paused for this organisation since 17 Dec 2026, 06:30 UTC',
    );
    expect(s.q('pi-pause-note')!.textContent).toContain(
      'Capture keeps running while paused; queued work waits.',
    );
    expect(s.q('pi-pause-asof')!.textContent).toContain('as of 17 Dec 2026, 08:00 UTC');
    expect(s.q('pi-pause-admin-link')).toBeNull();
    // Never a pause / resume action in the banner.
    expect(s.el.querySelector('button')).toBeNull();
  });

  it('a platform-wide pause wins, names the organisation switch beneath it, and links Admin for portfolio.admin', async () => {
    s = setup(['portfolio.read', 'portfolio.admin']);
    s.http.expectOne(URL).flush(
      ok(
        piPauseStatus({
          paused: true,
          scope: 'global',
          globalPaused: true,
          globalPausedAtUtc: '2026-12-16T22:00:00Z',
          tenantPaused: true,
          tenantPausedAtUtc: '2026-12-17T06:30:00Z',
        }),
      ),
    );
    await s.render();
    expect(s.q('pi-pause-since')!.textContent).toContain(
      'Paused platform-wide since 16 Dec 2026, 22:00 UTC',
    );
    expect(s.q('pi-pause-chip')!.textContent).toContain('Paused platform-wide');
    expect(s.q('pi-pause-also-tenant')!.textContent).toContain(
      "organisation's own pause is on too",
    );
    expect(s.q('pi-pause-admin-link')!.getAttribute('href')).toBe('/portfolio-intelligence/admin');
  });

  it('an engine without the route (plain 404) shows nothing — a banner, not a page state', async () => {
    s = setup();
    s.http.expectOne(URL).flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-pause-banner')).toBeNull();
    expect(s.el.textContent!.trim()).toBe('');
  });

  it('re-reads on admin.paused / admin.resumed, not on other pushes', async () => {
    s = setup();
    s.http.expectOne(URL).flush(ok(piPauseStatus()));
    await s.render();
    s.activity.tickles.next({
      views: ['admin'],
      cause: 'push',
      event: { kind: 'timeline.built' },
    });
    s.http.expectNone(URL);
    s.activity.tickles.next({ views: ['admin'], cause: 'push', event: { kind: 'admin.paused' } });
    s.http.expectOne(URL).flush(
      ok(
        piPauseStatus({
          paused: true,
          scope: 'tenant',
          tenantPaused: true,
          tenantPausedAtUtc: null,
        }),
      ),
    );
    await s.render();
    expect(s.q('pi-pause-since')!.textContent).toContain(
      'Paused for this organisation (since: not recorded)',
    );
    s.activity.tickles.next({ views: ['admin'], cause: 'push', event: { kind: 'admin.resumed' } });
    s.http.expectOne(URL).flush(ok(piPauseStatus()));
    await s.render();
    expect(s.q('pi-pause-banner')).toBeNull();
  });

  it('a failed re-read keeps the banner shown; a refusal clears it', async () => {
    s = setup();
    s.http
      .expectOne(URL)
      .flush(ok(piPauseStatus({ paused: true, scope: 'tenant', tenantPaused: true })));
    await s.render();
    s.activity.tickles.next({ views: ['admin'], cause: 'poll' });
    s.http.expectOne(URL).flush(null, { status: 500, statusText: 'Server Error' });
    await s.render();
    expect(s.q('pi-pause-banner')).not.toBeNull();
    s.activity.tickles.next({ views: ['admin'], cause: 'poll' });
    s.http.expectOne(URL).flush(refused('no', '-403'));
    await s.render();
    expect(s.q('pi-pause-banner')).toBeNull();
  });
});
