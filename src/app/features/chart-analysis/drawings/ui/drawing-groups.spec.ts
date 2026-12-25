import { describe, expect, it } from 'vitest';
import type { Drawing } from '../model';
import {
  GROUP_NAME_MAX,
  createGroup,
  groupOf,
  nextGroupName,
  parseGroups,
  pruneGroups,
  renameGroup,
  selectionFor,
  toggleCollapsed,
  treeItems,
  ungroup,
  withoutIds,
  type DrawingGroup,
} from './drawing-groups';

const d = (id: string) => ({ id }) as Drawing;
const g = (id: string, ids: string[], name = id): DrawingGroup => ({ id, name, ids });

describe('drawing groups (C13)', () => {
  it('parses a stored map, dropping junk, repeats across groups and empty groups', () => {
    const raw = JSON.stringify({
      EURUSD: [
        { id: 'a', name: '  Swing   highs ', ids: ['1', '2', 3] },
        { id: 'b', name: 'B', ids: ['2', '4'], collapsed: true },
        { id: 'c', name: 'C', ids: [] },
        { id: 5, name: 'bad', ids: ['9'] },
      ],
      GBPUSD: 'nope',
    });
    expect(parseGroups(raw)).toEqual({
      EURUSD: [
        { id: 'a', name: 'Swing highs', ids: ['1', '2'] },
        { id: 'b', name: 'B', ids: ['4'], collapsed: true },
      ],
    });
    expect(parseGroups('[1]')).toEqual({});
    expect(parseGroups('{')).toEqual({});
    expect(parseGroups(null)).toEqual({});
  });

  it('names a new group with the first free number', () => {
    expect(nextGroupName([])).toBe('Group 1');
    expect(nextGroupName([g('x', ['1'], 'Group 1'), g('y', ['2'], 'Group 3')])).toBe('Group 2');
  });

  it('grouping takes the drawings out of any other group; fewer than two make no group', () => {
    const start = [g('a', ['1', '2']), g('b', ['3'])];
    const next = createGroup(start, ['2', '3', '3'], 'n');
    expect(next).toEqual([g('a', ['1']), { id: 'n', name: 'Group 1', ids: ['2', '3'] }]);
    expect(createGroup(start, ['1'], 'n')).toEqual(start);
    expect(createGroup([], ['1', '2'], 'n', 'x'.repeat(60))[0].name).toHaveLength(GROUP_NAME_MAX);
  });

  it('ungroup, rename, fold and take out', () => {
    const start = [g('a', ['1', '2']), g('b', ['3', '4'])];
    expect(ungroup(start, 'a')).toEqual([g('b', ['3', '4'])]);
    expect(renameGroup(start, 'a', ' Levels ')[0].name).toBe('Levels');
    expect(renameGroup(start, 'a', '   ')).toEqual(start);
    const folded = toggleCollapsed(start, 'b');
    expect(folded[1].collapsed).toBe(true);
    expect(toggleCollapsed(folded, 'b')[1]).toEqual(g('b', ['3', '4']));
    expect(withoutIds(start, ['3', '4'])).toEqual([g('a', ['1', '2'])]);
  });

  it('prune drops gone drawings and returns the same array when nothing went', () => {
    const start = [g('a', ['1', '2']), g('b', ['3'])];
    expect(pruneGroups(start, new Set(['1', '2', '3']))).toBe(start);
    expect(pruneGroups(start, new Set(['1']))).toEqual([g('a', ['1'])]);
  });

  it('tree items: a group header where its first member is, members under it, gone members left out', () => {
    const rows = [d('5'), d('2'), d('4'), d('1')];
    const items = treeItems(rows, [g('a', ['1', '2', '9']), g('gone', ['8'])]);
    expect(
      items.map((i) =>
        i.type === 'group' ? `G:${i.group.id}[${i.members.map((m) => m.id)}]` : i.drawing.id,
      ),
    ).toEqual(['5', 'G:a[2,1]', '4']);
  });

  it('a click on a grouped drawing selects its group, the clicked one last', () => {
    const groups = [g('a', ['1', '2', '3'])];
    expect(groupOf(groups, '2')?.id).toBe('a');
    expect(selectionFor(groups, '2')).toEqual(['1', '3', '2']);
    expect(selectionFor(groups, '7')).toEqual(['7']);
  });
});
