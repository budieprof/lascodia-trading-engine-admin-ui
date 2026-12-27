import type { CandleDto } from '@core/api/api.types';
import { resolutionSource, timeframeMs, type TvResolution } from './resolution';
import type { TradingCalendar } from './session-calendar';

/**
 * Client-side bar aggregation — for the STORED grid only (`resolution.ts`).
 *
 * The engine persists M1/M5/M15/H1/H4/D1, so `30` is built here from M15, and the bar still forming
 * on 5m … 1h is folded from M1. Fixed-width buckets on the UTC epoch grid are exact there.
 *
 * A venue instrument on an exchange calendar (a NYSE stock: 1h bars from 09:30) is bucketed on that calendar instead
 * ({@link BarGrid}); FX and every MT5 symbol stay on the epoch grid.
 *
 * 2h, 4h, 1D, 1W and 1M are NOT bucketed here, nor anywhere in the client: they sit on the engine's
 * FX session grid (17:00 New York days, Monday–Friday weeks, DST-shifted UTC opens, the weekend
 * gap), which the engine lays out and `scripting/chart-bars` serves with each bar's close. Every
 * function below answers null / nothing for them rather than guess a calendar.
 */

/**
 * Where a symbol's STORED bars fall, and so where the client buckets them and its live price (UD02).
 *
 * - `epoch` — fixed widths on the UTC epoch grid: every MT5 symbol (FX, CFDs: the broker's bars are on the hour) and
 *   any symbol whose session is not known. FX's grid; the default everywhere.
 * - `session` — a venue instrument whose stored bars the engine builds on its trading calendar
 *   (`InstrumentCandleAggregator`: intraday bars from each regular session's open, the last cut at its close — 09:30
 *   New York for a NYSE stock, so its 1h bars open at :30). The calendar is the session chart-bars reports for it.
 */
export type BarGrid =
  { kind: 'epoch' } | { kind: 'session'; calendar: Pick<TradingCalendar, 'periodAt'> };

export const EPOCH_GRID: BarGrid = { kind: 'epoch' };

/**
 * Bucket key for a source bar at `ms`, given the target resolution: the bucket's START time, which is
 * also the aggregated bar's time. Null for an unknown or a session-grid resolution — and, on a session
 * `grid`, for an instant outside every trading period (no bar holds it).
 */
export function bucketStartFor(
  resolution: TvResolution,
  ms: number,
  grid: BarGrid = EPOCH_GRID,
): number | null {
  const src = resolutionSource(resolution);
  if (!src || src.kind !== 'stored') return null;
  const width = timeframeMs(src.timeframe) * src.aggregate;
  if (grid.kind === 'session') {
    const period = grid.calendar.periodAt(ms);
    if (!period) return null;
    return Math.max(period.open, period.anchor + Math.floor((ms - period.anchor) / width) * width);
  }
  // Fixed-width buckets align to the UTC epoch grid, which is also where the
  // brokers emit (M30 → :00 and :30). Flooring is therefore exact, not an
  // approximation of the broker's own boundaries.
  return Math.floor(ms / width) * width;
}

/**
 * Fold source bars into `resolution` buckets.
 *
 * Input MUST be ascending by timestamp — the reduction takes `open` from the
 * first bar it sees in a bucket and `close` from the last, so a descending input
 * silently produces inverted candles rather than failing.
 *
 * `volume` sums. `isClosed` is true only when every source bar in the bucket is
 * closed AND the bucket has a successor, i.e. we have positive evidence the
 * bucket is complete rather than merely the newest thing we fetched.
 */
export function aggregateCandles(
  candles: CandleDto[],
  resolution: TvResolution,
  grid: BarGrid = EPOCH_GRID,
): CandleDto[] {
  const src = resolutionSource(resolution);
  if (!src || src.kind !== 'stored') return [];
  if (src.aggregate === 1) return candles;
  if (candles.length === 0) return [];

  const out: CandleDto[] = [];
  let bucketKey: number | null = null;
  let allClosed = true;

  for (const c of candles) {
    const ms = Date.parse(c.timestamp);
    if (Number.isNaN(ms)) continue;
    const key = bucketStartFor(resolution, ms, grid);
    if (key === null) continue;

    if (key !== bucketKey) {
      if (out.length > 0) out[out.length - 1].isClosed = allClosed;
      bucketKey = key;
      allClosed = true;
      out.push({
        ...c,
        timestamp: new Date(key).toISOString(),
        timeframe: resolution,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
        isClosed: false,
      });
    } else {
      const bar = out[out.length - 1];
      bar.high = Math.max(bar.high, c.high);
      bar.low = Math.min(bar.low, c.low);
      bar.close = c.close;
      bar.volume += c.volume;
      // The bucket's recorded spread is its widest component's (CC-I4: what a paper fill in it pays at most).
      if (typeof c.spreadPoints === 'number')
        bar.spreadPoints = Math.max(bar.spreadPoints ?? 0, c.spreadPoints);
    }
    if (!c.isClosed) allClosed = false;
  }

  // Every bucket is closed out when its successor appears. The last one has no
  // successor, so it stays open: we cannot tell a complete bucket from one
  // still in progress without fetching bars beyond the window we were asked for.
  if (out.length > 0) out[out.length - 1].isClosed = false;
  return out;
}

/** The subset of a bar the forming-bar fold needs. Matches `Bar` in candle-feed.service. */
export interface FoldBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  spreadPoints?: number;
}

/**
 * Fold near-live 1-minute bars into `resolution` buckets.
 *
 * <p>This is what builds the bar that is still FORMING. The engine stores a bar only once it has
 * closed, so the newest bar on any timeframe above M1 is never in the history. The chart used to
 * invent it from the first live tick the browser happened to receive: open the page forty minutes
 * into an H1 bar and that bar's open, high and low covered the last few seconds, not the hour — a
 * candle that visibly jumped away from the previous close. M1 bars are at most a minute behind, so
 * folding them gives the true open, high, low and volume.</p>
 *
 * <p>Input must be ascending. Output is ascending, one bar per bucket.</p>
 */
export function foldBars(
  bars: readonly FoldBar[],
  resolution: TvResolution,
  grid: BarGrid = EPOCH_GRID,
  recordSpread = false,
): FoldBar[] {
  const out: FoldBar[] = [];
  for (const b of bars) {
    const key = bucketStartFor(resolution, b.time, grid);
    if (key === null) continue;
    const tail = out[out.length - 1];
    if (tail && tail.time === key) {
      tail.high = Math.max(tail.high, b.high);
      tail.low = Math.min(tail.low, b.low);
      tail.close = b.close;
      tail.volume += b.volume;
      if (recordSpread && b.spreadPoints !== undefined)
        tail.spreadPoints = Math.max(tail.spreadPoints ?? 0, b.spreadPoints);
    } else {
      out.push({
        time: key,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        ...(recordSpread && b.spreadPoints !== undefined ? { spreadPoints: b.spreadPoints } : {}),
      });
    }
  }
  return out;
}

/**
 * A live price on the STORED grid (1m … 1h) at `nowMs`, on the engine's clock — the one the bar
 * countdown and a run's `liveBar` read, so all three agree on which bucket is forming.
 *
 * <ul>
 *   <li>In the newest bar's bucket it moves that bar.</li>
 *   <li>Past it, the price opens the bar of ITS bucket — open = high = low = close = the price, as
 *       TradingView opens a bar on its period's first tick — so the chart never stalls a whole
 *       timeframe behind the market. After a gap (a weekend, a silent feed) that is the bucket the
 *       price is in, not the one after the old bar: the grid is fixed widths on the UTC epoch, so the
 *       bucket is exact. The next M1 resync folds the real open, high and low under it
 *       ({@link mergeForming}).</li>
 * </ul>
 *
 * Null when the price changes nothing: no bars, a session-grid or unknown resolution, or a clock
 * behind the newest bar's bucket.
 */
export function applyStoredTick(
  bars: readonly FoldBar[],
  price: number,
  nowMs: number,
  resolution: TvResolution,
  grid: BarGrid = EPOCH_GRID,
): FoldBar[] | null {
  const last = bars[bars.length - 1];
  const bucket = bucketStartFor(resolution, nowMs, grid);
  if (!last || bucket === null || bucket < last.time) return null;
  if (bucket > last.time) {
    return [
      ...bars,
      { time: bucket, open: price, high: price, low: price, close: price, volume: 0 },
    ];
  }
  const updated: FoldBar = {
    ...last,
    high: Math.max(last.high, price),
    low: Math.min(last.low, price),
    close: price,
  };
  // US01: one copy of the array (a tick ran two: the slice and the spread), the newest bar replaced.
  const out = bars.slice();
  out[out.length - 1] = updated;
  return out;
}

/**
 * Lay the forming bars over the chart's bars, without disturbing anything already stored.
 *
 * <ul>
 *   <li>Bars at or before `lastStored` came from the engine's history and are closed. They are
 *       authoritative and never replaced.</li>
 *   <li>After that, the folded M1 bars are the truth for open, high, low and volume.</li>
 *   <li>A live bar at the same time wins on CLOSE and widens high/low: ticks are newer than M1,
 *       which trails by up to a minute.</li>
 *   <li>A live bar newer than anything M1 has yet (a bucket that opened seconds ago) is kept as it
 *       is, and the next sync corrects it.</li>
 * </ul>
 */
export function mergeForming(
  current: readonly FoldBar[],
  folded: readonly FoldBar[],
  lastStored: number,
  // During recovery, only a bucket with a newer tick can overrule the fold.
  // Omitted for the original path, where every held close wins.
  liveBucket?: number | null,
): FoldBar[] {
  const out = current.filter((b) => b.time <= lastStored).map((b) => ({ ...b }));
  const live = new Map(current.filter((b) => b.time > lastStored).map((b) => [b.time, b]));

  for (const f of folded) {
    if (f.time <= lastStored) continue;
    const l = live.get(f.time);
    if (l && (liveBucket === undefined || liveBucket === f.time)) {
      out.push({
        time: f.time,
        open: f.open,
        high: Math.max(f.high, l.high),
        low: Math.min(f.low, l.low),
        close: l.close,
        volume: Math.max(f.volume, l.volume),
        ...(liveBucket !== undefined && f.spreadPoints !== undefined
          ? { spreadPoints: f.spreadPoints }
          : {}),
      });
    } else {
      out.push({ ...f });
    }
    live.delete(f.time);
  }
  for (const l of live.values()) out.push({ ...l });
  return out.sort((a, b) => a.time - b.time);
}

/**
 * The newest bar in freshly loaded history that can be trusted as COMPLETE.
 *
 * <p>For a timeframe the engine stores, that is simply the last bar — the engine writes a bar only
 * once it has closed. For one this app builds by aggregation (30m from M15) the last bucket is
 * usually still open: it holds only the source bars that have closed so far. Treating it as complete
 * would freeze a half-built candle, so the cut-off sits just before it and the bucket is rebuilt from
 * M1 with the rest of the forming bars.</p>
 *
 * <p>Null for a session-grid resolution: its bars come from the engine with the forming one already
 * built, and nothing is folded from M1 for them.</p>
 */
export function lastCompleteBarTime(
  bars: readonly FoldBar[],
  resolution: TvResolution,
): number | null {
  if (bars.length === 0) return null;
  const src = resolutionSource(resolution);
  if (src?.kind === 'session') return null;
  const last = bars[bars.length - 1].time;
  const aggregated = src?.kind === 'stored' && src.aggregate !== 1;
  return aggregated ? last - 1 : last;
}
