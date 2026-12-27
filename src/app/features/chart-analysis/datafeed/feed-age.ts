import type { PriceTick } from './live-tick';

/**
 * The feed-age label on the price scale (chart live v2, item 4): how long ago the chart's symbol last had a price —
 * "0.3 s ago" — neutral while fresh, amber after {@link FEED_AGE_AMBER_MS}, red after {@link FEED_AGE_RED_MS}, and
 * "market closed" (neutral) while the market is shut, where a silent feed is expected.
 *
 * The age is the tick's own time (`timeUtc`) against the ENGINE's clock: the browser clock plus a skew learnt from the
 * push's `serverUtc` (when it left the engine), else from the HTTP `Date` header ({@link ServerClock}). Plain
 * TypeScript, no Angular: the chart host reads it from a timer outside the zone, so a tick never runs change detection.
 */
export const FEED_AGE_AMBER_MS = 3_000;
export const FEED_AGE_RED_MS = 15_000;
/** How often the label is redrawn (at most four times a second). */
export const FEED_AGE_REFRESH_MS = 250;

/** Skew samples kept: the largest (the push with the least network delay) is the estimate. */
const SKEW_SAMPLES = 16;

export type FeedAgeTone = 'fresh' | 'amber' | 'red' | 'closed' | 'waiting';

export interface FeedAgeLabel {
  text: string;
  tone: FeedAgeTone;
}

const toMs = (v: string | number | null | undefined): number | null => {
  const t = typeof v === 'number' ? v : typeof v === 'string' && v ? Date.parse(v) : Number.NaN;
  return Number.isFinite(t) ? t : null;
};

/** The last price of one symbol and the engine-clock skew, for {@link feedAgeLabel}. */
export class FeedAgeClock {
  /** When the last price happened, on the engine's clock (UTC ms); null before the first. */
  private tickAt: number | null = null;
  private behind: string | null = null;
  private readonly skews: number[] = [];

  /** A joined price can only be as fresh as its older quote. A candle seed
   * or a recovery boundary supplies no live timestamp for that leg. */
  recordPair(a: string, atA: number | undefined, b: string, atB: number | undefined): void {
    if (atA === undefined || atB === undefined) {
      this.tickAt = null;
      this.behind = atA === atB ? null : atA === undefined ? a : b;
      return;
    }
    this.tickAt = Math.min(atA, atB);
    this.behind = atA === atB ? null : atA < atB ? a : b;
  }

  get olderLeg(): string | null {
    return this.behind;
  }

  /**
   * A price of the chart's symbol arrived at `receivedMs` (browser clock). `fallbackSkewMs`: engine − browser from
   * elsewhere (the HTTP `Date` header), used when the push carries no `serverUtc`.
   */
  record(tick: PriceTick, receivedMs: number, fallbackSkewMs = 0): void {
    this.behind = null;
    const server = toMs(tick.serverUtc);
    if (server !== null) {
      // serverUtc − arrival = skew − network delay: the largest sample has the least delay in it.
      this.skews.push(server - receivedMs);
      if (this.skews.length > SKEW_SAMPLES) this.skews.shift();
    }
    const skew = this.skewMs(fallbackSkewMs);
    this.tickAt = toMs(tick.timeUtc) ?? server ?? receivedMs + skew;
  }

  /** Engine − browser clock (ms): from the pushes when there are any, else `fallbackSkewMs`. */
  skewMs(fallbackSkewMs = 0): number {
    return this.skews.length ? Math.max(...this.skews) : fallbackSkewMs;
  }

  /** Age of the last price at `nowMs` (browser clock), never negative; null before the first price. */
  ageMs(nowMs: number, fallbackSkewMs = 0): number | null {
    if (this.tickAt === null) return null;
    return Math.max(0, nowMs + this.skewMs(fallbackSkewMs) - this.tickAt);
  }

  /** A switch of symbol: the previous symbol's price says nothing about this one (the skew stays). */
  reset(): void {
    this.tickAt = null;
    this.behind = null;
  }
}

/** "0.3 s ago", "12 s ago", "4 min ago", "2 h ago". */
export function feedAgeText(ageMs: number): string {
  const s = ageMs / 1000;
  if (s < 10) return `${s.toFixed(1)} s ago`;
  if (s < 60) return `${Math.floor(s)} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

/**
 * The label for a feed `ageMs` old (null: no price yet — no label). While the market is closed the label says so,
 * in the neutral style, instead of turning red.
 */
export function feedAgeLabel(ageMs: number | null, marketClosed: boolean): FeedAgeLabel | null {
  if (marketClosed) return { text: 'market closed', tone: 'closed' };
  if (ageMs === null) return null;
  const tone: FeedAgeTone =
    ageMs >= FEED_AGE_RED_MS ? 'red' : ageMs >= FEED_AGE_AMBER_MS ? 'amber' : 'fresh';
  return { text: feedAgeText(ageMs), tone };
}

/** The label's colours (opaque: the library paints a primitive's axis label as given). */
export function feedAgeColors(tone: FeedAgeTone, dark: boolean): { back: string; text: string } {
  switch (tone) {
    case 'amber':
      return { back: '#f59e0b', text: '#131722' };
    case 'red':
      return { back: '#ef4444', text: '#ffffff' };
    default:
      return dark ? { back: '#2a2e39', text: '#b2b5be' } : { back: '#e0e3eb', text: '#434651' };
  }
}
