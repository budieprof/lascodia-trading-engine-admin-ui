/**
 * P2-A · the ONE place that maps a chart selection to and from the engine (E7, P2-PLAN §1.4 / §6.1).
 *
 * E7 (a structured `chartSelection` on an RI question) is being built; until the settled DTO lands the console keeps
 * the selection in the decision text (`selectionLine`). This file:
 *  - reads a structured `chartSelection` when `GET questions/{id}` serves a non-null one (feature detection), in the
 *    brief's shape `{ schema, symbol, timeframe, fromUtc, toUtc, priceLow, priceHigh, clockCutoffUtc, strategyIds,
 *    note, digest }`, digest re-verified;
 *  - otherwise reads the verified text line from `decision`;
 *  - builds the POST body. `chartSelection` is NOT sent yet (`SEND_STRUCTURED = false`): the lead switches it on when
 *    the settled DTO arrives. Adjust `fromWire` / `toWire` here only.
 */
import type { CreateQuestionRequest } from '@features/research-studio/intelligence/types/ri.types';

import { CHART_SELECTION_SCHEMA, type ChartSelection } from '../chart-lab.contracts';
import { digestVerifies, parseSelectionLine, sortedIds, validSelection } from './selection';

/** Off until the lead confirms the engine's E7 DTO; the text line is the only write path meanwhile. */
export const SEND_STRUCTURED = false;

/** E7 `ChartSelectionDto` as briefed (times are ISO-8601 UTC). */
export interface ChartSelectionWire {
  schema: string;
  symbol: string;
  timeframe: string;
  fromUtc: string;
  toUtc: string;
  priceLow: number | null;
  priceHigh: number | null;
  clockCutoffUtc: string;
  strategyIds: number[];
  note: string | null;
  digest: string;
}

/** Where a reopened selection came from (worded in the UI). */
export type SelectionSource = 'structured' | 'text';

export interface StoredSelection {
  selection: ChartSelection;
  source: SelectionSource;
}

const ms = (v: unknown): number | null => {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/** A structured `chartSelection` as a selection, or null when it is absent, malformed or its digest fails. */
export async function fromWire(w: unknown): Promise<ChartSelection | null> {
  if (!w || typeof w !== 'object') return null;
  const r = w as Record<string, unknown>;
  const fromMs = ms(r['fromUtc']);
  const toMs = ms(r['toUtc']);
  const cutoff = ms(r['clockCutoffUtc']);
  if (fromMs === null || toMs === null || cutoff === null) return null;
  const sel = validSelection({
    schema: r['schema'],
    symbol: r['symbol'],
    timeframe: r['timeframe'],
    fromMs,
    toMs,
    priceLow: r['priceLow'] ?? null,
    priceHigh: r['priceHigh'] ?? null,
    clockCutoffMs: cutoff,
    strategyIds: Array.isArray(r['strategyIds']) ? r['strategyIds'] : [],
    note: typeof r['note'] === 'string' ? r['note'] : null,
    // The DTO has no capture time: the clock is the closest the record says.
    capturedAtMs: cutoff,
    digest: typeof r['digest'] === 'string' ? r['digest'].toLowerCase() : r['digest'],
  });
  if (!sel) return null;
  return (await digestVerifies(sel)) ? sel : null;
}

export function toWire(s: ChartSelection): ChartSelectionWire {
  const iso = (v: number) => new Date(v).toISOString();
  return {
    schema: CHART_SELECTION_SCHEMA,
    symbol: s.symbol,
    timeframe: s.timeframe,
    fromUtc: iso(s.fromMs),
    toUtc: iso(s.toMs),
    priceLow: s.priceLow,
    priceHigh: s.priceHigh,
    clockCutoffUtc: iso(s.clockCutoffMs),
    strategyIds: sortedIds(s.strategyIds),
    note: s.note,
    digest: s.digest,
  };
}

/**
 * The selection a question carries: the structured field when served non-null (E7), else the verified line in its
 * decision. A served but unverifiable structured field is not silently replaced by the text: it carries none.
 */
export async function selectionOfQuestion(q: {
  decision?: string | null;
  chartSelection?: unknown;
}): Promise<StoredSelection | null> {
  if (q.chartSelection !== undefined && q.chartSelection !== null) {
    const s = await fromWire(q.chartSelection);
    return s ? { selection: s, source: 'structured' } : null;
  }
  const s = await parseSelectionLine(q.decision ?? null);
  return s ? { selection: s, source: 'text' } : null;
}

/** The POST body (`CreateResearchQuestionCommand`), plus `chartSelection` only once switched on. */
export function questionBody(
  base: CreateQuestionRequest,
  s: ChartSelection,
): CreateQuestionRequest & { chartSelection?: ChartSelectionWire } {
  return SEND_STRUCTURED ? { ...base, chartSelection: toWire(s) } : base;
}
