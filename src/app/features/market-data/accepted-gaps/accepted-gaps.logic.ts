import type { Timeframe } from '@core/api/api.types';
import { durationText, normSymbol, parseUtc, utcInputToIso } from '../integrity/md-integrity.logic';
import type { AcceptedDataGap, AddAcceptedDataGapBody } from './accepted-gaps.types';

/**
 * Client-side checks MIRRORING the engine's (`AddAcceptedDataGapCommandValidator`, the handler's "wholly in the past"
 * and duplicate checks, `RemoveAcceptedDataGapCommandValidator`). The engine still decides.
 */

/** `AcceptedDataGapRules.IsSymbol` (upper-cased first). */
export const GAP_SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9._-]{0,31}$/;
export const GAP_MAX_SPAN_DAYS = 31;
export const GAP_REASON_MIN = 10;
export const GAP_REASON_MAX = 1000;
export const TIMEFRAMES: readonly Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];
const YEAR_2000 = Date.UTC(2000, 0, 1);

export interface GapDraft {
  symbol: string;
  /** '' = every timeframe. */
  timeframe: Timeframe | '';
  /** UTC `datetime-local` values. */
  from: string;
  to: string;
  reason: string;
}

export function emptyGapDraft(): GapDraft {
  return { symbol: '', timeframe: '', from: '', to: '', reason: '' };
}

/** The body to send, or null while the draft is incomplete. */
export function gapBody(d: GapDraft): AddAcceptedDataGapBody | null {
  const fromUtc = utcInputToIso(d.from);
  const toUtc = utcInputToIso(d.to);
  const symbol = normSymbol(d.symbol);
  if (!symbol || !fromUtc || !toUtc) return null;
  return { symbol, timeframe: d.timeframe || null, fromUtc, toUtc, reason: d.reason.trim() };
}

/** Why the engine would refuse the draft (empty = it would be accepted, as far as the console can tell). */
export function gapProblems(
  d: GapDraft,
  existing: readonly AcceptedDataGap[],
  nowMs = Date.now(),
): string[] {
  const p: string[] = [];
  const symbol = normSymbol(d.symbol);
  if (!GAP_SYMBOL_PATTERN.test(symbol))
    p.push('Symbol: an engine symbol — letters, digits, . _ - (at most 32).');
  const fromIso = utcInputToIso(d.from);
  const toIso = utcInputToIso(d.to);
  if (!fromIso || !toIso) p.push('Give the hole’s start and end (UTC).');
  else {
    const f = Date.parse(fromIso);
    const t = Date.parse(toIso);
    if (f < YEAR_2000) p.push('The start must be after 2000.');
    if (t <= f) p.push('The end must be after the start.');
    else if ((t - f) / 86_400_000 > GAP_MAX_SPAN_DAYS)
      p.push(`An accepted gap covers at most ${GAP_MAX_SPAN_DAYS} days.`);
    if (t > nowMs) p.push('An accepted gap must lie wholly in the past (the end is after now).');
    const tf = d.timeframe || null;
    if (
      existing.some(
        (g) =>
          !g.removed &&
          g.symbol === symbol &&
          (g.timeframe ?? null) === tf &&
          parseUtc(g.fromUtc) === f &&
          parseUtc(g.toUtc) === t,
      )
    )
      p.push('This gap is already accepted.');
  }
  const n = d.reason.trim().length;
  if (n < GAP_REASON_MIN)
    p.push(`Reason: say how the hole was verified (at least ${GAP_REASON_MIN} characters).`);
  else if (n > GAP_REASON_MAX) p.push(`Reason: at most ${GAP_REASON_MAX} characters.`);
  return p;
}

/** The span's length in words. */
export function gapSpan(g: { fromUtc: string; toUtc: string }): string {
  const f = parseUtc(g.fromUtc);
  const t = parseUtc(g.toUtc);
  return f === null || t === null ? '—' : durationText((t - f) / 1000);
}

/** Live first, then by symbol, newest span first (the engine's order within a symbol). */
export function sortGaps(rows: readonly AcceptedDataGap[]): AcceptedDataGap[] {
  return [...rows].sort(
    (a, b) =>
      Number(a.removed) - Number(b.removed) ||
      a.symbol.localeCompare(b.symbol) ||
      (parseUtc(b.fromUtc) ?? 0) - (parseUtc(a.fromUtc) ?? 0),
  );
}
