import type { PaperChartTradeDto } from '@core/services/paper-trading.service';
import type { ChartWorkspaceState } from '../../workspace/workspace-state';
import { EURUSD_H1 } from './eurusd-h1';

/** Recorded EURUSD bars. All account, strategy and trade identifiers below are synthetic. */
export const DENSE_NOW = EURUSD_H1[399][0] + 3_600_000;
export const DENSE_SYMBOL = 'EURUSD';
const at = (i: number, minutes = 0) => new Date(EURUSD_H1[i][0] + minutes * 60_000).toISOString();
export const DENSE_CANDLES = EURUSD_H1.map(([time, open, high, low, close, volume], i) => ({
  id: i + 1,
  symbol: DENSE_SYMBOL,
  timeframe: 'H1',
  timestamp: new Date(time).toISOString(),
  open,
  high,
  low,
  close,
  volume,
  isClosed: true,
  spreadPoints: 12,
}));

const strategies = ['Breakout', 'Reversal', 'Trend', 'Channel', 'Range', 'Momentum'];
/** Fourteen entries at the same price on one bar. Distinct original timestamps and
 * record ids make it possible to detect accidental deduplication or snapping. */
export const DENSE_SHARED_IDS = Array.from({ length: 14 }, (_, i) => 7001 + i);
export const DENSE_PAPER: PaperChartTradeDto[] = Array.from({ length: 60 }, (_, i) => {
  const shared = i < DENSE_SHARED_IDS.length;
  const entry = shared ? 376 : 278 + 2 * (i - DENSE_SHARED_IDS.length);
  const exit = shared ? 379 + i : entry + 4;
  const buy = shared || i % 2 === 0;
  const entryPrice = EURUSD_H1[entry][1];
  const exitPrice = EURUSD_H1[exit][4];
  const lots = (1 + (i % 4)) / 100;
  const move = (exitPrice - entryPrice) * (buy ? 1 : -1);
  return {
    id: 7001 + i,
    strategyId: 1208 + (i % 6),
    strategyName: strategies[i % 6],
    symbol: DENSE_SYMBOL,
    direction: buy ? 'Buy' : 'Sell',
    status: 'Closed',
    lotSize: lots,
    entryPrice,
    entryAt: at(entry, shared ? i : 0),
    exitPrice,
    closedAt: at(exit, 59),
    exitReason: move < 0 ? 'StopLoss' : 'TakeProfit',
    netPnl: Number((move * lots * 100_000).toFixed(2)),
    pipSize: 0.0001,
    isSynthetic: false,
  };
});

export const DENSE_POSITION = {
  id: 42,
  tradingAccountId: 71,
  brokerPositionId: '9001',
  symbol: DENSE_SYMBOL,
  direction: 'Long',
  status: 'Open',
  isPaper: false,
  openLots: 0.3,
  tradedLots: 0.3,
  averageEntryPrice: 1.14845,
  currentPrice: 1.14856,
  unrealizedPnL: 3.3,
  stopLoss: 1.1468,
  takeProfit: 1.16645,
  openedAt: at(371),
};
export const DENSE_ORDER = {
  id: 44,
  tradingAccountId: 71,
  symbol: DENSE_SYMBOL,
  status: 'Pending',
  isPaper: false,
  orderType: 'Buy',
  executionType: 'Limit',
  quantity: 0.1,
  price: 1.14832,
  createdAt: at(395),
};
export const DENSE_EXTERNAL = {
  asOfMs: DENSE_NOW - 5000,
  isStale: false,
  grossLots: 0.35,
  positions: [
    {
      ticket: 9002,
      identifier: 9002,
      magic: 0,
      symbol: DENSE_SYMBOL,
      side: 'Sell',
      volume: 0.15,
      entryPrice: 1.14849,
      currentPrice: 1.14868,
      profit: -2.85,
    },
    {
      ticket: 9003,
      identifier: 9003,
      magic: 172,
      symbol: 'GBPUSD',
      side: 'Buy',
      volume: 0.2,
      entryPrice: 1.332,
      currentPrice: 1.3325,
      profit: 10,
    },
  ],
};
export const DENSE_EVENTS = ['Inflation', 'Core inflation', 'Retail sales', 'Rate decision'].map(
  (title, i) => ({
    id: 801 + i,
    title,
    currency: i === 3 ? 'EUR' : 'USD',
    impact: 'High',
    scheduledAt: at(i === 3 ? 392 : 375, i * 5),
  }),
);

export const DENSE_LAYOUT: ChartWorkspaceState = {
  v: 2,
  symbol: DENSE_SYMBOL,
  resolution: '60',
  timezone: 'UTC',
  style: 'candles',
  panel: { watchlistOpen: false, sidePane: 'none' },
  dock: { testerOpen: false, editorOpen: false },
  view: { barSpacing: 8, rightOffset: 5, paneHeights: [] },
  overlays: {
    showOrders: true,
    showPositions: true,
    showClosedTrades: true,
    showEvents: true,
    showWatches: false,
    tradeLinesFit: false,
  },
  scripts: [
    {
      key: 'mine:101',
      name: 'H1 levels',
      source: 'mine',
      kind: 'indicator',
      values: {},
      pineSource: '//@version=6\nindicator("H1 levels", overlay=true)\nplot(high)',
    },
    {
      key: 'mine:102',
      name: 'Risk boxes',
      source: 'mine',
      kind: 'indicator',
      values: {},
      pineSource:
        '//@version=6\nindicator("Risk boxes", overlay=true)\nif bar_index == 360\n    box.new(360, 1.151, 371, 1.149)\n    label.new(360, 1.151, "Plan A")',
    },
  ],
};
