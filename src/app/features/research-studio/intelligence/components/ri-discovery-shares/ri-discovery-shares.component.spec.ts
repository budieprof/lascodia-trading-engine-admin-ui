import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { RiDiscoverySharesComponent } from './ri-discovery-shares.component';
import type { ResearchPolicy } from '../../types/ri.types';

const RI_URL = 'http://test/api/v1/lascodia-trading-engine/research-intelligence';
const policy = {
  version: 9,
  policyVersion: 7,
  discoveryExploreShare: 0.2,
  discoveryChallengeShare: 0.5,
  discoveryRevisitShare: 0.3,
  discoveryMonthlyTrials: null,
} as unknown as ResearchPolicy;

describe('RiDiscoverySharesComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<RiDiscoverySharesComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('read-only without intel.mandate', async () => {
    s = setupPi(RiDiscoverySharesComponent, { inputs: { policy, canEdit: false } });
    await s.render();
    expect(s.q('ri-dq-readonly')).not.toBeNull();
    expect(s.q('ri-dq-current')!.textContent).toContain('Explore 20.0 %');
  });

  it('the three shares must sum to 1; a valid split is sent together with the reason', async () => {
    s = setupPi(RiDiscoverySharesComponent, { inputs: { policy, canEdit: true } });
    await s.render();
    const c = s.fixture.componentInstance;
    c.edit();
    c.setShare('explore', 0.3);
    expect(c.problems()[0]).toContain('sum to 1');
    c.setShare('challenge', 0.4);
    expect(c.problems()).toEqual([]);
    c.setTotal('discoveryMonthlyTrials', 2000);
    c.review();
    c.typed.set('CHANGE POLICY');
    c.send('Explore more this quarter');
    const put = s.http.expectOne(`${RI_URL}/policy`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({
      expectedVersion: 9,
      reason: 'Explore more this quarter',
      discoveryExploreShare: 0.3,
      discoveryChallengeShare: 0.4,
      discoveryRevisitShare: 0.3,
      discoveryMonthlyTrials: 2000,
    });
    put.flush(
      ok(
        { ...policy, policyVersion: 8, discoveryExploreShare: 0.3, discoveryChallengeShare: 0.4 },
        'Policy changed.',
      ),
    );
    await s.render();
    expect(s.q('ri-dq-notice')!.textContent).toContain('Policy changed.');
  });

  it('a stale version asks the page to re-read', async () => {
    s = setupPi(RiDiscoverySharesComponent, { inputs: { policy, canEdit: true } });
    let conflicts = 0;
    s.fixture.componentInstance.conflict.subscribe(() => conflicts++);
    const c = s.fixture.componentInstance;
    c.edit();
    c.setShare('explore', 0.3);
    c.setShare('challenge', 0.4);
    c.typed.set('CHANGE POLICY');
    c.send('Try a different split');
    s.http
      .expectOne(`${RI_URL}/policy`)
      .flush({
        status: false,
        data: null,
        message: 'changed since it was read',
        responseCode: '-409',
      });
    expect(conflicts).toBe(1);
  });
});
