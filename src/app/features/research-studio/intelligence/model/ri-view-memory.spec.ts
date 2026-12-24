import { describe, expect, it } from 'vitest';

import {
  enumWords,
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

  it('months read short; enums read as words', () => {
    expect(monthShort('2024-01')).toBe('Jan 24');
    expect(monthShort('x')).toBe('x');
    expect(enumWords('OptimizationTrial')).toBe('Optimization trial');
    expect(enumWords(null)).toBe('—');
  });
});
