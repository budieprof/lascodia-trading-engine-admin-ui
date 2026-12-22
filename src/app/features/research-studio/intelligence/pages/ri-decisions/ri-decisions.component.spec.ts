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
    // the subject links to its own page; related records are links
    const hrefs = [...p.q('ri-dec-subject-investigation:21')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs).toContain('/research-studio/intelligence/decisions/investigation:21');
    expect(hrefs).toContain('/research-studio/intelligence/stops/7');
    expect(p.q('ri-dec-subject-investigation:21')!.textContent).toContain('Investigation #21');
    expect(p.q('ri-dec-pager')!.textContent).toContain('Showing 1–1 of 1');
  });

  it('a row opens why, the competing explanation and the basis beside the list', async () => {
    p = await routedPage(RiDecisionsPageComponent, 'decisions', '/ri/decisions', ['intel.read']);
    p.http
      .expectOne((r) => r.urlWithParams.startsWith(`${RI_URL}/decision-summaries/list?`))
      .flush(ok(paged([riDecisionSummary()])));
    await p.render();
    (p.q('ri-dec-version-31')!.querySelector('button') as HTMLButtonElement).click();
    await p.render();
    const why = p.el().ownerDocument.querySelector('[data-testid="ri-dec-why"]')!;
    expect(why.textContent).toContain('The registered adoption rule failed.');
    expect(why.textContent).toContain('Outcome-blind thinning');
    expect(why.textContent).toContain('Stop'); // basis { stop: 7 } as a fact
  });

  it('an unknown subject reads hidden from you or does not exist', async () => {
    p = await routedPage(RiDecisionsPageComponent, 'decisions/:subject', '/ri/decisions/x%3A1', [
      'intel.read',
    ]);
    p.http
      .expectOne((r) => r.urlWithParams.startsWith(`${RI_URL}/decision-summaries/list?`))
      .flush(ok(paged([])));
    await p.render();
    expect(p.el().textContent).toContain('Hidden from you or does not exist');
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
    // the current decision leads the page, what would change it is the lede, the basis is shown
    expect(p.el().querySelector('h2')!.textContent).toContain('Keep the default unchanged');
    expect(p.el().textContent).toContain('What would change this decision');
    expect(p.q('ri-dec-basis')).not.toBeNull();
    expect(p.q('ri-dec-links')!.textContent).toContain('All decisions');
  });
});
