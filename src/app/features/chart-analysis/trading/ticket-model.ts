import { ticketAlgoFields } from '@features/execution/execution.logic';
import type { ExecutionAlgorithm } from '@features/execution/execution.types';

import { shortDistanceLabel } from '../datafeed/instrument-facts';
import type { LiveQuote } from '../overlays/trade-layer';
import { oldQuoteProblem } from './live-order-edit';
import { roundPrice, type TradeLine } from './trade-lines';
import type {
  ManualTradePreview,
  ManualTradeRequest,
  PendingKind,
  TicketDirection,
  TicketMode,
  TradeGate,
} from './manual-trading.types';

/**
 * The order ticket's pure half (SP-I4): what the operator set, the request it makes, its default brackets, the stop
 * guard as the chart applies it before asking, and the brackets as chart lines.
 */

/** What the operator set on the ticket. Prices are absolute; null = not set. */
export interface TicketState {
  accountId: number | null;
  direction: TicketDirection;
  /** True: at market. False: at {@link entry} (a pending order, live only). */
  atMarket: boolean;
  entry: number | null;
  stop: number | null;
  target: number | null;
  mode: TicketMode;
  /** Gaps program (execution): how a LIVE ticket is executed (Direct = one order, as always). */
  algorithm?: ExecutionAlgorithm;
  /** The algorithm's window in minutes (null = the platform default). */
  algoMinutes?: number | null;
  /** TWAP / VWAP slices (null = the platform default). */
  algoSlices?: number | null;
  /** Iceberg: lots shown at a time. */
  algoDisplayLots?: number | null;
}

/** A ticket opened from somewhere else (a position tool's "Stage…", DR-I9). */
export interface TicketPrefill {
  direction: TicketDirection;
  entry: number | null;
  stop: number | null;
  target: number | null;
}

export const DEFAULT_TICKET: TicketState = {
  accountId: null,
  direction: 'Buy',
  atMarket: true,
  entry: null,
  stop: null,
  target: null,
  mode: 'Paper',
};

/** The default stop distance: 1.5 ATR (comfortably outside the 1-ATR guard — stops sized to survive noise). */
export const DEFAULT_STOP_ATR = 1.5;
/** The default target: 2R. */
export const DEFAULT_TARGET_R = 2;

/** The price a market ticket enters at: the ask for a buy, the bid for a sell. */
export function marketEntry(direction: TicketDirection, quote: LiveQuote | null): number | null {
  if (!quote) return null;
  return direction === 'Buy' ? (quote.ask ?? quote.bid) : quote.bid;
}

/** The engine's rule for an order at a price: a limit or a stop on that quote; null when the quote does not decide it. */
export function pendingKind(
  direction: TicketDirection,
  entry: number,
  quote: { bid: number; ask: number } | null,
): PendingKind | null {
  if (!quote || !(quote.bid > 0) || !(quote.ask >= quote.bid) || !(entry > 0)) return null;
  const market = direction === 'Buy' ? quote.ask : quote.bid;
  if (entry === market) return null;
  return (direction === 'Buy' ? entry < market : entry > market) ? 'Limit' : 'Stop';
}

/** The ticket's entry: the market side of the quote, or the price the operator set. */
export function ticketEntry(state: TicketState, quote: LiveQuote | null): number | null {
  return state.atMarket ? marketEntry(state.direction, quote) : state.entry;
}

/** {@link ticketEntry}, but at market on a quote that is old or has no time: the engine's entry, null until it checked. */
export function ticketEntryNow(
  state: TicketState,
  quote: LiveQuote | null,
  now: number,
  preview: Pick<ManualTradePreview, 'direction' | 'entry'> | null,
): number | null {
  if (!state.atMarket || !quote || oldQuoteProblem(quote, now) === null)
    return ticketEntry(state, quote);
  return preview?.direction === state.direction ? (preview.entry ?? null) : null;
}

/**
 * Why the ticket's entry cannot be asked about, or null. An "at price" ticket with no valid entry
 * would send `entryPrice: null` — which the engine reads as a MARKET order — so it is not a request.
 */
export function ticketEntryProblem(state: TicketState): string | null {
  if (state.atMarket) return null;
  if (state.entry === null || !Number.isFinite(state.entry) || !(state.entry > 0))
    return 'Set the entry price (or switch to market): an "at price" ticket without one is not sent.';
  return null;
}

/**
 * The request both ticket endpoints take; null until an account is chosen, and null for an
 * "at price" ticket without a valid entry (never silently a market order).
 */
export function ticketRequest(state: TicketState, symbol: string): ManualTradeRequest | null {
  if (state.accountId === null) return null;
  if (ticketEntryProblem(state) !== null) return null;
  return {
    tradingAccountId: state.accountId,
    symbol,
    direction: state.direction,
    entryPrice: state.atMarket ? null : state.entry,
    stopLoss: state.stop,
    takeProfit: state.target,
    mode: state.mode,
    ...ticketAlgoFields(
      state.mode,
      state.algorithm ?? 'Direct',
      state.algoMinutes ?? null,
      state.algoSlices ?? null,
      state.algoDisplayLots ?? null,
    ),
  };
}

/** Default stop and target around `entry`: {@link DEFAULT_STOP_ATR} ATR, then {@link DEFAULT_TARGET_R}R. */
export function defaultBrackets(
  direction: TicketDirection,
  entry: number,
  atr: number,
  precision: number,
): { stop: number; target: number } | null {
  if (!(entry > 0) || !(atr > 0)) return null;
  const risk = atr * DEFAULT_STOP_ATR;
  const sign = direction === 'Buy' ? 1 : -1;
  return {
    stop: roundPrice(entry - sign * risk, precision),
    target: roundPrice(entry + sign * risk * DEFAULT_TARGET_R, precision),
  };
}

/** Brackets mirrored to the other side of `entry` when the direction flips (same distances). */
export function flipBrackets(
  entry: number,
  stop: number | null,
  target: number | null,
  precision: number,
): { stop: number | null; target: number | null } {
  const mirror = (p: number | null) => (p === null ? null : roundPrice(2 * entry - p, precision));
  return { stop: mirror(stop), target: mirror(target) };
}

/**
 * The stop guard as the chart applies it before asking the engine (the engine applies it again): a stop must sit at
 * least `minMultiple` × ATR from the entry, on the loss side. Null = fine; otherwise why not.
 */
export function stopGuardProblem(
  direction: TicketDirection,
  entry: number | null,
  stop: number | null,
  atr: number | null,
  minMultiple: number,
  precision: number,
): string | null {
  if (stop === null) return 'Set a stop loss: manual trades are refused without one.';
  if (entry === null) return null;
  const wrong = direction === 'Buy' ? stop >= entry : stop <= entry;
  if (wrong) return `The stop must be ${direction === 'Buy' ? 'below' : 'above'} the entry.`;
  if (atr === null || !(atr > 0)) return null;
  const distance = Math.abs(entry - stop);
  // A tenth of a point of slack: prices are binary floats here (decimals in the engine), and a stop placed exactly
  // on the guard must not read as inside it.
  const slack = 10 ** -(Math.max(0, precision) + 1);
  if (distance + slack < atr * minMultiple) {
    const closest = direction === 'Buy' ? entry - atr * minMultiple : entry + atr * minMultiple;
    return (
      `The stop is ${(distance / atr).toFixed(2)} ATR from the entry; it must be at least ${minMultiple} ATR ` +
      `(${direction === 'Buy' ? 'at or below' : 'at or above'} ${closest.toFixed(precision)}) to survive ordinary noise.`
    );
  }
  return null;
}

/** The first blocking gate that failed, or null. */
export function firstRefusal(gates: readonly TradeGate[]): TradeGate | null {
  return gates.find((g) => g.blocking && !g.passed) ?? null;
}

const GREEN = '#26A69A';
const RED = '#EF5350';
const BLUE = '#2962FF';

/** The ticket's brackets as draggable chart lines; the entry only when it is not at market. */
export function ticketLines(
  state: TicketState,
  entry: number | null,
  unit: { distanceUnit: number; distanceLabel: string },
  preview: ManualTradePreview | null,
): TradeLine[] {
  const lines: TradeLine[] = [];
  const pip = unit.distanceUnit;
  const short = shortDistanceLabel(unit.distanceLabel);
  const pips = (p: number) => (entry !== null && pip > 0 ? Math.abs(p - entry) / pip : null);
  const side = state.direction === 'Buy' ? 'BUY' : 'SELL';
  if (!state.atMarket && state.entry !== null)
    lines.push({
      key: 'ticket:entry',
      kind: 'ticketEntry',
      price: state.entry,
      label: `${side} at`,
      color: BLUE,
      draggable: true,
      drawn: true,
    });
  if (state.stop !== null) {
    const p = pips(state.stop);
    const money =
      preview?.riskMoney != null
        ? ` · −${preview.riskMoney.toFixed(2)} ${preview.account.currency}`
        : '';
    lines.push({
      key: 'ticket:stop',
      kind: 'ticketStop',
      price: state.stop,
      label: `${side} SL${p !== null ? ` ${p.toFixed(1)}${short}` : ''}${money}`,
      color: RED,
      draggable: true,
      drawn: true,
    });
  }
  if (state.target !== null) {
    const p = pips(state.target);
    const rr = preview?.rewardRisk != null ? ` · ${preview.rewardRisk.toFixed(2)}R` : '';
    lines.push({
      key: 'ticket:target',
      kind: 'ticketTarget',
      price: state.target,
      label: `${side} TP${p !== null ? ` ${p.toFixed(1)}${short}` : ''}${rr}`,
      color: GREEN,
      draggable: true,
      drawn: true,
    });
  }
  return lines;
}

/** A dragged ticket line, applied to the ticket. */
export function moveTicketLine(
  state: TicketState,
  kind: TradeLine['kind'],
  price: number,
): TicketState {
  switch (kind) {
    case 'ticketEntry':
      return { ...state, atMarket: false, entry: price };
    case 'ticketStop':
      return { ...state, stop: price };
    case 'ticketTarget':
      return { ...state, target: price };
    default:
      return state;
  }
}
