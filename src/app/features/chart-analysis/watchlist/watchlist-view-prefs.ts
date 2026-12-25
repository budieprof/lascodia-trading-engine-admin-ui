/**
 * C12 · the watchlist's own view preferences and the logic that keeps scroll and selection in place.
 *
 * Layout only: nothing here reads or changes a price, a time or a symbol. Density changes row height; a collapsed
 * details section is not rendered (its reads stop) until it is opened again.
 *
 * Both preferences are stored per person and organisation through `appStorage`, like the list/details split
 * (`lascodia.chart.watchlist.split`). They stay in this browser: a laptop and a large monitor may want different
 * densities.
 */

/** Storage keys (appStorage namespaces them per person and organisation). */
export const DENSITY_KEY = 'lascodia.chart.watchlist.density';
export const DETAILS_KEY = 'lascodia.chart.watchlist.detailsCollapsed';

export type RowDensity = 'compact' | 'comfortable';

/** Comfortable is the look the watchlist always had, so an operator who never chooses sees no change. */
export const DEFAULT_DENSITY: RowDensity = 'comfortable';

/** Row heights in px, per density (kept in step with the SCSS). */
export const ROW_HEIGHT: Readonly<Record<RowDensity, number>> = { compact: 24, comfortable: 30 };

export type DetailSectionKey = 'news' | 'performance' | 'seasonality' | 'technicals';

export const DETAIL_SECTIONS: readonly { key: DetailSectionKey; label: string }[] = [
  { key: 'news', label: 'News' },
  { key: 'performance', label: 'Performance' },
  { key: 'seasonality', label: 'Seasonals' },
  { key: 'technicals', label: 'Technicals' },
];

export type CollapsedSections = Readonly<Record<DetailSectionKey, boolean>>;

/** Every section open: the watchlist's look before C12. */
export const ALL_OPEN: CollapsedSections = {
  news: false,
  performance: false,
  seasonality: false,
  technicals: false,
};

type PrefStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function parseDensity(raw: string | null | undefined): RowDensity {
  return raw === 'compact' || raw === 'comfortable' ? raw : DEFAULT_DENSITY;
}

/** A stored value that is not JSON, not an object or names unknown sections falls back key by key to open. */
export function parseCollapsed(raw: string | null | undefined): CollapsedSections {
  if (!raw) return ALL_OPEN;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return ALL_OPEN;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return ALL_OPEN;
  const obj = parsed as Record<string, unknown>;
  const out = { ...ALL_OPEN };
  for (const { key } of DETAIL_SECTIONS) if (obj[key] === true) out[key] = true;
  return out;
}

export function loadDensity(storage: PrefStorage): RowDensity {
  try {
    return parseDensity(storage.getItem(DENSITY_KEY));
  } catch {
    return DEFAULT_DENSITY;
  }
}

export function saveDensity(storage: PrefStorage, density: RowDensity): void {
  try {
    storage.setItem(DENSITY_KEY, density);
  } catch {
    /* storage full or blocked: the choice holds for this session */
  }
}

export function loadCollapsed(storage: PrefStorage): CollapsedSections {
  try {
    return parseCollapsed(storage.getItem(DETAILS_KEY));
  } catch {
    return ALL_OPEN;
  }
}

export function saveCollapsed(storage: PrefStorage, state: CollapsedSections): void {
  try {
    storage.setItem(DETAILS_KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: the choice holds for this session */
  }
}

export function toggleCollapsed(
  state: CollapsedSections,
  key: DetailSectionKey,
): CollapsedSections {
  return { ...state, [key]: !state[key] };
}

export function otherDensity(d: RowDensity): RowDensity {
  return d === 'compact' ? 'comfortable' : 'compact';
}

// ── scroll and selection ──

/** Which list is on screen, for the scroll memory: a list by id, a flag across lists, or a hotlist. */
export function viewKeyOf(
  view: { kind: 'list' } | { kind: 'flag'; flag: string } | { kind: 'hotlist'; hot: string },
  listId: number | null | undefined,
): string {
  if (view.kind === 'flag') return `flag:${view.flag}`;
  if (view.kind === 'hotlist') return `hot:${view.hot}`;
  return `list:${listId ?? 'none'}`;
}

/**
 * Scroll offsets per view, kept for the browser session (module scope): reopening the watchlist dock, switching
 * to a hotlist and back, or a page re-render that recreates the panel all come back to where the person was.
 */
export class ScrollMemory {
  private readonly offsets = new Map<string, number>();

  get(key: string): number | null {
    return this.offsets.get(key) ?? null;
  }

  set(key: string, top: number): void {
    if (Number.isFinite(top) && top >= 0) this.offsets.set(key, Math.round(top));
  }

  clear(): void {
    this.offsets.clear();
  }
}

export const watchlistScrollMemory = new ScrollMemory();

/** A row's box relative to the scroller's content (offsetTop-like), in px. */
export interface RowBox {
  symbol: string;
  top: number;
  height: number;
}

/** The row that must stay put across a layout change, and how far from the scroller's top edge it sat. */
export interface ScrollAnchor {
  symbol: string;
  /** Row top minus scrollTop: where it sat in the viewport. */
  offset: number;
}

/**
 * The anchor for a layout change (density, a section collapsing): the selected row when any of it is visible,
 * else the first row that is at least partly visible. Null when nothing is visible (an empty list).
 */
export function pickAnchor(
  rows: readonly RowBox[],
  scrollTop: number,
  viewportHeight: number,
  selected: string | null,
): ScrollAnchor | null {
  const bottom = scrollTop + viewportHeight;
  const visible = (r: RowBox) => r.top + r.height > scrollTop && r.top < bottom;
  const sel = selected ? rows.find((r) => r.symbol === selected) : undefined;
  const pick = sel && visible(sel) ? sel : rows.find(visible);
  return pick ? { symbol: pick.symbol, offset: pick.top - scrollTop } : null;
}

/** The scrollTop that puts the anchor row back where it was after the layout change (never negative). */
export function scrollTopFor(anchor: ScrollAnchor, newRowTop: number): number {
  return Math.max(0, newRowTop - anchor.offset);
}

/**
 * The scrollTop that brings a row fully into view with the least movement (null = already fully visible). The
 * sticky column header covers `stickyTop` px at the top of the scroller.
 */
export function scrollToReveal(
  row: RowBox,
  scrollTop: number,
  viewportHeight: number,
  stickyTop = 0,
): number | null {
  const viewTop = scrollTop + stickyTop;
  const viewBottom = scrollTop + viewportHeight;
  if (row.top < viewTop) return Math.max(0, row.top - stickyTop);
  if (row.top + row.height > viewBottom) return row.top + row.height - viewportHeight;
  return null;
}

/** The symbol a collapsed watchlist section hides that is the selected one (null when it hides none). */
export function hiddenSelection(
  collapsed: boolean,
  symbols: readonly string[],
  selected: string,
): string | null {
  return collapsed && symbols.includes(selected) ? selected : null;
}
