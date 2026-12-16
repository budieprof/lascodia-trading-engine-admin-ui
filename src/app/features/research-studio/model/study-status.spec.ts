import { describe, expect, it } from 'vitest';

import type { ResearchModelScore } from '../research-studio.types';
import {
  readQualityFlags,
  readScore,
  readScoreRecord,
  releaseStageChipNeeded,
} from './study-status';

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
  qualityFlags: [],
  ...x,
});

describe('score quality (engine flags only)', () => {
  it('prefers the engine flags, most severe first', () => {
    const r = readScore(score({ qualityFlags: ['Late', 'FeatureNa'], calibrated: null }));
    expect(r).toMatchObject({
      state: 'missingData',
      source: 'engine',
      flags: ['Late', 'FeatureNa'],
    });
    expect(r.detail).toMatch(/Also flagged: Late/);
    expect(readScore(score({ qualityFlags: ['ShortHistory'] })).state).toBe('warmingUp');
    expect(readScore(score({ qualityFlags: ['BarGap'] }))).toMatchObject({
      state: 'barGap',
      label: 'Bar gap',
    });
    expect(readScore(score({ qualityFlags: ['Late'] })).state).toBe('stale');
  });

  it('an EMPTY flag list is the engine saying "no problem" — even with a late compute time', () => {
    const r = readScore(score({ qualityFlags: [], computedAtUtc: '2026-01-01T15:00:00Z' }));
    expect(r).toMatchObject({ state: 'scored', source: 'engine', label: 'Scored' });
  });

  it('never infers from timings or reason text (W11c: release scores carry the engine flags)', () => {
    const r = readScore(score({ computedAtUtc: '2026-01-01T15:00:00Z' }));
    expect(r).toMatchObject({ state: 'scored', source: 'engine', label: 'Scored' });
    expect(readScore(score({ abstainReason: 'a feature is na', calibrated: null })).state).toBe(
      'unavailable',
    );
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
    expect(readQualityFlags(null, 0.5).state).toBe('scored');
    expect(readQualityFlags(['NewFlag'], 0.5)?.detail).toMatch(/Flags: NewFlag/);
  });
});

describe('release status and stage chip (re-review B7: "Shadow Shadow")', () => {
  it('shows the chip only when it says something the status does not', () => {
    expect(releaseStageChipNeeded('Shadow')).toBe(false);
    expect(releaseStageChipNeeded('Paper')).toBe(false);
    expect(releaseStageChipNeeded('Building')).toBe(true);
    expect(releaseStageChipNeeded('Validated')).toBe(true);
    expect(releaseStageChipNeeded('Released')).toBe(true);
    expect(releaseStageChipNeeded('Withdrawn')).toBe(true);
  });
});
