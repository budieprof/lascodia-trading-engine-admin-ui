import { describe, expect, it } from 'vitest';

import { docValue } from './data-edits';
import {
  changeTargetType,
  classMapProblems,
  effectiveTask,
  familiesForTask,
  lintExpression,
  readTarget,
  readValueThreshold,
  sameTarget,
  setClassMap,
  setTaskType,
  setValueThreshold,
  targetForSave,
  valueThresholdProblems,
  withFamily,
  withTask,
  writeTarget,
} from './target-edits';
import type { TargetCatalog, TargetFamily } from '../types/data.types';

const fam = (
  type: string,
  taskTypes: string[],
  parameters: string[],
  defaultClassMap: Record<string, string> | null = null,
): TargetFamily => ({
  type,
  family: 'f',
  taskTypes,
  description: type,
  parameters,
  defaultClassMap,
});
const BARRIER = fam(
  'longBarrierFirst',
  ['binary'],
  ['atrPeriod', 'profitAtr', 'stopAtr', 'horizonBars'],
  { '0': 'stop', '1': 'profit' },
);
const VALUE = fam('longForwardReturnValue', ['regression'], ['atrPeriod', 'horizonBars']);
const CUSTOM = fam(
  'customExpression',
  ['binary', 'regression'],
  ['expression', 'horizonBars', 'atrPeriod', 'classMap', 'side'],
);
const RANK = fam('crossSectionalRank', ['ranking'], ['atrPeriod', 'horizonBars', 'side']);
const CATALOG: TargetCatalog = {
  taskTypes: ['binary', 'regression', 'ranking'],
  families: [BARRIER, VALUE, CUSTOM, RANK],
  binaryLearners: [],
  valueLearners: [],
  expressionIdentifiers: { close: 'c', atr: 'a', entry: 'e' },
  expressionFutureOperators: { fwd_close: 'k', fwd_first_up: 'k' },
  expressionFunctions: { abs: 1, max: 2 },
  sideInputKinds: [],
  sideInputFields: {},
  financingModes: [],
  featureTypes: [],
  notes: [],
};

const DOC = `{
  // target notes
  "target": { "type": "longBarrierFirst", "profitAtr": 2.0, "stopAtr": 1, "horizonBars": 24 },
  "evaluation": { "decisionThreshold": 0.6 }
}`;

describe('W4 target editor model', () => {
  it('reads the target and its effective task', () => {
    const t = readTarget(DOC);
    expect(t).toMatchObject({
      type: 'longBarrierFirst',
      profitAtr: 2,
      stopAtr: 1,
      horizonBars: 24,
      taskType: null,
    });
    expect(effectiveTask(t, BARRIER)).toBe('binary');
    expect(effectiveTask({ type: 'x' }, VALUE)).toBe('regression');
    expect(effectiveTask({ type: 'x', taskType: 'ranking' }, null)).toBe('ranking');
    expect(familiesForTask(CATALOG, 'regression').map((f) => f.type)).toEqual([
      'longForwardReturnValue',
      'customExpression',
    ]);
  });

  it('changes the family in the text and drops what it cannot take', () => {
    let t = changeTargetType(DOC, CUSTOM);
    expect(t).toContain('// target notes');
    expect(readTarget(t)).toMatchObject({
      type: 'customExpression',
      profitAtr: undefined,
      stopAtr: undefined,
      expression: 'fwd_close(1) > close',
    });
    t = setTaskType(t, 'regression', CUSTOM);
    t = setValueThreshold(t, 0.5);
    expect(readValueThreshold(t)).toBe(0.5);
    t = changeTargetType(t, BARRIER);
    expect(readTarget(t).taskType).toBe('binary');
    expect(docValue(t, ['evaluation', 'valueThreshold'])).toBeUndefined();
    t = setClassMap(t, { '0': 'stop', '1': 'profit' });
    expect(readTarget(t).classMap).toEqual({ '0': 'stop', '1': 'profit' });
    t = setTaskType(t, null, VALUE);
    expect(readTarget(t).classMap).toBeNull();
  });

  it('stages a target and writes it member by member', () => {
    let s = withFamily(readTarget(DOC), RANK);
    expect(s).toMatchObject({
      type: 'crossSectionalRank',
      profitAtr: null,
      stopAtr: null,
      side: 'long',
    });
    s = withTask(s, 'ranking', RANK);
    const out = writeTarget(DOC, s);
    expect(out).toContain('// target notes');
    expect(readTarget(out)).toMatchObject({
      type: 'crossSectionalRank',
      taskType: 'ranking',
      side: 'long',
      horizonBars: 24,
    });
    expect(docValue(out, ['target', 'profitAtr'])).toBeUndefined();
    expect(writeTarget(DOC, readTarget(DOC))).toBe(DOC); // unchanged target, unchanged bytes
    expect(targetForSave(s)).not.toHaveProperty('profitAtr');
    expect(sameTarget(readTarget(DOC), { ...readTarget(DOC), classMap: null })).toBe(true);
    expect(sameTarget(readTarget(DOC), s)).toBe(false);
  });

  it('checks class maps and value thresholds like the engine', () => {
    expect(classMapProblems({ '0': 'a', '1': 'a' }, 'binary').join(' ')).toContain('distinct');
    expect(classMapProblems({ '1': 'a' }, 'binary').join(' ')).toContain('exactly the keys');
    expect(classMapProblems({ '0': 'a', '1': 'b' }, 'regression').join(' ')).toContain(
      'binary tasks only',
    );
    expect(classMapProblems(null, 'binary')).toEqual([]);
    expect(valueThresholdProblems(0.2, 'binary').join(' ')).toContain('decisionThreshold');
    expect(valueThresholdProblems(5000, 'regression').join(' ')).toContain('±1000');
  });

  it('lints a custom expression against the catalogue: no feature reads, literal offsets within the horizon', () => {
    expect(lintExpression('', CATALOG, 24)[0].message).toContain('needs an expression');
    expect(lintExpression('fwd_close(3) - close > atr', CATALOG, 24)).toEqual([]);
    const h = lintExpression('fwd_close(30) > mom + foo', CATALOG, 24, ['mom'])
      .map((x) => x.message)
      .join(' ');
    expect(h).toContain("'mom' is a feature output");
    expect(h).toContain("'foo' is not a target-language name");
    expect(h).toContain('reads past the horizon');
    expect(
      lintExpression('fwd_close(k) > close', CATALOG, 24)
        .map((x) => x.message)
        .join(' '),
    ).toContain('literal number');
    expect(
      lintExpression('abs(close', CATALOG, 24)
        .map((x) => x.message)
        .join(' '),
    ).toContain('Unbalanced');
  });
});
