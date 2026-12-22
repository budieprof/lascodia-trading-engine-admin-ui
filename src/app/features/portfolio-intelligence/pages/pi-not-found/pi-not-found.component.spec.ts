import { beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiNotFoundComponent } from './pi-not-found.component';
import { setupPi, teardown } from '../../testing/pi-testbed';

describe('PiNotFoundComponent', () => {
  beforeAll(async () => resolveJitResources());
  it('says so and links back, with no engine call', async () => {
    // outside an account (the testbed provides account 7 by default)
    const s = setupPi(PiNotFoundComponent, { accountId: null });
    await s.render();
    expect(s.q('pi-not-found')!.textContent).toContain('Back to Portfolio Intelligence');
    expect(s.q('pi-not-found-account')).toBeNull();
    teardown(s);
  });

  it('inside an account, links back to that account first', async () => {
    const s = setupPi(PiNotFoundComponent, { accountId: 7 });
    await s.render();
    const back = s.q('pi-not-found-account')!;
    expect(back.textContent).toContain('Back to account #7');
    expect(back.getAttribute('href')).toBe('/portfolio-intelligence/accounts/7/timeline');
    teardown(s);
  });
});
