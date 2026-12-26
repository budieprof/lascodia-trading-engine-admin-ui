import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
  type Signal,
} from '@angular/core';
import type { Observable, Subscription } from 'rxjs';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import { appStorage } from '@core/storage/app-storage';

import { RiExposureApiService } from '../../../research-studio/intelligence/services/ri-api.service';
import type {
  FreshnessReport,
  ResearchExposure,
} from '../../../research-studio/intelligence/types/ri.types';
import {
  CHART_LAB_OVERLAYS,
  CHART_LAB_PERMISSIONS,
  type ChartLabOverlayId,
  type ChartLabPort,
} from '../chart-lab.contracts';
import { LabOverlayPrimitive, type LabOverlayLayer } from './lab-overlay-primitive';
import {
  exposureBands,
  freshnessStrip,
  freshnessWord,
  readWindow,
  utcMs,
  type BandLayout,
  type FreshnessStrip,
} from './overlay-geometry';
import {
  OVERLAY_HINTS,
  OVERLAY_TITLES,
  envelopeFailure,
  fmtUtc,
  phaseText,
  staleText,
  transportFailure,
  type OverlayPhase,
} from './overlay-state';

/** Where the three toggles are kept (per person and organisation, through appStorage). */
export const LAB_OVERLAYS_STORAGE_KEY = 'tradingChart.labOverlays.v1';
/** Quiet time after the visible range, symbol, timeframe or replay head last moved before a re-read. */
export const OVERLAY_SETTLE_MS = 400;
/** How often the port's range is looked at (cheap reads of chart state; no request). */
export const OVERLAY_WATCH_MS = 200;
/** At most this many exposure rows per read (engine allows 500; a "capped" chip says when there are more). */
export const OVERLAY_PAGE_SIZE = 200;
/** The laboratory's producer kind in the exposure ledger (engine `ResearchExposureProducerKind.LaboratoryTrial`). */
export const LAB_TRIAL_PRODUCER = 'LaboratoryTrial';

export type OverlayToggles = Record<ChartLabOverlayId, boolean>;

/** Toggles as stored; anything unreadable is OFF (opt-in). */
export function readToggles(raw: string | null): OverlayToggles {
  const out: OverlayToggles = { freshness: false, exposure: false, 'lab-trials': false };
  if (!raw) return out;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    for (const id of CHART_LAB_OVERLAYS) out[id] = v?.[id] === true;
  } catch {
    /* off */
  }
  return out;
}

interface ReadContext {
  symbol: string;
  timeframe: string;
  window: { fromMs: number; toMs: number } | null;
  cutMs: number | null;
}

/** One overlay's state: the last rows read, its phase, and its primitive while drawn. */
class OverlaySlot {
  readonly phase = signal<OverlayPhase>('off');
  readonly message = signal('');
  /** A failed refresh that kept the rows (null = the rows are current). */
  readonly stale = signal<string | null>(null);
  readonly readAtMs = signal<number | null>(null);
  readonly report = signal<FreshnessReport | null>(null);
  readonly rows = signal<ResearchExposure[] | null>(null);
  readonly total = signal<number | null>(null);
  /** What the rows were read for. */
  readonly readFor = signal<ReadContext | null>(null);
  sub: Subscription | null = null;
  primitive: LabOverlayPrimitive | null = null;
  detach: (() => void) | null = null;

  constructor(readonly id: ChartLabOverlayId) {}

  clear(): void {
    this.sub?.unsubscribe();
    this.sub = null;
    this.detach?.();
    this.detach = null;
    this.primitive = null;
    this.report.set(null);
    this.rows.set(null);
    this.total.set(null);
    this.stale.set(null);
    this.readAtMs.set(null);
    this.readFor.set(null);
    this.message.set('');
  }
}

/**
 * P2-D · intelligence overlays (Overlays tab). Three opt-in research-ledger layers on the price pane, all OFF by
 * default: freshness buckets, the exposure ledger and laboratory trials, read from Research Intelligence over the
 * visible range and drawn as the engine sent them. Ledger information ("windows already looked at"), never a result.
 * In replay nothing recorded after the head, and no part of a window after it, is drawn.
 */
@Component({
  selector: 'app-chart-lab-overlays',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
    }
    .note {
      margin: 0 0 8px;
      color: var(--text-muted, #59636e);
    }
    .overlay {
      border-top: 1px solid var(--border, #c9ced6);
      padding: 6px 0;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
    }
    .head label {
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
    }
    .hint,
    .state,
    .meta {
      margin: 3px 0 0;
      color: var(--text-muted, #59636e);
    }
    .state.warn {
      color: var(--warning, #9a6700);
    }
    .chip {
      display: inline-block;
      font-size: 11px;
      padding: 0 6px;
      border-radius: 999px;
      border: 1px solid var(--warning, #9a6700);
      color: var(--warning, #9a6700);
      font-weight: 500;
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 10px;
      margin: 4px 0 0;
      padding: 0;
      list-style: none;
    }
    .sw {
      display: inline-block;
      width: 10px;
      height: 8px;
      margin-right: 4px;
      vertical-align: middle;
      border-radius: 2px;
    }
    .rows {
      margin: 4px 0 0;
      padding: 0;
      list-style: none;
      max-height: 160px;
      overflow: auto;
    }
    .rows li {
      padding: 1px 0;
      font-variant-numeric: tabular-nums;
    }
  `,
  template: `
    <p class="note" data-testid="chart-lab-overlays-note">
      Research ledger overlays: windows already looked at. They show what was examined, never a
      result. Times in UTC.
    </p>
    @for (id of ids; track id) {
      <section class="overlay" [attr.data-testid]="'chart-lab-overlay-' + id">
        <div class="head">
          <label>
            <input
              type="checkbox"
              [attr.data-testid]="'chart-lab-overlay-toggle-' + id"
              [checked]="toggles()[id]"
              (change)="toggle(id, $any($event.target).checked)"
            />
            {{ titles[id] }}
          </label>
          @if (capped(id); as c) {
            <span class="chip" [attr.data-testid]="'chart-lab-overlay-capped-' + id"
              >capped: {{ c.shown }} of {{ c.total }}</span
            >
          }
        </div>
        <p class="hint">{{ hints[id] }}</p>
        @if (stateLine(id); as s) {
          <p class="state" [attr.data-testid]="'chart-lab-overlay-state-' + id">{{ s }}</p>
        }
        @if (slot(id).stale(); as stale) {
          <p class="state warn" [attr.data-testid]="'chart-lab-overlay-stale-' + id">{{ stale }}</p>
        }
        @if (toggles()[id] && cutNote(id); as cut) {
          <p class="meta" [attr.data-testid]="'chart-lab-overlay-cut-' + id">{{ cut }}</p>
        }
        @if (id === 'freshness') {
          @if (freshnessView(); as f) {
            <ul class="legend" data-testid="chart-lab-overlay-legend-freshness">
              <li><span class="sw" style="background: rgba(38, 166, 154, 0.7)"></span>Untouched</li>
              <li>
                <span class="sw" style="background: rgba(255, 167, 38, 0.8)"></span>Development used
                (n trials)
              </li>
              <li><span class="sw" style="background: rgba(239, 83, 80, 0.8)"></span>Spent</li>
              <li>
                <span class="sw" style="background: rgba(183, 28, 28, 0.95); width: 3px"></span
                >Confirmation spent
              </li>
              <li>
                <span class="sw" style="border: 1px dashed rgba(120, 123, 134, 0.9)"></span>Lower
                bound (history before the known start)
              </li>
            </ul>
            <p class="meta" data-testid="chart-lab-overlay-freshness-summary">
              Window {{ f.state }} · most trials on one bucket {{ f.maxTrials }} (engine) ·
              confirmation {{ f.confirmationAllowed ? 'allowed' : 'not allowed' }} · enforcement
              {{ f.enforced ? 'on' : 'off' }}
            </p>
            @if (f.refusal) {
              <p class="meta">{{ f.refusal }}</p>
            }
            @if (f.lowerBound) {
              <p class="meta" data-testid="chart-lab-overlay-freshness-lower-bound">
                Some buckets are a lower bound: the ledger's known history starts
                {{ f.knownHistoryFrom }}.
              </p>
            }
            <ul class="rows">
              @for (c of f.cells; track $index) {
                <li [attr.data-testid]="'chart-lab-overlay-bucket-' + $index">
                  {{ c.month }} · {{ c.lane }} · {{ c.word
                  }}{{ c.confirmationSpent ? ' · confirmation spent' : ''
                  }}{{ c.lowerBound ? ' · lower bound' : '' }}
                </li>
              }
            </ul>
          }
        } @else {
          @if (bandView(id); as b) {
            <ul class="rows">
              @for (r of b.rows; track r.id) {
                <li [attr.data-testid]="'chart-lab-overlay-row-' + id + '-' + r.id">
                  {{ r.producerKind }} · {{ r.trialCount }} trial{{
                    r.trialCount === 1 ? '' : 's'
                  }}
                  · {{ r.window }} · {{ r.purpose
                  }}{{ r.clipped ? ' · cut at the replay head' : '' }}
                </li>
              }
            </ul>
            @if (b.overflow > 0) {
              <p class="meta"
                >{{ b.overflow }} more overlapping windows are listed but not drawn.</p
              >
            }
          }
        }
      </section>
    }
  `,
})
export class ChartLabOverlaysComponent {
  readonly port = input.required<ChartLabPort>();

  private readonly auth = inject(AuthService);
  private readonly api = inject(RiExposureApiService);
  private readonly realtime = inject(RealtimeService, { optional: true });

  readonly ids = CHART_LAB_OVERLAYS;
  readonly titles = OVERLAY_TITLES;
  readonly hints = OVERLAY_HINTS;

  readonly toggles = signal<OverlayToggles>(
    readToggles(appStorage.getItem(LAB_OVERLAYS_STORAGE_KEY)),
  );
  /** The replay head as last seen (the cut applied to what is drawn). */
  readonly cutMs = signal<number | null>(null);

  private readonly slots: Record<ChartLabOverlayId, OverlaySlot> = {
    freshness: new OverlaySlot('freshness'),
    exposure: new OverlaySlot('exposure'),
    'lab-trials': new OverlaySlot('lab-trials'),
  };

  private watchTimer: ReturnType<typeof setInterval> | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private tickleTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingTickle = new Set<ChartLabOverlayId>();
  private lastKey = '';
  private realtimeSubs: Subscription[] = [];

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.teardown());
    // Toggles restored ON start reading once the port is bound (inputs are set before the first tick).
    queueMicrotask(() => {
      try {
        for (const id of CHART_LAB_OVERLAYS) if (this.toggles()[id]) this.enable(id);
      } catch {
        /* destroyed before the port was bound */
      }
    });
  }

  slot(id: ChartLabOverlayId): OverlaySlot {
    return this.slots[id];
  }

  private get canRead(): boolean {
    return this.auth.hasPermission(CHART_LAB_PERMISSIONS.intelRead);
  }

  toggle(id: ChartLabOverlayId, on: boolean): void {
    const next = { ...this.toggles(), [id]: on };
    this.toggles.set(next);
    appStorage.setItem(LAB_OVERLAYS_STORAGE_KEY, JSON.stringify(next));
    if (on) this.enable(id);
    else this.disable(id);
  }

  private enable(id: ChartLabOverlayId): void {
    const slot = this.slots[id];
    if (!this.canRead) {
      slot.phase.set('needs-permission');
      return;
    }
    this.startWatching();
    this.read(id);
  }

  private disable(id: ChartLabOverlayId): void {
    const slot = this.slots[id];
    slot.clear();
    slot.phase.set('off');
    if (!CHART_LAB_OVERLAYS.some((o) => this.toggles()[o])) this.stopWatching();
    this.redrawBands();
  }

  // ── watching the chart (range, symbol, timeframe, replay head) ─────────────────────────────────

  private context(): ReadContext {
    const p = this.port();
    const cutMs = p.replayHeadMs();
    return {
      symbol: p.symbol(),
      timeframe: p.timeframe(),
      window: readWindow(p.visibleRangeMs(), cutMs),
      cutMs,
    };
  }

  private keyOf(c: ReadContext): string {
    return `${c.symbol}|${c.timeframe}|${c.window?.fromMs ?? ''}|${c.window?.toMs ?? ''}|${c.cutMs ?? ''}`;
  }

  private startWatching(): void {
    if (this.watchTimer !== null) return;
    this.lastKey = this.keyOf(this.context());
    this.watchTimer = setInterval(() => this.watch(), OVERLAY_WATCH_MS);
    this.subscribeRealtime();
  }

  private stopWatching(): void {
    if (this.watchTimer !== null) clearInterval(this.watchTimer);
    this.watchTimer = null;
    if (this.settleTimer !== null) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    if (this.tickleTimer !== null) clearTimeout(this.tickleTimer);
    this.tickleTimer = null;
    this.pendingTickle.clear();
    for (const s of this.realtimeSubs.splice(0)) s.unsubscribe();
  }

  /** One look at the port. A change re-cuts what is drawn at once and re-reads after the range settles. */
  private watch(): void {
    const c = this.context();
    const key = this.keyOf(c);
    if (c.cutMs !== this.cutMs()) {
      this.cutMs.set(c.cutMs);
      for (const id of CHART_LAB_OVERLAYS) this.redraw(id);
    }
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (this.settleTimer !== null) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null;
      for (const id of CHART_LAB_OVERLAYS) if (this.toggles()[id] && this.canRead) this.read(id);
    }, OVERLAY_SETTLE_MS);
  }

  private subscribeRealtime(): void {
    const rt = this.realtime;
    if (!rt || this.realtimeSubs.length) return;
    void rt.connect?.().catch(() => undefined);
    this.realtimeSubs.push(
      rt.on('researchFreshnessChanged').subscribe(() => this.tickle(['freshness'])),
      rt.on('researchIntelligenceActivity').subscribe(() => this.tickle([...CHART_LAB_OVERLAYS])),
    );
  }

  /** A realtime tickle: re-read the enabled overlays it concerns, debounced. */
  private tickle(ids: ChartLabOverlayId[]): void {
    for (const id of ids) this.pendingTickle.add(id);
    if (this.tickleTimer !== null) clearTimeout(this.tickleTimer);
    this.tickleTimer = setTimeout(() => {
      this.tickleTimer = null;
      const due = [...this.pendingTickle];
      this.pendingTickle.clear();
      for (const id of due) if (this.toggles()[id] && this.canRead) this.read(id);
    }, OVERLAY_SETTLE_MS);
  }

  // ── reads ──────────────────────────────────────────────────────────────────────────────────────

  private request(
    id: ChartLabOverlayId,
    c: ReadContext & { window: { fromMs: number; toMs: number } },
  ):
    | Observable<ResponseData<FreshnessReport>>
    | Observable<ResponseData<PagedData<ResearchExposure>>> {
    const from = new Date(c.window.fromMs).toISOString();
    const to = new Date(c.window.toMs).toISOString();
    const timeframe = c.timeframe || null;
    if (id === 'freshness') return this.api.freshness({ symbol: c.symbol, from, to, timeframe });
    return this.api.exposure({
      symbol: c.symbol,
      timeframe,
      from,
      to,
      producerKind: id === 'lab-trials' ? LAB_TRIAL_PRODUCER : null,
      currentPage: 1,
      itemCountPerPage: OVERLAY_PAGE_SIZE,
    });
  }

  /** Read one overlay now. The previous request of the same overlay is aborted (unsubscribed). */
  private read(id: ChartLabOverlayId): void {
    const slot = this.slots[id];
    slot.sub?.unsubscribe();
    slot.sub = null;
    const c = this.context();
    this.cutMs.set(c.cutMs);
    if (!c.symbol || !c.window) {
      slot.phase.set('no-window');
      slot.message.set(
        !c.symbol
          ? 'No symbol on the chart.'
          : c.cutMs !== null
            ? 'Nothing before the replay head is in view.'
            : 'No window in view yet: the chart has no bars.',
      );
      return;
    }
    const ctx = c as ReadContext & { window: { fromMs: number; toMs: number } };
    const hadRows = slot.report() !== null || slot.rows() !== null;
    if (!hadRows) slot.phase.set('loading');
    const fail = (f: ReturnType<typeof envelopeFailure>) => {
      slot.sub = null;
      if (!f.final && hadRows) {
        slot.stale.set(staleText(f, fmtUtc(slot.readAtMs())));
        return;
      }
      slot.clear();
      slot.phase.set(f.phase);
      slot.message.set(f.message);
      this.redrawBands();
    };
    const source = this.request(id, ctx) as Observable<ResponseData<unknown>>;
    slot.sub = source.subscribe({
      next: (r) => {
        if (!r || r.status === false || r.data === null || r.data === undefined) {
          fail(envelopeFailure(r));
          return;
        }
        slot.sub = null;
        slot.stale.set(null);
        slot.readAtMs.set(Date.now());
        slot.readFor.set(ctx);
        slot.message.set('');
        if (id === 'freshness') {
          const report = r.data as FreshnessReport;
          slot.report.set(report);
          slot.phase.set((report.buckets ?? []).length ? 'ready' : 'empty');
        } else {
          const page = r.data as PagedData<ResearchExposure>;
          const rows = page.data ?? [];
          slot.rows.set(rows);
          slot.total.set(page.pager?.totalItemCount ?? null);
          slot.phase.set(rows.length ? 'ready' : 'empty');
        }
        this.redraw(id);
      },
      error: (e: unknown) => fail(transportFailure(e)),
    });
  }

  // ── drawing ────────────────────────────────────────────────────────────────────────────────────

  private strip(): FreshnessStrip | null {
    const r = this.slots.freshness.report();
    return r ? freshnessStrip(r.buckets ?? [], this.cutMs()) : null;
  }

  private layout(id: 'exposure' | 'lab-trials'): BandLayout | null {
    const rows = this.slots[id].rows();
    return rows ? exposureBands(rows, this.cutMs()) : null;
  }

  private layerOf(id: ChartLabOverlayId): LabOverlayLayer | null {
    if (id === 'freshness') {
      const strip = this.strip();
      return strip && strip.cells.length ? { kind: 'freshness', strip } : null;
    }
    const l = this.layout(id);
    return l && l.bands.length ? { kind: id, bands: l.bands } : null;
  }

  private redraw(id: ChartLabOverlayId): void {
    const slot = this.slots[id];
    const layer = this.toggles()[id] ? this.layerOf(id) : null;
    if (!layer) {
      slot.detach?.();
      slot.detach = null;
      slot.primitive = null;
      return;
    }
    if (slot.primitive) {
      slot.primitive.set(layer);
      return;
    }
    const port = this.port();
    slot.primitive = new LabOverlayPrimitive(
      layer,
      () => port.visibleRangeMs()?.fromMs ?? null,
      id === 'lab-trials' ? () => this.exposureLanes() : undefined,
    );
    slot.detach = port.attachPricePrimitive(slot.primitive);
  }

  /** Lab-trial bands sit under the exposure bands when both are drawn. */
  private exposureLanes(): number {
    if (!this.toggles().exposure) return 0;
    const l = this.layout('exposure');
    return l && l.bands.length ? Math.max(...l.bands.map((b) => b.lane)) + 1 : 0;
  }

  private redrawBands(): void {
    this.redraw('lab-trials');
  }

  private teardown(): void {
    this.stopWatching();
    for (const id of CHART_LAB_OVERLAYS) this.slots[id].clear();
  }

  // ── view ───────────────────────────────────────────────────────────────────────────────────────

  stateLine(id: ChartLabOverlayId): string {
    const slot = this.slots[id];
    if (!this.toggles()[id]) return phaseText(id, 'off');
    const phase = slot.phase();
    if (phase === 'ready') {
      const c = slot.readFor();
      const tf = c?.timeframe
        ? c.timeframe
        : 'all timeframes (this resolution has no laboratory timeframe)';
      return c?.window
        ? `${c.symbol} ${tf} · ${fmtUtc(c.window.fromMs)} → ${fmtUtc(c.window.toMs)} · read ${fmtUtc(slot.readAtMs())}`
        : '';
    }
    return phaseText(id, phase, slot.message());
  }

  capped(id: ChartLabOverlayId): { shown: number; total: number } | null {
    if (id === 'freshness') return null;
    const slot = this.slots[id];
    const rows = slot.rows();
    const total = slot.total();
    return rows && total !== null && total > rows.length ? { shown: rows.length, total } : null;
  }

  cutNote(id: ChartLabOverlayId): string | null {
    const cut = this.cutMs();
    if (cut === null || this.slots[id].phase() !== 'ready') return null;
    if (id === 'freshness')
      return `Replay: months after ${fmtUtc(cut)} are hidden. Freshness is the ledger's state now, not at the head.`;
    const l = this.layout(id);
    const dropped = l?.droppedAfterCut ?? 0;
    return `Replay: nothing recorded after ${fmtUtc(cut)} is drawn${dropped ? ` (${dropped} rows hidden)` : ''}; windows are cut at the head.`;
  }

  readonly freshnessView: Signal<{
    state: string;
    maxTrials: number;
    confirmationAllowed: boolean;
    enforced: boolean;
    refusal: string | null;
    lowerBound: boolean;
    knownHistoryFrom: string;
    cells: {
      month: string;
      lane: string;
      word: string;
      confirmationSpent: boolean;
      lowerBound: boolean;
    }[];
  } | null> = computed(() => {
    const slot = this.slots.freshness;
    const r = slot.report();
    if (!r || !this.toggles().freshness) return null;
    const strip = freshnessStrip(r.buckets ?? [], this.cutMs());
    return {
      state: freshnessWord(String(r.state), r.maxEffectiveTrialCount),
      maxTrials: r.maxEffectiveTrialCount,
      confirmationAllowed: r.confirmationAllowed,
      enforced: r.enforced,
      refusal: r.refusal,
      lowerBound: strip.cells.some((c) => c.lowerBound),
      knownHistoryFrom: fmtUtc(utcMs(r.knownHistoryFromUtc), false),
      cells: strip.cells.map((c) => ({
        month: new Date(c.fromMs).toISOString().slice(0, 7),
        lane: c.lane,
        word: freshnessWord(c.state, c.trials),
        confirmationSpent: c.confirmationSpent,
        lowerBound: c.lowerBound,
      })),
    };
  });

  bandView(id: ChartLabOverlayId): {
    rows: {
      id: number;
      producerKind: string;
      trialCount: number;
      window: string;
      purpose: string;
      clipped: boolean;
    }[];
    overflow: number;
  } | null {
    if (id === 'freshness' || !this.toggles()[id]) return null;
    const l = this.layout(id);
    if (!l) return null;
    const all = exposureBands(this.slots[id].rows() ?? [], this.cutMs(), Number.MAX_SAFE_INTEGER);
    return {
      rows: all.bands.map((b) => ({
        id: b.id,
        producerKind: b.producerKind,
        trialCount: b.trialCount,
        window: `${fmtUtc(b.fromMs)} → ${fmtUtc(b.toMs)}`,
        purpose: b.purpose,
        clipped: b.clipped,
      })),
      overflow: l.overflow,
    };
  }
}
