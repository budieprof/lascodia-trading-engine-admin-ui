import { describe, expect, it } from 'vitest';

import type { ChartWorkspaceState } from '../workspace-state';
import { resetPlan } from './layout-reset';

describe('safe layout reset (C15)', () => {
  it('keeps symbol, interval, version and the Pine buffer; clears the rest', () => {
    const current = {
      v: 3,
      symbol: 'EURUSD',
      resolution: '60',
      style: 'heikinashi',
      indicators: [{ defId: 'rsi' }],
      scripts: [{ name: 'x' }],
      charts: [{ symbol: 'GBPUSD', resolution: '15' }],
      display: { fit: 'all' },
      layerGroups: { v: 1, groups: { structure: { visible: false } } },
      dock: { editorOpen: true, editorKey: 'mine:1', editorText: 'strategy("x")' },
    } as unknown as ChartWorkspaceState;
    const { state, kept, cleared } = resetPlan(current);
    expect(state).toEqual({
      v: 3,
      symbol: 'EURUSD',
      resolution: '60',
      dock: { editorText: 'strategy("x")', editorKey: null, editorOpen: false },
    });
    expect(kept).toContain('The Pine editor’s unsaved text');
    expect(cleared).toEqual(
      expect.arrayContaining(['1 studies', '1 Pine scripts', '1 other charts']),
    );
  });

  it('a layout with nothing in it resets to the default chart', () => {
    expect(resetPlan({ v: 2 }).state).toEqual({ v: 2 });
  });

  it('never mutates the state it was given', () => {
    const current: ChartWorkspaceState = { v: 2, symbol: 'X', showVolume: true };
    const copy = JSON.parse(JSON.stringify(current));
    resetPlan(current);
    expect(current).toEqual(copy);
  });
});
