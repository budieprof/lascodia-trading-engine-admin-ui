import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiStopsPageComponent } from './ri-stops.component';
import { RI_URL, ok, paged, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import {
  riOperationalStop,
  riStopSuite,
  riStopSummary,
  riStopTable,
  riT14Readiness,
} from '../../testing/ri-fixtures-stopping';

const LIST = (r: { urlWithParams: string }) => r.urlWithParams.startsWith(`${RI_URL}/stops/list?`);

describe('RiStopsPageComponent (RI-10 stops, table, suite, T14, POST stops/events)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(perms = ['intel.read']): Promise<void> {
    p = await routedPage(RiStopsPageComponent, 'stops', '/ri/stops', perms);
  }

  function flushAll(): void {
    p.http.expectOne(LIST).flush(ok(paged([riStopSummary(), riOperationalStop()])));
    p.http.expectOne(`${RI_URL}/stops/table`).flush(ok(riStopTable()));
    p.http.expectOne(`${RI_URL}/stop-benchmark/suite`).flush(ok(riStopSuite()));
    p.http.expectOne(`${RI_URL}/stops/t14/readiness`).flush(ok(riT14Readiness()));
  }

  it('lists stops with the scientific conclusion apart from the operational reason; no event form without intel.admin', async () => {
    await open();
    flushAll();
    await p.render();
    expect(p.q('ri-stop-conclusion-7')!.textContent).toContain('rejected for scope');
    expect(p.q('ri-stop-operational-7')!.textContent).toContain('—');
    expect(p.q('ri-stop-conclusion-8')!.textContent).toContain('not assessed');
    expect(p.q('ri-stop-operational-8')!.textContent).toContain('budget expired');
    expect(p.q('ri-stop-row-7')!.textContent).toContain('design:4');
    expect(p.q('ri-stops-rules')!.textContent).toContain('Already answered: close');
    expect(p.q('ri-stops-suite')!.textContent).toContain('20 pair(s)');
    expect(p.q('ri-stops-t14')!.textContent).toContain('missing');
    expect(p.q('ri-stops-event-form')).toBeNull();
    expect(p.q('ri-stops-event-open')).toBeNull();
    // the override is named with its key instead of vanishing
    expect(p.q('ri-stops-event-needs')!.textContent).toContain('intel.admin');
  });

  it('KPIs come from the engine totals over every matching stop, incl. those awaiting authority', async () => {
    await open();
    p.http.expectOne(LIST).flush(
      ok({
        ...paged([riStopSummary(), riOperationalStop()], 60),
        totals: {
          total: 60,
          byStatus: { Active: 41, Reopened: 12, Superseded: 5, Invalidated: 2 },
          bySituation: {},
          byAction: { Waiting: 9, Closed: 30 },
          operational: 14,
          scientific: 46,
          awaitingAuthority: 3,
          computedAtUtc: '2026-12-23T10:00:00Z',
        },
      }),
    );
    p.http.expectOne(`${RI_URL}/stops/table`).flush(ok(riStopTable()));
    p.http.expectOne(`${RI_URL}/stop-benchmark/suite`).flush(ok(riStopSuite()));
    p.http.expectOne(`${RI_URL}/stops/t14/readiness`).flush(ok(riT14Readiness()));
    await p.render();
    expect(p.q('ri-stops-kpi-authority')!.textContent).toContain('3');
    expect(p.el().textContent).toContain('41');
    expect(p.el().textContent).not.toContain('over the 2 shown');
  });

  it('shows each stop’s action, when it stopped (UTC) and links every related record', async () => {
    await open();
    flushAll();
    await p.render();
    const row = p.q('ri-stop-row-7')!;
    expect(row.textContent).toContain('Closed');
    expect(row.textContent).toContain('UTC');
    const hrefs = [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/research-studio/intelligence/stops/7');
    expect(hrefs).toContain('/research-studio/intelligence/questions/41');
    expect(hrefs).toContain('/research-studio/intelligence/findings/101');
    expect(hrefs).toContain('/research-studio/intelligence/designs/3');
    expect(hrefs).toContain('/research-studio/intelligence/designs/4'); // last event design:4
    expect(p.q('ri-stops-table')!.querySelector('caption')!.textContent).not.toContain('UTC');
    expect(p.q('ri-stops-pager')!.textContent).toContain('Showing 1–2');
  });

  it('a failed quiet refresh keeps the rows and says it could not refresh', async () => {
    await open();
    flushAll();
    await p.render();
    (p.el().querySelector('app-refresh-button button') as HTMLButtonElement).click();
    await p.render();
    p.http.expectOne(LIST).flush(refused('engine busy', '-500'));
    p.http.expectOne(`${RI_URL}/stops/table`).flush(ok(riStopTable()));
    p.http.expectOne(`${RI_URL}/stop-benchmark/suite`).flush(ok(riStopSuite()));
    p.http.expectOne(`${RI_URL}/stops/t14/readiness`).flush(ok(riT14Readiness()));
    await p.render();
    expect(p.q('ri-stop-row-7')).not.toBeNull();
    expect(p.q('ri-stops-stale')!.textContent).toContain('engine busy');
  });

  it('a bad filter is refused in place; an unknown situation from the engine is its -11 message', async () => {
    await open();
    flushAll();
    await p.render();
    typeInto(p.q('ri-stops-investigation'), 'abc');
    await p.render();
    (p.el().querySelector('form.filters button[type="submit"]') as HTMLButtonElement).click();
    await p.render();
    expect(p.el().textContent).toContain('positive whole number');
    typeInto(p.q('ri-stops-investigation'), '');
    await p.render();
    (p.el().querySelector('form.filters button[type="submit"]') as HTMLButtonElement).click();
    await p.render();
    p.http.expectOne(LIST).flush(refused('situation is Duplicate, …', '-11'));
    await p.render();
    expect(p.el().textContent).toContain('situation is Duplicate');
  });

  /** The confirm button of the open confirmation dialog. */
  const confirmButton = () =>
    p
      .el()
      .ownerDocument.querySelector(
        '[role="dialog"] .dialog-actions .btn-primary',
      ) as HTMLButtonElement;

  async function openForm(): Promise<void> {
    (p.q('ri-stops-event-open') as HTMLButtonElement).click();
    await p.render();
  }

  it('intel.admin posts a reopening event with a reason and the typed word REOPEN (engine gaps/ri stores the reason)', async () => {
    await open(['intel.read', 'intel.admin']);
    flushAll();
    await p.render();
    await openForm();
    (p.q('ri-ev-review') as HTMLButtonElement).click();
    await p.render();
    expect(p.el().textContent).toContain('Key is required.');
    typeInto(p.q('ri-ev-key'), 'costs-2026-12');
    typeInto(p.q('ri-ev-subject'), 'assumption:costs');
    typeInto(p.q('ri-ev-touches'), 'question:41');
    await p.render();
    (p.q('ri-ev-review') as HTMLButtonElement).click();
    await p.render();
    const doc = p.el().ownerDocument;
    expect(doc.querySelector('[data-testid="ri-ev-reason"]')).not.toBeNull();
    // no problem printed before anything is typed; the confirm stays disabled
    // (the typed field's own label reads "Type REOPEN to confirm"; a problem is a `.bad` line)
    expect(doc.querySelector('[data-testid="ri-ev-confirm"] .bad')).toBeNull();
    expect(confirmButton().disabled).toBe(true);
    // focus starts on Cancel (the safe button)
    expect(doc.querySelector('[role="dialog"] [data-autofocus]')!.textContent).toContain('Cancel');
    typeInto(doc.querySelector('[data-testid="typed-confirm"]'), 'REOPEN');
    typeInto(doc.querySelector('[data-testid="ri-ev-reason"]'), 'abc');
    await p.render();
    // a reason under 5 characters is named and keeps the confirm disabled
    expect(doc.querySelector('[data-testid="ri-ev-reason-problem"]')!.textContent).toContain(
      'at least 5',
    );
    expect(confirmButton().disabled).toBe(true);
    typeInto(doc.querySelector('[data-testid="ri-ev-reason"]'), 'the cost assumption was revised');
    await p.render();
    confirmButton().click();
    await p.render();
    const post = p.http.expectOne((r) => r.method === 'POST' && r.url === `${RI_URL}/stops/events`);
    expect(post.request.body).toMatchObject({
      key: 'costs-2026-12',
      kind: 'AssumptionChanged',
      subjectRef: 'assumption:costs',
      touches: ['question:41'],
      reason: 'the cost assumption was revised',
    });
    post.flush(
      ok({
        evaluated: 2,
        reopened: 1,
        invalidated: 0,
        replayed: 0,
        noAuthority: 1,
        wokenInvestigationIds: [23],
      }),
    );
    await p.render();
    p.http.expectOne(LIST).flush(ok(paged([riStopSummary()])));
    await p.render();
    expect(p.q('ri-ev-notice')!.textContent).toContain('1 reopened');
    expect(p.q('ri-ev-notice')!.textContent).toContain('1 waiting for authority');
    expect(p.q('ri-ev-notice')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/investigations/23',
    );
  });

  it('stopping off: the engine’s -11 stays in the dialog', async () => {
    await open(['intel.read', 'intel.admin']);
    flushAll();
    await p.render();
    await openForm();
    typeInto(p.q('ri-ev-key'), 'k');
    typeInto(p.q('ri-ev-subject'), 's');
    await p.render();
    (p.q('ri-ev-review') as HTMLButtonElement).click();
    await p.render();
    const doc = p.el().ownerDocument;
    typeInto(doc.querySelector('[data-testid="typed-confirm"]'), 'REOPEN');
    typeInto(doc.querySelector('[data-testid="ri-ev-reason"]'), 'a verified repair');
    await p.render();
    confirmButton().click();
    await p.render();
    p.http
      .expectOne((r) => r.method === 'POST')
      .flush(refused('Research stopping is off (ResearchStoppingOptions:Enabled).', '-11'));
    await p.render();
    expect(doc.querySelector('[data-testid="ri-ev-error"]')!.textContent).toContain(
      'Research stopping is off',
    );
  });
});
