/**
 * Runs and the draft (plan §5): a queued run always executes its frozen revision, so when the draft changes
 * while a run executes the editor says so and offers compare, cancel or run the new revision — it never cancels
 * expensive work because someone typed. And the comparison panel keeps the previous result visible while a new
 * run executes (plan §1), then pairs both by candidate key.
 */
import type { ResearchStudyRun, ResearchStudyTrial, StageHashes } from '../research-studio.types';
import { isTerminal } from '../research-studio.logic';
import { engineUtcMs } from './studio-format';

export const STAGE_ORDER: readonly (keyof StageHashes)[] = [
  'dataset',
  'features',
  'target',
  'validation',
  'learners',
  'evaluation',
];

/** Stages that differ between two stage-hash sets (empty = the same study). */
export function changedStages(
  a: StageHashes | null | undefined,
  b: StageHashes | null | undefined,
): (keyof StageHashes)[] {
  if (!a || !b) return [];
  return STAGE_ORDER.filter((s) => a[s] !== b[s]);
}

/** Only the evaluation stage changed: replay and reports recompute, no fits (plan §5 table). */
export function needsFits(stages: readonly (keyof StageHashes)[]): boolean {
  return stages.some((s) => s !== 'evaluation');
}

export interface DraftVsRun {
  run: ResearchStudyRun;
  /** True when the draft (document or program) differs from what the run executes. */
  changed: boolean;
  /** Changed stages (from the engine's stage hashes; empty when only presentation changed or not known yet). */
  stages: (keyof StageHashes)[];
  /** The text differs but every stage hash is equal (comments, formatting, presentation only). */
  presentationOnly: boolean;
}

export function draftVsRun(
  run: ResearchStudyRun,
  runContent: { studyJson: string; featureSource: string; stages: StageHashes | null } | null,
  draft: { studyJson: string; featureSource: string; stages: StageHashes | null },
): DraftVsRun | null {
  if (!runContent) return null;
  const textChanged =
    runContent.studyJson !== draft.studyJson || runContent.featureSource !== draft.featureSource;
  const stages = changedStages(runContent.stages, draft.stages);
  return {
    run,
    changed: textChanged,
    stages,
    presentationOnly: textChanged && stages.length === 0 && !!runContent.stages && !!draft.stages,
  };
}

/**
 * The result to keep on screen while `active` executes: the pinned run when set, else the newest completed run
 * of the same kind that is not the active one.
 */
export function baselineRun(
  runs: readonly ResearchStudyRun[],
  active: ResearchStudyRun | null,
  pinnedRunId: number | null,
): ResearchStudyRun | null {
  if (pinnedRunId != null) {
    const pinned = runs.find((r) => r.id === pinnedRunId);
    if (pinned) return pinned;
  }
  return (
    runs.find(
      (r) => r.status === 'Completed' && r.id !== active?.id && (!active || r.kind === active.kind),
    ) ?? null
  );
}

export interface TrialDelta {
  key: string;
  baseline: ResearchStudyTrial | null;
  current: ResearchStudyTrial | null;
  brierDelta: number | null;
  skillDelta: number | null;
  aucDelta: number | null;
  /** Same fit reused (identical trial key): the numbers cannot differ. */
  reused: boolean;
}

/** Pairs two runs' candidates by key (featureSet/learnerId); deltas are current − baseline. */
export function trialDeltas(
  baseline: readonly ResearchStudyTrial[],
  current: readonly ResearchStudyTrial[],
): TrialDelta[] {
  const keys = [...new Set([...baseline.map((t) => t.key), ...current.map((t) => t.key)])];
  const d = (a: number | null | undefined, b: number | null | undefined) =>
    a == null || b == null ? null : b - a;
  return keys.map((key) => {
    const b = baseline.find((t) => t.key === key) ?? null;
    const c = current.find((t) => t.key === key) ?? null;
    return {
      key,
      baseline: b,
      current: c,
      brierDelta: d(
        b?.metrics?.pooled.brier ?? b?.pooledBrier,
        c?.metrics?.pooled.brier ?? c?.pooledBrier,
      ),
      skillDelta: d(
        b?.metrics?.pooled.brierSkill ?? b?.pooledBrierSkill,
        c?.metrics?.pooled.brierSkill ?? c?.pooledBrierSkill,
      ),
      aucDelta: d(b?.metrics?.pooled.auc, c?.metrics?.pooled.auc),
      reused: !!b && !!c && b.trialKey === c.trialKey,
    };
  });
}

export function activeRuns(runs: readonly ResearchStudyRun[]): ResearchStudyRun[] {
  return runs.filter((r) => !isTerminal(r.status));
}

/** "about 3 min" from the preflight estimate and the run's progress so far. */
export function remainingEstimate(
  run: ResearchStudyRun,
  secondsPerFit: number | null,
  now = Date.now(),
): string | null {
  if (run.progressTotal <= 0) return null;
  const left = Math.max(0, run.progressTotal - run.progressDone);
  let perFit = secondsPerFit;
  if (run.startedAtUtc && run.progressDone > 0)
    perFit = (now - (engineUtcMs(run.startedAtUtc) ?? NaN)) / 1000 / run.progressDone;
  if (perFit == null || !Number.isFinite(perFit)) return null;
  const s = left * perFit;
  if (s < 60) return `about ${Math.max(1, Math.round(s))} s`;
  if (s < 3600) return `about ${Math.round(s / 60)} min`;
  return `about ${(s / 3600).toFixed(1)} h`;
}
