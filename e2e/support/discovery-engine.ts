import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  dqAdmission,
  dqAdmissionTotals,
  dqAdmitted,
  dqBudgets,
  dqCharge,
  dqOutcome,
  dqOutcomeTotals,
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
      case '/admissions/list': {
        // Like the engine: the investigation / decision filters narrow the set; totals are over the whole filtered set.
        const inv = c.query.get('investigationId');
        const decision = c.query.get('decision');
        const rows = [dqAdmission(), dqAdmitted()].filter(
          (a) => (!inv || String(a.investigationId) === inv) && (!decision || a.decision === decision),
        );
        return ok({ ...paged(rows), totals: dqAdmissionTotals(rows) });
      }
      case '/admissions/21':
        return ok(dqAdmission({ asOfUtc: c.query.get('asOf') }));
      case '/admissions/22':
        return ok(
          c.query.get('asOf')
            ? dqAdmitted({
                reservationState: 'None',
                reservedAtUtc: null,
                mandateId: null,
                reserved: { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 },
                asOfUtc: c.query.get('asOf'),
              })
            : dqAdmitted(),
        );
      case '/charges/31':
        return c.query.get('asOf') && c.query.get('asOf')! < '2026-12-21'
          ? { status: false, data: null, message: 'Charge not found', responseCode: '-14' }
          : ok(dqCharge());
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
      case '/outcomes/list': {
        const inv = c.query.get('investigationId');
        const rows = [
          dqOutcome(),
          dqOutcome({
            id: 42,
            investigationId: 798,
            kind: 'Inconclusive',
            title: 'EURUSD H1 London fade',
            findingId: null,
            statement: null,
          }),
        ].filter((o) => !inv || String(o.investigationId) === inv);
        return ok({ ...paged(rows), totals: dqOutcomeTotals(rows) });
      }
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
      case '/reports/list': {
        // The engine filters (87d57c2fd): month=yyyy-MM, latestOnly=true.
        const month = c.query.get('month');
        if (month && !/^\d{4}-\d{2}$/.test(month))
          return {
            status: false,
            data: null,
            message: 'month must be yyyy-MM.',
            responseCode: '-11',
          };
        const all = [
          dqReportSummary(),
          dqReportSummary({ id: 60, version: 1 }),
          dqReportSummary({ id: 55, version: 1, periodStartUtc: '2026-10-01T00:00:00Z' }),
        ];
        const rows = all
          .filter((r) => !month || r.periodStartUtc.startsWith(month))
          .filter(
            (r, _i, arr) =>
              c.query.get('latestOnly') !== 'true' ||
              !arr.some((o) => o.periodStartUtc === r.periodStartUtc && o.version > r.version),
          );
        return ok(paged(rows));
      }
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
