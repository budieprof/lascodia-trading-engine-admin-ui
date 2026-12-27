import { lastCompleteBarTime, type BarGrid } from './aggregate';
import type { Bar } from './candle-feed.service';
import {
  quoteClientMs,
  tickRange,
  tickTimeMs,
  type PriceTick,
  type SecondaryTicks,
} from './live-tick';
import type { TvResolution } from './resolution';
import type { RecoverySeries } from './secondary-recovery';
import type { TradingCalendar } from './session-calendar';

interface Print {
  tick: PriceTick;
  price: number;
  received: number;
  at: number;
  high: number;
  low: number;
}

/** Lives only as long as the guarded first request. An interruption
 * pins that page's last candle before applying a price received while
 * loading. Only a catch-up may supply the continuation that reads bars. */
export class SecondaryLoad {
  private first?: Print;
  private peak?: Print;
  private trough?: Print;
  private latest?: Print;
  private live?: () => boolean;
  private resume?: (series: RecoverySeries) => void;

  constructor(
    readonly symbol: string,
    readonly resolution: TvResolution,
  ) {}

  arm(live: () => boolean, resume?: (series: RecoverySeries) => void): void {
    this.live = live;
    this.resume = resume;
  }

  /** Closed minutes come from history. Keep at most four actual prints
   * in the latest minute. A venue's extrema are trades, never its bid
   * range. Keep the first print separate for the opening wick rule. */
  observe(tick: PriceTick, price: number, received: number): void {
    const at = quoteClientMs(tick, 0, received) ?? tickTimeMs(tick, received);
    if (!(Number(tick.delayedMinutes) > 0) && tickTimeMs({ timeUtc: at }, received) !== at) return;
    const last = this.latest ?? this.first;
    if (last && at < last.at) return;
    const range = tickRange(tick, price);
    const print = {
      tick,
      price,
      received,
      at,
      high: range?.high ?? price,
      low: range?.low ?? price,
    };
    if (!this.first || Math.floor(at / 60_000) !== Math.floor(this.first.at / 60_000)) {
      this.first = print;
      this.peak = this.trough = undefined;
      this.latest = undefined;
      return;
    }
    if (!this.peak || print.high > this.peak.high) this.peak = print;
    if (!this.trough || print.low < this.trough.low) this.trough = print;
    this.latest = print;
  }

  /** Called only after the initial reader, request and selection checks. */
  accept(
    bars: Bar[],
    ticks: SecondaryTicks,
    calendar: TradingCalendar | null,
    grid?: BarGrid,
  ): Bar[] {
    const last = bars.at(-1);
    if (!last || !this.live?.()) return bars;
    ticks.pin(last, this.resolution);
    ticks.clock(last).closed = lastCompleteBarTime([last], this.resolution) ?? undefined;
    const prints = [...new Set([this.first, this.peak, this.trough, this.latest])].filter(
      (p): p is Print => !!p,
    );
    for (const print of prints.sort(
      (a, b) => a.at - b.at || Number(a === this.latest) - Number(b === this.latest),
    )) {
      bars =
        ticks.apply(
          bars,
          print.tick,
          print.price,
          print.received,
          this.resolution,
          calendar,
          grid,
          true,
        ) ?? bars;
    }
    return bars;
  }

  publish(series: () => RecoverySeries | undefined): void {
    if (!this.resume || !this.live?.()) return;
    const owner = series();
    if (owner) this.resume(owner);
  }
}
