import type { Drawing } from '../model';

/**
 * C13: grouping drawings in the object tree (TradingView's "Group" in the Object tree). A group is a name over some
 * of one symbol's drawings; a drawing is in one group at most. Groups are display metadata only — they never change a
 * drawing (its points, style or id), and acting on a group acts on its members through the drawing store as a
 * multi-selection would. Pure; the storage is {@link DrawingGroups}.
 */
export interface DrawingGroup {
  id: string;
  name: string;
  /** Member drawing ids, in the order they were grouped. */
  ids: string[];
  /** Folded in the tree. */
  collapsed?: boolean;
}

/** One symbol's groups by symbol, as kept. */
export type GroupsBySymbol = Record<string, DrawingGroup[]>;

export const GROUP_NAME_MAX = 40;

/** A stored map, cleaned: unknown shapes dropped, ids unique across a symbol's groups, empty groups gone. */
export function parseGroups(raw: string | null): GroupsBySymbol {
  try {
    const v: unknown = raw ? JSON.parse(raw) : {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: GroupsBySymbol = {};
    for (const [symbol, list] of Object.entries(v as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      const seen = new Set<string>();
      const groups: DrawingGroup[] = [];
      for (const g of list as unknown[]) {
        if (!g || typeof g !== 'object') continue;
        const o = g as Record<string, unknown>;
        if (
          typeof o['id'] !== 'string' ||
          typeof o['name'] !== 'string' ||
          !Array.isArray(o['ids'])
        )
          continue;
        const ids = (o['ids'] as unknown[]).filter(
          (x): x is string => typeof x === 'string' && !seen.has(x),
        );
        ids.forEach((x) => seen.add(x));
        if (!ids.length) continue;
        groups.push({
          id: o['id'],
          name: cleanName(o['name']) || 'Group',
          ids,
          ...(o['collapsed'] === true ? { collapsed: true } : {}),
        });
      }
      if (groups.length) out[symbol] = groups;
    }
    return out;
  } catch {
    return {};
  }
}

export function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, GROUP_NAME_MAX);
}

/** "Group 1", "Group 2"…: the first number no group of the symbol uses. */
export function nextGroupName(groups: readonly DrawingGroup[]): string {
  const used = new Set(groups.map((g) => g.name));
  for (let n = 1; ; n++) if (!used.has(`Group ${n}`)) return `Group ${n}`;
}

/**
 * `ids` grouped: they leave any group they were in (a group left with nothing goes), and form a new group, named
 * `name` or the next "Group n". Fewer than two ids make no group.
 */
export function createGroup(
  groups: readonly DrawingGroup[],
  ids: readonly string[],
  id: string,
  name?: string,
): DrawingGroup[] {
  const members = [...new Set(ids)];
  if (members.length < 2) return [...groups];
  const kept = withoutIds(groups, members);
  return [...kept, { id, name: cleanName(name ?? '') || nextGroupName(kept), ids: members }];
}

/** The group dissolved; its drawings stay as they are. */
export function ungroup(groups: readonly DrawingGroup[], groupId: string): DrawingGroup[] {
  return groups.filter((g) => g.id !== groupId);
}

export function renameGroup(
  groups: readonly DrawingGroup[],
  groupId: string,
  name: string,
): DrawingGroup[] {
  const n = cleanName(name);
  if (!n) return [...groups];
  return groups.map((g) => (g.id === groupId ? { ...g, name: n } : g));
}

export function toggleCollapsed(groups: readonly DrawingGroup[], groupId: string): DrawingGroup[] {
  return groups.map((g) =>
    g.id === groupId
      ? g.collapsed
        ? { id: g.id, name: g.name, ids: g.ids }
        : { ...g, collapsed: true }
      : g,
  );
}

/** `ids` taken out of their groups (removed from a group, or deleted); groups left with fewer than one go. */
export function withoutIds(
  groups: readonly DrawingGroup[],
  ids: readonly string[],
): DrawingGroup[] {
  const drop = new Set(ids);
  return groups
    .map((g) => ({ ...g, ids: g.ids.filter((x) => !drop.has(x)) }))
    .filter((g) => g.ids.length > 0);
}

/** Only drawings that still exist; a group left with none goes. Unchanged input when nothing went (same array). */
export function pruneGroups(
  groups: readonly DrawingGroup[],
  liveIds: ReadonlySet<string>,
): readonly DrawingGroup[] {
  if (groups.every((g) => g.ids.every((x) => liveIds.has(x)))) return groups;
  return groups
    .map((g) => ({ ...g, ids: g.ids.filter((x) => liveIds.has(x)) }))
    .filter((g) => g.ids.length > 0);
}

export function groupOf(groups: readonly DrawingGroup[], drawingId: string): DrawingGroup | null {
  return groups.find((g) => g.ids.includes(drawingId)) ?? null;
}

/** One line of the object tree: a group header with its member rows, or a drawing outside any group. */
export type TreeItem =
  | { type: 'group'; group: DrawingGroup; members: Drawing[] }
  | { type: 'drawing'; drawing: Drawing };

/**
 * The tree's lines for `rows` (already in tree order, top of the visual order first): each group's header sits where
 * its first member would, its members under it in tree order; members that are not in `rows` (gone) are left out, and
 * a group with none shown is not listed.
 */
export function treeItems(rows: readonly Drawing[], groups: readonly DrawingGroup[]): TreeItem[] {
  const byMember = new Map<string, DrawingGroup>();
  for (const g of groups) for (const id of g.ids) byMember.set(id, g);
  const members = new Map<string, Drawing[]>();
  for (const d of rows) {
    const g = byMember.get(d.id);
    if (g) members.set(g.id, [...(members.get(g.id) ?? []), d]);
  }
  const out: TreeItem[] = [];
  const placed = new Set<string>();
  for (const d of rows) {
    const g = byMember.get(d.id);
    if (!g) out.push({ type: 'drawing', drawing: d });
    else if (!placed.has(g.id)) {
      placed.add(g.id);
      out.push({ type: 'group', group: g, members: members.get(g.id)! });
    }
  }
  return out;
}

/**
 * Contextual selection (C13): clicking a grouped drawing on the chart selects its whole group, as on TradingView;
 * the clicked one last, so it stays the primary. Outside a group, just the drawing.
 */
export function selectionFor(groups: readonly DrawingGroup[], drawingId: string): string[] {
  const g = groupOf(groups, drawingId);
  if (!g) return [drawingId];
  return [...g.ids.filter((x) => x !== drawingId), drawingId];
}
