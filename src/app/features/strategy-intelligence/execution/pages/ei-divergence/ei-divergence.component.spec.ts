import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiDivergencePageComponent } from './ei-divergence.component';
import { EI_URL, eiDivergence, eiDivergenceDetail } from '../../testing/execution-fixtures';

describe('EiDivergencePageComponent (FR-X19 / FR-X20)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiDivergencePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('materiality against its bars, exact reconciliation, hypothetical rates, the route to the RI question', async () => {
    s = setupPi(EiDivergencePageComponent, { permissions: ['smx.read'], params: { id: '61' } });
    s.http.expectOne(`${EI_URL}/divergences/61`).flush(ok(eiDivergenceDetail()));
    await s.render();
    expect(s.q('ei-dec-class')!.textContent).toContain('Economic change');
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('66.7 %');
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('> 25 %');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('34');
    // the bars THIS analysis used, with their source (the organisation raised fills to 40)
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('plan default');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('≥ 40 (your organisation)');
    expect(s.q('ei-dec-mat-sessions')!.textContent).toContain('≥ 5 (platform setting)');
    expect(s.q('ei-dec-bars-note')!.textContent).not.toContain('predates');
    // every piece of evidence links: order chains and chain revisions as known then
    const orders = [...s.q('ei-dd-chain-orders')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(orders[0]).toContain('/strategy-intelligence/execution/chains/9001');
    expect(orders[0]).toContain('asOf=');
    const revisions = [...s.q('ei-dd-chain-revisions')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(revisions[0]).toContain('/strategy-intelligence/execution/chains/by-id/501');
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('add up exactly');
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('0.0001');
    expect(s.q('ei-dec-rate-Rejection')!.textContent).toContain('hypothetical');
    expect(s.q('ei-dec-rate-PartialFill')!.textContent).toContain('1 of 40');
    // the rates are not cost components
    expect(s.q('ei-dec-components')!.textContent).not.toContain('Rejection');
    const q = s.q('ei-route-question')!.querySelector('a')!;
    expect(q.getAttribute('href')).toBe('/research-studio/intelligence/questions/141');
  });

  it('a divergence written before the bars field says so and judges nothing itself', async () => {
    s = setupPi(EiDivergencePageComponent, { permissions: ['smx.read'], params: { id: '61' } });
    s.http.expectOne(`${EI_URL}/divergences/61`).flush(
      ok(
        eiDivergenceDetail({
          divergence: eiDivergence({ thresholds: null, evidence: { chainIds: [501] } }),
        }),
      ),
    );
    await s.render();
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('not recorded');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('unknown');
    expect(s.q('ei-dec-bars-note')!.textContent).toContain('predates');
  });

  it('components that do not add up are flagged, never hidden', async () => {
    s = setupPi(EiDivergencePageComponent, { permissions: ['smx.read'], params: { id: '61' } });
    s.http.expectOne(`${EI_URL}/divergences/61`).flush(
      ok(
        eiDivergenceDetail({
          divergence: eiDivergence({
            realisedCostPerFill: 0.0003,
            classification: 'WithinAssumption',
            routeId: null,
          }),
          route: null,
        }),
      ),
    );
    await s.render();
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('do NOT add up');
    expect(s.q('ei-dd-route-notRouted')!.textContent).toContain('Not routed');
  });

  it('a routable divergence whose route names hidden research: route withheld → hidden from you or does not exist', async () => {
    s = setupPi(EiDivergencePageComponent, { permissions: ['smx.read'], params: { id: '61' } });
    s.http
      .expectOne(`${EI_URL}/divergences/61`)
      .flush(ok(eiDivergenceDetail({ divergence: eiDivergence({ routeId: null }), route: null })));
    await s.render();
    expect(s.q('ei-dd-route-hidden')!.textContent).toContain('hidden from you or does not exist');
    expect(s.q('ei-dd-route-notRouted')).toBeNull();
    expect(s.q('ei-route-question')).toBeNull();
  });

  it('another organisation’s id (-14) is not found', async () => {
    s = setupPi(EiDivergencePageComponent, { permissions: ['smx.read'], params: { id: '99' } });
    s.http
      .expectOne(`${EI_URL}/divergences/99`)
      .flush(refused('Execution divergence not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
  });
});
