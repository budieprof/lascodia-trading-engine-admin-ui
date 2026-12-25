import { computed, effect, inject, untracked, type Signal } from '@angular/core';
import { Subject, catchError, map, of, takeUntil, throwError } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { createPolledResource } from '@core/polling/polled-resource';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { TradingAccountsService } from '@core/services/trading-accounts.service';
import type { ExposureAccount, ReadState } from './exposure-model';

type AccountFeed = ReadState<ExposureAccount>;

/** Construct in the chart's injection context only when readability is enabled.
 * Visibility, position events and the account/symbol key are the only triggers.
 * A display setting never refreshes this resource. */
export function externalExposureFor(symbol: Signal<string>): Signal<AccountFeed> {
  const api = inject(TradingAccountsService);
  const auth = inject(AuthService);
  const scope = inject(AccountScopeService);
  const cancelled = new Subject<void>();
  const allowed = computed(() => auth.hasPermission(Permission.AccountsRead));
  const key = computed(() => {
    const identity = auth.storageIdentity();
    if (!allowed() || !identity || !symbol() || !scope.accountIdsKey()) return '';
    return JSON.stringify([identity.tenantId, identity.userKey, scope.accountIdsKey(), symbol()]);
  });
  const resource = createPolledResource(
    () => {
      const requested = key();
      const ids = new Set(scope.accountIds());
      return api
        .list({
          currentPage: 1,
          itemCountPerPage: AccountScopeService.PAGE_SIZE,
          filter: { tradingAccountIds: [...ids] },
          sortBy: 'id',
          sortDirection: 'asc',
        })
        .pipe(
          takeUntil(cancelled),
          map((response): { key: string; feed: AccountFeed } => {
            if (response?.responseCode === '-403')
              return { key: requested, feed: { kind: 'hidden' } };
            const page = response?.data;
            if (!response?.status || !Array.isArray(page?.data))
              throw new Error('account list could not be read');
            // Keep only the requested account snapshots. Never cache balances, credentials
            // or any other accounts returned by an engine ignoring the filter.
            const rows = page.data
              .filter((a) => ids.has(a.id))
              .map(({ id, externalExposure }) => ({ id, externalExposure }));
            const capped = page.pager?.totalItemCount > page.data.length && rows.length < ids.size;
            return { key: requested, feed: { kind: 'ready', rows, capped } };
          }),
          catchError((err) =>
            err?.status === 403
              ? of({ key: requested, feed: { kind: 'hidden' } as const })
              : throwError(() => err),
          ),
        );
    },
    {
      intervalMs: 15_000,
      active: computed(() => !!key()),
      runImmediately: false,
      key,
      refreshOn: [
        'positionOpened',
        'positionClosed',
        'positionLifecycleEvent',
        'externalExposureChanged',
      ],
      refreshDebounceMs: 0,
    },
  );
  effect(() => {
    key();
    untracked(() => {
      cancelled.next();
      resource.refresh();
    });
  });
  return computed(() => {
    if (!allowed()) return { kind: 'hidden' };
    if (!key()) return { kind: 'unavailable', reason: 'no active account scope' };
    const answer = resource.value();
    const current = answer?.key === key() ? answer.feed : undefined;
    if (current?.kind === 'hidden') return current;
    if (resource.error()) {
      return {
        kind: 'unavailable',
        reason: 'account list could not be read',
        previous: current?.kind === 'ready' ? current.rows : undefined,
      };
    }
    return current ?? { kind: 'loading' };
  });
}
