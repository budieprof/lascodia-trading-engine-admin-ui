import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiShellComponent } from './mi-shell.component';
import { MI_URL, miStatus, miStatusBreaker, miStatusOff } from '../../testing/market-fixtures';

describe('MiShellComponent (SX-2)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiShellComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('owns the h1, the five tabs and the effective chip: recording when all three switches are on', async () => {
    s = setupPi(MiShellComponent, { permissions: ['smx.read'] });
    s.http.expectOne(`${MI_URL}/status`).flush(ok(miStatus()));
    await s.render();
    expect(s.el.querySelector('h1')!.textContent).toContain('Market intelligence');
    for (const t of ['overview', 'records', 'classifiers', 'declines', 'comparisons'])
      expect(s.q('mi-tab-' + t), t).not.toBeNull();
    expect(s.q('mi-tab-records')!.textContent).toContain('Regime history');
    expect(s.q('mi-effective')!.textContent).toContain('Recording');
    expect(s.q('mi-breaker')).toBeNull();
  });

  it('switched off names the switches; the breaker gets its own chip', async () => {
    s = setupPi(MiShellComponent, { permissions: ['smx.read'] });
    s.http.expectOne(`${MI_URL}/status`).flush(ok(miStatusOff({ captureBreakerOpen: true })));
    await s.render();
    expect(s.q('mi-effective')!.textContent).toContain(
      'Switched off by an operator (organisation, platform, capture)',
    );
    expect(s.q('mi-breaker')!.textContent).toContain('Capture breaker open');
    void miStatusBreaker;
  });

  it('a failed status read is "switch state unknown" and the pages still load; HTTP 403 names smx.read', async () => {
    s = setupPi(MiShellComponent, { permissions: ['smx.read'] });
    s.http.expectOne(`${MI_URL}/status`).flush(refused('boom', '-11'));
    await s.render();
    expect(s.q('mi-effective')!.textContent).toContain('Switch state unknown');
    expect(s.q('mi-tab-overview')).not.toBeNull();
    teardown(s);
    s = setupPi(MiShellComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne(`${MI_URL}/status`)
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await s.render();
    expect(s.el.textContent).toContain('smx.read');
  });
});
