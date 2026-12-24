import { describe, expect, it } from 'vitest';
import type { Obstacle, PlacementRequest } from '../mark-model';
import { overlaps } from './grid';
import { placeLabels, type Placement } from './placement';

const pane = { width: 800, height: 500 };
const request = (id: string, changes: Partial<PlacementRequest> = {}): PlacementRequest => ({
  id,
  text: id,
  timeMs: 10,
  x: 400,
  y: 150,
  width: 104,
  height: 16,
  side: 'above',
  priority: 4,
  ...changes,
});

function verify({ placed, requiredOverflow }: Placement, obstacles: Obstacle[]) {
  expect(requiredOverflow).toEqual([]);
  for (const [i, { box, leader, icon, request: r }] of placed.entries()) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(pane.width);
    expect(box.y + box.height).toBeLessThanOrEqual(pane.height);
    if (r.priority <= 2) expect(icon).toBe(false);
    if (leader) expect(Math.hypot(r.x - leader.x, r.y - leader.y)).toBeLessThanOrEqual(24);
    for (const o of obstacles) expect(overlaps(box, o)).toBe(false);
    for (const other of placed.slice(i + 1)) expect(overlaps(box, other.box)).toBe(false);
  }
}

describe('placement', () => {
  it('places eight simultaneous fills deterministically, keeping priority over arrival order', () => {
    const inputs = Array.from({ length: 8 }, (_, i) =>
      request('strategy' + i, { priority: i === 7 ? 2 : 4 }),
    );
    const before = JSON.stringify(inputs);
    const result = placeLabels(pane, inputs, []);
    verify(result, []);
    expect(result.placed[0].request.id).toBe('strategy7');
    expect(result.placed[0].leader).toBeNull();
    expect(result.placed.length + result.overflow.length).toBe(8);
    expect(result).toEqual(placeLabels(pane, [...inputs].reverse(), []));
    expect(JSON.stringify(inputs)).toBe(before);
  });

  it.each(['left', 'right'] as const)(
    'keeps lines fixed and tags aligned on the %s axis',
    (side) => {
      const x = side === 'left' ? 0 : 800;
      const tags = [149, 150, 151, 485].map((y, i) =>
        request('line' + i, { side, x, y, priority: 1 }),
      );
      const result = placeLabels(pane, tags, []);
      verify(result, []);
      for (const row of result.placed) {
        expect(row.box.x).toBe(x === 0 ? 0 : x - row.box.width);
        expect(row.request.y).toBe(tags.find((t) => t.id === row.request.id)!.y);
      }
    },
  );

  it('reserves legend, Pine and axis space even beside a gap or partial candle', () => {
    const obstacles: Obstacle[] = [
      { kind: 'legend', x: 0, y: 0, width: 260, height: 80 },
      { kind: 'pine', x: 360, y: 130, width: 68, height: 20 },
      { kind: 'axis', x: 750, y: 0, width: 50, height: 50 },
    ];
    const requests = [
      request('wide', { x: 10, y: 82, width: 220, priority: 2 }),
      request('after gap', { timeMs: 90000000 }),
      request('partial', { x: 799, y: 60, width: 220, priority: 2 }),
    ];
    const solved = placeLabels(pane, requests, obstacles);
    verify(solved, obstacles);
    expect(solved.placed).toHaveLength(3);
    expect(solved.placed.every((p) => p.leader)).toBe(true);
  });

  it('exposes impossible cases and never silently downgrades a required label', () => {
    const block: Obstacle = { kind: 'pine', x: -100000, y: 0, width: 200000, height: 500 };
    const solved = placeLabels(
      pane,
      [request('selected', { priority: 2 }), request('old')],
      [block],
    );
    expect(solved.placed).toHaveLength(0);
    expect(solved.requiredOverflow.map((r) => r.id)).toEqual(['selected']);
    expect(solved.overflow.map((r) => r.id)).toEqual(['old']);
    expect(placeLabels({ width: 0, height: 0 }, [], []).placed).toEqual([]);
    const icon = placeLabels(pane, [request('huge', { width: 900 })], []);
    expect(icon.placed[0].icon).toBe(true);
  });
});

it('packs fractional prices beside a stop and retains readable text next to Pine', () => {
  const fixed: Obstacle = { kind: 'pine', x: 620, y: 105, width: 60, height: 36 };
  const tags = [150, 181.25, 153, 149.5].map((y, i) =>
    request('tag' + i, {
      priority: 1,
      side: 'right',
      x: 794,
      y,
      width: 200,
      compact: { text: 'EXT 1.14849', width: 89 },
    }),
  );
  const result = placeLabels(pane, tags, [fixed]);
  verify(result, [fixed]);
  expect(result.placed).toHaveLength(4);
  expect(result.placed[3].request.text).toBe('EXT 1.14849');
  expect(result.placed[3].request.y).toBe(149.5);
  expect(result).toEqual(placeLabels(pane, tags.reverse(), [fixed]));
});

it('reserves the inspector after required text and before optional marks', () => {
  const box = { x: 260, y: 100, width: 200, height: 200 };
  const result = placeLabels(
    pane,
    [
      request('old'),
      request('selected', { priority: 2, x: 160 }),
      request('entry', { priority: 1, side: 'right', x: 794 }),
    ],
    [],
    (required) => {
      expect(required.map((row) => row.request.id)).toEqual(['entry', 'selected']);
      return box;
    },
  );
  expect(result.inspector).toEqual(box);
  verify(result, [{ ...box, kind: 'inspector' }]);
});
