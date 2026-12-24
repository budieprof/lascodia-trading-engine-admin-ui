import { expect, test } from '@playwright/test';
import { observeChartLabels, measurePan } from '../tools/visual-review/chart-dense-measure';
import { chartDenseEngine } from './support/chart-dense-engine';
import { DENSE_LAYOUT } from '../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });

test('R0 opens a future layout with its v2 mirrors and existing chart controls', async ({
  page,
  baseURL,
}) => {
  const state = {
    ...DENSE_LAYOUT,
    v: 4,
    display: { fit: 'orders' as const, strategyFilter: { ids: [1208] }, future: ['unrecognised'] },
    overlays: { ...DENSE_LAYOUT.overlays, paperStrategies: [1208] },
    future: { labels: true },
  };
  const mock = await chartDenseEngine(page, baseURL!, { state });
  await page.goto('/chart-analysis');
  await expect(page.locator('app-chart-host canvas').first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => mock.requests).toContain('GET paper-trading/executions/chart');
  await expect
    .poll(() => mock.requests.filter((r) => r === 'POST scripting/run').length)
    .toBeGreaterThanOrEqual(2);
  await page.getByTestId('overlays-button').click();
  await expect(page.getByTestId('paper-strategy-filter')).toHaveValue('1208');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('paper-strategy-filter')).toHaveCount(0);
  expect(mock.errors).toEqual([]);
  expect(
    mock.requests.filter((r) => /^(PUT|DELETE|PATCH) |^POST (order|position)\/(?!list$)/.test(r)),
  ).toEqual([]);
});

test('dense chart baseline records flag-off labels, scale and pan time', async ({
  page,
  baseURL,
  browser,
}, info) => {
  const mock = await chartDenseEngine(page, baseURL!);
  await page.addInitScript(observeChartLabels);
  await page.goto('/chart-analysis');
  await expect(page.locator('app-chart-host canvas').first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => mock.requests).toContain('GET paper-trading/executions/chart');
  await expect
    .poll(() => mock.requests.filter((r) => r === 'POST scripting/run').length)
    .toBeGreaterThanOrEqual(2);
  await expect(page.getByText('You are offline. Some features may be unavailable.')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
    // The shell fades in after route activation. Compare fully painted frames.
    const finite = document
      .getAnimations()
      .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime));
    await Promise.allSettled(finite.map((a) => a.finished));
    for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
  });
  const labels = await page.evaluate(() =>
    (
      window as unknown as {
        readChartLabels(): {
          text: string;
          x: number;
          width: number;
          y: number;
          height: number;
          visible: boolean;
        }[];
      }
    ).readChartLabels(),
  );
  await page.screenshot({
    path: info.outputPath('flag-off-light.png'),
    animations: 'disabled',
    caret: 'hide',
  });
  const pan = await measurePan(page);
  const trades = labels.filter((l) => !l.text.startsWith('paper #'));
  const paper = labels.filter((l) => l.text.startsWith('paper #'));
  const visible = labels.filter((l) => l.visible);
  let overlaps = 0;
  for (let i = 0; i < visible.length; i++) {
    const a = visible[i];
    for (const b of visible.slice(i + 1)) {
      if (
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        Math.abs(a.y - b.y) < (a.height + b.height) / 2
      )
        overlaps++;
    }
  }
  const report = {
    approximateTextOverlaps: overlaps,
    visiblePaperLabels: paper.filter((l) => l.visible).length,
    browser: browser.version(),
    pan,
    trades,
    paper: paper.length,
    nonGets: mock.requests.filter((r) => !r.startsWith('GET ')),
  };
  await info.attach('dense-baseline', {
    body: JSON.stringify(report, null, 2),
    contentType: 'application/json',
  });
  console.log(JSON.stringify(report));
  expect(mock.errors).toEqual([]);
  expect(paper.length).toBeGreaterThanOrEqual(14);
  expect(trades.map((l) => l.text)).toEqual(
    expect.arrayContaining(['LONG 0.30', 'SL', 'TP', 'LIMIT BUY 0.1', 'Plan A']),
  );
});
