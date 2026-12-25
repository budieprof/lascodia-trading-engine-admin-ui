/**
 * C27 (charting roadmap P1-OF): the words an order-flow layer uses to say what it is, where it comes from, how it is
 * aggregated, which price basis it is drawn in and what it cannot show, plus a worded state for every case where it
 * shows nothing or less than usual. Pure, so every caption is pinned by tests without a canvas.
 *
 * Data honesty rules this module keeps:
 * - tick volume (counted quote updates), exchange trades, actual book depth and a broker's DOM are different things and
 *   are never named alike;
 * - a delta made by the tick rule is always "estimated delta", never "delta" alone, and never the venue's aggressor side;
 * - "iceberg-like", never "iceberg": an MBP-10 book cannot prove a hidden order;
 * - missing, delayed, not entitled, stale, loading and capped are distinct words; none reads as empty or zero.
 */

// ── What a layer measures ─────────────────────────────────────────────────────

/** What a layer's numbers are. */
export type FlowMeasure =
  /** Counted quote updates (MT5, a quote-only venue): not traded size. */
  | 'tickVolume'
  /** Each trade as the venue printed it. */
  | 'exchangeTrades'
  /** The venue's published book of resting orders (CME MBP-10, a venue's L2). */
  | 'bookDepth'
  /** One broker's MT5 DOM as its EA reports it: not the market's book. */
  | 'brokerDom'
  /** The engine's consolidated book of every source the organisation may see (Multibook). */
  | 'consolidatedDepth'
  /** The tick rule over quotes: up-ticks minus down-ticks, counts. */
  | 'estimatedDeltaQuotes'
  /** The tick rule over trade prices (some prints carry no side): sizes are traded, the side is guessed. */
  | 'estimatedDeltaTrades'
  /** The venue's own aggressor flag on each trade. */
  | 'aggressorDelta';

/** The short name of a measure, as a caption's subject. */
export function measureName(m: FlowMeasure): string {
  switch (m) {
    case 'tickVolume':
      return 'tick volume';
    case 'exchangeTrades':
      return 'exchange trades';
    case 'bookDepth':
      return 'actual book depth';
    case 'brokerDom':
      return 'broker DOM depth';
    case 'consolidatedDepth':
      return 'consolidated book depth';
    case 'estimatedDeltaQuotes':
    case 'estimatedDeltaTrades':
      return 'estimated delta';
    case 'aggressorDelta':
      return 'aggressor delta';
  }
}

/** What the measure is made of, in one clause. */
export function measureMeaning(m: FlowMeasure): string {
  switch (m) {
    case 'tickVolume':
      return 'quote updates counted, not traded size';
    case 'exchangeTrades':
      return 'each print as the venue reported it';
    case 'bookDepth':
      return 'resting orders the venue published in its book';
    case 'brokerDom':
      return "one broker's MT5 book as its EA reports it, not the market's book";
    case 'consolidatedDepth':
      return 'every source you may see combined by the engine';
    case 'estimatedDeltaQuotes':
      return 'up-ticks minus down-ticks of the quotes (tick rule), not exchange aggressor data';
    case 'estimatedDeltaTrades':
      return 'tick rule over trade prices (some prints carry no side), not exchange aggressor data';
    case 'aggressorDelta':
      return "buyer- minus seller-initiated size, from the venue's own aggressor flag";
  }
}

/** Whether a measure is an estimate (it must say so wherever it is drawn). */
export function isEstimated(m: FlowMeasure): boolean {
  return m === 'estimatedDeltaQuotes' || m === 'estimatedDeltaTrades';
}

// ── Where it comes from ───────────────────────────────────────────────────────

/** Whose data a layer reads. */
export type FlowSourceKind = 'mt5' | 'venue' | 'cme' | 'crypto' | 'consolidated';

/** "MT5 broker", "venue", "CME futures", "crypto exchange", "consolidated (Multibook)". */
export function sourceKindWord(k: FlowSourceKind): string {
  switch (k) {
    case 'mt5':
      return 'MT5 broker';
    case 'venue':
      return 'venue';
    case 'cme':
      return 'CME futures';
    case 'crypto':
      return 'crypto exchange';
    case 'consolidated':
      return 'consolidated (Multibook)';
  }
}

/** "Coinbase (crypto exchange)"; the kind alone without a name; a name that already says the kind is kept as is. */
export function sourcePhrase(kind: FlowSourceKind, name?: string | null): string {
  const n = name?.trim();
  const word = sourceKindWord(kind);
  if (!n) return word;
  return n.toLowerCase().includes(word.toLowerCase()) ? n : `${n} (${word})`;
}

// ── Price basis ───────────────────────────────────────────────────────────────

/** Which prices a layer is drawn at. */
export type FlowBasis =
  /** The chart symbol's own prices (MT5, a venue, a crypto exchange's market). */
  | { kind: 'spot' }
  /** Multibook: spot prices, CME sources basis-adjusted before combining. */
  | { kind: 'consolidated' }
  /** A CME futures source drawn on the spot chart. */
  | {
      kind: 'futures';
      /** `6E`. */
      root: string;
      /** The contract drawn now (`6EZ6`); null when the answer does not carry it. */
      contract?: string | null;
      /** Every contract the window covers, oldest first: more than one = the front contract rolled inside it. */
      contracts?: readonly string[] | null;
      basisAdjusted: boolean;
      /** 6J / 6C / 6S: prices are 1 / futures with the book sides swapped. */
      inverted?: boolean;
    };

/** The roll inside a window: "rolled 6EZ6 → 6EH7 in this window", or null with one contract (or none known). */
export function rollPhrase(contracts: readonly string[] | null | undefined): string | null {
  const list = (contracts ?? []).filter((c, i, a) => !!c && a.indexOf(c) === i);
  return list.length > 1 ? `rolled ${list.join(' → ')} in this window` : null;
}

/**
 * The price basis in words. Futures: the contract, the roll, and how the prices were aligned to spot — or that they
 * were not ("not basis-adjusted", the futures premium is still in the prices).
 */
export function basisCaption(b: FlowBasis): string {
  switch (b.kind) {
    case 'spot':
      return 'spot prices';
    case 'consolidated':
      return 'spot prices (CME sources basis-adjusted before combining)';
    case 'futures': {
      const contract = b.contract?.trim() || b.contracts?.at(-1) || null;
      const parts = [
        `CME ${b.root}${contract ? ` ${contract}` : ' (contract not reported)'} futures`,
        b.basisAdjusted
          ? "basis-adjusted to spot (each minute's futures–spot basis subtracted)"
          : 'not basis-adjusted: prices include the futures premium to spot',
      ];
      if (b.inverted) parts.push('inverted (1 / futures) with buy and sell sides swapped');
      const roll = rollPhrase(b.contracts);
      if (roll) parts.push(roll);
      return parts.join(', ');
    }
  }
}

// ── Aggregation ───────────────────────────────────────────────────────────────

/** How a layer's data is grouped. */
export type FlowAggregation =
  /** Every book event / every print, unaggregated. */
  | { kind: 'event' }
  /** The last snapshot in each bucket (`ms` long). */
  | { kind: 'bucket'; ms: number }
  /** One value per chart bar (`bar` = "1h", "15m"). */
  | { kind: 'bar'; bar: string }
  /** Footprint rows of a price size ("0.2 pip", "5 ticks"); `auto` = chosen from the visible bars. */
  | { kind: 'rows'; rows: string; auto?: boolean };

/** "30 s", "5 min", "1.5 h" (the same words as the heatmap's buckets). */
export function durationWord(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  return `${Math.round((m / 60) * 10) / 10} h`;
}

export function aggregationCaption(a: FlowAggregation): string {
  switch (a.kind) {
    case 'event':
      return 'every event, unaggregated';
    case 'bucket':
      return `last snapshot in each ${durationWord(a.ms)}`;
    case 'bar':
      return `per ${a.bar} bar`;
    case 'rows':
      return `rows of ${a.rows}${a.auto ? ' (auto)' : ''}`;
  }
}

// ── Limitations ───────────────────────────────────────────────────────────────

/** What a measure from a source cannot show, as short clauses (empty when nothing needs saying). */
export function limitationsOf(m: FlowMeasure, source: FlowSourceKind): string[] {
  const out: string[] = [];
  switch (m) {
    case 'tickVolume':
      out.push('counts quote updates, not traded size');
      break;
    case 'estimatedDeltaQuotes':
      out.push('estimated from the tick rule over quotes');
      break;
    case 'estimatedDeltaTrades':
      out.push('estimated from the tick rule: the side of each print is inferred');
      break;
    case 'brokerDom':
      out.push("one broker's book: not exchange depth");
      break;
    case 'consolidatedDepth':
      out.push('a source silent for 15 s is left out');
      break;
    case 'bookDepth':
      if (source === 'cme') out.push('MBP-10: top 10 levels by price; hidden size not provable');
      else if (source === 'crypto')
        out.push('aggregated L2: no order ids, a refill may be a new order');
      break;
    case 'exchangeTrades':
    case 'aggressorDelta':
      break;
  }
  if (source === 'mt5' && (m === 'tickVolume' || m === 'estimatedDeltaQuotes'))
    out.push('spot FX has no consolidated tape');
  return out;
}

// ── The caption line ──────────────────────────────────────────────────────────

/** Everything one layer's descriptive caption says. */
export interface FlowCaptionSpec {
  /** "Footprint", "CVD", "Depth heatmap", "Trades". */
  layer: string;
  measure: FlowMeasure;
  source: FlowSourceKind;
  /** The source's own name ("Coinbase", "CME 6E", an EA instance). */
  sourceName?: string | null;
  basis: FlowBasis;
  aggregation?: FlowAggregation | null;
  /** The size unit ("contracts", "BTC", "ticks"). */
  unit?: string | null;
  /** More limitations than {@link limitationsOf} gives (window caps, retention). */
  extraLimits?: readonly string[];
}

/**
 * One caption line: "Footprint — estimated delta (tick rule over quotes, not exchange aggressor data) · MT5 broker ·
 * rows of 1 pip (auto) · spot prices · estimated from the tick rule over quotes; spot FX has no consolidated tape".
 */
export function flowCaption(spec: FlowCaptionSpec): string {
  const what = `${measureName(spec.measure)} (${measureMeaning(spec.measure)})`;
  const parts = [`${spec.layer} — ${what}`, sourcePhrase(spec.source, spec.sourceName)];
  if (spec.aggregation) parts.push(aggregationCaption(spec.aggregation));
  if (spec.unit?.trim()) parts.push(`sizes in ${spec.unit.trim()}`);
  parts.push(basisCaption(spec.basis));
  const limits = [...limitationsOf(spec.measure, spec.source), ...(spec.extraLimits ?? [])];
  if (limits.length) parts.push(limits.join('; '));
  return parts.join(' · ');
}

// ── States: when a layer shows nothing, or less than usual ────────────────────

/** Why a layer shows nothing or less than usual. Each has its own words and badge. */
export type FlowStateKind =
  | 'loading'
  | 'waiting'
  | 'missing'
  | 'partial'
  | 'delayed'
  | 'notEntitled'
  | 'stale'
  | 'unavailable'
  | 'unadjusted'
  | 'capped'
  | 'limited'
  | 'unknown';

export type FlowState =
  | { kind: 'loading'; what?: string | null }
  | { kind: 'waiting' }
  /** The source answered and holds nothing for this symbol / window. */
  | { kind: 'missing'; reason?: string | null }
  /** Part of the window is covered (retention, read span). */
  | { kind: 'partial'; reason: string }
  /** A delayed-only licence: the hub's `delayedMinutes` / `md/history`'s "Delayed n min". */
  | { kind: 'delayed'; minutes: number }
  /** `-403-entitlement` or the entitlements read: the organisation's licence does not cover the feed. */
  | { kind: 'notEntitled'; feeds?: readonly string[] | null; reason?: string | null }
  /** The last update is older than the layer's freshness budget. */
  | { kind: 'stale'; lastUtc: number | null; ageMs?: number | null }
  /** The read failed (not a refusal). */
  | { kind: 'unavailable'; message?: string | null }
  /** CME futures drawn without the basis: the futures premium to spot is still in the prices. */
  | { kind: 'unadjusted'; reason?: string | null }
  /** Drawn, but only up to a cap ("newest 200 only"). */
  | { kind: 'capped'; reason: string }
  /** Not drawn by choice or by a limit (zoom, window size, chart style, permission). */
  | { kind: 'limited'; reason: string }
  /** The layer gave no words: its state is not known. */
  | { kind: 'unknown' };

/** The badge word of a state, drawn next to its caption so colour is never the only signal. */
export function stateBadge(k: FlowStateKind): string {
  switch (k) {
    case 'loading':
      return 'LOADING';
    case 'waiting':
      return 'WAITING';
    case 'missing':
      return 'NO DATA';
    case 'partial':
      return 'PARTIAL';
    case 'delayed':
      return 'DELAYED';
    case 'notEntitled':
      return 'NOT ENTITLED';
    case 'stale':
      return 'STALE';
    case 'unavailable':
      return 'UNAVAILABLE';
    case 'unadjusted':
      return 'NOT BASIS-ADJUSTED';
    case 'capped':
      return 'CAPPED';
    case 'limited':
      return 'NOT SHOWN';
    case 'unknown':
      return 'UNKNOWN';
  }
}

/** How strongly a state is drawn: `warn` (delayed, stale, partial), `stop` (not entitled, unavailable), `quiet`. */
export type StateTone = 'quiet' | 'warn' | 'stop';

export function stateTone(k: FlowStateKind): StateTone {
  switch (k) {
    case 'notEntitled':
    case 'unavailable':
      return 'stop';
    case 'delayed':
    case 'stale':
    case 'partial':
    case 'missing':
    case 'unadjusted':
    case 'capped':
    case 'unknown':
      return 'warn';
    default:
      return 'quiet';
  }
}

/** "Delayed 15 min" — the hub's own words for a delayed-only licence; null for real time (0, negative, unknown). */
export function delayedWords(minutes: number | null | undefined): string | null {
  return typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0
    ? `Delayed ${Math.round(minutes)} min`
    : null;
}

/** "45 s", "12 min", "3.5 h" ago. */
function ageWord(ms: number): string {
  return durationWord(Math.max(0, ms));
}

/**
 * A layer's state as one caption line: "Footprint: not entitled to cme-trades — your organisation's licence does not
 * cover this feed (nothing is drawn; this is not an empty book)". `when` formats UTC ms (the captions' clock).
 */
export function stateCaption(layer: string, s: FlowState, when: (ms: number) => string): string {
  switch (s.kind) {
    case 'loading':
      return `${layer}: loading${s.what ? ` ${s.what}` : ''}… (not known yet)`;
    case 'waiting':
      return `${layer}: waiting for the chart (nothing asked yet)`;
    case 'missing':
      return `${layer}: no data${s.reason ? ` — ${s.reason}` : ''} (not a zero reading)`;
    case 'partial':
      return `${layer}: partial — ${s.reason}`;
    case 'delayed':
      return `${layer}: ${delayedWords(s.minutes) ?? 'Delayed'} (delayed-only licence; not real time)`;
    case 'notEntitled': {
      const feeds = [...new Set((s.feeds ?? []).filter((f) => !!f))];
      const head = feeds.length ? `not entitled to ${feeds.join(', ')}` : 'not entitled';
      const why = s.reason?.trim() || "your organisation's licence does not cover this feed";
      return `${layer}: ${head} — ${why} (nothing is drawn; not an empty book)`;
    }
    case 'stale': {
      if (s.lastUtc === null) return `${layer}: stale — no update received yet; not live`;
      const age = s.ageMs != null ? `, ${ageWord(s.ageMs)} ago` : '';
      return `${layer}: stale — last update ${when(s.lastUtc)}${age}; not live`;
    }
    case 'unavailable':
      return `${layer} unavailable — ${s.message?.trim() || 'the engine did not answer'}`;
    case 'unadjusted':
      return `${layer}: not basis-adjusted — ${s.reason?.trim() || 'futures prices include their premium to spot'}`;
    case 'capped':
      return `${layer}: capped — ${s.reason}`;
    case 'limited':
      return `${layer}: not shown — ${s.reason}`;
    case 'unknown':
      return `${layer}: state unknown — the layer gave no caption (not an empty or zero reading)`;
  }
}

// ── Reading the states of the captions the feed already writes ────────────────

const STATE_PATTERNS: readonly [FlowStateKind, RegExp][] = [
  // Order matters: "Trades unavailable — not entitled. …" is a refusal, not a fault.
  ['notEntitled', /\bnot entitled\b/i],
  ['delayed', /\bdelayed\s+\d+\s*min\b|\bdelayed-only\b/i],
  ['stale', /\bstale\b/i],
  ['unknown', /\bstate unknown\b/i],
  ['unavailable', /\bunavailable\b|\bdid not answer\b/i],
  ['loading', /\bloading\b/i],
  ['waiting', /\bwaiting for the chart\b/i],
  ['unadjusted', /\bbasis not estimated\b|\bnot basis-adjusted\b(?!\))/i],
  [
    'partial',
    /\bno ticks before\b|\bdata read before\b|\bhistory starts\b|\bread from .* only\b|\bticks from\b|\bdata from\b.*\bthe last 24 h\b|\bwithout retained ticks\b|\bbook not analysed\b|\bpartial —/i,
  ],
  ['capped', /\bnewest \d+ only\b|\bcapped —/i],
  [
    'limited',
    /\bzoom in\b|\bneeds a window of\b|\bnot available on price-based\b|\bneed the operator permission\b|\bno account selected\b|\bhas no footprint\b|\bnot shown —/i,
  ],
  [
    'missing',
    /\bnone stored\b|\bno ticks retained\b|\bno book stored\b|\bno .*\bstored for this window\b|\bsource you are entitled to\b|^no .* in this window$|\bno .* captured in this window\b|\bno reporting EA\b|\bno data\b/i,
  ],
];

/**
 * The state a caption line already describes (the feed's own words: "… unavailable — not entitled. …", "Trades:
 * loading sources…", "Broker DOM depth — none stored …"), or null for a descriptive line. Lets the caption layer badge
 * each state distinctly without changing what the feed computes.
 */
export function captionState(line: string): FlowStateKind | null {
  const text = line.trim();
  if (!text) return null;
  for (const [kind, re] of STATE_PATTERNS) if (re.test(text)) return kind;
  return null;
}

/** A caption line as the caption layer draws it: the text, and the badge and tone of the state it reports. */
export interface CaptionRow {
  text: string;
  badge: string | null;
  tone: StateTone | null;
}

/**
 * The rows to draw for caption lines. A blank line is never drawn as a blank: it says that the layer gave no words.
 * `title` (an order-flow pane): the first line is the pane's name and gets no badge.
 */
export function captionRows(
  lines: readonly string[],
  opts: { title?: boolean } = {},
): CaptionRow[] {
  return lines.map((raw, i) => {
    const text = raw.trim() ? raw : 'no caption from this layer (state unknown)';
    if (opts.title && i === 0 && raw.trim()) return { text, badge: null, tone: null };
    const kind = raw.trim() ? captionState(text) : 'unknown';
    return kind
      ? { text, badge: stateBadge(kind), tone: stateTone(kind) }
      : { text, badge: null, tone: null };
  });
}
