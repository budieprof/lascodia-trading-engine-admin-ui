import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiCapacityPageComponent } from './pi-capacity.component';
import { PI_URL, ok } from '../../testing/pi-fixtures';
import { piCapacity, piFreshCapacity } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiCapacityPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiCapacityPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('the five reasons, each reserve with evidence, revisit and expiry; never a score', async () => {
    s = setupPi(PiCapacityPageComponent, { accountId: 7 });
    s.http.expectOne(`${PI_URL}/accounts/7/capacity`).flush(ok(piCapacity()));
    await s.render();
    for (const r of [
      'DeliberateReserve',
      'InsufficientEvidence',
      'Liquidity',
      'ConflictingObjectives',
      'OperationalFailure',
    ])
      expect(s.q('pi-cap-reason-' + r), r).not.toBeNull();
    expect(s.q('pi-cap-evidence-71')!.textContent).toContain('12 of 100 opportunities');
    expect(s.q('pi-cap-revisit-71')!.textContent).toContain('objective horizon');
    expect(s.q('pi-cap-expiry-72')!.textContent).toContain('expired');
    expect(s.q('pi-cap-not-score')!.textContent).toContain('never scored');
    expect(s.el.textContent!.toLowerCase()).not.toContain('score:');
  });

  it('analyse now lists unclassifiable refusals', async () => {
    s = setupPi(PiCapacityPageComponent, { accountId: 7 });
    s.http.expectOne(`${PI_URL}/accounts/7/capacity`).flush(ok(piCapacity()));
    await s.render();
    (s.q('pi-cap-analyse') as HTMLButtonElement).click();
    s.http.expectOne((r) => r.url.includes('fresh=true')).flush(ok(piFreshCapacity()));
    await s.render();
    expect(s.q('pi-cap-unclassified')!.textContent).toContain('ea.unknown_code_77');
  });
});
