import {
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { StrategiesService } from '@core/services/strategies.service';
import type { StrategyCandidate } from './strategy-filter';

interface Catalogue {
  key: string;
  candidates: readonly StrategyCandidate[];
  notice: string;
}

/** Load once on a chart context change. Text search, selection and reopening the
 * picker are local, so no display control can submit a list POST. Numeric
 * lookups from the picker are merged only for the current chart context. */
export function strategyCatalogueFor(symbol: Signal<string>) {
  const auth = inject(AuthService);
  const scope = inject(AccountScopeService);
  const strategies = inject(StrategiesService);
  const allowed = computed(() => auth.hasPermission(Permission.StrategiesRead));
  const key = computed(() => {
    const identity = auth.storageIdentity();
    if (!identity || !allowed() || !symbol()) return '';
    return JSON.stringify([identity.tenantId, identity.userKey, scope.accountIdsKey(), symbol()]);
  });
  const loaded = signal<Catalogue | null>(null);
  const lookedUp = linkedSignal({
    source: key,
    computation: (): Map<number, StrategyCandidate> => new Map(),
  });
  effect((onCleanup) => {
    const requested = key();
    loaded.set(null);
    if (!requested) return;
    const current = untracked(symbol).toUpperCase();
    const finish = (candidates: StrategyCandidate[], notice: string) => {
      if (key() === requested) loaded.set({ key: requested, candidates, notice });
    };
    const unavailable = (hidden: boolean) =>
      finish(
        [],
        hidden
          ? 'Strategy catalogue hidden · needs strategies.read'
          : 'Strategy catalogue unavailable',
      );
    const subscription = untracked(() =>
      strategies
        .list({
          currentPage: 1,
          itemCountPerPage: 1000,
          filter: { search: '', symbol: current },
          sortBy: 'name',
          sortDirection: 'asc',
        })
        .subscribe({
          next: (response) => {
            const page = response?.data;
            if (!response?.status || !Array.isArray(page?.data))
              return unavailable(response?.responseCode === '-403');
            const rows = page.data
              .filter((row) => row.symbol?.toUpperCase() === current)
              .map(({ id, name }) => ({ id, name }));
            finish(
              rows,
              page.pager?.totalItemCount > page.data.length
                ? 'Strategy catalogue capped · search by ID for more'
                : '',
            );
          },
          error: (e) => unavailable(e?.status === 403),
        }),
    );
    onCleanup(() => subscription.unsubscribe());
  });
  const result = computed(() => {
    const answer = loaded();
    return answer?.key === key() ? answer : null;
  });
  return {
    allowed,
    candidates: computed(() => {
      if (!key()) return [];
      return [...(result()?.candidates ?? []), ...lookedUp().values()];
    }),
    notice: computed(() =>
      allowed()
        ? (result()?.notice ?? 'Loading strategy catalogue')
        : 'Strategy names hidden · needs strategies.read',
    ),
    accept: (row: StrategyCandidate) => {
      if (key()) lookedUp.update((old) => new Map(old).set(row.id, row));
    },
  };
}
