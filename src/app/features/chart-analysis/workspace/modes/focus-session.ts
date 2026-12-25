import { computed, signal } from '@angular/core';

import type { ChartViewState } from '../../chart/chart-host.component';
import type { ModeTarget } from './chart-mode';

/**
 * C09 · a temporary focus, kept apart from saving a layout. Entering focus records where the operator was; anything
 * that changes while focused (a mode tried for a moment, another symbol looked at, a pane closed) is NOT saved to the
 * layout; leaving focus hands back exactly the return point — symbol, interval, time range (the view), pane order,
 * selection, scroll position and display preferences — for the page to apply. "Keep" ends focus and lets the current
 * state save as an ordinary edit.
 *
 * The page asks {@link holdsSave} before `ChartWorkspaceSync.markDirty` (wiring request).
 */
export interface FocusReturnPoint {
  symbol: string;
  resolution: string;
  /** The visible time range (bar spacing and offset); null when the chart had not drawn yet. */
  view: ChartViewState | null;
  /** The order of the layout's charts (panel symbols or ids), main chart first. */
  paneOrder: readonly string[];
  /** The selected mark, drawing or trade id, if any. */
  selection: string | null;
  /** Scroll offset of the page's scrollable side areas (watchlist, side pane), px. */
  scroll: Readonly<Record<string, number>>;
  /** Display preferences, layer groups and side pane. */
  display: ModeTarget;
  /** The mode the layout was in. */
  modeId: string | null;
}

export interface FocusState {
  /** Why focus was entered, said on the "Return" button: "Focused on GBPUSD · Trading". */
  label: string;
  since: number;
  returnTo: FocusReturnPoint;
}

export class FocusSession {
  private readonly state = signal<FocusState | null>(null);
  readonly current = this.state.asReadonly();
  readonly active = computed(() => this.state() !== null);
  /** While true, the page must not save the layout. */
  readonly holdsSave = this.active;
  /** The one-action return's text, or null when not focused. */
  readonly returnLabel = computed(() => {
    const s = this.state();
    return s ? `Return to ${s.returnTo.symbol} · ${s.returnTo.resolution}` : null;
  });

  /** Enter focus. Entering again while focused keeps the FIRST return point (one action always gets all the way back). */
  enter(returnTo: FocusReturnPoint, label: string, now = Date.now()): void {
    const prev = this.state();
    this.state.set({ label, since: prev?.since ?? now, returnTo: prev?.returnTo ?? returnTo });
  }

  /** Leave focus: the return point to apply, or null when not focused. The page applies it without saving. */
  leave(): FocusReturnPoint | null {
    const s = this.state();
    this.state.set(null);
    return s ? s.returnTo : null;
  }

  /** "Keep": end focus and keep what the chart shows now; the next capture saves as an ordinary edit. */
  keep(): void {
    this.state.set(null);
  }
}
