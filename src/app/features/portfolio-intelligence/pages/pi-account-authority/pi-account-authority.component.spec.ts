import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAccountAuthorityPageComponent } from './pi-account-authority.component';
import { PI_URL, ok, paged } from '../../testing/pi-fixtures';
import {
  piAccountAuthority,
  piAccountAuthorityEvaluation,
} from '../../testing/pi-observe-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiAccountAuthorityPageComponent (PI-6 per-account P3)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAccountAuthorityPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('60 trading days and 20 episodes progress, scorecard comparisons, ceilings, demotion reasons, evaluations', async () => {
    s = setupPi(PiAccountAuthorityPageComponent, { permissions: ['portfolio.read'] });
    s.http.expectOne(`${PI_URL}/accounts/7/authority`).flush(ok(piAccountAuthority()));
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/accounts/7/authority/evaluations`))
      .flush(ok(paged([piAccountAuthorityEvaluation()])));
    await s.render();
    expect(s.q('pi-p3-days')!.textContent).toContain('42 of 60');
    expect(s.q('pi-p3-days')!.textContent).toContain('not yet');
    expect(s.q('pi-p3-episodes')!.textContent).toContain('21 of 20');
    expect(s.q('pi-p3-c-p3.beatsIncumbent')!.textContent).toContain('140.00');
    expect(s.q('pi-p3-switch')!.textContent).toContain('Govern off');
    expect(s.q('pi-p3-demotion')!.textContent).toContain('outside its registered bounds');
    expect(s.q('pi-p3-eval-15')!.textContent).toContain('demoted');
    expect(s.q('pi-p3-eval-15')!.textContent).toContain('outside its registered bounds');
  });
});
