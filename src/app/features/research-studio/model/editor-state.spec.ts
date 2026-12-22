import { describe, expect, it, vi } from 'vitest';

import {
  canRedo,
  canUndo,
  rebase,
  record,
  redo,
  redoLabel,
  startHistory,
  undo,
  undoLabel,
  HISTORY_LIMIT,
} from './editor-history';
import {
  type KeyValueStore,
  clearRecovery,
  dropConflictCopy,
  keepConflictCopy,
  readConflictCopies,
  readRecovery,
  recoveryOffer,
  saveRecovery,
  draftKey,
  newTabId,
} from './draft-recovery';
import { StudyTabSync, type ChannelLike, isTabMessage } from './tab-sync';
import { PreviewSequencer, contentKey } from './preview-sequencer';

const S = (studyJson: string, featureSource = 'src', name = 'n') => ({
  studyJson,
  featureSource,
  name,
});

function memoryStore(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

describe('editor history', () => {
  it('undoes and redoes across editors', () => {
    let h = startHistory(S('a'), 0);
    h = record(h, S('b'), 'visual', 'Horizon 24 → 48', 10);
    h = record(h, S('b', 'src2'), 'pine', 'Edit program', 5000);
    expect(canUndo(h)).toBe(true);
    expect(undoLabel(h)).toBe('Edit program');
    h = undo(h);
    expect(h.present.snapshot).toEqual(S('b'));
    expect(redoLabel(h)).toBe('Edit program');
    h = redo(h);
    expect(h.present.snapshot).toEqual(S('b', 'src2'));
    expect(canRedo(h)).toBe(false);
  });

  it('coalesces a burst of typing into one step, never visual actions', () => {
    let h = startHistory(S('a'), 0);
    h = record(h, S('a1'), 'source', 'Edit document', 100);
    h = record(h, S('a12'), 'source', 'Edit document', 600);
    h = record(h, S('a123'), 'source', 'Edit document', 1200);
    expect(h.past).toHaveLength(1);
    h = record(h, S('x'), 'visual', 'v1', 1300);
    h = record(h, S('y'), 'visual', 'v2', 1301);
    expect(h.past).toHaveLength(3);
    expect(undo(undo(undo(h))).present.snapshot).toEqual(S('a'));
  });

  it('records nothing for an unchanged state, clears redo on a new edit, and is bounded', () => {
    let h = startHistory(S('a'), 0);
    expect(record(h, S('a'), 'visual', 'x', 1)).toBe(h);
    h = record(h, S('b'), 'visual', 'b', 1);
    h = undo(h);
    h = record(h, S('c'), 'visual', 'c', 2);
    expect(canRedo(h)).toBe(false);
    for (let i = 0; i < HISTORY_LIMIT + 50; i++) h = record(h, S(`v${i}`), 'visual', 'x', 10 + i);
    expect(h.past.length).toBe(HISTORY_LIMIT);
  });

  it('a reload after a save is one undoable step', () => {
    let h = startHistory(S('a'), 0);
    h = rebase(h, S('server'), 5);
    expect(undo(h).present.snapshot).toEqual(S('a'));
    expect(rebase(h, S('server'), 6)).toBe(h);
  });
});

describe('draft recovery', () => {
  const draft = {
    studyId: 4,
    baseDraftVersion: 3,
    savedAtUtc: '2026-12-15T10:00:00Z',
    tabId: 't1',
    ...S('{"x":1}'),
  };

  it('round-trips the authored content only, per study', () => {
    const store = memoryStore();
    expect(saveRecovery(store, draft)).toBe(true);
    expect(readRecovery(store, 4, Date.parse('2026-12-16T00:00:00Z'))).toMatchObject({
      studyJson: '{"x":1}',
      baseDraftVersion: 3,
    });
    expect(readRecovery(store, 5)).toBeNull();
    expect(Object.keys(JSON.parse(store.map.get(draftKey(4))!)).sort()).toEqual(
      [
        'baseDraftVersion',
        'featureSource',
        'name',
        'savedAtUtc',
        'studyId',
        'studyJson',
        'tabId',
        'v',
      ].sort(),
    );
    clearRecovery(store, 4);
    expect(readRecovery(store, 4)).toBeNull();
  });

  it('drops expired, corrupt and foreign entries', () => {
    const store = memoryStore();
    saveRecovery(store, draft);
    expect(readRecovery(store, 4, Date.parse('2027-02-01T00:00:00Z'))).toBeNull();
    store.setItem(draftKey(4), '{nope');
    expect(readRecovery(store, 4)).toBeNull();
    store.setItem(draftKey(4), JSON.stringify({ ...draft, v: 99 }));
    expect(readRecovery(store, 4)).toBeNull();
  });

  it('offers restore on the same base, a comparison when the server moved on, nothing when identical', () => {
    const local = { v: 1, ...draft };
    expect(recoveryOffer(local, { ...S('{"x":1}'), draftVersion: 3 })).toEqual({ kind: 'none' });
    expect(recoveryOffer(local, { ...S('{}'), draftVersion: 3 }).kind).toBe('restore');
    expect(recoveryOffer(local, { ...S('{}'), draftVersion: 5 })).toMatchObject({
      kind: 'conflict',
      serverDraftVersion: 5,
    });
    expect(recoveryOffer(null, { ...S('{}'), draftVersion: 1 })).toEqual({ kind: 'none' });
  });

  it('keeps conflict copies (newest first, bounded) until dropped', () => {
    const store = memoryStore();
    for (let i = 0; i < 12; i++)
      keepConflictCopy(store, {
        id: `c${i}`,
        studyId: 4,
        side: 'mine',
        draftVersion: i,
        keptAtUtc: '',
        note: '',
        ...S(`{"i":${i}}`),
      });
    const list = readConflictCopies(store, 4);
    expect(list).toHaveLength(10);
    expect(list[0].id).toBe('c11');
    expect(dropConflictCopy(store, 4, 'c11')[0].id).toBe('c10');
  });

  it('a throwing storage never breaks the editor', () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(saveRecovery(broken, draft)).toBe(false);
    expect(readRecovery(broken, 4)).toBeNull();
    expect(readConflictCopies(broken, 4)).toEqual([]);
    expect(newTabId(() => 0.5)).toMatch(/^tab-/);
  });
});

describe('tab sync', () => {
  function pair() {
    const listeners: ChannelLike[] = [];
    const factory = () => {
      const ch: ChannelLike = {
        onmessage: null,
        postMessage: (m) =>
          listeners
            .filter((x) => x !== ch)
            .forEach((x) => x.onmessage?.({ data: m } as MessageEvent)),
        close: () => undefined,
      };
      listeners.push(ch);
      return ch;
    };
    return factory;
  }

  it('tells the other tab of edits and saves, and counts peers', () => {
    const factory = pair();
    const a = vi.fn();
    const b = vi.fn();
    const ta = new StudyTabSync(1, 'A', a, factory, () => 1000);
    const tb = new StudyTabSync(1, 'B', b, factory, () => 1000);
    expect(a).toHaveBeenCalledWith(expect.objectContaining({ type: 'open', tabId: 'B' }), 1);
    expect(b).toHaveBeenCalledWith(expect.objectContaining({ type: 'here', tabId: 'A' }), 1);
    tb.saved(8);
    expect(a).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'saved', draftVersion: 8 }),
      1,
    );
    tb.close();
    expect(ta.peerCount()).toBe(0);
  });

  it('ignores its own and foreign messages, and works without BroadcastChannel', () => {
    const spy = vi.fn();
    const t = new StudyTabSync(1, 'A', spy, () => null);
    t.receive({ type: 'saved', tabId: 'A', studyId: 1, draftVersion: 2, at: 1 });
    t.receive({ type: 'saved', tabId: 'B', studyId: 2, draftVersion: 2, at: 1 });
    expect(spy).not.toHaveBeenCalled();
    expect(() => t.editing(1)).not.toThrow();
    expect(isTabMessage({ type: 'nope', tabId: 'x', studyId: 1, at: 1 }, 1)).toBe(false);
  });
});

describe('preview sequencing', () => {
  it('shows only the newest answer and drops late ones', () => {
    const s = new PreviewSequencer();
    const t1 = s.issue(3, 'k1');
    const t2 = s.issue(3, 'k2');
    expect(s.judge(t1, { sequence: t1.sequence, draftVersion: 3 })).toBe('superseded');
    expect(s.judge(t2, { sequence: t2.sequence, draftVersion: 3 })).toBe('accept');
    expect(s.current()).toBe(t2);
  });

  it('checks the engine echo (sequence and draft version) and tolerates an engine without it', () => {
    const s = new PreviewSequencer();
    const t = s.issue(3, 'k');
    expect(s.judge(t, { sequence: t.sequence + 1, draftVersion: 3 })).toBe('stale-sequence');
    const t2 = s.issue(3, 'k');
    expect(s.judge(t2, { sequence: t2.sequence, draftVersion: 2 })).toBe('stale-draft');
    const t3 = s.issue(3, 'k');
    expect(s.judge(t3, {})).toBe('accept');
  });

  it('draft recovery drops a preview the engine flags stale (an older draft than the saved one)', () => {
    const s = new PreviewSequencer();
    const t = s.issue(3, 'k');
    expect(
      s.judge(t, { sequence: t.sequence, draftVersion: 3, stale: true, currentDraftVersion: 5 }),
    ).toBe('stale-draft');
    expect(s.current()).toBeNull(); // nothing shown
    const t2 = s.issue(3, 'k');
    // the engine computed it while the saved draft was newer, even without the flag
    expect(s.judge(t2, { sequence: t2.sequence, draftVersion: 3, currentDraftVersion: 4 })).toBe(
      'stale-draft',
    );
    const t3 = s.issue(5, 'k');
    expect(
      s.judge(t3, { sequence: t3.sequence, draftVersion: 5, stale: false, currentDraftVersion: 5 }),
    ).toBe('accept');
  });

  it('invalidation drops everything in flight; staleness follows edits and versions', () => {
    const s = new PreviewSequencer();
    const t = s.issue(3, 'k');
    s.invalidate();
    expect(s.judge(t, { sequence: t.sequence, draftVersion: 3 })).toBe('superseded');
    const t2 = s.issue(3, 'k');
    s.judge(t2, {});
    expect(s.isStale(3, 'k')).toBe(false);
    expect(s.isStale(3, 'other')).toBe(true);
    expect(s.isStale(4, 'k')).toBe(true);
    s.clearShown();
    expect(s.current()).toBeNull();
    expect(contentKey('a', 'b')).toBe(contentKey('a', 'b'));
    expect(contentKey('a', 'b')).not.toBe(contentKey('ab', ''));
  });
});
