import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiDecisionsPageComponent } from './ri-decisions.component';
import { RI_URL, ok, paged } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riDecisionSummary } from '../../testing/ri-fixtures-stopping';

describe('RiDecisionsPageComponent (RI-10 versioned decision summaries)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  it('current versions by default, with "what would change this decision"', async () => {
    p = await routedPage(RiDecisionsPageComponent, 'decisions', '/ri/decisions', ['intel.read']);
    const req = p.http.expectOne((r) =>
      r.urlWithParams.startsWith(`${RI_URL}/decision-summaries/list?`),
    );
    expect(req.request.urlWithParams).toContain('currentOnly=true');
    req.flush(ok(paged([riDecisionSummary()])));
    await p.render();
    expect(p.q('ri-dec-subject-investigation:21')!.textContent).toContain('current v2');
    expect(p.q('ri-dec-change')!.textContent).toContain('A distinct mechanism');
  });

  it('one subject (the briefing link) shows its whole history, newest first, superseded marked', async () => {
    p = await routedPage(
      RiDecisionsPageComponent,
      'decisions/:subject',
      '/ri/decisions/investigation%3A21',
      ['intel.read'],
    );
    const req = p.http.expectOne((r) =>
      r.urlWithParams.startsWith(`${RI_URL}/decision-summaries/list?`),
    );
    expect(req.request.urlWithParams).toContain('subject=investigation%3A21');
    expect(req.request.urlWithParams).toContain('currentOnly=false');
    req.flush(
      ok(
        paged([
          riDecisionSummary({
            id: 30,
            version: 1,
            isCurrent: false,
            decision: 'Adopt compression',
          }),
          riDecisionSummary(),
        ]),
      ),
    );
    await p.render();
    const versions = [...p.el().querySelectorAll('article[data-testid^="ri-dec-version-"]')].map(
      (a) => a.getAttribute('data-testid'),
    );
    expect(versions).toEqual(['ri-dec-version-31', 'ri-dec-version-30']);
    expect(p.q('ri-dec-version-30')!.textContent).toContain('superseded');
  });
});
