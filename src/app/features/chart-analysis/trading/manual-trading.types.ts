/**
 * Trading from the chart (SP-I3 / SP-I4): the engine's manual-ticket contract (`POST trade-signal/preview`,
 * `POST trade-signal/manual`, engine `docs/api/manual-trading-api.md`). Kept here, not in the generated schema, until
 * the coordinator regenerates it.
 */

export type TicketMode = 'Paper' | 'Live';
export type TicketDirection = 'Buy' | 'Sell';
/** What an order at a price is: it waits on the better side of the market (limit) or beyond it (stop). */
export type PendingKind = 'Limit' | 'Stop';

/** The preview fields; the service adds submissionId only for a manual POST. Lots come from the risk profile. */
export interface ManualTradeRequest {
  tradingAccountId: number;
  symbol: string;
  direction: TicketDirection;
  /** Null = at market (the ask for a buy, the bid for a sell). */
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  mode: TicketMode;
  /** Gaps program (execution): a LIVE ticket's execution algorithm (absent = Direct, one order). */
  executionAlgorithm?: 'Direct' | 'TWAP' | 'VWAP' | 'Iceberg' | 'Adaptive';
  algoDurationSeconds?: number | null;
  algoSlices?: number | null;
  algoDisplayQuantity?: number | null;
  /**
   * The order type the person saw, sent with every LIVE order at a price. The engine picks the type from its own quote
   * and refuses the order when that is another one. An engine that does not know the field ignores it.
   */
  expectedEntryType?: PendingKind;
}

/** One check of a manual action. `blocking: false` = shown for information. */
export interface TradeGate {
  key: string;
  name: string;
  passed: boolean;
  blocking: boolean;
  detail: string;
}

export interface ManualTradeAccount {
  id: number;
  accountId: string;
  accountName: string;
  accountType: string;
  currency: string;
  equity: number;
  balance: number;
  riskProfileId: number | null;
  riskProfileName: string | null;
}

export interface ManualTradeAtr {
  value: number;
  pips: number;
  timeframe: string;
  period: number;
  minStopMultiple: number;
  /** The closest stop level the guard allows for this entry; null without an ATR. */
  minStopLevel: number | null;
  stopInAtr: number | null;
}

export interface ManualTradeSwap {
  swapLong: number;
  swapShort: number;
  unit: string;
  /** One lot, one night, this side, account currency (negative = charged); null when not convertible. */
  perLotPerNight: number | null;
  perNight: number | null;
  source: string;
}

export interface ManualTradeExposure {
  openPositions: number;
  openPositionsAfter: number;
  symbolNetLots: number;
  symbolNetLotsAfter: number;
  currencies: { currency: string; before: number; after: number }[];
}

/** The dry run of a ticket. */
export interface ManualTradePreview {
  canSubmit: boolean;
  refusedReason: string | null;
  mode: TicketMode;
  account: ManualTradeAccount;
  manualStrategyId: number | null;
  symbol: string;
  direction: TicketDirection;
  digits: number;
  pipSize: number;
  quote: { bid: number; ask: number; spreadPips: number; ageSeconds: number } | null;
  entry: number;
  entryAtMarket: boolean;
  stopLoss: number | null;
  takeProfit: number | null;
  stopPips: number | null;
  targetPips: number | null;
  rewardRisk: number | null;
  atr: ManualTradeAtr | null;
  lots: number | null;
  lotsAfterRiskCheck: number | null;
  pipValuePerLot: number | null;
  riskMoney: number | null;
  riskPctOfEquity: number | null;
  rewardMoney: number | null;
  swap: ManualTradeSwap | null;
  exposure: ManualTradeExposure | null;
  gates: TradeGate[];
  notes: string[];
}

/** What a submission did. */
export interface ManualTradeResult {
  mode: TicketMode;
  tradeSignalId: number | null;
  paperExecutionId: number | null;
  manualStrategyId: number;
  /** A replay returns the original ids without a stale dry run. */
  preview: ManualTradePreview | null;
  message: string;
}

/** `POST position/{id}/change-preview` — the confirm dialog of a stop / target move or a (partial) close (SP-I3). */
export interface PositionChangePreview {
  positionId: number;
  tradingAccountId: number;
  accountId: string;
  accountName: string;
  accountType: string;
  currency: string;
  symbol: string;
  isLong: boolean;
  openLots: number;
  entry: number;
  initialStop: number | null;
  currentStop: number | null;
  currentTarget: number | null;
  /** Bid for a long, ask for a short; null without a fresh quote. */
  triggerPrice: number | null;
  pipSize: number;
  pipValuePerLot: number | null;
  atr: ManualTradeAtr | null;
  newStop: number | null;
  stopDistancePips: number | null;
  stopDistanceAtr: number | null;
  pnlAtNewStop: number | null;
  rAtNewStop: number | null;
  newTarget: number | null;
  pnlAtNewTarget: number | null;
  rAtNewTarget: number | null;
  closeLots: number | null;
  closePnl: number | null;
  gates: TradeGate[];
  canApply: boolean;
  refusedReason: string | null;
}

/**
 * `POST order/{id}/move-preview` — the confirm dialog of moving a working order's entry (with its stop and target);
 * the same checks `move-entry` enforces (engine `OrderEntryMovePreviewDto`).
 */
export interface OrderEntryMovePreview {
  orderId: number;
  tradingAccountId: number;
  accountId: string;
  accountName: string;
  accountType: string;
  currency: string;
  symbol: string;
  isBuy: boolean;
  /** Limit, Stop or StopLimit. */
  orderKind: string;
  lots: number;
  currentPrice: number;
  currentStop: number | null;
  currentTarget: number | null;
  newPrice: number;
  newStop: number | null;
  newTarget: number | null;
  bid: number | null;
  ask: number | null;
  pipSize: number;
  pipValuePerLot: number | null;
  atr: ManualTradeAtr | null;
  /** From the price that would fill it (ask for a buy, bid for a sell). */
  distanceFromMarketPips: number | null;
  stopDistancePips: number | null;
  stopDistanceAtr: number | null;
  riskAtStop: number | null;
  rewardAtTarget: number | null;
  targetR: number | null;
  gates: TradeGate[];
  canApply: boolean;
  refusedReason: string | null;
  /** The refusing check's key (stopGuard, side, eaSafety, eaVersion, …); null when it can be applied. */
  refusedGate: string | null;
}

/** `GET position/command-status?correlationId=` — the EA command an operator action queued. */
export interface EaCommandStatus {
  commandId: number;
  commandType: string;
  symbol: string;
  targetTicket: number | null;
  acknowledged: boolean;
  /** True = applied; false = refused (or retries ran out); null = not acknowledged yet. */
  succeeded: boolean | null;
  result: string | null;
  retryCount: number;
  createdAt: string;
  acknowledgedAt: string | null;
}

// ── OCO pairs (C8, engine `POST|GET order/oco`, `DELETE order/oco/{id}`) ──────────────────────────────────────────

/** Where one leg stands, as the engine's reconciler sees it. */
export type OcoLegPhase =
  'SignalWorking' | 'OrderUnplaced' | 'OrderWorking' | 'Cancelling' | 'Filled' | 'Dead' | 'Unknown';

export type OcoStatus =
  | 'Active'
  | 'Triggered'
  | 'Completed'
  | 'Cancelling'
  | 'Cancelled'
  | 'BothFilled'
  | 'NeedsAttention';

export interface OcoLeg {
  leg: 1 | 2;
  tradeSignalId: number;
  orderId: number | null;
  direction: TicketDirection | string;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  phase: OcoLegPhase | string;
  detail: string;
}

export interface OcoGroup {
  id: number;
  tradingAccountId: number;
  symbol: string;
  status: OcoStatus | string;
  filledLeg: number | null;
  note: string | null;
  cancelRequested: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
  closedAtUtc: string | null;
  legs: OcoLeg[];
}

/** `POST order/oco`: two manual pending tickets (live) on one account. The service adds the `submissionId`. */
export interface OcoCreateRequest {
  accountId: number;
  legs: [ManualTradeRequest, ManualTradeRequest];
}

export interface OcoCreateResult {
  /** The id this answer belongs to. An engine that echoes it only calls a pair refused once no order of it is left. */
  submissionId?: string | null;
  /** Code `-206`: the signals of the pair not confirmed gone. */
  mayStillWorkSignalIds?: number[];
  group: OcoGroup | null;
  /** The refused leg (1 or 2); null when created. */
  refusedLeg: number | null;
  previews: ManualTradePreview[];
  message: string;
}
