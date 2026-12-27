import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';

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
 * - {@link hydrate} runs before the chart page renders: engine values are written into the cache
 *   (the engine wins), and keys only this browser has are uploaded once — so nothing set before
 *   preferences were server-side is lost.
 * - {@link setItem} writes the cache at once and pushes to the engine on a short debounce;
 *   `pagehide` flushes what is still pending with a keepalive request.
 */
@Injectable({ providedIn: 'root' })
export class ChartPrefsService {
  private readonly remote = inject(ChartLayoutsService);
  private readonly readability =
    inject(FeatureFlagsService, { optional: true })?.isOn('chart-readability') ?? false;
  private readonly reader = chartStorageReader(this.readability);
  private readonly sameReader = this.reader.current;
  // Hydration runs once per document. Protect local edits even when a
  // save finishes before an older preference list arrives.
  // A later edit (even to the same value) retires the old callback.
  private readonly localEdits = new Map<string, symbol>();
  private readonly pending = new Map<string, string | null>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private hydration: Promise<void> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.flushOnUnload());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flushOnUnload();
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
    for (const key of SYNCED_PREF_KEYS) {
      if (this.localEdits.has(key)) continue;
      if (key === MODES && this.getItem(STAGED_MODES)) continue;
      if (server.has(key)) {
        const v = server.get(key);
        try {
          if (typeof v === 'string') local()?.setItem(key, v);
          else if (v === null) local()?.removeItem(key);
        } catch {
          /* ignore */
        }
      } else {
        // Set in this browser before preferences were server-side: upload it once.
        const mine = this.getItem(key);
        if (mine !== null) this.queue(key, mine);
      }
    }
  }

  private queue(key: string, value: string | null): void {
    if (this.readability) this.localEdits.set(key, Symbol());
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
      const retry = () => {
        if (edit === this.localEdits.get(key) && !this.pending.has(key))
          this.queueLater(key, value, edit);
      };
      this.remote.setPreference(key, value).subscribe({
        next: (r) =>
          this.reader.whenCurrent(() => {
            if (edit !== this.localEdits.get(key)) return;
            if (!r?.status) return retry();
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
          if (edit !== this.localEdits.get(key)) return;
          if (key === MODES && this.getItem(key) !== value) return;
          if (!this.pending.has(key)) this.queue(key, value);
        }),
      15_000,
    );
  }

  private flushOnUnload(): void {
    if (!this.sameReader() || !this.pending.size) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const [key, value] of this.pending)
      this.remote.sendOnUnload(`/chart/preferences/${encodeURIComponent(key)}`, 'PUT', { value });
    this.pending.clear();
  }
}
