import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiStatisticPageComponent } from './pi-statistic.component';
import { PI_URL, ok, piStatistic, refused, typeInto } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiStatisticPageComponent (FR-P03 provenance, refused comparisons)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiStatisticPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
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
