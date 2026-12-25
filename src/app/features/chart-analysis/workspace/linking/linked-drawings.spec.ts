import { describe, expect, it } from 'vitest';

import { DEFAULT_STYLE, type Drawing } from '../../drawings/model';
import {
  DRAWING_SKIP_WORDS,
  drawingSkipReason,
  linkedDrawingEditable,
  linkedDrawings,
} from './linked-drawings';

const T = Date.parse('2026-12-24T10:00:00Z');
let n = 0;
const drawing = (over: Partial<Drawing> = {}): Drawing => ({
  id: `d${++n}`,
  kind: 'trend-line',
  symbol: 'EURUSD',
  resolution: '60',
  points: [
    { time: T, price: 1.1 },
    { time: T + 3_600_000, price: 1.2 },
  ],
  style: { ...DEFAULT_STYLE },
  locked: false,
  createdAt: T,
  ...over,
});
const target = { symbol: 'EURUSD', resolution: '240' };
const on = { enabled: true, sameGroup: true };

describe('drawingSkipReason', () => {
  it('lets a time-and-price drawing of the same instrument through at any interval', () => {
    expect(drawingSkipReason(drawing(), target)).toBeNull();
    expect(drawingSkipReason(drawing({ symbol: 'eurusd' }), target)).toBeNull();
  });

  it('keys instruments like the drawing store: a futures contract shares its root’s drawings', () => {
    expect(
      drawingSkipReason(drawing({ symbol: 'ESZ6' }), { symbol: 'ES1!', resolution: '60' }),
    ).toBeNull();
  });

  it('gives each incompatible drawing its reason', () => {
    expect(drawingSkipReason(drawing({ symbol: 'GBPUSD' }), target)).toBe('other-instrument');
    expect(drawingSkipReason(drawing({ kind: 'ruler' }), target)).toBe('transient');
    expect(drawingSkipReason(drawing({ kind: 'anchored-text' }), target)).toBe('screen-anchored');
    expect(drawingSkipReason(drawing({ pane: 'rsi-1' }), target)).toBe('study-pane');
    expect(drawingSkipReason(drawing({ kind: 'long-position' }), target)).toBe('trade-linked');
    expect(drawingSkipReason(drawing({ kind: 'short-position' }), target)).toBe('trade-linked');
    expect(drawingSkipReason(drawing({ visibleOn: ['60'] }), target)).toBe('not-on-interval');
  });

  it('has words for every reason', () => {
    for (const w of Object.values(DRAWING_SKIP_WORDS)) expect(w.length).toBeGreaterThan(10);
  });
});

describe('linkedDrawings', () => {
  it('shows the compatible drawings as the same objects, and lists the rest with reasons', () => {
    const a = drawing();
    const b = drawing({ kind: 'long-position' });
    const c = drawing({ symbol: 'GBPUSD' });
    const r = linkedDrawings([a, b, c], target, on);
    expect(r.shown).toEqual([a]);
    expect(r.shown[0]).toBe(a);
    expect(r.skipped).toEqual([
      { id: b.id, reason: 'trade-linked', words: DRAWING_SKIP_WORDS['trade-linked'] },
      { id: c.id, reason: 'other-instrument', words: DRAWING_SKIP_WORDS['other-instrument'] },
    ]);
    expect(r.summary).toBe('1 synchronised drawing (read only); 1 not shown here.');
  });

  it('never changes a drawing', () => {
    const a = drawing();
    const copy = JSON.parse(JSON.stringify(a));
    linkedDrawings([a], target, on);
    expect(a).toEqual(copy);
  });

  it('shows nothing when off, and says so', () => {
    const r = linkedDrawings([drawing()], target, { enabled: false, sameGroup: true });
    expect(r.shown).toEqual([]);
    expect(r.summary).toBe('Drawing sync is off for this link group.');
  });

  it('shows nothing and says nothing outside the link group', () => {
    expect(linkedDrawings([drawing()], target, { enabled: true, sameGroup: false })).toEqual({
      shown: [],
      skipped: [],
      summary: null,
    });
  });

  it('words the empty and the other-instrument cases', () => {
    expect(linkedDrawings([], target, on).summary).toBe('No drawings to synchronise.');
    expect(linkedDrawings([drawing({ symbol: 'GBPUSD' })], target, on).summary).toBe(
      'No synchronised drawings: they are on another instrument than EURUSD.',
    );
    expect(linkedDrawings([drawing(), drawing()], target, on).summary).toBe(
      '2 synchronised drawings (read only).',
    );
  });

  it('a synchronised drawing is never editable on the linked chart', () => {
    expect(linkedDrawingEditable()).toBe(false);
  });
});
