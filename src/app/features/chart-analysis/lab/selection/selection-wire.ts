/**
 * P2-A · the ONE place that maps a chart selection to and from the engine (E7, P2-PLAN §1.4 / §6.1; settled on engine
 * feat/chart-lab-routes).
 *
 * - `GET questions/{id}` serves `chartSelection` (null when none): read it, digest recomputed.
 * - `POST questions` takes an optional `chartSelection`. An older engine silently drops unknown members, so the body
 *   depends on the detected write path (`selection-engine.ts`):
 *   - `structured`: `chartSelection` + the plain decision (no machine line);
 *   - `text` (older or unknown engine): the strict machine line appended to the decision.
 *   Neither sends a client `chart-selection:` identity key (the new engine adds it itself and refuses one with `-11`).
 */
import type { CreateQuestionRequest } from '@features/research-studio/intelligence/types/ri.types';

import { CHART_SELECTION_SCHEMA, type ChartSelection } from '../chart-lab.contracts';
import { digestVerifies, parseSelectionLine, sortedIds, validSelection } from './selection';

/** How the selection is written with a new question. */
export type WritePath = 'structured' | 'text';

/** E7 `ChartSelectionDto` (times ISO-8601 UTC, ms precision). */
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

/** The engine stores the selection document up to 4 KB. */
export const SELECTION_DOC_MAX = 4096;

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
    digest: r['digest'],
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

/** Size of the stored selection document (the engine's 4 KB bound). */
export function selectionDocBytes(s: ChartSelection): number {
  return new TextEncoder().encode(JSON.stringify(toWire(s))).length;
}

/**
 * The selection a question carries: the structured field when served non-null (E7), else the verified line in its
 * decision. A served but unverifiable structured field is not replaced by the text: it carries none.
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

/** The POST body (`CreateResearchQuestionCommand`), plus `chartSelection` on the structured path only. */
export function questionBody(
  base: CreateQuestionRequest,
  s: ChartSelection,
  path: WritePath,
): CreateQuestionRequest & { chartSelection?: ChartSelectionWire } {
  return path === 'structured' ? { ...base, chartSelection: toWire(s) } : base;
}
