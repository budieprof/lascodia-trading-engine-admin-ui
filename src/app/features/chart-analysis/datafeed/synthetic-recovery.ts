import { syntheticBars, type SyntheticBuild, type SyntheticSpec } from '../compare/synthetic';
import { bucketStartFor, foldBars, type BarGrid } from './aggregate';
import type { Bar, CandleFeedService, SessionBar } from './candle-feed.service';
import type { TvResolution } from './resolution';
import { TradingCalendar } from './session-calendar';

/** Exclusive end of each leg's confirmed coverage. On a forming session
 * bar only the opening instant is known. */
export type LegCoverage = readonly [number, number];

export interface RecoveredLegs {
  coverage: LegCoverage;
  prices: readonly [number | null, number | null];
  /** Explicitly invalid ratios, distinct from missing market data. */
  omitted: ReadonlySet<number>;
}

export interface JoinedPrint {
  price: number;
  at: number;
  corrected: boolean;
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
  const { bars, waiting, lastA, lastB } = checkedSyntheticBars(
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
): SyntheticBuild {
  const legs = [spec.a, spec.b].map((symbol) => {
    const grid = feed.gridOf(symbol);
    const session = feed.sessionOf(symbol);
    const calendar =
      grid.kind === 'session' ? grid.calendar : session ? new TradingCalendar(session) : null;
    return { symbol, grid, calendar };
  });
  let waiting: MissingLeg | undefined;
  if (!a.length && b.length) waiting = { symbol: spec.a, time: b[0].time };
  if (!b.length && a.length) waiting = { symbol: spec.b, time: a[0].time };
  const behind = [false, false];
  const build = syntheticBars(spec, a, b, onDrop, (row) => {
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
    if (calendar && !calendar.periodAt(row.time)) return true;
    waiting ??= { symbol, time: row.time };
    if (previous === (i === 0 ? a : b).at(-1)) behind[i] = true;
    return false;
  });
  if (waiting) build.waiting = waiting;
  if (behind[0]) build.lastA = null;
  if (behind[1]) build.lastB = null;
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

/** Fold each instrument before joining. Folding a spread of M1 candles
 * would lose the bounds when the legs' extrema occurred at different times. */
export async function syntheticMinuteTail(
  feed: MinuteFeed,
  spec: SyntheticSpec,
  resolution: TvResolution,
  stored: number,
  signal: AbortSignal,
  current: () => boolean,
): Promise<
  | ({ folded: Bar[]; open: number[]; waiting: MissingLeg | null } & RecoveredLegs)
  | { waiting: MissingLeg }
  | null
> {
  const join = { current, now: Date.now() };
  const read = (symbol: string) => feed.minuteBarsSince(symbol, stored + 1, signal, join);
  const [a, b] = await Promise.all([read(spec.a), read(spec.b)]);
  if (!current() || !a || !b) return null;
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
  // A carry on the other venue's grid is legitimate when this venue
  // has a covering bar (e.g. :00 versus :30) or was closed. Silence
  // alone never confirms a close, even if a later bucket has arrived.
  const missing = new Map<number, string>();
  function check(leg: typeof left, other: typeof right) {
    const starts = new Set(leg.bars.map((bar) => bar.time));
    const session = feed.sessionOf(leg.symbol);
    const calendar =
      leg.grid.kind === 'session'
        ? leg.grid.calendar
        : session
          ? new TradingCalendar(session)
          : null;
    for (const { time } of other.bars) {
      if (time <= stored || starts.has(time)) continue;
      const own = bucketStartFor(resolution, time, leg.grid);
      if (own !== null && starts.has(own)) continue;
      if (calendar && !calendar.periodAt(time)) continue;
      missing.set(time, leg.symbol);
    }
  }
  check(left, right);
  check(right, left);
  let waiting: MissingLeg | null = null;
  for (const [time, symbol] of missing)
    if (!waiting || time < waiting.time) waiting = { symbol, time };
  const omitted = new Set<number>();
  const folded = syntheticBars(spec, left.bars, right.bars, (time) => {
    if (time > stored && !missing.has(time)) omitted.add(time);
  }).bars.filter((bar) => bar.time > stored && !missing.has(bar.time));
  if (!folded.length && !omitted.size && !waiting) return null;
  return {
    waiting,
    omitted,
    folded,
    coverage: [left.through, right.through],
    prices: [
      missing.get(right.bars.at(-1)!.time) === left.symbol ? null : left.bars.at(-1)!.close,
      missing.get(left.bars.at(-1)!.time) === right.symbol ? null : right.bars.at(-1)!.close,
    ],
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
  const base = live.corrected && fresh?.time === last.time ? fresh : last;
  merged[merged.length - 1] = {
    ...last,
    high: Math.max(base.high, live.price),
    low: Math.min(base.low, live.price),
    close: live.price,
  };
}
