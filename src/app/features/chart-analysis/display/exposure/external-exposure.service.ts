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

function lastRows(feed?: AccountFeed): readonly ExposureAccount[] | undefined {
  if (feed?.kind === 'ready') return feed.rows;
  return feed?.kind === 'unavailable' ? feed.previous : undefined;
}

/** Arrival order does not order broker observations. Compare each account
 * independently. A missing account or a null snapshot is never carried over. */
function accountRows(
  page: readonly ExposureAccount[],
  ids: ReadonlySet<number>,
  last?: AccountFeed,
): ExposureAccount[] {
  const now = Date.now();
  const time = (account?: ExposureAccount) => {
    const snapshot = account?.externalExposure;
    return snapshot &&
      Array.isArray(snapshot.positions) &&
      snapshot.asOfMs > 0 &&
      snapshot.asOfMs <= now
      ? snapshot.asOfMs
      : 0;
  };
  const selected = new Map<number, ExposureAccount>();
  for (const account of page) {
    const { id, externalExposure } = account;
    if (ids.has(id) && time(account) >= time(selected.get(id)))
      selected.set(id, { id, externalExposure });
  }
  for (const previous of lastRows(last) ?? []) {
    const { id, externalExposure } = previous;
    const next = selected.get(id);
    if (!next?.externalExposure || time(next) >= time(previous)) continue;
    const { asOfMs, isStale } = next.externalExposure;
    selected.set(id, { id, externalExposure, ignoredSnapshot: { asOfMs, isStale } });
  }
  return [...selected.values()];
}

/** Construct in the chart's injection context only when readability is enabled.
 * Visibility, position events, reconnects and the account/symbol key are the only triggers.
 * A display setting never refreshes this resource. */
export function externalExposureFor(
  symbol: Signal<string>,
): Signal<AccountFeed> & { refresh(): void } {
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
            const rows = accountRows(page.data, ids, last);
            const capped = page.pager?.totalItemCount > page.data.length && rows.length < ids.size;
            return { kind: 'ready', rows, capped };
          }),
          catchError((err) => {
            if (err?.status === 401 || err?.status === 403 || last?.kind === 'hidden')
              return of<AccountFeed>({ kind: 'hidden' });
            return of<AccountFeed>({
              kind: 'unavailable',
              reason: 'account list could not be read',
              previous: lastRows(last),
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
  const feed = computed<AccountFeed>(() => {
    if (!allowed()) return { kind: 'hidden' };
    if (!key()) return { kind: 'unavailable', reason: 'no active account scope' };
    const current = answer();
    return current?.key === key() ? current.feed : { kind: 'loading' };
  });
  return Object.assign(feed, { refresh: resource.refresh });
}
