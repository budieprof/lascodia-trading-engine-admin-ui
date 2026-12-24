import { afterEach, describe, expect, it } from 'vitest';

import { RkMiniChartComponent } from '@shared/components/research-kit';

import { PiComparisonPageComponent } from './pi-comparison.component';
import { PiAlternativesComponent } from '../../components/pi-alternatives/pi-alternatives.component';
import {
  PI_URL,
  listPage,
  ok,
  paged,
  piAttribution,
  piComparison,
  piDivergence,
  piStatistic,
  refused,
} from '../../testing/pi-fixtures';
import { setupPiAsync, teardown, type PiSetup } from '../../testing/pi-testbed';
import { p2Comparison } from '../../testing/pi-p2-fixtures';

const GET = `${PI_URL}/comparisons/91`;

describe('PiComparisonPageComponent (PI-2 comparison detail)', () => {
  let s: PiSetup<PiComparisonPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  const open = (query: Record<string, string> = {}, extra = {}) =>
    setupPiAsync(PiComparisonPageComponent, { params: { id: '91' }, query, ...extra }, [
      PiAlternativesComponent,
      RkMiniChartComponent,
    ]);

  it('shows the decision, frozen start, cost model, freshness, unreconstructable items and the alternatives', async () => {
    s = await open();
    s.http.expectOne(GET).flush(ok(piComparison()));
    await s.render();
    expect(s.q('pi-cmp-status')!.textContent).toContain('Completed');
    expect(s.q('pi-cmp-decision')!.textContent).toContain('Decision: Keep');
    expect(s.q('pi-cmp-claims')!.textContent).toContain('does not stand');
    expect(s.q('pi-cmp-facts-list')!.textContent).toContain('f00dfeed');
    expect(s.q('pi-cmp-cost')!.textContent).not.toContain("not the account's own");
    expect(s.q('pi-cmp-unreconstructable')!.textContent).toContain('outcome not observable');
    expect(s.q('pi-alt-table')).not.toBeNull();
  });

  it('leads with the verdict: title, disposition chip, KPI strip with the currency, provenance in the rail', async () => {
    s = await open();
    s.http.expectOne(GET).flush(ok(piComparison()));
    await s.render();
    expect(s.q('pi-cmp-title')!.textContent).toContain('What did Strategy #3 add?');
    expect(s.q('pi-cmp-disposition')!.textContent).toContain('Decision: Keep');
    // the verdict section comes before the views and the provenance
    const page = s.q('pi-cmp-page')!;
    const verdict = s.q('pi-cmp-verdict')!;
    const facts = s.q('pi-cmp-facts-list')!;
    expect(verdict.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(page.querySelector('aside')!.contains(facts)).toBe(true);
    // best Δ vs Keep: Reduce −1,300 and Fund C −800 → Fund C, in USD
    expect(s.q('pi-cmp-kpi-best')!.textContent).toContain('-800.00');
    expect(page.textContent).toContain('Fund C, C first');
    expect(page.textContent).toContain('USD');
    // related records are links
    const related = s.q('pi-cmp-related')!;
    expect(related.textContent).toContain('Subject: Strategy #3');
    expect(related.querySelector('a[href*="stress-runs"]')).not.toBeNull();
    expect(s.q('pi-cmp-hints')!.querySelectorAll('li').length).toBeLessThanOrEqual(3);
  });

  it('every view is deep-linkable, evidence included, and the tabs are a real tablist', async () => {
    s = await open({ view: 'evidence' });
    s.http.expectOne(GET).flush(ok(p2Comparison()));
    await s.render();
    expect(s.q('pi-cmp-view-evidence')!.getAttribute('aria-selected')).toBe('true');
    expect(s.q('pi-cmp-view-evidence')!.getAttribute('role')).toBe('tab');
    expect(s.q('pi-p2-bridges')).not.toBeNull();
    // arrow keys move between the views
    const list = s.el.querySelector('[role="tablist"]') as HTMLElement;
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await s.render();
    expect(s.q('pi-cmp-view-alternatives')!.getAttribute('aria-selected')).toBe('true');
  });

  it("links to the comparison's decisions and lists its statistics from the engine once opened", async () => {
    s = await open();
    s.http.expectOne(GET).flush(ok(piComparison()));
    await s.render();
    const link = s.q('pi-cmp-decisions-link')!;
    expect(link.getAttribute('href')).toBe('/portfolio-intelligence/decisions?comparisonId=91');
    // Nothing read until the list is opened.
    s.http.expectNone((r) => r.url.includes('/statistics/list'));
    const details = s.q('pi-cmp-statistics') as HTMLDetailsElement;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    await s.render();
    s.http
      .expectOne(`${PI_URL}/statistics/list?comparisonId=91&currentPage=1&itemCountPerPage=20`)
      .flush(ok(listPage([piStatistic({ id: 305, comparisonId: 91, name: 'alt net' })])));
    await s.render();
    expect(s.q('pi-cmp-statistic-305')!.textContent).toContain('alt net');
  });

  it('labels a cost model that is not the account’s', async () => {
    s = await open();
    s.http.expectOne(GET).flush(ok(piComparison({ costModelIsAccounts: false })));
    await s.render();
    expect(s.q('pi-cmp-cost')!.textContent).toContain("not the account's own");
    expect(s.q('pi-cmp-cost')!.textContent).toContain('cannot back a P3 decision');
  });

  it('switches to the divergence inspector and attribution views', async () => {
    s = await open({ view: 'divergence' });
    s.http.expectOne(GET).flush(ok(piComparison()));
    await s.render();
    const firsts = s.http.expectOne(
      (r) => r.url.startsWith(`${GET}/divergences` + '?') && r.url.includes('firstOnly=true'),
    );
    expect(firsts.request.url).toContain('alternativeId=402');
    firsts.flush(ok(paged([piDivergence({ alternativeId: 402 })])));
    s.http
      .expectOne(
        (r) => r.url.startsWith(`${GET}/divergences` + '?') && !r.url.includes('firstOnly='),
      )
      .flush(ok(paged([piDivergence()])));
    await s.render();
    expect(s.q('pi-div-first')).not.toBeNull();
    s.q('pi-cmp-view-attribution')!.click();
    await s.render();
    s.http.expectOne(`${GET}/attribution`).flush(ok([piAttribution()]));
    await s.render();
    expect(s.q('pi-attr-table')).not.toBeNull();
    expect(s.q('pi-cmp-view-attribution')!.getAttribute('aria-selected')).toBe('true');
  });

  it('a running comparison says so; a push for it reloads', async () => {
    s = await open({}, { withActivity: true });
    s.http
      .expectOne(GET)
      .flush(ok(piComparison({ status: 'Running', alternatives: [], decisionJson: null })));
    await s.render();
    expect(s.q('pi-cmp-running')!.textContent).toContain('running');
    s.activity.tickles.next({
      views: ['comparisons'],
      cause: 'push',
      event: { kind: 'comparison.completed', subjectId: 5 },
    });
    s.http.expectNone(GET);
    s.activity.tickles.next({
      views: ['comparisons'],
      cause: 'push',
      event: { kind: 'comparison.completed', subjectId: 91 },
    });
    s.http.expectOne(GET).flush(ok(piComparison()));
    await s.render();
    expect(s.q('pi-cmp-status')!.textContent).toContain('Completed');
  });

  it('a refused / failed comparison shows its reason', async () => {
    s = await open();
    s.http.expectOne(GET).flush(
      ok(
        piComparison({
          status: 'Refused',
          alternatives: [],
          failureReason:
            'freshness: freshness.spent — 2024-02 is Spent (EURUSD H1; enforcement on)',
          decisionJson: JSON.stringify({
            disposition: 'Keep',
            summary: 'Refused: freshness',
            reasons: [],
          }),
        }),
      ),
    );
    await s.render();
    expect(s.q('pi-cmp-failure')!.textContent).toContain('freshness.spent');
  });

  it('unavailable (route not served), not found (-14) and an invalid id are distinct', async () => {
    s = await open();
    s.http.expectOne(GET).flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-cmp-unavailable')).not.toBeNull();
    teardown(s);
    s = await open();
    s.http
      .expectOne(GET)
      .flush(refused('Comparison not found', '-14'), { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('rs-panel-notFound')!.textContent).toContain('Comparison not found');
    teardown(s);
    s = await setupPiAsync(PiComparisonPageComponent, { params: { id: 'x' } }, [
      PiAlternativesComponent,
      RkMiniChartComponent,
    ]);
    await s.render();
    expect(s.q('pi-cmp-invalid')!.textContent).toContain('Hidden from you or does not exist');
    expect(s.q('pi-cmp-invalid')!.textContent).toContain('is not a comparison id');
  });

  it('roadmap P2: a comparison deferred for want of evidence names the smallest next observation; InsufficientEvidence is its own verdict', async () => {
    s = await open();
    s.http.expectOne(GET).flush(ok(p2Comparison()));
    await s.render();
    expect(s.q('pi-cmp-deferred-evidence')!.textContent).toContain('Deferred for want of evidence');
    expect(s.q('pi-cmp-deferred-evidence')!.textContent).toContain('1 more needed');
    expect(s.q('pi-cmp-insufficient')!.textContent).toContain('insufficient evidence');
    expect(s.q('pi-cmp-verdicts')!.textContent).toContain('chosen');
    // the fill counts are labelled in the alternatives table
    expect(s.q('pi-alt-fill-rule')!.textContent).toContain('Hypothetical');
    // the P2 evidence view
    (s.q('pi-cmp-view-evidence') as HTMLButtonElement).click();
    await s.render();
    expect(s.q('pi-p2-bridges')).not.toBeNull();
  });
});
