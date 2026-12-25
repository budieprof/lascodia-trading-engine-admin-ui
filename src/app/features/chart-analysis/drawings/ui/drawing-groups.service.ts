import { Injectable, computed, signal } from '@angular/core';
import { appStorage } from '@core/storage/app-storage';
import {
  createGroup,
  parseGroups,
  pruneGroups,
  renameGroup,
  toggleCollapsed,
  ungroup,
  withoutIds,
  type DrawingGroup,
  type GroupsBySymbol,
} from './drawing-groups';

/** Drawing groups by symbol, per browser (C13). */
export const DRAWING_GROUPS_KEY = 'lascodia.chart.drawingGroups.v1';

/**
 * C13: the object tree's drawing groups, per symbol, kept per browser through `appStorage` (per person and
 * organisation). Not synced: the engine's drawing record has no group field (an engine gap, stated in the C13
 * report), so a group stays on this browser while its drawings follow the operator everywhere. Display metadata
 * only — nothing here edits a drawing.
 */
@Injectable({ providedIn: 'root' })
export class DrawingGroups {
  private readonly all = signal<GroupsBySymbol>(parseGroups(read()));
  readonly bySymbol = this.all.asReadonly();

  forSymbol(symbol: string): readonly DrawingGroup[] {
    return this.all()[symbol] ?? [];
  }

  /** A reactive view of one symbol's groups. */
  watch(symbol: () => string) {
    return computed(() => this.all()[symbol()] ?? []);
  }

  group(symbol: string, ids: readonly string[], name?: string): DrawingGroup | null {
    const id = `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const next = createGroup(this.forSymbol(symbol), ids, id, name);
    const made = next.find((g) => g.id === id) ?? null;
    if (made) this.set(symbol, next);
    return made;
  }

  ungroup(symbol: string, groupId: string): void {
    this.set(symbol, ungroup(this.forSymbol(symbol), groupId));
  }

  rename(symbol: string, groupId: string, name: string): void {
    this.set(symbol, renameGroup(this.forSymbol(symbol), groupId, name));
  }

  toggleCollapsed(symbol: string, groupId: string): void {
    this.set(symbol, toggleCollapsed(this.forSymbol(symbol), groupId));
  }

  /** Drawings taken out of their groups (removed from a group by hand, or deleted). */
  remove(symbol: string, ids: readonly string[]): void {
    this.set(symbol, withoutIds(this.forSymbol(symbol), ids));
  }

  /** Forget drawings that no longer exist (call with the symbol's drawing ids once they loaded). */
  prune(symbol: string, liveIds: ReadonlySet<string>): void {
    const cur = this.forSymbol(symbol);
    const next = pruneGroups(cur, liveIds);
    if (next !== cur) this.set(symbol, [...next]);
  }

  private set(symbol: string, groups: DrawingGroup[]): void {
    const next = { ...this.all() };
    if (groups.length) next[symbol] = groups;
    else delete next[symbol];
    this.all.set(next);
    try {
      if (Object.keys(next).length) appStorage.setItem(DRAWING_GROUPS_KEY, JSON.stringify(next));
      else appStorage.removeItem(DRAWING_GROUPS_KEY);
    } catch {
      /* storage full or blocked: the groups still hold for this page */
    }
  }
}

function read(): string | null {
  try {
    return appStorage.getItem(DRAWING_GROUPS_KEY);
  } catch {
    return null;
  }
}
