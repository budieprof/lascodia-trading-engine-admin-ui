/**
 * SX-5 Execution Intelligence decisions, pure (specs drive them). Every stored document is read defensively. Nothing here
 * invents a value: an unknown stage, delay or component is UNKNOWN (never 0), a component that does not apply is "not
 * applicable", and rejections / unfilled lots are HYPOTHETICAL rates beside the cost, never part of it.
 */
import type {
  CostComponents,
  CostReplayRequest,
  DivergenceAnalysis,
  DivergenceComponent,
  DivergenceRate,
  ExecutionChain,
  ExecutionDivergence,
  ExecutionStage,
} from '../types/execution.types';

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/**
 * The plan §13 bars the engine judges materiality against (MIRRORS `ExecutionIntelligenceOptions` defaults:
 * `MaterialExcessRatio` 0.25, `MinFillsForMateriality` 30, `MinSessionsForMateriality` 5). The engine does not send the
 * organisation's configured values — the console labels these as the defaults.
 */
export const MATERIALITY_DEFAULTS = { excessRatio: 0.25, fills: 30, sessions: 5 } as const;

export const ANALYSE_CONFIRM_WORD = 'ANALYSE';

// ── exact decimal arithmetic (the engine computes in C# decimal; JSON numbers keep its digits) ──

const SCALE = 18;

function toScaled(n: number): bigint {
  // `String(n)` is the shortest text that reads back as n — the engine's decimal digits as sent.
  let s = String(n);
  if (/e/i.test(s)) s = n.toFixed(SCALE);
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  const [int, frac = ''] = s.split('.');
  const digits = (int + (frac + '0'.repeat(SCALE)).slice(0, SCALE)).replace(/^0+(?=\d)/, '');
  const v = BigInt(digits || '0');
  return neg ? -v : v;
}

/** Σ values, exactly (decimal, not floating point). */
export function decimalSum(values: readonly number[]): bigint {
  return values.reduce((a, v) => a + toScaled(v), 0n);
}

/** a == b exactly as decimals. */
export function decimalEquals(a: bigint, b: number): boolean {
  return a === toScaled(b);
}

/** A scaled decimal back to text (for the "sums to" line), trailing zeros trimmed. */
export function decimalText(v: bigint): string {
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(SCALE + 1, '0');
  const int = s.slice(0, s.length - SCALE);
  const frac = s.slice(s.length - SCALE).replace(/0+$/, '');
  return `${neg ? '-' : ''}${int}${frac ? '.' + frac : ''}`;
}

// ── formatting ──

export function priceText(v: number | null | undefined): string {
  return v === null || v === undefined ? 'unknown' : String(v);
}

export function pctText(v: number | null | undefined, digits = 1): string {
  return v === null || v === undefined ? 'unknown' : `${(v * 100).toFixed(digits)} %`;
}

/** A delay in ms; null is UNKNOWN (a missing timestamp), never 0 ms. */
export function delayText(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return 'unknown';
  if (Math.abs(ms) >= 60_000) return `${(ms / 60_000).toFixed(1)} min`;
  if (Math.abs(ms) >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${ms} ms`;
}

export function stringsOf(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))) : [];
}

// ── the chain ──

export const STAGE_LABEL: Record<string, string> = {
  decision: 'Decision',
  quote: 'Quote at the decision',
  claim: 'Claim',
  submission: 'Submission',
  acknowledgement: 'Acknowledgement',
  fill: 'Fill',
};

/** The `clocks` document's key for each stage. */
const CLOCK_KEY: Record<string, string> = {
  decision: 'decision',
  quote: 'decisionQuote',
  claim: 'claim',
  submission: 'submission',
  acknowledgement: 'acknowledgement',
  fill: 'fill',
};

const QUOTE_SOURCE_LABEL: Record<string, string> = {
  None: 'no quote',
  CapturedAtClaim: 'captured at the claim',
  EaAtSend: 'EA at send',
  TickHistory: 'stored tick',
  engine: 'engine',
};

export interface StageRow {
  stage: string;
  label: string;
  known: boolean;
  atUtc: string | null;
  price: string | null;
  quote: string | null;
  source: string;
  clock: string;
  note: string | null;
}

/** The six stages with each one's clock source; a stage without a time is labelled unknown, never zero. */
export function stageRows(c: ExecutionChain): StageRow[] {
  const clocks = isObj(c.clocks) ? c.clocks : {};
  return (c.stages ?? []).map((s: ExecutionStage) => {
    const key = CLOCK_KEY[s.stage] ?? s.stage;
    const clock = str(clocks[key]);
    const quote =
      s.bid !== null || s.ask !== null ? `bid ${priceText(s.bid)} / ask ${priceText(s.ask)}` : null;
    return {
      stage: s.stage,
      label: STAGE_LABEL[s.stage] ?? s.stage,
      known: !!s.atUtc,
      atUtc: s.atUtc,
      price: s.price === null ? null : String(s.price),
      quote,
      source: s.source ? (QUOTE_SOURCE_LABEL[s.source] ?? s.source) : '—',
      clock: clock ?? (s.atUtc ? 'not stated' : 'unknown'),
      note: s.note,
    };
  });
}

export interface DelayRow {
  label: string;
  text: string;
  known: boolean;
}

export function delayRows(c: ExecutionChain): DelayRow[] {
  const rows: [string, number | null][] = [
    ['Decision → claim', c.decisionToClaimMs],
    ['Decision → submission', c.decisionToSubmitMs],
    ['Submission → acknowledgement', c.submitToAckMs],
    ['Submission → fill', c.submitToFillMs],
    ['Decision → fill', c.decisionToFillMs],
    ['Decision quote age', c.decisionQuoteAgeMs],
  ];
  return rows.map(([label, ms]) => ({
    label,
    text: delayText(ms),
    known: ms !== null && ms !== undefined,
  }));
}

const COMPONENT_KEYS = ['spread', 'delay', 'slippage', 'commission'] as const;
export type ComponentKey = (typeof COMPONENT_KEYS)[number];
export const COMPONENT_LABEL: Record<ComponentKey, string> = {
  spread: 'Spread',
  delay: 'Delay',
  slippage: 'Slippage',
  commission: 'Commission',
};

/** One component of a fill: its value, "not applicable" (a pending order's spread / delay) or "unknown". */
export function componentText(cc: CostComponents | null, key: ComponentKey): string {
  if (!cc) return 'no fill';
  const v = cc[key];
  if (v !== null && v !== undefined) return String(v);
  const na = (cc.notApplicable ?? []).map((x) => x.toLowerCase());
  return na.includes(key) ? 'not applicable' : 'unknown';
}

export interface ChainCostRow {
  key: ComponentKey;
  label: string;
  realised: string;
  assumed: string;
  excess: string;
}

export function chainCostRows(c: ExecutionChain): ChainCostRow[] {
  return COMPONENT_KEYS.map((key) => ({
    key,
    label: COMPONENT_LABEL[key],
    realised: componentText(c.realised, key),
    assumed: componentText(c.assumed, key),
    excess: componentText(c.excess, key),
  }));
}

export interface SumCheck {
  /** Every part known: the sum could be checked. */
  checkable: boolean;
  /** Σ parts == the engine's total, exactly. */
  exact: boolean;
  sum: string | null;
  total: string;
}

/**
 * A fill's realised cost adds up: spread + delay + slippage + commission = total (and the first three = shortfall). The
 * console re-adds the engine's own numbers exactly; a missing part makes the total unknown (never a partial sum).
 */
export function chainSumCheck(cc: CostComponents | null): SumCheck {
  if (!cc) return { checkable: false, exact: false, sum: null, total: 'no fill' };
  const parts = COMPONENT_KEYS.map((k) => cc[k]);
  const total = cc.total ?? null;
  if (parts.some((p) => p === null || p === undefined) || total === null)
    return {
      checkable: false,
      exact: false,
      sum: null,
      total: total === null ? 'unknown' : String(total),
    };
  const sum = decimalSum(parts as number[]);
  return {
    checkable: true,
    exact: decimalEquals(sum, total),
    sum: decimalText(sum),
    total: String(total),
  };
}

export interface HypotheticalView {
  unfilledLots: number | null;
  intendedLots: number | null;
  intendedPrice: number | null;
  note: string | null;
}

/** The part of the order with NO actual fill (rejected / unfilled lots): hypothetical, never a cost. */
export function hypotheticalOf(c: ExecutionChain): HypotheticalView | null {
  if (!isObj(c.hypothetical)) return null;
  const h = c.hypothetical;
  const v = {
    unfilledLots: num(h['unfilledLots']),
    intendedLots: num(h['intendedLots']),
    intendedPrice: num(h['intendedPrice']),
    note: str(h['note']),
  };
  return v.unfilledLots === null && v.intendedLots === null && v.intendedPrice === null && !v.note
    ? null
    : v;
}

export function flagTone(flag: string): Tone {
  return flag.startsWith('feed:') ? 'bad' : flag.startsWith('execution:') ? 'warn' : 'muted';
}

export const OUTCOME_TONE: Record<string, Tone> = {
  Filled: 'ok',
  PartiallyFilled: 'warn',
  Rejected: 'bad',
  Unfilled: 'muted',
};

// ── divergence ──

export const CLASS_TONE: Record<string, Tone> = {
  WithinAssumption: 'ok',
  InsufficientEvidence: 'muted',
  EconomicChange: 'warn',
  FeedDefect: 'bad',
  ExecutionDefect: 'bad',
};

export const CLASS_LABEL: Record<string, string> = {
  WithinAssumption: 'Within the assumption',
  InsufficientEvidence: 'Insufficient evidence',
  EconomicChange: 'Economic change',
  FeedDefect: 'Feed defect (broken input)',
  ExecutionDefect: 'Execution defect',
};

export const ROUTE_STATE_TONE: Record<string, Tone> = {
  Pending: 'warn',
  Routed: 'info',
  Stopped: 'muted',
};

export interface DivergenceDocument {
  components: DivergenceComponent[];
  rates: DivergenceRate[];
  feedFlaggedExcessShare: number | null;
  exactlyReconciled: boolean | null;
}

/** A stored divergence's `components` document. */
export function divergenceDocument(d: ExecutionDivergence): DivergenceDocument {
  const doc = isObj(d.components) ? d.components : {};
  const components = Array.isArray(doc['components'])
    ? (doc['components'].filter(isObj) as unknown as DivergenceComponent[])
    : [];
  const rates = Array.isArray(doc['rates'])
    ? (doc['rates'].filter(isObj) as unknown as DivergenceRate[])
    : [];
  return {
    components,
    rates,
    feedFlaggedExcessShare: num(doc['feedFlaggedExcessShare']),
    exactlyReconciled:
      typeof doc['exactlyReconciled'] === 'boolean' ? (doc['exactlyReconciled'] as boolean) : null,
  };
}

export interface Reconciliation {
  /** The console's own exact re-addition: Σ component excess == realised − assumed per fill. */
  exact: boolean;
  sum: string;
  difference: string;
  /** What the engine itself said (null = not stated). */
  engineSays: boolean | null;
}

/** Σ component mean excess against realised − assumed cost per fill, exactly. */
export function reconcile(
  components: readonly DivergenceComponent[],
  realised: number,
  assumed: number,
  engineSays: boolean | null = null,
): Reconciliation {
  const sum = decimalSum(components.map((c) => c.excessMean));
  const difference = toScaled(realised) - toScaled(assumed);
  return {
    exact: sum === difference,
    sum: decimalText(sum),
    difference: decimalText(difference),
    engineSays,
  };
}

export interface MaterialityRow {
  key: 'excess' | 'fills' | 'sessions';
  label: string;
  value: string;
  bar: string;
  met: boolean | null;
}

/**
 * The materiality evidence against its bars (plan §13 defaults): excess ratio > 25 % (material), ≥ 30 comparable fills
 * and ≥ 5 distinct FX trading days (persistent). The engine's own `material` / `persistent` verdicts are shown beside;
 * where they differ from the default bars the organisation configured other values.
 */
export function materialityRows(x: {
  excessRatio: number | null;
  comparableFills: number;
  sessions: number;
  excessRatioLower?: number | null;
  excessRatioUpper?: number | null;
}): MaterialityRow[] {
  const ci =
    x.excessRatioLower !== null &&
    x.excessRatioLower !== undefined &&
    x.excessRatioUpper !== null &&
    x.excessRatioUpper !== undefined
      ? ` (95 % ${pctText(x.excessRatioLower)} … ${pctText(x.excessRatioUpper)})`
      : '';
  return [
    {
      key: 'excess',
      label: 'Excess over the assumption',
      value:
        x.excessRatio === null ? 'unknown (no comparable assumption)' : pctText(x.excessRatio) + ci,
      bar: `> ${pctText(MATERIALITY_DEFAULTS.excessRatio, 0)}`,
      met: x.excessRatio === null ? null : x.excessRatio > MATERIALITY_DEFAULTS.excessRatio,
    },
    {
      key: 'fills',
      label: 'Comparable fills',
      value: String(x.comparableFills),
      bar: `≥ ${MATERIALITY_DEFAULTS.fills}`,
      met: x.comparableFills >= MATERIALITY_DEFAULTS.fills,
    },
    {
      key: 'sessions',
      label: 'Distinct sessions (FX trading days, New York 17:00)',
      value: String(x.sessions),
      bar: `≥ ${MATERIALITY_DEFAULTS.sessions}`,
      met: x.sessions >= MATERIALITY_DEFAULTS.sessions,
    },
  ];
}

export interface RateRow {
  component: string;
  label: string;
  text: string;
  assumed: string;
}

/** Rejection / partial-fill rates: HYPOTHETICAL — no actual fill, the research assumed zero; never part of the cost. */
export function rateRows(rates: readonly DivergenceRate[]): RateRow[] {
  return rates.map((r) => ({
    component: String(r.component),
    label:
      r.component === 'Rejection'
        ? 'Rejection rate'
        : r.component === 'PartialFill'
          ? 'Partial-fill rate'
          : String(r.component),
    text: `${r.count} of ${r.denominator} (${pctText(r.rate)})`,
    assumed: pctText(r.assumedRate),
  }));
}

export interface EvidenceView {
  chainIds: number[];
  costModelKeys: string[];
  fills: number | null;
  comparableFills: number | null;
  medianDecisionToSubmitMs: number | null;
  assumedLatencyMs: number | null;
  thresholds: string | null;
}

export function evidenceOf(d: ExecutionDivergence): EvidenceView {
  const e = isObj(d.evidence) ? d.evidence : {};
  return {
    chainIds: Array.isArray(e['chainIds'])
      ? (e['chainIds'].filter((x) => typeof x === 'number') as number[])
      : [],
    costModelKeys: stringsOf(e['costModelKeys']),
    fills: num(e['fills']),
    comparableFills: num(e['comparableFills']),
    medianDecisionToSubmitMs: num(e['medianDecisionToSubmitMs']),
    assumedLatencyMs: num(e['assumedLatencyMs']),
    thresholds: str(e['thresholds']),
  };
}

/** A decomposition's view model (the live analysis). */
export function analysisReconciliation(a: DivergenceAnalysis): Reconciliation {
  return reconcile(
    a.components ?? [],
    a.realisedCostPerFill,
    a.assumedCostPerFill,
    a.exactlyReconciled ?? null,
  );
}

// ── replay ──

export interface ReplayDraft {
  strategyId: string;
  symbol: string;
  from: string;
  to: string;
  earlier: string;
  updated: string;
  asOf: string;
}

const ISO = (v: string): string | null => {
  if (!v) return null;
  const t = Date.parse(v.length === 16 ? `${v}:00Z` : v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
const id = (v: string): number | null =>
  /^[1-9]\d{0,17}$/.test(v.trim()) ? Number(v.trim()) : null;

/** MIRRORS `ReplayExecutionCostsQueryHandler`: symbol required, from before to, ids positive. */
export function replayProblems(d: ReplayDraft): string[] {
  const p: string[] = [];
  if (id(d.strategyId) === null) p.push('The strategy id is a positive whole number.');
  if (!d.symbol.trim()) p.push('symbol is required.');
  for (const [v, label] of [
    [d.from, 'From'],
    [d.to, 'To'],
    [d.asOf, 'As of'],
  ] as const)
    if (v && ISO(v) === null) p.push(`${label} is not a valid date and time.`);
  const f = ISO(d.from);
  const t = ISO(d.to);
  if (f && t && f >= t) p.push('from must precede to.');
  for (const [v, label] of [
    [d.earlier, 'Earlier backtest'],
    [d.updated, 'Updated backtest'],
  ] as const)
    if (v.trim() && id(v) === null) p.push(`${label} id is a positive whole number (or empty).`);
  return p;
}

export function replayBody(d: ReplayDraft): CostReplayRequest {
  return {
    strategyId: Number(d.strategyId.trim()),
    symbol: d.symbol.trim().toUpperCase(),
    from: ISO(d.from),
    to: ISO(d.to),
    earlierBacktestRunId: id(d.earlier),
    updatedBacktestRunId: id(d.updated),
    asOf: ISO(d.asOf),
  };
}

/** A side's cost of one component (keys are component names; read case-insensitively). */
export function sideCost(
  map: Record<string, number> | null | undefined,
  component: string,
): number | null {
  if (!map) return null;
  const k = Object.keys(map).find((x) => x.toLowerCase() === component.toLowerCase());
  return k === undefined ? null : num(map[k]);
}

// ── realtime ──

/** `smxExecutionActivity` carries the `execution.*` kinds (chainsRecorded, divergenceRecorded, routed, stopped, reopened). */
export function isExecutionKind(kind: string | null | undefined): boolean {
  return !!kind && kind.startsWith('execution.');
}

/** The views a kind concerns: chains / divergences / routes (status counts move with every kind). */
export function executionViewsOf(
  kind: string | null | undefined,
): ('status' | 'chains' | 'divergences' | 'routes')[] {
  switch (kind) {
    case 'execution.chainsRecorded':
      return ['status', 'chains'];
    case 'execution.divergenceRecorded':
      return ['status', 'divergences'];
    case 'execution.routed':
    case 'execution.stopped':
    case 'execution.reopened':
      return ['status', 'divergences', 'routes'];
    default:
      return ['status', 'chains', 'divergences', 'routes'];
  }
}

/** Where the console mounts the area (route table `strategy-intelligence/execution`). */
export const EXECUTION_AREA = '/strategy-intelligence/execution';
/** RI question deep link (a routed divergence is ONE RI question). */
export const RI_QUESTION = '/research-studio/intelligence/questions';
export const RI_INVESTIGATION = '/research-studio/intelligence/investigations';
