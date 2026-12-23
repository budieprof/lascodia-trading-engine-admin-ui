/**
 * Guarded writes (gap closure, contract §13): revoke, revert, the organisation level and a benchmark run carry an
 * `idempotencyKey` generated ONCE per opening of their confirmation (a retry of the same confirmation reuses it, so a
 * double submit or a lost answer replays the same result and nothing is done twice) and — except the benchmark run —
 * the version the page read (`expectedVersion` / `expectedOwnCeiling`). A `-409` (the record changed since it was read,
 * or the key was reused for a different request / is still in progress) stays inside the dialog as "changed since you
 * read it — reload". Pure: specs drive it.
 */
import { HttpErrorResponse } from '@angular/common/http';

/** The sentence a stale / conflicting write reads in its dialog. */
export const STALE_WRITE = 'Changed since you read it — reload.';

/** True for the engine's `-409` (an envelope with `responseCode: "-409"`, or HTTP 409 with or without one). */
export function isConflict(x: unknown): boolean {
  if (x instanceof HttpErrorResponse) {
    if (x.status === 409) return true;
    const body = x.error as { responseCode?: unknown } | null;
    return !!body && typeof body === 'object' && body.responseCode === '-409';
  }
  const r = x as { responseCode?: unknown } | null | undefined;
  return !!r && typeof r === 'object' && r.responseCode === '-409';
}

/** The dialog's words for a `-409`: the fixed sentence, then the engine's own reason when it gave one. */
export function conflictText(x: unknown): string {
  let msg: unknown = null;
  if (x instanceof HttpErrorResponse) msg = (x.error as { message?: unknown } | null)?.message;
  else msg = (x as { message?: unknown } | null | undefined)?.message;
  const m = typeof msg === 'string' ? msg.trim() : '';
  return m ? `${STALE_WRITE} (${m})` : STALE_WRITE;
}
