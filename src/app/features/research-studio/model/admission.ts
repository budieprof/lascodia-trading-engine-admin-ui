/**
 * W10 run admission (engine `SubmitResearchStudyRunCommandHandler`, plan §5/§12): a submission is QUEUED, DEFERRED
 * (retryable: the operator paused admissions or the organisation is at its active-run limit — `responseCode` `-429`,
 * `data` = the durable request id, a `Retry-After` header; the SAME idempotency key queues it later), DISABLED (an
 * operator switched the `runs` capability off: HTTP 503 `-503`) or REFUSED (anything else, e.g. an oversized plan).
 * Pure: the preflight panel and its spec share it.
 */
import { HttpErrorResponse, type HttpHeaders } from '@angular/common/http';

import type { ResponseData } from '@core/api/api.types';

import type { RunAdmission } from '../types/ops.types';

export const RETRYABLE_ADMISSION_CODE = '-429';
export const CAPABILITY_DISABLED_CODE = '-503';

/** `Retry-After` as seconds: delta-seconds or an HTTP date (relative to `nowMs`). Null when absent or unreadable. */
export function retryAfterSeconds(
  value: string | null | undefined,
  nowMs = Date.now(),
): number | null {
  if (value == null) return null;
  const v = value.trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v);
  const at = Date.parse(v);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.ceil((at - nowMs) / 1000));
}

function requestIdOf(data: unknown): number | null {
  return typeof data === 'number' && Number.isFinite(data) && data > 0 ? data : null;
}

/** Classifies an answer that arrived (any HTTP status the client did not throw for). */
export function admissionOf(
  body: ResponseData<number> | null,
  headers: Pick<HttpHeaders, 'get'> | null,
  idempotencyKey: string,
  nowMs = Date.now(),
): RunAdmission {
  if (body && body.status && typeof body.data === 'number' && body.data > 0)
    return { kind: 'queued', runId: body.data, message: body.message ?? 'Run queued.' };
  const code = body?.responseCode ?? null;
  const message = body?.message?.trim() || null;
  if (code === RETRYABLE_ADMISSION_CODE) {
    const after = retryAfterSeconds(headers?.get('Retry-After') ?? null, nowMs);
    return {
      kind: 'deferred',
      requestId: requestIdOf(body?.data),
      retryAfterSeconds: after,
      retryAtMs: after == null ? null : nowMs + after * 1000,
      message:
        message ??
        'Run admission is deferred; nothing was queued. Retry later with the same request.',
      idempotencyKey,
    };
  }
  if (code === CAPABILITY_DISABLED_CODE)
    return {
      kind: 'disabled',
      message:
        message ??
        'Runs are disabled by a platform operator. Reading studies and results still works.',
    };
  return { kind: 'refused', code, message: message ?? 'The run was not queued.' };
}

/** Classifies a transport failure (HTTP 429 from the rate limiter, 503 from the capability gate, …). */
export function admissionOfError(
  err: unknown,
  idempotencyKey: string,
  nowMs = Date.now(),
): RunAdmission | null {
  if (!(err instanceof HttpErrorResponse)) return null;
  const body = (
    err.error && typeof err.error === 'object' ? err.error : null
  ) as ResponseData<number> | null;
  if (err.status === 429) {
    const after = retryAfterSeconds(err.headers?.get('Retry-After') ?? null, nowMs);
    return {
      kind: 'deferred',
      requestId: requestIdOf(body?.data),
      retryAfterSeconds: after,
      retryAtMs: after == null ? null : nowMs + after * 1000,
      message: body?.message?.trim() || 'Too many requests right now; nothing was queued.',
      idempotencyKey,
    };
  }
  if (err.status === 503 && body?.responseCode === CAPABILITY_DISABLED_CODE)
    return {
      kind: 'disabled',
      message:
        body.message?.trim() ||
        'Runs are disabled by a platform operator. Reading studies and results still works.',
    };
  return null;
}

/** Seconds left before a deferred request may be retried (0 = now; null = the engine gave no time). */
export function secondsUntilRetry(a: RunAdmission, nowMs = Date.now()): number | null {
  if (a.kind !== 'deferred' || a.retryAtMs == null) return null;
  return Math.max(0, Math.ceil((a.retryAtMs - nowMs) / 1000));
}

export function retryCountdownText(seconds: number | null): string {
  if (seconds == null) return 'The engine did not say when to retry.';
  if (seconds <= 0) return 'You can retry now.';
  if (seconds < 90) return `Retry in ${seconds} s.`;
  return `Retry in ${Math.ceil(seconds / 60)} min.`;
}

/**
 * What a screen reader hears about the countdown: the text changes only at coarse steps (whole minutes above 90 s,
 * then 60 / 30 / 10 s, then "now"), so a polite live region announces a handful of times, never every second.
 */
export function admissionAnnouncement(seconds: number | null): string {
  if (seconds == null) return 'Run request deferred. The engine did not say when to retry.';
  if (seconds <= 0) return 'You can retry the run request now.';
  if (seconds > 90)
    return `Run request deferred. Retry in about ${Math.ceil(seconds / 60)} minutes.`;
  const step = seconds > 60 ? 90 : seconds > 30 ? 60 : seconds > 10 ? 30 : 10;
  return `Run request deferred. Retry in under ${step} seconds.`;
}
