import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiProgrammesPageComponent } from './ri-programmes.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riAutonomyChange,
  riIdentity,
  riMandate,
  riPolicy,
  riProgramme,
  riQuestionSummary,
  riStatus,
  typeInto,
} from '../../testing/ri-fixtures';
import { bootAt, type Harnessed } from '../../testing/ri-fixtures-f2';

const ROUTES = [{ path: 'ri/programmes', component: RiProgrammesPageComponent }];
const path = (url: string) => url.replace(RI_URL, '').split('?')[0];

describe('RiProgrammesPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let h: Harnessed;

  afterEach(() => {
    h?.http.verify();
    TestBed.resetTestingModule();
  });

  function flushReads(): void {
    for (const r of h.http.match(() => true)) {
      const p = path(r.request.url);
      if (p === '/policy') r.flush(ok(riPolicy()));
      else if (p === '/agent-identities') r.flush(ok([riIdentity()]));
      else if (p === '/autonomy/changes') r.flush(ok([riAutonomyChange()]));
      else if (p === '/programmes/list')
        r.flush(
          ok({
            ...paged([riProgramme()]),
            totals: {
              total: 9,
              byStatus: { Active: 4, Paused: 5 },
              computedAtUtc: '2026-12-23T10:00:00Z',
            },
          }),
        );
      else if (p === '/programme-definitions') {
        r.flush(
          ok([
            {
              key: 'eurusd-h1',
              name: 'EURUSD H1 edge',
              question: 'Is there an edge?',
              description: 'Built-in',
              autoInstallForHouse: true,
              watches: null,
              installedProgrammeId: null,
            },
          ]),
        );
      } else if (p === '/mandates/list')
        r.flush(
          ok({
            ...paged([riMandate()]),
            // Engine gaps/ri: the counts are the engine's over every mandate, not the one on the page.
            totals: {
              total: 30,
              byStatus: { Active: 12, Expired: 18 },
              activeNearBudget: 5,
              activeExpiringWithin7Days: 2,
              nearBudgetShare: 0.8,
              computedAtUtc: '2026-12-23T10:00:00Z',
            },
          }),
        );
      else if (p === '/admin/status') r.flush(ok(riStatus()));
      else throw new Error(`unexpected ${r.request.url}`);
    }
  }

  it('shows autonomy, the policy (stored vs effective), programmes and mandates; read-only without intel.mandate', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read']);
    // First paint: the kit skeleton in the shape of the tables to come (kit §9).
    expect(h.q('rk-skeleton-table')).not.toBeNull();
    flushReads();
    await h.render();
    expect(h.q('ri-programmes-maxlevel')!.textContent).toContain('L3');
    expect(h.q('ri-programmes-identities')!.textContent).toContain('ri-agent-researcher');
    expect(h.q('ri-programmes-autonomy-rows')!.textContent).toContain('L1 → L2');
    expect(h.q('ri-programmes-policy-values')!.textContent).toContain('Mandate max trials');
    expect(h.q('ri-programmes-policy')!.textContent).toContain('defaults apply until a person');
    expect(h.q('ri-programmes-list')!.textContent).toContain('EURUSD H1 edge programme');
    expect(h.q('ri-programmes-mandate-12')!.textContent).toContain('Compute 88 % used');
    expect(h.q('ri-programmes-policy-readonly')).not.toBeNull();
    expect(h.q('ri-programmes-policy-edit')).toBeNull();
    expect(h.q('ri-programmes-issue-open')).toBeNull();
    expect(h.q('ri-programmes-create-open')).toBeNull();
    // B1 / RI-7 policy fields and the programme's life-cycle state.
    expect(h.q('ri-programmes-policy-briefing')!.textContent).toContain('07:00 in Europe/London');
    expect(h.q('ri-programmes-policy-caps')!.textContent).toContain('10 % of account risk');
    expect(h.q('ri-programmes-policy-caps')!.textContent).toContain(
      '0.01 lot cap for the first 20',
    );
    expect(h.q('ri-programmes-policy-deployment')!.textContent).toContain('Running');
    expect(h.q('ri-programmes-list')!.textContent).toContain('eurusd-h1');
    expect(h.q('ri-programmes-state-3')!.textContent).toContain(
      'Last triggered 2026-12-16 06:00 UTC',
    );
    // Kit anatomy: one KPI strip, the deployment state links to its page, identities link to their runs.
    expect(h.el().textContent).toContain('Active mandates');
    expect(
      h.q('ri-programmes-policy-deployment')!.querySelector('a')!.getAttribute('href'),
    ).toContain('/research-studio/intelligence/deployment');
    expect(h.q('ri-programmes-identities')!.querySelector('a')!.getAttribute('href')).toContain(
      'role=Researcher',
    );
    // The write keys are named, not hidden silently.
    expect(h.el().textContent).toContain('need');
  });

  it('KPIs are the engine totals over the whole lists, never the rows on the page', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read']);
    flushReads();
    await h.render();
    expect(h.q('ri-programmes-kpi-active-programmes')!.textContent).toContain('4');
    expect(h.q('ri-programmes-kpi-active-programmes')!.closest('li')!.textContent).toContain(
      'of 9',
    );
    expect(h.q('ri-programmes-kpi-active-mandates')!.textContent).toContain('12');
    expect(h.q('ri-programmes-kpi-near-budget')!.textContent).toContain('5');
    expect(h.q('ri-programmes-kpi-expiring')!.textContent).toContain('2');
  });

  /** The issue form's picker reads: programmes and questions, a page of 200 each (the RI page size, gaps round 2). */
  function flushPickers(
    programmes = [riProgramme()],
    questions = [riQuestionSummary()],
    programmeId: number | null = null,
  ): void {
    const pr = h.http.expectOne(
      (r) => path(r.url) === '/programmes/list' && r.url.includes('itemCountPerPage=200'),
    );
    pr.flush(ok(paged(programmes)));
    const qr = h.http.expectOne((r) => path(r.url) === '/questions/list');
    expect(qr.request.url).toContain('itemCountPerPage=200');
    if (programmeId === null) expect(qr.request.url).not.toContain('programmeId=');
    else expect(qr.request.url).toContain(`programmeId=${programmeId}`);
    qr.flush(ok(paged(questions)));
  }

  /** The question list re-read for another programme (the engine filters by `programmeId`). */
  function flushQuestionsFor(programmeId: number, questions = [riQuestionSummary()]): void {
    const qr = h.http.expectOne((r) => path(r.url) === '/questions/list');
    expect(qr.request.url).toContain(`programmeId=${programmeId}`);
    qr.flush(ok(paged(questions)));
  }

  /** Chooses the option whose text starts with `text` (ngValue selects). */
  function pick(el: Element | null, text: string): void {
    const sel = el as HTMLSelectElement;
    const i = [...sel.options].findIndex((o) => (o.textContent ?? '').trim().startsWith(text));
    if (i < 0) throw new Error(`pick: no option "${text}"`);
    sel.selectedIndex = i;
    sel.dispatchEvent(new Event('change'));
  }

  it('the issue form preseeds the programme from the mandate filter and names one it could not list', async () => {
    h = await bootAt(ROUTES, '/ri/programmes?programmeId=77', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programmes-issue-open')!.click();
    await h.render();
    // The preseeded programme scopes the question list on the server (gaps round 2).
    flushPickers([riProgramme()], [], 77);
    await h.render();
    const sel = h.q('ri-programmes-issue-form-programme') as HTMLSelectElement;
    expect(sel.options[sel.selectedIndex].textContent).toContain(
      'Programme #77 — not in the list read (hidden from you, missing or not shown)',
    );
    expect(h.q('ri-programmes-issue-form-question-note')!.textContent).toContain(
      'Programme #77 has no questions you can see yet.',
    );
    // A failed question read is said in words, never an empty list.
    typeInto(h.q('ri-programmes-issue-form-question-search'), 'momentum');
    await new Promise((r) => setTimeout(r, 450));
    const qr = h.http.expectOne((r) => path(r.url) === '/questions/list');
    expect(qr.request.url).toContain('search=momentum');
    expect(qr.request.url).toContain('programmeId=77');
    qr.flush(refused('Questions are switched off.', '-503'));
    await h.render();
    expect(h.q('ri-programmes-issue-form-question-note')!.textContent).toContain(
      'Questions could not be read: Questions are switched off.',
    );
  });

  it('the policy edit opens in a side drawer; closing it discards the draft', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    expect(h.q('ri-programmes-policy-drawer')).toBeNull();
    h.q('ri-programmes-policy-edit')!.click();
    await h.render();
    const drawer = h.q('ri-programmes-policy-drawer')!;
    expect(drawer.getAttribute('role')).toBe('dialog');
    expect(drawer.textContent).toContain('Change the standing policy');
    expect(drawer.querySelector('[data-testid="ri-programmes-policy-form"]')).not.toBeNull();
    typeInto(h.q('ri-programmes-policy-maxStepsPerRun'), '40');
    await h.render();
    expect(h.q('ri-programmes-policy-diff')).not.toBeNull();
    (drawer.querySelector('button.close') as HTMLButtonElement).click();
    await h.render();
    expect(h.q('ri-programmes-policy-drawer')).toBeNull();
    expect(h.q('ri-programmes-policy-form')).toBeNull();
    // Reopening starts from the stored policy again.
    h.q('ri-programmes-policy-edit')!.click();
    await h.render();
    expect(h.q('ri-programmes-policy-diff')).toBeNull();
  });

  it('filters and pages are kept in the URL', async () => {
    h = await bootAt(ROUTES, '/ri/programmes?status=Dormant&mandatePage=2', ['intel.read']);
    for (const r of h.http.match(() => true)) {
      if (path(r.request.url) === '/programmes/list')
        expect(r.request.url).toContain('status=Dormant');
      if (path(r.request.url) === '/mandates/list')
        expect(r.request.url).toContain('currentPage=2');
    }
    flushReads();
    await h.render();
    expect((h.q('ri-programmes-status-filter') as HTMLSelectElement).value).toBe('Dormant');
  });

  it('the policy dialog starts on Cancel and shows no typed-word problem before anything is typed', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programmes-policy-edit')!.click();
    await h.render();
    typeInto(h.q('ri-programmes-policy-maxStepsPerRun'), '40');
    await h.render();
    h.q('ri-programmes-policy-review')!.click();
    await h.render();
    expect(h.q('rs-reason-cancel')!.hasAttribute('data-autofocus')).toBe(true);
    expect(
      h.el().ownerDocument.querySelector('[data-testid="rs-reason-dialog"] .problem'),
    ).toBeNull();
    typeInto(h.q('rs-reason'), 'Shorter runs please');
    await h.render();
    expect((h.q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
  });

  it('failures are their own states — a 404 is an error now that every route is served', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read']);
    for (const r of h.http.match(() => true)) {
      const p = path(r.request.url);
      if (p === '/programme-definitions') r.flush(null, { status: 404, statusText: 'Not Found' });
      else if (p === '/policy') r.flush(refused('boom', '-500'));
      else r.flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    }
    await h.render();
    expect(h.q('rs-panel-error')!.textContent).toContain('boom');
    expect(h.q('rs-panel-forbidden')).not.toBeNull();
    expect(
      h.el().querySelectorAll('[data-testid="rs-panel-notFound"], [data-testid="rs-panel-error"]')
        .length,
    ).toBeGreaterThan(1);
    expect(h.q('ri-pending')).toBeNull();
    expect(h.q('rs-panel-empty')).toBeNull();
  });

  it('the briefing schedule, confirmation threshold and risk caps are part of the optional policy edit', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programmes-policy-edit')!.click();
    await h.render();
    typeInto(h.q('ri-programmes-policy-tz'), '');
    await h.render();
    expect(h.q('ri-programmes-policy-problems')!.textContent).toContain('Briefing time zone');
    typeInto(h.q('ri-programmes-policy-tz'), 'America/New_York');
    const hour = h.q('ri-programmes-policy-briefingLocalHour') as HTMLSelectElement;
    hour.value = hour.options[6].value;
    hour.dispatchEvent(new Event('change'));
    typeInto(h.q('ri-programmes-policy-researchRiskSharePct'), '5');
    (h.q('ri-programmes-policy-ddpause') as HTMLInputElement).click();
    await h.render();
    expect(h.q('ri-programmes-policy-problems')).toBeNull();
    h.q('ri-programmes-policy-review')!.click();
    await h.render();
    typeInto(h.q('rs-reason'), 'Briefing for the New York desk');
    typeInto(h.q('typed-confirm'), 'CHANGE POLICY');
    await h.render();
    (h.q('rs-reason-confirm') as HTMLButtonElement).click();
    await h.render();
    const put = h.http.expectOne(`${RI_URL}/policy`);
    expect(put.request.body).toEqual({
      briefingLocalHour: 6,
      researchRiskSharePct: 5,
      briefingTimeZoneId: 'America/New_York',
      researchDrawdownAutoPause: false,
      expectedVersion: 5,
      reason: 'Briefing for the New York desk',
    });
    put.flush(ok(riPolicy({ version: 6 }), 'Policy updated.'));
    await h.render();
  });

  it('a policy change sends only the changed fields after a reason and CHANGE POLICY', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programmes-policy-edit')!.click();
    await h.render();
    typeInto(h.q('ri-programmes-policy-mandateMaxTrials'), '999999999');
    await h.render();
    expect(h.q('ri-programmes-policy-problems')!.textContent).toContain('between 0 and 1000000');
    expect((h.q('ri-programmes-policy-review') as HTMLButtonElement).disabled).toBe(true);
    typeInto(h.q('ri-programmes-policy-mandateMaxTrials'), '150');
    await h.render();
    expect(h.q('ri-programmes-policy-diff')!.textContent).toContain('200 → 150');
    h.q('ri-programmes-policy-review')!.click();
    await h.render();
    typeInto(h.q('rs-reason'), 'Tighter trial ceiling this quarter');
    await h.render();
    const confirm = h.q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    typeInto(h.q('typed-confirm'), 'CHANGE POLICY');
    await h.render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await h.render();
    const put = h.http.expectOne(`${RI_URL}/policy`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({
      mandateMaxTrials: 150,
      expectedVersion: 5,
      reason: 'Tighter trial ceiling this quarter',
    });
    put.flush(ok(riPolicy({ mandateMaxTrials: 150, version: 6 }), 'Policy updated.'));
    await h.render();
    expect(h.q('ri-programmes-notice')!.textContent).toContain('Policy updated.');
    expect(h.q('ri-programmes-policy-form')).toBeNull();
  });

  it('a stale policy write reloads and says so', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programmes-policy-edit')!.click();
    await h.render();
    typeInto(h.q('ri-programmes-policy-maxStepsPerRun'), '40');
    await h.render();
    h.q('ri-programmes-policy-review')!.click();
    await h.render();
    typeInto(h.q('rs-reason'), 'Shorter runs please');
    typeInto(h.q('typed-confirm'), 'CHANGE POLICY');
    await h.render();
    (h.q('rs-reason-confirm') as HTMLButtonElement).click();
    await h.render();
    h.http
      .expectOne(`${RI_URL}/policy`)
      .flush(refused('The policy changed since it was read (version conflict).', '-409'));
    await h.render();
    h.http.expectOne(`${RI_URL}/policy`).flush(ok(riPolicy({ version: 7 })));
    await h.render();
    expect(h.q('ri-programmes-notice')!.textContent).toContain('changed since this page loaded');
  });

  it('issuing a mandate: policy problems block it, ISSUE gates it, the spec is sent', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programmes-issue-open')!.click();
    await h.render();
    flushPickers();
    await h.render();
    expect(h.q('ri-programmes-issue-problems')!.textContent).toContain('Give the mandate a title.');
    // Programme and question are real pickers over the engine's lists (issue only; narrow/extend keep them).
    pick(h.q('ri-programmes-issue-form-programme'), '#3 EURUSD H1 edge programme');
    // Choosing the programme re-reads its own questions (questions/list?programmeId=3).
    flushQuestionsFor(3);
    await h.render();
    expect(h.q('ri-programmes-issue-form-question-note')!.textContent).toContain(
      'The questions of programme #3.',
    );
    pick(h.q('ri-programmes-issue-form-question'), '#41 Does compression');
    await h.render();
    typeInto(h.q('ri-programmes-issue-form-title'), 'Retest T19 on 2025 data');
    typeInto(h.q('ri-programmes-issue-form-trials'), '500');
    await h.render();
    expect(h.q('ri-programmes-issue-problems')!.textContent).toContain(
      'above the policy ceiling 200',
    );
    typeInto(h.q('ri-programmes-issue-form-trials'), '30');
    await h.render();
    expect(h.q('ri-programmes-issue-problems')).toBeNull();
    const send = h.q('ri-programmes-issue-send') as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    send.click();
    await h.render();
    // ONE confirm: what changes, then the typed word; no request before it.
    expect(h.button('Issue')!.disabled).toBe(true);
    typeInto(h.q('typed-confirm'), 'ISSUE');
    await h.render();
    h.button('Issue')!.click();
    await h.render();
    const post = h.http.expectOne(`${RI_URL}/mandates`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body.spec).toMatchObject({
      title: 'Retest T19 on 2025 data',
      budgetTrials: 30,
      level: 'L1',
      programmeId: 3,
      questionId: 41,
    });
    post.flush(ok(riMandate({ id: 13 })));
    await h.render();
    h.http
      .expectOne((r) => path(r.url) === '/mandates/list')
      .flush(ok(paged([riMandate({ id: 13 })])));
    await h.render();
    expect(h.q('ri-programmes-notice')!.textContent).toContain('Mandate #13 issued.');
  });

  it('the pickers search and page on the server; a question of another programme is named before sending', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programmes-issue-open')!.click();
    await h.render();
    // 200 of 450 programmes: the note says so and "Show more" reads page 2 (appended, not replaced).
    const pr = h.http.expectOne(
      (r) => path(r.url) === '/programmes/list' && r.url.includes('itemCountPerPage=200'),
    );
    pr.flush(
      ok({
        data: [riProgramme()],
        pager: { currentPage: 1, itemCountPerPage: 200, totalItemCount: 450 },
      }),
    );
    // Unscoped, a question says which programme it belongs to (its summary's programmeId).
    h.http
      .expectOne((r) => path(r.url) === '/questions/list')
      .flush(
        ok(
          paged([riQuestionSummary({ id: 52, title: 'Other programme question', programmeId: 5 })]),
        ),
      );
    await h.render();
    expect(h.q('ri-programmes-issue-form-programme-note')!.textContent).toContain(
      '1 of 450 programmes listed — show more, or search.',
    );
    expect(h.q('ri-programmes-issue-form-question')!.textContent).toContain(
      '#52 Other programme question',
    );
    expect(h.q('ri-programmes-issue-form-question')!.textContent).toContain('programme #5');
    h.q('ri-programmes-issue-form-programme-more')!.click();
    await h.render();
    const p2 = h.http.expectOne(
      (r) => path(r.url) === '/programmes/list' && r.url.includes('currentPage=2'),
    );
    expect(p2.request.url).toContain('itemCountPerPage=200');
    p2.flush(
      ok({
        data: [riProgramme({ id: 9, name: 'GBPUSD momentum' })],
        pager: { currentPage: 2, itemCountPerPage: 200, totalItemCount: 450 },
      }),
    );
    await h.render();
    const progSel = h.q('ri-programmes-issue-form-programme') as HTMLSelectElement;
    expect([...progSel.options].map((o) => o.textContent?.trim())).toEqual([
      'None',
      '#3 EURUSD H1 edge programme',
      '#9 GBPUSD momentum',
    ]);
    // The programme search goes to the engine (name, question or #id), from page 1.
    typeInto(h.q('ri-programmes-issue-form-programme-search'), 'gbp');
    await new Promise((r) => setTimeout(r, 450));
    const ps = h.http.expectOne(
      (r) => path(r.url) === '/programmes/list' && r.url.includes('search=gbp'),
    );
    expect(ps.request.url).toContain('currentPage=1');
    ps.flush(ok(paged([riProgramme({ id: 9, name: 'GBPUSD momentum' })])));
    await h.render();
    expect(h.q('ri-programmes-issue-form-programme-more')).toBeNull();
    // Question #52 (programme #5) under programme #9: the engine would refuse it, so the form says so first.
    pick(h.q('ri-programmes-issue-form-question'), '#52 Other programme question');
    await h.render();
    pick(h.q('ri-programmes-issue-form-programme'), '#9 GBPUSD momentum');
    flushQuestionsFor(9, []);
    await h.render();
    expect(h.q('ri-programmes-issue-problems')!.textContent).toContain(
      'Question #52 belongs to programme #5, not programme #9.',
    );
    expect(h.q('ri-programmes-issue-form-question-note')!.textContent).toContain(
      'Programme #9 has no questions you can see yet.',
    );
  });

  it('the programmes list is searched by the engine and the search is kept in the URL', async () => {
    h = await bootAt(ROUTES, '/ri/programmes?search=eurusd', ['intel.read']);
    let listed = 0;
    for (const r of h.http.match(() => true)) {
      if (path(r.request.url) !== '/programmes/list') continue;
      listed++;
      expect(r.request.url).toContain('search=eurusd');
    }
    expect(listed).toBe(1);
    await h.render();
    expect((h.q('ri-programmes-search') as HTMLInputElement).value).toBe('eurusd');
    typeInto(h.q('ri-programmes-search'), '#3');
    await new Promise((r) => setTimeout(r, 350));
    const again = h.http.expectOne((r) => path(r.url) === '/programmes/list');
    expect(again.request.url).toContain('search=%233');
    expect(again.request.url).toContain('currentPage=1');
    again.flush(ok(paged([riProgramme()])));
    await h.render();
  });

  it('creates a programme and installs a built-in one through confirm steps', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programmes-create-open')!.click();
    await h.render();
    expect((h.q('ri-programmes-create-send') as HTMLButtonElement).disabled).toBe(true);
    typeInto(h.q('ri-programmes-create-name'), 'GBPUSD momentum');
    typeInto(h.q('ri-programmes-create-question'), 'Does momentum survive costs on GBPUSD?');
    await h.render();
    h.q('ri-programmes-create-send')!.click();
    await h.render();
    h.button('Create')!.click();
    await h.render();
    const post = h.http.expectOne(`${RI_URL}/programmes`);
    expect(post.request.body).toEqual({
      name: 'GBPUSD momentum',
      question: 'Does momentum survive costs on GBPUSD?',
      mandateId: null,
      watches: [],
    });
    post.flush(ok(riProgramme({ id: 4 })));
    await h.render();
    h.http.expectOne((r) => path(r.url) === '/programmes/list').flush(ok(paged([riProgramme()])));
    await h.render();
    expect(h.q('ri-programmes-notice')!.textContent).toContain('Programme #4 created.');

    h.q('ri-programmes-install-eurusd-h1')!.click();
    await h.render();
    h.button('Install')!.click();
    await h.render();
    h.http
      .expectOne(`${RI_URL}/programme-definitions/eurusd-h1/install`)
      .flush(ok(riProgramme({ id: 5 })));
    await h.render();
    flushReads();
    await h.render();
    expect(h.q('ri-programmes-notice')!.textContent).toContain('Installed as programme #5.');
  });

  it('a new programme can watch for events; the watches are validated and sent', async () => {
    h = await bootAt(ROUTES, '/ri/programmes', ['intel.read', 'intel.mandate']);
    flushReads();
    await h.render();
    h.q('ri-programmes-create-open')!.click();
    await h.render();
    typeInto(h.q('ri-programmes-create-name'), 'Data corrections');
    typeInto(h.q('ri-programmes-create-question'), 'What does a corrected feed change?');
    h.q('ri-programmes-create-watches-add')!.click();
    await h.render();
    const kind = h.q('ri-programmes-create-watches-kind-0') as HTMLSelectElement;
    kind.value = 'NewEvidence';
    kind.dispatchEvent(new Event('change'));
    await h.render();
    expect(h.q('ri-programmes-create-watches-problems')!.textContent).toContain(
      'choose at least one evidence source',
    );
    expect((h.q('ri-programmes-create-send') as HTMLButtonElement).disabled).toBe(true);
    (h.q('ri-programmes-create-watches-source-0-backtest') as HTMLInputElement).click();
    typeInto(h.q('ri-programmes-create-watches-symbols-0'), 'eurusd');
    await h.render();
    h.q('ri-programmes-create-send')!.click();
    await h.render();
    h.button('Create')!.click();
    await h.render();
    const post = h.http.expectOne(`${RI_URL}/programmes`);
    expect(post.request.body.watches).toEqual([
      {
        kind: 'NewEvidence',
        symbols: ['EURUSD'],
        timeframe: null,
        family: null,
        studyIds: [],
        strategyIds: [],
        sources: ['backtest'],
        everyHours: 0,
        note: null,
      },
    ]);
    post.flush(ok(riProgramme({ id: 6 })));
    await h.render();
    h.http.expectOne((r) => path(r.url) === '/programmes/list').flush(ok(paged([riProgramme()])));
    await h.render();
  });
});
