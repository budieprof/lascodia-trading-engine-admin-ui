import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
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
    expect(s.q('dq-ad-basis-newData')!.textContent).toContain('Failed');
    expect(s.q('dq-ad-basis-newData')!.textContent).toContain('New data');
    expect(s.q('dq-ad-basis-newData')!.textContent).toContain('12 days');
    expect(s.q('dq-ad-refusal')!.textContent).toContain('unchanged revisit');
    expect(s.el.textContent).toContain('nothing was spent');
    expect(s.q('dq-ad-asofutc')!.textContent).toContain('now');
    // the title is the record's own words; the trail names the revisited investigation
    expect(s.el.querySelector('h2')!.textContent).toContain('EURUSD H1 momentum, again');
    expect(s.q('dq-ad-related')!.textContent).toContain('investigation #801');
    // a refusal is a result (info), never red
    expect(s.q('dq-ad-decision')!.querySelector('.t-info')).not.toBeNull();
  });

  it('a refused quiet refresh keeps the record and says it could not refresh', async () => {
    s = setupPi(DiscoveryAdmissionPageComponent, {
      permissions: ['smx.read'],
      params: { id: '22' },
    });
    s.http.expectOne(`${DQ_URL}/admissions/22`).flush(ok(dqAdmitted()));
    await s.render();
    s.fixture.componentInstance.load(true);
    s.http.expectOne(`${DQ_URL}/admissions/22`).flush(refused('Busy', '-1'));
    await s.render();
    expect(s.q('dq-ad-classification')).not.toBeNull();
    expect(s.q('dq-stale')!.textContent).toContain('Busy');
    // the investigation's charges are one click away
    expect(s.q('dq-ad-charges')!.getAttribute('href')).toContain('charges?investigationId=802');
  });

  it('an admission hidden from the reader (or missing) reads hidden, with no Retry', async () => {
    s = setupPi(DiscoveryAdmissionPageComponent, {
      permissions: ['smx.read'],
      params: { id: '99' },
    });
    s.http.expectOne(`${DQ_URL}/admissions/99`).flush(refused('Admission not found', '-14'));
    await s.render();
    expect(s.el.textContent).toContain('Hidden from you or does not exist');
    expect(s.el.querySelector('button.btn')?.textContent ?? '').not.toContain('Retry');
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
    expect(s.q('dq-ad-asofutc')!.textContent).toContain('as it stood at 1 Dec 2026, 00:00 UTC');
    expect(s.q('dq-ad-reservation')!.textContent).toContain('None');
  });
});
