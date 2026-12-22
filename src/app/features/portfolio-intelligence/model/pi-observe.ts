/**
 * PI-5 "Observe" decisions — pure (specs drive them). The engine registers, shadows and scores; the console reads its stored
 * JSON defensively and keeps three things apart that must never blur: the live account's ACTUAL fills, the HYPOTHETICAL
 * shadow paths replayed from the frozen start, and the four separate scores. Nothing PI-5 does is applied.
 */
import type {
  AuthorityCriterion,
  CalibrationReport,
  Measured,
  PortfolioDecision,
  PortfolioDecisionFollowUp,
  PortfolioDecisionOption,
  PortfolioDecisionScore,
  ScoreRatio,
} from '../types/pi-observe.types';
import { utc } from './pi-logic';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);

export const HALT_WORD = 'HALT';

export const DISPOSITION_TEXT: Record<string, string> = {
  Keep: 'Keep (no change)',
  Defer: 'Defer',
  Shadow: 'Shadow (observe the proposal)',
  Restrict: 'Restrict',
  Apply: 'Apply',
};

export const DECISION_STATUS_TONE: Record<string, Tone> = {
  Registered: 'info',
  Shadowing: 'info',
  AwaitingScore: 'warn',
  Scored: 'ok',
  Unscorable: 'bad',
  Halted: 'muted',
};

export const OUTCOME_TEXT: Record<string, string> = {
  Beneficial: 'Beneficial',
  Harmful: 'Harmful',
  NotWorthwhile: 'Not worthwhile (below the minimum worthwhile change)',
  NoChangeValuable: 'Keeping was right',
  NoChangeMissedImprovement: 'Keeping missed an improvement',
};

export const OUTCOME_TONE: Record<string, Tone> = {
  Beneficial: 'ok',
  NoChangeValuable: 'ok',
  NotWorthwhile: 'warn',
  NoChangeMissedImprovement: 'warn',
  Harmful: 'bad',
};

export const ROLE_TEXT: Record<string, string> = {
  Previous: 'Previous (live) policy',
  Proposal: 'Proposal the rule named',
  Rejected: 'Rejected alternative',
  Control: 'Control',
  DeferOption: 'Defer option',
};

/** Scored, unscorable and halted decisions are terminal: there is nothing to halt. */
export function isTerminal(status: string): boolean {
  return status === 'Scored' || status === 'Unscorable' || status === 'Halted';
}

export function signed(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const s = v.toFixed(digits);
  return v > 0 ? `+${s}` : s;
}

/** A signed amount labelled with its currency when the engine sent one ("+12.50 USD"); a missing value stays "—". */
export function amount(
  v: number | null | undefined,
  currency: string | null | undefined,
  digits = 2,
): string {
  const t = signed(v, digits);
  return t !== '—' && currency ? `${t} ${currency}` : t;
}

/**
 * The account currency of a decision DETAIL: the frozen state's context (`stateContext.currency`), else the frozen
 * start (`state.currency`). The list rows carry neither (engine gap) — null there, never a guess.
 */
export function decisionCurrency(
  d: Pick<PortfolioDecision, 'stateContext' | 'state'> | null | undefined,
): string | null {
  for (const doc of [d?.stateContext, d?.state]) {
    const c = isObj(doc) ? doc['currency'] : null;
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return null;
}

/** Whether a decision changed a live account, in words (the list's "Live account" column and the decision banner). */
export interface DecisionLiveState {
  /** True once PI-6 applied the decision's change to the account's allocation. */
  live: boolean;
  /** The state in words: "Applied to the live account" / "Not applied (observe only)" / "Halted — not applied". */
  label: string;
  /** When it was applied (or halted), UTC with the zone written; null otherwise. */
  at: string | null;
}

export function decisionLiveState(
  d: Pick<PortfolioDecision, 'appliedAtUtc' | 'haltedAtUtc'>,
): DecisionLiveState {
  if (d.appliedAtUtc)
    return { live: true, label: 'Applied to the live account', at: utc(d.appliedAtUtc) };
  if (d.haltedAtUtc) return { live: false, label: 'Halted — not applied', at: utc(d.haltedAtUtc) };
  return { live: false, label: 'Not applied (observe only)', at: null };
}

export function pct(v: number | null | undefined, digits = 1): string {
  return v === null || v === undefined || !Number.isFinite(v)
    ? '—'
    : `${(v * 100).toFixed(digits)} %`;
}

export interface OptionRow {
  option: PortfolioDecisionOption;
  role: string;
  /** Why it was not chosen: the constraint that ruled it out, else the rejection reason; null for the chosen / live one. */
  ruledOut: string | null;
  interval: string;
  /** In the shadow population, with its inclusion probability (Horvitz–Thompson). */
  shadow: string | null;
}

/** Every alternative, in the engine's order, each with what ruled it out and its registered prediction. */
export function optionRows(
  options: readonly PortfolioDecisionOption[] | null | undefined,
  currency: string | null = null,
): OptionRow[] {
  return [...(options ?? [])]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((o) => ({
      option: o,
      role: ROLE_TEXT[o.role] ?? String(o.role),
      ruledOut: o.isChosen ? null : (o.ruledOutByConstraint ?? o.rejectedReason ?? null),
      interval:
        o.predictedLow !== null && o.predictedHigh !== null
          ? `${signed(o.expectedEffect)} [${signed(o.predictedLow)}, ${signed(o.predictedHigh)}]${currency ? ` ${currency}` : ''}`
          : amount(o.expectedEffect, currency),
      shadow: o.shadowSelected
        ? `shadowed (p = ${o.inclusionProbability.toFixed(2)}${o.samplingReason ? `, ${o.samplingReason}` : ''})`
        : null,
    }));
}

/** A free-form engine document as label → text rows (nested values as compact JSON). */
export function docRows(v: unknown): { key: string; value: string }[] {
  if (Array.isArray(v))
    return v.map((x, i) => ({
      key: String(i + 1),
      value: typeof x === 'string' ? x : JSON.stringify(x),
    }));
  if (isObj(v))
    return Object.entries(v).map(([key, x]) => ({
      key,
      value:
        x === null || x === undefined
          ? '—'
          : typeof x === 'string'
            ? x
            : typeof x === 'number' || typeof x === 'boolean'
              ? String(x)
              : JSON.stringify(x),
    }));
  return [];
}

export interface HypotheticalPath {
  ordinal: number;
  label: string;
  role: string;
  isLive: boolean;
  isChosen: boolean;
  net: number | null;
  costs: number | null;
  maxDrawdownPct: number | null;
  jointLossDays: number | null;
  turnover: number | null;
  taken: number | null;
  refused: number | null;
  /**
   * The path's taken fills that exist in the record at this size (Recorded) and those only this replay produces (Hypothetical) —
   * the engine's counts (`pi-fill-origin/1`); null on a follow-up computed before they were stored ("not recorded", never derived).
   */
  recordedFillCount: number | null;
  hypotheticalFillCount: number | null;
  /** Against the previous policy's path (both hypothetical, from the same frozen start). */
  netEffect: number | null;
  mechanism: string | null;
  firstDivergence: string | null;
}

/** The HYPOTHETICAL shadow paths of a follow-up (`shadow` = `ShadowSnapshot`): replayed fills, never the account's. */
export function hypotheticalPaths(
  f: Pick<PortfolioDecisionFollowUp, 'shadow'>,
): HypotheticalPath[] {
  if (!isObj(f.shadow)) return [];
  const diffs = arr(f.shadow['differences']);
  return arr(f.shadow['paths']).map((p) => {
    const ordinal = num(p['ordinal']) ?? 0;
    const d = diffs.find((x) => num(x['ordinal']) === ordinal);
    const first = d && isObj(d['first']) ? str(d['first']['label']) : null;
    return {
      ordinal,
      label: String(p['label'] ?? `option ${ordinal}`),
      role: ROLE_TEXT[String(p['role'])] ?? String(p['role'] ?? '—'),
      isLive: p['isLive'] === true,
      isChosen: p['isChosen'] === true,
      net: num(p['net']),
      costs: num(p['costs']),
      maxDrawdownPct: num(p['maxDrawdownPct']),
      jointLossDays: num(p['jointLossDays']),
      turnover: num(p['turnover']),
      taken: num(p['taken']),
      refused: num(p['refused']),
      recordedFillCount: num(p['recordedFillCount']),
      hypotheticalFillCount: num(p['hypotheticalFillCount']),
      netEffect: d ? num(d['netEffect']) : null,
      mechanism: d ? str(d['mechanism']) : null,
      firstDivergence: first,
    };
  });
}

export function shadowNotes(f: Pick<PortfolioDecisionFollowUp, 'shadow'>): string[] {
  return isObj(f.shadow) && Array.isArray(f.shadow['notes']) ? f.shadow['notes'].map(String) : [];
}

export interface ActualAccountView {
  net: number | null;
  costs: number | null;
  fills: number | null;
  openAtDecision: number | null;
  notes: string[];
}

/** The live account's ACTUAL result in the window (closed real positions) — never merged with a hypothetical path. */
export function actualAccount(
  f: Pick<PortfolioDecisionFollowUp, 'realised' | 'actualNet' | 'actualCosts'>,
): ActualAccountView {
  const a = isObj(f.realised) && isObj(f.realised['actual']) ? f.realised['actual'] : {};
  const fills =
    isObj(f.realised) && Array.isArray(f.realised['fills']) ? f.realised['fills'].length : null;
  return {
    net: f.actualNet ?? num(a['net']),
    costs: f.actualCosts ?? num(a['costs']),
    fills: num(a['fills']) ?? fills,
    openAtDecision: num(a['openAtDecision']),
    notes: Array.isArray(a['notes']) ? (a['notes'] as unknown[]).map(String) : [],
  };
}

export interface AssumptionRow {
  key: string;
  holds: boolean;
  brokenAtUtc: string | null;
  detectedAtUtc: string | null;
  evidence: string;
}

/** Each assumption with when the data broke it and when a follow-up saw it (detection delay). */
export function assumptionRows(v: unknown): AssumptionRow[] {
  const rows = Array.isArray(v)
    ? v
    : isObj(v) && Array.isArray(v['assumptions'])
      ? v['assumptions']
      : [];
  return (rows as unknown[]).filter(isObj).map((a) => ({
    key: String(a['key'] ?? '—'),
    holds: a['holds'] !== false,
    brokenAtUtc: str(a['brokenAtUtc']),
    detectedAtUtc: str(a['detectedAtUtc']),
    evidence: String(a['evidence'] ?? ''),
  }));
}

export interface ScoreRow {
  key: 'retrieval' | 'numbers' | 'interpretation' | 'action';
  label: string;
  value: number;
}

/** The four scores, separately (never one blended number). */
export function scoreRows(s: PortfolioDecisionScore): ScoreRow[] {
  return [
    {
      key: 'retrieval',
      label: 'Retrieval (was the right evidence used?)',
      value: s.retrievalScore,
    },
    { key: 'numbers', label: 'Numbers (did the prediction hold?)', value: s.numbersScore },
    {
      key: 'interpretation',
      label: 'Interpretation (was the mechanism right?)',
      value: s.interpretationScore,
    },
    { key: 'action', label: 'Action (was the disposition right?)', value: s.actionScore },
  ];
}

/** "Would doing nothing have been better?" — its own answer, with the margin. */
export function doingNothingText(
  s: Pick<PortfolioDecisionScore, 'doingNothingBetter' | 'doingNothingMargin'>,
  currency: string | null = null,
): string {
  if (s.doingNothingBetter === null) return 'Not determinable from the stored outcome.';
  const m =
    s.doingNothingMargin !== null ? ` (margin ${amount(s.doingNothingMargin, currency)})` : '';
  return s.doingNothingBetter
    ? `Yes — doing nothing would have been better${m}.`
    : `No — the decision beat doing nothing${m}.`;
}

/** A mean with its denominator: "1.20 % (n = 12)"; nothing measured says so. */
export function measuredText(m: Measured | null | undefined, digits = 2): string {
  if (!m) return '—';
  if (m.value === null) return `not measured (n = ${m.n})`;
  const units = m.units && m.units !== 'ratio' ? ` ${m.units}` : '';
  return `${m.value.toFixed(digits)}${units} (n = ${m.n})`;
}

/** A count out of its denominator: "2 of 9"; an empty denominator is "none of 0", never a percentage. */
export function ratioText(r: ScoreRatio | null | undefined): string {
  if (!r) return '—';
  if (r.denominator === 0) return 'none of 0';
  return `${r.count} of ${r.denominator} (${pct(r.count / r.denominator, 0)})`;
}

/** Calibration with denominators: coverage and its Wilson interval, Brier against its reference, calibration-in-the-large. */
export function calibrationText(c: CalibrationReport | null | undefined): string {
  if (!c) return '—';
  if (c.predictions === 0) return 'No scored prediction yet (0 predictions).';
  const cov =
    c.coverage !== null
      ? `${c.intervalHits} of ${c.predictions} intervals hit (${pct(c.coverage, 0)}, 95 % ${pct(c.coverageLow, 0)}–${pct(c.coverageHigh, 0)} vs nominal ${pct(c.nominalCoverage, 0)})`
      : `${c.intervalHits} of ${c.predictions} intervals hit`;
  const brier = c.brier !== null ? ` · Brier ${c.brier.toFixed(3)} (≤ ${c.brierReference})` : '';
  const itl = c.inTheLargeError !== null ? ` · in-the-large ${c.inTheLargeError.toFixed(3)}` : '';
  return cov + brier + itl;
}

export function criteriaRows(v: unknown): AuthorityCriterion[] {
  return arr(v).map((c) => ({
    key: String(c['key'] ?? '—'),
    statement: String(c['statement'] ?? ''),
    measured: String(c['measured'] ?? ''),
    bar: String(c['bar'] ?? ''),
    met: c['met'] === true,
    denominator: num(c['denominator']),
  }));
}

/** The decision's registered prediction: per option effect / interval and the horizon facts, read as rows. */
export function predictionRows(
  d: Pick<PortfolioDecision, 'prediction'>,
): { key: string; value: string }[] {
  if (!isObj(d.prediction)) return [];
  return docRows(Object.fromEntries(Object.entries(d.prediction).filter(([k]) => k !== 'options')));
}

export function haltProblems(reason: string, typed: string): string[] {
  const p: string[] = [];
  if (!reason.trim()) p.push('Give a reason.');
  else if (reason.trim().length > 1000) p.push('The reason is at most 1000 characters.');
  if (typed.trim() !== HALT_WORD) p.push(`Type ${HALT_WORD} to confirm.`);
  return p;
}
