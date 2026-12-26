/**
 * P2-A · the chart selection model (plan `docs/chart-impl/P2-PLAN.md` §4 P2-A, §6.1). Pure apart from WebCrypto.
 *
 * A selection is what the operator pointed at, never a conclusion. It is development data: the window has been seen,
 * so it can never be a confirmation window. Until engine E7 serves a structured field, a selection is kept in an RI
 * question's decision text as one strict line, `chart-selection/1 {canonical JSON}`, whose digest is re-verified on
 * every read.
 */
import {
  CHART_SELECTION_SCHEMA,
  type ChartLabPort,
  type ChartSelection,
} from '../chart-lab.contracts';

/** The label every selection carries (P2-PLAN rule 10). */
export const DEVELOPMENT_LABEL =
  'Development data — this window has been seen; it can never be a confirmation window';

export const NOTE_MAX = 1000;
export const STRATEGY_IDS_MAX = 20;
/** Engine E7 limits (`ChartSelectionDto` validator). */
export const SYMBOL_MAX = 20;
export const PRICE_MAX = 10_000_000;
export const WINDOW_MAX_DAYS = 3700;
/** The engine allows the cut up to one minute ahead of its clock. */
export const CUT_SLACK_MS = 60_000;
export const TIMEFRAMES = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'] as const;

export interface SelectionInput {
  fromMs: number;
  toMs: number;
  priceLow?: number | null;
  priceHigh?: number | null;
  note?: string | null;
}

/** A selection before its digest is known (the digest is async: WebCrypto). */
export type SelectionDraft = Omit<ChartSelection, 'digest'>;

export type BuildResult = { ok: true; draft: SelectionDraft } | { ok: false; problem: string };

/** UTC text of an instant, with the zone written: `2025-11-24 16:00 UTC`. */
export function utcText(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

const finite = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** Ascending, unique, positive integer ids (the digest's order). */
export function sortedIds(ids: readonly number[]): number[] {
  return [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
}

/**
 * The selection the operator asked for, or the worded refusal. The cut is the replay head while replaying, else now:
 * a window may not reach past it.
 */
export function buildSelection(
  port: Pick<ChartLabPort, 'symbol' | 'timeframe' | 'replayHeadMs' | 'isolatedStrategyIds'>,
  input: SelectionInput,
  nowMs: number,
): BuildResult {
  const symbol = port.symbol().trim().toUpperCase();
  const timeframe = port.timeframe().trim().toUpperCase();
  const cutoff = port.replayHeadMs() ?? nowMs;
  if (!symbol) return { ok: false, problem: 'No symbol is on the chart.' };
  if (symbol.length > SYMBOL_MAX)
    return {
      ok: false,
      problem: `The symbol ${symbol} is ${symbol.length} characters; a selection carries at most ${SYMBOL_MAX}.`,
    };
  if (!(TIMEFRAMES as readonly string[]).includes(timeframe))
    return {
      ok: false,
      problem:
        'This resolution has no laboratory timeframe: switch to M1, M5, M15, H1, H4 or D1 to select a window.',
    };
  const { fromMs, toMs } = input;
  if (!finite(fromMs) || !finite(toMs))
    return { ok: false, problem: 'Pick both the start and the end of the window.' };
  if (fromMs >= toMs) return { ok: false, problem: 'The start must be before the end.' };
  if (toMs - fromMs > WINDOW_MAX_DAYS * 86_400_000)
    return { ok: false, problem: `The window is longer than ${WINDOW_MAX_DAYS} days.` };
  if (cutoff > nowMs + CUT_SLACK_MS)
    return {
      ok: false,
      problem: `The information cut (${utcText(cutoff)}) is in the future: a selection's clock may not be ahead of now.`,
    };
  if (toMs > cutoff)
    return {
      ok: false,
      problem: `The window ends after the information cut (${utcText(cutoff)}): nothing after it may be selected.`,
    };
  const low = input.priceLow ?? null;
  const high = input.priceHigh ?? null;
  if ((low === null) !== (high === null))
    return { ok: false, problem: 'A price band needs both a low and a high price.' };
  if (low !== null && high !== null && (!finite(low) || !finite(high) || low >= high))
    return { ok: false, problem: 'The price band needs a low below its high.' };
  if (low !== null && high !== null && (low <= 0 || high > PRICE_MAX))
    return {
      ok: false,
      problem: `Band prices must be above 0 and at most ${PRICE_MAX.toLocaleString('en-GB')}.`,
    };
  const note = (input.note ?? '').trim();
  if (note.length > NOTE_MAX)
    return { ok: false, problem: `The note is ${note.length} characters; at most ${NOTE_MAX}.` };
  const strategyIds = sortedIds(port.isolatedStrategyIds());
  if (strategyIds.length > STRATEGY_IDS_MAX)
    return {
      ok: false,
      problem: `${strategyIds.length} strategies are isolated; a selection carries at most ${STRATEGY_IDS_MAX}.`,
    };
  return {
    ok: true,
    draft: {
      schema: CHART_SELECTION_SCHEMA,
      symbol,
      timeframe,
      fromMs: Math.round(fromMs),
      toMs: Math.round(toMs),
      priceLow: low,
      priceHigh: high,
      clockCutoffMs: Math.round(cutoff),
      strategyIds,
      note: note || null,
      capturedAtMs: Math.round(nowMs),
    },
  };
}

/** The exact string the digest hashes (same rule as the engine's E7 brief). Empty fields are ''. */
export function digestInput(s: Omit<SelectionDraft, 'note' | 'capturedAtMs'>): string {
  const price = (v: number | null) => (v === null ? '' : String(Math.round(v * 1e8)));
  return [
    CHART_SELECTION_SCHEMA,
    s.symbol,
    s.timeframe,
    String(s.fromMs),
    String(s.toMs),
    price(s.priceLow),
    price(s.priceHigh),
    String(s.clockCutoffMs),
    sortedIds(s.strategyIds).join(','),
  ].join('|');
}

/** First 16 lower-case hex characters of SHA-256 over `text`. */
export async function sha256Hex16(text: string): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

export function selectionDigest(s: Omit<SelectionDraft, 'note' | 'capturedAtMs'>): Promise<string> {
  return sha256Hex16(digestInput(s));
}

export async function withDigest(draft: SelectionDraft): Promise<ChartSelection> {
  return { ...draft, digest: await selectionDigest(draft) };
}

/** Field order of the canonical JSON (fixed: the line is compared byte for byte on read). */
const KEYS = [
  'schema',
  'symbol',
  'timeframe',
  'fromMs',
  'toMs',
  'priceLow',
  'priceHigh',
  'clockCutoffMs',
  'strategyIds',
  'note',
  'capturedAtMs',
  'digest',
] as const;

export function canonicalJson(s: ChartSelection): string {
  const o: Record<string, unknown> = {};
  for (const k of KEYS) o[k] = k === 'strategyIds' ? sortedIds(s.strategyIds) : s[k];
  return JSON.stringify(o);
}

/** The machine-readable line kept in the question's decision until E7: `chart-selection/1 {…}`. */
export function selectionLine(s: ChartSelection): string {
  return `${CHART_SELECTION_SCHEMA} ${canonicalJson(s)}`;
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isNumOrNull = (v: unknown): v is number | null => v === null || finite(v as number);

/** The structural check shared by the text line and the structured field. Null when anything is off. */
export function validSelection(o: unknown): ChartSelection | null {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const r = o as Record<string, unknown>;
  if (r['schema'] !== CHART_SELECTION_SCHEMA) return null;
  if (typeof r['symbol'] !== 'string' || !r['symbol'] || r['symbol'] !== r['symbol'].toUpperCase())
    return null;
  if ((r['symbol'] as string).length > SYMBOL_MAX) return null;
  if (typeof r['timeframe'] !== 'string' || !r['timeframe']) return null;
  if (!isInt(r['fromMs']) || !isInt(r['toMs']) || !isInt(r['clockCutoffMs'])) return null;
  if (r['fromMs'] >= r['toMs'] || r['toMs'] > r['clockCutoffMs']) return null;
  if (!isNumOrNull(r['priceLow']) || !isNumOrNull(r['priceHigh'])) return null;
  if ((r['priceLow'] === null) !== (r['priceHigh'] === null)) return null;
  if (r['priceLow'] !== null && (r['priceLow'] as number) >= (r['priceHigh'] as number))
    return null;
  const ids = r['strategyIds'];
  if (!Array.isArray(ids) || !ids.every((n) => Number.isInteger(n) && n > 0)) return null;
  if (r['note'] !== null && typeof r['note'] !== 'string') return null;
  if (!isInt(r['capturedAtMs'])) return null;
  if (typeof r['digest'] !== 'string' || !/^[0-9a-f]{16}$/.test(r['digest'])) return null;
  return {
    schema: CHART_SELECTION_SCHEMA,
    symbol: r['symbol'],
    timeframe: r['timeframe'],
    fromMs: r['fromMs'],
    toMs: r['toMs'],
    priceLow: r['priceLow'] as number | null,
    priceHigh: r['priceHigh'] as number | null,
    clockCutoffMs: r['clockCutoffMs'],
    strategyIds: sortedIds(ids as number[]),
    note: r['note'] as string | null,
    capturedAtMs: r['capturedAtMs'],
    digest: r['digest'],
  };
}

/** True when the selection's digest is the one its own fields hash to. */
export async function digestVerifies(s: ChartSelection): Promise<boolean> {
  return (await selectionDigest(s)) === s.digest;
}

/**
 * The selection kept in `text` (a question's decision), or null. Strict: exactly one line starting with the schema,
 * canonical JSON byte for byte, every field valid, and the digest re-verified. Anything else carries no selection.
 */
export async function parseSelectionLine(
  text: string | null | undefined,
): Promise<ChartSelection | null> {
  if (!text) return null;
  const lines = text.split(/\r?\n/).filter((l) => l.startsWith(CHART_SELECTION_SCHEMA + ' '));
  if (lines.length !== 1) return null;
  const json = lines[0].slice(CHART_SELECTION_SCHEMA.length + 1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const sel = validSelection(parsed);
  if (!sel || canonicalJson(sel) !== json) return null;
  return (await digestVerifies(sel)) ? sel : null;
}
