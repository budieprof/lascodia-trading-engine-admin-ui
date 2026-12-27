import { describe, expect, it } from 'vitest';
import { DENSE_EXTERNAL, DENSE_NOW } from '../../overlays/__fixtures__/eurusd-h1-dense';
import { overlaps } from '../placement/grid';
import {
  externalInspectorRow,
  inspectorBox,
  inspectorPage,
  inspectorScrollArea,
  type InspectorRecord,
} from './inspector-model';

const context = { nowMs: DENSE_NOW, zone: 'America/New_York', strategiesReadable: true };
const time = Date.parse('2026-03-08T06:59:59.123Z');
const trade: InspectorRecord = {
  mark: {
    id: 'entry:1',
    symbol: 'EURUSD',
    recordId: 1,
    source: 'paper',
    sourceClass: 'paper',
    kind: 'entry',
    timeMs: time,
    price: 1.14849,
    side: 'buy',
    barSide: 'below',
    quantity: 0.15,
    quantityUnit: 'lots',
    strategyId: 1208,
    strategyName: 'Plan A',
    open: false,
    color: '#090',
    label: 'Plan A #1208',
    compact: '1208',
  },
  exit: { timeMs: time + 1000, price: 1.14851 },
  pips: 0.2,
  pnl: 0,
  currency: 'USD',
  reason: 'Limit',
};
const records = new Map([[trade.mark.id, trade]]);
const field = (name: string) =>
  inspectorPage(['entry:1'], records, context).rows[0].fields.find((v) => v.name === name)?.value;

describe('inspector rows', () => {
  it('shows exact fill times on both clocks across DST and preserves recorded zero profit', () => {
    const [row] = inspectorPage(['entry:1'], records, context).rows;
    expect(row).toMatchObject({
      id: 'entry:1',
      badge: 'Paper',
      recordId: '1',
      strategyId: 1208,
    });
    expect(row.summary).toContain('buy 0.15 lots');
    expect(field('Strategy')).toBe('#1208 · Plan A');
    expect(field('Entry')).toBe(
      '1.14849 · 2026-03-08 06:59:59.123 UTC · 2026-03-08 01:59:59.123 America/New_York',
    );
    expect(field('Exit')).toContain('03:00:00.123 America/New_York');
    expect(field('Outcome')).toBe('0.2 pips · 0 USD');
    expect(field('Exit reason')).toBe('Limit');
  });

  it('orders a 60-member cluster by true time, paginates at 50 and loses no id', () => {
    const group = new Map<string, InspectorRecord>();
    for (let i = 59; i >= 0; i--) {
      const id = 'm' + i;
      group.set(id, { mark: { ...trade.mark, id, timeMs: time + i } });
    }
    const ids = [...group.keys(), 'm0', 'stale'];
    const first = inspectorPage(ids, group, context);
    const rest = inspectorPage(ids, group, context, 1);
    expect(first.total).toBe(60);
    expect(first.rows).toHaveLength(50);
    expect(rest.rows).toHaveLength(10);
    expect([...first.rows, ...rest.rows].map((r) => r.id)).toEqual(
      Array.from({ length: 60 }, (_, i) => 'm' + i),
    );
  });

  it('never leaks a strategy name, id or label without permission', () => {
    const page = inspectorPage(['entry:1'], records, { ...context, strategiesReadable: false });
    expect(JSON.stringify(page)).not.toMatch(/Plan A|1208/);
    expect(page.rows[0].fields).toContainEqual({
      name: 'Strategy',
      value: 'Hidden · needs strategies.read',
    });
  });

  it('offers the Tester detail reference without trading actions and cuts future exits, outcomes and detail', () => {
    const tester = { scriptKey: 'K', tradeIndex: 0 };
    const history = new Map([['entry:1', { ...trade, tester }]]);
    const [row] = inspectorPage(['entry:1'], history, context).rows;
    expect(row.tester).toEqual(tester);
    expect(Object.keys(row).sort()).toEqual([
      'badge',
      'fields',
      'id',
      'recordId',
      'strategyId',
      'summary',
      'tester',
    ]);
    const limited = inspectorPage(['entry:1'], history, { ...context, cutMs: time + 1000 });
    expect(limited.rows[0].tester).toBeUndefined();
    expect(limited.rows[0].fields.map((f) => f.name)).toEqual(['Strategy', 'Entry']);
    expect(inspectorPage(['entry:1'], history, { ...context, cutMs: time }).total).toBe(0);
  });

  it('labels a broker observation without inventing an execution time or protection', () => {
    const entry = {
      accountId: 71,
      position: DENSE_EXTERNAL.positions[0],
      asOfMs: DENSE_EXTERNAL.asOfMs,
      stale: true,
    };
    const row = externalInspectorRow(entry, context)!;
    expect(row.badge).toContain('not engine-managed');
    expect(row.recordId).toBe('9002');
    expect(Object.fromEntries(row.fields.map((f) => [f.name, f.value]))).toMatchObject({
      Account: '71',
      Ticket: '9002',
      Magic: '0',
      Entry: '1.14849',
      Protection: 'Not reported',
      Snapshot: expect.stringContaining('5 s ago · stale'),
    });
    expect(externalInspectorRow(entry, { ...context, cutMs: entry.asOfMs })).toBeNull();
  });

  it.each([
    {
      name: 'narrow column',
      pane: { width: 320, height: 225 },
      candle: { x: 256, y: 0, width: 8, height: 225 },
      tag: { x: 159, y: 113, width: 90, height: 18 },
      expected: { width: 248, height: 110 },
    },
    {
      name: 'shallow strip',
      pane: { width: 320, height: 144 },
      candle: { x: 0, y: 0, width: 0, height: 144 },
      tag: { x: 8, y: 45, width: 149, height: 14 },
      expected: { width: 160, height: 144 },
    },
  ])(
    'keeps room for the header and a scrollable row instead of a larger $name',
    ({ pane, candle, tag, expected }) => {
      const box = inspectorBox(pane, candle, { width: 324, height: 370 }, [tag])!;
      expect(box).toMatchObject(expected);
      expect(overlaps(candle, box)).toBe(false);
      expect(overlaps(tag, box)).toBe(false);
      expect(box.x + box.width).toBeLessThanOrEqual(pane.width);
      expect(box.y + box.height).toBeLessThanOrEqual(pane.height);
    },
  );

  it('keeps rows and pagination reachable as the available space shrinks', () => {
    expect(inspectorScrollArea({ width: 220, height: 180 })).toBe('rows');
    expect(inspectorScrollArea({ width: 219, height: 220 })).toBe('body');
    expect(inspectorScrollArea({ width: 320, height: 179 })).toBe('body');
    expect(inspectorScrollArea({ width: 160, height: 104 })).toBe('body');
    expect(inspectorScrollArea({ width: 159, height: 120 })).toBe('dialog');
    expect(inspectorScrollArea({ width: 260, height: 103 })).toBe('dialog');
  });

  it('flips and shrinks within the pane without covering a candle or either wick', () => {
    for (const x of [0, 109, 212]) {
      const candle = { x, y: 8, width: 8, height: 277 };
      const box = inspectorBox({ width: 220, height: 300 }, candle, { width: 260, height: 350 })!;
      expect(overlaps(candle, box)).toBe(false);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(220);
      expect(box.y + box.height).toBeLessThanOrEqual(300);
      expect(box.kind).toBe('inspector');
    }
  });
});

it('moves a pinned list clear of the selected label and right-edge account and external tags', () => {
  const candle = { x: 584.5, y: 110.5, width: 18, height: 100 };
  const required = [
    { x: 544, y: 160, width: 110, height: 16 },
    { x: 824, y: 40, width: 170, height: 16 },
    { x: 824, y: 56, width: 170, height: 16 },
  ];
  const box = inspectorBox(
    { width: 1000, height: 400 },
    candle,
    { width: 324, height: 370 },
    required,
  )!;
  expect(box.width).toBe(324);
  expect(box.height).toBe(370);
  for (const protectedArea of [candle, ...required])
    expect(overlaps(box, protectedArea)).toBe(false);
  expect(Number.isInteger(box.x)).toBe(true);
  expect(Number.isInteger(box.y)).toBe(true);
});
