import type { FeedHealthStatus, FeedHealthSymbolRow } from './feed-health.types';

/** Worst first: what needs attention leads the table. */
const ORDER: Record<string, number> = { stale: 0, slow: 1, ok: 2, closed: 3, idle: 4 };

export const STATUS_LABEL: Record<FeedHealthStatus, string> = {
  ok: 'OK',
  slow: 'Slow',
  stale: 'Stale',
  closed: 'Closed',
  idle: 'Idle',
};

export function statusLabel(status: string): string {
  return STATUS_LABEL[status as FeedHealthStatus] ?? status;
}

/** The `.dot` / `.chip` tone of a status. */
export function statusTone(status: string): 'ok' | 'warn' | 'bad' | '' {
  switch (status) {
    case 'ok':
      return 'ok';
    case 'slow':
      return 'warn';
    case 'stale':
      return 'bad';
    default:
      return '';
  }
}

/** Stale-skipped symbols sort after every other status: they are parked on purpose, not a problem. */
function rank(row: FeedHealthSymbolRow): number {
  return row.staleSkipped ? 5 : (ORDER[row.status] ?? 9);
}

export function sortRows(rows: readonly FeedHealthSymbolRow[]): FeedHealthSymbolRow[] {
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol));
}

/**
 * How a row's status is shown. A stale-skipped symbol (engine `staleSkipped`, status `idle`) gets its own neutral
 * state "Stale, skipped" — the workers skip it until data returns; it is not alerted and not an error.
 */
export function rowStatus(row: FeedHealthSymbolRow): {
  label: string;
  tone: 'ok' | 'warn' | 'bad' | 'skip' | '';
  key: string;
} {
  if (row.staleSkipped) return { label: 'Stale, skipped', tone: 'skip', key: 'stale-skipped' };
  return { label: statusLabel(row.status), tone: statusTone(row.status), key: row.status };
}

/** "since 2024-03-01" from the stale-skipped row's newest data; null when the engine sent none. */
export function lastDataText(row: FeedHealthSymbolRow): string | null {
  if (!row.lastDataUtc) return null;
  const ms = Date.parse(
    /[zZ]|[+-]\d\d:?\d\d$/.test(row.lastDataUtc) ? row.lastDataUtc : `${row.lastDataUtc}Z`,
  );
  return Number.isNaN(ms) ? null : `last data ${new Date(ms).toISOString().slice(0, 10)}`;
}

/** "H4, D1 series skipped (stale)" for a live symbol with silent series; null when none. */
export function staleSeriesText(row: FeedHealthSymbolRow): string | null {
  const series = (row.staleSeries ?? []).filter((s) => !!s);
  return !row.staleSkipped && series.length > 0 ? `${series.join(', ')} skipped (stale)` : null;
}

/** "250 ms", "1.5 s", "42 s", "3.0 min", or "—" when there is no number. */
export function fmtMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const abs = Math.abs(ms);
  if (abs < 1000) return `${Math.round(ms)} ms`;
  if (abs < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  if (abs < 120_000) return `${Math.round(ms / 1000)} s`;
  if (abs < 7_200_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}

/** "just now", "12 s ago", "4 min ago", "2.5 h ago", "never". */
export function fmtAgo(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return 'never';
  if (seconds < 1) return 'just now';
  if (seconds < 120) return `${Math.round(seconds)} s ago`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min ago`;
  return `${(seconds / 3600).toFixed(1)} h ago`;
}

/** Clock offset in words: "+40 ms", "−2.0 h (clock skew)". */
export function fmtOffset(ms: number | null | undefined, skewed: boolean): string {
  if (ms === null || ms === undefined) return '—';
  const sign = ms > 0 ? '+' : ms < 0 ? '−' : '';
  const text = `${sign}${fmtMs(Math.abs(ms))}`;
  return skewed ? `${text} (clock skew)` : text;
}

/** The summary line under the card title. */
export function summaryText(r: {
  ok: number;
  slow: number;
  stale: number;
  closed: number;
  idle: number;
  onFallback?: number;
  staleSkipped?: number;
}): string {
  const parts = [`${r.ok} ok`];
  // The engine counts a stale-skipped symbol as idle too; say it once, under its own name.
  const skipped = r.staleSkipped ?? 0;
  const idle = Math.max(0, r.idle - skipped);
  if (r.slow) parts.push(`${r.slow} slow`);
  if (r.stale) parts.push(`${r.stale} stale`);
  if (r.closed) parts.push(`${r.closed} closed`);
  if (idle) parts.push(`${idle} idle`);
  if (skipped) parts.push(`${skipped} stale, skipped`);
  if (r.onFallback) parts.push(`${r.onFallback} on fallback`);
  return parts.join(' · ');
}

/**
 * The live-price fallback marker of a row: null when the symbol is not on a fallback episode; else whether a secondary
 * serves it (`serving`) and the words to show ("live prices from mt5-x since 14:03:10 UTC" or "no secondary passes the
 * guards: live price stale").
 */
export function fallbackMarker(row: {
  onFallback?: boolean;
  fallbackSourceId?: string | null;
  fallbackSinceUtc?: string | null;
}): { serving: boolean; label: string; detail: string } | null {
  if (!row.onFallback) return null;
  const since = row.fallbackSinceUtc ? utcClock(row.fallbackSinceUtc) : null;
  if (row.fallbackSourceId)
    return {
      serving: true,
      label: 'On fallback',
      detail: `live prices from ${row.fallbackSourceId}${since ? ` since ${since} UTC` : ''}`,
    };
  return {
    serving: false,
    label: 'Fallback: none eligible',
    detail: `no secondary passes the guards: live price stale${since ? ` (since ${since} UTC)` : ''}`,
  };
}

/** "14:03:10" of a UTC ISO time (a value without a zone is read as UTC). */
function utcClock(iso: string): string | null {
  const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString().slice(11, 19);
}
