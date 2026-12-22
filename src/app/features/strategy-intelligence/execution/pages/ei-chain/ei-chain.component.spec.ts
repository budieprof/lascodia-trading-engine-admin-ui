import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiChainPageComponent } from './ei-chain.component';
import { EI_URL, eiChainDetail, eiRejectedChain } from '../../testing/execution-fixtures';

describe('EiChainPageComponent (FR-X18)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiChainPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('stages with their clock; the unknown acknowledgement says unknown; costs re-add exactly', async () => {
    s = setupPi(EiChainPageComponent, { permissions: ['smx.read'], params: { orderId: '9001' } });
    s.http.expectOne(`${EI_URL}/chains/9001`).flush(ok(eiChainDetail()));
    await s.render();
    expect(s.q('ei-cd-outcome')!.textContent).toContain('Filled');
    expect(s.q('ei-cd-stage-quote')!.textContent).toContain(
      'broker tick time, received by the engine',
    );
    expect(s.q('ei-cd-stage-submission')!.textContent).toContain('EA');
    const ack = s.q('ei-cd-stage-acknowledgement')!;
    expect(ack.textContent).toContain('unknown');
    expect(ack.textContent).not.toContain('00:00 UTC');
    expect(s.q('ei-cd-delays')!.textContent).toContain('unknown');
    expect(s.q('ei-cd-cost-spread')!.textContent).toContain('0.00005');
    expect(s.q('ei-cd-sum')!.textContent).toContain('= 0.00017, the total, exactly');
    expect(s.q('ei-cd-flags')!.textContent).toContain('feed:stale-decision-quote');
    expect(s.q('ei-cd-unknowns')!.textContent).toContain('acknowledgement');
    expect(s.q('ei-cd-revisions')!.textContent).toContain('revision 1');
    expect(s.q('ei-cd-hypothetical')).toBeNull();
  });

  it('a rejection: no fill, no cost — its lots are hypothetical', async () => {
    s = setupPi(EiChainPageComponent, { permissions: ['smx.read'], params: { orderId: '9002' } });
    s.http
      .expectOne(`${EI_URL}/chains/9002`)
      .flush(ok(eiChainDetail({ chain: eiRejectedChain() })));
    await s.render();
    expect(s.q('ei-cd-cost-spread')!.textContent).toContain('no fill');
    expect(s.q('ei-cd-hypothetical')!.textContent).toContain('never charged as an execution cost');
  });

  it('as of an instant: the query carries asOf; not known then is not found', async () => {
    s = setupPi(EiChainPageComponent, {
      permissions: ['smx.read'],
      params: { orderId: '9001' },
      query: { asOf: '2026-11-01T00:00:00.000Z' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${EI_URL}/chains/9001?`));
    expect(req.request.url).toContain('asOf=2026-11-01');
    req.flush(refused('No execution chain for this order', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
  });

  it('a chain revision by row id (divergence evidence) reads chains/by-id as of the analysis', async () => {
    s = setupPi(EiChainPageComponent, {
      permissions: ['smx.read'],
      params: { chainId: '501' },
      query: { asOf: '2026-12-20T00:00:00.000Z' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${EI_URL}/chains/by-id/501?`));
    expect(req.request.url).toContain('asOf=2026-12-20');
    req.flush(ok(eiChainDetail()));
    await s.render();
    expect(s.el.querySelector('h2')!.textContent).toContain('Chain revision #501');
    expect(s.el.querySelector('h2')!.textContent).toContain('order #9001');
  });

  it('an invalid order id never calls the engine', async () => {
    s = setupPi(EiChainPageComponent, { permissions: ['smx.read'], params: { orderId: 'abc' } });
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
  });
});
