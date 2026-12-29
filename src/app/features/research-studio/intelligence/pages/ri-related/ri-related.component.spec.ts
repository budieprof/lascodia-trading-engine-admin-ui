import { expectTableFocus } from '../../../testing/table-focus';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiRelatedPageComponent } from './ri-related.component';
import { RI_URL, ok, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riRelated, riRelatedItem, riRelatedNone } from '../../testing/ri-fixtures-judgment';

describe('RiRelatedPageComponent (GET related)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(url = '/ri/related', perms = ['intel.read']): Promise<void> {
    p = await routedPage(RiRelatedPageComponent, 'related', url, perms);
  }

  it('gives the recorded figures their own keyboard stop for each result', async () => {
    await open();
    typeInto(p.q('ri-related-q'), 'Earlier trials');
    await p.render();
    p.q('ri-related-submit')!.click();
    await p.render();
    const results = [
      { variant: null, population: 'Validation', metric: 'brierSkill', value: 0.03, count: 12 },
    ];
    p.http.expectOne(`${RI_URL}/related?q=Earlier%20trials&take=10`).flush(
      ok(
        riRelated({
          results: [
            riRelatedItem({ results }),
            riRelatedItem({ key: 'question:44', rank: 2, results }),
          ],
        }),
      ),
    );
    await p.render();
    const row = p.q('ri-related-item-ledger:TRIALS.md#T33')!;
    expectTableFocus(
      row.querySelector('details table'),
      'Recorded figures of ledger:TRIALS.md#T33',
    );
    expectTableFocus(
      p.q('ri-related-item-question:44')!.querySelector('details table'),
      'Recorded figures of question:44',
    );
  });

  it('nothing is asked until there is a question or a record', async () => {
    await open();
    await p.render();
    p.http.expectNone((r) => r.url.includes('/related'));
    expect((p.q('ri-related-submit') as HTMLButtonElement).disabled).toBe(true);
  });

  it('explains each result: channels, classification, matches / differs / reusable, executed vs proposed; contradictions kept', async () => {
    await open();
    typeInto(p.q('ri-related-q'), 'Does compression predict EURUSD H1 entries?');
    await p.render();
    p.q('ri-related-submit')!.click();
    await p.render();
    p.http
      .expectOne(
        `${RI_URL}/related?q=Does%20compression%20predict%20EURUSD%20H1%20entries%3F&take=10`,
      )
      .flush(ok(riRelated()));
    await p.render();
    const it1 = p.q('ri-related-item-ledger:TRIALS.md#T33')!;
    expect(it1.querySelector('[data-testid="ri-related-class"]')!.textContent).toContain(
      'Likely duplicate',
    );
    expect(it1.textContent).toContain('identity #1');
    expect(it1.textContent).toContain('lexical #2');
    expect(it1.querySelector('[data-testid="ri-related-matches"]')!.textContent).toContain(
      'population: EURUSD H1',
    );
    expect(it1.querySelector('[data-testid="ri-related-differs"]')!.textContent).toContain(
      'outcome.horizon',
    );
    expect(it1.querySelector('[data-testid="ri-related-reusable"]')!.textContent).toContain(
      'executed implementation: local symmetric gradient boosting',
    );
    const impl = it1.querySelector('[data-testid="ri-related-impl"]')!.textContent!;
    expect(impl).toContain('Executed: local symmetric gradient boosting');
    expect(impl).toContain('proposed CatBoost (not what ran — not reused)');
    expect(it1.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/descriptors/31',
    );
    const it2 = p.q('ri-related-item-question:44')!;
    expect(it2.textContent).toContain('Different decision');
    expect(it2.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/questions/44',
    );
    expect(p.q('ri-related-contradictions')!.textContent).toContain('Adopted vs Rejected');
    expect(p.q('ri-related-meta')!.textContent).toContain('related-v3');
    expect(p.q('ri-related-meta')!.textContent).toContain('not used (no provider)');
    expect(p.q('ri-related-meta')!.textContent).toContain('3 below the relevance floor');
    expect(p.q('ri-related-channels')!.textContent).toContain('Identity (exact keys)');
    expect(p.q('ri-related-none')).toBeNull();
    // A contradiction names its records by title (with a link) when they are among the results.
    expect(p.q('ri-related-contradictions')!.textContent).toContain(
      'T33 gradient boosting on compression features',
    );
    // The probe is shown beside the answer; the score is a tabular number.
    expect(p.q('ri-related-probe')!.textContent).toContain('EURUSD/H1');
    expect(it1.textContent).toContain('0.3123');
  });

  it('the idle state explains the channels and offers examples that only fill the form', async () => {
    await open();
    await p.render();
    expect(p.q('rs-panel-empty')!.textContent).toContain('five channels');
    const example = [...p.el().querySelectorAll('button')].find((b) =>
      b.textContent!.includes('Try:'),
    )!;
    example.click();
    await p.render();
    p.http.expectOne((r) => r.url.startsWith(`${RI_URL}/related?q=`)).flush(ok(riRelatedNone()));
    await p.render();
    expect(p.q('ri-related-none')).not.toBeNull();
  });

  it('"No relevant precedent" is its own answer, never an empty list', async () => {
    await open('/ri/related?q=Do%20lunar%20phases%20move%20EURUSD');
    p.http
      .expectOne(`${RI_URL}/related?q=Do%20lunar%20phases%20move%20EURUSD&take=10`)
      .flush(ok(riRelatedNone()));
    await p.render();
    expect(p.q('ri-related-none')!.textContent).toContain('No relevant precedent');
    expect(p.q('ri-related-none')!.textContent).toContain('relevance floor');
    expect(p.el().querySelectorAll('[data-testid^="ri-related-item-"]')).toHaveLength(0);
  });

  it('a record deep link (?subjectKind&subjectId&take) asks by subject; validation mirrors the engine', async () => {
    await open('/ri/related?subjectKind=question&subjectId=41&take=25');
    p.http
      .expectOne(`${RI_URL}/related?subjectKind=question&subjectId=41&take=25`)
      .flush(ok(riRelated()));
    await p.render();
    typeInto(p.q('ri-related-take'), '51');
    await p.render();
    expect((p.q('ri-related-submit') as HTMLButtonElement).disabled).toBe(true);
  });

  it('refusals keep their state: -11 (validator), -14 (subject missing or invisible), 403', async () => {
    await open('/ri/related?subjectKind=finding&subjectId=999');
    p.http
      .expectOne(`${RI_URL}/related?subjectKind=finding&subjectId=999&take=10`)
      .flush(refused('finding not found.', '-14'));
    await p.render();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
    TestBed.resetTestingModule();
    await open('/ri/related?q=x');
    p.http
      .expectOne(`${RI_URL}/related?q=x&take=10`)
      .flush(refused('Give q, or subjectKind with subjectId.', '-11'));
    await p.render();
    expect(p.q('rs-panel-error')!.textContent).toContain('Give q, or subjectKind');
    TestBed.resetTestingModule();
    await open('/ri/related?q=x');
    p.http
      .expectOne(`${RI_URL}/related?q=x&take=10`)
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    await p.render();
    expect(p.q('rs-panel-forbidden')).not.toBeNull();
  });

  it('LEAK CHECK: a sealed result is marked for intel.admin; for anyone else it never renders and links nowhere', async () => {
    const answer = riRelated({
      contradictions: [
        {
          keyA: 'question:77',
          keyB: 'ledger:TRIALS.md#T33',
          why: 'SEALED-FINDING disagrees',
          scopeOverlap: 'all',
        },
      ],
      channels: [
        {
          channel: 'lexical',
          candidates: 2,
          hits: [{ key: 'question:77', rank: 1, score: 1, evidence: ['SEALED-FINDING'] }],
        },
      ],
      results: [
        riRelatedItem(),
        riRelatedItem({
          key: 'question:77',
          kind: 'question',
          id: 77,
          descriptorId: null,
          questionId: 77,
          title: 'SEALED-QUESTION-TITLE',
          rank: 2,
          sealed: true,
        }),
      ],
    });
    await open('/ri/related?q=x', ['intel.read', 'intel.admin']);
    p.http.expectOne(`${RI_URL}/related?q=x&take=10`).flush(ok(answer));
    await p.render();
    expect(
      p.q('ri-related-item-question:77')!.querySelector('[data-testid="ri-sealed-badge"]'),
    ).not.toBeNull();
    TestBed.resetTestingModule();
    await open('/ri/related?q=x');
    p.http.expectOne(`${RI_URL}/related?q=x&take=10`).flush(ok(answer));
    await p.render();
    expect(p.q('ri-related-item-question:77')).toBeNull();
    expect(p.el().textContent).not.toContain('SEALED-QUESTION-TITLE');
    expect(p.el().textContent).not.toContain('SEALED-FINDING');
    expect(p.el().textContent).not.toContain('question:77');
    const hrefs = [...p.el().querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).not.toContain('/research-studio/intelligence/questions/77');
  });

  it('LEAK CHECK: when only sealed results came back, a viewer without intel.admin sees "No relevant precedent"', async () => {
    await open('/ri/related?q=x');
    p.http.expectOne(`${RI_URL}/related?q=x&take=10`).flush(
      ok(
        riRelated({
          results: [riRelatedItem({ sealed: true, title: 'SEALED-DESCRIPTOR-TITLE' })],
          contradictions: [],
        }),
      ),
    );
    await p.render();
    expect(p.q('ri-related-none')).not.toBeNull();
    expect(p.el().textContent).not.toContain('SEALED-DESCRIPTOR-TITLE');
  });
});
