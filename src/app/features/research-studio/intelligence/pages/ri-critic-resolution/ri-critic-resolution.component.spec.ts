import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiCriticResolutionPageComponent } from './ri-critic-resolution.component';
import { RI_URL, ok, refused } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riResolution } from '../../testing/ri-fixtures-design';

const RES = `${RI_URL}/critic-resolutions/61`;

describe('RiCriticResolutionPageComponent (GET critic-resolutions/{id})', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(url = '/ri/critic-resolutions/61'): Promise<void> {
    p = await routedPage(RiCriticResolutionPageComponent, 'critic-resolutions/:id', url, [
      'intel.read',
    ]);
  }

  it('says what blocks the recommendation; checks come before objections; both passes are linked', async () => {
    await open();
    p.http.expectOne(RES).flush(ok(riResolution()));
    await p.render();
    expect(p.el().querySelector('h2')!.textContent).toContain('Recommendation withheld');
    expect(p.q('ri-cr-disposition')!.textContent).toContain('Withheld');
    expect(p.q('ri-cr-summary')!.textContent).toContain('blocks the recommendation');
    expect(p.q('ri-cr-checks')!.textContent).toContain('interval-min-effect');
    expect(p.q('ri-cr-checks')!.textContent).toContain('not demonstrated');
    expect(p.q('ri-cr-checks')!.textContent).toContain('critical');
    expect(p.q('ri-cr-objections')!.textContent).toContain('Unresolved');
    expect(p.q('ri-cr-objections')!.textContent).toContain('reversing');
    const a = p.q('ri-cr-checks')!;
    const b = p.q('ri-cr-objections')!;
    expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(p.q('ri-cr-invalidated')!.textContent).toContain('Nothing invalidated');
    const rail = [...p.q('ri-cr-links')!.querySelectorAll('a')].map((x) => x.getAttribute('href'));
    expect(rail).toContain('/research-studio/intelligence/critic-passes/51');
    expect(rail).toContain('/research-studio/intelligence/critic-passes/52');
    expect(rail).toContain('/research-studio/intelligence/findings/101');
    expect(p.q('ri-cr-summary')!.textContent).toContain('22 Dec 2026, 08:00 UTC');
  });

  it('a narrowed resolution shows the claim before and after', async () => {
    await open();
    p.http.expectOne(RES).flush(
      ok(
        riResolution({
          disposition: 'Narrowed',
          recommendationWithheld: false,
          finalRecommendation: 'Adopt compression in London hours',
          narrowedClaim: 'Only in London hours',
          unresolvedReversing: 0,
        }),
      ),
    );
    await p.render();
    expect(p.el().querySelector('h2')!.textContent).toContain('Adopt compression in London hours');
    expect(p.q('ri-cr-summary')!.textContent).toContain('Only in London hours');
    expect(p.q('ri-cr-summary')!.textContent).not.toContain('blocks the recommendation');
  });

  it('a hidden or missing resolution reads the same', async () => {
    await open();
    p.http.expectOne(RES).flush(refused('Not found.', '-14'));
    await p.render();
    expect(p.q('rs-panel-notFound')!.textContent).toContain('Hidden from you or does not exist');
  });
});
