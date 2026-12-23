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
  /** Said beside the link when it is approximate (what is unknown or several), so a reader never takes it as exact. */
  readonly note?: string | null;
  /** True when the link names its record(s) exactly (a classification key / account / signal the source shares). */
  readonly exact?: boolean;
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

/**
 * What an SX-5 divergence says about the market records behind it (gaps round 2, engine `ExecutionDivergenceDto`):
 * each single id is set only when every chain of the window shares it (null = unknown or several); the lists are the
 * distinct values. Absent fields (an older engine) mean "not sent".
 */
export interface DivergenceMarketSubject {
  readonly strategyId: number;
  readonly symbol?: string | null;
  readonly windowFromUtc?: string | null;
  readonly windowToUtc?: string | null;
  /** When the analysis was known (`knownAtUtc`): the links read the market pages as of then. */
  readonly knownAtUtc?: string | null;
  readonly tradingAccountId?: number | null;
  readonly tradingAccountIds?: readonly number[] | null;
  readonly tradeSignalId?: number | null;
  readonly tradeSignalIds?: readonly number[] | null;
  readonly classificationKey?: string | null;
  readonly classificationKeys?: readonly string[] | null;
}

function several(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Why one of the divergence's filters is not on the link (null = it is, exactly). */
function missingWhy(
  single: unknown,
  list: readonly unknown[] | null | undefined,
  one: string,
  many: string,
): string | null {
  if (single !== null && single !== undefined && single !== '') return null;
  if (list === undefined || list === null) return `the engine sent no ${many} for its chains`;
  if (!list.length) return `its chains name no ${one}`;
  return `its chains span ${several(list.length, one, many)}`;
}

/**
 * A divergence's market links (gaps round 2): EXACT where the engine names one value for every chain — the regime record
 * by its `classificationKey`, filtered by the chains' trading account and trade signal — and the strategy's labels over
 * the analysed window (symbol, from, to) only when no single classification key exists, with a note saying so. Declines
 * are the strategy's; comparisons take the account when the chains share one. All read as of `knownAtUtc`.
 */
export function divergenceMarketLinks(d: DivergenceMarketSubject, prefix: string): MarketLink[] {
  if (!id(d.strategyId)) return [];
  const account = id(d.tradingAccountId ?? null);
  const signal = id(d.tradeSignalId ?? null);
  const key = text(d.classificationKey ?? null);
  const asOf = d.knownAtUtc ?? null;
  const records: MarketLink = key
    ? {
        kind: 'Regime history',
        label: 'The regime record its decisions used',
        route: [MARKET_LINK_AREA, 'records'],
        queryParams: recordsQuery({
          strategyId: d.strategyId,
          tradingAccountId: account,
          tradeSignalId: signal,
          classificationKey: key,
          asOf,
        }),
        testId: `${prefix}-records`,
        exact: true,
        note: null,
      }
    : {
        kind: 'Regime history',
        label: signal
          ? `Regime labels of trade signal #${signal}`
          : 'Regime labels this strategy acted on',
        route: [MARKET_LINK_AREA, 'records'],
        queryParams: recordsQuery({
          strategyId: d.strategyId,
          tradingAccountId: account,
          tradeSignalId: signal,
          // The window narrows an approximate link; a signal names its own records, so no window then.
          symbol: signal ? null : d.symbol,
          from: signal ? null : d.windowFromUtc,
          to: signal ? null : d.windowToUtc,
          asOf,
        }),
        testId: `${prefix}-records`,
        exact: false,
        note: approximateNote(d, account, signal),
      };
  return [
    records,
    {
      kind: 'Decline attribution',
      label: 'Regime decline flags of this strategy',
      route: [MARKET_LINK_AREA, 'declines'],
      queryParams: declinesQuery({ strategyId: d.strategyId, asOf }),
      testId: `${prefix}-declines`,
    },
    {
      kind: 'Aware vs blind',
      label: account
        ? `Regime comparisons with this strategy on account #${account}`
        : 'Regime comparisons with this strategy',
      route: [MARKET_LINK_AREA, 'comparisons'],
      queryParams: comparisonsQuery({ strategyId: d.strategyId, tradingAccountId: account, asOf }),
      testId: `${prefix}-comparisons`,
      exact: account !== null,
      note: account
        ? null
        : `Every account: ${missingWhy(d.tradingAccountId, d.tradingAccountIds, 'trading account', 'trading accounts')}.`,
    },
  ];
}

function approximateNote(
  d: DivergenceMarketSubject,
  account: number | null,
  signal: number | null,
): string {
  const why = [
    `no single regime classification (${missingWhy(d.classificationKey, d.classificationKeys, 'classification', 'classifications')})`,
    account
      ? null
      : `no single account (${missingWhy(d.tradingAccountId, d.tradingAccountIds, 'trading account', 'trading accounts')})`,
    signal
      ? null
      : `no single signal (${missingWhy(d.tradeSignalId, d.tradeSignalIds, 'trade signal', 'trade signals')})`,
  ].filter((x): x is string => !!x);
  const scope = signal
    ? `the labels of trade signal #${signal}`
    : "the strategy's labels over the analysed window";
  return `Approximate — ${scope}: ${why.join('; ')}.`;
}
