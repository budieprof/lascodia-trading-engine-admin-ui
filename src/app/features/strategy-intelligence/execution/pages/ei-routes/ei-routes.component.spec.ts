import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiRoutesPageComponent } from './ei-routes.component';
import {
  EI_URL,
  eiPagedWithTotals,
  eiRoute,
  eiRouteDetail,
  eiRouteTotals,
} from '../../testing/execution-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${EI_URL}/routes/list`);

describe('EiRoutesPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiRoutesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('lists routes with every research link; says hidden routes are not listed', async () => {
    s = setupPi(EiRoutesPageComponent, { permissions: ['smx.read', 'intel.read'] });
    s.http.expectOne(isList).flush(
      ok(
        paged([
          eiRoute(),
          eiRoute({
            id: 12,
            state: 'Stopped',
            stopRecordId: 31,
            stoppedAtUtc: '2026-12-21T09:00:00Z',
          }),
        ]),
      ),
    );
    await s.render();
    const row = s.q('ei-rt-row-11')!;
    expect(row.textContent).toContain('Question #141');
    expect(row.textContent).toContain('Routed');
    expect(row.textContent).toContain('Economic change');
    const hrefs = [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/research-studio/intelligence/questions/141');
    expect(hrefs).toContain('/research-studio/intelligence/investigations/221');
    expect(hrefs).toContain('/strategies/42');
    expect(hrefs).toContain('/strategy-intelligence/execution/divergences/58');
    const stopped = s.q('ei-rt-row-12')!;
    expect(stopped.textContent).toContain('Stopped');
    expect(
      stopped.querySelector('a[href="/research-studio/intelligence/stops/31"]'),
    ).not.toBeNull();
    expect(s.el.textContent).toContain('hidden from you are not listed');
  });

  it('?strategyId and ?state filter; ?id opens that route in the split view with its card and history', async () => {
    s = setupPi(EiRoutesPageComponent, {
      permissions: ['smx.read'],
      query: { strategyId: '42', state: 'Routed', id: '11' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('strategyId=42');
    expect(req.request.url).toContain('state=Routed');
    req.flush(ok(paged([eiRoute()])));
    await s.render();
    expect(s.q('ei-rt-row-11')!.classList.contains('rk-row-active')).toBe(true);
    const detail = s.q('ei-rt-detail')!;
    expect(detail.textContent).toContain('Route #11');
    expect(detail.querySelector('[data-testid="ei-route-programme"] a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/programmes/9',
    );
    expect(detail.textContent).toContain('History of this route');
    expect(detail.textContent).toContain('42|EURUSD|live|EconomicChange');
    // without intel.read the RI links say so
    expect(detail.textContent).toContain('needs intel.read');
  });

  it('?id of a route not on the page is read by id (GET routes/{id}) and opens; -14 reads hidden with no Retry', async () => {
    s = setupPi(EiRoutesPageComponent, { permissions: ['smx.read'], query: { id: '12' } });
    s.http.expectOne(isList).flush(ok(paged([eiRoute()])));
    await s.render();
    s.http
      .expectOne(`${EI_URL}/routes/12`)
      .flush(ok(eiRouteDetail({ route: eiRoute({ id: 12, state: 'Stopped' }) })));
    await s.render();
    expect(s.q('ei-rt-detail')!.textContent).toContain('Route #12');
    teardown(s);
    s = setupPi(EiRoutesPageComponent, { permissions: ['smx.read'], query: { id: '99' } });
    s.http.expectOne(isList).flush(ok(paged([eiRoute()])));
    await s.render();
    s.http.expectOne(`${EI_URL}/routes/99`).flush(refused('Execution route not found', '-14'));
    await s.render();
    const state = s.q('ei-rt-detail-state')!;
    expect(state.textContent).toContain('Hidden from you or does not exist');
    expect(
      [...state.querySelectorAll('button')].some((b) => b.textContent?.includes('Retry')),
    ).toBe(false);
  });

  it('the venue control is the engine filter; the state chips are the engine totals', async () => {
    s = setupPi(EiRoutesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(eiPagedWithTotals([eiRoute()], eiRouteTotals(), 3)));
    await s.render();
    expect(s.q('ei-rt-totals')!.textContent).toContain('3 routes visible to you');
    expect(s.q('ei-rt-state-Routed')!.textContent).toContain('Routed · 2');
    expect(s.q('ei-rt-state-Stopped')!.textContent).toContain('Stopped · 1');
    (s.q('ei-rt-venue-live') as HTMLButtonElement).click();
    const next = s.http.expectOne(isList);
    expect(next.request.url).toContain('venue=live');
    next.flush(ok(eiPagedWithTotals([], eiRouteTotals({ total: 0 }), 0)));
    await s.render();
  });

  it('a row opens on click; the state chips re-read', async () => {
    s = setupPi(EiRoutesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([eiRoute()])));
    await s.render();
    s.q('ei-rt-open-11')!.click();
    await s.render();
    expect(s.q('ei-rt-detail')).not.toBeNull();
    (s.q('ei-rt-state-Stopped') as HTMLButtonElement).click();
    const next = s.http.expectOne(isList);
    expect(next.request.url).toContain('state=Stopped');
    next.flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
  });
});
