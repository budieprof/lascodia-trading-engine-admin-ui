import { syntheticBars, type SyntheticBuild, type SyntheticSpec } from '../compare/synthetic';
import { bucketStartFor, foldBars, lastCompleteBarTime, type BarGrid } from './aggregate';
import type { Bar, CandleFeedService, SessionBar } from './candle-feed.service';
import { isSessionResolution, resolutionMs, type TvResolution } from './resolution';
import { TradingCalendar, tradingMsBetween } from './session-calendar';

/** Exclusive end of each leg's confirmed coverage. On a forming session
 * bar only the opening instant is known. */
export type LegCoverage = readonly [number, number];

export interface RecoveredLegs {
  gaps?: number[];
  coverage: LegCoverage;
  prices: readonly [number | null, number | null];
  /** Explicitly invalid ratios, distinct from missing market data. */
  omitted: ReadonlySet<number>;
}

export interface JoinedPrint {
  price: number;
  at: number;
  corrected: boolean;
  minute?: Bar;
}

/** Keep one raw M1 per instrument. A composite high or low cannot be
 * unpicked if we later learn that its other price was already obsolete. */
export function legMinute(previous: Bar | undefined, at: number, price: number): Bar {
  const time = Math.floor(at / 60_000) * 60_000;
  return previous?.time === time
    ? {
        ...previous,
        high: Math.max(previous.high, price),
        low: Math.min(previous.low, price),
        close: price,
      }
    : { time, open: price, high: price, low: price, close: price, volume: 0 };
}

/** Only one leg has a live minute. Join it to the recovered opposite
 * close with the same ratio and zero-divisor rules as the chart. */
export function rejoinMinute(
  spec: SyntheticSpec,
  first: Bar | undefined,
  second: Bar | undefined,
  legs: RecoveredLegs,
): Bar | undefined {
  if (first && second) return undefined;
  const opposite = first ? 1 : 0;
  const price = legs.prices[opposite];
  const minute = first ?? second;
  if (!minute || price === null || legs.coverage[opposite] > minute.time) return undefined;
  const flat = legMinute(undefined, minute.time, price);
  return syntheticBars(spec, [first ?? flat], [second ?? flat]).bars[0];
}

function sessionThrough(bar: SessionBar): number {
  return bar.forming ? bar.time : (bar.closeTime ?? bar.time + 1);
}

/** A spread or ratio exists only in the console. Recover the two real
 * instruments against the same selection and use the history join so a
 * closed market holds its last close on the other market's grid. */
export async function syntheticSessionTail(
  feed: Pick<CandleFeedService, 'sessionTail' | 'gridOf' | 'sessionOf'>,
  spec: SyntheticSpec,
  resolution: TvResolution,
  since: number,
  signal: AbortSignal,
  current: () => boolean,
): Promise<
  | ({ bars: SessionBar[]; waiting?: MissingLeg; latestOpens: LegCoverage } & RecoveredLegs)
  | { waiting: MissingLeg }
  | null
> {
  const read = (leg: string) => feed.sessionTail(leg, resolution, since, signal, current);
  const [a, b] = await Promise.all([read(spec.a), read(spec.b)]);
  // Both reads must reach the held bar. Otherwise a missing predecessor
  // would silently lose every bar before the later leg's first result.
  if (!current() || !a || !b) return null;
  if (!a.length || !b.length) {
    const first = (a.length ? a : b).find((bar) => bar.time >= since);
    return first ? { waiting: { symbol: a.length ? spec.b : spec.a, time: first.time } } : null;
  }
  if (a[0].time > since || b[0].time > since) return null;
  const newest = Math.max(a[a.length - 1].time, b[b.length - 1].time);
  if (newest < since) return null;
  const omitted = new Set<number>();
  const { bars, waiting, gaps, lastA, lastB } = checkedSyntheticBars(
    feed,
    spec,
    resolution,
    a,
    b,
    (time) => omitted.add(time),
  );
  const forming = [a.at(-1), b.at(-1)].some((last) => last?.forming && last.time === newest);
  return {
    omitted,
    waiting,
    gaps,
    bars: bars.map((bar) => ({ ...bar, forming: forming && bar.time === newest })),
    coverage: [sessionThrough(a[a.length - 1]), sessionThrough(b[b.length - 1])],
    latestOpens: [a.at(-1)!.time, b.at(-1)!.time],
    prices: [lastA, lastB],
  };
}

type MinuteFeed = Pick<CandleFeedService, 'minuteBarsSince' | 'gridOf' | 'sessionOf'>;
export interface MissingLeg {
  symbol: string;
  time: number;
}

/** The engine owns session closes. A stored venue bucket can also be
 * cut short by a break or early close, without moving its grid anchor. */
function barEnd(bar: Bar, grid: BarGrid, resolution: TvResolution): number | null {
  if (bar.closeTime !== undefined) return bar.closeTime;
  const width = resolutionMs(resolution);
  if (isSessionResolution(resolution) || !width) return null;
  if (grid.kind === 'epoch') return bar.time + width;
  const period = grid.calendar.periodAt(bar.time);
  if (!period) return null;
  const slot = Math.floor((bar.time - period.anchor) / width);
  return Math.min(period.close, period.anchor + (slot + 1) * width);
}

/** A flat carry is safe only inside the other leg's own bar, or when
 * that exchange was shut. A skipped row is neither a price nor a bad
 * divisor. Keep the first gap so a later joined row cannot seal it. */
export function checkedSyntheticBars(
  feed: Pick<MinuteFeed, 'gridOf' | 'sessionOf'>,
  spec: SyntheticSpec,
  resolution: TvResolution,
  a: readonly Bar[],
  b: readonly Bar[],
  onDrop?: (time: number) => void,
  after = -Infinity,
): SyntheticBuild {
  const legs = [spec.a, spec.b].map((symbol) => {
    const grid = feed.gridOf(symbol);
    const session = feed.sessionOf(symbol);
    const calendar =
      grid.kind === 'session' && grid.calendar instanceof TradingCalendar
        ? grid.calendar
        : session
          ? new TradingCalendar(session)
          : null;
    return { symbol, grid, calendar };
  });
  let waiting: MissingLeg | undefined;
  const gaps: number[] = [];
  if (!a.length && b.length) waiting = { symbol: spec.a, time: b[0].time };
  if (!b.length && a.length) waiting = { symbol: spec.b, time: a[0].time };
  const behind = [false, false];
  const build = syntheticBars(spec, a, b, onDrop, (row, nextTime) => {
    if (row.time <= after) return false;
    const i = row.carried[0] ? 0 : row.carried[1] ? 1 : -1;
    if (i < 0) return true;
    const { symbol, grid, calendar } = legs[i];
    const previous = row.legs[i];
    if (
      previous.closeTime !== undefined
        ? previous.closeTime > row.time
        : previous.time === bucketStartFor(resolution, row.time, grid)
    )
      return true;
    // The carry ends when a real bar takes over. A market can open
    // and close entirely between this row and the next.
    const end = barEnd(row.legs[1 - i], legs[1 - i].grid, resolution);
    if (
      calendar &&
      end !== null &&
      end > row.time &&
      tradingMsBetween(calendar, row.time, Math.min(end, nextTime ?? end)) === 0
    )
      return true;
    // A later actual price on this leg makes the omission historical.
    // Only a trailing leg affects the live cursor and the price seed.
    if (previous === (i === 0 ? a : b).at(-1)) {
      // A missing numerator delays confirmation, but no numerator
      // can make this divisor valid. Retire any tick-only candle now.
      const divisor = row.legs[1];
      if (i === 0 && spec.kind === 'ratio' && divisor.low <= 0 && divisor.high >= 0)
        onDrop?.(row.time);
      waiting ??= { symbol, time: row.time };
      behind[i] = true;
    } else gaps.push(row.time);
    return false;
  });
  if (waiting) build.waiting = waiting;
  if (gaps.length) build.gaps = gaps;
  if (behind[0]) build.lastA = null;
  if (behind[1]) build.lastB = null;
  // A late leg can leave the joined series a bar behind the faster
  // leg. Compare each buffered push with its own history. A session
  // or aggregated last bar may still be forming.
  function through(bars: readonly Bar[], grid: BarGrid): number {
    const last = bars.at(-1);
    if (!last) return -Infinity;
    return lastCompleteBarTime(bars, resolution) === last.time
      ? (barEnd(last, grid, resolution) ?? last.time)
      : last.time;
  }
  build.seedThrough = [through(a, legs[0].grid), through(b, legs[1].grid)];
  return build;
}

/** A synthetic opens at the union of the two markets' bar opens. Use
 * the most recent active bucket for a tick between minute reads. */
export function syntheticGrid(
  feed: Pick<MinuteFeed, 'gridOf'>,
  spec: SyntheticSpec,
  resolution: TvResolution,
  at: number,
): BarGrid {
  const a = feed.gridOf(spec.a),
    b = feed.gridOf(spec.b);
  return (bucketStartFor(resolution, at, b) ?? -Infinity) >
    (bucketStartFor(resolution, at, a) ?? -Infinity)
    ? b
    : a;
}

type MinuteTail =
  | ({ folded: Bar[]; open: number[]; waiting: MissingLeg | null } & RecoveredLegs)
  | { waiting: MissingLeg }
  | null;

// A genuinely trailing market can stay quiet for days. Always ask for
// the latest buckets, even if an old provisional opening never trades.
const MAX_POLL_WINDOW = 24 * 60 * 60_000;
export async function syntheticMinuteTail(
  feed: MinuteFeed,
  spec: SyntheticSpec,
  resolution: TvResolution,
  stored: number,
  signal: AbortSignal,
  current: () => boolean,
  pending?: MissingLeg | null,
): Promise<MinuteTail> {
  const now = Date.now();
  if (pending) {
    const width = resolutionMs(resolution) ?? 60_000;
    const from =
      now - stored <= MAX_POLL_WINDOW ? stored : Math.floor(now / width) * width - 2 * width - 1;
    const result = await readPair(feed, spec, resolution, from, signal, {
      current,
      now,
      singlePage: true,
    });
    if (from > stored && result && 'folded' in result && result.folded.length)
      result.gaps = [pending.time, ...(result.gaps ?? [])];
    return result;
  }
  return readPair(feed, spec, resolution, stored, signal, { current, now });
}

/** Fold each instrument before joining. Folding a spread of M1 candles
 * would lose the bounds when the legs' extrema occurred at different times. */
async function readPair(
  feed: MinuteFeed,
  spec: SyntheticSpec,
  resolution: TvResolution,
  stored: number,
  signal: AbortSignal,
  join: { current: () => boolean; now: number; singlePage?: boolean },
): Promise<MinuteTail> {
  const read = (symbol: string) => feed.minuteBarsSince(symbol, stored + 1, signal, join);
  const [a, b] = await Promise.all([read(spec.a), read(spec.b)]);
  if (!join.current() || !a || !b) return null;
  const open: number[] = [];
  function fold(symbol: string, minutes: Bar[]) {
    const grid = feed.gridOf(symbol);
    const bars = foldBars(minutes, resolution, grid);
    const through = (minutes.at(-1)?.time ?? -Infinity) + 60_000;
    const last = bars.at(-1);
    if (last && last.time > stored && last.time === bucketStartFor(resolution, through, grid))
      open.push(last.time);
    return { symbol, bars, through, grid };
  }
  const left = fold(spec.a, a),
    right = fold(spec.b, b);
  if (!left.bars.length || !right.bars.length) {
    const missing = !left.bars.length ? left : right;
    const first = (missing === left ? right : left).bars.find((b) => b.time > stored);
    return first ? { waiting: { symbol: missing.symbol, time: first.time } } : null;
  }
  // If only one leg has started at the first missing instant, an as-of
  // join would silently skip the beginning of the requested interval.
  const start = Math.max(left.bars[0].time, right.bars[0].time);
  for (const leg of [left, right]) {
    const first = leg.bars.find((bar) => bar.time > stored && bar.time < start);
    if (first) return { waiting: { symbol: leg === left ? spec.b : spec.a, time: first.time } };
  }
  const omitted = new Set<number>();
  const build = checkedSyntheticBars(
    feed,
    spec,
    resolution,
    left.bars,
    right.bars,
    (time) => omitted.add(time),
    stored,
  );
  if (!build.bars.length && !omitted.size && !build.waiting) return null;
  return {
    waiting: build.waiting ?? null,
    gaps: build.gaps,
    omitted,
    folded: build.bars,
    coverage: [left.through, right.through],
    prices: [build.lastA, build.lastB],
    open,
  };
}

/** A tick delivered during the read may have used an old price for the
 * other leg. Correct the provisional close and its wick together, using
 * the recovered bounds. The merge functions own these new arrays. */
export function rejoinClose(merged: Bar[], recovered: Bar[], live: JoinedPrint): void {
  const last = merged.at(-1);
  if (!last || last.close === live.price) return;
  const fresh = recovered.at(-1);
  if (live.corrected && live.minute?.time === last.time && fresh && fresh.time < last.time) {
    merged[merged.length - 1] = live.minute;
    return;
  }
  const base = live.corrected && fresh?.time === last.time ? fresh : last;
  merged[merged.length - 1] = {
    ...last,
    high: Math.max(base.high, live.price),
    low: Math.min(base.low, live.price),
    close: live.price,
  };
}
