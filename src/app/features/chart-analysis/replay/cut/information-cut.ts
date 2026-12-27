import type { Bar } from '../../datafeed/candle-feed.service';
import type { DisplayMark } from '../../display/mark-model';
import type { EventMark } from '../../overlays/chart-events';

/**
 * The information cut (C24), pure.
 *
 * In Bar Replay the chart stands at an instant: everything observed before it is known, nothing after it is. The cut
 * is that instant as one value every pane, layer, tooltip, inspector and assistant prompt reads, so they all stand on
 * the same information. Live, the cut admits everything.
 *
 * The rule the spec holds every function to: **the same replay twice, with different data after the cut, gives
 * identical visible output at the cut.** So a function here never reports anything derived from what it removed — no
 * "3 hidden" counts, no "next event in 2 h", no enabled state that depends on a later record. The words it gives for
 * what is held back are fixed sentences.
 *
 * Times are UTC milliseconds. A record without a readable time is not admitted in replay: it cannot be shown to be
 * before the cut.
 */

/** What the cut stands on: live (no cut), a closed bar, an intrabar bar of the bar forming, or a recorded tick. */
export type CutBasis = 'live' | 'bar' | 'intrabar' | 'tick';

export interface InformationCut {
  readonly basis: CutBasis;
  /**
   * The cut instant, EXCLUSIVE: an observation at `t` is known when `t < until`. A closed bar: its end (its close, else
   * its open + the resolution). An intrabar step: the end of the last intrabar bar revealed. A tick: the tick's time
   * + 1 ms. Live: +Infinity.
   */
  readonly until: number;
}

/** No cut: live charts admit everything. */
export const LIVE_CUT: InformationCut = Object.freeze({
  basis: 'live',
  until: Number.POSITIVE_INFINITY,
});

/** A cut at `until` (exclusive). A non-finite instant is no cut. */
export function cutAt(until: number, basis: Exclude<CutBasis, 'live'>): InformationCut {
  return Number.isFinite(until) ? Object.freeze({ basis, until }) : LIVE_CUT;
}

export function isLive(cut: InformationCut): boolean {
  return cut.basis === 'live';
}

/** The last instant the cut knows (inclusive), or null live. */
export function cutInstant(cut: InformationCut): number | null {
  return isLive(cut) ? null : cut.until - 1;
}

/**
 * Whether an observation at `t` is known at the cut. Live: always (even without a time, as today). Replay: only a
 * finite time before the cut.
 */
export function admits(cut: InformationCut, t: number | null | undefined): boolean {
  if (isLive(cut)) return true;
  return typeof t === 'number' && Number.isFinite(t) && t < cut.until;
}

/** Whether a span that ENDS at `end` (exclusive) is complete at the cut — a bar closed, a value final. */
export function admitsClosed(cut: InformationCut, end: number | null | undefined): boolean {
  if (isLive(cut)) return true;
  return typeof end === 'number' && Number.isFinite(end) && end <= cut.until;
}

/** The final candle, like the main replay cursor, waits for its close
 * instant. A tick cut includes the observed tick via an extra millisecond,
 * which does not advance the clock. Bar and intrabar clocks already stand
 * at the close. */
export function admitsCandleClose(cut: InformationCut, end: number): boolean {
  return cut.basis === 'tick' ? admits(cut, end) : admitsClosed(cut, end);
}

/** A bar's end from its own facts only — its close, else its open + `resolutionMs` (never the next bar's open). */
export function ownBarEnd(bar: Pick<Bar, 'time' | 'closeTime'>, resolutionMs: number): number {
  if (bar.closeTime !== undefined && bar.closeTime > bar.time) return bar.closeTime;
  return bar.time + Math.max(1, resolutionMs);
}

// ── Records ──────────────────────────────────────────────────────────────────────────────────────

/** The records known at the cut, in their order: fills, signals, decisions, alerts — anything with one instant. */
export function cutRecords<R>(
  cut: InformationCut,
  records: readonly R[],
  timeOf: (r: R) => number | null | undefined,
): R[] {
  if (isLive(cut)) return records.slice();
  return records.filter((r) => admits(cut, timeOf(r)));
}

/**
 * A linked pane's bars at the cut: the bars that CLOSED by it, then — when finer bars of the pane's forming bar are
 * given (the main chart's revealed bars) — the forming bar folded from the finer bars that closed by the cut. Without
 * finer bars the forming bar is not drawn: its stored values are its final ones.
 *
 * `endOf` must read only the bar itself (use {@link ownBarEnd}); reading the next bar's open would make the cut depend
 * on data after it.
 */
export function cutBars(
  cut: InformationCut,
  bars: readonly Bar[],
  endOf: (bar: Bar) => number,
  finer?: { bars: readonly Bar[]; endOf: (bar: Bar) => number },
): Bar[] {
  if (isLive(cut)) return bars.slice();
  const out: Bar[] = [];
  let forming: Bar | null = null;
  for (const b of bars) {
    if (!admits(cut, b.time)) break;
    if (admitsCandleClose(cut, endOf(b))) out.push(b);
    else {
      forming = b;
      break;
    }
  }
  if (forming && finer) {
    const end = endOf(forming);
    const parts = finer.bars.filter(
      (m) => m.time >= forming.time && m.time < end && admitsCandleClose(cut, finer.endOf(m)),
    );
    if (parts.length) out.push(foldBars(forming, parts));
  }
  return out;
}

/** `bar`'s open time (and close time) with `parts` folded in: first open, highest high, lowest low, last close. */
function foldBars(bar: Bar, parts: readonly Bar[]): Bar {
  const last = parts[parts.length - 1];
  const out: Bar = {
    time: bar.time,
    open: parts[0].open,
    high: Math.max(...parts.map((p) => p.high)),
    low: Math.min(...parts.map((p) => p.low)),
    close: last.close,
    volume: parts.reduce((s, p) => s + (Number.isFinite(p.volume) ? p.volume : 0), 0),
  };
  if (bar.closeTime !== undefined) out.closeTime = bar.closeTime;
  if (last.spreadPoints !== undefined) out.spreadPoints = last.spreadPoints;
  return out;
}

/**
 * An indicator's values at the cut: a value belongs to the bar it is stamped with and is final when that bar closed.
 * `endOf` gives that bar's end (use {@link ownBarEnd} on the value's time). The forming bar's value is not admitted —
 * scripts run to the last closed bar in replay.
 *
 * This trims; it does not recompute. A value that repaints (pivots, zigzags) must be computed on the cut bars, which
 * the chart already does for its own studies (they run on the replay view).
 */
export function cutSeries<P extends { time: number }>(
  cut: InformationCut,
  points: readonly P[],
  endOf: (p: P) => number,
): P[] {
  if (isLive(cut)) return points.slice();
  return points.filter((p) => admits(cut, p.time) && admitsCandleClose(cut, endOf(p)));
}

/** How to read a record that spans time: a trade, an order, a position. */
export interface SpanFields<R> {
  openedAt: (r: R) => number | null | undefined;
  /** Null / undefined: still open in the record. */
  closedAt: (r: R) => number | null | undefined;
  /**
   * The record as it stood while open: every exit field — exit time, exit price, realised P&L, exit reason,
   * cumulative figures — removed. Its own time, price, quantity, side and id stay as they are.
   */
  asOpen: (r: R) => R;
}

/** A spanning record at the cut: null when it opened after it, as open when it closed after it, else unchanged. */
export function cutSpan<R>(cut: InformationCut, r: R, f: SpanFields<R>): R | null {
  if (isLive(cut)) return r;
  if (!admits(cut, f.openedAt(r))) return null;
  const closed = f.closedAt(r);
  if (closed === null || closed === undefined) return r;
  return admits(cut, closed) ? r : f.asOpen(r);
}

export function cutSpans<R>(cut: InformationCut, records: readonly R[], f: SpanFields<R>): R[] {
  const out: R[] = [];
  for (const r of records) {
    const c = cutSpan(cut, r, f);
    if (c !== null) out.push(c);
  }
  return out;
}

/** How to read a forecast and its outcome: a prediction, a spot analysis, a signal's realised result. */
export interface OutcomeFields<R> {
  madeAt: (r: R) => number | null | undefined;
  /** When the outcome became known; null / undefined: not resolved in the record. */
  resolvedAt: (r: R) => number | null | undefined;
  /** The forecast with its outcome removed (as it stood pending). */
  pending: (r: R) => R;
}

/** A forecast at the cut: null when made after it, pending when resolved after it, else unchanged. */
export function cutOutcome<R>(cut: InformationCut, r: R, f: OutcomeFields<R>): R | null {
  if (isLive(cut)) return r;
  if (!admits(cut, f.madeAt(r))) return null;
  const resolved = f.resolvedAt(r);
  if (resolved === null || resolved === undefined) return r;
  return admits(cut, resolved) ? r : f.pending(r);
}

export function cutOutcomes<R>(
  cut: InformationCut,
  records: readonly R[],
  f: OutcomeFields<R>,
): R[] {
  const out: R[] = [];
  for (const r of records) {
    const c = cutOutcome(cut, r, f);
    if (c !== null) out.push(c);
  }
  return out;
}

/**
 * The P0 display marks at the cut. A mark after the cut goes. An entry whose exit leg went is shown open again (the
 * legs share `recordId`); its time, price, quantity, side and id are unchanged.
 */
export function cutDisplayMarks(cut: InformationCut, marks: readonly DisplayMark[]): DisplayMark[] {
  if (isLive(cut)) return marks.slice();
  const kept: DisplayMark[] = [];
  // Record numbers are local to a source. A later exit in another ledger must
  // never reopen a known trade with the same number.
  const key = (m: DisplayMark) => JSON.stringify([m.source, m.sourceClass, m.recordId]);
  const reopened = new Set<string>();
  for (const m of marks) {
    if (admits(cut, m.timeMs)) kept.push(m);
    else if (m.kind === 'exit') reopened.add(key(m));
  }
  return kept.map((m) =>
    m.kind === 'entry' && !m.open && reopened.has(key(m)) ? { ...m, open: true } : m,
  );
}

// ── Economic events ──────────────────────────────────────────────────────────────────────────────

/** One published value of an event's actual, and when it was published. */
export interface EventVintage {
  value: string | null;
  publishedAt: number;
}

/**
 * The published vintages of an event's actual (first release, then each revision), or null when not known. The engine
 * keeps only the latest value today (engine gap): pass none and the cut says the value may be a later revision.
 */
export type EventVintages = (mark: EventMark) => readonly EventVintage[] | null;

export interface CutEvent {
  mark: EventMark;
  /** Fixed words for what the cut changed or cannot vouch for. */
  notes: string[];
}

export const EVENT_NOTES = {
  revisable:
    'Actual as stored today: the engine keeps no first-release value, so this may include a later revision.',
  fromVintage: 'Actual as first published before the replay head.',
  notYetPublished: 'Not published by the replay head.',
  forecastAfter: 'The forecast was recorded after the release: hidden in replay.',
  forecastUnknown: 'When this forecast was recorded is not known.',
  scheduledAfter: 'Scheduled after the replay head: no actual, result or reading shown.',
} as const;

export interface EventCutOptions {
  /**
   * Events scheduled at or after the cut: `hide` (default — nothing after the head is shown) or `schedule` (title,
   * time and impact only, as a calendar would have listed it; for blackout bands ahead of the head).
   */
  after?: 'hide' | 'schedule';
  vintages?: EventVintages;
}

/**
 * An event mark at the cut. Before the cut: the actual known then (the last vintage published before it when vintages
 * are given, else the stored value, worded as possibly revised), a forecast recorded after the release removed with
 * the result derived from it. At or after the cut: hidden, or its schedule only.
 */
export function cutEvent(
  cut: InformationCut,
  mark: EventMark,
  options: EventCutOptions = {},
): CutEvent | null {
  if (isLive(cut)) return { mark, notes: [] };
  if (!admits(cut, mark.time)) {
    if ((options.after ?? 'hide') === 'hide' || !Number.isFinite(mark.time)) return null;
    return { mark: scheduleOnly(mark), notes: [EVENT_NOTES.scheduledAfter] };
  }
  const ev = mark.event;
  if (!ev) return { mark, notes: [] };
  const notes: string[] = [];
  let actual = ev.actual;
  let result = ev.result ?? null;
  const vintages = options.vintages?.(mark) ?? null;
  if (vintages) {
    const known = vintages
      .filter((v) => admits(cut, v.publishedAt))
      .sort((a, b) => a.publishedAt - b.publishedAt);
    const v = known.at(-1);
    if (!v) {
      actual = null;
      result = null;
      notes.push(EVENT_NOTES.notYetPublished);
    } else {
      if (v.value !== ev.actual) result = null; // the stored result reads the stored actual
      actual = v.value;
      notes.push(EVENT_NOTES.fromVintage);
    }
  } else if (ev.actual !== null) {
    notes.push(EVENT_NOTES.revisable);
  }
  let forecast = ev.forecast;
  const provenance = String(ev.forecastProvenance ?? 'Unknown');
  if (provenance === 'PostRelease') {
    forecast = null;
    result = null;
    notes.push(EVENT_NOTES.forecastAfter);
  } else if (provenance !== 'PreRelease' && forecast !== null) {
    notes.push(EVENT_NOTES.forecastUnknown);
  }
  return { mark: { ...mark, event: { ...ev, actual, forecast, result } }, notes };
}

export function cutEvents(
  cut: InformationCut,
  marks: readonly EventMark[],
  options: EventCutOptions = {},
): CutEvent[] {
  const out: CutEvent[] = [];
  for (const m of marks) {
    const c = cutEvent(cut, m, options);
    if (c) out.push(c);
  }
  return out;
}

function scheduleOnly(mark: EventMark): EventMark {
  const out: EventMark = {
    id: mark.id,
    time: mark.time,
    title: mark.title,
    currency: mark.currency,
    impact: mark.impact,
  };
  if (mark.kind !== undefined) out.kind = mark.kind;
  if (mark.badge !== undefined) out.badge = mark.badge;
  if (mark.event)
    out.event = {
      ...mark.event,
      actual: null,
      result: null,
      forecast: null,
      forecastProvenance: 'None',
    };
  return out;
}

// ── Tooltips and the inspector ───────────────────────────────────────────────────────────────────

export const AFTER_HEAD_WORDS = 'After the replay head: not shown in replay.';
export const UNKNOWN_TIME_WORDS = 'Time not known: not shown in replay.';

export type CutValue<V> =
  { readonly shown: true; readonly value: V } | { readonly shown: false; readonly words: string };

/** A tooltip, crosshair or inspector value stamped `t`: the value, or the words for why it is held back. */
export function cutValue<V>(
  cut: InformationCut,
  t: number | null | undefined,
  value: V,
): CutValue<V> {
  if (admits(cut, t)) return { shown: true, value };
  return {
    shown: false,
    words: typeof t === 'number' && Number.isFinite(t) ? AFTER_HEAD_WORDS : UNKNOWN_TIME_WORDS,
  };
}

// ── The assistant ────────────────────────────────────────────────────────────────────────────────

/** The context items known at the cut (bars, trades, notes, events an AI prompt is built from). */
export function cutContext<C>(
  cut: InformationCut,
  items: readonly C[],
  timeOf: (c: C) => number | null | undefined,
): C[] {
  return cutRecords(cut, items, timeOf);
}

/**
 * The line an assistant prompt starts with in replay, so the model stands on the same cut as the chart; null live.
 * `format` prints the instant (UTC ISO by default).
 */
export function cutPreamble(
  cut: InformationCut,
  format: (ms: number) => string = (ms) => new Date(ms).toISOString(),
): string | null {
  const at = cutInstant(cut);
  if (at === null) return null;
  if (!Number.isFinite(new Date(at).getTime()))
    return 'Bar Replay is on. No observations are known yet. Do not infer later data or place orders.';
  return (
    `Bar Replay is on: the chart stands at ${format(at)}. Treat everything after that instant as unknown — ` +
    'do not use, infer or mention later prices, fills, events, revisions or outcomes. This is a simulation; ' +
    'no order can be placed from it.'
  );
}
