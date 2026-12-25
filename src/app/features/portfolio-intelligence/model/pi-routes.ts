/**
 * Router links to every record a PI DTO names (research kit §1.5 "related records are one click away"). One place, so a
 * cell, a fact, a chip and the rail all point at the same route. Absolute paths: a PI page may be nested at any depth.
 * A null / non-positive id gives null — the caller shows the id as text (or "none"), never a broken link.
 */
export type PiRoute = (string | number)[];

const PI = '/portfolio-intelligence';
const RI = '/research-studio/intelligence';

function ok(id: number | null | undefined): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id > 0;
}

/** An account's PI view (default the timeline). */
export function piAccountRoute(
  id: number | null | undefined,
  view:
    | 'timeline'
    | 'objective'
    | 'opportunities'
    | 'cost-model'
    | 'reconciliation'
    | 'comparisons'
    | 'dependencies'
    | 'capacity'
    | 'scorecard'
    | 'allocation'
    | 'authority' = 'timeline',
): PiRoute | null {
  return ok(id) ? [PI, 'accounts', id, view] : null;
}

/** PI organisation-level records. */
export const piRoute = {
  /** The view goes in the query (`?view=`), as the comparison page reads it. */
  comparison: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [PI, 'comparisons', id] : null,
  decision: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [PI, 'decisions', id] : null,
  application: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [PI, 'applications', id] : null,
  proposal: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [PI, 'proposals', id] : null,
  commission: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [PI, 'commissions', id] : null,
  policy: (id: number | null | undefined): PiRoute | null => (ok(id) ? [PI, 'policies', id] : null),
  stressRun: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [PI, 'stress-runs', id] : null,
  statistic: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [PI, 'statistics', id] : null,
  benchmarkRun: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [PI, 'benchmark', 'runs', id] : null,
} as const;

/** Trading records outside PI. */
export const tradingRoute = {
  account: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? ['/trading-accounts', id] : null,
  strategy: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? ['/strategies', id] : null,
  signal: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? ['/trade-signals', id] : null,
  order: (id: number | null | undefined): PiRoute | null => (ok(id) ? ['/orders', id] : null),
  position: (id: number | null | undefined): PiRoute | null => (ok(id) ? ['/positions', id] : null),
  backtest: (id: number | null | undefined): PiRoute | null => (ok(id) ? ['/backtests', id] : null),
  portfolioBacktest: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? ['/portfolio-backtests', id] : null,
  /** Risk profiles have no detail route: the list page (the id is shown beside the link). */
  riskProfile: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? ['/risk-profiles'] : null,
} as const;

/** Research Intelligence records (the engine withholds what the reader may not see: a null id is never guessed). */
export const riRoute = {
  investigation: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [RI, 'investigations', id] : null,
  finding: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [RI, 'findings', id] : null,
  question: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [RI, 'questions', id] : null,
  programme: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [RI, 'programmes', id] : null,
  mandate: (id: number | null | undefined): PiRoute | null =>
    ok(id) ? [RI, 'mandates', id] : null,
} as const;

/**
 * A member key the engine writes as `strategy:<id>` / `s<id>` / a bare id → the strategy id, else null (shown as text).
 * Only these three spellings are read; anything else is never parsed into a link.
 */
export function strategyIdOfKey(key: string | null | undefined): number | null {
  if (!key) return null;
  const m = /^(?:strategy[:#]?|s)?(\d+)$/i.exec(key.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
}
