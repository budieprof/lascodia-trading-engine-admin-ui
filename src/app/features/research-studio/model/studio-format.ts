/**
 * The Research Studio's ONE way of showing times, folds and R values (usability review 2026-12-16: the same moment
 * showed as 10:55 in one panel and 11:55 in another, folds were 0-based in one picker and 1-based in the table next to
 * it, and net R came through as 2.0000000000001728).
 *
 * - **Times are UTC, always labelled.** The engine's DateTimes are UTC; a value serialised without a zone suffix
 *   (`2026-12-16T10:55:00`, a `DateTimeKind.Unspecified` value) is still UTC and is parsed as such — Angular's DatePipe
 *   would read it as the browser's LOCAL time and shift it by the browser's offset.
 * - **Folds are shown 1-based.** The engine's fold index (`FoldWindow.Index`, `ResearchTrialFold.FoldIndex`, a
 *   prediction's `fold`) is 0-based; "Fold 1" is index 0 everywhere in the studio. Requests still send the index.
 * - **R values** are signed, fixed decimals, with the unit: `+2.00 R`, `−0.50 R`, `0.00 R`.
 */
import { formatDate } from '@angular/common';

/** An ISO date-time with an explicit zone (`Z` or `±hh:mm` / `±hhmm`). */
const HAS_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/i;
/** `yyyy-MM-dd` alone (a calendar date: midnight UTC). */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Milliseconds of an engine timestamp. A string without a zone suffix is UTC (the engine has no other zone); a date
 * alone is midnight UTC. Null for null / unparseable input.
 */
export function engineUtcMs(value: string | number | Date | null | undefined): number | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s = value.trim();
  const iso = DATE_ONLY.test(s) ? `${s}T00:00:00Z` : HAS_ZONE.test(s) ? s : `${s}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** True when a DatePipe-style format shows a time of day (then the zone is stated). */
export function formatShowsTime(format: string): boolean {
  return /[Hhms]/.test(format.replace(/'[^']*'/g, ''));
}

/**
 * An engine timestamp in UTC with the given DatePipe format. The zone is labelled (`… 10:55 UTC`) whenever the
 * format shows a time of day, unless `label` says otherwise (a column already headed "(UTC)"). `—` for null.
 */
export function formatUtc(
  value: string | number | Date | null | undefined,
  format = 'd MMM y, HH:mm',
  label?: boolean,
): string {
  const ms = engineUtcMs(value);
  if (ms === null) return '—';
  const text = formatDate(ms, format, 'en-US', 'UTC');
  return (label ?? formatShowsTime(format)) ? `${text} UTC` : text;
}

// ── Folds ───────────────────────────────────────────────────────────────────

/** The 1-based number shown for an engine fold index (0-based). */
export function foldNumber(index: number): number {
  return index + 1;
}

/** "Fold 1" for engine index 0; `—` when there is no fold. */
export function foldLabel(index: number | null | undefined): string {
  return index == null || !Number.isFinite(index) ? '—' : `Fold ${foldNumber(index)}`;
}

// ── R values ────────────────────────────────────────────────────────────────

/**
 * An R amount: signed, fixed decimals, unit `R` (`+2.00 R`, `−0.50 R`, `0.00 R`; a value that rounds to zero is never
 * shown as `−0.00`). `—` for null / non-finite.
 */
export function rText(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const fixed = Math.abs(v).toFixed(digits);
  if (Number(fixed) === 0) return `${(0).toFixed(digits)} R`;
  return `${v > 0 ? '+' : '−'}${fixed} R`;
}

// ── Resolution of a label ───────────────────────────────────────────────────

/**
 * When a label was resolved, stated the same way in every panel: the engine's `resolveTimeUtc` /
 * `finalObservationUtc` is the CLOSE of the resolving bar and `resolveBarOpenUtc` its OPEN, so the sentence names
 * both — "at the close of the bar opening 4 Apr 07:00 → 4 Apr 08:00 UTC". Either side may be missing (then only the
 * known one is named, and said so).
 */
export function resolvedText(
  barOpenUtc: string | null | undefined,
  closeUtc: string | null | undefined,
  format = 'd MMM HH:mm',
): string {
  const open = engineUtcMs(barOpenUtc);
  const close = engineUtcMs(closeUtc);
  if (open === null && close === null) return 'not resolved';
  if (open !== null && close !== null)
    return `at the close of the bar opening ${formatUtc(open, format, false)} → ${formatUtc(close, format, true)}`;
  if (close !== null) return `at ${formatUtc(close, format, true)} (the resolving bar's close)`;
  return `on the bar opening ${formatUtc(open, format, true)} (its close is not reported)`;
}

/** The open of the bar whose close is `closeUtc`, given the bar duration; null when either is unknown. */
export function barOpenOf(
  closeUtc: string | null | undefined,
  barMs: number | null,
): string | null {
  const close = engineUtcMs(closeUtc);
  if (close === null || barMs == null || !(barMs > 0)) return null;
  return new Date(close - barMs).toISOString();
}

// ── Words ───────────────────────────────────────────────────────────────────

/** "1 decision", "2 decisions", "no decisions" (when `zero` is given). */
export function countText(
  n: number,
  singular: string,
  plural = `${singular}s`,
  zero?: string,
): string {
  if (n === 0 && zero) return zero;
  return `${n} ${n === 1 ? singular : plural}`;
}

/**
 * A person as the studio shows them (review fix: owners appeared as "user #8"): the engine's display name, else
 * "user #id" for an old answer without one, else `none`.
 */
export function personText(
  displayName: string | null | undefined,
  adminUserId: number | null | undefined,
  none = '—',
): string {
  const name = (displayName ?? '').trim();
  if (name) return name;
  return adminUserId != null && adminUserId > 0 ? `user #${adminUserId}` : none;
}

/**
 * "revision 2" for a revision id, looked up in the study's revision list (review fix: cards said "Base revision id 902");
 * the id alone, said so, when it is not listed.
 */
export function revisionByIdText(
  revisions: readonly { id: number; revisionNumber: number }[],
  revisionId: number | null | undefined,
): string {
  if (revisionId == null) return '';
  const rev = revisions.find((r) => r.id === revisionId);
  return rev ? `revision ${rev.revisionNumber}` : `revision id #${revisionId}`;
}
