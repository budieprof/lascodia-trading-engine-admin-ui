import { describe, expect, it } from 'vitest';

import { linkGraph, orderHits, relationGroups } from './ri-memory';
import { riLink, riSearch } from '../testing/ri-fixtures';

describe('ri-memory', () => {
  const links = [
    riLink({ id: 1, relation: 'DerivedFrom', toKind: 'StudyRun', toId: 41 }),
    riLink({
      id: 2,
      relation: 'Contradicts',
      fromKind: 'Finding',
      fromId: 102,
      toKind: 'Finding',
      toId: 101,
    }),
    riLink({ id: 3, relation: 'Supports', toKind: 'Question', toId: 41 }),
  ];

  it('groups the other end of each link by relation, contradictions first', () => {
    const g = relationGroups(links, 'Finding', 101);
    expect(g.map((x) => x.relation)).toEqual(['Contradicts', 'Supports', 'DerivedFrom']);
    expect(g[0].contradicts).toBe(true);
    expect(g[0].items[0]).toMatchObject({ direction: 'in', kind: 'Finding', id: 102 });
    expect(g[0].items[0].target.route).toEqual(['/research-studio/intelligence', 'findings', 102]);
    expect(g[2].items[0]).toMatchObject({ direction: 'out', kind: 'StudyRun', id: 41 });
  });

  it('lays out a deterministic radial graph with a summary', () => {
    const graph = linkGraph(relationGroups(links, 'Finding', 101), 'Finding #101');
    expect(graph.nodes).toHaveLength(4);
    expect(graph.edges).toHaveLength(3);
    expect(graph.nodes[1]).toMatchObject({ x: 160, y: 40, contradicts: true });
    expect(graph.summary).toBe(
      'Finding #101 has 3 link(s): 1 Contradicts, 1 Supports, 1 DerivedFrom.',
    );
    expect(linkGraph([], 'Finding #1').summary).toBe('Finding #1 has no links.');
    const many = relationGroups(
      Array.from({ length: 5 }, (_, i) => riLink({ id: i + 1, toId: i + 100 })),
      'Finding',
      101,
    );
    expect(linkGraph(many, 'F', 2).summary).toContain('(3 not drawn)');
  });

  it('orders hits with contradictions first and drops none', () => {
    const base = riSearch().hits;
    const hits = [
      { ...base[0], id: 1, match: 'lexical', rank: 0.9 },
      { ...base[0], id: 2, match: 'contradicts', rank: 0.1 },
      { ...base[0], id: 3, match: 'identity', rank: 1 },
    ];
    expect(orderHits(hits).map((h) => h.id)).toEqual([2, 3, 1]);
  });
});
