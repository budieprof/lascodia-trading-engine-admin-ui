import { afterEach, describe, expect, it, vi } from 'vitest';

import { appStorage } from '@core/storage/app-storage';
import { rememberDeviceSizes } from '../device-sizes';
import type { ChartWorkspaceState } from '../workspace-state';
import {
  MAX_BYTES,
  MAX_COPIES,
  SESSION_GAP_MS,
  describeVersion,
  dropVersion,
  forgetVersions,
  listVersions,
  previousVersion,
  rememberVersion,
  restorableState,
  versionsKey,
} from './previous-versions';

const A: ChartWorkspaceState = {
  v: 2,
  symbol: 'EURUSD',
  view: { barSpacing: 8, rightOffset: 0, paneHeights: [500, 120] },
  panel: { width: 300, sidePane: 'news' },
};
const B: ChartWorkspaceState = { v: 2, symbol: 'GBPUSD' };

describe('previous versions (C15)', () => {
  afterEach(() => localStorage.clear());

  it('keeps a copy without device sizes and lists newest first', () => {
    expect(rememberVersion(1, 4, A, 'reset', 1_000)).toBe(true);
    expect(rememberVersion(1, 5, B, 'restore', 2_000)).toBe(true);
    const list = listVersions(1);
    expect(list.map((c) => c.state.symbol)).toEqual(['GBPUSD', 'EURUSD']);
    expect(list[1].state.view).toEqual({ barSpacing: 8, rightOffset: 0 });
    expect(list[1].state.panel).toEqual({ sidePane: 'news' });
    expect(previousVersion(1)?.version).toBe(5);
  });

  it('restores with THIS device’s sizes for the layout', () => {
    rememberDeviceSizes(1, { v: 2, view: { barSpacing: 1, rightOffset: 0, paneHeights: [700] } });
    rememberVersion(1, 4, A, 'reset', 1_000);
    const s = restorableState(1, previousVersion(1)!);
    expect(s.view?.paneHeights).toEqual([700]);
  });

  it('keeps each layout’s copies apart: forgetting one leaves the others', () => {
    rememberVersion(1, 1, A, 'reset', 1);
    rememberVersion(2, 1, B, 'reset', 1);
    forgetVersions(1);
    expect(listVersions(1)).toEqual([]);
    expect(listVersions(2)).toHaveLength(1);
  });

  it('does not keep the same state twice, and caps the count', () => {
    rememberVersion(1, 1, A, 'reset', 1);
    rememberVersion(1, 2, A, 'restore', 2);
    expect(listVersions(1)).toHaveLength(1);
    expect(listVersions(1)[0].reason).toBe('restore');
    for (let i = 0; i < MAX_COPIES + 3; i++)
      rememberVersion(1, i, { v: 2, symbol: `S${i}` }, 'reset', 10 + i);
    expect(listVersions(1)).toHaveLength(MAX_COPIES);
  });

  it.each(['reset', 'restore'] as const)(
    'protects conflict copies at both limits during %s',
    (reason) => {
      for (let i = 0; i < MAX_COPIES; i++)
        expect(rememberVersion(1, i, { ...B, symbol: String(i) }, 'conflict-mine', i)).toBe(true);
      const full = listVersions(1);
      expect(rememberVersion(1, 6, A, reason)).toBe(false);
      expect(listVersions(1)).toEqual(full);
      const large = { v: 3, dock: { editorText: 'a'.repeat(MAX_BYTES / 2) } };
      expect(rememberVersion(2, 1, large, 'conflict-theirs')).toBe(true);
      const kept = listVersions(2);
      expect(rememberVersion(2, 2, { ...large, symbol: 'GBPUSD' }, reason)).toBe(false);
      expect(listVersions(2)).toEqual(kept);
    },
  );

  it('skips a session copy when one was kept recently', () => {
    expect(rememberVersion(1, 1, A, 'session', 1_000)).toBe(true);
    expect(rememberVersion(1, 2, B, 'session', 1_000 + SESSION_GAP_MS - 1)).toBe(false);
    expect(rememberVersion(1, 2, B, 'session', 1_000 + SESSION_GAP_MS)).toBe(true);
  });

  it('refuses a copy too large to keep, without dropping the older ones', () => {
    rememberVersion(1, 1, A, 'reset', 1);
    const huge: ChartWorkspaceState = { v: 2, dock: { editorText: 'x'.repeat(MAX_BYTES + 1) } };
    expect(rememberVersion(1, 2, huge, 'reset', 2)).toBe(false);
    expect(listVersions(1)).toHaveLength(1);
  });

  it('retains older versions when the state fits but its recovery metadata does not', () => {
    expect(rememberVersion(1, 1, A, 'reset', 1)).toBe(true);
    const before = listVersions(1);
    const state = { v: 3, dock: { editorText: '' } };
    state.dock.editorText = 'a'.repeat(MAX_BYTES - JSON.stringify(state).length);
    expect(JSON.stringify(state)).toHaveLength(MAX_BYTES);
    expect(rememberVersion(1, 2, state, 'conflict-mine', 2)).toBe(false);
    expect(listVersions(1)).toEqual(before);
  });

  it('reports a dropped storage write even when a different copy is already present', () => {
    expect(rememberVersion(1, 1, A, 'reset', 1)).toBe(true);
    const write = vi.spyOn(appStorage, 'setItem').mockReturnValueOnce(undefined);
    try {
      expect(rememberVersion(1, 2, B, 'conflict-theirs', 2)).toBe(false);
      expect(previousVersion(1)?.version).toBe(1);
    } finally {
      write.mockRestore();
    }
  });

  it('keeps nothing for an unsaved layout, and ignores corrupt storage', () => {
    expect(rememberVersion(null, 0, A, 'reset')).toBe(false);
    expect(previousVersion(null)).toBeNull();
    localStorage.setItem(versionsKey(3), '{bad');
    expect(listVersions(3)).toEqual([]);
    localStorage.setItem(
      versionsKey(3),
      JSON.stringify([{ keptAt: 1, version: 1, reason: 'reset', state: 'x' }]),
    );
    expect(listVersions(3)).toEqual([]);
  });

  it('drops one copy', () => {
    rememberVersion(1, 1, A, 'reset', 1);
    rememberVersion(1, 2, B, 'reset', 2);
    dropVersion(1, 2);
    expect(listVersions(1).map((c) => c.keptAt)).toEqual([1]);
  });

  it('describes a copy in words, in UTC', () => {
    const at = Date.UTC(2026, 11, 25, 14, 5);
    expect(describeVersion({ version: 7, keptAt: at, reason: 'reset', state: B })).toBe(
      'Kept 25 Dec 2026, 14:05 UTC (engine version 7) · before it was reset',
    );
    expect(
      describeVersion({ version: 0, keptAt: at, reason: 'conflict-mine', state: B }),
    ).toContain('never saved to the engine');
  });
});
