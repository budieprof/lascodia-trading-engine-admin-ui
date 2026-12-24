import { describe, expect, it } from 'vitest';
import {
  assertClusterMembership,
  clusterLabel,
  clusterMarks,
  type ProjectedMark,
} from './clusters';
import type { DisplayMark, SourceClass } from './mark-model';
import { DENSE_PAPER, DENSE_SHARED_IDS } from '../overlays/__fixtures__/eurusd-h1-dense';

function point(i: number, overrides: Partial<DisplayMark> = {}, x = 50, y = 100): ProjectedMark {
  return {
    x,
    y,
    height: 12,
    width: 10,
    mark: {
      id: 'fill:' + i,
      recordId: i,
      timeMs: 10000 + i,
      price: 1.1 + i / 100000,
      quantity: i / 100,
      quantityUnit: 'lots',
      open: false,
      side: 'buy',
      barSide: 'below',
      source: 'paper',
      sourceClass: 'paper',
      symbol: 'EURUSD',
      kind: 'entry',
      label: 'Buy',
      compact: '1.1',
      color: '#aaa',
      ...overrides,
    },
  };
}

describe('trade clusters', () => {
  const classes: SourceClass[] = ['broker', 'external', 'replay', 'paper', 'backtest', 'script'];
  it('partitions by execution class and bar side, even on exactly the same price', () => {
    const items = classes.flatMap((sourceClass, i) => [
      point(i, { sourceClass }),
      point(i + 10, { sourceClass, barSide: 'above' }),
    ]);
    expect(clusterMarks(items)).toHaveLength(12);
  });

  it('uses the first x, a strict gap and overlapping vertical intervals', () => {
    const items = [point(1), point(2, {}, 59, 111), point(3, {}, 60), point(4, {}, 61, 112)];
    expect(clusterMarks(items).map((c) => c.members.length)).toEqual([2, 1, 1]);
    expect(clusterMarks(items.map((p) => ({ ...p, width: 65 })))).toHaveLength(1);
    expect(clusterMarks([])).toEqual([]);
  });

  it('counts legs, prefers selection over newest, and preserves the raw 14 simultaneous fills', () => {
    const items = DENSE_PAPER.filter((t) => DENSE_SHARED_IDS.includes(t.id)).map((t) =>
      point(t.id, {
        timeMs: Date.parse(t.entryAt),
        price: t.entryPrice,
        quantity: t.lotSize,
        strategyId: t.strategyId,
      }),
    );
    expect(new Set(items.map((item) => item.mark.timeMs)).size).toBe(14);
    expect(new Set(items.map((item) => item.mark.price)).size).toBe(1);
    const [group] = clusterMarks(items);
    expect(group.primary.mark.recordId).toBe(7014);
    expect(group.members.map((p) => p.mark.recordId)).toEqual(DENSE_SHARED_IDS);
    const [pin] = clusterMarks(
      [...items, point(80, { kind: 'exit' }), point(81, { side: 'sell' })],
      'fill:7003',
    );
    expect(pin.primary.mark.recordId).toBe(7003);
    expect(clusterLabel(pin)).toBe('14▲ 1▼ 1●');
  });

  it('reconciles 2,000 seeded marks by identity, independent of input order', () => {
    let seed = 47;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const items = Array.from({ length: 2000 }, (_, i) =>
      point(
        i,
        {
          sourceClass: classes[i % classes.length],
          barSide: random() < 0.5 ? 'above' : 'below',
        },
        Math.floor(random() * 720),
        Math.floor(random() * 90),
      ),
    );
    const before = JSON.stringify(items);
    const groups = clusterMarks(items);
    assertClusterMembership(items, groups);
    expect(groups).toEqual(clusterMarks([...items].reverse()));
    for (const group of groups) {
      for (const item of group.members) {
        expect(item.mark.sourceClass).toBe(group.primary.mark.sourceClass);
        expect(item).toBe(items[Number(item.mark.recordId)]);
      }
    }
    expect(JSON.stringify(items)).toBe(before);
    expect(() => assertClusterMembership(items, groups.slice(1))).toThrow(/Missing/);
    expect(() => assertClusterMembership(items, [...groups, groups[0]])).toThrow(/Duplicate/);
  });
});
