import type { PaperChartTradeDto } from '@core/services/paper-trading.service';
import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';
import type { ChartMarker } from '../../chart/chart-host.component';
import {
  closedTradeMarkers,
  paperTradeMarkers,
  type ChartPosition,
  type TradeUnits,
} from '../../overlays/trade-layer';
import type { PaperTrade } from '../../replay/paper-broker';
import { timelineMarkers } from '../../trading/trade-timeline';
import type { DisplayMark, SourceClass } from '../mark-model';
import type { InspectorRecord, RecordedFill } from './inspector-model';

interface SourceRows {
  symbol: string;
  annotations?: Partial<
    Record<NonNullable<DisplayMark['annotation']>['type'], readonly ChartMarker[]>
  >;
  units: TradeUnits;
  paper: readonly PaperChartTradeDto[];
  closed: readonly ChartPosition[];
  timeline: ScriptParityTimeline | null;
  replay: readonly PaperTrade[] | null;
  inScope: (id: number | null | undefined) => boolean;
  currencyOf: (id: number) => string | null;
}

type Trade = Pick<
  DisplayMark,
  | 'recordId'
  | 'source'
  | 'sourceClass'
  | 'quantity'
  | 'strategyId'
  | 'strategyName'
  | 'side'
  | 'open'
>;

/** Build the legs together. The text and colour come from the same helpers as
 * the v2 chart, while the inspector always has the original unprojected fills.
 * Browser paper and live executions are mutually exclusive, including at head 0. */
export function chartRecords(input: SourceRows): ReadonlyMap<string, InspectorRecord> {
  const records = new Map<string, InspectorRecord>();
  const { symbol, units, inScope, timeline } = input;
  function add(
    trade: Trade,
    glyph: ChartMarker,
    kind: 'entry' | 'exit',
    price: number | null,
    details: Omit<InspectorRecord, 'mark'>,
    owner?: number,
  ) {
    const key = owner == null ? trade.recordId : owner + '/' + trade.recordId;
    const id = [trade.source, trade.sourceClass, key, kind].join(':');
    const mark: DisplayMark = {
      ...trade,
      id,
      symbol,
      timeMs: glyph.time,
      price,
      kind,
      color: glyph.color,
      quantityUnit: 'lots',
      barSide: glyph.position === 'belowBar' ? 'below' : 'above',
      compact: price == null ? kind : String(price),
      label: glyph.text + (kind === 'exit' && price != null ? ' · ' + price : ''),
    };
    records.set(id, { ...details, mark });
  }

  function pair(
    trade: Trade,
    glyphs: readonly ChartMarker[],
    entryPrice: number,
    exitPrice: number | null,
    details: Omit<InspectorRecord, 'mark'>,
    pip: number,
    owner?: number,
  ) {
    const [first, last] = glyphs;
    if (!first) return;
    const entry: RecordedFill = { timeMs: first.time, price: entryPrice };
    const exit = last ? { timeMs: last.time, price: exitPrice } : undefined;
    const pips =
      last && exitPrice != null && units.distanceLabel === 'pips' && pip > 0
        ? ((exitPrice - entryPrice) * (trade.side === 'buy' ? 1 : -1)) / pip
        : undefined;
    const data = { ...details, entry, exit, pips };
    add(trade, first, 'entry', entryPrice, data, owner);
    if (last) add(trade, last, 'exit', exitPrice, data, owner);
  }

  if (input.replay !== null) {
    for (const row of input.replay) {
      const buy = row.side === 'buy';
      const marks: ChartMarker[] = [
        {
          time: row.openedAt,
          position: buy ? 'belowBar' : 'aboveBar',
          shape: buy ? 'arrowUp' : 'arrowDown',
          color: '#7E57C2',
          text: 'Replay ' + row.side + ' ' + row.entry,
        },
      ];
      if (row.closedAt !== undefined && row.exit !== undefined)
        marks.push({
          time: row.closedAt,
          position: buy ? 'aboveBar' : 'belowBar',
          shape: 'circle',
          color: '#7E57C2',
          text: 'Replay exit',
        });
      pair(
        {
          recordId: row.id,
          source: 'replay',
          sourceClass: 'replay',
          quantity: row.lots,
          side: row.side,
          open: marks.length === 1,
        },
        marks,
        row.entry,
        row.exit ?? null,
        { reason: row.reason },
        units.distanceUnit,
      );
    }
    return records;
  }

  // These markers have no fill or outcome. Keep coincident observations
  // distinct even when their source supplied the same label and timestamp.
  const glyphs = { circle: '●', square: '■', arrowUp: '▲', arrowDown: '▼' };
  const occurrences = new Map<string, number>();
  for (const type of ['Signal', 'Rung', 'Analysis', 'Rollover'] as const) {
    for (const item of input.annotations?.[type] ?? []) {
      const time = item.sourceTime ?? item.time;
      if (!Number.isFinite(time)) continue;
      const key = JSON.stringify([
        type,
        item.recordId,
        time,
        item.price,
        item.text,
        item.position,
        item.shape,
      ]);
      const ordinal = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, ordinal);
      const id = 'event:' + key + ':' + ordinal;
      const monitor = type === 'Analysis' ? /^W(\d+)\b/.exec(item.text) : null;
      records.set(id, {
        mark: {
          id,
          symbol,
          source: 'events',
          kind: 'event',
          sourceClass: null,
          annotation: { type, glyph: glyphs[item.shape] },
          recordId: item.recordId ?? monitor?.[1] ?? id,
          timeMs: time,
          price: Number.isFinite(item.price) ? item.price! : null,
          barSide: item.position === 'belowBar' ? 'below' : 'above',
          open: false,
          color: item.color,
          side: null,
          compact: item.text,
          label: item.text || type,
        },
      });
    }
  }

  for (const row of input.paper) {
    const marks = paperTradeMarkers([row], symbol, units);
    if (!marks.length) continue;
    pair(
      {
        recordId: row.id,
        source: 'paper',
        sourceClass: 'paper',
        quantity: row.lotSize,
        strategyId: row.strategyId,
        strategyName: row.strategyName ?? undefined,
        side: marks[0].position === 'belowBar' ? 'buy' : 'sell',
        open: row.status === 'Open',
      },
      marks,
      row.entryPrice,
      row.exitPrice ?? null,
      {
        reason: row.exitReason ?? undefined,
        pnl: row.netPnl ?? undefined,
      },
      units.distanceUnit > 0 ? units.distanceUnit : row.pipSize,
    );
  }
  // Resolve repeated positions before making legs. Replacing just the
  // entry could otherwise leave an earlier exit attached to a correction.
  const positions = new Map<string, Map<number, ChartPosition>>();
  for (const row of input.closed) {
    if (row.symbol?.toUpperCase() !== symbol.toUpperCase() || !inScope(row.tradingAccountId))
      continue;
    const key = (row.isPaper ? 'paper:' : 'broker:') + row.id;
    let accounts = positions.get(key);
    if (!accounts) {
      accounts = new Map();
      positions.set(key, accounts);
    }
    accounts.set(row.tradingAccountId, row);
  }
  for (const accounts of positions.values()) {
    for (const row of accounts.values()) {
      const marks = closedTradeMarkers([row], symbol, inScope, units);
      if (!marks.length) continue;
      pair(
        {
          recordId: row.id,
          source: 'closed',
          sourceClass: row.isPaper ? 'paper' : 'broker',
          quantity: row.tradedLots ?? undefined,
          side: marks[0].position === 'belowBar' ? 'buy' : 'sell',
          open: false,
        },
        marks,
        row.averageEntryPrice,
        row.closePrice ?? null,
        {
          pnl: row.pnlUnreconciledAt ? undefined : row.realizedPnL,
          currency: input.currencyOf(row.tradingAccountId) ?? undefined,
          accountId: row.tradingAccountId,
        },
        units.distanceUnit,
        accounts.size > 1 ? row.tradingAccountId : undefined,
      );
    }
  }
  if (timeline && timeline.symbol.toUpperCase() === symbol.toUpperCase()) {
    const sources: Record<string, SourceClass> = {
      paper: 'paper',
      broker: 'broker',
      emulator: 'script',
      backtest: 'backtest',
    };
    const fills = timeline.fills.filter(
      (row) =>
        Object.hasOwn(sources, row.source) &&
        Number.isFinite(Date.parse(row.timeUtc)) &&
        (row.source !== 'broker' || inScope(row.accountId)),
    );
    const marks = timelineMarkers({ ...timeline, fills }, symbol);
    const owners = new Map<string, number>();
    for (const fill of fills)
      if (fill.source === 'broker') owners.set(fill.id, (owners.get(fill.id) ?? 0) + 1);
    // timelineMarkers sorts by time, stably retaining source order on ties.
    fills.sort((a, b) => Date.parse(a.timeUtc) - Date.parse(b.timeUtc));
    fills.forEach((fill, i) => {
      const kind = fill.kind === 'entry' ? 'entry' : 'exit';
      add(
        {
          recordId: fill.id,
          source: 'timeline',
          sourceClass: sources[fill.source],
          quantity: fill.lots,
          side: /^buy$/i.test(fill.side) ? 'buy' : /^sell$/i.test(fill.side) ? 'sell' : null,
          open: false,
          strategyId: timeline!.strategyId,
        },
        marks[i],
        kind,
        fill.price,
        {
          timelineSource: fill.source,
          accountId: fill.source === 'broker' ? (fill.accountId ?? undefined) : undefined,
        },
        fill.source === 'broker' && owners.get(fill.id)! > 1
          ? (fill.accountId ?? undefined)
          : undefined,
      );
    });
  }
  return records;
}
