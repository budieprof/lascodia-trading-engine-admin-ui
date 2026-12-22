import { describe, expect, it } from 'vitest';

import { piDecision, piFollowUp, piScore, piScorecard } from '../testing/pi-observe-fixtures';
import {
  actualAccount,
  amount,
  assumptionRows,
  calibrationText,
  decisionCurrency,
  decisionLiveState,
  doingNothingText,
  haltProblems,
  hypotheticalPaths,
  isTerminal,
  measuredText,
  optionRows,
  ratioText,
  scoreRows,
} from './pi-observe';

describe('PI-5 Observe model', () => {
  it('every alternative in order, with the constraint that ruled it out (the chosen one has none)', () => {
    const rows = optionRows(piDecision().options);
    expect(rows.map((r) => r.option.ordinal)).toEqual([0, 1, 2]);
    expect(rows[0].ruledOut).toBeNull();
    expect(rows[1].ruledOut).toBe('changeAllowance.maxLevel');
    expect(rows[2].ruledOut).toBe('caps.maxConcurrentPositions');
    expect(rows[1].interval).toBe('+40.00 [-60.00, +140.00]');
    expect(rows[1].shadow).toContain('p = 1.00');
    expect(rows[2].shadow).toBeNull();
    expect(optionRows(null)).toEqual([]);
  });

  it('the live-account state of a decision, in words', () => {
    expect(decisionLiveState(piDecision())).toEqual({
      live: false,
      label: 'Not applied (observe only)',
      at: null,
    });
    expect(decisionLiveState(piDecision({ appliedAtUtc: '2026-12-22T09:00:00Z' }))).toEqual({
      live: true,
      label: 'Applied to the live account',
      at: '2026-12-22 09:00 UTC',
    });
    expect(decisionLiveState(piDecision({ haltedAtUtc: '2026-12-21T08:30:00Z' })).label).toBe(
      'Halted — not applied',
    );
  });

  it("amounts carry the decision's account currency when the detail sends it, never a guess", () => {
    expect(decisionCurrency(piDecision())).toBe('USD');
    expect(decisionCurrency({ stateContext: null, state: { currency: 'EUR' } })).toBe('EUR');
    expect(decisionCurrency({ stateContext: {}, state: {} })).toBeNull();
    expect(decisionCurrency(null)).toBeNull();
    expect(amount(12.5, 'USD')).toBe('+12.50 USD');
    expect(amount(null, 'USD')).toBe('—');
    expect(amount(-3, null)).toBe('-3.00');
    expect(optionRows(piDecision().options, 'USD')[1].interval).toBe(
      '+40.00 [-60.00, +140.00] USD',
    );
    expect(doingNothingText(piScore(), 'USD')).toBe(
      'Yes — doing nothing would have been better (margin +120.00 USD).',
    );
  });

  it('actual (the live account) and hypothetical (shadow paths) are read apart, never merged', () => {
    const f = piFollowUp();
    expect(actualAccount(f)).toMatchObject({ net: 85, costs: 6.5, fills: 4, openAtDecision: 1 });
    const paths = hypotheticalPaths(f);
    expect(paths.map((p) => p.label)).toEqual([
      'Keep the live policy',
      'Reduce EURUSD momentum to 0.6',
    ]);
    expect(paths[1]).toMatchObject({
      net: 60,
      netEffect: -24.6,
      mechanism: 'diversification',
      firstDivergence: 'EURUSD 14:00 refused',
    });
    expect(hypotheticalPaths(piFollowUp({ shadow: null }))).toEqual([]);
    expect(actualAccount(piFollowUp({ actualNet: null, realised: {} })).net).toBeNull();
  });

  it('assumptions with their break and detection times', () => {
    const rows = assumptionRows(piFollowUp().assumptions);
    expect(rows[1]).toMatchObject({
      key: 'effect.aboveLowerBound:1',
      holds: false,
      brokenAtUtc: '2026-12-22T14:00:00Z',
    });
    expect(assumptionRows('garbled')).toEqual([]);
  });

  it('the four scores stay separate; "would doing nothing have been better" is its own answer', () => {
    expect(scoreRows(piScore()).map((r) => [r.key, r.value])).toEqual([
      ['retrieval', 1],
      ['numbers', 0.2],
      ['interpretation', 0.5],
      ['action', 1],
    ]);
    expect(doingNothingText(piScore())).toBe(
      'Yes — doing nothing would have been better (margin +120.00).',
    );
    expect(
      doingNothingText(piScore({ doingNothingBetter: false, doingNothingMargin: -30 })),
    ).toContain('beat doing nothing');
    expect(doingNothingText(piScore({ doingNothingBetter: null }))).toContain('Not determinable');
  });

  it('denominators everywhere: a measure with n, a ratio of its denominator, none of 0 is not a percentage', () => {
    const g = piScorecard().overall;
    expect(measuredText(g.incrementalNetMean)).toBe('62.00 R (n = 5)');
    expect(measuredText(g.unusedCapacityShare)).toBe('not measured (n = 0)');
    expect(ratioText(g.falseAdmissions)).toBe('1 of 9 (11 %)');
    expect(ratioText(g.missedOpportunities)).toBe('none of 0');
    expect(calibrationText(g.calibration)).toContain('10 of 12 intervals hit');
    expect(calibrationText({ ...g.calibration, predictions: 0 })).toContain('0 predictions');
  });

  it('halt: terminal statuses cannot halt; the reason and the typed word are required', () => {
    for (const s of ['Scored', 'Unscorable', 'Halted']) expect(isTerminal(s), s).toBe(true);
    expect(isTerminal('Shadowing')).toBe(false);
    expect(haltProblems('', 'HALT')).toEqual(['Give a reason.']);
    expect(haltProblems('stale evidence', 'halt')).toEqual(['Type HALT to confirm.']);
    expect(haltProblems('stale evidence', 'HALT')).toEqual([]);
  });
});
