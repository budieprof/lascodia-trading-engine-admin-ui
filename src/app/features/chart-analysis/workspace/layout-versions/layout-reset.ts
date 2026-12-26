import type { ChartWorkspaceState } from '../workspace-state';

/**
 * C15 · a safe reset of ONE layout. The open layout goes back to the default chart but keeps its name, its symbol and
 * interval (a reset must not move the chart to another instrument) and the Pine editor's unsaved buffer (never thrown
 * away by a display action). Before it, the current state is kept as the layout's previous version
 * (`previous-versions.ts`), so "Restore previous version" undoes it.
 *
 * Other layouts are untouched: no other layout's state, previous versions, device sizes, staged display or mode
 * entry is read or written, and neither are study templates or the mode library.
 */
export interface ResetPlan {
  state: ChartWorkspaceState;
  kept: string[];
  cleared: string[];
}

export function resetPlan(current: ChartWorkspaceState): ResetPlan {
  const kept = [
    'Its name',
    'Symbol and interval',
    'Drawings (kept per symbol, outside the layout)',
  ];
  const cleared: string[] = [];
  const state: ChartWorkspaceState = {
    // A newer layout stays at its version: the reader keeps what it cannot show.
    v: current.v,
    ...(current.symbol !== undefined ? { symbol: current.symbol } : {}),
    ...(current.resolution !== undefined ? { resolution: current.resolution } : {}),
  };
  if (current.dock?.editorText) {
    state.dock = { editorText: current.dock.editorText, editorKey: null, editorOpen: false };
    kept.push('The Pine editor’s unsaved text');
  }
  if (current.indicators?.length) cleared.push(`${current.indicators.length} studies`);
  if (current.scripts?.length) cleared.push(`${current.scripts.length} Pine scripts`);
  if (current.charts?.length) cleared.push(`${current.charts.length} other charts`);
  if (current.compare?.length) cleared.push('Compare series');
  cleared.push('Chart style, scale and layer settings', 'Display preferences and layer groups');
  return { state, kept, cleared };
}
