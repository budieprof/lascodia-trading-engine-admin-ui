import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiMethodDecisionsPageComponent } from './ri-method-decisions.component';
import { RI_URL, ok, paged, refused } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riMethodDecision } from '../../testing/ri-fixtures-method';

const LIST = (r: { urlWithParams: string }) =>
  r.urlWithParams.startsWith(`${RI_URL}/method-learning/decisions/list?`);

describe('RiMethodDecisionsPageComponent (RI-11 decision population)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  it('lists recorded decisions with time, due date, forecasts as %, arm and linked records', async () => {
    p = await routedPage(
      RiMethodDecisionsPageComponent,
      'method/decisions',
      '/ri/method/decisions?familyKey=family%3Acompression&comparisonId=5',
      ['intel.read'],
    );
    const req = p.http.expectOne(LIST);
    expect(req.request.urlWithParams).toContain('familyKey=family%3Acompression');
    expect(req.request.urlWithParams).toContain('comparisonId=5');
    req.flush(ok(paged([riMethodDecision()], 1)));
    await p.render();
    const row = p.q('ri-mld-row-301')!;
    expect(row.textContent).toContain('Challenger');
    expect(row.textContent).toContain('30.0 %');
    expect(row.textContent).toContain('UTC');
    expect(row.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/method/decisions/301',
    );
    const hrefs = [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/research-studio/intelligence/method/comparisons/5');
    expect(hrefs).toContain('/research-studio/intelligence/questions/41');
    expect(p.q('ri-mld-table')!.querySelector('caption')!.textContent).not.toContain(
      'times in UTC',
    );
    expect(p.q('ri-mld-pager')!.textContent).toContain('Showing 1–1 of 1');
    expect((p.q('ri-mld-comparison') as HTMLInputElement).value).toBe('5');
  });

  it('a refusal is its own state, never an empty list', async () => {
    p = await routedPage(
      RiMethodDecisionsPageComponent,
      'method/decisions',
      '/ri/method/decisions',
      ['intel.read'],
    );
    p.http.expectOne(LIST).flush(refused('Method learning is off.', '-503'));
    await p.render();
    expect(p.q('rs-panel-disabled')).not.toBeNull();
  });
});
