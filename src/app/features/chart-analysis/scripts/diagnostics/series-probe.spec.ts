import { describe, expect, it } from 'vitest';
import { linearProjection } from '@shared/pine-chart/lwc/projection';
import { scriptRenderModel } from '../script-model-cache';
import { run } from './diagnostics.fixtures';
import { showSeries } from './series-probe';

function fixture(visible = true) {
  const result = run({ values: [1, null, 3, 4, 5] });
  if (visible) result.run!.outputs!.plots[0].color = '#2962FFFF';
  const model = scriptRenderModel(result, 5)!;
  const p = linearProjection({ width: 300, height: 120, barSpacing: 60, x0: 20, from: 0, to: 4 });
  const rings: number[][] = [];
  const ctx = {
    save() {},
    restore() {},
    beginPath() {},
    stroke() {},
    arc: (x: number, y: number, r: number) => rings.push([x, y, r]),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, model, result, p, rings };
}

describe('Pine series inspection', () => {
  it('rings only visible real values of the selected series on its own scale, preserving the run', () => {
    const { ctx, model, result, p, rings } = fixture();
    const before = JSON.stringify([model, result]);
    showSeries(ctx, model, model.panes.main, p, 'plot:0');
    expect(rings).toEqual([]);
    showSeries(ctx, model, model.panes.script!, p, 'plot:0');
    expect(rings).toEqual([
      [20, 99, 6],
      [140, 97, 6],
      [200, 96, 6],
      [260, 95, 6],
    ]);
    expect(JSON.stringify([model, result])).toBe(before);
  });

  it('leaves an uncoloured plot invisible', () => {
    const { ctx, model, p, rings } = fixture(false);
    showSeries(ctx, model, model.panes.script!, p, 'plot:0');
    expect(rings).toEqual([]);
  });

  it('does not reveal a hidden series, a missing output or a value outside the pane', () => {
    const { ctx, model, p, rings } = fixture();
    const pane = model.panes.script!;
    showSeries(ctx, model, pane, { ...p, height: 50 }, 'plot:0');
    showSeries(ctx, model, pane, p, 'plot:7');
    const series = pane.series.map((s) => ({ ...s, display: { ...s.display, pane: false } }));
    showSeries(ctx, model, { ...pane, series }, p, 'plot:0');
    expect(rings).toEqual([]);
  });
});
