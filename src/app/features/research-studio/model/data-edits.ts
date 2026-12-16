/**
 * W3 document edits (engine `Core/StudyDocumentW34.cs`): the asserted source identity, declared context series,
 * point-in-time side inputs, the cost model and evaluation cost scenarios. Every function takes the study TEXT and
 * returns the new text, touching only the span it changes (`json-source.ts`): comments, layout and every other node
 * stay byte for byte. The checks mirror the engine's validator so a form can refuse an impossible value first; the
 * engine stays the validator (its diagnostics come back through `validate`).
 */
import {
  appendJsonItem,
  nodeAt,
  nodeValue,
  parseJsonSource,
  removeJsonValue,
  setJsonValue,
  type JsonPath,
} from './json-source';
import { TIMEFRAMES } from './study-schema';

export const MAX_CONTEXT_SERIES = 6;
export const MAX_SIDE_INPUTS = 8;
export const MAX_COST_SCENARIOS = 8;
export const SIDE_INPUT_KINDS = ['economic', 'orderBook', 'tickFlow', 'cryptoDerivatives'] as const;
export const ECONOMIC_VALUES = ['actual', 'forecast', 'previous', 'surprise'] as const;
export const FINANCING_MODES = ['engineSwap', 'explicit', 'perpFunding'] as const;
export const SPREAD_SOURCES = ['constant', 'recorded'] as const;
export const AVAILABILITY_RULES = ['eventTime', 'recordedTime'] as const;
export const PRICE_BASES = ['bid', 'trade'] as const;
export const ASSET_CLASSES = [
  'FxMajor',
  'FxMinor',
  'FxExotic',
  'Index',
  'Commodity',
  'Crypto',
  'Unknown',
  'Future',
  'Equity',
  'Etf',
] as const;
export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

/** The engine's refusal of a revised economic print (quoted to the person who picks it). */
export const REVISION_REFUSAL =
  'Only "asReleased" is supported: a later revision has no recorded availability time, so an as-traded study cannot use it.';

/** The value at `path` of the (lenient) study text, or undefined when absent or unparseable. */
export function docValue(text: string, path: JsonPath): unknown {
  const p = parseJsonSource(text);
  if (!p.root) return undefined;
  const n = nodeAt(p.root, path);
  return n ? nodeValue(n) : undefined;
}

/** The study text parses (edits are refused on a syntax error: the person fixes it in the source editor first). */
export function docParses(text: string): boolean {
  const p = parseJsonSource(text);
  return !!p.root && !p.error;
}

function asArray(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    : [];
}

/** `StudyW34Validation.IsIdentifier`: 1–40 chars, letter/underscore first, then letters, digits, `_`, `-`. */
export function isStudyIdentifier(s: unknown): s is string {
  return typeof s === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/.test(s);
}

export function isCurrencyCode(s: unknown): boolean {
  return typeof s === 'string' && /^[A-Z]{3}$/.test(s);
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ── Generic list helpers ───────────────────────────────────────────────────────────────────────────────

/** Sets (or with `undefined`/`null`/'' removes) one field of a list item. Empty lists are removed whole. */
export function setItemField(
  text: string,
  listPath: JsonPath,
  index: number,
  key: string,
  value: unknown,
): string {
  const path = [...listPath, index, key];
  if (value === undefined || value === null || value === '') return removeJsonValue(text, path);
  return setJsonValue(text, path, value);
}

export function addItem(text: string, listPath: JsonPath, value: Record<string, unknown>): string {
  return appendJsonItem(text, listPath, value);
}

/** Removes a list item; removing the last one removes the list (the engine refuses an empty list). */
export function removeItem(text: string, listPath: JsonPath, index: number): string {
  const list = docValue(text, listPath);
  if (Array.isArray(list) && list.length <= 1) return removeJsonValue(text, listPath);
  return removeJsonValue(text, [...listPath, index]);
}

/** A fresh unique id `base`, `base2`, … not in `taken`. */
export function freshId(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base}${i}`)) return `${base}${i}`;
}

// ── dataset.source ─────────────────────────────────────────────────────────────────────────────────────

export interface SourceAssertion {
  feed: string | null;
  priceBasis: string | null;
  assetClass: string | null;
  settlementCurrency: string | null;
  calendar: string | null;
}

export function readSource(text: string): SourceAssertion {
  const s = docValue(text, ['dataset', 'source']) as Record<string, unknown> | undefined;
  const str = (k: string) => (typeof s?.[k] === 'string' ? (s[k] as string) : null);
  return {
    feed: str('feed'),
    priceBasis: str('priceBasis'),
    assetClass: str('assetClass'),
    settlementCurrency: str('settlementCurrency'),
    calendar: str('calendar'),
  };
}

/** Sets one asserted field; clearing the last one removes `dataset.source`. */
export function setSourceField(
  text: string,
  key: keyof SourceAssertion,
  value: string | null,
): string {
  if (value) return setJsonValue(text, ['dataset', 'source', key], value);
  let out = removeJsonValue(text, ['dataset', 'source', key]);
  const rest = docValue(out, ['dataset', 'source']);
  if (rest && typeof rest === 'object' && Object.keys(rest).length === 0)
    out = removeJsonValue(out, ['dataset', 'source']);
  return out;
}

export function sourceProblems(s: SourceAssertion): string[] {
  const out: string[] = [];
  if (s.feed !== null && s.feed !== 'engine.candle')
    out.push('dataset.source.feed must be "engine.candle" (the engine\'s confirmed candles).');
  if (s.priceBasis !== null && !(PRICE_BASES as readonly string[]).includes(s.priceBasis))
    out.push('dataset.source.priceBasis must be "bid" or "trade".');
  if (s.assetClass !== null && !(ASSET_CLASSES as readonly string[]).includes(s.assetClass))
    out.push(`Unknown asset class '${s.assetClass}'. Use one of ${ASSET_CLASSES.join(', ')}.`);
  if (s.settlementCurrency !== null && !isCurrencyCode(s.settlementCurrency))
    out.push('settlementCurrency is a three-letter currency code, e.g. "USD".');
  if (s.calendar !== null && (s.calendar.length === 0 || s.calendar.length > 40))
    out.push('calendar is a trading-calendar code (1–40 characters).');
  return out;
}

// ── dataset.contextSeries ──────────────────────────────────────────────────────────────────────────────

export const CONTEXT_PATH: JsonPath = ['dataset', 'contextSeries'];

export interface ContextSeriesItem {
  id: string;
  symbol: string;
  timeframe: string;
  maxAgeMinutes: number | null;
  fallback: { reason: string; maxAgeMinutes: number | null } | null;
}

export function readContextSeries(text: string): ContextSeriesItem[] {
  return asArray(docValue(text, CONTEXT_PATH)).map((c) => {
    const fb = c['fallback'] as Record<string, unknown> | undefined;
    return {
      id: typeof c['id'] === 'string' ? c['id'] : '',
      symbol: typeof c['symbol'] === 'string' ? c['symbol'] : '',
      timeframe: typeof c['timeframe'] === 'string' ? c['timeframe'] : 'H1',
      maxAgeMinutes: num(c['maxAgeMinutes']),
      fallback:
        fb && typeof fb === 'object'
          ? {
              reason: typeof fb['reason'] === 'string' ? fb['reason'] : '',
              maxAgeMinutes: num(fb['maxAgeMinutes']),
            }
          : null,
    };
  });
}

export function addContextSeries(text: string, studyTimeframe: string): string {
  const taken = [
    ...readContextSeries(text).map((c) => c.id),
    ...readSideInputs(text).map((s) => s.id),
  ];
  return addItem(text, CONTEXT_PATH, {
    id: freshId('ctx', taken),
    symbol: '',
    timeframe: studyTimeframe,
  });
}

export function setContextFallback(
  text: string,
  index: number,
  fallback: { reason: string; maxAgeMinutes: number | null } | null,
): string {
  const path = [...CONTEXT_PATH, index, 'fallback'];
  if (!fallback) return removeJsonValue(text, path);
  const value: Record<string, unknown> = { reason: fallback.reason };
  if (fallback.maxAgeMinutes != null) value['maxAgeMinutes'] = fallback.maxAgeMinutes;
  return setJsonValue(text, path, value);
}

/** Index of a timeframe in the ascending ladder (−1 when unknown). */
export function timeframeRank(tf: string): number {
  return (TIMEFRAMES as readonly string[]).indexOf(tf);
}

export function contextSeriesProblems(
  items: readonly ContextSeriesItem[],
  study: { symbol: string; timeframe: string },
): string[][] {
  const ids = items.map((c) => c.id);
  const pairs = items.map((c) => `${c.symbol.toUpperCase()}/${c.timeframe}`);
  return items.map((c, i) => {
    const p: string[] = [];
    if (!isStudyIdentifier(c.id)) p.push('Each context series needs a short identifier id.');
    if (ids.indexOf(c.id) !== i) p.push('Context series ids must be unique.');
    if (!c.symbol.trim()) p.push('Each context series names an engine symbol.');
    if (timeframeRank(c.timeframe) < 0) p.push(`timeframe must be one of ${TIMEFRAMES.join(' ')}.`);
    else if (
      timeframeRank(study.timeframe) >= 0 &&
      timeframeRank(c.timeframe) < timeframeRank(study.timeframe)
    )
      p.push(
        `${c.timeframe} is below the study timeframe ${study.timeframe}: intrabar context is not supported (plan §12 T04 must pass first).`,
      );
    if (c.symbol.toUpperCase() === study.symbol.toUpperCase() && c.timeframe === study.timeframe)
      p.push(
        "A context series equal to the study's own feed is not needed: the program already reads it.",
      );
    if (c.maxAgeMinutes !== null && (c.maxAgeMinutes < 1 || c.maxAgeMinutes > 43200))
      p.push('maxAgeMinutes must be 1–43200 (30 days of open market).');
    if (c.fallback) {
      const n = c.fallback.reason.trim().length;
      if (n < 10 || n > 300)
        p.push('A fallback needs a reason (10–300 characters): it is recorded with the data.');
      if (
        c.fallback.maxAgeMinutes === null ||
        c.fallback.maxAgeMinutes < 1 ||
        c.fallback.maxAgeMinutes > 10080
      )
        p.push("A fallback's age cap is 1–10080 minutes.");
    }
    if (pairs.indexOf(pairs[i]) !== i) p.push('A symbol/timeframe pair is declared twice.');
    return p;
  });
}

/** The Pine call a feature program uses to read a declared context series (literal symbol + timeframe, lookahead off). */
export function contextSecurityCall(c: Pick<ContextSeriesItem, 'symbol' | 'timeframe'>): string {
  const tf: Record<string, string> = {
    M1: '1',
    M5: '5',
    M15: '15',
    M30: '30',
    H1: '60',
    H4: '240',
    D1: 'D',
  };
  return `request.security("${c.symbol}", "${tf[c.timeframe] ?? c.timeframe}", close, lookahead = barmerge.lookahead_off)`;
}

// ── dataset.sideInputs ─────────────────────────────────────────────────────────────────────────────────

export const SIDE_INPUTS_PATH: JsonPath = ['dataset', 'sideInputs'];

export interface SideInputItem {
  id: string;
  kind: string;
  country: string | null;
  field: string | null;
  value: string | null;
  symbol: string | null;
  revision: string | null;
  maxAgeMinutes: number | null;
  delayMinutes: number | null;
  availability: string | null;
}

export function readSideInputs(text: string): SideInputItem[] {
  return asArray(docValue(text, SIDE_INPUTS_PATH)).map((s) => {
    const str = (k: string) => (typeof s[k] === 'string' ? (s[k] as string) : null);
    return {
      id: str('id') ?? '',
      kind: str('kind') ?? 'economic',
      country: str('country'),
      field: str('field'),
      value: str('value'),
      symbol: str('symbol'),
      revision: str('revision'),
      maxAgeMinutes: num(s['maxAgeMinutes']),
      delayMinutes: num(s['delayMinutes']),
      availability: str('availability'),
    };
  });
}

export function addSideInput(text: string, kind: string): string {
  const taken = [
    ...readSideInputs(text).map((s) => s.id),
    ...readContextSeries(text).map((c) => c.id),
  ];
  const base =
    kind === 'economic'
      ? 'econ'
      : kind === 'orderBook'
        ? 'book'
        : kind === 'tickFlow'
          ? 'flow'
          : 'deriv';
  const item: Record<string, unknown> = {
    id: freshId(base, taken),
    kind,
    maxAgeMinutes: kind === 'economic' ? 43200 : 60,
  };
  if (kind === 'economic') item['value'] = 'actual';
  return addItem(text, SIDE_INPUTS_PATH, item);
}

/**
 * Changes an input's kind: drops the members the new kind cannot take (country/value are economic only;
 * symbol/availability are minute-series only) so the engine does not refuse the leftovers.
 */
export function changeSideInputKind(text: string, index: number, kind: string): string {
  let out = setJsonValue(text, [...SIDE_INPUTS_PATH, index, 'kind'], kind);
  const drop = kind === 'economic' ? ['symbol', 'availability'] : ['country', 'value', 'revision'];
  for (const k of [...drop, 'field']) out = removeJsonValue(out, [...SIDE_INPUTS_PATH, index, k]);
  if (kind === 'economic') out = setJsonValue(out, [...SIDE_INPUTS_PATH, index, 'value'], 'actual');
  return out;
}

export function sideInputProblems(
  items: readonly SideInputItem[],
  fieldsByKind: Readonly<Record<string, readonly string[]>> | null,
  contextIds: readonly string[] = [],
): string[][] {
  const ids = items.map((s) => s.id);
  return items.map((s, i) => {
    const p: string[] = [];
    if (!isStudyIdentifier(s.id))
      p.push('Each side input needs a short identifier id (it names the feature column).');
    if (ids.indexOf(s.id) !== i) p.push('Side input ids must be unique.');
    if (contextIds.includes(s.id)) p.push('A side input id equals a context series id.');
    if (!(SIDE_INPUT_KINDS as readonly string[]).includes(s.kind))
      p.push(`kind must be one of ${SIDE_INPUT_KINDS.join(' ')}.`);
    if (s.maxAgeMinutes === null || s.maxAgeMinutes < 1 || s.maxAgeMinutes > 576000)
      p.push(
        'maxAgeMinutes is required (1–576000): a fact older than it at a decision is na, never filled forward.',
      );
    if (s.delayMinutes !== null && (s.delayMinutes < 0 || s.delayMinutes > 1440))
      p.push('delayMinutes must be 0–1440.');
    if (s.revision !== null && s.revision !== 'asReleased') p.push(REVISION_REFUSAL);
    const fields = fieldsByKind?.[s.kind];
    if (s.kind === 'economic') {
      if (!s.field)
        p.push(
          'An economic side input needs a request.economic field code the calendar maps (e.g. NFP, IRYY, INTR, UR).',
        );
      else if (fields?.length && !fields.includes(s.field))
        p.push(`economic fields: ${fields.join(' ')}.`);
      if (s.value !== null && !(ECONOMIC_VALUES as readonly string[]).includes(s.value))
        p.push(`value must be one of ${ECONOMIC_VALUES.join(' ')}.`);
      if (s.symbol !== null || s.availability !== null)
        p.push('symbol and availability apply to minute series, not economic inputs.');
    } else {
      if (fields?.length && (!s.field || !fields.includes(s.field)))
        p.push(`${s.kind} fields: ${fields.join(' ')}.`);
      if (s.country !== null || s.value !== null)
        p.push('country and value apply to economic inputs only.');
      if (
        s.availability !== null &&
        !(AVAILABILITY_RULES as readonly string[]).includes(s.availability)
      )
        p.push('availability must be eventTime or recordedTime.');
    }
    return p;
  });
}

// ── evaluation.costs ───────────────────────────────────────────────────────────────────────────────────

export const COSTS_PATH: JsonPath = ['evaluation', 'costs'];

export interface CostModel {
  spreadPips: number | null;
  commissionPips: number | null;
  pipSize: number | null;
  slippagePips: number | null;
  spreadSource: string | null;
  commission: {
    perLotRoundTrip: number | null;
    currency: string;
    contractSize: number | null;
  } | null;
  financing: {
    mode: string;
    longPipsPerNight: number | null;
    shortPipsPerNight: number | null;
    tripleDay: string | null;
  } | null;
}

export function readCosts(text: string): CostModel {
  const c = (docValue(text, COSTS_PATH) ?? {}) as Record<string, unknown>;
  const cm = c['commission'] as Record<string, unknown> | undefined;
  const fi = c['financing'] as Record<string, unknown> | undefined;
  return {
    spreadPips: num(c['spreadPips']),
    commissionPips: num(c['commissionPips']),
    pipSize: num(c['pipSize']),
    slippagePips: num(c['slippagePips']),
    spreadSource: typeof c['spreadSource'] === 'string' ? c['spreadSource'] : null,
    commission:
      cm && typeof cm === 'object'
        ? {
            perLotRoundTrip: num(cm['perLotRoundTrip']),
            currency: typeof cm['currency'] === 'string' ? cm['currency'] : 'USD',
            contractSize: num(cm['contractSize']),
          }
        : null,
    financing:
      fi && typeof fi === 'object'
        ? {
            mode: typeof fi['mode'] === 'string' ? fi['mode'] : 'engineSwap',
            longPipsPerNight: num(fi['longPipsPerNight']),
            shortPipsPerNight: num(fi['shortPipsPerNight']),
            tripleDay: typeof fi['tripleDay'] === 'string' ? fi['tripleDay'] : null,
          }
        : null,
  };
}

/** Sets (null removes) a scalar cost field. */
export function setCostField(
  text: string,
  key: 'slippagePips' | 'spreadSource' | 'spreadPips' | 'commissionPips',
  value: number | string | null,
): string {
  if (value === null || value === '') return removeJsonValue(text, [...COSTS_PATH, key]);
  return setJsonValue(text, [...COSTS_PATH, key], value);
}

export function setCommission(text: string, c: CostModel['commission']): string {
  if (!c) return removeJsonValue(text, [...COSTS_PATH, 'commission']);
  const v: Record<string, unknown> = {
    perLotRoundTrip: c.perLotRoundTrip ?? 0,
    currency: c.currency,
  };
  if (c.contractSize != null) v['contractSize'] = c.contractSize;
  return setJsonValue(text, [...COSTS_PATH, 'commission'], v);
}

/** Sets the financing model; the per-night fields are written only for `explicit` (the engine refuses them otherwise). */
export function setFinancing(text: string, f: CostModel['financing']): string {
  if (!f) return removeJsonValue(text, [...COSTS_PATH, 'financing']);
  const v: Record<string, unknown> = { mode: f.mode };
  if (f.mode === 'explicit') {
    v['longPipsPerNight'] = f.longPipsPerNight ?? 0;
    v['shortPipsPerNight'] = f.shortPipsPerNight ?? 0;
  }
  if (f.tripleDay) v['tripleDay'] = f.tripleDay;
  return setJsonValue(text, [...COSTS_PATH, 'financing'], v);
}

export function costProblems(c: CostModel): string[] {
  const p: string[] = [];
  if (c.slippagePips !== null && (c.slippagePips < 0 || c.slippagePips > 1000))
    p.push('slippagePips must be 0–1000.');
  if (c.spreadSource !== null && !(SPREAD_SOURCES as readonly string[]).includes(c.spreadSource))
    p.push('spreadSource must be constant or recorded.');
  if (c.commission) {
    const r = c.commission.perLotRoundTrip;
    if (r === null || r < 0 || r > 10000) p.push('commission.perLotRoundTrip must be 0–10000.');
    if (!isCurrencyCode(c.commission.currency))
      p.push('commission.currency is a three-letter currency code.');
    if (c.commission.contractSize !== null && c.commission.contractSize <= 0)
      p.push('commission.contractSize must be positive.');
  }
  if (c.financing) {
    if (!(FINANCING_MODES as readonly string[]).includes(c.financing.mode))
      p.push(`financing.mode must be one of ${FINANCING_MODES.join(' ')}.`);
    if (c.financing.mode === 'explicit') {
      const l = c.financing.longPipsPerNight;
      const s = c.financing.shortPipsPerNight;
      if (l === null || s === null)
        p.push('explicit financing needs longPipsPerNight and shortPipsPerNight.');
      else if (Math.abs(l) > 1000 || Math.abs(s) > 1000)
        p.push('Pips per night must be −1000…1000.');
    }
    if (
      c.financing.tripleDay !== null &&
      !(WEEKDAYS as readonly string[]).includes(c.financing.tripleDay)
    )
      p.push('tripleDay is a weekday name, e.g. "Wednesday".');
  }
  return p;
}

// ── evaluation.costScenarios ───────────────────────────────────────────────────────────────────────────

export const SCENARIOS_PATH: JsonPath = ['evaluation', 'costScenarios'];

export interface CostScenarioItem {
  id: string;
  spreadPips: number | null;
  slippagePips: number | null;
  commissionPips: number | null;
  financingMultiplier: number | null;
}

export function readCostScenarios(text: string): CostScenarioItem[] {
  return asArray(docValue(text, SCENARIOS_PATH)).map((s) => ({
    id: typeof s['id'] === 'string' ? s['id'] : '',
    spreadPips: num(s['spreadPips']),
    slippagePips: num(s['slippagePips']),
    commissionPips: num(s['commissionPips']),
    financingMultiplier: num(s['financingMultiplier']),
  }));
}

export function addCostScenario(text: string): string {
  const taken = readCostScenarios(text).map((s) => s.id);
  return addItem(text, SCENARIOS_PATH, { id: freshId('stress', taken), spreadPips: 2 });
}

export function costScenarioProblems(items: readonly CostScenarioItem[]): string[][] {
  const ids = items.map((s) => s.id);
  return items.map((s, i) => {
    const p: string[] = [];
    if (!isStudyIdentifier(s.id)) p.push('Each cost scenario needs a short identifier id.');
    if (ids.indexOf(s.id) !== i) p.push('Cost scenario ids must be unique.');
    for (const v of [s.spreadPips, s.slippagePips, s.commissionPips])
      if (v !== null && (v < 0 || v > 1000)) {
        p.push('Scenario costs are 0–1000 pips.');
        break;
      }
    if (
      s.financingMultiplier !== null &&
      (s.financingMultiplier < 0 || s.financingMultiplier > 100)
    )
      p.push('financingMultiplier must be 0–100.');
    if (
      [s.spreadPips, s.slippagePips, s.commissionPips, s.financingMultiplier].every(
        (v) => v === null,
      )
    )
      p.push('A scenario changes at least one cost.');
    return p;
  });
}

/** A number input's text → number | null ('' and non-finite are null). */
export function parseOptionalNumber(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? input : null;
  const t = input.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
