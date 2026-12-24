import type { PaperChartTradeDto } from '@core/services/paper-trading.service';
import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';
import type { DisplayMark, SourceClass } from '../mark-model';
import type { StrategyFilter, StrategyScope } from '../display-state';

export const PAPER_CAP = 300;
export const DEFAULT_SCOPE: Required<StrategyScope> = {
  paper: true,
  backtest: true,
  script: true,
  account: false,
};
export const SCOPE_LABELS = {
  paper: 'Paper fills',
  backtest: 'Backtest fills',
  script: 'Script session fills',
  account: 'Account fills',
} as const;
export const SCOPE_KEYS = Object.keys(SCOPE_LABELS) as (keyof StrategyScope)[];

export interface StrategyCandidate {
  readonly id: number;
  readonly name: string | null;
  readonly paperTrades?: number;
  readonly timelineFills?: number;
  readonly unavailable?: boolean;
}

/** The execution origin decides scope even when several origins share the timeline layer.
 * Active account and external exposure and its protection never enter this filter. */
function scopeOf(origin: SourceClass | null): keyof StrategyScope | null {
  if (origin === 'broker') return 'account';
  if (origin === 'external' || origin === 'replay') return null;
  return origin;
}

export function includesMark(
  filter: StrategyFilter,
  mark: Pick<DisplayMark, 'open' | 'sourceClass' | 'strategyId'>,
  unavailable?: ReadonlySet<number>,
): boolean {
  if (!filter.ids.length || (mark.open && mark.sourceClass === 'broker')) return true;
  const key = scopeOf(mark.sourceClass);
  if (!key || !(filter.scope?.[key] ?? DEFAULT_SCOPE[key])) return true;
  return (
    mark.strategyId !== undefined &&
    filter.ids.includes(mark.strategyId) &&
    !unavailable?.has(mark.strategyId)
  );
}

/** Keep local rows first, count trades (not entry + exit marks), and never infer a zero
 * from an unavailable source. The caller supplies the catalogue for the current scope only. */
export function strategyCandidates(
  symbol: string,
  trades: readonly PaperChartTradeDto[],
  timeline: ScriptParityTimeline | null,
  catalogue: readonly StrategyCandidate[] = [],
): StrategyCandidate[] {
  const current = symbol.toUpperCase();
  const byId = new Map<number, StrategyCandidate>();
  for (const trade of trades) {
    if (trade.symbol.toUpperCase() !== current || trade.isSynthetic) continue;
    const item = byId.get(trade.strategyId);
    byId.set(trade.strategyId, {
      id: trade.strategyId,
      name: trade.strategyName ?? item?.name ?? null,
      paperTrades: (item?.paperTrades ?? 0) + 1,
    });
  }
  if (timeline?.symbol.toUpperCase() === current) {
    const id = timeline.strategyId;
    byId.set(id, { id, name: null, ...byId.get(id), timelineFills: timeline.fills.length });
  }
  for (const item of catalogue) {
    const local = byId.get(item.id);
    byId.set(
      item.id,
      item.unavailable
        ? { id: item.id, name: null, unavailable: true }
        : { ...local, ...item, name: item.name ?? local?.name ?? null },
    );
  }
  return [...byId.values()];
}

export function searchCandidates(
  items: readonly StrategyCandidate[],
  query: string,
): readonly StrategyCandidate[] {
  const term = query.trim().replace(/^#/, '').toUpperCase();
  if (!term) return items;
  return items.filter(
    (item) => String(item.id).includes(term) || item.name?.toUpperCase().includes(term),
  );
}

export function candidateLabel(id: number, candidate?: StrategyCandidate): string {
  if (!candidate || candidate.unavailable) return '#' + id + ' · not found or hidden';
  return '#' + id + (candidate.name ? ' ' + candidate.name : '');
}

export function strategyChip(
  filter: StrategyFilter,
  items: readonly StrategyCandidate[],
  paperRows: number,
): string {
  const parts: string[] = [];
  if (filter.ids.length) {
    const names = filter.ids.map((id) =>
      candidateLabel(
        id,
        items.find((c) => c.id === id),
      ),
    );
    parts.push((names.length > 1 ? 'Strategies ' : 'Strategy ') + names.join(', '));
    const scope = { ...DEFAULT_SCOPE, ...filter.scope };
    const active = SCOPE_KEYS.filter((key) => scope[key]).map((key) =>
      SCOPE_LABELS[key].toLowerCase(),
    );
    parts.push(active.join(', ') || 'No sources filtered');
    if (!scope.account) parts.push('account fills not filtered');
  }
  if (paperRows >= PAPER_CAP) parts.push('capped at newest 300 paper trades');
  return parts.join(' · ');
}
