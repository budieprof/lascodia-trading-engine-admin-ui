/**
 * SMX SX-2 Market Intelligence — the console's decisions, pure (specs drive them). Nothing here derives a figure the
 * engine did not send: rates are the engine's (`errorRate`, `baselineErrorRate` …) with their counts beside them, the
 * comparison difference is the engine's `result.difference` (never re-computed from list figures), and no interval is
 * computed (owner decision O1: show counts with each error rate).
 */
import { HttpErrorResponse } from '@angular/common/http';

import type { ResponseData } from '@core/api/api.types';
import {
  NOT_SENT,
  duration,
  num,
  rkSeriesColor,
  signed,
  spaced,
  type RkState,
  type RkTone,
} from '@shared/components/research-kit';
import {
  failureState,
  type PanelState,
  type PanelStatus,
} from '@features/research-studio/model/panel-state';

import {
  MARKET_REGIMES,
  type MarketIntelligenceStatus,
  type MarketRegime,
  type MiStrategyNameState,
  type RegimeComparison,
  type RegimeComparisonStatus,
  type RegimeComparisonVerdict,
  type RegimeConsumerKind,
  type RegimeDeclineDiagnosis,
  type RegimeDecisionMode,
  type RegimeDimension,
  type RegimeInterpretation,
  type RegimeInterpretationDetails,
  type RegimeInterpretationMethod,
  type RegimeRecord,
  type RegimeRecordInputs,
} from '../types/market.types';

/** The area root. */
export const MARKET_AREA = '/strategy-intelligence/market';
/** The organisation switch (layered config key). */
export const MI_ENABLED_KEY = 'Smx:MarketIntelligence:Enabled';
/** The config page deep link for the organisation switch. */
export const MI_ENABLED_CONFIG_ROUTE = '/engine-config';
/** Comparison pages poll this often while a comparison is Queued or Running (no SX-2 hub event). */
export const MI_POLL_MS = 10_000;
/** The one honest RI link (no RI id is in any SX-2 DTO). */
export const RI_PROGRAMMES = '/research-studio/intelligence/programmes';

// ── Regimes ──

const REGIME_WORDS: Record<MarketRegime, string> = {
  Trending: 'Trending',
  Ranging: 'Ranging',
  HighVolatility: 'High volatility',
  LowVolatility: 'Low volatility',
  Crisis: 'Crisis',
  Breakout: 'Breakout',
};

/** "High volatility"; null / undefined = "no classification" (never blank, never "Ranging"). */
export function regimeLabel(r: string | null | undefined): string {
  if (r === null || r === undefined || r === '') return 'no classification';
  return REGIME_WORDS[r as MarketRegime] ?? spaced(r);
}

/** The regime's FIXED categorical slot (enum order) — colour follows the regime, never its rank. −1 = none / unknown. */
export function regimeSlot(r: string | null | undefined): number {
  return r ? (MARKET_REGIMES as readonly string[]).indexOf(r) : -1;
}

/** The regime's colour in the kit palette; null for "no classification" (drawn hollow / dashed). */
export function regimeColor(r: string | null | undefined, dark: boolean): string | null {
  const s = regimeSlot(r);
  return s < 0 ? null : rkSeriesColor(s, dark);
}

// ── Consumers, methods, modes ──

/** The 13 consumer keys (engine `RegimeConsumers.All`) in plain words. */
export const CONSUMER_LABELS: Readonly<Record<string, string>> = {
  'strategy.blocked-regimes': 'Blocked regimes (strategy evaluation)',
  'strategy.evaluation-regime': 'Regime handed to the strategy',
  'symbol.regime-coherence': 'Cross-timeframe coherence (symbol)',
  'signal.mtf-confirmation': 'Higher-timeframe confirmation',
  'signal.archetype-gate': 'Archetype gate',
  'model.regime-routing': 'Model routing',
  'model.feature-standardisation': 'Feature standardisation',
  'model.hot-swap': 'Model hot swap',
  'model.transition-guard': 'Regime transition guard',
  'strategy.health': 'Strategy health judgement',
  'position.regime-management': 'Open-position management',
  'account.patient-trader': 'Patient-trader desk',
  'strategy.script-regime': 'Pine script lascodia.regime()',
};

export function consumerLabel(key: string | null | undefined): string {
  if (!key) return NOT_SENT;
  return CONSUMER_LABELS[key] ?? key;
}

export function consumerKindState(kind: RegimeConsumerKind | string | null | undefined): RkState {
  return { tone: 'neutral', label: kind ? String(kind) : 'unknown kind' };
}

const METHOD_WORDS: Record<RegimeInterpretationMethod, string> = {
  Hindsight: 'Hindsight',
  Reclassified: 'Reclassified',
  Revised: 'Revised',
  Operator: 'Operator',
};

/** What each later view is (engine enum docs). */
export const METHOD_HELP: Readonly<Record<RegimeInterpretationMethod, string>> = {
  Hindsight:
    'The conditions actually realised over the error horizon (3 bars of the resolution), classified deterministically.',
  Reclassified: 'A different classifier version applied to the inputs available at the decision.',
  Revised:
    'The same classifier version re-run on the inputs as stored now (revised or late candles).',
  Operator: "A person's note (smx.manage). The module never waits for it.",
};

export function methodLabel(m: string | null | undefined): string {
  return m ? (METHOD_WORDS[m as RegimeInterpretationMethod] ?? spaced(m)) : NOT_SENT;
}

export function modeState(mode: RegimeDecisionMode | string | null | undefined): RkState {
  switch (mode) {
    case 'Live':
      return { tone: 'accent', label: 'Live', hint: 'The decision was taken on a live account.' };
    case 'Paper':
      return { tone: 'neutral', label: 'Paper' };
    case 'Shadow':
      return { tone: 'neutral', label: 'Shadow', hint: 'A shadow decision: nothing was sent.' };
    default:
      return { tone: 'neutral', label: mode ? String(mode) : 'unknown mode' };
  }
}

// ── Units ──

/** Confidence / uncertainty (0..1) as "62 %"; null = "—". */
export function pct(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return NOT_SENT;
  return `${num(v * 100, digits)} %`;
}

/** A 0..1 Brier-style measure to 3 dp. */
export function brier(v: number | null | undefined): string {
  return v === null || v === undefined || !Number.isFinite(v) ? NOT_SENT : num(v, 3);
}

/**
 * An error rate WITH its denominator: "12 % (6 of 50 scorable)"; nothing scorable = "— (none scorable)". The rate is
 * the engine's when given; otherwise errors ÷ scorable from the same two counts (never an interval — owner O1).
 */
export function errorRateText(
  errors: number | null | undefined,
  scorable: number | null | undefined,
  rate?: number | null,
): string {
  if (scorable === null || scorable === undefined) return NOT_SENT;
  if (scorable === 0) return '— (none scorable)';
  const r = rate ?? (errors == null ? null : errors / scorable);
  return `${pct(r)} (${num(errors ?? null)} of ${num(scorable)} scorable)`;
}

/** Mean R with sign: "+0.42 R". */
export function rText(v: number | null | undefined): string {
  return signed(v, 'R', 2);
}

/** A change in percentage points between two 0..1 rates: "+18 pp". */
export function ppDelta(from: number | null | undefined, to: number | null | undefined): string {
  if (from == null || to == null) return NOT_SENT;
  return signed((to - from) * 100, 'pp', 0);
}

/** A classifier version shortened for a cell ("Configurable/3#a1b2c3d4…" keeps kind and code version). */
export function shortVersion(v: string | null | undefined, keep = 8): string {
  if (!v) return NOT_SENT;
  const hash = v.indexOf('#');
  if (hash < 0 || v.length - hash - 1 <= keep) return v;
  return `${v.slice(0, hash + 1 + keep)}…`;
}

/** The detector-error page for a version (a query param: versions contain `/` and `#`). */
export function versionLink(v: string | null | undefined): {
  route: string[];
  queryParams: Record<string, string>;
} | null {
  return v ? { route: [MARKET_AREA, 'classifiers', 'errors'], queryParams: { version: v } } : null;
}

// ── Freshness and agreement ──

/** "12 min 04 s before the decision" (+ "stale"), "classification time not sent" or "no classification". */
export function stalenessText(
  r: Pick<RegimeRecord, 'stalenessSeconds' | 'isStale' | 'regime'>,
): string {
  if (r.stalenessSeconds === null || r.stalenessSeconds === undefined)
    return r.regime ? 'classification time not sent' : 'no classification';
  const d = `${duration(r.stalenessSeconds)} old`;
  return r.isStale ? `${d} · stale` : d;
}

export function staleState(r: Pick<RegimeRecord, 'isStale'>): RkState | null {
  return r.isStale
    ? {
        tone: 'warn',
        label: 'Stale',
        hint: "The classification was older than its resolution's coverage when the consumer used it.",
      }
    : null;
}

export interface Agreement {
  readonly state: RkState;
  /** Count per method ("Hindsight" → 1). */
  readonly byMethod: readonly { method: string; count: number }[];
  readonly disagree: number;
  readonly agree: number;
}

/**
 * The later views of a record, summed up from the interpretations the engine SENT (as of the read): disagrees (info — a
 * later view, not a failure) when any `agreesWithRecord === false`; agrees (ok) when every view that compared agrees;
 * "none yet" with no view; "not compared" when no view could compare (a null regime on either side).
 */
export function agreementOf(list: readonly RegimeInterpretation[] | null | undefined): Agreement {
  const rows = list ?? [];
  const counts = new Map<string, number>();
  for (const i of rows) counts.set(i.method, (counts.get(i.method) ?? 0) + 1);
  const byMethod = [...counts.entries()].map(([method, count]) => ({ method, count }));
  const disagree = rows.filter((i) => i.agreesWithRecord === false).length;
  const agree = rows.filter((i) => i.agreesWithRecord === true).length;
  let state: RkState;
  if (!rows.length) state = { tone: 'neutral', label: 'none yet' };
  else if (disagree)
    state = {
      tone: 'info',
      label: `${disagree} disagree${disagree === 1 ? 's' : ''}`,
      hint: 'A later view reads the label differently. The record itself never changes.',
    };
  else if (agree) state = { tone: 'ok', label: 'agrees' };
  else state = { tone: 'neutral', label: 'not compared' };
  return { state, byMethod, disagree, agree };
}

export function agreesState(v: boolean | null | undefined): RkState {
  if (v === true) return { tone: 'ok', label: 'agrees' };
  if (v === false) return { tone: 'info', label: 'disagrees' };
  return { tone: 'neutral', label: 'not compared' };
}

/** "person:jane@x" → kind + id; shown verbatim in mono (no "an agent" unless the engine says so). */
export function authorKind(author: string | null | undefined): string {
  const k = (author ?? '').split(':')[0];
  return k === 'person'
    ? 'a person'
    : k === 'machine'
      ? 'a machine identity'
      : k === 'system'
        ? 'the engine'
        : 'unknown';
}

// ── String payloads (tolerant: bad JSON = "not sent", never a guess) ──

/** A JSON string as an object; null when absent, not JSON or not an object. */
export function parseObject(s: string | null | undefined): Record<string, unknown> | null {
  if (!s || typeof s !== 'string') return null;
  try {
    const v = JSON.parse(s) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function parseInputs(s: string | null | undefined): RegimeRecordInputs | null {
  const o = parseObject(s);
  if (!o) return null;
  return {
    adx: numOrNull(o['adx']),
    atr: numOrNull(o['atr']),
    volatilityScore: numOrNull(o['volatilityScore']),
    source: strOrNull(o['source']),
    snapshotId: numOrNull(o['snapshotId']),
    classifiedAtUtc: strOrNull(o['classifiedAtUtc']),
    unknownReason: strOrNull(o['unknownReason']),
    coverageSeconds: numOrNull(o['coverageSeconds']),
    dataLimits: strOrNull(o['dataLimits']),
  };
}

export function parseDetails(s: string | null | undefined): RegimeInterpretationDetails | null {
  const o = parseObject(s);
  if (!o) return null;
  return {
    bars: numOrNull(o['bars']),
    efficiencyRatio: numOrNull(o['efficiencyRatio']),
    volatilityRatio: numOrNull(o['volatilityRatio']),
    bearishShare: numOrNull(o['bearishShare']),
    unscorableReason: strOrNull(o['unscorableReason']),
    horizonBars: numOrNull(o['horizonBars']),
    rule: strOrNull(o['rule']),
    lookback: numOrNull(o['lookback']),
    note: strOrNull(o['note']),
  };
}

/** The five dimensions in the engine's order (`RegimeDimensionBuilder.Names`). */
export const DIMENSIONS = [
  { key: 'direction', label: 'Direction' },
  { key: 'volatility', label: 'Volatility' },
  { key: 'liquidity', label: 'Liquidity' },
  { key: 'crossMarket', label: 'Cross-market' },
  { key: 'events', label: 'Events' },
] as const;

export interface DimensionRow {
  readonly key: string;
  readonly label: string;
  /** null = the record carries no such dimension (or the payload could not be read). */
  readonly dim: RegimeDimension | null;
  readonly valueText: string;
  readonly sourceText: string;
}

/** Every dimension as a row; an unknown dimension reads "unknown: <reason>", never blank. `null` = unreadable payload. */
export function parseDimensions(s: string | null | undefined): DimensionRow[] | null {
  const o = parseObject(s);
  if (!o) return null;
  return DIMENSIONS.map(({ key, label }) => {
    const raw = o[key];
    if (!raw || typeof raw !== 'object')
      return { key, label, dim: null, valueText: 'not sent', sourceText: NOT_SENT };
    const r = raw as Record<string, unknown>;
    const dim: RegimeDimension = {
      value: strOrNull(r['value']),
      uncertainty: numOrNull(r['uncertainty']),
      stalenessSeconds: numOrNull(r['stalenessSeconds']),
      unknown: r['unknown'] === true,
      reason: strOrNull(r['reason']),
      asOfUtc: strOrNull(r['asOfUtc']),
      source: strOrNull(r['source']) ?? 'capture',
    };
    const valueText = dim.unknown
      ? `unknown: ${dim.reason ?? 'no reason sent'}`
      : (dim.value ?? 'not sent');
    return { key, label, dim, valueText, sourceText: sourceLabel(dim.source) };
  });
}

export function sourceLabel(s: string | null | undefined): string {
  return s === 'as-of' ? 'rebuilt as-of' : s === 'capture' ? 'captured' : (s ?? NOT_SENT);
}

// ── Classifier versions ──

export interface ConfusionMatrix {
  /** Rows = predicted, columns = realised, in the regime order. */
  readonly regimes: readonly MarketRegime[];
  readonly cells: readonly (readonly number[])[];
  /** Keys that did not parse as two known regimes ("Predicted->Realised"), kept apart — never dropped. */
  readonly other: readonly { key: string; count: number }[];
  readonly total: number;
  readonly max: number;
  readonly diagonal: number;
}

/** `confusion` `{ "Trending->Ranging": n }` as a 6 × 6 matrix. */
export function confusionMatrix(
  confusion: Record<string, number> | null | undefined,
): ConfusionMatrix {
  const regimes = MARKET_REGIMES;
  const cells = regimes.map(() => regimes.map(() => 0));
  const other: { key: string; count: number }[] = [];
  let total = 0;
  for (const [key, raw] of Object.entries(confusion ?? {})) {
    const count = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
    total += count;
    const [p, r] = key.split('->');
    const i = regimeSlot(p);
    const j = regimeSlot(r);
    if (i < 0 || j < 0 || key.split('->').length !== 2) other.push({ key, count });
    else cells[i][j] += count;
  }
  let max = 0;
  let diagonal = 0;
  cells.forEach((row, i) =>
    row.forEach((c, j) => {
      max = Math.max(max, c);
      if (i === j) diagonal += c;
    }),
  );
  return { regimes, cells, other, total, max, diagonal };
}

// ── Decline flags ──

const DIAGNOSIS: Record<RegimeDeclineDiagnosis, RkState> = {
  // Never red: a decline flag is evidence, not an error.
  DetectorError: {
    tone: 'info',
    label: 'The detector, not the strategy',
    hint: 'The labels the strategy acted on were wrong more often; correctly-labelled results held up.',
  },
  StrategyFailure: {
    tone: 'warn',
    label: 'The strategy failed',
    hint: 'The labels were as reliable as before and results fell on correctly-labelled decisions.',
  },
  Both: {
    tone: 'warn',
    label: 'Both the detector and the strategy',
    hint: 'The error rate rose AND results fell on correctly-labelled decisions.',
  },
  Indeterminate: {
    tone: 'warn',
    label: 'Insufficient evidence',
    hint: 'Too little evidence on either side of the decline (counted, never guessed).',
  },
  NoDecline: { tone: 'neutral', label: 'No material decline' },
};

export function declineState(d: RegimeDeclineDiagnosis | string | null | undefined): RkState {
  return (
    DIAGNOSIS[d as RegimeDeclineDiagnosis] ?? { tone: 'neutral', label: d ? spaced(d) : 'unknown' }
  );
}

// ── Comparisons ──

const VERDICT: Record<RegimeComparisonVerdict, RkState> = {
  AwareBetter: { tone: 'ok', label: 'Regime-aware is better after switching costs' },
  BlindBetter: {
    tone: 'info',
    label: 'Regime-blind is better',
    hint: 'A result: knowing the regime did not help after switching costs.',
  },
  Indistinguishable: { tone: 'neutral', label: 'Indistinguishable (the interval includes zero)' },
  EpisodeDependent: {
    tone: 'warn',
    label: 'Depends on one episode',
    hint: 'The top episode carries most of it, or leaving one out flips the sign.',
  },
  Insufficient: { tone: 'warn', label: 'Insufficient evidence' },
};

export function verdictText(v: RegimeComparisonVerdict | string | null | undefined): RkState {
  if (!v) return { tone: 'neutral', label: 'No verdict yet' };
  return VERDICT[v as RegimeComparisonVerdict] ?? { tone: 'neutral', label: spaced(v) };
}

/** Short verdict words for a table cell. */
export function verdictShort(v: RegimeComparisonVerdict | string | null | undefined): RkState {
  const s = verdictText(v);
  const short: Record<string, string> = {
    AwareBetter: 'Aware better',
    BlindBetter: 'Blind better',
    Indistinguishable: 'Indistinguishable',
    EpisodeDependent: 'Episode-dependent',
    Insufficient: 'Insufficient',
  };
  return v && short[v] ? { ...s, label: short[v] } : s;
}

export function isActive(status: RegimeComparisonStatus | string | null | undefined): boolean {
  return status === 'Queued' || status === 'Running';
}

export interface ComparisonSubject {
  readonly kind: 'account' | 'backtest' | 'none';
  readonly id: number | null;
  readonly label: string;
  readonly route: (string | number)[] | null;
}

/** What a comparison replays: the account's opportunity stream, or a portfolio backtest (its own field since gap G7). */
export function comparisonSubject(
  c: Pick<RegimeComparison, 'tradingAccountId' | 'portfolioBacktestRunId'>,
): ComparisonSubject {
  if (c.tradingAccountId)
    return {
      kind: 'account',
      id: c.tradingAccountId,
      label: `Account #${c.tradingAccountId}`,
      route: ['/trading-accounts', c.tradingAccountId],
    };
  const run = c.portfolioBacktestRunId;
  if (typeof run === 'number' && run > 0)
    return {
      kind: 'backtest',
      id: run,
      label: `Portfolio backtest #${run}`,
      route: ['/portfolio-backtests', run],
    };
  return { kind: 'none', id: null, label: 'not sent', route: null };
}

export function awareModeText(m: string | null | undefined): string {
  return m === 'GateAndFlatten'
    ? 'Gate and flatten'
    : m === 'EntryGate'
      ? 'Entry gate'
      : m
        ? spaced(m)
        : NOT_SENT;
}

/** The `allowed` map as rows; empty = the engine's archetype gate. */
export function allowedRows(
  allowed: Record<string, readonly string[]> | null | undefined,
): { member: string; strategyId: number | null; regimes: string[] }[] {
  return Object.entries(allowed ?? {}).map(([member, regimes]) => {
    const id = /^s(\d+)$/.exec(member);
    return { member, strategyId: id ? Number(id[1]) : null, regimes: [...(regimes ?? [])] };
  });
}

/**
 * The engine's label sources (`RegimeAwareComparison.LabelFor` / `RegimeComparisonRunner`): `recorded` (the label the
 * consumer recorded at the decision), `recorded-classification` (a consumer classification on the timeline),
 * `point-in-time:<version>` (a reclassification with the current versioned detector — NOT what the strategy saw) and
 * `none` (no label). Anything else is shown verbatim.
 */
export function labelSourceText(s: string): string {
  if (s === 'recorded') return 'Recorded label (what the consumer acted on)';
  if (s === 'recorded-classification') return 'Consumer classification on the timeline';
  if (s.startsWith('point-in-time:'))
    return `Point-in-time reclassification (${s.slice('point-in-time:'.length)})`;
  if (s === 'none') return 'No label (unknown)';
  return s;
}

export function isReclassification(s: string): boolean {
  return s.startsWith('point-in-time');
}

// ── Realtime (gap G1: `smxMarketActivity`) ──

/** The market views a push can concern. */
export type MarketView = 'status' | 'records' | 'errors' | 'declines' | 'comparisons';

export const MARKET_VIEWS: readonly MarketView[] = [
  'status',
  'records',
  'errors',
  'declines',
  'comparisons',
];

/** `smxMarketActivity` carries the `market.*` kinds only. */
export function isMarketKind(kind: string | null | undefined): boolean {
  return !!kind && kind.startsWith('market.');
}

/** The views a kind concerns (the status totals move with every kind). Unknown `market.*` kinds re-read everything. */
export function marketViewsOf(kind: string | null | undefined): MarketView[] {
  switch (kind) {
    case 'market.recordsRecorded':
    case 'market.interpretationAdded':
      return ['status', 'records'];
    case 'market.detectorErrorsJudged':
      return ['status', 'records', 'errors'];
    case 'market.declineFlagged':
      return ['status', 'declines'];
    case 'market.comparisonQueued':
    case 'market.comparisonStarted':
    case 'market.comparisonCompleted':
    case 'market.comparisonFailed':
      return ['status', 'comparisons'];
    default:
      return [...MARKET_VIEWS];
  }
}

// ── Strategy names (gap G6: the engine sends them) ──

/**
 * A row's strategy as the engine named it: the name and id when `named`; "name withheld" when the strategy rests on
 * research hidden from you (the id stays); "strategy not found" when it no longer exists; null when the row names none.
 */
export function strategyLabel(
  id: number | null | undefined,
  name: string | null | undefined,
  state: MiStrategyNameState | null | undefined,
): string | null {
  if (!id) return null;
  if (state === 'named' && name) return `${name} (#${id})`;
  if (state === 'withheld') return `#${id} · name withheld`;
  if (state === 'notFound') return `#${id} · strategy not found`;
  return `#${id} · name not sent`;
}

/** One key per dialog / form open (gap G4): the same open retried answers the first write. */
export function newIdempotencyKey(prefix: string): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}:${rnd}`.slice(0, 120);
}

// ── Queue form (mirrors `QueueRegimeComparisonCommandValidator`) ──

export interface QueueForm {
  source: 'account' | 'backtest';
  tradingAccountId: string;
  portfolioBacktestRunId: string;
  strategyId: string;
  fromUtc: string;
  toUtc: string;
  policyKind: 'archetype' | 'explicit';
  /** member key (`s{id}`) → regimes. */
  allowed: { member: string; regimes: MarketRegime[] }[];
  recognitionDelayBars: string;
  mode: 'EntryGate' | 'GateAndFlatten';
  switchCostPerSwitch: string;
  unknownAllows: boolean;
  minConfidence: string;
}

export type QueueProblems = Partial<Record<keyof QueueForm | 'window', string>>;

const posInt = (s: string): number | null =>
  /^[1-9]\d{0,17}$/.test(s.trim()) ? Number(s.trim()) : null;

export function parseUtcInput(v: string | null | undefined): number | null {
  if (!v) return null;
  const t = Date.parse(v.length === 16 ? `${v}:00Z` : v.length === 10 ? `${v}T00:00:00Z` : v);
  return Number.isNaN(t) ? null : t;
}

/** The client's copy of the engine validator: a problem per field, or none. The engine stays the authority (`-11`). */
export function validateQueue(f: QueueForm): QueueProblems {
  const p: QueueProblems = {};
  const acct = posInt(f.tradingAccountId);
  const run = posInt(f.portfolioBacktestRunId);
  if (f.source === 'account' && acct === null)
    p.tradingAccountId = 'Name the trading account (a positive whole number).';
  if (f.source === 'backtest' && run === null)
    p.portfolioBacktestRunId = 'Name the portfolio backtest run (a positive whole number).';
  if (f.strategyId.trim() && posInt(f.strategyId) === null)
    p.strategyId = 'The strategy id is a positive whole number (or leave it blank).';
  const from = parseUtcInput(f.fromUtc);
  const to = parseUtcInput(f.toUtc);
  if (from === null) p.fromUtc = 'Give the window start (UTC).';
  if (to === null) p.toUtc = 'Give the window end (UTC).';
  if (from !== null && to !== null) {
    if (to <= from) p.window = 'The window end must be after its start.';
    else if ((to - from) / 86_400_000 > 400) p.window = 'The window may span at most 400 days.';
  }
  const delay = f.recognitionDelayBars.trim();
  if (!/^\d{1,3}$/.test(delay) || Number(delay) > 100)
    p.recognitionDelayBars = 'Recognition delay is a whole number of bars from 0 to 100.';
  const cost = f.switchCostPerSwitch.trim();
  if (cost && !(Number.isFinite(Number(cost)) && Number(cost) >= 0))
    p.switchCostPerSwitch = 'The switch cost is 0 or more (or blank for the member’s round trip).';
  const conf = f.minConfidence.trim();
  if (conf && !(Number.isFinite(Number(conf)) && Number(conf) >= 0 && Number(conf) <= 1))
    p.minConfidence = 'Minimum confidence is between 0 and 1 (or blank).';
  if (f.policyKind === 'explicit') {
    if (!f.allowed.length)
      p.allowed = 'Add at least one member, or use the engine’s archetype gate.';
    else if (f.allowed.some((a) => !/^s\d+$/.test(a.member)))
      p.allowed = 'Member keys are s{strategyId}, e.g. s42.';
  }
  return p;
}

export function queueBody(f: QueueForm) {
  const acct = f.source === 'account' ? posInt(f.tradingAccountId) : null;
  const run = f.source === 'backtest' ? posInt(f.portfolioBacktestRunId) : null;
  const from = parseUtcInput(f.fromUtc);
  const to = parseUtcInput(f.toUtc);
  const allowed =
    f.policyKind === 'explicit' && f.allowed.length
      ? Object.fromEntries(f.allowed.map((a) => [a.member, [...a.regimes]]))
      : null;
  return {
    tradingAccountId: acct,
    portfolioBacktestRunId: run,
    strategyId: f.strategyId.trim() ? posInt(f.strategyId) : null,
    fromUtc: from === null ? '' : new Date(from).toISOString(),
    toUtc: to === null ? '' : new Date(to).toISOString(),
    allowed,
    recognitionDelayBars: Number(f.recognitionDelayBars.trim() || '0'),
    mode: f.mode,
    switchCostPerSwitch: f.switchCostPerSwitch.trim() ? Number(f.switchCostPerSwitch) : null,
    unknownAllows: f.unknownAllows,
    minConfidence: f.minConfidence.trim() ? Number(f.minConfidence) : null,
  };
}

/**
 * The failure of `POST regime-comparisons`. Switched off (`Smx:MarketIntelligence:Enabled`) is HTTP 503 with `-503` —
 * the kit's disabled state (gap G5, the Studio convention). `-403` / HTTP 403 is a refusal → forbidden.
 */
export function queueFailure(resOrErr: ResponseData<unknown> | unknown): {
  status: PanelStatus;
  message: string;
} {
  const r = resOrErr as ResponseData<unknown> | null;
  if (
    r &&
    typeof r === 'object' &&
    'status' in r &&
    (r as ResponseData<unknown>).status === false &&
    !(resOrErr instanceof HttpErrorResponse)
  ) {
    const msg =
      (typeof r.message === 'string' && r.message.trim()) || 'The engine refused to queue it.';
    if (r.responseCode === '-503') return { status: 'disabled', message: msg };
    if (r.responseCode === '-403') return { status: 'forbidden', message: msg };
    if (r.responseCode === '-14') return { status: 'notFound', message: msg };
    return { status: 'error', message: msg };
  }
  const s = failureState(resOrErr, 'Could not queue the comparison.');
  return { status: s.status, message: s.message ?? 'Could not queue the comparison.' };
}

// ── The module's switches ──

export interface OffReason {
  readonly off: boolean;
  /** Which switches are off, in words ("organisation", "platform", "capture"). */
  readonly switches: readonly string[];
  readonly sentence: string;
}

/** Recording needs all three switches on. Unknown status (null) is NOT "off" — the page says it could not tell. */
export function offReason(s: MarketIntelligenceStatus | null | undefined): OffReason | null {
  if (!s) return null;
  const switches: string[] = [];
  if (!s.enabled) switches.push('organisation');
  if (!s.platformEnabled) switches.push('platform');
  if (!s.captureEnabled) switches.push('capture');
  if (!switches.length)
    return { off: false, switches, sentence: 'Recording: all three switches are on.' };
  const names = switches
    .map((w) =>
      w === 'organisation'
        ? `organisation (${MI_ENABLED_KEY})`
        : w === 'platform'
          ? 'platform'
          : 'capture',
    )
    .join(', ');
  return {
    off: true,
    switches,
    sentence: `Nothing is recorded while ${switches.length === 1 ? 'this switch is' : 'these switches are'} off: ${names}. An empty view here comes from the module being off, not from an absence of evidence.`,
  };
}

/** The shell's effective-state chip. */
export function effectiveState(
  s: MarketIntelligenceStatus | null | undefined,
  failed = false,
): RkState {
  if (failed || !s)
    return {
      tone: 'warn',
      label: 'Switch state unknown',
      hint: 'The status could not be read; the pages still load.',
    };
  const o = offReason(s)!;
  if (!o.off) return { tone: 'ok', label: 'Recording', hint: o.sentence };
  return {
    tone: 'neutral',
    label: `Switched off by an operator (${o.switches.join(', ')})`,
    hint: o.sentence,
  };
}

/** A read's empty state: the module-off words when off, else the page's own "who fills it" sentence. */
export function emptyWords(
  off: OffReason | null,
  onText: string,
): { title: string; message: string } {
  if (off?.off) return { title: 'Switched off by an operator', message: off.sentence };
  return {
    title: 'Nothing here yet',
    message: off ? onText : `${onText} (The module's switch state could not be read.)`,
  };
}

/** A failed read as a panel state, keeping the HTTP 403 (missing key) apart from the engine's words. */
export function readFailure<T>(e: unknown, fallback: string): PanelState<T> {
  return failureState<T>(e, fallback);
}

/** The tone of a mean-R delta: a fall is bad news, a rise good, none neutral. */
export function deltaTone(
  from: number | null | undefined,
  to: number | null | undefined,
): 'good' | 'bad' | 'neutral' {
  if (from == null || to == null || from === to) return 'neutral';
  return to > from ? 'good' : 'bad';
}

/** Tone for a signed money difference (aware − blind): positive good, negative bad. */
export function signTone(v: number | null | undefined): RkTone {
  if (v == null || v === 0) return 'neutral';
  return v > 0 ? 'ok' : 'warn';
}
