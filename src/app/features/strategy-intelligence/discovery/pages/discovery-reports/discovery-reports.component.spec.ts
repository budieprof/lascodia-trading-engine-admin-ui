import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { By } from '@angular/platform-browser';
import { HttpHeaders } from '@angular/common/http';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryReportsPageComponent } from './discovery-reports.component';
import { DqRegenerateComponent } from '../../components/dq-regenerate/dq-regenerate.component';
import { finishedMonths, monthName } from '../../model/discovery-view';
import { DQ_URL, dqReportSummary } from '../../testing/discovery-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${DQ_URL}/reports/list`);

describe('DiscoveryReportsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryReportsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  const regen = (setup: PiSetup<DiscoveryReportsPageComponent>) =>
    setup.fixture.debugElement.query(By.directive(DqRegenerateComponent))
      .componentInstance as DqRegenerateComponent;

  it('versions by month; zero admissions labelled valid; Regenerate shown disabled naming smx.admin', async () => {
    s = setupPi(DiscoveryReportsPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne(isList)
      .flush(ok(paged([dqReportSummary(), dqReportSummary({ id: 60, version: 1 })])));
    await s.render();
    // every version is a row (newest month first, the engine's order): month, version, zero admissions as a valid outcome
    expect(s.q('dq-rep-version-61')!.textContent).toContain('2026-11');
    expect(s.q('dq-rep-version-61')!.textContent).toContain('version 2');
    expect(s.q('dq-rep-version-61')!.textContent).toContain('Zero admissions — a valid outcome');
    // the summary, mode and policy are shown now
    expect(s.q('dq-rep-version-61')!.textContent).toContain('one idea ruled out');
    expect(s.q('dq-rep-version-61')!.textContent).toContain('Enforce · v7');
    expect(s.q('dq-rep-version-60')!.textContent).toContain('version 1');
    expect(s.q('dq-rep-version-link-61')!.getAttribute('href')).toContain(
      '/strategy-intelligence/discovery/reports/61',
    );
    const gen = s.q('dq-rep-generate') as HTMLButtonElement;
    expect(gen.disabled).toBe(true);
    expect(s.q('dq-rep-generate-reason')!.textContent).toContain('smx.admin');
  });

  it('the list Month filter never decides what is regenerated: Regenerate has its own finished-month field', async () => {
    s = setupPi(DiscoveryReportsPageComponent, { permissions: ['smx.read', 'smx.admin'] });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    const page = s.fixture.componentInstance;
    page.month = '2026-1';
    page.apply();
    expect(page.problem()).toContain('yyyy-MM');
    const g = regen(s);
    // only finished months are offered, newest first; the month to date is never one of them
    const now = new Date();
    const current = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    expect(g.months).not.toContain(current);
    expect(g.months[0]).toBe(finishedMonths()[0]);
    // a valid list filter (another finished month) is still not the month regenerated
    const filter = g.months[2];
    page.month = filter;
    (s.q('dq-rep-generate') as HTMLButtonElement).click();
    await s.render();
    expect(g.open()).toBe(true);
    // the dialog's month is its own (the filter says another month)
    expect(g.month()).toBe(g.months[0]);
    const target = g.months[1];
    g.month.set(target);
    await s.render();
    // the confirmation names the month in words and as sent (release fix), never the filter's month
    const dialog = s.el.ownerDocument.querySelector('.dialog')!;
    const title = dialog.querySelector('.dialog-title')!.textContent!;
    expect(title).toContain(`Regenerate the report for ${monthName(target)} (${target})?`);
    expect(dialog.textContent).toContain(`${monthName(target)} (${target})`);
    expect(title).not.toContain(filter);
    expect(dialog.querySelector('.cons')!.textContent).not.toContain(filter);
    // editing the list filter while the confirmation is open does not change what is sent
    page.month = g.months[3];
    g.generate();
    const post = s.http.expectOne(`${DQ_URL}/reports/generate`);
    expect(post.request.body).toEqual({ month: target });
    post.flush(ok(dqReportSummary({ id: 62, version: 3 }), 'Report generated.'));
    s.http.match(isList).forEach((r) => r.flush(ok(paged([]))));
    await s.render();
    expect(g.open()).toBe(false);
    expect(s.q('dq-rep-notice')!.textContent).toContain(`${target} is at version 3`);
    expect(s.q('dq-rep-notice')!.querySelector('a')!.getAttribute('href')).toContain('/reports/62');
  });

  it('a -409 re-reads the list and keeps the dialog open; a refusal keeps it open with the engine words', async () => {
    s = setupPi(DiscoveryReportsPageComponent, { permissions: ['smx.read', 'smx.admin'] });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    const g = regen(s);
    g.openDialog();
    g.generate();
    s.http
      .expectOne(`${DQ_URL}/reports/generate`)
      .flush(refused('Another regeneration is running.', '-409'));
    s.http.expectOne(isList).flush(ok(paged([dqReportSummary()])));
    await s.render();
    expect(g.open()).toBe(true);
    expect(g.answer()!.kind).toBe('conflict');
    expect(g.answer()!.text).toContain('read again');

    g.generate();
    s.http
      .expectOne(`${DQ_URL}/reports/generate`)
      .flush(refused('The month has not ended.', '-11'));
    await s.render();
    expect(g.open()).toBe(true);
    expect(g.answer()!.text).toBe('The month has not ended.');
  });

  it('-202 approval is pending (not a failure); a step-up keeps the dialog and says so', async () => {
    s = setupPi(DiscoveryReportsPageComponent, { permissions: ['smx.read', 'smx.admin'] });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    const g = regen(s);
    g.openDialog();
    g.generate();
    s.http
      .expectOne(`${DQ_URL}/reports/generate`)
      .flush(
        { status: false, data: null, message: 'Sent for approval.', responseCode: '-202-approval' },
        { status: 202, statusText: 'Accepted' },
      );
    await s.render();
    expect(g.open()).toBe(false);
    expect(s.q('dq-rep-notice')!.textContent).toContain('Sent for approval.');

    g.openDialog();
    g.generate();
    s.http
      .expectOne(`${DQ_URL}/reports/generate`)
      .flush(
        { status: false, message: 'step-up', responseCode: '-401-stepup' },
        { status: 401, statusText: 'Unauthorized', headers: new HttpHeaders() },
      );
    await s.render();
    expect(g.open()).toBe(true);
    expect(g.answer()!.kind).toBe('stepUp');
  });

  it('filters come from the URL (month, every version, page)', async () => {
    s = setupPi(DiscoveryReportsPageComponent, {
      permissions: ['smx.read'],
      query: { month: '2026-11', all: 'true', page: '2' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('month=2026-11');
    expect(req.request.url).not.toContain('latestOnly');
    expect(req.request.url).toContain('currentPage=2');
    req.flush(ok(paged([dqReportSummary()], 30, 2, 24)));
    await s.render();
    expect(s.q('dq-rep-scope')!.textContent).toContain('2026-11: every version');
  });
});
