/**
 * Links INTO the SX-2 market pages from other areas (strategy detail, the SX-4 dossier rail, SX-5 strategy and divergence
 * pages, the ML model page, the PI account shell). Pure and dependency-light on purpose: those pages import this file,
 * not the market area's logic. Every link uses the filters the market pages read from their query string:
 *
 * - `records`: symbol, timeframe, consumer, strategyId, modelId, classifierVersion, regime, tradingAccountId,
 *   tradeSignalId, classificationKey, from, to, asOf (account / signal / classification / regime since SMX gap G3);
 * - `declines`: strategyId, diagnosis, versionChangeOnly, asOf;
 * - `comparisons`: status, tradingAccountId, strategyId, portfolioBacktestRunId, asOf.
 *
 * The caller gates the links on `AuthService.canSeePath(MARKET_LINK_AREA)` (route table `strategy-intelligence/market`,
 * `smx.read`), so a person who cannot open the area never gets a dead link.
 */

/** The market area's root (the same path as `MARKET_AREA` in `market-logic.ts`; the spec keeps them equal). */
export const MARKET_LINK_AREA = '/strategy-intelligence/market';

/** The timeframes the regime history filters by (`MI_TIMEFRAMES`); any other timeframe is left off the link. */
const MARKET_TIMEFRAMES: readonly string[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];

export type MarketQuery = Record<string, string | number>;

/** One link into a market page. */
export interface MarketLink {
  /** What the target is ("Regime history"), shown as the rail's kind. */
  readonly kind: string;
  /** The link text (its accessible name starts with it). */
  readonly label: string;
  readonly route: readonly string[];
  readonly queryParams: MarketQuery;
  readonly testId: string;
}

/** What a source page knows about its subject. Unknown fields are left off the link (never guessed). */
export interface MarketSubject {
  readonly strategyId?: number | null;
  readonly modelId?: number | null;
  readonly tradingAccountId?: number | null;
  readonly tradeSignalId?: number | null;
  readonly classificationKey?: string | null;
  readonly symbol?: string | null;
  readonly timeframe?: string | null;
  /** The window the source page is about (ISO, UTC). */
  readonly from?: string | null;
  readonly to?: string | null;
  /** The as-of the source page is viewing (ISO, UTC); null = now. */
  readonly asOf?: string | null;
}

function id(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
}

function text(v: string | null | undefined): string | null {
  const t = (v ?? '').trim();
  return t ? t : null;
}

function put(q: Record<string, string | number>, key: string, v: string | number | null): void {
  if (v !== null) q[key] = v;
}

/** The regime-history query for a subject: every filter the subject carries, nothing else. */
export function recordsQuery(s: MarketSubject): MarketQuery {
  const q: Record<string, string | number> = {};
  put(q, 'strategyId', id(s.strategyId));
  put(q, 'modelId', id(s.modelId));
  put(q, 'tradingAccountId', id(s.tradingAccountId));
  put(q, 'tradeSignalId', id(s.tradeSignalId));
  put(q, 'classificationKey', text(s.classificationKey));
  const symbol = text(s.symbol);
  put(q, 'symbol', symbol ? symbol.toUpperCase() : null);
  const tf = text(s.timeframe);
  put(q, 'timeframe', tf && MARKET_TIMEFRAMES.includes(tf) ? tf : null);
  put(q, 'from', text(s.from));
  put(q, 'to', text(s.to));
  put(q, 'asOf', text(s.asOf));
  return q;
}

/** The decline-attribution query: the strategy and the as-of (the page filters by nothing else of a subject). */
export function declinesQuery(s: MarketSubject): MarketQuery {
  const q: Record<string, string | number> = {};
  put(q, 'strategyId', id(s.strategyId));
  put(q, 'asOf', text(s.asOf));
  return q;
}

/** The aware-vs-blind comparisons query: account and / or strategy, and the as-of. */
export function comparisonsQuery(s: MarketSubject): MarketQuery {
  const q: Record<string, string | number> = {};
  put(q, 'tradingAccountId', id(s.tradingAccountId));
  put(q, 'strategyId', id(s.strategyId));
  put(q, 'asOf', text(s.asOf));
  return q;
}

/**
 * A strategy's three market links: the regime labels it acted on, its decline flags, and the aware-vs-blind comparisons
 * that include it. Empty without a strategy id. `prefix` makes the test ids (`<prefix>-records|declines|comparisons`).
 */
export function strategyMarketLinks(s: MarketSubject, prefix: string): MarketLink[] {
  if (!id(s.strategyId)) return [];
  return [
    {
      kind: 'Regime history',
      label: 'Regime labels this strategy acted on',
      route: [MARKET_LINK_AREA, 'records'],
      queryParams: recordsQuery(s),
      testId: `${prefix}-records`,
    },
    {
      kind: 'Decline attribution',
      label: 'Regime decline flags of this strategy',
      route: [MARKET_LINK_AREA, 'declines'],
      queryParams: declinesQuery({ strategyId: s.strategyId, asOf: s.asOf }),
      testId: `${prefix}-declines`,
    },
    {
      kind: 'Aware vs blind',
      label: 'Regime comparisons with this strategy',
      route: [MARKET_LINK_AREA, 'comparisons'],
      queryParams: comparisonsQuery({ strategyId: s.strategyId, asOf: s.asOf }),
      testId: `${prefix}-comparisons`,
    },
  ];
}

/** An account's two market links: the regime labels its signals were judged on, and its aware-vs-blind comparisons. */
export function accountMarketLinks(s: MarketSubject, prefix: string): MarketLink[] {
  if (!id(s.tradingAccountId)) return [];
  return [
    {
      kind: 'Regime history',
      label: 'Regime labels behind this account',
      route: [MARKET_LINK_AREA, 'records'],
      queryParams: recordsQuery({ tradingAccountId: s.tradingAccountId, asOf: s.asOf }),
      testId: `${prefix}-records`,
    },
    {
      kind: 'Aware vs blind',
      label: 'Regime comparisons on this account',
      route: [MARKET_LINK_AREA, 'comparisons'],
      queryParams: comparisonsQuery({ tradingAccountId: s.tradingAccountId, asOf: s.asOf }),
      testId: `${prefix}-comparisons`,
    },
  ];
}

/** A model's regime-history link: the labels a model consumer acted on. Empty without a model id. */
export function modelMarketLinks(s: MarketSubject, prefix: string): MarketLink[] {
  if (!id(s.modelId)) return [];
  return [
    {
      kind: 'Regime history',
      label: 'Regime labels this model acted on',
      route: [MARKET_LINK_AREA, 'records'],
      queryParams: recordsQuery(s),
      testId: `${prefix}-records`,
    },
  ];
}
