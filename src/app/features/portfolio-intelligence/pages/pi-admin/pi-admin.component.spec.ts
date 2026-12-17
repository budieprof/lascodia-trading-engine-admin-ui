import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAdminPageComponent } from './pi-admin.component';
import { PI_URL, ok, piStatus, refused } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const STATUS = `${PI_URL}/admin/status`;

describe('PiAdminPageComponent (portfolio.admin status)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAdminPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('shows the switch, capture, breaker, backlog and timelines — and no pause control the engine lacks', async () => {
    s = setupPi(PiAdminPageComponent, { permissions: ['portfolio.admin'] });
    expect(s.q('rs-panel-loading')).not.toBeNull();
    s.http.expectOne(STATUS).flush(ok(piStatus({ captureBreakerOpen: true, enabled: false })));
    await s.render();
    expect(s.q('pi-admin-enabled')!.textContent).toContain('Off');
    expect(s.q('pi-admin-capture')!.textContent).toContain('OPEN');
    expect(s.q('pi-admin-backlog')!.textContent).toContain('2 pending, 0 parked');
    expect(s.el.textContent).toContain('not exposed by this engine yet');
    expect(
      [...s.el.querySelectorAll('button')].some((b) => /pause|resume/i.test(b.textContent ?? '')),
    ).toBe(false);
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
