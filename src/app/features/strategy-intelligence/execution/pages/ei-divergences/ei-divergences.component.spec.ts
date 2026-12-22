import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiDivergencesPageComponent } from './ei-divergences.component';
import { EI_URL, eiDivergence } from '../../testing/execution-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${EI_URL}/divergences/list`);

describe('EiDivergencesPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiDivergencesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('lists analyses: labelled counts, per-fill cost in pips, the bar per row, the route as the engine states it', async () => {
    s = setupPi(EiDivergencesPageComponent, { permissions: ['smx.read'] });
    expect(s.q('rk-skeleton-table')).not.toBeNull();
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('latestOnly=true');
    req.flush(
      ok(
        paged([
          eiDivergence(),
          eiDivergence({ id: 62, routeId: null }),
          eiDivergence({ id: 63, routeId: null, routeState: 'withheld' }),
          eiDivergence({ id: 64, routeId: null, routeState: 'none', classification: 'WithinAssumption', thresholds: null, evidence: {} }),
        ]),
      ),
    );
    await s.render();
    const row = s.q('ei-dv-row-61')!.textContent!;
    expect(row).toContain('Economic change');
    expect(row).toContain('66.7 %');
    expect(row).toContain('bar > 25 %');
    // 0.8 + 0.1 + 0.4 + 1.2 pips realised, 0.5 + 0 + 0.2 + 0.8 assumed (the components' own pips)
    expect(row).toContain('2.50');
    expect(row).toContain('1.50');
    expect(s.q('ei-dv-route-61')!.textContent).toContain('route #11');
    expect(s.q('ei-dv-route-61')!.querySelector('a')!.getAttribute('href')).toContain('routes?id=11');
    // an older engine (no routeState): a routable class without a route is hidden or missing
    expect(s.q('ei-dv-route-62')!.textContent).toContain('hidden from you or does not exist');
    expect(s.q('ei-dv-route-63')!.textContent).toContain('hidden from you');
    expect(s.q('ei-dv-route-64')!.textContent).toContain('not routed');
    // a row before the bars field: "not recorded", never a default
    expect(s.q('ei-dv-row-64')!.textContent).toContain('bar not recorded');
    expect(s.el.querySelector('thead')!.textContent).toContain('Realised (pips / fill)');
    // the first link of a row has its own id; the strategy links to its page
    expect(s.q('ei-dv-link-61')!.getAttribute('href')).toContain('/strategy-intelligence/execution/divergences/61');
    expect(s.q('ei-dv-row-61')!.querySelector('a[href="/strategies/42"]')).not.toBeNull();
  });

  it('reads strategy, symbol, class, latestOnly and page from the URL; the class chips re-read', async () => {
    s = setupPi(EiDivergencesPageComponent, {
      permissions: ['smx.read'],
      query: { strategyId: '42', symbol: 'EURUSD', class: 'FeedDefect', latestOnly: 'false', page: '3' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('strategyId=42');
    expect(req.request.url).toContain('symbol=EURUSD');
    expect(req.request.url).toContain('classification=FeedDefect');
    expect(req.request.url).not.toContain('latestOnly=');
    expect(req.request.url).toContain('currentPage=3');
    req.flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    (s.q('ei-dv-class-EconomicChange') as HTMLButtonElement).click();
    const next = s.http.expectOne(isList);
    expect(next.request.url).toContain('classification=EconomicChange');
    expect(next.request.url).toContain('currentPage=1');
    next.flush(ok(paged([])));
    await s.render();
  });

  it('the venue control narrows the rows on this page only — no engine call', async () => {
    s = setupPi(EiDivergencesPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne(isList)
      .flush(ok(paged([eiDivergence(), eiDivergence({ id: 65, isPaperAccount: true })])));
    await s.render();
    (s.q('ei-dv-venue-paper') as HTMLButtonElement).click();
    await s.render();
    s.http.expectNone(isList);
    expect(s.q('ei-dv-row-61')).toBeNull();
    expect(s.q('ei-dv-row-65')).not.toBeNull();
    expect(s.el.textContent).toContain('the engine has no venue filter here');
  });

  it('a quiet refresh that fails keeps the rows with a could-not-refresh bar', async () => {
    s = setupPi(EiDivergencesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([eiDivergence()])));
    await s.render();
    s.fixture.componentInstance.load(true);
    s.http.expectOne(isList).flush(refused('The engine is busy.', '-500'));
    await s.render();
    expect(s.q('ei-dv-row-61')).not.toBeNull();
    expect(s.el.textContent).toContain('Could not refresh');
    expect(s.el.textContent).toContain('The engine is busy.');
  });
});
