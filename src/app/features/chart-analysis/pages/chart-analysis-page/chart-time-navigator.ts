import type { NotificationService } from '@core/notifications/notification.service';
import type { ReplayTradeSelection } from '../../replay/replay-navigation';
import { indexAt } from '../../replay/replay-cursor';
import { barCloseMs } from '../../scripts/live-bar';
import type { ChartHostComponent, ChartViewState } from '../../chart/chart-host.component';
import type { Bar } from '../../datafeed/candle-feed.service';
import { resolutionMs, type TvResolution } from '../../datafeed/resolution';
import type { ReplayController } from '../../replay/replay-controller';
import { midnightOnClock, timezoneOffsetMinutes } from '../../workspace/layout-store.service';
import { DAY, GO_TO_DATE_PAGES, RANGE_PRESETS } from './chart-page.config';

/** What the time navigation reads and drives on the chart page. */
export interface ChartTimeNavigatorDeps {
  bars: () => Bar[];
  historyComplete: () => boolean;
  resolution: () => string;
  timezone: () => string;
  host: () =>
    | (Pick<ChartHostComponent, 'fitContent' | 'setVisibleRange' | 'pickPoint' | 'cancelPick'> &
        Partial<Pick<ChartHostComponent, 'visibleRangeMs' | 'viewState' | 'applyViewState'>>)
    | undefined;
  /** P1-REPLAY (C23): leaving replay returns to the live viewport held when it started (chart-readability only). */
  restoreLiveViewport?: boolean;
  /** Take a snapshot of the other panes when the main live view is saved. */
  captureLinkedViews?: () => (() => void) | null;
  /** One page of scroll-back history. */
  loadOlder: (navigation?: () => boolean) => Promise<void>;
  /** Check that a multi-page jump still belongs to this load and reader. */
  captureHistoryScope?: () => () => boolean;
  historyReady?: () => boolean;
  selectResolution: (r: TvResolution) => void;
  replay: ReplayController;
  /** The engine's replay sessions of the chart's scripts. */
  stopReplayRuns: () => void;
  barTimeLabel: (bar: Bar) => string;
  formatTime: (ms: number | null) => string;
  notify: Pick<NotificationService, 'warning'>;
}

/**
 * b9-maint — where the chart looks in time: the range presets and go-to-date (each loading history back as needed and
 * applied once the bars are in), and Bar Replay's controls (CC-I4: select the start bar, start at a date, step, play,
 * re-anchor on a series change, exit). Moved out of ChartAnalysisPageComponent behaviour for behaviour; the template,
 * the assistant's commands and the page's effects call it as `timeNav`.
 */
export class ChartTimeNavigator {
  constructor(private readonly deps: ChartTimeNavigatorDeps) {}

  readonly rangePresets = RANGE_PRESETS;
  /** A preset waiting for its interval's bars to load before the window is applied. */
  private pendingRange: { fromMs: number; toMs: number; current?: () => boolean } | 'all' | null =
    null;
  private pendingJump?: { current: () => boolean; resume: () => Promise<void> };

  /** The previous series can still be on screen while the first page loads. */
  private deferJump(current: (() => boolean) | undefined, resume: () => Promise<void>): boolean {
    if (!current) return false;
    if (!current()) return true;
    this.pendingJump = undefined;
    this.pendingRange = null;
    if (this.deps.bars().length && this.deps.historyReady?.() !== false) return false;
    this.pendingJump = { current, resume };
    return true;
  }

  applyRangePreset(id: string): void {
    const d = this.deps;
    const p = RANGE_PRESETS.find((r) => r.id === id);
    if (!p) return;
    this.pendingJump = undefined;
    const now = Date.now();
    this.pendingRange =
      p.spanMs === 'all'
        ? 'all'
        : {
            fromMs:
              p.spanMs === 'ytd'
                ? midnightOnClock(new Date(now).getUTCFullYear(), 0, 1, d.timezone())
                : now - p.spanMs,
            toMs: now,
          };
    if (d.resolution() !== p.resolution) d.selectResolution(p.resolution);
    else this.flushPendingRange();
  }

  /**
   * Centre the chart on a day (`yyyy-mm-dd`) — midnight on the CHART's clock, not UTC's (CC-15) —
   * loading history back to it first: a date before the loaded bars did nothing. At most
   * {@link GO_TO_DATE_PAGES} pages of history; past that the oldest loaded bars show, and the
   * operator is told.
   */
  async goToDate(value: string): Promise<void> {
    const d = this.deps;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) return;
    const t = midnightOnClock(Number(m[1]), Number(m[2]) - 1, Number(m[3]), d.timezone());
    return this.goToDateMs(t);
  }

  /** The display clock can change while the first page is in flight.
   * Resume at the instant the user chose, as for a replay start. */
  private async goToDateMs(t: number): Promise<void> {
    const d = this.deps;
    const current = d.captureHistoryScope?.();
    if (this.deferJump(current, () => this.goToDateMs(t))) return;
    // Centre the day: a window the width of what is on screen, around the date.
    const span = Math.max((resolutionMs(d.resolution()) ?? DAY) * 120, DAY);
    const from = t - span / 2;
    for (let page = 0; page < GO_TO_DATE_PAGES; page++) {
      const held = d.bars();
      // A loaded date is usable even after a failed refresh. It needs no
      // earlier page just to pad the left half of the visible window.
      if (!held.length || held[0].time <= (current ? t : from) || d.historyComplete()) break;
      await d.loadOlder(current);
      if (current && !current()) return;
      if (d.bars()[0]?.time === held[0].time) break; // nothing older came back
    }
    const oldest = d.bars()[0]?.time;
    if (oldest !== undefined && oldest > t && (current || !d.historyComplete()))
      d.notify.warning(
        d.historyComplete()
          ? `History starts at ${d.barTimeLabel(d.bars()[0])}. Showing the oldest bars.`
          : `History before ${d.barTimeLabel(d.bars()[0])} is not loaded: showing the oldest bars.`,
      );
    const center = current && oldest !== undefined ? Math.max(t, oldest) : t;
    this.pendingRange = { fromMs: center - span / 2, toMs: center + span / 2, current };
    this.flushPendingRange();
  }

  /** Apply a waiting preset / date window once the chart has bars (the page calls this as they arrive). */
  flushPendingRange(): void {
    const jump = this.pendingJump;
    if (jump) {
      if (!jump.current()) this.pendingJump = undefined;
      else if (this.deps.bars().length && this.deps.historyReady?.() !== false) {
        this.pendingJump = undefined;
        void jump.resume();
      }
      return;
    }
    const host = this.deps.host();
    const r = this.pendingRange;
    if (!host || !r || !this.deps.bars().length) return;
    if (r === 'all') host.fitContent();
    else if (!r.current || r.current()) host.setVisibleRange(r.fromMs, r.toMs);
    this.pendingRange = null;
  }

  // ── Replay controls ──────────────────────────────────────────────────────

  /**
   * Bar Replay on: the whole chart shows and the next click on it picks the bar replay starts at
   * (TradingView's "Select bar"); the replay bar also takes a date and time.
   */
  startReplay(): void {
    const total = this.deps.bars().length;
    if (total === 0) return;
    this.rememberLiveViewport();
    this.deps.replay.start(total);
    void this.pickReplayStart();
  }

  /** The next click on the chart picks the bar replay starts at; Esc keeps where it is. */
  async pickReplayStart(): Promise<void> {
    const { replay } = this.deps;
    const host = this.deps.host();
    if (!host || !replay.active()) return;
    replay.pause();
    replay.selecting.set(true);
    const pick = await host.pickPoint('time');
    replay.selecting.set(false);
    if (pick && replay.active()) {
      if (replay.tradeFocus()) replay.jumpToTime(pick.time);
      else replay.startAt(pick.time);
    }
  }

  /**
   * Start replay at a date and time on the chart's clock (`yyyy-mm-ddThh:mm`), loading history back to
   * it first — as go-to-date does, at most {@link GO_TO_DATE_PAGES} pages — and showing it.
   */
  async startReplayAt(value: string): Promise<void> {
    const d = this.deps;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value);
    if (!m) return;
    const t =
      midnightOnClock(Number(m[1]), Number(m[2]) - 1, Number(m[3]), d.timezone()) +
      Number(m[4] ?? 0) * 3_600_000 +
      Number(m[5] ?? 0) * 60_000;
    await this.startReplayAtMs(t);
  }

  /** P1-REPLAY (C23): start replay at an instant (UTC ms), loading history back to it first, as {@link startReplayAt}. */
  async startReplayAtMs(t: number, trade?: ReplayTradeSelection): Promise<void> {
    const d = this.deps;
    if (!Number.isFinite(t)) return;
    if (d.replay.tradeFocus()) {
      if (!trade && d.replay.jumpToTime(t) === 'before-history')
        d.notify.warning('Exit trade replay to load earlier history.');
      return;
    }
    if (trade) {
      // History paging uses POST. Never start at a neighbouring candle or
      // replace the user's current simulation when the entry is unavailable.
      if (d.replay.active() || t !== trade.openedAt) return;
      const bars = d.bars();
      const entry = bars[indexAt(bars, t) - 1];
      if (!entry || t < entry.time || t >= barCloseMs(entry, d.resolution())) {
        d.notify.warning(
          'No loaded bar covers the trade entry. Load the entry period before replaying this trade.',
        );
        return;
      }
      d.host()?.cancelPick();
      this.rememberLiveViewport();
      d.replay.replayTrade(trade);
      // Follow the lead-in even if the live view was panned away from it.
      const head = d.replay.index() - 1;
      d.host()?.setVisibleRange(bars[Math.max(0, head - 119)].time, bars[head].time);
      return;
    }
    const current = d.captureHistoryScope?.();
    if (this.deferJump(current, () => this.startReplayAtMs(t))) return;
    d.host()?.cancelPick();
    await this.loadBackTo(t, current);
    if (current && !current()) return;
    const oldest = d.bars()[0];
    if (!oldest) return;
    if (oldest.time > t && (current || !d.historyComplete()))
      d.notify.warning(
        d.historyComplete()
          ? `History starts at ${d.barTimeLabel(oldest)}. Replay starts at the oldest bar.`
          : `History before ${d.barTimeLabel(oldest)} is not loaded: replay starts at the oldest bar.`,
      );
    if (!d.replay.active()) {
      this.rememberLiveViewport();
      d.replay.start(d.bars().length);
    }
    d.replay.startAt(t);
    const span = Math.max((resolutionMs(d.resolution()) ?? DAY) * 120, DAY);
    const center = current ? Math.max(t, oldest.time) : t;
    this.pendingRange = { fromMs: center - span * 0.8, toMs: center + span * 0.2, current };
    this.flushPendingRange();
  }

  /** Load history pages until the bars reach back to `t` (at most {@link GO_TO_DATE_PAGES} pages). */
  private async loadBackTo(t: number, current?: () => boolean): Promise<void> {
    const d = this.deps;
    for (let page = 0; page < GO_TO_DATE_PAGES; page++) {
      const held = d.bars();
      if (!held.length || held[0].time <= t || d.historyComplete()) break;
      await d.loadOlder(current);
      if (current && !current()) return;
      if (d.bars()[0]?.time === held[0].time) break; // nothing older came back
    }
  }

  /** The series changed in replay: history back to the head's instant, and the head on its bar there. */
  async reanchorReplay(anchor: number, keepTickClock = false, clock?: number): Promise<void> {
    const d = this.deps;
    d.stopReplayRuns();
    if (keepTickClock && clock === undefined) {
      d.replay.reanchorTick(anchor);
      return;
    }
    if (clock !== undefined) {
      await this.reanchorClosed(clock, keepTickClock);
      return;
    }
    d.replay.reanchor(anchor);
    if ((d.bars()[0]?.time ?? anchor) > anchor) {
      const current = d.captureHistoryScope?.();
      if (current && !current()) return;
      await this.loadBackTo(anchor, current);
      if ((!current || current()) && d.replay.active()) d.replay.reanchor(anchor);
    }
  }

  /** The old opening can be many shorter bars behind the clock. Keep
   * the latest close available at that clock, even across repeated switches. */
  private async reanchorClosed(clock: number, keepTickClock: boolean): Promise<void> {
    const d = this.deps;
    const resolution = d.resolution();
    const closed = () => {
      const bars = d.bars();
      if (!bars.length || bars[0].time > clock) return null;
      for (let i = indexAt(bars, clock) - 1; i >= 0; i--)
        if (barCloseMs(bars[i], resolution) <= clock) return bars[i].time;
      return null;
    };
    const restore = (opening: number) => {
      const last = d.bars().at(-1);
      if (keepTickClock && last && clock <= barCloseMs(last, resolution))
        d.replay.reanchorTick(clock);
      else d.replay.reanchor(opening);
    };
    const opening = closed();
    if (opening !== null) {
      restore(opening);
      return;
    }
    // Hold a paused clock without the previous tape. Never expose the
    // first full candle just to satisfy bar mode's minimum of one.
    d.replay.reanchorTick(clock);
    const scope = d.captureHistoryScope?.();
    const current = () => (!scope || scope()) && d.replay.active() && d.replay.tickHead() === clock;
    // The accepted page still owns the loading flag until reload's finally.
    await Promise.resolve();
    for (let page = 0; current() && page < GO_TO_DATE_PAGES; page++) {
      const oldest = d.bars()[0]?.time;
      if (oldest === undefined || d.historyComplete()) break;
      await d.loadOlder(current);
      if (!current() || d.bars()[0]?.time === oldest) break;
      const earlier = closed();
      if (earlier !== null) {
        restore(earlier);
        return;
      }
    }
    if (current()) d.notify.warning('No closed candle is available at this replay time.');
  }

  exitReplay(): void {
    this.deps.host()?.cancelPick();
    this.deps.replay.exit();
    this.deps.stopReplayRuns();
    if (!this.deps.restoreLiveViewport) return;
    this.restoreLinkedViews?.();
    this.restoreLinkedViews = null;
    const r = this.deps.replay.liveViewport.take();
    const view = this.liveView;
    this.liveView = null;
    const host = this.deps.host();
    if (view && host?.applyViewState) {
      // Wait for the host to receive the full series. Time endpoints alone
      // discard the fractional zoom and the whitespace at the live edge.
      requestAnimationFrame(() => {
        if (host === this.deps.host() && !this.deps.replay.active()) host.applyViewState?.(view);
      });
    } else if (r) host?.setVisibleRange(r.fromMs, r.toMs);
  }

  private liveView: ChartViewState | null = null;
  private restoreLinkedViews: (() => void) | null = null;

  /** The live viewport, held before replay starts (C23); a restart inside replay keeps the first one. */
  private rememberLiveViewport(): void {
    if (!this.deps.restoreLiveViewport || this.deps.replay.active()) return;
    const host = this.deps.host();
    this.liveView = host?.viewState?.() ?? null;
    this.restoreLinkedViews = this.deps.captureLinkedViews?.() ?? null;
    this.deps.replay.liveViewport.remember(host?.visibleRangeMs?.());
  }

  stepReplay(delta: number): string | void {
    const { replay } = this.deps;
    const dir = delta < 0 ? -1 : 1;
    const n = Math.max(1, Math.abs(Math.trunc(delta)) || 1);
    if (n === 1) {
      void replay.step(dir);
      return;
    }
    // Many at once (the assistant): whole bars.
    const c = replay.cursor();
    return replay.moveTo({ index: c.index + dir * n, sub: null });
  }

  toggleReplayPlay(): void {
    this.deps.replay.togglePlay();
  }

  setReplaySpeed(raw: string): void {
    this.deps.replay.setSpeed(Number(raw));
  }

  setReplayIndex(raw: string): void {
    this.deps.replay.setIndex(Number(raw));
  }

  /**
   * The time at the replay head, for the replay bar: the bar's, or — while a bar forms from intrabar
   * steps — the last intrabar bar's open on the chart's clock.
   */
  replayTime(): string {
    const d = this.deps;
    const head = d.replay.headBar();
    if (!head) return '';
    if (d.replay.cursor().sub === null) return d.barTimeLabel(head);
    const zone = d.timezone();
    return d.formatTime(
      head.time + (zone === 'UTC' ? 0 : timezoneOffsetMinutes(zone, head.time) * 60_000),
    );
  }
}
