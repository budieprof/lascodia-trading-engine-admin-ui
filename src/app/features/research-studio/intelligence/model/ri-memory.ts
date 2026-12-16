/**
 * Research memory view decisions, pure (specs drive them directly): links grouped by relation and laid out as a small
 * radial node-link graph around the record being read, search hits ordered with contradictions first (they are always
 * shown, never merged), and the Studio proposals source filter. Nothing here talks to the engine.
 */
import { isAgentProposal, linkTarget, type LinkTarget } from './ri-logic';
import { LINK_RELATIONS, type ResearchLink, type ResearchSearchHit } from '../types/ri.types';

export interface RelatedRecord {
  linkId: number;
  relation: string;
  /** `out` = this record → other; `in` = other → this record. */
  direction: 'out' | 'in';
  kind: string;
  id: number;
  note: string | null;
  createdByActor: string;
  target: LinkTarget;
}

export interface RelationGroup {
  relation: string;
  contradicts: boolean;
  items: RelatedRecord[];
}

/** The other end of each link touching (kind, id), grouped by relation in the engine's relation order. */
export function relationGroups(
  links: readonly ResearchLink[],
  kind: string,
  id: number,
): RelationGroup[] {
  const self = (k: string, i: number) => k.toLowerCase() === kind.toLowerCase() && i === id;
  const byRelation = new Map<string, RelatedRecord[]>();
  for (const l of links) {
    const out = self(String(l.fromKind), l.fromId);
    const otherKind = String(out ? l.toKind : l.fromKind);
    const otherId = out ? l.toId : l.fromId;
    const rec: RelatedRecord = {
      linkId: l.id,
      relation: String(l.relation),
      direction: out ? 'out' : 'in',
      kind: otherKind,
      id: otherId,
      note: l.note,
      createdByActor: l.createdByActor,
      target: linkTarget(otherKind, otherId),
    };
    const list = byRelation.get(rec.relation) ?? [];
    list.push(rec);
    byRelation.set(rec.relation, list);
  }
  const order = (r: string) => {
    const i = (LINK_RELATIONS as readonly string[]).indexOf(r);
    return r === 'Contradicts' ? -1 : i < 0 ? 99 : i;
  };
  return [...byRelation.entries()]
    .sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0]))
    .map(([relation, items]) => ({ relation, contradicts: relation === 'Contradicts', items }));
}

export interface GraphNode {
  key: string;
  x: number;
  y: number;
  label: string;
  center: boolean;
  contradicts: boolean;
  target: LinkTarget | null;
}

export interface GraphEdge {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  relation: string;
  contradicts: boolean;
}

export interface LinkGraph {
  width: number;
  height: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  summary: string;
}

/**
 * A radial layout: the record in the middle, each related record on a circle (at most `max`, the rest summarised).
 * Deterministic, so a spec can assert positions.
 */
export function linkGraph(
  groups: readonly RelationGroup[],
  centerLabel: string,
  max = 16,
  size = 320,
): LinkGraph {
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 40;
  const all = groups.flatMap((g) => g.items);
  const shown = all.slice(0, max);
  const nodes: GraphNode[] = [
    {
      key: 'center',
      x: cx,
      y: cy,
      label: centerLabel,
      center: true,
      contradicts: false,
      target: null,
    },
  ];
  const edges: GraphEdge[] = [];
  shown.forEach((rec, i) => {
    const a = (2 * Math.PI * i) / Math.max(1, shown.length) - Math.PI / 2;
    const x = Math.round((cx + r * Math.cos(a)) * 10) / 10;
    const y = Math.round((cy + r * Math.sin(a)) * 10) / 10;
    const contradicts = rec.relation === 'Contradicts';
    nodes.push({
      key: `n${rec.linkId}`,
      x,
      y,
      label: `${rec.kind} #${rec.id}`,
      center: false,
      contradicts,
      target: rec.target,
    });
    edges.push({
      key: `e${rec.linkId}`,
      x1: cx,
      y1: cy,
      x2: x,
      y2: y,
      relation: rec.relation,
      contradicts,
    });
  });
  const counts = groups.map((g) => `${g.items.length} ${g.relation}`).join(', ');
  const hidden = all.length - shown.length;
  const summary = all.length
    ? `${centerLabel} has ${all.length} link(s): ${counts}${hidden > 0 ? ` (${hidden} not drawn)` : ''}.`
    : `${centerLabel} has no links.`;
  return { width: size, height: size, nodes, edges, summary };
}

/** Search hits with contradictions first, then identity, linked and lexical, each by rank. Nothing is dropped. */
export function orderHits(hits: readonly ResearchSearchHit[]): ResearchSearchHit[] {
  const p = (m: string) =>
    m === 'contradicts' ? 0 : m === 'identity' ? 1 : m === 'linked' ? 2 : 3;
  return [...hits].sort((a, b) => p(a.match) - p(b.match) || b.rank - a.rank || a.id - b.id);
}

export type ProposalSource = 'all' | 'agent' | 'other';

/** The Studio proposals source filter: agent (`agent:ri-agent-*`) vs person / assistant / schedule. */
export function filterBySource<T extends { initiatedBy?: string | null; origin?: string | null }>(
  rows: readonly T[],
  source: ProposalSource,
): T[] {
  if (source === 'all') return [...rows];
  return rows.filter((r) => (source === 'agent' ? isAgentProposal(r) : !isAgentProposal(r)));
}

/** A field of an untyped row (the RI proposals route is not typed until the engine publishes it). */
export function field(row: unknown, key: string): string | null {
  if (!row || typeof row !== 'object') return null;
  const v = (row as Record<string, unknown>)[key];
  if (v === null || v === undefined) return null;
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}
