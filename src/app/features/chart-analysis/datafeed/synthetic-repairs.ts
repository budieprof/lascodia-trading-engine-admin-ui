import { syntheticBars, type SyntheticSpec } from '../compare/synthetic';
import { foldBars } from './aggregate';
import type { Bar, CandleFeedService } from './candle-feed.service';
import { isSessionResolution, resolutionMs, type TvResolution } from './resolution';

type Feed = Pick<CandleFeedService, 'minuteBarsSince' | 'gridOf'> &
  Partial<Pick<CandleFeedService, 'sessionBucket'>>;

const MAX_AGE = 7 * 24 * 60 * 60_000;
const MAX_GAPS = 4;
const ATTEMPTS = 3;

/** Per loaded series. A repair has no authority over the live leg prices,
 * completion cursor or coverage. Retain exhausted entries so a repeated
 * session tail cannot restart the budget for the same missing opening. */
export class SyntheticRepairs {
  private readonly gaps = new Map<number, number>();

  remember(times?: readonly number[]): void {
    if (!times?.length) return;
    for (const time of times.slice(-MAX_GAPS)) {
      if (!this.gaps.has(time)) this.gaps.set(time, 0);
    }
    while (this.gaps.size > MAX_GAPS) this.gaps.delete(Math.min(...this.gaps.keys()));
  }

  /** At most one extra pair per timer, newest eligible openings first. */
  next(bars: Bar[]): number | undefined {
    const floor = Date.now() - MAX_AGE;
    const choices = [...this.gaps.keys()].filter(
      (time) =>
        time >= floor && this.gaps.get(time)! < ATTEMPTS && !bars.some((bar) => bar.time === time),
    );
    return choices.sort((a, b) => this.gaps.get(a)! - this.gaps.get(b)! || b - a)[0];
  }

  async repair(
    feed: Feed,
    spec: SyntheticSpec,
    resolution: TvResolution,
    time: number,
    signal: AbortSignal,
    current: () => boolean,
  ): Promise<Bar | undefined> {
    if (!current() || !this.gaps.has(time)) return;
    this.gaps.set(time, this.gaps.get(time)! + 1);
    const read = async (leg: string) => {
      if (isSessionResolution(resolution))
        return feed.sessionBucket?.(leg, resolution, time, signal, current);
      const end = time + (resolutionMs(resolution) ?? 60_000);
      const minutes = await feed.minuteBarsSince(leg, time, signal, {
        current,
        now: end - 1,
        singlePage: true,
      });
      if (!minutes || !current()) return;
      return foldBars(
        minutes.filter((b) => b.time >= time && b.time < end),
        resolution,
        feed.gridOf(leg),
      ).find((b) => b.time === time);
    };
    const [a, b] = await Promise.all([read(spec.a), read(spec.b)]);
    if (!a || !b || !current()) return;
    // Both legs must actually be present. No carry, and the usual
    // through-zero divisor rule still applies.
    const bar = syntheticBars(spec, [a], [b]).bars[0];
    if (bar) this.gaps.set(time, ATTEMPTS);
    return bar;
  }
}
