import type { PaperChartTradeDto } from '@core/services/paper-trading.service';
import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';
import type { PaperTrade } from '../../replay/paper-broker';
import type { TesterTradeFacts } from '../../scripts/trade-detail';
import type { InspectorRecord } from '../inspector/inspector-model';
import type { TradeInspectorSubject } from './trade-inspector.types';

/** The rows the page already holds, so a subject is built from record ids only — never from a price or a time. */
export interface SubjectSources {
  readonly timeline?: ScriptParityTimeline | null;
  readonly paper?: readonly PaperChartTradeDto[];
  readonly replay?: readonly PaperTrade[] | null;
  /** The Strategy Tester trade behind a tester record (`testerTradeFacts` of the script's run), or null. */
  readonly tester?: (scriptKey: string, tradeNumber: number) => TesterTradeFacts | null;
  readonly currencyOf?: (accountId: number) => string | null;
  readonly pipSize?: number | null;
  readonly priceDecimals?: number;
  readonly cutMs?: number;
}

const id = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

/**
 * The full inspector's subject for a P0 inspector record, or null when the record is not a trade the full inspector can
 * explain: an external position (not engine-managed: the P0 row is all there is), an economic or signal annotation, or
 * a record whose row is no longer loaded. Ids are carried through exactly as recorded.
 */
export function subjectFromRecord(
  record: InspectorRecord,
  sources: SubjectSources = {},
): TradeInspectorSubject | null {
  const { mark } = record;
  const base = {
    symbol: mark.symbol,
    markId: mark.id,
    strategyId: mark.strategyId ?? null,
    strategyName: mark.strategyName ?? null,
    pipSize: sources.pipSize ?? null,
    priceDecimals: sources.priceDecimals,
    cutMs: sources.cutMs,
  };
  if (record.tester) {
    const tester = sources.tester?.(record.tester.scriptKey, record.tester.tradeIndex) ?? null;
    return tester ? { ...base, source: 'simulation', tester } : null;
  }
  switch (mark.source) {
    case 'replay': {
      const row = sources.replay?.find((r) => r.id === Number(mark.recordId));
      return row ? { ...base, source: 'replay', replay: row } : null;
    }
    case 'paper': {
      const pid = id(mark.recordId);
      const row = sources.paper?.find((r) => r.id === pid);
      if (!row) return null;
      return {
        ...base,
        source: 'paper',
        paper: row,
        paperExecutionId: row.id,
        strategyId: row.strategyId,
        strategyName: row.strategyName ?? base.strategyName,
        pipSize: base.pipSize ?? (row.pipSize > 0 ? row.pipSize : null),
      };
    }
    case 'closed':
    case 'account': {
      const positionId = id(mark.recordId);
      return positionId === null
        ? null
        : {
            ...base,
            source: 'account',
            positionId,
            accountId: record.accountId,
            accountCurrency: record.currency ?? null,
          };
    }
    case 'timeline': {
      const fill = sources.timeline?.fills.find(
        (f) =>
          f.id === String(mark.recordId) &&
          (!record.timelineSource ||
            (f.source === record.timelineSource && f.kind === mark.kind)) &&
          (record.accountId == null || f.accountId === record.accountId),
      );
      if (!fill) return null;
      const accountId = fill.accountId ?? null;
      const common = {
        ...base,
        timelineFillId: fill.id,
        strategyId: sources.timeline!.strategyId,
        pipSize: base.pipSize ?? (sources.timeline!.pipSize > 0 ? sources.timeline!.pipSize : null),
      };
      if (fill.source === 'broker')
        return {
          ...common,
          source: 'account',
          accountId,
          orderId: fill.orderId,
          positionId: fill.positionId,
          signalId: fill.signalId,
          accountCurrency: accountId !== null ? (sources.currencyOf?.(accountId) ?? null) : null,
        };
      if (fill.source === 'paper' || fill.source === 'emulator')
        return {
          ...common,
          source: 'paper',
          paperExecutionId: fill.paperExecutionId,
          signalId: fill.signalId,
        };
      // A backtest fill: the engine's simulation of the strategy, read from the timeline alone.
      return { ...common, source: 'simulation' };
    }
    default:
      return null;
  }
}
