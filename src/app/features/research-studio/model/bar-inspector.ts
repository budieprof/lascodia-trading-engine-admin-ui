/**
 * Bar inspector (plan §1, §9 "Inspect a selected bar with its price path, target window, resolution and fold
 * membership"): for one decision bar of the preview — every feature value, the target as the ENGINE traced it (W11c
 * `POST studies/{id}/target-preview`: entry, barriers, ATR, expiry, resolution bar, price path, costs and every input
 * with its availability time), the fold role it plays in every fold, and the prediction of a selected trial or the exact
 * reason there is none.
 *
 * Nothing about the target is reconstructed in the browser: without the engine's trace of this decision only the
 * preview's own outcome and net R are shown (and the window the document's rules imply), and the inspector says the
 * trace is unavailable.
 */
import type { FoldWindow, PredictionRow, StudyPreview } from '../research-studio.types';
import type {
  TargetCostBreakdown,
  TargetInputAvailability,
  TargetTrace,
} from '../types/data.types';

export const TIMEFRAME_MS: Readonly<Record<string, number>> = {
  M1: 60_000,
  M5: 300_000,
  M15: 900_000,
  M30: 1_800_000,
  H1: 3_600_000,
  H4: 14_400_000,
  D1: 86_400_000,
};

export const UNLABELLED_OUTCOMES: Readonly<Record<string, string>> = {
  NoAtr: 'ATR is not warm yet at this decision, so there is no barrier and no label.',
  Censored:
    'The target window runs past the last readable bar (dataset end or the holdout): no label, never a loss.',
  NoEntryBar: 'There is no bar after the decision to enter on: no label.',
};

export interface TargetSettings {
  type: string;
  atrPeriod: number;
  profitAtr: number;
  stopAtr: number;
  horizonBars: number;
  returnAtr: number | null;
  spreadPrice: number;
  commissionPrice: number;
}

export interface ValidationSettings {
  purgeBars: number;
  embargoBars: number;
  horizonBars: number;
  holdoutFromUtc: string | null;
}

export interface InspectorContext {
  preview: StudyPreview;
  timeframe: string;
  target: TargetSettings;
  validation: ValidationSettings;
  folds: readonly FoldWindow[];
  featureSets: Readonly<Record<string, readonly string[]>>;
  /** The selected trial's predictions (any page of them), with its feature set and threshold. */
  trial?: {
    key: string;
    featureSet: string;
    threshold: number;
    rows: readonly PredictionRow[];
    /** Rows loaded vs the trial's total (a partial page cannot prove absence). */
    complete: boolean;
  } | null;
  /** The study's primary symbol (pooled studies label rows by symbol). */
  symbol: string;
}

export interface InputValue {
  name: string;
  value: number | null;
  /** The feature sets that use this output. */
  sets: string[];
}

export interface PathBar {
  /** Preview index of the bar (null when the engine's path bar lies outside the preview window). */
  index: number | null;
  openUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
  /** The exit side of the bar under the BID contract (engine trace). */
  exitHigh: number;
  exitLow: number;
}

export interface TargetInspection {
  type: string;
  /** `engine`: the trace of this decision; `preview`: only the preview's outcome and net R (no trace yet / refused). */
  source: 'engine' | 'preview';
  /** Engine outcome (authoritative) and its label. */
  outcome: string;
  label: number | null;
  className: string | null;
  value: number | null;
  netR: number | null;
  unlabelledReason: string | null;
  /** The engine's reason for the outcome (trace only). */
  reason: string | null;
  entryIndex: number | null;
  entryUtc: string | null;
  entryPrice: number | null;
  profitPrice: number | null;
  stopPrice: number | null;
  eventLevel: number | null;
  /** ATR at the decision — the barrier unit (engine trace). */
  atr: number | null;
  expiryUtc: string | null;
  horizonEndIndex: number | null;
  horizonEndUtc: string | null;
  /** Preview index of the bar that resolved the label (the engine's `resolveBarOpenUtc` placed on the preview). */
  resolveIndex: number | null;
  /** The engine's own index of the resolution bar (in the trace's bars). */
  engineResolveIndex: number | null;
  resolveBarOpenUtc: string | null;
  /** Final observation (resolution time). */
  resolveUtc: string | null;
  path: PathBar[];
  costs: TargetCostBreakdown | null;
  /** Every input the decision could read, with the instant it became available (engine trace). */
  inputs: TargetInputAvailability[];
}

export type FoldRole = 'fit' | 'calibration' | 'test';
export type FoldExclusion = 'purged' | 'embargoed' | 'unlabelled' | 'missingFeatures' | null;

export interface FoldMembership {
  fold: number;
  role: FoldRole;
  /** Why the row does not count in this role (null = it counts). 'indeterminate' when the boundary lies outside the preview. */
  exclusion: FoldExclusion | 'indeterminate';
  detail: string;
}

export type PredictionState =
  | 'scored'
  | 'notLoaded'
  | 'unlabelled'
  | 'missingData'
  | 'notInTest'
  | 'embargoed'
  | 'holdout'
  | 'notFound';

export interface PredictionInspection {
  state: PredictionState;
  trialKey: string | null;
  raw: number | null;
  calibrated: number | null;
  fold: number | null;
  label: number | null;
  outcome: string | null;
  /** At the trial's threshold: take, skip (a NEGATIVE prediction), or none (no prediction at all). */
  decision: 'take' | 'skip' | 'none';
  /** One sentence: the reason for the decision or for the abstention. */
  reason: string;
}

export interface BarInspection {
  index: number;
  barOpenUtc: string;
  /** The decision is taken at the bar's close (confirmed-close clock). */
  decisionUtc: string;
  ohlc: { open: number; high: number; low: number; close: number };
  inputs: InputValue[];
  target: TargetInspection;
  folds: FoldMembership[];
  /** None of the fold windows contains the bar. */
  outsideFolds: boolean;
  inHoldout: boolean;
  prediction: PredictionInspection;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** The engine's pip size rule: explicit, else 0.01 for JPY quotes, else 0.0001. */
export function pipSizeFor(symbol: string, explicit: number | null | undefined): number {
  return explicit ?? (symbol.toUpperCase().endsWith('JPY') ? 0.01 : 0.0001);
}

/** First preview index whose decision time is at or after `ms` (n when none is). */
function firstAtOrAfter(decisions: readonly number[], ms: number): number {
  let lo = 0;
  let hi = decisions.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (decisions[mid] < ms) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Fold roles of a bar, applying the engine's purge/embargo rules (`FoldPlanner.Assign`) where the preview
 * holds enough bars around the boundary to decide; otherwise 'indeterminate' (never a guess).
 */
export function foldMembership(
  i: number,
  decisions: readonly number[],
  folds: readonly FoldWindow[],
  v: ValidationSettings,
  labelled: boolean,
  usable: boolean,
  resolveMs: number | null,
): FoldMembership[] {
  const t = decisions[i];
  const n = decisions.length;
  const purge = Math.max(v.purgeBars, v.horizonBars);
  const embargo = v.embargoBars;
  const out: FoldMembership[] = [];
  for (const w of folds) {
    const fit = Date.parse(w.fitStartUtc);
    const cal = Date.parse(w.calibrationStartUtc);
    const test = Date.parse(w.testStartUtc);
    const end = Date.parse(w.testEndUtc);
    if (t < fit || t >= end) continue;
    const role: FoldRole = t < cal ? 'fit' : t < test ? 'calibration' : 'test';
    const push = (exclusion: FoldMembership['exclusion'], detail: string) =>
      out.push({ fold: w.index, role, exclusion, detail });
    if (!labelled) {
      push(
        'unlabelled',
        'No label at this decision: the row is counted as unlabelled and not used.',
      );
      continue;
    }
    if (!usable) {
      push(
        'missingFeatures',
        'A feature of the trial’s set is na on this bar: the row is dropped and counted.',
      );
      continue;
    }
    // Bars between i and a boundary index, when the boundary lies inside the preview (else bounds only).
    // A row cleared by the bar count cannot resolve past the boundary either (resolution ≤ i + horizon ≤ i + purge);
    // the resolution check is kept for the engine's belt-and-braces rule.
    const before = (boundaryMs: number): FoldMembership['exclusion'] | 'ok' => {
      const idx = firstAtOrAfter(decisions, boundaryMs);
      if (idx < n) {
        if (i >= idx - purge) return 'purged';
      } else if (n - purge <= i) {
        return 'indeterminate';
      }
      if (resolveMs != null && resolveMs > boundaryMs) return 'purged';
      return 'ok';
    };
    const after = (boundaryMs: number): FoldMembership['exclusion'] | 'ok' => {
      const idx = firstAtOrAfter(decisions, boundaryMs);
      if (idx > 0 || decisions[0] >= boundaryMs) {
        // The boundary is inside the preview (or exactly at its start).
        return i < idx + embargo ? 'embargoed' : 'ok';
      }
      return i >= embargo ? 'ok' : 'indeterminate';
    };
    if (role === 'fit') {
      const r = before(cal);
      push(
        r === 'ok' ? null : r,
        r === 'ok'
          ? 'Counts as a fit row.'
          : r === 'purged'
            ? `Purged: within ${purge} bars of the calibration start, or its label resolves after it.`
            : 'The calibration boundary lies outside the preview window: the purge cannot be decided here.',
      );
    } else if (role === 'calibration') {
      const e = after(cal);
      if (e !== 'ok') {
        push(
          e,
          e === 'embargoed'
            ? `Embargoed: within the first ${embargo} bars of the calibration window.`
            : 'The calibration start lies before the preview window: the embargo cannot be decided here.',
        );
        continue;
      }
      const r = before(test);
      push(
        r === 'ok' ? null : r,
        r === 'ok'
          ? 'Counts as a calibration row.'
          : r === 'purged'
            ? `Purged: within ${purge} bars of the test start, or its label resolves after it.`
            : 'The test boundary lies outside the preview window: the purge cannot be decided here.',
      );
    } else {
      const e = after(test);
      push(
        e === 'ok' ? null : e,
        e === 'ok'
          ? 'Scored out of sample in this fold.'
          : e === 'embargoed'
            ? `Embargoed: within the first ${embargo} bars of the test window.`
            : 'The test start lies before the preview window: the embargo cannot be decided here.',
      );
    }
  }
  return out;
}

function predictionFor(
  ctx: InspectorContext,
  decisionMs: number,
  target: TargetInspection,
  folds: FoldMembership[],
  inHoldout: boolean,
  missing: string[],
): PredictionInspection {
  const none = (
    state: PredictionState,
    reason: string,
    trialKey: string | null = ctx.trial?.key ?? null,
  ): PredictionInspection => ({
    state,
    trialKey,
    raw: null,
    calibrated: null,
    fold: null,
    label: null,
    outcome: null,
    decision: 'none',
    reason,
  });
  if (!ctx.trial)
    return none(
      'notLoaded',
      'Select a trial in “Runs & results” to see its prediction for this bar.',
      null,
    );
  const row = ctx.trial.rows.find(
    (r) =>
      Date.parse(r.decisionTimeUtc) === decisionMs &&
      (r.symbol == null || r.symbol.toUpperCase() === ctx.symbol.toUpperCase()),
  );
  if (row) {
    const take = row.calibrated >= ctx.trial.threshold;
    return {
      state: 'scored',
      trialKey: ctx.trial.key,
      raw: row.raw,
      calibrated: row.calibrated,
      fold: row.fold,
      label: row.label,
      outcome: row.outcome,
      decision: take ? 'take' : 'skip',
      reason: take
        ? `Calibrated probability ${row.calibrated.toFixed(3)} ≥ threshold ${ctx.trial.threshold}: the replay takes this trade.`
        : `Negative prediction: calibrated probability ${row.calibrated.toFixed(3)} is below the threshold ${ctx.trial.threshold}, so the replay skips it. This is a prediction, not missing data.`,
    };
  }
  if (inHoldout)
    return none(
      'holdout',
      'The bar is in the reserved holdout: no development prediction exists, by design.',
    );
  if (target.unlabelledReason)
    return none('unlabelled', `Abstained — no label: ${target.unlabelledReason}`);
  if (missing.length)
    return none(
      'missingData',
      `Abstained — missing data: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} na on this bar, so the row is excluded (excludeAndReport).`,
    );
  const tests = folds.filter((f) => f.role === 'test');
  if (!tests.length)
    return none(
      'notInTest',
      'The bar falls in no test window, so no out-of-sample prediction exists (it may be a fit or calibration row).',
    );
  if (tests.every((f) => f.exclusion === 'embargoed'))
    return none(
      'embargoed',
      'Abstained — the bar is in the embargo at the start of its test window.',
    );
  if (!ctx.trial.complete)
    return none(
      'notFound',
      'Not among the loaded predictions (only part of the trial’s predictions is loaded).',
    );
  return none(
    'notFound',
    'The trial has no prediction for this bar (excluded by the engine, e.g. purged or outside the common row mask).',
  );
}

/** Preview index of the bar opening at `utc`, or null. */
function indexAtOpen(times: readonly string[], utc: string | null | undefined): number | null {
  if (!utc) return null;
  const ms = Date.parse(utc);
  const i = times.findIndex((t) => Date.parse(t) === ms);
  return i >= 0 ? i : null;
}

/**
 * Everything the inspector shows for preview bar `index`. `trace` is the engine's target trace of THIS decision (its
 * anchor = the decision time); a trace of another decision is ignored.
 */
export function inspectBar(
  ctx: InspectorContext,
  index: number,
  trace: TargetTrace | null = null,
): BarInspection | null {
  const p = ctx.preview;
  if (index < 0 || index >= p.times.length) return null;
  const dur = TIMEFRAME_MS[ctx.timeframe] ?? 3_600_000;
  const openMs = Date.parse(p.times[index]);
  const decisionMs = openMs + dur;
  const tr = trace && Date.parse(trace.anchorUtc) === decisionMs ? trace : null;

  const inputs: InputValue[] = Object.keys(p.features)
    .sort()
    .map((name) => ({
      name,
      value: p.features[name][index] ?? null,
      sets: Object.entries(ctx.featureSets)
        .filter(([, outs]) => outs.includes(name))
        .map(([s]) => s),
    }));

  const outcome = tr?.outcome ?? p.outcomes[index] ?? 'Unknown';
  const netR = tr ? tr.netR : (p.netR[index] ?? null);
  const forward =
    ctx.target.type === 'longForwardReturn' || ctx.target.type === 'shortForwardReturn';
  const derivedLabel: 0 | 1 | null = UNLABELLED_OUTCOMES[outcome]
    ? null
    : forward
      ? netR != null && netR > 0 && netR >= (ctx.target.returnAtr ?? 0)
        ? 1
        : 0
      : outcome === 'Profit'
        ? 1
        : 0;
  const lastIndex = index + ctx.target.horizonBars;
  const ruleEntry = index + 1 < p.times.length ? index + 1 : null;
  const entryIndex = tr ? indexAtOpen(p.times, tr.earliestEntryUtc) : ruleEntry;
  const target: TargetInspection = {
    type: ctx.target.type,
    source: tr ? 'engine' : 'preview',
    outcome,
    label: tr ? tr.label : derivedLabel,
    className: tr?.className ?? null,
    value: tr?.value ?? null,
    netR,
    unlabelledReason: UNLABELLED_OUTCOMES[outcome] ?? null,
    reason: tr?.reason ?? null,
    entryIndex,
    entryUtc: tr ? tr.earliestEntryUtc : ruleEntry != null ? p.times[ruleEntry] : null,
    entryPrice: tr?.entryPrice ?? null,
    profitPrice: tr?.profitBarrier ?? null,
    stopPrice: tr?.stopBarrier ?? null,
    eventLevel: tr?.eventLevel ?? null,
    atr: tr?.atr ?? null,
    expiryUtc: tr?.expiryUtc ?? null,
    horizonEndIndex: lastIndex < p.times.length ? lastIndex : null,
    horizonEndUtc: lastIndex < p.times.length ? iso(Date.parse(p.times[lastIndex]) + dur) : null,
    resolveIndex: tr ? indexAtOpen(p.times, tr.resolveBarOpenUtc) : null,
    engineResolveIndex: tr?.resolveIndex ?? null,
    resolveBarOpenUtc: tr?.resolveBarOpenUtc ?? null,
    resolveUtc: tr?.finalObservationUtc ?? null,
    path: (tr?.path ?? []).map((b) => ({
      index: indexAtOpen(p.times, b.openTimeUtc),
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

  const decisions = p.times.map((t) => Date.parse(t) + dur);
  const trialSet = ctx.trial ? (ctx.featureSets[ctx.trial.featureSet] ?? []) : [];
  const missing = trialSet.filter((f) => (p.features[f]?.[index] ?? null) === null);
  const holdout = ctx.validation.holdoutFromUtc ? Date.parse(ctx.validation.holdoutFromUtc) : null;
  const inHoldout = holdout != null && decisionMs >= holdout;
  const folds = foldMembership(
    index,
    decisions,
    ctx.folds,
    ctx.validation,
    target.label !== null,
    missing.length === 0,
    target.resolveUtc ? Date.parse(target.resolveUtc) : null,
  );
  return {
    index,
    barOpenUtc: p.times[index],
    decisionUtc: iso(decisionMs),
    ohlc: { open: p.open[index], high: p.high[index], low: p.low[index], close: p.close[index] },
    inputs,
    target,
    folds,
    outsideFolds: folds.length === 0,
    inHoldout,
    prediction: predictionFor(ctx, decisionMs, target, folds, inHoldout, missing),
  };
}

/** The preview bar whose decision time is `decisionUtc` (a prediction row → its bar), or -1. */
export function barIndexForDecision(
  p: StudyPreview,
  timeframe: string,
  decisionUtc: string,
): number {
  const dur = TIMEFRAME_MS[timeframe] ?? 3_600_000;
  const target = Date.parse(decisionUtc) - dur;
  return p.times.findIndex((t) => Date.parse(t) === target);
}

/** Preview window start that puts `decisionUtc` about a quarter into a window of `bars` bars. */
export function windowStartFor(decisionUtc: string, timeframe: string, bars = 2000): string {
  const dur = TIMEFRAME_MS[timeframe] ?? 3_600_000;
  return iso(Date.parse(decisionUtc) - dur * Math.round(bars / 4));
}
