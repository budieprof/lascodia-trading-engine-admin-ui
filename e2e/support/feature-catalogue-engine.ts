import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  fcDiagnosticEntry,
  fcDiagnosticSummary,
  fcEntry,
  fcEquivalence,
  fcEvaluation,
  fcEvaluationTotals,
  fcRefusedEvaluation,
  fcRevision,
  fcStatus,
  fcSummary,
  fcVectorSummary,
} from '../../src/app/features/strategy-intelligence/features/testing/feature-fixtures';

export const FC =
  'http://localhost:5081/api/v1/lascodia-trading-engine/strategy-intelligence/features';
export const FC_AREA = '/strategy-intelligence/features';

export interface FcCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface FcEngine {
  calls: FcCall[];
  /** Per-test overrides: return a JSON body (or `{ status, json }`) to short-circuit the defaults. */
  extra?: (c: FcCall) => { status?: number; json: unknown } | undefined;
  /** Idempotency keys already answered → the evaluation id stored for them (the engine's dedupe). */
  evaluationKeys?: Map<string, number>;
}

const notFound = (what: string) => ({
  status: false,
  data: null,
  message: `${what} not found`,
  responseCode: '-14',
});

/**
 * The mocked SX-3 feature catalogue API: every `strategy-intelligence/features/*` call is answered here and recorded. Entry 45
 * stands for a PRIVATE study's feature the viewer cannot open: not found, exactly like a missing id, and in no list or count.
 */
export async function mockFeatureEngine(
  page: Page,
  init: Partial<FcEngine> = {},
): Promise<FcEngine> {
  const engine: FcEngine = { calls: [], ...init };
  await page.route(`${FC}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c: FcCall = {
      method: req.method(),
      path: url.pathname.replace(
        '/api/v1/lascodia-trading-engine/strategy-intelligence/features',
        '',
      ),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    engine.calls.push(c);
    const r = engine.extra?.(c) ?? answer(c, engine);
    if (r === undefined)
      return route.fulfill({
        status: 404,
        json: { status: false, message: 'not mocked', responseCode: '-14' },
      });
    return route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  return engine;
}

function answer(c: FcCall, engine: FcEngine): { status?: number; json: unknown } | undefined {
  const evaluationKeys = (engine.evaluationKeys ??= new Map<string, number>());
  const { method, path, query } = c;
  if (method === 'GET') {
    // The evaluation picker (feat/ri f70d554c1): frozen revisions with a feature manifest, ≤ 200 a page.
    if (path === '/revisions') {
      const search = (c.query.get('search') ?? '').toLowerCase();
      const rows = [
        fcRevision(),
        fcRevision({
          studyId: 8,
          studyName: 'GBPUSD M15 breakout',
          revisionId: 9,
          revisionNumber: 2,
          label: 'GBPUSD M15 breakout · r2',
          symbol: 'GBPUSD',
          timeframe: 'M15',
        }),
      ];
      return {
        json: ok(paged(search ? rows.filter((r) => r.label.toLowerCase().includes(search)) : rows)),
      };
    }
    if (path === '/status') return { json: ok(fcStatus()) };
    if (path === '/entries/list') {
      let rows = [fcSummary(), fcVectorSummary(), fcDiagnosticSummary()];
      const timing = query.get('timing');
      if (timing) rows = rows.filter((r) => r.timingClass === timing);
      const kind = query.get('kind');
      if (kind) rows = rows.filter((r) => r.kind === kind);
      return { json: ok(paged(rows)) };
    }
    if (path === '/entries/41') return { json: ok(fcEntry()) };
    if (path === '/entries/40')
      return {
        json: ok(
          fcEntry({
            summary: fcSummary({ id: 40, version: 1, isCurrent: false }),
            supersededByEntryId: 41,
          }),
        ),
      };
    if (path === '/entries/44') return { json: ok(fcDiagnosticEntry()) };
    if (/^\/entries\/\d+$/.test(path)) return { json: notFound('Feature') };
    if (path === '/equivalences/list')
      return {
        json: ok(
          paged([
            fcEquivalence(),
            fcEquivalence({
              id: 72,
              method: 'Definition',
              statistic: 1,
              renamed: false,
              symbol: null,
              timeframe: null,
              populationFromUtc: null,
              populationToUtc: null,
              rows: 0,
            }),
          ]),
        ),
      };
    if (path === '/evaluations/list') {
      // The engine's totals (UX gaps 2026-12-23): over the whole filter, byStatus counted before the status filter.
      const status = query.get('status');
      const rows = [fcEvaluation(), fcRefusedEvaluation()].filter((e) => !status || e.status === status);
      return { json: ok({ ...paged(rows), totals: fcEvaluationTotals({ total: rows.length }) }) };
    }
    if (path === '/evaluations/81') return { json: ok(fcEvaluation()) };
    if (path === '/evaluations/82') return { json: ok(fcRefusedEvaluation()) };
    if (/^\/evaluations\/\d+$/.test(path)) return { json: notFound('Evaluation') };
  }
  if (method === 'POST') {
    if (path === '/rebuild') return { json: ok(true, 'Rebuild requested') };
    if (path === '/declare') {
      const anchor = (c.body as { declaration?: { lineage?: { inputs?: { anchor?: string }[] } } })
        ?.declaration?.lineage?.inputs?.[0]?.anchor;
      const diagnostic = anchor === 'fill';
      return {
        json: ok(
          diagnostic ? 44 : 46,
          `Declared declared:x v1: ${diagnostic ? 'Diagnostic (never a predictor)' : 'Predictor'}`,
        ),
      };
    }
    if (path === '/evaluations') {
      const id = (c.body as { candidateEntryId?: number })?.candidateEntryId;
      // idempotent by key, as the engine is: the same key answers the evaluation already stored
      const key = (c.body as { idempotencyKey?: string | null })?.idempotencyKey;
      if (key && id !== 44) {
        const seen = evaluationKeys.get(key);
        if (seen) return { json: ok(seen, 'Evaluation Queued') };
        evaluationKeys.set(key, 83 + evaluationKeys.size);
        return { json: ok(evaluationKeys.get(key)!, 'Evaluation Queued') };
      }
      // A diagnostic candidate is a REFUSAL envelope: -11, data = the stored (Refused) evaluation id.
      return id === 44
        ? {
            json: {
              status: false,
              data: 82,
              responseCode: '-11',
              message:
                'features.diagnosticCandidate: the candidate depends on observations after the decision; evaluate its predictor variant',
            },
          }
        : { json: ok(83, 'Evaluation Queued') };
    }
  }
  return undefined;
}

export const fcSent = (engine: FcEngine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);
