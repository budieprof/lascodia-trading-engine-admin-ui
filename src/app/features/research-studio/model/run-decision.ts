/**
 * Review fix (2026-12-16, finding 3): the bar inspector for ANY decision of a run — read from the engine
 * (`GET trials/{id}/decisions/{decisionIndex}`), never reconstructed from a draft preview. The engine rebuilds the run's rows
 * from its frozen revision (development or final evaluation), so the feature values are the numbers the model saw, and the
 * holdout seal, data rights and access rules of the training examples apply.
 *
 * Pure decisions for `RunDecisionComponent`: the chart's data, the target marks, the fold and prediction words.
 */
import type { StudyPreview } from '../research-studio.types';
import type {
  TrialDecision,
  TrialDecisionFold,
  TrialDecisionPrediction,
} from '../types/examples.types';
import {
  UNLABELLED_OUTCOMES,
  type BarInspection,
  type PredictionInspection,
  type TargetInspection,
} from './bar-inspector';
import { foldLabel } from './studio-format';
import { runtimeChange, type RuntimeChange } from './trial-examples';

/** Default window the console asks for: 60 bars before, the engine's default after (horizon + 5). */
export const DECISION_BARS_BEFORE = 60;

/** Which decision to open: a trial and the predictions endpoint's `decisionIndex` (stream-offset for pooled studies). */
export interface DecisionRef {
  trialId: number;
  decisionIndex: number;
  /** The decision time as the caller knew it (shown while loading). */
  decisionTimeUtc: string | null;
}

function indexAt(d: TrialDecision, utc: string | null | undefined): number | null {
  if (!utc) return null;
  const ms = Date.parse(utc);
  const i = d.bars.findIndex((b) => Date.parse(b.openUtc) === ms);
  return i >= 0 ? i : null;
}

/**
 * The bars around the decision as the target chart's input. Only the decision bar carries an outcome marker (the run's
 * label of the other bars is not part of this answer — they are context); no feature series is plotted (the model's
 * values at the decision are listed in the panel).
 */
export function decisionChart(d: TrialDecision): StudyPreview | null {
  if (!d.bars.length) return null;
  const at = d.decisionBarPosition;
  const outcome = d.prediction?.outcome ?? d.trace?.outcome ?? '';
  return {
    valid: true,
    diagnostics: [],
    dataset: null,
    times: d.bars.map((b) => b.openUtc),
    open: d.bars.map((b) => b.open),
    high: d.bars.map((b) => b.high),
    low: d.bars.map((b) => b.low),
    close: d.bars.map((b) => b.close),
    features: {},
    outcomes: d.bars.map((_, i) => (i === at ? outcome : '')),
    netR: d.bars.map((_, i) => (i === at ? (d.prediction?.netR ?? d.trace?.netR ?? null) : null)),
    coverage: [],
    labels: null,
    truncated: false,
    note: null,
  };
}

/** The target of the decision from the engine trace (on the run's own bars), positioned on the returned bars. */
export function decisionTarget(
  d: TrialDecision,
  horizonBars: number | null = null,
): TargetInspection {
  const tr = d.trace;
  const outcome = d.prediction?.outcome ?? tr?.outcome ?? 'Unknown';
  const at = d.decisionBarPosition;
  const last = horizonBars != null ? at + horizonBars : null;
  return {
    type: '',
    source: 'engine',
    outcome,
    label: d.prediction?.label ?? tr?.label ?? null,
    className: tr?.className ?? null,
    value: tr?.value ?? null,
    netR: d.prediction?.netR ?? tr?.netR ?? null,
    unlabelledReason: UNLABELLED_OUTCOMES[outcome] ?? null,
    reason: tr?.reason ?? null,
    entryIndex: indexAt(d, tr?.earliestEntryUtc),
    entryUtc: tr?.earliestEntryUtc ?? null,
    entryPrice: tr?.entryPrice ?? null,
    profitPrice: tr?.profitBarrier ?? null,
    stopPrice: tr?.stopBarrier ?? null,
    eventLevel: tr?.eventLevel ?? null,
    atr: tr?.atr ?? null,
    expiryUtc: tr?.expiryUtc ?? null,
    horizonEndIndex: last != null && last < d.bars.length ? last : null,
    horizonEndUtc: null,
    resolveIndex: indexAt(d, tr?.resolveBarOpenUtc),
    engineResolveIndex: tr?.resolveIndex ?? null,
    resolveBarOpenUtc: tr?.resolveBarOpenUtc ?? null,
    resolveUtc: tr?.finalObservationUtc ?? null,
    path: (tr?.path ?? []).map((b) => ({
      index: indexAt(d, b.openTimeUtc),
      openUtc: b.openTimeUtc,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      exitHigh: b.exitHigh,
      exitLow: b.exitLow,
    })),
    costs: tr?.costs ?? null,
    inputs: tr?.inputs ?? [],
  };
}

/** The stored prediction in the inspector's words (or why there is none). */
export function decisionPrediction(d: TrialDecision): PredictionInspection {
  const p = d.prediction;
  if (!p)
    return {
      state: 'notInTest',
      trialKey: d.trialKey,
      raw: null,
      calibrated: null,
      fold: null,
      label: null,
      outcome: null,
      decision: 'none',
      reason: d.predictionReason ?? 'This decision was in no test partition of the trial.',
    };
  return {
    state: 'scored',
    trialKey: d.trialKey,
    raw: p.raw,
    calibrated: p.calibrated,
    fold: p.fold,
    label: p.label,
    outcome: p.outcome,
    decision: p.decision === 'take' ? 'take' : p.decision === 'skip' ? 'skip' : 'none',
    reason: predictionSentence(p),
  };
}

/** One sentence for the stored prediction at the study's threshold. */
export function predictionSentence(p: TrialDecisionPrediction): string {
  const score = p.calibrated.toFixed(3);
  const thr = String(p.threshold);
  if (p.decision === 'take')
    return `Score ${score} is at or above the threshold ${thr}: the replay takes this decision.`;
  if (p.decision === 'skip')
    return `Negative prediction: score ${score} is below the threshold ${thr}, so the replay skips it. This is a prediction, not missing data.`;
  return 'Abstained: the model gave no finite score for this decision.';
}

const EXCLUSION_WORDS: Readonly<Record<string, string>> = {
  fitPurged: 'purged from the fit rows (its label reaches the calibration window)',
  calibrationPurged: 'purged from the calibration rows (its label reaches the test window)',
  calibrationEmbargoed: 'embargoed after the fit window',
  testEmbargoed: 'embargoed after the calibration window',
  unlabelled: 'unlabelled (no resolved outcome)',
  cohortSplit: 'its cross-section was split across partitions, so it was dropped whole',
  missingFeature: 'a column of the common row mask was na',
};

/** The decision's role in one fold, in words. */
export function foldRoleText(f: TrialDecisionFold): string {
  switch (f.role) {
    case 'fit':
      return 'Counts as a fit row.';
    case 'calibration':
      return 'Counts as a calibration row.';
    case 'test':
      return 'Scored out of sample in this fold.';
    case 'excluded':
      return `Inside the fold's window but excluded: ${EXCLUSION_WORDS[f.exclusionReason ?? ''] ?? f.exclusionReason ?? 'reason not reported'}.`;
    case 'outside':
      return "Outside this fold's window.";
    default:
      return f.role;
  }
}

/** Fold rows for display: folds the decision is in first, "outside" ones counted rather than listed when many. */
export function foldRows(d: TrialDecision): { rows: TrialDecisionFold[]; outside: number } {
  const inside = d.folds.filter((f) => f.role !== 'outside');
  const outside = d.folds.length - inside.length;
  return outside > 3 ? { rows: inside, outside } : { rows: d.folds, outside: 0 };
}

/** What the verification badge says (every check named). */
export function decisionVerification(d: TrialDecision): {
  ok: boolean;
  text: string;
  /** Re-review B1: served on a newer runtime, proven identical — both runtime strings (not an error). */
  runtimeChange: RuntimeChange | null;
} {
  const v = d.verification;
  const change = runtimeChange(v);
  const runtimeOk = v.runtimeMatched || change !== null;
  const checks = [
    v.dataSnapshotsMatched,
    runtimeOk,
    v.foldRowDigestsMatched,
    d.prediction ? v.predictionRescored : true,
  ];
  const ok = checks.every(Boolean);
  const parts = [
    `data snapshots ${v.dataSnapshotsMatched ? 'match' : 'DIFFER'}`,
    v.runtimeMatched
      ? 'runtime matches'
      : change
        ? 'runtime changed since the run (a newer engine runtime)'
        : 'runtime DIFFERS',
    `every fold's row digests ${v.foldRowDigestsMatched ? 'match' : 'DIFFER'}`,
  ];
  if (d.prediction)
    parts.push(
      v.predictionRescored
        ? 'the stored fold model re-scores this row to its stored score'
        : 'the stored score was NOT reproduced',
    );
  const head = !ok
    ? 'Not proven'
    : change
      ? 'Served on a newer engine runtime — proven identical to the run’s decision'
      : 'Proven to be the run’s decision';
  return {
    ok,
    text: `${head}: ${parts.join(', ')}${v.fromCache ? ' (rebuilt earlier, from the engine cache)' : ''}.`,
    runtimeChange: change,
  };
}

/** The chart marks need a BarInspection: the target from the trace, the rest as the engine answered. */
export function decisionChartInspection(
  d: TrialDecision,
  horizonBars: number | null,
): BarInspection | null {
  const at = d.decisionBarPosition;
  const b = d.bars[at];
  if (!b) return null;
  return {
    index: at,
    barOpenUtc: b.openUtc,
    decisionUtc: d.decisionTimeUtc,
    ohlc: { open: b.open, high: b.high, low: b.low, close: b.close },
    inputs: d.features.map((f) => ({ name: f.name, value: f.value, sets: f.sets })),
    target: decisionTarget(d, horizonBars),
    folds: [],
    outsideFolds: false,
    inHoldout: d.runKind === 'FinalEvaluation',
    prediction: decisionPrediction(d),
  };
}

/** Header line: run kind, revision, decision. */
export function decisionTitle(d: TrialDecision): string {
  const kind = d.runKind === 'FinalEvaluation' ? 'final evaluation' : 'development run';
  return `${d.trialKey} · ${kind} #${d.runId} · revision ${d.revisionNumber} · ${d.symbol} ${d.timeframe}`;
}

export { foldLabel };
