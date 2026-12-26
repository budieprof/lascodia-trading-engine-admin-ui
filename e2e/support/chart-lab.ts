import { expect, type Page, type Route } from '@playwright/test';

import { chartDenseEngine } from './chart-dense-engine';

/**
 * P2 (chart-lab) e2e support, owned by the P2 lead. Opens the mocked dense chart with `chart-lab` ON.
 *
 * NETWORK GUARD. `localhost:5081` may be a tunnel to the LIVE engine. `chartDenseEngine` aborts every request that is
 * not a local static GET and answers the engine origin from mocks; Chromium runs behind a dead proxy
 * (`playwright.chart.config.ts`). Each lab spec routes its own `alpha-lab/**` and `research-intelligence/**` mocks
 * through `labRoutes` (installed before navigation) and asserts, with `nonGets`, that every non-GET it saw is one of
 * the mocked laboratory or RI calls it expected — never an order, position or settings route. The dense session holds
 * every permission; permission states are covered by each track's vitest component specs.
 */
export const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine/';

export interface LabChartOptions {
  /** Install the spec's own lab / RI mocks (registered after the dense engine, so they win). */
  labRoutes?: (page: Page) => Promise<void>;
  /** The flag, ON by default; `false` asserts the flag-off page. */
  flag?: boolean;
}

export async function openLabChart(page: Page, baseURL: string, options: LabChartOptions = {}) {
  const mock = await chartDenseEngine(page, baseURL, { enabled: true });
  await page.route('**/config.json', (route) =>
    route.fulfill({
      json: {
        apiBaseUrl: 'http://localhost:5081',
        featureFlags: {
          bffAuth: true,
          'chart-readability': { enabled: true },
          'chart-lab': { enabled: options.flag ?? true },
        },
      },
    }),
  );
  const nonGets: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().startsWith('http://localhost:5081/'))
      nonGets.push(r.method() + ' ' + r.url().replace(ENGINE, ''));
  });
  if (options.labRoutes) await options.labRoutes(page);
  await page.goto('/chart-analysis');
  const plot = page.locator('app-chart-host .chart-host[tabindex="0"]').first();
  await expect(plot).toBeVisible({ timeout: 20_000 });
  return { ...mock, plot, nonGets };
}

/**
 * Read-POSTs the dense chart sends on its own: the four of NFR-CH01, the fixture's scripting runs and bars, and the
 * page's other list reads. `bff/ws-ticket` sits outside the engine prefix, so it keeps its full URL.
 */
export const READ_POSTS = [
  'position/list',
  'order/list',
  'strategy/list',
  'trading-account/list',
  'scripting/run',
  'scripting/chart-bars',
  'currency-pair/list',
  'chart-drawings/list',
  'market-data/candle/list',
  'economic-event/list',
  'http://localhost:5081/bff/ws-ticket',
];

/** Non-GETs seen, without the allowed read-POSTs. */
export function writesOf(nonGets: readonly string[]): string[] {
  return nonGets.filter(
    (r) => !READ_POSTS.some((p) => r === 'POST ' + p || r.startsWith('POST ' + p + '?')),
  );
}

/** Answer one engine route with an envelope. */
export function envelope(route: Route, data: unknown, over: Record<string, unknown> = {}) {
  return route.fulfill({
    json: { status: true, message: 'ok', responseCode: '00', data, ...over },
  });
}

/** Answer a plain 404 without an envelope: "not on this engine". */
export function notOnEngine(route: Route) {
  return route.fulfill({ status: 404, body: '' });
}
