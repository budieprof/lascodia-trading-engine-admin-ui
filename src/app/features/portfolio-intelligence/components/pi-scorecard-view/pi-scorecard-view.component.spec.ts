import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { RkMiniChartComponent } from '@shared/components/research-kit';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiScorecardViewComponent } from './pi-scorecard-view.component';
import { piScorecard } from '../../testing/pi-observe-fixtures';
import { setupPiAsync, teardown, type PiSetup } from '../../testing/pi-testbed';
import type { ScorecardGroup } from '../../types/pi-observe.types';

describe('PiScorecardViewComponent (FR-P24 with denominators)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiScorecardViewComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  async function open(inputs: Record<string, unknown>) {
    s = await setupPiAsync(PiScorecardViewComponent, { inputs }, [RkMiniChartComponent]);
    await s.render();
    return s;
  }

  it('the population first, every measure with its denominator, by objective and by market environment', async () => {
    const v = await open({ report: piScorecard() });
    expect(v.q('pi-sc-population')!.textContent).toContain('startStateUnreconstructable');
    expect(v.q('pi-sc-scored')!.textContent).toContain('12');
    expect(v.q('pi-sc-m-netMean')!.textContent).toContain('(n = 5)');
    expect(v.q('pi-sc-m-missed')!.textContent).toContain('none of 0');
    expect(v.q('pi-sc-m-nothing')!.textContent).toContain('2 of 12');
    expect(v.q('pi-sc-calibration')!.textContent).toContain('10 of 12 intervals hit');
    expect(v.q('pi-sc-objective')!.textContent).toContain('preserve drawdown buffer');
    expect(v.q('pi-sc-environment')!.textContent).toContain('trend-high-vol');
  });

  it('values sit next to their labels in grouped fact grids, each with its unit and n', async () => {
    const base = piScorecard();
    const v = await open({
      report: {
        ...base,
        overall: { ...base.overall, retrievalScore: { value: 0.92, n: 12, units: '0..1' } },
      },
    });
    // The value and its label are in the SAME fact cell (not a 2-column table with the value far away).
    const net = v.q('pi-sc-m-netMean')!;
    expect(net.textContent).toContain('Incremental net (mean per decision)');
    expect(net.textContent).toContain('+62.00');
    for (const g of ['value', 'risk', 'process', 'detection']) expect(v.q('pi-sc-g-' + g)).not.toBeNull();
    // 0..1 scores read "of 1"; an unmeasured share says so with its n (never 0 %).
    expect(v.q('pi-sc-m-retrieval')!.textContent).toContain('of 1');
    expect(v.q('pi-sc-m-unused')!.textContent).toContain('not measured');
    expect(v.q('pi-sc-m-unused')!.textContent).toContain('(n = 0)');
    // The KPI strip: scored of registered, coverage against nominal.
    expect(v.q('pi-sc-k-scored')!.textContent).toContain('12');
    expect(v.q('pi-sc-kpis')!.textContent).toContain('of 20 registered');
    expect(v.q('pi-sc-k-coverage')!.textContent).toContain('83 %');
    expect(v.q('pi-sc-kpis')!.textContent).toContain('nominal 90 %');
    // Outcomes by name, with counts.
    expect(v.q('pi-sc-outcomes')!.textContent).toContain('Keeping was right');
  });

  it("money carries the account's currency when the page knows it; the organisation's reads 'account currency'", async () => {
    const report = piScorecard();
    const withUnits = (g: ScorecardGroup): ScorecardGroup => ({
      ...g,
      incrementalNetTotal: { ...g.incrementalNetTotal, units: 'account currency' },
      incrementalNetMean: { ...g.incrementalNetMean, units: 'account currency per proposal' },
    });
    const r = { ...report, overall: withUnits(report.overall) };
    let v = await open({ report: r, currency: 'USD' });
    expect(v.q('pi-sc-m-netMean')!.textContent).toContain('USD per proposal');
    expect(v.q('pi-sc-kpis')!.textContent).toContain('USD');
    teardown(s);
    v = await open({ report: r });
    expect(v.q('pi-sc-m-netMean')!.textContent).toContain('account currency per proposal');
  });

  it('a population of zero is an empty state, not a table of "not measured"', async () => {
    const r = piScorecard();
    const v = await open({
      report: {
        ...r,
        population: { ...r.population, registered: 0, pending: 0, awaitingScore: 0, scored: 0, unscorable: 0, halted: 0, unscorableReasons: {} },
      },
    });
    expect(v.q('rs-panel-empty')!.textContent).toContain('Scores appear after the first decision reaches its horizon');
    expect(v.q('pi-sc-overall')).toBeNull();
  });

  it('calibration bands become a reliability chart with its table; objective × environment cells a matrix', async () => {
    const r = piScorecard();
    const cell = { ...r.overall, objective: 'preserve drawdown buffer', environment: 'trend-high-vol' };
    const v = await open({
      report: {
        ...r,
        overall: {
          ...r.overall,
          calibration: {
            ...r.overall.calibration,
            bands: [{ from: 0.5, to: 0.6, count: 4, meanPredicted: 0.55, observedRate: 0.5 }],
          },
        },
        cells: [cell],
      },
    });
    expect(v.q('pi-sc-reliability')).not.toBeNull();
    expect(v.q('pi-sc-cells')!.textContent).toContain('trend-high-vol');
    expect(v.q('pi-sc-cells')!.textContent).toContain('(n = 5)');
  });
});
