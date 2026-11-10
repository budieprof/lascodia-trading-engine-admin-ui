/**
 * Pine-watch health and per-author fire rates, as pure decisions (engine `Monitoring/ScriptWatch/ScriptWatchHealth`,
 * `GetWatchAuthorStatsQuery`).
 *
 * - **Health** — a watch whose trigger reads its script (`scriptready`, `scriptentry`…) is judged every two minutes:
 *   `Healthy` | `Degraded` | `Broken`, with the reason and the last fresh script reading. An unhealthy watch may
 *   silently never fire, so the board shows it on the row and in a banner. `scriptFallbackSinceUtc` = it is running on
 *   its plain price condition (`Monitoring:ScriptWatch:FallbackToPlainOnBroken`).
 * - **Author stats** — of the watches each origin / script author created in a window: created, fired, expired,
 *   pruned, invalidated, cancelled, still live, and the fire rate.
 */
import type { AnalysisMonitorDto } from '@core/api/api.types';
import type { WatchAuthorStatsRow } from './analysis-monitors.types';

export type HealthTone = 'warn' | 'bad' | 'info';

export interface WatchHealthView {
  /** "Script broken" / "Script degraded" / "On fallback". */
  label: string;
  tone: HealthTone;
  /** The engine's reason, or a fallback sentence. */
  reason: string;
  /** Hover text: reason, since, last good reading, fallback note. */
  title: string;
  lastEvalAtUtc: string | null;
  onFallback: boolean;
}

function fmt(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 16).replace('T', ' ') + 'Z';
}

/**
 * The health badge of a monitor, or null when there is nothing to say (a plain watch, a healthy one, one not judged
 * yet, or one no longer live).
 */
export function watchHealthOf(
  m: Pick<
    AnalysisMonitorDto,
    | 'status'
    | 'scriptHealth'
    | 'scriptHealthReason'
    | 'scriptHealthSinceUtc'
    | 'scriptLastEvalAtUtc'
    | 'scriptFallbackSinceUtc'
  >,
): WatchHealthView | null {
  if ((m.status ?? '') !== 'Active') return null;
  const state = (m.scriptHealth ?? '').trim();
  const onFallback = !!m.scriptFallbackSinceUtc;
  const unhealthy = state === 'Degraded' || state === 'Broken';
  if (!unhealthy && !onFallback) return null;

  const reason =
    (m.scriptHealthReason ?? '').trim() ||
    (onFallback ? 'running on its plain price condition' : 'the script is not producing readings');
  const lastEval = m.scriptLastEvalAtUtc ?? null;
  const lines = [
    unhealthy
      ? `${state === 'Broken' ? 'Broken' : 'Degraded'}: ${reason}`
      : `Running on fallback: ${reason}`,
  ];
  const since = fmt(m.scriptHealthSinceUtc);
  if (since) lines.push(`Since ${since}`);
  lines.push(`Last good script reading: ${fmt(lastEval) ?? 'never'}`);
  if (onFallback)
    lines.push(
      `On its plain price condition since ${fmt(m.scriptFallbackSinceUtc) ?? '?'} — the script is not deciding.`,
    );
  else if (state === 'Broken') lines.push('This watch will not fire until the script is fixed.');

  return {
    label: onFallback ? 'On fallback' : state === 'Broken' ? 'Script broken' : 'Script degraded',
    tone: onFallback ? 'info' : state === 'Broken' ? 'bad' : 'warn',
    reason,
    title: lines.join('\n'),
    lastEvalAtUtc: lastEval,
    onFallback,
  };
}

/** The board banner for unhealthy Pine watches, or null when every one is healthy. */
export function unhealthyBanner(
  counters:
    | { unhealthyScriptWatches?: number; scriptWatchesOnFallback?: number }
    | null
    | undefined,
): string | null {
  const n = counters?.unhealthyScriptWatches ?? 0;
  const f = counters?.scriptWatchesOnFallback ?? 0;
  if (n <= 0 && f <= 0) return null;
  const parts: string[] = [];
  if (n > 0)
    parts.push(
      `${n} Pine watch${n === 1 ? ' is' : 'es are'} not healthy and may never fire — see the rows marked "Script broken" or "Script degraded"`,
    );
  if (f > 0)
    parts.push(
      `${f} ${f === 1 ? 'is' : 'are'} running on the plain price condition because the script broke`,
    );
  return parts.join('; ') + '.';
}

/** "42%" / "—". */
export function fireRateText(row: Pick<WatchAuthorStatsRow, 'fireRate' | 'created'>): string {
  if (!row.created || row.fireRate == null || !Number.isFinite(row.fireRate)) return '—';
  return `${Math.round(row.fireRate * 100)}%`;
}

const ORIGIN_WORDS: Record<string, string> = {
  operator: 'Operator',
  assistant: 'Assistant',
  'patient-trader': 'Patient Trader',
  hunter: 'Hunter',
  'spot-watch': 'Spot watch',
};

const AUTHOR_WORDS: Record<string, string> = {
  ai: 'AI script',
  synthesized: 'engine-written script',
  operator: 'operator script',
  plain: 'plain (no script)',
  unknown: 'script',
  all: 'all',
};

export function originWord(origin: string): string {
  return ORIGIN_WORDS[origin] ?? origin;
}

export function authorWord(author: string): string {
  return AUTHOR_WORDS[author] ?? author;
}
