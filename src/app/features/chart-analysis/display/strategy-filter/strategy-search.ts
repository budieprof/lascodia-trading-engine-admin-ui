import { computed, inject, type Signal } from '@angular/core';
import { catchError, map, of, switchMap, type Observable } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { AccountScopeService } from '@core/scope/account-scope.service';
import type { StrategiesService } from '@core/services/strategies.service';
import type { StrategyCandidate } from './strategy-filter';

export interface StrategyResult {
  candidates: readonly StrategyCandidate[];
  notice: string;
}

export function strategyContextFor(symbol: Signal<string>) {
  const auth = inject(AuthService);
  const scope = inject(AccountScopeService);
  const allowed = computed(() => auth.hasPermission(Permission.StrategiesRead));
  const key = computed(() => {
    const identity = auth.storageIdentity();
    if (!identity || !allowed() || !symbol()) return '';
    return JSON.stringify([identity.tenantId, identity.userKey, scope.accountIdsKey(), symbol()]);
  });
  return { allowed, key };
}

function unavailable(code: string | number | null | undefined): StrategyResult {
  switch (Number(code)) {
    case 403:
    case -403:
      return { candidates: [], notice: 'Strategy catalogue hidden · needs strategies.read' };
    case 404:
    case -404:
      return { candidates: [], notice: 'Strategy search not available on this engine' };
    default:
      return { candidates: [], notice: 'Strategy catalogue unavailable' };
  }
}

/** The open picker and initial symbol catalogue share the same read contract.
 * Keep scripts, settings and other strategy details out of the display state. */
export function strategyNames(
  strategies: StrategiesService,
  symbol: string,
  search = '',
): Observable<StrategyResult> {
  const read = (term: string): Observable<StrategyResult> =>
    strategies
      .list({
        currentPage: 1,
        itemCountPerPage: search ? 100 : 1000,
        filter: { search: term, symbol },
        sortBy: 'name',
        sortDirection: 'asc',
      })
      .pipe(
        map((response) => {
          const page = response?.data;
          if (!response?.status || !Array.isArray(page?.data))
            return unavailable(response?.responseCode);
          const candidates = page.data
            .filter(
              (row) =>
                row.symbol?.toUpperCase() === symbol && Number.isSafeInteger(row.id) && row.id > 0,
            )
            .map(({ id, name }) => ({ id, name }));
          const capped = page.pager?.totalItemCount > page.data.length;
          return {
            candidates,
            notice: !capped
              ? ''
              : search
                ? 'Search results capped · refine your search or use an ID'
                : 'Strategy catalogue capped · search by name or ID for more',
          };
        }),
        catchError((error) => of(unavailable(error?.status))),
      );
  const upper = search.toUpperCase();
  // Pre-E4 engines use case-sensitive matching. Retry only a successful empty page.
  return read(search).pipe(
    switchMap((result) =>
      search !== upper && !result.candidates.length && !result.notice ? read(upper) : of(result),
    ),
  );
}

export function strategyById(
  strategies: StrategiesService,
  symbol: string,
  id: number,
): Observable<StrategyResult> {
  const hidden = { candidates: [{ id, name: null, unavailable: true }], notice: '' };
  const failed = { candidates: [], notice: 'Strategy lookup unavailable' };
  return strategies.getById(id).pipe(
    map((res) => {
      if (res?.responseCode === '-14' || res?.responseCode === '-403') return hidden;
      if (!res?.status || !res.data || res.data.id !== id) return failed;
      if (res.data.symbol && res.data.symbol.toUpperCase() !== symbol)
        return { candidates: [], notice: 'Strategy #' + id + ' trades a different symbol' };
      return { candidates: [{ id, name: res.data.name }], notice: '' };
    }),
    catchError((err) => of(err?.status === 403 || err?.status === 404 ? hidden : failed)),
  );
}
