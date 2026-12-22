import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryRevisitPageComponent } from './discovery-revisit.component';
import { DQ_URL, dqRevisitCheck } from '../../testing/discovery-fixtures';

describe('DiscoveryRevisitPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryRevisitPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('a dry run: each basis verified or failed with its evidence', async () => {
    s = setupPi(DiscoveryRevisitPageComponent, { permissions: ['smx.read'] });
    const c = s.fixture.componentInstance;
    c.check();
    expect(c.problem()).toContain('ended investigation');
    c.prior = '801';
    c.control = 'a new volatility filter';
    c.check();
    const req = s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/revisits/check?`));
    expect(req.request.method).toBe('GET');
    expect(req.request.url).toContain('priorInvestigationId=801');
    expect(req.request.url).toContain('control=a%20new%20volatility%20filter');
    req.flush(ok(dqRevisitCheck()));
    await s.render();
    expect(s.q('dq-rv-verdict')!.textContent).toContain('would be admitted');
    expect(s.q('dq-rv-basis-newData')!.textContent).toContain('verified');
    expect(s.q('dq-rv-basis-materialControl')!.textContent).toContain('failed');
  });
});
