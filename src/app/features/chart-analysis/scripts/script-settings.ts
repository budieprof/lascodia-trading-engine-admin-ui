import { computed, linkedSignal, signal, type Signal, type WritableSignal } from '@angular/core';
import type { Observable } from 'rxjs';

import type {
  ScriptInputDto,
  ScriptInputValues,
  ScriptStrategyPropertyOverrides,
} from '@core/api/scripting.types';
import { sameInputValues, withSavedDefaults } from '@features/scripting/pine/pine-inputs';
import { savedScriptId, type ChartScriptItem, type SavedChartScript } from './chart-script.service';
import { ownsPanelScript } from '../workspace/chart-panels';
import {
  readTemplates,
  templateScope,
  withTemplate,
  withoutTemplate,
  writeTemplates,
  type ScriptInputTemplate,
  type ScriptInputTemplates,
} from './script-input-templates';

/** A Pine run on the chart, as far as its Settings dialog reads it. */
export interface SettingsRun {
  reader?: string | null;
  item: ChartScriptItem;
  result: { inputs: readonly ScriptInputDto[]; title?: string };
  /** The input overrides the script runs with. */
  values: ScriptInputValues;
}

/** What the Settings dialog needs of the page. */
export interface ScriptSettingsHost {
  /** Omitted on the original chart. A null reader cannot use a previous reader's run. */
  reader?: () => string | null;
  canRead?: () => boolean;
  canReadStrategy?: () => boolean;
  canWrite?: () => boolean;
  /** An explicit run of a script on the chart with these overrides (supersedes the one in flight). */
  run(item: ChartScriptItem, values: ScriptInputValues): void;
  /** A strategy property edit keeps the same saved script attached. */
  propertiesChanged?(previous: ChartScriptItem, next: ChartScriptItem): void;
  /** An engine strategy's stored inputs (`GET strategy/{id}`). */
  storedInputs(strategyId: number): Observable<ScriptInputValues>;
  /** "Save as default" for a script in "My scripts". */
  saveDefault(id: string, values: ScriptInputValues): Observable<SavedChartScript>;
  notify(kind: 'success' | 'error', message: string): void;
  /**
   * Where named input templates are kept (the engine-synced chart prefs, PC-I12). Absent: they last
   * as long as the page.
   */
  prefs?: Pick<Storage, 'getItem' | 'setItem'>;
}

/**
 * The page's side of a Pine script's Settings dialog (TradingView's study Settings): which script's
 * dialog is open, the inputs it shows, and new values applied to the script on the chart.
 *
 * The page owns the runs; this only reads and updates them. Kept free of Angular injection so the
 * chip → dialog → re-run wiring is testable without the page.
 */
export class ScriptSettings<R extends SettingsRun> {
  // Ids repeat across organisations. Keep both the values and the in-flight
  // markers with their reader, including while the old runs are being retired.
  private readonly allowed = computed(() => this.host.canRead?.() ?? true);
  private readonly strategies = computed(() => this.host.canReadStrategy?.() ?? this.allowed());
  // A sent default save belongs to its viewer even if write access
  // changes. Only a new submission needs the operator grant.
  private readonly writable = computed(() => this.allowed() && (this.host.canWrite?.() ?? true));
  private readonly writes = computed(() => ({
    reader: this.host.reader?.(),
    allowed: this.allowed(),
    saving: signal(false),
  }));
  private readonly state = computed(() => ({
    reader: this.host.reader?.(),
    allowed: this.strategies(),
    stored: signal<Record<number, ScriptInputValues>>({}),
    reading: new Set<number>(),
  }));
  private canUse(run: SettingsRun): boolean {
    const { reader, allowed } = this.state();
    return (
      ownsPanelScript(run, reader) &&
      (run.item.strategyId != null
        ? allowed
        : (!run.item.key.startsWith('mine:') && !run.item.editorSavedId) || this.allowed())
    );
  }
  private readonly owned = computed(() => this.runs().filter((r) => this.canUse(r)));
  /**
   * The script whose dialog is open, by its item: an edited copy replacing it, or another layout's
   * script under the same key, is another script. Once its run leaves the chart the dialog is over,
   * so the same script added back later does not reopen it.
   */
  private readonly item = linkedSignal<R[], ChartScriptItem | null>({
    source: () => this.owned(),
    computation: (runs, previous) => {
      const item = previous?.value ?? null;
      return item && runs.some((r) => r.item === item) ? item : null;
    },
  });
  /** Distinguishes openings even when the same item is closed and reopened before render. */
  readonly dialogId = signal(0);
  /** The open dialog's run. */
  readonly run = computed(() => {
    const item = this.item();
    return item ? (this.owned().find((r) => r.item === item) ?? null) : null;
  });
  /**
   * The open dialog's inputs ({@link inputsOf}). Compared by content: each live re-run brings an
   * equal copy, which must not re-render the form.
   */
  readonly inputs = computed<readonly ScriptInputDto[] | null>(() => this.inputsOf(this.run()), {
    equal: (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b),
  });
  /** A "Save as default" is on its way. */
  readonly saving = computed(() => this.writes().saving());
  /** The script whose dialog asks for its `confirm = true` inputs, as it was just added (PC-I12). */
  private readonly confirmFor = signal<ChartScriptItem | null>(null);
  /** The open dialog asks for the script's `confirm = true` inputs: Cancel takes it off the chart. */
  readonly confirming = computed(() => {
    const item = this.item();
    return item !== null && this.confirmFor() === item;
  });
  /** Every script's named input templates ({@link templates}), read when a dialog opens. */
  private readonly templateStore = signal<ScriptInputTemplates>({});
  /** The open dialog's script's named input templates, newest first. */
  readonly templates = computed<readonly ScriptInputTemplate[]>(() => {
    const run = this.run();
    return run ? (this.templateStore()[this.scopeOf(run)] ?? []) : [];
  });

  private readonly runs: Signal<R[]>;
  private readonly updateRuns: (fn: (runs: R[]) => R[]) => void;
  constructor(
    source: WritableSignal<R[]> | { runs: Signal<R[]>; updateRuns(fn: (runs: R[]) => R[]): void },
    private readonly host: ScriptSettingsHost,
  ) {
    this.runs = typeof source === 'function' ? source : source.runs;
    this.updateRuns =
      typeof source === 'function' ? (fn) => source.update(fn) : (fn) => source.updateRuns(fn);
  }

  /**
   * The gear on a Pine chip (or a double-click on its name). `confirm`: the script was just added
   * and declares `confirm = true` inputs — the dialog asks for those (TradingView's prompt on add).
   */
  open(key: string, confirm = false): void {
    const run = this.owned().find((r) => r.item.key === key);
    if (!run) {
      if (key.startsWith('strategy:') && !this.strategies())
        this.host.notify('error', 'Strategy settings need strategies.read.');
      else if (!this.allowed())
        this.host.notify('error', 'Saved script settings need access.viewer.');
      return;
    }
    if (this.item() !== run.item) this.dialogId.update((id) => id + 1);
    this.item.set(run.item);
    this.confirmFor.set(confirm ? run.item : null);
    if (this.host.prefs) this.templateStore.set(readTemplates(this.host.prefs));
    this.loadStoredInputs(run.item);
  }

  /** "Save as…": the dialog's inputs under a name, for this script on any chart. */
  saveTemplate(key: string, name: string, values: ScriptInputValues): void {
    const run = this.owned().find((r) => r.item.key === key);
    if (!run) return;
    const next = withTemplate(this.templateStore(), this.scopeOf(run), name, values);
    if (!next) return;
    this.templateStore.set(next);
    writeTemplates(this.host.prefs, next);
    this.host.notify('success', `Saved the inputs as “${name.trim()}”.`);
  }

  deleteTemplate(key: string, name: string): void {
    const run = this.owned().find((r) => r.item.key === key);
    if (!run) return;
    const next = withoutTemplate(this.templateStore(), this.scopeOf(run), name);
    this.templateStore.set(next);
    writeTemplates(this.host.prefs, next);
  }

  private scopeOf(run: SettingsRun): string {
    return templateScope(run.item, run.result.title);
  }

  /**
   * A run's inputs with the defaults it runs on — what "unchanged" means for each of them. An
   * engine strategy's stored inputs are its defaults: every run applies them beneath the chart's
   * overrides, so a value equal to its SOURCE's default is still a change to send while the stored
   * one differs. Null while those are read ({@link loadStoredInputs}): a form that showed the source's
   * defaults meanwhile would show values the strategy does not run with.
   */
  inputsOf(run: SettingsRun | null): readonly ScriptInputDto[] | null {
    if (!run || !this.canUse(run)) return null;
    const id = run.item.strategyId;
    if (id === undefined || id === null) return run.result.inputs;
    const stored = this.state().stored();
    return id in stored ? withSavedDefaults(run.result.inputs, stored[id]) : null;
  }

  /** Read an engine strategy's stored inputs (`GET strategy/{id}`), once per id; others have none. */
  loadStoredInputs(item: ChartScriptItem): void {
    const id = item.strategyId;
    const state = this.state();
    if (!state.allowed || id == null || id in state.stored() || state.reading.has(id)) return;
    if (state.reader !== undefined && !this.owned().some((run) => run.item === item)) return;
    state.reading.add(id);
    const finish = (inputs: ScriptInputValues) => {
      if (state !== this.state()) return;
      state.reading.delete(id);
      state.stored.update((m) => ({ ...m, [id]: inputs }));
    };
    this.host.storedInputs(id).subscribe({
      next: finish,
      // Unreadable: the source's defaults, rather than a dialog that never shows its inputs.
      error: () => finish({}),
    });
  }

  close(): void {
    this.item.set(null);
    this.confirmFor.set(null);
  }

  /** Only a script saved in the engine ("My scripts") can keep default inputs. */
  canSaveDefault(item: ChartScriptItem): boolean {
    return this.writable() && savedScriptId(item) !== null;
  }

  /**
   * New values from the dialog. The script runs with them at once — an explicit run, superseding
   * the one in flight — and they are its values from now: live re-runs, a symbol switch, more
   * history and the saved layout take them without waiting for this run to land.
   */
  apply(key: string, values: ScriptInputValues): void {
    const run = this.owned().find((r) => r.item.key === key);
    if (!run) return;
    if (!sameInputValues(run.values, values))
      this.updateRuns((runs) => runs.map((r) => (r === run ? { ...r, values } : r)));
    this.host.run(run.item, values);
  }

  /**
   * PC-I5: the Strategy Tester's Properties — re-run the strategy at once with these `strategy()`
   * overrides (`{}` = the script's own again). They ride on its chart item, so its later runs (live
   * re-runs, a symbol switch, Bar Replay) keep them for this chart session.
   */
  applyProperties(key: string, properties: ScriptStrategyPropertyOverrides): void {
    const run = this.owned().find((r) => r.item.key === key);
    if (!run || run.item.kind !== 'strategy') return;
    const { strategyProperties: _previous, ...rest } = run.item;
    const item: ChartScriptItem = Object.keys(properties).length
      ? { ...rest, strategyProperties: { ...properties } }
      : rest;
    this.host.propertiesChanged?.(run.item, item);
    this.updateRuns((runs) => runs.map((r) => (r === run ? { ...r, item } : r)));
    this.host.run(item, run.values);
  }

  /** "Save as default": a copy of this saved script added to a chart starts with these values. */
  saveDefault(key: string, values: ScriptInputValues): void {
    const run = this.owned().find((r) => r.item.key === key);
    const id = run ? savedScriptId(run.item) : null;
    if (id === null || this.saving()) return;
    const state = this.writes();
    if (!state.allowed || !this.writable()) {
      this.host.notify('error', 'Saving defaults needs access.operator.');
      return;
    }
    state.saving.set(true);
    this.host.saveDefault(id, values).subscribe({
      next: (saved) => {
        if (state !== this.writes()) return;
        state.saving.set(false);
        this.host.notify(
          'success',
          Object.keys(values).length
            ? `Saved as the default inputs of “${saved.name}”.`
            : `“${saved.name}” starts with its own defaults again.`,
        );
      },
      error: (e: Error) => {
        if (state !== this.writes()) return;
        state.saving.set(false);
        this.host.notify('error', e?.message || 'Saving the default inputs failed.');
      },
    });
  }
}
