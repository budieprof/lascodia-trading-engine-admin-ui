import { Injectable, signal } from '@angular/core';
import { appStorage } from '@core/storage/app-storage';
import type { DrawingKind } from '../model';
import { parseRecents, pushRecent } from './tool-search';

/** The drawing tools used last, newest first — per browser (C13). */
export const RECENT_TOOLS_KEY = 'lascodia.chart.recentDrawingTools.v1';

/**
 * The rail's recent drawing tools (C13): the tool armed last first, at most eight. Kept per browser through
 * `appStorage` (per tenant and user), not synced — what this desk drew last.
 */
@Injectable({ providedIn: 'root' })
export class RecentDrawingTools {
  readonly list = signal<DrawingKind[]>(parseRecents(read()));

  /** A tool was armed (from the rail, the search, the favourites bar or a shortcut). */
  note(kind: DrawingKind): void {
    const next = pushRecent(this.list(), kind);
    if (next.join() === this.list().join()) return;
    this.list.set(next);
    try {
      appStorage.setItem(RECENT_TOOLS_KEY, JSON.stringify(next));
    } catch {
      /* storage full or blocked: the list still holds for this page */
    }
  }

  clear(): void {
    this.list.set([]);
    try {
      appStorage.removeItem(RECENT_TOOLS_KEY);
    } catch {
      /* nothing kept to clear */
    }
  }
}

function read(): string | null {
  try {
    return appStorage.getItem(RECENT_TOOLS_KEY);
  } catch {
    return null;
  }
}
