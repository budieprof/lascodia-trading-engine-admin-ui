import type { ReportTrade } from '@features/scripting/report/strategy-report.model';
import type { InspectorRecord } from '../display/inspector/inspector-model';
import type { ReplayTradeSelection } from './replay-navigation';

/** Pass only recorded instants and a stable identifier. Outcome, signals and prices stay out of the replay label. */
function selection(
  id: number | string,
  openedAt: number | null,
  closedAt: number | null,
): ReplayTradeSelection | null {
  if (openedAt === null || !Number.isSafeInteger(openedAt)) return null;
  if (closedAt !== null && (!Number.isSafeInteger(closedAt) || closedAt < openedAt)) return null;
  return { label: 'Trade #' + id, openedAt, closedAt };
}

/** Both legs of a paired record start at entry. A standalone timeline fill has no matching leg id. */
export function markReplay(
  record: InspectorRecord | null | undefined,
): ReplayTradeSelection | null {
  if (!record) return null;
  const { mark, entry, exit } = record;
  if (mark.kind !== 'entry' && mark.kind !== 'exit') return null;
  if (mark.source === 'timeline' && !record.tester)
    return mark.kind === 'entry' ? selection(mark.recordId, mark.timeMs, null) : null;
  if (mark.source !== 'closed' && mark.source !== 'paper' && !record.tester) return null;
  if (!entry || (!mark.open && exit?.timeMs == null)) return null;
  return selection(mark.recordId, entry.timeMs, mark.open ? null : (exit?.timeMs ?? null));
}

/** The plotted times have lost precision. Key the original report milliseconds by number, independent of list order. */
export function reportReplays(trades: readonly ReportTrade[]): Map<number, ReplayTradeSelection> {
  const result = new Map<number, ReplayTradeSelection>();
  for (const { number, isOpen, entryTime, exitTime } of trades) {
    if (
      number === null ||
      !Number.isSafeInteger(number) ||
      number < 1 ||
      (!isOpen && exitTime == null)
    )
      continue;
    const trade = selection(number, entryTime, isOpen ? null : exitTime);
    if (trade) result.set(number, trade);
  }
  return result;
}
