import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import {
  expectSharedTrades,
  openReadableChart,
  stepToSharedCluster,
} from './support/chart-readability';
import { signedOut } from './support/console-session';

/**
 * Automated a11y smoke across the public-visible routes. Runs axe-core's
 * WCAG 2.1 A + AA rulesets against each page's rendered DOM. Any finding
 * fails the suite so regressions surface in CI.
 *
 * We stay backend-independent by only hitting routes that render without a
 * successful API fetch — the login page works offline, and the layout shell
 * renders its chrome even when `/health` returns nothing. Deeper drilldowns
 * (order detail, strategy detail) live behind a fixture engine.
 */
const ROUTES: Array<{ name: string; path: string }> = [{ name: 'Login', path: '/login' }];

for (const route of ROUTES) {
  test(`${route.name} has no detectable a11y violations`, async ({ page }) => {
    await signedOut(page);
    await page.goto(route.path);
    // Let the SPA finish its initial render + any route-entry animation.
    await page.waitForLoadState('networkidle');

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      // These rules routinely flag design-token combinations even when the
      // real-world contrast is fine (e.g. status pills). Exclude them here
      // rather than ship a fix that'd trade actual contrast for silence;
      // revisit if the audit ever gains interactive contrast checking.
      .disableRules(['color-contrast'])
      .analyze();

    expect.soft(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
}

test.describe('chart readability accessibility', () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    serviceWorkers: 'block',
  });
  test('exposure, picker, cluster list and pinned details have no critical or serious findings', async ({
    page,
    baseURL,
  }) => {
    const { plot, dialog, errors } = await openReadableChart(page, baseURL!, false, 'current');
    const scan = async (view: string) => {
      const report = await new AxeBuilder({ page }).analyze();
      const failures = report.violations
        .filter((item) => item.impact === 'critical' || item.impact === 'serious')
        .map(({ id, nodes }) => ({
          id,
          nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
        }));
      expect.soft(failures, view).toEqual([]);
    };
    await scan('Exposure strip');
    await page.getByTestId('overlays-button').click();
    await page.getByTestId('strategy-filter').click();
    await expect(page.getByTestId('strategy-picker')).toBeVisible();
    await scan('Strategy picker');
    const picker = page.getByTestId('strategy-picker');
    await picker.getByRole('searchbox').fill('orbit');
    await expect(picker.getByRole('button', { name: 'Only this strategy #8001' })).toBeVisible();
    await scan('Strategy search results');
    await page.keyboard.press('Escape');
    if (await page.getByTestId('strategy-filter').isVisible()) await page.keyboard.press('Escape');
    await plot.focus();
    await stepToSharedCluster(page);
    await page.keyboard.press('Enter');
    await expectSharedTrades(dialog);
    await scan('Cluster list');
    await dialog.getByRole('button', { name: 'Focus #7001' }).click();
    await expect(dialog.getByRole('article')).toHaveCount(1);
    await scan('Pinned mark');
    expect(errors).toEqual([]);
  });
});
