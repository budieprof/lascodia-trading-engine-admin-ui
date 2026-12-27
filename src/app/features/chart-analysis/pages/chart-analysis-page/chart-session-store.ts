import { computed, signal } from '@angular/core';

import type { Bar, CandleFeedService, SessionBar } from '../../datafeed/candle-feed.service';
import { parseSynthetic } from '../../compare/synthetic';
import { SyntheticRepairs } from '../../datafeed/synthetic-repairs';
import {
  syntheticGrid,
  legMinute,
  syntheticMinuteTail,
  syntheticSessionTail,
  rejoinClose,
  type RecoveredLegs,
  type JoinedPrint,
  type LegCoverage,
  type MissingLeg,
} from '../../datafeed/synthetic-recovery';
import {
  applyStoredTick,
  bucketStartFor,
  foldBars,
  lastCompleteBarTime,
  mergeForming,
  type BarGrid,
} from '../../datafeed/aggregate';
import { isSessionResolution, resolutionMs, type TvResolution } from '../../datafeed/resolution';
import {
  SessionRollover,
  applySessionTick,
  isCurrentPeriod,
  mergeSessionTail,
} from '../../datafeed/session-bars';
import {
  TradingCalendar,
  nextSessionPeriod,
  type SessionSpec,
} from '../../datafeed/session-calendar';
import { sameSeries, type SeriesId } from '../../scripts/live-bar';
import { widenLastBar } from '../../datafeed/live-tick';
import { MinutePrints, type CandlePrint } from '../../datafeed/minute-prints';
import {
  ChartHistoryPager,
  type ChartHistoryPagerDeps,
  type CandleRecovery,
} from './chart-history-pager';

type PendingPrice = CandlePrint & { delayMinutes?: number };

const MAX_STALLED_MINUTE_READS = 3;

/** What the main series reads of the candle feed. */
export interface ChartSessionFeed extends Pick<ChartHistoryPagerDeps['feed'], 'getBars'> {
  invalidate(symbol?: string, resolution?: TvResolution): void;
  sessionOf(symbol: string): SessionSpec | null;
  gridOf(symbol: string): BarGrid;
  minuteBarsSince: CandleFeedService['minuteBarsSince'];
  sessionBucket?: CandleFeedService['sessionBucket'];
  sessionTail(
    symbol: string,
    resolution: TvResolution,
    sinceMs: number,
    signal?: AbortSignal,
    current?: () => boolean,
  ): Promise<SessionBar[] | null>;
}

/** The page's members the store calls back into (accessors, so it can be built before the page's fields). */
export interface ChartSessionStoreDeps {
  recovery?: CandleRecovery & {
    /** Market history belongs to the signed-in reader across account changes. */
    reader?: () => string | null;
    /** Reader and access version, available before the first bars and after a transient error. */
    navigationReader?: () => string | null;
    settling?: () => boolean;
    feedNow?: (delayMinutes?: number) => number;
    delayMinutes?: () => number;
    reconcileLegs?: (legs: RecoveredLegs, staleBefore?: number) => JoinedPrint | null;
  };
  feed: ChartSessionFeed;
  host: ChartHistoryPagerDeps['host'];
  replay: ChartHistoryPagerDeps['replay'];
  loadEvents: ChartHistoryPagerDeps['loadEvents'];
  extendCompareBars: ChartHistoryPagerDeps['extendCompareBars'];
}

/**
 * US02b: the chart page's MAIN series — which symbol and timeframe the chart is on, the bars it holds and whose
 * they are, the bar still forming, live prices applied to it, and the hand-off to scroll-back paging
 * ({@link ChartHistoryPager}). Moved out of ChartAnalysisPageComponent behaviour for behaviour; the page keeps the
 * orchestration around a load (drawings scope, trade layers, synthetic legs, replay, events) and aliases these
 * signals under their old names, so its template and its other members read them as before.
 */
export class ChartSessionStore {
  constructor(private readonly deps: ChartSessionStoreDeps) {}

  readonly symbol = signal<string>('EURUSD');
  readonly resolution = signal<TvResolution>('60');
  readonly bars = signal<Bar[]>([]);
  private readonly missingLeg = signal<MissingLeg | null>(null);
  private repairs = new SyntheticRepairs();
  private repairAbort?: AbortController;
  readonly waitingForLeg = computed(() => {
    const pending = this.missingLeg();
    if (!pending) return null;
    const utc = new Date(pending.time).toISOString().slice(0, 16).replace('T', ' ');
    return `Waiting for ${pending.symbol} · ${utc} UTC · provisional bar`;
  });
  /**
   * The symbol and resolution `bars` hold. A switch changes the chart's at once, but the previous
   * series stays on screen until the new one loads — so whatever takes the bars to be this
   * symbol's (a run's forming bar, a run's drawings, a tick) checks this first.
   */
  readonly barsFor = signal<SeriesId | null>(null, {
    equal: (a, b) => a === b || sameSeries(a, b),
  });
  /**
   * The series on screen, for the chart: it rebuilds every series when this changes, rather than
   * diffing one instrument's bars against another's (CC-I1).
   */
  readonly dataKey = computed(() => {
    const b = this.barsFor();
    return b ? `${b.symbol}|${b.resolution}` : '';
  });
  /**
   * The series whose oldest loaded bar is the start of the engine's history (a scroll-back page came
   * back empty): the chart stops asking for more (CC-14). Cleared by every load of a series.
   */
  readonly historyStart = signal<string | null>(null);
  readonly historyComplete = computed(
    () => !!this.dataKey() && this.historyStart() === this.dataKey(),
  );
  /**
   * The symbol's session as the engine reports it with its chart bars: the trading days the chart's
   * day-based studies and the Details pane count in, and the calendar a live price opens the next
   * session-grid period by. Null until it is known — and for a symbol without one: UTC days.
   */
  readonly sessionSpec = computed(() => this.deps.feed.sessionOf(this.symbol()));
  readonly tradingCalendar = computed(() => {
    const spec = this.sessionSpec();
    return spec ? new TradingCalendar(spec) : null;
  });
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  /** The series the newest load started for (or loaded). */
  requested: SeriesId | null = null;
  private historyGeneration = 0;

  /**
   * Time of the newest bar that is known to be COMPLETE in stored history. Every bar after it is
   * still forming, and is rebuilt from M1 rather than trusted.
   */
  private lastStored: number | null = null;
  /** P1-DATA (C26): {@link lastStored}, read only — bars after it are still forming. */
  get lastStoredBarTime(): number | null {
    return this.lastStored;
  }
  /** Ticks applied to the chart's newest bar, ever; against {@link tailMergedAt}: any since the last merge. */
  private ticksApplied = 0;
  private lastTickAt: number | null = null;
  /** A real session price can outlive the symbol's current quote in Focus. */
  private sessionDelayMinutes?: number;
  /** Exclusive end of confirmed minutes. In a shared open bucket this
   * only covers minutes confirmed by both legs. */
  private minuteThrough = -Infinity;
  private legCoverage?: { through: LegCoverage; latestOpens?: LegCoverage };
  private omittedFrom?: number;
  /** {@link ticksApplied} when the engine's newest bars were last laid over the chart's. */
  private tailMergedAt = 0;
  /** A timer and a rollover can share a read. A catch-up needs a new one even for the same series. */
  private tailInFlight: { series: string; done: Promise<void>; abort?: AbortController } | null =
    null;
  private accepted = false;
  /** The catch-up timer finished before the current history request. */
  private catchUpOnAccept = false;
  /** A real M1 chart otherwise runs on ticks alone. Each interruption
   * starts a fresh recovery for the same symbol and reader. */
  private pendingMinutes?: { symbol: string; reader: string; stalled: number; wakes: number[] };
  /** Visibility and both hub events can straddle a minute in one settle interval. */
  private readonly wakeMinutes = new Set<number>();
  private pendingPrices?: MinutePrints<PendingPrice>;
  private focusSnapshot?: SeriesId & {
    restore: () => boolean;
    prices?: MinutePrints<PendingPrice>;
    onCapture?: () => void;
  };
  private pendingLegs?: Map<string, { price: number; at: number; delayMs: number; minute?: Bar }>;
  /** One request per bar change when ticks pass the newest session bar's close (`SessionRollover`). */
  private rollover = new SessionRollover(() => Date.now());

  /** Still the chart's series? A switch made while a load is out has a load of its own. */
  isCurrent(symbol: string, resolution: TvResolution): boolean {
    return symbol === this.symbol() && resolution === this.resolution();
  }

  /**
   * The start of a load of the chart's current series: it becomes the requested one, the feed's
   * cache of it is dropped and the session rollover forgets the previous series' bar.
   */
  beginLoad(symbol: string, resolution: TvResolution, accountRetry = false): void {
    // A refresh can load the held series again inside Focus. Save its
    // latest accepted state before each replacement. A failed or pending
    // refresh leaves the previous snapshot intact.
    const held = this.focusSnapshot;
    if (held && this.accepted && sameSeries(this.barsFor(), held)) {
      held.restore = this.holdBars(held.symbol, held.resolution);
      held.prices = this.pendingPrices;
      held.onCapture?.();
    }
    this.cancelRecovery(true);
    this.sessionDelayMinutes = undefined;
    this.accepted = false;
    // A date can be chosen before the first request. Reissuing that
    // request as the account list fills is still the same chart load.
    if (this.requested && (!accountRetry || !sameSeries(this.requested, { symbol, resolution })))
      this.historyGeneration++;
    this.requested = { symbol, resolution };
    this.loading.set(true);
    this.error.set(null);
    this.deps.feed.invalidate(symbol, resolution);
    this.rollover.reset();
  }

  /** A load's bars on screen as `symbol`/`resolution`'s, with the forming-bar bookkeeping reset to them. */
  acceptBars(symbol: string, resolution: TvResolution, bars: Bar[]): void {
    this.accepted = true;
    this.lastTickAt = null;
    this.minuteThrough = -Infinity;
    this.legCoverage = undefined;
    this.repairs = new SyntheticRepairs();
    this.omittedFrom = undefined;
    this.missingLeg.set(null);
    this.historyStart.set(null);
    this.bars.set(bars);
    this.barsFor.set({ symbol, resolution });
  }

  /** The held array can end with a tick or a partial fold. Restore the
   * corresponding recovery state along with it, without re-reading bars. */
  holdForFocus(onCapture?: () => void): () => boolean {
    const symbol = this.symbol(),
      resolution = this.resolution();
    // A failed refresh leaves the displayed series in place but cannot
    // supply a new snapshot at the switch. Keep the entry state without
    // the failed request's pending prices until an accepted load replaces it.
    const restore = this.holdBars(symbol, resolution);
    if (!this.deps.recovery) return restore;
    const held = { symbol, resolution, restore, onCapture };
    this.focusSnapshot = held;
    return () => {
      const snapshot = this.focusSnapshot;
      if (snapshot !== held) return false;
      this.focusSnapshot = undefined;
      if (!snapshot.restore()) return false;
      if (this.deps.recovery?.live()) this.pendingPrices = snapshot.prices;
      this.requireMinuteRecovery();
      return true;
    };
  }

  /** A different layout won, or Return left the original series in place. */
  discardFocus(): void {
    this.focusSnapshot = undefined;
  }

  private holdBars(symbol: string, resolution: TvResolution): () => boolean {
    const bars = this.bars(),
      start = this.historyStart();
    const stored = this.lastStored,
      through = this.minuteThrough,
      coverage = this.legCoverage,
      omittedFrom = this.omittedFrom,
      missing = this.missingLeg(),
      repairs = this.repairs,
      delay = this.sessionDelayMinutes,
      tick = this.lastTickAt;
    const ticked = this.ticksApplied !== this.tailMergedAt;
    return () => {
      if (!this.isCurrent(symbol, resolution)) return false;
      this.resumeHeld(symbol, resolution, bars, start);
      this.lastStored = stored;
      this.minuteThrough = through;
      this.legCoverage = coverage;
      this.omittedFrom = omittedFrom;
      this.missingLeg.set(missing);
      this.repairs = repairs;
      this.sessionDelayMinutes = delay;
      this.lastTickAt = tick;
      if (ticked) this.tailMergedAt = this.ticksApplied - 1;
      return true;
    };
  }

  /** Focus returns to already loaded bars. Resume the normal tick and minute updates without a history POST. */
  resumeHeld(symbol: string, resolution: TvResolution, bars: Bar[], start: string | null): void {
    this.beginLoad(symbol, resolution);
    this.acceptBars(symbol, resolution, bars);
    this.historyStart.set(start);
    this.tailMergedAt = this.ticksApplied;
    this.lastStored = lastCompleteBarTime(bars, resolution);
    this.loading.set(false);
  }

  /** After {@link acceptBars} (and the page's own steps): the tick/forming-bar state follows the new bars. */
  resetFormingState(
    bars: Bar[],
    resolution: TvResolution,
    waiting?: MissingLeg,
    gaps?: number[],
  ): void {
    this.tailMergedAt = this.ticksApplied;
    this.missingLeg.set(waiting ?? null);
    this.lastStored = lastCompleteBarTime(
      waiting ? bars.filter((bar) => bar.time < waiting.time) : bars,
      resolution,
    );
    // The stored history ends at the last CLOSED bar; build the one still forming from real data
    // rather than from whatever tick happens to arrive first. (The session grid's came with it.)
    // A tab can return without a reconnect. If the page arrives first,
    // apply its prices now and let the scheduled catch-up read the tail.
    const settling = this.deps.recovery?.settling?.() && !parseSynthetic(this.symbol());
    if (this.catchUpOnAccept || settling) {
      this.catchUpOnAccept = false;
      this.restorePendingPrices();
      if (!settling) void this.syncFormingBars(true);
    } else {
      this.pendingPrices = undefined;
      if (!isSessionResolution(resolution)) void this.syncFormingBars();
    }
    this.repairs.remember(gaps);
  }

  /** Scroll-back paging (CC-11, CC-14) — {@link ChartHistoryPager}. */
  loadOlder(navigation?: () => boolean): Promise<void> {
    return this.historyPager.loadOlder(navigation);
  }

  /** A date or replay jump can span several pages. A new main load (even
   * back to the same symbol) or loss of the reader retires the whole jump. */
  captureHistoryScope(): () => boolean {
    const generation = this.historyGeneration;
    const symbol = this.symbol(),
      resolution = this.resolution();
    const reader = this.deps.recovery?.navigationReader ?? this.deps.recovery?.scope;
    const scope = reader?.();
    return () =>
      !!scope &&
      generation === this.historyGeneration &&
      this.isCurrent(symbol, resolution) &&
      reader?.() === scope;
  }

  cancelRecovery(replaced = false): void {
    if (!this.deps.recovery) return;
    this.pendingMinutes = undefined;
    this._historyPager?.cancel(replaced);
    this.cancelLiveRecovery('scope');
  }

  private minuteReader(): string | null {
    const recovery = this.deps.recovery;
    return recovery?.reader ? recovery.reader() : (recovery?.scope() ?? null);
  }

  /** A real M1 bar opened partway through the hidden period can lack
   * earlier extremes. Use the feed's clock, including any quote delay. */
  captureWakeMinute(): void {
    const recovery = this.deps.recovery;
    if (!recovery?.live() || this.resolution() !== '1' || parseSynthetic(this.symbol())) return;
    const now = recovery.feedNow?.();
    if (now !== undefined && Number.isFinite(now))
      this.wakeMinutes.add(Math.floor(now / 60_000) * 60_000);
  }

  private requireMinuteRecovery(): void {
    const symbol = this.symbol();
    if (
      this.resolution() !== '1' ||
      this.lastStored === null ||
      !sameSeries(this.barsFor(), { symbol, resolution: '1' }) ||
      parseSynthetic(symbol)
    )
      return;
    const reader = this.minuteReader();
    if (!reader) return;
    // A reconnect can supersede a read before its wake bar arrives.
    // Keep the outstanding minutes for this reader, not just the last one.
    if (this.pendingMinuteReader() === reader) {
      for (const time of this.pendingMinutes!.wakes) this.wakeMinutes.add(time);
    }
    const stored = this.lastStored;
    const wakes = [...this.wakeMinutes].filter((time) => time > stored).sort((a, b) => a - b);
    this.pendingMinutes = { symbol, reader, stalled: 0, wakes };
  }

  private pendingMinuteReader(): string | null {
    const pending = this.pendingMinutes;
    if (!pending) return null;
    if (this.isCurrent(pending.symbol, '1') && pending.reader === this.minuteReader())
      return pending.reader;
    this.pendingMinutes = undefined;
    return null;
  }

  /** A jump can still own the busy indicator when the account list fills.
   * Keep its page and the same reader's M1 recovery independent. */
  followCandleScope(): boolean {
    const navigating = this._historyPager?.navigating ?? false;
    if (!navigating) this._historyPager?.cancel(false);
    // During the settle delay there is no pending poll yet. A change
    // of accounts must preserve the valid reader's wake minutes too.
    const settling = this.wakeMinutes.size > 0 && this.minuteReader();
    if (!this.pendingMinuteReader() && !settling) this.cancelLiveRecovery('scope');
    return navigating;
  }

  cancelLiveRecovery(reason?: 'reconnect' | 'scope'): void {
    if (!this.deps.recovery) return;
    // Replay and hiding the tab also retire prices for the chart held in
    // Focus. A symbol or account switch only cancels the active series.
    if (!reason && this.focusSnapshot) this.focusSnapshot.prices = undefined;
    // A visible reconnect retires reads, but prices still belong to the
    // current history request or to the session opening it is waiting for.
    this.catchUpOnAccept = false;
    if (reason !== 'reconnect') {
      this.wakeMinutes.clear();
      this.pendingPrices = undefined;
      this.pendingLegs = undefined;
    } else if (this.pendingPrices && !this.awaitingLivePage() && !this.liveScope()) {
      this.pendingPrices = undefined;
    }
    this.repairAbort?.abort();
    this.repairAbort = undefined;
    this.tailInFlight?.abort?.abort();
    this.tailInFlight = null;
    // An old rollover can finish after a new one for the very same bar.
    this.rollover = new SessionRollover();
  }

  private liveScope(pendingMinutes = false): string | null {
    const recovery = this.deps.recovery;
    if (!recovery) return `${this.symbol()}|${this.resolution()}`;
    if (!this.accepted || !recovery.live()) return null;
    return pendingMinutes ? this.pendingMinuteReader() : recovery.scope();
  }

  private awaitingLivePage(): boolean {
    const request = this.requested;
    return (
      !!request &&
      this.loading() &&
      this.isCurrent(request.symbol, request.resolution) &&
      !!this.deps.recovery?.live()
    );
  }

  /** Only the requested pair is eligible while the previous chart can
   * still be on screen. Don't push either leg through the previous join. */
  get awaitingHistory(): boolean {
    return !this.accepted && this.loading();
  }

  stageLeg(symbol: string, price: number, at: number, delayMs: number): void {
    if (!this.awaitingHistory || !this.awaitingLivePage()) return;
    const legs = (this.pendingLegs ??= new Map());
    const previous = legs.get(symbol);
    if (previous && previous.at > at) return;
    const minute = this.resolution() === '1' ? legMinute(previous?.minute, at, price) : undefined;
    legs.set(symbol, { price, at, delayMs, minute });
  }

  /** Consume only after the initial page passed its reader and ticket
   * checks. The feed timestamps, not the time the history landed, apply. */
  takeLegs() {
    const legs = this.pendingLegs;
    this.pendingLegs = undefined;
    // The main page can land on either side of the hub's settle timer.
    return legs && this.liveScope() ? legs : undefined;
  }

  /** Built on first use. */
  private _historyPager?: ChartHistoryPager;
  private get historyPager(): ChartHistoryPager {
    const d = this.deps;
    return (this._historyPager ??= new ChartHistoryPager({
      recovery: d.recovery,
      symbol: () => this.symbol(),
      resolution: () => this.resolution(),
      bars: this.bars,
      barsFor: () => this.barsFor(),
      loading: this.loading,
      historyStart: this.historyStart,
      feed: d.feed,
      replay: d.replay,
      host: d.host,
      loadEvents: d.loadEvents,
      extendCompareBars: d.extendCompareBars,
    }));
  }

  /**
   * Rebuild the forming bar (and any closed bar the engine has not yet stored) from M1.
   *
   * <p>The engine writes a bar only once it has closed, so the newest bar is never in the history
   * and the chart had to invent it from live ticks — opening it at whatever price arrived first
   * after the page loaded. Load the chart mid-bar and the candle jumped away from the previous close,
   * with an open, high and low that covered seconds instead of the whole period. M1 trails the
   * market by at most a minute, so it gives the real ones.</p>
   *
   * <p>Ticks still move the close between syncs; this corrects everything else.</p>
   *
   * <p>On the session grid (2h … 1M) the engine builds the forming bar itself, on its own calendar:
   * this re-reads the newest bars from it instead ({@link fetchSessionTail}).</p>
   */
  async syncFormingBars(catchUp = false): Promise<void> {
    if (catchUp && this.deps.recovery && !this.accepted) {
      // The previous bars may still be on screen. Wait for the initial
      // page to give us the right cursor, even on M1 and the session grid
      // where there would normally be no follow-up read.
      if (this.awaitingLivePage()) this.catchUpOnAccept = true;
      return;
    }
    const session = isSessionResolution(this.resolution());
    const spec = this.deps.recovery && parseSynthetic(this.symbol());
    if (catchUp && this.deps.recovery?.live()) {
      this.requireMinuteRecovery();
      this.wakeMinutes.clear();
    }
    const pendingMinutes = !!this.pendingMinutes;
    if (
      !session &&
      this.resolution() === '1' &&
      !catchUp &&
      !pendingMinutes &&
      !this.missingLeg() &&
      !spec
    )
      return;
    // Preserve the original unshared M1 polling path when readability is off.
    if (!session && !this.deps.recovery) return this.fetchMinutes();
    const series = this.liveScope(pendingMinutes);
    if (series === null) return;
    // An overdue M1 poll may run on the same wake as a catch-up. Let
    // the settled read cover both, keeping the poll due on failure.
    if (pendingMinutes && !catchUp && this.deps.recovery?.settling?.()) return;
    if (this.tailInFlight?.series === series && !(catchUp && this.deps.recovery))
      return this.tailInFlight.done;
    this.tailInFlight?.abort?.abort();
    // An unanswered historical bucket must never delay a live poll.
    this.repairAbort?.abort();
    const repairs = this.repairs;
    const gap = !catchUp && spec ? repairs.next(this.bars()) : undefined;
    const abort = this.deps.recovery ? new AbortController() : undefined;
    const current = () =>
      !abort || (!abort.signal.aborted && series === this.liveScope(pendingMinutes));
    const read = session
      ? this.fetchSessionTail(current, catchUp, abort?.signal)
      : this.fetchMinutes(current, abort?.signal, catchUp);
    const update =
      gap !== undefined && abort && spec
        ? read.then(async () => {
            if (
              !current() ||
              repairs !== this.repairs ||
              this.bars().some((bar) => bar.time === gap)
            )
              return;
            this.tailInFlight = null;
            this.repairAbort = abort;
            const fixed = await repairs.repair(
              this.deps.feed,
              spec,
              this.resolution(),
              gap,
              abort.signal,
              current,
            );
            if (!fixed || !current() || repairs !== this.repairs) return;
            this.bars.update((bars) => {
              const i = bars.findIndex((bar) => bar.time >= gap);
              if (i < 0 || bars[i].time === gap) return bars;
              return [...bars.slice(0, i), fixed, ...bars.slice(i)];
            });
          })
        : read;
    const guarded = this.deps.recovery
      ? update.catch((error: unknown) => {
          const active = current();
          // A refusal on either leg releases its sibling immediately.
          abort?.abort();
          if (active) this.deps.recovery?.failed(error);
        })
      : read;
    const done: Promise<void> = guarded.finally(() => {
      if (this.repairAbort === abort) this.repairAbort = undefined;
      if (this.tailInFlight?.done === done) this.tailInFlight = null;
    });
    this.tailInFlight = { series, done, abort };
    return done;
  }

  /** The join's last timestamp alone cannot detect a truncated answer on
   * the other market. Reject the pair before it can replace any prices. */
  private acceptCoverage(next: LegCoverage, latestOpens?: LegCoverage): boolean {
    const held = this.legCoverage;
    if (held && (next[0] < held.through[0] || next[1] < held.through[1])) return false;
    // The last closed bar can end exactly where a now absent forming
    // bar had opened. Their coverage ties, but the latter had a price.
    if (
      held?.latestOpens &&
      latestOpens &&
      latestOpens.some((open, i) => open < held.latestOpens![i])
    )
      return false;
    this.legCoverage = { through: next, latestOpens };
    return true;
  }

  /** The merge retains unmatched ticks across missing minutes. A ratio
   * explicitly dropped by the history join must retire those ticks too. */
  private withoutOmissions(
    omitted: ReadonlySet<number>,
    recovered: readonly Bar[],
    gaps?: number[],
  ): Bar[] {
    this.omittedFrom = undefined;
    if (!omitted.size && !gaps?.length) return this.bars();
    const last = recovered.at(-1)?.time ?? -Infinity;
    // The join visits UTC instants in order. Only the last stored-grid
    // bucket can still be forming. For overlapping sessions, stop the
    // previous period taking ticks from the first omitted opening.
    for (const time of omitted) {
      if (time <= last) continue;
      this.omittedFrom = time;
      if (isSessionResolution(this.resolution())) break;
    }
    const withdrawn = new Set([...omitted, ...(gaps ?? [])]);
    return this.bars().filter((bar) => !withdrawn.has(bar.time));
  }

  private async fetchMinutes(
    current: () => boolean = () => true,
    signal?: AbortSignal,
    catchUp = false,
  ): Promise<void> {
    const resolution = this.resolution();
    const symbol = this.symbol();
    const confirmed = this.lastStored;
    const pending = this.missingLeg();
    const stored = confirmed ?? (pending ? pending.time - 1 : null);
    // While a switch loads, the bars (and `lastStored`) are still the previous series'.
    const onScreen = () => sameSeries(this.barsFor(), { symbol, resolution });
    // 1m: ticks build every bar, so the minute resync has nothing to fold — but after a reconnect or a hidden tab
    // (`catchUp`, chart live v2) the minutes closed meanwhile are missing: they are read like any other timeframe's.
    if (stored === null || (!pending && this.bars().length === 0) || !onScreen()) return;

    const feed = this.deps.feed;
    const tickBefore = this.lastTickAt;
    const spec = signal && parseSynthetic(symbol);
    if (signal && spec) {
      const result = await syntheticMinuteTail(
        feed,
        spec,
        resolution,
        stored,
        signal,
        current,
        catchUp ? null : pending,
      );
      if (
        !result ||
        !current() ||
        confirmed !== this.lastStored ||
        !this.isCurrent(symbol, resolution) ||
        !onScreen()
      )
        return;
      if (!('folded' in result)) {
        if (!this.missingLeg()) this.missingLeg.set(result.waiting);
        return;
      }
      if (!this.acceptCoverage(result.coverage)) return;
      this.repairs.remember(result.gaps);
      this.missingLeg.set(result.waiting);
      // Stored minutes report exact, exclusive coverage per leg. Even
      // an old print can still be the newest price on a quiet market.
      const live = this.deps.recovery?.reconcileLegs?.(result);
      const tick = live?.at ?? this.lastTickAt;
      const bucket =
        tick === null
          ? null
          : bucketStartFor(resolution, tick, syntheticGrid(feed, spec, resolution, tick));
      this.mergeMinutes(
        stored,
        tickBefore,
        bucket,
        result.folded,
        Math.max(...result.coverage),
        result.open,
        live,
        this.withoutOmissions(result.omitted, result.folded, result.gaps),
      );
      return;
    }
    const minutes = signal
      ? await feed.minuteBarsSince(symbol, stored + 1, signal, current)
      : await feed.minuteBarsSince(symbol, stored + 1);
    if (!current() || !minutes) return;
    // The operator may have switched symbol or timeframe while the request was in flight.
    if (
      symbol !== this.symbol() ||
      resolution !== this.resolution() ||
      stored !== this.lastStored ||
      !onScreen()
    )
      return;

    if (!minutes.length) {
      this.finishMinuteRecovery(stored);
      return;
    }
    const grid = feed.gridOf(symbol);
    if (!signal) {
      this.bars.set(mergeForming(this.bars(), foldBars(minutes, resolution, grid), stored));
      return;
    }
    const through = minutes[minutes.length - 1].time + 60_000;
    const tick = this.lastTickAt;
    const bucket = tick === null ? null : bucketStartFor(resolution, tick, grid);
    const open = bucketStartFor(resolution, through, grid);
    this.mergeMinutes(
      stored,
      tickBefore,
      bucket,
      foldBars(minutes, resolution, grid, true),
      through,
      open === null ? [] : [open],
    );
    this.finishMinuteRecovery(stored);
  }

  /** A later close can precede a tick-only minute in storage. Bound the
   * successful reads from the same cursor without confirming the gap.
   * A quiet response with no known gap still finishes immediately. */
  private finishMinuteRecovery(stored: number): void {
    const pending = this.pendingMinutes;
    if (!pending || this.lastStored === null) return;
    const covered = pending.wakes.length === 0;
    if (covered && this.minuteThrough <= this.lastStored + 60_000) this.pendingMinutes = undefined;
    else if (this.lastStored !== stored) pending.stalled = 0;
    else if (++pending.stalled >= MAX_STALLED_MINUTE_READS) this.pendingMinutes = undefined;
  }

  private mergeMinutes(
    stored: number,
    tickBefore: number | null,
    bucket: number | null,
    folded: Bar[],
    newestThrough: number,
    open: number[],
    live?: JoinedPrint | null,
    held = this.bars(),
  ): void {
    if (newestThrough < this.minuteThrough) return;
    // The page rejects covered pushes per leg. The slower market may
    // first trade just as the other opens a bucket, even on a different
    // venue grid. Never extend that allowance into the preceding bar.
    const waiting = this.missingLeg()?.time;
    const edge = waiting ?? folded.at(-1)?.time;
    let through = newestThrough;
    if (
      live !== undefined &&
      this.legCoverage &&
      edge !== undefined &&
      open.includes(edge) &&
      edge !== this.omittedFrom
    ) {
      through = Math.max(edge, Math.min(...this.legCoverage.through));
      // A covered push on the faster leg no longer sets the clock.
      if (
        through < newestThrough &&
        !live &&
        this.lastTickAt !== null &&
        this.lastTickAt < newestThrough
      )
        this.lastTickAt = null;
    }
    this.minuteThrough = through;
    // A tick arriving during the poll can still move the open bucket.
    // Closed buckets (including M1 itself) belong to the recovered rows.
    const tick = live === undefined ? this.lastTickAt : (live?.at ?? null);
    const newer =
      tick !== null &&
      (tick >= through || (tick !== tickBefore && bucket !== null && open.includes(bucket)));
    const merged = mergeForming(held, folded, stored, newer ? bucket : null);
    const last = merged.at(-1);
    // A real price on the trailing leg can move its provisional bar.
    // Only a later history response can confirm it and clear the wait.
    if (
      live &&
      live.at >= through &&
      last &&
      bucket !== null &&
      bucket > stored &&
      (waiting === undefined || (bucket === waiting && open.includes(bucket))) &&
      bucket !== this.omittedFrom
    ) {
      if (bucket === last.time) {
        rejoinClose(merged, folded, live);
        this.lastTickAt = live.at;
      } else if (bucket > last.time) {
        // A buffered push had no bar to move. Its bucket can start
        // after the newest closed minute returned by the two markets.
        const price = live.price;
        merged.push(
          live.minute?.time === bucket
            ? live.minute
            : { time: bucket, open: price, high: price, low: price, close: price, volume: 0 },
        );
        this.lastTickAt = live.at;
      }
    }
    // A successor or the minute ending at the bucket boundary confirms a
    // fold. Stop before a held, tick-only bar absent from the M1 response.
    // The next read must cover that bar and the entire open bucket again.
    let next = merged.length;
    while (next > 0 && merged[next - 1].time > stored) next--;
    const wakes = this.pendingMinutes?.wakes;
    for (const bar of folded) {
      if (bar.time <= stored) continue;
      // There may be no local tick to hold the cursor back. A later
      // stored minute alone does not confirm the one open at return.
      if (wakes?.length && bar.time > wakes[0]) break;
      if (
        bar.time >= (waiting ?? Infinity) ||
        open.includes(bar.time) ||
        merged[next]?.time !== bar.time
      )
        break;
      this.lastStored = bar.time;
      if (wakes?.[0] === bar.time) wakes.shift();
      next++;
    }
    this.bars.set(merged);
  }

  /**
   * Re-read the newest session-grid bars from the engine — the bar still forming, the one or two
   * before it (a period that just closed may have been built before its last minute was stored), and
   * any period that opened since the chart last asked — and lay them over the chart's
   * ({@link mergeSessionTail}). Shared by the minute resync and a tick past the newest bar's close:
   * one request at a time per series.
   */
  private async fetchSessionTail(
    current: () => boolean,
    catchUp: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    const symbol = this.symbol();
    const resolution = this.resolution();
    const onScreen = () =>
      symbol === this.symbol() &&
      resolution === this.resolution() &&
      sameSeries(this.barsFor(), { symbol, resolution });
    const held = this.bars();
    const pending = this.missingLeg();
    // Only a leg still behind now can hold the live edge back.
    const edge = pending?.time ?? held.at(-1)?.time;
    const width = resolutionMs(resolution) ?? 0;
    const since =
      pending && !catchUp && width
        ? Math.max(pending.time, Date.now() - Math.max(24 * 3600_000, 2 * width))
        : edge;
    if (since === undefined || !onScreen()) return;

    // Session bars lack closed-minute coverage. Freeze the clock before
    // either request leaves. Apply the delay of the winning print (or
    // each leg) separately, since it may first arrive during the read.
    const spec = signal && parseSynthetic(symbol);
    const sentAt = this.deps.recovery?.feedNow?.(0);
    const staleBefore = sentAt === undefined ? undefined : sentAt - 60_000;
    // Preserve the counter fallback for pairs without a leg reconciler.
    const stalePairTicks =
      spec && staleBefore !== undefined && this.lastTickAt !== null && this.lastTickAt < staleBefore
        ? this.ticksApplied
        : null;
    const cancellation: [signal?: AbortSignal, current?: () => boolean] = signal
      ? [signal, current]
      : [];
    let tail: SessionBar[] | null;
    let kept: Bar[] | undefined;
    let live: JoinedPrint | null | undefined;
    if (signal && spec) {
      const result = await syntheticSessionTail(
        this.deps.feed,
        spec,
        resolution,
        since,
        signal,
        current,
      );
      if (!result || !current() || !onScreen()) return;
      if (!('bars' in result)) {
        if (!pending) this.missingLeg.set(result.waiting);
        return;
      }
      // A truncated pair that skips both bars cannot resolve the gap.
      if (
        pending &&
        since === pending.time &&
        !result.gaps?.includes(since) &&
        !result.omitted.has(since) &&
        !result.bars.some((bar) => bar.time === since) &&
        (result.waiting?.time ?? Infinity) > since
      )
        return;
      if (!this.acceptCoverage(result.coverage, result.latestOpens)) return;
      if (pending && since > pending.time) this.repairs.remember([pending.time]);
      this.repairs.remember(result.gaps);
      this.missingLeg.set(result.waiting ?? null);
      tail = result.bars;
      kept = this.withoutOmissions(result.omitted, tail, result.gaps);
      live = this.deps.recovery?.reconcileLegs?.(result, staleBefore);
    } else {
      tail = await this.deps.feed.sessionTail(symbol, resolution, since, ...cancellation);
    }
    // A failed request leaves the chart as it is; a switch made meanwhile has bars of its own.
    if (!current() || !tail || !onScreen()) return;
    const ticked = this.ticksApplied !== this.tailMergedAt;
    const keepClose = spec
      ? live === undefined && ticked && this.ticksApplied !== stalePairTicks
      : this.keepSessionClose(ticked, sentAt);
    this.tailMergedAt = this.ticksApplied;
    const merged = mergeSessionTail(kept ?? this.bars(), tail, keepClose);
    if (live && tail.at(-1)?.forming && isCurrentPeriod(merged.at(-1), live.at)) {
      rejoinClose(merged, tail, live);
      this.lastTickAt = live.at;
    }
    // A shorter pair can omit the same gap on both legs. Keep the
    // published array when it provides no new prices or periods.
    if (
      spec &&
      merged.length === this.bars().length &&
      merged.every((b, i) => {
        const old = this.bars()[i];
        return (
          b === old ||
          (b.time === old.time &&
            b.closeTime === old.closeTime &&
            b.open === old.open &&
            b.high === old.high &&
            b.low === old.low &&
            b.close === old.close &&
            b.volume === old.volume &&
            b.spreadPoints === old.spreadPoints)
        );
      })
    )
      return;
    this.bars.set(merged);
    // Restored prices count as pushes after this merge.
    if (this.pendingPrices && tail.length) this.restorePendingPrices(tail[tail.length - 1]);
  }

  /** A push from the feed minute at send or later wins every read.
   * Across the boundary it wins once, up to 60 s old at send. */
  private keepSessionClose(ticked: boolean, sentAt: number | undefined): boolean {
    const at = this.lastTickAt;
    if (at === null || sentAt === undefined) return ticked;
    const feedAtSend = sentAt - Math.max(0, this.sessionDelayMinutes ?? 0) * 60_000;
    if (at >= Math.floor(feedAtSend / 60_000) * 60_000) return true;
    return ticked && at >= feedAtSend - 60_000;
  }

  /** Only a real instrument's own prints can be replayed here. A synthetic
   * price depends on both legs and must come through their reconciliation.
   * Never open a session from an estimated boundary or revise a stored bar. */
  private restorePendingPrices(sessionAnswer?: SessionBar): void {
    const prices = this.pendingPrices;
    if (!prices) return;
    this.pendingPrices = undefined;
    const last = this.bars().at(-1);
    if (!last || !this.liveScope()) return;
    // An already applied price arrived after the buffered ones. Keep
    // this cutoff fixed so equal-time deliveries in the buffer still run
    // in order, including their highs and lows.
    const appliedAt = this.lastTickAt;
    // A late delivery can have a different delay. Age the retained
    // prints on their own feed clocks, even after a symbol switch.
    const prints = prices.ordered().filter((p) => {
      const now = this.deps.recovery?.feedNow?.(p.delayMinutes);
      return now === undefined || p.at >= now - 60_000;
    });
    const latest = prints.at(-1);
    if (!latest) return;
    const session = isSessionResolution(this.resolution());
    if (session) {
      if (last.closeTime !== undefined && latest.at >= last.closeTime) {
        this.pendingPrices = prices;
        return;
      }
      if (sessionAnswer && (!sessionAnswer.forming || sessionAnswer.time !== last.time)) return;
    }
    for (const print of prints) {
      if (appliedAt !== null && print.at <= appliedAt) continue;
      if (session && !isCurrentPeriod(last, print.at)) continue;
      // The first range can straddle the start of a newly discovered period.
      this.applyPrice(
        print.price,
        print.at,
        sessionAnswer && print === prints[0] ? null : print.range,
        print.delayMinutes,
      );
    }
  }

  /**
   * A live price of the chart's symbol (already resolved to the price the bars are built from, at the
   * tick's own time on the engine's clock) onto the newest bar.
   */
  applyPrice(
    price: number,
    at: number,
    range: { high: number; low: number } | null = null,
    delayMinutes?: number,
  ): void {
    if (this.deps.recovery && !this.accepted) {
      if (this.awaitingLivePage() && !parseSynthetic(this.symbol())) {
        if (isSessionResolution(this.resolution()))
          delayMinutes = this.deps.recovery.delayMinutes?.();
        (this.pendingPrices ??= new MinutePrints<PendingPrice>()).observe({
          price,
          at,
          range,
          delayMinutes,
        });
      }
      return;
    }
    // Right after a switch the bars on screen are still the previous series': not this tick's.
    if (!sameSeries(this.barsFor(), { symbol: this.symbol(), resolution: this.resolution() }))
      return;
    const current = this.bars();
    if (current.length === 0) return;
    if (
      this.deps.recovery &&
      (this.liveScope() === null ||
        at < current[current.length - 1].time ||
        at < this.minuteThrough ||
        (this.lastTickAt !== null && at < this.lastTickAt))
    )
      return;

    if (isSessionResolution(this.resolution())) {
      // Buffered prints keep the original feed delay. The first new push
      // supplies its own delay, including zero on a live source.
      const real = this.deps.recovery && !parseSynthetic(this.symbol());
      if (real) delayMinutes ??= this.deps.recovery?.delayMinutes?.();
      const applied = this.applyTickOnSessionGrid(current, price, at);
      if (this.deps.recovery && !applied) {
        const close = current.at(-1)?.closeTime;
        if (real && close !== undefined && at >= close)
          (this.pendingPrices ??= new MinutePrints<PendingPrice>()).observe({
            price,
            at,
            range,
            delayMinutes,
          });
        return;
      }
      if (real) this.sessionDelayMinutes = delayMinutes;
      this.widenWick(current, range);
      return;
    }

    // The same bucketing the stored history uses — the UTC epoch grid, exact for 1m … 1h — on the
    // engine's clock, as the countdown and a run's live bar read it. A price past the newest bar's
    // bucket opens its own bucket's bar, so the chart never stalls a timeframe behind the market.
    const spec = this.deps.recovery && parseSynthetic(this.symbol());
    const next = applyStoredTick(
      current,
      price,
      at,
      this.resolution(),
      spec
        ? syntheticGrid(this.deps.feed, spec, this.resolution(), at)
        : this.deps.feed.gridOf(this.symbol()),
    );
    if (this.deps.recovery) {
      // A stored candle is already closed. An older or out-of-session
      // print cannot lend its range to a later bar either.
      if (!next) return;
      const opened = next[next.length - 1].time;
      if (opened === this.omittedFrom || (this.lastStored !== null && opened <= this.lastStored))
        return;
      this.lastTickAt = at;
    }
    if (next) this.bars.set(next);
    this.widenWick(current, range);
  }

  /**
   * The tick's wick (the bid range of every tick since the previous push) onto the newest bar — only when that bar is
   * the one the bars ended with before this tick: a tick that opened a new period may carry prices of the period that
   * just closed (the range spans ~200 ms either side), and its new bar starts at the tick's own price, as before.
   */
  private widenWick(before: readonly Bar[], range: { high: number; low: number } | null): void {
    if (!range) return;
    const bars = this.bars();
    const last = bars[bars.length - 1];
    if (!last || last.time !== before[before.length - 1]?.time) return;
    const next = widenLastBar(bars, range);
    if (next) this.bars.set(next);
  }

  /**
   * A live price on the session grid (2h … 1M), on the engine's clock: it moves the newest bar while
   * that bar's period lasts. From the bar's close on, it opens the next period's bar itself — at the
   * old bar's close, or with the session it is in after the weekend, laid out by the symbol's session
   * (`nextSessionPeriod`) — as TradingView does on a period's first tick: the engine's forming bar is
   * folded from closed M1, so for a period's first minute there is none to ask for. The minute
   * resync then lays the engine's own bar over it. Where the chart cannot tell the period (a gap of
   * a whole period, no session known), it asks for the newest bars instead, once per bar
   * ({@link SessionRollover}).
   */
  private applyTickOnSessionGrid(current: Bar[], price: number, at: number): boolean {
    const calendar = this.tradingCalendar();
    const resolution = this.resolution();
    const outcome =
      this.omittedFrom !== undefined && at >= this.omittedFrom
        ? { kind: 'rollover' as const }
        : applySessionTick(
            current,
            price,
            at,
            calendar
              ? (last, now) => nextSessionPeriod(calendar, resolution, last, now)
              : undefined,
          );
    if (outcome.kind === 'update' || outcome.kind === 'open') {
      this.ticksApplied++;
      if (this.deps.recovery) this.lastTickAt = at;
      this.bars.set(outcome.bars);
      return true;
    }
    if (outcome.kind !== 'rollover') return false;
    const key = `${this.symbol()}|${this.resolution()}|${current[current.length - 1].time}`;
    const rollover = this.rollover;
    if (!rollover.request(key)) return false;
    void this.syncFormingBars().finally(() => rollover.done(key));
    return false;
  }
}
