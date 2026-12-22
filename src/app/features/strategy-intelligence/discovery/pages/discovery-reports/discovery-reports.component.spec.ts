import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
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

  it('smx.admin regenerates a finished month from its OWN field, after a confirmation that names the month', async () => {
    s = setupPi(DiscoveryReportsPageComponent, { permissions: ['smx.read', 'smx.admin'] });
    s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/reports/list`)).flush(ok(paged([])));
    await s.render();
    const c = s.fixture.componentInstance;
    // the list filter's month is not the month regenerated
    c.month = '2026-10';
    c.regenMonth = '2026-1';
    c.review();
    expect(c.regenProblem()).toContain('yyyy-MM');
    expect(c.confirming()).toBe(false);
    typeInto(s.q('dq-rep-regen-month'), '2026-11');
    await s.render();
    s.q('dq-rep-generate')!.click();
    await s.render();
    expect(c.confirming()).toBe(true);
    const dialog = s.el.ownerDocument.querySelector('.dialog')!;
    expect(dialog.textContent).toContain('November 2026 (2026-11)');
    expect(dialog.textContent).not.toContain('2026-10');
    // editing the field while the confirmation is open does not change what is sent
    c.regenMonth = '2026-09';
    c.generate();
    const post = s.http.expectOne(`${DQ_URL}/reports/generate`);
    expect(post.request.body).toEqual({ month: '2026-11' });
    post.flush(ok(dqReportSummary({ id: 62, version: 3 }), 'Report generated.'));
    s.http.expectOne((r) => r.url.startsWith(`${DQ_URL}/reports/list`)).flush(ok(paged([])));
    await s.render();
    expect(s.q('dq-rep-notice')!.textContent).toContain('2026-11 is at version 3');
  });
});
