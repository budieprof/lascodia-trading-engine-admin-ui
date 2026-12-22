import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiAttributionComponent } from './pi-attribution.component';
import { PI_URL, ok, piAttribution, refused } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const ATTR = `${PI_URL}/comparisons/91/attribution`;

describe('PiAttributionComponent (honest attribution, FR-P08)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiAttributionComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('recorded, removal and replacement effects separately, with uncertainty and joint groups', async () => {
    s = setupPi(PiAttributionComponent, { inputs: { comparisonId: 91 } });
    s.http.expectOne(ATTR).flush(
      ok([
        piAttribution(),
        piAttribution({
          id: 702,
          memberKey: 's1+s2',
          strategyId: null,
          removalEffect: -300,
          replacementEffect: null,
          jointGroupKey: 'joint:s1+s2',
          uncertainty: null,
          uncertaintyJson: null,
        }),
      ]),
    );
    await s.render();
    const row = s.q('pi-attr-row-s3')!.textContent!;
    expect(row).toContain('+4,800.00');
    expect(row).toContain('-800.00');
    expect(row).toContain('+500.00');
    expect(row).toContain('± 650.00');
    expect(s.q('pi-attr-row-s1+s2')!.textContent).toContain('not measured');
    expect(s.q('pi-attr-row-s1+s2')!.textContent).toContain('not computed');
    expect(s.q('pi-attr-joint')!.textContent).toContain('not additive');
  });

  it('empty and refused are their own states', async () => {
    s = setupPi(PiAttributionComponent, { inputs: { comparisonId: 91 } });
    s.http.expectOne(ATTR).flush(ok([]));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    s.fixture.componentInstance.load();
    s.http.expectOne(ATTR).flush(refused('Comparison not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
  });
});
