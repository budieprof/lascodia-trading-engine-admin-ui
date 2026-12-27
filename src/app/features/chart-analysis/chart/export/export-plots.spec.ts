import { describe, expect, it, vi } from 'vitest';
import type { PineRenderModel } from '@shared/pine-chart/render/render-model';
import { LIVE_CUT, cutAt } from '../../replay/cut/information-cut';
import { plottedFrame, visibleOutputs } from './export-plots';

describe('C40 · visible chart plots', () => {
  it('excludes hidden Pine plots and markers even if the data window still lists them, without changing Pine', () => {
    const rows = [
      { id: 1, display: { pane: true, dataWindow: true } },
      { id: 2, display: { pane: false, dataWindow: true } },
      { id: 3, display: { pane: true, dataWindow: false } },
    ];
    const pane = { series: rows, markers: rows };
    const model = { panes: { main: pane, script: pane } } as unknown as PineRenderModel;
    const before = JSON.stringify(model);
    const filtered = visibleOutputs(model);
    for (const p of [filtered.panes.main, filtered.panes.script]) {
      expect(p?.series).toEqual([rows[0]]);
      expect(p?.markers).toEqual([rows[0]]);
      expect(p?.series[0]).toBe(rows[0]);
    }
    expect(JSON.stringify(model)).toEqual(before);
    expect(
      visibleOutputs({ ...model, panes: { ...model.panes, script: null } }).panes.script,
    ).toBeNull();
  });
  const bars = [10, 20, 30, 40].map((time) => ({
    time,
    open: 2,
    high: 3,
    low: 1,
    close: 2.98,
    volume: 123,
  }));
  it.each(['png', 'copy'] as const)(
    'keeps %s inside the plotted UTC range and the exclusive replay head',
    (target) => {
      const values = vi.fn(() => []);
      expect(
        plottedFrame(target, cutAt(30, 'tick'), bars, { from: 0.6, to: 3.1 }, values)?.bars.map(
          (b) => b.time,
        ),
      ).toEqual([20]);
      expect(plottedFrame(target, LIVE_CUT, bars, { from: -3, to: -1 }, values)).toBeNull();
      expect(plottedFrame(target, LIVE_CUT, bars, null, values)).toBeNull();
      expect(values).not.toHaveBeenCalled();
    },
  );
  it('exports all known CSV bars at their original logical index, including those outside the viewport', () => {
    const values = vi.fn(() => []);
    expect(
      plottedFrame('csv', cutAt(40, 'bar'), bars, { from: 1, to: 2 }, values)?.bars.map(
        (b) => b.time,
      ),
    ).toEqual([10, 20, 30]);
    expect(values.mock.calls).toEqual([[0], [1], [2]]);
  });
});
