import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  sdAdmission,
  sdDiscovery,
  sdAwaitingRetirement,
  sdBackfilledAdmission,
  sdDossier,
  sdRefusedRehabilitation,
  sdRehabilitation,
  sdRetirement,
  sdStatus,
} from '../../src/app/features/strategy-intelligence/dossier/testing/dossier-fixtures';

export const SD = 'http://localhost:5081/api/v1/lascodia-trading-engine/strategy-intelligence';
export const SD_AREA = '/strategy-intelligence/dossier';

export interface SdCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface SdEngine {
  calls: SdCall[];
  /** Per-test overrides: return a response to short-circuit the defaults. */
  extra?: (c: SdCall) => { status?: number; json: unknown } | undefined;
}

const refused = (message: string, responseCode: string, data: unknown = null) => ({
  status: false,
  data,
  message,
  responseCode,
});

/**
 * The mocked SX-4 API: every SX-4 route under `strategy-intelligence/*` is answered here and recorded; nothing reaches an
 * engine. Strategy 42 is ours; any other id is another organisation's (-14). A proposal whose premise mentions "identical"
 * is refused as a reactivation (-11, with its checks); otherwise a new paused draft (#77) is created.
 */
export async function mockDossierEngine(
  page: Page,
  init: Partial<SdEngine> = {},
): Promise<SdEngine> {
  const engine: SdEngine = { calls: [], ...init };
  await page.route(`${SD}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c: SdCall = {
      method: req.method(),
      path: url.pathname.replace('/api/v1/lascodia-trading-engine/strategy-intelligence', ''),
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

function answer(c: SdCall): { status?: number; json: unknown } | undefined {
  const { method, path } = c;
  if (method === 'GET') {
    if (path === '/lifecycle/status') return { json: ok(sdStatus()) };
    let m = /^\/dossier\/(\d+)$/.exec(path);
    if (m)
      return {
        json:
          m[1] === '42'
            ? ok(sdDossier({ asOf: c.query.get('asOf') }))
            : refused('Strategy not found', '-14'),
      };
    if (path === '/strategy-admissions/list') {
      const bf = c.query.get('backfilled');
      const rows = [sdAdmission(), sdBackfilledAdmission()];
      return {
        json: ok(paged(bf === null ? rows : rows.filter((a) => a.backfilled === (bf === 'true')))),
      };
    }
    m = /^\/strategy-admissions\/(\d+)$/.exec(path);
    if (m)
      return {
        json:
          m[1] === '301'
            ? ok(sdAdmission({ discovery: sdDiscovery() })) // the detail carries the SX-1 link (UX gaps 2026-12-23)
            : m[1] === '300'
              ? ok(sdBackfilledAdmission())
              : refused('Admission record not found', '-14'),
      };
    if (path === '/retirements/list') {
      const sit = c.query.get('situation');
      const rows = [sdRetirement(), sdAwaitingRetirement()];
      return { json: ok(paged(sit ? rows.filter((r) => r.situation === sit) : rows)) };
    }
    m = /^\/retirements\/(\d+)$/.exec(path);
    if (m)
      return {
        json:
          m[1] === '501'
            ? ok(sdRetirement())
            : m[1] === '502'
              ? ok(sdAwaitingRetirement())
              : refused('Retirement review not found', '-14'),
      };
    if (path === '/rehabilitations/list') {
      // CG-X8 filters: retirementId (the review answered) and candidateStrategyId (the NEW draft created).
      const rid = c.query.get('retirementId');
      const cid = c.query.get('candidateStrategyId');
      const rows = [sdRehabilitation(), sdRefusedRehabilitation()].filter(
        (x) =>
          (!rid || String(x.retirementRecordId) === rid) &&
          (!cid || String(x.candidateStrategyId) === cid),
      );
      return { json: ok(paged(rows)) };
    }
    m = /^\/rehabilitations\/(\d+)$/.exec(path);
    if (m)
      return {
        json:
          m[1] === '71'
            ? ok(sdRehabilitation())
            : m[1] === '72'
              ? ok(sdRefusedRehabilitation())
              : refused('Rehabilitation not found', '-14'),
      };
  }
  if (method === 'POST' && path === '/rehabilitations') {
    const premise = String((c.body as { premise?: string })?.premise ?? '');
    return premise.includes('identical')
      ? {
          json: refused(
            'An identical configuration is a reactivation: the premise must change what trades.',
            '-11',
            sdRefusedRehabilitation(),
          ),
        }
      : {
          json: ok(
            sdRehabilitation(),
            'Candidate strategy #77 created (Draft, Paused): the full gate stack decides.',
          ),
        };
  }
  return undefined;
}

export const sdSent = (engine: SdEngine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);
