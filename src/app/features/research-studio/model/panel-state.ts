/**
 * One vocabulary for every Research Studio panel that reads from the engine (review 2026-11-16, "failure ≠ empty"):
 * LOADING, EMPTY (a successful read with nothing in it), ERROR, FORBIDDEN (the caller lacks the key), NOT-FOUND (the
 * engine answers `-14` for a missing row AND for a study the caller may not see — the same words, on purpose),
 * DISABLED (an operator switched the capability off: HTTP 503 `-503`) and READY. A refusal is never rendered as empty.
 * Pure: specs drive it directly.
 */
import { HttpErrorResponse } from '@angular/common/http';

import { ApiError, type ResponseData } from '@core/api/api.types';
import { isPermissionDenied, loadErrorMessage } from '@core/api/load-error';

export type PanelStatus =
  | 'idle'
  | 'loading'
  | 'empty'
  | 'error'
  | 'forbidden'
  | 'notFound'
  | 'disabled'
  | 'ready';

export interface PanelState<T> {
  status: PanelStatus;
  data: T | null;
  /** The engine's own words for a failure (never empty for a failure). */
  message: string | null;
}

export const IDLE: PanelState<never> = { status: 'idle', data: null, message: null };
export const LOADING: PanelState<never> = { status: 'loading', data: null, message: null };

/** Mandatory audit reasons (most Studio commands: 1–1000 characters; the dialog asks for at least 5). */
export const REASON_MIN = 5;
export const REASON_MAX = 1000;

export function reasonProblem(
  reason: string | null | undefined,
  min = REASON_MIN,
  max = REASON_MAX,
): string | null {
  const n = (reason ?? '').trim().length;
  if (n < min) return `Give a reason of at least ${min} characters (it goes into the audit log).`;
  if (n > max) return `The reason is ${n} characters; at most ${max}.`;
  return null;
}

/** The failure class of an error or a refused envelope's code. */
export function failureStatus(code: string | null | undefined, httpStatus?: number): PanelStatus {
  if (httpStatus === 503 || code === '-503') return 'disabled';
  if (httpStatus === 404 || code === '-14' || code === '404') return 'notFound';
  if (httpStatus === 403 || code === '-403' || code === '403') return 'forbidden';
  return 'error';
}

/** A thrown failure (transport error or an `ApiError` from a refused envelope) as a panel state. */
export function failureState<T>(err: unknown, fallback = 'The request failed.'): PanelState<T> {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as { responseCode?: unknown; message?: unknown } | null;
    const code = typeof body?.responseCode === 'string' ? body.responseCode : null;
    const status = isPermissionDenied(err) ? 'forbidden' : failureStatus(code, err.status);
    return { status, data: null, message: loadErrorMessage(err, fallback) };
  }
  if (err instanceof ApiError) {
    return { status: failureStatus(err.code), data: null, message: err.message || fallback };
  }
  return { status: 'error', data: null, message: loadErrorMessage(err, fallback) };
}

/**
 * An envelope as a panel state. `isEmpty` decides when a SUCCESSFUL answer has nothing in it (default: null data or an
 * empty array). A `status:false` answer is a failure, classified by its code.
 */
export function envelopeState<T>(
  res: ResponseData<T> | null | undefined,
  fallback = 'The engine refused the request.',
  isEmpty: (d: T) => boolean = defaultIsEmpty,
): PanelState<T> {
  if (!res || typeof res !== 'object')
    return { status: 'error', data: null, message: 'The engine sent an empty answer.' };
  if (res.status === false)
    return {
      status: failureStatus(res.responseCode),
      data: null,
      message: (typeof res.message === 'string' && res.message.trim()) || fallback,
    };
  const data = (res.data ?? null) as T | null;
  if (data === null || isEmpty(data)) return { status: 'empty', data, message: null };
  return { status: 'ready', data, message: null };
}

function defaultIsEmpty(d: unknown): boolean {
  return Array.isArray(d) && d.length === 0;
}

/** Words for each failure state (the engine's message is shown beside them). */
export const FAILURE_HEADLINE: Record<'error' | 'forbidden' | 'notFound' | 'disabled', string> = {
  error: 'Could not load',
  forbidden: 'You do not have permission to see this',
  notFound: 'Not found, or not visible to you',
  disabled: 'Disabled by a platform operator',
};

/** One sentence for a write's failure (a refused envelope or a thrown error). */
export function writeFailure(
  err: unknown,
  fallback = 'The change was refused.',
): { status: PanelStatus; message: string } {
  const s = failureState(err, fallback);
  return { status: s.status, message: s.message ?? fallback };
}

/** A refused envelope's message (or null when it succeeded). */
export function refusalOf(
  res: ResponseData<unknown> | null | undefined,
  fallback = 'The change was refused.',
): string | null {
  if (res && res.status) return null;
  return (res && typeof res.message === 'string' && res.message.trim()) || fallback;
}
