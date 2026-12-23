import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  eiAnalysis,
  eiChain,
  eiChainDetail,
  eiDivergence,
  eiDivergenceDetail,
  eiDivergenceTotals,
  eiHealthInput,
  eiPagedWithTotals,
  eiPassResult,
  eiRejectedChain,
  eiReplay,
  eiRoute,
  eiRouteDetail,
  eiRouteTotals,
  eiStatus,
} from '../../src/app/features/strategy-intelligence/execution/testing/execution-fixtures';

/**
 * Divergence 62: routable, its route names hidden research (F-4, routeId withheld), and its chains span two accounts,
 * two signals and two regime classifications (gaps round 2) — so its market link falls back to the window and says so.
 */
const SPREAD_62 = {
  id: 62,
  routeId: null,
  tradingAccountId: null,
  tradingAccountIds: [7, 9],
  tradeSignalId: null,
  tradeSignalIds: [3101, 3102],
  classificationKey: null,
  classificationKeys: ['EURUSD|H1|7781', 'EURUSD|H1|7790'],
};

export const EI = 'http://localhost:5081/api/v1/lascodia-trading-engine/execution-intelligence';
export const EI_AREA = '/strategy-intelligence/execution';

export interface EiCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface EiEngine {
  calls: EiCall[];
  /** Per-test overrides: return a response to short-circuit the defaults. */
  extra?: (c: EiCall) => { status?: number; json: unknown } | undefined;
}

const refused = (message: string, responseCode: string) => ({
  status: false,
  data: null,
  message,
  responseCode,
});

/** The mocked SX-5 API: every `execution-intelligence/*` call is answered here and recorded; nothing reaches an engine. */
export async function mockExecutionEngine(
  page: Page,
  init: Partial<EiEngine> = {},
): Promise<EiEngine> {
  const engine: EiEngine = { calls: [], ...init };
  await page.route(`${EI}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c: EiCall = {
      method: req.method(),
      path: url.pathname.replace('/api/v1/lascodia-trading-engine/execution-intelligence', ''),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    engine.calls.push(c);
    const r = engine.extra?.(c) ?? answer(c);
    if (!r) return route.fulfill({ status: 404, json: refused('not mocked', '-14') });
    return route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  return engine;
}

function answer(c: EiCall): { status?: number; json: unknown } | undefined {
  const { method, path } = c;
  if (method === 'GET') {
    if (path === '/status')
      return {
        json: ok(
          eiStatus({
            outboxOldestPendingAtUtc: '2026-12-21T08:57:00Z',
            outboxBacklogAgeSeconds: 180,
            atUtc: '2026-12-21T09:00:00Z',
          }),
        ),
      };
    if (path === '/chains/list') {
      const venue = c.query.get('venue');
      if (venue && venue !== 'paper' && venue !== 'live')
        return { json: refused('venue must be paper or live.', '-11') };
      const rows = [eiChain(), eiRejectedChain()];
      return {
        json: ok(
          paged(venue ? rows.filter((r) => r.isPaperAccount === (venue === 'paper')) : rows),
        ),
      };
    }
    // One chain revision by row id (divergence evidence), as known at ?asOf.
    let m = /^\/chains\/by-id\/(\d+)$/.exec(path);
    if (m)
      return m[1] === '501' || m[1] === '503'
        ? { json: ok(eiChainDetail()) }
        : { json: refused('No execution chain revision with this id', '-14') };
    m = /^\/chains\/(\d+)$/.exec(path);
    if (m)
      return m[1] === '9002'
        ? { json: ok(eiChainDetail({ chain: eiRejectedChain() })) }
        : m[1] === '9001'
          ? { json: ok(eiChainDetail()) }
          : { json: refused('No execution chain for this order', '-14') };
    // Divergence 62 is routable but its route names hidden research (F-4): routeId withheld.
    // The venue filter and the per-class totals are the engine's (UX gaps 2026-12-23): rows and totals both follow `venue`.
    if (path === '/divergences/list') {
      const venue = c.query.get('venue');
      if (venue && venue !== 'paper' && venue !== 'live')
        return { json: refused('venue must be paper or live.', '-11') };
      const rows = [eiDivergence(), eiDivergence(SPREAD_62)].filter(
        (r) => !venue || r.isPaperAccount === (venue === 'paper'),
      );
      return {
        json: ok(
          eiPagedWithTotals(
            rows,
            venue === 'paper'
              ? eiDivergenceTotals({
                  total: 0,
                  material: 0,
                  persistent: 0,
                  byClassification: {
                    WithinAssumption: 0,
                    InsufficientEvidence: 0,
                    EconomicChange: 0,
                    FeedDefect: 0,
                    ExecutionDefect: 0,
                  },
                })
              : eiDivergenceTotals(),
            venue === 'paper' ? 0 : 7,
          ),
        ),
      };
    }
    m = /^\/divergences\/(\d+)$/.exec(path);
    if (m)
      return m[1] === '61'
        ? { json: ok(eiDivergenceDetail()) }
        : m[1] === '62'
          ? {
              json: ok(
                eiDivergenceDetail({
                  divergence: eiDivergence(SPREAD_62),
                  route: null,
                }),
              ),
            }
          : { json: refused('Execution divergence not found', '-14') };
    if (path === '/routes/list') {
      const venue = c.query.get('venue');
      if (venue && venue !== 'paper' && venue !== 'live')
        return { json: refused('venue must be paper or live.', '-11') };
      const rows = venue === 'paper' ? [] : [eiRoute()];
      return {
        json: ok(
          eiPagedWithTotals(
            rows,
            eiRouteTotals({ total: rows.length ? 3 : 0 }),
            rows.length ? 3 : 0,
          ),
        ),
      };
    }
    // One route by id (GET routes/{id}): 11 is the listed one, 12 is on another page, 13 rests on hidden research (-14).
    m = /^\/routes\/(\d+)$/.exec(path);
    if (m)
      return m[1] === '11'
        ? { json: ok(eiRouteDetail()) }
        : m[1] === '12'
          ? {
              json: ok(
                eiRouteDetail({
                  route: eiRoute({
                    id: 12,
                    state: 'Stopped',
                    stopRecordId: 77,
                    stoppedAtUtc: '2026-12-20T00:00:00Z',
                  }),
                }),
              ),
            }
          : { json: refused('Execution route not found', '-14') };
    m = /^\/strategies\/(\d+)\/decomposition$/.exec(path);
    if (m)
      return m[1] === '42'
        ? { json: ok(eiAnalysis()) }
        : { json: refused('Strategy not found', '-14') };
    m = /^\/strategies\/(\d+)\/health-input$/.exec(path);
    if (m) return { json: ok(m[1] === '42' ? [eiHealthInput()] : []) };
  }
  if (method === 'POST' && path === '/replays/cost-assumptions') return { json: ok(eiReplay()) };
  if (method === 'POST' && path === '/admin/analyse')
    return { json: ok(eiPassResult(), 'Pass complete.') };
  return undefined;
}

export const eiSent = (engine: EiEngine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);
