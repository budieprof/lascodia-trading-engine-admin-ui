import { appStorage } from '@core/storage/app-storage';

/**
 * Replay bookmarks (C23): instants the person marked while replaying, per symbol, kept in this browser
 * (`appStorage`, per person and organisation). A bookmark is the person's own note, not market data; jumping to one
 * moves the head there like the scrubber does.
 */

export const BOOKMARKS_KEY = 'lascodia.chart.replay.bookmarks.v1';
/** Most bookmarks kept per symbol (the oldest go first). */
export const MAX_BOOKMARKS = 50;
const MAX_LABEL = 60;

export interface ReplayBookmark {
  id: string;
  symbol: string;
  /** The head's instant (UTC ms): the last closed bar's open in bar replay, the tick in tick replay. */
  timeMs: number;
  /** Whether it was set on a tick (jumping back to it in tick replay seeks the tick). */
  basis: 'bar' | 'tick';
  label: string;
  createdAt: number;
}

interface Stored {
  v: 1;
  bySymbol: Record<string, ReplayBookmark[]>;
}

/** The storage it uses (appStorage in the app, a fake in specs). */
export type BookmarkStorage = Pick<Storage, 'getItem' | 'setItem'>;

export class ReplayBookmarks {
  constructor(
    private readonly storage: BookmarkStorage = appStorage,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** The symbol's bookmarks in time order. */
  list(symbol: string): ReplayBookmark[] {
    return [...(this.read().bySymbol[symbol] ?? [])].sort((a, b) => a.timeMs - b.timeMs);
  }

  /** Add a bookmark (one per instant: a second at the same instant renames it). Returns it, or null when refused. */
  add(
    symbol: string,
    timeMs: number,
    basis: 'bar' | 'tick',
    label?: string,
  ): ReplayBookmark | null {
    if (!symbol || !Number.isFinite(timeMs)) return null;
    const stored = this.read();
    const list = stored.bySymbol[symbol] ?? [];
    const text = cleanLabel(label) ?? '';
    const same = list.find((b) => b.timeMs === timeMs);
    if (same) {
      if (text) same.label = text;
      this.write(stored);
      return same;
    }
    const created = this.now();
    const b: ReplayBookmark = {
      id: `${timeMs}-${created}`,
      symbol,
      timeMs,
      basis,
      label: text,
      createdAt: created,
    };
    const next = [...list, b].sort((x, y) => x.createdAt - y.createdAt).slice(-MAX_BOOKMARKS);
    stored.bySymbol[symbol] = next;
    this.write(stored);
    return b;
  }

  rename(symbol: string, id: string, label: string): void {
    const stored = this.read();
    const b = stored.bySymbol[symbol]?.find((x) => x.id === id);
    if (!b) return;
    b.label = cleanLabel(label) ?? '';
    this.write(stored);
  }

  remove(symbol: string, id: string): void {
    const stored = this.read();
    const list = stored.bySymbol[symbol];
    if (!list) return;
    stored.bySymbol[symbol] = list.filter((b) => b.id !== id);
    if (!stored.bySymbol[symbol].length) delete stored.bySymbol[symbol];
    this.write(stored);
  }

  private read(): Stored {
    try {
      const raw = this.storage.getItem(BOOKMARKS_KEY);
      if (!raw) return { v: 1, bySymbol: {} };
      const parsed = JSON.parse(raw) as Partial<Stored>;
      if (parsed?.v !== 1 || typeof parsed.bySymbol !== 'object' || !parsed.bySymbol)
        return { v: 1, bySymbol: {} };
      const bySymbol: Record<string, ReplayBookmark[]> = {};
      for (const [sym, list] of Object.entries(parsed.bySymbol)) {
        if (!Array.isArray(list)) continue;
        const ok = list.filter(isBookmark);
        if (ok.length) bySymbol[sym] = ok;
      }
      return { v: 1, bySymbol };
    } catch {
      return { v: 1, bySymbol: {} };
    }
  }

  private write(s: Stored): void {
    try {
      this.storage.setItem(BOOKMARKS_KEY, JSON.stringify(s));
    } catch {
      /* storage full or blocked: the bookmark lives until the tab closes */
    }
  }
}

function cleanLabel(label: string | undefined): string | null {
  const t = (label ?? '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, MAX_LABEL) : null;
}

function isBookmark(b: unknown): b is ReplayBookmark {
  const x = b as ReplayBookmark;
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.symbol === 'string' &&
    Number.isFinite(x.timeMs) &&
    (x.basis === 'bar' || x.basis === 'tick') &&
    typeof x.label === 'string' &&
    Number.isFinite(x.createdAt)
  );
}
