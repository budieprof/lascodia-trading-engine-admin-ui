import type { Page, Route } from '@playwright/test';

import { ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  labAttribution,
  labCalibration,
  labCoalitionsDto,
  labExhaustedSummary,
  labInvestigation,
  labRunningInvestigation,
  labRunningSummary,
  labSettingsOff,
  labSettingsOn,
  labSummary,
  labSyntheticSetSummaries,
  labSyntheticSets,
  labTrials,
} from '../../src/app/features/research-studio/laboratory/testing/lab-fixtures';
import type { LabSettingsWire } from '../../src/app/features/research-studio/laboratory/types/lab.types';

export const LAB = 'http://localhost:5081/api/v1/lascodia-trading-engine/alpha-lab';

export interface LabCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

export interface LabEngine {
  calls: LabCall[];
  /** `unserved` = this engine build has no alpha-lab routes (plain 404, no envelope) — production today. */
  mode: 'served' | 'unserved';
  settings: LabSettingsWire;
  /** Hosts other than localhost the page tried to reach (each was aborted). */
  blocked: string[];
}

const refused = (message: string, responseCode: string) => ({
  status: false,
  data: null,
  message,
  responseCode,
});

/**
 * Isolation for every laboratory spec: any request that leaves localhost is ABORTED and recorded (the network guard of
 * `tools/visual-review/read-posts.js`, stricter: nothing non-local at all). `localhost:5081` on the laptop is a tunnel
 * to the LIVE engine — every call to it is answered by `signIn`'s catch-all or by this mock, never forwarded.
 */
export async function guardNetwork(page: Page, engine: Pick<LabEngine, 'blocked'>): Promise<void> {
  // Google Fonts is answered locally (empty CSS) by `signIn`'s isolation and never reaches the network; leave it to that.
  const fonts = /^fonts\.(googleapis|gstatic)\.com$/;
  await page.route(
    (url) =>
      url.hostname !== 'localhost' && url.hostname !== '127.0.0.1' && !fonts.test(url.hostname),
    async (route) => {
      engine.blocked.push(new URL(route.request().url()).host);
      await route.abort();
    },
  );
}

/**
 * The mocked Alpha Research Laboratory API (plan §5.9 routes, LW-F's `AlphaLabController`, shapes as assumed in
 * `types/lab.types.ts`): investigations #21 (completed attribution) and #22 (running calibration), attribution #7 with
 * 64 coalitions, calibration run #3, synthetic set #3, and the switches (default: everything off — the shipped state).
 * Writes answer as the engine would: cancel → true (#22 then reads Cancelled), PUT settings → the new layered view.
 * Every call is recorded; nothing reaches an engine.
 */
export async function mockLabEngine(page: Page, init: Partial<LabEngine> = {}): Promise<LabEngine> {
  const engine: LabEngine = {
    calls: [],
    mode: 'served',
    settings: labSettingsOff(),
    blocked: [],
    ...init,
  };
  await guardNetwork(page, engine);
  let cancelled = false;
  await page.route(`${LAB}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const c: LabCall = {
      method: req.method(),
      path: url.pathname.replace('/api/v1/lascodia-trading-engine/alpha-lab', ''),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    engine.calls.push(c);
    if (engine.mode === 'unserved') return route.fulfill({ status: 404, body: '' });
    const r = answer(
      engine,
      c,
      () => (cancelled = true),
      () => cancelled,
    );
    if (!r) return route.fulfill({ json: refused('Not found', '-14') });
    return route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  return engine;
}

function answer(
  e: LabEngine,
  c: LabCall,
  cancel: () => void,
  isCancelled: () => boolean,
): { status?: number; json: unknown } | undefined {
  const { method, path } = c;
  if (method === 'GET') {
    if (path === '/settings') return { json: ok(e.settings) };
    if (path === '/investigations') {
      const rows = [
        labSummary(),
        { ...labRunningSummary(), status: isCancelled() ? 'Cancelled' : 'Running' },
        labExhaustedSummary(),
      ];
      const k = c.query.get('kind');
      const o = c.query.get('outcome');
      return {
        json: ok(
          paged(
            rows.filter((r) => (!k || r.kind === k) && (!o || r.outcome === o)),
            undefined,
            1,
            25,
          ),
        ),
      };
    }
    if (path === '/investigations/21') return { json: ok(labInvestigation()) };
    if (path === '/investigations/22')
      return {
        json: ok({ ...labRunningInvestigation(), status: isCancelled() ? 'Cancelled' : 'Running' }),
      };
    if (path === '/investigations/21/trials') {
      // 64 trials paged at 50, as the engine pages them.
      const pg = Math.max(
        1,
        Number(c.query.get('currentPage') ?? c.query.get('filter.currentPage')) || 1,
      );
      const all = labTrials();
      return { json: ok(paged(all.slice((pg - 1) * 50, pg * 50), all.length, pg, 50)) };
    }
    if (path === '/investigations/22/trials') return { json: ok(paged([], 0, 1, 50)) };
    if (path === '/attributions/7') return { json: ok(labAttribution()) };
    if (path === '/attributions/7/coalitions') return { json: ok(labCoalitionsDto()) };
    if (path === '/synthetic-sets')
      return { json: ok(paged(labSyntheticSetSummaries(), undefined, 1, 25)) };
    if (path === '/synthetic-sets/3') return { json: ok(labSyntheticSets()[0]) };
    if (path === '/calibrations/3') return { json: ok(labCalibration()) };
    return undefined;
  }
  if (method === 'POST' && path === '/investigations/22/cancel') {
    cancel();
    return { json: ok(true) };
  }
  if (method === 'PUT' && path === '/settings') {
    const body = (c.body ?? {}) as Record<string, unknown>;
    e.settings = layered(e.settings, body);
    return { json: ok(e.settings) };
  }
  if (method !== 'GET') return { status: 405, json: refused('Not allowed in the mock', '-405') };
  return undefined;
}

const SWITCHES = [
  'enabled',
  'attributionEnabled',
  'syntheticLabEnabled',
  'calibrationEnabled',
  'investigationsEnabled',
  'autoAttributeOnNoSurvivor',
] as const;

/**
 * `PUT settings` answered as the engine does: the organisation's changed switches and `paused` (stored as
 * `organisationPaused`) applied, then the layered view recomputed — effective = platform master AND platform switch AND
 * organisation switch AND (for a capability) the organisation's master, all held while the organisation is paused.
 */
function layered(cur: LabSettingsWire, body: Record<string, unknown>): LabSettingsWire {
  const org: Record<string, unknown> = { ...cur };
  for (const k of SWITCHES) if (typeof body[k] === 'boolean') org[k] = body[k];
  const paused = typeof body['paused'] === 'boolean' ? body['paused'] : cur.organisationPaused;
  const platform = (cur.platform ?? {}) as Record<string, boolean>;
  const on = (k: (typeof SWITCHES)[number]) =>
    cur.platformEnabled === true &&
    platform[k] === true &&
    org[k] === true &&
    (k === 'enabled' || org['enabled'] === true) &&
    !paused;
  const effective = Object.fromEntries(SWITCHES.map((k) => [k, on(k)]));
  return {
    ...(org as unknown as LabSettingsWire),
    organisationPaused: paused as boolean,
    effective: effective as LabSettingsWire['effective'],
    version: (cur.version ?? 0) + 1,
  };
}

export { labSettingsOn };
