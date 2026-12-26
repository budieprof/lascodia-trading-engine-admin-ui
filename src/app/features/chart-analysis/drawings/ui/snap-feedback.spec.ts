import { describe, expect, it } from 'vitest';
import { angleSnap, ohlcSnap, snapLabel } from './snap-feedback';

const bar = { time: 1000, open: 1.1, high: 1.2, low: 1.0, close: 1.15 };

describe('ohlcSnap (C13)', () => {
  it('names the bar field the magnet moved the point onto', () => {
    expect(ohlcSnap({ time: 990, price: 1.19 }, { time: 1000, price: 1.2 }, bar)).toEqual({
      kind: 'ohlc',
      field: 'high',
      price: 1.2,
      time: 1000,
    });
    expect(ohlcSnap({ time: 1000, price: 1.14 }, { time: 1000, price: 1.15 }, bar)).toMatchObject({
      field: 'close',
    });
  });

  it('prefers the extreme when fields coincide', () => {
    const flat = { ...bar, open: 1.2 };
    expect(ohlcSnap({ time: 1000, price: 1.21 }, { time: 1000, price: 1.2 }, flat)).toMatchObject({
      field: 'high',
    });
  });

  it('no snap: no bar, nothing moved, or a price that is no bar field', () => {
    expect(ohlcSnap({ time: 1, price: 1.2 }, { time: 1000, price: 1.2 }, null)).toBeNull();
    expect(ohlcSnap({ time: 1000, price: 1.2 }, { time: 1000, price: 1.2 }, bar)).toBeNull();
    expect(ohlcSnap({ time: 1000, price: 1.3 }, { time: 1000, price: 1.31 }, bar)).toBeNull();
  });
});

describe('angleSnap (C13)', () => {
  it('reads the 45° step of a Shift-held segment, y down on screen', () => {
    expect(angleSnap({ x: 0, y: 0 }, { x: 10, y: 0 })).toEqual({ kind: 'angle', degrees: 0 });
    expect(angleSnap({ x: 0, y: 0 }, { x: 10, y: -10 })).toEqual({ kind: 'angle', degrees: 45 });
    expect(angleSnap({ x: 0, y: 0 }, { x: 0, y: 10 })).toEqual({ kind: 'angle', degrees: -90 });
    expect(angleSnap({ x: 0, y: 0 }, { x: -10, y: 0 })).toEqual({ kind: 'angle', degrees: 180 });
    expect(angleSnap({ x: 0, y: 0 }, { x: -10, y: 0.0001 })).toEqual({
      kind: 'angle',
      degrees: 180,
    });
    expect(angleSnap({ x: 5, y: 5 }, { x: 5, y: 5 })).toBeNull();
  });
});

describe('snapLabel', () => {
  it('says what was snapped to in words', () => {
    expect(snapLabel({ kind: 'ohlc', field: 'low', price: 1, time: 0 }, (p) => p.toFixed(5))).toBe(
      'Low 1.00000',
    );
    expect(snapLabel({ kind: 'angle', degrees: -45 })).toBe('-45°');
  });
});
