import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAccountComparisonsPageComponent } from './pi-account-comparisons.component';
import { PI_URL, listPage, ok, paged, piComparison, piStatistic } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiAccountComparisonsPageComponent (account entry point)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAccountComparisonsPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('lists the account’s comparisons through the entry point', async () => {
    s = setupPi(PiAccountComparisonsPageComponent, { accountId: 7 });
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/comparisons/list` + '?'));
    expect(req.request.url).toContain('accountId=7');
    req.flush(ok(paged([piComparison()])));
    s.http
      .expectOne(`${PI_URL}/statistics/list?accountId=7&currentPage=1&itemCountPerPage=20`)
      .flush(ok(listPage([piStatistic()])));
    await s.render();
    expect(s.q('pi-what-added')!.textContent).toContain(
      'What did each strategy add to this account?',
    );
    expect(s.q('pi-what-added-list')).not.toBeNull();
    // The account's statistics come from the engine's list (no browser memory).
    expect(s.q('pi-account-statistic-301')!.getAttribute('href')).toBe(
      '/portfolio-intelligence/statistics/301',
    );
  });

  it('renders nothing without an account', async () => {
    s = setupPi(PiAccountComparisonsPageComponent, { accountId: null });
    await s.render();
    expect(s.q('pi-what-added')).toBeNull();
  });
});
