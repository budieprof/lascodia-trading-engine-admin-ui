import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { appStorage } from '@core/storage/app-storage';

import { PiStatisticPageComponent } from './pi-statistic.component';
import { RECENT_STATISTICS_KEY, readRecentStatistics } from '../../model/pi-recent';
import { PI_URL, ok, piStatistic, refused, typeInto } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiStatisticPageComponent (FR-P03 provenance, refused comparisons)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiStatisticPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
    appStorage.removeItem(RECENT_STATISTICS_KEY);
  });

  it('leads with the value, its units and currency; remembers the statistic for the Accounts page', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic()));
    await s.render();
    expect(s.q('pi-stat-value')!.textContent!.trim()).toBe('120.5');
    expect(s.q('pi-stat-page')!.textContent).toContain('USD (account currency)');
    expect(s.el.querySelectorAll('h2').length).toBe(1);
    // the trail leads back to the account
    expect(s.el.querySelector('nav[aria-label="Related records"]')!.textContent).toContain('#7');
    expect(readRecentStatistics()[0]).toMatchObject({ id: 301, name: 'account daily net result' });
  });

  it('offers the statistics this person opened as a compare picker', async () => {
    appStorage.setItem(
      RECENT_STATISTICS_KEY,
      JSON.stringify([{ id: 302, name: 'optimizer daily R', tradingAccountId: 7, comparisonId: null, openedAtUtc: '' }]),
    );
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic()));
    await s.render();
    const pick = s.q('pi-stat-recent-pick') as HTMLSelectElement;
    expect(pick.textContent).toContain('#302 optimizer daily R');
  });

  it('a route the engine does not serve reads "not available yet"', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('pi-stat-unavailable')!.textContent).toContain('Not available yet');
  });

  it('shows population, denominator, units, clock, missing treatment and availability', async () => {
    s = setupPi(PiStatisticPageComponent, { params: { id: '301' } });
    s.http.expectOne(`${PI_URL}/statistics/301`).flush(ok(piStatistic()));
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
