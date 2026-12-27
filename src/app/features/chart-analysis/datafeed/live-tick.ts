import { applyStoredTick, EPOCH_GRID, lastCompleteBarTime, type BarGrid } from './aggregate';
import type { Bar } from './candle-feed.service';
import { isSessionResolution, resolutionMs, type TvResolution } from './resolution';
import { applySessionTick } from './session-bars';
import { nextSessionPeriod, type TradingCalendar } from './session-calendar';

/**
 * A live price on a series that is not the chart's own — a compare study's other symbol (CC-13), a
 * split panel (CC-12): the newest bar moves, or the next one opens, by the same rules as the main
 * chart's (`applyStoredTick` on 1m … 1h, on the symbol's {@link BarGrid}, `applySessionTick` on the session grid, the symbol's
 * session laying out the next period when known). Null when the price changes nothing — or when only
 * the engine can say where the next period opens. A guarded reconnect rechecks that period.
 */
export function liveTick(
  bars: readonly Bar[],
  price: number,
  nowMs: number,
  resolution: TvResolution,
  calendar: TradingCalendar | null,
  grid: BarGrid = EPOCH_GRID,
): Bar[] | null {
  if (bars.length === 0 || !Number.isFinite(price)) return null;
  if (isSessionResolution(resolution)) {
    const outcome = applySessionTick(
      bars,
      price,
      nowMs,
      calendar ? (last, now) => nextSessionPeriod(calendar, resolution, last, now) : undefined,
    );
    return outcome.kind === 'update' || outcome.kind === 'open' ? outcome.bars : null;
  }
  return applyStoredTick(bars, price, nowMs, resolution, grid) as Bar[] | null;
}

/**
 * A `priceUpdated` payload (SignalR `room:price:{SYMBOL}`). The EA (MT5) sends `bid` / `ask` (and `price` on old
 * builds); a venue (contract C3: crypto / exchange feeds through `md/ingest`) adds `last` and `sourceId`, and its
 * `bid` / `ask` / `mid` are null for a trades-only source. `timeUtc` is when the price happened.
 *
 * Since 2026-12-05 the engine's MT5 push (`LivePriceFanout`) adds `high` / `low` — the highest and lowest BID of every
 * tick since that symbol's previous push, so a spike between two pushes reaches the forming bar's wick — and
 * `serverUtc`, when the push left the engine (the feed-age label corrects the browser clock with it). Older engines,
 * and the bus relay, send no range (`null`).
 */
export interface PriceTick {
  symbol?: string | null;
  bid?: number | null;
  ask?: number | null;
  mid?: number | null;
  last?: number | null;
  price?: number | null;
  sourceId?: string | null;
  /** Only when the publisher explicitly reports a licence delay. */
  delayedMinutes?: number | null;
  timeUtc?: string | number | null;
  high?: number | null;
  low?: number | null;
  serverUtc?: string | number | null;
}

export interface SecondaryClock {
  /** A price queued during the first read cannot revise a stored close. */
  closed?: number;
  /** Latest accepted push and exclusive end of recovered prices, in UTC ms. */
  at?: number;
  through?: number;
  coverage?: readonly [number, number];
  /** Used for freshness only. The exchange timestamp always places the tick. */
  delayMs?: number;
  /** Do not let a push that jumps the gap advance the starting instant. */
  since?: number;
  /** A session push can arrive before the engine reports the period containing it. */
  pending?: { at: number; price: number; range: ReturnType<typeof tickRange> };
}

/** Compare lines and split panes share the same live price rules. Keep
 * each clock with the updated candle: a prepend and a Focus return keep
 * that candle, while a new load of the same symbol starts a new clock. */
export class SecondaryTicks {
  private readonly clocks = new WeakMap<Bar, SecondaryClock>();

  clock(bar: Bar): SecondaryClock {
    let state = this.clocks.get(bar);
    if (!state) this.clocks.set(bar, (state = {}));
    return state;
  }

  /** Revisit a tick-built or aggregated bar from its open. The engine's
   * stored, closed history can only be extended past its last bar. */
  pin(last: Bar, resolution: TvResolution): number {
    const state = this.clock(last);
    return (state.since ??=
      state.at !== undefined || isSessionResolution(resolution)
        ? last.time
        : (lastCompleteBarTime([last], resolution) ?? last.time) + 1);
  }

  recovered(last: Bar, clock: SecondaryClock, through: number): void {
    clock.through = through;
    clock.since = undefined;
    if ((clock.at ?? -Infinity) < through) clock.at = undefined;
    this.clocks.set(last, clock);
  }

  apply(
    bars: Bar[],
    tick: PriceTick,
    price: number,
    now: number,
    resolution: TvResolution,
    calendar: TradingCalendar | null,
    grid: BarGrid | undefined,
    guarded: boolean,
  ): Bar[] | null {
    const last = bars.at(-1);
    const at = guarded ? quoteClientMs(tick, 0, now) : undefined;
    const state = guarded && last ? this.clock(last) : undefined;
    const delayMs =
      guarded && tick.delayedMinutes && Number.isFinite(tick.delayedMinutes)
        ? Math.max(0, tick.delayedMinutes) * 60_000
        : 0;
    if (at !== undefined && last) {
      if (
        at <
        Math.max(
          state?.at ?? -Infinity,
          state?.through ?? -Infinity,
          state?.pending?.at ?? -Infinity,
        )
      )
        return null;
      if (!(Number(tick.delayedMinutes) > 0) && tickTimeMs({ timeUtc: at }, now) !== at)
        return null;
    }
    const moved = liveTick(bars, price, at ?? tickTimeMs(tick, now), resolution, calendar, grid);
    if (state?.closed !== undefined && moved && moved[moved.length - 1].time <= state.closed)
      return null;
    // An out-of-session print cannot contribute even its range.
    if (guarded && !moved) {
      if (
        state &&
        last?.closeTime !== undefined &&
        at !== undefined &&
        at >= last.closeTime &&
        isSessionResolution(resolution)
      ) {
        this.pin(last, resolution);
        state.delayMs = delayMs;
        const previous = state.pending;
        const range = tickRange(tick, price);
        // The period is still unknown. Preserve observed extrema within
        // this M1 bucket only, never across a break or session boundary.
        const sameMinute = previous && Math.floor(previous.at / 60_000) === Math.floor(at / 60_000);
        state.pending = {
          at,
          price,
          range: sameMinute
            ? {
                high: Math.max(previous.range?.high ?? previous.price, range?.high ?? price),
                low: Math.min(previous.range?.low ?? previous.price, range?.low ?? price),
              }
            : range,
        };
      }
      return null;
    }
    const next = withWick(bars, moved, tickRange(tick, price));
    if (state && next && last) {
      const latest = next[next.length - 1];
      const end = last.closeTime ?? last.time + (resolutionMs(resolution) ?? 0);
      if (latest.time > end) this.pin(last, resolution);
      state.at = at ?? state.at;
      state.delayMs = delayMs;
      state.pending = undefined;
      this.clocks.set(latest, state);
    }
    return next;
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Whether the tick came from a venue feed (C3) rather than the MT5 EA. */
export function isVenueTick(tick: PriceTick | null | undefined): boolean {
  const id = (tick?.sourceId ?? '').trim().toLowerCase();
  return !!id && id !== 'mt5';
}

/**
 * The price a tick moves a chart to (UD04/UD05). MT5: the BID, exactly as before — MT5 bars are bid bars, so FX and
 * every broker CFD stay byte-identical. A venue: its LAST trade (what its bars are built from), else the mid, else the
 * middle of bid and ask, else whichever side it sent. Null when the tick has no usable price.
 */
export function tickPrice(tick: PriceTick | null | undefined): number | null {
  if (!tick) return null;
  if (!isVenueTick(tick)) return num(tick.bid) ?? num(tick.price) ?? num(tick.ask);
  const bid = num(tick.bid);
  const ask = num(tick.ask);
  return (
    num(tick.last) ??
    num(tick.mid) ??
    (bid !== null && ask !== null ? (bid + ask) / 2 : null) ??
    bid ??
    ask ??
    num(tick.price)
  );
}

/**
 * The wick a tick brings (item 2 of chart live v2): the bid range of every tick since the previous push, widened to the
 * tick's own price. Only for an MT5 tick — its range is of the bid, the price MT5 bars are built from; a venue's bars are
 * of its last trade, which that range does not describe. Null when the tick carries no usable range.
 */
export function tickRange(
  tick: PriceTick | null | undefined,
  price: number,
): { high: number; low: number } | null {
  if (!tick || isVenueTick(tick) || !Number.isFinite(price)) return null;
  const high = num(tick.high);
  const low = num(tick.low);
  if (high === null || low === null || high <= 0 || low <= 0 || low > high) return null;
  return { high: Math.max(high, price), low: Math.min(low, price) };
}

/** Lay a wick over the newest bar: its high and low widen to `range` (open, close and time stay). Null: nothing to widen. */
export function widenLastBar<T extends { high: number; low: number }>(
  bars: readonly T[],
  range: { high: number; low: number },
): T[] | null {
  const last = bars[bars.length - 1];
  if (!last || (range.high <= last.high && range.low >= last.low)) return null;
  const out = bars.slice();
  out[out.length - 1] = {
    ...last,
    high: Math.max(last.high, range.high),
    low: Math.min(last.low, range.low),
  };
  return out;
}

/**
 * A live tick's wick on a series that is not the chart's own (a compare symbol, a split panel), by the main chart's
 * rule (`ChartSessionStore.widenWick`): `after` is what the tick made of `before` (null: it changed nothing), and the
 * tick's range (`tickRange`) widens the newest bar only when that bar is the one the series already had — a tick that
 * opened a new period may carry prices of the period that just closed, and the new bar starts at the tick's price.
 * Returns the bars to keep (null: nothing changed).
 */
export function withWick(
  before: readonly Bar[],
  after: Bar[] | null,
  range: { high: number; low: number } | null,
): Bar[] | null {
  if (!range) return after;
  const bars = after ?? before;
  const last = bars[bars.length - 1];
  if (!last || last.time !== before[before.length - 1]?.time) return after;
  return widenLastBar(bars, range) ?? after;
}

/** How far a tick's own time may sit from the engine's clock and still place it (else the clock is used). */
const TICK_TIME_PAST_MS = 60_000;
const TICK_TIME_FUTURE_MS = 2_000;

/**
 * The instant a tick is bucketed at (UD04): its own `timeUtc` — a print at 10:59:59.8 that arrives at 11:00:00.3
 * belongs to the 10:00 bar — when it lies within a minute behind and two seconds ahead of `nowMs` (the engine's clock).
 * Anything else (a missing time, a broker clock that froze or runs ahead — EA server-UTC offset faults) uses `nowMs`,
 * as before.
 */
export function tickTimeMs(tick: PriceTick | null | undefined, nowMs: number): number {
  const raw = tick?.timeUtc;
  const t =
    typeof raw === 'number' ? raw : typeof raw === 'string' && raw ? Date.parse(raw) : Number.NaN;
  if (!Number.isFinite(t)) return nowMs;
  return t >= nowMs - TICK_TIME_PAST_MS && t <= nowMs + TICK_TIME_FUTURE_MS ? t : nowMs;
}

/**
 * P1-E review 2 M5: when a tick was priced, on THIS browser's clock: its `timeUtc` (server time) minus the server − client
 * skew. Unlike {@link tickTimeMs} nothing is clamped to "now" — an old tick must look old. Undefined (= no time, so a
 * live-editing check treats the quote as stale) when the tick has no time, or a time more than
 * {@link TICK_TIME_FUTURE_MS} ahead of now — a broker clock running ahead must not make a quote look fresh forever. A
 * time string without a zone is read as UTC, never local.
 */
export function quoteClientMs(
  tick: PriceTick | null | undefined,
  skewMs: number,
  nowClientMs: number = Date.now(),
): number | undefined {
  const raw = tick?.timeUtc;
  const t =
    typeof raw === 'number' ? raw : typeof raw === 'string' && raw ? parseUtc(raw) : Number.NaN;
  if (!Number.isFinite(t)) return undefined;
  const at = t - (Number.isFinite(skewMs) ? skewMs : 0);
  return at > nowClientMs + TICK_TIME_FUTURE_MS ? undefined : at;
}

/** An ISO time; one without a zone ("2026-12-25T10:00:00") is UTC, as the engine means it. */
function parseUtc(raw: string): number {
  const s = raw.trim();
  const zoned = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(s);
  return Date.parse(zoned || !/\d{2}:\d{2}/.test(s) ? s : s + 'Z');
}
