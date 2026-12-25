import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { DiscoveryOutcomesPageComponent } from './discovery-outcomes.component';
import { DQ_URL, dqOutcome, dqOutcomeTotals } from '../../testing/discovery-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${DQ_URL}/outcomes/list`);

describe('DiscoveryOutcomesPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<DiscoveryOutcomesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('negative results kept as valid outcomes: friendly labels, kit tones, separate resource columns', async () => {
    s = setupPi(DiscoveryOutcomesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(
      ok(
        paged([
          dqOutcome(),
          dqOutcome({
            id: 42,
            investigationId: 798,
            kind: 'NoDecisionChange',
            strategyId: 42,
            handoffId: 7,
          }),
        ]),
      ),
    );
    await s.render();
    const ruled = s.q('dq-out-row-41')!;
    expect(ruled.textContent).toContain('Ruled out');
    expect(ruled.querySelector('.t-info')).not.toBeNull();
    expect(ruled.querySelector('.t-bad')).toBeNull();
    expect(ruled.textContent).toContain('24 trials');
    expect(ruled.textContent).toContain('1 h 06 min');
    expect(s.q('dq-out-row-42')!.textContent).toContain('No decision change');
    // the strategy goes to the SX-4 dossier first, the strategy page second
    const links = [...s.q('dq-out-row-42')!.querySelectorAll('a')].map(
      (a) => a.getAttribute('href') ?? '',
    );
    expect(links.some((h) => h.includes('/strategy-intelligence/dossier/strategies/42'))).toBe(
      true,
    );
    expect(links.some((h) => h.endsWith('/strategies/42'))).toBe(true);
  });

  it('Details: statement, reopen condition, question and finding links, a revisit check and the charges', async () => {
    s = setupPi(DiscoveryOutcomesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([dqOutcome()])));
    await s.render();
    s.fixture.componentInstance.selected.set(dqOutcome());
    await s.render();
    const d = s.q('dq-out-detail')!;
    expect(d.textContent).toContain('the carry edge disappears at cost ×2');
    expect(d.textContent).toContain('a cheaper venue for USDJPY');
    expect(d.querySelector('a[href*="questions/699"]')).not.toBeNull();
    expect(d.querySelector('a[href*="findings/899"]')).not.toBeNull();
    expect(d.querySelector('a[href*="revisit-check?prior=799"]')).not.toBeNull();
    expect(d.querySelector('a[href*="charges?investigationId=799"]')).not.toBeNull();
  });

  it('reads queue, kind, month and page from the URL', async () => {
    s = setupPi(DiscoveryOutcomesPageComponent, {
      permissions: ['smx.read'],
      query: { queue: 'Challenge', kind: 'RuledOut', period: '2026-12', page: '2' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('queue=Challenge');
    expect(req.request.url).toContain('kind=RuledOut');
    expect(req.request.url).toContain('period=2026-12');
    expect(req.request.url).toContain('currentPage=2');
    req.flush(ok(paged([dqOutcome()], 51, 2, 50)));
    await s.render();
    expect(s.q('dq-out-pager-text')!.textContent).toContain('Page 2 of 2');
  });

  it('per-kind totals are the engine totals over the filtered set; the investigation filter is sent and links its admission', async () => {
    s = setupPi(DiscoveryOutcomesPageComponent, {
      permissions: ['smx.read'],
      query: { investigationId: '799' },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('investigationId=799');
    const totals = dqOutcomeTotals([
      dqOutcome(),
      dqOutcome({ id: 2, kind: 'RuledOut' }),
      dqOutcome({ id: 3, kind: 'Supported' }),
    ]);
    req.flush(ok({ ...paged([dqOutcome()]), totals }));
    await s.render();
    expect(s.q('dq-out-totals-Supported')!.textContent).toContain('1');
    expect(s.q('dq-out-totals-Inconclusive')!.textContent).toContain('0');
    expect(s.q('dq-out-totals-Supported')!.getAttribute('href')).toContain('kind=Supported');
    expect(s.q('dq-out-totals-Supported')!.getAttribute('href')).toContain('investigationId=799');
  });
});
