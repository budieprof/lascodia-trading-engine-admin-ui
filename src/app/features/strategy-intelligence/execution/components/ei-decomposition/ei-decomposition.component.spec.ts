import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { RkMiniChartComponent } from '@shared/components/research-kit';
import {
  setupPiAsync,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { EiDecompositionComponent, type DecompositionInput } from './ei-decomposition.component';
import { EI_BARS, eiAnalysis, eiPersistence } from '../../testing/execution-fixtures';

const KIT_CHARTS = [RkMiniChartComponent];

function input(p: Partial<DecompositionInput> = {}): DecompositionInput {
  const a = eiAnalysis();
  return {
    classification: String(a.classification),
    dominant: 'Commission',
    material: a.material,
    persistent: a.persistent,
    excessRatio: a.excessRatio,
    excessRatioLower: a.excessRatioLower,
    excessRatioUpper: a.excessRatioUpper,
    comparableFills: a.comparableFills,
    sessions: a.sessions,
    decisions: a.decisions,
    realisedCostPerFill: a.realisedCostPerFill,
    assumedCostPerFill: a.assumedCostPerFill,
    components: a.components,
    rates: a.rates,
    feedFlaggedExcessShare: a.feedFlaggedExcessShare,
    exactlyReconciled: true,
    reason: a.reason,
    limitations: a.limitations,
    thresholds: EI_BARS,
    routable: true,
    ...p,
  };
}

describe('EiDecompositionComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<EiDecompositionComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('reconciles the headline with its bars: material by the excess bar; persistent not explained by the organisation bar', async () => {
    s = await setupPiAsync(EiDecompositionComponent, { inputs: { data: input() } }, KIT_CHARTS);
    await s.render();
    expect(s.q('ei-dec-class')!.textContent).toContain('Economic change');
    expect(s.q('ei-dec-verdict')!.textContent).toContain('routable to research');
    const material = s.q('ei-dec-check-material')!.textContent!;
    expect(material).toContain('Material: yes');
    expect(material).toContain('Decided by the excess bar');
    expect(material).toContain('plan default');
    const persistent = s.q('ei-dec-check-persistent')!.textContent!;
    expect(persistent).toContain('Persistent: yes');
    expect(persistent).toContain('34 fills < 40 (your organisation)');
    expect(persistent).toContain('engine floor');
    // each meter: value, bar with its source, met / not met, the engine floor
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('66.7 %');
    expect(s.q('ei-dec-mat-excess')!.textContent).toContain('95 %');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('≥ 40 (your organisation)');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('Not met');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('engine floor ≥ 30 — met');
    expect(s.q('ei-dec-mat-sessions')!.textContent).toContain('≥ 5 (platform setting)');
  });

  it('components in pips in physics order, re-added exactly beside the engine; rates hypothetical', async () => {
    s = await setupPiAsync(EiDecompositionComponent, { inputs: { data: input() } }, KIT_CHARTS);
    await s.render();
    const rows = [...s.q('ei-dec-components')!.querySelectorAll('tbody tr')].map((r) =>
      r.getAttribute('data-testid'),
    );
    expect(rows).toEqual([
      'ei-dec-comp-Delay',
      'ei-dec-comp-Spread',
      'ei-dec-comp-Slippage',
      'ei-dec-comp-Commission',
    ]);
    expect(s.q('ei-dec-comp-Spread')!.textContent).toContain('0.80');
    expect(s.q('ei-dec-comp-Spread')!.textContent).toContain('+0.30');
    expect(s.q('ei-dec-comp-Commission')!.textContent).toContain('dominant');
    expect(s.q('ei-dec-components')!.textContent).toContain('Realised (pips)');
    expect(s.q('ei-dec-components')!.textContent).not.toContain('Rejection');
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('add up exactly');
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('exactly reconciled');
    expect(s.q('ei-dec-rate-Rejection')!.textContent).toContain('2 of 40');
    expect(s.q('ei-dec-rate-Rejection')!.textContent).toContain('hypothetical');
    expect(s.el.querySelectorAll('app-chart-card').length).toBe(1);
    // the side-by-side view swaps the chart, never adds a second axis
    (s.q('ei-dec-view-side') as HTMLButtonElement).click();
    await s.render();
    expect(s.el.querySelectorAll('app-chart-card').length).toBe(1);
    expect(s.el.textContent).toContain('Realised beside assumed, by component');
  });

  it('a component without pips falls back to price units for the whole chart and says so', async () => {
    const a = eiAnalysis();
    const components = a.components.map((c, i) => (i === 0 ? { ...c, realisedMeanPips: null } : c));
    s = await setupPiAsync(
      EiDecompositionComponent,
      { inputs: { data: input({ components }) } },
      KIT_CHARTS,
    );
    await s.render();
    expect(s.el.textContent).toContain('pips not sent — price units');
    expect(s.q('ei-dec-components')!.textContent).toContain('Realised (price units)');
  });

  it('bars not recorded: every bar says so, nothing is judged, no default assumed', async () => {
    s = await setupPiAsync(
      EiDecompositionComponent,
      { inputs: { data: input({ thresholds: null }) } },
      KIT_CHARTS,
    );
    await s.render();
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('not recorded');
    expect(s.q('ei-dec-mat-fills')!.textContent).toContain('unknown');
    expect(s.q('ei-dec-check-persistent')!.textContent).toContain('Bars not recorded');
    expect(s.q('ei-dec-bars-note')!.textContent).toContain('predates');
  });

  it('a component set that does not add up is flagged, never hidden', async () => {
    s = await setupPiAsync(
      EiDecompositionComponent,
      { inputs: { data: input({ realisedCostPerFill: 0.0003, exactlyReconciled: false }) } },
      KIT_CHARTS,
    );
    await s.render();
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('do NOT add up');
    expect(s.q('ei-dec-reconciliation')!.textContent).toContain('NOT reconciled');
  });

  it('the engine names the bar that decided "persistent" and the pip size; nothing is re-judged here', async () => {
    s = await setupPiAsync(
      EiDecompositionComponent,
      {
        inputs: {
          data: input({ persistent: false, persistence: eiPersistence(), pipSize: 0.0001 }),
        },
      },
      KIT_CHARTS,
    );
    await s.render();
    const p = s.q('ei-dec-check-persistent')!.textContent!;
    expect(p).toContain('Not persistent: decided by the fills bar');
    expect(p).toContain('comparable fills 34 < 40');
    expect(p).toContain("the engine's record");
    expect(s.q('ei-dec-pip')!.textContent).toContain('Pip size 0.0001');
  });

  it('without the engine persistence or pip size it says not sent and keeps the engine flag', async () => {
    s = await setupPiAsync(
      EiDecompositionComponent,
      { inputs: { data: input({ thresholds: null }) } },
      KIT_CHARTS,
    );
    await s.render();
    expect(s.q('ei-dec-check-persistent')!.textContent).toContain('Bars not recorded');
    expect(s.q('ei-dec-pip')!.textContent).toContain('Pip size not sent');
  });
});
