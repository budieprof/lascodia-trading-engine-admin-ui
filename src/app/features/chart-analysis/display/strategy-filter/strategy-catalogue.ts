import {
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { StrategiesService } from '@core/services/strategies.service';
import type { StrategyCandidate } from './strategy-filter';
import { strategyContextFor, strategyNames, type StrategyResult } from './strategy-search';

/** Load once per live chart context. Keep selected search results and numeric
 * lookups only until the identity, account scope or symbol changes. */
export function strategyCatalogueFor(symbol: Signal<string>) {
  const strategies = inject(StrategiesService);
  const { allowed, key } = strategyContextFor(symbol);
  const loaded = signal<(StrategyResult & { key: string }) | null>(null);
  const lookedUp = linkedSignal({
    source: key,
    computation: (): Map<number, StrategyCandidate> => new Map(),
  });
  effect((onCleanup) => {
    const requested = key();
    loaded.set(null);
    if (!requested) return;
    const current = untracked(symbol).toUpperCase();
    const subscription = untracked(() =>
      strategyNames(strategies, current).subscribe((result) => {
        if (key() === requested) loaded.set({ key: requested, ...result });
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
