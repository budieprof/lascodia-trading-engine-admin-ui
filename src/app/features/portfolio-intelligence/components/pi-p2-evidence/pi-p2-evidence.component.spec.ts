import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiP2EvidenceComponent } from './pi-p2-evidence.component';
import {
  P2_BRIDGES,
  p2Bridge,
  p2Comparison,
  p2FrozenTerms,
  p2Residuals,
} from '../../testing/pi-p2-fixtures';
import { piComparison } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiP2EvidenceComponent (frozen terms, account bridge, joint interaction, sufficiency)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiP2EvidenceComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  async function open(comparison = p2Comparison()) {
    s = setupPi(PiP2EvidenceComponent, { inputs: { comparison, currency: 'USD' } });
    await s.render();
    return s;
  }

  it('shows the frozen terms, every bridge rebuilt with residual 0, the joint interaction and the next observation', async () => {
    const t = await open();
    expect(t.q('pi-p2-frozen-digest')!.textContent).toContain('f0f0f0f0a1b2c3d4');
    expect(t.q('pi-p2-frozen-alts')!.textContent).toContain('cut S1 by 50 %');
    expect(t.q('pi-p2-frozen-alts')!.textContent).toContain('IncumbentFirst');
    expect(t.q('pi-p2-bridge-3')!.textContent).toContain('−800 = +4,800 − 1,300 − 4,300');
    expect(t.q('pi-p2-bridge-residual-3')!.textContent).toContain('0 — rebuilt');
    expect(t.q('pi-p2-joint-joint:S1+S3')!.textContent).toContain('non-additive');
    expect(t.q('pi-p2-joint-joint:S1+S3')!.textContent).toContain('never add the single figures');
    expect(t.q('pi-p2-suff-3')!.textContent).toContain('Smallest useful next observation');
  });

  it('a non-zero residual is flagged as not standing; a path not run from the frozen terms is an alert', async () => {
    const bridges = [...P2_BRIDGES.slice(0, 2), p2Bridge({ residual: 50, result: 11250 })];
    const frozen = p2FrozenTerms();
    frozen.terms!.problems = ["'Add S2' started from equity $99,000, not the frozen $100,000"];
    const t = await open(
      p2Comparison({
        residualsJson: JSON.stringify(p2Residuals({ bridges })),
        frozenTermsJson: JSON.stringify(frozen),
      }),
    );
    expect(t.q('pi-p2-bridge-residual-3')!.textContent).toContain('does not stand');
    expect(t.q('pi-p2-bridge-problems-3')!.textContent).toContain('residual 50');
    expect(t.q('pi-p2-frozen-problems')!.textContent).toContain('the decision is blocked');
  });

  it('an older comparison says what it does not record', async () => {
    const t = await open(piComparison());
    expect(t.q('pi-p2-frozen-none')).not.toBeNull();
    expect(t.q('pi-p2-bridges')!.textContent).toContain('No account bridge recorded');
    expect(t.q('pi-p2-interactions')).toBeNull();
  });
});
