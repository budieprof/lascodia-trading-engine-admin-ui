import { describe, expect, it } from 'vitest';

import {
  exitState,
  modeWords,
  retrievalWords,
  runDuration,
  runState,
  topFivePct,
  variantWords,
} from './ri-view-benchmark';

describe('ri-view-benchmark — benchmark words', () => {
  it('reads enum names as words', () => {
    expect(variantWords('NoMatchControl')).toBe('No-match control');
    expect(variantWords('Unknown')).toBe('Unknown');
    expect(modeWords('Offline')).toBe('Offline (recorded)');
    expect(modeWords('realModel')).toBe('Real model (sealed)');
    expect(retrievalWords('MemorySearch')).toBe('Memory search (A2 baseline)');
    expect(runState('BudgetStopped').label).toBe('Stopped by budget');
  });

  it('a running run has no duration (never 0) and has not met its criteria yet', () => {
    expect(
      runDuration({ startedAtUtc: '2026-12-16T08:00:00Z', completedAtUtc: '2026-12-16T08:10:00Z' }),
    ).toBe('10 min 00 s');
    expect(runDuration({ startedAtUtc: '2026-12-16T08:00:00Z', completedAtUtc: null })).toBeNull();
    expect(exitState({ exitCriteriaMet: false, status: 'Running' }).tone).toBe('neutral');
    expect(exitState({ exitCriteriaMet: false, status: 'Completed' }).tone).toBe('warn');
    expect(exitState({ exitCriteriaMet: true, status: 'Completed' }).tone).toBe('ok');
  });

  it('a missing rate is not 0', () => {
    expect(topFivePct({ metrics: { topFiveRate: 0.9031 } })).toBe(90.3);
    expect(topFivePct({ metrics: {} })).toBeNull();
    expect(topFivePct({ metrics: null })).toBeNull();
  });
});
