import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryReportsPageComponent } from './discovery-reports.component';
import { DQ_URL, dqReportSummary } from '../../testing/discovery-fixtures';

describe('DiscoveryReportsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryReportsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('versions by month; zero admissions labelled valid; no regenerate without smx.admin', async () => {
    s = setupPi(DiscoveryReportsPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne((r) => r.url.startsWith(`${DQ_URL}/reports/list`))
      .flush(ok(paged([dqReportSummary(), dqReportSummary({ id: 60, version: 1 })])));
    await s.render();
    // every version is a row (newest month first, the engine's order): month, version, zero admissions as a valid outcome
    expect(s.q('dq-rep-version-61')!.textContent).toContain('2026-11');
    expect(s.q('dq-rep-version-61')!.textContent).toContain('version 2');
    expect(s.q('dq-rep-version-61')!.textContent).toContain('zero admissions — a valid outcome');
    expect(s.q('dq-rep-version-60')!.textContent).toContain('version 1');
    expect(s.q('dq-rep-generate')).toBeNull();
  });

  it('smx.admin regenerates a finished month after a confirmation', async () => {
    s = setupPi(DiscoveryReportsPageComponent, { permissions: ['smx.read', 'smx.admin'] });
    s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/reports/list`)).flush(ok(paged([])));
    await s.render();
    const c = s.fixture.componentInstance;
    c.month = '2026-1';
    c.review();
    expect(c.problem()).toContain('yyyy-MM');
    c.month = '2026-11';
    c.review();
    expect(c.confirming()).toBe(true);
    c.generate();
    const post = s.http.expectOne(`${DQ_URL}/reports/generate`);
    expect(post.request.body).toEqual({ month: '2026-11' });
    post.flush(ok(dqReportSummary({ id: 62, version: 3 }), 'Report generated.'));
    s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/reports/list`)).flush(ok(paged([])));
    await s.render();
    expect(s.q('dq-rep-notice')!.textContent).toContain('version 3');
  });
});
