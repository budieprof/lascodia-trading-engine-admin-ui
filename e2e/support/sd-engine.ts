import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  sdAllowance,
  sdAttempt,
  sdCampaign,
  sdCampaignSummary,
  sdCatalogue,
  sdComparison,
  sdConfirmation,
  sdDesignWire,
  sdExecution,
  sdFamilies,
  sdFamilyDetail,
  sdFreshness,
  sdHandedOffReport,
  sdHandoff,
  sdRejectedAttempt,
  sdSettings,
  sdSettingsOff,
  sdSettingsOn,
  sdShortlist,
} from '../../src/app/features/research-studio/discovery/testing/sd-fixtures';
import type {
  DiscoverySettings,
  DiscoverySwitch,
  SdCampaignReportWire,
} from '../../src/app/features/research-studio/discovery/types/sd.types';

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
  /** `GET campaigns/7/report` (default: a handed-off campaign — confirmed, forecast null as the engine sends it today). */
  report: SdCampaignReportWire;
  extra?: (c: SdCall) => { status?: number; json: unknown } | undefined;
}

const refused = (message: string, responseCode: string) => ({
  status: false,
  data: null,
  message,
  responseCode,
});

/**
 * The mocked strategy discovery API — the routes the engine serves (`StrategyDiscoveryController` +
 * `StrategyDiscoveryCampaignController`), answering with the engine's wire shapes (stored JSON columns in their writers'
 * casing) — and the two RI reads the brief uses (design record, freshness). Every call is recorded; nothing reaches an
 * engine. Writes answer as the engine would: lifecycle → true, fork → a new id, replay → a linked campaign (idempotent
 * per request key), revision → design #32, settings → the layered view; a switched-off capability → HTTP 503 `-503`.
 */
export async function mockSdEngine(page: Page, init: Partial<SdEngine> = {}): Promise<SdEngine> {
  const engine: SdEngine = {
    calls: [],
    settings: sdSettingsOff(),
    report: sdHandedOffReport(),
    ...init,
  };
  replays.clear();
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
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename=sd-design-31-replay.zip',
          'X-Manifest-SHA256': 'm4n1f3st00aa11bb22cc33dd',
          'Access-Control-Expose-Headers': 'X-Manifest-SHA256',
        },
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

const off = (why: string) => ({ status: 503, json: refused(why, '-503') });

/** The engine's capability check (`IStrategyDiscoverySwitches.CheckAsync`): effective, else 503 `-503`. */
function gate(e: SdEngine, key: DiscoverySwitch): { status: number; json: unknown } | null {
  return e.settings.effective[key]
    ? null
    : off(`This strategy discovery capability is not enabled for this organisation (${key}).`);
}

const replays = new Map<string, number>();

function answer(e: SdEngine, c: SdCall): { status?: number; json: unknown } | undefined {
  const { method, path } = c;
  if (method === 'GET') {
    if (path === '/settings') return { json: ok(e.settings) };
    if (path === '/allowance') return { json: ok(sdAllowance()) };
    if (path === '/catalogue') return { json: ok(sdCatalogue()) };
    if (path === '/campaigns') return { json: ok(paged([sdCampaignSummary()])) };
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
    if (path === '/families/2') return { json: ok(sdFamilyDetail()) };
    if (path === '/campaigns/7/shortlist') return { json: ok(sdShortlist()) };
    if (path === '/campaigns/7/report') return { json: ok(e.report) };
    if (path === '/confirmations/9') return { json: ok(sdConfirmation()) };
    if (path === '/handoffs/4') return { json: ok(sdHandoff()) };
    if (path === '/designs/31') return { json: ok(sdDesignWire()) };
    if (path === '/designs/30')
      return { json: ok(sdDesignWire({ designId: 30, parentDesignId: null })) };
    if (path === '/designs/31/compare/30') {
      if (!c.query.get('fromUtc') || !c.query.get('toUtc'))
        return { json: refused('fromUtc and toUtc are required', '-11') };
      return gate(e, 'builderEnabled') ?? { json: ok(sdComparison()) };
    }
    if (
      /^\/campaigns\/\d+$/.test(path) ||
      /^\/designs\/\d+$/.test(path) ||
      /^\/families\/\d+$/.test(path)
    )
      return { json: refused('Not found', '-14') };
  }
  if (method === 'POST') {
    if (/^\/campaigns\/7\/(pause|cancel)$/.test(path)) return { json: ok(true) };
    if (path === '/campaigns/7/resume') return gate(e, 'campaignsEnabled') ?? { json: ok(true) };
    if (path === '/campaigns/7/fork') return gate(e, 'campaignsEnabled') ?? { json: ok(8) };
    if (path === '/campaigns/7/replay') {
      const g = gate(e, 'campaignsEnabled');
      if (g) return g;
      const key = (c.body as { requestKey?: string } | null)?.requestKey ?? 'replay-of:7';
      const made = replays.get(key);
      if (made)
        return {
          json: ok({
            replayCampaignId: made,
            created: false,
            message: `Replay campaign #${made} already exists for this request.`,
          }),
        };
      replays.set(key, 9);
      return {
        json: ok({
          replayCampaignId: 9,
          created: true,
          message: 'Replay campaign #9 commissioned.',
        }),
      };
    }
    if (path === '/campaigns') {
      const g = gate(e, 'campaignsEnabled');
      if (g) return g;
      const body = c.body as { startingPoint?: string } | null;
      if (body?.startingPoint === 'PortfolioNeed')
        return {
          json: refused(
            'startingPoint is Discover, Template or Improve (a portfolio-need campaign is commissioned by Portfolio Intelligence)',
            '-11',
          ),
        };
      return {
        json: {
          status: false,
          data: {
            campaignId: null,
            created: false,
            refusal: 'Already answered by finding #9.',
            immediateOutcome: 'StoppedDuplicate',
          },
          message: 'Already answered by finding #9.',
          responseCode: '-11',
        },
      };
    }
    if (path === '/designs/31/revisions')
      return (
        gate(e, 'builderEnabled') ?? {
          json: ok({
            designId: 32,
            sourceHash: 'ffeeddccbbaa',
            configurationHash: 'c',
            problems: [],
            locks: [
              {
                blockId: 'entry.trigger',
                verdict: 'Held',
                changedSymbols: [],
                splitProposal: null,
              },
            ],
          }),
        }
      );
    if (path === '/designs/31/evaluate') {
      const body = c.body as { fromUtc?: string; toUtc?: string } | null;
      if (!body?.fromUtc || !body?.toUtc)
        return { json: refused('fromUtc and toUtc are required', '-11') };
      return (
        gate(e, 'builderEnabled') ?? {
          json: ok(
            sdExecution({
              window: {
                fromUtc: body.fromUtc,
                toUtc: body.toUtc,
                purpose: 'Development',
                foldIndex: null,
              },
            }),
          ),
        }
      );
    }
  }
  if (method === 'PUT' && path === '/settings') {
    const body = (c.body ?? {}) as Partial<Record<DiscoverySwitch, boolean>> & { reason?: string };
    if (!body.reason) return { status: 400, json: refused('Reason must not be empty.', '-11') };
    const org: Partial<Record<DiscoverySwitch, boolean>> = {};
    for (const s of e.settings.switches) {
      const name = s.key.replace('StrategyDiscovery:', '');
      const k = (name.charAt(0).toLowerCase() + name.slice(1)) as DiscoverySwitch;
      if (k !== ('paused' as DiscoverySwitch)) org[k] = body[k] ?? s.organisation;
    }
    const platform = Object.fromEntries(
      e.settings.switches.map((s) => {
        const name = s.key.replace('StrategyDiscovery:', '');
        return [name.charAt(0).toLowerCase() + name.slice(1), s.platform];
      }),
    ) as Partial<Record<DiscoverySwitch, boolean>>;
    e.settings = sdSettings({
      org,
      platform,
      paused: e.settings.organisationPaused,
      workerEnabled: e.settings.workerEnabled,
      exposureCaptureEnabled: e.settings.exposureCaptureEnabled,
    });
    return { json: ok(e.settings) };
  }
  return undefined;
}

export const sdSent = (engine: SdEngine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);

export { sdSettingsOn };
