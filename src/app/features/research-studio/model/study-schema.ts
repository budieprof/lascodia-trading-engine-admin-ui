/**
 * The study document, schema v1, as the visual editor knows it (engine `Core/StudyDocument.cs` and
 * `StudyDocumentParser.Validate`). Every field carries the engine's default, so a form can show the
 * INHERITED value next to an EXPLICIT one, and the ranges the parser enforces, so a form can refuse an
 * impossible value before the server does. The engine remains the validator: its diagnostics are mapped
 * back onto these fields by path.
 */
import type { JsonPath } from './json-source';
import type { LearnerSpec } from '../research-studio.types';

export type FieldKind = 'string' | 'integer' | 'number' | 'date' | 'enum' | 'stringList';

export interface FieldSpec {
  path: JsonPath;
  kind: FieldKind;
  label: string;
  help: string;
  /** The engine's default when the field is omitted (undefined = required, no default). */
  default?: string | number | null;
  required?: boolean;
  /** Allowed values of an enum (may be replaced by capabilities, e.g. timeframes). */
  options?: readonly string[];
  /** Schema v1 supports exactly one value: shown, never editable. */
  locked?: boolean;
  /** May be explicitly null / omitted (e.g. holdoutFromUtc). */
  nullable?: boolean;
  min?: number;
  max?: number;
  /** Lower bound is exclusive (`(0, 50]`). */
  minExclusive?: boolean;
  maxExclusive?: boolean;
  step?: number;
  /** Most entries of a list field. */
  maxItems?: number;
  /** The field only means something when this holds (shown disabled otherwise). */
  appliesWhen?: (doc: Readonly<Record<string, unknown>>) => boolean;
  /** Explains a default that depends on other fields (pip size from the symbol). */
  derivedDefault?: (doc: Readonly<Record<string, unknown>>) => string | null;
}

export interface SectionSpec {
  id: 'study' | 'dataset' | 'target' | 'validation' | 'evaluation';
  label: string;
  fields: readonly FieldSpec[];
}

export const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'] as const;
export const TARGET_TYPES = [
  'longBarrierFirst',
  'shortBarrierFirst',
  'longForwardReturn',
  'shortForwardReturn',
] as const;
export const FORWARD_TARGETS: readonly string[] = ['longForwardReturn', 'shortForwardReturn'];

function targetType(doc: Readonly<Record<string, unknown>>): string {
  const t = (doc['target'] as Record<string, unknown> | undefined)?.['type'];
  return typeof t === 'string' ? t : 'longBarrierFirst';
}

export const isForwardTarget = (doc: Readonly<Record<string, unknown>>) =>
  FORWARD_TARGETS.includes(targetType(doc));
const isBarrierTarget = (doc: Readonly<Record<string, unknown>>) => !isForwardTarget(doc);

export function derivedPipSize(doc: Readonly<Record<string, unknown>>): string {
  const ds = doc['dataset'] as Record<string, unknown> | undefined;
  const primary = typeof ds?.['symbol'] === 'string' ? (ds['symbol'] as string) : '';
  const pooled = Array.isArray(ds?.['pooledSymbols'])
    ? (ds['pooledSymbols'] as unknown[]).filter((x) => typeof x === 'string')
    : [];
  const all = [primary, ...(pooled as string[])].filter(Boolean);
  if (!all.length) return 'derived from the symbol (0.01 for JPY quotes, else 0.0001)';
  return all.map((s) => `${s} ${s.toUpperCase().endsWith('JPY') ? '0.01' : '0.0001'}`).join(', ');
}

export const STUDY_SECTIONS: readonly SectionSpec[] = [
  {
    id: 'study',
    label: 'Study',
    fields: [
      {
        path: ['schemaVersion'],
        kind: 'integer',
        label: 'Schema version',
        help: 'This server supports schema 1.',
        default: 1,
        locked: true,
      },
      {
        path: ['name'],
        kind: 'string',
        label: 'Name',
        help: 'Required, 1–200 characters.',
        required: true,
        max: 200,
      },
      {
        path: ['seed'],
        kind: 'integer',
        label: 'Seed',
        help: 'Seeds every random step (bootstrap members, searches, controls).',
        default: 1208,
      },
    ],
  },
  {
    id: 'dataset',
    label: 'Dataset',
    fields: [
      {
        path: ['dataset', 'symbol'],
        kind: 'string',
        label: 'Symbol',
        help: 'Engine symbol, e.g. EURUSD.',
        required: true,
        max: 20,
      },
      {
        path: ['dataset', 'timeframe'],
        kind: 'enum',
        label: 'Timeframe',
        help: 'Bars the features and the target run on.',
        default: 'H1',
        options: TIMEFRAMES,
      },
      {
        path: ['dataset', 'fromUtc'],
        kind: 'date',
        label: 'From (UTC)',
        help: 'First decision bar (warm-up bars are loaded before it).',
        required: true,
      },
      {
        path: ['dataset', 'toExclusiveUtc'],
        kind: 'date',
        label: 'To, exclusive (UTC)',
        help: 'End of the data; must be after From.',
        required: true,
      },
      {
        path: ['dataset', 'warmupBars'],
        kind: 'integer',
        label: 'Warm-up bars',
        help: 'Bars loaded before From so indicators are warm on the first decision.',
        default: 250,
        min: 0,
        max: 5000,
      },
      {
        path: ['dataset', 'pooledSymbols'],
        kind: 'stringList',
        label: 'Pooled symbols',
        help: '1–4 further symbols on the same timeframe; one model is fitted on the pooled rows.',
        nullable: true,
        maxItems: 4,
      },
      {
        path: ['dataset', 'decisionClock'],
        kind: 'enum',
        label: 'Decision clock',
        help: 'A decision uses a bar only after it has closed.',
        default: 'confirmedClose',
        options: ['confirmedClose'],
        locked: true,
      },
      {
        path: ['dataset', 'missing'],
        kind: 'enum',
        label: 'Missing features',
        help: 'Rows with a missing feature are dropped and counted.',
        default: 'excludeAndReport',
        options: ['excludeAndReport'],
        locked: true,
      },
    ],
  },
  {
    id: 'target',
    label: 'Target',
    fields: [
      {
        path: ['target', 'type'],
        kind: 'enum',
        label: 'Target',
        help: 'ATR barriers (first touch) or a forward return over the horizon.',
        default: 'longBarrierFirst',
        options: TARGET_TYPES,
      },
      {
        path: ['target', 'atrPeriod'],
        kind: 'integer',
        label: 'ATR period',
        help: 'Wilder ATR at the decision bar scales the barriers.',
        default: 14,
        min: 2,
        max: 500,
      },
      {
        path: ['target', 'profitAtr'],
        kind: 'number',
        label: 'Profit (ATR)',
        help: 'Profit barrier distance from the entry, in ATRs.',
        default: 2,
        min: 0,
        minExclusive: true,
        max: 50,
        step: 0.1,
        appliesWhen: isBarrierTarget,
      },
      {
        path: ['target', 'stopAtr'],
        kind: 'number',
        label: 'Stop (ATR)',
        help: 'Stop barrier distance from the entry, in ATRs.',
        default: 1,
        min: 0,
        minExclusive: true,
        max: 50,
        step: 0.1,
        appliesWhen: isBarrierTarget,
      },
      {
        path: ['target', 'returnAtr'],
        kind: 'number',
        label: 'Event return (ATR)',
        help: 'Forward-return targets: the net move (ATRs) that counts as an event; omitted = any net gain.',
        nullable: true,
        min: 0,
        max: 50,
        step: 0.1,
        appliesWhen: isForwardTarget,
      },
      {
        path: ['target', 'horizonBars'],
        kind: 'integer',
        label: 'Horizon (bars)',
        help: 'Bars from the entry bar; expiry is label 0.',
        default: 24,
        min: 1,
        max: 2000,
      },
      {
        path: ['target', 'entry'],
        kind: 'enum',
        label: 'Entry',
        help: 'At the open of the bar after the decision bar.',
        default: 'nextOpen',
        options: ['nextOpen'],
        locked: true,
      },
      {
        path: ['target', 'simultaneous'],
        kind: 'enum',
        label: 'Both barriers on one bar',
        help: 'Resolves as a stop (engine convention).',
        default: 'stopFirst',
        options: ['stopFirst'],
        locked: true,
      },
      {
        path: ['target', 'timeout'],
        kind: 'enum',
        label: 'Expiry',
        help: 'Expiry without a barrier is label 0.',
        default: 'negative',
        options: ['negative'],
        locked: true,
      },
    ],
  },
  {
    id: 'validation',
    label: 'Validation',
    fields: [
      {
        path: ['validation', 'fitMonths'],
        kind: 'integer',
        label: 'Fit (months)',
        help: 'Training window of each fold.',
        default: 30,
        min: 1,
        max: 240,
      },
      {
        path: ['validation', 'calibrationMonths'],
        kind: 'integer',
        label: 'Calibration (months)',
        help: 'Later, disjoint window that fits the calibrator.',
        default: 6,
        min: 1,
        max: 60,
      },
      {
        path: ['validation', 'testMonths'],
        kind: 'integer',
        label: 'Test (months)',
        help: 'Out-of-sample window scored per fold.',
        default: 6,
        min: 1,
        max: 60,
      },
      {
        path: ['validation', 'stepMonths'],
        kind: 'integer',
        label: 'Step (months)',
        help: 'How far each fold advances.',
        default: 6,
        min: 1,
        max: 60,
      },
      {
        path: ['validation', 'purgeBars'],
        kind: 'integer',
        label: 'Purge (bars)',
        help: 'Rows before each boundary dropped; the effective purge is at least the horizon.',
        default: 24,
        min: 0,
      },
      {
        path: ['validation', 'embargoBars'],
        kind: 'integer',
        label: 'Embargo (bars)',
        help: 'First rows of the calibration and test windows dropped.',
        default: 24,
        min: 0,
      },
      {
        path: ['validation', 'holdoutFromUtc'],
        kind: 'date',
        label: 'Holdout from (UTC)',
        help: 'Nothing at or after it is read during development; omitted = no final test remains.',
        nullable: true,
      },
      {
        path: ['validation', 'negativeControl'],
        kind: 'enum',
        label: 'Negative control',
        help: 'Fit labels shuffled within each fold: should show no skill.',
        nullable: true,
        options: ['shuffledLabels'],
      },
      {
        path: ['validation', 'type'],
        kind: 'enum',
        label: 'Scheme',
        help:
          'Rolling: each fold fits on the last Fit months. Expanding (W5): each fold fits from the dataset start up to its ' +
          'calibration window (more data per later fold; the final window and release refit expand too).',
        default: 'rolling',
        options: ['rolling', 'expanding'],
      },
    ],
  },
  {
    id: 'evaluation',
    label: 'Evaluation',
    fields: [
      {
        path: ['evaluation', 'decisionThreshold'],
        kind: 'number',
        label: 'Decision threshold',
        help: 'Probability at or above which the replay takes a trade (zero fits to change).',
        default: 0.6,
        min: 0,
        max: 1,
        minExclusive: true,
        maxExclusive: true,
        step: 0.01,
      },
      {
        path: ['evaluation', 'maxTrials'],
        kind: 'integer',
        label: 'Max trials',
        help: 'Experiment budget: feature sets × learner configurations must fit.',
        default: 8,
        min: 1,
        max: 64,
      },
      {
        path: ['evaluation', 'costs', 'spreadPips'],
        kind: 'number',
        label: 'Spread (pips)',
        help: 'Charged once per round trip (BID candles).',
        default: 1,
        min: 0,
        max: 1000,
        step: 0.1,
      },
      {
        path: ['evaluation', 'costs', 'commissionPips'],
        kind: 'number',
        label: 'Commission + slippage (pips)',
        help: 'Extra round-trip cost.',
        default: 0,
        min: 0,
        max: 1000,
        step: 0.1,
      },
      {
        path: ['evaluation', 'costs', 'pipSize'],
        kind: 'number',
        label: 'Pip size',
        help: 'Price units per pip; omitted = derived per symbol.',
        nullable: true,
        min: 0,
        minExclusive: true,
        step: 0.00001,
        derivedDefault: derivedPipSize,
      },
      {
        path: ['evaluation', 'baseline'],
        kind: 'enum',
        label: 'Baseline',
        help: 'The training event rate.',
        default: 'trainingEventRate',
        options: ['trainingEventRate'],
        locked: true,
      },
      {
        path: ['evaluation', 'primaryMetric'],
        kind: 'enum',
        label: 'Primary metric',
        help: 'Brier score (log loss reported alongside).',
        default: 'brier',
        options: ['brier'],
        locked: true,
      },
    ],
  },
];

export const ALL_FIELDS: readonly FieldSpec[] = STUDY_SECTIONS.flatMap((s) => s.fields);

/** Keys the engine reads in each object (anything else is refused by the engine and shown source-only here). */
export const KNOWN_KEYS = {
  root: [
    'schemaVersion',
    'name',
    'seed',
    'dataset',
    'features',
    'target',
    'learners',
    'validation',
    'evaluation',
    'ensembles',
    'eventStudies',
  ],
  dataset: [
    'symbol',
    'timeframe',
    'decisionClock',
    'fromUtc',
    'toExclusiveUtc',
    'warmupBars',
    'missing',
    'pooledSymbols',
    // W3 (edited in the Data tab): asserted source identity, declared context series, point-in-time side inputs.
    'source',
    'contextSeries',
    'sideInputs',
  ],
  // W3/W4 (edited in the Feature studio tab): metadata, frozen native features, ablation.
  features: ['sets', 'metadata', 'native', 'ablation'],
  target: [
    'type',
    'returnAtr',
    'entry',
    'atrPeriod',
    'profitAtr',
    'stopAtr',
    'horizonBars',
    'simultaneous',
    'timeout',
    // W4 (edited in the Feature studio tab's target editor).
    'taskType',
    'expression',
    'classMap',
    'side',
  ],
  learner: [
    'id',
    'type',
    'l2',
    'bags',
    'rounds',
    'maxDepth',
    'learningRate',
    'minLeaf',
    'search',
    // W5 learners and the fitted-on-fit-rows preprocessing.
    'alpha',
    'l1Ratio',
    'lookback',
    'channels',
    'kernelSize',
    'epochs',
    'patience',
    'inducing',
    'preprocess',
  ],
  search: ['mode', 'budget', 'space', 'innerFolds', 'seeds', 'eta', 'patience', 'minImprovement'],
  validation: [
    'type',
    'fitMonths',
    'calibrationMonths',
    'testMonths',
    'stepMonths',
    'purgeBars',
    'embargoBars',
    'holdoutFromUtc',
    'negativeControl',
  ],
  evaluation: [
    'baseline',
    'primaryMetric',
    'decisionThreshold',
    'maxTrials',
    'costs',
    // W3 cost scenarios (Data tab), W4 value threshold (target editor), W5 robustness (Models tab).
    'costScenarios',
    'valueThreshold',
    'robustness',
  ],
  // W3 cost model (Data tab): slippage, FX-converted commission, financing, recorded spread.
  costs: [
    'spreadPips',
    'pipSize',
    'commissionPips',
    'slippagePips',
    'commission',
    'financing',
    'spreadSource',
  ],
  // W5 stacking: method, inner folds, missing-member rule.
  ensemble: ['id', 'featureSet', 'members', 'weights', 'method', 'innerFolds', 'missingMember'],
  eventStudy: ['id', 'event', 'side', 'horizons', 'onset'],
} as const;

/** Learner parameter keys the engine maps (`StudyLearner`). */
export const LEARNER_PARAMS = [
  'l2',
  'bags',
  'rounds',
  'maxDepth',
  'learningRate',
  'minLeaf',
  // W5 (engine `LearnerParams.All`).
  'alpha',
  'l1Ratio',
  'lookback',
  'channels',
  'kernelSize',
  'epochs',
  'patience',
  'inducing',
] as const;

/** Parameters the engine takes as whole numbers (`LearnerParams.Integer`). */
export const INTEGER_LEARNER_PARAMS: readonly string[] = [
  'bags',
  'rounds',
  'maxDepth',
  'minLeaf',
  'lookback',
  'channels',
  'kernelSize',
  'epochs',
  'patience',
  'inducing',
];

/**
 * An OPTIONAL parameter has no default the engine applies when it is omitted (e.g. Gbm `patience`: absent = no early
 * stopping). The adapter catalogue marks them by a description starting with "Optional".
 */
export function isOptionalParam(p: { description: string }): boolean {
  return /^optional\b/i.test(p.description.trim());
}

const p = (
  name: string,
  type: 'number' | 'integer',
  def: number,
  min: number,
  max: number,
  description: string,
) => ({ name, type, default: def, min, max, description });

/**
 * The engine's available learner catalogue (`LearnerCatalog.All` = the available adapters of `StudyAdapterRegistry`,
 * version studio-learners/3) — used only until capabilities load; the capabilities answer replaces it.
 */
export const FALLBACK_LEARNERS: readonly LearnerSpec[] = [
  {
    type: 'Logistic',
    description: 'L2-regularised logistic regression (Newton/IRLS) on standardised features.',
    parameters: [
      p('l2', 'number', 1, 0, 1e6, 'L2 penalty on standardised weights (intercept unpenalised).'),
    ],
  },
  {
    type: 'BaggedLogistic',
    description: 'Average of logistic models fitted on seeded bootstrap resamples of the fit rows.',
    parameters: [
      p('l2', 'number', 1, 0, 1e6, 'L2 penalty per member.'),
      p('bags', 'integer', 10, 2, 100, 'Number of bootstrap members.'),
    ],
  },
  {
    type: 'Gbm',
    description:
      'Gradient-boosted depth-limited trees on log loss (histogram splits, 32 bins). With patience: early stopping on an inner chronological split of the fit rows.',
    parameters: [
      p('rounds', 'integer', 150, 1, 2000, 'Boosting rounds (the maximum when patience is set).'),
      p('maxDepth', 'integer', 4, 1, 8, 'Maximum tree depth.'),
      p('learningRate', 'number', 0.05, 0.001, 1, 'Shrinkage per round.'),
      p('minLeaf', 'integer', 20, 1, 10000, 'Minimum rows per leaf.'),
      p(
        'patience',
        'integer',
        20,
        1,
        500,
        'Optional: rounds without inner-validation improvement before stopping.',
      ),
    ],
  },
  {
    type: 'Ridge',
    description:
      'Ridge regression (closed form, standardised features, unpenalised intercept). The reference value-task learner; ranking fits it pointwise.',
    parameters: [
      p(
        'l2',
        'number',
        0.1,
        0,
        10000,
        'Ridge penalty on standardised weights (objective: mean squared error + l2·‖w‖²).',
      ),
    ],
  },
  {
    type: 'ElasticNet',
    description:
      'Elastic-net regression (cyclic coordinate descent) on standardised features. Regression; ranks pointwise.',
    parameters: [
      p('alpha', 'number', 0.01, 1e-6, 1e3, 'Overall penalty.'),
      p('l1Ratio', 'number', 0.5, 0.01, 1, 'Share of the penalty that is L1.'),
    ],
  },
  {
    type: 'GbmRegression',
    description:
      'Gradient-boosted trees on squared loss (histogram splits). Regression; ranks pointwise. Optional early stopping on an inner split.',
    parameters: [
      p('rounds', 'integer', 150, 1, 2000, 'Boosting rounds.'),
      p('maxDepth', 'integer', 3, 1, 8, 'Maximum tree depth.'),
      p('learningRate', 'number', 0.05, 0.001, 1, 'Shrinkage per round.'),
      p('minLeaf', 'integer', 20, 1, 10000, 'Minimum rows per leaf.'),
      p('patience', 'integer', 20, 1, 500, 'Optional: early-stopping patience on the inner split.'),
    ],
  },
  {
    type: 'PairwiseRank',
    description:
      'Pairwise ranking (linear RankNet): logistic on standardised feature differences of rows sharing a decision time.',
    parameters: [p('l2', 'number', 1, 0, 1e6, 'L2 penalty on the pairwise weights.')],
  },
  {
    type: 'TemporalConv',
    description:
      'Small causal temporal-convolution network over the last `lookback` feature rows. Adam, seeded, single-threaded; early stopping on an inner split. Not live-scorable.',
    parameters: [
      p(
        'lookback',
        'integer',
        16,
        2,
        64,
        'Bars of history per decision (window ends at the decision bar).',
      ),
      p('channels', 'integer', 8, 1, 16, 'Convolution channels.'),
      p('kernelSize', 'integer', 3, 1, 5, 'Kernel width in bars (≤ lookback).'),
      p('epochs', 'integer', 40, 1, 300, 'Maximum passes over the fit rows.'),
      p('learningRate', 'number', 0.005, 1e-5, 0.5, 'Adam step size.'),
      p('l2', 'number', 1e-4, 0, 10, 'L2 penalty on weights.'),
      p(
        'patience',
        'integer',
        8,
        1,
        100,
        'Epochs without inner-validation improvement before stopping.',
      ),
    ],
  },
  {
    type: 'PlatformBaggedLogistic',
    description:
      'The platform BaggedLogistic ensemble fitted on the fold’s fit rows only — no platform CV, split, pruning or calibration.',
    parameters: [
      p('bags', 'integer', 8, 2, 64, 'Ensemble learners (K).'),
      p('l2', 'number', 0.001, 0, 10, 'L2 penalty.'),
      p('learningRate', 'number', 0.01, 1e-5, 1, 'Adam step size.'),
      p('epochs', 'integer', 60, 1, 1000, 'Maximum epochs per learner.'),
      p('patience', 'integer', 8, 1, 200, 'Early-stopping patience on the inner validation tail.'),
    ],
  },
  {
    type: 'PlatformGbm',
    description:
      'The platform GBM boosting loop fitted on the fold’s fit rows only — no platform CV, split, EFB, pruning or calibration.',
    parameters: [
      p('rounds', 'integer', 100, 1, 2000, 'Boosting rounds.'),
      p('maxDepth', 'integer', 4, 1, 8, 'Maximum tree depth.'),
      p('learningRate', 'number', 0.05, 0.001, 1, 'Shrinkage per round.'),
      p('minLeaf', 'integer', 20, 1, 10000, 'Minimum rows per leaf.'),
      p('patience', 'integer', 10, 1, 500, 'Early-stopping patience on the inner validation tail.'),
    ],
  },
  {
    type: 'PlatformSvgp',
    description:
      'The platform sparse variational Gaussian process (ARD RBF, K-means++ inducing points) fitted on the fold’s fit rows only.',
    parameters: [
      p('inducing', 'integer', 32, 4, 256, 'Inducing points (capped at half the fit rows).'),
      p('epochs', 'integer', 60, 1, 500, 'ELBO epochs.'),
      p('patience', 'integer', 10, 1, 100, 'ELBO early-stopping patience.'),
    ],
  },
];

/** Search modes (engine `StudySearchExpander` grid/random; `AdaptiveSearch` halving/tpe). */
export const SEARCH_MODES = ['grid', 'random', 'halving', 'tpe'] as const;
export type SearchMode = (typeof SEARCH_MODES)[number];
export const isAdaptiveMode = (m: string): boolean => m === 'halving' || m === 'tpe';

/** Fitted-on-fit-rows preprocessing (engine `StudyPreprocessing.Validate`). */
export const PREPROCESS_IMPUTE = ['none', 'mean', 'median'] as const;
export const PREPROCESS_SCALE = ['none', 'standard', 'robust'] as const;

/** Stacking ensembles (engine `StudyStacking.Validate`). */
export const ENSEMBLE_METHODS = ['fixed', 'stacking'] as const;
export const MISSING_MEMBER_RULES = ['exclude', 'fail'] as const;

export const LIMITS = {
  featureSets: 4,
  featuresPerSet: 32,
  learners: 4,
  ensembles: 4,
  ensembleMembers: 8,
  eventStudies: 4,
  eventHorizons: 8,
  searchValues: 16,
  searchBudget: 32,
  pooledSymbols: 4,
  // W5 (engine `AdaptiveSearch`, `StudyStacking`, `StudyPreprocessing`, `StudyRobustnessRules`).
  adaptiveSearchBudgetMin: 2,
  adaptiveSearchBudget: 64,
  adaptiveSearchValues: 32,
  searchInnerFolds: 5,
  searchSeeds: 5,
  etaMin: 2,
  etaMax: 4,
  stackingInnerFoldsMin: 2,
  stackingInnerFoldsMax: 5,
  selectTopK: 32,
  costStressValues: 8,
  costStressMaxPips: 1000,
  entryDelays: 6,
  entryDelayMax: 50,
} as const;

/** Short identifier the engine accepts for a feature set name. */
export function isIdentifier(s: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/.test(s);
}

/** Checks a field value against its spec; returns a sentence, or null when acceptable. */
export function checkFieldValue(spec: FieldSpec, value: unknown): string | null {
  if (value === undefined || value === null) {
    if (spec.required) return `${spec.label} is required.`;
    return null;
  }
  switch (spec.kind) {
    case 'integer':
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value))
        return `${spec.label} must be a number.`;
      if (spec.kind === 'integer' && !Number.isInteger(value))
        return `${spec.label} must be a whole number.`;
      if (spec.min != null && (spec.minExclusive ? value <= spec.min : value < spec.min))
        return `${spec.label} must be ${spec.minExclusive ? 'above' : 'at least'} ${spec.min}.`;
      if (spec.max != null && (spec.maxExclusive ? value >= spec.max : value > spec.max))
        return `${spec.label} must be ${spec.maxExclusive ? 'below' : 'at most'} ${spec.max}.`;
      return null;
    }
    case 'string':
      if (typeof value !== 'string') return `${spec.label} must be text.`;
      if (spec.required && !value.trim()) return `${spec.label} is required.`;
      if (spec.max != null && value.length > spec.max)
        return `${spec.label} is at most ${spec.max} characters.`;
      return null;
    case 'enum':
      if (typeof value !== 'string' || (spec.options && !spec.options.includes(value)))
        return `${spec.label} must be one of ${spec.options?.join(', ')}.`;
      return null;
    case 'date':
      return typeof value === 'string' && isIsoDate(value)
        ? null
        : `${spec.label} must be a UTC date.`;
    case 'stringList':
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string'))
        return `${spec.label} must be a list of text.`;
      if (spec.maxItems != null && value.length > spec.maxItems)
        return `${spec.label} lists at most ${spec.maxItems}.`;
      return null;
  }
}

/** An ISO-8601 date or date-time the engine reads as UTC (`2024-01-01`, `2024-01-01T00:00:00Z`). */
export function isIsoDate(s: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,7})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(s) &&
    !Number.isNaN(
      Date.parse(s.length === 10 ? `${s}T00:00:00Z` : /Z|[+-]\d{2}:\d{2}$/.test(s) ? s : `${s}Z`),
    )
  );
}

/** The instant an ISO value names, read as UTC when it carries no offset (as the engine's study parser does). */
export function isoToUtcMillis(s: string): number {
  if (s.length === 10) return Date.parse(`${s}T00:00:00Z`);
  return Date.parse(/Z|[+-]\d{2}:\d{2}$/.test(s) ? s : `${s}Z`);
}

/** Canonical UTC form (`2024-01-01T00:00:00Z`) of a date the form produced. */
export function canonicalUtc(ms: number): string {
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}
