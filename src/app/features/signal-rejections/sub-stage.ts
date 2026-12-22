/**
 * Labels for EA sub-stages that are not plain rejections (EA 8.47.318 / 8.47.319, `SignalProcessor.mqh`):
 *
 * - `Retry.HttpErrors` — a Tier-2 claim (`POST /order/from-signal`) got no engine answer (transport, timeout, cycle
 *   budget, 5xx) or a 401 / 429 in front of the handler. The signal is NOT deduped: the EA claims it again when the
 *   feed serves it again. Metadata: `httpCode`, `errorCategory`, `kind` (`Transport` | `Timeout` | `CycleBudget` |
 *   `EngineServer` | `Auth` | `RateLimited`), `attempt`, `maxAttempts`.
 * - `GiveUp.HttpErrors` — the EA gave up locally after `maxAttempts` (10) such failures and deduped the signal.
 *   Metadata: `consecErrors`, `httpCode`, `errorCategory`, `kind`.
 *
 * Other `Retry.*` / `GiveUp.*` sub-stages get the same family label.
 */
export interface SubStageNote {
  /** Short chip text. */
  label: string;
  /** Chip tone: a retry is in progress (warn), a give-up is final (bad). */
  tone: 'warn' | 'bad';
  /** Tooltip / sentence. */
  detail: string;
}

const KIND_TEXT: Record<string, string> = {
  Transport: 'no answer (transport)',
  Timeout: 'timed out',
  CycleBudget: "deferred by the EA's per-cycle request budget",
  EngineServer: 'engine server error',
  Auth: 'sign-in refused (401, the EA re-authenticates)',
  RateLimited: 'rate limited (429)',
};

function metadata(json: string | null | undefined): Record<string, unknown> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The note for a sub-stage, or null for an ordinary rejection sub-stage. */
export function subStageNote(
  subStage: string | null | undefined,
  metadataJson?: string | null,
): SubStageNote | null {
  if (!subStage) return null;
  const meta = metadata(metadataJson);
  const kind = typeof meta['kind'] === 'string' ? (meta['kind'] as string) : null;
  const kindText = kind ? (KIND_TEXT[kind] ?? kind) : null;
  const http = num(meta['httpCode']);
  const cause = [kindText, http !== null && http > 0 ? `HTTP ${http}` : null]
    .filter(Boolean)
    .join(', ');

  if (subStage.startsWith('Retry.')) {
    const attempt = num(meta['attempt']);
    const max = num(meta['maxAttempts']);
    const of = attempt !== null ? ` ${attempt}${max !== null ? `/${max}` : ''}` : '';
    return {
      label: `Retrying${of}`,
      tone: 'warn',
      detail:
        `Transient claim failure${cause ? ` (${cause})` : ''}: the EA did not get an engine answer and claims the ` +
        'signal again when it is served again — not a rejection by itself.',
    };
  }
  if (subStage.startsWith('GiveUp.')) {
    const count = num(meta['consecErrors']);
    return {
      label: 'Gave up',
      tone: 'bad',
      detail:
        `The EA gave up on this signal locally${count !== null ? ` after ${count} transient failures` : ''}` +
        `${cause ? ` (last: ${cause})` : ''} and will not claim it again.`,
    };
  }
  return null;
}
