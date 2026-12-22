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
  /** Per-test overrides: return a response to short-circuit the defaults. */
  extra?: (c: MiCall) => { status?: number; json: unknown } | undefined;
}

const refused = (message: string, responseCode: string) => ({ status: false, data: null, message, responseCode });

/**
 * The mocked SX-2 API: all 12 `market-intelligence/*` routes are answered here and recorded; nothing reaches an engine.
 * `enabled: false` answers as production does — every switch off, `00` with EMPTY lists and zero counts, and `-403`
 * ("not enabled", NOT a permission refusal) on queueing. Unknown ids answer `-14`. A queued comparison (#5) completes
 * on its second read so the list / detail polling can be seen to stop.
 */
export async function mockMarketEngine(page: Page, init: Partial<MiEngine> = {}): Promise<MiEngine> {
  const engine: MiEngine = { calls: [], enabled: true, ...init };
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
      return { json: ok(paged(rows, rows.length, 1, 50)) };
    }
    let m = /^\/regime-records\/(\d+)$/.exec(path);
    if (m) {
      const all = [miRecord(), miRecordNull(), miRecordStale()];
      const hit = on ? all.find((r) => String(r.id) === m![1]) : null;
      return hit ? { json: ok(hit) } : { json: refused('Regime record not found', '-14') };
    }
    if (path === '/detector-errors/list') return { json: ok(paged(on ? miDetectorErrors() : [], on ? 3 : 0, 1, 50)) };
    if (path === '/classifier-versions') return { json: ok(on ? miVersions() : []) };
    if (path === '/decline-flags/list') return { json: ok(paged(on ? miDeclines() : [], on ? 5 : 0, 1, 20)) };
    m = /^\/decline-flags\/(\d+)$/.exec(path);
    if (m) {
      const hit = on ? miDeclines().find((d) => String(d.id) === m![1]) : null;
      return hit ? { json: ok(m[1] === '3' ? miDecline() : hit) } : { json: refused('Decline flag not found', '-14') };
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
    if (path === '/regime-comparisons')
      return on
        ? { json: ok(41) }
        : { json: refused('Market Intelligence is not enabled for the organisation (Smx:MarketIntelligence:Enabled).', '-403') };
  }
  return undefined;
}

export const miSent = (engine: MiEngine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);
