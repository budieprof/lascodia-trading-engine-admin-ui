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
});
