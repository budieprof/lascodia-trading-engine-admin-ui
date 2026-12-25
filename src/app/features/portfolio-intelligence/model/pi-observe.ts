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
 * The account currency of a decision: the engine's `currency` (list rows AND detail, contract §8); from an older engine
 * the frozen state's context (`stateContext.currency`), else the frozen start (`state.currency`) — null when none,
 * never a guess.
 */
export function decisionCurrency(
  d: Pick<PortfolioDecision, 'stateContext' | 'state' | 'currency'> | null | undefined,
): string | null {
  if (typeof d?.currency === 'string' && d.currency.trim()) return d.currency.trim();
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
  let u = m.units && m.units !== 'ratio' ? m.units : '';
  // A money measure names its currency (contract §4).
  if (m.currency) u = u.replace(/account currency/i, m.currency);
  const units = u ? ` ${u}` : '';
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

// ── Research kit v2 views (decisions, decision, scorecard) — additive; nothing above changes. ──

/** "minimumEvidence" → "Minimum evidence"; "costModel" → "Cost model" (a label for an engine key, never its value). */
export function humanKey(key: string): string {
  const s = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_.]/g, ' ')
    .trim();
  const lower = s.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** One typed fact read from an engine document (a primitive value), and what was left for the raw view. */
export interface DocFact {
  key: string;
  label: string;
  value: string;
}

export interface DocFacts {
  /** Primitive members as label → value, in the engine's order. */
  facts: DocFact[];
  /** Nested members (objects, arrays) the console has no typed view for — shown in the raw expander, never in a cell. */
  nested: string[];
  /** The whole document, pretty-printed, for the raw expander (null when there is no document). */
  raw: string | null;
}

/**
 * An engine JSON document as a typed fact grid (PI brief E9: no key/value JSON dumps). Primitive members become facts with a
 * human label (booleans read yes / no, null reads "not sent"); nested members are named and left to the raw expander.
 * `labels` overrides the label of a known key. `omit` drops keys shown elsewhere on the page.
 */
export function docFacts(
  v: unknown,
  labels: Readonly<Record<string, string>> = {},
  omit: readonly string[] = [],
): DocFacts {
  if (!isObj(v))
    return { facts: [], nested: [], raw: v == null ? null : JSON.stringify(v, null, 2) };
  const facts: DocFact[] = [];
  const nested: string[] = [];
  for (const [key, x] of Object.entries(v)) {
    if (omit.includes(key)) continue;
    const label = labels[key] ?? humanKey(key);
    if (x === null || x === undefined) facts.push({ key, label, value: 'not sent' });
    else if (typeof x === 'boolean') facts.push({ key, label, value: x ? 'yes' : 'no' });
    else if (typeof x === 'number' || typeof x === 'string')
      facts.push({ key, label, value: String(x) });
    else nested.push(label);
  }
  return { facts, nested, raw: JSON.stringify(v, null, 2) };
}

/**
 * How far the shadow window has run: elapsed calendar time from `shadowFromUtc` to `horizonEndUtc` at `now`, 0..1. Null
 * when either instant is missing or the window is empty. Calendar time, not trading days — the label says so.
 */
export function horizonElapsed(
  d: Pick<PortfolioDecision, 'shadowFromUtc' | 'horizonEndUtc'>,
  now: number = Date.now(),
): number | null {
  const a = Date.parse(d.shadowFromUtc ?? '');
  const b = Date.parse(d.horizonEndUtc ?? '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
  return Math.min(1, Math.max(0, (now - a) / (b - a)));
}

/**
 * The option the decision's prediction is about: the proposal the rule named, else the chosen one, else the first. Null when
 * the detail lists no option.
 */
export function headlineOption(
  options: readonly PortfolioDecisionOption[] | null | undefined,
): PortfolioDecisionOption | null {
  const list = [...(options ?? [])].sort((a, b) => a.ordinal - b.ordinal);
  return list.find((o) => o.role === 'Proposal') ?? list.find((o) => o.isChosen) ?? list[0] ?? null;
}

/** A kit tone for a decision status / outcome tone ('muted' of the older map reads 'neutral'). */
export function kitTone(t: Tone | undefined): 'ok' | 'warn' | 'bad' | 'info' | 'neutral' {
  return !t || t === 'muted' ? 'neutral' : t;
}

// ── scorecard ──

export interface PopulationSegment {
  key: 'pending' | 'awaitingScore' | 'scored' | 'unscorable' | 'halted';
  label: string;
  count: number;
  tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral';
}

/** The registered population split by where each decision is (the engine's counts; the bar draws their shares). */
export function populationSegments(p: {
  pending: number;
  awaitingScore: number;
  scored: number;
  unscorable: number;
  halted: number;
}): PopulationSegment[] {
  return [
    { key: 'pending', label: 'Pending (shadowing)', count: p.pending, tone: 'info' },
    { key: 'awaitingScore', label: 'Awaiting score', count: p.awaitingScore, tone: 'warn' },
    { key: 'scored', label: 'Scored', count: p.scored, tone: 'ok' },
    { key: 'unscorable', label: 'Unscorable', count: p.unscorable, tone: 'bad' },
    { key: 'halted', label: 'Halted', count: p.halted, tone: 'neutral' },
  ];
}

/** A measure as value + unit + denominator, for a fact next to its label. */
export interface MeasureFact {
  key: string;
  label: string;
  /** The value as text ("62.00", "35 %", "not measured"). */
  value: string;
  unit: string;
  /** "(n = 5)" — the denominator, always shown. */
  n: string;
  /** Sign of the value (for money / changes): +1, −1, 0, null when not measured. */
  sign: number | null;
}

/**
 * One `Measured` for reading: the engine's unit words, with "account currency" replaced by the currency when the page knows
 * it (an account scorecard), shares of the risk budget as %, 0..1 scores "of 1". Not measured (value null) says so with n.
 */
/**
 * One measure as a labelled fact. Money: the measure's own `currency` (contract §4, set only on money measures) wins over
 * the page's; `mixed` (the organisation's accounts differ) labels the amount "mixed currencies" instead of any one.
 */
export function measureFact(
  key: string,
  label: string,
  m: Measured | null | undefined,
  currency: string | null = null,
  digits = 2,
  mixed = false,
): MeasureFact {
  if (!m) return { key, label, value: 'not sent', unit: '', n: '', sign: null };
  const n = `(n = ${m.n})`;
  if (m.value === null) return { key, label, value: 'not measured', unit: '', n, sign: null };
  let units = m.units ?? '';
  const value = m.value;
  let text: string;
  if (/^share\b/i.test(units) || units === 'ratio') {
    text = `${(value * 100).toFixed(1)}`;
    units = units === 'ratio' ? '%' : `% ${units.replace(/^share\s*/i, '')}`.trim();
  } else if (units === '0..1') {
    text = value.toFixed(digits);
    units = 'of 1';
  } else {
    text = value.toFixed(digits);
    const ccy = m.currency ?? currency;
    if (mixed && /account currency/i.test(units))
      units = units.replace(/account currency/i, 'mixed currencies');
    else if (ccy) units = units.replace(/account currency/i, ccy);
  }
  return { key, label, value: text, unit: units, n, sign: Math.sign(value) };
}

/** A ratio fact ("2 of 12 (17 %)" / "none of 0"). */
export function ratioFact(
  key: string,
  label: string,
  r: ScoreRatio | null | undefined,
): MeasureFact {
  return { key, label, value: ratioText(r), unit: '', n: '', sign: null };
}

export interface MeasureGroup {
  key: 'value' | 'risk' | 'process' | 'detection';
  title: string;
  hint: string;
  facts: MeasureFact[];
}

/**
 * Every measure of a scorecard group, grouped as the brief asks (Value · Risk · Process scores · Detection), each fact keeping
 * the key the console always used (`pi-sc-m-<key>`). Nothing is added up across groups.
 */
export function measureGroups(
  g: {
    decisions: number;
    changes: number;
    noChange: number;
    incrementalNetTotal: Measured;
    incrementalNetMean: Measured;
    noChangeValueMean: Measured;
    drawdownDepthChangePct: Measured;
    drawdownDurationChangeDays: Measured;
    jointLossDaysChange: Measured;
    turnover: Measured;
    actualCosts: Measured;
    unusedCapacityShare: Measured;
    falseAdmissions: ScoreRatio;
    missedOpportunities: ScoreRatio;
    detectionDelayHours: Measured;
    retrievalScore: Measured;
    numbersScore: Measured;
    interpretationScore: Measured;
    actionScore: Measured;
    doingNothingBetter: ScoreRatio;
  },
  currency: string | null = null,
  mixed = false,
): MeasureGroup[] {
  return [
    {
      key: 'value',
      title: 'Value',
      hint: 'What the decisions added against the incumbent, and whether keeping was right.',
      facts: [
        {
          key: 'decisions',
          label: 'Decisions (changes / no change)',
          value: `${g.decisions}`,
          unit: '',
          n: `(${g.changes} / ${g.noChange})`,
          sign: null,
        },
        measureFact(
          'netTotal',
          'Incremental net vs the incumbent (total)',
          g.incrementalNetTotal,
          currency,
          2,
          mixed,
        ),
        measureFact(
          'netMean',
          'Incremental net (mean per decision)',
          g.incrementalNetMean,
          currency,
          2,
          mixed,
        ),
        measureFact(
          'noChange',
          'No-change value vs the best sampled alternative',
          g.noChangeValueMean,
          currency,
          2,
          mixed,
        ),
        ratioFact('nothing', 'Doing nothing would have been better', g.doingNothingBetter),
        measureFact('costs', 'Actual costs', g.actualCosts, currency, 2, mixed),
      ],
    },
    {
      key: 'risk',
      title: 'Risk',
      hint: 'Changes against the previous policy (proposal − previous): negative is less risk.',
      facts: [
        measureFact(
          'ddDepth',
          'Drawdown depth change',
          g.drawdownDepthChangePct,
          currency,
          2,
          mixed,
        ),
        measureFact(
          'ddDuration',
          'Drawdown duration change',
          g.drawdownDurationChangeDays,
          currency,
          2,
          mixed,
        ),
        measureFact(
          'jointLoss',
          'Joint-loss days change',
          g.jointLossDaysChange,
          currency,
          2,
          mixed,
        ),
        measureFact('turnover', 'Turnover', g.turnover, currency, 2, mixed),
        measureFact('unused', 'Unused capacity share', g.unusedCapacityShare, currency, 2, mixed),
      ],
    },
    {
      key: 'process',
      title: 'Process scores',
      hint: 'Four scores kept apart, each 0 to 1 — never blended into one number.',
      facts: [
        measureFact('retrieval', 'Retrieval score', g.retrievalScore, currency, 2, mixed),
        measureFact('numbers', 'Numbers score', g.numbersScore, currency, 2, mixed),
        measureFact(
          'interpretation',
          'Interpretation score',
          g.interpretationScore,
          currency,
          2,
          mixed,
        ),
        measureFact('action', 'Action score', g.actionScore, currency, 2, mixed),
      ],
    },
    {
      key: 'detection',
      title: 'Detection',
      hint: 'How often a change was admitted wrongly or an improvement missed, and how fast a broken assumption was seen.',
      facts: [
        ratioFact('falseAdmissions', 'False admissions', g.falseAdmissions),
        ratioFact('missed', 'Missed opportunities', g.missedOpportunities),
        measureFact('detection', 'Detection delay', g.detectionDelayHours, currency, 2, mixed),
      ],
    },
  ];
}
