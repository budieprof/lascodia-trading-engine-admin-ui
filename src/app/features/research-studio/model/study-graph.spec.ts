import { describe, expect, it } from 'vitest';

import type { ResearchStudyTrial } from '../research-studio.types';
import { buildStudyModel } from './study-model';
import {
  buildStudyGraph,
  connectionsOf,
  featureSetRemovalBlock,
  learnerRemovalBlock,
  memberLearner,
  moveFocus,
  newEnsembleProblems,
  trialExampleRows,
} from './study-graph';

const DOC = `{
  // the comment stays
  "schemaVersion": 1,
  "name": "G",
  "dataset": {
    "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z",
    "pooledSymbols": ["GBPUSD"],
    "contextSeries": [{ "id": "dxy", "symbol": "USDX", "timeframe": "H4", "maxAgeMinutes": 300 }],
    "sideInputs": [{ "id": "cpi", "kind": "economic", "country": "US", "field": "CPI", "maxAgeMinutes": 1440 }]
  },
  "features": { "sets": { "control": ["m"], "candidate": ["m", "c"] } },
  "target": { "type": "longBarrierFirst", "horizonBars": 24 },
  "learners": [
    { "id": "trees", "type": "Gbm", "search": { "mode": "grid", "space": { "rounds": [100, 200] } } },
    { "id": "linear", "type": "BaggedLogistic", "preprocess": { "scale": "standard" } },
    { "id": "tpe", "type": "Gbm", "search": { "mode": "tpe", "budget": 8, "space": { "rounds": [50, 300] } } }
  ],
  "ensembles": [{ "id": "blend", "featureSet": "candidate", "members": ["trees.1", "linear"] }],
  "evaluation": { "decisionThreshold": 0.55, "costScenarios": [{ "id": "wide", "spreadPips": 3 }] },
  "experimentalCalendar": { "session": "london" }
}`;

describe('study graph (plan §1 editable graph)', () => {
  const model = buildStudyModel(DOC);
  const graph = buildStudyGraph(model, {
    folds: [
      { index: 0, fitStartUtc: 'a', calibrationStartUtc: 'b', testStartUtc: 'c', testEndUtc: 'd' },
      { index: 1, fitStartUtc: 'a', calibrationStartUtc: 'b', testStartUtc: 'c', testEndUtc: 'd' },
    ],
    candidates: 6,
    outerFits: 12,
    baselineFits: 2,
    calibrationFits: 12,
    developmentCutoffUtc: '2024-01-01T00:00:00Z',
    loadFromUtc: '2016-12-01T00:00:00Z',
    stages: {
      dataset: 'd',
      features: 'f',
      target: 't',
      validation: 'v',
      learners: 'l',
      evaluation: 'e',
    },
  })!;
  const byLabel = (l: string) => graph.nodes.find((n) => n.label === l)!;

  it('lays the pipeline out in columns with the model’s stable node ids', () => {
    expect(byLabel('Dataset EURUSD H1').column).toBe(0);
    expect(byLabel('Dataset EURUSD H1').detail).toContain('pooled with GBPUSD');
    expect(byLabel('Context dxy').column).toBe(0);
    expect(byLabel('Side input cpi').detail).toContain('economic');
    const fs = model.featureSets.find((f) => f.name === 'candidate')!;
    expect(byLabel('Feature set candidate').id).toBe(fs.id);
    expect(byLabel('Learner trees').id).toBe(model.learners[0].id);
    expect(byLabel('Learner trees').badges).toContain('grid ×2');
    expect(byLabel('Learner tpe').badges).toContain('tpe search');
    expect(byLabel('Learner linear').badges).toContain('preprocess');
    expect(byLabel('Ensemble blend').column).toBe(4);
    expect(byLabel('Validation rolling').detail).toContain('2 folds');
    expect(byLabel('Evaluation').badges).toContain('1 cost scenario');
  });

  it('counts candidates as feature sets × learners (grid variants, adaptive search as one)', () => {
    // trees: 2 variants × 2 sets, linear: 1 × 2, tpe: 1 × 2
    expect(graph.candidates).toBe(8);
  });

  it('draws candidate, ensemble-member and context edges', () => {
    const trees = byLabel('Learner trees');
    const blend = byLabel('Ensemble blend');
    expect(
      graph.edges.filter((e) => e.to === trees.id && e.label.startsWith('candidate')),
    ).toHaveLength(2);
    expect(
      graph.edges.some(
        (e) => e.from === trees.id && e.to === blend.id && e.label === 'member trees.1',
      ),
    ).toBe(true);
    expect(
      graph.edges.some(
        (e) => e.from === byLabel('Context dxy').id && e.to === byLabel('Dataset EURUSD H1').id,
      ),
    ).toBe(true);
    const c = connectionsOf(graph, blend.id);
    expect(c.into.join(' ')).toContain('Learner linear');
    expect(c.out.join(' ')).toContain('Validation');
  });

  it('shows a source-only node dashed, opened at its source line', () => {
    const so = graph.nodes.find((n) => n.kind === 'sourceOnly')!;
    expect(so.sourceOnly).toBe(true);
    expect(so.label).toContain('experimentalCalendar');
    expect(so.open).toEqual({
      kind: 'source',
      line: DOC.split('\n').findIndex((l) => l.includes('experimentalCalendar')) + 1,
    });
  });

  it('opens forms by node id, data inputs in the Data tab', () => {
    expect(byLabel('Learner trees').open).toEqual({ kind: 'form', node: model.learners[0].id });
    expect(byLabel('Context dxy').open).toEqual({ kind: 'tab', tab: 'data' });
    expect(byLabel('Validation rolling').open).toEqual({
      kind: 'form',
      node: 'section:validation',
    });
  });

  it('moves keyboard focus within and across columns', () => {
    const trees = byLabel('Learner trees');
    expect(moveFocus(graph, trees.id, 'ArrowDown')).toBe(byLabel('Learner linear').id);
    expect(moveFocus(graph, trees.id, 'ArrowUp')).toBeNull();
    expect(moveFocus(graph, trees.id, 'ArrowRight')).toBe(byLabel('Ensemble blend').id);
    expect(moveFocus(graph, trees.id, 'ArrowLeft')).toBe(byLabel('Target longBarrierFirst').id);
    expect(moveFocus(graph, trees.id, 'Home')).toBe(graph.nodes[0].id);
    expect(moveFocus(graph, trees.id, 'x')).toBeNull();
  });

  it('refuses removals that would break the study, and checks a new ensemble', () => {
    expect(learnerRemovalBlock(model, 'trees')).toMatch(/blend/);
    expect(learnerRemovalBlock(model, 'tpe')).toBeNull();
    expect(featureSetRemovalBlock(model, 'candidate')).toMatch(/blend/);
    expect(featureSetRemovalBlock(model, 'control')).toBeNull();
    expect(newEnsembleProblems(model, ['trees'], 'control')).toContain(
      'Select at least two learners for an ensemble.',
    );
    expect(newEnsembleProblems(model, ['trees', 'tpe'], 'control')).toEqual([]);
    expect(newEnsembleProblems(model, ['trees', 'tpe'], 'nope')).toContain(
      'Choose the feature set the ensemble blends on.',
    );
    expect(memberLearner('trees.3', ['trees'])).toBe('trees');
    expect(memberLearner('ghost', ['trees'])).toBeNull();
  });

  it('is null when the document does not parse', () => {
    expect(buildStudyGraph(buildStudyModel('{ "name": '))).toBeNull();
  });

  it('lists a model’s training examples per fold with exclusions', () => {
    const trial = {
      key: 'candidate/trees',
      metrics: {
        folds: [
          {
            window: {
              index: 0,
              fitStartUtc: '2017-01-01T00:00:00Z',
              calibrationStartUtc: '2019-07-01T00:00:00Z',
              testStartUtc: '2020-01-01T00:00:00Z',
              testEndUtc: '2020-07-01T00:00:00Z',
            },
            fitRows: 100,
            calibrationRows: 40,
            testRows: 4,
            exclusions: {
              fitPurged: 24,
              calibrationPurged: 0,
              calibrationEmbargoed: 24,
              testEmbargoed: 0,
              unlabelled: 3,
            },
            trainingEventRate: 0.36,
          },
        ],
      },
    } as unknown as ResearchStudyTrial;
    const [r] = trialExampleRows(trial);
    expect(r).toMatchObject({
      fold: 0,
      fitRows: 100,
      calibrationRows: 40,
      testRows: 4,
      eventRate: '36.0%',
    });
    expect(r.excluded).toBe('fit purged 24 · cal embargo 24 · unlabelled 3');
    expect(trialExampleRows({ key: 'x', metrics: null } as unknown as ResearchStudyTrial)).toEqual(
      [],
    );
  });
});
