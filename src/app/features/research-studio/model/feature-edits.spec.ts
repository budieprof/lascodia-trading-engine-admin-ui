import { describe, expect, it } from 'vitest';

import { docValue } from './data-edits';
import {
  ablationProblems,
  ablationVariants,
  invalidatesReuse,
  metaProblems,
  readAblation,
  readMetadata,
  setAblation,
  setMetaField,
  setsAndLearners,
} from './feature-edits';

const DOC = `{
  /* features below */
  "features": { "sets": { "control": ["mom"], "candidate": ["mom", "comp", "vol"] } },
  "learners": [ { "id": "lin", "type": "Logistic" }, { "id": "gbm", "type": "Gbm" } ]
}`;

describe('W4 feature metadata and ablation edits', () => {
  it('sets metadata fields and removes empty entries and the empty map', () => {
    let t = setMetaField(DOC, 'comp', 'unit', 'atr');
    t = setMetaField(t, 'comp', 'type', 'float');
    t = setMetaField(t, 'comp', 'dependsOn', ['mom']);
    expect(t).toContain('/* features below */');
    expect(readMetadata(t)['comp']).toMatchObject({
      unit: 'atr',
      type: 'float',
      dependsOn: ['mom'],
    });
    t = setMetaField(t, 'comp', 'unit', '');
    t = setMetaField(t, 'comp', 'type', null);
    t = setMetaField(t, 'comp', 'dependsOn', []);
    expect(docValue(t, ['features', 'metadata'])).toBeUndefined();
  });

  it('says which fields block reuse', () => {
    expect(invalidatesReuse('unit')).toBe(true);
    expect(invalidatesReuse('type')).toBe(true);
    expect(invalidatesReuse('description')).toBe(false);
  });

  it('checks metadata like the engine', () => {
    const p = metaProblems(
      {
        comp: {
          id: 'x',
          description: null,
          type: 'decimal',
          unit: 'a b',
          min: 2,
          max: 1,
          onViolation: 'drop',
          dependsOn: [],
          provenance: null,
        },
        ghost: {
          id: 'x',
          description: null,
          type: null,
          unit: null,
          min: null,
          max: null,
          onViolation: null,
          dependsOn: [],
          provenance: null,
        },
      },
      ['comp', 'mom'],
    );
    expect(p['comp'].join(' ')).toContain('type must be one of');
    expect(p['comp'].join(' ')).toContain('unit is a short token');
    expect(p['comp'].join(' ')).toContain('min must not exceed max');
    expect(p['comp'].join(' ')).toContain('report or exclude');
    expect(p['comp'].join(' ')).toContain('same stable id');
    expect(p['ghost'].join(' ')).toContain('not an output');
  });

  it('declares an ablation and lists its variants', () => {
    const sl = setsAndLearners(DOC);
    expect(sl.learners).toEqual(['lin', 'gbm']);
    let t = setAblation(DOC, { base: 'candidate', learners: ['gbm'] });
    expect(readAblation(t)).toEqual({ base: 'candidate', learners: ['gbm'] });
    expect(ablationVariants('candidate', sl.sets)).toEqual([
      'candidate-minus-mom',
      'candidate-minus-comp',
      'candidate-minus-vol',
    ]);
    t = setAblation(t, null);
    expect(readAblation(t)).toBeNull();
  });

  it('checks the ablation like the engine', () => {
    const sets = { control: ['mom'], candidate: ['mom', 'comp'], 'candidate-minus-mom': ['comp'] };
    expect(ablationProblems({ base: 'nope', learners: [] }, sets, ['lin']).join(' ')).toContain(
      'not a declared feature set',
    );
    expect(
      ablationProblems({ base: 'control', learners: null }, sets, ['lin']).join(' '),
    ).toContain('at least two features');
    const p = ablationProblems({ base: 'candidate', learners: ['x'] }, sets, ['lin']).join(' ');
    expect(p).toContain("'x' is not a declared learner");
    expect(p).toContain('collides');
  });
});
