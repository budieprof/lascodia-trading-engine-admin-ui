import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { RkMiniChartComponent } from '@shared/components/research-kit';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPiAsync,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiChainPageComponent } from './ei-chain.component';
import { EI_URL, eiChainDetail, eiRejectedChain } from '../../testing/execution-fixtures';

/** The kit's mini-chart wraps the chart card: stub it there (no canvas in jsdom). */
const KIT_CHARTS = [RkMiniChartComponent];

describe('EiChainPageComponent (FR-X18)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiChainPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('stages with their clock; the unknown acknowledgement is off the axis, never 0; costs in pips re-add exactly', async () => {
    s = await setupPiAsync(
      EiChainPageComponent,
      { permissions: ['smx.read'], params: { orderId: '9001' } },
      KIT_CHARTS,
    );
    s.http.expectOne(`${EI_URL}/chains/9001`).flush(ok(eiChainDetail()));
    await s.render();
    expect(s.el.querySelector('h2')!.textContent).toContain('EURUSD Buy · Market');
    expect(s.q('ei-cd-outcome')!.textContent).toContain('Filled');
    expect(s.q('ei-cd-stage-quote')!.textContent).toContain(
      'broker tick time, received by the engine',
    );
    expect(s.q('ei-cd-stage-submission')!.textContent).toContain('EA');
    const ack = s.q('ei-cd-stage-acknowledgement')!;
    expect(ack.textContent).toContain('unknown');
    expect(ack.textContent).not.toContain('00:00 UTC');
    // the timeline lists the unknown stage beside the axis, not on it
    expect(s.q('ei-cd-offaxis')!.textContent).toContain('Acknowledgement: unknown');
    expect(s.q('ei-cd-delays')!.textContent).toContain('unknown');
    // pips from the chain's own pip size (0.00005 / 0.0001), price units kept beside
    expect(s.q('ei-cd-cost-spread')!.textContent).toContain('0.50');
    expect(s.q('ei-cd-cost-spread')!.textContent).toContain('0.00005');
    expect(s.q('ei-cd-sum')!.textContent).toContain('= 0.00017, the total, exactly');
    expect(s.q('ei-cd-flags')!.textContent).toContain('feed:stale-decision-quote');
    expect(s.q('ei-cd-flags')!.textContent).toContain('Feed: stale decision quote');
    expect(s.q('ei-cd-unknowns')!.textContent).toContain('acknowledgement');
    expect(s.q('ei-cd-revisions')!.textContent).toContain('revision 1');
    expect(s.q('ei-cd-hypothetical')).toBeNull();
    // two charts: the stage timeline and the cost build-up
    expect(s.el.querySelectorAll('app-chart-card').length).toBe(2);
    // related records
    const hrefs = [...s.el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/orders/9001');
    expect(hrefs).toContain('/strategies/42');
    expect(hrefs).toContain('/trading-accounts/7');
    expect(hrefs).toContain('/trade-signals/3301');
    expect(hrefs).toContain('/backtests/880');
    expect(hrefs).toContain('/strategy-intelligence/dossier/strategies/42');
    expect(hrefs).toContain('/strategy-intelligence/investigations/strategies/42');
    expect(hrefs).toContain('/execution-quality');
  });

  it('a rejection: no fill, no cost — its lots are hypothetical', async () => {
    s = await setupPiAsync(
      EiChainPageComponent,
      { permissions: ['smx.read'], params: { orderId: '9002' } },
      KIT_CHARTS,
    );
    s.http
      .expectOne(`${EI_URL}/chains/9002`)
      .flush(ok(eiChainDetail({ chain: eiRejectedChain() })));
    await s.render();
    expect(s.q('ei-cd-cost-spread')!.textContent).toContain('no fill');
    expect(s.q('ei-cd-hypothetical')!.textContent).toContain('never charged as an execution cost');
  });

  it('as of an instant: the query carries asOf; not known then reads hidden', async () => {
    s = await setupPiAsync(
      EiChainPageComponent,
      {
        permissions: ['smx.read'],
        params: { orderId: '9001' },
        query: { asOf: '2026-11-01T00:00:00.000Z' },
      },
      KIT_CHARTS,
    );
    const req = s.http.expectOne((r) => r.url.startsWith(`${EI_URL}/chains/9001?`));
    expect(req.request.url).toContain('asOf=2026-11-01');
    req.flush(refused('No execution chain for this order', '-14'));
    await s.render();
    expect(s.q('rk-state-hidden')!.textContent).toContain('Hidden from you or does not exist');
    expect(s.q('rk-state-hidden')!.querySelector('button')).toBeNull();
  });

  it('a chain revision by row id (divergence evidence) reads chains/by-id as of the analysis', async () => {
    s = await setupPiAsync(
      EiChainPageComponent,
      {
        permissions: ['smx.read'],
        params: { chainId: '501' },
        query: { asOf: '2026-12-20T00:00:00.000Z' },
      },
      KIT_CHARTS,
    );
    const req = s.http.expectOne((r) => r.url.startsWith(`${EI_URL}/chains/by-id/501?`));
    expect(req.request.url).toContain('asOf=2026-12-20');
    req.flush(ok(eiChainDetail()));
    await s.render();
    expect(s.el.querySelector('h2')!.textContent).toContain('Chain revision #501');
    expect(s.el.querySelector('.eyebrow')!.textContent).toContain('order #9001');
    expect(s.q('ei-asof-chip')!.textContent).toContain('Viewing as known at');
  });

  it('an invalid order id never calls the engine', async () => {
    s = await setupPiAsync(
      EiChainPageComponent,
      { permissions: ['smx.read'], params: { orderId: 'abc' } },
      KIT_CHARTS,
    );
    await s.render();
    expect(s.q('rk-state-hidden')).not.toBeNull();
  });
});
