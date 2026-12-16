/**
 * W11d: a trial's training examples (engine `ResearchStudioTrialExamples.cs`, `GET trials/{id}/examples`). The run stores
 * no fit/calibration rows, so the engine REBUILDS them from the run's frozen revision and serves them only when every
 * fold's stored row digests, counts, windows, exclusions, fit key and test predictions are reproduced (`verification`).
 * A runtime change since the run (a deploy) is not a refusal by itself (`verification.runtimeChanged`); a failed proof
 * refuses as `examples.unverified: <proof>: <detail>` (`UNVERIFIED_PROOFS`).
 * Each page is a `data.trainingExamplesRead` history event.
 */
import type { Pager } from '@core/api/api.types';

import type { FoldExclusions } from '../research-studio.types';
import type { TargetTrace } from './data.types';

export type ExamplePartition = 'fit' | 'calibration' | 'test';
export const EXAMPLE_PARTITIONS: readonly ExamplePartition[] = ['fit', 'calibration', 'test'];
/** `ResearchStudio:ExamplesMaxPageSize`. */
export const EXAMPLES_MAX_PAGE_SIZE = 200;

/** Re-review B1: the content proofs an `examples.unverified: <proof>: <detail>` refusal names. */
export const UNVERIFIED_PROOFS = [
  'dataSnapshots',
  'foldRowDigests',
  'foldRowCounts',
  'foldWindow',
  'exclusions',
  'fitKey',
  'storedPredictions',
  'featureProgram',
] as const;
export type UnverifiedProof = (typeof UNVERIFIED_PROOFS)[number];

export interface TrialExampleWindow {
  fitStartUtc: string;
  calibrationStartUtc: string;
  testStartUtc: string;
  testEndUtc: string;
}

export interface TrialExampleColumn {
  /** Position in the model's column order (`values[index]`). */
  index: number;
  name: string;
  id: string;
  type: string;
  unit: string;
  min: number | null;
  max: number | null;
  origin: string;
  dependsOn: string[];
  datasets: string[];
  /** A share without LicensedInputs sees licensed-dataset columns withheld: values null, the rule named. */
  withheld: boolean;
  withheldReason: string | null;
}

export interface TrialExampleWithheldColumn {
  name: string;
  reason: string;
}

export interface TrialExampleTarget {
  /** `binary` | `regression` | `ranking`. */
  taskType: string;
  /** `label` (binary class) or `value` (the typed target value). */
  fitTarget: string;
  targetType: string;
  horizonBars: number;
  /** Negative control: fit/calibration targets were permuted per fold; each row's `fitTarget` is what the learner saw. */
  labelsShuffled: boolean;
  classMap: Record<string, string> | null;
}

export interface TrialExampleExclusions {
  stored: FoldExclusions;
  recomputed: FoldExclusions;
  cohortSplitRows: number;
}

export interface TrialExampleVerification {
  /** e.g. `digests+fitKey+storedPredictions`, or `digests+storedPredictions` when the fit key is not comparable. */
  method: string;
  partitionRowsDigest: string;
  foldRowDigestsMatched: boolean;
  foldsChecked: number;
  dataSnapshotsMatched: boolean;
  /** This server's software runtime is the run's (false after a deploy; see `runtimeChanged`). */
  runtimeMatched: boolean;
  /**
   * Re-review B1: the runtime changed since the run (a deploy) — NOT a refusal by itself. The rows are served because every
   * content proof held (snapshots, row digests and counts, windows, exclusions, fit key, stored predictions), so they are
   * proven identical; the console says so and shows both runtime strings.
   */
  runtimeChanged: boolean;
  /** The runtime the run recorded (`rt:…|reg:…|…`); null when the run recorded none. */
  runRuntime: string | null;
  /** This server's runtime now. */
  currentRuntime: string | null;
  fitKey: string;
  fitKeyNote: string | null;
  testRowsChecked: number;
  storedPredictionsMatched: boolean;
  rebuiltAtUtc: string;
  fromCache: boolean;
}

export interface TrialExampleRow {
  /** = the predictions endpoint's `decisionIndex`. */
  rowId: number;
  decisionTimeUtc: string;
  symbol: string;
  /** In the model's column order; null = na, or a withheld column. */
  values: (number | null)[];
  label: number | null;
  targetValue: number | null;
  fitTarget: number | null;
  netR: number | null;
  outcome: string;
  /** The CLOSE of the resolving bar (intrabar: the resolving minute's close) = the trace's `finalObservationUtc`. */
  resolveTimeUtc: string | null;
  /** Review fix: the OPEN of the resolving bar (= the target preview's `resolveBarOpenUtc`); absent on old answers. */
  resolveBarOpenUtc?: string | null;
  /** Always null: Studio fits are unweighted (`sampleWeighting` says so). */
  sampleWeight: number | null;
  /** Only when reading excluded rows: `fitPurged | calibrationPurged | calibrationEmbargoed | testEmbargoed | unlabelled | cohortSplit`. */
  exclusionReason: string | null;
}

export interface TrialExamples {
  trialId: number;
  runId: number;
  studyId: number;
  revisionId: number;
  /** Review fix: the revision NUMBER people see; absent on old answers (then looked up in the study's revisions). */
  revisionNumber?: number | null;
  trialKey: string;
  featureSet: string;
  learnerId: string;
  learnerType: string;
  runKind: string;
  fold: number;
  folds: number[];
  partition: ExamplePartition | string;
  excluded: boolean;
  window: TrialExampleWindow;
  columns: TrialExampleColumn[];
  withheldColumns: TrialExampleWithheldColumn[];
  target: TrialExampleTarget;
  sampleWeighting: string;
  lookback: number | null;
  preprocessing: string | null;
  partitionRows: number;
  exclusions: TrialExampleExclusions;
  verification: TrialExampleVerification;
  pager: Pick<Pager, 'currentPage' | 'itemCountPerPage' | 'totalItemCount'> & Partial<Pager>;
  rows: TrialExampleRow[];
}

export interface TrialExamplesQuery {
  /** Omitted = the trial's first fold. */
  fold?: number | null;
  partition: ExamplePartition;
  excluded: boolean;
  currentPage: number;
  itemCountPerPage: number;
}

// ── One run decision (review fix 2026-12-16: GET trials/{id}/decisions/{decisionIndex}) ─────────────────────────────

/**
 * The bar inspector for ANY decision of a run the caller may see — development or final evaluation — rebuilt from the run's
 * frozen revision by the same machinery as the training examples (same access, rights, holdout seal, proofs). The feature
 * values are the numbers the MODEL saw (never a draft preview's). Each read is a `data.decisionInspected` history event.
 */
export interface TrialDecisionBar {
  openUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface TrialDecisionFeature {
  name: string;
  /** null = na, or withheld from this caller (`withheld`). */
  value: number | null;
  withheld: boolean;
  withheldReason: string | null;
  sets: string[];
}

export type TrialDecisionFoldRole = 'fit' | 'calibration' | 'test' | 'excluded' | 'outside';

export interface TrialDecisionFold {
  fold: number;
  role: TrialDecisionFoldRole | string;
  exclusionReason: string | null;
}

export interface TrialDecisionPrediction {
  fold: number;
  raw: number;
  calibrated: number;
  threshold: number;
  /** `take` | `skip` | `abstain`. */
  decision: string;
  label: number | null;
  outcome: string;
  netR: number;
  target: number | null;
}

export interface TrialDecisionVerification {
  method: string;
  foldRowDigestsMatched: boolean;
  dataSnapshotsMatched: boolean;
  runtimeMatched: boolean;
  /** Re-review B1: as `TrialExampleVerification.runtimeChanged` — a newer runtime, proven identical by content. */
  runtimeChanged: boolean;
  runRuntime: string | null;
  currentRuntime: string | null;
  predictionRescored: boolean;
  fromCache: boolean;
  rebuiltAtUtc: string;
}

export interface TrialDecision {
  trialId: number;
  trialKey: string;
  runId: number;
  /** `Development` | `FinalEvaluation`. */
  runKind: string;
  studyId: number;
  revisionId: number;
  revisionNumber: number;
  symbol: string;
  timeframe: string;
  decisionIndex: number;
  decisionTimeUtc: string;
  barOpenUtc: string;
  bars: TrialDecisionBar[];
  decisionBarPosition: number;
  barsNote: string | null;
  barsWithheldReason: string | null;
  features: TrialDecisionFeature[];
  trace: TargetTrace | null;
  traceMatchesRunLabel: boolean | null;
  traceNote: string | null;
  folds: TrialDecisionFold[];
  prediction: TrialDecisionPrediction | null;
  predictionReason: string | null;
  verification: TrialDecisionVerification;
}

export interface TrialDecisionQuery {
  barsBefore?: number | null;
  barsAfter?: number | null;
}
