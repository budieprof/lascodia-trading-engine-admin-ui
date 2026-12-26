import type { ResponseData } from '@core/api/api.types';

import { ocoNotSettled } from '../trading/manual-trading.service';
import type { OcoCreateResult } from '../trading/manual-trading.types';

/** Answers given before anything was sent: not valid, not found, not allowed. */
const NOTHING_SENT = new Set(['-11', '-14', '-401', '-403']);

/** An older engine says an order was withdrawn even when the withdrawal failed, so its words for that are not repeated. */
const CLAIM = /[;.]?\s*[^.;]*\b(?:was|were|has been|have been) withdrawn\b[^.;]*/gi;

/**
 * The engine answered that an OCO pair failed. Null when it refused the pair before sending either order; otherwise what
 * to tell the person, because an order it did send may still be working.
 *
 * An engine that knows submission IDs says which it is: "not settled" by its code, and any other refusal (it echoes the
 * ID) only once nothing is left of the pair. For an older one it is worked out: both orders are only sent once both
 * previews passed, so two passing previews mean at least one was tried.
 */
export function ocoMayStillWork(
  res: Pick<ResponseData<OcoCreateResult>, 'data' | 'message' | 'responseCode'>,
): string | null {
  const open = ocoNotSettled({ ...res, status: false });
  if (open) return open;
  const d = res.data;
  if (d?.submissionId) return null;
  if (!d) {
    if (NOTHING_SENT.has(res.responseCode ?? '')) return null;
  } else {
    if (d.refusedLeg === 1) return null;
    const previews = d.previews;
    if (
      Array.isArray(previews) &&
      (previews.length < 2 || previews.some((p) => !p.canSubmit || p.entryAtMarket))
    )
      return null;
  }
  const said = (d?.message || res.message || '')
    .replace(CLAIM, '')
    .trim()
    .replace(/[.;]+$/, '');
  const which = d?.refusedLeg === 2 ? 'One of its two orders' : 'One of its two orders, or both,';
  return `The OCO pair failed${said ? `: ${said}` : ''}. ${which} may still be working: check the working orders and positions, here and in MT5, and cancel what you do not want.`;
}
