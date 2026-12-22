/**
 * Filters in the URL (PI brief E6): a list's filters are read from the query string on open and written back with
 * `replaceUrl` whenever they are applied, so Back keeps them and a link shares them. Pure helpers + one writer; the page
 * still sends exactly the same request it sent before (the URL is only where the filter values live).
 */
import type { ActivatedRoute, Params, Router } from '@angular/router';

/** The query value of `key` as trimmed text ('' when absent). */
export function queryText(route: ActivatedRoute, key: string): string {
  return (route.snapshot.queryParamMap.get(key) ?? '').trim();
}

/** The query value of `key` as a positive integer, or null (absent or not an id). */
export function queryId(route: ActivatedRoute, key: string): number | null {
  const v = queryText(route, key);
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** A page number from the query (≥ 1; anything else is 1). */
export function queryPage(route: ActivatedRoute, key = 'page'): number {
  return queryId(route, key) ?? 1;
}

/**
 * Write the filters to the URL (merge; '' / null / undefined / page 1 removes the key) without a history entry and
 * without re-running the route's resolvers. Never navigates away from the page.
 */
export function writeQuery(
  router: Router,
  route: ActivatedRoute,
  values: Record<string, string | number | null | undefined>,
): void {
  const queryParams: Params = {};
  for (const [k, v] of Object.entries(values)) {
    const blank = v === null || v === undefined || v === '' || (k === 'page' && v === 1);
    queryParams[k] = blank ? null : String(v);
  }
  void router.navigate([], {
    relativeTo: route,
    queryParams,
    queryParamsHandling: 'merge',
    replaceUrl: true,
  });
}
