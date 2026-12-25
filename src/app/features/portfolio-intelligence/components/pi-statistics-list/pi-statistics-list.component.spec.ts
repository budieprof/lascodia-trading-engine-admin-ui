import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiStatisticsListComponent } from './pi-statistics-list.component';
import { PI_URL, listPage, ok, piStatistic, refused } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiStatisticsListComponent (GET statistics/list)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiStatisticsListComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it("one account's statistics, newest first, each a link with its units, clock and computed time", async () => {
    s = setupPi(PiStatisticsListComponent, {
      inputs: { accountId: 7, testId: 'x', linkPrefix: 'x-' },
    });
    s.http
      .expectOne(`${PI_URL}/statistics/list?accountId=7&currentPage=1&itemCountPerPage=20`)
      .flush(
        ok(
          listPage(
            [piStatistic(), piStatistic({ id: 302, value: null, units: 'R', currency: null })],
            {},
            30,
          ),
        ),
      );
    await s.render();
    expect(s.q('x-301')!.getAttribute('href')).toBe('/portfolio-intelligence/statistics/301');
    const t = s.q('x')!.textContent!;
    expect(t).toContain('USD (account currency)');
    expect(t).toContain('no value');
    expect(t).toContain('New York trading day');
    expect(t).toContain('UTC');
    // One account's list has no scope column.
    expect(t).not.toContain('Account / comparison');
    expect(s.q('x-more')!.textContent).toContain('The 2 newest of 30 statistics');
  });

  it('unfiltered (the organisation) adds the account / comparison column', async () => {
    s = setupPi(PiStatisticsListComponent, { inputs: { testId: 'x' } });
    s.http
      .expectOne(`${PI_URL}/statistics/list?currentPage=1&itemCountPerPage=20`)
      .flush(ok(listPage([piStatistic({ comparisonId: 91 })])));
    await s.render();
    expect(s.q('x')!.textContent).toContain('Comparison #91');
    expect(s.q('x-more')).toBeNull();
  });

  it('empty is said; an unknown comparison (-14) is not found; not served is "not available yet"', async () => {
    s = setupPi(PiStatisticsListComponent, { inputs: { comparisonId: 91 } });
    s.http
      .expectOne(`${PI_URL}/statistics/list?comparisonId=91&currentPage=1&itemCountPerPage=20`)
      .flush(ok(listPage([])));
    await s.render();
    expect(s.el.textContent).toContain('No statistic is stored here yet');
    teardown(s);
    s = setupPi(PiStatisticsListComponent, { inputs: { comparisonId: 91 } });
    s.http
      .expectOne(`${PI_URL}/statistics/list?comparisonId=91&currentPage=1&itemCountPerPage=20`)
      .flush(refused('Comparison not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
    teardown(s);
    s = setupPi(PiStatisticsListComponent, { inputs: { comparisonId: 91 } });
    s.http
      .expectOne(`${PI_URL}/statistics/list?comparisonId=91&currentPage=1&itemCountPerPage=20`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.el.textContent).toContain('Not available yet');
  });
});
