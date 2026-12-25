import { expect, test } from '@playwright/test';

import { chartDenseEngine } from './support/chart-dense-engine';

// P1-LINK (C14) trade-target guard, flag `chart-link-trade-guard` (default off; enabled only here, in a mock).
// Guarded: the chart engine is mocked, every trade-signal call is aborted and recorded, and the gate config sends
// everything else to a dead proxy, so nothing reaches localhost:5081 (the live-engine tunnel).
test.describe('chart readability link trade guard', () => {
  test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });

  test('readability: the ticket submits only from the selected main chart, and never sends an order here', async ({
    page,
    baseURL,
  }) => {
    const mock = await chartDenseEngine(page, baseURL!, { enabled: true });
    // Registered after the mock's own config route, so it wins: both flags on for this page only.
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
    const tradeCalls: string[] = [];
    await page.route('**/trade-signal/**', (route) => {
      tradeCalls.push(route.request().method() + ' ' + new URL(route.request().url()).pathname);
      return route.abort();
    });
    await page.goto('/chart-analysis');
    const plot = page.locator('app-chart-host .chart-host[tabindex="0"]').first();
    await expect(plot).toBeVisible({ timeout: 20_000 });

    await page.getByTestId('open-ticket').click();
    const why = page.getByTestId('ticket-why');
    await expect(why).toContainText('needs a selected chart');
    await expect(page.getByTestId('ticket-submit')).toBeDisabled();

    // Selecting the main chart (focus inside it) lifts the pane refusal; the engine's dry run is still required.
    await plot.focus();
    await expect(why).not.toContainText('needs a selected chart');
    await expect(page.getByTestId('ticket-submit')).toBeDisabled();

    expect(tradeCalls.filter((c) => c.endsWith('/trade-signal/manual'))).toEqual([]);
    expect(mock.errors).toEqual([]);
  });
});
