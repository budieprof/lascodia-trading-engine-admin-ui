import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiStressRunPageComponent } from './pi-stress-run.component';
import { PI_URL, ok, piComparison } from '../../testing/pi-fixtures';
import { piRefusedStressRun, piStressRun } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiStressRunPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiStressRunPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  async function open(run = piStressRun()) {
    s = setupPi(PiStressRunPageComponent, { params: { id: String(run.id) } });
    s.http.expectOne(`${PI_URL}/stress-runs/${run.id}`).flush(ok(run));
    await s.render();
    s.http
      .expectOne(`${PI_URL}/comparisons/91`)
      .flush(
        ok({
          ...piComparison(),
          startStateDigest: 'abc123def4567890',
          freshnessJson: JSON.stringify({
            looks: [{ symbol: 'EURUSD', timeframe: 'H1', allowed: true }],
          }),
        }),
      );
    await s.render();
    return s;
  }

  it('provenance per number, binding constraint and why, flips, freshness, exposure, re-execution note', async () => {
    const t = await open();
    expect(t.q('pi-sr-status')!.textContent).toContain('Completed');
    expect(t.q('pi-sr-digest')!.textContent).toContain('same as the comparison');
    expect(t.q('pi-sr-freshness')!.textContent).toContain('passed');
    expect(t.q('pi-sr-exposure')!.textContent).toContain('portfolio-stress:61:EURUSD:H1');
    expect(t.q('pi-sr-reexec')!.textContent).toContain('stored stream');
    expect(t.q('pi-sr-binding-ReducedCapacity-2')!.textContent).toContain(
      'Capacity:MaxConcurrentPositions',
    );
    expect(t.q('pi-sr-binding-ReducedCapacity-2')!.textContent).toContain(
      'Binds because every position slot was taken',
    );
    expect(t.q('pi-sr-prov-ReducedCapacity-1')!.textContent).toContain(
      'account (not per trade, not per strategy)',
    );
    expect(t.q('pi-sr-flips')!.textContent).toContain(
      'beats Keep unstressed but not under this stress',
    );
  });

  it('a refusal (start digest mismatch) is shown verbatim and charges nothing', async () => {
    const t = await open(piRefusedStressRun());
    expect(t.q('pi-sr-refusal')!.textContent).toContain(
      'the frozen start cannot be reproduced (comparison abc123def456, now 999888777666): a stress runs only from the SAME frozen start',
    );
    expect(t.q('pi-sr-exposure')!.textContent).toContain('charges nothing');
  });
});
