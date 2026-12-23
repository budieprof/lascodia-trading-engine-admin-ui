import type { RkStatus } from './rk-state.component';

/**
 * Kit v4: THE shared aliases between a panel state (the Studio's `PanelState`, PI's `PiState`, any `{status, message}`)
 * and `rk-state` — one copy instead of one per area (SMX `eiStatus`, dossier / investigations `hiddenMessage` /
 * `withHidden`, PI `hiddenOrMissing`). Pure; specs drive it.
 *
 * Research visibility (I3 F-4): the engine answers `-14` for a missing record AND for one resting on research hidden
 * from the caller, on purpose — the console never tells them apart and never shows a broken link. So a not-found reads
 * "hidden from you or does not exist", in the same words everywhere.
 */
export const RK_HIDDEN_OR_MISSING = 'hidden from you or does not exist';

/** "This investigation is hidden from you or does not exist." */
export function rkHiddenMessage(what: string): string {
  return `This ${what} is ${RK_HIDDEN_OR_MISSING}.`;
}

/** The same state, its not-found worded as hidden-or-missing for `what` (any other status passes through untouched). */
export function rkWithHidden<S extends { readonly status: string; readonly message: string | null }>(
  s: S,
  what: string,
): S {
  return s.status === 'notFound' ? { ...s, message: rkHiddenMessage(what) } : s;
}

/**
 * A panel state as an `rk-state` status: idle / ready → null (render nothing); not-found → `hidden` (dashed ⊘, no Retry)
 * unless `notFoundAs: 'notFound'` keeps the `rs-panel-notFound` test id; every other status passes through.
 */
export function rkStatusOf(
  p: { readonly status: string } | null | undefined,
  opts: { readonly notFoundAs?: 'hidden' | 'notFound' } = {},
): RkStatus | null {
  if (!p || p.status === 'idle' || p.status === 'ready') return null;
  if (p.status === 'notFound') return opts.notFoundAs ?? 'hidden';
  return p.status as RkStatus;
}
