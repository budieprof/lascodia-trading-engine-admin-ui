import { resolveTimezone } from '../../workspace/layout-store.service';
import { volumeLabel, type ChartSource, type VolumeKind } from '../chart-facts';
import { feedAgeLabel, feedAgeText, FEED_AGE_AMBER_MS, FEED_AGE_RED_MS } from '../feed-age';
import { exactStepDecimals, quantityWord, type InstrumentFacts } from '../instrument-facts';
import { nextChangeText, type MarketView } from '../market-status';
import type { SessionSpec } from '../session-calendar';
import { SHORT_GAP_BARS, type MissingIntervalsResult } from './missing-intervals';

/**
 * A chart's data quality in one model (roadmap C26): the feed, the market session, the quote's age, missing intervals,
 * the time zone, stale or backfilled bars, price precision and quantity units, what the time axis means on the chart
 * type, and which scripts cannot be drawn on it. Pure: the page builds the inputs from what it already holds (the
 * feed's C1 facts, `marketView`, the `FeedAgeClock`, the instrument facts) and the chip shows the result.
 *
 * Every row has words for every state. An unknown is "unknown" or "not reported", never a blank, a 0 or a colour
 * alone (NFR-CH07). The words reuse the console's: "not entitled", "Delayed n min", "On fallback", "Feed stale",
 * the CME legend's "(futures, basis-adjusted)" and the scripts' "Not available on Renko charts".
 *
 * This model reads; it changes no bar, price, quantity or time (NFR-CH02).
 */

export type QualityTone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral' | 'unknown';

export type QualityRowId =
  | 'feed'
  | 'session'
  | 'quote'
  | 'gaps'
  | 'bars'
  | 'timezone'
  | 'precision'
  | 'quantity'
  | 'volume'
  | 'timeaxis'
  | 'scripts';

export interface QualityRow {
  id: QualityRowId;
  /** The row's name in the details: "Feed", "Session", … */
  label: string;
  /** What it says, always words. */
  value: string;
  tone: QualityTone;
  /** A sentence explaining the state; null when the value says it all. */
  detail: string | null;
  /** The chip's text when this row is the worst one. */
  short: string;
  /** Listed facts (the newest gaps). */
  items?: string[];
}

export type QuoteState = 'live' | 'closed' | 'replay';

/** Both the details and the fast axis clock use the quote row's policy.
 * Other warnings (gaps, precision, etc.) never make a fresh price stale. */
export function qualityAgeLabel(ageMs: number | null, state: QuoteState, olderLeg?: string | null) {
  if (state === 'replay') return null;
  const label = feedAgeLabel(ageMs, state === 'closed');
  if (!olderLeg || state === 'closed' || label?.tone === 'fresh') return label;
  if (!label) return { tone: 'waiting' as const, text: 'Waiting for ' + olderLeg };
  return { ...label, text: olderLeg + ' ' + label.text };
}

export interface DataQuality {
  readonly quoteState?: QuoteState;
  symbol: string;
  rows: QualityRow[];
  /** The chip's tone: the worst row's (`ok` when nothing needs a look). */
  tone: QualityTone;
  /** "Data OK", "Feed stale +1", "Data: 2 unknown". */
  chipText: string;
  /** Rows in `warn` or `bad`. */
  issues: number;
  /** Rows in `unknown`. */
  unknowns: number;
  /** The chip's accessible name. */
  ariaLabel: string;
}

/** The instrument facts the model reads. */
export type QualityFacts = Pick<
  InstrumentFacts,
  | 'origin'
  | 'resolving'
  | 'precision'
  | 'tickSize'
  | 'distanceLabel'
  | 'quantityUnit'
  | 'quantityStep'
  | 'minQuantity'
  | 'maxQuantity'
  | 'instrument'
>;

export interface DataQualityInputs {
  symbol: string;
  /** The chart's interval, as the menu names it ("1 hour"); falls back to the resolution. */
  intervalLabel?: string | null;
  resolution: string;
  /** C1 source: the object, null (the engine sent none), undefined (no chart-bars answer yet). */
  source: ChartSource | null | undefined;
  /** A CME source's legend ("CME 6E 6EZ6 (futures, basis-adjusted)", `cmeSpotLabel`), when the chart draws one. */
  cmeLabel?: string | null;
  /** The newest live tick's `sourceId`. */
  liveSourceId?: string | null;
  /** The engine's live-price fallback state for the symbol; null/absent: not known to the chart. */
  onFallback?: boolean | null;
  /** A delayed-only licence's delay (the hub's `delayed`, `md/history`'s note), minutes. */
  delayedMinutes?: number | null;
  /** The entitlement refusal's sentence (`entitlementRefusalMessage`), when a read was refused. */
  notEntitled?: string | null;
  /** `marketView(…)`; null: not built yet. */
  market: MarketView | null;
  /** `FeedAgeClock.ageMs(now, skew)`: null before the first live price. */
  feedAgeMs: number | null;
  olderLeg?: string | null;
  /** In Bar Replay the live quote is not the chart's subject. */
  replay?: boolean;
  /** `missingIntervals(…)`; null: not scanned. */
  gaps: MissingIntervalsResult | null;
  /** Bars after the newest stored one: rebuilt from 1-minute bars and live prices until stored. */
  formingBars?: number;
  /**
   * Bars the engine marked backfilled or repaired in the loaded window. The engine does not send this today (engine
   * gap): absent/undefined says so in words.
   */
  backfilledBars?: number | null;
  /** The chart's time-zone choice (`'UTC'`, `'browser'`, an IANA id) and its menu label. */
  chartTimezone: string;
  chartTimezoneLabel?: string | null;
  /** The session the engine reported with the bars; null: not reported. */
  session: SessionSpec | null;
  facts: QualityFacts | null;
  /** C1 `volumeKind`; the base asset for crypto. */
  volumeKind?: VolumeKind | null;
  baseAsset?: string | null;
  /** The chart type (`ChartStyle`). */
  style: string;
  /** Scripts placed on this chart. */
  scriptsOnChart?: number;
  nowMs: number;
}

const SEVERITY: Record<QualityTone, number> = {
  ok: 0,
  neutral: 1,
  info: 2,
  unknown: 3,
  warn: 4,
  bad: 5,
};

/** The glyph shown with a tone: colour is never the only signal. */
export const TONE_GLYPH: Record<QualityTone, string> = {
  ok: '●',
  warn: '▲',
  bad: '■',
  info: '◆',
  neutral: '○',
  unknown: '?',
};

/** The tone word a screen reader hears after the text. */
export const TONE_WORD: Record<QualityTone, string> = {
  ok: 'fine',
  warn: 'attention',
  bad: 'problem',
  info: 'note',
  neutral: 'neutral',
  unknown: 'unknown',
};

/** Chart types built from price movement, with their names. */
const PRICE_BASED: Readonly<Record<string, string>> = {
  renko: 'Renko',
  kagi: 'Kagi',
  pnf: 'Point & Figure',
  'line-break': 'Line break',
  range: 'Range',
};

/** The name of a price-based chart type, or null for a time-based one. */
export function priceBasedName(style: string): string | null {
  return PRICE_BASED[style] ?? null;
}

/** `ms` as "2026-12-24 14:05" on `timezone` (a chart time-zone choice). */
export function formatInZone(ms: number, timezone: string): string {
  if (!Number.isFinite(ms)) return 'unknown time';
  let zone = 'UTC';
  try {
    zone = resolveTimezone(timezone) || 'UTC';
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(ms);
    const p = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
    return `${p('year')}-${p('month')}-${p('day')} ${p('hour')}:${p('minute')}`;
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function feedRow(i: DataQualityInputs): QualityRow {
  const base = { id: 'feed' as const, label: 'Feed' };
  if (i.notEntitled)
    return {
      ...base,
      value: 'Not entitled',
      tone: 'bad',
      detail: i.notEntitled,
      short: 'Not entitled',
    };
  const notes: string[] = [];
  const pending = i.source === undefined;
  const name = i.source?.label || i.cmeLabel;
  let tone: QualityTone = name ? 'ok' : 'unknown';
  let short = name || 'Feed unknown';
  let value = name || (pending ? 'Not known yet' : 'Not reported by the engine');
  if (!i.source)
    notes.push(
      pending
        ? 'The engine has not answered with the bars yet, so the candle source is not known.'
        : 'The bars came without their candle source.',
    );
  // A spot chart can also show a mapped futures layer. Keep its candle source.
  if (i.cmeLabel && i.source) notes.push(`Order flow · ${i.cmeLabel}.`);
  const delay = i.replay ? null : i.delayedMinutes;
  if (typeof delay === 'number' && Number.isFinite(delay) && delay > 0) {
    value += ` · Delayed ${delay} min`;
    tone = 'warn';
    short = `Delayed ${delay} min`;
    notes.push('A delayed-only licence: prices arrive late on purpose.');
  }
  if (!i.replay && i.onFallback === true) {
    value += ' · On fallback';
    tone = 'warn';
    short = 'On fallback';
    notes.push('Live prices come from a secondary source while the designated one is late.');
  } else if (!i.replay && i.onFallback == null) {
    notes.push('Whether live prices are on a fallback source is not known on the chart.');
  }
  const live = (i.liveSourceId ?? '').trim();
  if (!i.replay && live && live !== i.source?.id) notes.push(`Live prices from ${live}.`);
  return { ...base, value, tone, detail: notes.join(' ') || null, short };
}

function sessionRow(i: DataQualityInputs): QualityRow {
  const base = { id: 'session' as const, label: 'Session' };
  const m = i.market;
  if (!m)
    return {
      ...base,
      value: 'Market status unknown',
      tone: 'unknown',
      detail: null,
      short: 'Session unknown',
    };
  const next = nextChangeText(m, i.nowMs);
  const tone: QualityTone =
    m.kind === 'unknown'
      ? 'unknown'
      : m.kind === 'stale' || m.kind === 'outside'
        ? 'warn'
        : m.tone === 'open'
          ? 'ok'
          : 'neutral';
  return {
    ...base,
    value: next ? `${m.label} · ${next}` : m.label,
    tone,
    detail: m.title || null,
    short: m.label,
  };
}

function quoteRow(i: DataQualityInputs, state: QuoteState): QualityRow {
  const base = { id: 'quote' as const, label: 'Quote age' };
  if (state === 'replay')
    return {
      ...base,
      value: 'Bar Replay: live prices not shown',
      tone: 'neutral',
      detail: 'The chart shows history up to the replay head; the live quote is not part of it.',
      short: 'Replay',
    };
  const closed = state === 'closed';
  const label = qualityAgeLabel(i.feedAgeMs, state, i.olderLeg);
  const rule = `Amber after ${FEED_AGE_AMBER_MS / 1000} s, red after ${FEED_AGE_RED_MS / 1000} s, on the engine's clock.`;
  if (i.feedAgeMs === null)
    return closed
      ? {
          ...base,
          value: 'No live price · market closed',
          tone: 'neutral',
          detail: 'A closed market sends no prices.',
          short: 'No live price',
        }
      : {
          ...base,
          value: label?.text ?? 'No live price since the chart opened',
          tone: 'unknown',
          detail: rule,
          short: label?.text ?? 'No live price',
        };
  const text = feedAgeText(i.feedAgeMs);
  if (closed)
    return {
      ...base,
      value: `Last price ${text} · market closed`,
      tone: 'neutral',
      detail: 'A closed market sends no prices, so the age is expected to grow.',
      short: `Quote ${text}`,
    };
  const tone: QualityTone = label?.tone === 'red' ? 'bad' : label?.tone === 'amber' ? 'warn' : 'ok';
  if (i.olderLeg && label && tone !== 'ok')
    return { ...base, value: label.text, tone, detail: rule, short: label.text };
  return { ...base, value: `Last price ${text}`, tone, detail: rule, short: `Quote ${text}` };
}

function gapsRow(i: DataQualityInputs): QualityRow {
  const base = { id: 'gaps' as const, label: 'Missing intervals' };
  const g = i.gaps;
  if (!g)
    return {
      ...base,
      value: 'Not checked yet',
      tone: 'unknown',
      detail: null,
      short: 'Gaps unknown',
    };
  if (!g.judged)
    return g.unexplained === 0
      ? {
          ...base,
          value: `None in ${plural(g.scanned, 'loaded bar')}`,
          tone: 'ok',
          detail: null,
          short: 'No gaps',
        }
      : {
          ...base,
          value: `${plural(g.unexplained, 'break')} in the bars, cause unknown`,
          tone: 'unknown',
          detail:
            'The engine has not reported the session for this symbol, so a break cannot be told from a closure.',
          short: 'Gaps unknown',
        };
  const closures =
    'Weekends, holidays, early closes and breaks the engine reported are closures, not gaps.';
  if (g.count === 0)
    return {
      ...base,
      value: `None in ${plural(g.scanned, 'loaded bar')}`,
      tone: 'ok',
      detail: closures,
      short: 'No gaps',
    };
  const items = g.recent.map(
    (r) =>
      `${formatInZone(r.fromMs, i.chartTimezone)} → ${formatInZone(r.toMs, i.chartTimezone)} · ${plural(r.bars, 'bar')} missing`,
  );
  if (g.longCount === 0)
    return {
      ...base,
      value: `${plural(g.count, 'short gap')} (${SHORT_GAP_BARS} bars or fewer)`,
      tone: 'neutral',
      detail: `On an MT5 feed a minute without a tick has no bar. ${closures}`,
      short: plural(g.count, 'short gap'),
      items,
    };
  return {
    ...base,
    value: `${plural(g.count, 'gap')} · ${plural(g.missingBars, 'bar')} missing · longest ${plural(g.longestBars, 'bar')}`,
    tone: 'warn',
    detail: `Trading time with no bar in the loaded history. ${closures}`,
    short: plural(g.count, 'gap'),
    items,
  };
}

function barsRow(i: DataQualityInputs): QualityRow {
  const base = { id: 'bars' as const, label: 'Stale or backfilled' };
  const parts: string[] = [];
  const notes: string[] = [];
  let tone: QualityTone = 'ok';
  const forming = i.formingBars ?? 0;
  if (forming > 1) {
    parts.push(`newest ${forming} bars still forming`);
    notes.push(
      'Bars after the newest stored one are rebuilt from 1-minute bars and live prices until the engine stores them.',
    );
    tone = 'info';
  } else if (forming === 1) {
    parts.push('newest bar still forming');
  }
  const b = i.backfilledBars;
  if (typeof b === 'number' && b > 0) {
    parts.push(`${plural(b, 'bar')} backfilled`);
    notes.push('The engine filled these bars in after the fact (a backfill or a repair).');
    tone = 'info';
  } else if (b == null) {
    notes.push('The engine does not mark which stored bars were backfilled or repaired.');
  }
  const stale = i.market?.kind === 'stale';
  // The Session row carries the warning; this row says it too, without counting it twice.
  if (stale) {
    parts.unshift('feed stale');
    notes.unshift('Nothing new has arrived while the market is open (see Session).');
    if (tone === 'ok') tone = 'info';
  }
  const value = parts.length
    ? `Stored bars · ${parts.join(' · ')}`
    : b === 0
      ? 'Stored bars, none backfilled'
      : 'Stored bars';
  return {
    ...base,
    value: value[0].toUpperCase() + value.slice(1),
    tone,
    detail: notes.join(' ') || null,
    short: stale
      ? 'Feed stale'
      : parts[0]
        ? parts[0][0].toUpperCase() + parts[0].slice(1)
        : 'Stored',
  };
}

function timezoneRow(i: DataQualityInputs): QualityRow {
  const axis = i.chartTimezoneLabel || i.chartTimezone || 'UTC';
  const base = { id: 'timezone' as const, label: 'Time zone' };
  if (!i.session)
    return {
      ...base,
      value: `Axis ${axis} · session time zone not reported`,
      tone: 'unknown',
      detail: 'Day-based studies count UTC days until the engine reports the session.',
      short: 'Session zone unknown',
    };
  const zone = i.session.timeZone || 'Etc/UTC';
  const axisZone = resolveTimezone(i.chartTimezone || 'UTC');
  const same = axisZone === zone || (/utc$/i.test(axisZone) && /utc$/i.test(zone));
  return {
    ...base,
    value: `Axis ${axis} · session ${zone} (${i.session.session})`,
    tone: 'ok',
    detail: same
      ? null
      : `Trading days follow ${zone}; on a ${axis} axis their start moves when either zone changes for daylight saving.`,
    short: `Axis ${axis}`,
  };
}

function precisionRow(i: DataQualityInputs): QualityRow {
  const base = { id: 'precision' as const, label: 'Price precision' };
  const f = i.facts;
  if (!f || f.resolving)
    return {
      ...base,
      value: 'Resolving instrument…',
      tone: 'unknown',
      detail: 'Prices are shown at the precision the bars carry until the instrument is known.',
      short: 'Precision unknown',
    };
  const tick = f.tickSize.toFixed(Math.min(12, exactStepDecimals(f.tickSize)));
  if (f.origin === 'guess')
    return {
      ...base,
      value: `${plural(f.precision, 'decimal')} (guessed from the symbol)`,
      tone: 'warn',
      detail:
        'No catalogue or broker row for this symbol: the precision is read from the bars, and money and sizing are unknown.',
      short: 'Precision guessed',
    };
  return {
    ...base,
    value: `${plural(f.precision, 'decimal')} · tick ${tick} · distances in ${f.distanceLabel}`,
    tone: 'ok',
    detail:
      f.origin === 'catalogue'
        ? "From the instrument catalogue (the venue's specification)."
        : "From the MT5 broker's symbol row.",
    short: plural(f.precision, 'decimal'),
  };
}

function quantityRow(i: DataQualityInputs): QualityRow {
  const base = { id: 'quantity' as const, label: 'Quantity unit' };
  const f = i.facts;
  if (!f || f.resolving || f.quantityStep == null)
    return {
      ...base,
      value: f && !f.resolving ? `${quantityWord(f)}, step unknown` : 'Not known yet',
      tone: 'unknown',
      detail:
        'The order-size step is not known for this instrument: sizing is refused rather than guessed.',
      short: 'Units unknown',
    };
  const step = f.quantityStep.toFixed(Math.min(12, exactStepDecimals(f.quantityStep)));
  const range =
    f.minQuantity != null && f.maxQuantity != null
      ? ` · ${f.minQuantity} to ${f.maxQuantity}`
      : f.minQuantity != null
        ? ` · from ${f.minQuantity}`
        : '';
  return {
    ...base,
    value: `${quantityWord(f)} · step ${step}${range}`,
    tone: 'ok',
    detail: null,
    short: quantityWord(f),
  };
}

function volumeRow(i: DataQualityInputs): QualityRow {
  const text = volumeLabel(i.volumeKind ?? null, i.baseAsset);
  const known = !!i.volumeKind;
  return {
    id: 'volume',
    label: 'Volume',
    value: text[0].toUpperCase() + text.slice(1),
    tone: known ? 'ok' : 'unknown',
    detail:
      i.volumeKind === 'tick'
        ? 'MT5 tick volume counts price changes, not traded size.'
        : known
          ? null
          : 'The engine has not said what the volume counts.',
    short: known ? text : 'Volume unit unknown',
  };
}

function timeAxisRow(i: DataQualityInputs): QualityRow {
  const base = { id: 'timeaxis' as const, label: 'Time axis' };
  const name = priceBasedName(i.style);
  if (name)
    return {
      ...base,
      value: `${name}: times are indicative`,
      tone: 'info',
      detail:
        `${name} is built from price movement, not time: a quiet hour may make no brick and a fast one several. ` +
        'Bricks made from one bar are placed a second apart, so the axis keeps their order but does not date them.',
      short: `${name} times`,
    };
  if (i.style === 'heikin-ashi')
    return {
      ...base,
      value: 'Heikin-Ashi: averaged prices, real times',
      tone: 'info',
      detail:
        "Each candle's open, high, low and close are averaged from the real bars; they are not traded prices.",
      short: 'Averaged prices',
    };
  return {
    ...base,
    value: `Time-based · one bar per ${i.intervalLabel || i.resolution}`,
    tone: 'ok',
    detail: null,
    short: 'Time-based',
  };
}

function scriptsRow(i: DataQualityInputs): QualityRow | null {
  const n = i.scriptsOnChart ?? 0;
  if (n <= 0) return null;
  const base = { id: 'scripts' as const, label: 'Scripts' };
  const name = priceBasedName(i.style);
  if (name)
    return {
      ...base,
      value: `${plural(n, 'script')} not drawn`,
      tone: 'warn',
      detail: `Not available on ${name} charts: scripts run on time bars, and the chart's bricks are not those bars.`,
      short: 'Scripts not drawn',
    };
  if (i.style === 'heikin-ashi')
    return {
      ...base,
      value: `${plural(n, 'script')} on the Heikin-Ashi bars`,
      tone: 'info',
      detail: 'Scripts compute on the Heikin-Ashi bars the chart draws, not on the traded OHLC.',
      short: 'Scripts on Heikin-Ashi',
    };
  return {
    ...base,
    value: `${plural(n, 'script')} on the standard bars`,
    tone: 'ok',
    detail: null,
    short: 'Scripts',
  };
}

/** The data quality of one chart. */
export function dataQuality(i: DataQualityInputs): DataQuality {
  const quoteState: QuoteState = i.replay
    ? 'replay'
    : i.market && i.market.kind !== 'unknown' && i.market.tone === 'closed'
      ? 'closed'
      : 'live';
  const rows: QualityRow[] = [
    feedRow(i),
    sessionRow(i),
    quoteRow(i, quoteState),
    gapsRow(i),
    barsRow(i),
    timezoneRow(i),
    precisionRow(i),
    quantityRow(i),
    volumeRow(i),
    timeAxisRow(i),
  ];
  const scripts = scriptsRow(i);
  if (scripts) rows.push(scripts);
  return { ...summarise(i.symbol, rows), quoteState };
}

/** The chip's tone and words over `rows`: the worst row first. */
export function summarise(symbol: string, rows: QualityRow[]): DataQuality {
  let worst: QualityRow | null = null;
  let issues = 0;
  let unknowns = 0;
  for (const r of rows) {
    if (r.tone === 'warn' || r.tone === 'bad') issues++;
    if (r.tone === 'unknown') unknowns++;
    if (!worst || SEVERITY[r.tone] > SEVERITY[worst.tone]) worst = r;
  }
  let tone: QualityTone = 'ok';
  let chipText = 'Data OK';
  if (issues > 0 && worst) {
    tone = worst.tone;
    chipText = issues > 1 ? `${worst.short} +${issues - 1}` : worst.short;
  } else if (unknowns > 0) {
    tone = 'unknown';
    chipText = `Data: ${unknowns} unknown`;
  }
  const sym = (symbol || 'this chart').toUpperCase();
  return {
    symbol: sym,
    rows,
    tone,
    chipText,
    issues,
    unknowns,
    ariaLabel: `Data quality of ${sym}: ${chipText} (${TONE_WORD[tone]}). Show details`,
  };
}
