import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiRoutesPageComponent } from './ei-routes.component';
import { EI_URL, eiRoute } from '../../testing/execution-fixtures';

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
    s.http
      .expectOne(isList)
      .flush(ok(paged([eiRoute(), eiRoute({ id: 12, state: 'Stopped', stopRecordId: 31, stoppedAtUtc: '2026-12-21T09:00:00Z' })])));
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
    expect(stopped.querySelector('a[href="/research-studio/intelligence/stops/31"]')).not.toBeNull();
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

  it('?id of a route not on the page says so (it may be hidden), never guessed', async () => {
    s = setupPi(EiRoutesPageComponent, { permissions: ['smx.read'], query: { id: '99' } });
    s.http.expectOne(isList).flush(ok(paged([eiRoute()])));
    await s.render();
    expect(s.q('ei-rt-missing')!.textContent).toContain('Route #99 is not on this page');
    expect(s.q('ei-rt-detail')).toBeNull();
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
