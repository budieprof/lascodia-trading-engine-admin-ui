import type { DisplayMark, Rect } from './mark-model';

/** x is the projected anchor, y the top of its candidate box. Marker-only width is 10px. */
export interface ProjectedMark extends Rect {
  readonly mark: DisplayMark;
}

export interface MarkCluster {
  readonly primary: ProjectedMark;
  readonly members: readonly ProjectedMark[];
  readonly buys: number;
  readonly sells: number;
  readonly exits: number;
}

function byTime(a: ProjectedMark, b: ProjectedMark): number {
  return (
    a.mark.timeMs - b.mark.timeMs || (a.mark.id < b.mark.id ? -1 : a.mark.id > b.mark.id ? 1 : 0)
  );
}

function appendGroup(group: ProjectedMark[], result: MarkCluster[], selected?: string): void {
  // Sweep vertical intervals. A chain of overlapping boxes is a single connected component.
  if (group.length > 1) group.sort((a, b) => a.y - b.y || byTime(a, b));
  for (let i = 0; i < group.length;) {
    const start = i;
    let primary = group[i];
    let bottom = primary.y + primary.height;
    let buys = 0,
      sells = 0,
      exits = 0;
    do {
      const item = group[i++];
      bottom = Math.max(bottom, item.y + item.height);
      if (item.mark.id === selected || (primary.mark.id !== selected && byTime(item, primary) > 0))
        primary = item;
      if (item.mark.kind === 'exit') exits++;
      if (item.mark.kind === 'entry') {
        if (item.mark.side === 'buy') buys++;
        if (item.mark.side === 'sell') sells++;
      }
    } while (i < group.length && group[i].y < bottom);
    result.push({ primary, members: group.slice(start, i), buys, sells, exits });
  }
}

/** Historical fills only. The caller keeps live protection lines and economic
 * events out of this pass. The x span is measured from the FIRST mark, not the last. */
export function clusterMarks(input: readonly ProjectedMark[], selected?: string): MarkCluster[] {
  const buckets = new Map<string, ProjectedMark[]>();
  for (const item of input) {
    const key = (item.mark.annotation?.type ?? item.mark.sourceClass) + ':' + item.mark.barSide;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }
  const result: MarkCluster[] = [];
  for (const key of [...buckets.keys()].sort()) {
    const items = buckets.get(key)!;
    items.sort((a, b) => a.x - b.x || byTime(a, b));
    for (let i = 0; i < items.length;) {
      const first = items[i];
      const group = [first];
      i++;
      while (i < items.length && items[i].x - first.x < first.width) group.push(items[i++]);
      appendGroup(group, result, selected);
    }
  }
  return result;
}

export function clusterLabel(cluster: MarkCluster): string {
  const parts: string[] = [];
  if (cluster.buys) parts.push(cluster.buys + '▲');
  if (cluster.sells) parts.push(cluster.sells + '▼');
  if (cluster.exits) parts.push(cluster.exits + '●');
  return parts.join(' ') || String(cluster.members.length);
}

/** Development and test check. Membership must be a partition of the input ids. */
export function assertClusterMembership(
  input: readonly ProjectedMark[],
  clusters: readonly MarkCluster[],
): void {
  const ids = new Set(input.map((item) => item.mark.id));
  if (ids.size !== input.length) throw new Error('Duplicate input mark');
  for (const cluster of clusters) {
    for (const item of cluster.members) {
      if (!ids.delete(item.mark.id)) throw new Error('Duplicate or unknown mark ' + item.mark.id);
    }
  }
  if (ids.size) throw new Error('Missing marks: ' + ids.size);
}
