import { expect, test, type Page } from '@playwright/test';

import { ENGINE, envelope, openLabChart, writesOf } from './support/chart-lab';

/**
 * P2-D · the three opt-in research-ledger overlays on the mocked dense chart. Every RI read is mocked here; the dense
 * engine aborts anything else, and the overlays make no write at all.
 */

const freshness = {
  symbol: 'EURUSD',
  timeframe: 'H1',
  family: null,
  fromUtc: '2026-10-01T00:00:00Z',
  toUtc: '2026-12-01T00:00:00Z',
  state: 'DevelopmentUsed',
  maxEffectiveTrialCount: 7,
  confirmationAllowed: true,
  enforced: false,
  enforceSource: 'default',
  spentAfterTrials: 50,
  knownHistoryFromUtc: null,
  catalogVersion: 1,
  refusal: null,
  buckets: ['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'].map((m, i) => ({
    periodStart: m + 'T00:00:00Z',
    timeframe: 'H1',
    family: 'direction:intraday',
    state: ['Untouched', 'DevelopmentUsed', 'Spent', 'DevelopmentUsed'][i],
    trialCount: i,
    inheritedTrialCount: 0,
    effectiveTrialCount: i * 2,
    exposureCount: i,
    confirmationSpent: i === 2,
    spentBy: null,
    spentAtUtc: null,
    lowerBound: false,
    stored: true,
  })),
};

const row = (id: number, producerKind: string, trialCount: number) => ({
  id,
  producerKind,
  producerKey: `k:${id}`,
  actorKind: 'Person',
  actorId: 'u1',
  mandateId: null,
  symbol: 'EURUSD',
  timeframe: 'H1',
  fromUtc: '2026-10-05T00:00:00Z',
  toUtc: '2026-12-20T00:00:00Z',
  outcomeFamily: 'direction:intraday',
  familyCatalogVersion: 1,
  trialCount,
  outcomesVisible: true,
  purpose: 'Development',
  occurredAtUtc: '2026-12-21T00:00:00Z',
  recordedAtUtc: '2026-12-21T00:00:00Z',
  registered: false,
  registrationId: null,
  backfilled: false,
  sourceRef: null,
  details: null,
});

/**
 * Read-POSTs the dense chart sends on its own (bars, pairs, drawings, events, the hub ticket). `writesOf` in the lead's
 * support does not list them yet (requested); they are named here so anything else still fails the test.
 */
const DENSE_CHART_READ_POSTS = [
  'POST http://localhost:5081/bff/ws-ticket',
  'POST currency-pair/list',
  'POST chart-drawings/list',
  'POST scripting/chart-bars',
  'POST market-data/candle/list',
  'POST economic-event/list',
];
const overlayWrites = (nonGets: readonly string[]) =>
  writesOf(nonGets).filter((r) => !DENSE_CHART_READ_POSTS.includes(r));

async function riMocks(page: Page, seen: string[]) {
  await page.route(ENGINE + 'research-intelligence/**', (route) => {
    const url = route.request().url().replace(ENGINE, '');
    seen.push(route.request().method() + ' ' + url);
    if (route.request().method() !== 'GET') return route.abort();
    if (url.startsWith('research-intelligence/freshness?')) return envelope(route, freshness);
    if (url.startsWith('research-intelligence/exposure/list?')) {
      const lab = url.includes('producerKind=LaboratoryTrial');
      return envelope(route, {
        pager: { totalItemCount: lab ? 1 : 250, currentPage: 1, itemCountPerPage: 200 },
        data: [lab ? row(9, 'LaboratoryTrial', 3) : row(1, 'Backtest', 12)],
      });
    }
    return route.abort();
  });
  await page.route(ENGINE + 'alpha-lab/**', (route) => {
    seen.push(route.request().method() + ' ' + route.request().url().replace(ENGINE, ''));
    return route.abort();
  });
}

test.describe('chart-lab overlays (P2-D)', () => {
  test('chart-lab overlays: all three toggle on with mocked reads and make no write', async ({
    page,
    baseURL,
  }) => {
    const seen: string[] = [];
    const { nonGets } = await openLabChart(page, baseURL!, {
      labRoutes: (p) => riMocks(p, seen),
    });
    await page.getByTestId('chart-lab-toggle').click();
    await page.getByTestId('chart-lab-tab-overlays').click();
    for (const id of ['freshness', 'exposure', 'lab-trials'])
      await expect(page.getByTestId('chart-lab-overlay-toggle-' + id)).not.toBeChecked();
    // Off by default: nothing read.
    await page.waitForTimeout(800);
    expect(seen.filter((s) => s.includes('research-intelligence/'))).toEqual([]);

    await page.getByTestId('chart-lab-overlay-toggle-freshness').check();
    await expect(page.getByTestId('chart-lab-overlay-legend-freshness')).toBeVisible();
    await expect(page.getByTestId('chart-lab-overlay-bucket-2')).toContainText(
      'Spent · confirmation spent',
    );

    await page.getByTestId('chart-lab-overlay-toggle-exposure').check();
    await expect(page.getByTestId('chart-lab-overlay-row-exposure-1')).toContainText(
      'Backtest · 12 trials',
    );
    await expect(page.getByTestId('chart-lab-overlay-capped-exposure')).toHaveText(
      'capped: 1 of 250',
    );

    await page.getByTestId('chart-lab-overlay-toggle-lab-trials').check();
    await expect(page.getByTestId('chart-lab-overlay-row-lab-trials-9')).toContainText(
      'LaboratoryTrial · 3 trials',
    );

    const reads = seen.filter((s) => s.startsWith('GET research-intelligence/'));
    expect(reads.some((s) => s.startsWith('GET research-intelligence/freshness?symbol='))).toBe(
      true,
    );
    expect(reads.some((s) => /exposure\/list\?.*itemCountPerPage=200/.test(s))).toBe(true);
    expect(reads.some((s) => s.includes('producerKind=LaboratoryTrial'))).toBe(true);
    expect(seen.filter((s) => !s.startsWith('GET '))).toEqual([]);

    // Toggles persist across a reload.
    await page.reload();
    await page.getByTestId('chart-lab-toggle').click();
    await page.getByTestId('chart-lab-tab-overlays').click();
    await expect(page.getByTestId('chart-lab-overlay-toggle-exposure')).toBeChecked();

    expect(overlayWrites(nonGets)).toEqual([]);
    expect(nonGets.filter((r) => /research-intelligence|alpha-lab/.test(r))).toEqual([]);
  });

  test('chart-lab overlays: flag off shows no toggle and makes no lab or RI request', async ({
    page,
    baseURL,
  }) => {
    const seen: string[] = [];
    await openLabChart(page, baseURL!, { flag: false, labRoutes: (p) => riMocks(p, seen) });
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('chart-lab-toggle')).toHaveCount(0);
    expect(seen).toEqual([]);
  });
});
