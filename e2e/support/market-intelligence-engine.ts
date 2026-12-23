import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  miComparison,
  miComparisonEpisodeDependent,
  miComparisonNoInterval,
  miComparisonRow,
  miComparisons,
  miConsumers,
  miDecline,
  miDeclines,
  miDetectorErrors,
  miRecord,
  miRecordNull,
  miRecords,
  miRecordStale,
  miStatus,
  miStatusOff,
  miVersions,
} from '../../src/app/features/strategy-intelligence/market/testing/market-fixtures';

export const MI = 'http://localhost:5081/api/v1/lascodia-trading-engine/market-intelligence';
export const MI_AREA = '/strategy-intelligence/market';

export interface MiCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface MiEngine {
  calls: MiCall[];
  /** The module's state (production: off). */
  enabled: boolean;
  /** Idempotency keys of the comparisons queued so far (gap G4). */
  queuedKeys: Set<string>;
  /** Per-test overrides: return a response to short-circuit the defaults. */
  extra?: (c: MiCall) => { status?: number; json: unknown } | undefined;
}

const refused = (message: string, responseCode: string) => ({ status: false, data: null, message, responseCode });

/**
 * The mocked SX-2 API: all 13 `market-intelligence/*` routes are answered here and recorded; nothing reaches an engine.
 * `enabled: false` answers as production does — every switch off, `00` with EMPTY lists and zero counts, and HTTP 503
 * `-503` ("switched off", gap G5 — NOT a permission refusal) on queueing. Unknown ids answer `-14`. As the engine does
 * since gaps G2/G3/G4: `asOf` is honoured on the decline and comparison reads (a flag known later is `-14`; a comparison
 * requested later is `-14`), records filter by `classificationKey` / account / signal / regime, and a repeated
 * `idempotencyKey` answers the first id. A queued comparison (#5) completes on its second read so polling can be seen to
 * stop.
 */
export async function mockMarketEngine(page: Page, init: Partial<MiEngine> = {}): Promise<MiEngine> {
  const engine: MiEngine = { calls: [], enabled: true, queuedKeys: new Set<string>(), ...init };
  await page.route(`${MI}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c: MiCall = {
      method: req.method(),
      path: url.pathname.replace('/api/v1/lascodia-trading-engine/market-intelligence', ''),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    engine.calls.push(c);
    const r = engine.extra?.(c) ?? answer(engine, c);
    if (!r) return route.fulfill({ status: 404, json: refused('not mocked', '-14') });
    return route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  return engine;
}

function answer(e: MiEngine, c: MiCall): { status?: number; json: unknown } | undefined {
  const { method, path } = c;
  const on = e.enabled;
  if (method === 'GET') {
    if (path === '/status') return { json: ok(on ? miStatus() : miStatusOff()) };
    if (path === '/consumers')
      return { json: ok(on ? miConsumers() : miConsumers().map((x) => ({ ...x, records: 0, lastAtUtc: null }))) };
    if (path === '/regime-records/list') {
      const consumer = c.query.get('consumer');
      if (consumer && !miConsumers().some((x) => x.key === consumer)) return { json: refused('Unknown consumer key.', '-11') };
      const tf = c.query.get('timeframe');
      if (tf && !['M1', 'M5', 'M15', 'H1', 'H4', 'D1'].includes(tf)) return { json: refused('Unknown timeframe.', '-11') };
      let rows = on ? miRecords() : [];
      if (consumer) rows = rows.filter((r) => r.consumerKey === consumer);
      const key = c.query.get('classificationKey');
      if (key) rows = rows.filter((r) => r.classificationKey === key);
      const acct = c.query.get('tradingAccountId');
      if (acct) rows = rows.filter((r) => String(r.tradingAccountId) === acct);
      const sig = c.query.get('tradeSignalId');
      if (sig) rows = rows.filter((r) => String(r.tradeSignalId) === sig);
      const regime = c.query.get('regime');
      if (regime) rows = rows.filter((r) => r.regime === regime);
      return { json: ok(paged(rows, rows.length, 1, 50)) };
    }
    let m = /^\/regime-records\/(\d+)$/.exec(path);
    if (m) {
      const all = [miRecord(), miRecordNull(), miRecordStale()];
      const hit = on ? all.find((r) => String(r.id) === m![1]) : null;
      return hit ? { json: ok(hit) } : { json: refused('Regime record not found', '-14') };
    }
    if (path === '/detector-errors/list') {
      let rows = on ? miDetectorErrors() : [];
      const key = c.query.get('classificationKey');
      if (key) rows = rows.filter((r) => r.classificationKey === key);
      return { json: ok(paged(rows, rows.length, 1, 50)) };
    }
    if (path === '/classifier-versions') return { json: ok(on ? miVersions() : []) };
    const asOf = c.query.get('asOf');
    const knownBy = (iso: string) => !asOf || Date.parse(iso) <= Date.parse(asOf);
    if (path === '/decline-flags/list') {
      const rows = (on ? miDeclines() : []).filter((d) => knownBy(d.knownAtUtc)).map((d) => ({ ...d, asOfUtc: asOf }));
      return { json: ok(paged(rows, rows.length, 1, 20)) };
    }
    if (path === '/decline-flags/totals') {
      const rows = (on ? miDeclines() : []).filter((d) => knownBy(d.knownAtUtc));
      const byDiagnosis: Record<string, number> = { Indeterminate: 0, DetectorError: 0, StrategyFailure: 0, Both: 0, NoDecline: 0 };
      for (const d of rows) byDiagnosis[d.diagnosis] += 1;
      return {
        json: ok({ total: rows.length, byDiagnosis, withVersionChange: rows.filter((d) => d.coincidesWithVersionChange).length, asOfUtc: asOf }),
      };
    }
    m = /^\/decline-flags\/(\d+)$/.exec(path);
    if (m) {
      const hit = on ? miDeclines().find((d) => String(d.id) === m![1]) : null;
      if (!hit || !knownBy(hit.knownAtUtc)) return { json: refused('Decline flag not found', '-14') };
      return { json: ok({ ...(m[1] === '3' ? miDecline() : hit), asOfUtc: asOf }) };
    }
    if (path === '/regime-comparisons/list') {
      if (!on) return { json: ok(paged([], 0, 1, 20)) };
      const reads = e.calls.filter((x) => x.path === '/regime-comparisons/list').length;
      // The first read has a Queued and a Running row; from the second read they are Completed.
      const rows =
        reads <= 1
          ? miComparisons()
          : miComparisons().map((r) => (r.status === 'Queued' || r.status === 'Running' ? miComparisonRow({ id: r.id }) : r));
      return { json: ok(paged(rows, rows.length, 1, 20)) };
    }
    m = /^\/regime-comparisons\/(\d+)$/.exec(path);
    if (m) {
      if (!on) return { json: refused('Regime comparison not found', '-14') };
      const id = Number(m[1]);
      if (asOf && Date.parse(asOf) < Date.parse(miComparison().requestedAtUtc))
        return { json: refused('Regime comparison not found', '-14') };
      if (id === 4 || id === 41) return { json: ok(miComparison({ id })) };
      if (id === 5) {
        const reads = e.calls.filter((x) => x.path === '/regime-comparisons/5').length;
        return { json: ok(reads <= 1 ? miComparisons()[0] : miComparison({ id: 5 })) };
      }
      if (id === 9) return { json: ok(miComparisonNoInterval()) };
      if (id === 10) return { json: ok(miComparisonEpisodeDependent()) };
      return { json: refused('Regime comparison not found', '-14') };
    }
  }
  if (method === 'POST') {
    if (/^\/regime-records\/\d+\/interpretations$/.test(path)) return { json: ok(901) };
    if (path === '/regime-comparisons') {
      // A repeated idempotency key answers the comparison it first queued (gap G4), even after the switch went off.
      const key = (c.body as { idempotencyKey?: string } | null)?.idempotencyKey;
      if (key && e.queuedKeys.has(key)) return { json: ok(41) };
      if (on && key) e.queuedKeys.add(key);
      return on
        ? { json: ok(41) }
        : {
            status: 503,
            json: refused('Market Intelligence is switched off for the organisation (Smx:MarketIntelligence:Enabled).', '-503'),
          };
    }
  }
  return undefined;
}

export const miSent = (engine: MiEngine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);
