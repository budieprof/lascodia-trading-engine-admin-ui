import { shortDistanceLabel } from '../datafeed/instrument-facts';
import { computed, signal } from '@angular/core';
import type { Bar } from '../datafeed/candle-feed.service';
import { resolutionMs, type TvResolution } from '../datafeed/resolution';
import type { ChartMarker } from '../chart/chart-host.component';
import {
  barEndMs,
  clampCursor,
  cursorBefore,
  indexAt,
  intrabarResolution,
  minutesIn,
  replayView,
  revealedUnits,
  stepCursor,
  type ReplayCursor,
} from './replay-cursor';
import type { MdHistory, MdHistoryRequest } from '@core/realtime/marketdata.types';
import { TickReplay, tickReplayView } from './tick-replay';
import { LIVE_CUT, cutAt, isLive, ownBarEnd, type InformationCut } from './cut/information-cut';
import { replayStatus, type ReplayStatus } from './replay-status';
import {
  LiveViewportMemory,
  TRADE_LEAD_BARS,
  nextTarget,
  noTargetWords,
  prevTarget,
  tradeStartIndex,
  type JumpKind,
  type JumpTargets,
  type ReplayTradeSelection,
} from './replay-navigation';
import {
  PaperBook,
  levelsProblem,
  markOf,
  pnlOf,
  unitOf,
  type PaperSide,
  type PaperSymbol,
  type PaperTally,
  type PaperTrade,
  type PaperUnit,
} from './paper-broker';

/** What the controller reads from the page. */
export interface ReplayDeps {
  /** C24 admits no stored candle before the first close. */
  readability?: boolean;
  /** The chart's loaded bars, ascending (the full series; replay shows a prefix of them). */
  bars: () => readonly Bar[];
  /** Interval of the loaded bars while another selection is pending or has failed. */
  heldResolution?: () => TvResolution | undefined;
  resolution: () => TvResolution;
  /** The symbol's price digits (MT5 points are 10^-digits). */
  digits: () => number;
  /** Pip size and contract size, for the paper P&L. */
  symbolFacts: () => PaperSymbol;
  /** Intrabar bars at `resolution` opening in [`fromMs`, `toMs`], at most `count` of them, ascending. */
  fetchIntrabar: (
    resolution: TvResolution,
    fromMs: number,
    toMs: number,
    count: number,
  ) => Promise<readonly Bar[]>;
  /**
   * Tick + book replay (`tick-replay.ts`): the recorded stream from `md/history` (C5). Absent: no tick mode. The
   * symbol and source come from the page; `now` caps the replay at the present.
   */
  tickData?: {
    history: (req: MdHistoryRequest) => Promise<MdHistory>;
    symbol: () => string;
    sourceId: () => string | null;
    now: () => number;
  };
}

/** Most intrabar bars one request asks for (the candle endpoint pages 5,000 at most). */
const INTRABAR_CHUNK = 3_000;
/** Most chart bars one intrabar request covers. */
const INTRABAR_BARS = 120;

/** An open paper trade as the replay panel lists it. */
export interface PaperRow {
  id: number;
  side: PaperSide;
  lots: number;
  entry: number;
  stop: number | null;
  target: number | null;
  pips: number;
  /** Null when the instrument's money facts are not known. */
  money: number | null;
  r: number | null;
}

/**
 * Bar Replay (CC-I4): where the replay stands, how it moves, the intrabar bars it reveals, and its paper account.
 *
 * Pure state on signals (the page owns the timers' lifetime through {@link pause} / {@link exit}). Everything here
 * stays in the browser: replay never sends anything to the engine's order paths.
 */
export class ReplayController {
  readonly active = signal(false);
  // A refused Focus Return may wait through several failed or empty loads.
  // Keep UTC times only. A new replay, layout or reader retires even a
  // return point that has not yet been applied.
  private focusEpoch = 0;
  private readonly refusedClock = signal<{
    opening: number | null;
    clock: number;
    tick: boolean;
  } | null>(null);
  readonly reloadClock = this.refusedClock.asReadonly();

  discardFocusClock(): void {
    this.focusEpoch++;
    this.refusedClock.set(null);
  }
  /** Whole bars shown (see {@link ReplayCursor}). */
  readonly index = signal(0);
  /** Intrabar bars of the next bar revealed; null: none. */
  readonly sub = signal<number | null>(null);
  readonly playing = signal(false);
  /** Steps per second while playing. */
  readonly speed = signal(4);
  /** Step through each bar's intrabar bars (1m below a day, 1h above). */
  readonly intrabar = signal(true);
  // Selected-trade playback is a local display action. Keep the operator's normal
  // replay preference intact and never prefetch finer bars (a candle/list POST).
  private readonly useIntrabar = computed(() => !this.tradeFocus() && this.intrabar());
  /** The chart is waiting for a click to choose where replay starts. */
  readonly selecting = signal(false);
  /** Intrabar bars on their way for the next step. */
  readonly loadingIntrabar = signal(false);
  /** Why intrabar steps are not available here, in plain words (null when they are). */
  readonly intrabarNote = signal<string | null>(null);

  /** Intrabar bars by their bar's open time; an empty list: loaded, there are none. */
  private readonly minutes = signal<ReadonlyMap<number, readonly Bar[]>>(new Map());
  /** A step and its pending minute requests belong to the same view.
   * Requests within that view share work by the first opening covered. */
  private steps = { busy: false, inFlight: new Map<number, Promise<void>>() };
  /** Bumped when the series changes: an intrabar answer for an older one is dropped. */
  private generation = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  private readonly book = new PaperBook();
  /** Bumped by every paper change, so the computed views follow the book. */
  private readonly paperVersion = signal(0);

  readonly lookup = (barTime: number): readonly Bar[] | null => this.minutes().get(barTime) ?? null;

  /** Tick + book replay below the intrabar step (null without `deps.tickData`). */
  readonly tick: TickReplay | null;
  /** The head steps through the recorded ticks and book events instead of bars. */
  readonly tickMode = signal(false);

  /** The tick-replay head (≤ 15 Hz signal) while in tick mode, else null. */
  readonly tickHead = computed(() =>
    this.active() && this.tickMode() ? (this.tick?.head() ?? null) : null,
  );

  /** Playing — bars or ticks. */
  readonly isPlaying = computed(() =>
    this.tickHead() !== null ? this.tick!.playing() : this.playing(),
  );

  private barResolution(): TvResolution {
    const held = this.deps.readability ? this.deps.heldResolution?.() : undefined;
    return held ?? this.deps.resolution();
  }

  /** At a tick head only whole bars that ended by that time are closed. */
  readonly cursor = computed<ReplayCursor>(() => {
    const head = this.tickHead();
    const bars = this.deps.bars();
    if (head === null) return clampCursor({ index: this.index(), sub: this.sub() }, bars.length);
    const res = this.barResolution();
    let n = 0;
    while (n < bars.length && barEndMs(bars, n, res) <= head) n++;
    if (this.deps.readability) return { index: n, sub: null };
    return clampCursor({ index: n, sub: null }, bars.length);
  });

  /** The tick clock is the only anchor when no loaded bar has closed. */
  firstTickTime(): number | null {
    const head = this.tickHead();
    return this.deps.readability && head !== null && this.cursor().index === 0 ? head : null;
  }

  /** What the chart plots: the full series, or the replay's closed bars and the bar forming at its head. */
  readonly view = computed<Bar[]>(() => {
    const bars = this.deps.bars() as Bar[];
    if (!this.active()) return bars;
    const head = this.tickHead();
    if (head !== null) {
      this.tick!.version();
      const res = this.barResolution();
      return tickReplayView(
        bars,
        head,
        (i) => barEndMs(bars, i, res),
        this.tick!.tape,
        this.deps.readability,
      );
    }
    return replayView(bars, this.cursor(), this.lookup);
  });

  /** The last CLOSED bar at the head, null outside replay or before the first close. */
  readonly closedHead = computed<Bar | null>(() => {
    if (!this.active()) return null;
    return this.deps.bars()[this.cursor().index - 1] ?? null;
  });

  /** The newest recorded tick at the tick head, as a bid "bar" with its true spread (MT5 points). */
  readonly headTick = computed<Bar | null>(() => {
    const head = this.tickHead();
    if (head === null) return null;
    this.tick!.version();
    const q = this.tick!.tape?.lastTick(head);
    if (!q) return null;
    return {
      time: q.t,
      open: q.bid,
      high: q.bid,
      low: q.bid,
      close: q.bid,
      volume: 0,
      spreadPoints: (q.ask - q.bid) / 10 ** -this.deps.digits(),
    };
  });

  /** The last price unit revealed: the newest tick (tick mode), the newest intrabar bar of the forming bar, else the last closed bar. */
  readonly headBar = computed<Bar | null>(() => {
    if (!this.active()) return null;
    if (this.tickHead() !== null) return this.headTick();
    const bars = this.deps.bars();
    const c = this.cursor();
    if (c.sub !== null) {
      const m = this.lookup(bars[c.index]?.time ?? NaN);
      if (m && m.length >= c.sub) return m[c.sub - 1];
    }
    return bars[c.index - 1] ?? null;
  });

  readonly atEnd = computed(() =>
    this.tickHead() !== null
      ? (this.tickHead() ?? 0) >= (this.deps.tickData?.now() ?? Infinity)
      : this.cursor().index >= this.deps.bars().length && this.cursor().sub === null,
  );

  /** The intrabar resolution steps come from on this chart (null: a 1m chart). */
  readonly intrabarSource = computed(() => intrabarResolution(this.barResolution()));

  // ── The information cut (C24) and what replay always shows (C23) ────────────────────────────────

  /**
   * The instant everything on the chart stands on ({@link InformationCut}): live outside replay; in replay the end of
   * the last closed bar, of the last intrabar bar revealed, or the tick head. Bar ends come from the bar itself (its
   * close, else its open + the resolution) — never from the next bar, so the cut does not depend on later data.
   */
  readonly cut = computed<InformationCut>(() => {
    if (!this.active()) return LIVE_CUT;
    const head = this.tickHead();
    if (head !== null) return cutAt(head + 1, 'tick');
    const bars = this.deps.bars();
    const c = this.cursor();
    const resMs = resolutionMs(this.barResolution()) ?? 60_000;
    if (c.sub !== null) {
      const forming = bars[c.index];
      const m = forming ? this.lookup(forming.time) : null;
      // As the view: a bar forms only while some of its intrabar bars are still hidden.
      if (forming && m && m.length > c.sub) {
        const srcMs = resolutionMs(this.intrabarSource() ?? '1') ?? 60_000;
        return cutAt(
          Math.min(ownBarEnd(m[c.sub - 1], srcMs), ownBarEnd(forming, resMs)),
          'intrabar',
        );
      }
    }
    const last = bars[c.index - 1];
    // Replay with no bars admits nothing.
    return last ? cutAt(ownBarEnd(last, resMs), 'bar') : cutAt(Number.MIN_SAFE_INTEGER, 'bar');
  });

  /** The replay clock, last closed bar, speed, source and simulation badge; null outside replay. */
  readonly status = computed<ReplayStatus | null>(() => {
    if (!this.active()) return null;
    const tickHead = this.tickHead();
    const tick = tickHead !== null && this.tick ? this.tick : null;
    if (tick) tick.version();
    const cut = this.cut();
    return replayStatus({
      tickMode: tick !== null,
      tickSourceId: tick?.tape?.sourceId ?? null,
      resolution: this.barResolution(),
      intrabarSource: this.intrabarSource(),
      intrabarOn: this.useIntrabar(),
      intrabarNote: this.intrabarNote(),
      forming: tick === null && this.cursor().sub !== null,
      playing: this.isPlaying(),
      speed: tick ? tick.speed() : this.speed(),
      clockMs: tick
        ? tickHead
        : (this.refusedClock()?.clock ??
          (isLive(cut) || !this.deps.bars().length ? null : cut.until)),
      lastClosedMs: this.closedHead()?.time ?? null,
    });
  });

  /** The live viewport replay started from; the page remembers it on start and restores it on exit. */
  readonly liveViewport = new LiveViewportMemory();

  /** The trade being replayed ({@link replayTrade}); `passed`: its exit is behind the head. */
  readonly tradeFocus = signal<(ReplayTradeSelection & { passed: boolean }) | null>(null);

  private readonly targetNote = signal<string | null>(null);
  private readonly waitingForBarStep = signal(false);
  readonly jumpNote = computed(() =>
    this.waitingForBarStep() && this.cursor().index === 0
      ? 'No closed bar yet. Step forward to switch to bars at the first close, or press Ticks again to stay here.'
      : this.targetNote(),
  );

  constructor(private readonly deps: ReplayDeps) {
    const td = deps.tickData;
    this.tick = td
      ? new TickReplay({
          history: td.history,
          symbol: td.symbol,
          sourceId: td.sourceId,
          now: td.now,
          raf: (cb) =>
            typeof requestAnimationFrame !== 'undefined'
              ? requestAnimationFrame(cb)
              : (setTimeout(() => cb(Date.now()), 16) as unknown as number),
          caf: (id) =>
            typeof cancelAnimationFrame !== 'undefined'
              ? cancelAnimationFrame(id)
              : clearTimeout(id),
          wall: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
          moved: (from, to) => this.tickMoved(from, to),
        })
      : null;
  }

  // ── Tick + book replay ─────────────────────────────────────────────────────────────────────────

  /**
   * Step the head through the recorded ticks and book events from where Bar Replay stands (the end of the last closed
   * bar). Off: back to whole bars at the bar the tick head reached.
   */
  setTickMode(on: boolean): void {
    if (!this.tick || !this.active() || this.tradeFocus()) return;
    if (on === this.tickMode()) return;
    this.pause();
    if (on) {
      const bars = this.deps.bars();
      const c = this.cursor();
      const start =
        c.index > 0 ? barEndMs(bars, c.index - 1, this.barResolution()) : (bars[0]?.time ?? 0);
      this.sub.set(null);
      this.tickMode.set(true);
      void this.tick.start(start);
    } else {
      const closed = this.cursor().index;
      // Bar mode starts with at least one whole bar. A mode toggle
      // alone cannot advance the replay clock to that first close.
      if (!closed) {
        this.targetNote.set(null);
        this.waitingForBarStep.update((pending) => !pending);
        return;
      }
      this.leaveTicks(closed);
    }
  }

  private leaveTicks(closed: number): void {
    this.waitingForBarStep.set(false);
    this.tick?.stop();
    this.tickMode.set(false);
    this.index.set(closed);
    this.sub.set(null);
  }

  /** The tick head moved: the paper trades see every tick revealed (forward) or forget what was undone (back). */
  private tickMoved(from: number, to: number): void {
    this.waitingForBarStep.set(false);
    this.followTrade(to + 1);
    const tape = this.tick?.tape;
    if (!tape || !this.book.trades().length) return;
    if (to > from) {
      if (!this.book.open().length) return;
      const units: PaperUnit[] = tape.ticksIn(from, to).map((q) => ({
        time: q.t,
        open: q.bid,
        high: q.bid,
        low: q.bid,
        close: q.bid,
        spread: q.ask - q.bid,
      }));
      if (units.length && this.book.advance(units).length) this.bumpPaper();
    } else {
      this.book.rewind(to);
      this.bumpPaper();
    }
  }

  // ── Moving ───────────────────────────────────────────────────────────────────────────────────────

  /** Start (or restart) replay with the bar at `index` (whole bars shown) at the head. */
  start(index: number, trade?: ReplayTradeSelection): void {
    this.discardFocusClock();
    this.pause();
    if (this.tickMode()) {
      this.tick?.stop();
      this.tickMode.set(false);
    }
    this.selecting.set(false);
    this.tradeFocus.set(trade ? { ...trade, passed: false } : null);
    this.waitingForBarStep.set(false);
    this.targetNote.set(null);
    this.book.clear();
    this.bumpPaper();
    this.index.set(Math.max(1, Math.min(Math.trunc(index), this.deps.bars().length)));
    this.sub.set(null);
    this.active.set(true);
    this.prefetch();
  }

  /** Start with the bar containing `timeMs` at the head. */
  startAt(timeMs: number): void {
    this.start(indexAt(this.deps.bars(), timeMs));
  }

  exit(): void {
    this.discardFocusClock();
    this.pause();
    this.tick?.stop();
    this.tickMode.set(false);
    this.selecting.set(false);
    this.active.set(false);
    this.sub.set(null);
    this.tradeFocus.set(null);
    this.waitingForBarStep.set(false);
    this.targetNote.set(null);
    this.book.clear();
    this.bumpPaper();
  }

  /** Move to `to` — the paper trades see what it revealed (forward) or forget what it undid (back). */
  moveTo(to: ReplayCursor): string | void {
    // Only movement of the recorded clock can reveal prices to the
    // paper book in tick mode. A bar jump would leave that clock still.
    if (this.deps.readability && this.tickMode())
      return 'Step one tick at a time, or turn off Ticks to move by bars.';
    const bars = this.deps.bars();
    const from = this.cursor();
    const next = clampCursor(to, bars.length);
    if (next.index === from.index && next.sub === from.sub) return;
    if (cursorBefore(from, next)) {
      const units = revealedUnits(bars, from, next, this.lookup);
      this.index.set(next.index);
      this.sub.set(next.sub);
      if (this.book.open().length && units.length) {
        let fallback = this.recordedSpreadBefore(units[0]);
        const priced = units.map((u) => {
          if (u.spreadPoints !== undefined) fallback = u.spreadPoints;
          return unitOf(u, this.deps.digits(), fallback);
        });
        if (this.book.advance(priced).length) this.bumpPaper();
      }
    } else {
      this.index.set(next.index);
      this.sub.set(next.sub);
      const head = this.headBar();
      if (head && this.book.trades().length) {
        this.book.rewind(head.time);
        this.bumpPaper();
      }
    }
    this.followTrade();
    this.prefetch();
  }

  // ── Jumps, bookmarks and trade replay (C23) ─────────────────────────────────────────────────────

  /**
   * Move the head to the bar holding `timeMs` (shown as the last closed bar, so a fill at `timeMs` is visible), or
   * the tick at it in tick replay. Pauses play. `before-history`: the instant is before the loaded bars (the page
   * loads history back and asks again).
   */
  jumpToTime(timeMs: number): 'moved' | 'before-history' | 'none' {
    if (!this.active() || !Number.isFinite(timeMs)) return 'none';
    const bars = this.deps.bars();
    if (!bars.length) return 'none';
    if (timeMs < bars[0].time) return 'before-history';
    this.pause();
    if (this.tickMode() && this.tick) {
      this.waitingForBarStep.set(false);
      void this.tick.seek(timeMs);
      return 'moved';
    }
    this.moveTo({ index: indexAt(bars, timeMs), sub: null });
    return 'moved';
  }

  /**
   * Jump to the next (`1`) or previous (`-1`) decision or fill among `targets`. Next: the first not yet visible.
   * Previous: the last in a bar before the head's. Returns the instant jumped to, or null — with fixed words in
   * {@link jumpNote} that say nothing about what lies ahead.
   */
  jump(kind: JumpKind, dir: 1 | -1, targets: JumpTargets): number | null {
    if (!this.active()) return null;
    const times = kind === 'decision' ? targets.decisions : targets.fills;
    const tickHead = this.tickHead();
    const t =
      dir > 0
        ? nextTarget(times, this.cut().until)
        : prevTarget(
            times,
            tickHead !== null
              ? { tick: tickHead }
              : { bars: this.deps.bars(), headIndex: this.cursor().index },
          );
    if (t === null) {
      this.waitingForBarStep.set(false);
      this.targetNote.set(noTargetWords(kind, dir));
      return null;
    }
    const moved = this.jumpToTime(t);
    this.targetNote.set(
      moved === 'before-history'
        ? 'That moment is before the loaded history: scroll the chart back to load it, then jump again.'
        : null,
    );
    return moved === 'moved' ? t : null;
  }

  /**
   * Replay a selected trade: restart replay `lead` bars before the bar holding its entry (its entry not yet shown);
   * play pauses once its exit is behind the head. Paper trades start empty, as with any start.
   */
  replayTrade(
    trade: ReplayTradeSelection,
    lead = TRADE_LEAD_BARS,
  ): 'started' | 'before-history' | 'none' {
    const i = tradeStartIndex(this.deps.bars(), trade.openedAt, lead);
    if (i === null) return 'none';
    if (i === 'before-history') return 'before-history';
    this.start(i, trade);
    this.followTrade();
    return 'started';
  }

  /** The replayed trade's exit came behind the head (`until`, default the cut): play pauses there, once. */
  private followTrade(until = this.cut().until): void {
    const f = this.tradeFocus();
    if (!f || f.closedAt === null) return;
    const passed = Number.isFinite(f.closedAt) && f.closedAt < until;
    if (passed === f.passed) return;
    this.tradeFocus.set({ ...f, passed });
    if (passed) this.pause();
  }

  /** One step forward or back — with intrabar steps, after loading the next bar's intrabar bars when needed. */
  async step(dir: 1 | -1): Promise<void> {
    if (this.tickMode() && this.tick) {
      if (this.waitingForBarStep()) {
        this.waitingForBarStep.set(false);
        if (dir === 1 && this.cursor().index === 0 && this.deps.bars().length) {
          this.leaveTicks(1);
          return;
        }
      }
      this.tick.step(dir);
      return;
    }
    const steps = this.steps;
    if (!this.active() || steps.busy) return;
    steps.busy = true;
    try {
      if (dir > 0 && this.useIntrabar() && this.cursor().sub === null)
        await this.ensureIntrabar(this.cursor().index);
      if (!this.active() || steps !== this.steps) return;
      this.moveTo(
        stepCursor(
          this.cursor(),
          dir,
          this.deps.bars(),
          this.lookup,
          this.useIntrabar() && !!this.intrabarSource(),
        ),
      );
    } finally {
      steps.busy = false;
    }
    if (this.atEnd()) this.pause();
  }

  /** Jump to `index` whole bars shown (the scrubber, the assistant). */
  setIndex(index: number): void {
    if (!Number.isFinite(index)) return;
    if (this.tickMode() && this.tick) {
      this.waitingForBarStep.set(false);
      const bars = this.deps.bars();
      const i = Math.max(1, Math.min(Math.trunc(index), bars.length));
      void this.tick.seek(barEndMs(bars, i - 1, this.barResolution()));
      return;
    }
    this.moveTo({ index: Math.trunc(index), sub: null });
  }

  togglePlay(): void {
    if (this.tickMode() && this.tick) {
      this.tick.togglePlay();
      return;
    }
    if (this.playing()) this.pause();
    else this.play();
  }

  play(): void {
    if (this.tickMode() && this.tick) {
      this.tick.play();
      return;
    }
    if (!this.active() || this.atEnd()) return;
    this.clearTimer();
    this.playing.set(true);
    // Steps per second; a step still loading its intrabar bars holds the next ones back.
    this.timer = setInterval(
      () => {
        if (this.steps.busy) return;
        void this.step(1);
      },
      1000 / Math.max(1, this.speed()),
    );
  }

  pause(): void {
    this.clearTimer();
    this.playing.set(false);
    this.tick?.pause();
  }

  setSpeed(speed: number): void {
    if (this.tickMode() && this.tick) {
      this.tick.setSpeed(speed);
      return;
    }
    if (!Number.isFinite(speed) || speed <= 0) return;
    this.speed.set(speed);
    if (this.playing()) this.play();
  }

  /** Intrabar steps on / off. Off folds a bar forming at the head back to the last closed bar. */
  setIntrabar(on: boolean): void {
    this.intrabar.set(on);
    if (!on && this.sub() !== null) this.moveTo({ index: this.cursor().index, sub: null });
    if (on) this.prefetch();
  }

  /** History was prepended: the head stays on its bar. */
  shift(added: number): void {
    if (this.active() && added > 0) this.index.update((i) => i + added);
  }

  /**
   * The chart's series changed (another symbol or timeframe) during replay: the head goes to the bar of the new
   * series containing `anchorMs` (the old head's instant), and the intrabar bars held are another series'.
   */
  reanchor(anchorMs: number): void {
    this.resetSeries(anchorMs);
    this.prefetch();
  }

  /** Switch series before the first close. Keep the exact cut but never
   * carry prices, book events or outstanding reads to a different chart. */
  reanchorTick(head: number): void {
    if (!this.tick || !this.active()) return;
    this.pause();
    this.resetSeries(head);
    this.tick.restore(
      head,
      null,
      'Recording changed. Jump to a time to load ticks for this chart.',
    );
    this.tickMode.set(true);
  }

  /** The other chart can have a different interval or more history to
   * the left. Hold the UTC opening and only the partial fold in view.
   * A replay started on the temporary chart brings its own anchor. */
  holdForFocus(): (fallback: number | null, refused?: boolean) => void {
    const { index, sub } = this.cursor();
    const closed = this.active() ? this.deps.bars()[index - 1] : null;
    const first = index === 0 ? this.deps.bars()[0] : null;
    const forming = closed && sub !== null ? this.deps.bars()[index] : null;
    const minutes = forming && this.lookup(forming.time);
    const ticks = this.tickMode() ? this.tick?.holdForFocus(!!first) : null;
    const epoch = this.focusEpoch;
    // A second Focus can start on the empty chart left by a refusal.
    // Loading the temporary series consumes this time in resetSeries.
    const pending = this.refusedClock();
    const tick = this.tickHead();
    const clock = tick ?? (closed ? this.cut().until : null);
    return (fallback, refused = false) => {
      // Invalidate the other chart's minute reads even if replay has
      // since ended. Return never prefetches candles or restarts replay.
      this.pause();
      this.resetSeries(closed?.time ?? fallback ?? 0);
      this.steps = { busy: false, inFlight: new Map() };
      this.loadingIntrabar.set(false);
      // A refusal discards the candles. It must also discard their recording.
      if (!this.active()) return;
      if (pending) {
        // Either an accepted empty snapshot or a refusal still needs Reload.
        if (epoch === this.focusEpoch && !this.deps.bars().length) this.refusedClock.set(pending);
        return;
      }
      if (refused) {
        if (this.deps.readability && epoch === this.focusEpoch && clock !== null)
          this.refusedClock.set({ opening: closed?.time ?? null, clock, tick: tick !== null });
        return;
      }
      if (first ? this.deps.bars()[0] !== first : !closed || this.closedHead() !== closed) return;
      if (ticks) {
        ticks();
        this.tickMode.set(true);
        return;
      }
      if (!forming || !minutes || this.deps.bars()[this.index()] !== forming) return;
      this.minutes.set(new Map([[forming.time, minutes]]));
      this.sub.set(sub);
    };
  }

  private resetSeries(anchorMs: number): void {
    this.refusedClock.set(null);
    this.waitingForBarStep.set(false);
    this.tradeFocus.set(null);
    if (this.tickMode()) {
      this.tick?.stop();
      this.tickMode.set(false);
    }
    this.generation++;
    this.steps.inFlight.clear();
    this.minutes.set(new Map());
    this.intrabarNote.set(null);
    this.sub.set(null);
    this.index.set(indexAt(this.deps.bars(), anchorMs));
    if (this.book.trades().length) {
      // The paper trades were priced on the old series.
      this.book.clear();
      this.bumpPaper();
    }
  }

  private clearTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  // ── Intrabar bars ───────────────────────────────────────────────────────────────────────────────

  /** Load the intrabar bars of the bar at `i` (and the ones after it, one request) unless they are held. */
  async ensureIntrabar(i: number): Promise<void> {
    const source = this.intrabarSource();
    const bars = this.deps.bars();
    if (!source || i < 0 || i >= bars.length) return;
    if (this.minutes().has(bars[i].time)) return;
    const { inFlight } = this.steps;
    const pending = inFlight.get(bars[i].time);
    if (pending) return pending;
    const resolution = this.barResolution();
    const sourceMs = source === '1' ? 60_000 : 3_600_000;
    // The bars this request covers: from bar i while the intrabar count stays inside a page.
    let j = i;
    while (
      j + 1 < bars.length &&
      j + 1 - i < INTRABAR_BARS &&
      !this.minutes().has(bars[j + 1].time) &&
      (barEndMs(bars, j + 1, resolution) - bars[i].time) / sourceMs <= INTRABAR_CHUNK
    )
      j++;
    const from = bars[i].time;
    const to = barEndMs(bars, j, resolution);
    const count = Math.min(5_000, Math.ceil((to - from) / sourceMs) + 2);
    const gen = this.generation;
    this.loadingIntrabar.set(true);
    const job = this.deps
      .fetchIntrabar(source, from, to - 1, count)
      .then((rows) => {
        if (gen !== this.generation) return;
        const sorted = [...rows].sort((a, b) => a.time - b.time);
        const held = new Map(this.minutes());
        for (let k = i; k <= j; k++)
          held.set(bars[k].time, minutesIn(sorted, bars[k].time, barEndMs(bars, k, resolution)));
        this.minutes.set(held);
        this.intrabarNote.set(
          sorted.length
            ? null
            : 'No intrabar bars are stored for these bars: replay steps whole bars here.',
        );
      })
      .catch((e: unknown) => {
        if (gen !== this.generation) return;
        // Whole bars for this stretch, and the reason on the panel.
        const held = new Map(this.minutes());
        for (let k = i; k <= j; k++) held.set(bars[k].time, []);
        this.minutes.set(held);
        const why = e instanceof Error && e.message ? e.message : 'the engine could not be reached';
        this.intrabarNote.set(
          `Intrabar bars could not be loaded (${why}): replay steps whole bars here.`,
        );
      })
      .finally(() => {
        inFlight.delete(from);
        if (gen === this.generation) this.loadingIntrabar.set(inFlight.size > 0);
      });
    inFlight.set(from, job);
    return job;
  }

  /** Ask for the next bars' intrabar bars ahead of the steps that need them. */
  private prefetch(): void {
    if (!this.active() || !this.useIntrabar() || !this.intrabarSource()) return;
    const c = this.cursor();
    for (const i of [c.index, c.index + 1]) {
      const bar = this.deps.bars()[i];
      if (bar && !this.minutes().has(bar.time)) {
        void this.ensureIntrabar(i);
        return;
      }
    }
  }

  // ── Paper trading (browser-only) ────────────────────────────────────────────────────────────────

  /** The price unit at the head, with the spread paid there; null outside replay. */
  readonly headUnit = computed<PaperUnit | null>(() => {
    const head = this.headBar();
    if (!head) return null;
    // A recorded tick carries its own ask: the spread is exact, never a fallback.
    if (this.tickHead() !== null) return unitOf(head, this.deps.digits(), null);
    return unitOf(head, this.deps.digits(), this.recordedSpreadBefore(head));
  });

  /** The spread the head's unit carries in MT5 points, or the last one recorded before it; null: none recorded. */
  readonly headSpreadPoints = computed<number | null>(() => {
    const head = this.headBar();
    return head ? (head.spreadPoints ?? this.recordedSpreadBefore(head)) : null;
  });

  /**
   * Buy or sell at the head: `stopPips` / `targetPips` from the fill (null: none). Returns why it was refused, or
   * null once placed.
   */
  place(
    side: PaperSide,
    lots: number,
    stopPips: number | null,
    targetPips: number | null,
  ): string | null {
    const head = this.headUnit();
    if (!this.active() || !head) return 'Start Bar Replay first.';
    if (!Number.isFinite(lots) || lots <= 0) return 'Enter a size above 0.';
    const pip = this.deps.symbolFacts().pipSize;
    const fill = side === 'buy' ? head.close + head.spread : head.close;
    const dir = side === 'buy' ? 1 : -1;
    const stop = stopPips !== null && stopPips > 0 ? fill - dir * stopPips * pip : null;
    const target = targetPips !== null && targetPips > 0 ? fill + dir * targetPips * pip : null;
    const problem = levelsProblem(side, head, stop, target);
    if (problem) return problem;
    this.book.place(side, lots, head, stop, target);
    this.bumpPaper();
    return null;
  }

  close(id: number): void {
    const head = this.headUnit();
    if (head && this.book.close(id, head)) this.bumpPaper();
  }

  closeAll(): void {
    const head = this.headUnit();
    if (!head) return;
    for (const t of this.book.open()) this.book.close(t.id, head);
    this.bumpPaper();
  }

  resetPaper(): void {
    this.book.clear();
    this.bumpPaper();
  }

  /** The open paper trades at the head. */
  readonly openRows = computed<PaperRow[]>(() => {
    this.paperVersion();
    const head = this.headUnit();
    const sym = this.deps.symbolFacts();
    return this.book.open().map((t) => {
      const p = head ? pnlOf(t, markOf(t, head), sym) : { pips: 0, money: 0, r: null };
      return {
        id: t.id,
        side: t.side,
        lots: t.lots,
        entry: t.entry,
        stop: t.stop,
        target: t.target,
        ...p,
      };
    });
  });

  readonly tally = computed<PaperTally>(() => {
    this.paperVersion();
    return this.book.tally(this.deps.symbolFacts(), this.headUnit());
  });

  /** Every paper trade (for the markers and the tests). */
  readonly trades = computed<readonly PaperTrade[]>(() => {
    this.paperVersion();
    return this.book.trades();
  });

  /** The paper fills as chart markers: entries as arrows, exits with their result in pips. */
  readonly markers = computed<ChartMarker[]>(() => {
    if (!this.active()) return [];
    const sym = this.deps.symbolFacts();
    const out: ChartMarker[] = [];
    for (const t of this.trades()) {
      out.push({
        time: t.openedAt,
        position: t.side === 'buy' ? 'belowBar' : 'aboveBar',
        shape: t.side === 'buy' ? 'arrowUp' : 'arrowDown',
        color: PAPER_COLOUR,
        text: `Paper ${t.side} ${t.lots}`,
      });
      if (t.exit !== undefined && t.closedAt !== undefined) {
        const p = pnlOf(t, t.exit, sym);
        out.push({
          time: t.closedAt,
          position: t.side === 'buy' ? 'aboveBar' : 'belowBar',
          shape: 'circle',
          color: PAPER_COLOUR,
          text: `${t.reason === 'stop' ? 'Stop' : t.reason === 'target' ? 'Target' : 'Close'} ${p.pips >= 0 ? '+' : ''}${p.pips.toFixed(1)}${shortDistanceLabel(sym.unitLabel)}`,
        });
      }
    }
    return out.sort((a, b) => a.time - b.time);
  });

  private bumpPaper(): void {
    this.paperVersion.update((v) => v + 1);
  }

  /** The last spread recorded at or before `unit` (its own, else the closed bars before the head), MT5 points. */
  private recordedSpreadBefore(unit: Bar): number | null {
    if (unit.spreadPoints !== undefined) return unit.spreadPoints;
    const bars = this.deps.bars();
    const from = Math.min(this.cursor().index, bars.length) - 1;
    for (let k = from; k >= 0 && k > from - 500; k--) {
      const s = bars[k].spreadPoints;
      if (s !== undefined) return s;
      const m = this.lookup(bars[k].time);
      for (let q = (m?.length ?? 0) - 1; q >= 0; q--)
        if (m![q].spreadPoints !== undefined) return m![q].spreadPoints!;
    }
    return null;
  }
}

/** Paper trades' colour on the chart (the trade layer's paper purple). */
const PAPER_COLOUR = '#7E57C2';
