import type { WritableSignal } from '@angular/core';

import type { NotificationService } from '@core/notifications/notification.service';
import type { ScriptDialogService } from '@features/scripting/shared/script-dialog.service';
import type { ActiveIndicator, ChartHostComponent } from '../../chart/chart-host.component';
import { toCsv } from '../../chart/snapshot';
import { askName, confirmDelete } from '../../dialog/chart-dialogs';
import type { ChartLayoutStore, StudyTemplate } from '../../workspace/layout-store.service';
import type { ChartWorkspaceSync } from '../../workspace/workspace-sync.service';
import type { ChartWorkspaceState } from '../../workspace/workspace-state';
import { resetPlan } from '../../workspace/layout-versions/layout-reset';
import {
  describeVersion,
  dropVersion,
  forgetVersions,
  listVersions,
  type LayoutVersionCopy,
  previousVersion,
  rememberVersion,
  replacementOptions,
  restorableState,
} from '../../workspace/layout-versions/previous-versions';

interface RestoreEntry {
  layoutId: number;
  copy: LayoutVersionCopy;
  label: string;
  description: string;
}

const COPY_LABELS: Record<LayoutVersionCopy['reason'], string> = {
  session: 'Session start',
  reset: 'Before reset',
  restore: 'Before restore',
  deleted: 'Before deletion',
  unconfirmed: 'Unconfirmed edit',
  'conflict-mine': 'My edit',
  'conflict-theirs': 'Other change',
};

/** What the layout / template / export actions use on the chart page. */
export interface ChartLayoutActionsDeps {
  /** The toolbar's layout menu: every action that leaves it closes it. */
  layoutMenuOpen: WritableSignal<boolean>;
  /** The studies on the chart (a template saves and restores them). */
  active: WritableSignal<ActiveIndicator[]>;
  isFullscreen: WritableSignal<boolean>;
  /** `SYMBOL · 1h · Candles`, as the chart's title reads. */
  title: () => string;
  /** `SYMBOL-1h`, the start of an export's file name. */
  fileStem: () => string;
  closeContextMenu: () => void;
  host: () => Pick<ChartHostComponent, 'snapshotCanvas' | 'exportRows'> | undefined;
  /** Present only on the readability chart. A refusal is final, including for assistant commands. */
  reviewExport?: (target: 'png' | 'copy' | 'csv') => { ok: boolean; message: string };
  workspace: Pick<
    ChartWorkspaceSync,
    'newLayout' | 'rename' | 'duplicate' | 'switchTo' | 'remove' | 'layouts' | 'active'
  > &
    Partial<Pick<ChartWorkspaceSync, 'incoming'>>;
  layoutStore: Pick<ChartLayoutStore, 'saveTemplate' | 'instantiate' | 'removeTemplate'>;
  dialogs: Pick<ScriptDialogService, 'ask' | 'confirm'>;
  notify: Pick<NotificationService, 'success' | 'error'>;
  /**
   * C15: the page's own reading and applying of the open layout (`captureState` / `applyState`). Reset and restore
   * apply through it, and the page's usual capture → `markDirty` then saves the result as an ordinary edit.
   * Absent: reset and restore say they are not available.
   */
  layoutState?: {
    capture(): ChartWorkspaceState;
    apply(state: ChartWorkspaceState): void;
  };
  /** C10: the Pine editor's unsaved buffer, kept across a fullscreen change. */
  beforeFullscreen?: () => void;
  editorBuffer?: { read(): string | null; restore(text: string | null): void };
  /** After a layout was deleted: the page forgets its mode entry and preview (only that layout's). */
  layoutRemoved?: (id: number) => void;
}

/**
 * b9-maint — the chart page's layout menu (server-backed layouts: new / rename / copy / switch / delete), its indicator
 * templates, the image and CSV exports and fullscreen, moved out of ChartAnalysisPageComponent behaviour for behaviour.
 * The template and the assistant's commands call it as `layoutActions`.
 */
export class ChartLayoutActions {
  constructor(private readonly deps: ChartLayoutActionsDeps) {}

  async newLayout(): Promise<void> {
    const d = this.deps;
    d.layoutMenuOpen.set(false);
    const name = await askName(d.dialogs, {
      title: 'New layout',
      label: 'Layout name',
      value: 'Unnamed',
      confirmLabel: 'Create',
    });
    if (name !== null) void d.workspace.newLayout(name);
  }

  private readonly refusedNames = new Map<string, string>();

  renameLayout(): Promise<void> {
    return this.nameLayout('rename');
  }

  duplicateLayout(): Promise<void> {
    return this.nameLayout('duplicate');
  }

  private async nameLayout(action: 'rename' | 'duplicate'): Promise<void> {
    const d = this.deps;
    const source = d.workspace.active();
    const incoming = d.workspace.incoming?.();
    const key = `${source.id}:${action}`;
    const draft = this.refusedNames.get(key);
    d.layoutMenuOpen.set(false);
    const name = await askName(
      d.dialogs,
      action === 'rename'
        ? {
            title: 'Rename layout',
            label: 'Layout name',
            value: draft ?? source.name,
            confirmLabel: 'Rename',
          }
        : {
            title: 'Copy layout',
            message: 'The copy keeps this layout’s symbol, studies, scripts and drawings settings.',
            label: 'Name of the copy',
            value: draft ?? `${source.name} copy`,
            confirmLabel: 'Copy',
          },
    );
    if (name === null) return;
    if (!d.layoutState) {
      void d.workspace[action](name);
      return;
    }
    // A local autosave changes the version, never the layout identity.
    // A newly applied chart or a competing rename still needs review.
    this.refusedNames.set(key, name);
    const current = d.workspace.active();
    if (
      current.id !== source.id ||
      source.name !== current.name ||
      d.workspace.incoming?.() !== incoming
    ) {
      d.notify.error('The open layout changed. Review it before trying again.');
      return;
    }
    if (await d.workspace[action](name)) this.refusedNames.delete(key);
  }

  switchLayout(id: number): void {
    this.deps.layoutMenuOpen.set(false);
    void this.deps.workspace.switchTo(id);
  }

  removeLayout(id: number, ev: Event): void {
    ev.stopPropagation();
    const l = this.deps.workspace.layouts().find((x) => x.id === id);
    void confirmDelete(this.deps.dialogs, `layout “${l?.name ?? id}”`).then(async (yes) => {
      if (!yes) return;
      if (!(await this.deps.workspace.remove(id))) return;
      // Only the deleted layout's copies and mode entry go; every other layout keeps its own.
      forgetVersions(id);
      this.deps.layoutRemoved?.(id);
    });
  }

  /** The layout menu's line under "Restore previous version": what would come back, or why nothing can. */
  previousVersionText(): string {
    const id = this.deps.workspace.active().id;
    if (id === null) return 'This layout is not saved yet, so no previous version is kept.';
    const copy = previousVersion(id);
    return copy ? describeVersion(copy) : 'No previous version is kept on this device.';
  }

  /** The first copy has its own shortcut. Older recovery copies remain
   * selectable even after another session has started. */
  olderVersions(): RestoreEntry[] {
    return this.versionEntries().slice(1);
  }

  versionEntries(): RestoreEntry[] {
    const layoutId = this.deps.workspace.active().id;
    if (layoutId === null) return [];
    return listVersions(layoutId).map((copy) => ({
      layoutId,
      copy,
      label: COPY_LABELS[copy.reason] ?? 'Saved copy',
      description: describeVersion(copy),
    }));
  }

  async deleteVersion(entry: RestoreEntry): Promise<boolean> {
    const d = this.deps;
    d.layoutMenuOpen.set(false);
    const { layoutId, copy } = entry;
    if (d.workspace.active().id !== layoutId) return false;
    if (
      !(await confirmDelete(
        d.dialogs,
        'this recovery copy',
        entry.description + '. This cannot be undone.',
      ))
    )
      return false;
    if (d.workspace.active().id !== layoutId || !dropVersion(layoutId, copy)) {
      d.notify.error('Could not delete that copy. Check the open layout and its recovery copies.');
      return false;
    }
    d.notify.success('Recovery copy deleted.');
    return true;
  }

  readonly chooseReplacement = async (
    copies: LayoutVersionCopy[],
  ): Promise<LayoutVersionCopy | null> => {
    const d = this.deps;
    const { choice } = await d.dialogs.ask({
      title: 'Which recovery copy should be replaced?',
      message:
        'There is no room for another copy. Choose one to replace or cancel to keep them all.',
      details: copies.map((c, i) => `${i + 1}. ${describeVersion(c)}`),
      choices: copies.map((_, i) => ({ id: String(i + 1), label: `Copy ${i + 1}` })),
      tone: 'danger',
    });
    const copy = copies[Number(choice) - 1];
    if (!copy) return null;
    const yes = await d.dialogs.confirm({
      title: 'Replace this recovery copy?',
      message: 'The new recovery copy will take its place. This cannot be undone.',
      details: [describeVersion(copy)],
      confirmLabel: 'Replace copy',
      cancelLabel: 'Keep it',
      tone: 'danger',
    });
    return yes ? copy : null;
  };

  /** Regaining focus while the confirmation is open can bring in another layout or revision. */
  private stillOpen(id: number | null, version: number): boolean {
    const current = this.deps.workspace.active();
    if (current.id === id && current.version === version) return true;
    this.deps.notify.error('The open layout changed. Review it before trying again.');
    return false;
  }

  /**
   * C15 · reset the OPEN layout to the default chart, after a confirmation that lists what is kept and what goes. The
   * current state is kept first as the layout's previous version; nothing of any other layout is touched.
   */
  async resetLayout(): Promise<boolean> {
    const d = this.deps;
    d.layoutMenuOpen.set(false);
    const { id, name, version } = d.workspace.active();
    if (!d.layoutState) {
      d.notify.error('Reset is not available on this page yet.');
      return false;
    }
    const current = d.layoutState.capture();
    const plan = resetPlan(current);
    const yes = await d.dialogs.confirm({
      title: `Reset layout “${name}”?`,
      message:
        'This layout goes back to the default chart. Your other layouts are not changed. ' +
        '“Restore previous version” brings this one back.',
      details: [`Kept: ${plan.kept.join('; ')}`, `Cleared: ${plan.cleared.join('; ')}`],
      confirmLabel: 'Reset this layout',
      cancelLabel: 'Keep it',
      tone: 'danger',
    });
    if (!yes || !this.stillOpen(id, version)) return false;
    let kept = rememberVersion(id, version, current, 'reset');
    if (!kept) {
      const options = replacementOptions(id, version, current, 'reset');
      if (options.length) {
        const choice = await this.chooseReplacement(options);
        if (!choice || !this.stillOpen(id, version)) return false;
        kept = rememberVersion(id, version, current, 'reset', Date.now(), choice);
        if (!kept) {
          d.notify.error('Could not replace that copy. Nothing was reset.');
          return false;
        }
      }
    }
    if (!kept) {
      const go = await d.dialogs.confirm({
        title: 'No copy could be kept',
        message: 'This browser could not keep a recovery copy. You cannot undo this reset.',
        confirmLabel: 'Reset anyway',
        cancelLabel: 'Keep it',
        tone: 'danger',
      });
      if (!go || !this.stillOpen(id, version)) return false;
    }
    d.layoutState.apply(plan.state);
    d.notify.success(
      kept
        ? `Layout “${name}” reset. Restore previous version brings it back.`
        : `Layout “${name}” reset without a recovery copy.`,
    );
    return true;
  }

  /**
   * C15 · restore the selected copy of the open layout, defaulting to the newest.
   * The state replaced is kept in turn, so a restore can itself be undone. This device's sizes are kept.
   */
  async restorePreviousVersion(selected?: RestoreEntry): Promise<boolean> {
    const d = this.deps;
    d.layoutMenuOpen.set(false);
    const { id, name, version } = d.workspace.active();
    if (selected && selected.layoutId !== id) {
      d.notify.error('The open layout changed. Review it before trying again.');
      return false;
    }
    const copy = selected?.copy ?? previousVersion(id);
    if (id === null || !copy) {
      d.notify.error(this.previousVersionText());
      return false;
    }
    if (!d.layoutState) {
      d.notify.error('Restore is not available on this page yet.');
      return false;
    }
    const yes = await d.dialogs.confirm({
      title: selected
        ? `Restore this copy of “${name}”?`
        : `Restore the previous version of “${name}”?`,
      message: 'The layout as it is now is kept, so you can come back to it the same way.',
      details: [describeVersion(copy)],
      confirmLabel: 'Restore',
      cancelLabel: 'Cancel',
    });
    if (!yes || !this.stillOpen(id, version)) return false;
    const now = d.layoutState.capture();
    const at = Math.max(Date.now(), copy.keptAt + 1);
    let kept = rememberVersion(id, version, now, 'restore', at);
    if (!kept) {
      const options = replacementOptions(id, version, now, 'restore', at);
      if (options.length) {
        const choice = await this.chooseReplacement(options);
        if (!choice || !this.stillOpen(id, version)) return false;
        kept = rememberVersion(id, version, now, 'restore', at, choice);
      }
    }
    if (!kept) {
      d.notify.error('This browser could not keep the current layout. Nothing was restored.');
      return false;
    }
    d.layoutState.apply(restorableState(id, copy));
    d.notify.success(`Previous version of “${name}” restored.`);
    return true;
  }

  async saveTemplate(): Promise<void> {
    const d = this.deps;
    if (d.active().length === 0) return;
    d.layoutMenuOpen.set(false);
    const name = await askName(d.dialogs, {
      title: 'Save indicator template',
      message: 'The studies on this chart, with their inputs and styles.',
      label: 'Template name',
      value: 'My studies',
      confirmLabel: 'Save',
    });
    if (name !== null) d.layoutStore.saveTemplate(name, d.active());
  }

  applyTemplate(template: StudyTemplate): void {
    this.deps.layoutMenuOpen.set(false);
    this.deps.active.set(this.deps.layoutStore.instantiate(template));
  }

  removeTemplate(id: string, ev: Event): void {
    ev.stopPropagation();
    this.deps.layoutStore.removeTemplate(id);
  }

  private exportName(ext: string): string {
    return `${this.deps.fileStem()}-${new Date()
      .toISOString()
      .slice(0, 16)
      .replace(/[:T]/g, '')}.${ext}`;
  }

  /**
   * Download the chart as a PNG — the chart with its legend, the scripts' tables and a title
   * (CC-22). Says when it could not: the assistant's chart.snapshot reported success with no image.
   */
  takeSnapshot(): { ok: boolean; message: string } {
    const d = this.deps;
    d.closeContextMenu();
    if (d.reviewExport) return d.reviewExport('png');
    const canvas = d.host()?.snapshotCanvas(d.title());
    let data: string | null = null;
    try {
      data = canvas ? canvas.toDataURL('image/png') : null;
    } catch {
      data = null;
    }
    if (!data || data === 'data:,') {
      const message =
        'The chart could not be captured: it is not drawn yet, or the browser refused.';
      d.notify.error(message);
      return { ok: false, message };
    }
    const name = this.exportName('png');
    const a = document.createElement('a');
    a.href = data;
    a.download = name;
    a.click();
    return { ok: true, message: `Snapshot saved as ${name}.` };
  }

  /** Copy the snapshot to the clipboard as an image (CC-I7), where the browser allows it. */
  async copySnapshot(): Promise<void> {
    const d = this.deps;
    d.closeContextMenu();
    if (d.reviewExport) {
      d.reviewExport('copy');
      return;
    }
    const canvas = d.host()?.snapshotCanvas(d.title());
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!canvas) {
      d.notify.error('The chart could not be captured: it is not drawn yet.');
      return;
    }
    if (!clipboard?.write || typeof ClipboardItem === 'undefined') {
      d.notify.error('This browser does not allow copying images; use Save image instead.');
      return;
    }
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('no image');
      await clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      d.notify.success('Chart image copied to the clipboard.');
    } catch {
      d.notify.error('The image could not be copied to the clipboard.');
    }
  }

  /**
   * Download the chart's data as CSV (CC-I7): each bar's UTC time, prices and volume, and every
   * value the data window lists for it — studies, and scripts' plots when they provide them.
   */
  exportChartData(): void {
    const d = this.deps;
    d.closeContextMenu();
    if (d.reviewExport) {
      d.reviewExport('csv');
      return;
    }
    const rows = d.host()?.exportRows() ?? [];
    if (rows.length < 2) {
      d.notify.error('There are no bars to export yet.');
      return;
    }
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = this.exportName('csv');
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  async toggleFullscreen(): Promise<void> {
    const el = document.querySelector('.chart-page');
    if (!el) return;
    // C10: the Pine editor's unsaved text must survive entering or leaving fullscreen.
    this.deps.beforeFullscreen?.();
    const buffer = this.deps.editorBuffer?.read() ?? null;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        this.deps.isFullscreen.set(false);
      } else {
        await (el as HTMLElement).requestFullscreen();
        this.deps.isFullscreen.set(true);
      }
    } catch {
      // Fullscreen is refused without a user gesture in some contexts; the
      // chart is perfectly usable without it, so this is not worth surfacing.
    }
    const editor = this.deps.editorBuffer;
    // A draft typed during the browser transition is newer than the snapshot.
    if (editor && buffer !== null && editor.read() === null) editor.restore(buffer);
  }
}
