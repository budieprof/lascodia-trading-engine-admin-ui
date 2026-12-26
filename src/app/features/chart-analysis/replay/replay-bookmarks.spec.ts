import { describe, expect, it } from 'vitest';
import {
  BOOKMARKS_KEY,
  MAX_BOOKMARKS,
  ReplayBookmarks,
  type BookmarkStorage,
} from './replay-bookmarks';

function memory(): BookmarkStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('ReplayBookmarks', () => {
  it('adds, lists in time order per symbol, renames and removes', () => {
    let now = 1_000;
    const store = memory();
    const b = new ReplayBookmarks(store, () => now++);
    b.add('EURUSD', 300, 'bar', '  London   open ');
    b.add('EURUSD', 100, 'tick');
    b.add('GBPUSD', 200, 'bar');
    expect(b.list('EURUSD').map((x) => [x.timeMs, x.label, x.basis])).toEqual([
      [100, '', 'tick'],
      [300, 'London open', 'bar'],
    ]);
    const first = b.list('EURUSD')[0];
    b.rename('EURUSD', first.id, 'Asia');
    expect(b.list('EURUSD')[0].label).toBe('Asia');
    b.remove('EURUSD', first.id);
    expect(b.list('EURUSD')).toHaveLength(1);
    expect(b.list('GBPUSD')).toHaveLength(1);
    expect(store.data.has(BOOKMARKS_KEY)).toBe(true);
  });

  it('keeps one bookmark per instant', () => {
    const b = new ReplayBookmarks(memory());
    b.add('EURUSD', 100, 'bar');
    b.add('EURUSD', 100, 'bar', 'Renamed');
    expect(b.list('EURUSD')).toEqual([expect.objectContaining({ timeMs: 100, label: 'Renamed' })]);
  });

  it('keeps the newest MAX_BOOKMARKS and refuses a bad instant', () => {
    let now = 0;
    const b = new ReplayBookmarks(memory(), () => now++);
    for (let i = 0; i < MAX_BOOKMARKS + 5; i++) b.add('X', i, 'bar');
    expect(b.list('X')).toHaveLength(MAX_BOOKMARKS);
    expect(b.list('X')[0].timeMs).toBe(5);
    expect(b.add('X', Number.NaN, 'bar')).toBeNull();
  });

  it('reads damaged storage as empty, and drops malformed rows', () => {
    const store = memory();
    store.data.set(BOOKMARKS_KEY, '{nope');
    expect(new ReplayBookmarks(store).list('X')).toEqual([]);
    store.data.set(
      BOOKMARKS_KEY,
      JSON.stringify({
        v: 1,
        bySymbol: {
          X: [
            { id: 'a' },
            { id: 'b', symbol: 'X', timeMs: 5, basis: 'bar', label: '', createdAt: 1 },
          ],
        },
      }),
    );
    expect(new ReplayBookmarks(store).list('X').map((x) => x.id)).toEqual(['b']);
  });
});
