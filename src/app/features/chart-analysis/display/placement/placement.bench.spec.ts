import { expect, it } from 'vitest';
import { DisplayFrame, type FrameViewport } from '../display-frame';
import { chartRecords } from '../inspector/chart-records';
import { OverlayRenderer } from '../../overlays/overlay-renderer';
import { exposureSummary } from '../exposure/exposure-model';
import {
  DENSE_EXTERNAL,
  DENSE_NOW,
  DENSE_ORDER,
  DENSE_PAPER,
  DENSE_POSITION,
  DENSE_SYMBOL,
} from '../../overlays/__fixtures__/eurusd-h1-dense';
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

it('reports the quote-only price column, exposure summary and autoscale budgets', () => {
  const frame = new DisplayFrame();
  const records = chartRecords({
    symbol: DENSE_SYMBOL,
    paper: DENSE_PAPER,
    closed: [],
    timeline: null,
    replay: null,
    inScope: () => true,
    currencyOf: () => 'USD',
    units: { distanceUnit: 0.0001, distanceLabel: 'pips', quantityDecimals: 2 },
  });
  const marks = [...records.values()].map((r) => r.mark);
  frame.setRecords(marks);
  let projections = 0;
  const view: FrameViewport = {
    width: 1440,
    height: 900,
    from: 260,
    to: 400,
    referenceY: [300, 350],
    head: 399,
    barSpacing: 8,
    pixelRatio: 2,
    obstacles: [],
    obstacleRevision: 1,
    project: (mark) => {
      projections++;
      const i = marks.indexOf(mark);
      return { x: 50 + i * 8, y: 200 + (i % 27) * 12, index: 278 + i };
    },
    measure: (text) => ({ text, width: Math.min(text.length * 6, 220) }),
  };
  const tags = [300, 316, 330, 360, 390].map((y, i): PlacementRequest => ({
    id: 'tag' + i,
    priority: 1,
    side: 'right',
    x: 1434,
    y,
    width: 180,
    height: 16,
    text: 'ACCT',
    timeMs: i,
  }));
  frame.setPriceTags(tags);
  frame.placed(view);
  const renderer = new OverlayRenderer(
    () => null,
    () => 5,
  );
  renderer.setOverlays(
    Array.from({ length: 600 }, (_, i) => ({
      price: 1.1 + i / 10000,
      kind: 'entry',
      source: i % 3 === 0 ? 'paper' : 'account',
      label: 'Entry',
      color: '#345',
    })),
  );
  renderer.setFitMode('orders');
  const measure = (run: (i: number) => unknown) => {
    const samples: number[] = [];
    for (let i = 0; i < 250; i++) {
      const start = performance.now();
      const result = run(i);
      if (i >= 50) samples.push(performance.now() - start);
      expect(result).toBeTruthy();
    }
    return samples.sort((a, b) => a - b)[189];
  };
  const fast = measure((i) => {
    frame.setPriceTags(tags.map((tag) => ({ ...tag, y: tag.y + (i % 7) })));
    return frame.placed(view).requiredOverflow.length === 0;
  });
  expect(projections).toBe(120);
  const summary = measure((i) =>
    exposureSummary({
      symbol: DENSE_SYMBOL,
      accountIds: [71],
      nowMs: DENSE_NOW + i,
      accounts: { kind: 'ready', rows: [{ id: 71, externalExposure: DENSE_EXTERNAL }] },
      positions: { kind: 'ready', rows: [DENSE_POSITION] },
      orders: { kind: 'ready', rows: [DENSE_ORDER] },
      tradesVisible: true,
      showPositions: true,
      showOrders: true,
    }),
  );
  const autoscale = measure(() => renderer.autoscaleInfo());
  console.log('Quote, exposure and autoscale p95 (ms)', { fast, summary, autoscale });
  expect(fast).toBeLessThanOrEqual(0.5);
  expect(summary).toBeLessThanOrEqual(1);
  expect(autoscale).toBeLessThanOrEqual(0.3);
});
