import { describe, expect, it } from 'vitest';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';

import {
  admissionAnnouncement,
  admissionOf,
  admissionOfError,
  retryAfterSeconds,
  retryCountdownText,
  secondsUntilRetry,
} from './admission';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const env = <T>(data: T, status: boolean, responseCode: string, message: string | null = null) => ({
  data,
  status,
  responseCode,
  message,
});

describe('retryAfterSeconds', () => {
  it('reads delta-seconds', () => {
    expect(retryAfterSeconds('120', NOW)).toBe(120);
    expect(retryAfterSeconds(' 0 ', NOW)).toBe(0);
  });
  it('reads an HTTP date relative to now (never negative)', () => {
    expect(retryAfterSeconds('Wed, 16 Dec 2026 10:01:30 GMT', NOW)).toBe(90);
    expect(retryAfterSeconds('Wed, 16 Dec 2026 09:00:00 GMT', NOW)).toBe(0);
  });
  it('is null when absent or unreadable', () => {
    expect(retryAfterSeconds(null, NOW)).toBeNull();
    expect(retryAfterSeconds('', NOW)).toBeNull();
    expect(retryAfterSeconds('soon', NOW)).toBeNull();
  });
});

describe('admissionOf (an answer that arrived)', () => {
  it('queued: status true with the run id', () => {
    expect(admissionOf(env(41, true, '00', 'Run queued.'), null, 'k1', NOW)).toEqual({
      kind: 'queued',
      runId: 41,
      message: 'Run queued.',
    });
  });

  it('-429 in an HTTP 200 envelope is DEFERRED with the request id, Retry-After and the same key', () => {
    const headers = new HttpHeaders({ 'Retry-After': '60' });
    const a = admissionOf(
      env(9001, false, '-429', 'Studio admissions are paused.'),
      headers,
      'k1',
      NOW,
    );
    expect(a).toEqual({
      kind: 'deferred',
      requestId: 9001,
      retryAfterSeconds: 60,
      retryAtMs: NOW + 60_000,
      message: 'Studio admissions are paused.',
      idempotencyKey: 'k1',
    });
    expect(secondsUntilRetry(a, NOW + 15_000)).toBe(45);
    expect(secondsUntilRetry(a, NOW + 90_000)).toBe(0);
  });

  it('-429 without Retry-After: no retry time (retry allowed now), engine message kept', () => {
    const a = admissionOf(env(0, false, '-429', null), new HttpHeaders(), 'k2', NOW);
    expect(a.kind).toBe('deferred');
    if (a.kind !== 'deferred') return;
    expect(a.requestId).toBeNull();
    expect(a.retryAtMs).toBeNull();
    expect(secondsUntilRetry(a, NOW)).toBeNull();
    expect(a.message).toMatch(/nothing was queued/);
  });

  it('-503 in an envelope is DISABLED, anything else REFUSED', () => {
    expect(admissionOf(env(null, false, '-503', 'runs disabled'), null, 'k', NOW)).toEqual({
      kind: 'disabled',
      message: 'runs disabled',
    });
    expect(
      admissionOf(env(0, false, '-11', 'Plan estimated over the budget'), null, 'k', NOW),
    ).toEqual({
      kind: 'refused',
      code: '-11',
      message: 'Plan estimated over the budget',
    });
    expect(admissionOf(null, null, 'k', NOW)).toEqual({
      kind: 'refused',
      code: null,
      message: 'The run was not queued.',
    });
  });
});

describe('admissionOfError (transport failures)', () => {
  it('HTTP 429 from the rate limiter is deferred with its Retry-After', () => {
    const err = new HttpErrorResponse({
      status: 429,
      headers: new HttpHeaders({ 'Retry-After': '5' }),
      error: { status: false, data: null, message: 'Too many requests.', responseCode: '-429' },
    });
    const a = admissionOfError(err, 'k3', NOW);
    expect(a).toMatchObject({
      kind: 'deferred',
      retryAfterSeconds: 5,
      idempotencyKey: 'k3',
      requestId: null,
    });
  });

  it('HTTP 503 -503 from the capability gate is disabled', () => {
    const err = new HttpErrorResponse({
      status: 503,
      error: {
        status: false,
        data: null,
        message: "Research Studio 'runs' is disabled",
        responseCode: '-503',
      },
    });
    expect(admissionOfError(err, 'k', NOW)).toEqual({
      kind: 'disabled',
      message: "Research Studio 'runs' is disabled",
    });
  });

  it('other failures are not admissions (the caller reports them)', () => {
    expect(admissionOfError(new HttpErrorResponse({ status: 500 }), 'k', NOW)).toBeNull();
    expect(
      admissionOfError(new HttpErrorResponse({ status: 503, error: 'gateway' }), 'k', NOW),
    ).toBeNull();
    expect(admissionOfError(new Error('x'), 'k', NOW)).toBeNull();
  });
});

describe('countdown words', () => {
  it('visible text', () => {
    expect(retryCountdownText(null)).toMatch(/did not say/);
    expect(retryCountdownText(0)).toBe('You can retry now.');
    expect(retryCountdownText(42)).toBe('Retry in 42 s.');
    expect(retryCountdownText(600)).toBe('Retry in 10 min.');
  });

  it('the live announcement changes only at coarse steps', () => {
    const seen = new Set<string>();
    for (let s = 300; s >= 0; s--) seen.add(admissionAnnouncement(s));
    // 5,4,3,2 minutes + 90/60/30/10 s + now — never one per second.
    expect(seen.size).toBeLessThanOrEqual(10);
    expect(admissionAnnouncement(25)).toBe(admissionAnnouncement(11));
    expect(admissionAnnouncement(0)).toMatch(/retry .* now/);
  });
});
