import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryStatusPageComponent } from './discovery-status.component';
import { DQ_URL, dqBudgets, dqStatus } from '../../testing/discovery-fixtures';

describe('DiscoveryStatusPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryStatusPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('allotment, charges, reservations and headroom per queue; budget rows by policy version', async () => {
    s = setupPi(DiscoveryStatusPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(`${DQ_URL}/status`).flush(ok(dqStatus()));
    s.http.expectOne(`${DQ_URL}/budgets`).flush(ok(dqBudgets()));
    await s.render();
    expect(s.q('dq-mode')!.textContent).toContain('Enforce');
    expect(s.q('dq-shares')!.textContent).toContain('Explore 20.0 %');
    expect(s.q('dq-queue-Revisit')!.textContent).toContain('exhausted');
    expect(s.q('dq-queue-Revisit')!.textContent).toContain('computed now');
    expect(s.q('dq-budget-12')!.textContent).toContain('v6');
  });

  it('budget rows as of an instant', async () => {
    s = setupPi(DiscoveryStatusPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(`${DQ_URL}/status`).flush(ok(dqStatus()));
    s.http.expectOne(`${DQ_URL}/budgets`).flush(ok(dqBudgets()));
    await s.render();
    const c = s.fixture.componentInstance;
    c.period = '2026-12';
    c.asOf = '2026-11-15T00:00';
    c.loadBudgets();
    const req = s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/budgets?`));
    expect(req.request.url).toContain('period=2026-12');
    expect(req.request.url).toContain('asOf=2026-11-15T00%3A00%3A00.000Z');
    req.flush(ok([dqBudgets()[1]]));
  });
});
