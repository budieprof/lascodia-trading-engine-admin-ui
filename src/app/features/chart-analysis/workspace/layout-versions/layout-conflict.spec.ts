import { describe, expect, it } from 'vitest';

import type { ChartWorkspaceState } from '../workspace-state';
import {
  conflictDifferences,
  conflictHeadline,
  forkName,
  makeConflict,
  planResolution,
} from './layout-conflict';

const MINE: ChartWorkspaceState = {
  v: 3,
  symbol: 'EURUSD',
  resolution: '60',
  view: { barSpacing: 8, rightOffset: 0, paneHeights: [500] },
  panel: { width: 300, sidePane: 'news' },
  dock: { editorText: 'a\nb' },
};
const THEIRS: ChartWorkspaceState = {
  v: 3,
  symbol: 'GBPUSD',
  resolution: '60',
  view: { barSpacing: 8, rightOffset: 0, paneHeights: [900] },
  panel: { width: 500, sidePane: 'news' },
};

describe('layout conflict (C15)', () => {
  it('lists what differs in words and ignores device sizes', () => {
    const d = conflictDifferences(MINE, THEIRS);
    expect(d.map((x) => x.section)).toEqual(['symbol', 'editor']);
    expect(d[0]).toMatchObject({ mine: 'EURUSD', theirs: 'GBPUSD' });
    expect(d[1]).toMatchObject({ mine: 'Unsaved buffer, 2 lines', theirs: 'No unsaved buffer' });
  });

  it('says a section differs even when its summary reads the same', () => {
    const d = conflictDifferences(
      { v: 2, overlays: { showStructure: true } },
      { v: 2, overlays: { showStructure: false } },
    );
    expect(d).toEqual([
      expect.objectContaining({ section: 'overlays', mine: 'Layer switches (differs)' }),
    ]);
  });

  it('names the main and panel groups and sync switches in a link conflict', () => {
    const panel = { symbol: 'GBPUSD', resolution: '15' };
    const differences = conflictDifferences(
      { v: 3, link: 2, charts: [{ ...panel, link: 2 }], sync: { drawings: true } },
      { v: 3, link: 1, charts: [{ ...panel, link: 0 }] },
    );
    expect(differences).toEqual([
      {
        section: 'links',
        label: 'Chart links',
        mine: 'Chart 1 · Link 2, Chart 2 · Link 2. Sync crosshair, time range, drawings.',
        theirs: 'Chart 1 · Link 1, Chart 2 · Not linked. Sync crosshair, time range.',
      },
    ]);
  });

  it('notices fields this console cannot show', () => {
    const d = conflictDifferences(
      { v: 4, future: 1 } as ChartWorkspaceState,
      { v: 4, future: 2 } as ChartWorkspaceState,
    );
    expect(d.map((x) => x.section)).toEqual(['other']);
  });

  it('plans each choice so both sides are kept somewhere', () => {
    const c = makeConflict({
      layoutId: 3,
      name: 'Main',
      mine: MINE,
      theirs: THEIRS,
      theirsVersion: 9,
      theirsUpdatedAt: '2026-12-25T14:05:00Z',
    });
    const mine = planResolution(c, 'mine');
    expect(mine).toMatchObject({ kind: 'overwrite', layoutId: 3, expectedVersion: 9 });
    expect(mine.kind === 'overwrite' && mine.keepCopy).toEqual({
      state: THEIRS,
      reason: 'conflict-theirs',
    });
    expect(mine.state.view?.paneHeights).toBeUndefined();
    const theirs = planResolution(c, 'theirs');
    expect(theirs.kind === 'adopt' && theirs.keepCopy).toEqual({
      state: MINE,
      reason: 'conflict-mine',
    });
    const both = planResolution(c, 'both');
    expect(both).toMatchObject({ kind: 'fork', name: 'Main (this device)' });
    expect(both.state.panel).toEqual({ sidePane: 'news' });
  });

  it('names the fork within the engine’s limit and says when the other change was saved', () => {
    expect(forkName('x'.repeat(120))).toHaveLength(100);
    const c = makeConflict({
      layoutId: 1,
      name: 'Main',
      mine: MINE,
      theirs: THEIRS,
      theirsVersion: 2,
      theirsUpdatedAt: '2026-12-25T14:05:00Z',
    });
    expect(conflictHeadline(c)).toBe(
      'Layout “Main” was changed on another tab or device at 14:05 UTC',
    );
    expect(conflictHeadline({ ...c, theirsUpdatedAt: null })).toBe(
      'Layout “Main” was changed on another tab or device',
    );
  });
});
