import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryChargePageComponent } from './discovery-charge.component';
import { DQ_URL, dqCharge } from '../../testing/discovery-fixtures';

describe('DiscoveryChargePageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryChargePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('one charge with its ledger source key and attribution', async () => {
    s = setupPi(DiscoveryChargePageComponent, { permissions: ['smx.read'], params: { id: '31' } });
    s.http.expectOne(`${DQ_URL}/charges/31`).flush(ok(dqCharge()));
    await s.render();
    expect(s.q('dq-cd-source')!.textContent).toContain('exposure:9001');
    expect(s.q('dq-cd-amount')!.textContent).toContain('4 trials');
  });

  it('a charge not known yet at asOf is not found', async () => {
    s = setupPi(DiscoveryChargePageComponent, {
      permissions: ['smx.read'],
      params: { id: '31' },
      query: { asOf: '2026-11-01T00:00:00.000Z' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/charges/31?`));
    expect(req.request.url).toContain('asOf=');
    req.flush(refused('Charge not found', '-14'));
    await s.render();
    expect(s.el.textContent).toContain('Not found, or not visible to you');
  });
});
