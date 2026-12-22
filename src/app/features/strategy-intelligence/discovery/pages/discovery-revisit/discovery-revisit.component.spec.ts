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
    expect(s.q('dq-rv-verdict')!.textContent).toContain('Would be admitted');
    expect(s.q('dq-rv-basis-newData')!.textContent).toContain('Verified');
    expect(s.q('dq-rv-basis-newData')!.textContent).toContain('New data');
    expect(s.q('dq-rv-basis-materialControl')!.textContent).toContain('Failed');
    // the result echoes what it was checked with
    expect(s.q('dq-rv-sent-control')!.textContent).toContain('a new volatility filter');
    expect(s.q('dq-rv-sent-corrected')!.textContent).toContain('none given');
  });

  it('?prior= pre-fills the form and runs the check (deep link from Outcomes / Reopens / an admission)', async () => {
    s = setupPi(DiscoveryRevisitPageComponent, {
      permissions: ['smx.read'],
      query: { prior: '799', corrected: 'finding:899' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/revisits/check?`));
    expect(req.request.url).toContain('priorInvestigationId=799');
    expect(req.request.url).toContain('correctedAssumption=finding%3A899');
    req.flush(
      ok(
        dqRevisitCheck({
          priorInvestigationId: 799,
          wouldAdmit: false,
          refusalReason: 'unchanged revisit of #799',
        }),
      ),
    );
    await s.render();
    // a refusal is a result: info, not red
    expect(s.q('dq-rv-verdict')!.textContent).toContain('Would be refused');
    expect(s.q('dq-rv-verdict')!.querySelector('.t-info')).not.toBeNull();
    expect(s.q('dq-rv-refusal')!.textContent).toContain('unchanged revisit');
    expect(s.el.querySelector('a[href*="findings/899"]')).not.toBeNull();
  });
});
