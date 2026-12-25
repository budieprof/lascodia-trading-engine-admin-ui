import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiDivergencesPageComponent } from './ei-divergences.component';
import {
  EI_URL,
  eiDivergence,
  eiDivergenceTotals,
  eiPagedWithTotals,
} from '../../testing/execution-fixtures';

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
          eiDivergence({
            id: 64,
            routeId: null,
            routeState: 'none',
            classification: 'WithinAssumption',
            thresholds: null,
            evidence: {},
          }),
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
    expect(s.q('ei-dv-route-61')!.querySelector('a')!.getAttribute('href')).toContain(
      'routes?id=11',
    );
    // an older engine (no routeState): a routable class without a route is hidden or missing
    expect(s.q('ei-dv-route-62')!.textContent).toContain('hidden from you or does not exist');
    expect(s.q('ei-dv-route-63')!.textContent).toContain('hidden from you');
    expect(s.q('ei-dv-route-64')!.textContent).toContain('not routed');
    // a row before the bars field: "not recorded", never a default
    expect(s.q('ei-dv-row-64')!.textContent).toContain('bar not recorded');
    expect(s.el.querySelector('thead')!.textContent).toContain('Realised (pips / fill)');
    // the first link of a row has its own id; the strategy links to its page
    expect(s.q('ei-dv-link-61')!.getAttribute('href')).toContain(
      '/strategy-intelligence/execution/divergences/61',
    );
    expect(s.q('ei-dv-row-61')!.querySelector('a[href="/strategies/42"]')).not.toBeNull();
  });

  it('reads strategy, symbol, class, latestOnly and page from the URL; the class chips re-read', async () => {
    s = setupPi(EiDivergencesPageComponent, {
      permissions: ['smx.read'],
      query: {
        strategyId: '42',
        symbol: 'EURUSD',
        class: 'FeedDefect',
        latestOnly: 'false',
        page: '3',
      },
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

  it('the venue control is the engine filter; the class chips and summary are the engine totals over every page', async () => {
    s = setupPi(EiDivergencesPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne(isList)
      .flush(ok(eiPagedWithTotals([eiDivergence()], eiDivergenceTotals(), 7)));
    await s.render();
    expect(s.q('ei-dv-totals')!.textContent).toContain('7 analyses match');
    expect(s.q('ei-dv-totals')!.textContent).toContain('3 material');
    expect(s.q('ei-dv-totals')!.textContent).toContain('4 persistent');
    // the chips count over every page (3 + 1 + 2 + 1 + 0), never the one row shown
    expect(s.q('ei-dv-class-EconomicChange')!.textContent).toContain('Economic change · 2');
    expect(s.q('ei-dv-class-')!.textContent).toContain('Any · 7');
    (s.q('ei-dv-venue-paper') as HTMLButtonElement).click();
    const next = s.http.expectOne(isList);
    expect(next.request.url).toContain('venue=paper');
    expect(next.request.url).toContain('currentPage=1');
    next.flush(
      ok(
        eiPagedWithTotals(
          [eiDivergence({ id: 65, isPaperAccount: true })],
          eiDivergenceTotals({ total: 1 }),
          1,
        ),
      ),
    );
    await s.render();
    expect(s.q('ei-dv-row-65')).not.toBeNull();
    expect(s.el.textContent).not.toContain('on this page');
  });

  it('an older engine without totals shows no summary, and pips come from the analysis pip size when sent', async () => {
    s = setupPi(EiDivergencesPageComponent, { permissions: ['smx.read'] });
    // a row whose components carry no pips: 0.00025 / 0.0001 = 2.50 realised, 0.00015 / 0.0001 = 1.50 assumed
    s.http
      .expectOne(isList)
      .flush(
        ok(
          paged([
            eiDivergence({ id: 66, pipSize: 0.0001, components: { components: [], rates: [] } }),
          ]),
        ),
      );
    await s.render();
    expect(s.q('ei-dv-totals')).toBeNull();
    const row = s.q('ei-dv-row-66')!.textContent!;
    expect(row).toContain('2.50');
    expect(row).toContain('1.50');
    expect(row).not.toContain('(price units)');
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
