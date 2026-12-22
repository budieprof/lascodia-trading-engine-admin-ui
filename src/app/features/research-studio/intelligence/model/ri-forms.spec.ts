import { describe, expect, it } from 'vitest';

import type { CreateRegistrationRequest, DeclareExposureRequest } from '../types/ri.types';
import {
  exposureProblems,
  lines,
  parseDesign,
  questionProblems,
  registrationProblems,
  tokens,
  utcOf,
} from './ri-forms';

const REG: CreateRegistrationRequest = {
  hypothesis: 'Compression predicts direction',
  family: 'direction:intraday',
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromUtc: '2024-01-01T00:00:00.000Z',
  toUtc: '2024-02-01T00:00:00.000Z',
  purpose: 'Development',
  plannedTrials: 20,
};

const EXP: DeclareExposureRequest = {
  producerKey: 'notebook:alice/eurusd',
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromUtc: '2024-01-01T00:00:00.000Z',
  toUtc: '2024-01-01T00:00:00.000Z',
  family: 'direction:intraday',
  trialCount: 0,
  outcomesVisible: false,
  purpose: 'Monitoring',
};

describe('registration (mirror of CreateResearchTrialRegistrationCommandValidator)', () => {
  it('accepts a complete plan; refuses each broken field with the engine’s words', () => {
    expect(registrationProblems(REG)).toEqual([]);
    expect(registrationProblems({ ...REG, hypothesis: ' ' })).toContain('State the hypothesis.');
    expect(registrationProblems({ ...REG, family: 'momentum' })[0]).toMatch(/^family is one of/);
    expect(registrationProblems({ ...REG, timeframe: 'H2' })).toContain('timeframe is M1…MN1.');
    expect(registrationProblems({ ...REG, timeframe: 'MN1' })).toEqual([]);
    expect(registrationProblems({ ...REG, toUtc: REG.fromUtc })).toContain(
      'toUtc must be after fromUtc.',
    );
    expect(registrationProblems({ ...REG, purpose: 'Monitoring' as never })).toContain(
      'purpose is Development or Confirmation.',
    );
    expect(registrationProblems({ ...REG, plannedTrials: 0 })).toHaveLength(1);
    expect(registrationProblems({ ...REG, plannedTrials: 1.5 })).toHaveLength(1);
    expect(registrationProblems({ ...REG, idempotencyKey: 'k'.repeat(101) })).toHaveLength(1);
  });

  it('design is an optional JSON object', () => {
    expect(parseDesign('')).toEqual({ value: null, error: null });
    expect(parseDesign('{"folds":5}')).toEqual({ value: { folds: 5 }, error: null });
    expect(parseDesign('[1]').error).toBe('design is a JSON object.');
    expect(parseDesign('{').error).toBe('design is not valid JSON.');
  });
});

describe('exposure (mirror of DeclareResearchExposureCommandValidator)', () => {
  it('accepts a zero-trial monitoring look over one instant; refuses each broken field', () => {
    expect(exposureProblems(EXP)).toEqual([]);
    expect(exposureProblems({ ...EXP, producerKey: 'has space' })[0]).toMatch(/producerKey/);
    expect(exposureProblems({ ...EXP, toUtc: '2023-12-31T00:00:00.000Z' })).toContain(
      'toUtc must not be before fromUtc.',
    );
    expect(exposureProblems({ ...EXP, family: 'x' })).toContain('Unknown outcome family.');
    expect(exposureProblems({ ...EXP, trialCount: -1 })).toHaveLength(1);
    expect(exposureProblems({ ...EXP, linkedRunKind: 'backtest' })).toContain(
      'linkedRunId is required with linkedRunKind.',
    );
    expect(exposureProblems({ ...EXP, linkedRunKind: 'backtest', linkedRunId: 4 })).toEqual([]);
    expect(exposureProblems({ ...EXP, purpose: 'Other' as never })).toHaveLength(1);
  });
});

describe('question (mirror of CreateResearchQuestionCommandValidator)', () => {
  const Q = { title: 'T', decision: 'D', priority: 0 };
  it('title, decision, priority, explanations, keys and the decision rule', () => {
    expect(questionProblems(Q)).toEqual([]);
    expect(questionProblems({ ...Q, title: '' })).toContain('Give the question a title.');
    expect(questionProblems({ ...Q, decision: '' })).toContain(
      'Say which decision the question serves.',
    );
    expect(questionProblems({ ...Q, priority: 101 })).toHaveLength(1);
    expect(questionProblems({ ...Q, competingExplanations: Array(21).fill('x') })).toHaveLength(1);
    expect(questionProblems({ ...Q, identityKeys: Array(51).fill('k') })).toHaveLength(1);
    expect(
      questionProblems({
        ...Q,
        decisionRule: { criteria: [{ label: 'brier', op: '>=', threshold: 0 }], combine: 'all' },
      }),
    ).toEqual([]);
    for (const bad of [
      { criteria: [], combine: 'all' as const },
      { criteria: [{ label: 'x', op: '!=', threshold: 1 }], combine: 'all' as const },
      { criteria: [{ label: ' ', op: '>=', threshold: 1 }], combine: 'any' as const },
      { criteria: [{ label: 'x', op: '>=', threshold: NaN }], combine: 'any' as const },
    ])
      expect(questionProblems({ ...Q, decisionRule: bad })[0], JSON.stringify(bad)).toMatch(
        /decision rule/,
      );
  });

  it('lines, tokens and UTC parsing', () => {
    expect(lines(' a \n\n b ')).toEqual(['a', 'b']);
    expect(tokens('study:7, T19  EURUSD/H1')).toEqual(['study:7', 'T19', 'EURUSD/H1']);
    expect(utcOf('2024-01-02')).toBe('2024-01-02T00:00:00.000Z');
    expect(utcOf('2024-01-02T10:30')).toBe('2024-01-02T10:30:00.000Z');
    expect(utcOf('')).toBeNull();
    expect(utcOf('nope')).toBeNull();
  });
});
