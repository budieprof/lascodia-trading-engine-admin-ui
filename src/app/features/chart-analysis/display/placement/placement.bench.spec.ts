import { expect, it } from 'vitest';
import { DENSE_PAPER } from '../../overlays/__fixtures__/eurusd-h1-dense';
import type { Obstacle, PlacementRequest } from '../mark-model';
import { placeLabels } from './placement';

it('reports placement p95 at 1440×900 for 600 requests and 80 obstacles', () => {
  const pane = { width: 1440, height: 900 };
  const requests: PlacementRequest[] = Array.from({ length: 600 }, (_, i) => {
    const row = DENSE_PAPER[i % DENSE_PAPER.length];
    const timeMs = Date.parse(row.entryAt);
    return {
      id: 'paper:' + i,
      timeMs,
      priority: i === 0 ? 2 : 4,
      side: row.direction === 'Buy' ? 'below' : 'above',
      x: 60 + ((timeMs / 3600000) % 160) * 8,
      y: 100 + (row.entryPrice - 1.14) * 25000 + Math.floor(i / 60) * 25,
      width: 110,
      height: 16,
      text: row.strategyName ?? '',
    };
  });
  const obstacles: Obstacle[] = Array.from({ length: 80 }, (_, i) => ({
    kind: 'pine',
    x: (i * 67) % 1400,
    y: (i * 91) % 840,
    width: 48,
    height: 18,
  }));
  const samples: number[] = [];
  for (let i = 0; i < 120; i++) {
    const t = performance.now();
    const result = placeLabels(pane, requests, obstacles);
    if (i >= 20) samples.push(performance.now() - t);
    expect(result.requiredOverflow).toEqual([]);
    expect(result.placed.length + result.overflow.length).toBe(requests.length);
  }
  console.log('Placement p95 (ms)', samples.sort((a, b) => a - b)[94]);
});
