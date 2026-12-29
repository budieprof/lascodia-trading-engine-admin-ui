import { expect, test } from '@playwright/test';
import { observeChartLabels, measurePan } from '../tools/visual-review/chart-dense-measure';
import { chartDenseEngine } from './support/chart-dense-engine';
import {
  closeOverlaysAfterIsolation,
  openReadableChart,
  paintedLabels,
  expectSharedTrades,
  sharedClusterLabel,
  stepToSharedCluster,
  watchDisplayRequests,
} from './support/chart-readability';
import {
  DENSE_LAYOUT,
  DENSE_SHARED_IDS,
} from '../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';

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

test('readability keyboard opens every shared fill, isolates #1208 and restores the view', async ({
  page,
  baseURL,
}) => {
  const { plot, strip, dialog, errors } = await openReadableChart(page, baseURL!);
  const assertRequests = await watchDisplayRequests(page);
  await plot.focus();
  await stepToSharedCluster(page);
  await page.keyboard.press('Enter');
  const close = dialog.getByRole('button', { name: 'Close' });
  await expect(close).toBeFocused();
  await expectSharedTrades(dialog);
  const listed = await dialog.getByRole('button', { name: /^Focus #/ }).allTextContents();
  expect(
    listed.map((text) => +text.trim().slice(7)).filter((id) => DENSE_SHARED_IDS.includes(id)),
  ).toEqual(DENSE_SHARED_IDS);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(plot).toBeFocused();
  await stepToSharedCluster(page);
  await page.keyboard.press('Enter');
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: /^Focus #/ }).first()).toBeFocused();
  const first = dialog.getByRole('button', { name: 'Focus #7001' });
  // An older exit that shares the group comes before it.
  for (let i = 0; i < 8 && !(await first.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('article')).toHaveCount(1);
  await expect(dialog).toContainText('#7001');
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Only this strategy' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(plot).toBeFocused();
  await expect(strip.getByTestId('strategy-chip')).toContainText('Strategy #1208');
  await expect(strip).toContainText('account fills not filtered');
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await strip.getByRole('button', { name: 'Restore previous filter' }).press('Enter');
  await expect(strip.getByTestId('strategy-chip')).toHaveCount(0);
  await assertRequests();
  expect(errors).toEqual([]);
});

test('readability stale external exposure, temporary edge fit and dense pan', async ({
  page,
  baseURL,
}, info) => {
  const { strip, errors } = await openReadableChart(page, baseURL!, true);
  const fit = page.getByTestId('chart-fit');
  await expect(fit).toHaveValue('candles');
  const assertRequests = await watchDisplayRequests(page);
  const labels = await paintedLabels(page);
  await info.attach('dense-labels', {
    body: JSON.stringify(labels),
    contentType: 'application/json',
  });
  await page.screenshot({
    path: info.outputPath('flag-on-light.png'),
    animations: 'disabled',
    caret: 'hide',
  });
  const target = labels.find((l) => l.visible && l.text.startsWith('▲ ACCT TP'));
  expect(target, JSON.stringify(labels)).toBeDefined();
  await page.mouse.click(target!.clientX, target!.clientY);
  await expect(fit).toHaveValue('orders');
  for (const value of ['all', 'candles']) {
    await fit.selectOption(value);
    await expect(fit).toHaveValue(value);
  }
  await strip.getByRole('button', { name: 'Collapse exposure' }).click();
  await expect(strip).toContainText('External snapshot 74 s old · stale');
  await expect(strip).toContainText('1 external elsewhere');
  await strip.getByRole('button', { name: 'Expand exposure' }).click();
  await assertRequests();
  const pan = await measurePan(page);
  console.log('readability dense pan', JSON.stringify(pan));
  expect(errors).toEqual([]);
});

test('readability local inspector latency for the 14-fill cluster', async ({
  page,
  baseURL,
}, info) => {
  const { dialog, errors } = await openReadableChart(page, baseURL!);
  const assertRequests = await watchDisplayRequests(page);
  const cluster = sharedClusterLabel(await paintedLabels(page));
  expect(cluster).toBeDefined();
  const durations: number[] = [];
  for (let i = 0; i < 24; i++) {
    // Time in the page from the actual pointer release until a complete
    // dialog (at least the 14 rows, and all its heading counts) has had a frame to paint. Exclude driver round trips.
    const measurement = await page.evaluateHandle(() => {
      let elapsed = 0;
      document.addEventListener(
        'pointerup',
        () => {
          const start = performance.now();
          const painted = () => {
            const list = document.querySelector('app-mark-inspector [role=dialog]');
            const rows = list?.querySelectorAll('article').length ?? 0;
            if (rows >= 14 && rows === parseInt(list!.querySelector('header strong')!.textContent!))
              requestAnimationFrame(() => (elapsed = performance.now() - start));
            else requestAnimationFrame(painted);
          };
          requestAnimationFrame(painted);
        },
        { capture: true, once: true },
      );
      return () => elapsed;
    });
    await page.mouse.click(cluster!.clientX, cluster!.clientY);
    await expectSharedTrades(dialog);
    await page.waitForFunction((read) => read() > 0, measurement);
    durations.push(await measurement.evaluate((read) => read()));
    await measurement.dispose();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
  }
  const p95 = [...durations].sort((a, b) => a - b)[Math.ceil(durations.length * 0.95) - 1];
  await info.attach('inspector-latency', {
    body: JSON.stringify({ durations, p95 }),
    contentType: 'application/json',
  });
  console.log('readability inspector p95 (ms)', p95, 'samples', durations.length);
  expect(errors).toEqual([]);
  await assertRequests();
  expect(p95).toBeLessThanOrEqual(100);
});

test('readability discards the previous symbol’s delayed exposure poll', async ({
  page,
  baseURL,
}) => {
  const mock = await chartDenseEngine(page, baseURL!, { enabled: true, switchSymbols: true });
  await page.goto('/chart-analysis');
  const strip = page.getByTestId('exposure-strip');
  await expect(strip).toContainText('EXT 1 on EURUSD', { timeout: 20_000 });
  let defer = true;
  let seen!: () => void;
  const started = new Promise<void>((done) => (seen = done));
  let release!: () => void;
  const delayed = new Promise<void>((done) => (release = done));
  let settled!: () => void;
  const completed = new Promise<void>((done) => (settled = done));
  await page.route(
    'http://localhost:5081/api/v1/lascodia-trading-engine/trading-account/list',
    async (route) => {
      const accountIds = route.request().postDataJSON()?.filter?.tradingAccountIds;
      if (!defer || !accountIds?.includes(71)) return route.fallback();
      defer = false;
      seen();
      await delayed;
      try {
        await route.fulfill({
          json: {
            status: true,
            responseCode: '00',
            data: { data: [{ id: 71, externalExposure: null }], pager: { totalItemCount: 1 } },
          },
        });
      } finally {
        settled();
      }
    },
  );
  try {
    await started;
    await page.locator('button.symbol-button').click();
    await page.locator('button.sym-row').filter({ hasText: 'GBPUSD' }).click();
    await expect(strip).toContainText('EXT 1 on GBPUSD · 0.2 lots long');
    await expect(strip).not.toContainText('ACCT 1 position');
    await expect(strip).not.toContainText('EXT 1 on EURUSD');
  } finally {
    release();
  }
  await completed;
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(strip).toContainText('EXT 1 on GBPUSD · 0.2 lots long');
  await expect(strip).not.toContainText('snapshot not reported');
  expect(mock.errors).toEqual([]);
});

test('readability replay rewind removes the simulated fill and its pinned details', async ({
  page,
  baseURL,
}) => {
  const { strip, plot, dialog, errors, requests } = await openReadableChart(page, baseURL!);
  const announce = page.getByTestId('mark-announcement');
  await page.locator('button[title="Bar replay"]').click();
  await expect(page.getByTestId('replay-head')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(strip).toContainText('live exposure unavailable in replay');
  await expect(strip).not.toContainText('EXT 1');
  const slider = page.getByRole('slider', { name: 'Replay position' });
  await slider.press('End');
  await expect(slider).toHaveValue('400');
  await plot.focus();
  await page.keyboard.press('Alt+BracketRight');
  await expect(announce).toHaveText('No marks in view');
  // Only the tab-local simulator mounted inside the replay panel.
  await page.locator('app-replay-panel .rp-paper .rp-buy').click();
  await expect(page.locator('app-replay-panel .rp-trade')).toContainText('Buy');
  // Hit regions are published by the chart primitives at paint time.
  await page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  await plot.focus();
  await page.keyboard.press('Alt+BracketRight');
  await expect(announce).toContainText('Replay');
  await page.keyboard.press('Enter');
  await expect(dialog).toContainText('Replay');
  await slider.press('ArrowLeft');
  await expect(slider).toHaveValue('399');
  await expect(page.locator('app-replay-panel .rp-trade')).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await plot.focus();
  await page.keyboard.press('Alt+BracketRight');
  await expect(announce).toHaveText('No marks in view');
  expect(
    requests.filter((r) =>
      /^(PUT|DELETE|PATCH|POST) (order|position|trade-signal)\/(?!list$)/.test(r),
    ),
  ).toEqual([]);
  expect(errors).toEqual([]);
});

test('readability unknown-only filter never widens and external staleness surfaces within one poll', async ({
  page,
  baseURL,
}) => {
  const { staleSnapshot, errors, plot, strip, requests } = await openReadableChart(page, baseURL!);
  const assertRequests = await watchDisplayRequests(page);
  const started = performance.now();
  staleSnapshot();
  const ms = await expect(strip)
    .toContainText('External snapshot 74 s old · stale', { timeout: 15_000 })
    .then(() => performance.now() - started);
  await page.getByTestId('overlays-button').click();
  await page.getByTestId('strategy-filter').click();
  const picker = page.getByTestId('strategy-picker');
  await picker.getByRole('searchbox').fill('9999');
  await expect(picker).toContainText('#9999 · not found or hidden');
  expect(requests).toContain('GET strategy/9999');
  await picker.getByRole('button', { name: 'Only this strategy #9999' }).click();
  await closeOverlaysAfterIsolation(page);
  await expect(strip.getByTestId('strategy-chip')).toContainText(
    'Strategy #9999 · not found or hidden',
  );
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await plot.focus();
  const messages: string[] = [];
  for (let i = 0; i < 128; i++) {
    await page.keyboard.press('Alt+BracketLeft');
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const text = await page.getByTestId('mark-announcement').innerText();
    if (messages.length && messages[0] === text) break;
    messages.push(text);
  }
  // One external ticket, one pending order, and three legs of position 42.
  // The out-of-range target is navigable exactly once through its edge chip.
  const expected = [
    'External · not engine-managed',
    'ACCT LIMIT BUY',
    'ACCT LONG',
    'ACCT SL',
    '▲ ACCT TP',
  ];
  expect(messages).toHaveLength(expected.length);
  for (const text of expected) expect(messages.filter((m) => m.includes(text))).toHaveLength(1);
  expect(messages.filter((m) => m.includes('Paper'))).toEqual([]);
  expect(messages.filter((m) => m.includes('Account'))).toHaveLength(3);
  expect(messages.some((m) => m.includes('External'))).toBe(true);
  expect(messages.some((m) => m.includes('ACCT TP'))).toBe(true);
  await page.keyboard.press('Escape');
  await strip.getByRole('button', { name: 'Restore previous filter' }).click();
  await expect(strip.getByTestId('strategy-chip')).toHaveCount(0);
  console.log('readability stale transition (ms)', ms);
  expect(ms).toBeLessThanOrEqual(15000);
  await assertRequests();
  expect(errors).toEqual([]);
});
