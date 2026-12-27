import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';
import type { InspectorRecord } from '../../display/inspector/inspector-model';
import type { ChartScriptResult } from '../../scripts/chart-script.model';
import type { PaperTrade } from '../paper-broker';
import type { Bar } from '../../datafeed/candle-feed.service';
import { isSessionResolution, resolutionMs } from '../../datafeed/resolution';
import { indexAt } from '../replay-cursor';
import {
  admits,
  admitsClosed,
  cutDisplayMarks,
  cutSpans,
  isLive,
  type InformationCut,
} from './information-cut';

/** A replay-broker position, including its original bracket, before the exit was observed. */
export function replayTradesAt(
  cut: InformationCut,
  trades: readonly PaperTrade[],
): readonly PaperTrade[] {
  if (isLive(cut)) return trades;
  return cutSpans(cut, trades, {
    openedAt: (t) => t.openedAt,
    closedAt: (t) => t.closedAt ?? (t.exit === undefined ? null : NaN),
    asOpen: ({ id, side, lots, entry, entrySpread, stop, target, openedAt }) => ({
      id,
      side,
      lots,
      entry,
      entrySpread,
      stop,
      target,
      openedAt,
    }),
  });
}

/** Filter before building a frame, picking a cluster or resolving records by id. */
export function inspectorRecordsAt(
  cut: InformationCut,
  records: ReadonlyMap<string, InspectorRecord>,
): ReadonlyMap<string, InspectorRecord> {
  if (isLive(cut)) return records;
  const rows = cutSpans(cut, [...records.values()], {
    openedAt: (r) => r.entry?.timeMs ?? r.mark.timeMs,
    closedAt: (r) => r.exit?.timeMs,
    asOpen: ({ mark, entry, currency, tester }) => ({
      mark: mark.kind === 'entry' ? { ...mark, open: true } : mark,
      entry,
      currency,
      tester,
    }),
  });
  const known = new Map(rows.map((r) => [r.mark.id, r]));
  const marks = cutDisplayMarks(
    cut,
    rows.map((r) => r.mark),
  );
  return new Map(marks.map((mark) => [mark.id, { ...known.get(mark.id)!, mark }]));
}

/** A bar-stamped fill is observable on close. Slippage requires both fills.
 * The endpoint's notes, cap and entry outcomes describe the entire live window. */
export function timelineAt(
  cut: InformationCut,
  data: ScriptParityTimeline | null,
  resolution: number | null,
): ScriptParityTimeline | null {
  if (!data || isLive(cut)) return data;
  if (!admits(cut, Date.parse(data.fromUtc))) return null;
  const fills = cutSpans(cut, data.fills, {
    openedAt: (f) => {
      const time = Date.parse(f.timeUtc);
      if (f.timeBasis !== 'bar') return time;
      const end = f.barEndUtc ? Date.parse(f.barEndUtc) : time + (resolution ?? NaN);
      return end > time && admitsClosed(cut, end) ? time : null;
    },
    // There is no observation time for an entry's eventual outcome.
    closedAt: (f) => (f.kind === 'entry' ? NaN : null),
    asOpen: (f) => ({ ...f, outcome: null }),
  });
  const ids = new Set(fills.map((f) => f.id));
  return {
    ...data,
    fills,
    notes: [],
    truncated: false,
    toUtc: new Date(cut.until - 1).toISOString(),
    pairs: data.pairs.filter((p) => ids.has(p.fromFillId) && ids.has(p.toFillId)),
  };
}

/** Pine reports openings. Resolve the last candle's own close on the
 * matching chart, never a nominal width for a session or a later open. */
export function lastPineClose(
  result: ChartScriptResult,
  bars: readonly Bar[],
  resolution: string,
): number {
  const last = result.run?.bars?.at(-1)?.t;
  if (last == null) return NaN;
  const candle = bars[indexAt(bars, last) - 1];
  if (candle?.time === last && candle.closeTime !== undefined) return candle.closeTime;
  return isSessionResolution(resolution) ? NaN : last + (resolutionMs(resolution) ?? NaN);
}

/** Metrics, warnings, equity, report trades and plot arrays belong to one engine run.
 * If even one span would have to change, withhold that run while the engine reruns
 * to the head. Never fabricate an open profit, recompute metrics or edit Pine output. */
export function runKnownAt(
  cut: InformationCut,
  result: ChartScriptResult,
  lastClosed: number | null,
  lastEnd: number,
): boolean {
  if (isLive(cut)) return true;
  const last = result.run?.bars?.at(-1)?.t;
  if (lastClosed === null || last == null || !admits(cut, last) || last > lastClosed) return false;
  const clock = cut.basis === 'tick' ? cut.until - 1 : cut.until;
  if (!Number.isFinite(lastEnd) || lastEnd <= last || lastEnd > clock) return false;
  const strategy = result.strategy;
  if (!strategy) return true;
  if (strategy.report.equityCurve.some((p) => !admits(cut, p.time))) return false;
  const spans = cutSpans(cut, strategy.report.trades, {
    openedAt: (t) => t.entryTime,
    closedAt: (t) => t.exitTime ?? (t.isOpen ? null : NaN),
    asOpen: (t) => ({ ...t, isOpen: true, exitTime: null, exitPrice: null, exitSignal: '' }),
  });
  return (
    spans.length === strategy.report.trades.length &&
    spans.every((t, i) => t === strategy.report.trades[i])
  );
}
