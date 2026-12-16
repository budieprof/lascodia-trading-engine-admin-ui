import { describe, expect, it } from 'vitest';

import {
  championBrierChart,
  championDeltaChart,
  decayChart,
  intervalChart,
  prefersReducedMotion,
  searchHistoryChart,
  significanceComparisonsChart,
  significanceTrialsChart,
  thresholdsChart,
} from './w5-charts';
import { learnerTaskWarning, learnerTypeOptions } from './models-logic';
import { FALLBACK_LEARNERS } from './study-schema';
import type {
  AdapterCapability,
  ChampionComparison,
  DecayReport,
  ResearchSearchSession,
  SignificanceReport,
} from '../types/models.types';

type Series = { name?: string; data?: unknown[]; markLine?: unknown; symbol?: string };
const seriesOf = (o: unknown) => (o as { series: Series[] }).series;
const byName = (o: unknown, name: string) => seriesOf(o).find((s) => s.name === name)!;

function cap(
  architecture: string,
  taskTypes: string[],
  available = true,
  reason: string | null = null,
): AdapterCapability {
  return {
    architecture,
    origin: 'studio',
    estimatorName: architecture,
    version: 'studio-learners/3',
    description: architecture,
    taskTypes,
    inputShape: 'tabular',
    maxWidth: 32,
    requiresSequence: false,
    maxLookback: null,
    parameters: [],
    resources: {
      device: 'cpu',
      timeComplexity: '-',
      memoryComplexity: '-',
      recommendedMaxFitRows: 1,
      deterministic: true,
    },
    seedSupport: true,
    serialization: 'json',
    liveScoring: true,
    available,
    unavailableReason: reason,
  };
}

describe('learner pickers follow the study task (W11)', () => {
  const adapters = [
    cap('Logistic', ['binary']),
    cap('Gbm', ['binary']),
    cap('Ridge', ['regression', 'ranking']),
    cap('PlatformSvgp', ['binary'], false, 'Needs the platform outer split.'),
  ];
  const specs = FALLBACK_LEARNERS.filter((s) =>
    ['Logistic', 'Gbm', 'Ridge', 'PlatformSvgp'].includes(s.type),
  );

  it('offers only available adapters that serve the task', () => {
    expect(learnerTypeOptions(specs, adapters, 'binary').map((s) => s.type)).toEqual([
      'Logistic',
      'Gbm',
    ]);
    expect(learnerTypeOptions(specs, adapters, 'regression').map((s) => s.type)).toEqual(['Ridge']);
  });

  it('offers every spec without a catalogue (older engine)', () => {
    expect(learnerTypeOptions(specs, null, 'regression')).toHaveLength(specs.length);
    expect(learnerTypeOptions(specs, [], 'binary')).toHaveLength(specs.length);
  });

  it('warns about a learner in the document that does not fit — and never for one that does', () => {
    expect(learnerTaskWarning('Gbm', adapters, 'regression')).toMatch(/does not serve regression/);
    expect(learnerTaskWarning('PlatformSvgp', adapters, 'binary')).toMatch(
      /unavailable.*outer split/,
    );
    expect(learnerTaskWarning('Mystery', adapters, 'binary')).toMatch(
      /not in the engine's adapter catalogue/,
    );
    expect(learnerTaskWarning('Ridge', adapters, 'ranking')).toBeNull();
    expect(learnerTaskWarning('Gbm', null, 'regression')).toBeNull();
  });
});

const SESSION: ResearchSearchSession = {
  id: 3,
  candidateKey: 'candidate/trees',
  featureSet: 'candidate',
  learnerId: 'trees',
  learnerType: 'Gbm',
  mode: 'halving',
  budget: 8,
  stoppingRule: 'eta 3',
  objective: 'log loss',
  reportedWinnerJson: null,
  reportedWinnerRule: 'lowest inner score',
  proposals: 3,
  failedProposals: 1,
  foldsJson: '[]',
  history: [
    {
      fold: 1,
      sequence: 2,
      rung: 0,
      parametersJson: '{}',
      resourceShare: 0.3,
      score: 0.52,
      status: 'scored',
      error: null,
      elapsedMs: 10,
      isWinner: true,
    },
    {
      fold: 0,
      sequence: 1,
      rung: 0,
      parametersJson: '{}',
      resourceShare: 0.3,
      score: 0.61,
      status: 'scored',
      error: null,
      elapsedMs: 10,
      isWinner: false,
    },
    {
      fold: 0,
      sequence: 2,
      rung: 1,
      parametersJson: '{}',
      resourceShare: 0.3,
      score: null,
      status: 'failed',
      error: 'diverged',
      elapsedMs: 3,
      isWinner: false,
    },
  ],
};

describe('search history chart', () => {
  it('orders proposals by fold, rung, sequence and separates winners and failures', () => {
    const o = searchHistoryChart(SESSION)!;
    expect((o as { xAxis: { data: string[] } }).xAxis.data).toEqual([
      'f0 r0 #1',
      'f0 r1 #2',
      'f1 r0 #2',
    ]);
    expect(byName(o, 'Scored').data).toEqual([[0, 0.61]]);
    expect(byName(o, 'Winner').data).toEqual([[2, 0.52]]);
    // A failed proposal has no score: drawn on the floor (the lowest score), its own glyph.
    expect(byName(o, 'Failed (no score)').data).toEqual([[1, 0.52]]);
  });

  it('is null for an empty session and honours reduced motion', () => {
    expect(searchHistoryChart({ ...SESSION, history: [] })).toBeNull();
    expect(
      (searchHistoryChart(SESSION, { animate: false }) as { animation: boolean }).animation,
    ).toBe(false);
  });
});

const REPORT: SignificanceReport = {
  trialsN: 40,
  trialsNSource: 'census',
  comparisonFamily: 2,
  alpha: 0.05,
  trials: [
    {
      key: 'a',
      trades: 5,
      sharpePerTrade: 0.4,
      skewness: 0,
      kurtosis: 3,
      trialsN: 40,
      sharpeVariance: 0.1,
      expectedMaxSharpe: 0.9,
      probabilisticSharpe: 0.7,
      deflatedSharpe: 0.12,
    },
    {
      key: 'b',
      trades: 0,
      sharpePerTrade: null,
      skewness: null,
      kurtosis: null,
      trialsN: 40,
      sharpeVariance: null,
      expectedMaxSharpe: null,
      probabilisticSharpe: null,
      deflatedSharpe: null,
    },
  ],
  comparisons: [
    {
      learnerId: 'trees',
      controlSet: 'control',
      candidateSet: 'candidate',
      rows: 100,
      pooledDelta: -0.01,
      pValue: 0.01,
      holmAdjustedP: 0.02,
      adjustedCiLow: -0.02,
      adjustedCiHigh: -0.001,
      significantAfterAdjustment: true,
    },
    {
      learnerId: 'linear',
      controlSet: 'control',
      candidateSet: 'candidate',
      rows: 100,
      pooledDelta: 0.002,
      pValue: 0.4,
      holmAdjustedP: 0.4,
      adjustedCiLow: -0.01,
      adjustedCiHigh: 0.014,
      significantAfterAdjustment: false,
    },
  ],
  method: 'm',
};

describe('significance charts', () => {
  it('plots DSR and PSR per trial that has them, with the 0.95 line', () => {
    const o = significanceTrialsChart(REPORT)!;
    expect((o as { xAxis: { data: string[] } }).xAxis.data).toEqual(['a']);
    expect(byName(o, 'Deflated Sharpe (DSR)').data).toEqual([0.12]);
    expect(byName(o, 'Deflated Sharpe (DSR)').markLine).toBeTruthy();
    expect(significanceTrialsChart({ ...REPORT, trials: [REPORT.trials[1]] })).toBeNull();
  });

  it('draws each adjusted interval with its point; significant points get their own series', () => {
    const o = significanceComparisonsChart(REPORT)!;
    const intervals = seriesOf(o).filter((s) => s.name?.endsWith('interval'));
    expect(intervals).toHaveLength(2);
    expect(intervals[0].data).toEqual([
      [-0.02, 0],
      [-0.001, 0],
    ]);
    expect(byName(o, 'Estimate (significant)').data).toEqual([[-0.01, 0]]);
    expect(byName(o, 'Estimate').data).toEqual([[0.002, 1]]);
  });

  it('is null when nothing can be drawn', () => {
    expect(intervalChart([{ label: 'x', value: null, low: null, high: null }], 'n')).toBeNull();
  });
});

describe('champion charts', () => {
  const c: ChampionComparison = {
    available: true,
    reason: null,
    championModelId: 12,
    symbol: 'EURUSD',
    timeframe: 'H1',
    matchedDecisions: 300,
    studioBrier: 0.21,
    championBrier: 0.23,
    brierDelta: -0.02,
    ciLow: -0.03,
    ciHigh: -0.01,
    outcome: 'Better',
    note: '',
  };

  it('compares the two Briers and draws the delta interval (emphasised when wholly below zero)', () => {
    const bars = seriesOf(championBrierChart(c)!)[0].data as { value: number }[];
    expect(bars.map((b) => b.value)).toEqual([0.21, 0.23]);
    const d = championDeltaChart(c)!;
    expect(byName(d, 'Estimate (significant)').data).toEqual([[-0.02, 0]]);
  });

  it('draws nothing when the comparison is unavailable', () => {
    expect(championBrierChart({ ...c, available: false })).toBeNull();
    expect(championDeltaChart({ ...c, available: false })).toBeNull();
  });
});

describe('trial report charts', () => {
  it('decay: per fold and rolling skill on a time axis with a zero line', () => {
    const d: DecayReport = {
      folds: [
        {
          fold: 0,
          testStartUtc: '2020-01-01T00:00:00Z',
          rows: 10,
          brierSkill: 0.02,
          netR: 1,
          trades: 3,
        },
        {
          fold: 1,
          testStartUtc: '2020-07-01T00:00:00Z',
          rows: 10,
          brierSkill: null,
          netR: 0,
          trades: 0,
        },
      ],
      skillSlopePerFold: -0.01,
      skillSlopeTStat: -1,
      netRSlopePerFold: 0,
      rollingWindowRows: 250,
      rolling: [
        {
          fromUtc: '2020-01-01T00:00:00Z',
          toUtc: '2020-02-01T00:00:00Z',
          rows: 250,
          brierSkill: 0.01,
        },
      ],
    };
    const o = decayChart(d)!;
    expect(byName(o, 'Per fold').data).toEqual([['2020-01-01T00:00:00Z', 0.02]]);
    expect(byName(o, 'Rolling (250 rows)').data).toHaveLength(1);
    expect(decayChart({ ...d, folds: [], rolling: [] })).toBeNull();
  });

  it('thresholds: precision, recall and F1 sorted by threshold, gaps kept as gaps', () => {
    const o = thresholdsChart([
      {
        threshold: 0.7,
        accepted: 2,
        truePositives: 1,
        precision: 0.5,
        recall: 0.2,
        f1: 0.29,
        acceptedNetR: 0,
      },
      {
        threshold: 0.5,
        accepted: 9,
        truePositives: 5,
        precision: null,
        recall: 0.8,
        f1: null,
        acceptedNetR: 1,
      },
    ])!;
    expect(byName(o, 'Precision').data).toEqual([
      [0.5, null],
      [0.7, 0.5],
    ]);
    expect(thresholdsChart([])).toBeNull();
  });

  it('reads reduced motion from the browser and is false without one', () => {
    expect(prefersReducedMotion({ matchMedia: () => ({ matches: true }) as MediaQueryList })).toBe(
      true,
    );
    expect(prefersReducedMotion(null)).toBe(false);
  });
});
