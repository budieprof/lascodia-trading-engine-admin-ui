import { describe, expect, it } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';

import { STALE_WRITE, conflictText, isConflict } from './pi-guard';

describe('pi-guard (contract §13: -409 on a guarded write)', () => {
  it('recognises the envelope and HTTP forms of -409, nothing else', () => {
    expect(isConflict({ status: false, responseCode: '-409', message: 'stale' })).toBe(true);
    expect(isConflict(new HttpErrorResponse({ status: 409 }))).toBe(true);
    expect(
      isConflict(
        new HttpErrorResponse({ status: 400, error: { responseCode: '-409', status: false } }),
      ),
    ).toBe(true);
    expect(isConflict({ status: false, responseCode: '-11' })).toBe(false);
    expect(isConflict(new HttpErrorResponse({ status: 500 }))).toBe(false);
    expect(isConflict(null)).toBe(false);
  });

  it('reads "changed since you read it — reload", with the engine reason when sent', () => {
    expect(
      conflictText({
        responseCode: '-409',
        message: 'idempotency key reused for a different request',
      }),
    ).toBe(`${STALE_WRITE} (idempotency key reused for a different request)`);
    expect(conflictText({ responseCode: '-409' })).toBe(STALE_WRITE);
    expect(
      conflictText(new HttpErrorResponse({ status: 409, error: { message: 'in progress' } })),
    ).toBe(`${STALE_WRITE} (in progress)`);
  });
});
