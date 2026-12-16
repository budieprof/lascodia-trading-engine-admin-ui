import { describe, expect, it } from 'vitest';

import { parseJsonSource } from './json-source';
import {
  IdRegistry,
  buildStudyModel,
  fieldByPath,
  nodeIdForDiagnostic,
  normalizeStudy,
  normalizedPlanJson,
  sourceOnlySnapshot,
} from './study-model';
import {
  addEnsemble,
  addEventStudy,
  addFeatureSet,
  addLearner,
  changeLearnerType,
  moveLearner,
  parseNumberList,
  parseStringList,
  removeEnsemble,
  removeFeatureSet,
  removeLearner,
  renameFeatureSet,
  renameLearner,
  setEnsembleField,
  setEventStudyField,
  setFeatureSetOutputs,
  setField,
  setLearnerParam,
  setLearnerSearch,
  uniqueId,
} from './study-edits';
import { ALL_FIELDS, STUDY_SECTIONS, checkFieldValue, isIsoDate } from './study-schema';

/** A hand-written study with comments, odd spacing, an unknown key, an advanced search and an unsupported shape. */
const STUDY = `{
  // Compression beyond momentum — hand written
  "schemaVersion": 1,
  "name": "Compression beyond momentum",
  "dataset": {
    "symbol": "EURUSD",
    "timeframe": "H1",
    "fromUtc": "2017-01-01T00:00:00Z",
    "toExclusiveUtc": "2025-01-01",
    "warmupBars": 250.0,
    "experimentalCalendar": { "session": "london", "dst": true } /* not in schema v1 */
  },
  "features": { "sets": { "control": ["momentum"], "candidate": ["momentum", "compression"] } },
  "target": { "type": "longBarrierFirst", "profitAtr": 2.00, "stopAtr": 1, "horizonBars": 24 },
  "learners": [
    { "id": "linear", "type": "BaggedLogistic" },
    {
      "id": "trees", "type": "Gbm", "rounds": 150, "maxDepth": 4,
      "search": { "mode": "random", "budget": 6, "space": { "maxDepth": [2, 3, 4], "learningRate": [0.03, 0.1] } }
    },
    { "id": "odd", "type": "Logistic", "l2": "strong" }
  ],
  "validation": { "holdoutFromUtc": "2024-01-01T00:00:00Z", "purgeBars": 24, "embargoBars": 24 },
  "evaluation": { "decisionThreshold": 0.6, "maxTrials": 8, "costs": { "spreadPips": 1.0 } },
  "eventStudies": [ { "id": "squeeze", "event": "compression", "side": "long", "horizons": [6, 24] } ],
  "futureBlock": [1, 2, 3]
}`;

const EDITED_SEQUENCE: ((t: string) => string)[] = [];

function model(text: string) {
  return buildStudyModel(text);
}

describe('buildStudyModel', () => {
  const m = model(STUDY);

  it('opens a parsable object document in the visual editor', () => {
    expect(m.visualAvailable).toBe(true);
    expect(m.error).toBeNull();
  });

  it('separates explicit values from inherited defaults', () => {
    const tf = fieldByPath(m, ['dataset', 'timeframe'])!;
    expect(tf).toMatchObject({ present: true, value: 'H1', effective: 'H1' });
    const seed = fieldByPath(m, ['seed'])!;
    expect(seed).toMatchObject({ present: false, value: undefined, effective: 1208 });
    const atr = fieldByPath(m, ['target', 'atrPeriod'])!;
    expect(atr.effective).toBe(14);
  });

  it('marks nodes it cannot represent as source-only, with their exact bytes', () => {
    const snap = sourceOnlySnapshot(m);
    expect(snap['source:dataset.experimentalCalendar']).toBe(
      '"experimentalCalendar": { "session": "london", "dst": true }',
    );
    expect(snap['source:futureBlock']).toBe('"futureBlock": [1, 2, 3]');
    const l2 = m.sourceOnly.find((n) => n.enginePath === '$.learners[2].l2');
    expect(l2?.text).toBe('"l2": "strong"');
    expect(l2?.line).toBe(21);
  });

  it('reads the search, the learner parameters and compatibility', () => {
    const trees = m.learners[1];
    expect(trees).toMatchObject({
      learnerId: 'trees',
      type: 'Gbm',
      params: { rounds: 150, maxDepth: 4 },
    });
    expect(trees.search).toEqual({
      mode: 'random',
      budget: 6,
      space: { maxDepth: [2, 3, 4], learningRate: [0.03, 0.1] },
    });
    const incompatible = model(STUDY.replace('"rounds": 150', '"rounds": 150, "l2": 2'));
    expect(incompatible.learners[1].incompatible).toEqual(['l2']);
  });

  it('cannot open a document that does not parse, and says where', () => {
    const bad = model('{ "name": "x", }}');
    expect(bad.visualAvailable).toBe(false);
    expect(bad.error).toMatchObject({ line: 1 });
    expect(model('[1]').error?.message).toMatch(/must be a JSON object/);
  });

  it('marks a duplicated key source-only and the field read-only', () => {
    const dup = model('{ "name": "a", "name": "b" }');
    expect(fieldByPath(dup, ['name'])!.representable).toBe(false);
    expect(dup.sourceOnly.map((n) => n.id)).toContain('source:name');
  });

  it('maps engine diagnostics onto node ids', () => {
    expect(nodeIdForDiagnostic(m, '$.target.horizonBars')).toBe('field:target.horizonBars');
    expect(nodeIdForDiagnostic(m, '$.learners[1].search.space.maxDepth')).toBe(m.learners[1].id);
    expect(nodeIdForDiagnostic(m, '$.features.sets.candidate')).toBe(m.featureSets[1].id);
    expect(nodeIdForDiagnostic(m, '$.learners[2].l2')).toBe(`source:${m.learners[2].id}.l2`);
  });
});

describe('stable node ids', () => {
  it('keeps ids through reorder, rename in place, insert and delete', () => {
    const a = model(STUDY);
    const ids = a.learners.map((l) => l.id);
    const moved = buildStudyModel(moveLearner(STUDY, 0, 1), a);
    expect(moved.learners.map((l) => l.learnerId)).toEqual(['trees', 'linear', 'odd']);
    expect(moved.learners.map((l) => l.id)).toEqual([ids[1], ids[0], ids[2]]);

    const renamed = buildStudyModel(renameLearner(STUDY, 0, 'logit', a), a);
    expect(renamed.learners[0]).toMatchObject({ learnerId: 'logit', id: ids[0] });

    const removed = buildStudyModel(removeLearner(STUDY, 0), a);
    expect(removed.learners.map((l) => l.id)).toEqual([ids[1], ids[2]]);

    const added = buildStudyModel(addLearner(STUDY, { id: 'new', type: 'Logistic' }), a);
    expect(added.learners.slice(0, 3).map((l) => l.id)).toEqual(ids);
    expect(ids).not.toContain(added.learners[3].id);
  });

  it('feature set ids survive a rename and a sibling removal', () => {
    const a = model(STUDY);
    const [c, k] = a.featureSets.map((s) => s.id);
    const renamed = buildStudyModel(renameFeatureSet(STUDY, 'candidate', 'withCompression', a), a);
    expect(renamed.featureSets.map((s) => [s.name, s.id])).toEqual([
      ['control', c],
      ['withCompression', k],
    ]);
    const removed = buildStudyModel(removeFeatureSet(STUDY, 'control'), a);
    expect(removed.featureSets.map((s) => s.id)).toEqual([k]);
  });

  it('the registry is immutable', () => {
    const r = IdRegistry.empty();
    const a = r.assign('learner', ['x']);
    const b = r.assign('learner', ['x']);
    expect(a.ids).toEqual(b.ids);
  });
});

describe('T02 editor equivalence: visual → source → visual', () => {
  it('a no-op visual pass (every field written back as it reads) leaves the text byte for byte', () => {
    const m = model(STUDY);
    let text = STUDY;
    for (const f of m.fields)
      if (f.representable && f.present) text = setField(text, f.spec, f.value);
    for (const s of m.featureSets)
      if (s.outputs) text = setFeatureSetOutputs(text, s.name, s.outputs);
    for (const l of m.learners) if (l.search) text = setLearnerSearch(text, l.index, l.search);
    expect(text).toBe(STUDY);
  });

  it('preserves the normalized plan of the edits and every advanced node across a long session', () => {
    const before = model(STUDY);
    const keep = sourceOnlySnapshot(before);
    const spec = (p: string) => ALL_FIELDS.find((f) => f.path.join('.') === p)!;
    const steps: ((t: string, m: ReturnType<typeof model>) => string)[] = [
      (t) => setField(t, spec('dataset.symbol'), 'GBPUSD'),
      (t) => setField(t, spec('dataset.timeframe'), 'H4'),
      (t) => setField(t, spec('dataset.toExclusiveUtc'), '2025-01-01T00:00:00Z'), // same instant: no change
      (t) => setField(t, spec('target.horizonBars'), 48),
      (t) => setField(t, spec('seed'), 7),
      (t) => setField(t, spec('validation.negativeControl'), 'shuffledLabels'),
      (t) => setField(t, spec('evaluation.costs.commissionPips'), 0.3),
      (t) => setField(t, spec('evaluation.costs.spreadPips'), undefined), // back to the default
      (t, m) => renameFeatureSet(t, 'candidate', 'withCompression', m),
      (t) => addFeatureSet(t, 'volOnly', ['compression']),
      (t) => setLearnerParam(t, 0, 'bags', 20),
      (t) => changeLearnerType(t, 0, 'Logistic').text, // drops bags
      (t) => setLearnerParam(t, 0, 'l2', 0.5),
      (t, m) => renameLearner(t, 0, 'logit', m),
      (t) =>
        addEnsemble(t, { id: 'blend', featureSet: 'withCompression', members: ['logit', 'trees'] }),
      (t) => setEnsembleField(t, 0, 'weights', [0.7, 0.3]),
      (t) => setEventStudyField(t, 0, 'horizons', [6, 24, 48]),
      (t) => addEventStudy(t, { id: 'second', event: 'momentum', side: 'short', horizons: [12] }),
      (t) => moveLearner(t, 1, -1),
    ];
    let text = STUDY;
    let m = before;
    for (const step of steps) {
      text = step(text, m);
      expect(parseJsonSource(text).error, 'every intermediate text parses').toBeNull();
      m = buildStudyModel(text, m);
    }
    EDITED_SEQUENCE.push(() => text);

    // Advanced nodes: byte for byte.
    const after = sourceOnlySnapshot(m);
    for (const [id, bytes] of Object.entries(keep)) {
      if (id.startsWith('source:learner')) continue; // learner ids are covered below by content
      expect(after[id], id).toBe(bytes);
    }
    expect(Object.values(after)).toContain('"l2": "strong"');
    // Comments survive.
    expect(text).toContain('// Compression beyond momentum — hand written');
    expect(text).toContain('/* not in schema v1 */');
    // Unedited spellings survive.
    expect(text).toContain('"warmupBars": 250.0');
    expect(text).toContain('"profitAtr": 2.00');

    // The normalized plan says exactly what the edits said.
    const plan = normalizeStudy(text)!;
    expect(plan['dataset']).toMatchObject({
      symbol: 'GBPUSD',
      timeframe: 'H4',
      toExclusiveUtc: '2025-01-01T00:00:00Z',
    });
    expect(plan['seed']).toBe(7);
    expect((plan['evaluation'] as { costs: unknown }).costs).toEqual({
      commissionPips: 0.3,
      spreadPips: 1,
    });
    expect((plan['features'] as { sets: unknown }).sets).toEqual({
      control: ['momentum'],
      volOnly: ['compression'],
      withCompression: ['momentum', 'compression'],
    });
    const learners = plan['learners'] as Record<string, unknown>[];
    expect(learners.map((l) => l['id'])).toEqual(['trees', 'logit', 'odd']);
    expect(learners[1]).toEqual({ id: 'logit', type: 'Logistic', l2: 0.5 });
    expect(plan['ensembles']).toEqual([
      {
        featureSet: 'withCompression',
        id: 'blend',
        members: ['logit', 'trees'],
        weights: [0.7, 0.3],
      },
    ]);

    // Source → visual again: the model reads back what the visual editor wrote.
    const reread = buildStudyModel(text, m);
    expect(normalizedPlanJson(reread.text)).toBe(normalizedPlanJson(text));
    expect(reread.learners.map((l) => l.id)).toEqual(m.learners.map((l) => l.id));
  });

  it('a source edit of an advanced node is kept by later visual edits', () => {
    const custom = STUDY.replace(
      '"futureBlock": [1, 2, 3]',
      '"futureBlock": [1, 2, 3, /* four */ 4]',
    );
    const out = setField(
      custom,
      ALL_FIELDS.find((f) => f.path.join('.') === 'target.stopAtr')!,
      1.5,
    );
    expect(out).toContain('"futureBlock": [1, 2, 3, /* four */ 4]');
  });

  it('normalization resolves defaults so differently written documents compare equal', () => {
    const sparse =
      '{"name":"x","dataset":{"symbol":"EURUSD","fromUtc":"2020-01-01","toExclusiveUtc":"2021-01-01"},"learners":[{"id":"a","type":"Gbm"}]}';
    const explicit = `{"name":"x","seed":1208,"schemaVersion":1,
      "dataset":{"symbol":"EURUSD","timeframe":"H1","fromUtc":"2020-01-01T00:00:00Z","toExclusiveUtc":"2021-01-01T00:00:00+00:00","warmupBars":250,"decisionClock":"confirmedClose","missing":"excludeAndReport"},
      "learners":[{"id":"a","type":"Gbm","rounds":150,"maxDepth":4,"learningRate":0.05,"minLeaf":20}]}`;
    expect(normalizedPlanJson(sparse)).toBe(normalizedPlanJson(explicit));
  });
});

describe('edits', () => {
  it('removing the last ensemble removes the list', () => {
    const t = addEnsemble(STUDY, { id: 'b', featureSet: 'control', members: ['linear', 'trees'] });
    expect(removeEnsemble(t, 0)).not.toContain('"ensembles"');
  });

  it('a search can be written, changed and removed field by field', () => {
    let t = setLearnerSearch(STUDY, 0, { mode: 'grid', budget: null, space: { l2: [0.1, 1] } });
    expect(buildStudyModel(t).learners[0].search).toEqual({
      mode: 'grid',
      budget: null,
      space: { l2: [0.1, 1] },
    });
    t = setLearnerSearch(t, 1, { mode: 'random', budget: 6, space: { maxDepth: [2, 3, 4] } });
    expect(buildStudyModel(t).learners[1].search!.space).toEqual({ maxDepth: [2, 3, 4] });
    t = setLearnerSearch(t, 0, null);
    expect(buildStudyModel(t).learners[0].search).toBeNull();
  });

  it('type change reports what it dropped', () => {
    const r = changeLearnerType(STUDY, 1, 'Logistic');
    expect(r.dropped).toEqual(['rounds', 'maxDepth', 'search maxDepth', 'search learningRate']);
  });

  it('locked and required fields are never removed', () => {
    const clock = ALL_FIELDS.find((f) => f.path.join('.') === 'dataset.decisionClock')!;
    expect(setField(STUDY, clock, 'other')).toBe(STUDY);
    const symbol = ALL_FIELDS.find((f) => f.path.join('.') === 'dataset.symbol')!;
    expect(setField(STUDY, symbol, undefined)).toBe(STUDY);
  });

  it('parses form lists and picks unique ids', () => {
    expect(parseNumberList('1, 2.5 3')).toEqual([1, 2.5, 3]);
    expect(parseNumberList('1, x')).toBeNull();
    expect(parseStringList(' EURUSD,\nGBPUSD ,, ')).toEqual(['EURUSD', 'GBPUSD']);
    expect(uniqueId('learner', ['learner', 'learner2'])).toBe('learner3');
  });
});

describe('schema checks', () => {
  it('checks ranges like the engine parser', () => {
    const stop = ALL_FIELDS.find((f) => f.path.join('.') === 'target.stopAtr')!;
    expect(checkFieldValue(stop, 0)).toMatch(/above 0/);
    expect(checkFieldValue(stop, 1)).toBeNull();
    const thr = ALL_FIELDS.find((f) => f.path.join('.') === 'evaluation.decisionThreshold')!;
    expect(checkFieldValue(thr, 1)).toMatch(/below 1/);
    const h = ALL_FIELDS.find((f) => f.path.join('.') === 'target.horizonBars')!;
    expect(checkFieldValue(h, 2.5)).toMatch(/whole/);
  });

  it('accepts the ISO dates the engine reads', () => {
    for (const ok of [
      '2024-01-01',
      '2024-01-01T00:00:00Z',
      '2024-01-01T10:30',
      '2024-01-01T00:00:00.000+00:00',
    ])
      expect(isIsoDate(ok), ok).toBe(true);
    for (const bad of ['2024/01/01', 'yesterday', '2024-13-45'])
      expect(isIsoDate(bad), bad).toBe(false);
  });

  it('every section field has a unique path', () => {
    const paths = STUDY_SECTIONS.flatMap((s) => s.fields.map((f) => f.path.join('.')));
    expect(new Set(paths).size).toBe(paths.length);
  });
});
