import { describe, expect, it } from 'vitest';

import {
  enumWords,
  evidenceCounts,
  identityKeyList,
  matchState,
  monthShort,
  numbersText,
  priorityText,
} from './ri-view-memory';

describe('ri-view-memory', () => {
  it('splits identity keys and drops duplicates', () => {
    expect(identityKeyList('study:7 run:41, study:7')).toEqual(['study:7', 'run:41']);
    expect(identityKeyList(['T19'])).toEqual(['T19']);
    expect(identityKeyList(null)).toEqual([]);
  });

  it('priority keeps its sign; missing is not sent', () => {
    expect(priorityText(-20)).toBe('−20');
    expect(priorityText(2)).toBe('+2');
    expect(priorityText(null)).toBe('—');
  });

  it('numbers say both parts', () => {
    expect(numbersText(2, 0)).toBe('2 verified · 0 suppressed');
  });

  it('contradictions are bad; text matches neutral', () => {
    expect(matchState('contradicts').tone).toBe('bad');
    expect(matchState('lexical').label).toBe('Text');
  });

  it('counts evidence states over the shown rows', () => {
    expect(
      evidenceCounts([
        { evidenceState: 'SupportedInScope' },
        { evidenceState: 'RejectedInScope' },
        { evidenceState: 'Exploratory' },
      ]),
    ).toEqual({ supported: 1, rejected: 1, inconclusive: 0, other: 1 });
  });

  it('months read short; enums read as words', () => {
    expect(monthShort('2024-01')).toBe('Jan 24');
    expect(monthShort('x')).toBe('x');
    expect(enumWords('OptimizationTrial')).toBe('Optimization trial');
    expect(enumWords(null)).toBe('—');
  });
});
