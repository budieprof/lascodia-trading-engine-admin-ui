import { describe, expect, it } from 'vitest';
import { EURUSD_H1 } from '../overlays/__fixtures__/eurusd-h1';
import { DENSE_POSITION, DENSE_EXTERNAL } from '../overlays/__fixtures__/eurusd-h1-dense';
import { rangeFor, FIT_CHOICES } from './scale-fit';

describe('fit contributions in true prices', () => {
  const visible = EURUSD_H1.slice(320);
  const extremes = visible.flatMap((bar) => [bar[2], bar[3]]);
  const base = extremes[0];
  const transforms = {
    normal: (p: number) => p,
    log: Math.log,
    percent: (p: number) => (p / base - 1) * 100,
    indexed: (p: number) => (p / base) * 100,
    inverted: (p: number) => -p,
  };
  it.each(Object.entries(transforms))(
    'covers every visible high and low on %s, with no extra extent',
    (_, project) => {
      for (const { id } of FIT_CHOICES) {
        const range = rangeFor(id, 'candles', extremes)!;
        const projected = [project(range.minValue), project(range.maxValue)];
        const all = extremes.map(project);
        expect(Math.min(...projected)).toBe(Math.min(...all));
        expect(Math.max(...projected)).toBe(Math.max(...all));
        expect(
          all.filter((n) => n < Math.min(...projected) || n > Math.max(...projected)),
        ).toHaveLength(0);
        expect(rangeFor(id, 'independent', [-50, 50])).toEqual({ minValue: -50, maxValue: 50 });
        for (const layer of ['study', 'paper', 'history', 'script'] as const) {
          expect(rangeFor(id, layer, [1, 3])).toEqual(
            id === 'all' ? { minValue: 1, maxValue: 3 } : null,
          );
        }
        const active = [DENSE_POSITION.stopLoss, DENSE_POSITION.takeProfit];
        expect(rangeFor(id, 'account', active)).toEqual(
          id === 'candles' ? null : { minValue: active[0], maxValue: active[1] },
        );
        const ext = DENSE_EXTERNAL.positions[0].entryPrice;
        expect(rangeFor(id, 'external', [ext])).toEqual(
          id === 'candles' ? null : { minValue: ext, maxValue: ext },
        );
      }
    },
  );

  it('ignores non-finite samples and never invents a zero range', () => {
    expect(rangeFor('all', 'candles', [])).toBeNull();
    expect(rangeFor('all', 'script', [NaN, Infinity])).toBeNull();
    expect(rangeFor('orders', 'account', Float64Array.of(10, NaN, 20))).toEqual({
      minValue: 10,
      maxValue: 20,
    });
  });
});
