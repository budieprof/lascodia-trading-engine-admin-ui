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
import { MinutePrints, type CandlePrint } from './minute-prints';
import type { RecoverySeries } from './secondary-recovery';
import type { TradingCalendar } from './session-calendar';

interface Print extends CandlePrint {
  tick: PriceTick;
  received: number;
}

/** Lives only as long as the guarded first request. An interruption
 * pins that page's last candle before applying a price received while
 * loading. Only a catch-up may supply the continuation that reads bars. */
export class SecondaryLoad {
  private readonly prints = new MinutePrints<Print>();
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
    this.prints.observe({ tick, price, received, at, range: tickRange(tick, price) });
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
    for (const print of this.prints.ordered()) {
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
