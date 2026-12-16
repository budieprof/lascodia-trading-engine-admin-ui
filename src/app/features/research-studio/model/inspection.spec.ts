import { describe, expect, it } from 'vitest';

import type {
  FoldWindow,
  PredictionRow,
  ResearchModelScore,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudyPreview,
} from '../research-studio.types';
import {
  type InspectorContext,
  barIndexForDecision,
  foldMembership,
  inspectBar,
  pipSizeFor,
  windowStartFor,
} from './bar-inspector';
import type { TargetTrace } from '../types/data.types';
import {
  aucParts,
  brierSum,
  fractionText,
  replayMetricPopulation,
  trialMetricPopulation,
} from './metric-population';
import {
  readPreview,
  readScore,
  releaseStage,
  runStage,
  predictionSign,
  STAGE_INFO,
} from './study-status';
import {
  baselineRun,
  changedStages,
  draftVsRun,
  needsFits,
  remainingEstimate,
  trialDeltas,
} from './run-watch';
import { foldTimeline, plotLineOf, sampleIndexes, targetChartOptions } from './studio-charts';

const H = 3_600_000;
const T0 = Date.parse('2024-01-01T00:00:00Z');

/** 40 hourly bars: flat at 1.1000 with range 0.0010, then a rally from bar 20. */
function preview(): StudyPreview {
  const n = 40;
  const open: number[] = [];
  const high: number[] = [];
  const low: number[] = [];
  const close: number[] = [];
  for (let i = 0; i < n; i++) {
    const base = i < 20 ? 1.1 : 1.1 + (i - 19) * 0.002;
    open.push(base);
    close.push(base + (i < 20 ? 0 : 0.001));
    high.push(base + 0.0011);
    low.push(base - 0.0005);
  }
  return {
    valid: true,
    diagnostics: [],
    dataset: null,
    times: Array.from({ length: n }, (_, i) => new Date(T0 + i * H).toISOString()),
    open,
    high,
    low,
    close,
    features: {
      momentum: Array.from({ length: n }, (_, i) => (i < 3 ? null : i / 10)),
      compression: Array.from({ length: n }, (_, i) => (i === 18 ? null : 1)),
    },
    outcomes: [],
    netR: [],
    coverage: [],
    labels: null,
    truncated: false,
    note: null,
  };
}

const target = {
  type: 'longBarrierFirst',
  atrPeriod: 2,
  profitAtr: 2,
  stopAtr: 1,
  horizonBars: 4,
  returnAtr: null,
  spreadPrice: 0.0001,
  commissionPrice: 0,
};

/** The preview's own (engine) outcomes for the fixture: warm-up, flat timeouts, the rally's profits, then censored. */
const ENGINE_OUTCOMES = [
  'NoAtr',
  ...Array<string>(16).fill('Timeout'),
  ...Array<string>(20).fill('Profit'),
  'Censored',
  'Censored',
  'NoEntryBar',
];

function withEngineOutcomes(p: StudyPreview): StudyPreview {
  const outcomes = ENGINE_OUTCOMES;
  return {
    ...p,
    outcomes,
    netR: outcomes.map((o) => (o === 'Profit' ? 2 : o === 'Stop' ? -1 : null)),
  };
}

const folds: FoldWindow[] = [
  {
    index: 0,
    fitStartUtc: '2024-01-01T00:00:00Z',
    calibrationStartUtc: '2024-01-01T12:00:00Z',
    testStartUtc: '2024-01-01T20:00:00Z',
    testEndUtc: '2024-01-02T16:00:00Z',
  },
];

function ctx(p: StudyPreview, rows: PredictionRow[] | null = null): InspectorContext {
  return {
    preview: p,
    timeframe: 'H1',
    target,
    validation: {
      purgeBars: 2,
      embargoBars: 2,
      horizonBars: 4,
      holdoutFromUtc: '2024-01-02T14:00:00Z',
    },
    folds,
    featureSets: { control: ['momentum'], candidate: ['momentum', 'compression'] },
    trial: rows
      ? { key: 'candidate/gbm', featureSet: 'candidate', threshold: 0.6, rows, complete: true }
      : null,
    symbol: 'EURUSD',
  };
}

/** An engine trace of decision `i` (anchor = the bar's close) resolving three bars after the entry. */
function traceAt(p: StudyPreview, i: number): TargetTrace {
  const close = (k: number) => new Date(Date.parse(p.times[k]) + H).toISOString();
  return {
    decisionIndex: i,
    anchorUtc: close(i),
    earliestEntryUtc: p.times[i + 1],
    entryPrice: 1.1021,
    profitBarrier: 1.1061,
    stopBarrier: 1.1001,
    eventLevel: null,
    expiryUtc: close(i + 4),
    path: [i + 1, i + 2, i + 3].map((k) => ({
      openTimeUtc: p.times[k],
      open: p.open[k],
      high: p.high[k],
      low: p.low[k],
      close: p.close[k],
      exitHigh: p.high[k],
      exitLow: p.low[k],
    })),
    outcome: 'Profit',
    label: 1,
    className: 'profit first',
    value: null,
    netR: 2,
    reason: 'profit barrier touched first',
    finalObservationUtc: close(i + 3),
    costs: { entrySpread: 0.05, slippage: 0, commission: 0, financing: 0 },
    atr: 0.002,
    resolveIndex: 3,
    resolveBarOpenUtc: p.times[i + 3],
    inputs: [
      {
        input: 'EURUSD',
        kind: 'bar',
        feed: 'mt5:ea',
        eventTimeUtc: p.times[i],
        availableAtUtc: close(i),
        ageMinutes: 0,
        state: 'closed',
        value: p.close[i],
      },
      {
        input: 'momentum',
        kind: 'feature',
        feed: 'pine',
        eventTimeUtc: p.times[i],
        availableAtUtc: close(i),
        ageMinutes: 0,
        state: 'value',
        value: 1.9,
      },
      {
        input: 'cpi',
        kind: 'sideInput',
        feed: 'econ',
        eventTimeUtc: '2024-01-01T12:30:00Z',
        availableAtUtc: '2024-01-01T12:30:05Z',
        ageMinutes: 449.9,
        state: 'Value',
        value: 3.1,
      },
    ],
  };
}

describe('bar inspector', () => {
  it('applies the engine pip size rule', () => {
    expect(pipSizeFor('USDJPY', null)).toBe(0.01);
    expect(pipSizeFor('EURUSD', 0.001)).toBe(0.001);
  });

  it('lists feature values without inventing availability times', () => {
    const p = withEngineOutcomes(preview());
    const ins = inspectBar(ctx(p), 5)!;
    expect(ins.decisionUtc).toBe('2024-01-01T06:00:00.000Z');
    expect(ins.inputs.find((x) => x.name === 'momentum')).toEqual({
      name: 'momentum',
      value: 0.5,
      sets: ['control', 'candidate'],
    });
    // Availability comes only from the engine's trace.
    expect(ins.target.inputs).toEqual([]);
  });

  it('shows only the preview outcome without a trace — never a reconstruction', () => {
    const p = withEngineOutcomes(preview());
    const t = inspectBar(ctx(p), 19)!.target;
    expect(t.source).toBe('preview');
    expect(t.outcome).toBe('Profit');
    expect(t.netR).toBe(2);
    expect(t.label).toBe(1);
    expect([t.entryPrice, t.profitPrice, t.stopPrice, t.atr, t.resolveIndex, t.resolveUtc]).toEqual(
      [null, null, null, null, null, null],
    );
    expect(t.path).toEqual([]);
    // The window the document's rules imply stays (entry = next bar, horizon end).
    expect(t.entryIndex).toBe(20);
    expect(t.horizonEndIndex).toBe(23);
  });

  it('merges the engine trace of THIS decision: entry, barriers, ATR, resolution bar, path and inputs', () => {
    const p = withEngineOutcomes(preview());
    const tr = traceAt(p, 19);
    const t = inspectBar(ctx(p), 19, tr)!.target;
    expect(t.source).toBe('engine');
    expect(t.entryIndex).toBe(20);
    expect(t.entryPrice).toBe(1.1021);
    expect(t.profitPrice).toBe(1.1061);
    expect(t.stopPrice).toBe(1.1001);
    expect(t.atr).toBe(0.002);
    expect(t.resolveIndex).toBe(22);
    expect(t.engineResolveIndex).toBe(3);
    expect(t.resolveUtc).toBe(tr.finalObservationUtc);
    expect(t.path.map((b) => b.index)).toEqual([20, 21, 22]);
    expect(t.inputs.map((i) => i.kind)).toEqual(['bar', 'feature', 'sideInput']);
    expect(t.reason).toBe('profit barrier touched first');
    // A trace of another decision is ignored.
    expect(inspectBar(ctx(p), 18, tr)!.target.source).toBe('preview');
  });

  it('places a resolution bar outside the preview window as unknown, never guessed', () => {
    const p = withEngineOutcomes(preview());
    const tr = { ...traceAt(p, 19), resolveBarOpenUtc: '2030-01-01T00:00:00Z' };
    const t = inspectBar(ctx(p), 19, tr)!.target;
    expect(t.resolveIndex).toBeNull();
    expect(t.resolveBarOpenUtc).toBe('2030-01-01T00:00:00Z');
  });

  it('explains unlabelled bars', () => {
    const p = withEngineOutcomes(preview());
    const first = inspectBar(ctx(p), 0)!;
    expect(first.target.outcome).toBe('NoAtr');
    expect(first.target.label).toBeNull();
    expect(first.target.unlabelledReason).toMatch(/ATR/);
    expect(inspectBar(ctx(p), 38)!.target.outcome).toBe('Censored');
  });

  it('assigns fold roles with the engine purge and embargo rules', () => {
    const decisions = preview().times.map((t) => Date.parse(t) + H);
    const v = { purgeBars: 2, embargoBars: 2, horizonBars: 4, holdoutFromUtc: null };
    // Calibration starts at 12:00 (decision index 11). Purge = max(2, 4) = 4 bars before it.
    expect(foldMembership(3, decisions, folds, v, true, true, null)[0]).toMatchObject({
      role: 'fit',
      exclusion: null,
    });
    expect(foldMembership(8, decisions, folds, v, true, true, null)[0]).toMatchObject({
      role: 'fit',
      exclusion: 'purged',
    });
    expect(foldMembership(11, decisions, folds, v, true, true, null)[0]).toMatchObject({
      role: 'calibration',
      exclusion: 'embargoed',
    });
    expect(foldMembership(20, decisions, folds, v, true, true, null)[0]).toMatchObject({
      role: 'test',
      exclusion: 'embargoed',
    });
    expect(foldMembership(25, decisions, folds, v, true, true, null)[0]).toMatchObject({
      role: 'test',
      exclusion: null,
    });
    expect(foldMembership(25, decisions, folds, v, false, true, null)[0].exclusion).toBe(
      'unlabelled',
    );
    expect(foldMembership(25, decisions, folds, v, true, false, null)[0].exclusion).toBe(
      'missingFeatures',
    );
  });

  it('marks a boundary outside the preview as indeterminate instead of guessing', () => {
    const decisions = preview().times.map((t) => Date.parse(t) + H);
    const late: FoldWindow[] = [
      {
        index: 0,
        fitStartUtc: '2024-01-01T00:00:00Z',
        calibrationStartUtc: '2024-01-02T17:00:00Z',
        testStartUtc: '2024-01-03T00:00:00Z',
        testEndUtc: '2024-01-04T00:00:00Z',
      },
    ];
    const v = { purgeBars: 2, embargoBars: 2, horizonBars: 4, holdoutFromUtc: null };
    expect(foldMembership(38, decisions, late, v, true, true, null)[0].exclusion).toBe(
      'indeterminate',
    );
    expect(foldMembership(10, decisions, late, v, true, true, null)[0].exclusion).toBeNull();
  });

  it('shows a prediction, a NEGATIVE prediction and each kind of abstention distinctly', () => {
    const p = withEngineOutcomes(preview());
    const decision = (i: number) => new Date(T0 + (i + 1) * H).toISOString();
    const rows: PredictionRow[] = [
      {
        decisionIndex: 25,
        decisionTimeUtc: decision(25),
        fold: 0,
        raw: 0.7,
        calibrated: 0.72,
        label: 1,
        netR: 2,
        resolveIndex: 27,
        outcome: 'Profit',
      },
      {
        decisionIndex: 26,
        decisionTimeUtc: decision(26),
        fold: 0,
        raw: 0.3,
        calibrated: 0.31,
        label: 0,
        netR: -1,
        resolveIndex: 28,
        outcome: 'Stop',
      },
    ];
    expect(inspectBar(ctx(p, rows), 25)!.prediction).toMatchObject({
      state: 'scored',
      decision: 'take',
      calibrated: 0.72,
    });
    const neg = inspectBar(ctx(p, rows), 26)!.prediction;
    expect(neg).toMatchObject({ state: 'scored', decision: 'skip' });
    expect(neg.reason).toMatch(/Negative prediction.*not missing data/);
    expect(inspectBar(ctx(p, rows), 18)!.prediction.state).toBe('missingData');
    expect(inspectBar(ctx(p, rows), 0)!.prediction.state).toBe('unlabelled');
    expect(inspectBar(ctx(p, rows), 5)!.prediction.state).toBe('notInTest');
    expect(inspectBar(ctx(p, rows), 20)!.prediction.state).toBe('embargoed');
    expect(inspectBar(ctx(p, rows), 37)!.prediction.state).toBe('holdout');
    expect(inspectBar(ctx(p), 25)!.prediction.state).toBe('notLoaded');
    expect(inspectBar(ctx(p), 99)).toBeNull();
  });

  it('finds the bar of a prediction and the preview window around it', () => {
    const p = preview();
    expect(barIndexForDecision(p, 'H1', new Date(T0 + 6 * H).toISOString())).toBe(5);
    expect(barIndexForDecision(p, 'H1', '2030-01-01T00:00:00Z')).toBe(-1);
    expect(windowStartFor('2024-01-10T00:00:00Z', 'H1', 400)).toBe(
      new Date(Date.parse('2024-01-10T00:00:00Z') - 100 * H).toISOString(),
    );
  });
});

const trial: ResearchStudyTrial = {
  id: 9,
  researchStudyRunId: 1,
  revisionNumber: 1,
  key: 'candidate/gbm',
  featureSet: 'candidate',
  learnerId: 'gbm',
  learnerType: 'Gbm',
  trialKey: 'tk',
  reused: false,
  pooledBrier: 0.2,
  pooledBrierSkill: 0.05,
  testRows: 4,
  createdAtUtc: '',
  metrics: {
    columns: [],
    folds: [
      {
        window: folds[0],
        fitRows: 10,
        calibrationRows: 5,
        testRows: 4,
        exclusions: {
          fitPurged: 4,
          calibrationPurged: 4,
          calibrationEmbargoed: 2,
          testEmbargoed: 2,
          unlabelled: 3,
        },
        latestFitResolutionUtc: null,
        latestCalibrationResolutionUtc: null,
        trainingEventRate: 0.4,
        calibrator: { a: 1, b: 0, identity: true, reason: null },
        rawMetrics: {
          n: 4,
          positives: 2,
          baseRate: 0.5,
          brier: 0.1,
          logLoss: 0.4,
          auc: 0.75,
          baselineBrier: 0.26,
          brierSkill: 0.6,
        },
        calibratedMetrics: {
          n: 4,
          positives: 2,
          baseRate: 0.5,
          brier: 0.1,
          logLoss: 0.4,
          auc: 0.75,
          baselineBrier: 0.26,
          brierSkill: 0.6,
        },
        fitKey: 'f',
      },
    ],
    pooled: {
      n: 4,
      positives: 2,
      baseRate: 0.5,
      brier: 0.1,
      logLoss: 0.4,
      auc: 0.75,
      baselineBrier: 0.26,
      brierSkill: 1 - 0.1 / 0.26,
    },
    calibration: [],
    replay: {
      threshold: 0.6,
      model: {
        policy: 'model',
        opportunities: 10,
        trades: 4,
        wins: 3,
        netR: 5,
        netRPerTrade: 1.25,
        netRPerOpportunity: 0.5,
        maxDrawdownR: 1,
        acceptanceRate: 0.4,
      },
      takeAll: {
        policy: 'takeAll',
        opportunities: 10,
        trades: 10,
        wins: 4,
        netR: 2,
        netRPerTrade: 0.2,
        netRPerOpportunity: 0.2,
        maxDrawdownR: 3,
        acceptanceRate: 1,
      },
      idle: {
        policy: 'idle',
        opportunities: 10,
        trades: 0,
        wins: 0,
        netR: 0,
        netRPerTrade: 0,
        netRPerOpportunity: 0,
        maxDrawdownR: 0,
        acceptanceRate: 0,
      },
      randomMatched: { draws: 100, meanNetR: 1, p05NetR: -1, p95NetR: 3, shareAtLeastModel: 0.1 },
      gainVsTakeAll: 3,
      gainVsRandomMean: 4,
      gainVsIdle: 5,
      changedDecisionIndexes: [],
    },
  },
};

const rows4: PredictionRow[] = [
  {
    decisionIndex: 0,
    decisionTimeUtc: 'a',
    fold: 0,
    raw: 0,
    calibrated: 0.8,
    label: 1,
    netR: 1,
    resolveIndex: 0,
    outcome: 'Profit',
  },
  {
    decisionIndex: 1,
    decisionTimeUtc: 'b',
    fold: 0,
    raw: 0,
    calibrated: 0.6,
    label: 1,
    netR: 1,
    resolveIndex: 0,
    outcome: 'Profit',
  },
  {
    decisionIndex: 2,
    decisionTimeUtc: 'c',
    fold: 0,
    raw: 0,
    calibrated: 0.7,
    label: 0,
    netR: -1,
    resolveIndex: 0,
    outcome: 'Stop',
  },
  {
    decisionIndex: 3,
    decisionTimeUtc: 'd',
    fold: 0,
    raw: 0,
    calibrated: 0.1,
    label: 0,
    netR: -1,
    resolveIndex: 0,
    outcome: 'Stop',
  },
];

describe('metric populations', () => {
  it('shows numerator, denominator, population and exclusions of a metric', () => {
    const m = trialMetricPopulation(trial, 'baseRate')!;
    expect(m.numerator).toEqual({ label: 'Rows with label 1', value: 2 });
    expect(m.denominator).toEqual({ label: 'Test rows', value: 4 });
    expect(m.population).toMatch(/4 out-of-sample test rows of candidate\/gbm over 1 fold/);
    expect(m.exclusions.find((e) => e.partition === 'test')!.count).toBe(2);
    expect(fractionText(m.numerator, m.denominator)).toBe('2 ÷ 4 = 0.5000');
  });

  it('recomputes from the full predictions and flags a mismatch', () => {
    const brier = brierSum(rows4) / 4;
    const ok = trialMetricPopulation(
      { ...trial, metrics: { ...trial.metrics!, pooled: { ...trial.metrics!.pooled, brier } } },
      'brier',
      { rows: rows4, total: 4 },
    )!;
    expect(ok.check).toEqual({ value: brier, rows: 4, matches: true });
    const off = trialMetricPopulation(trial, 'brier', { rows: rows4, total: 4 })!;
    expect(off.check!.matches).toBe(false);
    // A partial page is never used for the check.
    expect(
      trialMetricPopulation(trial, 'brier', { rows: rows4.slice(0, 2), total: 4 })!.check,
    ).toBeNull();
  });

  it('computes AUC parts with ties', () => {
    expect(aucParts(rows4)).toEqual({ concordant: 3, pairs: 4 });
    const auc = trialMetricPopulation(trial, 'auc', { rows: rows4, total: 4 })!;
    expect(auc.check).toMatchObject({ value: 0.75, matches: true });
  });

  it('explains a replay figure', () => {
    const r = replayMetricPopulation(trial.metrics!.replay, 'model', 'acceptanceRate');
    expect(r.numerator).toEqual({ label: 'Trades', value: 4 });
    expect(r.denominator).toEqual({ label: 'Opportunities', value: 10 });
    expect(r.population).toMatch(/≥ 0.6/);
    expect(replayMetricPopulation(trial.metrics!.replay, 'takeAll', 'winRate').value).toBeCloseTo(
      0.4,
    );
  });
});

describe('status vocabulary', () => {
  it('distinguishes every evidence stage', () => {
    expect(runStage({ kind: 'Development' })).toBe('historical');
    expect(runStage({ kind: 'FinalEvaluation' })).toBe('sealedTest');
    expect(['Validated', 'Shadow', 'Paper', 'Released', 'RolledBack'].map(releaseStage)).toEqual([
      'releaseCandidate',
      'shadow',
      'paper',
      'activeRelease',
      'releaseEnded',
    ]);
    expect(Object.keys(STAGE_INFO)).toHaveLength(8);
  });

  it('reads abstentions and late scores apart from probabilities', () => {
    const s = (x: Partial<ResearchModelScore>): ResearchModelScore => ({
      decisionTimeUtc: '2026-01-01T10:00:00Z',
      computedAtUtc: '2026-01-01T10:00:05Z',
      raw: 0.2,
      calibrated: 0.2,
      abstainReason: null,
      source: 's',
      phase: 'Shadow',
      label: null,
      netR: null,
      resolvedAtUtc: null,
      qualityFlags: [],
      ...x,
    });
    // W11c: the engine's quality flags decide; the reason text is only shown.
    expect(readScore(s({ qualityFlags: [] })).state).toBe('scored');
    expect(
      readScore(
        s({
          qualityFlags: ['FeatureNa'],
          abstainReason: 'a feature is na on this bar',
          calibrated: null,
        }),
      ).state,
    ).toBe('missingData');
    expect(readScore(s({ qualityFlags: ['ShortHistory'], calibrated: null })).state).toBe(
      'warmingUp',
    );
    expect(
      readScore(s({ qualityFlags: [], abstainReason: 'release unavailable', calibrated: null }))
        .state,
    ).toBe('unavailable');
    expect(
      readScore(s({ qualityFlags: ['Late'], computedAtUtc: '2026-01-01T12:00:00Z' })),
    ).toMatchObject({
      state: 'stale',
    });
    expect(predictionSign(0.2, 0.6)).toBe('negative');
    expect(predictionSign(null, 0.6)).toBe('none');
  });

  it('reads the preview state', () => {
    const p = { valid: true, times: ['t'], note: null, diagnostics: [] };
    expect(readPreview(p, { loading: false, stale: true }).state).toBe('stale');
    expect(readPreview({ ...p, times: [] }, { loading: false, stale: false }).state).toBe('noData');
    expect(
      readPreview(
        { ...p, times: [], diagnostics: [{ severity: 'Error', message: 'bad' }] },
        { loading: false, stale: false },
      ).state,
    ).toBe('unavailable');
    expect(readPreview(null, { loading: true, stale: false }).state).toBe('loading');
  });
});

describe('runs and the draft', () => {
  const run = (
    id: number,
    status: ResearchStudyRun['status'],
    kind: ResearchStudyRun['kind'] = 'Development',
  ) =>
    ({
      id,
      status,
      kind,
      trials: [],
      progressTotal: 10,
      progressDone: 4,
      startedAtUtc: '2026-01-01T00:00:00Z',
    }) as unknown as ResearchStudyRun;
  const stages = {
    dataset: 'd',
    features: 'f',
    target: 't',
    validation: 'v',
    learners: 'l',
    evaluation: 'e',
  };

  it('tells what changed since the run’s revision and whether it needs fits', () => {
    expect(changedStages(stages, { ...stages, evaluation: 'E' })).toEqual(['evaluation']);
    expect(needsFits(['evaluation'])).toBe(false);
    expect(needsFits(['target'])).toBe(true);
    const r = draftVsRun(
      run(1, 'Running'),
      { studyJson: 'a', featureSource: 'b', stages },
      { studyJson: 'a ', featureSource: 'b', stages },
    );
    expect(r).toMatchObject({ changed: true, stages: [], presentationOnly: true });
    expect(
      draftVsRun(run(1, 'Running'), null, { studyJson: '', featureSource: '', stages: null }),
    ).toBeNull();
  });

  it('keeps the previous completed result as the baseline while a run executes', () => {
    const runs = [
      run(3, 'Running'),
      run(2, 'Completed'),
      run(1, 'Completed'),
      run(4, 'Completed', 'FinalEvaluation'),
    ];
    expect(baselineRun(runs, runs[0], null)!.id).toBe(2);
    expect(baselineRun(runs, runs[0], 1)!.id).toBe(1);
    expect(baselineRun([run(3, 'Running')], run(3, 'Running'), null)).toBeNull();
  });

  it('pairs candidates by key', () => {
    const t = (key: string, brier: number, tk = key) =>
      ({
        key,
        trialKey: tk,
        pooledBrier: brier,
        pooledBrierSkill: null,
        metrics: null,
      }) as unknown as ResearchStudyTrial;
    const d = trialDeltas([t('a', 0.2), t('b', 0.3)], [t('a', 0.18), t('c', 0.1)]);
    expect(d.find((x) => x.key === 'a')!.brierDelta).toBeCloseTo(-0.02);
    expect(d.find((x) => x.key === 'b')!.current).toBeNull();
    expect(d.find((x) => x.key === 'c')!.baseline).toBeNull();
    expect(remainingEstimate(run(1, 'Running'), 2, Date.parse('2026-01-01T00:00:40Z'))).toBe(
      'about 1 min',
    );
  });
});

describe('charts', () => {
  it('lays out folds and the holdout on one time axis', () => {
    const tl = foldTimeline(
      '2024-01-01T00:00:00Z',
      '2024-01-03T00:00:00Z',
      folds,
      '2024-01-02T16:00:00Z',
    )!;
    expect(tl.rows.map((r) => r.label)).toEqual(['Fold 1', 'Holdout']);
    expect(tl.rows[0].segments.map((s) => s.kind)).toEqual(['fit', 'calibration', 'test']);
    expect(tl.rows[0].segments[0].leftPct).toBe(0);
    expect(tl.cutoffPct).toBeCloseTo(((40 * H) / (48 * H)) * 100);
    expect(foldTimeline('x', 'y', [], null)).toBeNull();
  });

  it('finds a feature’s plot line', () => {
    const src =
      '//@version=6\nindicator("x")\nm = ta.mom(close, 10)\nplot(m, "momentum")\nplot(ta.atr(14) / close, title = "compression", color = color.red)';
    expect(plotLineOf(src, 'momentum')).toBe(4);
    expect(plotLineOf(src, 'compression')).toBe(5);
    expect(plotLineOf(src, 'missing')).toBeNull();
  });

  it('builds the target chart with the selected bar’s engine barriers and resolution bar', () => {
    const p = withEngineOutcomes(preview());
    const ins = inspectBar(ctx(p), 19, traceAt(p, 19))!;
    const o = targetChartOptions(p, { features: ['momentum'], selected: 19, inspection: ins });
    const names = (o.series as { name: string }[]).map((s) => s.name);
    expect(names).toContain('Price (BID)');
    expect(names).toContain('Selected bar');
    expect(names).toContain('momentum');
    expect(names.some((n) => n.startsWith('Outcome: Profit'))).toBe(true);
    expect(names).toContain('Resolution bar');
    const sel = (o.series as { name: string; markLine?: { data: { name: string }[] } }[]).find(
      (s) => s.name === 'Selected bar',
    );
    expect(sel?.markLine?.data.map((d) => d.name)).toEqual([
      'Entry',
      'Profit barrier',
      'Stop barrier',
    ]);
  });

  it('samples rows for tables, always keeping requested ones', () => {
    expect(sampleIndexes(5)).toEqual([0, 1, 2, 3, 4]);
    const s = sampleIndexes(2000, 100, [777]);
    expect(s).toContain(777);
    expect(s[s.length - 1]).toBe(1999);
  });
});
