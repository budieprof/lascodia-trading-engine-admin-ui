import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAccountComparisonsPageComponent } from './pi-account-comparisons.component';
import { PI_URL, ok, paged, piComparison } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiAccountComparisonsPageComponent (account entry point)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAccountComparisonsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('lists the account’s comparisons through the entry point', async () => {
    s = setupPi(PiAccountComparisonsPageComponent, { accountId: 7 });
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/comparisons/list` + '?'));
    expect(req.request.url).toContain('accountId=7');
    req.flush(ok(paged([piComparison()])));
    await s.render();
    expect(s.q('pi-what-added')!.textContent).toContain(
      'What did each strategy add to this account?',
    );
    expect(s.q('pi-what-added-list')).not.toBeNull();
  });

  it('renders nothing without an account', async () => {
    s = setupPi(PiAccountComparisonsPageComponent, { accountId: null });
    await s.render();
    expect(s.q('pi-what-added')).toBeNull();
  });
});
