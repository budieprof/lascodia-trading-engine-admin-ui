import { expect, test } from '@playwright/test';

import { chartDenseEngine } from './support/chart-dense-engine';

// P1-LINK (C14) trade-target guard, flag `chart-link-trade-guard` (ON from the 2026-12-26 owner order).
// Guarded: the chart engine is mocked; the ticket's dry run and its send are answered HERE (route.fulfill) and never
// leave the browser, and the gate config sends everything else to a dead proxy, so nothing reaches localhost:5081
// (the live-engine tunnel).
const preview = (accountId: number) => ({
  canSubmit: true,
  refusedReason: null,
  mode: 'Paper',
  account: {
    id: accountId,
    accountId: String(accountId),
    accountName: 'Fixture account',
    accountType: 'Demo',
    currency: 'USD',
    equity: 10_000,
    balance: 10_000,
    riskProfileId: 4,
    riskProfileName: 'RP4',
  },
  manualStrategyId: null,
  symbol: 'EURUSD',
  direction: 'Buy',
  digits: 5,
  pipSize: 0.0001,
  quote: { bid: 1.14856, ask: 1.14866, spreadPips: 1, ageSeconds: 1 },
  entry: 1.14866,
  entryAtMarket: true,
  stopLoss: 1.14566,
  takeProfit: 1.15466,
  stopPips: 30,
  targetPips: 60,
  rewardRisk: 2,
  atr: {
    value: 0.002,
    pips: 20,
    timeframe: 'H1',
    period: 14,
    minStopMultiple: 1,
    minStopLevel: 1.14666,
    stopInAtr: 1.5,
  },
  lots: 0.33,
  lotsAfterRiskCheck: 0.32,
  pipValuePerLot: 10,
  riskMoney: 96,
  riskPctOfEquity: 0.96,
  rewardMoney: 192,
  swap: null,
  exposure: null,
  gates: [
    {
      key: 'tier2',
      name: 'Account risk check (Tier 2)',
      passed: true,
      blocking: true,
      detail: 'ok',
    },
  ],
  notes: [],
});

test.describe('chart readability link trade guard', () => {
  test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });

  test('readability: with the guard on, an order on the active main chart and its own symbol goes through with no extra step', async ({
    page,
    baseURL,
  }) => {
    const mock = await chartDenseEngine(page, baseURL!, { enabled: true });
    // Registered after the mock's own config route, so it wins: both flags on.
    await page.route('**/config.json', (route) =>
      route.fulfill({
        json: {
          apiBaseUrl: 'http://localhost:5081',
          featureFlags: {
            bffAuth: true,
            'chart-readability': { enabled: true },
            'chart-link-trade-guard': { enabled: true },
          },
        },
      }),
    );
    const sends: Record<string, unknown>[] = [];
    let previewAccount = 0;
    await page.route('**/trade-signal/**', async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      if (req.method() === 'POST' && path.endsWith('/trade-signal/preview')) {
        previewAccount = Number(body['tradingAccountId']);
        return route.fulfill({
          json: { data: preview(previewAccount), status: true, message: 'ok', responseCode: '00' },
        });
      }
      if (req.method() === 'POST' && path.endsWith('/trade-signal/manual')) {
        sends.push(body);
        return route.fulfill({
          json: {
            data: {
              mode: 'Paper',
              tradeSignalId: null,
              paperExecutionId: 77,
              manualStrategyId: 9,
              preview: preview(previewAccount),
              message: 'Paper trade 77 opened',
            },
            status: true,
            message: 'ok',
            responseCode: '00',
          },
        });
      }
      return route.abort();
    });
    await page.goto('/chart-analysis');
    const plot = page.locator('app-chart-host .chart-host[tabindex="0"]').first();
    await expect(plot).toBeVisible({ timeout: 20_000 });

    // No click on the chart and no account choice: the main chart is the active pane by default and the account the
    // ticket filled in counts as chosen. The guard adds no step.
    await page.getByTestId('open-ticket').click();
    const submit = page.getByTestId('ticket-submit');
    await expect(submit).toBeEnabled({ timeout: 10_000 });
    await expect(page.getByTestId('ticket-why')).toHaveCount(0);
    await submit.click();
    await expect.poll(() => sends.length).toBe(1);
    expect(sends[0]).toMatchObject({
      symbol: 'EURUSD',
      tradingAccountId: previewAccount,
      mode: 'Paper',
    });
    expect(previewAccount).toBeGreaterThan(0);
    expect(mock.errors).toEqual([]);
  });
});
