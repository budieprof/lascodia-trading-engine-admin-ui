import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiStressRunPageComponent } from './pi-stress-run.component';
import { PI_URL, ok, piComparison } from '../../testing/pi-fixtures';
import {
  piFreshnessRefusedStressRun,
  piLegacyStressRun,
  piRefusedStressRun,
  piStressRun,
} from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';
import { P2_NO_BAR_SIM, p2CapacityRun, p2StressRun } from '../../testing/pi-p2-fixtures';
import type { PortfolioStressRunDto } from '../../types/pi-author.types';

describe('PiStressRunPageComponent (the engine’s stress records)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiStressRunPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  async function open(run: PortfolioStressRunDto = piStressRun()) {
    s = setupPi(PiStressRunPageComponent, { params: { id: String(run.id) } });
    s.http.expectOne(`${PI_URL}/stress-runs/${run.id}`).flush(ok(run));
    await s.render();
    s.http
      .expectOne(`${PI_URL}/comparisons/91`)
      .flush(ok({ ...piComparison(), startStateDigest: 'abc123def4567890' }));
    await s.render();
    return s;
  }

  it('instruments, every freshness look with its buckets, the ledger entries with their state', async () => {
    const t = await open();
    expect(t.q('pi-sr-instruments')!.textContent).toContain('EURUSD H1');
    expect(t.q('pi-sr-instruments')!.textContent).toContain('12 opportunity(ies)');
    const f = t.q('pi-sr-freshness')!.textContent!;
    expect(f).toContain('allowed');
    expect(f).toContain('DevelopmentUsed');
    expect(f).toContain('Enforce');
    expect(t.q('pi-sr-look-EURUSD-H1')!.textContent).toContain('Untouched');
    expect(t.q('pi-sr-entry-portfolio-stress:61:EURUSD:H1')!.textContent).toContain('Recorded');
    expect(t.q('pi-sr-entry-portfolio-stress:61:EURUSD:H1')!.textContent).toContain('#7001');
    expect(t.q('pi-sr-exposure')!.textContent).toContain('scenarios × alternatives besides Keep');
  });

  it('the engine’s binding constraint: why, first event, counts with denominators', async () => {
    const t = await open();
    const sb = t.q('pi-sr-sbinding-ReducedCapacity')!.textContent!;
    expect(sb).toContain('Capacity:MaxConcurrentPositions');
    expect(sb).toContain('15 of 24 (63 %)');
    expect(sb).toContain('refused 15 of 24 offered entries across the alternatives');
    expect(sb).toContain('slots 1 of 1');
    expect(t.q('pi-sr-counts-ReducedCapacity')!.textContent).toContain('2 of 24');
    const alt = t.q('pi-sr-binding-ReducedCapacity-1')!.textContent!;
    expect(alt).toContain('introduced by the stress');
    expect(alt).toContain('8 of 12');
    expect(t.q('pi-sr-binding-ReducedCapacity-2')!.textContent).toContain(
      'Runner-up: Capacity:MaxOpenRisk',
    );
    expect(t.q('pi-sr-reexec')!.textContent).toContain('stored stream');
    expect(t.q('pi-sr-prov-ReducedCapacity-1')!.textContent).toContain(
      'account (not per trade, not per strategy)',
    );
  });

  it('an older run without the records says "not recorded for this run" — nothing is derived', async () => {
    const t = await open(piLegacyStressRun());
    expect(t.q('pi-sr-instruments')!.textContent).toContain('not recorded for this run');
    expect(t.q('pi-sr-freshness-none')!.textContent).toContain('not recorded for this run');
    expect(t.q('pi-sr-exposure-none')!.textContent).toContain('not recorded for this run');
    expect(t.q('pi-sr-sbinding-ReducedCapacity')!.textContent).toContain(
      'not recorded for this run',
    );
    expect(t.q('pi-sr-binding-ReducedCapacity-2')!.textContent).toContain(
      'not recorded for this run',
    );
    expect(t.el.textContent).not.toContain('portfolio-stress:64');
  });

  it('a start-digest refusal is verbatim and charges nothing', async () => {
    const t = await open(piRefusedStressRun());
    expect(t.q('pi-sr-refusal')!.textContent).toContain(
      'the frozen start cannot be reproduced (comparison abc123def456, now 999888777666): a stress runs only from the SAME frozen start',
    );
    expect(t.q('pi-sr-exposure')!.textContent).toContain('charged nothing');
    expect(t.q('pi-sr-instruments')!.textContent).toContain('EURUSD H1');
  });

  it('a freshness refusal names the refused look, its code and the policy mode', async () => {
    const t = await open(piFreshnessRefusedStressRun());
    expect(t.q('pi-sr-refusal')!.textContent).toContain('policy mode Enforce');
    expect(t.q('pi-sr-refused-by')!.textContent).toContain('EURUSD H1');
    expect(t.q('pi-sr-look-EURUSD-H1')!.textContent).toContain('holdout.spent');
    expect(t.q('pi-sr-look-EURUSD-H1')!.textContent).toContain('Spent');
  });

  it('PI-3 re-simulation: the run’s mode and fallback reason, each scenario’s mode and reason, stressed fills hypothetical', async () => {
    const t = await open(p2StressRun());
    expect(t.q('pi-sr-sim-mode')!.textContent).toContain('StoredStream');
    expect(t.q('pi-sr-sim-reason')!.textContent).toContain('nothing to re-simulate');
    expect(t.q('pi-sr-scenario-mode-ReducedCapacity')!.textContent).toContain(
      'stored-stream fallback',
    );
    expect(t.q('pi-sr-scenario-sim-ReducedCapacity')!.textContent).toContain(
      'nothing to re-simulate',
    );
    expect(t.q('pi-sr-fills-ReducedCapacity-1')!.textContent).toContain(
      '0 recorded · 4 hypothetical',
    );
    expect(t.q('pi-sr-fills-ReducedCapacity-1')!.textContent).toContain('StoredPrediction');
  });

  it('a run before re-simulation says the mode is not recorded', async () => {
    const t = await open();
    expect(t.q('pi-sr-sim-mode')!.textContent).toContain('not recorded');
    expect(t.q('pi-sr-scenario-sim-ReducedCapacity')!.textContent).toContain('not recorded');
  });

  it('a delayed-fill stress without a bar source reads "no bar source" with the engine’s reason', async () => {
    const t = await open(p2StressRun({ simulation: [P2_NO_BAR_SIM] }));
    expect(t.q('pi-sr-scenario-mode-ReducedCapacity')!.textContent).toContain('no bar source');
    expect(t.q('pi-sr-scenario-sim-ReducedCapacity')!.textContent).toContain(
      'no bar source for the delayed-fill model',
    );
  });

  it('reduced capacity names which capacity bound: open risk, margin', async () => {
    const t = await open(p2CapacityRun());
    expect(t.q('pi-sr-scenario-mode-ReducedCapacity')!.textContent).toContain('re-simulated');
    expect(t.q('pi-sr-scenario-capacity-ReducedCapacity')!.textContent).toContain('open risk');
    expect(t.q('pi-sr-capacity-ReducedCapacity-1')!.textContent).toContain('open risk');
    expect(t.q('pi-sr-capacity-ReducedCapacity-2')!.textContent).toContain('margin use');
  });

  it('leads with the answer: does anything beat Keep, per scenario, in the currency', async () => {
    const t = await open();
    const m = t.q('pi-sr-matrix-ReducedCapacity')!.textContent!;
    // −500 USD against Keep, and the engine says it no longer beats Keep under the stress.
    expect(m).toContain('−500.00 USD');
    expect(m).toContain('✗');
    expect(m).toContain('Keep holds');
    expect(t.q('pi-sr-kpi-beats')!.textContent).toContain('0 of 1');
    // The answer comes before the audit panels in the page.
    const answer = t.q('pi-sr-answer')!;
    const fresh = t.q('pi-sr-freshness')!;
    expect(answer.compareDocumentPosition(fresh) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Start another run on the same comparison.
    expect(t.q('pi-sr-again')!.getAttribute('href')).toContain('comparisonId=91');
  });

  it("the currency falls back to the comparison's frozen start when the provenance is absent", async () => {
    const run = piStressRun();
    s = setupPi(PiStressRunPageComponent, { params: { id: String(run.id) } });
    s.http.expectOne(`${PI_URL}/stress-runs/${run.id}`).flush(ok({ ...run, provenance: [] }));
    await s.render();
    s.http.expectOne(`${PI_URL}/comparisons/91`).flush(
      ok({
        ...piComparison(),
        startStateDigest: 'abc123def4567890',
        startStateJson: '{"currency":"EUR"}',
      }),
    );
    await s.render();
    expect(s.q('pi-sr-matrix-ReducedCapacity')!.textContent).toContain('EUR');
  });

  it('a scenario opens from its matrix cell (collapsed by default)', async () => {
    const t = await open();
    const det = t.q('pi-sr-scenario-ReducedCapacity') as HTMLDetailsElement;
    expect(det.open).toBe(false);
    (t.q('pi-sr-matrix-ReducedCapacity')!.querySelector('button') as HTMLButtonElement).click();
    await t.render();
    expect(det.open).toBe(true);
  });

  it('a stress run id that is not a number is the not-found state with a way back', async () => {
    s = setupPi(PiStressRunPageComponent, { params: { id: 'abc' } });
    await s.render();
    expect(s.q('pi-sr-invalid')!.textContent).toContain('Hidden from you or does not exist');
    expect(s.q('pi-sr-invalid')!.querySelector('a')!.textContent).toContain('Stress laboratory');
  });
});
