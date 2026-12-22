import { HttpErrorResponse } from '@angular/common/http';
import { map, type OperatorFunction } from 'rxjs';

import { AuthResponseCode } from '@core/auth/bff.types';
import { entitlementRefusalMessage } from '@core/market-data/entitlement-refusal';
import { quotaRefusalMessage } from '@core/plans/quota-refusal';
import { ApiError, type PagedData, type ResponseData } from './api.types';

/**
 * A FAILED read is never an empty one (review 2026-11-16, "failure ≠ empty").
 *
 * The engine answers many refusals as HTTP 200 with `{ status: false, message, responseCode }`. A
 * page that reads `res.data ?? []` turns that into "No items" — and on the health and money pages
 * an outage then looks like "all clear". These helpers make the refusal an error (an `ApiError`
 * carrying the engine's own message), so it reaches the page's error state instead.
 *
 * The one `status:false` that is NOT a failure is the two-person answer `-202-approval` (contract
 * C3.3): the request was accepted and waits for a second approver. It is passed through untouched
 * (see `isApprovalPendingEnvelope`); the approval interceptor has already told the operator.
 */

/** What an envelope means for the page that asked. */
export type EnvelopeOutcome<T> =
  | { kind: 'ok'; data: T | null }
  | { kind: 'approval-pending'; response: ResponseData<T> }
  | { kind: 'refused'; error: ApiError };

const DEFAULT_REFUSAL = 'The engine refused the request.';

/** Classify an envelope: success, parked for a second approver, or refused. */
export function envelopeOutcome<T>(
  res: ResponseData<T> | null | undefined,
  fallback = DEFAULT_REFUSAL,
): EnvelopeOutcome<T> {
  if (res && res.responseCode === AuthResponseCode.ApprovalPending) {
    return { kind: 'approval-pending', response: res };
  }
  if (!res || typeof res !== 'object') {
    return {
      kind: 'refused',
      error: new ApiError('NO_BODY', 'The engine sent an empty answer.', {
        data: null,
        status: false,
        message: null,
        responseCode: null,
      }),
    };
  }
  if (res.status === false) {
    const message =
      typeof res.message === 'string' && res.message.trim() ? res.message.trim() : fallback;
    return {
      kind: 'refused',
      error: new ApiError(res.responseCode ?? 'UNKNOWN', message, res as ResponseData<unknown>),
    };
  }
  return { kind: 'ok', data: res.data ?? null };
}

/**
 * The envelope itself when it is a success or approval-pending; throws the refusal as an
 * {@link ApiError} (the engine's message) otherwise. For call sites that keep the envelope.
 */
export function assertEnvelopeOk<T>(
  res: ResponseData<T> | null | undefined,
  fallback = DEFAULT_REFUSAL,
): ResponseData<T> {
  const outcome = envelopeOutcome(res, fallback);
  if (outcome.kind === 'refused') throw outcome.error;
  return res as ResponseData<T>;
}

/** rxjs form of {@link assertEnvelopeOk}: a `status:false` answer becomes an error notification. */
export function failOnRefusal<T>(
  fallback = DEFAULT_REFUSAL,
): OperatorFunction<ResponseData<T>, ResponseData<T>> {
  return map((res) => assertEnvelopeOk(res, fallback));
}

/**
 * A paged list read for a table. A refusal (and an approval-pending answer, which no list read
 * expects) throws; a success without a body is a genuinely empty page.
 */
export function pagedOrThrow<T>(
  res: ResponseData<PagedData<T>> | null | undefined,
  fallback = 'The engine refused the list request.',
): PagedData<T> {
  const outcome = envelopeOutcome(res, fallback);
  if (outcome.kind === 'refused') throw outcome.error;
  if (outcome.kind === 'approval-pending') {
    throw new ApiError(
      AuthResponseCode.ApprovalPending,
      'The request is waiting for a second approver.',
      res as ResponseData<unknown>,
    );
  }
  return outcome.data ?? emptyPage<T>();
}

/** The rows of a list read (`data.data`); throws on a refusal like {@link pagedOrThrow}. */
export function rowsOrThrow<T>(
  res: ResponseData<PagedData<T>> | null | undefined,
  fallback?: string,
): T[] {
  return pagedOrThrow(res, fallback).data ?? [];
}

/** An empty page — what a SUCCESSFUL read with nothing in it looks like. */
export function emptyPage<T>(): PagedData<T> {
  return {
    data: [],
    pager: {
      totalItemCount: 0,
      filter: null,
      currentPage: 1,
      itemCountPerPage: 25,
      pageNo: 0,
      pageSize: 25,
    },
  };
}

const PERMISSION_CODES_NOT_DENIAL = new Set([
  '-403-quota',
  '-403-entitlement',
  AuthResponseCode.Csrf,
]);

/** True for a plain "you may not read this" (HTTP 403 that is not a quota / entitlement / CSRF answer). */
export function isPermissionDenied(err: unknown): boolean {
  if (err instanceof HttpErrorResponse) {
    if (err.status !== 403) return false;
    const code = (err.error as { responseCode?: unknown } | null)?.responseCode;
    return !(typeof code === 'string' && PERMISSION_CODES_NOT_DENIAL.has(code));
  }
  if (err instanceof ApiError) return err.code === '-403' || err.code === '403';
  return false;
}

/** One field's messages of an ASP.NET `ValidationProblemDetails` (`errors: { field: [message…] }`). */
export interface FieldError {
  field: string;
  messages: string[];
}

/**
 * The field errors of a 400 `ValidationProblemDetails` (model-binding failures under `[ApiController]`: malformed JSON, a
 * non-numeric id, a missing required value — engine finding O-1). Empty for anything else. A `$.` / `$` JSON-path prefix
 * is dropped so `$.rules.dailyReset` reads `rules.dailyReset`.
 */
export function validationErrors(err: unknown): FieldError[] {
  const body = err instanceof HttpErrorResponse ? err.error : null;
  if (!body || typeof body !== 'object') return [];
  const errors = (body as { errors?: unknown }).errors;
  if (!errors || typeof errors !== 'object' || Array.isArray(errors)) return [];
  const out: FieldError[] = [];
  for (const [key, v] of Object.entries(errors as Record<string, unknown>)) {
    const messages = (Array.isArray(v) ? v : [v])
      .filter((m): m is string => typeof m === 'string' && !!m.trim())
      .map((m) => m.trim());
    if (!messages.length) continue;
    out.push({ field: key.replace(/^\$\.?/, '') || 'request', messages });
  }
  return out;
}

const MAX_FIELDS = 8;

/** A `ValidationProblemDetails` as one sentence: its title, then each field's messages (null when it is not one). */
function validationProblemMessage(err: unknown): string | null {
  const fields = validationErrors(err);
  if (!fields.length) return null;
  const body = (err as HttpErrorResponse).error as { title?: unknown };
  const title =
    typeof body.title === 'string' && body.title.trim()
      ? body.title.trim()
      : 'The request was not valid.';
  const shown = fields.slice(0, MAX_FIELDS).map((f) => `${f.field}: ${f.messages.join(' ')}`);
  const more = fields.length > MAX_FIELDS ? ` (+${fields.length - MAX_FIELDS} more)` : '';
  return `${title.replace(/\.?$/, '.')} ${shown.join('; ')}${more}`;
}

/**
 * One sentence for a failed read, preferring the engine's own words. Never empty, never "0". A 400
 * `ValidationProblemDetails` keeps its field errors (`field: message; …`).
 */
export function loadErrorMessage(err: unknown, fallback = 'The request failed.'): string {
  if (err === null || err === undefined) return fallback;
  const special = quotaRefusalMessage(err) ?? entitlementRefusalMessage(err);
  if (special) return special;
  if (err instanceof ApiError) {
    if (err.isApprovalPending) return 'The request is waiting for a second approver.';
    return err.message || fallback;
  }
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'The engine could not be reached.';
    const body = err.error as { message?: unknown } | string | null;
    const engineMessage =
      body && typeof body === 'object' && typeof body.message === 'string' && body.message.trim()
        ? body.message.trim()
        : null;
    if (engineMessage) return engineMessage;
    const problem = validationProblemMessage(err);
    if (problem) return problem;
    if (err.status === 401) return 'Your session has ended. Sign in again.';
    if (err.status === 403) return 'You do not have permission to read this.';
    if (err.status === 504 || err.status === 408) return 'The engine did not answer in time.';
    return `${fallback} (HTTP ${err.status})`;
  }
  if (typeof err === 'string') return err.trim() || fallback;
  if (typeof err === 'object') {
    const e = err as { name?: unknown; message?: unknown; error?: { message?: unknown } };
    if (e.name === 'TimeoutError') return 'The engine did not answer in time.';
    if (e.error && typeof e.error.message === 'string' && e.error.message.trim())
      return e.error.message.trim();
    if (typeof e.message === 'string' && e.message.trim()) return e.message.trim();
  }
  return fallback;
}
