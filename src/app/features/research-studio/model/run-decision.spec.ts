import { describe, expect, it } from 'vitest';

import type { TrialDecision } from '../types/examples.types';
import {
  decisionChart,
  decisionChartInspection,
  decisionPrediction,
  decisionTitle,
  decisionVerification,
  foldRoleText,
  foldRows,
  predictionSentence,
} from './run-decision';

const bars = Array.from({ length: 6 }, (_, i) => ({
  openUtc: new Date(Date.parse('2020-01-03T00:00:00Z') + i * 3_600_000).toISOString(),
  open: 1.1,
  high: 1.102,
  low: 1.098,
  close: 1.101,
}));

function decision(over: Partial<TrialDecision> = {}): TrialDecision {
  return {
    trialId: 501,
    trialKey: 'candidate/linear',
    runId: 41,
    runKind: 'Development',
    studyId: 7,
    revisionId: 901,
    revisionNumber: 2,
    symbol: 'EURUSD',
    timeframe: 'H1',
    decisionIndex: 30,
    decisionTimeUtc: '2020-01-03T03:00:00.000Z',
    barOpenUtc: bars[2].openUtc,
    bars,
    decisionBarPosition: 2,
    barsNote: null,
    barsWithheldReason: null,
    features: [
      {
        name: 'compression',
        value: 0.704139,
        withheld: false,
        withheldReason: null,
        sets: ['candidate'],
      },
    ],
    trace: {
      decisionIndex: 30,
      anchorUtc: '2020-01-03T03:00:00.000Z',
      earliestEntryUtc: bars[3].openUtc,
      entryPrice: 1.1,
      profitBarrier: 1.105,
      stopBarrier: 1.098,
      eventLevel: null,
      expiryUtc: null,
      path: [],
      outcome: 'Stop',
      label: 0,
      className: null,
      value: null,
      netR: -1,
      reason: 'stop touched',
      finalObservationUtc: bars[5].openUtc,
      costs: null,
      atr: 0.0009,
      resolveIndex: 2,
      resolveBarOpenUtc: bars[4].openUtc,
      inputs: [],
    },
    traceMatchesRunLabel: true,
    traceNote: null,
    folds: [
      { fold: 0, role: 'test', exclusionReason: null },
      { fold: 1, role: 'excluded', exclusionReason: 'calibrationEmbargoed' },
    ],
    prediction: {
      fold: 0,
      raw: 0.27,
      calibrated: 0.244,
      threshold: 0.6,
      decision: 'skip',
      label: 0,
      outcome: 'Stop',
      netR: -1,
      target: null,
    },
    predictionReason: null,
    verification: {
      method: 'digests+storedPrediction',
      foldRowDigestsMatched: true,
      dataSnapshotsMatched: true,
      runtimeMatched: true,
      runtimeChanged: false,
      runRuntime: null,
      currentRuntime: null,
      predictionRescored: true,
      fromCache: true,
      rebuiltAtUtc: '2026-12-16T10:00:00Z',
    },
    ...over,
  };
}

describe('run decision (review fix, finding 3)', () => {
  it('charts the run bars with only the decision marked', () => {
    const c = decisionChart(decision())!;
    expect(c.times).toHaveLength(6);
    expect(c.outcomes).toEqual(['', '', 'Stop', '', '', '']);
    expect(c.netR[2]).toBe(-1);
    expect(decisionChart(decision({ bars: [] }))).toBeNull();
  });

  it('positions entry and resolution on the returned bars', () => {
    const ins = decisionChartInspection(decision(), 2)!;
    expect(ins.target.entryIndex).toBe(3);
    expect(ins.target.resolveIndex).toBe(4);
    expect(ins.target.horizonEndIndex).toBe(4);
    expect(ins.inputs[0]).toEqual({ name: 'compression', value: 0.704139, sets: ['candidate'] });
  });

  it('words the stored prediction and its absence', () => {
    expect(decisionPrediction(decision())).toMatchObject({
      state: 'scored',
      decision: 'skip',
      fold: 0,
    });
    expect(predictionSentence(decision().prediction!)).toContain('not missing data');
    expect(predictionSentence({ ...decision().prediction!, decision: 'take' })).toContain('takes');
    expect(predictionSentence({ ...decision().prediction!, decision: 'abstain' })).toContain(
      'Abstained',
    );
    const none = decisionPrediction(
      decision({ prediction: null, predictionReason: 'fit row of every fold' }),
    );
    expect(none).toMatchObject({
      state: 'notInTest',
      decision: 'none',
      reason: 'fit row of every fold',
    });
  });

  it('names fold roles and folds outside the window', () => {
    expect(
      foldRoleText({ fold: 1, role: 'excluded', exclusionReason: 'calibrationEmbargoed' }),
    ).toContain('embargoed after the fit window');
    expect(foldRoleText({ fold: 0, role: 'test', exclusionReason: null })).toContain(
      'out of sample',
    );
    const many = decision({
      folds: [0, 1, 2, 3, 4].map((f) => ({
        fold: f,
        role: f === 0 ? 'test' : 'outside',
        exclusionReason: null,
      })),
    });
    expect(foldRows(many)).toEqual({
      rows: [{ fold: 0, role: 'test', exclusionReason: null }],
      outside: 4,
    });
  });

  it('says what was proven, and what was not', () => {
    expect(decisionVerification(decision())).toMatchObject({ ok: true });
    expect(decisionVerification(decision()).text).toContain('engine cache');
    const bad = decision({
      verification: { ...decision().verification, dataSnapshotsMatched: false },
    });
    expect(decisionVerification(bad)).toMatchObject({ ok: false });
    expect(decisionVerification(bad).text).toContain('DIFFER');
  });

  it('re-review B1: a newer runtime proven by content is served and says so, with both runtimes', () => {
    const rt = decision({
      verification: {
        ...decision().verification,
        runtimeMatched: false,
        runtimeChanged: true,
        runRuntime: 'rt:1.0.0+1a82020c/710d9b',
        currentRuntime: 'rt:1.0.0+5ee8844a/3eddec',
      },
    });
    const v = decisionVerification(rt);
    expect(v.ok).toBe(true);
    expect(v.text).toContain('Served on a newer engine runtime — proven identical');
    expect(v.text).not.toContain('DIFFERS');
    expect(v.runtimeChange).toEqual({
      run: 'rt:1.0.0+1a82020c/710d9b',
      current: 'rt:1.0.0+5ee8844a/3eddec',
    });
    expect(decisionVerification(decision()).runtimeChange).toBeNull();
    // A runtime difference the engine did not prove (no runtimeChanged) stays a failure.
    const bad = decision({
      verification: { ...decision().verification, runtimeMatched: false },
    });
    expect(decisionVerification(bad)).toMatchObject({ ok: false, runtimeChange: null });
    expect(decisionVerification(bad).text).toContain('runtime DIFFERS');
  });

  it('titles development and final evaluation runs', () => {
    expect(decisionTitle(decision())).toBe(
      'candidate/linear · development run #41 · revision 2 · EURUSD H1',
    );
    expect(decisionTitle(decision({ runKind: 'FinalEvaluation' }))).toContain(
      'final evaluation #41',
    );
  });
});
