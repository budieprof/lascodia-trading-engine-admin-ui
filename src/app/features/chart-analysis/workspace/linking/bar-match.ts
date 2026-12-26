/**
 * C14 (P1-LINK): the bar a linked chart has at a time another chart points at, or the gap where it has none.
 *
 * Crosshair sync used to put a linked chart's crosshair on its last bar at or before the time, even when that bar had
 * closed hours earlier (a market closed, a weekend, a missing hour). That shows a bar that is not there. Here the
 * time either falls inside one of the linked series' bars, or it is a gap, and the gap is said in words.
 *
 * Pure. Times are bar opens in UTC ms, ascending, as the chart plots them. Nothing here changes a bar.
 */

export type BarMatch =
  | { kind: 'match'; index: number; time: number }
  | {
      kind: 'gap';
      reason: 'no-bars' | 'before-history' | 'after-latest' | 'between-bars';
      /** The open of the last bar before the time (null: none). */
      before: number | null;
      /** The open of the first bar after the time (null: none). */
      after: number | null;
    };

/**
 * The bar of `times` containing `utcMs`. A bar covers [its open, the next bar's open), cut at one bar width
 * (`barMs`, when known) so a bar does not reach across a closed market. With `barMs` null the next open is the end;
 * the last bar then covers nothing past its own open.
 */
export function matchBar(times: readonly number[], utcMs: number, barMs: number | null): BarMatch {
  return matchAt(times.length, (i) => times[i], utcMs, barMs);
}

/** {@link matchBar} over bars (their `time`), without copying them: a crosshair move over 1 500 bars allocates nothing. */
export function matchBarOf(
  bars: ReadonlyArray<{ time: number }>,
  utcMs: number,
  barMs: number | null,
): BarMatch {
  return matchAt(bars.length, (i) => bars[i].time, utcMs, barMs);
}

function matchAt(
  n: number,
  timeAt: (i: number) => number,
  utcMs: number,
  barMs: number | null,
): BarMatch {
  if (n === 0) return { kind: 'gap', reason: 'no-bars', before: null, after: null };
  if (utcMs < timeAt(0))
    return { kind: 'gap', reason: 'before-history', before: null, after: timeAt(0) };
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (timeAt(mid) <= utcMs) lo = mid + 1;
    else hi = mid;
  }
  const i = lo - 1;
  const open = timeAt(i);
  const next = i + 1 < n ? timeAt(i + 1) : null;
  const width = barMs !== null && barMs > 0 ? barMs : null;
  let end: number;
  if (width !== null) end = next !== null ? Math.min(next, open + width) : open + width;
  else end = next ?? open + 1;
  if (utcMs < end) return { kind: 'match', index: i, time: open };
  if (next === null) return { kind: 'gap', reason: 'after-latest', before: open, after: null };
  return { kind: 'gap', reason: 'between-bars', before: open, after: next };
}

/** `2026-12-25 14:00 UTC`: a time as a gap names it, when the caller has no chart-timezone formatter. */
export function formatUtc(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return 'an unknown time';
  const p = (v: number) => String(v).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

/** A gap in words: what the linked chart lacks, at which time, and the bars around it. */
export function gapWords(
  match: BarMatch,
  symbol: string,
  utcMs: number,
  fmt: (ms: number) => string = formatUtc,
): string | null {
  if (match.kind === 'match') return null;
  const at = fmt(utcMs);
  const s = symbol.trim() || 'This chart';
  switch (match.reason) {
    case 'no-bars':
      return `${s}: no bars loaded, so nothing to show at ${at}.`;
    case 'before-history':
      return `${s}: no bar at ${at}. Its loaded history starts at ${fmt(match.after!)}.`;
    case 'after-latest':
      return `${s}: no bar at ${at}. Its latest bar opened at ${fmt(match.before!)}.`;
    case 'between-bars':
      return `${s}: no bar at ${at} (market closed or no data). Bars resume at ${fmt(match.after!)}.`;
  }
}

/** Whether a synchronised time range is covered by a linked chart's bars, and in words when it is not. */
export type RangeCoverage =
  | { kind: 'covered' }
  | { kind: 'partial'; missingBefore: boolean; missingAfter: boolean; words: string }
  | { kind: 'none'; words: string };

export function rangeCoverage(
  times: readonly (number | { time: number })[],
  fromMs: number,
  toMs: number,
  symbol: string,
  /** One bar of the linked chart (its last bar covers up to its open + this); null: its open only. */
  barMs: number | null = null,
  fmt: (ms: number) => string = formatUtc,
): RangeCoverage {
  const s = symbol.trim() || 'This chart';
  if (times.length === 0) return { kind: 'none', words: `${s}: no bars loaded for this span.` };
  const timeAt = (i: number) => {
    const item = times[i];
    return typeof item === 'number' ? item : item.time;
  };
  const first = timeAt(0);
  const last = timeAt(times.length - 1);
  const lastEnd = last + (barMs !== null && barMs > 0 ? barMs : 1);
  if (lastEnd <= fromMs || first > toMs)
    return {
      kind: 'none',
      words: `${s} has no bars between ${fmt(fromMs)} and ${fmt(toMs)}. Its loaded bars run from ${fmt(first)} to ${fmt(last)}.`,
    };
  // A whole viewport can fall inside a session break even with history on both sides.
  const start = matchAt(times.length, timeAt, fromMs, barMs);
  if (start.kind === 'gap' && start.after !== null && start.after > toMs)
    return {
      kind: 'none',
      words: `${s} has no bars between ${fmt(fromMs)} and ${fmt(toMs)}. Bars resume at ${fmt(start.after)}.`,
    };
  const missingBefore = first > fromMs;
  const missingAfter = lastEnd <= toMs;
  if (!missingBefore && !missingAfter) return { kind: 'covered' };
  const parts: string[] = [];
  if (missingBefore) parts.push(`starts at ${fmt(first)}`);
  if (missingAfter) parts.push(`ends at ${fmt(last)}`);
  return {
    kind: 'partial',
    missingBefore,
    missingAfter,
    words: `${s} covers part of this span: its loaded history ${parts.join(' and ')}.`,
  };
}
