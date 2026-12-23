/**
 * "Not available yet" vs "not found" (PI-2 comparisons, plan §9). Every PI route is served by current engines (feat/ri:
 * PI-1…PI-4 and admin pause / resume); this stays for a mixed-version rollout, where an OLDER engine build without a
 * route answers a PLAIN 404 — no `ResponseData` envelope, no `responseCode`. A served route that cannot find a row
 * answers the engine's envelope with `-14`. The two must never look alike: the first is an informative "not yet
 * available in this engine" state that re-probes and becomes the real view on its own once the route serves; the second
 * is the Studio's not-found state. Pure: specs drive it.
 */
import { RK_HIDDEN_OR_MISSING, rkWithHidden } from '@shared/components/research-kit/rk-state-alias';
import { HttpErrorResponse } from '@angular/common/http';

import {
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import type { ResponseData } from '@core/api/api.types';

/** A read's state, extending the Studio vocabulary with UNAVAILABLE (the route is not served by this engine yet). */
export type PiState<T> = PanelState<T> | { status: 'unavailable'; data: null; message: string };

export const NOT_SERVED_MESSAGE =
  'This engine does not serve Portfolio Intelligence comparisons yet (PI-2). The view appears here on its own as soon as it does — nothing to do.';

/** True for a 404 without the engine's envelope: the route does not exist in this engine build. */
export function routeNotServed(err: unknown): boolean {
  if (!(err instanceof HttpErrorResponse) || err.status !== 404) return false;
  const body = err.error as unknown;
  if (body === null || body === undefined || typeof body !== 'object') return true;
  const b = body as { responseCode?: unknown; status?: unknown };
  return typeof b.responseCode !== 'string' && typeof b.status !== 'boolean';
}

/** A thrown failure as a PI state (route-not-served is UNAVAILABLE, everything else the Studio classes). */
export function piFailure<T>(err: unknown, fallback = 'The request failed.'): PiState<T> {
  if (routeNotServed(err))
    return { status: 'unavailable', data: null, message: NOT_SERVED_MESSAGE };
  return failureState<T>(err, fallback);
}

/** An envelope as a PI state (identical to the Studio's). */
export function piEnvelope<T>(
  res: ResponseData<T> | null | undefined,
  fallback?: string,
  isEmpty?: (d: T) => boolean,
): PiState<T> {
  return envelopeState<T>(res, fallback, isEmpty);
}

/** The Studio panel state to render through `app-rs-panel-state` (unavailable is rendered by the caller). */
export function asPanel<T>(s: PiState<T>): PanelState<T> {
  return s.status === 'unavailable' ? { status: 'idle', data: null, message: null } : s;
}

/**
 * Research visibility (I3 F-4, feat/ri 16180fd31): a commission or proposal of research hidden from the caller is withheld WHOLE
 * (`-14`, exactly like a missing id), and a link to hidden research reads null. Both are worded the same — the console can never
 * tell "hidden" from "missing", and never shows a broken link.
 */
export const HIDDEN_OR_MISSING = RK_HIDDEN_OR_MISSING; // kit v4: the shared wording

/** A state whose not-found (`-14` / plain-envelope 404) is worded as hidden-or-missing. */
export function hiddenOrMissing<T>(s: PiState<T>, what: string): PiState<T> {
  return rkWithHidden(s, what); // kit v4: the shared alias
}

/** A link's state beside its id (engine 5381633de, `ResearchLinkStates`): withheld = exists but rests on research hidden from you. */
export type LinkState = 'linked' | 'withheld' | 'none';

/** "hidden from you": a withheld link (it exists; the engine names it so) — never "none". */
export const WITHHELD = 'hidden from you';

/**
 * How to show a link: the engine's state when it sends one; from an older engine without the field, an id is `linked` and a null
 * id is `unknown` (it cannot tell withheld from none — the caller keeps its "hidden from you or does not exist" wording).
 */
export function linkStateOf(
  id: number | null | undefined,
  state: string | null | undefined,
): LinkState | 'unknown' {
  if (state === 'linked' || state === 'withheld' || state === 'none')
    return id == null && state === 'linked' ? 'unknown' : state;
  return id != null ? 'linked' : 'unknown';
}
