import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, timeout, type Observable } from 'rxjs';

import { ChartLayoutsService, type ChartLayoutDto } from '@core/services/chart-layouts.service';
import type { ResponseData } from '@core/api/api.types';
import {
  displayBasis,
  forgetDisplay,
  linkSettings,
  stageDisplay,
  stagedDisplay,
} from './staged-display';
import { ChartLayoutStore } from './layout-store.service';
import {
  readDeviceSizes,
  rememberDeviceSizes,
  withDeviceSizes,
  withoutDeviceSizes,
} from './device-sizes';
import {
  DISPLAY_WORKSPACE_VERSION,
  WORKSPACE_VERSION,
  isWorkspaceState,
  legacyToState,
  linkGroupOf,
  workspaceForSave,
  type ChartWorkspaceState,
} from './workspace-state';
import { appStorage } from '@core/storage/app-storage';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import {
  makeConflict,
  planResolution,
  type ConflictChoice,
  type LayoutConflict,
} from './layout-versions/layout-conflict';
import { ModeStore } from './modes/mode-store.service';
import {
  rememberVersion,
  replacementOptions,
  type LayoutVersionCopy,
} from './layout-versions/previous-versions';

export const WORKSPACE_CACHE_KEY = 'lascodia.chart.workspace.v1';
export const DEFAULT_LAYOUT_NAME = 'Unnamed';
/** Behind it: C15's visible conflict and previous-version copies. Off, the service behaves as before. */
export const READABILITY_FLAG = 'chart-readability';
export const CONFLICT_ERROR = 'Changed elsewhere — choose a version';
const SAVE_DEBOUNCE_MS = 1_500;
const LOAD_TIMEOUT_MS = 5_000;
const RETRY_MS = [5_000, 10_000, 20_000, 30_000];

/** A layout as the engine holds it — device sizes left out (`device-sizes.ts`): what "changed" is judged on. */
function sharedJson(state: ChartWorkspaceState): string {
  return JSON.stringify(withoutDeviceSizes(state));
}

/** A keepalive can succeed after the tab closes. Compare the two stored
 * snapshots once on recovery, ignoring object key order and device sizes. */
function recoveryJson(state: ChartWorkspaceState): string {
  return JSON.stringify(withoutDeviceSizes(state), (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(
      Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  });
}

/** The page omits `link` for “No link”. On Keep my edit, a group added on the
 * other device is a known setting, even if this tab never had that key.
 * Leave unrecognised values and the rest of the newer schema for the normal merge. */
function withoutRemoteGroups(state: ChartWorkspaceState): ChartWorkspaceState {
  const ungroup = <T extends { link?: number }>(chart: T): T => {
    if (!linkGroupOf(chart.link)) return chart;
    const copy = { ...chart };
    delete copy.link;
    return copy;
  };
  const main = ungroup(state);
  return state.charts ? { ...main, charts: state.charts.map(ungroup) } : main;
}

/** A readability gesture must never start a layout write, including after the
 * debounce, on blur or on pagehide. Compare only the page's known captures.
 * A real edit (e.g. a changed symbol) still saves the entire v3 snapshot. */
function displayOnly(
  previous: ChartWorkspaceState | null,
  next: ChartWorkspaceState | null,
  mode = false,
): boolean {
  if (!previous || !next || previous.v !== next.v) return false;
  if (previous.v !== DISPLAY_WORKSPACE_VERSION) {
    // For an older or newer capture, only the explicit display field
    // is safe to disregard. Never retry a pure display gesture as a save.
    return (
      mode &&
      (previous.display !== undefined || next.display !== undefined) &&
      sharedJson({ ...previous, display: undefined }) ===
        sharedJson({ ...next, display: undefined })
    );
  }
  const rest = ({ display: _display, overlays, layerGroups, ...state }: ChartWorkspaceState) => {
    const {
      paperStrategies: _filter,
      tradeLinesFit: _fit,
      showPositions: _positions,
      showOrders: _orders,
      showClosedTrades: _closed,
      ...other
    } = overlays ?? {};
    // A mode also changes non-trade layer groups and the companion pane.
    if (mode)
      return sharedJson({
        ...state,
        overlays: other,
        panel: { ...state.panel, sidePane: undefined },
        // Link controls must not issue PUTs. Save layout is a separate action.
        sync: undefined,
        link: undefined,
        charts: state.charts?.map((chart) => ({ ...chart, link: undefined })),
      });
    const { trades: _trades, ...groups } = layerGroups?.groups ?? {};
    return sharedJson({ ...state, overlays: other, layerGroups: { v: 1, groups } });
  };
  return rest(previous) === rest(next);
}

export type WorkspaceSaveStatus =
  'idle' | 'loading' | 'pending' | 'saving' | 'saved' | 'offline' | 'waiting' | 'error';

/** The offline copy of the open layout: what the engine last confirmed plus any unsent edit. */
interface WorkspaceCache {
  layoutId: number | null;
  name: string;
  /** The engine version this state is based on. */
  version: number;
  state: ChartWorkspaceState | null;
  /** True while the state holds an edit the engine has not confirmed. */
  dirty: boolean;
  /** Display preferences waiting to ride the next ordinary workspace edit. */
  stagedDisplay?: boolean;
  pendingLinkBase?: string;
}

/**
 * Auto-saves the chart-analysis workspace to the engine (`chart/layouts`) and restores it on
 * any browser or machine.
 *
 * <p><b>Source of truth.</b> The engine. localStorage ({@link WORKSPACE_CACHE_KEY}) is only the
 * offline copy: it serves when the engine cannot be reached, and it carries an edit the engine
 * never confirmed (a tab closed mid-save) into the next load — uploaded then only if the engine
 * has not moved on meanwhile.</p>
 *
 * <p><b>Saving.</b> Every state change is debounced ({@link SAVE_DEBOUNCE_MS}) into one `PUT`
 * with `expectedVersion`. A save never runs twice at once; changes made during one are sent
 * after it. `pagehide`/hidden tab flush with a keepalive `fetch`; leaving the route flushes too.
 * Network failures retry with backoff ("offline, retrying").</p>
 *
 * <p><b>Several tabs or machines.</b> With chart-readability, a conflicting save or an
 * unconfirmed edit on reopening the same layout needs an explicit choice. The legacy
 * path retries a fresh edit and discards a stale cache. An incoming state is only a
 * baseline and must never trigger a save of itself.</p>
 */
@Injectable({ providedIn: 'root' })
export class ChartWorkspaceSync {
  private readonly remote = inject(ChartLayoutsService);
  private readonly legacy = inject(ChartLayoutStore);
  private readonly flags = inject(FeatureFlagsService, { optional: true });
  private readonly modes = this.readability() ? inject(ModeStore, { optional: true }) : null;

  private readonly pendingLinkBase = signal<string | null>(null);
  readonly linksPending = computed(() => this.pendingLinkBase() !== null);
  readonly status = signal<WorkspaceSaveStatus>('idle');
  readonly statusText = computed(() => {
    switch (this.status()) {
      case 'loading':
        return 'Loading…';
      case 'pending':
      case 'saving':
        return 'Saving…';
      case 'saved':
        return this.linksPending() ? 'Links unsaved' : 'Saved';
      case 'offline':
        return 'Offline, retrying';
      case 'waiting':
        return 'Waiting for session';
      case 'error':
        return 'Not saved';
      default:
        return '';
    }
  });
  readonly lastError = signal<string | null>(null);
  readonly layouts = signal<ChartLayoutDto[]>([]);
  readonly active = signal<{ id: number | null; name: string; version: number }>({
    id: null,
    name: DEFAULT_LAYOUT_NAME,
    version: 0,
  });
  /** A state the page must apply now (switch, delete, a newer save from elsewhere). */
  readonly incoming = signal<{ state: ChartWorkspaceState | null; seq: number } | null>(null);

  /**
   * C15 (flag `chart-readability`): a `-409` the operator must settle — the page shows `<app-layout-conflict>` for it
   * and answers with {@link resolveConflict} or {@link dismissConflict}. Always null with the flag off.
   */
  readonly conflict = signal<LayoutConflict | null>(null);
  readonly choosingReplacement = signal(false);
  private readonly copyRequest = signal<LayoutConflict | null>(null);
  readonly copyingConflict = computed(
    () => !!this.conflict() && this.copyRequest() === this.conflict(),
  );
  readonly conflictProblem = computed(() => {
    if (!this.conflict() || this.copyingConflict()) return null;
    const message = this.lastError();
    return message === CONFLICT_ERROR ? null : message;
  });

  /** The state to open with, settled by {@link load}. */
  initialState: ChartWorkspaceState | null = null;

  // This root service outlives the page. A new route load may bind a new
  // reader, but an old callback must never follow it, even for the same id.
  private reader = { namespace: appStorage.namespace };

  private sameReader(reader = this.reader): boolean {
    return (
      !this.readability() ||
      (reader === this.reader &&
        reader.namespace !== null &&
        reader.namespace === appStorage.namespace)
    );
  }

  private resetReader(): void {
    this.reader = { namespace: appStorage.namespace };
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.loading = this.inFlight = null;
    this.renaming = this.replacing = this.leaveSave = null;
    this.removing.clear();
    this.retry = 0;
    this.lastOpenedAt = undefined;
    this.current = this.initialState = this.lastCapture = this.baseline = null;
    this.lastJson = null;
    this.dirty = this.stagedDisplay = false;
    this.confirmedLayout = this.confirmedDisplay = undefined;
    this.pendingLinkBase.set(null);
    this.clearConflict();
    this.choosingReplacement.set(false);
    this.copyRequest.set(null);
    this.layouts.set([]);
    this.incoming.set(null);
    this.active.set({ id: null, name: DEFAULT_LAYOUT_NAME, version: 0 });
    this.lastError.set(null);
    this.status.set('idle');
  }

  private lastJson: string | null = null;
  private current: ChartWorkspaceState | null = null;
  /** Only the fields the page knows, before carrying through newer layout fields. */
  private lastCapture: ChartWorkspaceState | null = null;
  private baseline: ChartWorkspaceState | null = null;
  private dirty = false;
  /** A keepalive has no result in this tab. Retain its exact payload until
   * we can check it against a confirmed revision of the same open layout. */
  private leaveSave: {
    source: ReturnType<ChartWorkspaceSync['active']>;
    state: ChartWorkspaceState;
    captured: ChartWorkspaceState | null;
    sentJson: string | null;
  } | null = null;
  private stagedDisplay = false;
  private confirmedDisplay?: string;
  /** The last engine snapshot, before the page rebases or stages local
   * edits. Activation can advance a revision without changing this data. */
  private confirmedLayout?: Pick<ChartLayoutDto, 'id' | 'version' | 'name'> & {
    state: ChartWorkspaceState | null;
  };
  private lastOpenedAt?: string | null;
  private inFlight: Promise<void> | null = null;
  private renaming: {
    source: ReturnType<ChartWorkspaceSync['active']>;
    reply: Promise<ResponseData<ChartLayoutDto> | null>;
  } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retry = 0;
  private seq = 0;
  private loading: Promise<void> | null = null;
  private readonly removing = new Set<number>();
  private replacing: ReturnType<ChartWorkspaceSync['active']> | null = null;
  /** The engine's layout behind {@link conflict} (the `-409` data), adopted as-is for "Take the other change". */
  private conflictLayout: ChartLayoutDto | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.flushOnUnload());
      window.addEventListener('focus', () => void this.refreshIfNewer());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flushOnUnload();
        else void this.refreshIfNewer();
      });
    }
  }

  /** Settle {@link initialState} before the chart renders. Shared per session; never rejects. */
  load(): Promise<void> {
    // A later visit re-reads (the operator may have changed machines in between).
    if (!this.sameReader()) this.resetReader();
    if (!this.sameReader()) return Promise.resolve();
    if (this.loading) return this.loading;
    const request = this.doLoad().finally(() => {
      if (this.loading === request) this.loading = null;
    });
    this.loading = request;
    return request;
  }

  /** The page's current state; saved after the debounce when it differs from the last one. */
  markDirty(capture: ChartWorkspaceState): void {
    if (!this.sameReader()) return;
    const previous = this.lastCapture;
    const state = workspaceForSave(this.current, previous, capture);
    const json = sharedJson(state);
    // The old chart is still on screen until the replacement arrives.
    // A repaint or a display gesture must not cache the deleted draft again.
    if (
      this.replacing === this.active() &&
      !this.dirty &&
      (json === this.lastJson || displayOnly(previous, capture, true))
    )
      return;
    this.lastCapture = capture;
    // Pane heights and panel width stay on this device; a change to only those is remembered here and never saved.
    rememberDeviceSizes(this.active().id, state);
    if (json === this.lastJson) {
      this.current = state;
      this.writeCache();
      return;
    }
    this.lastJson = json;
    this.current = state;
    if (displayOnly(previous, capture, this.readability())) {
      this.stagedDisplay = true;
      if (previous && this.readability()) {
        const base = this.pendingLinkBase() ?? linkSettings(previous);
        this.pendingLinkBase.set(linkSettings(capture) === base ? null : base);
      }
      this.writeCache();
      return;
    }
    this.dirty = true;
    this.writeCache();
    if (this.status() !== 'offline') this.status.set('pending');
    this.schedule(SAVE_DEBOUNCE_MS);
  }

  /**
   * The page's reading of a state it just applied: the new baseline. Not an edit, so not saved —
   * applying a layout must never write it back (or two tabs would trade saves forever).
   */
  rebase(capture: ChartWorkspaceState): void {
    if (!this.sameReader()) return;
    this.baseline = capture;
    this.lastCapture = capture;
    if (this.dirty) return; // an unconfirmed edit still has to go up
    const state = workspaceForSave(this.current, null, capture);
    this.lastJson = sharedJson(state);
    this.current = state;
  }

  /** Save now if anything is unsaved (route leave, before a switch). */
  async flush(): Promise<void> {
    const reader = this.reader;
    if (!this.sameReader(reader)) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.inFlight) await this.inFlight;
    if (this.sameReader(reader) && this.dirty) await this.save();
  }

  // ── Layout menu ────────────────────────────────────────────────────────────

  /** A deliberate Save layout. A display gesture, tab close or blur cannot start it. */
  async saveLayoutWithLinks(): Promise<void> {
    if (!this.sameReader()) return;
    if (
      !this.readability() ||
      !this.linksPending() ||
      !this.current ||
      this.conflict() ||
      this.inFlight ||
      this.loading
    )
      return;
    this.dirty = true;
    this.writeCache();
    await this.flush();
  }

  async refreshList(): Promise<void> {
    const reader = this.reader;
    if (!this.sameReader(reader)) return;
    try {
      const res = await firstValueFrom(this.remote.list());
      if (this.sameReader(reader) && res?.status) this.layouts.set(res.data ?? []);
    } catch {
      /* the menu keeps the last list */
    }
  }

  /** A flush can finish with a refusal, a network error or a newer unsent edit.
   * Don't replace its cache or advance its revision. Display-only drafts are
   * already stored per layout and can still travel across a switch. */
  private layoutChangeBlocked(): boolean {
    return !!this.conflict() || (this.readability() && this.dirty);
  }

  /** The user can keep typing between the initial flush and the reply.
   * Leave an unsent edit open. If a save already left this tab, its late
   * response cannot be applied here, so also keep the draft on its source. */
  private async openRequested(
    request: Observable<ResponseData<ChartLayoutDto>>,
    apply = true,
  ): Promise<boolean> {
    const source = this.active();
    const res = await this.call(request);
    if (!this.sameReader()) return false;
    if (this.readability()) {
      if (this.active() !== source || this.conflict()) {
        if (res?.status) void this.refreshList();
        return false;
      }
      if (!res?.status || !res.data) return this.fail(res);
      if (
        this.dirty &&
        (!apply ||
          !this.inFlight ||
          !rememberVersion(source.id, source.version, this.current, 'unconfirmed'))
      ) {
        void this.refreshList();
        // The request succeeded on the engine, so the open chart can
        // already have a new revision from being deactivated.
        if (source.id !== null && !this.inFlight) {
          const check = await this.call(this.remote.get(source.id).pipe(timeout(LOAD_TIMEOUT_MS)));
          if (
            this.sameReader() &&
            this.active() === source &&
            !this.inFlight &&
            !this.conflict() &&
            check?.status &&
            check.data
          )
            this.advanceUnchanged(check.data);
        }
        return false;
      }
    }
    return this.adopt(res, apply);
  }

  async switchTo(id: number): Promise<boolean> {
    const reader = this.reader;
    if (!this.sameReader(reader)) return false;
    if (id === this.active().id) return true;
    await this.flush();
    if (!this.sameReader(reader) || this.layoutChangeBlocked()) return false;
    return this.openRequested(this.remote.activate(id));
  }

  /** A fresh layout with the default chart, opened at once. */
  async newLayout(name: string): Promise<boolean> {
    const reader = this.reader;
    if (!this.sameReader(reader)) return false;
    await this.flush();
    if (!this.sameReader(reader) || this.layoutChangeBlocked()) return false;
    return this.openRequested(
      this.remote.create({
        name: name.trim() || DEFAULT_LAYOUT_NAME,
        state: { v: WORKSPACE_VERSION },
      }),
    );
  }

  async duplicate(name?: string): Promise<boolean> {
    const id = this.active().id;
    if (id === null) return false;
    const reader = this.reader;
    if (!this.sameReader(reader)) return false;
    await this.flush();
    if (!this.sameReader(reader) || this.layoutChangeBlocked()) return false;
    if (this.readability()) {
      // The duplicate endpoint takes only a name. Check the source after
      // flushing this tab's changes, including a save during the prompt.
      const source = this.active();
      if (source.id !== id) return false;
      const check = await this.call(this.remote.get(id).pipe(timeout(LOAD_TIMEOUT_MS)));
      if (!this.sameReader(reader) || this.active() !== source || this.layoutChangeBlocked())
        return false;
      if (!check?.status || check.data?.id !== id) return this.fail(check);
      if (check.data.version !== source.version && !this.advanceUnchanged(check.data)) {
        if (this.current) this.showConflict(this.current, check.data);
        return false;
      }
    }
    if (this.readability() && this.linksPending() && this.current) {
      // The engine's duplicate command can only copy the last saved revision.
      // Create the requested copy from this tab without overwriting the source.
      const source = this.active();
      if (source.id !== id) return false;
      const state = this.current;
      const captured = this.lastCapture;
      const sentJson = this.lastJson;
      const res = await this.call(
        this.remote.create({
          name: name?.trim() || `${source.name.slice(0, 95)} copy`,
          state: withoutDeviceSizes(state),
          activate: true,
        }),
      );
      if (!this.sameReader(reader)) return false;
      if (this.active() !== source || this.conflict() || this.inFlight) {
        // Still list a successful copy after a switch, without taking over the new layout.
        if (res?.status) void this.refreshList();
        return false;
      }
      if (!res?.status || !res.data) return this.fail(res);
      // Keep the original draft on its layout.
      return this.openCopy(res, state, captured, sentJson);
    }
    return this.openRequested(this.remote.duplicate(id, name?.trim() || undefined), false);
  }

  async rename(name: string): Promise<boolean> {
    const id = this.active().id;
    const trimmed = name.trim();
    if (id === null || !trimmed) return false;
    const reader = this.reader;
    if (!this.sameReader(reader)) return false;
    await this.flush();
    if (!this.sameReader(reader) || this.layoutChangeBlocked()) return false;
    return this.sendRename(id, trimmed, true);
  }

  private async sendRename(id: number, trimmed: string, retry: boolean): Promise<boolean> {
    // Renaming advances the revision without sending the staged links. Never let
    // it give a local draft permission to overwrite a revision we haven't seen.
    const active = this.active();
    const protectDraft = this.readability();
    if (protectDraft && active.id !== id) return false;
    const reply = this.call(
      this.remote.update(id, {
        name: trimmed,
        ...(protectDraft ? { expectedVersion: active.version } : {}),
      }),
    );
    if (protectDraft) this.renaming = { source: active, reply };
    const res = await reply;
    if (!this.sameReader()) return false;
    if (this.renaming?.reply === reply) this.renaming = null;
    if (protectDraft) {
      if (this.active() !== active || this.conflict()) return false;
      if (res?.responseCode === '-409' && res.data) {
        if (retry && this.advanceUnchanged(res.data)) return this.sendRename(id, trimmed, false);
        if (this.current) this.showConflict(this.current, res.data);
        return false;
      }
    }
    if (!res?.status || !res.data) return this.fail(res);
    if (protectDraft) this.rememberDisplayBasis(this.confirmedLayout?.state ?? null, res.data);
    this.active.set({ id, name: res.data.name, version: res.data.version });
    this.keepServerExtensions(res.data);
    this.writeCache();
    void this.refreshList();
    return true;
  }

  async remove(id: number): Promise<boolean> {
    const protectDraft = this.readability();
    const reader = this.reader;
    if (!this.sameReader(reader)) return false;
    if (protectDraft) this.removing.add(id);
    const res = await this.call(this.remote.remove(id));
    if (!this.sameReader(reader)) return false;
    this.removing.delete(id);
    if (!res?.status || (protectDraft && res.data === false)) return this.fail(res);
    forgetDisplay(id);
    // Closing the tab during the next read must not leave a dirty cache
    // that the offline retry would upload as a new layout after a -14.
    if (protectDraft && readCache()?.layoutId === id) appStorage.removeItem(WORKSPACE_CACHE_KEY);
    if (id === this.active().id) {
      this.clearConflict();
      this.dirty = false;
      if (protectDraft) await this.replaceDeleted();
      else {
        const next = await this.call(this.remote.active());
        if (next?.status && next.data) this.adopt(next);
        else await this.newLayout(DEFAULT_LAYOUT_NAME);
      }
    }
    void this.refreshList();
    return true;
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private async replaceDeleted(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.leaveSave = null;
    this.inFlight = null;
    this.initialState = null;
    this.pendingLinkBase.set(null);
    this.stagedDisplay = false;
    this.lastError.set(null);
    this.status.set('loading');
    const source = { id: null, version: 0, name: DEFAULT_LAYOUT_NAME };
    this.active.set(source);
    this.replacing = source;
    try {
      const next = await this.call(this.remote.active().pipe(timeout(LOAD_TIMEOUT_MS)));
      if (!this.sameReader() || this.active() !== source || this.dirty) return;
      if (next?.status && next.data) {
        this.adopt(next);
        return;
      }
      // Only a confirmed empty list permits creating the default layout.
      if (next?.status && (await this.newLayout(DEFAULT_LAYOUT_NAME))) return;
      if (!this.sameReader() || this.active() !== source || this.dirty) return;
      this.current = this.lastCapture = this.baseline = null;
      this.lastJson = null;
      this.incoming.set({ state: null, seq: ++this.seq });
      const reason = this.lastError() || next?.message || 'The engine could not be reached.';
      this.lastError.set(`Layout deleted. ${reason} Open another layout or reload.`);
      this.status.set('error');
    } finally {
      if (this.replacing === source) this.replacing = null;
    }
  }

  private startLoad(): WorkspaceCache | null {
    this.leaveSave = null;
    this.confirmedLayout = undefined;
    this.confirmedDisplay = undefined;
    this.baseline = null;
    this.lastCapture = null;
    this.status.set('loading');
    this.clearConflict();
    this.stagedDisplay = false;
    this.pendingLinkBase.set(null);
    return readCache();
  }

  private async doLoad(): Promise<void> {
    const reader = this.reader;
    if (!this.sameReader(reader)) return;
    // Route teardown starts a flush without waiting for it. A fast return can
    // overlap that save, so keep its source and draft intact during the read.
    const leaving = this.readability() && this.inFlight ? this.active() : null;
    if (leaving?.id === null) {
      // A first save has no id to reconcile with an active-layout read.
      // Re-running migration here can create the same chart twice. Keep
      // the draft and let the outstanding save assign its id.
      this.initialState = this.current;
      return;
    }
    let cache = leaving ? null : this.startLoad();
    let res: ResponseData<ChartLayoutDto | null> | null = null;
    try {
      res = await firstValueFrom(this.remote.active().pipe(timeout(LOAD_TIMEOUT_MS)));
    } catch {
      res = null;
    }

    if (!this.sameReader(reader)) return;
    if (leaving) {
      const current = this.active();
      if (
        current.id === leaving.id &&
        (!res?.status ||
          (res.data && res.data.id === current.id && res.data.version <= current.version))
      ) {
        // Keep the outstanding request or its acknowledgement. Replaying
        // the cache here could retry the very same edit on the old version.
        this.initialState = this.current;
        if (res?.status) void this.refreshList();
        return;
      }
      // A different layout or a newer revision still needs normal recovery.
      // The read can already include the pending write. Its late reply
      // must not hold up the next edit on the confirmed revision.
      if (current === leaving) this.inFlight = null;
      cache = this.startLoad();
    }

    // A different active layout can displace the only full local copy.
    const keepOpen =
      this.readability() && res?.status && res.data && cache
        ? this.protectDraft(cache, res.data)
        : null;
    if (!res || !res.status || keepOpen) {
      // Keep the original layout and revision together. Never apply the
      // local editor buffer to a different layout or advance its revision.
      this.initialState = cache?.state ?? null;
      this.active.set({
        id: cache?.layoutId ?? null,
        name: cache?.name ?? DEFAULT_LAYOUT_NAME,
        version: cache?.version ?? 0,
      });
      this.lastJson = cache?.state ? sharedJson(cache.state) : null;
      this.current = cache?.state ?? null;
      this.dirty = !!cache?.dirty;
      this.stagedDisplay = !!cache?.stagedDisplay;
      if (this.readability() && cache?.pendingLinkBase)
        this.pendingLinkBase.set(cache.pendingLinkBase);
      if (keepOpen) {
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        this.status.set('error');
        this.lastError.set(keepOpen);
        void this.refreshList();
        return;
      }
      this.status.set('offline');
      this.schedule(RETRY_MS[0]);
      return;
    }

    if (res.data) {
      const l = res.data;
      const serverState = isWorkspaceState(l.state)
        ? withDeviceSizes(l.state, readDeviceSizes(l.id))
        : null;
      this.rememberDisplayBasis(serverState, l);
      // C15: the state this session started from (throttled by `rememberVersion` itself).
      if (this.readability()) rememberVersion(l.id, l.version, serverState, 'session');
      // An ordinary edit can include a Pine draft as well as links. The smaller
      // staged display projection cannot recover that work after a competing save.
      const conflict =
        this.readability() &&
        cache?.dirty === true &&
        cache.layoutId === l.id &&
        Number.isInteger(cache.version) &&
        cache.version >= 0 &&
        cache.version < l.version &&
        cache.state &&
        (!serverState || recoveryJson(cache.state) !== recoveryJson(serverState));
      if (
        (cache?.dirty || cache?.stagedDisplay) &&
        cache.layoutId === l.id &&
        (cache.version === l.version || conflict) &&
        cache.state
      ) {
        // A dirty cache left by a v2-only tab must not replace fields it could not read.
        const recovered =
          cache.state.v < DISPLAY_WORKSPACE_VERSION
            ? workspaceForSave(serverState, null, cache.state)
            : cache.state;
        this.initialState = recovered;
        this.active.set({ id: l.id, name: l.name, version: cache.version });
        this.current = recovered;
        this.lastJson = sharedJson(recovered);
        this.dirty = cache.dirty;
        this.stagedDisplay = !!cache.stagedDisplay;
        if (this.stagedDisplay) this.checkPendingLinks(serverState, recovered);
        if (conflict) this.showConflict(recovered, l);
        else if (this.dirty) this.schedule(0);
        else this.status.set('saved');
      } else {
        this.initialState = this.openDisplay(l, serverState);
      }
    } else {
      await this.migrate(cache);
      if (!this.sameReader(reader)) return;
    }
    void this.refreshList();
  }

  /** Before reusing the cache slot, keep an unconfirmed edit on its own
   * layout. Return the reason to leave it open if it has no other home. */
  private protectDraft(cache: WorkspaceCache, active: ChartLayoutDto): string | null {
    const draft = cache.state;
    if (cache.dirty !== true || !draft) return null;
    if (cache.layoutId === null) {
      // A first save may have reached the engine just before the tab closed.
      // Only a matching name and all shared fields can acknowledge it.
      if (
        cache.name !== active.name ||
        !isWorkspaceState(active.state) ||
        recoveryJson(draft) !== recoveryJson(active.state)
      )
        return 'This draft has no saved layout yet. Your edits are still open in this browser.';
      rememberDeviceSizes(active.id, draft);
    } else if (
      Number.isSafeInteger(cache.layoutId) &&
      cache.layoutId !== active.id &&
      !rememberVersion(cache.layoutId, cache.version, draft, 'unconfirmed')
    )
      return 'This browser could not keep a recovery copy. Your unsaved layout is still open.';
    return null;
  }

  private checkPendingLinks(
    confirmed: ChartWorkspaceState | null,
    local: ChartWorkspaceState | null,
  ): void {
    if (!this.readability() || !local) {
      this.pendingLinkBase.set(null);
      return;
    }
    const base = linkSettings(confirmed ?? { v: WORKSPACE_VERSION });
    this.pendingLinkBase.set(base === linkSettings(local) ? null : base);
  }

  private rememberDisplayBasis(server: ChartWorkspaceState | null, layout: ChartLayoutDto): void {
    this.lastOpenedAt = layout.lastOpenedAt;
    if (this.readability()) {
      const { id, version, name } = layout;
      this.confirmedLayout = {
        id,
        version,
        name,
        state: isWorkspaceState(layout.state) ? layout.state : server,
      };
    }
    this.confirmedDisplay = this.readability()
      ? displayBasis(server ?? { v: WORKSPACE_VERSION })
      : undefined;
  }

  /** Advance only the revision. The local editor, links, extensions and
   * unsaved status all belong to the draft already on this tab. */
  private advanceUnchanged(layout: ChartLayoutDto): boolean {
    const base = this.confirmedLayout;
    const active = this.active();
    if (
      !base ||
      active.id !== base.id ||
      active.version !== base.version ||
      layout.id !== base.id ||
      layout.name !== base.name ||
      !Number.isSafeInteger(layout.version) ||
      layout.version <= base.version ||
      !base.state ||
      !isWorkspaceState(layout.state) ||
      recoveryJson(layout.state) !== recoveryJson(base.state)
    )
      return false;
    this.rememberDisplayBasis(layout.state, layout);
    this.active.set({ ...active, version: layout.version });
    this.writeCache();
    return true;
  }

  /** Used on first load and after a layout switch. A newer revision cannot silently
   * replace unsaved links or restore stale studies, scripts or device sizes. */
  private openDisplay(
    l: ChartLayoutDto,
    server: ChartWorkspaceState | null,
  ): ChartWorkspaceState | null {
    // A departing layout can have a save outstanding after its draft was
    // backed up. Its reply is guarded by the source layout, and its finally
    // by the request identity. It must not block saves for the new layout.
    if (this.readability() && l.id !== this.active().id) this.inFlight = null;
    const local = stagedDisplay(
      l.id,
      l.version,
      server ?? { v: WORKSPACE_VERSION },
      this.readability(),
    );
    const state = local?.state ?? server;
    this.active.set({ id: l.id, name: l.name, version: local?.version ?? l.version });
    this.stagedDisplay = !!local;
    this.checkPendingLinks(server, local?.state ?? null);
    this.baseline = null;
    this.lastCapture = null;
    this.current = state;
    this.lastJson = state ? sharedJson(state) : null;
    this.dirty = false;
    if (this.readability()) this.lastError.set(null);
    if (local && local.version !== l.version) this.showConflict(local.state, l);
    else this.status.set('saved');
    this.writeCache();
    return state;
  }

  /** First load for this operator: upload what this browser had, then the engine owns it. */
  private async migrate(cache: WorkspaceCache | null): Promise<void> {
    const reader = this.reader;
    if (!this.sameReader(reader)) return;
    const { layouts, lastId } = this.legacy.legacyLayouts();
    const last = layouts.find((l) => l.id === lastId) ?? null;
    const initial = cache?.state ?? (last ? legacyToState(last) : null);
    const created = await this.call(
      this.remote.create({
        name: last?.name ?? DEFAULT_LAYOUT_NAME,
        state: initial ? withoutDeviceSizes(initial) : initial,
        activate: true,
      }),
    );
    if (!this.sameReader(reader)) return;
    if (!created?.status || !created.data) {
      this.initialState = initial;
      this.current = initial;
      this.dirty = !!initial;
      this.status.set('offline');
      this.schedule(RETRY_MS[0]);
      return;
    }
    let all = true;
    for (const l of layouts) {
      if (l === last) continue;
      const r = await this.call(
        this.remote.create({ name: l.name, state: legacyToState(l), activate: false }),
      );
      if (!this.sameReader(reader)) return;
      all &&= !!r?.status;
    }
    if (all) this.legacy.clearLegacyLayouts();
    this.initialState = initial;
    this.current = initial;
    this.rememberDisplayBasis(initial, created.data);
    this.lastJson = initial ? sharedJson(initial) : null;
    this.dirty = false;
    this.active.set({
      id: created.data.id,
      name: created.data.name,
      version: created.data.version,
    });
    this.writeCache();
    this.status.set('saved');
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.save();
    }, ms);
  }

  private save(): Promise<void> {
    if (!this.sameReader()) {
      // A session refresh can leave storage shut just as the debounce
      // expires. Recheck locally on the existing timer, without making a
      // request. A different signed-in reader ends this retry chain.
      if (
        this.reader.namespace &&
        appStorage.namespace === null &&
        this.dirty &&
        this.current &&
        !this.conflict() &&
        !this.timer &&
        !this.inFlight
      ) {
        this.status.set('waiting');
        const delay =
          this.retry === 0
            ? SAVE_DEBOUNCE_MS
            : RETRY_MS[Math.min(this.retry - 1, RETRY_MS.length - 1)];
        this.retry++;
        this.schedule(delay);
      } else if (this.status() === 'waiting' && appStorage.namespace !== null) {
        this.status.set('error');
        this.lastError.set('The chart reader changed. The draft stays with the original reader.');
      }
      return Promise.resolve();
    }
    if (this.inFlight) return this.inFlight;
    // A route flush, retry or layout switch cannot settle a visible conflict.
    if (!this.dirty || !this.current || this.conflict()) return Promise.resolve();
    const source = this.active();
    const request = this.doSave().finally(() => {
      if (this.inFlight !== request) return;
      this.inFlight = null;
      if (!this.sameReader()) return;
      // A successful rename advanced this layout while its edit was on
      // the wire. Retry the latest draft once the old request releases it.
      if (
        this.readability() &&
        this.active().id === source.id &&
        this.active().version !== source.version &&
        this.dirty &&
        !this.conflict() &&
        (this.status() === 'saving' || (this.status() === 'pending' && !this.timer))
      ) {
        this.status.set('pending');
        this.schedule(SAVE_DEBOUNCE_MS);
      }
    });
    this.inFlight = request;
    return request;
  }

  private async doSave(conflicts = 0, recreated = false): Promise<void> {
    let state = this.current!;
    let captured = this.lastCapture;
    let sentJson = this.lastJson;
    const source = this.active();
    const { id, version } = source;
    const reader = this.reader;
    const superseded = () => {
      if (!this.sameReader(reader)) return true;
      const current = this.active();
      return id === null ? current !== source : current.id !== id || current.version !== version;
    };
    this.status.set('saving');
    let res: ResponseData<ChartLayoutDto> | null = null;
    try {
      if (id !== null && this.leaveSave?.source === source) {
        // Visibility returned, or the route is being left. Check the actual
        // layout, even if another tab has since activated a different one.
        const check = await firstValueFrom(this.remote.get(id).pipe(timeout(LOAD_TIMEOUT_MS)));
        if (superseded()) return;
        if (check?.status && check.data && check.data.id === id && check.data.version > version) {
          res = check;
        }
      }
      res ??=
        id === null
          ? await firstValueFrom(
              this.remote.create({
                name: this.active().name,
                state: withoutDeviceSizes(state),
                activate: true,
              }),
            )
          : await firstValueFrom(
              this.remote.update(id, {
                state: withoutDeviceSizes(state),
                expectedVersion: version,
              }),
            );
    } catch (err) {
      if (this.readability() && superseded()) return;
      if (
        err instanceof HttpErrorResponse &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 401 &&
        err.status !== 408
      ) {
        this.lastError.set((err.error as { message?: string })?.message ?? err.message);
        this.status.set('error');
        return;
      }
      this.offlineRetry();
      return;
    }

    // A switch may have completed while this request was in flight. Even
    // a conflict belongs to the original chart and must never use the new
    // chart's current state as the local side of the choice.
    // A stale save may reach us before the rename that won the race.
    if (res?.responseCode === '-409' && this.renaming?.source === source) await this.renaming.reply;
    if (this.readability() && superseded()) return;
    const leave = this.leaveSave;
    let acknowledged = false;
    if (
      leave?.source === source &&
      res?.data?.id === id &&
      res.data.version > version &&
      (res.status || res.responseCode === '-409')
    ) {
      this.leaveSave = null;
      // Either the read found a newer revision or the keepalive won the
      // race after the read. Only exact shared content acknowledges it.
      if (
        isWorkspaceState(res.data.state) &&
        recoveryJson(res.data.state) === recoveryJson(leave.state)
      ) {
        ({ state, captured, sentJson } = leave);
      } else if (
        !isWorkspaceState(res.data.state) ||
        recoveryJson(res.data.state) !== recoveryJson(state)
      ) {
        if (!conflicts && this.advanceUnchanged(res.data)) return this.doSave(1, recreated);
        this.showConflict(this.current ?? state, res.data);
        return;
      }
      acknowledged = true;
    }
    if (res?.data && (res.status || acknowledged)) {
      this.rememberDisplayBasis(state, res.data);
      this.retry = 0;
      this.baseline = captured;
      if (this.readability()) {
        if (id === null) this.modes?.layoutSaved(res.data.id);
        else {
          const version = res.data.version;
          this.layouts.update((rows) => rows.map((r) => (r.id === id ? { ...r, version } : r)));
        }
        if (recreated) rememberVersion(res.data.id, 0, state, 'deleted');
        // Mode preferences can travel only with an ordinary workspace edit.
        this.modes?.syncStaged();
      }
      this.active.set({ id: res.data.id, name: res.data.name, version: res.data.version });
      // Edits made while this save was in flight are still unsaved.
      const changed = this.lastJson !== sentJson;
      if (this.stagedDisplay && !changed) forgetDisplay(res.data.id);
      this.stagedDisplay = changed && displayOnly(captured, this.lastCapture, this.readability());
      this.dirty = changed && !this.stagedDisplay;
      this.checkPendingLinks(state, this.stagedDisplay ? this.current : null);
      this.writeCache();
      if (this.readability()) this.lastError.set(null);
      this.status.set(this.dirty ? 'pending' : 'saved');
      if (this.dirty) this.schedule(SAVE_DEBOUNCE_MS);
      if (id === null) void this.refreshList();
      return;
    }
    if (res?.responseCode === '-409' && res.data && id !== null && this.readability()) {
      // A different device can advance the revision by switching charts.
      // Retry once against an exact match of the last confirmed contents.
      if (!conflicts && this.advanceUnchanged(res.data)) return this.doSave(1, recreated);
      // C15: saved elsewhere meanwhile. No silent re-send: the operator chooses (`resolveConflict`).
      this.showConflict(this.current ?? state, res.data);
      return;
    }
    if (res?.responseCode === '-409' && res.data && conflicts < 2) {
      // Saved elsewhere meanwhile. This edit is fresh (the operator just made it): it wins.
      // A newer client may have added or changed fields our page cannot edit.
      this.active.set({ id: res.data.id, name: res.data.name, version: res.data.version });
      this.keepServerExtensions(res.data);
      this.writeCache();
      return this.doSave(conflicts + 1);
    }
    if (res?.responseCode === '-14') {
      // Deleted elsewhere: keep the work as a new layout rather than losing it.
      if (this.readability()) {
        if (id === null) return void this.fail(res);
        if (this.removing.has(id)) return; // the delete can succeed before its reply arrives
        rememberVersion(id, version, this.current, 'deleted');
        this.modes?.layoutDeletedElsewhere(id);
      }
      this.active.set({ id: null, name: this.active().name, version: 0 });
      return this.doSave(conflicts + 1, true);
    }
    this.lastError.set(res?.message ?? 'The layout was not saved.');
    this.status.set('error');
  }

  private showConflict(mine: ChartWorkspaceState, l: ChartLayoutDto): void {
    // Never treat the competing changes as the base for a still-unresolved draft.
    this.confirmedLayout = undefined;
    this.confirmedDisplay = undefined;
    this.conflictLayout = l;
    this.conflict.set(
      makeConflict({
        layoutId: l.id,
        name: l.name,
        mine,
        theirs: isWorkspaceState(l.state) ? l.state : { v: WORKSPACE_VERSION },
        theirsVersion: l.version,
        theirsUpdatedAt: l.updatedAt || null,
      }),
    );
    this.lastError.set(CONFLICT_ERROR);
    this.status.set('error');
  }

  private offlineRetry(): void {
    this.status.set('offline');
    const ms = RETRY_MS[Math.min(this.retry, RETRY_MS.length - 1)];
    this.retry++;
    this.schedule(ms);
  }

  /** Tab regained focus with nothing unsaved: adopt a newer save from another tab or machine. */
  async refreshIfNewer(): Promise<void> {
    const reader = this.reader;
    if (!this.sameReader(reader)) return;
    const { id, version } = this.active();
    if (this.dirty && this.leaveSave?.source === this.active() && !this.loading) {
      await this.save();
      return;
    }
    if (id === null || this.dirty || this.inFlight || this.loading) return;
    let res: ResponseData<ChartLayoutDto | null> | null;
    try {
      res = await firstValueFrom(this.remote.active());
    } catch {
      return;
    }
    if (!this.sameReader(reader) || !res?.status || this.dirty || this.inFlight) return;
    const l = res.data;
    if (!l) return;
    if (
      this.readability() &&
      (this.loading ||
        this.conflict() ||
        this.active().id !== id ||
        this.active().version !== version)
    )
      return;
    if (this.readability() && this.advanceUnchanged(l)) return;
    if (this.linksPending() && this.current) {
      if (l.id !== id || l.version <= version) return;
      if (!isWorkspaceState(l.state) || linkSettings(l.state) !== linkSettings(this.current)) {
        // A background refresh is not itself a switch. Require evidence
        // of activation and a recoverable matching draft before rebasing.
        if (
          l.lastOpenedAt &&
          l.lastOpenedAt !== this.lastOpenedAt &&
          isWorkspaceState(l.state) &&
          this.confirmedDisplay === displayBasis(l.state)
        ) {
          const staged = stagedDisplay(id, l.version, l.state, true);
          if (
            staged?.version === l.version &&
            linkSettings(staged.state) === linkSettings(this.current)
          ) {
            this.adopt(res);
            return;
          }
        }
        this.showConflict(this.current, l);
        return;
      }
      forgetDisplay(id);
    }
    if (l.id !== id || l.version > version) this.adopt(res);
  }

  /** Renames, duplicates and conflict replies can advance the active version without
   * applying the returned state to the page. Use that version's opaque fields on the next edit. */
  private keepServerExtensions(layout: ChartLayoutDto, keepingMine = false): void {
    const server = layout.state;
    if (!isWorkspaceState(server) || server.v < DISPLAY_WORKSPACE_VERSION) return;
    if (this.current && server.v < this.current.v) return;
    const capture = this.lastCapture ?? (this.dirty ? this.current : null);
    this.current = capture
      ? workspaceForSave(keepingMine ? withoutRemoteGroups(server) : server, this.baseline, capture)
      : server;
    this.lastJson = sharedJson(this.current);
  }

  /** A copy confirms only the snapshot that was sent. Keep later edits on the
   * open chart, with the same display-only and autosave rules as an ordinary save. */
  private openCopy(
    res: ResponseData<ChartLayoutDto>,
    sent: ChartWorkspaceState,
    captured: ChartWorkspaceState | null,
    sentJson: string | null,
  ): boolean {
    this.baseline = captured;
    const changed = this.lastJson !== sentJson;
    this.stagedDisplay = changed && displayOnly(captured, this.lastCapture, true);
    this.dirty = changed && !this.stagedDisplay;
    this.checkPendingLinks(sent, this.current);
    this.lastError.set(null);
    const opened = this.adopt(res, false);
    if (this.dirty) {
      this.status.set('pending');
      this.schedule(SAVE_DEBOUNCE_MS);
    }
    return opened;
  }

  /** Make a layout the open one and hand its state to the page. */
  private adopt(res: ResponseData<ChartLayoutDto | null> | null, apply = true): boolean {
    if (!res?.status || !res.data) return this.fail(res);
    this.leaveSave = null;
    const l = res.data;
    const server = isWorkspaceState(l.state)
      ? withDeviceSizes(l.state, readDeviceSizes(l.id))
      : null;
    this.rememberDisplayBasis(server, l);
    if (this.readability()) rememberVersion(l.id, l.version, server, 'session');
    if (apply) {
      this.incoming.set({ state: this.openDisplay(l, server), seq: ++this.seq });
    } else {
      this.active.set({ id: l.id, name: l.name, version: l.version });
      this.keepServerExtensions(l);
      this.writeCache();
      this.status.set('saved');
    }
    void this.refreshList();
    return true;
  }

  // ── C15 conflict (flag `chart-readability`) ──────────────────────────────────

  /**
   * Settle {@link conflict}. Every choice keeps both sides: `mine` sends this tab's edit over the other version (that
   * one kept as a previous version); `theirs` applies the other change (this edit kept as a previous version); `both`
   * saves this edit as a new layout and opens it, the original keeping the other change. Resolves whether it held.
   */
  async resolveConflict(
    choice: ConflictChoice,
    chooseReplacement?: (copies: LayoutVersionCopy[]) => Promise<LayoutVersionCopy | null>,
  ): Promise<boolean> {
    const c = this.conflict();
    const theirs = this.conflictLayout;
    if (!c || !theirs || !this.readability() || this.choosingReplacement()) return false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.inFlight) await this.inFlight;
    if (!this.sameReader() || this.conflict() !== c || this.copyingConflict()) return false;
    const plan = planResolution(c, choice);
    if (plan.kind !== 'fork') {
      // Either replacement needs a recoverable copy of the side it displaces.
      // Take the newest local edit, including changes since this dialog opened.
      const local = plan.kind === 'adopt';
      const version = local ? this.active().version : c.theirsVersion;
      const state = local ? (this.current ?? plan.keepCopy.state) : plan.keepCopy.state;
      const reason = plan.keepCopy.reason;
      let kept = rememberVersion(plan.layoutId, version, state, reason);
      if (!kept && chooseReplacement) {
        const options = replacementOptions(plan.layoutId, version, state, reason);
        if (options.length) {
          const reader = this.reader;
          this.choosingReplacement.set(true);
          try {
            const selected = await chooseReplacement(options);
            if (
              !this.sameReader() ||
              !selected ||
              this.conflict() !== c ||
              this.active().id !== plan.layoutId
            )
              return false;
            kept = rememberVersion(
              plan.layoutId,
              version,
              local ? (this.current ?? state) : state,
              reason,
              Date.now(),
              selected,
            );
          } finally {
            if (reader === this.reader) this.choosingReplacement.set(false);
          }
        }
      }
      if (!kept) {
        this.lastError.set(
          'This browser could not keep a recovery copy. Neither version was replaced. Choose Keep both to save your edit as a new layout.',
        );
        this.status.set('error');
        return false;
      }
    }
    switch (plan.kind) {
      case 'overwrite': {
        this.clearConflict();
        if (this.active().id !== plan.layoutId) return false;
        // Edits made after the conflict was raised are this tab's too: send the newest.
        this.current ??= plan.state;
        this.active.set({ ...this.active(), version: plan.expectedVersion });
        this.dirty = true;
        // The choice covers the fields this console edits. Carry forward the
        // other writer's version and opaque fields just as on a legacy retry.
        this.keepServerExtensions(theirs, true);
        this.lastError.set(null);
        await this.save();
        return this.status() === 'saved' || this.status() === 'pending';
      }
      case 'adopt': {
        this.clearConflict();
        this.lastError.set(null);
        if (this.stagedDisplay) forgetDisplay(plan.layoutId);
        return this.adopt({ status: true, data: theirs, message: '', responseCode: '00' });
      }
      case 'fork': {
        // Edits made after the conflict was raised are this tab's too: the copy carries the newest.
        const mine = this.current ?? plan.state;
        const source = this.active();
        const captured = this.lastCapture;
        const sentJson = this.lastJson;
        this.copyRequest.set(c);
        try {
          const res = await this.call(
            this.remote.create({
              name: plan.name,
              state: withoutDeviceSizes(mine),
              activate: true,
            }),
          );
          // Escape can close the dialog during the request. A late result belongs
          // in the list, but must never replace the current layout or its draft.
          if (!this.sameReader() || this.conflict() !== c || this.active() !== source) {
            if (res?.status) void this.refreshList();
            return false;
          }
          if (!res?.status || !res.data) return this.fail(res); // keep the conflict open for retry
          if (this.stagedDisplay) forgetDisplay(c.layoutId);
          rememberDeviceSizes(res.data.id, mine);
          this.clearConflict();
          if (this.lastJson !== sentJson) return this.openCopy(res, mine, captured, sentJson);
          this.lastError.set(null);
          return this.adopt(res);
        } finally {
          if (this.copyRequest() === c) this.copyRequest.set(null);
        }
      }
    }
  }

  /** Closed without a choice: the edit stays unsaved (status "Not saved"); the next save asks again. */
  dismissConflict(): void {
    this.clearConflict();
  }

  private clearConflict(): void {
    this.conflict.set(null);
    this.conflictLayout = null;
  }

  private readability(): boolean {
    return this.flags?.isOn(READABILITY_FLAG) ?? false;
  }

  private fail(res: ResponseData<unknown> | null): false {
    this.lastError.set(res?.message ?? 'The engine could not be reached.');
    if (!res) this.status.set('offline');
    return false;
  }

  private async call<T>(obs: Observable<ResponseData<T>>): Promise<ResponseData<T> | null> {
    try {
      return await firstValueFrom(obs);
    } catch {
      return null;
    }
  }

  private flushOnUnload(): void {
    if (!this.sameReader()) return;
    const source = this.active();
    const { id, version } = source;
    if (!this.dirty || id === null || !this.current || this.conflict()) return;
    if (this.leaveSave?.source === source && this.leaveSave.sentJson === this.lastJson) return;
    // A tab being closed cannot reconcile a conflict. Never blind-write over a newer
    // layout from another client. The cache stays dirty until the next version check.
    const sent = this.remote.sendOnUnload(`/chart/layouts/${id}`, 'PUT', {
      state: withoutDeviceSizes(this.current),
      expectedVersion: version,
    });
    if (sent && this.readability()) {
      this.leaveSave = {
        source,
        state: this.current,
        captured: this.lastCapture,
        sentJson: this.lastJson,
      };
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private writeCache(): void {
    if (!this.sameReader()) return;
    const { id, name, version } = this.active();
    rememberDeviceSizes(id, this.current);
    const pendingLinkBase = this.pendingLinkBase();
    const cache: WorkspaceCache = {
      layoutId: id,
      name,
      version,
      state: this.current,
      dirty: this.dirty,
      ...(this.stagedDisplay ? { stagedDisplay: true } : {}),
      ...(pendingLinkBase ? { pendingLinkBase } : {}),
    };
    if (id !== null && this.stagedDisplay && this.current)
      stageDisplay(
        id,
        version,
        this.current,
        this.readability(),
        this.linksPending(),
        this.confirmedDisplay,
      );
    try {
      appStorage.setItem(WORKSPACE_CACHE_KEY, JSON.stringify(cache));
    } catch {
      /* too large or blocked: the engine still has it */
    }
  }
}

function readCache(): WorkspaceCache | null {
  try {
    const raw = appStorage.getItem(WORKSPACE_CACHE_KEY);
    const c = raw ? (JSON.parse(raw) as WorkspaceCache) : null;
    return c && typeof c === 'object'
      ? { ...c, state: isWorkspaceState(c.state) ? c.state : null }
      : null;
  } catch {
    return null;
  }
}
