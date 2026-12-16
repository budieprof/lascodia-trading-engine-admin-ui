/**
 * "Clicking a metric shows the population, exclusions, numerator and denominator" (plan §1). Every number
 * the results page shows can be opened into: which rows it was computed on, which were excluded and why, and
 * the exact fraction. Where the trial's predictions are loaded the numerator is RECOMPUTED from them and
 * compared with the engine's figure, so a mismatch is visible rather than trusted.
 */
import type {
  FoldResult,
  PolicyResult,
  PredictionRow,
  ProbabilityMetrics,
  ReplayResult,
  ResearchStudyTrial,
} from '../research-studio.types';
import { foldLabel } from './studio-format';

export type TrialMetric =
  'n' | 'baseRate' | 'brier' | 'baselineBrier' | 'brierSkill' | 'logLoss' | 'auc';
export type ReplayMetric =
  | 'trades'
  | 'acceptanceRate'
  | 'winRate'
  | 'netR'
  | 'netRPerTrade'
  | 'netRPerOpportunity'
  | 'maxDrawdownR';

export interface Term {
  label: string;
  value: number | null;
}

export interface MetricPopulation {
  title: string;
  definition: string;
  value: number | null;
  numerator: Term | null;
  denominator: Term | null;
  /** Who is counted. */
  population: string;
  /** Rows not counted, by reason (with the partition they were dropped from). */
  exclusions: { reason: string; partition: string; count: number }[];
  perFold: { fold: number; n: number; value: number | null }[];
  /** Recomputed from loaded predictions: the value, and whether it matches the engine to 1e-9. */
  check: { value: number; rows: number; matches: boolean } | null;
  notes: string[];
}

export const TRIAL_METRIC_LABELS: Record<TrialMetric, string> = {
  n: 'Test rows',
  baseRate: 'Base rate',
  brier: 'Brier score',
  baselineBrier: 'Baseline Brier',
  brierSkill: 'Brier skill',
  logLoss: 'Log loss',
  auc: 'AUC',
};

const EPS = 1e-12;

export function brierSum(rows: readonly PredictionRow[]): number {
  return rows.reduce((s, r) => s + (r.calibrated - r.label) ** 2, 0);
}

export function logLossSum(rows: readonly PredictionRow[]): number {
  return rows.reduce((s, r) => {
    const p = Math.min(1 - 1e-15, Math.max(1e-15, r.calibrated));
    return s - (r.label === 1 ? Math.log(p) : Math.log(1 - p));
  }, 0);
}

/** Mann–Whitney concordant pairs (ties count half) over positives × negatives. */
export function aucParts(rows: readonly PredictionRow[]): { concordant: number; pairs: number } {
  const sorted = [...rows].sort((a, b) => a.calibrated - b.calibrated);
  let rankSum = 0;
  let pos = 0;
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].calibrated === sorted[i].calibrated) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      if (sorted[k].label === 1) {
        rankSum += avgRank;
        pos++;
      }
    }
    i = j + 1;
  }
  const neg = sorted.length - pos;
  const concordant = rankSum - (pos * (pos + 1)) / 2;
  return { concordant, pairs: pos * neg };
}

function exclusionsOf(folds: readonly FoldResult[]): MetricPopulation['exclusions'] {
  const sum = (f: (x: FoldResult) => number) => folds.reduce((s, x) => s + f(x), 0);
  return [
    {
      reason: 'Embargoed at the start of the test window',
      partition: 'test',
      count: sum((f) => f.exclusions.testEmbargoed),
    },
    {
      reason: 'No label or a feature missing (fold window)',
      partition: 'all',
      count: sum((f) => f.exclusions.unlabelled),
    },
    {
      reason: 'Purged before the calibration boundary',
      partition: 'fit',
      count: sum((f) => f.exclusions.fitPurged),
    },
    {
      reason: 'Purged before the test boundary',
      partition: 'calibration',
      count: sum((f) => f.exclusions.calibrationPurged),
    },
    {
      reason: 'Embargoed at the start of the calibration window',
      partition: 'calibration',
      count: sum((f) => f.exclusions.calibrationEmbargoed),
    },
  ];
}

function foldValue(m: ProbabilityMetrics, metric: TrialMetric): number | null {
  switch (metric) {
    case 'n':
      return m.n;
    case 'baseRate':
      return m.baseRate;
    case 'brier':
      return m.brier;
    case 'baselineBrier':
      return m.baselineBrier;
    case 'brierSkill':
      return m.brierSkill;
    case 'logLoss':
      return m.logLoss;
    case 'auc':
      return m.auc;
  }
}

/**
 * The population behind one pooled metric of a trial. `predictions` (all of the trial's rows) enable the
 * recomputation check; a partial page is never used for it.
 */
export function trialMetricPopulation(
  trial: ResearchStudyTrial,
  metric: TrialMetric,
  predictions: { rows: readonly PredictionRow[]; total: number } | null = null,
): MetricPopulation | null {
  const m = trial.metrics;
  if (!m) return null;
  const p = m.pooled;
  const folds = m.folds;
  const rows =
    predictions && predictions.rows.length === predictions.total ? predictions.rows : null;
  const population = `${p.n} out-of-sample test rows of ${trial.key} over ${folds.length} fold${folds.length === 1 ? '' : 's'} — calibrated scores, each row scored once by the fold that did not train on it.`;
  const base: Omit<
    MetricPopulation,
    'title' | 'definition' | 'value' | 'numerator' | 'denominator' | 'check'
  > = {
    population,
    exclusions: exclusionsOf(folds),
    perFold: folds.map((f) => ({
      fold: f.window.index,
      n: f.calibratedMetrics.n,
      value: foldValue(f.calibratedMetrics, metric),
    })),
    notes: [],
  };
  const check = (value: number | null, recomputed: number | null, n: number) =>
    rows && recomputed != null && value != null
      ? { value: recomputed, rows: n, matches: Math.abs(recomputed - value) < 1e-9 }
      : null;
  switch (metric) {
    case 'n':
      return {
        ...base,
        title: 'Test rows',
        definition: 'Labelled, usable rows scored out of sample, summed over folds.',
        value: p.n,
        numerator: null,
        denominator: null,
        check: check(p.n, rows?.length ?? null, rows?.length ?? 0),
      };
    case 'baseRate':
      return {
        ...base,
        title: 'Base rate',
        definition: 'Share of test rows whose label is 1 (the event happened).',
        value: p.baseRate,
        numerator: { label: 'Rows with label 1', value: p.positives },
        denominator: { label: 'Test rows', value: p.n },
        check: check(
          p.baseRate,
          rows ? rows.filter((r) => r.label === 1).length / Math.max(rows.length, 1) : null,
          rows?.length ?? 0,
        ),
      };
    case 'brier': {
      const sum = rows ? brierSum(rows) : p.brier != null ? p.brier * p.n : null;
      return {
        ...base,
        title: 'Brier score',
        definition:
          'Mean squared difference between the calibrated probability and the label (lower is better).',
        value: p.brier,
        numerator: {
          label: rows
            ? 'Σ (probability − label)² (recomputed)'
            : 'Σ (probability − label)² (= Brier × n)',
          value: sum,
        },
        denominator: { label: 'Test rows', value: p.n },
        check: check(
          p.brier,
          rows ? brierSum(rows) / Math.max(rows.length, 1) : null,
          rows?.length ?? 0,
        ),
      };
    }
    case 'baselineBrier':
      return {
        ...base,
        title: 'Baseline Brier',
        definition:
          'Brier score of always predicting each fold’s TRAINING event rate — the no-skill reference.',
        value: p.baselineBrier,
        numerator: {
          label: 'Σ (training rate − label)²',
          value: p.baselineBrier != null ? p.baselineBrier * p.n : null,
        },
        denominator: { label: 'Test rows', value: p.n },
        check: null,
        notes: folds.map(
          (f) =>
            `${foldLabel(f.window.index)}: training event rate ${(f.trainingEventRate * 100).toFixed(2)}%`,
        ),
      };
    case 'brierSkill':
      return {
        ...base,
        title: 'Brier skill',
        definition:
          '1 − Brier ÷ baseline Brier: the share of the no-skill error the model removes (0 = no skill).',
        value: p.brierSkill,
        numerator: { label: 'Brier', value: p.brier },
        denominator: { label: 'Baseline Brier', value: p.baselineBrier },
        check: null,
      };
    case 'logLoss':
      return {
        ...base,
        title: 'Log loss',
        definition:
          'Mean negative log-likelihood of the labels under the calibrated probabilities.',
        value: p.logLoss,
        numerator: {
          label: rows ? 'Σ −log likelihood (recomputed)' : 'Σ −log likelihood (= log loss × n)',
          value: rows ? logLossSum(rows) : p.logLoss != null ? p.logLoss * p.n : null,
        },
        denominator: { label: 'Test rows', value: p.n },
        check: check(
          p.logLoss,
          rows ? logLossSum(rows) / Math.max(rows.length, 1) : null,
          rows?.length ?? 0,
        ),
      };
    case 'auc': {
      const parts = rows ? aucParts(rows) : null;
      return {
        ...base,
        title: 'AUC',
        definition:
          'Probability that a random event row scores above a random non-event row (ties count half).',
        value: p.auc,
        numerator: {
          label: 'Concordant pairs',
          value: parts
            ? parts.concordant
            : p.auc != null
              ? p.auc * p.positives * (p.n - p.positives)
              : null,
        },
        denominator: { label: 'Event × non-event pairs', value: p.positives * (p.n - p.positives) },
        check:
          parts && parts.pairs > 0
            ? check(p.auc, parts.concordant / parts.pairs, rows?.length ?? 0)
            : null,
      };
    }
  }
}

export const REPLAY_METRIC_LABELS: Record<ReplayMetric, string> = {
  trades: 'Trades',
  acceptanceRate: 'Acceptance rate',
  winRate: 'Win rate',
  netR: 'Net R',
  netRPerTrade: 'R per trade',
  netRPerOpportunity: 'R per opportunity',
  maxDrawdownR: 'Max drawdown (R)',
};

/** The population behind one figure of a replayed policy. */
export function replayMetricPopulation(
  r: ReplayResult,
  policy: 'model' | 'takeAll',
  metric: ReplayMetric,
): MetricPopulation {
  const p: PolicyResult = r[policy];
  const who =
    policy === 'model'
      ? `Opportunities scored out of sample; a trade is taken when the calibrated probability is ≥ ${r.threshold}, one position at a time.`
      : 'Every opportunity, one position at a time (no model).';
  const common = {
    population: `${p.opportunities} opportunities. ${who}`,
    exclusions: [],
    perFold: [],
    check: null,
    notes: ['Development data only — not evidence for deployment.'],
  };
  const frac = (
    num: Term,
    den: Term,
    title: string,
    definition: string,
    value: number,
  ): MetricPopulation => ({
    ...common,
    title,
    definition,
    value,
    numerator: num,
    denominator: den,
  });
  switch (metric) {
    case 'trades':
      return {
        ...common,
        title: 'Trades',
        definition: 'Positions opened by the policy.',
        value: p.trades,
        numerator: null,
        denominator: null,
      };
    case 'acceptanceRate':
      return frac(
        { label: 'Trades', value: p.trades },
        { label: 'Opportunities', value: p.opportunities },
        'Acceptance rate',
        'Share of opportunities the policy traded.',
        p.acceptanceRate,
      );
    case 'winRate':
      return frac(
        { label: 'Winning trades', value: p.wins },
        { label: 'Trades', value: p.trades },
        'Win rate',
        'Share of trades with positive net R.',
        p.trades > 0 ? p.wins / p.trades : NaN,
      );
    case 'netR':
      return {
        ...common,
        title: 'Net R',
        definition: 'Sum of every trade’s net R (spread charged once, commission deducted).',
        value: p.netR,
        numerator: { label: 'Σ net R', value: p.netR },
        denominator: null,
      };
    case 'netRPerTrade':
      return frac(
        { label: 'Net R', value: p.netR },
        { label: 'Trades', value: p.trades },
        'R per trade',
        'Net R divided by the number of trades.',
        p.netRPerTrade,
      );
    case 'netRPerOpportunity':
      return frac(
        { label: 'Net R', value: p.netR },
        { label: 'Opportunities', value: p.opportunities },
        'R per opportunity',
        'Net R spread over every opportunity, traded or not.',
        p.netRPerOpportunity,
      );
    case 'maxDrawdownR':
      return {
        ...common,
        title: 'Max drawdown (R)',
        definition: 'Largest peak-to-trough fall of cumulative net R over the sequence.',
        value: p.maxDrawdownR,
        numerator: null,
        denominator: null,
      };
  }
}

export function fractionText(num: Term | null, den: Term | null, digits = 4): string | null {
  if (!num || !den || num.value == null || den.value == null) return null;
  const f = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(digits));
  return `${f(num.value)} ÷ ${f(den.value)}${Math.abs(den.value) > EPS ? ` = ${(num.value / den.value).toFixed(digits)}` : ''}`;
}
