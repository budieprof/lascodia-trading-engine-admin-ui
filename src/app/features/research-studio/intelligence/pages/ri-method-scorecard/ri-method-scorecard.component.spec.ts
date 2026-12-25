import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiMethodScorecardPageComponent } from './ri-method-scorecard.component';
import { RI_URL, ok } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riScorecard, riScorecardSummary } from '../../testing/ri-fixtures-method';

describe('RiMethodScorecardPageComponent (GET method-learning/scorecards/{id})', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  it('coverage is a percentage, never the raw fraction; missing coverage reads missing', async () => {
    p = await routedPage(
      RiMethodScorecardPageComponent,
      'method/scorecards/:id',
      '/ri/method/scorecards/9',
      ['intel.read'],
    );
    p.http
      .expectOne(`${RI_URL}/method-learning/scorecards/9`)
      .flush(ok({ summary: riScorecardSummary({ coverage: 0.8333 }), document: riScorecard() }));
    await p.render();
    const summary = p.q('ri-msc-summary')!.textContent!;
    expect(summary).toMatch(/coverage\s+83\.3 %/);
    expect(summary).not.toContain('0.8333');
    TestBed.resetTestingModule();

    p = await routedPage(
      RiMethodScorecardPageComponent,
      'method/scorecards/:id',
      '/ri/method/scorecards/9',
      ['intel.read'],
    );
    p.http.expectOne(`${RI_URL}/method-learning/scorecards/9`).flush(
      ok({
        summary: riScorecardSummary({ coverage: null }),
        document: riScorecard(),
      }),
    );
    await p.render();
    expect(p.q('ri-msc-summary')!.textContent).toMatch(/coverage\s+—/);
  });

  it('engine gaps/ri: links the previous and the next published scorecard; the ends say so', async () => {
    p = await routedPage(
      RiMethodScorecardPageComponent,
      'method/scorecards/:id',
      '/ri/method/scorecards/9',
      ['intel.read'],
    );
    p.http.expectOne(`${RI_URL}/method-learning/scorecards/9`).flush(
      ok({
        summary: riScorecardSummary(),
        document: riScorecard(),
        previous: riScorecardSummary({ id: 8, period: '2026-10' }),
        next: null,
      }),
    );
    await p.render();
    expect(p.q('ri-msc-previous')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/method/scorecards/8',
    );
    expect(p.q('ri-msc-previous')!.textContent).toContain('2026-10');
    expect(p.q('ri-msc-next')).toBeNull();
    expect(p.q('ri-msc-latest')).not.toBeNull();
  });

  it('leads with the period and its counts; an unreadable document is an error, never an empty scorecard', async () => {
    p = await routedPage(
      RiMethodScorecardPageComponent,
      'method/scorecards/:id',
      '/ri/method/scorecards/9',
      ['intel.read'],
    );
    p.http
      .expectOne(`${RI_URL}/method-learning/scorecards/9`)
      .flush(ok({ summary: riScorecardSummary(), document: { nope: true } }));
    await p.render();
    expect(p.el().querySelector('h2')!.textContent).toContain('2026-12-21');
    expect(p.el().textContent).toContain('never counted as 0');
    expect(p.el().textContent).toContain('The published document could not be read');
    expect(p.q('ri-sc-groups')).toBeNull();
    const trail = p.el().querySelector('nav[aria-label="Related records"] a[href$="/method"]');
    expect(trail).not.toBeNull();
  });
});
