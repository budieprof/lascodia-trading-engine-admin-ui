import { describe, expect, it, vi } from 'vitest';
import { paneObstacle, PaneObstacles } from './obstacles';

const pane = { x: 20, y: 30, width: 400, height: 300 };

describe('reserved rectangles', () => {
  it('clips left and right chips and ignores controls entirely outside', () => {
    expect(paneObstacle('axis', pane, { x: 0, y: 60, width: 30, height: 20 })).toEqual({
      kind: 'axis',
      x: 0,
      y: 30,
      width: 10,
      height: 20,
    });
    expect(paneObstacle('axis', pane, { x: 415, y: 60, width: 30, height: 20 })).toEqual({
      kind: 'axis',
      x: 395,
      y: 30,
      width: 5,
      height: 20,
    });
    expect(paneObstacle('controls', pane, { x: 0, y: 0, width: 50, height: 30 })).toBeNull();
  });
  it('notifies only on changes and disconnects when the pane closes', () => {
    const redraw = vi.fn(),
      disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect = disconnect;
      },
    );
    try {
      const host = { getBoundingClientRect: () => pane } as Element;
      const reservations = new PaneObstacles(host, redraw);
      reservations.watch('legend', host);
      reservations.measure();
      expect(redraw).toHaveBeenCalledOnce();
      expect(reservations.snapshot().obstacles).toHaveLength(1);
      reservations.unwatch(host);
      expect(reservations.snapshot()).toEqual({ obstacles: [], obstacleRevision: 2 });
      reservations.destroy();
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
