import { describe, expect, it } from 'vitest';

import {
  bridgeCheck,
  bridgesOf,
  deferredForEvidence,
  comparisonExportCsv,
  fillCountsText,
  fillLabel,
  frozenTermsOf,
  interactionCheck,
  interactionsOf,
  nextObservationText,
  sufficiencyOf,
  verdictText,
} from './pi-compare';
import {
  capacityBound,
  scenarioModeLabel,
  scenarioSimulation,
  simulationModeText,
  stressFillsText,
} from './pi-author';
import {
  P2_NO_BAR_SIM,
  P2_RESIMULATED_SIM,
  P2_SCENARIO_SIM,
  p2Bridge,
  p2Comparison,
  p2Divergence,
  p2Interaction,
  p2NextObservation,
  p2StressRun,
} from '../testing/pi-p2-fixtures';
import { piComparison } from '../testing/pi-fixtures';

describe('roadmap P2 · compare from a frozen start', () => {
  it('the acceptance bridge stands: −800 = +4,800 − 1,300 − 4,300, residual 0, re-added to the cent', () => {
    const k = bridgeCheck(p2Bridge());
    expect(k).toMatchObject({ residual: 0, sumsToResult: true, stands: true, problems: [] });
    expect(bridgesOf(p2Comparison()).map((b) => b.ordinal)).toEqual([1, 2, 3]);
  });

  it('a non-zero residual, terms that do not add up, or an unexplained displacement is flagged', () => {
    const r = bridgeCheck(p2Bridge({ residual: 50, result: 11250 }));
    expect(r.stands).toBe(false);
    expect(r.problems[0]).toContain('residual 50');
    expect(bridgeCheck(p2Bridge({ result: 11300 })).problems).toContain(
      'Keep + gain + funding cost + displacement + residual does not equal the result',
    );
    expect(
      bridgeCheck(p2Bridge({ displacementExplained: { residual: 12.5 } })).problems[0],
    ).toContain('12.5 unexplained');
    // cents: 0.1 + 0.2 sums exactly
    expect(
      bridgeCheck(
        p2Bridge({
          keep: 0.1,
          candidateGain: 0.2,
          fundingCost: 0,
          displacement: 0,
          residual: 0,
          result: 0.3,
        }),
      ).sumsToResult,
    ).toBe(true);
  });

  it('joint interaction: total = joint − Σ singles; an unexplained part is flagged; never added from singles', () => {
    expect(interactionCheck(p2Interaction())).toEqual({
      totalAddsUp: true,
      explained: -600,
      residualFlag: false,
    });
    expect(interactionCheck(p2Interaction({ residual: 40 })).residualFlag).toBe(true);
    expect(interactionCheck(p2Interaction({ interaction: -500 })).totalAddsUp).toBe(false);
    expect(interactionsOf(p2Comparison())[0].members).toEqual(['S1', 'S3']);
  });

  it('frozen terms and sufficiency are read defensively', () => {
    expect(frozenTermsOf(p2Comparison())?.terms?.costModelKey).toBe('cm:v4:acct-7');
    expect(frozenTermsOf(piComparison())).toBeNull();
    expect(frozenTermsOf({ frozenTermsJson: '{bad' })).toBeNull();
    expect(sufficiencyOf(p2Comparison())[0]).toMatchObject({ keepEpisodes: 1, required: 2 });
    expect(bridgesOf({ residualsJson: '[1,2]' })).toEqual([]);
  });

  it('InsufficientEvidence is its own verdict; a deferral names the smallest next observation', () => {
    expect(verdictText('InsufficientEvidence')).toBe('insufficient evidence');
    expect(deferredForEvidence(p2Comparison())?.additionalEpisodes).toBe(1);
    expect(nextObservationText(p2NextObservation())).toBe(
      '1 of 2 independent episode(s) observed · 1 more needed · expected within about 10 day(s) after 2026-12-01',
    );
    expect(nextObservationText(p2NextObservation({ expectedDays: null }))).toContain(
      'the first one is the next observation',
    );
    expect(deferredForEvidence(piComparison())).toBeNull();
  });

  it('fill labels: recorded / hypothetical / not filled, counts and the CSV export carry them', () => {
    expect(fillLabel('Recorded')).toBe('recorded');
    expect(fillLabel('Hypothetical')).toBe('hypothetical');
    expect(fillLabel(null)).toBeNull();
    expect(fillCountsText(12, 3)).toBe('12 recorded · 3 hypothetical');
    expect(fillCountsText(null, undefined)).toBeNull();
    // the ENGINE export (GET comparisons/{id}/export) as CSV: every row names its section; a fill carries its origin
    const csv = comparisonExportCsv([
      { section: 'divergences', decision: null, divergence: p2Divergence(), fill: null },
      {
        section: 'fills',
        decision: null,
        divergence: null,
        fill: {
          alternativeId: 403,
          alternativeOrdinal: 1,
          alternativeLabel: 'a, "quoted" label',
          alternativeRole: 'Proposal',
          sequence: 0,
          opportunityId: 'opp-1',
          memberKey: 'm1',
          lots: 5,
          origin: 'Hypothetical',
          basis: 'resized: recorded 10 lots, replayed 5',
        },
      },
      {
        section: 'decisions',
        decision: {
          alternativeId: 403,
          ordinal: 1,
          label: 'Reduce',
          kind: 'ReduceLeaveUnused',
          role: 'Proposal',
          verdict: 'ShadowCandidate',
          reasons: [],
          ruledOutByConstraint: null,
          isShadowCandidate: true,
          disposition: 'Shadow',
          portfolioDecisionId: 3,
        },
        divergence: null,
        fill: null,
      },
    ]);
    const [head, div, fill, dec] = csv.trim().split('\r\n');
    expect(head.startsWith('section,')).toBe(true);
    expect(head).toContain('baselineFill,alternativeFill,fillOrigin,fillBasis');
    expect(div.startsWith('divergences,')).toBe(true);
    expect(div).toContain('recorded,hypothetical');
    expect(fill).toContain('"a, ""quoted"" label"');
    expect(fill).toContain('hypothetical,"resized: recorded 10 lots, replayed 5"');
    expect(dec).toContain('decisions,403,1,Reduce,Proposal,ShadowCandidate,Shadow');
    expect(
      csv
        .trim()
        .split('\r\n')
        .every((l) => l.split(',').length >= 1),
    ).toBe(true);
  });

  it('stress runs: the re-simulation mode and reason per scenario; stressed fills are hypothetical', () => {
    const run = p2StressRun();
    const report = run.result as {
      scenarios: { scenario: string; kind: string; alternatives: Record<string, unknown>[] }[];
    };
    const s0 = report.scenarios[0] as never;
    expect(scenarioSimulation(run, null, s0, 0)).toEqual(P2_SCENARIO_SIM);
    expect(scenarioSimulation({ simulation: null }, null, s0, 0)).toBeNull();
    expect(simulationModeText('ReSimulated')).toContain('re-simulated');
    expect(simulationModeText(null)).toContain('not recorded');
    expect(stressFillsText(report.scenarios[0].alternatives[0] as never)).toBe(
      '0 recorded · 4 hypothetical',
    );
    expect(stressFillsText({ ordinal: 1, label: 'x' })).toBeNull();
  });

  it('each scenario reads re-simulated / stored-stream fallback / no bar source from the MODE (feat/ri 16180fd31)', () => {
    expect(scenarioModeLabel(P2_RESIMULATED_SIM)).toBe('re-simulated');
    expect(scenarioModeLabel(P2_SCENARIO_SIM)).toBe('stored-stream fallback');
    expect(scenarioModeLabel(P2_NO_BAR_SIM)).toBe('no bar source');
    // the reason text is no longer matched: a StoredStream fallback is that, whatever it says
    expect(scenarioModeLabel({ mode: 'StoredStream' })).toBe('stored-stream fallback');
    expect(
      scenarioModeLabel({
        mode: 'StoredStream',
        reason: 'no bar source for the delayed-fill model',
      } as never),
    ).toBe('stored-stream fallback');
  });

  it('which capacity bound: slots, open risk or margin', () => {
    expect(capacityBound('Capacity:MaxConcurrentPositions')).toBe('position slots');
    expect(capacityBound('Capacity:MaxOpenRisk')).toBe('open risk');
    expect(capacityBound('Capacity:Margin')).toBe('margin use');
    expect(capacityBound('Exposure:CurrencyRule')).toBeNull();
    expect(capacityBound(null)).toBeNull();
  });
});
