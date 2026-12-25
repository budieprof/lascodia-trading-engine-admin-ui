import { RAIL_LAYOUT, TOOLS, type DrawingKind } from '../model';

/**
 * C13: finding a drawing tool by name. There are over a hundred tools in eleven flyouts, so the rail gets a search box
 * (TradingView's "Search drawing tools") and a short list of the tools used last. Everything here is pure; the
 * recents' storage is {@link RecentDrawingTools}.
 */

/** One tool as the search lists it: its name and where it sits on the rail. */
export interface ToolHit {
  kind: DrawingKind;
  label: string;
  /** The rail flyout ("Trend line tools"); the tool's group when no flyout lists it. */
  family: string;
  /** The flyout's section ("Lines"); empty when there is none. */
  section: string;
}

/** Other words operators type for a tool, matched as if they were in its name. */
const ALIASES: Partial<Record<DrawingKind, readonly string[]>> = {
  'horizontal-line': ['hline', 'level', 'support', 'resistance'],
  'vertical-line': ['vline'],
  'trend-line': ['tl', 'line'],
  'long-position': ['risk reward', 'rr', 'buy'],
  'short-position': ['risk reward', 'rr', 'sell'],
  'fib-retracement': ['fibonacci'],
  'fib-extension': ['fibonacci'],
  'parallel-channel': ['channel'],
  rectangle: ['box', 'zone'],
  measure: ['ruler', 'distance'],
  ruler: ['measure', 'distance'],
  text: ['label', 'note'],
  brush: ['draw', 'pen', 'freehand'],
  'anchored-vwap': ['vwap'],
};

/** The words a family name gives a tool for matching: "Gann and Fibonacci tools" also matches "fib". */
const FAMILY_WORDS: Readonly<Record<string, string>> = { fibonacci: 'fib' };

const GROUP_FAMILY: Readonly<Record<string, string>> = {
  lines: 'Lines',
  channels: 'Channels',
  pitchfork: 'Pitchforks',
  gann: 'Gann',
  shapes: 'Shapes',
  fib: 'Fibonacci',
  elliott: 'Elliott waves',
  patterns: 'Patterns',
  annotation: 'Text and annotation tools',
  measure: 'Measurement',
  volume: 'Volume-based',
};

/** Every tool once, in rail order (flyout by flyout), then any the rail leaves out, in palette order. */
export function toolCatalogue(): ToolHit[] {
  const out: ToolHit[] = [];
  const seen = new Set<DrawingKind>();
  const label = (k: DrawingKind) => TOOLS.find((t) => t.kind === k)?.label;
  for (const g of RAIL_LAYOUT)
    for (const s of g.sections)
      for (const k of s.kinds) {
        const l = label(k);
        if (!l || seen.has(k)) continue;
        seen.add(k);
        out.push({ kind: k, label: l, family: g.title, section: s.title });
      }
  for (const t of TOOLS) {
    if (seen.has(t.kind)) continue;
    seen.add(t.kind);
    out.push({
      kind: t.kind,
      label: t.label,
      family: GROUP_FAMILY[t.group] ?? t.group,
      section: '',
    });
  }
  return out;
}

/** Lower case, accents and punctuation gone, single spaces. */
export function normalizeQuery(q: string): string {
  return q
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

/**
 * How well one word of the query fits a tool: in its name (whole name, start of name, start of a word, inside) beats
 * an alias, which beats the flyout it sits in. 0 = no fit.
 */
function wordScore(word: string, hit: ToolHit): number {
  const name = normalizeQuery(hit.label);
  const words = name.split(' ');
  if (name === word) return 100;
  if (name.startsWith(word)) return 80;
  if (words.some((w) => w.startsWith(word))) return 60;
  if (name.includes(word)) return 40;
  const aliases = (ALIASES[hit.kind] ?? []).map(normalizeQuery);
  if (aliases.some((a) => a === word)) return 50;
  if (aliases.some((a) => a.split(' ').some((w) => w.startsWith(word)))) return 30;
  if (normalizeQuery(hit.kind.replace(/-/g, ' ')).includes(word)) return 25;
  const place = normalizeQuery(`${hit.family} ${hit.section}`);
  const placeWords = place.split(' ');
  const extra = placeWords.map((w) => FAMILY_WORDS[w]).filter((w): w is string => !!w);
  if ([...placeWords, ...extra].some((w) => w.startsWith(word))) return 15;
  return 0;
}

/**
 * The tools a query finds, best first: every word must fit (in the name, an alias or the flyout), the score is the
 * words' sum, and ties keep rail order. An empty query finds nothing — the list shows the recents instead.
 */
export function searchTools(query: string, catalogue: readonly ToolHit[], limit = 30): ToolHit[] {
  const words = normalizeQuery(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const scored: { hit: ToolHit; score: number; i: number }[] = [];
  catalogue.forEach((hit, i) => {
    let score = 0;
    for (const w of words) {
      const s = wordScore(w, hit);
      if (!s) return;
      score += s;
    }
    scored.push({ hit, score, i });
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.slice(0, limit).map((s) => s.hit);
}

// ── Recents ──

/** Tools kept in the recent list, newest first. */
export const RECENT_LIMIT = 8;

const KNOWN = new Set<string>(TOOLS.map((t) => t.kind));

/** A stored recent list as the tools it names, newest first, once each, at most {@link RECENT_LIMIT}. */
export function parseRecents(raw: string | null): DrawingKind[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(v)) return [];
    const out: DrawingKind[] = [];
    for (const k of v)
      if (typeof k === 'string' && KNOWN.has(k) && !out.includes(k as DrawingKind))
        out.push(k as DrawingKind);
    return out.slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

/** `kind` used now: first in the list, once, the oldest falling off. */
export function pushRecent(list: readonly DrawingKind[], kind: DrawingKind): DrawingKind[] {
  if (!KNOWN.has(kind)) return [...list];
  return [kind, ...list.filter((k) => k !== kind)].slice(0, RECENT_LIMIT);
}
