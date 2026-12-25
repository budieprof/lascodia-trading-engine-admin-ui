import type {
  ParityTimelineFill,
  ParityTimelinePair,
  ScriptParityTimeline,
} from '@features/scripting/api/scripting-api.types';

import type { ChartMarker } from '../chart/chart-host.component';

/**
 * BX-1: one trade timeline on the chart — the strategy's backtest trades, its live session's emulator and paper fills,
 * and the accounts' broker fills, each entry and exit at its own time, with the slippage of every paired fill marked
 * (from `GET strategy/{id}/parity/timeline`, the parity vertical's endpoint). Pure.
 */

/** Colour per source: backtest grey-blue, emulator teal, paper purple (as the trade layer's paper fills), broker by result. */
export const TIMELINE_COLORS = {
  backtest: '#78909C',
  emulator: '#26C6DA',
  paper: '#7E57C2',
  brokerOk: '#26A69A',
  brokerWorse: '#EF5350',
} as const;

const SOURCE_TAG: Record<string, string> = {
  backtest: 'BT',
  emulator: 'Live',
  paper: 'Paper',
  broker: 'Acct',
};

/** Slippage shown beside a fill: "+1.2p" (worse for the strategy), "−0.4p" (better). */
export function slippageText(pair: Pick<ParityTimelinePair, 'slippage' | 'slippagePips'>): string {
  const pips = pair.slippagePips;
  if (pips === null || !Number.isFinite(pips)) return '';
  const sign = pips > 0 ? '+' : pips < 0 ? '−' : '±';
  return `${sign}${Math.abs(pips).toFixed(1)}p`;
}

/** The pairs ending at each fill (the fill it is compared WITH is the pair's first): fill id → pairs. */
function pairsByTarget(pairs: readonly ParityTimelinePair[]): Map<string, ParityTimelinePair[]> {
  const out = new Map<string, ParityTimelinePair[]>();
  for (const p of pairs) {
    const list = out.get(p.toFillId) ?? [];
    list.push(p);
    out.set(p.toFillId, list);
  }
  return out;
}

const long = (f: ParityTimelineFill) =>
  String(f.direction).toLowerCase() === 'long' || String(f.side).toLowerCase() === 'buy';

/**
 * The timeline as chart markers, oldest first. An entry sits under (long) / over (short) its bar with an arrow, an
 * exit on the other side with a circle; a backtest fill is a square. A fill compared with another source's (the
 * session against the backtest, an account against the session or the backtest) carries its slippage; a broker fill
 * that came out worse by at least `worsePips` is drawn red. Fills of another symbol (a stale reply) are dropped.
 */
export function timelineMarkers(
  timeline: ScriptParityTimeline,
  chartSymbol: string,
  worsePips = 0.5,
): ChartMarker[] {
  if (timeline.symbol.toUpperCase() !== chartSymbol.toUpperCase()) return [];
  const byTarget = pairsByTarget(timeline.pairs);
  const out: ChartMarker[] = [];
  for (const f of timeline.fills) {
    const time = Date.parse(f.timeUtc);
    if (!Number.isFinite(time)) continue;
    const isLong = long(f);
    const entry = f.kind === 'entry';
    const source = f.source;
    const pairs = byTarget.get(f.id) ?? [];
    const slip = pairs.map(slippageText).filter((s) => s !== '');
    const worse = pairs.some((p) => p.slippagePips !== null && p.slippagePips >= worsePips);
    const color =
      source === 'broker'
        ? worse
          ? TIMELINE_COLORS.brokerWorse
          : TIMELINE_COLORS.brokerOk
        : source === 'paper'
          ? TIMELINE_COLORS.paper
          : source === 'emulator'
            ? TIMELINE_COLORS.emulator
            : TIMELINE_COLORS.backtest;
    const tag = SOURCE_TAG[source] ?? source;
    const timing = f.timeBasis === 'bar' ? ' · bar only' : '';
    out.push({
      time,
      position: entry === isLong ? 'belowBar' : 'aboveBar',
      shape:
        source === 'backtest' ? 'square' : entry ? (isLong ? 'arrowUp' : 'arrowDown') : 'circle',
      color,
      text: `${tag} ${entry ? (isLong ? 'buy' : 'sell') : 'exit'}${slip.length ? ` ${slip.join(' ')}` : ''}${timing}`,
    });
  }
  return out.sort((a, b) => a.time - b.time);
}

/** The window the chart asks for: from its oldest loaded bar (at most 366 days back) to now. */
export function timelineWindow(
  oldestBarMs: number | null,
  nowMs: number,
): { fromUtc: string; toUtc: string } {
  const maxBack = nowMs - 366 * 86_400_000 + 60_000;
  const from =
    oldestBarMs !== null && Number.isFinite(oldestBarMs) ? Math.max(oldestBarMs, maxBack) : maxBack;
  return { fromUtc: new Date(from).toISOString(), toUtc: new Date(nowMs).toISOString() };
}

/** A one-line summary for the overlays menu: "38 fills · 12 compared · mean account slippage +0.6p". */
export function timelineSummary(timeline: ScriptParityTimeline): string {
  const accountPairs = timeline.pairs.filter(
    (p) => p.slippagePips !== null && p.toFillId.startsWith('acct:'),
  );
  const parts = [`${timeline.fills.length} fills`, `${timeline.pairs.length} compared`];
  if (accountPairs.length) {
    const mean = accountPairs.reduce((s, p) => s + (p.slippagePips ?? 0), 0) / accountPairs.length;
    parts.push(`mean account slippage ${slippageText({ slippage: 0, slippagePips: mean })}`);
  }
  if (timeline.truncated) parts.push('oldest fills only (5,000 cap)');
  return parts.join(' · ');
}

// ── C18: one trade's fills across sources, and the first divergence ──────────────────────────────────────────────

/** Which fills of the timeline belong to one trade: any of these ids picks the seed fills. */
export interface TimelineTradeScope {
  readonly fillId?: string | null;
  readonly orderId?: number | null;
  readonly positionId?: number | null;
  readonly signalId?: number | null;
  readonly paperExecutionId?: number | null;
}

/** One trade's fills in every source (oldest first) and the pairs that compare them. */
export interface TimelineTrade {
  readonly fills: readonly ParityTimelineFill[];
  readonly pairs: readonly ParityTimelinePair[];
}

const fillMs = (f: ParityTimelineFill): number => Date.parse(f.timeUtc);

/**
 * The fills of one trade: the seed fills (matched by fill, order, position, signal or paper-execution id — never by
 * price or time), then every fill a pair connects to them, transitively (the backtest fill a session fill was compared
 * with, the account fill compared with that session fill, …). A scope that matches nothing gives no fills: nothing is
 * guessed from the time or the price. Fills of another symbol (a stale reply) give nothing either.
 */
export function timelineTrade(
  timeline: ScriptParityTimeline,
  chartSymbol: string,
  scope: TimelineTradeScope,
): TimelineTrade {
  if (timeline.symbol.toUpperCase() !== chartSymbol.toUpperCase()) return { fills: [], pairs: [] };
  const is = (a: number | null | undefined, b: number | null | undefined) =>
    a !== null && a !== undefined && b !== null && b !== undefined && a === b;
  const picked = new Set<string>();
  for (const f of timeline.fills) {
    if (
      (scope.fillId && f.id === scope.fillId) ||
      is(f.orderId, scope.orderId) ||
      is(f.positionId, scope.positionId) ||
      is(f.signalId, scope.signalId) ||
      is(f.paperExecutionId, scope.paperExecutionId)
    )
      picked.add(f.id);
  }
  let grew = picked.size > 0;
  while (grew) {
    grew = false;
    for (const p of timeline.pairs) {
      const a = picked.has(p.fromFillId);
      const b = picked.has(p.toFillId);
      if (a !== b) {
        picked.add(a ? p.toFillId : p.fromFillId);
        grew = true;
      }
    }
  }
  const fills = timeline.fills
    .filter((f) => picked.has(f.id))
    .sort((a, b) => fillMs(a) - fillMs(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const pairs = timeline.pairs.filter((p) => picked.has(p.fromFillId) && picked.has(p.toFillId));
  return { fills, pairs };
}

/** One place where what was intended (the earlier source of a pair) and what happened (the later one) differ. */
export interface TimelineDivergence {
  /** `price`: a compared fill moved by at least the tolerance; `unmatched`: a fill of a compared source has no counterpart. */
  readonly kind: 'price' | 'unmatched';
  /** The fill that diverged (the pair's second fill, or the unmatched fill). */
  readonly fill: ParityTimelineFill;
  readonly pair: ParityTimelinePair | null;
  /** The fill's own instant (UTC ms). */
  readonly timeMs: number;
  /** The candle to navigate to: the bar the fill was recorded on when the engine says, else the fill's instant. */
  readonly candleMs: number;
  readonly text: string;
}

/** The result of looking for the first divergence: the first one, and how many follow it. */
export interface TimelineDivergences {
  readonly first: TimelineDivergence | null;
  /** Every divergence found, oldest first. */
  readonly all: readonly TimelineDivergence[];
  /** How many come after the first — the effect on later entries and exits in the same window. */
  readonly later: number;
  /** The sources that were compared at all (a source in no pair cannot diverge, and says so). */
  readonly comparedSources: readonly string[];
}

function pairPips(p: ParityTimelinePair, pipSize: number): number | null {
  if (p.slippagePips !== null && Number.isFinite(p.slippagePips)) return p.slippagePips;
  if (Number.isFinite(p.slippage) && pipSize > 0) return p.slippage / pipSize;
  return null;
}

/**
 * Every divergence among `fills` / `pairs`, oldest first, and the first of them. A pair diverges when its second fill is
 * at least `tolerancePips` away from the first (either direction: a better fill is still not what was intended); a pair
 * whose slippage is unknown is NOT a divergence and NOT a match — it is left out, never read as zero. A fill of a source
 * that takes part in some pair, but in no pair itself, is `unmatched` (one side traded, the other did not). With
 * `cutMs` (Bar Replay) only fills before the head are read.
 */
export function timelineDivergences(
  trade: TimelineTrade,
  pipSize: number,
  tolerancePips = 0.5,
  cutMs?: number,
): TimelineDivergences {
  const visible = (f: ParityTimelineFill) =>
    Number.isFinite(fillMs(f)) && (cutMs === undefined || fillMs(f) < cutMs);
  const fills = trade.fills.filter(visible);
  const byId = new Map(fills.map((f) => [f.id, f] as const));
  const pairs = trade.pairs.filter((p) => byId.has(p.fromFillId) && byId.has(p.toFillId));
  const inPair = new Set<string>();
  const compared = new Set<string>();
  for (const p of pairs) {
    inPair.add(p.fromFillId);
    inPair.add(p.toFillId);
    compared.add(byId.get(p.fromFillId)!.source);
    compared.add(byId.get(p.toFillId)!.source);
  }
  const candle = (f: ParityTimelineFill) => {
    const bar = f.barTimeUtc ? Date.parse(f.barTimeUtc) : NaN;
    return Number.isFinite(bar) ? bar : fillMs(f);
  };
  const tag = (f: ParityTimelineFill) => SOURCE_TAG[f.source] ?? f.source;
  const out: TimelineDivergence[] = [];
  for (const p of pairs) {
    const pips = pairPips(p, pipSize);
    if (pips === null || Math.abs(pips) < tolerancePips) continue;
    const from = byId.get(p.fromFillId)!;
    const to = byId.get(p.toFillId)!;
    out.push({
      kind: 'price',
      fill: to,
      pair: p,
      timeMs: fillMs(to),
      candleMs: candle(to),
      text: `${tag(to)} ${to.kind} ${slippageText({ slippage: p.slippage, slippagePips: pips })} against ${tag(from)}`,
    });
  }
  for (const f of fills) {
    if (inPair.has(f.id) || !compared.has(f.source)) continue;
    out.push({
      kind: 'unmatched',
      fill: f,
      pair: null,
      timeMs: fillMs(f),
      candleMs: candle(f),
      text: `${tag(f)} ${f.kind} has no compared fill in this window`,
    });
  }
  out.sort(
    (a, b) => a.timeMs - b.timeMs || (a.fill.id < b.fill.id ? -1 : a.fill.id > b.fill.id ? 1 : 0),
  );
  return {
    first: out[0] ?? null,
    all: out,
    later: Math.max(0, out.length - 1),
    comparedSources: [...compared].sort(),
  };
}

/** A source tag for display ("BT", "Live", "Paper", "Acct"); an unknown source keeps its own name. */
export function timelineSourceTag(source: string): string {
  return SOURCE_TAG[source] ?? source;
}
