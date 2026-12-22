import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiDependenciesPageComponent } from './pi-dependencies.component';
import { PI_URL, ok, refused } from '../../testing/pi-fixtures';
import { piFreshGroups, piGroups } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiDependenciesPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiDependenciesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('all four kinds, split conditions, provisional with n, shared exposure before each loss', async () => {
    s = setupPi(PiDependenciesPageComponent, { accountId: 7 });
    s.http.expectOne(`${PI_URL}/accounts/7/groups`).flush(ok(piGroups()));
    await s.render();
    for (const k of [
      'RenamedDuplicate',
      'SharedLineage',
      'SharedEconomicRisk',
      'SharedOperational',
    ])
      expect(s.q('pi-dep-kind-' + k), k).not.toBeNull();
    const econ = 'SharedEconomicRisk:s1208+s1400+s1500';
    expect(s.q('pi-dep-provisional-' + econ)!.textContent).toContain('n = 3 (fewer than 20)');
    expect(s.q('pi-dep-split-' + econ)!.textContent).toContain('Split when');
    expect(s.q('pi-dep-episodes-' + econ)!.textContent).toContain('long EUR, short USD');
    expect(s.q('pi-dep-episodes-SharedOperational:s1600+s1700')!.textContent).toContain(
      'not economic',
    );
  });

  it('discover now is read-only (fresh=true) and shows pairs', async () => {
    s = setupPi(PiDependenciesPageComponent, { accountId: 7 });
    s.http.expectOne(`${PI_URL}/accounts/7/groups`).flush(ok(piGroups()));
    await s.render();
    (s.q('pi-dep-discover') as HTMLButtonElement).click();
    const req = s.http.expectOne((r) => r.url.startsWith(`${PI_URL}/accounts/7/groups?`));
    expect(req.request.url).toContain('fresh=true');
    expect(req.request.method).toBe('GET');
    req.flush(ok(piFreshGroups()));
    await s.render();
    expect(s.q('pi-dep-origin')!.textContent).toContain('Computed now, not stored');
    expect(s.q('pi-dep-pairs')).not.toBeNull();
  });

  it('a refusal is an error state, never empty', async () => {
    s = setupPi(PiDependenciesPageComponent, { accountId: 7 });
    s.http
      .expectOne(`${PI_URL}/accounts/7/groups`)
      .flush(refused('Trading account not found', '-14'));
    await s.render();
    expect(s.el.textContent).toContain('Not found, or not visible to you');
  });
});
