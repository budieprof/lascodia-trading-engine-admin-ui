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
  validationErrors,
} from './load-error';

const page = (rows: number[]): PagedData<number> => ({
  data: rows,
  pager: {
    totalItemCount: rows.length,
    filter: null,
    currentPage: 1,
    itemCountPerPage: 25,
    pageNo: 1,
    pageSize: 25,
  },
});
const ok = <T>(data: T | null): ResponseData<T> => ({
  status: true,
  data,
  message: null,
  responseCode: '00',
});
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
    await expect(
      firstValueFrom(of(refused('engine said no')).pipe(failOnRefusal())),
    ).rejects.toThrow('engine said no');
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
    expect(() => pagedOrThrow(refused('Paged filter rejected', '-12'))).toThrow(
      'Paged filter rejected',
    );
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
    expect(loadErrorMessage(new ApiError('-11', 'Strategy not found', refused('x')))).toBe(
      'Strategy not found',
    );
    const http = new HttpErrorResponse({
      status: 500,
      error: { message: 'DB timeout', status: false },
    });
    expect(loadErrorMessage(http)).toBe('DB timeout');
  });

  it('explains transport failures plainly', () => {
    expect(loadErrorMessage(new HttpErrorResponse({ status: 0 }))).toBe(
      'The engine could not be reached.',
    );
    expect(loadErrorMessage(new HttpErrorResponse({ status: 403 }))).toBe(
      'You do not have permission to read this.',
    );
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

  it('keeps the field errors of a 400 ValidationProblemDetails (engine O-1), not just "HTTP 400"', () => {
    const http = new HttpErrorResponse({
      status: 400,
      error: {
        type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
        title: 'One or more validation errors occurred.',
        status: 400,
        errors: {
          '$.rules.maxDailyLossPct': [
            'The JSON value could not be converted to System.Nullable`1[System.Decimal].',
          ],
          id: ["The value 'abc' is not valid."],
          command: ['The command field is required.'],
        },
        traceId: '00-abc',
      },
    });
    const msg = loadErrorMessage(http, 'Could not save.');
    expect(msg).toContain('One or more validation errors occurred.');
    expect(msg).toContain('rules.maxDailyLossPct: The JSON value could not be converted');
    expect(msg).toContain("id: The value 'abc' is not valid.");
    expect(msg).toContain('command: The command field is required.');
    expect(msg).not.toContain('HTTP 400');
    expect(validationErrors(http).map((f) => f.field)).toEqual([
      'rules.maxDailyLossPct',
      'id',
      'command',
    ]);
    // not a problem-details body → no field errors, the usual sentence
    expect(validationErrors(new HttpErrorResponse({ status: 400, error: 'bad' }))).toEqual([]);
    expect(
      loadErrorMessage(new HttpErrorResponse({ status: 400, error: {} }), 'Could not save.'),
    ).toBe('Could not save. (HTTP 400)');
    // the FluentValidation envelope (-01) carries the engine's own words, which still win
    expect(
      loadErrorMessage(
        new HttpErrorResponse({
          status: 400,
          error: { status: false, message: 'Reason is too long', responseCode: '-01' },
        }),
      ),
    ).toBe('Reason is too long');
  });

  it('caps a long field list', () => {
    const errors = Object.fromEntries(
      Array.from({ length: 11 }, (_, i) => [`f${i}`, [`bad ${i}`]]),
    );
    const msg = loadErrorMessage(
      new HttpErrorResponse({ status: 400, error: { title: 'Invalid', errors } }),
    );
    expect(msg.startsWith('Invalid. f0: bad 0')).toBe(true);
    expect(msg).toContain('(+3 more)');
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
      isPermissionDenied(
        new HttpErrorResponse({ status: 403, error: { responseCode: '-403-quota' } }),
      ),
    ).toBe(false);
    expect(
      isPermissionDenied(
        new HttpErrorResponse({ status: 403, error: { responseCode: '-403-entitlement' } }),
      ),
    ).toBe(false);
    expect(isPermissionDenied(new HttpErrorResponse({ status: 500 }))).toBe(false);
    expect(isPermissionDenied(new Error('x'))).toBe(false);
  });
});
