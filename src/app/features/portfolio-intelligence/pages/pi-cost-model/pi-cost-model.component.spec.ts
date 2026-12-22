import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiCostModelPageComponent } from './pi-cost-model.component';
import { PI_URL, ok, piCostModel, refused } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const CM = `${PI_URL}/accounts/7/cost-model`;

describe('PiCostModelPageComponent (§5.4, NFR-P05)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiCostModelPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('labels a member whose evidence is on another key, in the engine’s words', async () => {
    s = setupPi(PiCostModelPageComponent);
    s.http.expectOne(CM).flush(ok(piCostModel()));
    await s.render();
    expect(s.q('pi-cm-summary')!.textContent).toContain('SwapFree');
    expect(s.q('pi-cm-mismatches')!.textContent).toContain('1 member(s)');
    expect(s.q('pi-cm-row-1208-EURUSD')!.textContent).toContain('Matches evidence');
    const bad = s.q('pi-cm-row-1300-GBPUSD')!.textContent!;
    expect(bad).toContain('Mismatch');
    expect(bad).toContain('cannot back a P3 decision');
    // Commission reads with its basis, the engine's code kept in the title.
    expect(s.q('pi-cm-row-1208-EURUSD')!.textContent).toContain('7 · per lot round trip');
  });

  it('no members is empty; not found is not found', async () => {
    s = setupPi(PiCostModelPageComponent);
    s.http.expectOne(CM).flush(ok(piCostModel({ members: [] })));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    expect(s.q('pi-cm-mismatches')!.textContent).toContain('Every member');
    teardown(s);
    s = setupPi(PiCostModelPageComponent);
    s.http.expectOne(CM).flush(refused('Trading account not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
  });
});
