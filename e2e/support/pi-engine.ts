import { type Page, type Route } from '@playwright/test';
import {
  listPage,
  ok,
  paged,
  piAccountSummary,
  piAttribution,
  piComparison,
  piCostModel,
  piDivergence,
  piObjective,
  piOpportunities,
  piOpportunity,
  piReconciliation,
  piRules,
  piPauseStatus,
  piStatistic,
  piStatus,
  piTimeline,
} from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';

/**
 * The mocked Portfolio Intelligence engine shared by its own E2E suite and the integrated certification suite
 * (`intelligence-integrated.spec.ts`): every call to the area's routes is answered here and recorded; nothing reaches a
 * real engine.
 */

export const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine';
export const PI = `${ENGINE}/portfolio-intelligence`;
export const AREA = '/portfolio-intelligence';

import {
  p2Comparison,
  p2Divergence,
} from '../../src/app/features/portfolio-intelligence/testing/pi-p2-fixtures';

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface Reply {
  status?: number;
  json?: unknown;
  /** A plain 404 with no envelope: the route does not exist in this engine build. */
  notServed?: boolean;
}
export interface Engine {
  calls: Call[];
  /** PI-2 comparison routes served? (false = plain 404, the engine has no PI-2 yet). */
  compareServed: boolean;
  /**
   * `GET pause-status` (contract §1): undefined = running; an object = that state (e.g. a tenant pause); `'notServed'`
   * = an older engine without the route (plain 404 — the shell shows no banner).
   */
  pause?: Partial<import('../../src/app/features/portfolio-intelligence/types/pi.types').PortfolioIntelligencePauseStatusDto> | 'notServed';
  extra?: (c: Call) => Reply | undefined;
}

export function defaults(c: Call, e: Engine): Reply | undefined {
  const { method, path } = c;
  if (path.startsWith('/comparisons') && !e.compareServed) return { notServed: true };
  // Roadmap P2: comparison 95 — deferred for want of evidence, with frozen terms, account bridges, a joint interaction and
  // fill origins on every divergence.
  if (c.method === 'GET' && path === '/comparisons/95')
    return { json: ok(p2Comparison({ id: 95 })) };
  if (c.method === 'GET' && path === '/comparisons/95/divergences') {
    // As the engine: `firstOnly=true` answers the FIRST divergence per (alternative, baseline) only.
    const rows = [
      p2Divergence(),
      p2Divergence({ id: 602, sequence: 2, alternativeFill: null, alternativeFillBasis: null }),
    ];
    return { json: ok(paged(c.query.get('firstOnly') === 'true' ? rows.slice(0, 1) : rows)) };
  }
  if (c.method === 'GET' && path === '/comparisons/95/attribution') return { json: ok([]) };
  // feat/ri 16180fd31: the engine export — decisions, divergences and fills with their origin, paged (≤ 200), with notes.
  if (c.method === 'GET' && path === '/comparisons/95/export') {
    const section = c.query.get('section');
    const all = [
      { section: 'divergences', decision: null, fill: null, divergence: p2Divergence() },
      {
        section: 'divergences',
        decision: null,
        fill: null,
        divergence: p2Divergence({
          id: 602,
          sequence: 2,
          alternativeFill: null,
          alternativeFillBasis: null,
        }),
      },
      {
        section: 'fills',
        decision: null,
        divergence: null,
        fill: {
          alternativeId: 403,
          alternativeOrdinal: 1,
          alternativeLabel: 'Reduce momentum',
          alternativeRole: 'Proposal',
          sequence: 0,
          opportunityId: 'opp-9',
          memberKey: 'strategy:1300',
          lots: 5,
          origin: 'Hypothetical',
          basis: 'resized: recorded 10 lots, replayed 5',
        },
      },
    ];
    const rows = section ? all.filter((r) => r.section === section) : all;
    return {
      json: ok({
        comparisonId: 95,
        comparisonStatus: 'Deferred',
        resultDigest: 'p2digest',
        section,
        decisionCount: 0,
        divergenceCount: 2,
        fillCount: 1,
        fillRuleVersion: 'pi-fill-origin/1',
        fillRule: 'Recorded only when the record filled it at exactly this size',
        notes: ['the comparison has no recorded decision yet (not completed): no decision rows'],
        pager: { totalItemCount: rows.length, currentPage: 1, itemCountPerPage: 200 },
        data: rows,
      }),
    };
  }
  if (method === 'GET' && path === '/pause-status')
    return e.pause === 'notServed' ? { notServed: true } : { json: ok(piPauseStatus(e.pause ?? {})) };
  if (method === 'GET') {
    switch (path) {
      // Contract §2: the accounts as PI knows them (portfolio.read), with the engine's totals.
      case '/accounts/summary':
        return {
          json: ok(
            listPage([piAccountSummary()], {
              byKind: { broker: 1, paper: 0 },
              byCurrency: { USD: 1 },
              flags: { inactive: 0 },
            }),
          ),
        };
      // Contract §3: statistics of an account / a comparison / the organisation, newest first.
      case '/statistics/list': {
        const all = [
          piStatistic(),
          piStatistic({ id: 302, name: 'optimizer daily R', clock: 'UtcDay', units: 'R', currency: null }),
          piStatistic({ id: 305, comparisonId: 91, name: 'alternative net result' }),
        ];
        const acc = c.query.get('accountId');
        const cmp = c.query.get('comparisonId');
        const rows = all.filter(
          (r) =>
            (!acc || String(r.tradingAccountId) === acc) && (!cmp || String(r.comparisonId) === cmp),
        );
        return { json: ok(listPage(rows, { byKind: {} })) };
      }
      case '/accounts/7/objective':
        return { json: ok(piObjective()) };
      case '/accounts/7/objective/history':
        return {
          json: ok([
            piObjective(),
            piObjective({ id: 10, version: 1, effectiveFromUtc: '2026-12-10T00:00:00Z' }),
          ]),
        };
      case '/accounts/7/rules':
        return { json: ok(piRules()) };
      case '/accounts/7/timeline':
        return { json: ok(piTimeline()) };
      case '/accounts/7/opportunities': {
        const stage = c.query.get('stage');
        const many = Array.from({ length: 75 }, (_, i) =>
          piOpportunity({ id: 1000 + i, opportunityId: `sig:${2000 + i}:acct:7` }),
        );
        const all = [...piOpportunities().records, ...many];
        return {
          json: ok(
            piOpportunities({ records: stage ? all.filter((r) => r.stage === stage) : all }),
          ),
        };
      }
      case '/accounts/7/cost-model':
        return { json: ok(piCostModel()) };
      case '/accounts/7/reconciliation':
        return {
          json: ok(
            c.query.get('fresh')
              ? piReconciliation({ stored: false, id: null })
              : piReconciliation(),
          ),
        };
      case '/statistics/301':
        return { json: ok(piStatistic()) };
      case '/statistics/302':
        return {
          json: ok(
            piStatistic({ id: 302, name: 'optimizer daily R', clock: 'UtcDay', units: 'R' }),
          ),
        };
      case '/admin/status':
        return { json: ok(piStatus()) };
      case '/comparisons/list':
        // Contract §10/§15: the engine's totals over the whole filtered list.
        return {
          json: ok(
            listPage([piComparison()], {
              byStatus: { Queued: 0, Running: 0, Completed: 1, Failed: 0, Deferred: 0, Refused: 0, Stale: 0 },
              flags: { stale: 0 },
            }),
          ),
        };
      case '/comparisons/91':
        return { json: ok(piComparison()) };
      case '/comparisons/91/divergences':
        return {
          json: ok(
            paged([piDivergence({ alternativeId: Number(c.query.get('alternativeId') ?? 403) })]),
          ),
        };
      case '/comparisons/91/attribution':
        return { json: ok([piAttribution()]) };
    }
  }
  if (method === 'PUT' && path === '/accounts/7/objective')
    return { json: ok(piObjective({ version: 3, source: 'Person' })) };
  if (method === 'POST' && path === '/comparisons') return { json: ok(92, 'Comparison queued.') };
  return undefined;
}

export async function mockEngine(page: Page, init: Partial<Engine> = {}): Promise<Engine> {
  const engine: Engine = { calls: [], compareServed: true, ...init };
  await page.route(`${PI}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const call: Call = {
      method: req.method(),
      path: url.pathname.replace('/api/v1/lascodia-trading-engine/portfolio-intelligence', ''),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    engine.calls.push(call);
    const r = engine.extra?.(call) ?? defaults(call, engine);
    if (!r)
      return route.fulfill({
        status: 404,
        json: { status: false, message: 'not mocked', responseCode: '-14' },
      });
    if (r.notServed) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  await page.route(`${ENGINE}/trading-account/**`, async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/trading-account/list'))
      return route.fulfill({
        json: ok(
          paged([
            {
              id: 7,
              accountName: 'Exness Real9',
              accountType: 'Demo',
              currency: 'USD',
              brokerName: 'Exness',
            },
          ]),
        ),
      });
    if (url.pathname.endsWith('/trading-account/7'))
      return route.fulfill({
        json: ok({ id: 7, accountName: 'Exness Real9', accountType: 'Demo', currency: 'USD' }),
      });
    return route.fulfill({
      status: 404,
      json: { status: false, message: 'not mocked', responseCode: '-14' },
    });
  });
  return engine;
}

export const sent = (engine: Engine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);
