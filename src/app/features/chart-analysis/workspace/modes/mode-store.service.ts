import { Injectable, computed, inject, signal } from '@angular/core';

import { ChartPrefsService } from '../chart-prefs.service';
import {
  applyMode,
  captureMode,
  diffMode,
  type BuiltInModeId,
  type ChartMode,
  type ModeTarget,
} from './chart-mode';
import {
  MODES_PREF_KEY,
  activeModeId,
  createMode,
  customiseMode,
  duplicateMode,
  findMode,
  forgetLayout,
  isCustomised,
  listModes,
  moveUnsavedMode,
  parseLibrary,
  removeMode,
  renameMode,
  resetMode,
  serializeLibrary,
  setActiveMode,
  type CreateModeResult,
  type ModeLibrary,
} from './mode-library';

/** What switching a mode did: the state to apply, and the state before (the page's undo step). */
export interface ModeSwitch {
  mode: ChartMode;
  before: ModeTarget;
  after: ModeTarget;
}

/**
 * C09 · the mode library in a signal, kept in the synced chart preference {@link MODES_PREF_KEY}
 * (`ChartPrefsService`; the key must be in `SYNCED_PREF_KEYS` to follow the operator — a wiring request until then it
 * stays in this browser). It never writes the layout: switching a mode only RETURNS the state to apply, and the page
 * applies it like any other display change. Nothing here issues a request of its own.
 */
@Injectable({ providedIn: 'root' })
export class ModeStore {
  private readonly prefs = inject(ChartPrefsService);
  readonly library = signal<ModeLibrary>(parseLibrary(this.prefs.getItem(MODES_PREF_KEY)));
  readonly modes = computed(() => listModes(this.library()));

  /** Re-read after the engine's preferences were hydrated (the page calls it beside `ChartLayoutStore.reload`). */
  reload(): void {
    this.library.set(parseLibrary(this.prefs.getItem(MODES_PREF_KEY)));
  }

  activeFor(layoutId: number | null): ChartMode | null {
    return findMode(this.library(), activeModeId(this.library(), layoutId));
  }

  isCustomised(id: string): boolean {
    return isCustomised(this.library(), id);
  }

  /** Put the layout in a mode: returns the state to apply (the page applies it; the layout save follows from that). */
  switchTo(layoutId: number | null, modeId: string, current: ModeTarget): ModeSwitch | null {
    const mode = findMode(this.library(), modeId);
    if (!mode) return null;
    this.commit(setActiveMode(this.library(), layoutId, mode.id));
    return { mode, before: current, after: applyMode(current, mode) };
  }

  /** Leave the mode: the chart keeps what it shows, the layout is in no mode. */
  clear(layoutId: number | null): void {
    this.commit(setActiveMode(this.library(), layoutId, null));
  }

  /** "Update mode": the chart's current preferences become the mode's. */
  saveCurrentInto(modeId: string, current: ModeTarget): void {
    this.commit(customiseMode(this.library(), modeId, captureMode(current)));
  }

  /** "Save as new mode", made the layout's mode. */
  saveAsNew(layoutId: number | null, name: string, current: ModeTarget): CreateModeResult {
    const active = this.activeFor(layoutId);
    const base = active?.builtIn ? (active.id as BuiltInModeId) : active?.baseId;
    const r = createMode(this.library(), name, captureMode(current), base);
    if ('lib' in r) this.commit(setActiveMode(r.lib, layoutId, r.mode.id));
    return r;
  }

  duplicate(modeId: string): CreateModeResult {
    const r = duplicateMode(this.library(), modeId);
    if ('lib' in r) this.commit(r.lib);
    return r;
  }

  reset(modeId: string): ChartMode | null {
    this.commit(resetMode(this.library(), modeId));
    return findMode(this.library(), modeId);
  }

  rename(modeId: string, name: string): void {
    this.commit(renameMode(this.library(), modeId, name));
  }

  remove(modeId: string): void {
    this.commit(removeMode(this.library(), modeId));
  }

  /** The unsaved layout got an id from the engine. */
  layoutSaved(layoutId: number): void {
    this.commit(moveUnsavedMode(this.library(), layoutId));
  }

  /** A failed update is re-created under a new id. Carry the association through the unsaved state. */
  layoutDeletedElsewhere(id: number): void {
    const lib = this.library();
    this.commit(setActiveMode(forgetLayout(lib, id), null, activeModeId(lib, id)));
  }

  syncStaged(): void {
    this.prefs.syncStagedModes();
  }

  /** A layout was deleted: only its entry goes. */
  layoutRemoved(layoutId: number): void {
    this.commit(forgetLayout(this.library(), layoutId));
  }

  differences(layoutId: number | null, current: ModeTarget) {
    const mode = this.activeFor(layoutId);
    return mode ? diffMode(current, mode) : [];
  }

  private commit(next: ModeLibrary): void {
    if (next === this.library()) return;
    this.library.set(next);
    this.prefs.setItem(MODES_PREF_KEY, serializeLibrary(next), true);
  }
}
