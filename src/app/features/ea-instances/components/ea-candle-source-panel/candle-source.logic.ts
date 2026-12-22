import type { ConfigChangeDto } from '@core/services/config.service';

/**
 * Decisions of the candle-source designation control (engine 21f8fd02d, 2026-12-16, `PUT admin/ea/candle-source`):
 *
 * - **Pre-flight.** The engine refuses (`-11`) a designation unless the target instance — or its data program — has
 *   delivered live-eligible ticks of every symbol it takes over within `MarketData:CandleSource:PreflightSeconds` (60 s).
 *   Clearing a designation needs none.
 * - **Force.** `force: true` with a `reason` of at least 10 characters (at most 500) overrides it; both audit trails
 *   record it.
 * - **Audit.** Every change writes an `EngineConfigAuditLog` row (read back through `GET config/history` under the
 *   designation keys) and an AuditEvent `platform.candle_source.changed`.
 * - **Handover.** For `MarketData:CandleSource:HandoverMinutes` (30) after a change the previous source keeps writing
 *   its own stream as a secondary (never the live price or history).
 */

/** `MarketData:CandleStreamInstanceId` (global) and `MarketData:CandleStreamInstanceId:{SYMBOL}` (per symbol). */
export const CANDLE_SOURCE_KEY_PREFIX = 'MarketData:CandleStreamInstanceId';

export const FORCE_REASON_MIN = 10;
export const FORCE_REASON_MAX = 500;

/** The engine's validator for `reason` when `force` is set; null when acceptable (or force is off). */
export function forceReasonError(force: boolean, reason: string): string | null {
  if (!force) return null;
  const trimmed = reason.trim();
  if (trimmed.length < FORCE_REASON_MIN)
    return `A reason of at least ${FORCE_REASON_MIN} characters is required to force the change.`;
  if (reason.length > FORCE_REASON_MAX) return `At most ${FORCE_REASON_MAX} characters.`;
  return null;
}

/** The body for `PUT admin/ea/candle-source`: force and reason only when the operator forces the change. */
export function designationBody(
  change: { symbol?: string; instanceId: string },
  force: boolean,
  reason: string,
): { symbol?: string; instanceId: string; force?: boolean; reason?: string } {
  return force && change.instanceId
    ? { ...change, force: true, reason: reason.trim() }
    : { ...change };
}

/** The engine's refusal in a failed call: the envelope's message (HTTP 200 `status: false` or HTTP 400 body). */
export function refusalText(source: unknown, fallback = 'The engine refused the change.'): string {
  const r = source as {
    message?: unknown;
    error?: { message?: unknown; errors?: unknown } | null;
  } | null;
  const body = r?.error;
  if (body && typeof body.message === 'string' && body.message.trim()) return body.message;
  // A FluentValidation 400 may carry `errors: { Reason: ["…"] }` instead of a message.
  if (body && body.errors && typeof body.errors === 'object') {
    const first = Object.values(body.errors as Record<string, unknown>)
      .flat()
      .find((m) => typeof m === 'string');
    if (typeof first === 'string') return first;
  }
  if (typeof r?.message === 'string' && r.message.trim() && !/^Http failure/.test(r.message))
    return r.message;
  return fallback;
}

/** True when the refusal reads as the live-stream pre-flight's (the one `force` can override). */
export function isPreflightRefusal(message: string): boolean {
  return /pre-?flight|live-eligible|live ticks|not (yet )?stream|force/i.test(message);
}

export interface DesignationChange {
  changedAt: string;
  /** "Global default" or the symbol. */
  scope: string;
  from: string;
  to: string;
  /** The change was forced past a failed pre-flight (the engine writes "FORCED" into the reason). */
  forced: boolean;
  reason: string | null;
  changedByAccountId: number;
}

/** `GET config/history` rows of the designation keys, as designation changes (newest first, as the engine sends). */
export function designationChanges(rows: readonly ConfigChangeDto[]): DesignationChange[] {
  return rows
    .filter(
      (r) => r.key === CANDLE_SOURCE_KEY_PREFIX || r.key.startsWith(`${CANDLE_SOURCE_KEY_PREFIX}:`),
    )
    .map((r) => ({
      changedAt: r.changedAt,
      scope:
        r.key === CANDLE_SOURCE_KEY_PREFIX
          ? 'Global default'
          : r.key.slice(CANDLE_SOURCE_KEY_PREFIX.length + 1).toUpperCase(),
      from: r.oldValue ? r.oldValue : '(none)',
      to: r.newValue ? r.newValue : '(none)',
      forced: /FORCED/.test(r.reason ?? ''),
      reason: r.reason,
      changedByAccountId: r.changedByAccountId,
    }));
}
