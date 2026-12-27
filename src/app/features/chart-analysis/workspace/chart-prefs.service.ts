import { DestroyRef, Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';

import { NotificationService } from '@core/notifications/notification.service';
import { ChartLayoutsService } from '@core/services/chart-layouts.service';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { appStorage } from '@core/storage/app-storage';
import { chartStorageReader } from './chart-storage-reader';

/**
 * The chart's per-viewer preferences that follow the operator across browsers and machines. Screen-dependent ones —
 * the floating drawing toolbar's and favourites bar's positions, the watchlist's list/details split — stay in the
 * browser (a laptop and a large monitor must not move each other's toolbars), as do pane heights and panel widths
 * (`device-sizes.ts`).
 * Each is the localStorage key the feature always used; the engine (`chart/preferences`) holds
 * the same string under the same key.
 */
export const SYNCED_PREF_KEYS = [
  'lascodia.chart.favouriteStudies',
  'lascodia.chart.studyTemplates.v1',
  'lascodia.chart.drawing-templates.v1',
  'lascodia.chart.pref.magnetStrength',
  'lascodia.chart.pref.stayInDrawing',
  'lascodia.chart.pref.favouriteIntervals',
  // Pine scripts' named input templates (PC-I12, `scripts/script-input-templates.ts`).
  'lascodia.chart.scriptInputTemplates.v1',
  // Favourite drawing tools and their toolbar's place (DR-I12, `drawings/drawing-favorites.service.ts`).
  'lascodia.chart.favoriteDrawingTools.v1',
  // Auto analysis layers (DR-I11).
  'lascodia.chart.pref.autoAnalysis',
  // US07: per asset class, the timeframe and study template a symbol of that class opens with.
  'lascodia.chart.assetClassDefaults.v1',
  // C09 chart modes (P1-MODES, `modes/mode-library.ts` MODES_PREF_KEY), written only by `ModeStore`.
  'lascodia.chart.modes.v1',
] as const;
export type SyncedPrefKey = (typeof SYNCED_PREF_KEYS)[number];

const SETTING_NAMES: Record<SyncedPrefKey, string> = {
  'lascodia.chart.favouriteStudies': 'favourite studies',
  'lascodia.chart.studyTemplates.v1': 'study templates',
  'lascodia.chart.drawing-templates.v1': 'drawing templates',
  'lascodia.chart.pref.magnetStrength': 'magnet strength',
  'lascodia.chart.pref.stayInDrawing': 'drawing mode',
  'lascodia.chart.pref.favouriteIntervals': 'favourite intervals',
  'lascodia.chart.scriptInputTemplates.v1': 'script input templates',
  'lascodia.chart.favoriteDrawingTools.v1': 'favourite drawing tools',
  'lascodia.chart.pref.autoAnalysis': 'automatic analysis layers',
  'lascodia.chart.assetClassDefaults.v1': 'asset class defaults',
  'lascodia.chart.modes.v1': 'chart modes',
};

type Value = string | null;
interface Unsent {
  value: Value;
  base?: Value;
}
const markKey = (key: string) => key + '.unsent.v1';

function readMark(key: string): Unsent | null {
  try {
    const mark = JSON.parse(appStorage.getItem(markKey(key)) ?? 'null');
    if (!mark || (mark.value !== null && typeof mark.value !== 'string')) return null;
    if (mark.base !== undefined && mark.base !== null && typeof mark.base !== 'string') return null;
    return mark;
  } catch {
    return null;
  }
}

const MODES = 'lascodia.chart.modes.v1';
const STAGED_MODES = MODES + '.staged';
const PUSH_DEBOUNCE_MS = 800;
const HYDRATE_TIMEOUT_MS = 4_000;

function local(): Storage | null {
  try {
    return appStorage;
  } catch {
    return null;
  }
}

/**
 * Two tiers, like drawings: localStorage is the synchronous cache every component reads, the
 * engine is the source of truth.
 *
 * - {@link hydrate} reconciles unsent changes against the last confirmed engine
 *   value. A conflicting engine edit wins. Local-only legacy keys upload once.
 * - {@link setItem} writes the cache at once and pushes to the engine on a short debounce;
 *   `pagehide` flushes what is still pending with a keepalive request.
 */
@Injectable({ providedIn: 'root' })
export class ChartPrefsService {
  private readonly remote = inject(ChartLayoutsService);
  private readonly notify = inject(NotificationService, { optional: true });
  private readonly destroy = inject(DestroyRef);
  // A missing base is unknown. Null is a verified absence, including removal.
  private readonly bases = new Map<string, Value>();
  private readonly unsent = new Map<string, Value>();
  private readonly memoryOnly = new Set<string>();
  private readonly flushed = new Set<string>();
  private readonly readability =
    inject(FeatureFlagsService, { optional: true })?.isOn('chart-readability') ?? false;
  private readonly reader = chartStorageReader(this.readability);
  private readonly sameReader = () => !this.destroy.destroyed && this.reader.current();
  // Hydration runs once per document. Protect local edits even when a
  // save finishes before an older preference list arrives.
  // A later edit (even to the same value) retires the old callback.
  private readonly localEdits = new Map<string, symbol>();
  private readonly pending = new Map<string, string | null>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private hydration: Promise<void> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      const hide = () => this.flushOnUnload();
      const show = () => {
        if (!this.readability || !this.sameReader()) return;
        this.flushed.clear();
        for (const [key, value] of this.unsent) {
          if (this.ownsMark(key, value)) this.queue(key, value);
        }
      };
      const visibility = () => {
        if (document.visibilityState === 'hidden') hide();
        else show();
      };
      window.addEventListener('pagehide', hide);
      window.addEventListener('pageshow', show);
      document.addEventListener('visibilitychange', visibility);
      this.destroy.onDestroy(() => {
        window.removeEventListener('pagehide', hide);
        window.removeEventListener('pageshow', show);
        document.removeEventListener('visibilitychange', visibility);
        if (this.timer) clearTimeout(this.timer);
        this.localEdits.clear();
        this.pending.clear();
        this.unsent.clear();
      });
    }
  }

  /** Storage-shaped view for code that takes a `Storage` (drawing templates). */
  readonly storage: Pick<Storage, 'getItem' | 'setItem'> = {
    getItem: (key) => this.getItem(key),
    setItem: (key, value) => this.setItem(key, value),
  };

  getItem(key: string): string | null {
    if (!this.sameReader()) return null;
    try {
      return local()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  setItem(key: string, value: string, stage = false): void {
    if (!this.sameReader()) return;
    if (stage && key === MODES) {
      // An older debounce or pagehide must never publish a superseded selection.
      this.pending.delete(MODES);
      this.localEdits.delete(MODES);
      const staged = this.getItem(STAGED_MODES);
      try {
        // Mark first so a partial storage write cannot trigger an upload on hydration.
        if (!staged) appStorage.setItem(STAGED_MODES, '1');
        appStorage.setItem(key, value);
        if (this.readability) this.forget(key);
      } catch {
        // ModeStore still holds the choice for this session.
        if (!staged) appStorage.removeItem(STAGED_MODES);
      }
      return;
    }
    try {
      local()?.setItem(key, value);
    } catch {
      /* cache unavailable — the engine still gets it */
    }
    if ((SYNCED_PREF_KEYS as readonly string[]).includes(key)) this.queue(key, value);
  }

  /** Release staged modes only after an ordinary layout edit has saved. */
  syncStagedModes(): void {
    if (!this.getItem(STAGED_MODES)) return;
    const value = this.getItem(MODES);
    if (value !== null) this.queue(MODES, value);
  }

  removeItem(key: string): void {
    if (!this.sameReader()) return;
    try {
      local()?.removeItem(key);
    } catch {
      /* ignore */
    }
    if ((SYNCED_PREF_KEYS as readonly string[]).includes(key)) this.queue(key, null);
  }

  /** Engine → cache once per session (shared promise); never rejects. */
  hydrate(): Promise<void> {
    if (!this.sameReader()) return Promise.resolve();
    this.hydration ??= this.doHydrate();
    return this.hydration;
  }

  private async doHydrate(): Promise<void> {
    let res;
    try {
      res = await firstValueFrom(this.remote.preferences().pipe(timeout(HYDRATE_TIMEOUT_MS)));
    } catch {
      this.hydration = null; // offline: the cache serves; try again next time
      return;
    }
    if (!res?.status || !this.sameReader()) {
      this.hydration = null;
      return;
    }
    const server = new Map((res.data ?? []).map((p) => [p.key, p.value]));
    const conflicts: string[] = [];
    for (const key of SYNCED_PREF_KEYS) {
      if (this.localEdits.has(key)) continue;
      const value = server.get(key) ?? null;
      if (typeof value !== 'string' && value !== null) continue;
      const mark = this.readability ? readMark(key) : null;
      if (this.readability) this.bases.set(key, value);
      if (key === MODES && this.getItem(STAGED_MODES) && !mark) continue;
      if (mark) {
        if (value !== mark.value && value === mark.base) {
          this.cache(key, mark.value);
          this.queue(key, mark.value);
          continue;
        }
        if (value !== mark.value) conflicts.push(SETTING_NAMES[key]);
        this.forget(key);
        if (key === MODES) appStorage.removeItem(STAGED_MODES);
        this.cache(key, value);
      } else if (server.has(key)) this.cache(key, value);
      else {
        // An older browser cache may predate engine-backed preferences.
        const mine = this.getItem(key);
        if (mine !== null) this.queue(key, mine);
      }
    }
    if (conflicts.length)
      this.notify?.warning(
        'The saved settings were kept. Your offline changes to ' +
          conflicts.join(', ') +
          ' were not kept.',
      );
  }

  private cache(key: string, value: Value): void {
    try {
      if (value === null) appStorage.removeItem(key);
      else appStorage.setItem(key, value);
    } catch {
      // Sync can continue in memory when browser storage is full.
    }
  }

  private forget(key: string): void {
    this.unsent.delete(key);
    this.memoryOnly.delete(key);
    this.flushed.delete(key);
    appStorage.removeItem(markKey(key));
  }

  private remember(key: string, value: Value): void {
    const previous = readMark(key);
    const base = this.bases.has(key) ? this.bases.get(key) : previous?.base;
    this.unsent.set(key, value);
    this.flushed.delete(key);
    this.memoryOnly.add(key);
    try {
      appStorage.setItem(markKey(key), JSON.stringify({ value, base }));
      if (readMark(key)?.value === value) this.memoryOnly.delete(key);
    } catch {
      // A superseded value must not be resurrected on the next reload.
      if (previous) appStorage.removeItem(markKey(key));
    }
  }

  private ownsMark(key: string, value: Value): boolean {
    const stored = readMark(key);
    // A different tab can confirm an edit and remove the mark while this
    // tab is waiting to retry. Only a failed storage write has no mark.
    return stored ? stored.value === value : this.memoryOnly.has(key);
  }

  private queue(key: string, value: string | null): void {
    if (this.readability) {
      this.localEdits.set(key, Symbol());
      this.remember(key, value);
    }
    this.pending.set(key, value);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.push(), PUSH_DEBOUNCE_MS);
  }

  private push(): void {
    this.timer = null;
    if (!this.sameReader()) {
      if (this.pending.size)
        this.reader.whenCurrent(() => {
          if (!this.timer && this.pending.size) this.push();
        });
      return;
    }
    for (const [key, value] of [...this.pending]) {
      if (!this.sameReader()) {
        this.reader.whenCurrent(() => this.push());
        return;
      }
      const edit = this.localEdits.get(key);
      this.pending.delete(key);
      if (this.readability && !this.ownsMark(key, value)) continue;
      const retry = () => {
        if (edit === this.localEdits.get(key) && !this.pending.has(key))
          this.queueLater(key, value, edit);
      };
      this.remote.setPreference(key, value).subscribe({
        next: (r) =>
          this.reader.whenCurrent(() => {
            if (!this.sameReader()) return;
            if (this.readability) {
              const confirmed =
                r?.status && (!r.data || (r.data.key === key && r.data.value === value));
              if (!confirmed) return retry();
              // Acknowledgement of a previous edit advances the base of the
              // newer edit in this tab. It cannot clear that newer change.
              if (!this.unsent.has(key)) return;
              this.bases.set(key, value);
              const latest = this.unsent.get(key)!;
              if (!this.ownsMark(key, latest)) return;
              if (edit !== this.localEdits.get(key)) {
                this.remember(key, latest);
                return;
              }
              this.forget(key);
            } else if (!r?.status) return retry();
            if (key === MODES && this.getItem(MODES) === value) appStorage.removeItem(STAGED_MODES);
          }),
        error: () => this.reader.whenCurrent(retry),
      });
    }
  }

  /** Retry a failed push after a pause (offline); a newer value queued meanwhile wins. */
  private queueLater(key: string, value: string | null, edit: symbol | undefined): void {
    setTimeout(
      () =>
        this.reader.whenCurrent(() => {
          if (edit !== this.localEdits.get(key) || !this.sameReader()) return;
          if (this.readability && (!this.unsent.has(key) || !this.ownsMark(key, value))) return;
          if (key === MODES && this.getItem(key) !== value) return;
          if (!this.pending.has(key)) this.queue(key, value);
        }),
      15_000,
    );
  }

  private flushOnUnload(): void {
    const waiting = this.readability ? this.unsent : this.pending;
    if (!this.sameReader() || !waiting.size) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const [key, value] of waiting) {
      if (this.readability && (this.flushed.has(key) || !this.ownsMark(key, value))) continue;
      this.remote.sendOnUnload(`/chart/preferences/${encodeURIComponent(key)}`, 'PUT', { value });
      if (this.readability) this.flushed.add(key);
    }
    this.pending.clear();
  }
}
