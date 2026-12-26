import type { Bar } from '../candle-feed.service';
import { isSessionResolution, resolutionMs, type TvResolution } from '../resolution';
import { tradingMsBetween, type TradingCalendar } from '../session-calendar';

/**
 * Missing intervals in the loaded bars (roadmap C26): stretches where the symbol's session says it traded but no bar
 * is there. A weekend, a holiday, an early close or a daily break the engine reported (C1 `closures`) is a closure, not
 * a gap. Read only from the bars on hand and the session the engine sent with them (`TradingCalendar`). Pure.
 *
 * - Stored grid (1m … 1h): a bar slot is the fixed width after the previous bar's open. A gap is the trading time
 *   between the previous bar's end and the next bar's open, counted in whole bars.
 * - Session grid (2h … 1M): the engine lays the bars out and gives each its close. Any trading time between one bar's
 *   close and the next bar's open is a missing bar or more.
 * - Without the session, a break in the bars cannot be told from a closure. Breaks are then counted as
 *   `unexplained`, never as gaps.
 *
 * An MT5 symbol has no bar for a minute with no tick, so a quiet minute is a 1-bar gap on 1m. The caller words a
 * short gap as such ({@link SHORT_GAP_BARS}).
 *
 * Bar Replay: pass `headMs` and nothing after the head is read (no look-ahead).
 */

/** Gaps of at most this many bars are "short": on an MT5 feed, usually minutes without a tick. */
export const SHORT_GAP_BARS = 2;
/** Gaps kept for the details list, newest first. */
export const LISTED_GAPS = 5;
/** Trading time under this between two bars is rounding at a period's edge, not a gap. */
const SLACK_MS = 1_000;

export interface MissingInterval {
  /** Where the missing stretch begins and ends, UTC ms, [from, to). */
  fromMs: number;
  toMs: number;
  /** Whole bars missing (at least 1). */
  bars: number;
}

export interface MissingIntervalsResult {
  /** False without a session: breaks were counted, not judged (see {@link unexplained}). */
  judged: boolean;
  /** Gaps found, of every size. */
  count: number;
  /** Gaps longer than {@link SHORT_GAP_BARS}. */
  longCount: number;
  /** Bars missing across every gap. */
  missingBars: number;
  /** The longest gap, in bars; 0 without gaps. */
  longestBars: number;
  /** The newest {@link LISTED_GAPS} gaps, newest first. */
  recent: MissingInterval[];
  /** Without a session: breaks in the bars of a bar width or more (closures and gaps alike). */
  unexplained: number;
  /** Bars scanned (closed bars at or before the head). */
  scanned: number;
}

export interface MissingIntervalsInput {
  bars: readonly Bar[];
  resolution: TvResolution;
  /** The symbol's session as the engine reported it; null: not known. */
  calendar: Pick<TradingCalendar, 'sessionAt' | 'dayOf' | 'isTradingDay' | 'periodsOf'> | null;
  /** Bar Replay's head (UTC ms): bars opening after it are not read. Null/absent: live. */
  headMs?: number | null;
  /** True when the newest bar is the period still forming (it is left out: it has no successor yet). */
  lastForming?: boolean;
  /**
   * A known daily maintenance break the engine's session does not report (e.g. CME metals 17:00–18:00 New York while
   * the engine sends a 24h `1700-1700` session): its time is not counted as missing. Null/absent: none.
   */
  dailyBreak?: DailyBreak | null;
}

/** A break every day at the same wall-clock time in a time zone, minutes after midnight, [start, end). */
export interface DailyBreak {
  zone: string;
  startMinute: number;
  endMinute: number;
}

/** CME metals (XAU, XAG, XPT, XPD): the Globex daily maintenance break 17:00–18:00 New York (also Sunday's 17:00 open hour). */
export const METALS_DAILY_BREAK: DailyBreak = Object.freeze({
  zone: 'America/New_York',
  startMinute: 17 * 60,
  endMinute: 18 * 60,
});

/** The known daily break for a symbol, or null. Metals only for now (engine session spec gap: 1700-1700). */
export function knownDailyBreakFor(symbol: string | null | undefined): DailyBreak | null {
  return /^(XAU|XAG|XPT|XPD)/i.test((symbol ?? '').trim()) ? METALS_DAILY_BREAK : null;
}

const DAY_MS = 86_400_000;

/** UTC offset (ms) of a time zone at an instant. */
function zoneOffsetMs(zone: string, atMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(atMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(atMs / 1000) * 1000;
}

/** How much of [fromMs, toMs) falls inside the daily break. */
export function dailyBreakOverlapMs(b: DailyBreak, fromMs: number, toMs: number): number {
  if (!(toMs > fromMs)) return 0;
  let total = 0;
  // Each local day around the interval: its break as UTC instants (offset taken at that day's local noon).
  for (let day = Math.floor(fromMs / DAY_MS) - 1; day * DAY_MS <= toMs + DAY_MS; day++) {
    const noon = day * DAY_MS + 12 * 3_600_000;
    const offset = zoneOffsetMs(b.zone, noon);
    const start = day * DAY_MS + b.startMinute * 60_000 - offset;
    const end = day * DAY_MS + b.endMinute * 60_000 - offset;
    total += Math.max(0, Math.min(end, toMs) - Math.max(start, fromMs));
  }
  return total;
}

const EMPTY: MissingIntervalsResult = {
  judged: true,
  count: 0,
  longCount: 0,
  missingBars: 0,
  longestBars: 0,
  recent: [],
  unexplained: 0,
  scanned: 0,
};

/** The bars up to the replay head (inclusive), without the forming one. */
function scannedBars(input: MissingIntervalsInput): readonly Bar[] {
  let end = input.bars.length;
  const head = input.headMs;
  if (head != null && Number.isFinite(head)) {
    while (end > 0 && input.bars[end - 1].time > head) end--;
  } else if (input.lastForming && end > 0) {
    end--;
  }
  return end === input.bars.length ? input.bars : input.bars.slice(0, end);
}

/** The missing intervals of {@link MissingIntervalsInput}. */
export function missingIntervals(input: MissingIntervalsInput): MissingIntervalsResult {
  const bars = scannedBars(input);
  const width = resolutionMs(input.resolution);
  if (bars.length < 2 || width === null || !(width > 0)) return { ...EMPTY, scanned: bars.length };
  const session = isSessionResolution(input.resolution);
  const cal = input.calendar;
  const gaps: MissingInterval[] = [];
  let unexplained = 0;
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1];
    const cur = bars[i];
    const prevEnd =
      session && prev.closeTime !== undefined && Number.isFinite(prev.closeTime)
        ? prev.closeTime
        : prev.time + width;
    if (!(cur.time > prevEnd)) continue;
    if (!cal) {
      if (cur.time - prevEnd >= width) unexplained++;
      continue;
    }
    const breakMs = input.dailyBreak ? dailyBreakOverlapMs(input.dailyBreak, prevEnd, cur.time) : 0;
    const trading = Math.max(0, tradingMsBetween(cal, prevEnd, cur.time) - breakMs);
    if (trading < SLACK_MS) continue;
    const missing = session ? Math.max(1, Math.ceil(trading / width)) : Math.floor(trading / width);
    if (missing < 1) continue;
    gaps.push({ fromMs: prevEnd, toMs: cur.time, bars: missing });
  }
  if (!cal) return { ...EMPTY, judged: false, unexplained, scanned: bars.length };
  let missingBars = 0;
  let longestBars = 0;
  let longCount = 0;
  for (const g of gaps) {
    missingBars += g.bars;
    longestBars = Math.max(longestBars, g.bars);
    if (g.bars > SHORT_GAP_BARS) longCount++;
  }
  return {
    judged: true,
    count: gaps.length,
    longCount,
    missingBars,
    longestBars,
    recent: gaps.slice(-LISTED_GAPS).reverse(),
    unexplained: 0,
    scanned: bars.length,
  };
}

/**
 * {@link missingIntervals} remembered while the CLOSED bars are the same: a live tick changes only the forming bar,
 * so the page's `computed` re-reads the bars on every tick without rescanning them. Identity is the first bar, the
 * scanned count, the last scanned bar's open, the calendar, the resolution and the head.
 */
export class MissingIntervalsMemo {
  private key: string | null = null;
  private calendar: MissingIntervalsInput['calendar'] = null;
  private result: MissingIntervalsResult = EMPTY;

  read(input: MissingIntervalsInput): MissingIntervalsResult {
    const bars = scannedBars(input);
    const brk = input.dailyBreak;
    const key = `${input.resolution}|${bars.length}|${bars[0]?.time ?? ''}|${bars.at(-1)?.time ?? ''}|${input.headMs ?? ''}|${brk ? `${brk.zone}:${brk.startMinute}-${brk.endMinute}` : ''}`;
    if (key === this.key && input.calendar === this.calendar) return this.result;
    this.key = key;
    this.calendar = input.calendar;
    this.result = missingIntervals(input);
    return this.result;
  }
}
