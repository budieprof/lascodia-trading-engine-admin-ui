import { expect, it } from 'vitest';
import { inspectorPage } from './inspector-model';
import { testerRecords, type TesterSource } from './tester-records';

const source = {
  key: 'mine:9',
  symbol: 'EURUSD',
  strategyId: 1208,
  strategy: {
    metrics: { currency: 'USD' },
    report: {
      trades: [
        {
          number: 7,
          direction: 'long',
          entryTime: 1111,
          entryPrice: 1.2,
          exitTime: 2456,
          exitPrice: 1.3,
          qty: 500,
          profit: 50,
          exitLeg: 'TakeProfit',
        },
        { number: 8, direction: 'short', entryTime: 2201, entryPrice: 1.4, isOpen: true, qty: 100 },
      ],
    },
  },
} as unknown as TesterSource;

it('only inspects hit trade numbers and keeps the report timestamps and values intact', () => {
  const original = JSON.stringify(source);
  const records = testerRecords(source, [7, 7, 99], 2000, 3000);
  expect(records.size).toBe(1);
  const [trade] = records.values();
  expect(trade.mark).toMatchObject({
    recordId: 7,
    timeMs: 2456,
    price: 1.3,
    kind: 'exit',
    quantity: 500,
  });
  expect(trade.entry).toEqual({ timeMs: 1111, price: 1.2 });
  const { rows } = inspectorPage([...records.keys()], records, {
    zone: 'UTC',
    nowMs: 3000,
    strategiesReadable: true,
    cutMs: 3000,
  });
  expect(rows[0]).toMatchObject({
    tester: { scriptKey: 'mine:9', tradeIndex: 7 },
    badge: 'Tester · backtest',
  });
  expect(rows[0].fields).toContainEqual({ name: 'Outcome', value: '50 USD' });
  expect(JSON.stringify(source)).toBe(original);
});
it('does not offer a future exit, future detail or invented result for an open fill', () => {
  expect(testerRecords(source, [7, 8], 1100, 2201).size).toBe(0);
  const records = testerRecords(source, [7, 8], 2200, 2456);
  expect([...records.values()].map((r) => r.mark.recordId)).toEqual([8]);
  expect([...records.values()][0].pnl).toBeUndefined();
});
