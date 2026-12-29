import { expect, test } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';

test.use({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });

test('a symbol list that cannot be loaded is said in the symbol menu, and the chart keeps working', async ({
  page,
  baseURL,
}) => {
  const uncaught: string[] = [];
  page.on('console', (m) => {
    if (m.text().includes('[GlobalErrorHandler]')) uncaught.push(m.text());
  });
  page.on('pageerror', (e) => uncaught.push(String(e)));
  await chartDenseEngine(page, baseURL!, { enabled: true });
  await page.route('**/currency-pair/list', (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto('/chart-analysis');
  await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD', {
    timeout: 20_000,
  });
  const menu = page.locator('.symbol-button').first();
  await menu.click();
  await expect(page.locator('.menu-empty')).toHaveText(
    'The symbol list could not be loaded. The chart keeps working.',
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu-empty')).toHaveCount(0);
  await expect(page.locator('app-chart-host .chart-host').first()).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(uncaught).toEqual([]);
});
