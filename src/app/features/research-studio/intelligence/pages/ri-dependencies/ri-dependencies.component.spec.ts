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
    // No id yet: nothing is sent, and nothing warns before anything was typed — the result says what to try.
    expect((p.q('ri-deps-check') as HTMLButtonElement).disabled).toBe(true);
    expect(p.q('ri-deps-problem')).toBeNull();
    expect(p.q('ri-deps-idle')!.textContent).toContain('Pick a record to follow');
    // Kind options keep the engine's names as values, humanised labels.
    const opt = p.q('ri-deps-kind')!.querySelector('option[value="StudyRun"]')!;
    expect(opt.textContent).toContain('Study run');
    typeInto(p.q('ri-deps-kind'), 'Feed');
    typeInto(p.q('ri-deps-id'), '3');
    await p.render();
    p.q('ri-deps-check')!.click();
    p.http.expectOne(deps('Feed', 3)).flush(
      ok(
        riDependents(undefined, {
          // Engine gaps/ri: totals over every dependent found — more than the page holds.
          totals: {
            total: 140,
            byKind: { finding: 90, question: 38, study: 12 },
            flaggedFindings: 7,
            deepestHop: 4,
          },
        }),
      ),
    );
    await p.render();
    expect(p.q('ri-deps-kpi-findings')!.textContent).toContain('90');
    expect(p.q('ri-deps-kpi-findings')!.closest('li')!.textContent).toContain('7 flagged');
    expect(p.q('ri-deps-kpi-questions')!.textContent).toContain('38');
    expect(p.q('ri-deps-kpi-studies')!.textContent).toContain('12');
    expect(p.q('ri-deps-kpi-depth')!.textContent).toContain('4');
    const subject = p.q('ri-deps-subject')!.textContent!.replace(/\s+/g, ' ');
    expect(subject).toContain('2 dependent records of');
    expect(subject).toContain('Feed #3');
    // Each hop of the path is a reference chip; a finding hop links to the finding.
    const hop = p.q('ri-deps-row-finding-101')!.querySelector('.path a');
    expect(hop?.getAttribute('href')).toBe('/research-studio/intelligence/findings/101');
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
    expect(p.q('ri-deps-pager')!.textContent).toContain('Showing 1–2 of 120');
    const next = [...p.q('ri-deps-pager')!.querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'Next',
    )!;
    next.click();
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

  it('a quiet refresh that fails keeps the rows and says it could not refresh', async () => {
    await open('/ri/dependencies?kind=Feed&id=3');
    p.http
      .expectOne(FLAGGED)
      .flush(
        ok(paged([riFindingSummary({ id: 102, dependencyStatus: 'Flagged', questionId: 41 })])),
      );
    p.http.expectOne(deps('Feed', 3)).flush(ok(riDependents()));
    await p.render();
    // The flagged finding names its question as a link.
    expect(
      p
        .q('ri-deps-flagged-102')!
        .querySelector('a[href="/research-studio/intelligence/questions/41"]'),
    ).not.toBeNull();
    (p.el().querySelector('app-refresh-button button') as HTMLButtonElement).click();
    p.http.expectOne(FLAGGED).flush(ok(paged([riFindingSummary({ id: 102 })])));
    p.http
      .expectOne(deps('Feed', 3))
      .flush(refused('Engine busy.', '-500'), { status: 500, statusText: 'Error' });
    await p.render();
    expect(p.q('ri-deps-table')).not.toBeNull();
    expect(p.q('ri-stale')!.textContent).toContain('Could not refresh');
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
