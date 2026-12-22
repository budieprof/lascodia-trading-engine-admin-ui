import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryAdmissionPageComponent } from './discovery-admission.component';
import { DQ_URL, dqAdmission, dqAdmitted } from '../../testing/discovery-fixtures';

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
    expect(s.q('dq-ad-asofutc')!.textContent).toContain('now');
  });

  it('as of an instant: the engine rewinds the reservation and echoes asOfUtc', async () => {
    s = setupPi(DiscoveryAdmissionPageComponent, {
      permissions: ['smx.read'],
      params: { id: '22' },
      query: { asOf: '2026-12-01T00:00:00.000Z' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/admissions/22?`));
    expect(req.request.url).toContain('asOf=2026-12-01T00%3A00%3A00.000Z');
    req.flush(ok(dqAdmitted({ reservationState: 'None', asOfUtc: '2026-12-01T00:00:00Z' })));
    await s.render();
    expect(s.q('dq-ad-asofutc')!.textContent).toContain('as it stood at 2026-12-01 00:00 UTC');
    expect(s.q('dq-ad-reservation')!.textContent).toContain('None');
  });
});
