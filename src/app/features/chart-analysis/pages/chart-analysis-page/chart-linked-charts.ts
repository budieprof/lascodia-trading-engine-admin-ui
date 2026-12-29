import { computed, signal, type DestroyRef, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, finalize, map, type Observable, of, Subscription, switchMap, take } from 'rxjs';
import { refreshedItem, savedIdOfKey, type LatestChartScript } from '../../scripts/script-changes';
import type { MainScriptAttachments } from './main-script-attachments';
import { nextScriptAttachment } from '../../scripts/script-attachment';

import type { ChartHostComponent } from '../../chart/chart-host.component';
import type { ComparePanel } from '../../compare/split-panels.controller';
import { resolutionMs, type TvResolution } from '../../datafeed/resolution';
import type { Drawing } from '../../drawings/model';
import type { DrawingStore } from '../../drawings/drawing-store.service';
import { INDICATORS, indicatorById } from '../../indicators/registry';
import type {
  ChartScriptCatalog,
  ChartScriptItem,
  ChartScriptService,
  SavedChartScript,
} from '../../scripts/chart-script.service';
import { isBusy } from '../../scripts/script-run-state';
import { sameLayers, type ChartScriptLayer } from '../../scripts/script-layers';
import {
  linkedCharts,
  ownsPanelScript,
  panelLayers,
  panelStudyChoices,
  sharedRun,
  withStudy,
  withoutStudy,
  type MainRun,
  type PanelScript,
} from '../../workspace/chart-panels';
import { instrumentKey } from '../../workspace/instrument-key';
import { gapWords, matchBarOf, rangeCoverage } from '../../workspace/linking/bar-match';
import { linkedDrawings, type LinkedDrawings } from '../../workspace/linking/linked-drawings';
import {
  paneChrome,
  resolveActivePane,
  stepActivePane,
  type PaneChrome,
  type PaneRef,
} from '../../workspace/linking/pane-chrome';
import {
  linkGroupOf,
  type ChartSync,
  type ResolvedChartSync,
} from '../../workspace/workspace-state';
import { MAX_SCRIPT_BARS, PAGE_BARS } from './chart-page.config';

type LinkedHost = Pick<ChartHostComponent, 'syncCrosshair' | 'syncRange' | 'clearLinkedRange'> & {
  linkedBars?: () => ReadonlyArray<{ time: number }>;
  holdDisplayRange?: () => void;
  dataKey?: () => string;
};

/** What the linked charts and the other charts' studies / scripts read and drive on the chart page. */
export interface ChartLinkedChartsDeps {
  /** Absent with readability off. Null when the panel candles are no longer authorised. */
  readScope?: () => string | null;
  scriptDenial?: (item: ChartScriptItem) => string | null;
  returningSource?: (
    script: PanelScript,
  ) => Observable<Pick<SavedChartScript, 'id' | 'name' | 'source' | 'kind'>> | undefined;
  /** The layout owner is known even while waiting for permission to read candles. */
  readerIdentity?: () => string;
  /** An independent panel run has no replay end. Pause it while the chart is rewound. */
  replayActive?: () => boolean;
  /** The split view's other charts (the split controller's `panels`). */
  visiblePanels?: () => readonly ComparePanel[];
  comparePanels: WritableSignal<ComparePanel[]>;
  /** The main chart's link group (0 = none). */
  mainLink: WritableSignal<number>;
  /** Which switches the linked charts share. */
  chartSync: WritableSignal<ResolvedChartSync>;
  symbol: () => string;
  resolution: () => string;
  /** The main chart's host. */
  host: () => LinkedHost | undefined;
  /** The split panels' chart hosts, in panel order. */
  panelHosts: () => ReadonlyArray<LinkedHost | undefined>;
  /** The main chart's symbol / interval switches; `propagate` false — a linked switch is not passed on again. */
  selectSymbol: (symbol: string, propagate: boolean) => void;
  selectResolution: (r: TvResolution, propagate: boolean) => void;
  /** A panel's symbol / interval switches (the split controller's). */
  setPanelSymbol: (id: string, symbol: string, propagate: boolean) => void;
  setPanelResolution: (id: string, resolution: string, propagate: boolean) => void;
  scriptCatalog: () => ChartScriptCatalog | null;
  warning?: (message: string) => void;
  /** The main chart's script runs — a panel draws a run the main chart already has from there. */
  scriptRuns: () => readonly MainRun[];
  attachments?: MainScriptAttachments;
  scriptRemoved?: () => void;
  savedVersion?: (item: ChartScriptItem) => number | undefined;
  chartScripts: Pick<ChartScriptService, 'runOnChart' | 'latest'>;
  destroyRef: DestroyRef;
  /** C14: the main chart's bar opens (UTC), for its gap words when another chart moves the crosshair. */
  mainBars?: () => ReadonlyArray<{ time: number }>;
  /** C14: whether linked charts show the main chart's compatible drawings (off when absent). */
  drawingSync?: () => boolean;
  drawingStore?: DrawingStore;
  /** C14: format a time in the chart's timezone for the gap words (UTC when absent). */
  formatTime?: (utcMs: number) => string;
}

/**
 * b10-ui — the split view's charts beyond the main one (CC-I5): their link groups and the sync between them (symbol,
 * interval, crosshair, time range), and each other chart's own studies and Pine indicators (added, removed, run on its
 * own series — or drawn from the main chart's run when it is the same). Moved out of ChartAnalysisPageComponent
 * behaviour for behaviour; the template and the page's effects call it as `linked`.
 */
export class ChartLinkedCharts {
  constructor(private readonly deps: ChartLinkedChartsDeps) {
    if (deps.drawingStore) this.selectionPane = this.panes()[0];
  }

  // ── Linked charts (CC-I5) ──────────────────────────────────────────────────

  /** A chart's link group ('main' is the main chart). */
  private linkOf(id: string): number {
    const d = this.deps;
    return id === 'main' ? d.mainLink() : (d.comparePanels().find((p) => p.id === id)?.link ?? 0);
  }

  /** The charts in `id`'s link group besides it. */
  private linkedTo(id: string): string[] {
    return linkedCharts(id, this.linkOf(id), this.deps.mainLink(), this.deps.comparePanels());
  }

  private hostOf(id: string) {
    const d = this.deps;
    if (id === 'main') return d.host();
    return d.panelHosts()[d.comparePanels().findIndex((p) => p.id === id)];
  }

  /** The operator's crosshair on one chart: the linked charts put theirs on the same bar (crosshair sync). */
  onChartCrosshair(id: string, utcMs: number | null): void {
    if (!this.deps.chartSync().crosshair) {
      this.clearFollowers();
      return;
    }
    const targets = this.linkedTo(id);
    for (const t of targets) {
      this.hostOf(t)?.syncCrosshair(utcMs);
      if (this.deps.mainBars) {
        if (utcMs === null) this.followers.delete(t);
        else this.followers.add(t);
      }
    }
    this.cursor.set(utcMs === null || !targets.length ? null : { source: id, utcMs });
  }

  // ── C14: active pane, link-group chrome, gaps and synchronised drawings ───

  /** The source's requested UTC instant survives changes to the target's data. */
  private readonly cursor = signal<{ source: string; utcMs: number } | null>(null);
  readonly crosshairGaps = computed(
    () => {
      const gaps = new Map<string, string>();
      const cursor = this.cursor();
      if (cursor && this.deps.chartSync().crosshair) {
        // The pointer may be still while history arrives or the live series advances.
        for (const target of this.linkedTo(cursor.source)) {
          const words = this.gapAt(target, cursor.utcMs);
          if (words) gaps.set(target, words);
        }
      }
      return gaps;
    },
    { equal: sameGaps },
  );

  private readonly followers = new Set<string>();
  // Each group can be looking at a different span in a four, six or eight chart layout.
  private readonly ranges = signal<
    ReadonlyMap<string, { fromMs: number; toMs: number; source: string }>
  >(new Map());
  readonly rangeGaps = computed(
    () => {
      const gaps = new Map<string, string>();
      if (this.deps.chartSync().time) {
        for (const [id, range] of this.ranges()) {
          const series = this.seriesOf(id);
          if (!series) continue;
          if (series.emptyPlot) {
            gaps.set(id, series.emptyPlot);
            continue;
          }
          const coverage = rangeCoverage(
            series.bars,
            range.fromMs,
            range.toMs,
            series.symbol,
            resolutionMs(series.resolution),
            this.deps.formatTime,
          );
          if (coverage.kind !== 'covered') gaps.set(id, coverage.words);
        }
      }
      return gaps;
    },
    { equal: sameGaps },
  );

  /** Discard stale feedback on a change of series, group or replay head. */
  resetFeedback(): void {
    this.clearRanges();
    this.clearFollowers();
  }

  private clearRanges(): void {
    for (const id of this.ranges().keys()) this.hostOf(id)?.clearLinkedRange();
    this.ranges.set(new Map());
  }

  private clearFollowers(): void {
    for (const id of this.followers) this.hostOf(id)?.syncCrosshair(null);
    this.followers.clear();
    this.cursor.set(null);
  }

  private seriesOf(id: string) {
    const d = this.deps;
    let bars: ReadonlyArray<{ time: number }>;
    let symbol: string;
    let resolution: string;
    if (id === 'main') {
      if (!d.mainBars) return null;
      bars = d.mainBars();
      symbol = d.symbol();
      resolution = d.resolution();
    } else {
      const p = (d.visiblePanels?.() ?? d.comparePanels()).find((x) => x.id === id);
      if (!p) return null;
      bars = p.bars;
      symbol = p.symbol;
      resolution = p.resolution;
    }
    // A quiet candle need not produce a Renko brick. An empty plot is meaningful.
    const plotted = this.hostOf(id)?.linkedBars?.() ?? bars;
    const emptyPlot =
      !plotted.length && bars.length ? `No bars plotted for ${symbol} in this chart style.` : null;
    return { bars: plotted, symbol, resolution, emptyPlot };
  }

  private gapAt(id: string, utcMs: number): string | null {
    const series = this.seriesOf(id);
    if (!series) return null;
    if (series.emptyPlot) return series.emptyPlot;
    const { bars, resolution, symbol } = series;
    const d = this.deps;
    const match = matchBarOf(bars, utcMs, resolutionMs(resolution));
    return gapWords(match, symbol, utcMs, d.formatTime);
  }

  /** Every chart of the layout as the chrome reads it: the main chart first, then the panels in order. */
  readonly panes = computed<PaneRef[]>(
    () => {
      const d = this.deps;
      return [
        { id: 'main', symbol: d.symbol(), resolution: d.resolution(), link: d.mainLink() },
        ...d.comparePanels().map((p) => ({
          id: p.id,
          symbol: p.symbol,
          resolution: p.resolution,
          link: p.link,
        })),
      ];
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );

  /** The pane the operator selected last (a click or focus on it); null until one is. */
  private readonly activeRequest = signal<string | null>(null);

  /** C14: the active pane: the one the operator selected, while it exists; else the main chart. */
  readonly activePane = computed(() => resolveActivePane(this.activeRequest(), this.panes()));

  /** Focus detaches panes from this list. A linked read-only projection
   * contributes no additional drawing history. Contract aliases share a key. */
  readonly editableDrawingSymbols = computed(
    () =>
      new Set(
        this.panes()
          .filter((pane) => !this.showsCopies(pane.id))
          .map((pane) => instrumentKey(pane.symbol)),
      ),
  );

  /** Whether the operator has selected a pane explicitly (a trading action needs it — `trade-target.ts`). */
  readonly activePaneChosen = computed(() => {
    const r = this.activeRequest();
    return r !== null && this.panes().some((p) => p.id === r);
  });

  /** The operator selected a pane (pointer down or focus inside it). */
  activate(id: string): void {
    if (this.panes().some((p) => p.id === id)) this.restoreActivePane(id);
  }

  restoreActivePane(id: string | null): void {
    this.activeRequest.set(id && this.panes().some((p) => p.id === id) ? id : null);
    this.retainActiveSelection();
  }

  /** Move the active pane to the next / previous chart (a keyboard shortcut). */
  stepActive(dir: 1 | -1): void {
    this.restoreActivePane(stepActivePane(this.activePane(), this.panes(), dir));
  }

  private selectionPane?: PaneRef;

  /** The main chart's Drawings list also edits hidden and off-interval rows.
   * Only a real transition restricts that selection to the new visible set.
   * Record the scope even with no selection, before the next click or key. */
  retainActiveSelection(): void {
    const store = this.deps.drawingStore;
    if (!store) return;
    const previous = this.selectionPane;
    const pane = this.panes().find((p) => p.id === this.activePane());
    this.selectionPane = pane;
    const ids = store.selectedIds();
    if (!ids.size) return;
    const sameMain =
      pane?.id === 'main' &&
      previous?.id === 'main' &&
      previous.symbol === pane.symbol &&
      previous.resolution === pane.resolution;
    const editable = sameMain
      ? store.forSymbol(pane.symbol)
      : pane && !this.showsCopies(pane.id) && !store.hidden()
        ? store.forScope(pane.symbol, pane.resolution).filter((d) => !d.hidden)
        : [];
    const keep = [...ids].filter((id) => editable.some((d) => d.id === id));
    if (keep.length === ids.size) return;
    const primary = store.selectedId();
    store.selectMany(keep);
    if (primary && keep.includes(primary)) store.focusInSelection(primary);
  }

  /** C14: each pane's active mark, link group, members and what the group shares, in words. */
  readonly chrome = computed<PaneChrome[]>(() =>
    paneChrome(this.panes(), this.activePane(), {
      ...this.deps.chartSync(),
      drawings: this.deps.drawingSync?.() === true,
    }),
  );

  /** One pane's chrome (null for a chart that is gone). */
  chromeOf(id: string): PaneChrome | null {
    return this.chrome().find((c) => c.id === id) ?? null;
  }

  /**
   * C14: the main chart's drawings a linked panel shows (read only), and the ones it leaves out with why. Nothing for a
   * panel outside the main chart's link group.
   */
  linkedDrawingsFor(id: string, mainDrawings: readonly Drawing[]): LinkedDrawings {
    const d = this.deps;
    const p = this.panes().find((x) => x.id === id && id !== 'main');
    if (!p) return { shown: [], skipped: [], summary: null };
    const sameGroup = d.mainLink() !== 0 && p.link === d.mainLink();
    return linkedDrawings(
      mainDrawings,
      { symbol: p.symbol, resolution: p.resolution },
      { enabled: d.drawingSync?.() === true, sameGroup },
    );
  }

  /** Whether a panel shows the main chart's drawings as read-only copies. If not, it shows its symbol's own, editable. */
  showsCopies(id: string): boolean {
    const d = this.deps;
    const p = this.panes().find((x) => x.id === id && id !== 'main');
    return (
      !!p &&
      d.drawingSync?.() === true &&
      d.mainLink() !== 0 &&
      p.link === d.mainLink() &&
      instrumentKey(p.symbol) === instrumentKey(d.symbol())
    );
  }

  /** The operator panned or zoomed one chart: the linked charts show the same span (time sync). */
  onChartRange(id: string, range: { fromMs: number; toMs: number }, source?: LinkedHost): void {
    if (!this.deps.chartSync().time) return;
    // An animation frame can outlive the host, its candles, or both.
    if (this.deps.readScope && id !== 'main') {
      const panel = (this.deps.visiblePanels?.() ?? this.deps.comparePanels()).find(
        (p) => p.id === id,
      );
      if (
        !panel ||
        !this.canDraw(panel) ||
        !source ||
        source !== this.hostOf(id) ||
        (source.dataKey && source.dataKey() !== panel.symbol + '|' + panel.resolution)
      )
        return;
    }
    const targets = this.linkedTo(id);
    if (this.deps.mainBars && targets.length) {
      const next = new Map(this.ranges());
      next.delete(id);
      for (const t of targets) next.set(t, { ...range, source: id });
      this.ranges.set(next);
    }
    for (const t of targets) this.hostOf(t)?.syncRange(range.fromMs, range.toMs);
  }

  /** A chart switched symbol: with symbol sync on, the charts linked to it follow. */
  linkSymbol(source: string, symbol: string): void {
    const d = this.deps;
    if (!d.chartSync().symbol) return;
    for (const t of this.linkedTo(source)) {
      if (t === 'main') {
        if (d.symbol() !== symbol) d.selectSymbol(symbol, false);
      } else if (d.comparePanels().find((p) => p.id === t)?.symbol !== symbol)
        d.setPanelSymbol(t, symbol, false);
    }
  }

  /** A chart switched timeframe: with interval sync on, the charts linked to it follow. */
  linkInterval(source: string, resolution: string): void {
    const d = this.deps;
    if (!d.chartSync().interval) return;
    for (const t of this.linkedTo(source)) {
      if (t === 'main') {
        if (d.resolution() !== resolution) d.selectResolution(resolution as TvResolution, false);
      } else if (d.comparePanels().find((p) => p.id === t)?.resolution !== resolution)
        d.setPanelResolution(t, resolution, false);
    }
  }

  setPanelLink(id: string, link: number): void {
    this.deps.comparePanels.update((list) =>
      list.map((p) => (p.id === id ? { ...p, link: linkGroupOf(link) } : p)),
    );
  }

  setMainLink(link: number): void {
    this.deps.mainLink.set(linkGroupOf(link));
  }

  /** The sync switches the layout menu offers. */
  readonly syncKeys: ReadonlyArray<{ key: keyof ChartSync; label: string; title: string }> = [
    {
      key: 'symbol',
      label: 'symbol',
      title: 'A symbol switch on one linked chart switches the others',
    },
    {
      key: 'interval',
      label: 'interval',
      title: 'A timeframe switch on one linked chart switches the others',
    },
    { key: 'crosshair', label: 'crosshair', title: 'The crosshair moves on every linked chart' },
    {
      key: 'time',
      label: 'time range',
      title: 'Panning or zooming one linked chart shows the same span on the others',
    },
  ];

  setSync(key: keyof ChartSync, on: boolean): void {
    this.deps.chartSync.update((s) => ({ ...s, [key]: on }));
    if (!on && this.deps.mainBars) {
      if (key === 'crosshair') this.clearFollowers();
      if (key === 'time') this.clearRanges();
    }
  }

  // ── The other charts' studies and scripts (CC-I5) ─────────────────────────

  /** The studies another chart offers (those reading its own bars only). */
  readonly panelStudyDefs = panelStudyChoices(INDICATORS);
  /** The Pine indicators another chart offers: My scripts and the examples. */
  readonly panelScriptChoices = computed(() => {
    const c = this.deps.scriptCatalog();
    return c ? [...c.mine, ...c.examples].filter((i) => i.kind === 'indicator') : [];
  });

  /** "+ Study" on another chart: a built-in (`study:<id>`) or a Pine indicator (`script:<key>`). */
  panelAdd(id: string, choice: string): void {
    const d = this.deps;
    if (choice.startsWith('study:')) {
      const def = indicatorById(choice.slice(6));
      if (!def) return;
      const uid = `${def.id}-${Date.now().toString(36)}`;
      d.comparePanels.update((list) =>
        list.map((p) =>
          p.id === id ? { ...p, indicators: withStudy(p.indicators, def, uid) } : p,
        ),
      );
    } else if (choice.startsWith('script:')) {
      const item = this.panelScriptChoices().find((i) => i.key === choice.slice(7));
      if (!item) return;
      const reader = d.readerIdentity?.() ?? d.readScope?.();
      const existing = d
        .comparePanels()
        .find((p) => p.id === id)
        ?.scripts.find((s) => s.item.key === item.key);
      if (existing && !ownsPanelScript(existing, reader)) {
        d.warning?.('Remove the paused script from this pane before adding it for this reader.');
        return;
      }
      d.comparePanels.update((list) =>
        list.map((p) =>
          p.id === id && !p.scripts.some((s) => s.item.key === item.key)
            ? {
                ...p,
                scripts: [
                  ...p.scripts,
                  {
                    item,
                    ...(reader !== undefined ? { reader, attachment: nextScriptAttachment() } : {}),
                    values: {},
                    result: null,
                    error: null,
                    ranTo: null,
                  },
                ],
              }
            : p,
        ),
      );
    }
  }

  removePanelStudy(id: string, uid: string): void {
    this.deps.comparePanels.update((list) =>
      list.map((p) => (p.id === id ? { ...p, indicators: withoutStudy(p.indicators, uid) } : p)),
    );
  }

  removePanelScript(id: string, key: string): void {
    if (this.deps.readScope) this.panelRuns.get(`${id}|${key}`)?.subscription.unsubscribe();
    this.deps.comparePanels.update((list) =>
      list.map((p) =>
        p.id === id ? { ...p, scripts: p.scripts.filter((s) => s.item.key !== key) } : p,
      ),
    );
    this.deps.scriptRemoved?.();
  }

  /**
   * A script changed on the engine (`chartScriptChanged`): every other chart showing it takes the item `next` gives
   * (its new source; null keeps the item as it is — a strategy runs by id) and runs again. A chart whose copy is
   * already current (`next` null for a saved script) is left alone.
   */
  rerunChangedScript(
    key: string,
    next: (item: ChartScriptItem) => ChartScriptItem | null,
    byId = false,
    stillAttached?: (panel: ComparePanel, script: PanelScript) => boolean,
  ): void {
    const d = this.deps;
    const due: string[] = [];
    d.comparePanels.update((list) =>
      list.map((p) => {
        let touched = false;
        const scripts = p.scripts.map((s) => {
          if (
            s.item.key !== key ||
            !ownsPanelScript(s, d.readScope?.()) ||
            (stillAttached && !stillAttached(p, s))
          )
            return s;
          const item = next(s.item);
          if (!item && !byId) return s;
          // Remember the revision immediately, even while this pane can
          // wait for the main result. A series or input change may force
          // it to calculate independently before that result arrives.
          touched = true;
          if (d.readScope)
            return {
              ...s,
              item: item ?? s.item,
              result: null,
              error: null,
              ranTo: null,
            };
          return item ? { ...s, item } : s;
        });
        if (!touched) return p;
        due.push(p.id);
        return { ...p, scripts };
      }),
    );
    for (const id of due) this.runPanelScript(id, key);
  }

  /** Runs of the other charts' scripts in flight, by `panel|key`. */
  private readonly panelRuns = new Map<
    string,
    {
      id: string;
      script: PanelScript;
      reader: string | null | undefined;
      subscription: Subscription;
    }
  >();

  pausePanelRuns(): void {
    for (const run of this.panelRuns.values()) run.subscription.unsubscribe();
  }

  followsMain(script: PanelScript): boolean {
    return script.execution?.source === 'main' && script.execution.attachment === script.attachment;
  }

  needsSavedRefresh(script: PanelScript): boolean {
    if (script.execution && script.execution.attachment === script.attachment)
      return script.execution.source === 'refresh';
    // A replacement owns its supplied definition. Copying an unverified
    // Focus item to a new number instead requires an independent read.
    const held = script.confirmation;
    return !!held && held.attachment !== script.attachment && held.original === script.item;
  }

  pauseDeniedScripts(): void {
    const denied = this.deps.scriptDenial;
    if (denied) this.pauseScripts((script) => denied(script.item));
  }

  /** A save can arrive when no candles are readable. Keep the affected
   * attachment paused until a matching main result or its own fresh read. */
  deferSavedRefresh(
    reader: string,
    key?: string,
    {
      current,
      attached,
      latest,
    }: {
      current?: MainRun['result'];
      attached?: (script: PanelScript) => boolean;
      latest?: LatestChartScript;
    } = {},
  ): void {
    if (!reader || !this.deps.readScope) return;
    this.pauseScripts(
      (script) =>
        script.reader === reader &&
        (!key || script.item.key === key) &&
        savedIdOfKey(script.item.key) !== null &&
        (!attached || attached(script))
          ? 'Paused · waiting for the saved script.'
          : null,
      current,
      latest,
    );
  }

  private pauseScripts(
    reasonFor: (script: PanelScript) => string | null,
    current?: MainRun['result'],
    latest?: LatestChartScript,
  ): void {
    const main = this.deps.scriptRuns();
    for (const run of this.panelRuns.values())
      if (reasonFor(run.script)) run.subscription.unsubscribe();
    this.deps.comparePanels.update((panels) => {
      let changed = false;
      const next = panels.map((panel) => {
        let touched = false;
        const scripts = panel.scripts.map((script) => {
          const reason = reasonFor(script);
          if (!reason) return script;
          // Keep the verified definition even if main's calculation
          // fails. A later Settings change can run it independently.
          const item = latest ? (refreshedItem(script.item, latest) ?? script.item) : script.item;
          const saved = savedIdOfKey(item.key) !== null;
          if (saved) {
            for (const run of main)
              if (
                run.result !== current &&
                run.item.key === item.key &&
                run.reader === script.reader
              )
                this.deps.attachments?.withhold(run.item.key, run.result);
          }
          if (
            (!saved || this.needsSavedRefresh(script)) &&
            item === script.item &&
            script.error === reason &&
            !script.result &&
            script.ranTo === null
          )
            return script;
          touched = changed = true;
          const next: PanelScript = { ...script, item, error: reason, result: null, ranTo: null };
          if (saved) {
            next.attachment ??= nextScriptAttachment();
            next.execution = { attachment: next.attachment, source: 'refresh', state: 'reading' };
          }
          return next;
        });
        return touched ? { ...panel, scripts } : panel;
      });
      return changed ? next : panels;
    });
  }

  retirePanel(id: string): void {
    if (this.deps.readScope) {
      // The host itself can survive a retry or an A → B → A switch.
      this.hostOf(id)?.holdDisplayRange?.();
      const next = new Map(this.ranges());
      for (const [target, range] of next) {
        if (target !== id && range.source !== id) continue;
        this.hostOf(target)?.clearLinkedRange();
        next.delete(target);
      }
      if (next.size !== this.ranges().size) this.ranges.set(next);
    }
    for (const run of this.panelRuns.values()) {
      if (run.id === id) run.subscription.unsubscribe();
    }
    this.panelLayerCache.delete(id);
  }

  private canDraw(panel: ComparePanel): boolean {
    return (
      !this.deps.readScope ||
      (!!this.deps.readScope() &&
        !!panel.bars.length &&
        (!panel.load || panel.load.kind === 'ready'))
    );
  }

  /** After a missed push the old text can differ. Recheck every other
   * sharing condition with the main chart's updated saved definition. */
  private matchingMain(panel: ComparePanel, script: PanelScript, reader: string) {
    const run = this.deps
      .scriptRuns()
      .find((r) => r.reader === reader && r.item.key === script.item.key);
    if (!run?.item.pineSource) return null;
    const item =
      refreshedItem(script.item, {
        name: run.item.name ?? script.item.name,
        pineSource: run.item.pineSource,
        kind: run.item.kind,
      }) ?? script.item;
    return sharedRun([run], { item, values: script.values }, panel.symbol, panel.resolution, reader)
      ? { item, run }
      : null;
  }

  private recoverFromMain(panel: ComparePanel, script: PanelScript, reader: string): boolean {
    if (script.confirmation && script.confirmation.attachment !== script.attachment) return false;
    const matching = this.matchingMain(panel, script, reader);
    if (!matching) return false;
    const { item, run } = matching;
    if (this.deps.attachments?.withheld(run.item.key, run.result)) return true;
    const shared: PanelScript = { ...script, item, error: null, result: null, ranTo: null };
    delete shared.confirmation;
    shared.attachment ??= nextScriptAttachment();
    shared.execution = { attachment: shared.attachment, source: 'main', state: 'current' };
    this.deps.comparePanels.update((panels) =>
      panels.map((p) =>
        p === panel
          ? {
              ...p,
              scripts: p.scripts.map((s) => (s === script ? shared : s)),
            }
          : p,
      ),
    );
    return true;
  }

  /**
   * Run one of another chart's scripts on its series, to now. A run the main chart already has (same script, inputs
   * and series) is drawn from there instead — a second chart never doubles the engine's work for it.
   */
  runPanelScript(
    id: string,
    key: string,
    replacement?: Observable<Pick<SavedChartScript, 'id' | 'name' | 'source' | 'kind'>>,
    independent = false,
  ): void {
    const d = this.deps;
    // A saved source can trigger a direct rerun between page effects.
    if (d.replayActive?.()) return;
    const panel = d.comparePanels().find((p) => p.id === id);
    const script = panel?.scripts.find((s) => s.item.key === key);
    const last = panel?.bars.at(-1);
    if (!panel || !script || !last || !this.canDraw(panel)) return;
    if (d.scriptDenial?.(script.item)) return;
    const flight = `${id}|${key}`;
    const reader = d.readScope?.();
    if (!ownsPanelScript(script, reader)) return;
    const previous = this.panelRuns.get(flight);
    if (previous) {
      if (
        !d.readScope ||
        (!replacement && previous.script === script && previous.reader === reader)
      )
        return;
      previous.subscription.unsubscribe();
    }
    if (
      reader &&
      !independent &&
      (this.needsSavedRefresh(script) || this.followsMain(script)) &&
      this.recoverFromMain(panel, script, reader)
    )
      return;
    // The slot can be reused immediately. Only this script instance owns
    // its answer, even if the panel has already returned to the same series.
    const subscription = new Subscription();
    const savedId = this.needsSavedRefresh(script) ? savedIdOfKey(key) : null;
    const attachment = reader ? (script.attachment ??= nextScriptAttachment()) : undefined;
    const previousState = script.execution;
    // Like a pane confirmation, an in-flight transition must not schedule
    // a second request. Publish a new pane row only when the result lands.
    const execution =
      attachment === undefined
        ? undefined
        : {
            attachment,
            source:
              savedId !== null
                ? ('refresh' as const)
                : this.followsMain(script)
                  ? ('main' as const)
                  : undefined,
            landed:
              script.result && previousState?.attachment === attachment
                ? previousState.landed
                : undefined,
          };
    if (execution)
      script.execution = { ...execution, state: savedId === null ? 'calculating' : 'reading' };
    const release = () => {
      if (this.panelRuns.get(flight)?.subscription !== subscription) return;
      this.panelRuns.delete(flight);
      if (execution) script.execution = previousState;
    };
    this.panelRuns.set(flight, { id, script, reader, subscription });
    const { symbol, resolution } = panel;
    const current = (): boolean => {
      if (d.scriptDenial?.(script.item) || d.replayActive?.()) return false;
      if (d.readScope) {
        const active = d.comparePanels().find((p) => p.id === id);
        if (
          this.panelRuns.get(flight)?.subscription !== subscription ||
          reader !== d.readScope() ||
          !active ||
          !this.canDraw(active) ||
          script.attachment !== attachment ||
          !active.scripts.includes(script)
        )
          return false;
      }
      return true;
    };
    const land = (patch: Partial<PanelScript>): void => {
      if (!current()) return;
      if (execution && !patch.execution) patch.execution = { ...execution, state: 'failed' };
      release();
      d.comparePanels.update((list) =>
        list.map((p) =>
          p.id === id && p.symbol === symbol && p.resolution === resolution
            ? {
                ...p,
                scripts: p.scripts.map((s) =>
                  s.item.key === key ? { ...s, ...patch, ranTo: last.time } : s,
                ),
              }
            : p,
        ),
      );
    };
    const bars = Math.min(Math.max(panel.bars.length, PAGE_BARS), MAX_SCRIPT_BARS);
    const source =
      savedId === null
        ? of(script.item)
        : (
            replacement ??
            (d.returningSource
              ? (d.returningSource(script) ?? EMPTY)
              : d.chartScripts.latest(String(savedId)))
          ).pipe(
            take(1),
            map((saved) => {
              if (saved.id !== String(savedId) || !saved.source)
                throw new Error('The saved script could not be read.');
              return (
                refreshedItem(script.item, {
                  name: saved.name,
                  pineSource: saved.source,
                  kind: saved.kind,
                }) ?? script.item
              );
            }),
          );
    subscription.add(
      source
        .pipe(
          switchMap((item) => {
            if (!current()) return EMPTY;
            if (execution) script.execution = { ...execution, state: 'calculating' };
            const savedVersion = d.savedVersion?.(item);
            return d.chartScripts
              .runOnChart(item, symbol, resolution, script.values, bars, {
                chartType: 'standard',
                // Recovery starts only after leaving replay. Never carry
                // the main calculation's historical cut into the pane.
                ...(savedId !== null ? { toMs: null } : {}),
              })
              .pipe(map((result) => ({ item, result, savedVersion })));
          }),
          takeUntilDestroyed(d.destroyRef),
          finalize(release),
        )
        .subscribe({
          next: ({ item, result, savedVersion }) => {
            if (!current()) return;
            const patch: Partial<PanelScript> = result.error
              ? { item, error: result.error }
              : { item, result, error: null };
            if (savedId !== null) patch.confirmation = undefined;
            if (execution && reader)
              patch.execution = {
                attachment: execution.attachment,
                state: result.error ? 'failed' : 'current',
                landed: result.error
                  ? execution.landed
                  : { symbol, resolution, reader, inputs: script.values, savedVersion },
              };
            land(patch);
          },
          error: (e: unknown) =>
            land({
              error: isBusy(e)
                ? 'The engine is busy: it runs again at the next bar.'
                : e instanceof Error
                  ? e.message
                  : 'The run failed.',
            }),
        }),
    );
  }

  /** Each other chart's script layers, the same array while nothing it draws changed (no redraw per tick). */
  private readonly panelLayerCache = new Map<string, ChartScriptLayer[]>();
  readonly panelLayerMap = computed(() => {
    const main = this.deps
      .scriptRuns()
      .filter((run) => !this.deps.attachments?.withheld(run.item.key, run.result));
    const out = new Map<string, ChartScriptLayer[]>();
    for (const p of this.deps.comparePanels()) {
      const next = this.canDraw(p)
        ? panelLayers(
            p.scripts,
            main,
            p.symbol,
            p.resolution,
            this.deps.readScope?.(),
            (item, script) =>
              this.deps.scriptDenial?.(item) ??
              (this.needsSavedRefresh(script) ? 'Paused · waiting for the saved script.' : null),
          )
        : this.noLayers;
      const prev = this.panelLayerCache.get(p.id);
      const layers = prev && sameLayers(prev, next) ? prev : next;
      this.panelLayerCache.set(p.id, layers);
      out.set(p.id, layers);
    }
    return out;
  });
  readonly noLayers: ChartScriptLayer[] = [];
}

/** Whether two gap maps say the same: the crosshair moves often and the gap words change rarely. */
function sameGaps(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}
