import { describe, expect, it } from 'vitest';
import { navigationTargets } from '../display/inspector/inspector-model';
import type { MarkHit } from '../display/trade-marks-primitive';
import type { DisplayMark } from '../display/mark-model';
import { TRADE_GRAB_TOLERANCE_PX } from '../trading/trade-lines';
import { displayHitAt, type DisplayHits } from './overlay-hits';
import type { LineHit } from './overlay-renderer';

const box = { x: 150, y: 110, width: 40, height: 16 };
const external: LineHit = {
  y: 100,
  box,
  line: {
    source: 'external',
    overlayId: 'external:7:12',
    kind: 'entry',
    price: 1.1,
    label: 'EXT',
    color: '#721',
  },
};
const managed: LineHit = {
  y: 100,
  box: { ...box, y: 92 },
  line: { ...external.line, source: 'account', overlayId: 'p:7', timeMs: 130 },
};
const hits: DisplayHits = { edges: [], marks: [], lines: [managed, external] };

function projected(id: string, timeMs: number) {
  const mark: DisplayMark = {
    id,
    timeMs,
    recordId: id,
    source: 'paper',
    sourceClass: 'paper',
    symbol: 'EURUSD',
    kind: 'entry',
    open: false,
    side: 'sell',
    barSide: 'above',
    price: 1.1,
    compact: 'S',
    label: 'Sell',
    color: '#123',
  };
  return { ...box, mark };
}

describe('display hits, separate from alert and order levels', () => {
  it('reserves the entire order grab band for a coincident external line, even in overflow', () => {
    for (const lines of [hits.lines, [{ ...external, box: undefined }, managed]]) {
      for (const offset of [-TRADE_GRAB_TOLERANCE_PX, 0, TRADE_GRAB_TOLERANCE_PX]) {
        expect(displayHitAt({ ...hits, lines }, 160, managed.y + offset)).toMatchObject({
          type: 'exposure',
          line: external.line,
        });
      }
    }
  });
  it('uses displaced label boxes, leaving the rest of a managed line to its existing handler', () => {
    expect(displayHitAt(hits, 165, 125)).toMatchObject({ line: external.line });
    expect(displayHitAt(hits, 70, 109)).toBeNull();
    expect(displayHitAt({ ...hits, lines: [managed] }, 70, 100)).toBeNull();
    expect(displayHitAt(hits, NaN, 100)).toBeNull();
  });
  it('retains exact mark and cluster references and steps by record time', () => {
    const a = projected('a', 170);
    const b = projected('b', 34);
    const c = projected('c', 82);
    const mark: MarkHit = {
      ...box,
      type: 'mark',
      cluster: { primary: a, members: [a], buys: 0, sells: 1, exits: 0 },
    };
    const cluster: MarkHit = {
      ...box,
      x: 45,
      type: 'cluster',
      cluster: { primary: c, members: [b, c], buys: 0, sells: 2, exits: 0 },
    };
    const all = { ...hits, marks: [mark, cluster] };
    expect(displayHitAt(all, 160, 119)).toBe(mark);
    expect(displayHitAt(all, 52, 119)).toBe(cluster);
    expect(navigationTargets(all).map((row) => row.id)).toEqual(['external:7:12', 'c', 'p:7', 'a']);
  });
});
