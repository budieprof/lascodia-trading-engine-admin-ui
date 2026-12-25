import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiOverviewPageComponent } from './mi-overview.component';
import {
  MI_URL,
  MI_V2,
  miConsumers,
  miStatus,
  miStatusOff,
  miVersions,
} from '../../testing/market-fixtures';
import { setupMi } from '../../testing/market-testbed';

describe('MiOverviewPageComponent (SX-2)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiOverviewPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  const flushReads = (consumers = miConsumers()) => {
    s!.http.expectOne((r) => r.url.startsWith(`${MI_URL}/consumers`)).flush(ok(consumers));
    s!.http.expectOne(`${MI_URL}/classifier-versions`).flush(ok(miVersions()));
  };

  it('module ON: totals, parked outbox called out, switches, the version in use with its denominator, every consumer (0 kept)', async () => {
    s = await setupMi(MiOverviewPageComponent, { status: miStatus() });
    flushReads();
    await s.render();
    expect(s.q('mi-off')).toBeNull();
    expect(s.q('mi-kpi-records')!.textContent).toContain('1,840');
    expect(s.el.textContent).toContain('1 parked');
    expect(s.q('mi-ov-sw-org')!.textContent).toContain('On');
    expect(s.q('mi-ov-current')!.textContent).toContain(MI_V2);
    expect(s.q('mi-ov-current-rate')!.textContent).toContain('12 % (6 of 50 scorable)');
    expect(s.el.querySelectorAll('[data-testid="mi-ov-consumer-table"] tbody tr')).toHaveLength(13);
    expect(s.q('mi-ov-consumer-model.hot-swap')!.textContent).toContain('no use in the window');
    expect(
      s.q('mi-ov-consumer-signal.archetype-gate')!.querySelector('a')!.getAttribute('href'),
    ).toBe('/strategy-intelligence/market/records?consumer=signal.archetype-gate');
    expect(s.q('mi-ov-version-link')!.getAttribute('href')).toContain(
      'classifiers/errors?version=',
    );
  });

  it('module OFF leads the page: the three switches named; the empty consumers say switched off, not "no evidence"', async () => {
    s = await setupMi(MiOverviewPageComponent, { status: miStatusOff() });
    flushReads(miConsumers().map((c) => ({ ...c, records: 0, lastAtUtc: null })));
    await s.render();
    expect(s.q('mi-off')!.textContent).toContain(
      'organisation (Smx:MarketIntelligence:Enabled), platform, capture',
    );
    expect(s.q('mi-ov-sw-platform')!.textContent).toContain('Off');
    expect(s.el.textContent).toContain('Switched off by an operator');
    expect(s.q('mi-off-config')!.getAttribute('href')).toContain('/engine-config?search=Smx');
  });

  it('a consumers failure is its own state (never empty); HTTP 403 names smx.read', async () => {
    s = await setupMi(MiOverviewPageComponent, { status: miStatus() });
    s.http
      .expectOne((r) => r.url.startsWith(`${MI_URL}/consumers`))
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    s.http.expectOne(`${MI_URL}/classifier-versions`).flush(ok(miVersions()));
    await s.render();
    expect(s.q('rs-panel-forbidden')).not.toBeNull();
    expect(s.el.textContent).toContain('smx.read');
  });
});
