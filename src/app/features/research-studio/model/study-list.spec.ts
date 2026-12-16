import { describe, expect, it } from 'vitest';

import { activityChangesStudiesList, runCountsText, studyHasActiveRuns } from './study-list';

const counts = {
  development: 5,
  finalEvaluation: 1,
  reproduction: 2,
  queued: 1,
  running: 0,
  completed: 6,
  failed: 1,
  cancelled: 0,
};

describe('studies list run figures (review fix 2026-12-16)', () => {
  it('breaks the run count down by kind and status, zeros left out', () => {
    expect(runCountsText({ runCount: 8, runCounts: counts })).toBe(
      '8 runs: 5 development, 1 final evaluation, 2 reproduction · 1 queued, 6 completed, 1 failed',
    );
    expect(runCountsText({ runCount: 1, runCounts: null })).toBe('1 run (every kind and status)');
    expect(
      runCountsText({
        runCount: 0,
        runCounts: {
          ...counts,
          development: 0,
          finalEvaluation: 0,
          reproduction: 0,
          queued: 0,
          completed: 0,
          failed: 0,
        },
      }),
    ).toBe('0 runs');
  });

  it('keeps refreshing while a study has queued or running runs', () => {
    expect(studyHasActiveRuns({ runCounts: counts, lastRunStatus: 'Completed' })).toBe(true);
    expect(
      studyHasActiveRuns({ runCounts: { ...counts, queued: 0 }, lastRunStatus: 'Running' }),
    ).toBe(false);
    // Old answers: the last run's status.
    expect(studyHasActiveRuns({ runCounts: undefined, lastRunStatus: 'Running' })).toBe(true);
    expect(studyHasActiveRuns({ runCounts: undefined, lastRunStatus: null })).toBe(false);
  });

  it('refreshes on run, reproduction and study activity only', () => {
    expect(activityChangesStudiesList('run.queued')).toBe(true);
    expect(activityChangesStudiesList('reproduction.completed')).toBe(true);
    expect(activityChangesStudiesList('study.archived')).toBe(true);
    expect(activityChangesStudiesList('data.decisionInspected')).toBe(false);
  });
});
