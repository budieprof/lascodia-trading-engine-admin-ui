import { describe, expect, it } from 'vitest';

import {
  riBoundaryCrossed,
  riBoundaryStopped,
  riMethodDecisionDetail,
  riScorecard,
} from '../testing/ri-fixtures-method';
import {
  armProbabilities,
  boundaryRows,
  boundaryStrategyNote,
  boundaryVerdict,
  decisionsByKind,
  followUpSplit,
  missingReasons,
  pct,
  registerBody,
  registerProblems,
  rowsOf,
  scoreText,
  skillTone,
  usedBands,
  words,
} from './ri-method';

describe('RI-11 method learning model', () => {
  it('a Missing / Ineligible score is named with its reason, never 0', () => {
    const [scored, missing] = riMethodDecisionDetail().scores;
    expect(scoreText(scored)).toBe('Brier 0.0900');
    expect(scoreText(missing)).toBe('missing — operational end — never 0');
    expect(scoreText({ status: 'Ineligible', brier: null, reason: '' })).toBe(
      'ineligible — no reason recorded',
    );
  });

  it('skill tone: positive beats the base rate', () => {
    expect(skillTone(0.1)).toBe('ok');
    expect(skillTone(-0.1)).toBe('bad');
    expect(skillTone(0)).toBe('warn');
    expect(skillTone(null)).toBe('muted');
  });

  it('calibration bands: empty bands dropped, in band order; missing reasons most frequent first', () => {
    const f = riScorecard().forecasts[0];
    expect(usedBands(f).map((b) => b.band)).toEqual([2, 7]);
    expect(missingReasons(f)).toEqual([
      { reason: 'operational end (RI-10 stop)', count: 3 },
      { reason: 'forecast never given', count: 1 },
    ]);
    expect(usedBands({ calibration: [] })).toEqual([]);
  });

  it('decisions by kind drop zero kinds; follow-ups keep Missing apart', () => {
    expect(decisionsByKind(riScorecard())).toEqual([
      { kind: 'Funded', count: 24 },
      { kind: 'Deferred', count: 10 },
      { kind: 'Rejected', count: 6 },
    ]);
    const split = followUpSplit(riMethodDecisionDetail().followUps);
    expect(split.observed.map((f) => f.kind)).toEqual(['FirstEvidence']);
    expect(split.missing[0].reason).toContain('RI-10 stop #8');
  });

  it('free-form documents and logged arm probabilities', () => {
    expect(rowsOf({ a: 'x', b: { c: 1 } })).toEqual([
      { key: 'a', value: 'x' },
      { key: 'b', value: '{"c":1}' },
    ]);
    expect(rowsOf(null)).toEqual([]);
    expect(armProbabilities({ Incumbent: 0.3333, Challenger: 'x' })).toEqual([
      { arm: 'Incumbent', p: 0.3333 },
    ]);
    expect(words('StoppedForHarm')).toBe('stopped for harm');
    expect(pct(null)).toBe('—');
  });

  it('the register form mirrors the engine validator', () => {
    expect(registerProblems({ key: '', freshEvidenceAfterUtc: '' })).toEqual([]);
    expect(registerProblems({ key: 'Bad Key', freshEvidenceAfterUtc: '' })).toEqual([
      'key: lower-case letters, digits and hyphens (≤ 64).',
    ]);
    expect(registerProblems({ key: 'a'.repeat(65), freshEvidenceAfterUtc: '' })).toHaveLength(1);
    expect(registerProblems({ key: 'retry-1', freshEvidenceAfterUtc: 'nope' })).toEqual([
      'Fresh evidence after: a date and time (UTC).',
    ]);
    expect(registerBody({ key: ' retry-1 ', freshEvidenceAfterUtc: '2026-12-20T10:00' })).toEqual({
      key: 'retry-1',
      freshEvidenceAfterUtc: '2026-12-20T10:00:00.000Z',
    });
    expect(registerBody({ key: '', freshEvidenceAfterUtc: '' })).toEqual({
      key: null,
      freshEvidenceAfterUtc: null,
    });
  });
});

describe('RI-12 decision boundary model', () => {
  it('the six rechecks in order: the failed premise flagged, the ones after it not reached', () => {
    const rows = boundaryRows(riBoundaryStopped());
    expect(rows.map((r) => [r.name, r.state])).toEqual([
      ['eligibility', 'passed'],
      ['evidence', 'passed'],
      ['objections', 'failed'],
      ['budget', 'not reached'],
      ['permissions', 'not reached'],
      ['risk', 'not reached'],
    ]);
    expect(rows.find((r) => r.stopped)?.name).toBe('objections');
    expect(boundaryRows(riBoundaryCrossed()).every((r) => r.state === 'passed')).toBe(true);
  });

  it('the stop check is failed even when the engine list is short; unknown names are kept after the six', () => {
    const rows = boundaryRows({
      checks: [{ name: 'authority-fence', passed: false, detail: 'lock kept changing' }],
      stopCheck: 'budget',
    });
    expect(rows.find((r) => r.name === 'budget')).toMatchObject({ state: 'failed', stopped: true });
    expect(rows[rows.length - 1]).toMatchObject({ name: 'authority-fence', state: 'failed' });
    expect(
      boundaryRows({ checks: 'garbled', stopCheck: null }).every((r) => r.state === 'not reached'),
    ).toBe(true);
  });

  it('verdicts', () => {
    expect(boundaryVerdict(riBoundaryCrossed())).toContain('ran once');
    expect(boundaryVerdict(riBoundaryStopped())).toBe(
      'Stopped at objections: a blocking critique was raised after the confirmation — nothing irreversible ran.',
    );
    expect(boundaryVerdict({ outcome: 'Replayed', stopCheck: null, reason: null })).toContain(
      'answered from the record',
    );
  });
});

describe('boundary strategy note', () => {
  it('only a Crossed handoff created the Paused draft; anything else claims no state', () => {
    expect(boundaryStrategyNote({ boundary: 'Handoff', outcome: 'Crossed', strategyId: 5 })).toBe(
      'created as a Paused draft by this handoff',
    );
    expect(
      boundaryStrategyNote({ boundary: 'Handoff', outcome: 'Stopped', strategyId: 5 }),
    ).toBeNull();
    expect(
      boundaryStrategyNote({ boundary: 'Handoff', outcome: 'Replayed', strategyId: 5 }),
    ).toBeNull();
    expect(
      boundaryStrategyNote({ boundary: 'Confirmation', outcome: 'Crossed', strategyId: 5 }),
    ).toBeNull();
    expect(
      boundaryStrategyNote({ boundary: 'Handoff', outcome: 'Crossed', strategyId: null }),
    ).toBeNull();
  });

  it('pct shows a fraction as a percentage and missing as missing', () => {
    expect(pct(0.8333)).toBe('83.3 %');
    expect(pct(null)).toBe('—');
  });
});
