import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  dqAdmission,
  dqAdmitted,
  dqBudgets,
  dqCharge,
  dqOutcome,
  dqReopen,
  dqReport,
  dqReportSummary,
  dqRevisitCheck,
  dqStatus,
} from '../../src/app/features/strategy-intelligence/discovery/testing/discovery-fixtures';

export const DQ =
  'http://localhost:5081/api/v1/lascodia-trading-engine/strategy-intelligence/discovery';
export const DQ_AREA = '/strategy-intelligence/discovery';

export interface DqCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface DqEngine {
  calls: DqCall[];
}

/** The mocked SX-1 discovery API: every `strategy-intelligence/discovery/*` call is answered here and recorded. */
export async function mockDiscoveryEngine(page: Page): Promise<DqEngine> {
  const engine: DqEngine = { calls: [] };
  await page.route(`${DQ}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c: DqCall = {
      method: req.method(),
      path: url.pathname.replace(
        '/api/v1/lascodia-trading-engine/strategy-intelligence/discovery',
        '',
      ),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    engine.calls.push(c);
    const json = answer(c);
    if (json === undefined)
      return route.fulfill({
        status: 404,
        json: { status: false, message: 'not mocked', responseCode: '-14' },
      });
    return route.fulfill({ json });
  });
  return engine;
}

function answer(c: DqCall): unknown {
  const { method, path } = c;
  if (method === 'GET') {
    switch (path) {
      case '/status':
        return ok(dqStatus());
      case '/budgets':
        return ok(dqBudgets());
      case '/admissions/list':
        return ok(paged([dqAdmission(), dqAdmitted()]));
      case '/admissions/21':
        return ok(dqAdmission());
      case '/charges/list':
        return ok(
          paged([
            dqCharge(),
            dqCharge({
              id: 32,
              sourceKind: 'RefusedAttempt',
              sourceKey: 'action:77',
              amount: { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 },
              symbol: null,
              note: 'freshness refused studio.run.submit',
            }),
          ]),
        );
      case '/outcomes/list':
        return ok(
          paged([
            dqOutcome(),
            dqOutcome({
              id: 42,
              investigationId: 798,
              kind: 'Inconclusive',
              title: 'EURUSD H1 London fade',
              findingId: null,
              statement: null,
            }),
          ]),
        );
      case '/reopens/list':
        return ok(
          paged([
            dqReopen(),
            dqReopen({
              id: 52,
              decision: 'NotMaterial',
              reopenedInvestigationId: null,
              reason: 'the flag did not touch the deciding finding',
            }),
          ]),
        );
      case '/revisits/check':
        return ok(
          dqRevisitCheck({ priorInvestigationId: Number(c.query.get('priorInvestigationId')) }),
        );
      case '/reports/list':
        return ok(paged([dqReportSummary(), dqReportSummary({ id: 60, version: 1 })]));
      case '/reports/current':
        return ok(dqReport({ stored: false }));
      case '/reports/61':
        return ok(dqReport());
      case '/reports':
        return ok(dqReport());
    }
  }
  if (method === 'POST' && path === '/reports/generate')
    return ok(dqReportSummary({ id: 62, version: 3 }), 'Report generated.');
  return undefined;
}

export const dqSent = (e: DqEngine, method: string, path: string) =>
  e.calls.filter((c) => c.method === method && c.path === path);
