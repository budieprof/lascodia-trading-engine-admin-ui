/**
 * Gaps round 2: `GET studies/{id}/runs/compare?a=&b=` (engine `ResearchStudioRunComparison.cs`). Two completed runs of one
 * study compared on the rows BOTH scored: candidates aligned by trial key, rows by (symbol, decision time); per candidate
 * the mean per-row loss in each run and the paired difference B − A with the run significance report's seeded
 * moving-block bootstrap, Holm across the candidates and Bonferroni-level intervals. Refused (`-11`) when the runs read
 * different data — `data.data` then names each shared input and its two hashes. JSON is camelCase.
 */

/** One side of the comparison (as the engine read it). */
export interface RunComparisonRun {
  runId: number;
  revisionNumber: number;
  kind: string;
  status: string;
  completedAtUtc: string | null;
  /** The run's candidates (0 on a refusal: not read). */
  candidates: number;
}

/** One shared data input of the two runs and whether they read the same bytes. */
export interface RunComparisonData {
  /** `candles` (key "SYMBOL TF") or `sideInput` (key = the input id). */
  kind: string;
  key: string;
  hashA: string | null;
  hashB: string | null;
  same: boolean;
}

/** One aligned candidate: its loss on the common rows in each run and the paired difference B − A (negative = B better). */
export interface RunComparisonCandidate {
  key: string;
  featureSet: string;
  learnerId: string;
  /** `brier` (binary) or `squaredError` (regression). */
  metric: string;
  commonRows: number;
  rowsOnlyInA: number;
  rowsOnlyInB: number;
  meanA: number | null;
  meanB: number | null;
  meanDifference: number | null;
  /** The Bonferroni-level (alpha / family) bootstrap interval of the mean difference; null when too few rows. */
  intervalLow: number | null;
  intervalHigh: number | null;
  pValue: number | null;
  holmAdjustedP: number | null;
  significantAfterAdjustment: boolean;
  /** Why a figure is missing (no common rows, too few for the block bootstrap). */
  note: string | null;
}

export interface RunComparison {
  studyId: number;
  a: RunComparisonRun;
  b: RunComparisonRun;
  /** `brier` (binary) or `squaredError` (regression): a per-row loss, lower is better. Empty on a refusal. */
  metric: string;
  /** True when every shared data input read the same bytes; the paired comparison is given only then. */
  sameData: boolean;
  data: RunComparisonData[];
  /** Candidates in only one run (not compared). */
  onlyInA: string[];
  onlyInB: string[];
  candidates: RunComparisonCandidate[];
  comparisonFamily: number;
  alpha: number;
  bootstrapResamples: number;
  bootstrapBlock: number;
  seed: number;
  /** The method, in the engine's words. */
  method: string;
}
