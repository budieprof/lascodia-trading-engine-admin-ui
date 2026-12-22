import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  eiAnalysis,
  eiChain,
  eiChainDetail,
  eiDivergence,
  eiDivergenceDetail,
  eiHealthInput,
  eiPassResult,
  eiRejectedChain,
  eiReplay,
  eiRoute,
  eiStatus,
} from '../../src/app/features/strategy-intelligence/execution/testing/execution-fixtures';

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
    if (path === '/status') return { json: ok(eiStatus()) };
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
    if (path === '/divergences/list')
      return { json: ok(paged([eiDivergence(), eiDivergence({ id: 62, routeId: null })])) };
    m = /^\/divergences\/(\d+)$/.exec(path);
    if (m)
      return m[1] === '61'
        ? { json: ok(eiDivergenceDetail()) }
        : m[1] === '62'
          ? {
              json: ok(
                eiDivergenceDetail({
                  divergence: eiDivergence({ id: 62, routeId: null }),
                  route: null,
                }),
              ),
            }
          : { json: refused('Execution divergence not found', '-14') };
    if (path === '/routes/list') return { json: ok(paged([eiRoute()])) };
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
