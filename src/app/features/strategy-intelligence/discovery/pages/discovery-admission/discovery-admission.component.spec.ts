import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryAdmissionPageComponent } from './discovery-admission.component';
import { DQ_URL, dqAdmission } from '../../testing/discovery-fixtures';

describe('DiscoveryAdmissionPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryAdmissionPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('a refused revisit: classification, every basis failed with evidence, nothing spent', async () => {
    s = setupPi(DiscoveryAdmissionPageComponent, {
      permissions: ['smx.read'],
      params: { id: '21' },
    });
    s.http.expectOne(`${DQ_URL}/admissions/21`).flush(ok(dqAdmission()));
    await s.render();
    expect(s.q('dq-ad-decision')!.textContent).toContain('Refused');
    expect(s.q('dq-ad-classification')!.textContent).toContain('renamed repeat');
    expect(s.q('dq-ad-basis-newData')!.textContent).toContain('failed');
    expect(s.q('dq-ad-basis-newData')!.textContent).toContain('12 days');
    expect(s.q('dq-ad-refusal')!.textContent).toContain('unchanged revisit');
    expect(s.el.textContent).toContain('nothing was spent');
  });
});
