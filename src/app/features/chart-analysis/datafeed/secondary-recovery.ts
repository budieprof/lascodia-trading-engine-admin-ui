import { signal, type WritableSignal } from '@angular/core';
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
  since: number;
}
interface Read {
  key: string;
  slots: number;
  running: boolean;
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

const MAX_READS = 2;
const RECOVERY_INTERVAL_MS = 15_000;
interface Batch {
  feed: Feed;
  live: () => boolean;
  now: () => number;
  reads: WritableSignal<Read[]>;
  timer?: ReturnType<typeof setTimeout>;
}

function held({ series, clock }: Owner): Bar[] | undefined {
  const bars = series.read();
  const last = bars?.at(-1);
  return last && series.ticks.clock(last) === clock ? bars : undefined;
}

/** Price interruptions only. Neither switching a panel nor returning from
 * Focus starts work. One request serves all owners of the same gap. */
export class SecondaryRecovery {
  private readonly batch = signal<Batch | null>(null);
  // Hiding the tab cancels work, but must not reset the rate limit.
  // Keep only series keys and deadlines, never bars or reader handles.
  private readonly nextStart = new Map<string, number>();
  private generation = 0;

  cancel(): void {
    this.generation++;
    const batch = this.batch();
    if (!batch) return;
    this.batch.set(null);
    clearTimeout(batch.timer);
    for (const read of batch.reads()) read.abort.abort();
    batch.reads.set([]);
  }

  /** In a page effect, watch both running and queued owners. */
  prune(): void {
    const batch = this.batch();
    if (!batch) return;
    if (!batch.live()) return this.cancel();
    let changed = false;
    for (const read of batch.reads()) {
      if (read.owners.some((owner) => !!held(owner))) continue;
      read.abort.abort();
      changed = true;
    }
    if (changed) this.drain(batch);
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
    const batch: Batch = { feed, live, now, reads: signal<Read[]>([]) };
    this.batch.set(batch);
    const current = () => this.batch() === batch && live();
    const enqueue = (target: RecoverySeries) => {
      const last = target.read()?.at(-1);
      if (!last) return;
      const { symbol, resolution, ticks } = target;
      const since = ticks.pin(last, resolution);
      const key = JSON.stringify([symbol, resolution]);
      const owner = { series: target, clock: ticks.clock(last), since };
      // A late first page can join a running read only if it covers
      // that owner's gap. Otherwise queue it for the next interval.
      const existing = batch
        .reads()
        .find(
          (read) =>
            read.key === key &&
            !read.abort.signal.aborted &&
            (!read.running || read.since <= since),
        );
      if (existing) {
        existing.owners.push(owner);
        return;
      }
      const read: Read = {
        key,
        slots: parseSynthetic(symbol) ? 2 : 1,
        running: false,
        symbol,
        resolution,
        since,
        owners: [owner],
        abort: new AbortController(),
      };
      batch.reads.update((reads) => [...reads, read]);
    };
    for (const target of series) {
      if (target instanceof SecondaryLoad) {
        target.arm(current, (owner) => {
          if (!current()) return;
          enqueue(owner);
          this.drain(batch);
        });
      } else enqueue(target);
    }
    this.drain(batch);
  }

  /** Collect all owners before dispatch. Use the local clock for elapsed
   * time only. The server clock still decides whether a quote is fresh. */
  private drain(batch: Batch): void {
    if (this.batch() !== batch) return;
    if (!batch.live()) return this.cancel();
    clearTimeout(batch.timer);
    const time = Date.now();
    for (const [key, deadline] of this.nextStart) {
      if (time >= deadline) this.nextStart.delete(key);
    }
    const reads = batch.reads().filter((read) => {
      if (read.abort.signal.aborted) return false;
      read.owners = read.owners.filter((owner) => held(owner));
      if (read.owners.length) return true;
      read.abort.abort();
      return false;
    });
    if (reads.length !== batch.reads().length) batch.reads.set(reads);
    const active = new Set<string>();
    let free = MAX_READS;
    for (const read of reads) {
      if (!read.running) continue;
      active.add(read.key);
      free -= read.slots;
    }
    let earliest = Infinity;
    for (const read of reads) {
      if (!free) break;
      if (read.running || active.has(read.key)) continue;
      const deadline = this.nextStart.get(read.key);
      if (deadline !== undefined) {
        earliest = Math.min(earliest, deadline);
        continue;
      }
      // A synthetic series reads both legs together. Reserve both
      // slots rather than starting half a pair or starving it.
      if (read.slots > free) break;
      free -= read.slots;
      active.add(read.key);
      read.running = true;
      read.since = Math.min(...read.owners.map((owner) => owner.since));
      this.nextStart.set(read.key, Date.now() + RECOVERY_INTERVAL_MS);
      void this.fill(batch.feed, read, batch.live, batch.now()).finally(() => this.drain(batch));
    }
    // Completion releases capacity. A single alarm covers all series
    // that could run sooner than the next completion.
    if (earliest < Infinity) {
      batch.timer = setTimeout(() => this.drain(batch), Math.max(0, earliest - Date.now()));
    }
  }

  private async fill(feed: Feed, read: Read, live: () => boolean, now: number): Promise<void> {
    const { symbol, abort } = read;
    const current = () =>
      !abort.signal.aborted && live() && read.owners.some((owner) => !!held(owner));
    try {
      const result = await recoverTail(feed, read, abort.signal, current);
      if (!current()) return;
      for (const owner of read.owners) {
        const bars = held(owner);
        if (!bars) continue;
        const { series, clock, since } = owner;
        if (result === 'quiet' || (result?.lastMinute !== undefined && result.lastMinute < since)) {
          series.land(bars);
          continue;
        }
        if (
          !result ||
          result.through < since ||
          result.through < (clock.through ?? -Infinity) ||
          (result.coverage &&
            clock.coverage &&
            result.coverage.some((end, i) => end < clock.coverage![i]))
        ) {
          series.land(bars, symbol + ' candle history may have gaps after reconnect.');
          continue;
        }
        // The shared read starts at the oldest gap. A newer owner's
        // already confirmed history must remain exactly as loaded.
        const merged = result.merge(bars, clock, now, since);
        series.ticks.recovered(merged[merged.length - 1], clock, result.through);
        // The last folded bucket can still be open, even if there has
        // been no push since the response. Never seal its partial OHLC.
        clock.since = result.resume === undefined ? undefined : Math.max(since, result.resume);
        clock.coverage = result.coverage;
        const waiting = result.waiting && result.waiting.time >= since ? result.waiting : undefined;
        if (waiting) clock.since = Math.min(waiting.time, clock.since ?? Infinity);
        series.land(merged, waiting ? 'Waiting for ' + waiting.symbol + ' candles.' : undefined);
      }
      if (result && result !== 'quiet') result.finish?.();
    } catch (error) {
      if (!current()) return;
      for (const owner of read.owners) {
        const bars = held(owner);
        if (!bars) continue;
        if (candleDenial(error)) owner.series.refused(error);
        else owner.series.land(bars, symbol + ' candle history may have gaps after reconnect.');
      }
    } finally {
      abort.abort();
    }
  }
}

interface Tail {
  through: number;
  /** A shared M1 response can be empty for just the more recent owner. */
  lastMinute?: number;
  coverage?: readonly [number, number];
  resume?: number;
  waiting?: { symbol: string; time: number };
  merge(bars: Bar[], clock: SecondaryClock, now: number, from: number): Bar[];
  finish?(): void;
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
        merge: (bars, clock, now, from) =>
          tail.merge(
            bars.filter((b) => b.time < from || !removed.has(b.time)),
            clock,
            now,
            from,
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
      merge: (bars, _clock, _now, from) =>
        mergeForming(
          bars.filter((b) => b.time < from || !removed.has(b.time)),
          result.folded,
          from - 1,
          null,
        ),
    };
  }
  const minutes = await feed.minuteBarsSince(symbol, since, signal, current);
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
    lastMinute: minutes[minutes.length - 1].time,
    resume,
    merge: (bars, clock, _now, from) => {
      const live =
        clock.at !== undefined && clock.at >= through
          ? bucketStartFor(resolution, clock.at, grid)
          : null;
      return mergeForming(bars, folded, from - 1, live);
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
  // A cached last Bar shares its clock across panes. Resolve the pending
  // print once per clock, then consume it only after every owner merged.
  const prices = new Map<SecondaryClock, SecondaryClock['pending']>();
  return {
    through: newest.forming ? newest.time : (newest.closeTime ?? newest.time + 1),
    resume: newest.time,
    merge: (bars, clock, now, from) => {
      const recent = (at: number) =>
        newest.forming && at >= now - (clock.delayMs ?? 0) - 60_000 && isCurrentPeriod(newest, at);
      const merged = mergeSessionTail(
        bars,
        tail.filter((bar) => bar.time >= from),
        clock.at !== undefined && recent(clock.at),
      );
      if (!prices.has(clock)) {
        const quote = clock.pending;
        prices.set(clock, quote && recent(quote.at) ? quote : undefined);
      }
      const pending = prices.get(clock);
      if (pending) {
        const bar = merged.find((b) => b.time === newest.time)!;
        bar.close = pending.price;
        bar.high = Math.max(bar.high, pending.range?.high ?? pending.price);
        bar.low = Math.min(bar.low, pending.range?.low ?? pending.price);
      }
      return merged;
    },
    finish: () => {
      for (const [clock, price] of prices) {
        if (price) clock.at = price.at;
        if (clock.pending && clock.pending.at < (newest.closeTime ?? newest.time))
          clock.pending = undefined;
      }
    },
  };
}
