import { expect, test } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';
import { instrumentChart } from './support/chart-matrix';

test.use({ serviceWorkers: 'block', deviceScaleFactor: 2 });

for (const [width, height, theme, enabled] of [
  [1440, 900, 'light', true],
  [1440, 900, 'dark', true],
  [1280, 720, 'light', true],
  [1280, 720, 'dark', true],
  [1440, 900, 'light', false],
] as const) {
  const key = [width, height, theme, enabled ? 'on' : 'off'].join('-');
  test('dense chart Linux baseline ' + key, async ({ page, baseURL }) => {
    test.skip(process.platform !== 'linux', 'Linux baselines use the pinned Playwright image');
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: theme });
    const mock = await chartDenseEngine(page, baseURL!, { enabled, orderedScripts: true });
    await page.goto('/chart-analysis');
    await expect(page.locator('app-chart-host canvas').first()).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => mock.requests).toContain('GET paper-trading/executions/chart');
    await expect
      .poll(() => mock.requests.filter((r) => r === 'POST scripting/run').length)
      .toBeGreaterThanOrEqual(2);
    const probe = await instrumentChart(page);
    await expect
      .poll(() =>
        probe.evaluate(
          ({ host }) => host.scriptResults().filter((s) => s.result.run?.outputs).length,
        ),
      )
      .toBe(2);
    expect(await probe.evaluate(({ host }) => host.scriptResults().map((s) => s.key))).toEqual([
      'mine:101',
      'mine:102',
    ]);
    await expect
      .poll(() =>
        probe.evaluate(({ host }) => host.displayData()?.records.size ?? host.markers().length),
      )
      .toBe(120);
    if (enabled) await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // The v2 mirror can still be in the startup view debounce at first paint.
    await page.waitForTimeout(2300);
    await expect(page.getByTestId('layout-status')).not.toHaveText('Saving…');
    await probe.evaluate(async ({ settle }) => {
      await document.fonts.ready;
      await settle();
    });
    if (enabled) {
      const lane = await probe.evaluate(
        ({ host }) =>
          host.chart.paneSize(0).height * host.volume.priceScale().options().scaleMargins.bottom,
      );
      expect(lane).toBeCloseTo(24, 3);
    }
    expect(mock.errors).toEqual([]);
    await expect(page).toHaveScreenshot(key + '.png', {
      // The shell's build/engine footer is not chart UI, and its engine poll races the session's permissions
      // load (no permission yet: "…"; already loaded: the mocked status) — a first-run-only difference.
      mask: [page.locator('app-footer-version-pill')],
      maxDiffPixelRatio: 0,
      maxDiffPixels: 0,
      threshold: 0,
    });
  });
}
