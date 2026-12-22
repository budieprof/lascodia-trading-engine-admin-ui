import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiPoliciesPageComponent } from './pi-policies.component';
import { PI_URL, ok, paged } from '../../testing/pi-fixtures';
import { piPolicyListRow } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiPoliciesPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiPoliciesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('lists policies with saved / stale counts; New needs portfolio.manage', async () => {
    s = setupPi(PiPoliciesPageComponent, { permissions: ['portfolio.read', 'portfolio.manage'] });
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/policies?`))
      .flush(ok(paged([piPolicyListRow()])));
    await s.render();
    expect(s.q('pi-pols-row-41')!.textContent).toContain('1 (0 stale)');
    expect(s.q('pi-pol-new')).not.toBeNull();
  });

  it('a reader gets no New; empty is its own state', async () => {
    s = setupPi(PiPoliciesPageComponent, { permissions: ['portfolio.read'] });
    s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/policies?`)).flush(ok(paged([])));
    await s.render();
    expect(s.q('pi-pol-new')).toBeNull();
    expect(s.el.textContent).toContain('No policy matches');
  });
});
