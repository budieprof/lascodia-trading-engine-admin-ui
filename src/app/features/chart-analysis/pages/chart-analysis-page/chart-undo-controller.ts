import { computed, type WritableSignal } from '@angular/core';

import type { ScriptInputValues } from '@core/api/scripting.types';
import { sameInputValues } from '@features/scripting/pine/pine-inputs';
import type { DrawingStore } from '../../drawings/drawing-store.service';
import type { ActiveIndicator } from '../../chart/chart-host.component';
import type { ChartScriptItem } from '../../scripts/chart-script.service';
import { savedIdOfKey } from '../../scripts/script-changes';
import {
  UndoHistory,
  describeChange,
  sameUndoable,
  undoableOf,
  type UndoEntry,
  type UndoableChart,
} from '../../workspace/undo-history';
import { buildUndoList, jumpPlan, type UndoListView } from '../../workspace/undo-list/undo-list';
import {
  restoredScriptItem,
  type ChartWorkspaceState,
  type WorkspaceScript,
} from '../../workspace/workspace-state';
import type { MainScriptAttachments } from './main-script-attachments';

/** What the chart's one undo history reads and drives on the chart page. */
export interface ChartUndoDeps {
  /** The chart as a layout saves it — what undo covers of it is derived from this. */
  captureState: () => ChartWorkspaceState;
  symbol: () => string;
  /** Editable instrument keys of visible charts. Absent on the original path. */
  drawingSymbols?: () => ReadonlySet<string>;
  drawings: Pick<DrawingStore, 'undo' | 'redo' | 'canUndo' | 'canRedo'> &
    Partial<Pick<DrawingStore, 'undoDepth'>>;
  /** The saved state (or the defaults) has been applied: nothing is a step before. */
  restored: () => boolean;
  /** A saved layout is being applied: not an edit. */
  applyingState: () => boolean;
  labelFor: (item: ActiveIndicator) => string;
  /** Put a layout's / a step's chart settings back (defaults for what it leaves out). */
  applyChartSettings: (s: UndoableChart['settings']) => void;
  active: WritableSignal<ActiveIndicator[]>;
  /** The scripts as a layout saves them. */
  workspaceScripts: () => WorkspaceScript[];
  removeScriptFromChart: (key: string) => void;
  attachments: MainScriptAttachments;
  readerIdentity?: () => string;
  /** Rejoin the shared source on restoration or an input edit during verification. */
  restoreSavedScript?: (script: WorkspaceScript) => void;

  runScript: (item: ChartScriptItem, values: ScriptInputValues, replace: boolean) => void;
  savedScripts: () => Parameters<typeof restoredScriptItem>[1];
}

/**
 * b10-ui — the chart's one undo history (CC-I11): studies, scripts and chart settings recorded as the operator
 * changes them (a burst within half a second is one step), drawing steps handed to their symbol in the drawing
 * store, undo / redo with their titles, and putting a step's chart back. Moved out of ChartAnalysisPageComponent
 * behaviour for behaviour; the template and the keyboard call it as `chartUndo`, the page's effect feeds it
 * {@link noteUndoable}, and applying a layout calls {@link rebase}.
 */
export class ChartUndoController {
  constructor(private readonly deps: ChartUndoDeps) {
    this.owner = this.reader();
  }

  readonly undoHistory = new UndoHistory();
  // A return to the same reader after a switch starts a new history.
  private readonly reader = computed(() => ({ id: this.deps.readerIdentity?.() }));
  private owner: { id?: string };

  // Keep per-price result updates out of the chart snapshot comparison.
  private readonly ownedKeys = computed(
    () => {
      const reader = this.reader().id;
      return new Set(
        this.deps.attachments
          .rows()
          .flatMap(({ key, run, pending, definition }) =>
            reader && (run ?? pending ?? definition)?.reader === reader ? [key] : [],
          ),
      );
    },
    { equal: (a, b) => a.size === b.size && [...a].every((key) => b.has(key)) },
  );

  private ownsScript(key: string): boolean {
    return !this.deps.readerIdentity || this.ownedKeys().has(key);
  }

  /** Also checked by commands that can beat the page effect. Drawing
   * steps stay with the drawing store and its per-symbol history. */
  syncReader(): void {
    const reader = this.reader();
    if (reader === this.owner) return;
    this.owner = reader;
    clearTimeout(this.undoTimer);
    this.undoPending = this.undoBaseline = null;
    this.undoing = false;
    this.undoHistory.clearChart();
  }

  /** What undo covers of the chart as it stands (studies, scripts, settings), changing only when that changes. */
  readonly undoableState = computed(
    () => {
      const state = undoableOf(this.deps.captureState());
      state.scripts = state.scripts.filter((w) => this.ownsScript(w.key));
      return state;
    },
    {
      equal: sameUndoable,
    },
  );
  /** The chart as the last recorded step left it. */
  private undoBaseline: UndoableChart | null = null;
  /** The chart before a burst of changes still settling; recorded as one step when it settles. */
  private undoPending: UndoableChart | null = null;
  private undoTimer: ReturnType<typeof setTimeout> | undefined;
  /** True while an undo / redo puts the chart back: that is not a new step. */
  private undoing = false;

  /** A drawing step ends the previous burst, even inside its 500 ms delay. */
  recordDrawing(symbol: string): void {
    if (this.deps.drawingSymbols) this.commitUndoStep();
    const depth = this.deps.drawingSymbols ? this.deps.drawings.undoDepth?.(symbol) : undefined;
    this.undoHistory.record({ kind: 'drawing', symbol }, depth);
  }

  /** List rows, titles and buttons must reject a previous reader immediately. */
  readonly undoApplies = (e: UndoEntry): boolean =>
    e.kind === 'chart'
      ? this.reader() === this.owner
      : (this.deps.drawingSymbols?.().has(e.symbol) ?? e.symbol === this.deps.symbol());

  readonly undoTitle = computed(() => {
    this.undoHistory.revision();
    const e = this.undoHistory.peekUndo(this.undoApplies);
    return e ? `Undo ${this.undoEntryLabel(e)} (⌘Z)` : 'Nothing to undo';
  });
  readonly redoTitle = computed(() => {
    this.undoHistory.revision();
    const e = this.undoHistory.peekRedo(this.undoApplies);
    return e ? `Redo ${this.undoEntryLabel(e)} (⇧⌘Z)` : 'Nothing to redo';
  });
  readonly canUndo = computed(() => {
    this.undoHistory.revision();
    this.deps.drawings.canUndo();
    return this.undoHistory.peekUndo(this.undoApplies) !== null;
  });
  readonly canRedo = computed(() => {
    this.undoHistory.revision();
    this.deps.drawings.canRedo();
    return this.undoHistory.peekRedo(this.undoApplies) !== null;
  });

  /**
   * C13: the history as the visible list shows it — chart steps and editable drawing steps, the
   * one it stands on marked, the undone ones after it. Read-only: {@link jumpTo} moves along it.
   */
  readonly undoList = computed<UndoListView>(() => {
    this.undoHistory.revision();
    this.deps.drawings.canUndo();
    this.deps.drawings.canRedo();
    const view = buildUndoList(this.undoHistory.timeline(this.undoApplies));
    return (this.deps.drawingSymbols?.().size ?? 1) > 1 ? { ...view, newestFirst: true } : view;
  });

  /**
   * C13: the list's row `position` clicked — Undo or Redo as many times as it is away, each exactly as ⌘Z / ⇧⌘Z would
   * take it (same order, same drawing hand-off, same restore). A burst still settling is recorded first; if that ended
   * the redo steps, a row among them is gone and nothing happens.
   */
  jumpTo(position: number): void {
    const before = this.undoList();
    const revision = this.undoHistory.revision();
    this.commitUndoStep();
    const now = this.undoList();
    if (this.undoHistory.revision() !== revision && position > before.current) return;
    const plan = jumpPlan(now.current, position, now.rows.length);
    if (!plan) return;
    for (let i = 0; i < plan.times; i++) {
      const has =
        plan.op === 'undo'
          ? this.undoHistory.peekUndo(this.undoApplies)
          : this.undoHistory.peekRedo(this.undoApplies);
      if (!has) return;
      if (plan.op === 'undo') this.undo();
      else this.redo();
    }
  }

  private undoEntryLabel(e: UndoEntry): string {
    return e.kind === 'drawing' ? 'drawing' : e.label;
  }

  // The source behind a saved id is resolved again when restored. A
  // verification landing on its own must not create a step and erase
  // Redo. Keep the full definitions in both snapshots for the layout.
  private sameEdit(a: UndoableChart, b: UndoableChart): boolean {
    if (!this.deps.restoreSavedScript) return sameUndoable(a, b);
    const scripts = a.scripts.map((w, index) => {
      const next = b.scripts[index];
      return savedIdOfKey(w.key) !== null &&
        next?.key === w.key &&
        sameInputValues(w.values, next.values) &&
        JSON.stringify(w.display ?? {}) === JSON.stringify(next.display ?? {})
        ? next
        : w;
    });
    return sameUndoable({ ...a, scripts }, b);
  }

  /** The undoable chart changed: a new step once the burst settles (not while a layout or an undo is applied). */
  noteUndoable(now: UndoableChart): void {
    this.syncReader();
    if (!this.deps.restored() || this.deps.applyingState() || this.undoing) {
      if (!this.undoPending) this.undoBaseline = now;
      return;
    }
    if (!this.undoBaseline) {
      this.undoBaseline = now;
      return;
    }
    if (this.sameEdit(this.undoBaseline, now)) {
      this.undoBaseline = now;
      return;
    }
    this.undoPending ??= this.undoBaseline;
    this.undoBaseline = now;
    clearTimeout(this.undoTimer);
    this.undoTimer = setTimeout(() => this.commitUndoStep(), 500);
  }

  commitUndoStep(): void {
    this.syncReader();
    clearTimeout(this.undoTimer);
    const before = this.undoPending;
    const after = this.undoBaseline;
    this.undoPending = null;
    if (!before || !after || this.sameEdit(before, after)) return;
    this.undoHistory.record({
      kind: 'chart',
      before,
      after,
      label: describeChange(before, after, (i) => this.deps.labelFor(i)),
    });
  }

  // The outstanding burst and both sides of the chart history can
  // still restore removed scripts. Read the stack only when it changes.
  private readonly historyScripts = computed(() => {
    this.undoHistory.revision();
    const { done, undone } = this.undoHistory.timeline();
    const keys = new Set<string>();
    for (const entry of [...done, ...undone]) {
      if (entry.kind !== 'chart') continue;
      for (const state of [entry.before, entry.after])
        for (const script of state.scripts) keys.add(script.key);
    }
    return keys;
  });

  retainedScriptKeys(): Set<string> {
    if (this.reader() !== this.owner) return new Set();
    const keys = new Set(this.historyScripts());
    for (const state of [this.undoPending, this.undoBaseline])
      for (const script of state?.scripts ?? []) keys.add(script.key);
    return keys;
  }

  /** Ctrl+Z, the toolbar and the context menu: the newest step that applies to this chart goes back. */
  undo(): void {
    this.commitUndoStep();
    const e = this.undoHistory.undo(this.undoApplies);
    if (!e) return;
    if (e.kind === 'chart') this.restoreUndoable(e.before);
    else if (this.deps.drawingSymbols) this.deps.drawings.undo(e.symbol);
    else this.deps.drawings.undo();
  }

  redo(): void {
    this.commitUndoStep();
    const e = this.undoHistory.redo(this.undoApplies);
    if (!e) return;
    if (e.kind === 'chart') this.restoreUndoable(e.after);
    else if (this.deps.drawingSymbols) this.deps.drawings.redo(e.symbol);
    else this.deps.drawings.redo();
  }

  /**
   * Another layout's chart was applied: its steps are not this one's to undo (drawing steps stay, they are per
   * symbol), and the chart as it now reads is the baseline.
   */
  rebase(): void {
    this.owner = this.reader();
    clearTimeout(this.undoTimer);
    this.undoPending = null;
    this.undoBaseline = this.undoableState();
    this.undoHistory.clearChart();
  }

  /** The page is going: a burst still settling is not recorded. */
  dispose(): void {
    clearTimeout(this.undoTimer);
  }

  /**
   * Put the chart's studies, scripts and settings back as `u` held them. Scripts that left come back (run again
   * with their inputs), scripts that came go, scripts whose inputs changed run again with the old ones; a change of
   * display only is applied in place.
   */
  private restoreUndoable(u: UndoableChart): void {
    const d = this.deps;
    const owner = this.owner;
    this.undoing = true;
    try {
      d.applyChartSettings(u.settings);
      d.active.set(u.indicators.map((i) => ({ ...i, params: { ...i.params } })));
      const target = new Map(u.scripts.map((w) => [w.key, w]));
      for (const w of d.workspaceScripts())
        if (!target.has(w.key) && this.ownsScript(w.key)) d.removeScriptFromChart(w.key);
      for (const w of u.scripts) {
        const row = d.attachments.find(w.key);
        if (row && !this.ownsScript(w.key)) continue;
        const run = row?.run;
        const restoreSaved = savedIdOfKey(w.key) !== null ? d.restoreSavedScript : undefined;
        if (run) {
          const sameInputs = restoreSaved
            ? sameInputValues(run.values, w.values)
            : JSON.stringify(run.values) === JSON.stringify(w.values);
          const sameDisplay = JSON.stringify(run.display ?? {}) === JSON.stringify(w.display ?? {});
          if (sameInputs && sameDisplay) continue;
          // The reader-aware history takes its baseline in a microtask.
          // Every script must already have the step's settings by then,
          // including editor copies and strategies that need no lookup.
          if (sameInputs || d.restoreSavedScript)
            d.attachments.updateRuns((list) =>
              list.map((r) =>
                r === run
                  ? {
                      ...r,
                      values: sameInputs ? r.values : { ...w.values },
                      display: w.display ? { ...w.display } : undefined,
                    }
                  : r,
              ),
            );
          if (sameInputs) continue;
          if (restoreSaved && (row.retry?.kind === 'read' || row.requestedVersion !== undefined)) {
            restoreSaved(w);
            continue;
          }
        }
        // The catalogue and the history snapshot can both predate an
        // announced save. The new number must join its detail before
        // running, even if the old attachment was removed mid-read.
        if (!run && restoreSaved) {
          const reader = d.readerIdentity?.();
          // Another step may only change chart style or script display.
          // Leave the accepted definition and in-flight work together.
          if (
            row?.pending &&
            row.definition &&
            row.definition.reader === reader &&
            sameInputValues(row.pending.values, w.values)
          ) {
            d.attachments.updateWaitingDisplay(row.definition.workspace, w.display);
            continue;
          }
          d.attachments.stage(w, reader);
          d.attachments.updateDefinition(w, { refresh: true });
          restoreSaved(w);
          continue;
        }
        const item = run?.item ?? restoredScriptItem(w, d.savedScripts());
        if (!run) d.attachments.stage(w, d.readerIdentity?.(), item);
        d.runScript(item, { ...w.values }, true);
      }
    } finally {
      queueMicrotask(() => {
        if (owner !== this.reader()) return;
        this.undoBaseline = this.undoableState();
        this.undoing = false;
      });
    }
  }
}
