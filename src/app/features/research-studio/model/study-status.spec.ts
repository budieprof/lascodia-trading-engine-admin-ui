import { describe, expect, it } from 'vitest';

import type { ResearchModelScore } from '../research-studio.types';
import { readQualityFlags, readScore, readScoreRecord } from './study-status';

const score = (x: Partial<ResearchModelScore>): ResearchModelScore => ({
  decisionTimeUtc: '2026-01-01T10:00:00Z',
  computedAtUtc: '2026-01-01T10:00:05Z',
  raw: 0.3,
  calibrated: 0.4,
  abstainReason: null,
  source: 'live',
  phase: 'Paper',
  label: null,
  netR: null,
  resolvedAtUtc: null,
  ...x,
});

describe('score quality (W6 engine flags replace the W7 inference)', () => {
  it('prefers the engine flags, most severe first', () => {
    const r = readScore(score({ qualityFlags: ['Late', 'FeatureNa'], calibrated: null }), 'H1');
    expect(r).toMatchObject({
      state: 'missingData',
      source: 'engine',
      flags: ['Late', 'FeatureNa'],
    });
    expect(r.detail).toMatch(/Also flagged: Late/);
    expect(readScore(score({ qualityFlags: ['ShortHistory'] }), 'H1').state).toBe('warmingUp');
    expect(readScore(score({ qualityFlags: ['BarGap'] }), 'H1')).toMatchObject({
      state: 'barGap',
      label: 'Bar gap',
    });
    expect(readScore(score({ qualityFlags: ['Late'] }), 'H1').state).toBe('stale');
  });

  it('an EMPTY flag list is the engine saying "no problem" — even with a late compute time', () => {
    const r = readScore(score({ qualityFlags: [], computedAtUtc: '2026-01-01T15:00:00Z' }), 'H1');
    expect(r).toMatchObject({ state: 'scored', source: 'engine', label: 'Scored' });
  });

  it('falls back to the W7 inference only without flags, and says so', () => {
    const r = readScore(score({ computedAtUtc: '2026-01-01T15:00:00Z' }), 'H1');
    expect(r).toMatchObject({ state: 'stale', source: 'inferred', label: 'Stale (inferred)' });
    expect(r.detail).toMatch(/no engine quality flags/);
    expect(readScore(score({}), 'H1').label).toBe('Scored (inferred)');
  });

  it('reads binding score records from flags only', () => {
    expect(
      readScoreRecord({ qualityFlags: [], calibrated: 0.7, abstainReason: null }),
    ).toMatchObject({
      state: 'scored',
      source: 'engine',
    });
    expect(
      readScoreRecord({ qualityFlags: ['FeatureNa'], calibrated: null, abstainReason: 'na input' })
        .detail,
    ).toMatch(/Engine: na input/);
    expect(
      readScoreRecord({ qualityFlags: [], calibrated: null, abstainReason: 'release unavailable' })
        .state,
    ).toBe('unavailable');
    expect(readQualityFlags(null, 0.5)).toBeNull();
    expect(readQualityFlags(['NewFlag'], 0.5)?.detail).toMatch(/Flags: NewFlag/);
  });
});
