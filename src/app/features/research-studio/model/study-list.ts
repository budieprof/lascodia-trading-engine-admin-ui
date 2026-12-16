/**
 * The studies list's run figures (review fix 2026-12-16). The engine's `runCount` is every run the caller can see — every
 * kind and status (= `GET studies/{id}/runs`) — and `runCounts` breaks it down. The list used to go stale (it was read
 * once while runs were queued and finished elsewhere), so it now re-reads on a `researchStudioActivity` push, when the tab
 * becomes visible, and on a safety schedule while a study has a queued or running run. Pure: the spec drives it.
 */
import type { ResearchStudySummary } from '../research-studio.types';

/** "8 runs: 5 development, 1 final evaluation, 2 reproduction · 1 queued, 6 completed, 1 failed" (zeros left out). */
export function runCountsText(s: Pick<ResearchStudySummary, 'runCount' | 'runCounts'>): string {
  const n = s.runCount ?? 0;
  const head = `${n} run${n === 1 ? '' : 's'}`;
  const c = s.runCounts;
  if (!c) return `${head} (every kind and status)`;
  const part = (pairs: [number, string][]) =>
    pairs
      .filter(([v]) => v > 0)
      .map(([v, l]) => `${v} ${l}`)
      .join(', ');
  const kinds = part([
    [c.development, 'development'],
    [c.finalEvaluation, 'final evaluation'],
    [c.reproduction, 'reproduction'],
  ]);
  const states = part([
    [c.queued, 'queued'],
    [c.running, 'running'],
    [c.completed, 'completed'],
    [c.failed, 'failed'],
    [c.cancelled, 'cancelled'],
  ]);
  if (!kinds && !states) return head;
  return `${head}: ${[kinds, states].filter(Boolean).join(' · ')}`;
}

/** Whether a listed study still has work in flight (the list keeps a safety refresh while one does). */
export function studyHasActiveRuns(
  s: Pick<ResearchStudySummary, 'runCounts' | 'lastRunStatus'>,
): boolean {
  if (s.runCounts) return s.runCounts.queued + s.runCounts.running > 0;
  return s.lastRunStatus === 'Queued' || s.lastRunStatus === 'Running';
}

/** Activity kinds that change a list row (run counts, trials, revisions, last run, archive, rename). */
export function activityChangesStudiesList(kind: string): boolean {
  return /^(run|reproduction|study|revision|holdout|trial|share|quarantine)\./i.test(kind);
}
