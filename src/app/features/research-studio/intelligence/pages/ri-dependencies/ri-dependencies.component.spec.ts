import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiDependenciesPageComponent } from './ri-dependencies.component';
import { RI_URL, ok, paged, refused, riFindingSummary, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riDependents } from '../../testing/ri-fixtures-final';

const FLAGGED = `${RI_URL}/findings/list?currentOnly=true&flagged=true&currentPage=1&itemCountPerPage=20`;
const deps = (kind: string, id: number, page = 1, depth = 10) =>
  `${RI_URL}/dependents?kind=${kind}&id=${id}&maxDepth=${depth}&currentPage=${page}&itemCountPerPage=50`;

describe('RiDependenciesPageComponent (GET dependents)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(url = '/ri/dependencies'): Promise<void> {
    p = await routedPage(RiDependenciesPageComponent, 'dependencies', url, ['intel.read']);
  }

  it('asks the engine what depends on a record and shows the transitive dependents', async () => {
    await open();
    p.http.expectOne(FLAGGED).flush(ok(paged([])));
    await p.render();
    expect(p.q('rs-panel-empty')!.textContent).toContain('No finding is flagged');
    // No id yet: the form says what is missing and sends nothing.
    expect((p.q('ri-deps-check') as HTMLButtonElement).disabled).toBe(true);
    typeInto(p.q('ri-deps-kind'), 'Feed');
    typeInto(p.q('ri-deps-id'), '3');
    await p.render();
    p.q('ri-deps-check')!.click();
    p.http.expectOne(deps('Feed', 3)).flush(ok(riDependents()));
    await p.render();
    expect(p.q('ri-deps-subject')!.textContent).toContain('2 dependent record(s) of Feed #3');
    const finding = p.q('ri-deps-row-finding-101')!;
    expect(finding.textContent).toContain('feed:3 ← finding:101');
    expect(finding.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/findings/101',
    );
    expect(p.q('ri-deps-row-question-41')!.textContent).toContain('owns finding #101');
    expect(p.q('ri-deps-truncated')).toBeNull();
  });

  it('a deep link runs at once; truncation is said; paging', async () => {
    await open('/ri/dependencies?kind=Backtest&id=812');
    p.http.expectOne(FLAGGED).flush(ok(paged([])));
    const r = riDependents(undefined, { kind: 'Backtest', id: 812, truncated: true });
    r.dependents.pager.totalItemCount = 120;
    p.http.expectOne(deps('Backtest', 812)).flush(ok(r));
    await p.render();
    expect(p.q('ri-deps-truncated')).not.toBeNull();
    p.q('ri-deps-next')!.click();
    p.http
      .expectOne(deps('Backtest', 812, 2))
      .flush(ok(riDependents([], { kind: 'Backtest', id: 812 })));
    await p.render();
  });

  it('a flagged finding opens its own dependents; depth is bounded 1–25', async () => {
    await open();
    p.http
      .expectOne(FLAGGED)
      .flush(ok(paged([riFindingSummary({ id: 102, dependencyStatus: 'Flagged' })])));
    await p.render();
    p.q('ri-deps-of-102')!.click();
    p.http.expectOne(deps('Finding', 102)).flush(ok(riDependents([])));
    await p.render();
    expect(p.q('rs-panel-empty')!.textContent).toContain('Nothing recorded depends on this record');
    typeInto(p.q('ri-deps-depth'), '30');
    await p.render();
    expect(p.q('ri-deps-problem')!.textContent).toContain('1–25');
    expect((p.q('ri-deps-check') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a refusal and an unknown kind are shown as the engine words them', async () => {
    await open('/ri/dependencies?kind=Nope&id=1');
    p.http
      .expectOne(FLAGGED)
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    p.http.expectOne(deps('Nope', 1)).flush(refused('Unknown kind.', '-11'));
    await p.render();
    expect(p.q('rs-panel-forbidden')).not.toBeNull();
    expect(p.q('rs-panel-error')!.textContent).toContain('Unknown kind.');
  });
});
