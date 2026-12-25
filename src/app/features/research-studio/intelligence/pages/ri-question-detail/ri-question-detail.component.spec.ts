import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiQuestionDetailPageComponent } from './ri-question-detail.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riFindingSummary,
  riInvestigation,
  riLink,
  riQuestion,
  typeInto,
} from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';

const QUESTION = `${RI_URL}/questions/41`;
const FINDINGS = `${RI_URL}/findings/list?questionId=41&currentOnly=true&currentPage=1&itemCountPerPage=50`;
const INVESTIGATIONS = `${RI_URL}/investigations/list?questionId=41&currentPage=1&itemCountPerPage=50`;
const LINKS = `${RI_URL}/links?kind=Question&id=41`;

describe('RiQuestionDetailPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(perms = ['intel.read']): Promise<void> {
    p = await routedPage(RiQuestionDetailPageComponent, 'questions/:id', '/ri/questions/41', perms);
  }
  function flushAll(question: unknown = ok(riQuestion())): void {
    p.http.expectOne(QUESTION).flush(question as object);
    p.http.expectOne(FINDINGS).flush(ok(paged([riFindingSummary()])));
    p.http.expectOne(INVESTIGATIONS).flush(ok(paged([riInvestigation()])));
    p.http.expectOne(LINKS).flush(
      ok([
        riLink({
          id: 9,
          fromKind: 'Question',
          fromId: 41,
          toKind: 'Study',
          toId: 7,
          relation: 'DependsOn',
        }),
      ]),
    );
  }

  it('shows the decision, rule, decisions with dissent, plan lifecycle, findings, investigations and links', async () => {
    await open();
    const q = riQuestion();
    q.decisions[0].dissent = ['Critic: too few folds'];
    flushAll(ok(q));
    await p.render();
    const main = p.q('ri-question-main')!;
    expect(main.textContent).toContain('Adopt compression as a feature family or not.');
    expect(main.textContent).toContain('Volatility regime, not compression');
    expect(p.q('ri-question-rule')!.textContent).toContain('declared before results');
    expect(p.q('ri-question-rule')!.textContent).toContain('brierSkillDiff >= 0.01');
    expect(p.q('ri-question-decisions')!.textContent).toContain('Dissent: Critic: too few folds');
    expect(p.q('ri-question-plan')!.textContent).toContain(
      'CatBoost: Proposed → Amended → NotExecuted',
    );
    expect(p.q('ri-question-findings')!.textContent).toContain('Rejected in scope');
    expect(p.q('ri-question-investigations')!.textContent).toContain('Compression vs momentum');
    expect(p.el().textContent).toContain('Study #7');
    const key = p.q('ri-question-keys')!.querySelector('a')!;
    expect(key.getAttribute('href')).toContain('q=study:7');
    // The redesign: stage / status read as words; a trail to the programme; the rail links the decision versions,
    // boundary checks and dependents of this question; the 50-row cap is said when the engine holds more.
    expect(p.q('ri-question-status')!.textContent).toContain('Investigating');
    expect(
      p
        .el()
        .querySelector(
          'nav[aria-label="Related records"] a[href="/research-studio/intelligence/programmes/3"]',
        ),
    ).not.toBeNull();
    const rail = p.q('ri-question-rail-links')!;
    const hrefs = [...rail.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/research-studio/intelligence/decisions/question:41');
    expect(hrefs).toContain('/research-studio/intelligence/boundary-checks?questionId=41');
    expect(hrefs).toContain('/research-studio/intelligence/dependencies?kind=Question&id=41');
    expect(p.q('ri-question-findings')!.textContent).toContain('2 verified · 1 suppressed');
    expect(p.q('ri-question-findings')!.textContent).toContain('UTC');
  });

  it('says "n of N" when the engine holds more findings than the 50 it sent', async () => {
    await open();
    p.http.expectOne(QUESTION).flush(ok(riQuestion({ findingCount: 64 })));
    p.http.expectOne(FINDINGS).flush(ok(paged([riFindingSummary()], 64)));
    p.http.expectOne(INVESTIGATIONS).flush(ok(paged([])));
    p.http.expectOne(LINKS).flush(ok([]));
    await p.render();
    expect(p.q('ri-question-findings-cap')!.textContent).toContain('1 of 64 findings shown');
  });

  it('a not-found question is its own state', async () => {
    await open();
    p.http.expectOne(QUESTION).flush(refused('Question not found', '-14'));
    p.http.expectOne(FINDINGS).flush(ok(paged([])));
    p.http.expectOne(INVESTIGATIONS).flush(ok(paged([])));
    p.http.expectOne(LINKS).flush(ok([]));
    await p.render();
    expect(p.q('rs-panel-notFound')!.textContent).toContain('Question not found');
  });

  it('a plain 404 on the investigations is not-found, never "not available yet"', async () => {
    await open();
    p.http.expectOne(QUESTION).flush(ok(riQuestion()));
    p.http.expectOne(FINDINGS).flush(ok(paged([])));
    p.http.expectOne(INVESTIGATIONS).flush('', { status: 404, statusText: 'Not Found' });
    p.http.expectOne(LINKS).flush(ok([]));
    await p.render();
    expect(p.q('ri-pending')).toBeNull();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
    expect(p.el().textContent).toContain('No findings yet.');
  });

  it('closing needs intel.review and a reason; the body has id and reason', async () => {
    await open();
    flushAll();
    await p.render();
    expect(p.q('ri-question-close')).toBeNull();
    TestBed.resetTestingModule();
    await open(['intel.read', 'intel.review']);
    flushAll();
    await p.render();
    p.q('ri-question-close')!.click();
    await p.render();
    typeInto(p.q('rs-reason'), 'Answered by finding 101');
    await p.render();
    (p.q('rs-reason-confirm') as HTMLButtonElement).click();
    await p.render();
    const req = p.http.expectOne(`${QUESTION}/close`);
    expect(req.request.body).toEqual({ id: 41, reason: 'Answered by finding 101' });
    req.flush(ok(true, 'Question closed.'));
    await p.render();
    p.http
      .expectOne(QUESTION)
      .flush(ok(riQuestion({ status: 'Closed', closedReason: 'Answered by finding 101' })));
    // Open investigations stop at their next step: the list is re-read after closing.
    p.http.expectOne(INVESTIGATIONS).flush(ok(paged([riInvestigation({ stage: 'Stopped' })])));
    await p.render();
    expect(p.q('ri-question-notice')!.textContent).toContain('Question closed.');
    expect(p.q('ri-question-status')!.textContent).toContain('Closed');
    expect(p.q('ri-question-close')).toBeNull();
  });

  it('LEAK CHECK: a sealed question is marked for intel.admin; for anyone else it reads exactly like -14', async () => {
    await open(['intel.read', 'intel.admin']);
    flushAll(ok(riQuestion({ title: 'SEALED-QUESTION-TITLE', sealedForEvaluation: true })));
    await p.render();
    expect(p.q('ri-sealed-badge')).not.toBeNull();
    expect(p.q('ri-question-related')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/related?subjectKind=question&subjectId=41',
    );
    TestBed.resetTestingModule();
    await open();
    flushAll(ok(riQuestion({ title: 'SEALED-QUESTION-TITLE', sealedForEvaluation: true })));
    await p.render();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
    expect(p.q('rs-panel-notFound')!.textContent).toContain('Question not found.');
    expect(p.q('ri-question-main')).toBeNull();
    expect(p.el().textContent).not.toContain('SEALED-QUESTION-TITLE');
  });
});
