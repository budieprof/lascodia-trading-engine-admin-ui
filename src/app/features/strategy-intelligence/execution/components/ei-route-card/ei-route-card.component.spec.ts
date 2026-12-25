import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiRouteCardComponent } from './ei-route-card.component';
import { eiRoute } from '../../testing/execution-fixtures';

describe('EiRouteCardComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiRouteCardComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('every record of a routed route is a link: question, investigation, programme, divergences, strategy', async () => {
    s = setupPi(EiRouteCardComponent, {
      permissions: ['smx.read', 'intel.read'],
      inputs: { route: eiRoute() },
    });
    await s.render();
    expect(s.q('ei-route-11')).not.toBeNull();
    expect(s.q('ei-route-state')!.textContent).toContain('Routed');
    expect(s.q('ei-route-question')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/questions/141',
    );
    expect(s.q('ei-route-investigation')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/investigations/221',
    );
    expect(s.q('ei-route-programme')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/programmes/9',
    );
    const hrefs = [...s.el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/strategy-intelligence/execution/divergences/58');
    expect(hrefs).toContain('/strategy-intelligence/execution/divergences/61');
    expect(hrefs).toContain('/strategies/42');
    expect(s.el.textContent).toContain('42|EURUSD|live|EconomicChange');
    expect(s.el.textContent).not.toContain('needs intel.read');
  });

  it('a stopped route links its RI-10 stop; RI links warn when the viewer lacks intel.read', async () => {
    s = setupPi(EiRouteCardComponent, {
      permissions: ['smx.read'],
      inputs: {
        route: eiRoute({
          state: 'Stopped',
          stopRecordId: 31,
          stoppedAtUtc: '2026-12-21T09:00:00Z',
          reopenCount: 1,
          lastReopenEventKey: 'ri-reopen/1:abc',
          lastReopenDecision: 'Reopened',
        }),
      },
    });
    await s.render();
    expect(s.q('ei-route-state')!.textContent).toContain('Stopped');
    expect(s.q('ei-route-stop')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/stops/31',
    );
    expect(s.q('ei-route-stop')!.textContent).toContain('21 Dec 2026, 09:00 UTC');
    expect(s.el.textContent).toContain('ri-reopen/1:abc: Reopened');
    expect(s.q('ei-route-question')!.textContent).toContain('needs intel.read');
  });

  it('a pending route says the question is not created yet', async () => {
    s = setupPi(EiRouteCardComponent, {
      permissions: ['smx.read'],
      inputs: {
        route: eiRoute({ state: 'Pending', researchQuestionId: null, investigationId: null }),
      },
    });
    await s.render();
    expect(s.q('ei-route-question')!.textContent).toContain('not created yet');
    expect(s.q('ei-route-question')!.querySelector('a')).toBeNull();
    expect(s.q('ei-route-state')!.textContent).toContain('Pending');
  });
});
