/**
 * Bar inspector (plan §1, §9 "Inspect a selected bar with its price path, target window, resolution and fold
 * membership"): for one decision bar of the preview — every input value with its source and availability time,
 * the target's entry, barriers, window and price path, its resolution, the fold role it plays in every fold, and
 * the prediction of a selected trial or the exact reason there is none.
 *
 * The engine's outcome and net R (from the preview) are authoritative. The entry and barrier prices are
 * reconstructed here with the engine's own rules (`BarrierTargetBuilder`, BID convention, Wilder ATR) from the
 * preview bars; Wilder ATR is seeded at the preview window's start rather than inside the warm-up, so the
 * reconstruction is checked against the engine's outcome and flagged when they disagree.
 */
import type { FoldWindow, PredictionRow, StudyPreview } from '../research-studio.types';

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
  /** Interval of data the value is computed from: the bar itself (confirmed close). */
  sourceFromUtc: string;
  sourceToUtc: string;
  /** Earliest time the value could be known. */
  availableAtUtc: string;
  /** Where the availability time comes from: the decision clock until the engine reports per-input times. */
  availabilityBasis: 'decisionClock' | 'engine';
}

export interface PathBar {
  index: number;
  openUtc: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface TargetInspection {
  type: string;
  /** Engine outcome (authoritative) and its label. */
  outcome: string;
  label: 0 | 1 | null;
  netR: number | null;
  unlabelledReason: string | null;
  entryIndex: number | null;
  entryUtc: string | null;
  entryPrice: number | null;
  profitPrice: number | null;
  stopPrice: number | null;
  exitPrice: number | null;
  atr: number | null;
  horizonEndIndex: number | null;
  horizonEndUtc: string | null;
  resolveIndex: number | null;
  resolveUtc: string | null;
  /** Bars from the entry to the resolution (or the window end inside the preview). */
  path: PathBar[];
  /** The window ends past the preview: the path is cut there. */
  pathTruncated: boolean;
  /** Reconstructed outcome agrees with the engine's (null when it could not be reconstructed). */
  matchesEngine: boolean | null;
  reconstructedOutcome: string | null;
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

/** Wilder ATR exactly as the engine computes it (`ResearchIndicators.Atr`), NaN before it is warm. */
export function wilderAtr(
  high: readonly number[],
  low: readonly number[],
  close: readonly number[],
  period: number,
): number[] {
  const n = high.length;
  const atr = new Array<number>(n).fill(NaN);
  if (period < 1) return atr;
  let sum = 0;
  let prev = NaN;
  for (let i = 0; i < n; i++) {
    const tr =
      i === 0
        ? high[i] - low[i]
        : Math.max(
            high[i] - low[i],
            Math.abs(high[i] - close[i - 1]),
            Math.abs(low[i] - close[i - 1]),
          );
    if (i < period) {
      sum += tr;
      if (i === period - 1) {
        prev = sum / period;
        atr[i] = prev;
      }
    } else {
      prev = (prev * (period - 1) + tr) / period;
      atr[i] = prev;
    }
  }
  return atr;
}

/** The engine's pip size rule: explicit, else 0.01 for JPY quotes, else 0.0001. */
export function pipSizeFor(symbol: string, explicit: number | null | undefined): number {
  return explicit ?? (symbol.toUpperCase().endsWith('JPY') ? 0.01 : 0.0001);
}

interface Reconstructed {
  outcome: string;
  entry: number | null;
  profit: number | null;
  stop: number | null;
  exit: number | null;
  resolve: number | null;
  atr: number | null;
}

/** `BarrierTargetBuilder.Build` for one decision over the preview bars (readable = the preview length). */
export function reconstructTarget(
  p: StudyPreview,
  i: number,
  t: TargetSettings,
  atr: readonly number[],
): Reconstructed {
  const n = p.times.length;
  const a = atr[i];
  if (!Number.isFinite(a) || a <= 0)
    return {
      outcome: 'NoAtr',
      entry: null,
      profit: null,
      stop: null,
      exit: null,
      resolve: null,
      atr: null,
    };
  if (i + 1 >= n)
    return {
      outcome: 'NoEntryBar',
      entry: null,
      profit: null,
      stop: null,
      exit: null,
      resolve: null,
      atr: a,
    };
  const forward = t.type === 'longForwardReturn' || t.type === 'shortForwardReturn';
  const isLong = t.type === 'longBarrierFirst' || t.type === 'longForwardReturn';
  const last = i + t.horizonBars;
  const entry = isLong ? p.open[i + 1] + t.spreadPrice : p.open[i + 1];
  if (forward) {
    if (last >= n)
      return {
        outcome: 'Censored',
        entry,
        profit: null,
        stop: null,
        exit: null,
        resolve: null,
        atr: a,
      };
    const exit = isLong ? p.close[last] : p.close[last] + t.spreadPrice;
    return { outcome: 'Horizon', entry, profit: null, stop: null, exit, resolve: last, atr: a };
  }
  const profit = isLong ? entry + t.profitAtr * a : entry - t.profitAtr * a;
  const stop = isLong ? entry - t.stopAtr * a : entry + t.stopAtr * a;
  for (let j = i + 1; j <= last; j++) {
    if (j >= n) break;
    const open = isLong ? p.open[j] : p.open[j] + t.spreadPrice;
    const high = isLong ? p.high[j] : p.high[j] + t.spreadPrice;
    const low = isLong ? p.low[j] : p.low[j] + t.spreadPrice;
    if (j > i + 1) {
      if (isLong ? open <= stop : open >= stop)
        return { outcome: 'StopGap', entry, profit, stop, exit: open, resolve: j, atr: a };
      if (isLong ? open >= profit : open <= profit)
        return { outcome: 'Profit', entry, profit, stop, exit: profit, resolve: j, atr: a };
    }
    if (isLong ? low <= stop : high >= stop)
      return { outcome: 'Stop', entry, profit, stop, exit: stop, resolve: j, atr: a };
    if (isLong ? high >= profit : low <= profit)
      return { outcome: 'Profit', entry, profit, stop, exit: profit, resolve: j, atr: a };
  }
  if (last >= n)
    return { outcome: 'Censored', entry, profit, stop, exit: null, resolve: null, atr: a };
  return {
    outcome: 'Timeout',
    entry,
    profit,
    stop,
    exit: isLong ? p.close[last] : p.close[last] + t.spreadPrice,
    resolve: last,
    atr: a,
  };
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

/** Everything the inspector shows for preview bar `index`. */
export function inspectBar(
  ctx: InspectorContext,
  index: number,
  atr?: readonly number[],
): BarInspection | null {
  const p = ctx.preview;
  if (index < 0 || index >= p.times.length) return null;
  const dur = TIMEFRAME_MS[ctx.timeframe] ?? 3_600_000;
  const openMs = Date.parse(p.times[index]);
  const decisionMs = openMs + dur;
  const a = atr ?? wilderAtr(p.high, p.low, p.close, ctx.target.atrPeriod);

  const inputs: InputValue[] = Object.keys(p.features)
    .sort()
    .map((name) => ({
      name,
      value: p.features[name][index] ?? null,
      sets: Object.entries(ctx.featureSets)
        .filter(([, outs]) => outs.includes(name))
        .map(([s]) => s),
      sourceFromUtc: iso(openMs),
      sourceToUtc: iso(decisionMs),
      availableAtUtc: iso(decisionMs),
      availabilityBasis: 'decisionClock',
    }));

  const outcome = p.outcomes[index] ?? 'Unknown';
  const netR = p.netR[index] ?? null;
  const r = reconstructTarget(p, index, ctx.target, a);
  const matches = outcome === 'Unknown' ? null : r.outcome === outcome;
  const forward =
    ctx.target.type === 'longForwardReturn' || ctx.target.type === 'shortForwardReturn';
  const label: 0 | 1 | null = UNLABELLED_OUTCOMES[outcome]
    ? null
    : forward
      ? netR != null && netR > 0 && netR >= (ctx.target.returnAtr ?? 0)
        ? 1
        : 0
      : outcome === 'Profit'
        ? 1
        : 0;
  const entryIndex = index + 1 < p.times.length ? index + 1 : null;
  const lastIndex = index + ctx.target.horizonBars;
  const resolve = matches ? r.resolve : null;
  const pathEnd = Math.min(p.times.length - 1, resolve ?? lastIndex);
  const path: PathBar[] = [];
  if (entryIndex != null) {
    for (let j = entryIndex; j <= pathEnd; j++)
      path.push({
        index: j,
        openUtc: p.times[j],
        open: p.open[j],
        high: p.high[j],
        low: p.low[j],
        close: p.close[j],
      });
  }
  const target: TargetInspection = {
    type: ctx.target.type,
    outcome,
    label,
    netR,
    unlabelledReason: UNLABELLED_OUTCOMES[outcome] ?? null,
    entryIndex,
    entryUtc: entryIndex != null ? p.times[entryIndex] : null,
    entryPrice: r.entry,
    profitPrice: r.profit,
    stopPrice: r.stop,
    exitPrice: matches ? r.exit : null,
    atr: r.atr,
    horizonEndIndex: lastIndex < p.times.length ? lastIndex : null,
    horizonEndUtc: lastIndex < p.times.length ? iso(Date.parse(p.times[lastIndex]) + dur) : null,
    resolveIndex: resolve,
    resolveUtc: resolve != null ? iso(Date.parse(p.times[resolve]) + dur) : null,
    path,
    pathTruncated: (resolve ?? lastIndex) > p.times.length - 1,
    matchesEngine: matches,
    reconstructedOutcome: r.outcome,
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
    label !== null,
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
