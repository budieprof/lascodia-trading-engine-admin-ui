import { computed, linkedSignal } from '@angular/core';
import { ownsPanelScript } from '../../workspace/chart-panels';

/** The part of a chart script the editor reads. */
export interface EditorScriptItem {
  key: string;
  name: string;
  pineSource?: string | null;
  editorSavedId?: string;
  editorSavedRevision?: string;
  strategyId?: number | null;
}

/** The part of a chart script run the editor reads. */
export interface EditorScriptRun<I extends EditorScriptItem = EditorScriptItem> {
  reader?: string | null;
  item: I;
  result: { title?: string | null; kind: string };
}

/** What the editor reads on the chart page (accessors, so it can be built before the page's fields). */
export interface ChartEditorStateDeps<I extends EditorScriptItem, R extends EditorScriptRun<I>> {
  reader?: () => string | null;
  /** The dock can expose saved sources, browser drafts and version history. */
  canRead?: () => boolean;
  canReadStrategy?: () => boolean;
  scriptRuns: () => readonly R[];
  /** Scripts whose first run failed: not on the chart yet, but the editor can show (and fix) them. */
  pendingScripts: () => ReadonlyMap<string, { item: I; reader?: string | null }>;
  /** The dock: opening the editor shows it and brings it to the front. */
  dock: { editorOpen: { set(open: boolean): void; (): boolean }; frontDock(which: 'editor'): void };
  /**
   * Read an engine strategy's Pine source; `done` receives it ('' when it has none or the read failed). The page ties
   * the read to its lifetime.
   */
  fetchStrategySource: (id: number, done: (source: string) => void) => void;
}

/**
 * U13 (fu-ui) — the Pine Editor's link to the chart, moved out of the chart page unchanged: which chart script the editor
 * shows ({@link editorKey}, {@link editorTarget}), engine strategy sources fetched once per id, the "cleared" state after
 * the shown script was removed, the editor's current text ({@link editorDraft}) and text pushed into it by the assistant
 * or a layout ({@link assistSource}). The page keeps its old member names as aliases of these signals.
 */
export class ChartEditorState<
  I extends EditorScriptItem = EditorScriptItem,
  R extends EditorScriptRun<I> = EditorScriptRun<I>,
> {
  constructor(private readonly deps: ChartEditorStateDeps<I, R>) {}

  // A fresh owner also gives the dock a new editor instance, including
  // its private undo history. Ordinary updates keep the mounted editor.
  private readonly reader = computed(() =>
    this.deps.canRead?.() === false ? null : this.deps.reader?.(),
  );
  private readonly owner = computed(() => ({ reader: this.reader() }));
  private readonly strategyOwner = computed(() => ({
    owner: this.owner(),
    allowed: this.deps.canReadStrategy?.() ?? true,
  }));
  private readonly activeOwner = computed(() => {
    const owner = this.owner();
    if (
      owner.reader === null ||
      (this.editorKey()?.startsWith('strategy:') && !this.strategyOwner().allowed)
    )
      return null;
    return owner;
  });
  readonly panels = computed(() => {
    const active = this.activeOwner();
    return active ? [active] : [];
  });
  private readonly runs = computed(() => {
    const reader = this.owner().reader;
    const runs = this.deps.scriptRuns();
    return reader === undefined ? runs : runs.filter((r) => ownsPanelScript(r, reader));
  });

  private pending(key: string | null): I | undefined {
    const row = key === null ? undefined : this.deps.pendingScripts().get(key);
    return row && ownsPanelScript(row, this.owner().reader) ? row.item : undefined;
  }

  /** The chart script the editor is showing (its run key), or null for a new script. */
  readonly editorKey = linkedSignal({ source: this.owner, computation: (): string | null => null });
  /** Engine strategy sources, fetched once per id. */
  readonly strategySources = linkedSignal({
    source: this.strategyOwner,
    computation: (): Record<number, string | null> => ({}),
  });
  readonly editorTarget = computed(() => {
    if (!this.activeOwner()) return null;
    const runs = this.runs();
    const key = this.editorKey();
    const run = runs.find((r) => r.item.key === key) ?? null;
    // A script whose first run failed is not on the chart yet, but its source can be fixed here.
    const item = run?.item ?? this.pending(key);
    if (!item) return null;
    const id = item.strategyId ?? null;
    if (id !== null && !this.strategyOwner().allowed) return null;
    const source = item.pineSource ?? (id !== null ? (this.strategySources()[id] ?? null) : null);
    return {
      key: item.key,
      ...(item.editorSavedId ? { editorSavedId: item.editorSavedId } : {}),
      ...(item.editorSavedRevision ? { editorSavedRevision: item.editorSavedRevision } : {}),
      name: run?.result.title || item.name,
      source,
      strategyId: id,
      loading: id !== null && source === null,
    };
  });

  /**
   * The operator removed the script the editor showed: until it is pointed at a script again, the editor opens on the
   * starter template. Saved with the layout's dock, so a reload does not bring a chart script back into it.
   */
  readonly editorCleared = linkedSignal({ source: this.owner, computation: (): boolean => false });

  /** The editor's current text, for the script it shows — kept here so it reads even with the tester in front. */
  readonly editorDraft = linkedSignal({
    source: this.activeOwner,
    computation: (): { key: string | null; text: string } | null => null,
  });
  /** Text the assistant (or a layout, or a draft) wrote, pushed into the editor (a new seq applies it). */
  readonly assistSource = linkedSignal({
    source: this.activeOwner,
    computation: (): { text: string; seq: number } | null => null,
  });
  private assistSeq = 0;

  /** Push text into the editor (a new seq, so the editor applies it even when the text is the same). */
  pushAssist(text: string): void {
    if (!this.activeOwner()) return;
    this.assistSource.set({ text, seq: ++this.assistSeq });
  }

  /** Point the editor at a chart script, loading an engine strategy's source when needed. */
  openScriptSource(key: string | null): void {
    const owner = this.owner();
    if (owner.reader === null) return;
    if (key !== this.editorKey()) this.assistSource.set(null);
    const runs = this.runs();
    // Unlinked, it shows the chart's strategy or newest script — unless a removal cleared it.
    const fallback = this.editorCleared()
      ? null
      : ((runs.find((r) => r.result.kind === 'strategy') ?? runs[runs.length - 1])?.item.key ??
        null);
    const target = key ?? fallback;
    const item = runs.find((r) => r.item.key === target)?.item ?? this.pending(target);
    if (
      owner.reader !== undefined &&
      target &&
      !item &&
      (this.deps.scriptRuns().some((r) => r.item.key === target) ||
        this.deps.pendingScripts().has(target))
    )
      return;
    const strategyOwner = this.strategyOwner();
    if ((item?.strategyId != null || target?.startsWith('strategy:')) && !strategyOwner.allowed)
      return;
    if (target !== null) this.editorCleared.set(false);
    this.editorKey.set(target);
    const id = item?.strategyId;
    if (id !== undefined && id !== null && !item?.pineSource && !(id in this.strategySources())) {
      this.deps.fetchStrategySource(id, (source) => {
        if (strategyOwner === this.strategyOwner())
          this.strategySources.update((m) => ({ ...m, [id]: source }));
      });
    }
    this.deps.dock.editorOpen.set(true);
    this.deps.dock.frontDock('editor');
  }

  onEditorSource(text: string): void {
    if (!this.activeOwner()) return;
    this.editorDraft.set({ key: this.editorKey(), text });
  }

  /** The editor's text for the script it shows: the draft when it is that script's, else its source. */
  draftText(): string {
    if (!this.activeOwner()) return '';
    const d = this.editorDraft();
    if (d && d.key === this.editorKey()) return d.text;
    return this.editorTarget()?.source ?? '';
  }

  /** The assistant writes the editor's text (opening the editor on its script first). */
  writeDraft(text: string): void {
    if (!this.activeOwner()) return;
    if (!this.deps.dock.editorOpen()) this.openScriptSource(this.editorKey());
    this.deps.dock.frontDock('editor');
    this.editorDraft.set({ key: this.editorKey(), text });
    this.pushAssist(text);
  }
}
