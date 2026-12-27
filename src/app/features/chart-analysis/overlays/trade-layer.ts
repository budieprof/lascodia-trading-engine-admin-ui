import type { ExternalEntry } from '../display/exposure/exposure-model';
import type { OrderDto, PositionDto } from '@core/api/api.types';
import type { PaperChartTradeDto } from '@core/services/paper-trading.service';
import type { ChartMarker } from '../chart/chart-host.component';
import { shortDistanceLabel } from '../datafeed/instrument-facts';
import type { PriceOverlay } from './overlay-renderer';
import type { TradeLink } from './trade-link-renderer';

/**
 * The chart's trade layer (CC-09, CC-10, CC-I3) — the pure half: the lines a symbol's open
 * positions and working orders draw, a position's live P&L, and the fill markers of closed trades.
 * The page fetches; nothing here touches the engine.
 */

/** A position as the chart reads it: the engine sends the opening stop and the close price since CC-I3. */
export type ChartPosition = PositionDto & {
  initialStopLoss?: number | null;
  closePrice?: number | null;
};

const GREEN = '#26A69A';
const RED = '#EF5350';
/** Paper fills are drawn in their own colour: they never reached a broker. */
const PAPER = '#7E57C2';

const isLong = (direction: unknown) =>
  String(direction).toLowerCase().includes('buy') || String(direction).toLowerCase() === 'long';

/** The live quote the P&L is read at: a long exits at the bid, a short at the ask. */
export interface LiveQuote {
  bid: number;
  ask: number | null;
  /** When the page received it (ms); absent on older callers. P1-E live editing treats a quote over 5 s old as stale. */
  at?: number;
  /** No `at` because the price's time is ahead of our clock (one of the two clocks is wrong). */
  ahead?: boolean;
}

/**
 * The instrument's units the trade layer speaks (UI02, from the chart's instrument facts): the distance unit (the pip
 * on FX, else the tick / point) and its label, and the quantity decimals (2 for lots, 3 for a 0.001 BTC step).
 */
export interface TradeUnits {
  distanceUnit: number;
  distanceLabel: string;
  quantityDecimals: number;
}

/** A position's open P&L at the live quote. */
export interface PositionPnl {
  /** In the instrument's display unit (pips on FX). */
  pips: number;
  /** In multiples of the risk it opened with (entry → initial stop); null without an opening stop. */
  r: number | null;
  /**
   * In the account's currency, estimated from the engine's last reading of the position (its
   * money per price unit at its own current price) — null when that reading is too close to the entry
   * to scale from, or absent.
   */
  money: number | null;
}

/**
 * The P&L of `p` at `quote`. Exit side of the book: a long closes at the bid, a short at the ask
 * (the bid when no ask is known). `pip` in price.
 */
export function positionPnl(p: ChartPosition, quote: LiveQuote, pip: number): PositionPnl {
  const long = isLong(p.direction);
  const exit = long ? quote.bid : (quote.ask ?? quote.bid);
  const move = (exit - p.averageEntryPrice) * (long ? 1 : -1);
  const pips = pip > 0 ? move / pip : 0;
  const stop = p.initialStopLoss ?? null;
  const risk = stop !== null && stop !== undefined ? Math.abs(p.averageEntryPrice - stop) : 0;
  const r = risk > 0 ? move / risk : null;
  let money: number | null = null;
  const enginePrice = p.currentPrice;
  if (enginePrice !== null && enginePrice !== undefined && Number.isFinite(p.unrealizedPnL)) {
    const engineMove = (enginePrice - p.averageEntryPrice) * (long ? 1 : -1);
    // A reading half a pip from the entry is mostly spread and rounding: scaling from it is noise.
    if (Math.abs(engineMove) >= pip * 0.5) money = (p.unrealizedPnL * move) / engineMove;
  }
  return { pips, r, money };
}

/** "+12.4 pips · +0.62R · ≈ +12.40 USD" (the money part only when known); "+6.0 ticks" on a future. */
export function pnlText(pnl: PositionPnl, currency: string | null, unitLabel: string): string {
  const sign = (v: number) => (v >= 0 ? '+' : '−');
  const parts = [`${sign(pnl.pips)}${Math.abs(pnl.pips).toFixed(1)} ${unitLabel}`];
  if (pnl.r !== null) parts.push(`${sign(pnl.r)}${Math.abs(pnl.r).toFixed(2)}R`);
  if (pnl.money !== null)
    parts.push(
      `≈ ${sign(pnl.money)}${Math.abs(pnl.money).toFixed(2)}${currency ? ` ${currency}` : ''}`,
    );
  return parts.join(' · ');
}

/**
 * The lines open positions draw: entry (with its live P&L when a quote is known), stop, target.
 * Only `symbol`'s positions in the account scope — re-checked here: an engine that drops a filter
 * answers with the whole table, and another account's stop on this chart is a wrong chart.
 * `quoteNote`: what to say beside each P&L about the age of `quote`.
 */
export function positionLines(
  rows: readonly ChartPosition[],
  symbol: string,
  inScope: (accountId: number | null | undefined) => boolean,
  quote: LiveQuote | null,
  units: TradeUnits,
  currencyOf: (accountId: number) => string | null,
  quoteNote: string | null = null,
): PriceOverlay[] {
  const pip = units.distanceUnit;
  const qtyDp = Math.min(8, Math.max(0, units.quantityDecimals));
  const out: PriceOverlay[] = [];
  for (const p of rows) {
    if ((p.symbol ?? '').toUpperCase() !== symbol.toUpperCase() || !inScope(p.tradingAccountId))
      continue;
    const long = isLong(p.direction);
    const lots = p.openLots || p.tradedLots || 0;
    const pnl = quote ? positionPnl(p, quote, pip) : null;
    out.push({
      kind: 'entry',
      price: p.averageEntryPrice,
      label: `${p.isPaper ? 'PAPER ' : ''}${long ? 'LONG' : 'SHORT'} ${lots.toFixed(qtyDp)}`,
      color: long ? GREEN : RED,
      ...(pnl
        ? {
            pnl:
              pnlText(pnl, currencyOf(p.tradingAccountId), units.distanceLabel) +
              (quoteNote ? ` · ${quoteNote}` : ''),
            pnlUp: pnl.pips >= 0,
          }
        : {}),
    });
    if (p.stopLoss) out.push({ kind: 'stop', price: p.stopLoss, label: 'SL', color: RED });
    if (p.takeProfit) out.push({ kind: 'target', price: p.takeProfit, label: 'TP', color: GREEN });
  }
  return out;
}

/**
 * The lines working orders draw: only orders that can still fill. A filled order is already a
 * position and is drawn as one; a cancelled one is history.
 */
export function orderLines(
  rows: readonly OrderDto[],
  symbol: string,
  inScope: (accountId: number | null | undefined) => boolean,
): PriceOverlay[] {
  const out: PriceOverlay[] = [];
  for (const o of rows) {
    if (
      (o.symbol ?? '').toUpperCase() !== symbol.toUpperCase() ||
      !inScope(o.tradingAccountId) ||
      !['Pending', 'Submitted', 'PartialFill'].includes(String(o.status))
    )
      continue;
    const buy = String(o.orderType) === 'Buy';
    out.push({
      kind: 'order',
      price: o.price,
      label: `${String(o.executionType).toUpperCase()} ${buy ? 'BUY' : 'SELL'} ${o.quantity}`,
      color: buy ? GREEN : RED,
    });
    if (o.stopLoss) out.push({ kind: 'stop', price: o.stopLoss, label: 'O·SL', color: RED });
    if (o.takeProfit)
      out.push({ kind: 'target', price: o.takeProfit, label: 'O·TP', color: GREEN });
  }
  return out;
}

/**
 * Fill markers of closed trades (CC-I3): the entry under (long) / over (short) the bar it opened on,
 * the exit on the other side of the bar it closed on, with its result in the instrument's unit (pips on FX) when the
 * close price is known. Paper trades are drawn in their own colour and say "paper": they never reached a broker.
 */
export function closedTradeMarkers(
  rows: readonly ChartPosition[],
  symbol: string,
  inScope: (accountId: number | null | undefined) => boolean,
  units: Pick<TradeUnits, 'distanceUnit' | 'distanceLabel'>,
): ChartMarker[] {
  const pip = units.distanceUnit;
  const short = shortDistanceLabel(units.distanceLabel);
  const out: ChartMarker[] = [];
  for (const p of rows) {
    if ((p.symbol ?? '').toUpperCase() !== symbol.toUpperCase() || !inScope(p.tradingAccountId))
      continue;
    const opened = Date.parse(p.openedAt ?? '');
    const closed = Date.parse(p.closedAt ?? '');
    if (!Number.isFinite(opened)) continue;
    const long = isLong(p.direction);
    const tag = p.isPaper ? 'paper ' : '';
    const entryColor = p.isPaper ? PAPER : long ? GREEN : RED;
    out.push({
      time: opened,
      position: long ? 'belowBar' : 'aboveBar',
      shape: long ? 'arrowUp' : 'arrowDown',
      color: entryColor,
      text: `${tag}${long ? 'Buy' : 'Sell'} ${p.averageEntryPrice}`,
    });
    if (!Number.isFinite(closed)) continue;
    const exit = p.closePrice ?? null;
    const pips =
      exit !== null && pip > 0 ? ((exit - p.averageEntryPrice) * (long ? 1 : -1)) / pip : null;
    const won = pips !== null ? pips >= 0 : p.realizedPnL >= 0;
    out.push({
      time: closed,
      position: long ? 'aboveBar' : 'belowBar',
      shape: 'circle',
      color: p.isPaper ? PAPER : won ? GREEN : RED,
      text:
        pips !== null
          ? `${tag}exit ${pips >= 0 ? '+' : '−'}${Math.abs(pips).toFixed(1)}${short}`
          : `${tag}exit`,
    });
  }
  return out;
}

/**
 * Strategies' paper trades on the chart (2026-12-03): the entry under (buy) / over (sell) the bar it filled on, labelled
 * with the strategy (`paper #1232 Sell 1.08263`), and — once closed — the exit on the other side with its result in the
 * instrument's unit and why it closed. Drawn in the paper colour: they never reached a broker.
 */
export function paperTradeMarkers(
  rows: readonly PaperChartTradeDto[],
  symbol: string,
  units: Pick<TradeUnits, 'distanceUnit' | 'distanceLabel'>,
): ChartMarker[] {
  const short = shortDistanceLabel(units.distanceLabel);
  const out: ChartMarker[] = [];
  for (const t of rows) {
    if ((t.symbol ?? '').toUpperCase() !== symbol.toUpperCase() || t.isSynthetic) continue;
    const opened = Date.parse(t.entryAt ?? '');
    if (!Number.isFinite(opened)) continue;
    const long = isLong(t.direction);
    out.push({
      time: opened,
      // At the fill price, not under / over the candle: a buy's arrow points up at it from below, a sell's down.
      position: long ? 'belowBar' : 'aboveBar',
      shape: long ? 'arrowUp' : 'arrowDown',
      color: PAPER,
      text: `paper #${t.strategyId} ${long ? 'Buy' : 'Sell'} ${t.entryPrice}`,
      price: t.entryPrice,
    });
    const closed = Date.parse(t.closedAt ?? '');
    if (!Number.isFinite(closed)) continue;
    const pip = units.distanceUnit > 0 ? units.distanceUnit : t.pipSize;
    const pips =
      t.exitPrice != null && pip > 0
        ? ((t.exitPrice - t.entryPrice) * (long ? 1 : -1)) / pip
        : null;
    const why = paperExitWord(t.exitReason);
    out.push({
      time: closed,
      // On the exit price: a long's exit labelled above it, a short's below (away from its entry arrow).
      position: long ? 'aboveBar' : 'belowBar',
      shape: 'circle',
      ...(t.exitPrice != null ? { price: t.exitPrice } : {}),
      color: (pips ?? t.netPnl ?? 0) >= 0 ? GREEN : RED,
      text:
        `paper #${t.strategyId} exit` +
        (pips !== null ? ` ${pips >= 0 ? '+' : '−'}${Math.abs(pips).toFixed(1)}${short}` : '') +
        (why ? ` (${why})` : ''),
    });
  }
  return out;
}

/** Closed paper trades' entry → exit segments: green when the trade gained, red when it lost. */
export function paperTradeLinks(
  rows: readonly PaperChartTradeDto[],
  symbol: string,
  withId = false,
): TradeLink[] {
  const out: TradeLink[] = [];
  for (const t of rows) {
    if ((t.symbol ?? '').toUpperCase() !== symbol.toUpperCase() || t.isSynthetic) continue;
    const from = Date.parse(t.entryAt ?? '');
    const to = Date.parse(t.closedAt ?? '');
    if (!Number.isFinite(from) || !Number.isFinite(to) || t.exitPrice == null) continue;
    const gain = (t.exitPrice - t.entryPrice) * (isLong(t.direction) ? 1 : -1);
    out.push({
      ...(withId ? { recordId: t.id } : {}),
      fromTime: from,
      fromPrice: t.entryPrice,
      toTime: to,
      toPrice: t.exitPrice,
      color: (gain !== 0 ? gain : (t.netPnl ?? 0)) >= 0 ? GREEN : RED,
    });
  }
  return out;
}

/** The lines an OPEN paper trade draws: its entry, stop and target, labelled as paper and with the strategy. */
export function paperTradeLines(
  rows: readonly PaperChartTradeDto[],
  symbol: string,
  quantityDecimals: number,
): PriceOverlay[] {
  const qtyDp = Math.min(8, Math.max(0, quantityDecimals));
  const out: PriceOverlay[] = [];
  for (const t of rows) {
    if (
      (t.symbol ?? '').toUpperCase() !== symbol.toUpperCase() ||
      t.isSynthetic ||
      String(t.status) !== 'Open'
    )
      continue;
    const long = isLong(t.direction);
    out.push({
      kind: 'entry',
      price: t.entryPrice,
      label: `PAPER #${t.strategyId} ${long ? 'LONG' : 'SHORT'} ${Number(t.lotSize).toFixed(qtyDp)}`,
      color: PAPER,
    });
    if (t.stopLoss)
      out.push({ kind: 'stop', price: t.stopLoss, label: `#${t.strategyId} SL`, color: RED });
    if (t.takeProfit)
      out.push({ kind: 'target', price: t.takeProfit, label: `#${t.strategyId} TP`, color: GREEN });
  }
  return out;
}

function paperExitWord(reason: string | null | undefined): string | null {
  switch (reason) {
    case 'StopLoss':
      return 'stop';
    case 'TakeProfit':
      return 'target';
    case 'StrategyExit':
    case 'StrategyReversal':
      return 'strategy';
    case null:
    case undefined:
    case '':
      return null;
    default:
      return reason.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  }
}

/**
 * Whether a realtime trade event concerns this chart: its symbol, when it names one (an event that
 * names none may concern anything, so it counts).
 */
export function concernsSymbol(payload: unknown, symbol: string): boolean {
  const s = (payload as { symbol?: unknown } | null)?.symbol;
  return typeof s !== 'string' || !s || s.toUpperCase() === symbol.toUpperCase();
}

/** Read-only external entries. A broker snapshot describes current exposure. Its
 * timestamp is the observation time, never a synthetic fill instant. */
export function externalLines(
  entries: readonly ExternalEntry[],
  symbol: string,
  inScope: (accountId: number) => boolean,
): PriceOverlay[] {
  const out: PriceOverlay[] = [];
  for (const entry of entries) {
    const { accountId, position: row } = entry;
    if (!inScope(accountId) || row.symbol.toUpperCase() !== symbol.toUpperCase()) continue;
    if (!Number.isFinite(row.entryPrice)) continue;
    out.push({
      kind: 'entry',
      style: 'external',
      source: 'external',
      recordId: row.ticket,
      overlayId: 'external:' + accountId + ':' + row.ticket,
      external: entry,
      price: row.entryPrice,
      label:
        'EXT #' +
        row.ticket +
        ' ' +
        (row.side || 'side unknown') +
        ' ' +
        row.volume +
        ' · protection not reported' +
        (entry.stale ? ' · stale' : ''),
      color: '#7651AC',
    });
  }
  return out;
}

/** The flag-on projection reuses the original line builders for all economic
 * values and P&L. Only the display metadata and labels are different. */
export function readableTradeLines(input: {
  symbol: string;
  positions: readonly ChartPosition[];
  orders: readonly OrderDto[];
  paper: readonly PaperChartTradeDto[];
  external: readonly ExternalEntry[];
  inScope: (accountId: number | null | undefined) => boolean;
  quote: LiveQuote | null;
  quoteNote?: string | null;
  units: TradeUnits;
  currencyOf: (accountId: number) => string | null;
}): PriceOverlay[] {
  const { symbol, inScope, quote, units, currencyOf } = input;
  const result: PriceOverlay[] = [];
  function add(
    lines: PriceOverlay[],
    prefix: string,
    recordId: number,
    paper: boolean,
    timestamp: string,
    missingStop = false,
  ) {
    for (const line of lines) {
      const badge = paper ? 'PAPER ' : 'ACCT ';
      const label = line.label.startsWith(badge) ? line.label : badge + line.label;
      const time = Date.parse(timestamp);
      result.push({
        ...line,
        label: label + (line.kind === 'entry' && missingStop ? ' · NO STOP' : ''),
        source: paper ? 'paper' : 'account',
        recordId,
        overlayId: prefix + ':' + recordId + ':' + line.kind,
        timeMs: Number.isFinite(time) ? time : undefined,
      });
    }
  }
  for (const p of input.positions)
    add(
      positionLines([p], symbol, inScope, quote, units, currencyOf, input.quoteNote),
      'position',
      p.id,
      p.isPaper,
      p.openedAt,
      !(p.stopLoss != null && p.stopLoss > 0),
    );
  for (const o of input.orders)
    add(orderLines([o], symbol, inScope), 'order', o.id, o.isPaper, o.createdAt);
  for (const trade of input.paper)
    add(
      paperTradeLines([trade], symbol, units.quantityDecimals),
      'paper',
      trade.id,
      true,
      trade.entryAt,
    );
  return result.concat(externalLines(input.external, symbol, inScope));
}
