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

  it('intel.admin posts a reopening event with a reason and the typed word REOPEN', async () => {
    await open(['intel.read', 'intel.admin']);
    flushAll();
    await p.render();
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
    typeInto(doc.querySelector('[data-testid="rs-reason"]'), 'Cost model changed upstream');
    typeInto(doc.querySelector('[data-testid="typed-confirm"]'), 'REOPEN');
    await p.render();
    (doc.querySelector('[data-testid="rs-reason-confirm"]') as HTMLButtonElement).click();
    await p.render();
    const post = p.http.expectOne((r) => r.method === 'POST' && r.url === `${RI_URL}/stops/events`);
    expect(post.request.body).toMatchObject({
      key: 'costs-2026-12',
      kind: 'AssumptionChanged',
      subjectRef: 'assumption:costs',
      touches: ['question:41'],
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
  });

  it('stopping off: the engine’s -11 stays in the dialog', async () => {
    await open(['intel.read', 'intel.admin']);
    flushAll();
    await p.render();
    typeInto(p.q('ri-ev-key'), 'k');
    typeInto(p.q('ri-ev-subject'), 's');
    await p.render();
    (p.q('ri-ev-review') as HTMLButtonElement).click();
    await p.render();
    const doc = p.el().ownerDocument;
    typeInto(doc.querySelector('[data-testid="rs-reason"]'), 'Trying it out');
    typeInto(doc.querySelector('[data-testid="typed-confirm"]'), 'REOPEN');
    await p.render();
    (doc.querySelector('[data-testid="rs-reason-confirm"]') as HTMLButtonElement).click();
    await p.render();
    p.http
      .expectOne((r) => r.method === 'POST')
      .flush(refused('Research stopping is off (ResearchStoppingOptions:Enabled).', '-11'));
    await p.render();
    expect(doc.querySelector('[data-testid="rs-reason-error"]')!.textContent).toContain(
      'Research stopping is off',
    );
  });
});
