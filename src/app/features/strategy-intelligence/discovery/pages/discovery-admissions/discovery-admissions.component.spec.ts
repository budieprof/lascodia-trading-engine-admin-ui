import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryAdmissionsPageComponent } from './discovery-admissions.component';
import {
  DQ_URL,
  dqAdmission,
  dqAdmissionTotals,
  dqAdmitted,
} from '../../testing/discovery-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${DQ_URL}/admissions/list`);

describe('DiscoveryAdmissionsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryAdmissionsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('the id link comes first and has its own test id; research links in the row; a refusal is info', async () => {
    s = setupPi(DiscoveryAdmissionsPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([dqAdmission(), dqAdmitted()])));
    await s.render();
    const row = s.q('dq-adm-row-21')!;
    expect(row.querySelector('a')).toBe(s.q('dq-adm-link-21'));
    expect(s.q('dq-adm-link-21')!.getAttribute('href')).toContain(
      '/strategy-intelligence/discovery/admissions/21',
    );
    expect(row.querySelector('.t-info')!.textContent).toContain('Refused');
    expect(row.textContent).toContain('revisits #801');
    const admitted = s.q('dq-adm-row-22')!;
    expect(admitted.textContent).toContain('Admitted');
    expect(admitted.querySelector('a[href*="questions/702"]')).not.toBeNull();
    expect(admitted.querySelector('a[href*="investigations/802"]')).not.toBeNull();
    expect(admitted.textContent).toContain('16 min 40 s');
  });

  it('filters are read from the URL; asOf is echoed and carried on the row links', async () => {
    s = setupPi(DiscoveryAdmissionsPageComponent, {
      permissions: ['smx.read'],
      query: { queue: 'Revisit', wouldRefuse: 'true', asOf: '2026-12-01T00:00:00.000Z' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('queue=Revisit');
    expect(req.request.url).toContain('wouldRefuse=true');
    expect(req.request.url).toContain('asOf=2026-12-01T00%3A00%3A00.000Z');
    req.flush(ok(paged([dqAdmission()])));
    await s.render();
    expect(s.q('dq-adm')!.textContent).toContain('Viewing as known at 1 Dec 2026, 00:00 UTC');
    expect(s.q('dq-adm-link-21')!.getAttribute('href')).toContain('asOf=2026-12-01T00:00:00.000Z');
  });

  it('an invalid month is refused before any call', async () => {
    s = setupPi(DiscoveryAdmissionsPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    const c = s.fixture.componentInstance;
    c.period = '2026-1';
    c.apply();
    expect(c.problem()).toBe('The month is yyyy-MM.');
    expect(s.http.match(isList)).toHaveLength(0);
  });

  it('the breakdown is the engine totals over the filtered set (never the page); no totals, no breakdown', async () => {
    s = setupPi(DiscoveryAdmissionsPageComponent, { permissions: ['smx.read'] });
    // One row on the page, three in the filtered set: the chips show the engine's counts.
    const totals = { ...dqAdmissionTotals([dqAdmission(), dqAdmitted(), dqAdmitted({ id: 23 })]) };
    s.http.expectOne(isList).flush(ok({ ...paged([dqAdmission()]), totals }));
    await s.render();
    expect(s.q('dq-adm-totals-Admitted')!.textContent).toContain('Admitted 2');
    expect(s.q('dq-adm-totals-Refused')!.textContent).toContain('Refused 1');
    expect(s.q('dq-adm-totals-Challenge')!.textContent).toContain('Challenge 0');
    expect(s.q('dq-adm-totals-Admitted')!.getAttribute('href')).toContain('decision=Admitted');
    teardown(s);
    s = setupPi(DiscoveryAdmissionsPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([dqAdmission()])));
    await s.render();
    expect(s.q('dq-adm-totals')).toBeNull();
  });

  it('the investigation filter is read from the URL, sent, and checked', async () => {
    s = setupPi(DiscoveryAdmissionsPageComponent, {
      permissions: ['smx.read'],
      query: { investigationId: '802' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('investigationId=802');
    req.flush(ok(paged([dqAdmitted()])));
    await s.render();
    expect(s.q('dq-adm-outcome-link-22')!.getAttribute('href')).toContain('investigationId=802');
    const c = s.fixture.componentInstance;
    c.investigationId = 'x1';
    c.apply();
    expect(c.problem()).toBe('The investigation is a positive id.');
  });
});
