import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  sdAllowance,
  sdAttempt,
  sdCampaign,
  sdCatalogue,
  sdComparison,
  sdDesignDto,
  sdFamilies,
  sdFamilyDetail,
  sdFreshness,
  sdRejectedAttempt,
  sdReport,
  sdSettingsOff,
  sdSettingsOn,
  sdShortlist,
} from '../../src/app/features/research-studio/discovery/testing/sd-fixtures';
import type { DiscoverySettings } from '../../src/app/features/research-studio/discovery/types/sd.types';

export const SD = 'http://localhost:5081/api/v1/lascodia-trading-engine/strategy-discovery';
const RI = 'http://localhost:5081/api/v1/lascodia-trading-engine/research-intelligence';

export interface SdCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
export interface SdEngine {
  calls: SdCall[];
  /** The organisation's switches (default: everything off — the shipped state). */
  settings: DiscoverySettings;
  extra?: (c: SdCall) => { status?: number; json: unknown } | undefined;
}

const refused = (message: string, responseCode: string) => ({
  status: false,
  data: null,
  message,
  responseCode,
});

/**
 * The mocked strategy discovery API (plan §5.15, plus the assumed `allowance`, `replay-manifest` and campaign `replay`
 * routes) and the two RI reads the brief uses (design record, freshness). Every call is recorded; nothing reaches an
 * engine. Writes answer as the engine would: lifecycle → true, fork → a new id, revision → design #32.
 */
export async function mockSdEngine(page: Page, init: Partial<SdEngine> = {}): Promise<SdEngine> {
  const engine: SdEngine = { calls: [], settings: sdSettingsOff(), ...init };
  await page.route(`${SD}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c: SdCall = {
      method: req.method(),
      path: url.pathname.replace('/api/v1/lascodia-trading-engine/strategy-discovery', ''),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    engine.calls.push(c);
    if (c.path.endsWith('/replay-package'))
      return route.fulfill({
        status: 200,
        body: 'PK-zip',
        headers: { 'Content-Type': 'application/zip', 'X-Content-SHA256': 'abc123abc123abc123' },
      });
    const r = engine.extra?.(c) ?? answer(engine, c);
    if (!r) return route.fulfill({ status: 404, json: refused('not mocked', '-14') });
    return route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  await page.route(`${RI}/designs/12`, (route) =>
    route.fulfill({
      json: ok({
        summary: { id: 12, title: 'Breakout design', status: 'Frozen' },
        decision: 'hand off or not',
        currentDefault: 'keep',
        smallestMaterialDifference: 'a later session window',
        precedentDescriptorId: 88,
        precedentHidden: false,
        document: {
          mechanism: 'Liquidity builds before London and releases on the break.',
          precedent: { key: 'gbpusd-h1-breakout' },
          rivals: [
            {
              explanation: 'Costs explain the apparent pattern',
              predictionIfMechanismAbsent: 'no gain before costs',
            },
          ],
          discriminating: {
            observation: 'Compare price movement before costs with the recorded spread.',
            falsifier: 'no gain before costs',
          },
          cost: { cheaperFirst: 'the matched random baseline' },
        },
        windowFromUtc: '2024-01-01T00:00:00Z',
        windowToUtc: '2025-12-31T23:00:00Z',
        computeSecondsEstimate: 3600,
        tokensEstimate: 0,
        exposureBucketsEstimate: 4,
      }),
    }),
  );
  await page.route(`${RI}/freshness**`, (route) => route.fulfill({ json: ok(sdFreshness()) }));
  return engine;
}

function answer(e: SdEngine, c: SdCall): { status?: number; json: unknown } | undefined {
  const { method, path } = c;
  if (method === 'GET') {
    if (path === '/settings') return { json: ok(e.settings) };
    if (path === '/allowance') return { json: ok(sdAllowance()) };
    if (path === '/catalogue') return { json: ok(sdCatalogue()) };
    if (path === '/campaigns') return { json: ok(paged([sdCampaign()])) };
    if (path === '/campaigns/7') return { json: ok(sdCampaign()) };
    if (path === '/campaigns/7/attempts') {
      const rows = [sdAttempt(), sdRejectedAttempt()];
      const o = c.query.get('outcome');
      return {
        json: ok(
          paged(o === 'rejected' ? rows.filter((r) => r.outcome !== 'Evaluated') : rows, 60),
        ),
      };
    }
    if (path === '/campaigns/7/families') return { json: ok(sdFamilies()) };
    if (path === '/campaigns/7/families/2') return { json: ok(sdFamilyDetail()) };
    if (path === '/campaigns/7/shortlist') return { json: ok(sdShortlist()) };
    if (path === '/campaigns/7/report') return { json: ok(sdReport()) };
    if (path === '/designs/31') return { json: ok(sdDesignDto()) };
    if (path === '/designs/30')
      return { json: ok(sdDesignDto({ designId: 30, parentDesignId: null, lockVerdicts: [] })) };
    if (path === '/designs/31/compare/30') return { json: ok(sdComparison()) };
    if (path === '/designs/31/replay-manifest')
      return { json: ok({ manifestDigest: 'm4n1f3st', manifestJson: '{"schema":"sd-replay/1"}' }) };
    if (/^\/campaigns\/\d+$/.test(path) || /^\/designs\/\d+$/.test(path))
      return { json: refused('Not found', '-14') };
  }
  if (method === 'POST') {
    if (/^\/campaigns\/7\/(pause|resume|cancel)$/.test(path)) return { json: ok(true) };
    if (path === '/campaigns/7/fork') return { json: ok(8) };
    if (path === '/campaigns/7/replay')
      return { json: ok({ replayCampaignId: 9, message: 'Replay queued.' }) };
    if (path === '/campaigns')
      return {
        json: {
          status: false,
          data: {
            campaignId: null,
            created: false,
            refusal: 'Already answered by finding #9.',
            immediateOutcome: 'StoppedDuplicate',
          },
          message: 'refused',
          responseCode: '-11',
        },
      };
    if (path === '/designs/31/revisions')
      return {
        json: ok({
          designId: 32,
          sourceHash: 'ffeeddccbbaa',
          configurationHash: 'c',
          problems: [],
          locks: [],
        }),
      };
    if (path === '/designs/31/evaluate') return { json: ok(sdDesignDto().lastEvaluation) };
  }
  if (method === 'PUT' && path === '/settings') {
    e.settings = { ...e.settings, ...(c.body as Partial<DiscoverySettings>) };
    return { json: ok(e.settings) };
  }
  return undefined;
}

export const sdSent = (engine: SdEngine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);

export { sdSettingsOn };
