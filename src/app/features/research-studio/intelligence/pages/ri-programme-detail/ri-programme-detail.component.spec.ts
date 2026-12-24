import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiProgrammeDetailPageComponent } from './ri-programme-detail.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riAutonomyChange,
  riInvestigation,
  riMandate,
  riProgramme,
  riQuestionSummary,
  typeInto,
} from '../../testing/ri-fixtures';
import { bootAt, type Harnessed } from '../../testing/ri-fixtures-f2';

const ROUTES = [{ path: 'ri/programmes/:id', component: RiProgrammeDetailPageComponent }];
const path = (url: string) => url.replace(RI_URL, '').split('?')[0];

describe('RiProgrammeDetailPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let h: Harnessed;

  afterEach(() => {
    h?.http.verify();
    TestBed.resetTestingModule();
  });

  /** Answers every outstanding read; `failB1` answers the B1 routes with a plain 404 (an ordinary error now). */
  function flushReads(programme: object = ok(riProgramme()), failB1 = false): void {
    for (let round = 0; round < 3; round++)
      for (const r of h.http.match(() => true)) {
        const p = path(r.request.url);
        if (p === '/programmes/3') r.flush(programme);
        else if (p === '/mandates/12') r.flush(ok(riMandate()));
        else if (p === '/mandates/list') r.flush(ok(paged([riMandate()])));
        else if (p === '/triggers/list' || p === '/investigations/list') {
          if (failB1) r.flush(null, { status: 404, statusText: 'Not Found' });
          else if (p === '/triggers/list') r.flush(ok(paged([])));
          else r.flush(ok(paged([riInvestigation()])));
        } else if (p === '/questions/list') {
          // Gaps round 2: the programme's own questions, filtered by the engine.
          expect(r.request.url).toContain('programmeId=3');
          r.flush(ok(paged([riQuestionSummary()], 30, 1, 25)));
        } else if (p === '/autonomy/changes')
          r.flush(ok([riAutonomyChange(), riAutonomyChange({ id: 6, subjectKey: '99' })]));
        else throw new Error(`unexpected ${r.request.url}`);
      }
  }

  it('shows the programme, its mandate budgets, mandates, investigations and its own autonomy history', async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read']);
    expect(h.q('rs-panel-loading')).not.toBeNull();
    flushReads();
    await h.render();
    expect(h.q('ri-programme-detail')!.textContent).toContain('EURUSD H1 edge programme');
    // One value per column: symbols, then the period in hours.
    expect(h.q('ri-programme-watches')!.textContent).toContain('EURUSD');
    expect(h.q('ri-programme-watches')!.textContent).toContain('24');
    expect(h.q('ri-programme-triggers-json')!.textContent).toContain('"cadenceHours": 24');
    expect(h.q('ri-programme-state')!.textContent).toContain('Last triggered 2026-12-16 06:00 UTC');
    expect(h.q('ri-programme-detail')!.textContent).toContain('eurusd-h1');
    expect(h.q('ri-budget')).not.toBeNull();
    expect(h.q('ri-programme-mandates')!.textContent).toContain('#12');
    expect(h.q('ri-programme-investigations')!.textContent).toContain('Compression vs momentum');
    // Its questions come from questions/list?programmeId=3; more than shown links to memory filtered by it.
    expect(h.q('ri-programme-question-41')!.textContent).toContain(
      'Does compression add to momentum',
    );
    expect(h.q('ri-programme-questions-cap')!.textContent).toContain('1 of 30 questions shown');
    expect(h.q('ri-programme-questions-all')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/findings?qprogramme=3',
    );
    const autonomy = h.q('ri-programme-autonomy-rows')!.textContent!;
    expect(autonomy).toContain('L1 → L2');
    expect(h.el().querySelectorAll('[data-testid="ri-programme-autonomy-rows"] li').length).toBe(1);
    expect(h.q('ri-programme-pause')).toBeNull();
    // Kit anatomy: the related-records trail names the mandate; the KPI strip reads the mandate's budget.
    expect(h.el().querySelector('nav[aria-label="Related records"]')!.textContent).toContain('#12');
    expect(h.q('ri-programme-kpi-trials')).not.toBeNull();
    expect(h.q('ri-programme-rail-links')!.textContent).toContain('Mandate');
  });

  it('a quiet refresh that fails keeps the programme and says it could not refresh', async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read']);
    flushReads();
    await h.render();
    (h.harness.routeDebugElement!.componentInstance as RiProgrammeDetailPageComponent).load(true);
    flushReads(refused('db down', '-500'));
    await h.render();
    expect(h.q('ri-programme-detail')!.textContent).toContain('EURUSD H1 edge programme');
    expect(h.q('ri-stale')!.textContent).toContain('db down');
  });

  it('triggers and investigations are served: a 404 there is an ordinary failure state', async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read']);
    flushReads(ok(riProgramme()), true);
    await h.render();
    expect(h.q('ri-pending')).toBeNull();
    expect(
      h.el().querySelectorAll('[data-testid="rs-panel-notFound"], [data-testid="rs-panel-error"]')
        .length,
    ).toBe(2);
  });

  it("a person's pause is shown apart from idle dormancy; no watches is said in words", async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read']);
    flushReads(
      ok(
        riProgramme({
          status: 'Dormant',
          pausedAtUtc: '2026-12-16T09:00:00Z',
          pausedBy: 'owner@house',
          dormantSinceUtc: '2026-12-16T09:00:00Z',
          recoveredAtUtc: '2026-12-16T01:00:00Z',
          watchesJson: '[]',
          definitionKey: null,
        }),
      ),
    );
    await h.render();
    const state = h.q('ri-programme-state')!.textContent!;
    expect(state).toContain('Paused by owner@house at 2026-12-16 09:00 UTC');
    expect(state).not.toContain('Dormant (idle)');
    expect(state).toContain('Recovered after a restart');
    expect(h.q('ri-programme-no-watches')).not.toBeNull();
  });

  it('a missing programme is "not found"', async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read']);
    flushReads(refused('Programme not found', '-14'));
    await h.render();
    expect(h.q('rs-panel-notFound')).not.toBeNull();
  });

  it('closing needs a reason and REVOKE; the body carries the version', async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programme-revoke')!.click();
    await h.render();
    expect(h.q('rs-reason-dialog')!.textContent).toContain('mandates are REVOKED');
    typeInto(h.q('rs-reason'), 'Question answered');
    await h.render();
    expect((h.q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    typeInto(h.q('typed-confirm'), 'REVOKE');
    await h.render();
    (h.q('rs-reason-confirm') as HTMLButtonElement).click();
    await h.render();
    const post = h.http.expectOne(`${RI_URL}/programmes/3/revoke`);
    expect(post.request.body).toEqual({ expectedVersion: 2, reason: 'Question answered' });
    post.flush(ok(riProgramme({ status: 'Closed', version: 3 })));
    await h.render();
    flushReads();
    await h.render();
    expect(h.q('ri-programme-closed')).not.toBeNull();
  });

  it('pausing needs a reason and the typed word PAUSE', async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programme-pause')!.click();
    await h.render();
    expect(h.q('typed-confirm')).not.toBeNull();
    typeInto(h.q('rs-reason'), 'Maintenance window');
    await h.render();
    const confirm = h.q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    typeInto(h.q('typed-confirm'), 'PAUS');
    await h.render();
    expect(h.q('rs-reason-dialog')!.textContent).toContain('Type PAUSE to confirm.');
    expect(confirm.disabled).toBe(true);
    typeInto(h.q('typed-confirm'), 'PAUSE');
    await h.render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await h.render();
    const post = h.http.expectOne(`${RI_URL}/programmes/3/pause`);
    expect(post.request.body).toEqual({ expectedVersion: 2, reason: 'Maintenance window' });
    post.flush(ok(riProgramme({ status: 'Dormant', version: 3 })));
    await h.render();
    flushReads();
    await h.render();
  });

  it('the close dialog starts on Cancel and shows no problem before anything is typed', async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programme-revoke')!.click();
    await h.render();
    expect(h.q('rs-reason-cancel')!.hasAttribute('data-autofocus')).toBe(true);
    // the typed-word INSTRUCTION is shown (the typed-confirm label); no PROBLEM line is, before anything is typed
    expect(h.q('typed-confirm')).not.toBeNull();
    expect(h.el().querySelector('[data-testid="rs-reason-dialog"] .problem')).toBeNull();
    expect((h.q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
  });

  it('edits through a confirm step; a version conflict reloads', async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programme-edit-open')!.click();
    await h.render();
    typeInto(h.q('ri-programme-edit-name'), '');
    await h.render();
    expect((h.q('ri-programme-edit-send') as HTMLButtonElement).disabled).toBe(true);
    typeInto(h.q('ri-programme-edit-name'), 'Renamed');
    await h.render();
    h.q('ri-programme-edit-send')!.click();
    await h.render();
    h.button('Save')!.click();
    await h.render();
    const put = h.http.expectOne(`${RI_URL}/programmes/3`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toMatchObject({ expectedVersion: 2, name: 'Renamed', mandateId: 12 });
    // Watches untouched: null = the engine keeps them.
    expect(put.request.body.watches).toBeNull();
    put.flush(refused('The programme changed since it was read (version conflict).', '-409'));
    await h.render();
    flushReads();
    await h.render();
    expect(h.q('ri-programme-notice')!.textContent).toContain('changed since this page loaded');
  });

  it('an edited watch is sent; an unchanged one is not', async () => {
    h = await bootAt(ROUTES, '/ri/programmes/3', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programme-edit-open')!.click();
    await h.render();
    expect((h.q('ri-programme-edit-watches-symbols-0') as HTMLInputElement).value).toBe('EURUSD');
    typeInto(h.q('ri-programme-edit-watches-hours-0'), '0');
    await h.render();
    expect(h.q('ri-programme-edit-watches-problems')!.textContent).toContain('every 1–8760 hours');
    expect((h.q('ri-programme-edit-send') as HTMLButtonElement).disabled).toBe(true);
    typeInto(h.q('ri-programme-edit-watches-hours-0'), '12');
    h.q('ri-programme-edit-watches-add')!.click();
    await h.render();
    h.q('ri-programme-edit-watches-remove-1')!.click();
    await h.render();
    h.q('ri-programme-edit-send')!.click();
    await h.render();
    h.button('Save')!.click();
    await h.render();
    const put = h.http.expectOne(`${RI_URL}/programmes/3`);
    expect(put.request.body.watches).toEqual([
      {
        kind: 'Periodic',
        symbols: ['EURUSD'],
        timeframe: null,
        family: null,
        studyIds: [],
        strategyIds: [],
        sources: [],
        everyHours: 12,
        note: null,
      },
    ]);
    put.flush(ok(riProgramme({ version: 3 }), 'Programme saved.'));
    await h.render();
    flushReads();
    await h.render();
  });
});
