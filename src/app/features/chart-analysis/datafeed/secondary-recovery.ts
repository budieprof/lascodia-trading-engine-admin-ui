import { signal } from '@angular/core';
import { parseSynthetic } from '../compare/synthetic';
import { bucketStartFor, foldBars, mergeForming } from './aggregate';
import { candleDenial } from './candle-access';
import type { Bar, CandleFeedService, SessionBar } from './candle-feed.service';
import type { SecondaryClock, SecondaryTicks } from './live-tick';
import { SecondaryLoad } from './secondary-load';
import { isSessionResolution, resolutionMs, type TvResolution } from './resolution';
import { isCurrentPeriod, MAX_CHART_BARS, mergeSessionTail } from './session-bars';
import { syntheticMinuteTail, syntheticSessionTail } from './synthetic-recovery';

/** Resolve the owner again after every await. The same series can move
 * between the visible layout and Focus while a price read is running. */
export interface RecoverySeries {
  symbol: string;
  resolution: TvResolution;
  ticks: SecondaryTicks;
  read(): Bar[] | undefined;
  land(bars: Bar[], issue?: string): void;
  refused(error: unknown): void;
}

interface Owner {
  series: RecoverySeries;
  clock: SecondaryClock;
}
interface Read {
  symbol: string;
  resolution: TvResolution;
  since: number;
  owners: Owner[];
  abort: AbortController;
}

type Feed = Pick<
  CandleFeedService,
  'minuteBarsSince' | 'sessionTail' | 'gridOf' | 'sessionOf' | 'getBars'
>;

function held({ series, clock }: Owner): Bar[] | undefined {
  const bars = series.read();
  const last = bars?.at(-1);
  return last && series.ticks.clock(last) === clock ? bars : undefined;
}

/** Price interruptions only. Neither switching a panel nor returning from
 * Focus starts work. One request serves all owners of the same gap. */
export class SecondaryRecovery {
  private readonly jobs = signal(new Map<AbortController, () => boolean>());
  private readonly waiting = signal<(() => boolean) | null>(null);
  private generation = 0;

  cancel(): void {
    this.generation++;
    this.waiting.set(null);
    const jobs = this.jobs();
    if (!jobs.size) return;
    this.jobs.set(new Map());
    for (const abort of jobs.keys()) abort.abort();
  }

  /** In a page effect, observe only the lifetimes of outstanding reads. */
  prune(): void {
    const live = this.waiting();
    if (live && !live()) this.cancel();
    for (const [abort, current] of this.jobs()) {
      if (!current()) abort.abort();
    }
  }

  interrupt(series: (RecoverySeries | SecondaryLoad)[]): void {
    this.cancel();
    const generation = this.generation;
    for (const target of series) {
      if (target instanceof SecondaryLoad) {
        target.arm(() => generation === this.generation);
        continue;
      }
      const last = target.read()?.at(-1);
      if (last) target.ticks.pin(last, target.resolution);
    }
  }

  recover(
    feed: Feed,
    series: (RecoverySeries | SecondaryLoad)[],
    live: () => boolean,
    now: () => number,
  ): void {
    this.cancel();
    if (!live()) return;
    const generation = this.generation;
    const current = () => generation === this.generation && live();
    const reads = new Map<string, Read>();
    const start = (target: RecoverySeries) => {
      if (!current()) return;
      const last = target.read()?.at(-1);
      if (!last) return;
      const { symbol, resolution, ticks } = target;
      const since = ticks.pin(last, resolution);
      const key = JSON.stringify([symbol, resolution, since]);
      const owner = { series: target, clock: ticks.clock(last) };
      const running = reads.get(key);
      if (running && !running.abort.signal.aborted) {
        running.owners.push(owner);
        return;
      }
      const read: Read = {
        symbol,
        resolution,
        since,
        owners: [owner],
        abort: new AbortController(),
      };
      reads.set(key, read);
      void this.fill(feed, read, current, now()).finally(() => {
        if (reads.get(key) === read) reads.delete(key);
      });
    };
    for (const target of series) {
      if (target instanceof SecondaryLoad) {
        this.waiting.set(live);
        target.arm(current, start);
      } else start(target);
    }
  }

  private async fill(feed: Feed, read: Read, live: () => boolean, now: number): Promise<void> {
    const { symbol, owners, abort } = read;
    const current = () => !abort.signal.aborted && live() && owners.some((owner) => !!held(owner));
    this.jobs.update((jobs) => new Map(jobs).set(abort, current));
    try {
      const result = await recoverTail(feed, read, abort.signal, current);
      if (!current()) return;
      for (const owner of owners) {
        const bars = held(owner);
        if (!bars) continue;
        const { series, clock } = owner;
        if (result === 'quiet') {
          series.land(bars);
          continue;
        }
        if (
          !result ||
          result.through < (clock.through ?? -Infinity) ||
          (result.coverage &&
            clock.coverage &&
            result.coverage.some((end, i) => end < clock.coverage![i]))
        ) {
          series.land(bars, symbol + ' candle history may have gaps after reconnect.');
          continue;
        }
        const merged = result.merge(bars, clock, now);
        series.ticks.recovered(merged[merged.length - 1], clock, result.through);
        // The last folded bucket can still be open, even if there has
        // been no push since the response. Never seal its partial OHLC.
        clock.since = result.resume;
        clock.coverage = result.coverage;
        if (result.waiting) clock.since = Math.min(result.waiting.time, clock.since ?? Infinity);
        series.land(
          merged,
          result.waiting ? 'Waiting for ' + result.waiting.symbol + ' candles.' : undefined,
        );
      }
    } catch (error) {
      if (!current()) return;
      for (const owner of owners) {
        const bars = held(owner);
        if (!bars) continue;
        if (candleDenial(error)) owner.series.refused(error);
        else owner.series.land(bars, symbol + ' candle history may have gaps after reconnect.');
      }
    } finally {
      abort.abort();
      this.jobs.update((jobs) => {
        if (!jobs.has(abort)) return jobs;
        const next = new Map(jobs);
        next.delete(abort);
        return next;
      });
    }
  }
}

interface Tail {
  through: number;
  coverage?: readonly [number, number];
  resume?: number;
  waiting?: { symbol: string; time: number };
  merge(bars: Bar[], clock: SecondaryClock, now: number): Bar[];
}

async function recoverTail(
  feed: Feed,
  { symbol, resolution, since }: Read,
  signal: AbortSignal,
  current: () => boolean,
): Promise<Tail | 'quiet' | null> {
  const pair = parseSynthetic(symbol);
  if (isSessionResolution(resolution)) {
    if (pair) {
      const result = await syntheticSessionTail(
        {
          sessionTail: (leg) => sessions(feed, leg, resolution, since, signal, current),
          sessionOf: (leg) => feed.sessionOf(leg),
          gridOf: (leg) => feed.gridOf(leg),
        },
        pair,
        resolution,
        since,
        signal,
        current,
      );
      if (!result || !('bars' in result)) return null;
      const tail = sessionRecovery(result.bars, since);
      if (!tail) return null;
      const removed = new Set([...result.omitted, ...(result.gaps ?? [])]);
      return {
        ...tail,
        coverage: result.coverage,
        waiting: result.waiting,
        merge: (bars, clock, now) =>
          tail.merge(
            bars.filter((b) => !removed.has(b.time)),
            clock,
            now,
          ),
      };
    }
    const bars = await sessions(feed, symbol, resolution, since, signal, current);
    return bars && sessionRecovery(bars, since);
  }
  if (pair) {
    const result = await syntheticMinuteTail(feed, pair, resolution, since - 1, signal, current);
    if (!result || !('folded' in result) || !result.folded.length) return null;
    const removed = new Set([...result.omitted, ...(result.gaps ?? [])]);
    return {
      through: Math.max(...result.coverage),
      coverage: result.coverage,
      resume: result.open.length ? Math.min(...result.open) : undefined,
      waiting: result.waiting ?? undefined,
      merge: (bars) =>
        mergeForming(
          bars.filter((b) => !removed.has(b.time)),
          result.folded,
          since - 1,
          null,
        ),
    };
  }
  const minutes = await feed.minuteBarsSince(symbol, since, signal);
  if (!current() || !minutes) return null;
  if (!minutes.length) return 'quiet';
  const grid = feed.gridOf(symbol);
  const folded = foldBars(minutes, resolution, grid, true);
  const through = minutes[minutes.length - 1].time + 60_000;
  const last = folded.at(-1);
  const resume =
    !last || last.time < since
      ? since
      : through < last.time + (resolutionMs(resolution) ?? 0)
        ? last.time
        : last.time + 1;
  return {
    through,
    resume,
    merge: (bars, clock) => {
      const live =
        clock.at !== undefined && clock.at >= through
          ? bucketStartFor(resolution, clock.at, grid)
          : null;
      return mergeForming(bars, folded, since - 1, live);
    },
  };
}

/** A long interruption can exceed a chart-bars page. Walk backwards
 * with one common closed opening per page. A stalled or inconsistent
 * overlap leaves the held prices intact for the next recovery. */
async function sessions(
  feed: Feed,
  symbol: string,
  resolution: TvResolution,
  since: number,
  signal: AbortSignal,
  current: () => boolean,
): Promise<SessionBar[] | null> {
  const tail = await feed.sessionTail(symbol, resolution, since, signal, current);
  if (!current() || !tail?.length) return null;
  const pages = [tail];
  let edge = tail[0];
  while (edge.time > since) {
    if (edge.forming) return null;
    const { bars } = await feed.getBars(
      symbol,
      resolution,
      0,
      edge.time,
      MAX_CHART_BARS,
      signal,
      current,
    );
    const overlap = bars.at(-1);
    if (
      !current() ||
      bars.length < 2 ||
      bars[0].time >= edge.time ||
      overlap?.time !== edge.time ||
      overlap.open !== edge.open ||
      overlap.close !== edge.close ||
      overlap.low !== edge.low ||
      overlap.high !== edge.high ||
      overlap.closeTime !== edge.closeTime ||
      overlap.volume !== edge.volume
    )
      return null;
    const page = bars.slice(0, -1).map((bar) => ({ ...bar, forming: false }));
    pages.push(page);
    edge = page[0];
  }
  const all = pages.length === 1 ? tail : pages.reverse().flat();
  if (
    all.some(
      (bar, i) =>
        !Number.isFinite(bar.time) ||
        (i > 0 && bar.time <= all[i - 1].time) ||
        (bar.forming && i !== all.length - 1),
    )
  )
    return null;
  return all;
}

/** Only the engine can establish a session boundary. Never infer a
 * missing open from a nominal interval or attach a push across a break. */
function sessionRecovery(tail: SessionBar[], since: number): Tail | null {
  const newest = tail.at(-1);
  if (!newest || tail[0].time > since || newest.time < since) return null;
  return {
    through: newest.forming ? newest.time : (newest.closeTime ?? newest.time + 1),
    resume: newest.time,
    merge: (bars, clock, now) => {
      const recent = (at: number) =>
        newest.forming && at >= now - (clock.delayMs ?? 0) - 60_000 && isCurrentPeriod(newest, at);
      const merged = mergeSessionTail(bars, tail, clock.at !== undefined && recent(clock.at));
      const pending = clock.pending;
      if (pending && recent(pending.at)) {
        const bar = merged.find((b) => b.time === newest.time)!;
        bar.close = pending.price;
        bar.high = Math.max(bar.high, pending.range?.high ?? pending.price);
        bar.low = Math.min(bar.low, pending.range?.low ?? pending.price);
        clock.at = pending.at;
      }
      if (pending && pending.at < (newest.closeTime ?? newest.time)) clock.pending = undefined;
      return merged;
    },
  };
}
