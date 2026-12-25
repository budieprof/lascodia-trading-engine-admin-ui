/**
 * Filters and the page number live in the URL (redesign brief §2 "Filters", "Paging"): a list reads its state from the
 * query string on load and writes it back with `replaceUrl` (no history entry per keystroke), merging with the other
 * params so a deep link (`?investigationId=`) survives. Pure helpers + one writer; the specs drive `queryOf` / `readInt`.
 */
import type { ActivatedRoute, Params, Router } from '@angular/router';

/** The non-empty values as query params (null / '' / undefined dropped — they CLEAR the param when merged). */
export function queryOf(
  state: Record<string, string | number | boolean | null | undefined>,
): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(state)) {
    out[k] = v === '' || v === undefined || v === false ? null : v;
  }
  return out;
}

/** A positive integer query param (page, ids) or the fallback. */
export function readInt(
  params: Params,
  key: string,
  fallback: number | null = null,
): number | null {
  const raw = params[key];
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** A string query param or the fallback. */
export function readStr(params: Params, key: string, fallback = ''): string {
  const raw = params[key];
  const v = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === 'string' ? v : fallback;
}

/** Write the list state into the URL without a history entry (other params kept). */
export function writeQuery(
  router: Router,
  route: ActivatedRoute,
  state: Record<string, string | number | boolean | null | undefined>,
): void {
  void router.navigate([], {
    relativeTo: route,
    queryParams: queryOf(state),
    queryParamsHandling: 'merge',
    replaceUrl: true,
  });
}

/** "Showing 21–40 of 132" / "Showing 3" / "None" — every paged list says how much it shows of what. */
export function showingText(
  page: number,
  size: number,
  shown: number,
  total: number | null | undefined,
): string {
  if (!shown)
    return total ? `None on page ${page} of ${Math.max(1, Math.ceil(total / size))}` : 'None';
  const from = (page - 1) * size + 1;
  const to = from + shown - 1;
  return total != null ? `Showing ${from}–${to} of ${total}` : `Showing ${from}–${to}`;
}

/** A static list the engine capped: "20 shown — the engine sends at most 20" when the cap is reached. */
export function capText(shown: number, cap: number, noun = 'rows'): string | null {
  return shown >= cap
    ? `${shown} ${noun} shown — the engine sends at most ${cap}; older ones are not listed here.`
    : null;
}
