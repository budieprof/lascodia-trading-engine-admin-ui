import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiStatisticPageComponent } from './pi-statistic.component';
import { PI_URL, listPage, ok, piStatistic, refused, typeInto } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiStatisticPageComponent (FR-P03 provenance, refused comparisons)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiStatisticPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  /** The compare picker's read: the same account's statistics (the fixture has no comparison). */
  const ACCOUNT_LIST = `${PI_URL}/statistics/list?accountId=7&currentPage=1&itemCountPerPage=50`;
  const answerList = (rows = [piStatistic()]) =>
    s!.http.expectOne(ACCOUNT_LIST).flush(ok(listPage(rows, { byKind: {} })));

  it('leads with the value, its units and currency', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic()));
    answerList();
    await s.render();
    expect(s.q('pi-stat-value')!.textContent!.trim()).toBe('120.5');
    expect(s.q('pi-stat-page')!.textContent).toContain('USD (account currency)');
    expect(s.el.querySelectorAll('h2').length).toBe(1);
    // the trail leads back to the account
    expect(s.el.querySelector('nav[aria-label="Related records"]')!.textContent).toContain('#7');
  });

  it("offers the engine's statistics of the same account as a compare picker (never itself)", async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic()));
    answerList([piStatistic(), piStatistic({ id: 302, name: 'optimizer daily R' })]);
    await s.render();
    const pick = s.q('pi-stat-recent-pick') as HTMLSelectElement;
    expect(pick.textContent).toContain('#302 optimizer daily R');
    expect(pick.textContent).not.toContain('#301');
    expect(s.el.textContent).toContain('A statistic of account #7');
  });

  it("a comparison's statistic offers that comparison's statistics", async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic({ comparisonId: 91 })));
    s.http
      .expectOne(`${PI_URL}/statistics/list?comparisonId=91&currentPage=1&itemCountPerPage=50`)
      .flush(ok(listPage([piStatistic({ id: 305, comparisonId: 91, name: 'alt net' })])));
    await s.render();
    expect((s.q('pi-stat-recent-pick') as HTMLSelectElement).textContent).toContain('#305 alt net');
    expect(s.el.textContent).toContain('A statistic of comparison #91');
  });

  it('a failed picker read leaves the id box (no picker)', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic()));
    s.http.expectOne(ACCOUNT_LIST).flush(null, { status: 500, statusText: 'Server Error' });
    await s.render();
    expect(s.q('pi-stat-recent-pick')).toBeNull();
    expect(s.q('pi-stat-other')).not.toBeNull();
  });

  it('a route the engine does not serve reads "not available yet"', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http
      .expectOne(`${PI_URL}/statistics/301`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-stat-unavailable')!.textContent).toContain('Not available yet');
  });

  it('shows population, denominator, units, clock, missing treatment and availability', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic()));
    answerList();
    await s.render();
    expect(s.q('pi-stat-name')!.textContent).toContain('account daily net result');
    expect(s.q('pi-stat-denominator')!.textContent).toContain('n = 20');
    expect(s.q('pi-stat-clock')!.textContent).toContain('New York trading day');
    expect(s.q('pi-stat-missing')!.textContent).toContain('Excluded');
    expect(s.q('pi-stat-availability')!.textContent).toContain('2 / 22');
  });

  it('a refused comparison names every mismatch and claims no difference', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic()));
    answerList();
    await s.render();
    typeInto(s.q('pi-stat-other'), '302');
    await s.render();
    (s.q('pi-stat-compare') as HTMLButtonElement).click();
    s.http
      .expectOne(`${PI_URL}/statistics/302`)
      .flush(ok(piStatistic({ id: 302, name: 'optimizer daily R', clock: 'UtcDay', units: 'R' })));
    await s.render();
    const refusal = s.q('pi-stat-refusal')!.textContent!;
    expect(refusal).toContain(
      'Refused: account daily net result and optimizer daily R cannot be compared',
    );
    expect(refusal).toContain('clock:');
    expect(refusal).toContain('units:');
    expect(s.q('pi-stat-verdict')).toBeNull();
  });

  it('a comparable pair shows both values', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic()));
    answerList();
    await s.render();
    typeInto(s.q('pi-stat-other'), '303');
    await s.render();
    (s.q('pi-stat-compare') as HTMLButtonElement).click();
    s.http
      .expectOne(`${PI_URL}/statistics/303`)
      .flush(ok(piStatistic({ id: 303, name: 'b', value: 99 })));
    await s.render();
    expect(s.q('pi-stat-verdict')!.textContent).toContain('Comparable');
  });

  it('an invalid id is not found without an engine call; a missing one is not found', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: 'abc' } });
    await s.render();
    expect(s.q('pi-stat-invalid')).not.toBeNull();
    teardown(s);
    s = setupPi(PiStatisticPageComponent, { params: { id: '9' } });
    s.http.expectOne(`${PI_URL}/statistics/9`).flush(refused('Statistic not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')!.textContent).toContain('Statistic not found');
  });
});
