import { syntheticBars, type SyntheticSpec } from '../compare/synthetic';
import { bucketStartFor, foldBars, type BarGrid } from './aggregate';
import type { Bar, CandleFeedService, SessionBar } from './candle-feed.service';
import type { TvResolution } from './resolution';

/** Exclusive end of each leg's confirmed coverage. On a forming session
 * bar only the opening instant is known. */
export type LegCoverage = readonly [number, number];

export interface RecoveredLegs {
  coverage: LegCoverage;
  prices: readonly [number, number];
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
  feed: Pick<CandleFeedService, 'sessionTail'>,
  spec: SyntheticSpec,
  resolution: TvResolution,
  since: number,
  signal: AbortSignal,
  current: () => boolean,
): Promise<({ bars: SessionBar[] } & RecoveredLegs) | null> {
  const read = (leg: string) => feed.sessionTail(leg, resolution, since, signal, current);
  const [a, b] = await Promise.all([read(spec.a), read(spec.b)]);
  // Both reads must reach the held bar. Otherwise a missing predecessor
  // would silently lose every bar before the later leg's first result.
  if (!current() || !a?.length || !b?.length || a[0].time > since || b[0].time > since) return null;
  const newest = Math.max(a[a.length - 1].time, b[b.length - 1].time);
  if (newest < since) return null;
  const omitted = new Set<number>();
  const { bars } = syntheticBars(spec, a, b, (time) => omitted.add(time));
  const forming = [a.at(-1), b.at(-1)].some((last) => last?.forming && last.time === newest);
  return {
    omitted,
    bars: bars.map((bar) => ({ ...bar, forming: forming && bar.time === newest })),
    coverage: [sessionThrough(a[a.length - 1]), sessionThrough(b[b.length - 1])],
    prices: [a[a.length - 1].close, b[b.length - 1].close],
  };
}

type MinuteFeed = Pick<CandleFeedService, 'minuteBarsSince' | 'gridOf'>;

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
): Promise<({ folded: Bar[]; open: number[] } & RecoveredLegs) | null> {
  const join = { current, now: Date.now() };
  const read = (symbol: string) => feed.minuteBarsSince(symbol, stored + 1, signal, join);
  const [a, b] = await Promise.all([read(spec.a), read(spec.b)]);
  if (!current() || !a?.length || !b?.length) return null;
  const open: number[] = [];
  function fold(symbol: string, minutes: Bar[]) {
    const grid = feed.gridOf(symbol);
    const bars = foldBars(minutes, resolution, grid);
    const through = minutes[minutes.length - 1].time + 60_000;
    const last = bars.at(-1);
    if (last && last.time > stored && last.time === bucketStartFor(resolution, through, grid))
      open.push(last.time);
    return { bars, through };
  }
  const left = fold(spec.a, a),
    right = fold(spec.b, b);
  if (!left.bars.length || !right.bars.length) return null;
  // If only one leg has started at the first missing instant, an as-of
  // join would silently skip the beginning of the requested interval.
  const start = Math.max(left.bars[0].time, right.bars[0].time);
  if ([left, right].some((leg) => leg.bars.some((bar) => bar.time > stored && bar.time < start)))
    return null;
  const omitted = new Set<number>();
  const folded = syntheticBars(spec, left.bars, right.bars, (time) => {
    if (time > stored) omitted.add(time);
  }).bars.filter((bar) => bar.time > stored);
  if (!folded.length && !omitted.size) return null;
  return {
    omitted,
    folded,
    coverage: [left.through, right.through],
    prices: [left.bars[left.bars.length - 1].close, right.bars[right.bars.length - 1].close],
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
