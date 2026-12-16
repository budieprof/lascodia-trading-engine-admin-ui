/**
 * W11d: a trial's training examples (engine `ResearchStudioTrialExamples.cs`, `GET trials/{id}/examples`). The run stores
 * no fit/calibration rows, so the engine REBUILDS them from the run's frozen revision and serves them only when every
 * fold's stored row digests, counts, windows, exclusions, fit key and test predictions are reproduced (`verification`).
 * Each page is a `data.trainingExamplesRead` history event.
 */
import type { Pager } from '@core/api/api.types';

import type { FoldExclusions } from '../research-studio.types';

export type ExamplePartition = 'fit' | 'calibration' | 'test';
export const EXAMPLE_PARTITIONS: readonly ExamplePartition[] = ['fit', 'calibration', 'test'];
/** `ResearchStudio:ExamplesMaxPageSize`. */
export const EXAMPLES_MAX_PAGE_SIZE = 200;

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
  runtimeMatched: boolean;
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
  resolveTimeUtc: string | null;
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
