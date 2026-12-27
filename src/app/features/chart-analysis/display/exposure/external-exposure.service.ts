import { computed, effect, inject, signal, untracked, type Signal } from '@angular/core';
import { Subject, catchError, map, of, takeUntil } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { createPolledResource } from '@core/polling/polled-resource';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { TradingAccountsService } from '@core/services/trading-accounts.service';
import { structuralEqual } from '@core/signals/structural-equal';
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
  // The poller intentionally retains its value while inactive. Keep private
  // rows here instead so even a pause with no fetch clears them immediately.
  const answer = signal<{ key: string; feed: AccountFeed } | null>(null, {
    equal: structuralEqual,
  });
  const resource = createPolledResource(
    () => {
      const requested = key();
      const ids = new Set(scope.accountIds());
      const previous = answer();
      const last = previous?.key === requested ? previous.feed : undefined;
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
          map((response): AccountFeed => {
            if (['-14', '-401', '401', '-403', '403'].includes(response?.responseCode ?? ''))
              return { kind: 'hidden' };
            const page = response?.data;
            if (!response?.status || !Array.isArray(page?.data))
              throw new Error('account list could not be read');
            // Keep only the requested account snapshots. Never cache balances, credentials
            // or any other accounts returned by an engine ignoring the filter.
            const rows = page.data
              .filter((a) => ids.has(a.id))
              .map(({ id, externalExposure }) => ({ id, externalExposure }));
            const capped = page.pager?.totalItemCount > page.data.length && rows.length < ids.size;
            return { kind: 'ready', rows, capped };
          }),
          catchError((err) => {
            if (err?.status === 401 || err?.status === 403 || last?.kind === 'hidden')
              return of<AccountFeed>({ kind: 'hidden' });
            const rows =
              last?.kind === 'ready'
                ? last.rows
                : last?.kind === 'unavailable'
                  ? last.previous
                  : undefined;
            return of<AccountFeed>({
              kind: 'unavailable',
              reason: 'account list could not be read',
              previous: rows,
            });
          }),
          map((feed) => {
            if (requested === key()) answer.set({ key: requested, feed });
          }),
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
      answer.set(null);
      resource.refresh();
    });
  });
  return computed(() => {
    if (!allowed()) return { kind: 'hidden' };
    if (!key()) return { kind: 'unavailable', reason: 'no active account scope' };
    const current = answer();
    return current?.key === key() ? current.feed : { kind: 'loading' };
  });
}
