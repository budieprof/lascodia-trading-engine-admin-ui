import { beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiNotFoundComponent } from './pi-not-found.component';
import { setupPi, teardown } from '../../testing/pi-testbed';

describe('PiNotFoundComponent', () => {
  beforeAll(async () => resolveJitResources());
  it('says so and links back, with no engine call', async () => {
    const s = setupPi(PiNotFoundComponent);
    await s.render();
    expect(s.q('pi-not-found')!.textContent).toContain('Back to Portfolio Intelligence');
    teardown(s);
  });
});
