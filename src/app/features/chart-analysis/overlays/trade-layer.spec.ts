import { describe, expect, it } from 'vitest';
import type { OrderDto } from '@core/api/api.types';
import type { PaperChartTradeDto } from '@core/services/paper-trading.service';
import { DENSE_EXTERNAL, DENSE_ORDER, DENSE_PAPER } from './__fixtures__/eurusd-h1-dense';
import { shortDistanceLabel } from '../datafeed/instrument-facts';
import {
  closedTradeMarkers,
  externalLines,
  readableTradeLines,
  concernsSymbol,
  orderLines,
  paperTradeLines,
  paperTradeLinks,
  paperTradeMarkers,
  pnlText,
  positionLines,
  positionPnl,
  type ChartPosition,
} from './trade-layer';

const PIP = 0.0001;
const FX_UNITS = { distanceUnit: PIP, distanceLabel: 'pips', quantityDecimals: 2 };

const position = (over: Partial<ChartPosition> = {}): ChartPosition =>
  ({
    id: 1,
    tradingAccountId: 17,
    symbol: 'EURUSD',
    direction: 'Long',
    openLots: 0.5,
    tradedLots: 0.5,
    pnlUnreconciledAt: null,
    averageEntryPrice: 1.09,
    currentPrice: 1.091,
    unrealizedPnL: 50,
    realizedPnL: 0,
    stopLoss: 1.0895,
    takeProfit: 1.092,
    status: 'Open',
    isPaper: false,
    trailingStopLevel: null,
    brokerPositionId: null,
    openedAt: '2026-10-08T10:15:00Z',
    closedAt: null,
    signalGeneratedAt: null,
    originalStopLoss: null,
    bumpedAt: null,
    bumpedSpread: null,
    bumpedSlSnapshot: null,
    bumpReason: null,
    initialStopLoss: 1.088,
    closePrice: null,
    ...over,
  }) as ChartPosition;

const inScope = (id: number | null | undefined) => id === 17;

describe('positionPnl — live P&L in pips, R and money (CC-I3)', () => {
  it('reads a long at the bid, R against the stop it opened with, money scaled from the engine', () => {
    const pnl = positionPnl(position(), { bid: 1.0915, ask: 1.0916 }, PIP);
    expect(pnl.pips).toBeCloseTo(15, 9);
    expect(pnl.r).toBeCloseTo(0.75, 9); // 15 pips over a 20-pip opening risk
    expect(pnl.money).toBeCloseTo(75, 9); // the engine read 50 at +10 pips
  });

  it('reads a short at the ask: the spread is a cost, not a gift', () => {
    const short = position({
      direction: 'Short',
      averageEntryPrice: 1.09,
      initialStopLoss: 1.092,
      currentPrice: 1.089,
      unrealizedPnL: 50,
    });
    const pnl = positionPnl(short, { bid: 1.089, ask: 1.0892 }, PIP);
    expect(pnl.pips).toBeCloseTo(8, 9);
    expect(pnl.r).toBeCloseTo(0.4, 9);
  });

  it('has no R without an opening stop and no money from a reading at the entry', () => {
    const p = position({ initialStopLoss: null, currentPrice: 1.09, unrealizedPnL: 0 });
    const pnl = positionPnl(p, { bid: 1.091, ask: null }, PIP);
    expect(pnl.r).toBeNull();
    expect(pnl.money).toBeNull();
  });

  it('prints pips, R and money with signs', () => {
    expect(pnlText({ pips: -3.24, r: -0.16, money: -16.2 }, 'USD', 'pips')).toBe(
      '−3.2 pips · −0.16R · ≈ −16.20 USD',
    );
    expect(pnlText({ pips: 15, r: null, money: null }, null, 'pips')).toBe('+15.0 pips');
  });
});

describe('positionLines / orderLines — the lines of this symbol and account only (CC-09, CC-10)', () => {
  it('labels a long LONG — the old page read Long/Short as Buy/Sell and labelled every position SHORT', () => {
    const lines = positionLines([position()], 'EURUSD', inScope, null, FX_UNITS, () => 'USD');
    expect(lines.map((l) => [l.kind, l.label])).toEqual([
      ['entry', 'LONG 0.50'],
      ['stop', 'SL'],
      ['target', 'TP'],
    ]);
    expect(lines[0].color).toBe('#26A69A');
  });

  it('drops another symbol and another account, marks paper, carries the live P&L', () => {
    const lines = positionLines(
      [
        position({ symbol: 'GBPUSD' }),
        position({ tradingAccountId: 99 }),
        position({ isPaper: true }),
      ],
      'EURUSD',
      inScope,
      { bid: 1.0915, ask: 1.0916 },
      FX_UNITS,
      () => 'USD',
    );
    const entries = lines.filter((l) => l.kind === 'entry');
    expect(entries).toHaveLength(1);
    expect(entries[0].label).toBe('PAPER LONG 0.50');
    expect(entries[0].pnl).toBe('+15.0 pips · +0.75R · ≈ +75.00 USD');
    expect(entries[0].pnlUp).toBe(true);
  });

  it('says beside the P&L, and nowhere else, that its price is old', () => {
    const lines = (note?: string | null) =>
      positionLines(
        [position()],
        'EURUSD',
        inScope,
        { bid: 1.0915, ask: 1.0916 },
        FX_UNITS,
        () => 'USD',
        note,
      );
    const plain = lines();
    expect(lines(null)).toEqual(plain);
    const noted = lines('price over 10 s old');
    expect(noted[0].pnl).toBe(`${plain[0].pnl} · price over 10 s old`);
    expect(noted.slice(1)).toEqual(plain.slice(1));
    const readable = readableTradeLines({
      symbol: 'EURUSD',
      positions: [position()],
      orders: [],
      paper: [],
      external: [],
      inScope,
      quote: { bid: 1.0915, ask: 1.0916 },
      quoteNote: 'price over 10 s old',
      units: FX_UNITS,
      currencyOf: () => 'USD',
    });
    expect(readable[0].pnl).toBe(noted[0].pnl);
  });

  it('draws only working orders', () => {
    const order = (status: string): OrderDto =>
      ({
        id: 1,
        tradingAccountId: 17,
        symbol: 'EURUSD',
        orderType: 'Buy',
        executionType: 'Limit',
        quantity: 0.2,
        price: 1.085,
        stopLoss: 1.083,
        takeProfit: null,
        status,
      }) as unknown as OrderDto;
    const lines = orderLines(
      [order('Pending'), order('Filled'), order('Cancelled')],
      'EURUSD',
      inScope,
    );
    expect(lines.map((l) => l.label)).toEqual(['LIMIT BUY 0.2', 'O·SL']);
  });
});

describe('closedTradeMarkers — fills of closed trades, paper apart (CC-I3)', () => {
  it('marks the entry and the exit with its result in pips', () => {
    const closed = position({
      status: 'Closed',
      closedAt: '2026-10-08T14:40:00Z',
      closePrice: 1.0912,
      realizedPnL: 60,
    });
    const [entry, exit] = closedTradeMarkers([closed], 'EURUSD', inScope, FX_UNITS);
    expect(entry).toMatchObject({
      time: Date.parse('2026-10-08T10:15:00Z'),
      position: 'belowBar',
      shape: 'arrowUp',
      text: 'Buy 1.09',
    });
    expect(exit).toMatchObject({
      time: Date.parse('2026-10-08T14:40:00Z'),
      position: 'aboveBar',
      color: '#26A69A',
      text: 'exit +12.0p',
    });
  });

  it('paints paper trades purple and says so; an unknown close price leaves the pips out', () => {
    const paper = position({ isPaper: true, closedAt: '2026-10-08T14:40:00Z', closePrice: null });
    const [entry, exit] = closedTradeMarkers([paper], 'EURUSD', inScope, FX_UNITS);
    expect(entry.color).toBe('#7E57C2');
    expect(entry.text).toBe('paper Buy 1.09');
    expect(exit.text).toBe('paper exit');
  });
});

describe('concernsSymbol', () => {
  it('keeps events of this symbol and events that name none', () => {
    expect(concernsSymbol({ symbol: 'eurusd' }, 'EURUSD')).toBe(true);
    expect(concernsSymbol({ symbol: 'GBPUSD' }, 'EURUSD')).toBe(false);
    expect(concernsSymbol({ positionId: 3 }, 'EURUSD')).toBe(true);
    expect(concernsSymbol(null, 'EURUSD')).toBe(true);
  });
});

describe("trade layer in the instrument's units (UI02)", () => {
  it('a BTC position: a points label and 3-decimal coins', () => {
    const lines = positionLines(
      [
        position({
          symbol: 'BTC-USD',
          averageEntryPrice: 60_000,
          openLots: 0.015,
          currentPrice: null,
        }),
      ],
      'BTC-USD',
      inScope,
      { bid: 60_100, ask: 60_101 },
      { distanceUnit: 0.01, distanceLabel: 'points', quantityDecimals: 3 },
      () => 'USD',
    );
    const entry = lines.find((l) => l.kind === 'entry')!;
    expect(entry.label).toBe('LONG 0.015');
    expect(entry.pnl).toMatch(/^\+10000\.0 points/);
  });
});

describe('paper trades on the chart (2026-12-03)', () => {
  const fx = { distanceUnit: 0.0001, distanceLabel: 'pips' };
  const base: PaperChartTradeDto = {
    id: 136,
    strategyId: 1232,
    strategyName: 'Range scalp EURUSD',
    symbol: 'EURUSD',
    direction: 'Sell',
    status: 'Closed',
    lotSize: 0.86,
    entryPrice: 1.08263,
    entryAt: '2026-12-03T09:53:21Z',
    stopLoss: 1.08323,
    takeProfit: 1.0813,
    closedAt: '2026-12-03T09:58:35Z',
    exitPrice: 1.08325,
    exitReason: 'StopLoss',
    netPnl: -59.34,
    pipSize: 0.0001,
    isSynthetic: false,
  };

  it('marks a closed paper trade at its entry and exit, with the strategy, result and reason', () => {
    const [entry, exit] = paperTradeMarkers([base], 'EURUSD', fx);
    expect(entry.text).toBe('paper #1232 Sell 1.08263');
    expect(entry.position).toBe('aboveBar');
    expect(entry.time).toBe(Date.parse(base.entryAt));
    expect(exit.text).toBe(`paper #1232 exit −6.2${shortDistanceLabel('pips')} (stop)`);
    expect(exit.color).toBe('#EF5350');
    // Pinned to the prices, not the candle's high / low: the sell's arrow sits above its fill, the exit on its price.
    expect([entry.position, entry.price]).toEqual(['aboveBar', 1.08263]);
    expect([exit.position, exit.price]).toEqual(['belowBar', 1.08325]);
  });

  it('links a closed paper trade from its entry to its exit, red for a loss', () => {
    expect(
      paperTradeLinks(
        [base, { ...base, id: 2, status: 'Open', closedAt: null, exitPrice: null }],
        'EURUSD',
      ),
    ).toEqual([
      {
        fromTime: Date.parse(base.entryAt),
        fromPrice: 1.08263,
        toTime: Date.parse(base.closedAt!),
        toPrice: 1.08325,
        color: '#EF5350',
      },
    ]);
    const win = { ...base, exitPrice: 1.0813 };
    expect(paperTradeLinks([win], 'EURUSD')[0].color).toBe('#26A69A');
  });

  it('draws only open paper trades as lines, and never another symbol or a synthetic row', () => {
    const open = {
      ...base,
      id: 137,
      status: 'Open',
      closedAt: null,
      exitPrice: null,
      exitReason: null,
    };
    const lines = paperTradeLines(
      [base, open, { ...open, id: 138, symbol: 'GBPUSD' }, { ...open, id: 139, isSynthetic: true }],
      'EURUSD',
      2,
    );
    expect(lines.map((l) => [l.kind, l.price, l.label])).toEqual([
      ['entry', 1.08263, 'PAPER #1232 SHORT 0.86'],
      ['stop', 1.08323, '#1232 SL'],
      ['target', 1.0813, '#1232 TP'],
    ]);
    expect(paperTradeMarkers([{ ...open, isSynthetic: true }], 'EURUSD', fx)).toEqual([]);
  });
});

describe('readability exposure lines', () => {
  const external = DENSE_EXTERNAL.positions.map((row) => ({
    accountId: 17,
    position: row,
    asOfMs: DENSE_EXTERNAL.asOfMs,
    stale: false,
  }));

  it('draws only the scoped external entries at their true prices with unreported protection', () => {
    const lines = externalLines(external, 'eurusd', inScope);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      price: external[0].position.entryPrice,
      kind: 'entry',
      style: 'external',
      overlayId: 'external:17:9002',
      label: 'EXT #9002 Sell 0.15 · protection not reported',
    });
    expect(lines[0].external).toBe(external[0]);
    expect(lines[0]).not.toHaveProperty('timeMs');
    expect(externalLines(external, 'EURUSD', () => false)).toEqual([]);
    expect(externalLines([{ ...external[0], stale: true }], 'EURUSD', inScope)[0].label).toContain(
      'stale',
    );
  });

  it('retains order and position prices, adds source words and calls out only a missing engine stop', () => {
    const p = position({ stopLoss: null });
    const order = { ...DENSE_ORDER, tradingAccountId: 17 } as OrderDto;
    const input = {
      positions: [p, position({ id: 2, isPaper: true })],
      orders: [order],
      symbol: 'EURUSD',
      inScope,
      paper: [{ ...DENSE_PAPER[0], status: 'Open', stopLoss: 1.145 }],
      external,
      quote: null,
      units: FX_UNITS,
      currencyOf: () => 'USD',
    };
    const lines = readableTradeLines(input);
    expect(lines.map((row) => row.label)).toEqual(
      expect.arrayContaining([
        'ACCT LONG 0.50 · NO STOP',
        'ACCT TP',
        'ACCT LIMIT BUY 0.1',
        'PAPER LONG 0.50',
        'PAPER SL',
        'PAPER TP',
        'PAPER #1208 SL',
      ]),
    );
    expect(lines.filter((line) => line.label.includes('NO STOP'))).toHaveLength(1);
    expect(lines.find((line) => line.overlayId === 'position:1:entry')?.price).toBe(
      p.averageEntryPrice,
    );
    expect(lines.find((line) => line.overlayId === 'order:44:order')?.price).toBe(order.price);
    expect(new Set(lines.map((line) => line.overlayId)).size).toBe(lines.length);
    expect(positionLines([p], 'EURUSD', inScope, null, FX_UNITS, () => 'USD')[0].label).toBe(
      'LONG 0.50',
    );
    expect(orderLines([order], 'EURUSD', inScope)[0].label).toBe('LIMIT BUY 0.1');
  });
});
