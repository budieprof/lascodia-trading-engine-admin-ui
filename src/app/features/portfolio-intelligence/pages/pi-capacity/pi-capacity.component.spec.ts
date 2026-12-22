import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiCapacityPageComponent } from './pi-capacity.component';
import { PI_URL, ok } from '../../testing/pi-fixtures';
import { piCapacity, piFreshCapacity, piLegacyCapacity } from '../../testing/pi-author-fixtures';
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

  it('the stored analysis lists every unclassified refusal with why', async () => {
    s = setupPi(PiCapacityPageComponent, { accountId: 7 });
    s.http.expectOne(`${PI_URL}/accounts/7/capacity`).flush(ok(piCapacity()));
    await s.render();
    expect(s.q('pi-cap-unclassified')!.textContent).toContain('3 refusal(s)');
    expect(s.q('pi-cap-unclassified-sig:43:acct:7')!.textContent).toContain(
      'the refusal carries no reason key',
    );
    expect(s.q('pi-cap-origin')!.textContent).toContain('100 resolved opportunity(ies)');
  });

  it('a set stored before the analysis header: not recorded (no empty list shown as none)', async () => {
    s = setupPi(PiCapacityPageComponent, { accountId: 7 });
    s.http.expectOne(`${PI_URL}/accounts/7/capacity`).flush(ok(piLegacyCapacity()));
    await s.render();
    expect(s.q('pi-cap-unclassified-none')!.textContent).toContain('not recorded');
    expect(s.q('pi-cap-unclassified-table')).toBeNull();
  });

  it('a truncated list says the counts are complete', async () => {
    s = setupPi(PiCapacityPageComponent, { accountId: 7 });
    s.http
      .expectOne(`${PI_URL}/accounts/7/capacity`)
      .flush(ok(piCapacity({ unclassifiedTruncated: true, unclassifiedOpportunities: 12000 })));
    await s.render();
    expect(s.q('pi-cap-unclassified-truncated')!.textContent).toContain('first 3 of 12000');
  });

  it('analyse now lists unclassifiable refusals', async () => {
    s = setupPi(PiCapacityPageComponent, { accountId: 7 });
    s.http.expectOne(`${PI_URL}/accounts/7/capacity`).flush(ok(piCapacity()));
    await s.render();
    (s.q('pi-cap-analyse') as HTMLButtonElement).click();
    s.http.expectOne((r) => r.url.includes('fresh=true')).flush(ok(piFreshCapacity()));
    await s.render();
    expect(s.q('pi-cap-unclassified')!.textContent).toContain('ea.unknown_code_77');
    expect(s.q('pi-cap-unclassified-sig:51:acct:7')).not.toBeNull();
  });

  it('a stored set names the capacity worker (not the dependency worker), and the strip counts, never sums', async () => {
    s = setupPi(PiCapacityPageComponent, { accountId: 7 });
    s.http.expectOne(`${PI_URL}/accounts/7/capacity`).flush(ok(piCapacity()));
    await s.render();
    expect(s.q('pi-cap-origin')!.textContent).toContain('capacity worker');
    expect(s.q('pi-cap-origin')!.textContent).not.toContain('dependency worker');
    expect(s.el.textContent!.toLowerCase()).not.toContain('total');
    // A reserve's strategy is a link.
    expect(s.el.querySelector('a[href^="/strategies/"]')).not.toBeNull();
  });
});

