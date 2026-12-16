import { describe, expect, it } from 'vitest';

import { buildStudyModel, normalizeStudy, sourceOnlySnapshot } from './study-model';
import {
  changeLearnerType,
  clearLearnerPreprocess,
  setEnsembleField,
  setEnsembleMethod,
  setField,
  setLearnerParam,
  setLearnerPreprocess,
  setLearnerSearch,
  setRobustness,
} from './study-edits';
import { ALL_FIELDS, FALLBACK_LEARNERS, LEARNER_PARAMS, isOptionalParam } from './study-schema';
import {
  adapterRows,
  comparisonVerdict,
  divergenceSentence,
  divergenceStageIndex,
  filterAdapterRows,
  learnersForTask,
  paramsText,
  poolIsStale,
  preprocessProblems,
  preprocessSummary,
  proposalsByFold,
  reproductionState,
  robustnessProblems,
  searchCandidates,
  searchProblems,
  searchWithMode,
  stackingProblems,
  studyTaskType,
  admissionNoticeText,
  admissionRows,
  reproductionBadge,
  reproductionTickleOf,
  reproductionsAwaitVerdict,
  estimateVerdict,
  memoryBasisText,
  memoryRatio,
  resourceRows,
  admissionTimeBasis,
  perFitText,
  preflightEstimateText,
} from './models-logic';
import type {
  AdapterCapability,
  ResearchSearchSession,
  WorkerPoolCapabilities,
} from '../types/models.types';

/** A W5 study written by hand: comments, an adaptive search, preprocessing, stacking, robustness and expanding folds. */
const W5 = `{
  // W5 — hand written, every byte of it must survive the editors
  "schemaVersion": 1,
  "name": "W5 models",
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z" },
  "features": { "sets": { "control": ["momentum"], "candidate": ["momentum", "compression"] } },
  "target": { "type": "longBarrierFirst" },
  "learners": [
    { "id": "linear", "type": "BaggedLogistic", "preprocess": { "impute": "median", "scale": "robust" } },
    {
      "id": "trees", "type": "Gbm", "patience": 30,
      "search": { "mode": "halving", "budget": 16, "space": { "maxDepth": [2, 3, 4] }, "innerFolds": 3, "eta": 3 }
    },
    { "id": "tcn", "type": "TemporalConv", "lookback": 32, "kernelSize": 4 }
  ],
  "validation": { "type": "expanding" /* W5 */ },
  "evaluation": { "robustness": { "costStressPips": [0.5, 1] } },
  "ensembles": [ { "id": "stack", "featureSet": "candidate", "members": ["linear", "trees"], "method": "stacking", "innerFolds": 3 } ]
}`;

describe('W5 document model', () => {
  it('reads adaptive searches, preprocessing, new learner parameters and stacking without source-only nodes', () => {
    const m = buildStudyModel(W5);
    expect(m.sourceOnly).toEqual([]);
    expect(m.learners[0].preprocess).toEqual({
      impute: 'median',
      winsorize: null,
      scale: 'robust',
      selectTopK: null,
    });
    expect(m.learners[1].search).toEqual({
      mode: 'halving',
      budget: 16,
      space: { maxDepth: [2, 3, 4] },
      innerFolds: 3,
      seeds: null,
      eta: 3,
      patience: null,
      minImprovement: null,
    });
    expect(m.learners[1].params).toEqual({ patience: 30 });
    expect(m.learners[2].params).toEqual({ lookback: 32, kernelSize: 4 });
    expect(m.learners[2].incompatible).toEqual([]);
    expect(m.ensembles[0]).toMatchObject({
      method: 'stacking',
      innerFolds: 3,
      missingMember: null,
      weights: null,
    });
    const vt = m.fields.find((f) => f.path.join('.') === 'validation.type')!;
    expect(vt.value).toBe('expanding');
    expect(vt.spec.locked).toBeFalsy();
  });

  it('keeps an adaptive-only key on a grid search as source (the engine refuses it)', () => {
    const t = W5.replace('"mode": "halving"', '"mode": "grid"');
    const m = buildStudyModel(t);
    expect(m.learners[1].search).toBeNull();
    expect(m.learners[1].searchSourceOnly).toBe(true);
    expect(m.sourceOnly.map((n) => n.id)).toContain(`source:${m.learners[1].id}.search`);
  });

  it('keeps an unmodelled preprocessing shape byte for byte', () => {
    const t = W5.replace('"impute": "median"', '"impute": 3');
    const m = buildStudyModel(t);
    expect(m.learners[0].preprocessSourceOnly).toBe(true);
    expect(Object.values(sourceOnlySnapshot(m))[0]).toContain('"impute": 3');
  });

  it('normalization applies defaults but never an OPTIONAL parameter (Gbm patience absent = no early stopping)', () => {
    const doc = normalizeStudy(W5.replace('"patience": 30,', ''))!;
    const trees = (doc['learners'] as Record<string, unknown>[])[1];
    expect(trees['rounds']).toBe(150);
    expect(trees['patience']).toBeUndefined();
    const tcn = (doc['learners'] as Record<string, unknown>[])[2];
    expect(tcn['patience']).toBe(8); // TemporalConv patience is not optional
    expect(isOptionalParam({ description: 'Optional: rounds without improvement' })).toBe(true);
  });

  it('catalogue fallback lists every engine learner and every parameter it takes is a known key', () => {
    const types = FALLBACK_LEARNERS.map((l) => l.type);
    expect(types).toEqual([
      'Logistic',
      'BaggedLogistic',
      'Gbm',
      'Ridge',
      'ElasticNet',
      'GbmRegression',
      'PairwiseRank',
      'TemporalConv',
      'PlatformBaggedLogistic',
      'PlatformGbm',
      'PlatformSvgp',
    ]);
    for (const l of FALLBACK_LEARNERS)
      for (const p of l.parameters) expect(LEARNER_PARAMS as readonly string[]).toContain(p.name);
  });
});

describe('W5 edits are byte-preserving', () => {
  it('a long session of W5 edits keeps the comments and every untouched byte, and undoes cleanly', () => {
    let t = W5;
    t = setLearnerPreprocess(t, 0, 'winsorize', 0.01);
    t = setLearnerPreprocess(t, 0, 'selectTopK', 8);
    t = setLearnerSearch(t, 1, searchWithMode(buildStudyModel(t).learners[1].search!, 'tpe'));
    t = setEnsembleField(t, 0, 'missingMember', 'exclude');
    t = setRobustness(t, 'entryDelays', [1, 2]);
    t = setLearnerParam(t, 2, 'channels', 12);
    expect(t).toContain('// W5 — hand written, every byte of it must survive the editors');
    expect(t).toContain('/* W5 */');
    const m = buildStudyModel(t);
    expect(m.sourceOnly).toEqual([]);
    expect(m.learners[0].preprocess).toEqual({
      impute: 'median',
      winsorize: 0.01,
      scale: 'robust',
      selectTopK: 8,
    });
    // tpe drops eta (halving only), keeps inner folds, budget and space.
    expect(m.learners[1].search).toMatchObject({
      mode: 'tpe',
      budget: 16,
      innerFolds: 3,
      eta: null,
    });
    expect(t).not.toMatch(/"eta"/);
    expect(m.ensembles[0].missingMember).toBe('exclude');
    expect(m.learners[2].params.channels).toBe(12);
    // Reversing every edit restores the original bytes.
    let back = setLearnerParam(t, 2, 'channels', undefined);
    back = setRobustness(back, 'entryDelays', undefined);
    back = setEnsembleField(back, 0, 'missingMember', null);
    back = setLearnerSearch(back, 1, {
      mode: 'halving',
      budget: 16,
      space: { maxDepth: [2, 3, 4] },
      innerFolds: 3,
      eta: 3,
    });
    back = setLearnerPreprocess(back, 0, 'selectTopK', undefined);
    back = setLearnerPreprocess(back, 0, 'winsorize', undefined);
    expect(normalizeStudy(back)).toEqual(normalizeStudy(W5));
    expect(back).toContain('"impute": "median", "scale": "robust"');
  });

  it('grid ⇄ adaptive: adaptive keys are written only for halving / tpe', () => {
    const grid = setLearnerSearch(
      W5,
      1,
      searchWithMode(buildStudyModel(W5).learners[1].search!, 'grid'),
    );
    expect(grid).not.toMatch(/innerFolds": 3,? "eta/);
    const s = buildStudyModel(grid).learners[1].search!;
    expect(s.mode).toBe('grid');
    expect(s.innerFolds).toBeUndefined();
    expect(grid).not.toContain('"eta"');
  });

  it('preprocessing goes away with its last step; clear removes it', () => {
    let t = setLearnerPreprocess(W5, 0, 'impute', undefined);
    t = setLearnerPreprocess(t, 0, 'scale', undefined);
    expect(buildStudyModel(t).learners[0].preprocess).toBeNull();
    expect(t).not.toContain('"preprocess"');
    expect(buildStudyModel(clearLearnerPreprocess(W5, 0)).learners[0].preprocess).toBeNull();
    const fresh = setLearnerPreprocess(W5, 2, 'scale', 'standard');
    expect(buildStudyModel(fresh).learners[2].preprocess).toMatchObject({ scale: 'standard' });
  });

  it('stacking ⇄ fixed: weights go with stacking, innerFolds and missingMember with fixed', () => {
    const fixed = setEnsembleMethod(W5, 0, 'fixed');
    expect(buildStudyModel(fixed).ensembles[0]).toMatchObject({ method: null, innerFolds: null });
    const withWeights = setEnsembleField(fixed, 0, 'weights', [0.5, 0.5]);
    const stacked = setEnsembleMethod(withWeights, 0, 'stacking');
    expect(buildStudyModel(stacked).ensembles[0]).toMatchObject({
      method: 'stacking',
      weights: null,
    });
  });

  it('robustness: created under evaluation, removed with its last list', () => {
    const t = setRobustness(W5, 'costStressPips', undefined);
    expect(t).not.toContain('"robustness"');
    const again = setRobustness(t, 'entryDelays', [3]);
    expect(
      JSON.parse(again.replace(/\/\/.*\n/, '\n').replace(/\/\*.*?\*\//g, ''))['evaluation'][
        'robustness'
      ],
    ).toEqual({
      entryDelays: [3],
    });
  });

  it('the validation scheme is editable (rolling = the default, removed)', () => {
    const spec = ALL_FIELDS.find((f) => f.path.join('.') === 'validation.type')!;
    const rolling = setField(W5, spec, undefined);
    expect(buildStudyModel(rolling).fields.find((f) => f.spec === spec)!.effective).toBe('rolling');
    expect(setField(rolling, spec, 'expanding')).toContain('"type": "expanding"');
  });

  it('a type change drops the parameters and search dimensions the new learner does not take', () => {
    const r = changeLearnerType(W5, 2, 'ElasticNet');
    expect(r.dropped).toEqual(['lookback', 'kernelSize']);
  });
});

describe('W5 checks mirror the engine validators', () => {
  it('adaptive search', () => {
    const base = { mode: 'halving' as const, budget: 16, space: { maxDepth: [2, 3] } };
    expect(searchProblems(base)).toEqual([]);
    expect(searchProblems({ ...base, budget: 1 })[0]).toMatch(/2–64/);
    expect(searchProblems({ ...base, budget: 65 })[0]).toMatch(/2–64/);
    expect(searchProblems({ ...base, eta: 5 })[0]).toMatch(/halving only/);
    expect(searchProblems({ ...base, mode: 'tpe', eta: 3 })[0]).toMatch(/halving only/);
    expect(searchProblems({ ...base, mode: 'tpe', patience: 70 })[0]).toMatch(/tpe only/);
    expect(searchProblems({ ...base, innerFolds: 6 })[0]).toMatch(/Inner folds/);
    expect(searchProblems({ ...base, minImprovement: 2 })[0]).toMatch(/improvement/);
    expect(searchProblems({ mode: 'random', budget: null, space: { l2: [1] } })[0]).toMatch(
      /needs a budget/,
    );
    expect(searchProblems({ mode: 'grid', budget: 33, space: { l2: [1] } })[0]).toMatch(/1–32/);
    expect(searchProblems({ mode: 'grid', budget: null, space: { l2: [1, 1] } })[0]).toMatch(
      /twice/,
    );
  });

  it('mode changes keep what applies and clamp the budget', () => {
    const g = { mode: 'grid' as const, budget: null, space: { l2: [1, 2] } };
    expect(searchWithMode(g, 'halving')).toEqual({
      mode: 'halving',
      budget: 16,
      space: { l2: [1, 2] },
      innerFolds: null,
      seeds: null,
      minImprovement: null,
      eta: null,
      patience: null,
    });
    expect(searchWithMode({ ...g, budget: 50 }, 'tpe').budget).toBe(50);
    expect(
      searchWithMode({ mode: 'tpe', budget: 64, space: {}, patience: 4 }, 'random').budget,
    ).toBe(32);
    expect(searchCandidates(searchWithMode(g, 'tpe'))).toBe(1);
    expect(searchCandidates(g)).toBe(2);
    expect(searchCandidates({ mode: 'random', budget: 1, space: { l2: [1, 2, 3] } })).toBe(1);
  });

  it('preprocessing, stacking and robustness', () => {
    expect(
      preprocessProblems({ impute: 'zero', winsorize: 0.5, scale: 'minmax', selectTopK: 33 }),
    ).toHaveLength(4);
    expect(
      preprocessProblems({ impute: 'mean', winsorize: 0.05, scale: 'standard', selectTopK: 4 }),
    ).toEqual([]);
    expect(
      preprocessSummary({ impute: 'mean', winsorize: null, scale: 'none', selectTopK: 4 }),
    ).toBe('impute mean, top 4 features');
    expect(preprocessSummary(null)).toBe('none');
    expect(
      stackingProblems({ method: 'stacking', innerFolds: 6, missingMember: 'skip', weights: [1] }),
    ).toHaveLength(3);
    expect(
      stackingProblems({ method: null, innerFolds: 3, missingMember: null, weights: null })[0],
    ).toMatch(/stacking only/);
    expect(robustnessProblems('costStressPips', [0.5, 2000])).toMatch(/0–1000/);
    expect(robustnessProblems('entryDelays', [1, 2, 3, 4, 5, 6, 7])).toMatch(/1–6/);
    expect(robustnessProblems('entryDelays', [0])).toMatch(/1–50/);
    expect(robustnessProblems('costStressPips', [0, 1.5])).toBeNull();
  });
});

const ADAPTERS: AdapterCapability[] = [
  cap('Logistic', 'studio', ['binary'], true),
  cap('Ridge', 'studio', ['regression', 'ranking'], true),
  cap('PlatformTcn', 'platform', ['binary'], false, 'No fit primitive.'),
  cap('TemporalConv', 'studio', ['binary', 'regression'], true),
];

function cap(
  architecture: string,
  origin: string,
  taskTypes: string[],
  available: boolean,
  reason: string | null = null,
): AdapterCapability {
  return {
    architecture,
    origin,
    estimatorName: `${architecture}.Fit`,
    version: 'studio-learners/3',
    description: architecture,
    taskTypes,
    inputShape: 'tabular[features]',
    maxWidth: 32,
    requiresSequence: false,
    maxLookback: null,
    parameters: [],
    resources: {
      device: 'cpu',
      timeComplexity: 'O(n)',
      memoryComplexity: 'O(d)',
      recommendedMaxFitRows: 1000,
      deterministic: true,
    },
    seedSupport: true,
    serialization: 'json',
    liveScoring: true,
    available,
    unavailableReason: reason,
  };
}

describe('catalogue vs the live worker pool', () => {
  const now = Date.parse('2026-12-16T10:00:00Z');
  const pool: WorkerPoolCapabilities = {
    liveWorkers: 2,
    newestReportUtc: '2026-12-16T09:58:00Z',
    staleAfterSeconds: 900,
    adapters: [
      {
        architecture: 'Logistic',
        available: true,
        workersAvailable: 2,
        workersReporting: 2,
        catalogVersions: ['studio-learners/3'],
        unavailableReason: null,
      },
      {
        architecture: 'Ridge',
        available: false,
        workersAvailable: 0,
        workersReporting: 2,
        catalogVersions: ['studio-learners/3'],
        unavailableReason: 'probe failed',
      },
    ],
    notes: [],
  };

  it('separates what the catalogue says from what the pool can run', () => {
    const rows = adapterRows(ADAPTERS, pool);
    expect(rows.map((r) => r.status)).toEqual([
      'runnable',
      'poolRefuses',
      'unavailable',
      'catalogueOnly',
    ]);
    expect(rows[1].note).toBe('probe failed');
    expect(rows[2].note).toBe('No fit primitive.');
    expect(adapterRows(ADAPTERS, { ...pool, liveWorkers: 0 })[0].status).toBe('poolUnknown');
    expect(adapterRows(ADAPTERS, null)[0].status).toBe('poolUnknown');
    expect(poolIsStale(pool, now)).toBe(false);
    expect(poolIsStale(pool, now + 20 * 60_000)).toBe(true);
    expect(poolIsStale(null, now)).toBe(true);
  });

  it('filters by task and origin; learners for a task', () => {
    const rows = adapterRows(ADAPTERS, pool);
    expect(filterAdapterRows(rows, 'regression', '').map((r) => r.adapter.architecture)).toEqual([
      'Ridge',
      'TemporalConv',
    ]);
    expect(filterAdapterRows(rows, '', 'platform').map((r) => r.adapter.architecture)).toEqual([
      'PlatformTcn',
    ]);
    const learners = FALLBACK_LEARNERS.filter((l) =>
      ['Logistic', 'Ridge', 'TemporalConv'].includes(l.type),
    );
    expect(learnersForTask(learners, ADAPTERS, 'ranking').map((l) => l.type)).toEqual(['Ridge']);
    expect(learnersForTask(learners, null, 'ranking')).toHaveLength(3);
  });

  it('the study task: declared, else implied by the target', () => {
    expect(studyTaskType({ target: { taskType: 'ranking' } })).toBe('ranking');
    expect(studyTaskType({ target: { type: 'longForwardReturnValue' } })).toBe('regression');
    expect(studyTaskType({ target: { type: 'crossSectionalRank' } })).toBe('ranking');
    expect(studyTaskType({ target: { type: 'longBarrierFirst' } })).toBe('binary');
    expect(studyTaskType(null)).toBe('binary');
  });
});

describe('run insights wording', () => {
  it('groups proposals per fold with failures and the winner', () => {
    const s = {
      history: [
        {
          fold: 1,
          sequence: 2,
          rung: 0,
          parametersJson: '{"l2":1}',
          resourceShare: 1,
          score: 0.2,
          status: 'scored',
          error: null,
          elapsedMs: 5,
          isWinner: true,
        },
        {
          fold: 0,
          sequence: 1,
          rung: 0,
          parametersJson: '{"l2":0.1}',
          resourceShare: 0.5,
          score: null,
          status: 'failed',
          error: 'singular',
          elapsedMs: 3,
          isWinner: false,
        },
        {
          fold: 0,
          sequence: 2,
          rung: 1,
          parametersJson: '{"l2":1}',
          resourceShare: 1,
          score: 0.3,
          status: 'scored',
          error: null,
          elapsedMs: 4,
          isWinner: true,
        },
      ],
    } as ResearchSearchSession;
    const g = proposalsByFold(s);
    expect(g.map((f) => [f.fold, f.proposals.length, f.failed, f.winner?.sequence])).toEqual([
      [0, 2, 1, 2],
      [1, 1, 0, 2],
    ]);
    expect(paramsText('{"l2":0.1,"bags":10}')).toBe('l2 0.1, bags 10');
    expect(paramsText('not json')).toBe('not json');
    expect(paramsText(null)).toBe('—');
  });

  it('reproduction states and the first divergence', () => {
    expect(reproductionState({ status: 'Matched', report: null } as never)).toBe('matched');
    expect(reproductionState({ status: '', report: { status: 'Diverged' } } as never)).toBe(
      'diverged',
    );
    expect(reproductionState({ status: 'Queued', report: null } as never)).toBe('pending');
    const d = {
      stage: 'predictions',
      trialKey: 'candidate/trees',
      fold: 2,
      symbol: 'EURUSD',
      decisionTimeUtc: '2022-03-01T10:00:00Z',
      expected: '0.61',
      actual: '0.62',
      detail: 'calibrated differs',
    };
    expect(divergenceSentence(d)).toBe(
      'First divergence at the predictions stage (trial candidate/trees, fold 3, EURUSD, decision 2022-03-01 10:00Z): expected 0.61, got 0.62.',
    );
    expect(divergenceStageIndex('predictions')).toBe(4);
    expect(divergenceStageIndex('dataset')).toBe(1);
    expect(divergenceStageIndex('fold')).toBe(3);
    expect(divergenceStageIndex(null)).toBe(-1);
  });

  it('significance verdicts read the Brier delta as candidate − control', () => {
    const c = {
      learnerId: 'l',
      controlSet: 'a',
      candidateSet: 'b',
      rows: 10,
      pValue: 0.01,
      holmAdjustedP: 0.02,
      adjustedCiLow: null,
      adjustedCiHigh: null,
    };
    expect(
      comparisonVerdict({ ...c, pooledDelta: -0.01, significantAfterAdjustment: true }),
    ).toMatch(/better/);
    expect(
      comparisonVerdict({ ...c, pooledDelta: 0.01, significantAfterAdjustment: true }),
    ).toMatch(/worse/);
    expect(
      comparisonVerdict({ ...c, pooledDelta: -0.01, significantAfterAdjustment: false }),
    ).toMatch(/no difference/);
    expect(comparisonVerdict({ ...c, pooledDelta: null, significantAfterAdjustment: false })).toBe(
      'not estimable',
    );
  });
});

describe('run admission and resource use (W10/W11c)', () => {
  const admission = {
    outerFits: 12,
    candidates: 4,
    folds: 3,
    estimatedBars: 60000,
    featureColumns: 2,
    estimatedSeconds: 120,
    estimatedMemoryMb: 512,
    basis: 'organisation p90',
    secondsPerFitObserved: 9.5,
    samplesObserved: 6,
    queuedAhead: 1,
    estimatedAtUtc: '2026-12-16T09:00:00Z',
  };
  const usage = {
    outcome: 'completed',
    attempt: 1,
    worker: 'w1',
    slot: 2,
    slotLimit: 5,
    runningTrainingAtClaim: 1,
    queueWaitSeconds: 4,
    wallSeconds: 300,
    cpuSeconds: 280,
    allocatedMb: 900,
    peakWorkingSetMb: 2048,
    fitsExecuted: 12,
    fitsReused: 0,
    estimatedSeconds: 120,
    actualOverEstimate: 2.5,
    estimatedMemoryMb: 512,
    cancellationMilliseconds: null,
    traceId: 'abc',
    finishedAtUtc: '2026-12-16T09:06:00Z',
  };

  it('tabulates the estimate and the measured use', () => {
    const a = admissionRows(admission);
    expect(a.find((r) => r.label === 'Estimated time')!.value).toBe('2.0 min');
    expect(a.find((r) => r.label === 'Time basis')!.value).toBe(
      'organisation p90 — 9.5 s per fit net of the 6.0 s per-run overhead, over 6 past run(s) of the organisation (estimate = 6.0 s + 12 fit(s) × 9.5 s)',
    );
    // Re-review B7: times in the execution panel are UTC through the studio formatter, not raw ISO.
    expect(a.find((r) => r.label === 'Estimated at')!.value).toBe('16 Dec 2026, 09:00:00 UTC');
    expect(resourceRows(usage).find((r) => r.label === 'Finished at')!.value).toBe(
      '16 Dec 2026, 09:06:00 UTC',
    );
    const u = resourceRows(usage);
    expect(u.find((r) => r.label === 'Peak memory')!.value).toBe('2.00 GB');
    expect(u.find((r) => r.label === 'Actual ÷ estimate (time)')!.value).toMatch(/^2\.50×/);
    // Old answers (no memory figures): memory's ratio is derived from the peak and the stored estimate.
    expect(u.find((r) => r.label === 'Actual ÷ estimate (memory)')!.value).toBe(
      '4.00× (2.00 GB of 512 MB)',
    );
    expect(a.find((r) => r.label === 'Memory basis')!.value).toMatch(/not recorded/);
    expect(u.find((r) => r.label === 'Compute slot')!.value).toContain('2 of 5');
    expect(admissionRows(null)).toEqual([]);
    expect(resourceRows(undefined)).toEqual([]);
  });

  it('words the estimate against what was used', () => {
    expect(estimateVerdict(admission, usage)).toMatch(/2.5× its estimate/);
    expect(estimateVerdict(admission, null)).toMatch(/recorded when the run finishes/);
    expect(estimateVerdict(null, null)).toMatch(/predates W10/);
    expect(estimateVerdict(admission, { ...usage, actualOverEstimate: 0.3 })).toMatch(
      /much faster/,
    );
  });
});

describe('seconds per fit (re-review B7: "0.00 s per fit" vs the plan’s 0.5 s)', () => {
  it('never rounds a small figure away, and uses one format everywhere', () => {
    expect(perFitText(0.5)).toBe('0.5 s');
    expect(perFitText(0.0042)).toBe('0.0042 s');
    expect(perFitText(0.0004)).toBe('< 0.001 s');
    expect(perFitText(0)).toBe('≈ 0 s');
    expect(perFitText(9.5)).toBe('9.5 s');
    expect(perFitText(null)).toBe('—');
  });

  it('the admission’s net-of-overhead figure and the plan’s gross figure reconcile through the overhead', () => {
    // A study of 12 fits that each take ~0.4 ms: the engine admits it at 5 s overhead + 12 × 0.0004 s, while this
    // study's runs took ~6 s of wall time = 0.5 s per fit including the overhead.
    const text = admissionTimeBasis({
      outerFits: 12,
      candidates: 4,
      folds: 3,
      estimatedBars: 12000,
      featureColumns: 2,
      estimatedSeconds: 5,
      estimatedMemoryMb: 400,
      basis: 'p90 of 3 completed runs',
      secondsPerFitObserved: 0.0004,
      samplesObserved: 3,
      queuedAhead: 0,
      estimatedAtUtc: '2026-12-16T09:00:00Z',
    });
    expect(text).toContain('< 0.001 s per fit net of the 5.0 s per-run overhead');
    expect(text).not.toContain('0.00 s');
    expect(preflightEstimateText({ estimatedSeconds: 6, estimatedSecondsPerFit: 0.5 })).toBe(
      "about 6 s (0.5 s per fit including the run's overhead, from this study's recent runs; reused fits are faster)",
    );
    expect(preflightEstimateText({ estimatedSeconds: null, estimatedSecondsPerFit: null })).toMatch(
      /no estimate yet/,
    );
  });
});

describe('memory admission (review fix 2026-12-16)', () => {
  const base = {
    outerFits: 12,
    candidates: 4,
    folds: 3,
    estimatedBars: 60000,
    featureColumns: 2,
    estimatedSeconds: 120,
    estimatedMemoryMb: 1100,
    basis: 'prior',
    secondsPerFitObserved: null,
    samplesObserved: 0,
    queuedAhead: 0,
    estimatedAtUtc: '2026-12-16T09:00:00Z',
  };

  it('names the memory basis: measured history or the prior, with its terms and samples', () => {
    expect(
      memoryBasisText({
        ...base,
        memoryBasis: 'p90 of 5 completed runs',
        memoryBaselineMb: 820,
        memoryMbPerMillionCells: 300,
        memoryCells: 1_000_000,
        memorySamplesObserved: 5,
      }),
    ).toBe(
      'p90 of 5 completed runs (history: measured peaks) — baseline 820 MB + 300 MB per million cells × 1.00 M cells',
    );
    expect(memoryBasisText({ ...base, memoryBasis: 'prior', memorySamplesObserved: 2 })).toMatch(
      /^prior \(only 2 completed run\(s\) measured; 3 are needed\)/,
    );
    expect(memoryBasisText({ ...base, memoryBasis: 'prior' })).toMatch(/no completed run/);
    expect(memoryBasisText(base)).toBeNull();
  });

  it('reports memory actual ÷ estimate from the engine, else derived; the verdict covers both', () => {
    const usage = {
      outcome: 'completed',
      attempt: 1,
      worker: 'w1',
      slot: 1,
      slotLimit: 2,
      runningTrainingAtClaim: 0,
      queueWaitSeconds: 1,
      wallSeconds: 60,
      cpuSeconds: 50,
      allocatedMb: 400,
      peakWorkingSetMb: 1320,
      fitsExecuted: 12,
      fitsReused: 0,
      estimatedSeconds: 120,
      actualOverEstimate: 0.5,
      estimatedMemoryMb: 1100,
      cancellationMilliseconds: null,
      traceId: 't',
      finishedAtUtc: '2026-12-16T09:06:00Z',
      workingSetAtStartMb: 790,
      memoryActualOverEstimate: 1.2,
    };
    expect(memoryRatio(usage)).toBe(1.2);
    expect(memoryRatio({ ...usage, memoryActualOverEstimate: null })).toBeCloseTo(1.2);
    expect(
      memoryRatio({ ...usage, memoryActualOverEstimate: null, estimatedMemoryMb: null }),
    ).toBeNull();
    const rows = resourceRows(usage);
    expect(rows.find((r) => r.label === 'Working set at start')!.value).toMatch(/^790 MB/);
    expect(rows.find((r) => r.label === 'Actual ÷ estimate (memory)')!.value).toBe(
      '1.20× (1.29 GB of 1.07 GB)',
    );
    expect(estimateVerdict(base, usage)).toMatch(
      /Took 0\.50× its estimate\. Peak memory was 1\.20× its memory estimate \(above it/,
    );
  });

  it('adds memory to the admission notice', () => {
    expect(
      admissionNoticeText('Run queued: 4 candidates × 3 folds (estimated 7s, 0 queued ahead)', {
        ...base,
        memoryBasis: 'prior',
      }),
    ).toBe(
      'Run queued: 4 candidates × 3 folds (estimated 7s, 0 queued ahead) · estimated memory 1.07 GB (prior (no completed run of this organisation measured yet); time: prior)',
    );
    expect(admissionNoticeText('Run queued.', null)).toBe('Run queued.');
  });
});

describe('W11a attempts and resource use', () => {
  it('says an expired run has no resource use and names the attempt the figures belong to', async () => {
    const { estimateVerdict, attemptUsageNote } = await import('./models-logic');
    expect(estimateVerdict(null, null, 'expired')).toMatch(/expired/);
    expect(attemptUsageNote({ attemptCount: 1, attemptsLost: 0, usageAttempt: 1 })).toBeNull();
    const note = attemptUsageNote({
      attemptCount: 3,
      attemptsLost: 2,
      allAttemptsWallSeconds: 95.5,
      usageAttempt: 3,
    });
    expect(note).toContain("attempt 3's");
    expect(note).toContain('2 lost');
    expect(note).toContain('95.5 s');
    expect(attemptUsageNote({ attemptCount: 2, attemptsLost: 2, usageAttempt: null })).toMatch(
      /No attempt finished/,
    );
  });
});

describe('reproduction verdict, live (review fix 2026-12-16)', () => {
  const entry = (over: Record<string, unknown>) =>
    ({
      id: 3,
      sourceRunId: 41,
      reproductionRunId: 44,
      status: 'Matched',
      firstDivergenceStage: null,
      sourceWorkerId: null,
      replayWorkerId: null,
      sameWorkerProcess: false,
      createdAtUtc: '2026-12-16T11:00:00Z',
      report: null,
      ...over,
    }) as never;

  it('reads a researchStudioReproduction push as a tickle', () => {
    expect(
      reproductionTickleOf({
        reproductionRunId: 44,
        sourceRunId: 41,
        status: 'Matched',
        summary: 's',
      }),
    ).toEqual({ reproductionRunId: 44, sourceRunId: 41, status: 'Matched', summary: 's' });
    expect(reproductionTickleOf({ status: 'Matched' })).toBeNull();
    expect(reproductionTickleOf(null)).toBeNull();
    expect(reproductionTickleOf({ sourceRunId: -1, reproductionRunId: 0 })).toBeNull();
  });

  it('awaits a verdict while an entry is pending or a queued reproduction is not listed', () => {
    expect(reproductionsAwaitVerdict([entry({})], null)).toBe(false);
    expect(reproductionsAwaitVerdict([entry({ id: 0, status: 'Pending' })], null)).toBe(true);
    expect(reproductionsAwaitVerdict([entry({ id: 0, status: 'NotProduced' })], null)).toBe(false);
    expect(reproductionsAwaitVerdict([], 44)).toBe(true);
    expect(reproductionsAwaitVerdict([entry({})], 44)).toBe(false);
  });

  it('badges pending, not produced and verdicts', () => {
    expect(
      reproductionBadge(entry({ id: 0, status: 'Pending', reproductionRunState: 'Running' })),
    ).toBe('Pending — run running');
    expect(reproductionBadge(entry({ id: 0, status: 'NotProduced' }))).toBe('Not produced');
    expect(reproductionBadge(entry({ status: 'Diverged' }))).toBe('Diverged');
  });
});
