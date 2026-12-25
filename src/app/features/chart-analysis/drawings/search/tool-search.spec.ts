import { describe, expect, it } from 'vitest';
import { TOOLS } from '../model';
import {
  RECENT_LIMIT,
  normalizeQuery,
  parseRecents,
  pushRecent,
  searchTools,
  toolCatalogue,
} from './tool-search';

const cat = toolCatalogue();
const kinds = (q: string) => searchTools(q, cat).map((h) => h.kind);

describe('toolCatalogue', () => {
  it('lists every tool exactly once, with where it sits on the rail', () => {
    expect(cat).toHaveLength(TOOLS.length);
    expect(new Set(cat.map((h) => h.kind)).size).toBe(TOOLS.length);
    const trend = cat.find((h) => h.kind === 'trend-line')!;
    expect(trend.family).toBe('Trend line tools');
    expect(trend.section).toBe('Lines');
    expect(cat.every((h) => h.label && h.family)).toBe(true);
  });
});

describe('searchTools', () => {
  it('finds nothing for an empty or blank query (the recents show instead)', () => {
    expect(searchTools('', cat)).toEqual([]);
    expect(searchTools('   ', cat)).toEqual([]);
  });

  it('puts the name match first: whole name, then start, then word start', () => {
    expect(kinds('trend line')[0]).toBe('trend-line');
    expect(kinds('ray').slice(0, 1)).toEqual(['ray']);
    expect(kinds('horiz')).toEqual(expect.arrayContaining(['horizontal-line', 'horizontal-ray']));
  });

  it('every word must fit', () => {
    const hits = kinds('fib retr');
    expect(hits[0]).toBe('fib-retracement');
    expect(hits).not.toContain('trend-line');
    expect(kinds('zzzz nothing')).toEqual([]);
  });

  it('matches aliases and the flyout a tool sits in', () => {
    expect(kinds('hline')[0]).toBe('horizontal-line');
    expect(kinds('vwap')).toContain('anchored-vwap');
    // "fib" also finds the Fibonacci family through its flyout's name.
    expect(kinds('fibonacci').length).toBeGreaterThan(3);
  });

  it('ignores case, accents and punctuation', () => {
    expect(normalizeQuery('  Fib.  RETRACEMENT ')).toBe('fib retracement');
    expect(normalizeQuery('Élliott')).toBe('elliott');
    expect(kinds('TREND-LINE')[0]).toBe('trend-line');
  });

  it('keeps rail order for equal scores and honours the limit', () => {
    const all = searchTools('line', cat, 500);
    expect(searchTools('line', cat, 3)).toEqual(all.slice(0, 3));
  });
});

describe('recents', () => {
  it('parses a stored list, dropping unknown tools, repeats and junk', () => {
    expect(parseRecents(JSON.stringify(['ray', 'nope', 'ray', 'rectangle', 3]))).toEqual([
      'ray',
      'rectangle',
    ]);
    expect(parseRecents('not json')).toEqual([]);
    expect(parseRecents('{"a":1}')).toEqual([]);
    expect(parseRecents(null)).toEqual([]);
  });

  it('puts the tool used now first, once, and keeps at most the limit', () => {
    expect(pushRecent(['ray', 'rectangle'], 'rectangle')).toEqual(['rectangle', 'ray']);
    let list = pushRecent([], 'ray');
    for (const t of TOOLS.slice(0, RECENT_LIMIT + 3)) list = pushRecent(list, t.kind);
    expect(list).toHaveLength(RECENT_LIMIT);
    expect(list[0]).toBe(TOOLS[RECENT_LIMIT + 2].kind);
  });

  it('never stores an unknown tool', () => {
    expect(pushRecent(['ray'], 'bogus' as never)).toEqual(['ray']);
  });
});
