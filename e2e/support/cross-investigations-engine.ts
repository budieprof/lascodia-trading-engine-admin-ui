import type { Page, Route } from '@playwright/test';

import { ok } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  ciIncomplete,
  ciInvestigation,
  ciPaged,
  ciTimeline,
  ciTotals,
} from '../../src/app/features/strategy-intelligence/investigations/testing/investigation-fixtures';

export const CI = 'http://localhost:5081/api/v1/lascodia-trading-engine/strategy-intelligence';
export const CI_AREA = '/strategy-intelligence/investigations';

export interface CiCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface CiEngine {
  calls: CiCall[];
  /** Per-test overrides: return a response to short-circuit the defaults. */
  extra?: (c: CiCall) => { status?: number; json: unknown } | undefined;
}

const refused = (message: string, responseCode: string, data: unknown = null) => ({
  status: false,
  data,
  message,
  responseCode,
});

/**
 * The mocked SX-6 API (`strategy-intelligence/investigations*`, `strategy-intelligence/strategies/{id}/timeline`). Strategy
 * 1209 is ours; investigation 71 is complete (actions applied), 72 incomplete (nothing done), 99 hidden (-14). Strategy
 * 1208 (the laboratory twin) has no timeline of its own here — any other strategy reads -14. A question mentioning "again"
 * returns the stored decision. Anything else falls through to the next mock (e.g. the SX-4 dossier mock), so both coexist.
 */
export async function mockInvestigationEngine(
  page: Page,
  init: Partial<CiEngine> = {},
): Promise<CiEngine> {
  const engine: CiEngine = { calls: [], ...init };
  await page.route(`${CI}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c: CiCall = {
      method: req.method(),
      path: url.pathname.replace('/api/v1/lascodia-trading-engine/strategy-intelligence', ''),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    const r = engine.extra?.(c) ?? answer(c);
    if (!r) return route.fallback();
    engine.calls.push(c);
    return route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  return engine;
}

function answer(c: CiCall): { status?: number; json: unknown } | undefined {
  const { method, path } = c;
  if (method === 'GET') {
    if (path === '/investigations/list') {
      const sid = c.query.get('strategyId');
      const cause = c.query.get('cause');
      if (
        cause &&
        ![
          'NormalVariation',
          'SignalWeakened',
          'ExecutionCostOnly',
          'InputCorrected',
          'BetterOpportunitiesDisplaced',
          'InsufficientEvidence',
        ].includes(cause)
      )
        return { json: refused('Unknown cause.', '-11') };
      let rows = [ciInvestigation(), ciIncomplete()];
      if (sid) rows = rows.filter((x) => String(x.strategyId) === sid);
      // UX gaps 2026-12-23 back-link filters: 71 was asked from RI investigation 640 and cites PI comparison 9.
      const ri = c.query.get('researchInvestigationId');
      if (ri) rows = rows.filter((x) => String(x.researchInvestigationId ?? '') === ri);
      const pc = c.query.get('portfolioComparisonId');
      if (pc) rows = rows.filter((x) => x.id === 71 && pc === '9');
      // Like the engine: the cause totals are counted before the cause filter.
      const byCause = ciTotals(rows).byCause;
      if (cause) rows = rows.filter((x) => x.cause === cause);
      const totals = { ...ciTotals(rows), byCause };
      return {
        json: ok({
          totals,
          ...ciPaged(
            rows.map((x) => ({
              ...x,
              checks: null,
              claims: null,
              recommendation: null,
              critique: null,
              effects: null,
            })),
          ),
        }),
      };
    }
    let m = /^\/investigations\/(\d+)\/timeline$/.exec(path);
    if (m)
      return {
        json:
          m[1] === '71' || m[1] === '72'
            ? ok(ciTimeline({ investigationId: Number(m[1]) }))
            : refused('Investigation not found', '-14'),
      };
    m = /^\/investigations\/(\d+)$/.exec(path);
    if (m)
      return {
        json:
          m[1] === '71'
            ? ok(ciInvestigation())
            : m[1] === '72'
              ? ok(ciIncomplete())
              : refused('Investigation not found', '-14'),
      };
    m = /^\/strategies\/(\d+)\/timeline$/.exec(path);
    if (m)
      return { json: m[1] === '1209' ? ok(ciTimeline()) : refused('Strategy not found', '-14') };
  }
  if (method === 'POST' && path === '/investigations') {
    const b = c.body as { strategyId?: number; question?: string };
    if (b?.strategyId !== 1209) return { json: refused('Strategy not found', '-14') };
    if (/again/i.test(b.question ?? ''))
      return {
        json: ok(
          ciInvestigation(),
          'Already investigated on these inputs: the stored decision answers.',
        ),
      };
    return { json: ok(ciInvestigation({ id: 73 }), 'ExecutionCostOnly: ActionsApplied') };
  }
  return undefined;
}

export const ciSent = (engine: CiEngine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);
