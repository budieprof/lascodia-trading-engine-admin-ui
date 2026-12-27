import type { ReportTrade } from '@features/scripting/report/strategy-report.model';
import type { ChartStrategyResult } from '../../scripts/chart-script.model';
import type { InspectorRecord } from './inspector-model';

export interface TesterSource {
  key: string;
  strategyId?: number;
  symbol: string;
  strategy: ChartStrategyResult;
}

export interface TesterSelection {
  readonly rows: ReadonlyMap<string, InspectorRecord>;
  current(source: TesterSource | undefined, cutMs: number): boolean;
}

/** Trade numbers are local to a run. Remember only the hit rows so checking a
 * pin after a tick doesn't scan the report again. ReportTrade is flat. */
export function testerSelection(
  source: TesterSource,
  numbers: readonly number[],
  clickedBar: number | undefined,
  cutMs: number,
): TesterSelection {
  const { key, symbol, strategyId, strategy } = source;
  const currency = strategy.metrics.currency;
  const selected = new Map<number, ReportTrade>();
  const rows = testerRecords(source, numbers, clickedBar, cutMs, (index, trade) =>
    selected.set(index, { ...trade }),
  );
  return {
    rows,
    current(next, until) {
      if (
        !next ||
        next.key !== key ||
        next.symbol !== symbol ||
        next.strategyId !== strategyId ||
        next.strategy !== strategy ||
        next.strategy.metrics.currency !== currency
      )
        return false;
      for (const [index, snapshot] of selected) {
        const trade = next.strategy.report.trades[index];
        if (
          !trade ||
          snapshot.entryTime === null ||
          !(snapshot.entryTime < until) ||
          (!snapshot.isOpen && (snapshot.exitTime === null || !(snapshot.exitTime < until)))
        )
          return false;
        for (const field in snapshot) {
          const name = field as keyof ReportTrade;
          if (!Object.is(trade[name], snapshot[name])) return false;
        }
      }
      return true;
    },
  };
}

/** Only existing Pine hit numbers can open these rows. Keep the engine's report
 * milliseconds (the plotted ChartTrade time has already been rounded to seconds).
 * Nothing from this map is submitted for placement or added to a Pine output. */
export function testerRecords(
  source: TesterSource,
  numbers: readonly number[],
  clickedBar: number | undefined,
  cutMs: number,
  onSelected?: (index: number, trade: ReportTrade) => void,
): Map<string, InspectorRecord> {
  const records = new Map<string, InspectorRecord>();
  const selected = new Set(numbers);
  for (const [index, trade] of source.strategy.report.trades.entries()) {
    const { number, entryTime, entryPrice, exitPrice, exitTime } = trade;
    if (
      number == null ||
      !selected.has(number) ||
      entryTime == null ||
      entryTime >= cutMs ||
      !Number.isFinite(entryTime) ||
      entryPrice == null ||
      !Number.isFinite(entryPrice)
    )
      continue;
    // Reject the whole future trade, including its detail action and outcome.
    if (!trade.isOpen && (exitTime == null || !Number.isFinite(exitTime) || exitTime >= cutMs))
      continue;
    onSelected?.(index, trade);
    const entry = { timeMs: entryTime, price: entryPrice };
    const exit = trade.isOpen ? undefined : { timeMs: exitTime, price: exitPrice };
    const atExit =
      !!exit &&
      clickedBar != null &&
      exitTime != null &&
      clickedBar > entryTime &&
      clickedBar <= exitTime;
    const anchor = atExit && exit ? exit : entry;
    const id = 'tester:' + source.key + ':' + number;
    records.set(id, {
      tester: { scriptKey: source.key, tradeIndex: number },
      entry,
      exit,
      pnl: exit ? (trade.profit ?? undefined) : undefined,
      currency: source.strategy.metrics.currency,
      reason: exit ? trade.exitLeg || trade.exitSignal : undefined,
      mark: {
        id,
        recordId: number,
        symbol: source.symbol,
        source: 'timeline',
        sourceClass: 'backtest',
        kind: atExit ? 'exit' : 'entry',
        timeMs: anchor.timeMs!,
        price: anchor.price,
        side: trade.direction === 'long' ? 'buy' : trade.direction === 'short' ? 'sell' : null,
        quantity: trade.qty ?? undefined,
        strategyId: source.strategyId,
        open: trade.isOpen,
        barSide: 'above',
        color: '',
        label: trade.entrySignal,
        compact: trade.entrySignal,
      },
    });
  }
  return records;
}
