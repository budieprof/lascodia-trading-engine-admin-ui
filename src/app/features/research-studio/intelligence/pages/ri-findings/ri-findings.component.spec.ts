import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiFindingsPageComponent } from './ri-findings.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riFindingSummary,
  riQuestionSummary,
  riSearch,
  typeInto,
} from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';

const NOT_FOUND = { status: 404, statusText: 'Not Found' } as const;

/** The kit pager's button by its visible word. */
function pagerButton(root: HTMLElement | null, word: 'Next' | 'Previous'): HTMLButtonElement {
  return [...root!.querySelectorAll('button')].find(
    (b) => b.textContent!.trim() === word,
  ) as HTMLButtonElement;
}

const FINDINGS = `${RI_URL}/findings/list?currentOnly=true&currentPage=1&itemCountPerPage=20`;
const QUESTIONS = `${RI_URL}/questions/list?currentPage=1&itemCountPerPage=20`;

describe('RiFindingsPageComponent (research memory)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(url = '/ri/findings', perms = ['intel.read']): Promise<void> {
    p = await routedPage(RiFindingsPageComponent, 'findings', url, perms);
  }

  it('lists findings with evidence state and verified vs suppressed counts, and the questions', async () => {
    await open();
    p.http.expectOne(FINDINGS).flush(ok(paged([riFindingSummary()], 41)));
    p.http.expectOne(QUESTIONS).flush(ok(paged([riQuestionSummary()])));
    await p.render();
    const row = p.q('ri-findings-row-101')!;
    expect(row.textContent).toContain('Rejected in scope');
    expect(row.textContent).toContain('2 verified');
    expect(row.textContent).toContain('1 suppressed');
    expect(p.el().textContent).toContain('Page 1 of 3');
    expect(p.q('ri-findings-pager')!.textContent).toContain('Showing 1–1 of 41');
    // A finding names its question as a link (hidden on the list before the redesign).
    expect(
      p.q('ri-findings-question-101')!.getAttribute('href') ??
        p.q('ri-findings-question-101')!.querySelector('a')?.getAttribute('href'),
    ).toBe('/research-studio/intelligence/questions/41');
    expect(row.textContent).toContain('UTC');
    const qrow = p.q('ri-findings-qrow-41')!;
    expect(qrow.textContent).toContain('Investigating');
    expect(qrow.textContent).toContain('study:7');
    expect(p.q('ri-findings-questions')!.textContent).toContain('Does compression add to momentum');
    pagerButton(p.q('ri-findings-pager'), 'Next').click();
    await p.render();
    p.http
      .expectOne(`${RI_URL}/findings/list?currentOnly=true&currentPage=2&itemCountPerPage=20`)
      .flush(ok(paged([riFindingSummary({ id: 102 })], 41, 2)));
  });

  it('engine gaps/ri: a flagged row says why; KPIs are the engine totals over every match', async () => {
    await open();
    p.http.expectOne(FINDINGS).flush(
      ok({
        ...paged(
          [
            {
              ...riFindingSummary(),
              dependencyStatus: 'Flagged',
              flagReason: 'the EURUSD feed was corrected',
              flagSourceKey: 'feed:eurusd',
              openFlags: 2,
            },
          ],
          41,
        ),
        totals: {
          total: 41,
          byEvidenceState: {
            SupportedInScope: 10,
            RejectedInScope: 20,
            Inconclusive: 11,
            Exploratory: 0,
          },
          flagged: 6,
          verifiedNumbers: 90,
          suppressedNumbers: 9,
          computedAtUtc: '2026-12-23T10:00:00Z',
        },
      }),
    );
    p.http.expectOne(QUESTIONS).flush(
      ok({
        ...paged([riQuestionSummary()]),
        totals: { total: 1, byStatus: { Open: 5 }, computedAtUtc: '2026-12-23T10:00:00Z' },
      }),
    );
    await p.render();
    const flag = p.q('ri-findings-flag-101')!;
    expect(flag.textContent).toContain('the EURUSD feed was corrected');
    expect(flag.textContent).toContain('feed:eurusd');
    expect(flag.textContent).toContain('2 open flags');
    expect(p.el().textContent).toContain('of 99 matching the filters');
    expect(p.el().textContent).not.toContain('on this page');
  });

  it('filters by evidence state and flags; failures and empties are distinct', async () => {
    await open();
    p.http.expectOne(FINDINGS).flush(refused('boom', '-500'));
    p.http.expectOne(QUESTIONS).flush(ok(paged([])));
    await p.render();
    expect(p.q('rs-panel-error')!.textContent).toContain('boom');
    expect(p.q('rs-panel-empty')!.textContent).toContain('No questions match');
    typeInto(p.q('ri-findings-state'), 'Invalidated');
    await p.render();
    p.http
      .expectOne(
        `${RI_URL}/findings/list?evidenceState=Invalidated&currentOnly=true&currentPage=1&itemCountPerPage=20`,
      )
      .flush(ok(paged([])));
    typeInto(p.q('ri-findings-flagged'), 'true');
    await p.render();
    p.http
      .expectOne(
        `${RI_URL}/findings/list?evidenceState=Invalidated&currentOnly=true&flagged=true&currentPage=1&itemCountPerPage=20`,
      )
      .flush(ok(paged([])));
    await p.render();
    expect(p.el().textContent).toContain('No findings match');
  });

  it('a plain 404 is the ordinary not-found state, never "not available yet"', async () => {
    await open();
    p.http.expectOne(FINDINGS).flush('', NOT_FOUND);
    p.http.expectOne(QUESTIONS).flush('', NOT_FOUND);
    await p.render();
    expect(p.q('ri-pending')).toBeNull();
    expect(p.el().querySelectorAll('[data-testid="rs-panel-notFound"]').length).toBe(2);
  });

  it('deep-links a search; contradictions are always shown and marked first', async () => {
    await open('/ri/findings?q=study:7');
    const base = riSearch();
    const contra = { ...base.hits[0], id: 102, match: 'contradicts', title: 'Compression helps' };
    p.http
      .expectOne(`${RI_URL}/search?q=study%3A7&take=50`)
      .flush(ok({ ...base, hits: [...base.hits, contra] }));
    p.http.expectOne(FINDINGS).flush(ok(paged([])));
    p.http.expectOne(QUESTIONS).flush(ok(paged([])));
    await p.render();
    expect((p.q('ri-findings-q') as HTMLInputElement).value).toBe('study:7');
    const results = p.q('ri-findings-results')!;
    expect(results.textContent).toContain('study:7');
    expect(p.q('ri-findings-note')!.textContent).toContain('Identity and full-text');
    const items = [...results.querySelectorAll('tbody tr')];
    expect(items[0].getAttribute('data-testid')).toBe('ri-findings-hit-finding-102');
    expect(items[0].textContent).toContain('Contradicts — always shown');
    expect(items).toHaveLength(3);
    // The hit's question is a link; the rank and the semantic-matching flag are said.
    expect(results.textContent).toMatch(/semantic matching (not )?used/);
  });

  it('asking a question is confirmed first and shows the trigger; without intel.review it is not offered', async () => {
    await open('/ri/findings', ['intel.read', 'intel.review']);
    p.http.expectOne(FINDINGS).flush(ok(paged([])));
    p.http.expectOne(QUESTIONS).flush(ok(paged([])));
    await p.render();
    // The optional write lives in a drawer, opened from the header.
    expect(p.q('ri-findings-ask-q')).toBeNull();
    p.q('ri-findings-ask-open')!.click();
    await p.render();
    typeInto(p.q('ri-findings-ask-q'), 'Is the London session edge real?');
    await p.render();
    p.q('ri-findings-ask')!.click();
    await p.render();
    p.http.expectNone(`${RI_URL}/investigations/ask`);
    [...p.el().querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Ask')!.click();
    await p.render();
    const req = p.http.expectOne(`${RI_URL}/investigations/ask`);
    expect(req.request.body).toEqual({
      question: 'Is the London session edge real?',
      context: null,
      programmeId: null,
    });
    req.flush(
      ok({
        id: 5,
        programmeId: null,
        kind: 'NewEvidence',
        subjectRef: 'ask',
        summary: 'Asked by a person',
        status: 'Pending',
        statusReason: null,
        investigationId: null,
        detectedAtUtc: '2026-12-16T08:00:00Z',
        consumedAtUtc: null,
      }),
    );
    await p.render();
    expect(p.q('ri-findings-asked')!.textContent).toContain('Trigger #5');
    TestBed.resetTestingModule();
    await open();
    p.http.expectOne(FINDINGS).flush(ok(paged([])));
    p.http.expectOne(QUESTIONS).flush(ok(paged([])));
    await p.render();
    expect(p.q('ri-findings-ask')).toBeNull();
    expect((p.q('ri-findings-ask-open') as HTMLButtonElement).disabled).toBe(true);
    expect(p.el().textContent).toContain('Asking needs');
  });

  it('a failed ask is reported in place, never as "not available yet"', async () => {
    await open('/ri/findings', ['intel.read', 'intel.review']);
    p.http.expectOne(FINDINGS).flush(ok(paged([])));
    p.http.expectOne(QUESTIONS).flush(ok(paged([])));
    await p.render();
    p.q('ri-findings-ask-open')!.click();
    await p.render();
    typeInto(p.q('ri-findings-ask-q'), 'Why?');
    await p.render();
    p.q('ri-findings-ask')!.click();
    await p.render();
    [...p.el().querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Ask')!.click();
    await p.render();
    p.http.expectOne(`${RI_URL}/investigations/ask`).flush('', NOT_FOUND);
    await p.render();
    expect(p.q('ri-pending')).toBeNull();
    expect(p.q('ri-findings-notice')).not.toBeNull();
  });

  it('filters and pages are read from the URL; a quiet refresh failure keeps the rows', async () => {
    await open('/ri/findings?state=Invalidated&flagged=true&page=2&qstatus=Open');
    p.http
      .expectOne(
        `${RI_URL}/findings/list?evidenceState=Invalidated&currentOnly=true&flagged=true&currentPage=2&itemCountPerPage=20`,
      )
      .flush(ok(paged([riFindingSummary()], 41, 2)));
    p.http
      .expectOne(`${RI_URL}/questions/list?status=Open&currentPage=1&itemCountPerPage=20`)
      .flush(ok(paged([riQuestionSummary()])));
    await p.render();
    expect((p.q('ri-findings-state') as HTMLSelectElement).value).toBe('Invalidated');
    (p.el().querySelector('app-refresh-button button') as HTMLButtonElement).click();
    p.http
      .expectOne((r) => r.url.includes('/findings/list'))
      .flush(refused('Engine busy.', '-500'), { status: 500, statusText: 'Error' });
    p.http
      .expectOne((r) => r.url.includes('/questions/list'))
      .flush(ok(paged([riQuestionSummary()])));
    await p.render();
    expect(p.q('ri-findings-row-101')).not.toBeNull();
    expect(p.q('ri-stale')!.textContent).toContain('Could not refresh');
  });

  it('questions filter by programme on the server (?qprogramme=) and name their programme', async () => {
    await open('/ri/findings?qprogramme=3');
    p.http.expectOne(FINDINGS).flush(ok(paged([])));
    p.http
      .expectOne(`${RI_URL}/questions/list?programmeId=3&currentPage=1&itemCountPerPage=20`)
      .flush(ok(paged([riQuestionSummary(), riQuestionSummary({ id: 42, programmeId: null })])));
    await p.render();
    expect((p.q('ri-findings-qprogramme') as HTMLInputElement).value).toBe('3');
    expect(
      p
        .q('ri-findings-qrow-41')!
        .querySelector('a[href="/research-studio/intelligence/programmes/3"]'),
    ).not.toBeNull();
    expect(p.q('ri-findings-qrow-42')!.textContent).toContain('none');
    // A typed id that is not one is said, and the list is read unfiltered rather than guessed.
    typeInto(p.q('ri-findings-qprogramme'), 'abc');
    await new Promise((r) => setTimeout(r, 350));
    p.http.expectOne(QUESTIONS).flush(ok(paged([riQuestionSummary()])));
    await p.render();
    expect(p.q('ri-findings-qprogramme-problem')!.textContent).toContain('positive whole number');
  });

  it('LEAK CHECK: sealed findings, questions and search hits are marked for intel.admin and never rendered otherwise', async () => {
    const findings = ok(
      paged(
        [
          riFindingSummary(),
          riFindingSummary({
            id: 105,
            statement: 'SEALED-FINDING statement',
            sealedForEvaluation: true,
          }),
        ],
        2,
      ),
    );
    const questions = ok(
      paged(
        [
          riQuestionSummary(),
          riQuestionSummary({ id: 77, title: 'SEALED-QUESTION-TITLE', sealedForEvaluation: true }),
        ],
        2,
      ),
    );
    const search = ok(
      riSearch({
        hits: [
          {
            kind: 'finding',
            id: 101,
            questionId: 41,
            title: 'visible',
            evidenceState: 'Exploratory',
            match: 'lexical',
            rank: 1,
            matchedKeys: [],
            via: null,
          },
          {
            kind: 'question',
            id: 77,
            questionId: 77,
            title: 'SEALED-QUESTION-TITLE',
            evidenceState: null,
            match: 'identity',
            rank: 2,
            matchedKeys: ['T19'],
            via: null,
            sealed: true,
          },
        ],
      }),
    );
    await open('/ri/findings?q=T19', ['intel.read', 'intel.admin']);
    p.http.expectOne((r) => r.url.startsWith(`${RI_URL}/search`)).flush(search);
    p.http.expectOne(FINDINGS).flush(findings);
    p.http.expectOne(QUESTIONS).flush(questions);
    await p.render();
    expect(
      p.q('ri-findings-row-105')!.querySelector('[data-testid="ri-sealed-badge"]'),
    ).not.toBeNull();
    expect(
      p.q('ri-findings-qrow-77')!.querySelector('[data-testid="ri-sealed-badge"]'),
    ).not.toBeNull();
    expect(
      p.q('ri-findings-hit-question-77')!.querySelector('[data-testid="ri-sealed-badge"]'),
    ).not.toBeNull();
    TestBed.resetTestingModule();

    await open('/ri/findings?q=T19', ['intel.read']);
    p.http.expectOne((r) => r.url.startsWith(`${RI_URL}/search`)).flush(search);
    p.http.expectOne(FINDINGS).flush(findings);
    p.http.expectOne(QUESTIONS).flush(questions);
    await p.render();
    const text = p.el().textContent ?? '';
    expect(text).not.toContain('SEALED-FINDING');
    expect(text).not.toContain('SEALED-QUESTION-TITLE');
    expect(p.q('ri-findings-row-105')).toBeNull();
    expect(p.q('ri-findings-qrow-77')).toBeNull();
    expect(p.q('ri-findings-hit-question-77')).toBeNull();
    const hrefs = [...p.el().querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).not.toContain('/research-studio/intelligence/questions/77');
    expect(hrefs).not.toContain('/research-studio/intelligence/findings/105');
    expect(p.el().querySelector('[data-testid="ri-sealed-badge"]')).toBeNull();
  });
});
