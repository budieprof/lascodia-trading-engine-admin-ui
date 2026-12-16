import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { ApiError, type PagedData, type ResponseData } from './api.types';
import {
  assertEnvelopeOk,
  envelopeOutcome,
  failOnRefusal,
  isPermissionDenied,
  loadErrorMessage,
  pagedOrThrow,
  rowsOrThrow,
} from './load-error';

const page = (rows: number[]): PagedData<number> => ({
  data: rows,
  pager: { totalItemCount: rows.length, filter: null, currentPage: 1, itemCountPerPage: 25, pageNo: 1, pageSize: 25 },
});
const ok = <T>(data: T | null): ResponseData<T> => ({ status: true, data, message: null, responseCode: '00' });
const refused = (message: string | null, code = '-11'): ResponseData<never> => ({
  status: false,
  data: null,
  message,
  responseCode: code,
});
const approval: ResponseData<unknown> = {
  status: false,
  data: { approvalId: 7, expiresAtUtc: '2026-12-15T00:00:00Z' } as unknown,
  message: 'Sent for approval',
  responseCode: '-202-approval',
};

describe('envelopeOutcome', () => {
  it('classifies success, refusal and approval-pending separately', () => {
    expect(envelopeOutcome(ok([1]))).toEqual({ kind: 'ok', data: [1] });
    const r = envelopeOutcome(refused('Account is deactivated'));
    expect(r.kind).toBe('refused');
    expect(r.kind === 'refused' && r.error.message).toBe('Account is deactivated');
    expect(envelopeOutcome(approval).kind).toBe('approval-pending');
  });

  it('treats a missing body as a refusal, not as "nothing"', () => {
    expect(envelopeOutcome(null).kind).toBe('refused');
    expect(envelopeOutcome(undefined).kind).toBe('refused');
  });

  it('falls back to a sentence when the engine sent no message', () => {
    const r = envelopeOutcome(refused(null), 'Fallback text.');
    expect(r.kind === 'refused' && r.error.message).toBe('Fallback text.');
  });
});

describe('assertEnvelopeOk / failOnRefusal', () => {
  it('passes success and approval-pending through, throws a refusal as ApiError', async () => {
    expect(assertEnvelopeOk(ok(3))).toEqual(ok(3));
    expect(assertEnvelopeOk(approval)).toBe(approval);
    expect(() => assertEnvelopeOk(refused('no'))).toThrow(ApiError);
    await expect(firstValueFrom(of(refused('engine said no')).pipe(failOnRefusal()))).rejects.toThrow(
      'engine said no',
    );
    await expect(firstValueFrom(of(ok(1)).pipe(failOnRefusal()))).resolves.toEqual(ok(1));
  });
});

describe('pagedOrThrow / rowsOrThrow — failure is not empty', () => {
  it('returns the page on success and an empty page only for a successful empty answer', () => {
    expect(pagedOrThrow(ok(page([1, 2]))).data).toEqual([1, 2]);
    expect(pagedOrThrow(ok<PagedData<number>>(null)).data).toEqual([]);
    expect(rowsOrThrow(ok(page([5])))).toEqual([5]);
  });

  it('throws on a refusal instead of returning an empty page', () => {
    expect(() => pagedOrThrow(refused('Paged filter rejected', '-12'))).toThrow('Paged filter rejected');
    expect(() => rowsOrThrow(refused(null))).toThrow(ApiError);
    expect(() => pagedOrThrow(null)).toThrow(ApiError);
  });

  it('does not mistake approval-pending for an empty list', () => {
    let caught: unknown;
    try {
      pagedOrThrow(approval as ResponseData<PagedData<number>>);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).isApprovalPending).toBe(true);
  });
});

describe('loadErrorMessage', () => {
  it("prefers the engine's own words", () => {
    expect(loadErrorMessage(new ApiError('-11', 'Strategy not found', refused('x')))).toBe('Strategy not found');
    const http = new HttpErrorResponse({ status: 500, error: { message: 'DB timeout', status: false } });
    expect(loadErrorMessage(http)).toBe('DB timeout');
  });

  it('explains transport failures plainly', () => {
    expect(loadErrorMessage(new HttpErrorResponse({ status: 0 }))).toBe('The engine could not be reached.');
    expect(loadErrorMessage(new HttpErrorResponse({ status: 403 }))).toBe('You do not have permission to read this.');
    expect(loadErrorMessage(new HttpErrorResponse({ status: 502 }), 'Could not load.')).toBe(
      'Could not load. (HTTP 502)',
    );
    expect(loadErrorMessage({ name: 'TimeoutError', message: 'Timeout has occurred' })).toBe(
      'The engine did not answer in time.',
    );
  });

  it('uses the quota sentence for a quota refusal', () => {
    const http = new HttpErrorResponse({
      status: 403,
      error: { responseCode: '-403-quota', message: 'Plan limit', data: null, status: false },
    });
    expect(loadErrorMessage(http)).toBe('Plan limit');
  });

  it('is never empty', () => {
    expect(loadErrorMessage(null, 'Fallback.')).toBe('Fallback.');
    expect(loadErrorMessage('', 'Fallback.')).toBe('Fallback.');
    expect(loadErrorMessage({}, 'Fallback.')).toBe('Fallback.');
  });
});

describe('isPermissionDenied', () => {
  it('is true only for a plain 403', () => {
    expect(isPermissionDenied(new HttpErrorResponse({ status: 403 }))).toBe(true);
    expect(
      isPermissionDenied(new HttpErrorResponse({ status: 403, error: { responseCode: '-403-quota' } })),
    ).toBe(false);
    expect(
      isPermissionDenied(new HttpErrorResponse({ status: 403, error: { responseCode: '-403-entitlement' } })),
    ).toBe(false);
    expect(isPermissionDenied(new HttpErrorResponse({ status: 500 }))).toBe(false);
    expect(isPermissionDenied(new Error('x'))).toBe(false);
  });
});
