import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiChainsPageComponent } from './ei-chains.component';
import { EI_URL, eiChain, eiRejectedChain } from '../../testing/execution-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${EI_URL}/chains/list`);

describe('EiChainsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiChainsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('lists chains in pips: realised, assumed, excess, flags and unknowns; a rejection has no fill', async () => {
    s = setupPi(EiChainsPageComponent, { permissions: ['smx.read'] });
    expect(s.q('rk-skeleton-table')).not.toBeNull();
    s.http.expectOne(isList).flush(ok(paged([eiChain(), eiRejectedChain()])));
    await s.render();
    const filled = s.q('ei-ch-row-9001')!.textContent!;
    // 0.00017 / pip 0.0001 = 1.70 pips realised, 1.20 assumed, +0.50 excess
    expect(filled).toContain('1.70');
    expect(filled).toContain('1.20');
    expect(filled).toContain('+0.50');
    expect(s.el.querySelector('thead')!.textContent).toContain('Realised (pips / unit)');
    // the flag is a readable label with the raw key kept as its tooltip
    expect(filled).toContain('Feed: stale decision quote');
    expect(
      s.q('ei-ch-row-9001')!.querySelector('[title="feed:stale-decision-quote"]'),
    ).not.toBeNull();
    expect(s.q('ei-ch-row-9002')!.textContent).toContain('no fill');
    expect(s.q('ei-ch-row-9002')!.textContent).toContain('unknown');
    // the order link is explicit (the row now has several links)
    expect(s.q('ei-ch-link-9001')!.getAttribute('href')).toContain(
      '/strategy-intelligence/execution/chains/9001',
    );
    expect(s.q('ei-ch-row-9001')!.querySelector('a[href="/strategies/42"]')).not.toBeNull();
  });

  it('filters by strategy (deep link) and outcome; a malformed id is refused without a call', async () => {
    s = setupPi(EiChainsPageComponent, { permissions: ['smx.read'], query: { strategyId: '42' } });
    const first = s.http.expectOne(isList);
    expect(first.request.url).toContain('strategyId=42');
    first.flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    typeInto(s.q('ei-ch-strategy'), 'x');
    await s.render();
    s.fixture.componentInstance.apply();
    await s.render();
    expect(s.el.textContent).toContain('positive whole number');
  });

  it('the venue control sends venue=paper|live; Both omits it; every URL filter is read', async () => {
    s = setupPi(EiChainsPageComponent, {
      permissions: ['smx.read'],
      query: { venue: 'paper', outcome: 'Rejected', accountId: '7', symbol: 'EURUSD', page: '2' },
    });
    const first = s.http.expectOne(isList);
    expect(first.request.url).toContain('venue=paper');
    expect(first.request.url).toContain('outcome=Rejected');
    expect(first.request.url).toContain('tradingAccountId=7');
    expect(first.request.url).toContain('currentPage=2');
    first.flush(ok(paged([])));
    await s.render();
    (s.q('ei-ch-venue-both') as HTMLButtonElement).click();
    const both = s.http.expectOne(isList);
    expect(both.request.url).not.toContain('venue=');
    both.flush(ok(paged([])));
    await s.render();
    (s.q('ei-ch-venue-live') as HTMLButtonElement).click();
    const live = s.http.expectOne(isList);
    expect(live.request.url).toContain('venue=live');
    live.flush(ok(paged([])));
    await s.render();
  });

  it('as of an instant: the chip says so; links carry asOf', async () => {
    s = setupPi(EiChainsPageComponent, {
      permissions: ['smx.read'],
      query: { asOf: '2026-12-20T00:00:00.000Z' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('asOf=2026-12-20');
    req.flush(ok(paged([eiChain()])));
    await s.render();
    expect(s.q('ei-asof-chip')!.textContent).toContain('Viewing as known at 20 Dec 2026');
    expect(s.q('ei-ch-link-9001')!.getAttribute('href')).toContain('asOf=');
  });
});
