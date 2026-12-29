import AxeBuilder from '@axe-core/playwright';
import type { UTCTimestamp } from 'lightweight-charts';
import { DOSSIER, TIMELINE } from '../src/app/features/chart-analysis/display/trade-inspector/trade-inspector.fixtures';
import type { ChartAnalysisPageComponent } from '../src/app/features/chart-analysis/pages/chart-analysis-page/chart-analysis-page.component';
import type { ChartHostComponent } from '../src/app/features/chart-analysis/chart/chart-host.component';
import { normalizeOutputs } from '../src/app/shared/pine-chart/model/normalize';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  DENSE_CANDLES,
  DENSE_EXTERNAL,
  DENSE_LAYOUT,
  DENSE_NOW,
  DENSE_ORDER,
  DENSE_PAPER,
  DENSE_POSITION,
} from '../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';
import { chartDenseEngine, denseRun } from './support/chart-dense-engine';
import { expect, test, type Locator } from '@playwright/test';
import {
  expectSharedTrades,
  openReadableChart,
  paintedLabels,
  stepToSharedCluster,
  watchDisplayRequests,
} from './support/chart-readability';
import { anchors, instrumentChart, snapshot } from './support/chart-matrix';
import { chartTouchPoints, gesture, scrollMarkDetails } from './support/chart-touch';

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });

const viewports = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
];

test('readability geometry and history matrix', async ({ page, baseURL }, info) => {
  test.setTimeout(150000);
  const { errors, dialog } = await openReadableChart(page, baseURL!, true);
  await paintedLabels(page);
  const probe = await instrumentChart(page, true);
  const report: unknown[] = [];
  const union = new Set<string>();
  for (const theme of ['light', 'dark'] as const) {
    for (const size of viewports) {
      await page.setViewportSize(size);
      for (const spacing of [4, 8, 18]) {
        const key = [theme, size.width, spacing].join('/');
        await probe.evaluate(
          async ({ host, chartPage, settle }, opts) => {
            chartPage.theme.setTheme(opts.theme);
            await settle();
            host.chart.timeScale().applyOptions({ barSpacing: opts.spacing, rightOffset: 5 });
          },
          { theme, spacing },
        );
        const inspect = async (pinned: boolean) => {
          const { expected, recovered, point, ...result } = await snapshot(probe);
          expected.forEach((id) => union.add(id));
          const item = { key, ...result, total: expected.length };
          report.push(item);
          console.log(JSON.stringify(item));
          expect.soft(result.errors, key).toEqual([]);
          expect.soft(result.theme, key).toBe(theme);
          expect.soft(result.spacing, key).toBeCloseTo(spacing, 3);
          expect.soft(result.prices, key).toEqual([1.1468, 1.14832, 1.14845, 1.14849, 1.16645]);
          expect.soft(result.pinned, key).toBe(pinned);
          if (pinned) expect.soft(result.selected, key).toBeTruthy();
          expect.soft(recovered, key).toEqual(expected);
          return point;
        };
        const point = await inspect(false);
        expect.soft(point, key).toBeTruthy();
        if (point) {
          await page.mouse.click(point.x, point.y);
          await expect(dialog).toBeVisible();
          await inspect(true);
          if (theme === 'light' && size.width === 1920 && spacing === 8)
            await page.screenshot({ path: info.outputPath('desktop-inspector.png'), scale: 'css' });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          await page.mouse.move(0, 0);
        }
      }
    }
  }
  expect([...union].sort()).toEqual(anchors.map((m) => m.id).sort());
  expect(errors).toEqual([]);
  await info.attach('geometry.json', {
    body: JSON.stringify(report, null, 2),
    contentType: 'application/json',
  });
});

// The recorder behind every "axis collision": one label painted twice is no collision, two labels in one place are.
test('readability the price label recorder forgets a wiped label and reports two that overlap', async ({ page, baseURL }) => {
  const { errors } = await openReadableChart(page, baseURL!, true);
  await paintedLabels(page);
  const probe = await instrumentChart(page, true);
  await page.setViewportSize({ width: 1280, height: 720 });
  const upper = await probe.evaluateHandle(async ({ host, settle }) => {
    await settle();
    const plot = document.querySelector('app-chart-host .chart-host')!.getBoundingClientRect();
    const right = plot.left + host.chart.priceScale('left').width() + host.chart.paneSize(0).width;
    return [...document.querySelectorAll<HTMLCanvasElement>('app-chart-host canvas')].find((c) => {
      const box = c.getBoundingClientRect();
      return c.style.zIndex === '2' && box.left >= right - 1 && box.height > 100;
    })!;
  });

  // The crosshair stands on the stop's price; the library then paints twice within one frame. The record is read right
  // there: a later repaint starts a new one.
  const twice = await probe.evaluate(async ({ host, settle, axis, overlaps }, canvas) => {
    const bars = host.price.data();
    host.chart.setCrosshairPosition(1.1468, bars[bars.length - 20].time, host.price);
    await settle();
    const box = document.querySelector('app-chart-host .tv-lightweight-charts')!.getBoundingClientRect();
    const at: unknown[] = [];
    for (const height of [box.height - 1, box.height]) {
      host.chart.resize(box.width, height, true);
      at.push(document.timeline.currentTime);
    }
    const rows = axis.get(canvas)?.rows ?? [];
    return { at, labels: rows.map((r) => r.text), overlaps: overlaps(rows, canvas.height) };
  }, upper);
  expect(twice.at[0], 'both paints fall in one frame').toBe(twice.at[1]);
  // Soft: with a recorder that misses the wipe, both the record and the false collision show.
  expect.soft(twice.labels, 'the crosshair label once').toEqual(['1.14680']);
  expect.soft(twice.overlaps, 'one label painted twice').toEqual([]);

  // Two different prices over each other in one paint. This record too is read right there.
  const collided = await probe.evaluate(({ axis, overlaps }, canvas) => {
    const ctx = canvas.getContext('2d')!;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillText('1.14680', 4, 200);
    ctx.fillText('1.14845', 4, 203);
    ctx.restore();
    return overlaps(axis.get(canvas)?.rows ?? [], canvas.height);
  }, upper);
  expect(collided, 'two labels in one place').toEqual(['axis collision 1.14680 1.14845 at 200/203']);
  expect(errors).toEqual([]);
});

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

for (const enabled of [true, false]) {
  test(
    'readability record and Pine invariance with flag ' + (enabled ? 'on' : 'off'),
    async ({ page, baseURL }) => {
      test.setTimeout(100000);
      const mock = await chartDenseEngine(page, baseURL!, { enabled });
      await page.goto('/chart-analysis');
      await expect(page.locator('app-chart-host canvas').first()).toBeVisible({ timeout: 20000 });
      await expect
        .poll(() => mock.requests.filter((r) => r === 'POST scripting/run').length)
        .toBeGreaterThanOrEqual(2);
      await expect.poll(() => mock.requests).toContain('GET paper-trading/executions/chart');
      const probe = await instrumentChart(page);
      const verify = enabled ? await watchDisplayRequests(page) : null;
      const expected = {
        records: hash([DENSE_PAPER, [DENSE_POSITION], [DENSE_ORDER]]),
        pine: hash([
          normalizeOutputs(denseRun(false).outputs),
          normalizeOutputs(denseRun(true).outputs),
        ]),
        fills: hash(anchors.map((m) => [m.timeMs, m.price]).sort()),
      };
      let cases = 0;
      for (const density of ['off', 'markers', 'compact', 'full', 'auto'] as const)
        for (const fade of [false, true])
          for (const fit of ['candles', 'orders', 'all'] as const) {
            const result = await probe.evaluate(
              async ({ chartPage, host, settle }, prefs) => {
                const settings = chartPage.overlaySettings;
                settings.setDensity('paper', prefs.density);
                settings.setFade(prefs.fade);
                settings.setScriptFade('mine:101', prefs.fade);
                settings.setScriptFade('mine:102', prefs.fade);
                // The legacy flag consumes only the binary v2 fit mirror.
                if (prefs.enabled) chartPage.chooseFit(prefs.fit);
                else settings.setFit(prefs.fit);
                await settle();
                const data = host.displayData();
                const trades = chartPage.tradeLayers;
                return {
                  records: [trades.paperTrades(), trades.openPositions(), trades.workingOrders()],
                  pine: host
                    .scriptResults()
                    .slice()
                    .sort((a, b) => a.key.localeCompare(b.key))
                    .map((s) => s.result.run?.outputs),
                  fills: (data
                    ? [...data.records.values()]
                        .filter(({ mark }) => mark.source === 'paper')
                        .map(({ mark }) => [mark.timeMs, mark.price])
                    : host.markers().map((m) => [m.time, m.price])
                  ).sort(),
                  prices: host
                    .overlays()
                    .map((line) => line.price)
                    .sort(),
                  preferences: data && [
                    data.preferences.density?.paper,
                    data.preferences.fade?.on,
                    data.fit,
                  ],
                  overflow: data && host.readable().lastFrame.requiredOverflow.map((r) => r.id),
                };
              },
              { enabled, density, fade, fit },
            );
            const key = [enabled, density, fade, fit].join('/');
            const actual = {
              records: hash(result.records),
              pine: hash(result.pine),
              fills: hash(result.fills),
            };
            expect(actual, key).toEqual(expected);
            expect(result.preferences, key).toEqual(enabled ? [density, fade, fit] : null);
            expect(result.prices, key).toEqual(
              enabled
                ? [1.1468, 1.14832, 1.14845, 1.14849, 1.16645]
                : [1.1468, 1.14832, 1.14845, 1.16645],
            );
            expect.soft(result.overflow, key).toEqual(enabled ? [] : null);
            cases++;
          }
      await verify?.();
      expect(mock.errors).toEqual([]);
      console.log(JSON.stringify({ enabled, cases, ...expected }));
    },
  );
}

test('readability recovers every suppressed leg through the paged list', async ({
  page,
  baseURL,
}) => {
  const { errors, dialog, strip } = await openReadableChart(page, baseURL!);
  await paintedLabels(page);
  const probe = await instrumentChart(page, true);
  await probe.evaluate(({ host }) =>
    host.chart.timeScale().applyOptions({ barSpacing: 4, rightOffset: 5 }),
  );
  const verify = await watchDisplayRequests(page);
  await probe.evaluate(({ chartPage }) => chartPage.overlaySettings.setDensity('paper', 'off'));
  await strip.getByRole('button', { name: '120 hidden marks' }).click();
  const rows = dialog.locator('article');
  const ids: string[] = [];
  for (const count of [50, 50, 20]) {
    await expect(rows).toHaveCount(count);
    ids.push(
      ...(await probe.evaluate(({ host }) =>
        host
          .readable()
          .inspection()!
          .page.rows.map((row) => row.id),
      )),
    );
    const { errors, hidden, prices } = await snapshot(probe);
    expect(errors).toEqual([]);
    expect(hidden).toBe(120);
    expect(prices).toHaveLength(5);
    if (ids.length < 120)
      await dialog
        .getByRole('button', { name: ids.length === 50 ? 'Show all 120' : 'Next' })
        .click();
  }
  expect(ids.sort()).toEqual(anchors.map((m) => m.id).sort());
  await page.keyboard.press('Escape');
  await verify();
  expect(errors).toEqual([]);
});

test('readability candle fit shows visible highs and lows on five scales', async ({
  page,
  baseURL,
}) => {
  const { errors } = await openReadableChart(page, baseURL!);
  await paintedLabels(page);
  const probe = await instrumentChart(page);
  for (const [mode, inverted, code] of [
    ['normal', false, 0],
    ['log', false, 1],
    ['percent', false, 2],
    ['indexed', false, 3],
    ['normal', true, 0],
  ] as const) {
    const result = await probe.evaluate(
      async ({ host, chartPage, settle }, testCase) => {
        chartPage.scaleMode.set(testCase.mode);
        chartPage.invertScale.set(testCase.inverted);
        await settle();
        chartPage.chooseFit('candles');
        await settle();
        const scale = host.chart.timeScale();
        const pane = host.chart.paneSize(0);
        const options = host.price.priceScale().options();
        let count = 0;
        const missing: number[] = [];
        for (const [i, bar] of testCase.candles.entries()) {
          const x = scale.logicalToCoordinate(i as Parameters<typeof scale.logicalToCoordinate>[0]);
          if (
            x === null ||
            x < -scale.options().barSpacing / 2 ||
            x > pane.width + scale.options().barSpacing / 2
          )
            continue;
          count++;
          for (const p of [bar.high, bar.low]) {
            const y = host.price.priceToCoordinate(p);
            if (y === null || !Number.isFinite(y) || y < 0 || y > pane.height) missing.push(i);
          }
        }
        return { count, missing, mode: options.mode, inverted: options.invertScale };
      },
      { mode, inverted, candles: DENSE_CANDLES },
    );
    console.log(JSON.stringify(result));
    expect.soft(result.count).toBeGreaterThan(50);
    expect.soft(result.missing).toEqual([]);
    expect.soft(result.mode).toBe(code);
    expect.soft(result.inverted).toBe(inverted);
  }
  expect(errors).toEqual([]);
});

test('readability Auto density stays stable through small zoom oscillations', async ({
  page,
  baseURL,
}) => {
  const { errors } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const verify = await watchDisplayRequests(page);
  const { runs, start, end } = await probe.evaluate(async ({ host, settle, chartPage }) => {
    // Exercise the Auto control even if the restored layout already uses Auto.
    chartPage.overlaySettings.setDensity('paper', 'markers');
    await settle();
    chartPage.overlaySettings.setDensity('paper', 'auto');
    await settle();
    const scale = host.chart.timeScale();
    const start = { barSpacing: scale.options().barSpacing, offset: scale.scrollPosition() };
    const levels = () => [...host.readable().frame.history].map(([key, value]) => [key, value.level]);
    const runs = [];
    for (const threshold of [6, 14]) {
      for (const side of [0.8, 1.2]) {
        scale.applyOptions({ barSpacing: threshold * side });
        await settle();
        const initial = levels();
        const spacing: number[] = [];
        const changes = [];
        for (let i = 0; i < 20; i++) {
          const target = threshold * (i % 2 ? 1.05 : 0.95);
          scale.applyOptions({ barSpacing: target });
          await settle();
          spacing.push(scale.options().barSpacing);
          const actual = levels();
          if (JSON.stringify(actual) !== JSON.stringify(initial)) changes.push({ i, actual });
        }
        runs.push({ threshold, side, initial, spacing, changes });
      }
    }
    // Complete the zoom round trip. Leaving the fixture at 14.7 px would
    // deliberately edit the saved viewport, independent of Auto density.
    // Keep the request watcher active across every frame and both debounces.
    scale.applyOptions({ barSpacing: start.barSpacing });
    scale.scrollToPosition(start.offset, false);
    await settle();
    const end = { barSpacing: scale.options().barSpacing, offset: scale.scrollPosition() };
    return { runs, start, end };
  });
  expect(end.barSpacing).toBeCloseTo(start.barSpacing, 4);
  expect(end.offset).toBeCloseTo(start.offset, 4);
  for (const run of runs) {
    expect(run.initial.map(([key]) => key)).toContain('paper');
    for (const [i, spacing] of run.spacing.entries())
      expect(spacing).toBeCloseTo(run.threshold * (i % 2 ? 1.05 : 0.95), 3);
    expect.soft(run.changes, JSON.stringify(run)).toEqual([]);
  }
  console.log(JSON.stringify({ oscillations: runs, start, end }));
  await verify();
  expect(errors).toEqual([]);
});

test('readability keyboard selection remains reachable across a resize', async ({
  page,
  baseURL,
}) => {
  const { plot, dialog, errors } = await openReadableChart(page, baseURL!);
  await paintedLabels(page);
  const probe = await instrumentChart(page, true);
  await plot.focus();
  await stepToSharedCluster(page);
  await page.setViewportSize(viewports[2]);
  const preview = await snapshot(probe);
  expect(preview.errors).toEqual([]);
  expect(preview.selected, 'the keyboard preview is gone after the resize').toBeTruthy();
  await page.keyboard.press('Enter');
  await expectSharedTrades(dialog);
  await page.setViewportSize(viewports[0]);
  const pinned = await snapshot(probe);
  expect(pinned.selected).toBe(preview.selected);
  expect(pinned.errors).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(plot).toBeFocused();
  expect(errors).toEqual([]);
});

test('readability C39 a history refusal retires export without changing candles, Pine or exposure', async ({
  page, baseURL,
}) => {
  const { strip, errors } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const snapshot = () => probe.evaluate(({ chartPage, host }) => JSON.stringify([
    (chartPage as unknown as ChartAnalysisPageComponent).bars(),
    host.price.data(), host.scriptResults().map(s => s.result), host.overlays(),
  ]));
  const downloads: string[] = [];
  page.on('download', d => downloads.push(d.suggestedFilename()));
  const history: unknown[] = [];
  let paging = false;
  const verify = await watchDisplayRequests(page, () => paging);
  const before = await snapshot();
  const open = () => probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).layoutActions.exportChartData());
  await open();
  const dialog = page.getByTestId('chart-export');
  await expect(dialog.getByRole('button', { name: 'Download CSV' })).toBeVisible();
  await page.route('**/market-data/candle/list', route => {
    history.push(route.request().postDataJSON().filter);
    return route.fulfill({ json: {
      status: false, responseCode: '-403-entitlement', message: 'Historical feed withdrawn', data: null,
    } });
  });
  // Simulate a delayed left-edge callback, independent of any display control.
  paging = true;
  await probe.evaluate(({ chartPage }) => (chartPage as unknown as ChartAnalysisPageComponent).loadOlder());
  paging = false;
  expect(history).toEqual([{
    symbol: 'EURUSD', timeframe: 'H1',
    to: new Date(Date.parse(DENSE_CANDLES[0].timestamp) - 1).toISOString(),
  }]);
  await expect(dialog.getByRole('alert')).toContainText('access changed');
  await expect(dialog.getByRole('region')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Download CSV' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.chart-error')).toHaveText('Historical feed withdrawn');
  await open();
  await expect(dialog).toHaveCount(0);
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await expect(strip).toContainText('1 external on other symbols');
  expect(await snapshot()).toEqual(before);
  const requests = await verify();
  expect(requests.filter(r => r.endsWith('/market-data/candle/list') || r.endsWith('/scripting/chart-bars')))
    .toHaveLength(1);
  expect(downloads).toEqual([]);
  expect(errors).toEqual([]);
  await probe.dispose();
});

test('readability C40 previews the exact file and clipboard bytes without changing the chart', async ({
  page, baseURL,
}) => {
  test.setTimeout(90000);
  const { plot, strip, errors } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const before = () => probe.evaluate(({ host }) => JSON.stringify([
    host.price.data(), host.scriptResults().map(s => s.result), host.overlays(),
  ]));
  const original = await before();
  const copied = await page.evaluateHandle(() => {
    const images: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      async write(items: ClipboardItem[]) {
        const blob = await items[0].getType('image/png');
        const reader = new FileReader();
        const ready = new Promise<void>(resolve => reader.onload = () => {
          images.push(String(reader.result));
          resolve();
        });
        reader.readAsDataURL(blob);
        await ready;
      },
    } });
    return images;
  });
  const verify = await watchDisplayRequests(page);
  const downloads: string[] = [];
  page.on('download', d => downloads.push(d.suggestedFilename()));
  const dialog = page.getByRole('dialog', { name: 'Chart export preview' });
  const check = async () => {
    const report = await new AxeBuilder({ page }).analyze();
    expect(report.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
      .map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
  };
  const menu = async (name: string) => {
    await plot.click({ button: 'right', position: { x: 216, y: 108 } });
    await page.locator('app-chart-context-menus').getByRole('button', { name, exact: true }).click();
    await expect(dialog).toBeVisible();
  };
  await plot.focus();
  await page.keyboard.press('Alt+KeyS');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Download PNG' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(plot).toBeFocused();
  expect(downloads).toEqual([]);
  await menu('Export chart data (CSV)');
  const file = dialog.getByRole('region', { name: 'CSV file contents' });
  const initial = (await file.textContent())!;
  expect(initial).toContain('time (UTC),open,high,low,close,volume,row,symbol,interval,style,source,chart time zone,replay,"cutoff (UTC, exclusive)"');
  expect(initial).toContain(',bar,EURUSD,1h,');
  expect(initial).toContain(',UTC,Off,Live · no cutoff');
  expect(initial).not.toMatch(/fill lots|fill price|Pine plot|Risk boxes|Plan A|StopLoss|TakeProfit/);
  const fills = dialog.getByRole('checkbox', { name: /Visible fills/ });
  await fills.check();
  await expect(file).toContainText('fill price');
  await expect(file).not.toContainText('fill lots');
  const notes = dialog.getByRole('checkbox', { name: 'Exit notes' });
  await expect(notes).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Account IDs' }).check();
  await dialog.getByRole('checkbox', { name: 'Position sizes' }).check();
  await dialog.getByRole('checkbox', { name: 'Money amounts' }).check();
  await notes.check();
  await expect(file).toContainText(/StopLoss|TakeProfit/);
  await dialog.getByRole('checkbox', { name: 'Money amounts' }).uncheck();
  await expect(notes).not.toBeChecked();
  await expect(file).not.toContainText(/fill pnl|StopLoss|TakeProfit/);
  await dialog.getByRole('checkbox', { name: /Visible Pine plots/ }).check();
  await expect(file).toContainText('Pine plot');
  await check();
  const csv = await file.textContent();
  expect(downloads).toEqual([]);
  const saving = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download CSV' }).click();
  const saved = await saving;
  expect(await readFile(await saved.path(), 'utf8')).toBe(csv);
  await menu('Copy image');
  await expect(fills).not.toBeChecked();
  expect(await copied.evaluate(a => a.length)).toBe(0);
  const image = await dialog.locator('img').getAttribute('src');
  expect(image).toMatch(/^data:image\/png;base64,/);
  await dialog.getByRole('button', { name: 'Copy image' }).click();
  await expect.poll(() => copied.evaluate(a => a)).toEqual([image]);
  await menu('Save image…');
  const png = await dialog.locator('img').getAttribute('src');
  const writing = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PNG' }).click();
  const downloaded = await writing;
  expect('data:image/png;base64,' + (await readFile(await downloaded.path())).toString('base64')).toBe(png);
  expect(downloads).toHaveLength(2);
  expect(await before()).toBe(original);
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await verify();
  expect(errors).toEqual([]);
  await copied.dispose();
  await probe.dispose();
});

test('readability C40 withdraws an open preview at permission loss and keeps the narrow dialog usable', async ({
  page, baseURL,
}) => {
  const { strip, errors, denyPermission } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const downloads: string[] = [];
  page.on('download', d => downloads.push(d.suggestedFilename()));
  await page.setViewportSize({ width: 390, height: 720 });
  const verify = await watchDisplayRequests(page);
  const open = () => probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).layoutActions.exportChartData());
  await open();
  const dialog = page.getByTestId('chart-export');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('checkbox', { name: /Visible fills/ }).check();
  await dialog.getByRole('checkbox', { name: 'Position sizes' }).check();
  await expect(dialog.getByRole('region')).toContainText('fill lots');
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  denyPermission('strategies.read');
  await probe.evaluate(async ({ chartPage, settle }) => {
    const { displayAuth } = chartPage as unknown as { displayAuth: { refreshSession(): Promise<unknown> } };
    await displayAuth.refreshSession();
    await settle();
  });
  await expect(dialog.getByRole('alert')).toContainText('access changed');
  await expect(dialog.getByRole('region')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Download CSV' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await open();
  await expect(dialog.getByRole('region')).toBeVisible();
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog.getByRole('region')).not.toContainText(/fill lots|Pine plot|StopLoss|TakeProfit/);
  await page.keyboard.press('Escape');
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await verify();
  expect(downloads).toEqual([]);
  expect(errors).toEqual([]);
  await probe.dispose();
});

for (const enabled of [true, false]) {
  test(`readability C40 chart export and replay, flag ${enabled ? 'on' : 'off'}`, async ({
    page, baseURL,
  }) => {
    const mock = await chartDenseEngine(page, baseURL!, {
      enabled, syntheticFeed: true, acknowledgeLayout: true, state: { ...DENSE_LAYOUT, scripts: [] },
    });
    await page.goto('/chart-analysis');
    // The host element itself has no box: all it holds is positioned absolutely.
    await expect(page.locator('app-chart-host .chart-host')).toBeVisible({ timeout: 20000 });
    const probe = await instrumentChart(page);
    await expect.poll(() => probe.evaluate(({ host }) => host.price.data().length)).toBe(400);
    await expect.poll(() => probe.evaluate(({ chartPage }) =>
      (chartPage.workspace as unknown as { status(): string }).status(),
    )).toBe('saved');
    const dialog = page.getByTestId('chart-export');
    const verify = await watchDisplayRequests(page);
    const open = () => probe.evaluate(({ chartPage }) =>
      (chartPage as unknown as ChartAnalysisPageComponent).layoutActions.exportChartData());
    if (enabled) {
      await open();
      await expect(dialog.getByRole('region')).toContainText('Live · no cutoff');
      const cut = await probe.evaluate(async ({ chartPage, settle }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        chart.replay.intrabar.set(false);
        chart.replay.start(347);
        await settle();
        return chart.informationCut().until;
      });
      await expect(dialog.getByRole('alert')).toContainText('access changed');
      await page.keyboard.press('Escape');
      await open();
      const csv = (await dialog.getByRole('region').textContent())!;
      expect(csv).toContain('On · bar,' + new Date(cut).toISOString());
      expect(csv.trim().split(/\r?\n/).slice(1).map(row => row.split(',')[0]))
        .toEqual(DENSE_CANDLES.slice(0, 347).map(bar => bar.timestamp));
      await page.keyboard.press('Escape');
    } else {
      const file = page.waitForEvent('download');
      await open();
      const csv = await readFile(await (await file).path(), 'utf8');
      expect(csv.split('\r\n')[0]).toBe('time (UTC),open,high,low,close,volume');
      expect(csv.trim().split('\r\n')).toHaveLength(401);
      const picture = page.waitForEvent('download');
      const result = await probe.evaluate(({ chartPage }) =>
        (chartPage as unknown as ChartAnalysisPageComponent).layoutActions.takeSnapshot());
      expect(result.message).toContain('Snapshot saved as');
      expect((await picture).suggestedFilename()).toMatch(/\.png$/);
      await expect(dialog).toHaveCount(0);
    }
    await verify();
    expect(mock.errors).toEqual([]);
    await probe.dispose();
  });
}

test('readability C39 refreshes a pinned fill and withdraws it on a mocked permission change', async ({
  page, baseURL,
}) => {
  const { plot, dialog, strip, errors, denyPermission } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const verify = await watchDisplayRequests(page);
  const announcement = page.getByTestId('mark-announcement');
  const source = () => probe.evaluate(({ host }) => JSON.stringify([
    host.price.data(), host.scriptResults().map(layer => layer.result), host.overlays(),
  ]));
  const before = await source();
  await plot.focus();
  await stepToSharedCluster(page);
  await page.keyboard.press('Enter');
  const row = dialog.getByRole('article').filter({ hasText: 'Focus #7001' });
  const focus = row.getByRole('button', { name: 'Focus #7001', exact: true });
  await expect(row).toContainText('0.01 lots');
  await focus.focus();
  // Publish a new loader result without changing any fill time, price or Pine output.
  await probe.evaluate(({ chartPage }) => {
    const trades = chartPage.tradeLayers.paperTrades as unknown as {
      update(fn: (rows: typeof DENSE_PAPER) => typeof DENSE_PAPER): void;
    };
    trades.update(rows => rows.map(t => t.id === 7001 ? { ...t, lotSize: 0.73 } : t));
  });
  await expect(row).toContainText('0.73 lots');
  await expect(announcement).toContainText('0.73 lots');
  await expect(focus).toBeFocused();
  expect(await source()).toBe(before);
  await focus.click();
  await expect(dialog.getByRole('article')).toHaveCount(1);
  await expect(dialog).toContainText('0.73 lots');
  const dock = page.getByTestId('trade-inspector-dock');
  await dialog.getByRole('button', { name: 'Open trade inspector' }).click();
  await expect(dock).toBeVisible();
  expect(await probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).tradeInspectorSubject()?.paper?.lotSize,
  )).toBe(0.73);
  await plot.focus();
  await stepToSharedCluster(page);
  await page.keyboard.press('Enter');
  await expectSharedTrades(dialog);
  denyPermission('strategies.read');
  await probe.evaluate(async ({ chartPage, settle }) => {
    const { displayAuth } = chartPage as unknown as { displayAuth: { refreshSession(): Promise<unknown> } };
    await displayAuth.refreshSession();
    await settle();
  });
  await expect(dialog).toHaveCount(0);
  await expect(dock).toHaveCount(0);
  await expect(announcement).toHaveText('');
  await plot.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Enter');
  await expect(dialog).toHaveCount(0);
  await expect(dock).toHaveCount(0);
  expect(await probe.evaluate(({ host }) => {
    const data = host.displayData()!;
    return [data.strategiesReadable, [...data.records.values()].some(r => r.mark.source === 'paper')];
  })).toEqual([false, false]);
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await verify();
  expect(errors).toEqual([]);
  await probe.dispose();
});

test('readability C39 reconciles repeated fills and intercepts a withdrawn historical link before repaint', async ({
  page, baseURL,
}) => {
  const { strip, dialog, plot, errors } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const verify = await watchDisplayRequests(page);
  const trade = { ...DENSE_PAPER[0], lotSize: 0.73 };
  const dossierReads: string[] = [];
  await page.route('**/paper-trading/executions/chart?*', route => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: { status: true, data: [...DENSE_PAPER, DENSE_PAPER[1], trade] } });
  });
  await page.route('**/strategy-intelligence/dossier/1208?*', route => {
    expect(route.request().method()).toBe('GET');
    dossierReads.push(new URL(route.request().url()).searchParams.get('asOf')!);
    return route.fulfill({ json: { status: true, data: {
      ...DOSSIER, strategyId: 1208, name: trade.strategyName, admissions: [],
    } } });
  });
  await page.route('**/strategy/1208/parity/timeline?*', route => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: { status: true, data: {
      ...TIMELINE, strategyId: 1208, fills: [], pairs: [],
    } } });
  });
  await probe.evaluate(({ chartPage }) => {
    (chartPage.tradeLayers as unknown as { loadPaper(): void }).loadPaper();
  });
  await expect.poll(() => probe.evaluate(({ chartPage, host }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    return [
      chartPage.tradeLayers.paperTrades().length,
      chart.pickerData()?.candidates.find(c => c.id === 1208)?.paperTrades,
      host.displayData()?.records.get('paper:paper:7001:entry')?.mark.quantity,
    ];
  })).toEqual([60, 10, 0.73]);
  await plot.focus();
  await stepToSharedCluster(page);
  await page.keyboard.press('Enter');
  await expectSharedTrades(dialog);
  const row = dialog.getByRole('article').filter({ hasText: 'Focus #7001' });
  await expect(row).toContainText('0.73 lots');
  await row.getByRole('button', { name: 'Focus #7001', exact: true }).click();
  // The list shrinks to the focused trade a frame later.
  await expect(dialog.getByRole('button', { name: 'Open trade inspector' })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Open trade inspector' }).click();
  const dock = page.getByTestId('trade-inspector-dock');
  await expect.poll(() => probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).tradeInspectorSubject()?.paper?.lotSize,
  )).toBe(0.73);
  await dock.getByRole('tab', { name: 'Decision' }).click();
  const dossier = dock.getByRole('link', { name: 'Strategy dossier at entry' });
  await expect(dossier).toBeVisible();
  await expect.poll(() => dossierReads).toEqual([trade.entryAt]);
  expect(await dossier.evaluate(el => new URL((el as HTMLAnchorElement).href).searchParams.get('asOf')))
    .toBe(trade.entryAt);
  const result = await probe.evaluate(({ chartPage }) => {
    const anchor = document.querySelector<HTMLAnchorElement>('[data-testid="trade-inspector-dock"] [data-section="links"] a')!;
    let forwarded = 0;
    anchor.addEventListener('click', event => { forwarded++; event.preventDefault(); });
    // Change only the stop, then activate the old DOM node in this same turn.
    const trades = chartPage.tradeLayers.paperTrades as unknown as {
      update(fn: (rows: typeof DENSE_PAPER) => typeof DENSE_PAPER): void;
    };
    trades.update(rows => rows.map(row => row.id === 7001 ? { ...row, stopLoss: 1.11234 } : row));
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    anchor.dispatchEvent(event);
    return { prevented: event.defaultPrevented, forwarded };
  });
  expect(result).toEqual({ prevented: true, forwarded: 0 });
  await expect(dock).toHaveCount(0);
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await verify();
  expect(errors).toEqual([]);
  await probe.dispose();
});

// Within 500 ms of a click the chart library takes the next one for a double click and sends no click event at all.
// Its timer runs in the page and was set first, so it has fired when ours does.
const testerClicks = new WeakSet<import('@playwright/test').Page>();
const separateClick = async (page: import('@playwright/test').Page) => {
  if (testerClicks.has(page)) await page.evaluate(() => new Promise(done => setTimeout(done, 501)));
  testerClicks.add(page);
};

async function openTesterMark(
  page: import('@playwright/test').Page,
  probe: Awaited<ReturnType<typeof instrumentChart>>,
) {
  await separateClick(page);
  const target = await probe.evaluate(async ({ host, settle }) => {
    await settle();
    const bounds = document.querySelector('app-chart-host .chart-host')!.getBoundingClientRect();
    const hit = host.scriptLayers
      .list()
      .flatMap((renderer) => renderer.mainLayers.hits)
      .find((h) => h.trades?.includes(7));
    return (
      hit && {
        x: bounds.x + host.chart.priceScale('left').width() + hit.x + hit.w / 2,
        y: bounds.y + hit.y + hit.h / 2,
      }
    );
  });
  expect(target).toBeTruthy();
  await page.mouse.click(target!.x, target!.y);
  const inspector = page.getByRole('dialog', { name: 'Chart mark details' });
  await expect(inspector).toContainText('Tester · backtest');
  await expect(inspector).toContainText('.123 UTC');
  await expect(inspector).toContainText('.456 UTC');
  return inspector;
}

async function testerFixture(page: import('@playwright/test').Page, baseURL: string) {
  const mock = await chartDenseEngine(page, baseURL, {
    enabled: true,
    tester: true,
    state: {
      ...DENSE_LAYOUT,
      v: 3,
      display: { density: { paper: 'off' } },
      scripts: [
        {
          ...DENSE_LAYOUT.scripts![0],
          kind: 'strategy',
          pineSource: '//@version=6\nstrategy("Fixture", overlay=true)\nplot(high)',
        },
      ],
    },
  });
  await page.goto('/chart-analysis');
  await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD', {
    timeout: 20000,
  });
  await expect.poll(() => mock.requests).toContain('POST scripting/run');
  const probe = await instrumentChart(page);
  const verify = await watchDisplayRequests(page);
  return { mock, probe, verify };
}

test('readability C39 requires a new Pine hit when a run reuses the same trade number', async ({
  page, baseURL,
}) => {
  const { mock, probe, verify } = await testerFixture(page, baseURL!);
  const inspector = await openTesterMark(page, probe);
  const announcement = page.getByTestId('mark-announcement');
  await expect(announcement).toContainText('#7');
  const replaceRun = () => probe.evaluate(async ({ chartPage, settle }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    const run = chart.strategyRun()!;
    const before = JSON.stringify(run.result);
    const result = { ...run.result, strategy: { ...run.result.strategy! } };
    chart.scriptRuns.update(runs => runs.map(r => r === run ? { ...r, result } : r));
    await settle();
    return chart.strategyRun()?.result === result && JSON.stringify(result) === before;
  });
  expect(await replaceRun()).toBe(true);
  await expect(inspector).toHaveCount(0);
  await expect(announcement).toHaveText('');
  const detail = page.locator('dialog.td[open]');
  await expect(detail).toHaveCount(0);
  const fresh = await openTesterMark(page, probe);
  await fresh.getByRole('button', { name: 'Open in trade detail' }).click();
  await expect(detail).toBeVisible();
  expect(await replaceRun()).toBe(true);
  await expect(detail).toHaveCount(0);
  await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
  await verify();
  expect(mock.errors).toEqual([]);
  await probe.dispose();
});

test('readability opens Tester details from an actual Pine hit without saving the dock', async ({
  page,
  baseURL,
}) => {
  const { mock, probe, verify } = await testerFixture(page, baseURL!);
  const inspector = await openTesterMark(page, probe);
  await inspector.getByRole('button', { name: 'Open in trade detail' }).click();
  const detail = page.locator('dialog.td[open]');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('Fixture');
  await detail.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(detail).toHaveCount(0);
  await verify();
  expect(mock.errors).toEqual([]);
});

test('readability preserves the strip and exposure on a 390 px phone', async ({
  page,
  baseURL,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { strip, errors } = await openReadableChart(page, baseURL!, true);
  await paintedLabels(page);
  const probe = await instrumentChart(page, true);
  for (const collapse of [false, true]) {
    if (collapse) await strip.getByRole('button', { name: 'Collapse exposure' }).click();
    await probe.evaluate(async ({ host, settle }) => {
      host.chart.timeScale().applyOptions({ barSpacing: 8, rightOffset: 5 });
      await settle();
    });
    const { errors: problems, expected, recovered, prices } = await snapshot(probe);
    await info.attach('phone-' + collapse + '.png', {
      body: await page.screenshot({
        path: info.outputPath('phone-' + collapse + '.png'),
        scale: 'css',
      }),
      contentType: 'image/png',
    });
    expect.soft(problems).toEqual([]);
    expect.soft(recovered).toEqual(expected);
    expect.soft(prices).toEqual([1.1468, 1.14832, 1.14845, 1.14849, 1.16645]);
    await expect(strip).toContainText('stale');
  }
  expect(errors).toEqual([]);
});

test.describe('readability C37 touch inspection', () => {
  test.use({ hasTouch: true });

  for (const enabled of [true, false]) {
    test('keeps surface pinch, drag and hold available with the flag ' + (enabled ? 'on' : 'off'), async ({
      page, baseURL,
    }) => {
      await page.setViewportSize({ width: 768, height: 1024 });
      const mock = await chartDenseEngine(page, baseURL!, { enabled, syntheticFeed: !enabled });
      await page.goto('/chart-analysis');
      const plot = page.locator('app-chart-host .chart-host').first();
      await expect(plot).toBeVisible({ timeout: 20000 });
      await expect.poll(() => mock.requests.filter(r => r === 'POST scripting/run').length)
        .toBeGreaterThanOrEqual(2);
      const probe = await instrumentChart(page);
      const guard = await watchDisplayRequests(page);
      const session = await page.context().newCDPSession(page);
      try {
        expect(await probe.evaluate(({ host }) => !!host.readable())).toBe(enabled);
        const { first, second } = await chartTouchPoints(probe);
        const start = await probe.evaluate(({ host }) => {
          const scale = host.chart.timeScale();
          return { spacing: scale.options().barSpacing, offset: scale.scrollPosition() };
        });
        // A deliberate change in zoom or offset normally edits the layout.
        // Complete each round trip under the same guard, including the save debounce.
        const finish = () => probe.evaluate(async ({ host, settle }, original) => {
          const scale = host.chart.timeScale();
          await settle();
          const changed = { spacing: scale.options().barSpacing, offset: scale.scrollPosition() };
          scale.applyOptions({ barSpacing: original.spacing });
          scale.scrollToPosition(original.offset, false);
          await settle();
          return { changed, spacing: scale.options().barSpacing, offset: scale.scrollPosition() };
        }, start);
        await gesture(session, [first, second], [8, 16, 24].map(dx => [
          { x: first.x - dx, y: first.y }, { x: second.x + dx, y: second.y },
        ]));
        const pinch = await finish();
        expect(pinch.changed.spacing).toBeGreaterThan(start.spacing);
        await gesture(session, [first], [12, 24, 36, 48, 60, 72].map(dx =>
          [{ x: first.x + dx, y: first.y }]), 120);
        const pan = await finish();
        expect(Math.abs(pan.changed.offset - start.offset)).toBeGreaterThan(1);
        for (const result of [pinch, pan]) {
          expect(result.spacing).toBeCloseTo(start.spacing, 4);
          expect(result.offset).toBeCloseTo(start.offset, 4);
        }
        await gesture(session, [first], [], 800);
        await expect(page.locator('app-mark-inspector')).toHaveCount(0);
        await expect(page.getByTestId('exposure-strip')).toHaveCount(enabled ? 1 : 0);
        if (enabled) {
          await expect(page.getByTestId('exposure-strip')).toContainText('ACCT 1 position');
          await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
        }
        await guard();
        expect(mock.errors).toEqual([]);
      } finally {
        await session.detach();
        await probe.dispose();
      }
    });
  }

  for (const size of [{ width: 390, height: 700 }, { width: 768, height: 1024 }]) {
    test('keeps gestures on the external tag and cluster read-only at ' + size.width + ' px', async ({
      page, baseURL,
    }) => {
      test.setTimeout(90000);
      await page.setViewportSize(size);
      const { strip, plot, dialog, errors } = await openReadableChart(page, baseURL!);
      await paintedLabels(page);
      const probe = await instrumentChart(page, true);
      expect(await probe.evaluate(({ host }) => host.displayData()!.records.has('paper:paper:7001:entry'))).toBe(true);
      // On the phone the bars from the shared trades to the last close are in view together only a little closer.
      const view = size.width === 390 ? { barSpacing: 6, rightOffset: 1 } : { barSpacing: 8, rightOffset: 5 };
      await probe.evaluate(({ host }, view) => host.chart.timeScale().applyOptions(view), view);
      const guard = await watchDisplayRequests(page);
      const session = await page.context().newCDPSession(page);
      const records = () => probe.evaluate(({ host }) => JSON.stringify([
        [...host.displayData()!.records], host.overlays(), host.price.data(),
        host.scriptResults().map(layer => layer.result),
      ]));
      const before = await records();
      const geometry = async () => {
        const frame = await snapshot(probe);
        expect(frame.errors).toEqual([]);
        expect(frame.recovered).toEqual(frame.expected);
        expect(frame.prices).toEqual([1.1468, 1.14832, 1.14845, 1.14849, 1.16645]);
        expect(frame.spacing).toBeCloseTo(view.barSpacing, 3);
        await expect(strip).toBeInViewport({ ratio: 1 });
        await expect(strip).toContainText('ACCT 1 position');
        await expect(strip).toContainText('1 pending');
        await expect(strip).toContainText('EXT 1 on EURUSD');
        await expect(strip).toContainText('1 external on other symbols');
        return frame;
      };
      const close = dialog.getByRole('button', { name: 'Close', exact: true });
      // The layer opens at once, Angular draws the dialog later: a look straight after the gesture proves nothing.
      const staysClosed = async () => {
        await page.waitForTimeout(1000);
        expect(await probe.evaluate(async ({ host, settle }) => {
          await settle();
          return host.readable().inspection();
        })).toBeNull();
        await expect(dialog).toHaveCount(0);
      };
      // The chart's editable listener is on the container in capture phase.
      // Check for even a transient press there and for touch moves bubbling out of the list.
      const leaks = await plot.evaluateHandle(el => {
        const events: string[] = [];
        const controller = new AbortController();
        const { signal } = controller;
        el.addEventListener('pointerdown', e => events.push(e.type), { capture: true, signal });
        for (const type of ['pointercancel', 'touchmove', 'touchcancel']) {
          el.parentElement!.addEventListener(type, e => {
            if ((e.target as Element).closest('app-mark-inspector')) events.push(e.type);
          }, { signal });
        }
        return () => { controller.abort(); return events; };
      });
      try {
        await geometry();
        const { external, first } = await chartTouchPoints(probe);
        expect(external).toBeDefined();
        const tag = external!;
        // A second finger outside the mark must neither take it over nor start a line edit.
        await gesture(session, [tag, first], [[tag, { ...first, x: first.x + 24 }]]);
        await staysClosed();
        await gesture(session, [tag], [[{ ...tag, x: tag.x - 36 }], [tag]]);
        await staysClosed();
        await gesture(session, [tag], [], 800);
        await expect(dialog).toContainText('External · not engine-managed');
        await expect(dialog).toContainText('Not reported');
        await expect(close).toBeInViewport({ ratio: 1 });
        await geometry();
        await close.tap();
        await expect(plot).toBeFocused();
        const { point } = await geometry();
        expect(point).toBeTruthy();
        await page.touchscreen.tap(point!.x, point!.y);
        await expectSharedTrades(dialog);
        await expect(close).toBeFocused();
        await expect(close).toBeInViewport({ ratio: 1 });
        expect((await geometry()).pinned).toBe(true);
        const report = await new AxeBuilder({ page }).analyze();
        expect(report.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
          .map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])])).toEqual([]);
        await scrollMarkDetails(session, dialog);
        await dialog.getByRole('button', { name: 'Focus #7014' }).tap();
        await expect(dialog.getByRole('article')).toHaveCount(1);
        await expect(dialog).toContainText('#7014');
        await expect(close).toBeFocused();
        await expect(close).toBeInViewport({ ratio: 1 });
        expect((await geometry()).selected).toBe('paper:paper:7014:entry');
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(plot).toBeFocused();
        expect(await leaks.evaluate(stop => stop())).toEqual([]);
        await guard();
        expect(await records()).toBe(before);
        expect(errors).toEqual([]);
      } finally {
        await leaks.dispose();
        await session.detach();
        await probe.dispose();
      }
    });
  }
});

test('readability isolates from the cluster marker in two actions and restores in one', async ({
  page,
  baseURL,
}) => {
  const { dialog, strip, errors, paperQueries } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const verify = await watchDisplayRequests(page);
  const view = () =>
    probe.evaluate(({ chartPage, host }) => ({
      filter: chartPage.overlaySettings.strategyFilter(),
      ids: [...host.displayData()!.records.keys()].sort(),
    }));
  const legs = (ids: number[]) =>
    DENSE_PAPER.filter((row) => !ids.length || ids.includes(row.strategyId))
      .flatMap((row) => ['entry', 'exit'].map((kind) => `paper:paper:${row.id}:${kind}`))
      .sort();
  // Count input at capture time, including the first press on the canvas.
  // The inspector stops propagation and can also be operated by keyboard.
  const inputs = await page.evaluateHandle(() => {
    const events: string[] = [];
    for (const type of ['pointerdown', 'keydown', 'wheel'])
      window.addEventListener(type, (event) => events.push(event.type), true);
    return () => events.splice(0);
  });
  for (const ids of [[], [1208, 1209]]) {
    // Also restore a non-default scope so Show all cannot stand in for Restore.
    if (ids.length)
      await probe.evaluate(({ chartPage }, ids) => {
        chartPage.overlaySettings.setStrategyFilter({ ids, scope: { backtest: false } });
      }, ids);
    await expect.poll(async () => (await view()).ids).toEqual(legs(ids));
    const before = await view();
    const marker = await snapshot(probe);
    expect(marker.point).toBeTruthy();
    await page.mouse.click(marker.point!.x, marker.point!.y);
    await expectSharedTrades(
      dialog,
      DENSE_PAPER.slice(0, 14).filter(row => !ids.length || ids.includes(row.strategyId)).map(row => row.id),
    );
    const row = dialog.getByRole('article').filter({
      has: page.getByRole('button', { name: 'Focus #7001', exact: true }),
    });
    const only = row.getByRole('button', { name: 'Only this strategy' });
    await expect(only).toBeInViewport({ ratio: 1 });
    await only.click();
    await expect.poll(() => paperQueries.at(-1)).toEqual(['1208']);
    await expect.poll(view).toEqual({
      filter: { ...before.filter, ids: [1208] },
      ids: legs([1208]),
    });
    await expect(strip.getByTestId('strategy-chip')).toContainText('Strategy #1208');
    const isolate = await inputs.evaluate((take) => take());
    expect(isolate).toEqual(['pointerdown', 'pointerdown']);
    const restore = strip.getByRole('button', { name: 'Restore previous filter' });
    await expect(restore).toBeInViewport({ ratio: 1 });
    await restore.click();
    await expect.poll(() => paperQueries.at(-1)).toEqual(ids.map(String));
    await expect.poll(view).toEqual(before);
    const after = await snapshot(probe);
    expect(after.recovered).toEqual(marker.recovered);
    expect(after.prices).toEqual([1.1468, 1.14832, 1.14845, 1.14849, 1.16645]);
    const restored = await inputs.evaluate((take) => take());
    expect(restored).toEqual(['pointerdown']);
    console.log(JSON.stringify({ filter: before.filter, isolate, restored, legs: after.recovered.length }));
  }
  await verify();
  expect(errors).toEqual([]);
});

for (const filteredHistory of [false, true]) {
  test(
    'readability isolates paper via GET with engine filtering ' + filteredHistory,
    async ({ page, baseURL }) => {
      const mock = await chartDenseEngine(page, baseURL!, { enabled: true, filteredHistory });
      await page.goto('/chart-analysis');
      await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
      const probe = await instrumentChart(page);
      const count = () => probe.evaluate(({ host }) => host.displayData()?.records.size);
      await expect.poll(count).toBe(120);
      const verify = await watchDisplayRequests(page);
      const at = mock.requests.length;
      await probe.evaluate(({ chartPage }) => chartPage.overlaySettings.isolateStrategy(1208));
      await expect.poll(() => mock.paperQueries.at(-1)).toEqual(['1208']);
      await expect.poll(count).toBe(filteredHistory ? 22 : 20);
      await expect(page.getByTestId('strategy-chip')).toContainText('Strategy #1208');
      await probe.evaluate(({ chartPage }) => chartPage.overlaySettings.restoreStrategyFilter());
      await expect.poll(() => mock.paperQueries.at(-1)).toEqual([]);
      await expect.poll(count).toBe(120);
      expect(mock.requests.slice(at).filter((r) => !r.startsWith('GET '))).toEqual([]);
      await verify();
      expect(mock.errors).toEqual([]);
    },
  );
}

test('readability C39 keeps the external strip, line and pin on the newest scoped snapshot', async ({
  page, baseURL,
}) => {
  const { strip, dialog, setExternalSnapshot, errors } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const verify = await watchDisplayRequests(page);
  const publish = async (snapshot: typeof DENSE_EXTERNAL) => {
    setExternalSnapshot(snapshot);
    await probe.evaluate(({ chartPage }) => {
      // Exercise the normal account poll with a fixed clock and a mocked list.
      (chartPage as unknown as { externalAccounts: { refresh(): void } }).externalAccounts.refresh();
    });
  };
  const check = async (volume: number, age: number, stale: boolean) => {
    await expect(strip).toContainText('ACCT 1 position · 0.3 lots long');
    await expect(strip).toContainText('1 pending');
    await expect(strip).toContainText('EXT 1 on EURUSD · ' + volume + ' lots short');
    await expect(strip).toContainText('1 external on other symbols');
    await expect(strip).toContainText('External snapshot ' + age + ' s old' + (stale ? ' · stale' : ''));
    await expect(dialog).toContainText('External · not engine-managed');
    await expect(dialog).toContainText('9002');
    await expect(dialog).toContainText('1.14849');
    await expect(dialog).toContainText('Sell ' + volume + ' lots');
    await expect(dialog).toContainText(age + ' s ago' + (stale ? ' · stale' : ''));
    await expect(dialog.getByRole('button')).toHaveText(['Close', 'Copy ID']);
    await expect.poll(() => probe.evaluate(({ host }) =>
      host.readable().hits.lines.filter(hit => hit.line.source === 'external')
        .map(({ line }) => [line.overlayId, line.price, line.external?.asOfMs, line.label]),
    )).toEqual([[
      'external:71:9002', 1.14849, DENSE_NOW - age * 1000,
      'EXT #9002 Sell ' + volume + ' · protection not reported' + (stale ? ' · stale' : ''),
    ]]);
  };
  const tag = (await paintedLabels(page)).find(l => l.visible && l.text.startsWith('EXT #9002'));
  expect(tag).toBeDefined();
  await page.mouse.click(tag!.clientX, tag!.clientY);
  await check(0.15, 5, false);
  const [entry, elsewhere] = DENSE_EXTERNAL.positions;
  const reduced = { ...entry, volume: 0.07 };
  await publish({
    ...DENSE_EXTERNAL, asOfMs: DENSE_NOW - 1000, grossLots: 0.27,
    positions: [reduced, { ...reduced }, elsewhere],
  });
  await check(0.07, 1, false);
  await publish({
    ...DENSE_EXTERNAL, asOfMs: DENSE_NOW - 74_000, grossLots: 0, isStale: true, positions: [],
  });
  await expect(strip).toContainText('External snapshot 74 s old · stale ignored');
  await check(0.07, 1, true);
  await publish({ ...DENSE_EXTERNAL, asOfMs: DENSE_NOW });
  await check(0.15, 0, false);
  await expect(strip).not.toContainText('stale');
  await expect(dialog).not.toContainText('stale');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await verify();
  expect(errors).toEqual([]);
  await probe.dispose();
});

test('readability refreshes scoped exposure and the book on new engine events', async ({
  page,
  baseURL,
}) => {
  const mock = await chartDenseEngine(page, baseURL!, { enabled: true, syntheticFeed: true });
  await page.goto('/chart-analysis');
  const strip = page.getByTestId('exposure-strip');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await expect(strip).toContainText('1 pending');
  await expect.poll(() => mock.pushQuote(1.14858)).toBe(true);
  const verify = await watchDisplayRequests(page);
  const count = (path: string) =>
    mock.requests.filter((r) => r === 'POST ' + path + '/list').length;
  const accounts = count('trading-account');
  mock.staleSnapshot();
  mock.pushEvent('externalExposureChanged', { tradingAccountId: 71, symbols: ['EURUSD'] });
  await expect.poll(() => count('trading-account'), { timeout: 2500 }).toBeGreaterThan(accounts);
  await expect(strip).toContainText('stale');
  let orders = count('order');
  let positions = count('position');
  mock.pushEvent('positionUpdated', { symbol: 'GBPUSD', kind: 'price' });
  await page.waitForTimeout(600);
  expect(count('order')).toBe(orders);
  for (const event of ['orderCancelled', 'orderModified', 'positionUpdated']) {
    mock.pushEvent(event, { symbol: 'EURUSD', tradingAccountId: 71, kind: 'stops' });
    await expect.poll(() => count('order')).toBe(orders + 3);
    await expect.poll(() => count('position')).toBe(positions + 2);
    orders += 3;
    positions += 2;
  }
  await expect(strip).toContainText('External protection not reported');
  await verify();
  expect(mock.errors).toEqual([]);
});

for (const mode of ['on', 'off', 'on with simultaneous feed'] as const) {
  const enabled = mode !== 'off';
  test(`readability C24 replay in linked panes and assistant context, flag ${mode}`, async ({
    page,
    baseURL,
  }) => {
    const mock = await chartDenseEngine(page, baseURL!, {
      enabled,
      // Complete the mock socket handshake and the legacy startup viewport save.
      // Both flag states use the same hub, without publishing any ticks.
      syntheticFeed: true,
      acknowledgeLayout: true,
      state: {
        ...DENSE_LAYOUT,
        scripts: [],
        link: 1,
        split: { layout: '2h' },
        charts: [{ symbol: 'EURUSD', resolution: '60', link: 1 }],
      },
    });
    await page.goto('/chart-analysis');
    await expect(page.locator('app-chart-host')).toHaveCount(2, { timeout: 20000 });
    const probe = await instrumentChart(page);
    await expect.poll(() => probe.evaluate(({ chartPage }) => {
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      return [chart.bars().length, chart.comparePanels()[0]?.bars.length];
    })).toEqual([400, 400]);
    await probe.evaluate(async ({ settle }) => { await document.fonts.ready; await settle(); });
    // The first time-range sync changes the restored spacing. Wait for its
    // acknowledged save before measuring all replay actions, including entry.
    await expect.poll(() => probe.evaluate(({ chartPage }) => {
      const workspace = chartPage.workspace as unknown as { status(): string };
      return workspace.status();
    })).toBe('saved');
    const guard = await watchDisplayRequests(page);
    // Also exercise entry in the same frame as a linked price update.
    // This used to save replay's adjusted spacing into the live layout.
    if (mode !== 'on with simultaneous feed') {
      await probe.evaluate(async ({ chartPage, settle }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        chart.replay.intrabar.set(false);
        chart.replay.start(347);
        await settle();
      });
    }
    const read = (future: number) => probe.evaluate(async ({ chartPage, settle }, replacement) => {
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      const count = 347;
      const last = chart.bars()[count - 1];
      const end = last.closeTime ?? last.time + 3600000;
      chart.replay.intrabar.set(false);
      chart.replay.start(count);
      chart.comparePanels.update(panels => panels.map(panel => ({
        ...panel,
        bars: panel.bars.map((bar, index) => index < count ? bar : {
          ...bar, high: replacement, close: replacement,
        }),
      })));
      const release = (id: number, time: number) => ({
        id, time, title: 'CPI', currency: 'USD', impact: 'High' as const,
        event: {
          id, scheduledAt: new Date(time).toISOString(), title: 'CPI', currency: 'USD', impact: 'High' as const,
          actual: time >= end ? String(replacement) : '3.0', previous: '2.0', forecast: String(replacement),
          forecastProvenance: 'PostRelease' as const, result: 'Miss' as const,
        },
      });
      chart.events.set([release(1, last.time), release(2, end - 1), release(3, end)]);
      chart.analysisOpen.set(true);
      await settle();
      const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
      const hosts = [...document.querySelectorAll('app-chart-host')].map(el =>
        ng.getComponent(el) as ChartHostComponent);
      const context = (chart as unknown as {
        pageContext: { capture(): { facts: { headline: string; figures: { barsLoaded: number; lastBarUtc: string } } } };
      }).pageContext.capture().facts;
      return {
        bars: hosts.map(host => host.bars().length),
        cut: hosts.map(host => host.informationCut().basis),
        prices: hosts.map(host => host.bars().at(-1)?.close),
        legends: [chart.legend()?.close, chart.panelLegends()[chart.comparePanels()[0].id]?.close],
        lastPrice: last.close,
        lastTime: new Date(last.time).toISOString(),
        events: hosts[0].events(),
        context,
        analysis: !!document.querySelector('app-chart-analysis'),
      };
    }, future);
    const first = await read(7);
    const second = await read(9);
    expect(first.bars).toEqual([347, enabled ? 347 : 400]);
    expect(first.cut).toEqual(enabled ? ['bar', 'bar'] : ['live', 'live']);
    expect(first.analysis).toBe(!enabled);
    await expect(page.locator('.chart-area app-replay-status')).toHaveCount(enabled ? 2 : 0);
    await expect(page.getByTestId('replay-status')).toHaveCount(enabled ? 2 : 0);
    await expect(page.locator('app-replay-panel')).toBeVisible();
    expect(first.context.figures.barsLoaded).toBe(enabled ? 347 : 400);
    if (enabled) {
      expect(first).toEqual(second);
      expect(first.prices).toEqual([first.lastPrice, first.lastPrice]);
      expect(first.legends).toEqual(first.prices);
      expect(first.context.headline).toMatch(/^Bar Replay is on/);
      expect(first.context.figures.lastBarUtc).toBe(first.lastTime);
      expect(first.events.map(event => event.id)).toEqual([1, 2]);
      expect(first.events[0].event).toMatchObject({ actual: '3.0', forecast: null, result: null });
      expect(first.events[0].replayNotes).toHaveLength(2);
      await expect(page.getByTestId('replay-analysis')).toBeVisible();
    } else {
      expect([first.prices[1], second.prices[1]]).toEqual([7, 9]);
      expect(first.events.map(event => event.id)).toEqual([1]);
      expect(first.events[0].event?.forecast).toBe('7');
      expect(first.context.headline).toMatch(/^Chart analysis/);
      await expect(page.getByTestId('replay-analysis')).toHaveCount(0);
    }
    await guard();
    expect(mock.errors).toEqual([]);
    await probe.dispose();
  });
}

for (const via of ['mark', 'list', 'flag off'] as const) {
  test(`readability C23 replay a selected trade via ${via}`, async ({ page, baseURL }, info) => {
    const enabled = via !== 'flag off';
    const mock = await chartDenseEngine(page, baseURL!, {
      enabled,
      tester: true,
      syntheticFeed: true,
      acknowledgeLayout: true,
      state: {
        ...DENSE_LAYOUT,
        v: 3,
        display: { density: { paper: 'off' } },
        ...(via === 'list' ? {
          link: 1,
          split: { layout: '2h' },
          charts: [{ symbol: 'EURUSD', resolution: '60', link: 1 }],
        } : {}),
        scripts: [{
          ...DENSE_LAYOUT.scripts![0],
          kind: 'strategy',
          pineSource: '//@version=6\nstrategy("Fixture", overlay=true)\nplot(high)',
        }],
      },
    });
    await page.goto('/chart-analysis');
    await expect.poll(() => mock.requests, { timeout: 20000 }).toContain('POST scripting/run');
    const probe = await instrumentChart(page);
    const view = () => probe.evaluate(async ({ host, settle }) => {
      await settle();
      const api = host as unknown as ChartHostComponent;
      return { range: api.visibleRangeMs(), state: api.viewState() };
    });
    await expect(page.getByTestId('replay-status')).toHaveCount(0);
    if (via !== 'mark') {
      await page.locator('app-chart-bottom-bar').getByRole('button', { name: 'Strategy Tester' }).click();
      await page.getByRole('tab', { name: /List of trades/ }).click();
      await expect(page.locator('.tl__trade')).toHaveCount(1);
    }
    const guard = await watchDisplayRequests(page);
    const before = await view();
    const linkedViews = () => page.locator('.compare app-chart-host').evaluateAll(elements => {
      const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
      return elements.map(el => {
        const api = ng.getComponent(el) as ChartHostComponent;
        return { range: api.visibleRangeMs(), state: api.viewState() };
      });
    });
    const linkedBefore = await linkedViews();
    if (via === 'list') expect(linkedBefore).toHaveLength(1);
    const scope = via === 'mark' ? await openTesterMark(page, probe) : page.locator('.tl__trade');
    const action = scope.getByRole('button', { name: /Replay this trade/ });
    if (!enabled) {
      await expect(action).toHaveCount(0);
      await expect(page.locator('.tl__jumps')).toHaveCount(0);
    } else {
      await action.press('Enter');
      await expect(page.getByTestId('replay-trade-focus')).toContainText('Replaying Trade #7');
      await expect(page.locator('app-mark-inspector')).toHaveCount(0);
      const status = page.locator('.chart-area app-replay-status');
      await expect(status).toHaveCount(via === 'list' ? 2 : 1);
      const entry = Date.parse(DENSE_CANDLES[346].timestamp);
      const exit = Date.parse(DENSE_CANDLES[352].timestamp);
      const read = () => probe.evaluate(({ chartPage }) => {
        const replay = (chartPage as unknown as ChartAnalysisPageComponent).replay;
        return { index: replay.index(), focus: replay.tradeFocus(), clock: replay.status()?.clockMs };
      });
      expect(await read()).toMatchObject({
        index: 326, clock: Date.parse(DENSE_CANDLES[326].timestamp),
        focus: { openedAt: entry + 123, closedAt: exit + 456, passed: false },
      });
      for (const strip of await status.all()) {
        await expect(strip.getByTestId('replay-badge')).toBeVisible();
        expect(await strip.evaluate(el => {
          const pane = el.closest('.chart-area')!.getBoundingClientRect();
          const canvas = el.closest('app-chart-host')!.querySelector('.chart-host')!.getBoundingClientRect();
          if (canvas.height < 100 || canvas.bottom > el.getBoundingClientRect().top) return false;
          return [...el.querySelectorAll('[data-testid]')].every(field => {
            const r = field.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.top >= pane.top && r.bottom <= pane.bottom &&
              r.left >= pane.left && r.right <= pane.right;
          });
        }), 'all replay fields visible inside the chart pane').toBe(true);
        await expect(strip.getByTestId('replay-clock')).toHaveText(
          DENSE_CANDLES[326].timestamp.slice(0, 16).replace('T', ' ') + ' UTC',
        );
        await expect(strip.getByTestId('replay-source')).toContainText('Whole 1h bars');
        await expect(strip.getByTestId('replay-speed')).toContainText('Paused');
        await expect(strip.getByTestId('replay-last-closed')).toContainText(DENSE_CANDLES[325].timestamp.slice(0, 16).replace('T', ' '));
      }
      if (via === 'list') {
        await expect(page.getByTestId('tester-suspended')).toContainText('Trade replay uses loaded bars');
        await expect(page.locator('.tl__trade')).toHaveCount(0);
        await expect(status.last()).toContainText('linked');
      }
      await expect(page.getByRole('combobox', { name: 'Steps per second' })).toHaveValue('4');
      await expect(page.getByTestId('script-chip')).toContainText('Paused during trade replay');
      await page.screenshot({ path: info.outputPath('replay.png'), scale: 'css' });
      await page.getByRole('slider', { name: 'Replay position' }).fill('352');
      expect((await read()).focus?.passed).toBe(false);
      await page.getByRole('button', { name: 'Forward one step' }).click();
      await expect(page.getByTestId('replay-trade-focus')).toContainText('its exit is behind the head.');
      expect((await read()).focus?.passed).toBe(true);
      await page.locator('app-replay-panel').getByRole('button', { name: 'Exit', exact: true }).click();
      await expect(page.getByTestId('replay-status')).toHaveCount(0);
      await expect.poll(view).toEqual(before);
      await expect.poll(linkedViews).toEqual(linkedBefore);
      if (via === 'list') await expect(action).toBeVisible();
    }
    await guard();
    expect(mock.errors).toEqual([]);
    await probe.dispose();
  });
}

test('readability C23 replays one paper execution from the 14-entry cluster', async ({
  page, baseURL,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true,
  });
  await page.goto('/chart-analysis');
  const strip = page.getByTestId('exposure-strip');
  await expect(strip).toContainText('EXT 1 on EURUSD', { timeout: 20000 });
  await expect.poll(() => mock.requests.filter(r => r === 'POST scripting/run').length).toBeGreaterThanOrEqual(2);
  const probe = await instrumentChart(page);
  const guard = await watchDisplayRequests(page);
  const plot = page.locator('app-chart-host .chart-host[tabindex="0"]').first();
  await plot.focus();
  const announced = await stepToSharedCluster(page);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Chart mark details' });
  expect(await expectSharedTrades(dialog)).toBe(announced);
  await expect(dialog.getByRole('button', { name: 'Replay this trade' })).toHaveCount(announced);
  for (const { id } of DENSE_PAPER.slice(0, 14))
    await expect(dialog.getByRole('article').filter({ hasText: 'Focus #' + id })
      .getByRole('button', { name: 'Replay this trade' })).toHaveCount(1);
  const row = dialog.getByRole('article').filter({ hasText: 'Focus #7013' });
  await row.getByRole('button', { name: 'Replay this trade' }).click();
  await expect(page.getByTestId('replay-trade-focus')).toContainText('Replaying Trade #7013');
  await expect(strip).toContainText('Bar replay');
  const state = () => probe.evaluate(({ chartPage }) => {
    const r = (chartPage as unknown as ChartAnalysisPageComponent).replay;
    return { index: r.index(), playing: r.playing(), focus: r.tradeFocus() };
  });
  expect(await state()).toMatchObject({
    index: 356,
    focus: { openedAt: Date.parse(DENSE_PAPER[12].entryAt), closedAt: Date.parse(DENSE_PAPER[12].closedAt!), passed: false },
  });
  const pane = page.locator('.chart-area app-replay-status');
  await expect(pane.getByTestId('replay-badge')).toBeInViewport({ ratio: 1 });
  await page.getByRole('combobox', { name: 'Steps per second' }).selectOption('60');
  await expect(pane.getByTestId('replay-speed')).toHaveText('Paused · 60 steps/s');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(state).toMatchObject({ index: 392, playing: false, focus: { passed: true } });
  await page.screenshot({ path: info.outputPath('paper-replay.png'), scale: 'css' });
  await page.locator('app-replay-panel').getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await guard();
  expect(mock.errors).toEqual([]);
  await probe.dispose();
});

test('readability INSP opens the announced trade and highlights the mismatched H1 candle by keyboard', async ({
  page, baseURL,
}, info) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true,
  });
  const open = DENSE_CANDLES[376].timestamp;
  const reads: number[] = [];
  await page.route('**/strategy-intelligence/dossier/*?*', route =>
    route.fulfill({ json: { status: false, responseCode: '-14' } }),
  );
  await page.route('**/strategy/*/parity/timeline?*', route => {
    const request = route.request();
    expect(request.method()).toBe('GET');
    const strategyId = Number(new URL(request.url()).pathname.split('/').at(-3));
    const trade = DENSE_PAPER.find(row => row.strategyId === strategyId)!;
    reads.push(trade.id);
    const intended = {
      ...TIMELINE.fills[0], timeUtc: open, barTimeUtc: open, lots: trade.lotSize,
      price: trade.entryPrice - 0.0002,
    };
    const actual = {
      ...intended, id: 'paper:entry', source: 'paper', paperExecutionId: trade.id,
      timeUtc: trade.entryAt, barTimeUtc: null, price: trade.entryPrice,
    };
    const data = {
      ...TIMELINE, strategyId, fromUtc: open, toUtc: trade.closedAt, fills: [intended, actual],
      pairs: [{ ...TIMELINE.pairs[0], toFillId: actual.id, latencyMs: Date.parse(trade.entryAt) - Date.parse(open) }],
    };
    return route.fulfill({ json: { status: true, responseCode: '00', data } });
  });
  await page.goto('/chart-analysis');
  const strip = page.getByTestId('exposure-strip');
  await expect(strip).toContainText('EXT 1 on EURUSD', { timeout: 20000 });
  await expect.poll(() => mock.requests.filter(r => r === 'POST scripting/run').length).toBeGreaterThanOrEqual(2);
  const probe = await instrumentChart(page);
  const guard = await watchDisplayRequests(page);
  const plot = page.locator('app-chart-host .chart-host[tabindex="0"]').first();
  const announcement = page.getByTestId('mark-announcement');
  const inspector = page.getByTestId('trade-inspector-dock');
  const subject = () => probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).tradeInspectorSubject()?.paperExecutionId,
  );
  const scan = async (view: string) => {
    const report = await new AxeBuilder({ page }).analyze();
    const issues = report.violations
      .filter(v => v.impact === 'critical' || v.impact === 'serious')
      .map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
    expect.soft(issues, view).toEqual([]);
  };
  const tabTo = async (button: Locator) => {
    await expect(button).toBeVisible();
    for (let i = 0; i < 24 && !(await button.evaluate(el => el === document.activeElement)); i++)
      await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
  };
  await expect(plot).toHaveAttribute('aria-keyshortcuts', 'Shift+Enter');
  await plot.focus();
  await stepToSharedCluster(page);
  // The oldest mark of the group is announced: the first entry, or an older exit that shares the group.
  await expect(announcement).toContainText(/#70\d\d$/);
  const announced = Number((await announcement.textContent())!.trim().slice(-4));
  await page.keyboard.press('Shift+Enter');
  await expect(inspector.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  expect(await subject()).toBe(announced);
  await expect.poll(() => reads).toContain(announced);
  await scan('Trade inspector');
  await page.keyboard.press('Escape');
  await expect(inspector).toHaveCount(0);
  await expect(plot).toBeFocused();

  // The second execution shares a candle with the first, but filled a minute later.
  await stepToSharedCluster(page);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Chart mark details' });
  await tabTo(dialog.getByRole('button', { name: 'Focus #7002' }));
  await page.keyboard.press('Shift+Enter');
  await expect(dialog).toHaveCount(0);
  await expect(inspector.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  expect(await subject()).toBe(7002);
  await tabTo(inspector.getByRole('tab', { name: 'Execution' }));
  await page.keyboard.press('Enter');
  const jump = inspector.getByRole('button', { name: 'Go to the first mismatched candle' });
  await tabTo(jump);
  await scan('Execution comparison');
  const before = await probe.evaluate(({host}) => ({
    bars: host.price.data(), spacing: host.chart.timeScale().options().barSpacing,
  }));
  const paint = await page.evaluateHandle(() => {
    const xs: number[] = [];
    const ctx = CanvasRenderingContext2D.prototype;
    const original = ctx.fillRect;
    ctx.fillRect = function (x, y, w, h) {
      if (Math.abs(this.globalAlpha - 0.14) < 0.0001 && y === 0 && h > 100) xs.push(x + w / 2);
      original.call(this, x, y, w, h);
    };
    return { xs, restore: () => { ctx.fillRect = original; } };
  });
  await page.keyboard.press('Enter');
  await expect(inspector).toHaveCount(0);
  await expect(plot).toBeFocused();
  await expect(announcement).toContainText('Highlighted candle · ' + open);
  const after = await probe.evaluate(async ({host, settle}, ms) => {
    await settle();
    const scale = host.chart.timeScale();
    return {
      bars: host.price.data(), spacing: scale.options().barSpacing,
      width: scale.width(), x: scale.timeToCoordinate(ms / 1000 as UTCTimestamp),
    };
  }, Date.parse(open));
  expect(after.bars).toEqual(before.bars);
  expect(after.spacing).toBeCloseTo(before.spacing, 5);
  expect(Math.abs(after.x! - after.width / 2)).toBeLessThanOrEqual(1);
  const centers = await paint.evaluate(({xs, restore}) => { restore(); return xs; });
  expect(centers).toContain(after.x);
  await paint.dispose();
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  await scan('Highlighted candle');
  await page.screenshot({ path: info.outputPath('mismatch.png'), scale: 'css' });
  await page.keyboard.press('Escape');
  await expect(announcement).not.toContainText('Highlighted candle');
  // Panning to the oldest loaded candle would normally trigger a history POST.
  const oldest = DENSE_CANDLES[0].timestamp;
  const edge = await probe.evaluate(async ({ host, settle }, ms) => {
    const chart = host as unknown as ChartHostComponent;
    const missing = chart.revealTime(ms - 1);
    const found = chart.revealTime(ms);
    await settle();
    return { missing, found, from: host.chart.timeScale().getVisibleLogicalRange()!.from };
  }, Date.parse(oldest));
  expect(edge.missing).toBe(false);
  expect(edge.found).toBe(true);
  expect(edge.from).toBeLessThan(10);
  await expect(announcement).toContainText('Highlighted candle · ' + oldest);
  await page.keyboard.press('Escape');
  await expect(announcement).not.toContainText('Highlighted candle');
  expect(reads).toEqual([7001, 7002]);
  await guard();
  expect(mock.errors).toEqual([]);
  await probe.dispose();
});

test('readability INSP flag off keeps the original plot, shortcut handling and range', async ({ page, baseURL }) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: false, syntheticFeed: true, acknowledgeLayout: true,
  });
  await page.goto('/chart-analysis');
  await expect.poll(() => mock.requests.filter(r => r === 'POST scripting/run').length, { timeout: 20000 })
    .toBeGreaterThanOrEqual(2);
  const probe = await instrumentChart(page);
  const guard = await watchDisplayRequests(page);
  const plot = page.locator('app-chart-host .chart-host').first();
  await expect(plot).not.toHaveAttribute('tabindex', '0');
  await expect(plot).not.toHaveAttribute('aria-keyshortcuts');
  expect(await plot.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', shiftKey: true, bubbles: true, cancelable: true,
  })))).toBe(true);
  const result = await probe.evaluate(async ({host, settle}, ms) => {
    const scale = host.chart.timeScale();
    const before = scale.getVisibleLogicalRange();
    const revealed = (host as unknown as ChartHostComponent).revealTime(ms);
    await settle();
    return { revealed, before, after: scale.getVisibleLogicalRange() };
  }, Date.parse(DENSE_PAPER[1].entryAt));
  expect(result.revealed).toBe(false);
  expect(result.after).toEqual(result.before);
  await expect(page.getByTestId('trade-inspector-dock')).toHaveCount(0);
  await expect(page.getByTestId('mark-announcement')).toHaveCount(0);
  await guard();
  expect(mock.requests.filter(r => r.includes('/parity/timeline'))).toEqual([]);
  expect(mock.errors).toEqual([]);
  await probe.dispose();
});

for (const enabled of [true, false]) {
  test(`readability DATA quote status, live source and replay isolation, flag ${enabled ? 'on' : 'off'}`, async ({
    page, baseURL,
  }, info) => {
    const mock = await chartDenseEngine(page, baseURL!, {
      enabled, syntheticFeed: true, acknowledgeLayout: true, state: { ...DENSE_LAYOUT, scripts: [] },
    });
    await page.goto('/chart-analysis');
    await expect(page.locator('app-chart-host')).toHaveCount(1, { timeout: 20000 });
    const probe = await instrumentChart(page);
    await expect.poll(() => probe.evaluate(({ chartPage }) =>
      (chartPage as unknown as ChartAnalysisPageComponent).bars().length,
    )).toBe(400);
    // A minute old: a quote older than the last one is ignored, and the next one is 16.5 s old.
    await expect.poll(() => mock.pushQuote(1.14858, 60_000)).toBe(true);
    const guard = await watchDisplayRequests(page);
    const chip = page.getByTestId('data-quality-chip');
    const details = page.getByTestId('data-quality-details');
    const quote = details.locator('[data-row=quote]');
    const feed = details.locator('[data-row=feed]');
    const axis = () => probe.evaluate(({ host }) => {
      const primitive = (host as unknown as {
        feedAgeLabelView: { priceAxisViews(): { text(): string; backColor(): string }[] };
      }).feedAgeLabelView;
      const view = primitive.priceAxisViews()[0];
      return { text: view.text(), color: view.backColor() };
    });
    const push = async (symbol: string, sourceId: string, age: number, delayedMinutes?: number) => {
      const now = await page.evaluate(() => Date.now());
      mock.pushEvent('priceUpdated', {
        symbol, sourceId, delayedMinutes, serverUtc: now, timeUtc: now - age,
        bid: 1.14858, ask: 1.1487, last: 1.14858,
      });
    };
    await push('EURUSD', 'fixture-venue', 16500, 15);
    await expect.poll(axis).toMatchObject({ color: '#ef4444', text: expect.stringContaining('s ago') });
    if (enabled) {
      await chip.focus();
      await page.keyboard.press('Enter');
      await expect(details.getByRole('button', { name: 'Close data quality' })).toBeFocused();
      await expect(feed).toContainText('Delayed 15 min');
      await expect(feed).toContainText('Live prices from fixture-venue');
      await expect(quote).toHaveAttribute('data-tone', 'bad');
      await push('GBPUSD', 'unrelated', 0, 60);
      await probe.evaluate(({ settle }) => settle());
      await expect(feed).toContainText('fixture-venue');
      await expect(feed).not.toContainText('unrelated');
      await expect(page.getByTestId('exposure-strip')).toContainText('ACCT 1 position');
      await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
      const report = await new AxeBuilder({ page }).analyze();
      const failures = report.violations
        .filter(v => v.impact === 'critical' || v.impact === 'serious')
        .map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
      expect(failures).toEqual([]);
      await page.screenshot({ path: info.outputPath('data-quality.png'), scale: 'css' });
      await push('EURUSD', 'current-venue', 4000);
      await expect(quote).toHaveAttribute('data-tone', 'warn');
      await expect.poll(axis).toMatchObject({ color: '#f59e0b' });
      await expect(feed).not.toContainText('Delayed');
      await expect(feed).toContainText('current-venue');
      await push('EURUSD', 'current-venue', 50);
      await expect(quote).toHaveAttribute('data-tone', 'ok');
      await page.keyboard.press('Escape');
      await expect(chip).toBeFocused();
    } else {
      await expect(chip).toHaveCount(0);
      expect(await probe.evaluate(({chartPage}) =>
        (chartPage as unknown as ChartAnalysisPageComponent).dataQuality(),
      )).toBeNull();
    }
    await probe.evaluate(async ({ chartPage, settle }) => {
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      chart.replay.intrabar.set(false);
      chart.replay.start(347);
      await settle();
    });
    if (enabled) {
      await expect.poll(axis).toMatchObject({ text: '' });
      await chip.focus();
      await page.keyboard.press('Enter');
      await expect(quote).toContainText('Bar Replay');
      await expect(feed).not.toContainText('current-venue');
      await page.keyboard.press('Escape');
    } else {
      expect((await axis()).text).toContain('ago');
      await expect(details).toHaveCount(0);
    }
    await guard();
    expect(mock.errors).toEqual([]);
    await probe.dispose();
  });
}

test('readability DATA replaces an in-flight candle read on account change and ignores the old refusal', async ({
  page, baseURL,
}) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true, state: { ...DENSE_LAYOUT, scripts: [] },
  });
  await page.goto('/chart-analysis');
  const strip = page.getByTestId('exposure-strip');
  await expect(strip).toContainText('EXT 1 on EURUSD', { timeout: 20000 });
  const probe = await instrumentChart(page);
  const state = () => probe.evaluate(({ chartPage }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    return { loading: chart.loading(), error: chart.error(), length: chart.bars().length };
  });
  const ready = { loading: false, error: null, length: 400 };
  await expect.poll(state).toEqual(ready);
  // Defer just the two H1 replies. M1 tail reads still use the dense mock.
  const release: (() => void)[] = [];
  await page.route('**/market-data/candle/list', async route => {
    if (route.request().postDataJSON()?.filter?.timeframe !== 'H1') return route.fallback();
    const first = !release.length;
    await new Promise<void>(done => release.push(done));
    if (first) return route.fulfill({
      json: {status: false, responseCode: '-403-entitlement', message: 'Previous account denied'},
    });
    return route.fallback();
  });
  const scope = await probe.evaluateHandle(({ chartPage }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    const { accounts } = (chartPage as unknown as {
      accountScope: { accounts: { (): unknown[]; set(value: unknown[]): void } };
    }).accountScope;
    const initial = accounts();
    void chart.reload();
    return (restore: boolean) => accounts.set(restore ? initial : []);
  });
  await expect.poll(() => release.length).toBe(1);
  await scope.evaluate(switchScope => switchScope(false));
  await expect.poll(() => release.length).toBe(2);
  release[0]();
  await probe.evaluate(({ settle }) => settle());
  expect(await state()).toEqual({...ready, loading: true});
  release[1]();
  await expect.poll(state).toEqual(ready);
  await scope.evaluate(switchScope => switchScope(true));
  await expect(strip).toContainText('ACCT 1 position');
  await expect(strip).toContainText('EXT 1 on EURUSD');
  const guard = await watchDisplayRequests(page);
  await page.getByTestId('data-quality-chip').click();
  await expect(page.getByTestId('data-quality-details')).not.toContainText('Previous account denied');
  await page.keyboard.press('Escape');
  await guard();
  expect(release).toHaveLength(2);
  // Interval selection has its own reload. It must not also look like an
  // account change and issue another open/closed and working-order group.
  const start = mock.requests.length;
  await probe.evaluate(async ({ chartPage, settle }) => {
    (chartPage as unknown as ChartAnalysisPageComponent).selectResolution('15');
    await settle();
  });
  await expect.poll(() => probe.evaluate(({chartPage}) => chartPage.barsFor()?.resolution)).toBe('15');
  await probe.evaluate(({settle}) => settle());
  const batch = mock.requests.slice(start);
  expect(batch.filter(r => r === 'POST position/list')).toHaveLength(2);
  expect(batch.filter(r => r === 'POST order/list')).toHaveLength(3);
  expect(mock.errors).toEqual([]);
  await scope.dispose();
  await probe.dispose();
});

test('readability C11 toolbar groups and favourites at both width transitions', async ({ page, baseURL }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const { errors, strip } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const toolbar = page.locator('app-chart-analysis-page header.toolbar');
  const button = (name: string) => toolbar.getByRole('button', { name, exact: true });
  // The interval menu is checked in the dark theme and then in the light one again.
  const guard = await watchDisplayRequests(page, undefined, 2);
  const data = () => probe.evaluate(({ chartPage, host }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    return JSON.stringify([chart.symbol(), chart.resolution(), chart.style(), chart.bars(),
      host.scriptResults().map(layer => layer.result)]);
  });
  const before = await data();
  // Seed the signal directly. Clicking a star would explicitly save a preference.
  const favourites = await probe.evaluate(async ({ chartPage, settle }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    const list = chart.resolutionGroups.flatMap(group => group.items.map(item => item.id));
    chart.favouriteIntervals.set(list);
    await settle();
    return list.map(chart.resolutionLabel);
  });
  expect(favourites).toHaveLength(18);
  const resizeToolbar = async (width: number) => {
    // The shell sidebar changes available space. Exercise the exact queried content width.
    await toolbar.evaluate((bar, px) => {
      bar.style.boxSizing = 'content-box';
      bar.style.width = px + 'px';
    }, width);
    await probe.evaluate(({ settle }) => settle());
    expect(await toolbar.evaluate(bar => getComputedStyle(bar).width)).toBe(width + 'px');
  };
  const sizes = async (width: number) => {
    await resizeToolbar(width);
    expect(await toolbar.evaluate(bar => {
      const bounds = bar.getBoundingClientRect();
      const buttons = Array.from(bar.querySelectorAll('button')).filter(el => el.getClientRects().length);
      return buttons.flatMap((el, i) => {
        const rect = el.getBoundingClientRect();
        const crossed = buttons.slice(0, i).some(other => {
          const b = other.getBoundingClientRect();
          return b.right > rect.left && b.left < rect.right && b.bottom > rect.top && b.top < rect.bottom;
        });
        return crossed || rect.left < bounds.left || rect.right > bounds.right ||
          rect.top < bounds.top || rect.bottom > bounds.bottom ? [el.outerHTML] : [];
      });
    }), 'Overlapping or clipped buttons at ' + width).toEqual([]);
    for (const name of ['Symbol EURUSD', 'Interval 1h', 'Candles', 'Indicators', 'Indicator templates',
      'Chart overlays, 3 on', 'Alert', 'Analyse', 'Trade', 'Replay', 'Select layout']) {
      await expect(button(name)).toBeInViewport({ ratio: 1 });
    }
    await expect(toolbar.locator('.tb-layout-name')).toBeInViewport({ ratio: 1 });
    await expect(toolbar.locator('.tb-label:visible')).toHaveCount(width >= 1180 ? 5 : 0);
    await expect(button('More')).toHaveCount(width < 910 ? 1 : 0);
    for (const name of ['Compare', 'Zoom in', 'Zoom out', 'Undo history', 'Chart settings']) {
      await expect(button(name)).toHaveCount(width >= 910 ? 1 : 0);
    }
    await expect(strip).toContainText('ACCT 1 position');
    await expect(strip).toContainText('EXT 1 on EURUSD');
  };
  for (const name of ['Analysis tools', 'Alerts and analysis', 'Trading and replay', 'Edit and zoom', 'Chart workspace']) {
    await expect(toolbar.getByRole('group', { name, exact: true })).toHaveCount(1);
  }
  await sizes(1540);
  const shortcuts = toolbar.getByRole('group', { name: 'Interval shortcuts' }).getByRole('button');
  const wide = await shortcuts.count();
  expect(wide).toBeGreaterThan(0);
  await shortcuts.last().focus();
  await sizes(1180);
  expect(await shortcuts.count()).toBeLessThan(wide);
  await expect(button('Interval 1h')).toBeFocused();
  for (const width of [1179, 910, 909, 768]) await sizes(width);
  const spacing = () => probe.evaluate(({ host }) => host.chart.timeScale().options().barSpacing);
  const startSpacing = await spacing();
  const more = toolbar.getByRole('menu', { name: 'More chart actions' });
  await resizeToolbar(910);
  await button('Zoom in').focus();
  await resizeToolbar(909);
  await expect(button('More')).toBeFocused();
  await resizeToolbar(910);
  await expect(button('Zoom in')).toBeFocused();
  await resizeToolbar(909);
  await page.keyboard.press('Enter');
  await expect(more.getByRole('menuitem', { name: 'Chart commands' })).toBeFocused();
  await more.getByRole('menuitem', { name: 'Zoom out' }).focus();
  await resizeToolbar(910);
  await expect(button('Zoom out')).toBeFocused();
  // The menu must actually be destroyed so appModalA11y releases Escape.
  await expect(toolbar.locator('.tb-more-anchor [role="menu"]')).toHaveCount(0);
  await resizeToolbar(909);
  await expect(button('More')).toHaveAttribute('aria-expanded', 'false');
  await button('More').press('Enter');
  await expect(more.getByRole('menuitem', { name: 'Chart commands' })).toBeFocused();
  await resizeToolbar(910);
  await expect(button('Chart settings')).toBeFocused();
  const history = toolbar.getByRole('dialog', { name: 'Undo history' });
  const historyFocused = () => history.evaluate(el => el.contains(document.activeElement));
  await button('Undo history').press('Enter');
  await expect.poll(historyFocused).toBe(true);
  await resizeToolbar(909);
  await expect.poll(historyFocused).toBe(true);
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);
  await expect(button('More')).toBeFocused();
  await button('More').press('Enter');
  await more.getByRole('menuitem', { name: 'Undo history' }).press('Enter');
  await expect.poll(historyFocused).toBe(true);
  await resizeToolbar(910);
  await expect.poll(historyFocused).toBe(true);
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);
  await expect(button('Undo history')).toBeFocused();
  await resizeToolbar(909);
  await expect(button('More')).toBeFocused();
  await button('More').press('Enter');
  await more.getByRole('menuitem', { name: 'Chart commands' }).press('Enter');
  const commands = page.getByRole('combobox', { name: 'Search chart commands' });
  await expect(commands).toBeFocused();
  await resizeToolbar(910);
  await expect(commands).toBeFocused();
  await commands.press('Escape');
  await expect(button('Chart settings')).toBeFocused();
  await button('Indicators').focus();
  await resizeToolbar(768);
  await expect(button('Indicators')).toBeFocused();
  expect(await spacing()).toBe(startSpacing);
  const scan = async (label: string) => {
    const report = await new AxeBuilder({ page }).analyze();
    expect(report.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
      .map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])]), label).toEqual([]);
  };
  await button('More').press('Enter');
  for (const name of ['Compare', 'Zoom in', 'Zoom out', 'Undo history', 'Chart settings']) {
    await expect(more.getByRole('menuitem', { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press('Escape');
  await expect(button('More')).toBeFocused();
  for (const [trigger, label] of [['Interval 1h', 'Chart interval'], ['Candles', 'Price style'],
    ['Indicator templates', 'Indicator templates'], ['Select layout', 'Chart layout and links']]) {
    // The open style picker also contains a button named Candles.
    const opener = label === 'Price style' ? toolbar.getByTestId('style-button') : button(trigger);
    await opener.press('Enter');
    await expect(opener).toHaveAttribute('aria-expanded', 'true');
    const group = toolbar.getByRole('group', { name: label, exact: true });
    await expect(group).toBeInViewport({ ratio: 1 });
    await expect.poll(() => group.evaluate(el => el.contains(document.activeElement))).toBe(true);
    if (label === 'Chart interval') {
      const pinned = group.getByRole('group', { name: 'Favourite intervals' });
      await expect(pinned.getByRole('button')).toHaveText(favourites);
      const selected = pinned.getByRole('button', { name: '1h', exact: true, pressed: true });
      await expect(selected).toHaveCSS('text-decoration-line', 'underline');
      await probe.evaluate(async ({ chartPage, settle }) => { chartPage.theme.setTheme('dark'); await settle(); });
      await expect(selected).toHaveCSS('text-decoration-line', 'underline');
      await scan('Favourite intervals, dark');
      await probe.evaluate(async ({ chartPage, settle }) => { chartPage.theme.setTheme('light'); await settle(); });
      await expect(group.getByRole('button', { name: /^1 hour\b/, pressed: true })).toHaveCount(1);
      await expect(group.getByRole('button', { name: 'Favourite 1 hour', pressed: true })).toHaveCount(1);
      await group.getByRole('textbox', { name: 'Interval' }).press('Control+Shift+K');
      await expect(page.locator('app-chart-palette')).toHaveCount(0);
    } else if (label === 'Price style') {
      await expect(group.getByRole('button', { name: 'Candles', exact: true, pressed: true })).toHaveCount(1);
    } else if (label === 'Chart layout and links') {
      await expect(group.getByRole('button', { name: '1 chart', pressed: true })).toHaveCount(1);
      await expect(group.getByRole('button', { name: '2 charts side by side' })).toBeVisible();
      await expect(group.getByRole('button', { name: '2 charts stacked' })).toBeVisible();
    }
    await scan(label);
    await page.keyboard.press('Escape');
    await expect(opener).toHaveAttribute('aria-expanded', 'false');
    await expect(opener).toBeFocused();
  }
  await guard();
  expect(await data()).toBe(before);
  expect(errors).toEqual([]);
  await probe.dispose();
});

test('readability C11 toolbar preserves the original buttons and menus with the flag off', async ({ page, baseURL }) => {
  const mock = await chartDenseEngine(page, baseURL!, { enabled: false, syntheticFeed: true });
  await page.goto('/chart-analysis');
  const bar = page.locator('app-chart-analysis-page header.toolbar');
  await expect(page.locator('app-chart-host .chart-host').first()).toBeVisible({ timeout: 20000 });
  const probe = await instrumentChart(page);
  const guard = await watchDisplayRequests(page);
  await probe.evaluate(async ({ chartPage, settle }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    chart.favouriteIntervals.set(['15', '60']);
    await settle();
  });
  await expect(bar).not.toHaveAttribute('role');
  await expect(bar.locator('[data-tb-action]')).toHaveCount(0);
  await expect(bar.getByRole('group')).toHaveCount(0);
  await expect(bar.locator(':scope > button[title^="Switch to "]')).toHaveText(['15m', '1h']);
  for (const id of ['open-ticket', 'open-analysis', 'overlays-button', 'interval-button']) {
    await expect(bar.getByTestId(id)).not.toHaveAttribute('aria-label');
  }
  await bar.getByTestId('interval-button').click();
  const menu = bar.getByRole('menu');
  await expect(menu.getByRole('menuitemradio')).toHaveCount(18);
  await expect(menu.getByRole('group', { name: 'Favourite intervals' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await guard();
  expect(mock.errors).toEqual([]);
  await probe.dispose();
});

test('readability C11 toolbar pickers fit under wrapped rows at 390 px', async ({ page, baseURL }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 390, height: 844 });
  const { strip, errors } = await openReadableChart(page, baseURL!);
  const toolbar = page.locator('app-chart-analysis-page header.toolbar');
  const guard = await watchDisplayRequests(page);
  const probe = await instrumentChart(page);
  const state = () => probe.evaluate(({ chartPage, host }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    return JSON.stringify([chart.symbol(), chart.resolution(), chart.style(), chart.splitLayout(),
      chart.bars(), host.scriptResults().map(layer => layer.result)]);
  });
  const before = await state();
  const pickers = [
    [toolbar.getByTestId('interval-button'), 'Chart interval'],
    [toolbar.getByTestId('style-button'), 'Price style'],
    [toolbar.getByRole('button', { name: 'Indicator templates', exact: true }), 'Indicator templates'],
    [toolbar.getByTestId('overlays-button'), 'Chart overlays'],
    [toolbar.getByRole('button', { name: 'Select layout', exact: true }), 'Chart layout and links'],
  ] as const;
  for (const [trigger, name] of pickers) {
    await expect(trigger).toBeInViewport({ ratio: 1 });
    await trigger.press('Enter');
    const popup = toolbar.getByRole(name === 'Chart overlays' ? 'dialog' : 'group', { name, exact: true });
    await expect(popup).toBeInViewport({ ratio: 1 });
    await expect.poll(() => popup.evaluate(el => el.contains(document.activeElement))).toBe(true);
    const placement = await popup.evaluate(el => {
      const bar = el.closest('header.toolbar')!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        below: box.top >= bar.bottom,
        inside: box.left >= bar.left && box.right <= bar.right,
        clipped: el.scrollWidth > el.clientWidth,
        receivesPointer: el.contains(hit),
      };
    });
    expect(placement, name).toEqual({ below: true, inside: true, clipped: false, receivesPointer: true });
    const scan = async (step: string) => {
      const report = await new AxeBuilder({ page }).analyze();
      expect(report.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
        .map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])]), step).toEqual([]);
    };
    await scan(name);
    if (name === 'Chart overlays') {
      const visibleFocus = async (control: Locator) => {
        await expect(control).toBeFocused();
        await expect(control).toBeInViewport({ ratio: 1 });
      };
      const filter = popup.getByTestId('strategy-filter');
      await filter.press('Enter');
      const picker = popup.getByTestId('strategy-picker');
      const search = picker.getByRole('searchbox');
      await visibleFocus(search);
      await page.setViewportSize({ width: 390, height: 700 });
      await visibleFocus(search);
      await scan('Nested strategy search');
      await page.keyboard.press('Escape');
      await expect(picker).toHaveCount(0);
      await visibleFocus(filter);
      await page.setViewportSize({ width: 390, height: 844 });
      const heading = popup.getByText('Label density and fading', { exact: true });
      await heading.press('Enter');
      await page.keyboard.press('Tab');
      const density = popup.getByRole('combobox', { name: 'Account label density' });
      await visibleFocus(density);
      await page.setViewportSize({ width: 390, height: 700 });
      await visibleFocus(density);
      await scan('Label density and fading');
      await page.setViewportSize({ width: 390, height: 844 });
      await visibleFocus(density);
    }
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(strip).toContainText('ACCT 1 position');
    await expect(strip).toContainText('EXT 1 on EURUSD');
  }
  await guard();
  expect(await state()).toBe(before);
  expect(errors).toEqual([]);
  await probe.dispose();
});

test('readability Escape closes the palette over an open menu first, then the menu', async ({ page, baseURL }) => {
  const { errors } = await openReadableChart(page, baseURL!);
  const guard = await watchDisplayRequests(page);
  const button = page.getByTestId('interval-button');
  await button.press('Enter');
  const menu = page.getByRole('group', { name: 'Chart interval', exact: true });
  await expect.poll(() => menu.evaluate(el => el.contains(document.activeElement))).toBe(true);
  await button.focus();
  await page.keyboard.press('Control+Shift+K');
  const commands = page.getByRole('combobox', { name: 'Search chart commands' });
  await expect(commands).toBeFocused();
  await expect(menu).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('app-chart-palette')).toHaveCount(0);
  await expect(menu).toBeVisible();
  await expect(button).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();
  await guard();
  expect(errors).toEqual([]);
});

// 200% text three ways: the browser's zoom of a 1280 x 720 window (half the CSS pixels), and doubled fonts on a phone and
// on a laptop. The chart keeps 240 px and the page scrolls to whatever no longer fits.
for (const [name, size, doubled] of [
  ['zoomed laptop', { width: 640, height: 360 }, false],
  ['phone', { width: 390, height: 700 }, true],
  ['laptop', { width: 1280, height: 720 }, true],
] as const) {
  test('readability keeps the chart, its order lines and every button in reach at 200% text: ' + name, async ({
    page, baseURL,
  }, info) => {
    test.setTimeout(90000);
    const { strip, errors } = await openReadableChart(page, baseURL!, true);
    const scroller = page.locator('.chart-page');
    // Nothing to scroll at the ordinary size.
    expect(await scroller.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
    const probe = await instrumentChart(page, true);
    const guard = await watchDisplayRequests(page);
    await page.setViewportSize(size);
    // A smaller window folds the side menu away in 0.3 s. Until then the page is narrower than it will be.
    const main = await page.locator('.main-area').evaluate(async el => {
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const slides = () => el.getAnimations().filter(a => (a as CSSTransition).transitionProperty === 'margin-left');
      await Promise.allSettled(slides().map(a => a.finished));
      return { margin: getComputedStyle(el).marginLeft, sliding: slides().length };
    });
    expect(main).toEqual({ margin: name === 'laptop' ? '260px' : '0px', sliding: 0 });
    if (doubled)
      await scroller.evaluate(el => {
        const texts = [...el.querySelectorAll<HTMLElement | SVGElement>('*')].filter(node => !node.closest('app-chart-host'));
        const sizes = texts.map(node => parseFloat(getComputedStyle(node).fontSize));
        texts.forEach((node, i) => node.style.setProperty('font-size', sizes[i] * 2 + 'px', 'important'));
      });
    await probe.evaluate(({ settle }) => settle());
    const body = page.locator('.chart-page > .chart-body');
    expect((await body.boundingBox())!.height).toBeGreaterThanOrEqual(240);
    expect(await scroller.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await body.scrollIntoViewIfNeeded();
    await info.attach(name, { body: await page.screenshot({ path: info.outputPath(name + '.png') }), contentType: 'image/png' });
    // Every account and external level still has its label or its mark at the edge.
    const levels = await probe.evaluate(({ host }) => {
      const { lastFrame, hits } = host.readable();
      return {
        overflow: lastFrame.requiredOverflow.map(r => r.id),
        prices: [...hits.lines.filter(h => h.box).map(h => h.line.price), ...hits.edges.map(h => h.indicator.line.price)].sort(),
      };
    });
    if (name === 'phone') {
      // Doubled text on a phone may leave some labels no place. The page must then say how many, readably.
      const message = page.locator('app-exposure-strip').getByText(/labels? needs? more space/);
      if (!levels.overflow.length) await expect(message).toHaveCount(0);
      else {
        await message.scrollIntoViewIfNeeded();
        await expect(message).toBeInViewport({ ratio: 1 });
        await expect(message).toContainText(new RegExp(`^\\s*${levels.overflow.length}\\s+label`));
        expect(await message.evaluate(el => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
          return { large: parseFloat(getComputedStyle(el).fontSize) >= 20, cut: el.scrollWidth > el.clientWidth && el.clientWidth > 0,
            onTop: !!hit && el.contains(hit) };
        })).toEqual({ large: true, cut: false, onTop: true });
        await message.evaluate(el => el.setAttribute('data-checked-message', ''));
        const contrast = await new AxeBuilder({ page }).include('[data-checked-message]').withRules(['color-contrast']).analyze();
        expect(contrast.violations).toEqual([]);
      }
    } else expect(levels).toEqual({ overflow: [], prices: [1.1468, 1.14832, 1.14845, 1.14849, 1.16645] });
    // Reached by scrolling, and what is there takes the pointer.
    const reached = async (control: Locator, label: string) => {
      await control.scrollIntoViewIfNeeded();
      expect(await control.evaluate(el => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(
          (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2,
          (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2,
        );
        return !!hit && (el.contains(hit) || hit.contains(el));
      }), label).toBe(true);
    };
    for (const part of ['header.toolbar', 'app-exposure-strip', 'app-chart-drawing-rail', 'app-chart-bottom-bar', 'app-chart-studies-strip'])
      for (const button of await page.locator(`.chart-page > ${part} button:visible, .chart-page > .chart-body > ${part} button:visible`).all())
        await reached(button, part + ' ' + (await button.getAttribute('aria-label') ?? await button.innerText()));
    await strip.getByRole('button', { name: 'Collapse exposure' }).click();
    await expect(strip.getByRole('button', { name: 'Expand exposure' })).toBeVisible();
    await guard();
    expect(errors).toEqual([]);
    await probe.dispose();
  });
}

// Lightweight Charts cuts the zoom of a chart that is too narrow for it, and the sidebar leaves the chart 2 px wide for a
// moment when a window is made phone-sized. Only a person's own zoom or scroll may change the stored layout.
for (const [name, start, sizes, spacing] of [
  ['a window made phone-sized', { width: 1440, height: 900 }, [{ width: 390, height: 700 }, { width: 1440, height: 900 }], 8],
  ['a window made narrow and tall', { width: 1440, height: 900 }, [{ width: 390, height: 1200 }, { width: 1440, height: 900 }], 8],
  ['a turned phone', { width: 390, height: 844 }, [{ width: 844, height: 390 }, { width: 390, height: 844 }], 8],
  ['a phone turned with a wide zoom', { width: 844, height: 390 }, [{ width: 390, height: 844 }, { width: 844, height: 390 }], 60],
] as const) {
  test('readability zoom and stored layout survive ' + name, async ({ page, baseURL }) => {
    test.setTimeout(90000);
    await page.setViewportSize(start);
    const { errors } = await openReadableChart(page, baseURL!);
    const probe = await instrumentChart(page);
    const view = () => probe.evaluate(({ host }) => {
      const scale = host.chart.timeScale();
      return { spacing: Math.round(scale.options().barSpacing * 100) / 100, offset: Math.round(scale.scrollPosition() * 100) / 100 };
    });
    if (spacing !== 8) {
      // This zoom is the person's own and is saved.
      const saved = page.waitForRequest(r => r.method() === 'PUT' && r.url().includes('/chart/layouts/'));
      await probe.evaluate(({ host }, barSpacing) => host.chart.timeScale().applyOptions({ barSpacing }), spacing);
      expect((await saved).postDataJSON().state.view.barSpacing).toBe(spacing);
    }
    const before = await view();
    expect(before.spacing).toBe(spacing);
    const guard = await watchDisplayRequests(page);
    for (const [i, size] of sizes.entries()) {
      await page.setViewportSize(size);
      // The sidebar slides for 300 ms; the view is saved 400 ms after the last move.
      await page.waitForTimeout(1200);
      if (spacing === 8 || i) expect(await view()).toEqual(before);
    }
    await guard();
    expect(errors).toEqual([]);
    await probe.dispose();
  });
}

// The bottom bar wraps where it is narrow. The last three are widths of the bar itself; there the window is made to fit.
for (const [name, touch, size, barWidth] of [
  ['a phone', true, { width: 390, height: 844 }, 0],
  ['a zoomed laptop', false, { width: 640, height: 360 }, 0],
  ['a small touch screen', true, { width: 640, height: 360 }, 0],
  ['760 px', false, { width: 1000, height: 720 }, 760],
  ['800 px', false, { width: 1000, height: 720 }, 800],
  ['860 px', false, { width: 1000, height: 720 }, 860],
] as const) {
  test.describe('readability bottom bar on ' + name, () => {
    test.use({ hasTouch: touch, isMobile: touch, viewport: size });

    test('every control can be reached and pressed, and its menus are whole', async ({ page, baseURL }, info) => {
      const { errors } = await openReadableChart(page, baseURL!);
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(touch);
      const bar = page.locator('app-chart-bottom-bar');
      const width = async () => (await bar.locator('.bottom-bar').boundingBox())!.width;
      if (barWidth) {
        await page.setViewportSize({ width: size.width + barWidth - Math.round(await width()), height: size.height });
        await expect.poll(async () => Math.abs((await width()) - barWidth)).toBeLessThan(2);
      }
      const inside = (el: Locator) => el.evaluate(node => {
        const r = node.getBoundingClientRect();
        const hits = [r.left + 2, (r.left + r.right) / 2, r.right - 2].map(x => document.elementFromPoint(x, (r.top + r.bottom) / 2));
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
          && hits.every(hit => !!hit && node.contains(hit));
      });
      expect(await page.locator('.chart-page').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      await bar.scrollIntoViewIfNeeded();
      await info.attach('bar', { body: await page.screenshot({ path: info.outputPath('bar.png') }), contentType: 'image/png' });
      const controls = await bar.locator('button:visible, select:visible').all();
      expect(controls.length).toBeGreaterThanOrEqual(8);
      for (const control of controls) {
        const label = (await control.getAttribute('aria-label')) ?? (await control.innerText());
        await control.scrollIntoViewIfNeeded();
        expect(await inside(control), label).toBe(true);
        await control.click({ trial: true });
      }
      const button = (title: string) => bar.locator(`button[title="${title}"]`);
      const auto = button('Auto (fits data to screen)');
      await auto.click();
      await expect(auto).toHaveAttribute('aria-pressed', 'true');
      for (const [opener, menu] of [
        [button('Timezone'), bar.locator('.bb-menu-tz')],
        [button('Date range'), bar.locator('.bb-range-anchor .bb-menu')],
        [bar.locator('.mp-trigger'), page.getByTestId('mode-picker-menu')],
      ]) {
        // The presets stand in the bar itself where there is room for them.
        if (!(await opener.isVisible())) continue;
        await opener.scrollIntoViewIfNeeded();
        await opener.click();
        await expect(menu).toBeVisible();
        const entries = await menu.locator('button:visible').all();
        expect(entries.length).toBeGreaterThan(1);
        await expect(menu).toBeInViewport({ ratio: 1 });
        // A window 360 px high cannot show every entry at once: each must come into view by swiping or with Tab.
        if (size.height > 360) for (const entry of entries) expect(await inside(entry)).toBe(true);
        else if (touch) {
          const session = await page.context().newCDPSession(page);
          // The menu may roll on once the finger is lifted: read nothing until it has stood still for six frames.
          const atRest = async (el: Locator) => {
            const rests = await el.evaluate(async node => {
              const end = performance.now() + 3000;
              for (let last = node.scrollTop, still = 0; performance.now() < end; ) {
                await new Promise(requestAnimationFrame);
                still = node.scrollTop === last ? still + 1 : 0;
                last = node.scrollTop;
                if (still === 6) return true;
              }
              return false;
            });
            expect(rests, 'the menu comes to rest after a swipe').toBe(true);
          };
          console.log('MENU ' + (await menu.evaluate(el => `${el.clientHeight} of ${el.scrollHeight} px, page at ${scrollY}`)));
          for (const entry of [...entries].reverse()) {
            for (let swipes = 0; swipes < 12 && !(await inside(entry)); swipes++) {
              const box = (await menu.boundingBox())!;
              const top = Math.max(box.y, 0), bottom = Math.min(box.y + box.height, size.height);
              const y = (top + bottom) / 2;
              const up = (await entry.boundingBox())!.y < y;
              // Not Input.synthesizeScrollGesture: on Linux it lifts the finger without having moved it.
              const x = box.x + box.width / 2, step = up ? 6 : -6;
              await gesture(session, [{ x, y }], Array.from({ length: 10 }, (_, i) => [{ x, y: y + step * (i + 1) }]), 100);
              await atRest(menu);
            }
            expect(await inside(entry), 'by touch: ' + (await entry.innerText())).toBe(true);
          }
          await session.detach();
        } else {
          await expect(entries[0]).toBeFocused();
          for (const [i, entry] of [...entries.slice(1), ...entries.slice(0, -1).reverse()].entries()) {
            await page.keyboard.press(i < entries.length - 1 ? 'Tab' : 'Shift+Tab');
            await expect(entry).toBeFocused();
            expect(await inside(entry), 'by keyboard: ' + (await entry.innerText())).toBe(true);
          }
        }
        await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
      }
      expect(errors).toEqual([]);
    });
  });
}

// At 1280 x 720 a second row in the bar takes the height the price labels need, also with the longest mode name.
test('readability bottom bar keeps one row at 1280 x 720 with auto in view', async ({ page, baseURL }, info) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { errors } = await openReadableChart(page, baseURL!);
  const probe = await instrumentChart(page);
  const bar = page.locator('app-chart-bottom-bar');
  const oneRow = async (name: string) => {
    await info.attach(name, { body: await page.screenshot({ path: info.outputPath(name + '.png') }), contentType: 'image/png' });
    const seen = await bar.evaluate(el => {
      const box = el.querySelector('.bottom-bar')!.getBoundingClientRect();
      const auto = el.querySelector('button[title="Auto (fits data to screen)"]')!.getBoundingClientRect();
      const middles = [...el.querySelectorAll('button, select')].map(b => b.getBoundingClientRect())
        .filter(r => r.width).map(r => (r.top + r.bottom) / 2);
      const hit = document.elementFromPoint(auto.right - 2, (auto.top + auto.bottom) / 2);
      return {
        width: box.width, height: box.height, spread: Math.max(...middles) - Math.min(...middles),
        auto: auto.left >= box.left && auto.right <= box.right && !!hit?.closest('button[title="Auto (fits data to screen)"]'),
      };
    });
    console.log('BAR ' + name + ' ' + JSON.stringify(seen));
    expect.soft(seen.spread, name + ': one row').toBeLessThan(8);
    expect.soft(seen.auto, name + ': auto in view').toBe(true);
  };
  await oneRow('no mode');
  const longest = 'W'.repeat(40);
  await probe.evaluate(async ({ chartPage, settle }, name) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    const { bundle } = chart.modeStore.modes().find(m => m.id === 'clean')!;
    chart.modeStore.library.update(lib => ({
      ...lib,
      custom: [{ id: 'u_long', name, origin: bundle, bundle }],
      activeByLayout: { ...lib.activeByLayout, [String(chart.workspace.active().id)]: 'u_long' },
    }));
    await settle();
  }, longest);
  await expect(page.getByTestId('mode-modified')).toBeVisible();
  await expect(page.getByTestId('mode-picker-trigger')).toHaveAttribute('title', longest);
  await expect(page.getByTestId('mode-picker-trigger')).toHaveAccessibleName(new RegExp(longest));
  await oneRow('longest mode name');
  expect(errors).toEqual([]);
  await probe.dispose();
});

for (const touch of [false, true]) {
  test.describe('readability folded date ranges by ' + (touch ? 'touch' : 'keyboard'), () => {
    test.use({ hasTouch: touch, isMobile: touch, viewport: touch ? { width: 1180, height: 820 } : { width: 1280, height: 720 } });

    test('each of the nine can be chosen', async ({ page, baseURL }) => {
      const { errors } = await openReadableChart(page, baseURL!);
      const probe = await instrumentChart(page);
      // Only what the bar asks for is checked here, so no other interval has to be loaded.
      const chosen = await probe.evaluateHandle(({ chartPage }) => {
        const ids: string[] = [];
        (chartPage as unknown as ChartAnalysisPageComponent).timeNav.applyRangePreset = id => void ids.push(id);
        return ids;
      });
      const opener = page.locator('app-chart-bottom-bar button[title="Date range"]');
      const menu = page.locator('app-chart-bottom-bar .bb-range-anchor .bb-menu');
      const entries = menu.getByRole('menuitem');
      const ranges = ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', '5Y', 'All'];
      for (const [i, id] of ranges.entries()) {
        await expect(opener).toHaveText(/^\s*Range\s*$/);
        if (touch) await opener.tap();
        else {
          await opener.focus();
          await page.keyboard.press('Enter');
        }
        await expect(entries).toHaveCount(ranges.length);
        await expect(entries.nth(i).locator('b')).toHaveText(id);
        await expect(menu).toBeInViewport({ ratio: 1 });
        if (touch) await entries.nth(i).tap();
        else {
          await expect(entries.first()).toBeFocused();
          for (let n = 0; n < i; n++) await page.keyboard.press('Tab');
          await expect(entries.nth(i)).toBeFocused();
          await page.keyboard.press('Enter');
        }
        await expect(menu).toHaveCount(0);
      }
      expect(await chosen.jsonValue()).toEqual(ranges);
      expect(errors).toEqual([]);
      await chosen.dispose();
      await probe.dispose();
    });
  });
}

test('readability C11 keyboard shortcuts stay inside the chart palette at 390 px', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { plot, requests, errors } = await openReadableChart(page, baseURL!);
  const guard = await watchDisplayRequests(page);
  const scan = async () => {
    const report = await new AxeBuilder({ page }).analyze();
    expect(report.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
      .map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])])).toEqual([]);
  };
  await plot.focus();
  await page.keyboard.press('Control+Shift+K');
  const commands = page.getByRole('combobox', { name: 'Search chart commands' });
  await expect(commands).toBeFocused();
  await commands.fill('Volume');
  await commands.press('ArrowDown');
  await expect(commands).toHaveAttribute('aria-activedescendant', 'cp-1');
  const selected = await page.locator('#cp-1').innerText();
  await scan();
  await commands.press('Tab');
  const open = page.locator('app-chart-palette').getByRole('button', { name: 'Keyboard shortcuts', exact: true });
  await expect(open).toBeFocused();
  await page.keyboard.press('Enter');
  const help = page.getByRole('dialog', { name: 'Chart keyboard shortcuts' });
  const search = help.getByRole('searchbox', { name: 'Search chart shortcuts' });
  await expect(search).toBeFocused();
  await expect(help).toBeInViewport({ ratio: 1 });
  await expect(help).toContainText('Digits, M, / and Alt shortcuts control the main chart.');
  await expect(help.getByRole('heading', { name: 'Bar Replay' })).toHaveCount(1);
  expect(await help.locator('#cp-shortcuts').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await scan();
  await search.fill('Alt+T');
  await search.press('Enter');
  await expect(help.locator('dt')).toHaveText(['Trend Line']);
  await expect(help.locator('kbd')).toHaveText(['Alt+T']);
  await search.fill('missing command');
  await expect(help.getByRole('status')).toHaveText('No matching chart shortcuts.');
  await search.press('Tab');
  await expect(help.getByRole('region')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(help.getByRole('button', { name: 'Back to commands' })).toBeFocused();
  await page.keyboard.press('Control+Shift+K');
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(commands).toBeFocused();
  await expect(commands).toHaveValue('Volume');
  await expect(commands).toHaveAttribute('aria-activedescendant', 'cp-1');
  await expect(page.locator('#cp-1')).toHaveText(selected);
  await open.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.locator('app-chart-palette')).toHaveCount(0);
  await expect(plot).toBeFocused();
  const toolbar = page.locator('app-chart-analysis-page header.toolbar');
  const more = toolbar.getByRole('button', { name: 'More', exact: true });
  for (const button of [toolbar.locator('.symbol-button'), page.getByTestId('interval-button'),
    page.getByTestId('style-button'), more]) await expect(button).toBeInViewport({ ratio: 1 });
  await more.click();
  const menu = toolbar.getByRole('menu', { name: 'More chart actions' });
  await expect(menu).toBeInViewport({ ratio: 1 });
  const commandItem = menu.getByRole('menuitem', { name: 'Chart commands' });
  await expect(commandItem).toBeFocused();
  await scan();
  await commandItem.click();
  await expect(commands).toBeFocused();
  await commands.press('Escape');
  await expect(more).toBeFocused();
  await more.press('Enter');
  await expect(commandItem).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu.getByRole('menuitem', { name: 'Undo history' })).toBeFocused();
  await page.keyboard.press('Enter');
  const history = page.getByRole('dialog', { name: 'Undo history' });
  await expect(history).toBeInViewport({ ratio: 1 });
  await expect.poll(() => history.evaluate(el => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);
  await expect(more).toBeFocused();
  await guard();
  expect(requests.filter(r => r.includes('trade-signal/list'))).toEqual([]);
  expect(errors).toEqual([]);
});

for (const enabled of [true, false]) {
  test(`readability C13 tool search, history, snap preview and Pine values, flag ${enabled ? 'on' : 'off'}`, async ({
    page, baseURL,
  }) => {
    const mock = await chartDenseEngine(page, baseURL!, {
      enabled, syntheticFeed: true, acknowledgeLayout: true,
      state: { ...DENSE_LAYOUT, scripts: DENSE_LAYOUT.scripts!.slice(0, 1) },
    });
    const run = denseRun(false);
    run.outputs.plots = Array.from({ length: 6 }, (_, id) => ({
      ...run.outputs.plots[0], id, plotNumber: id, title: 'Level ' + id,
      values: run.bars.map(b => b.h + id / 100000),
    }));
    await page.route('**/scripting/run', route =>
      route.fulfill({ json: { status: true, responseCode: '00', data: run } }));
    await page.goto('/chart-analysis');
    const row = page.getByTestId('script-status-line').filter({ hasText: 'H1 levels' });
    await expect(row.locator('.val')).toHaveCount(enabled ? 3 : 6, { timeout: 20000 });
    const probe = await instrumentChart(page);
    const guard = await watchDisplayRequests(page);
    const content = () => probe.evaluate(({ chartPage, host }) => {
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      return JSON.stringify([chart.bars(), host.scriptResults().map(s => s.result), chart.drawings.symbolDrawings()]);
    });
    const before = await content();
    const scan = async (view: string) => {
      const report = await new AxeBuilder({ page }).analyze();
      expect.soft(report.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
        .map(v => ({ id: v.id, nodes: v.nodes.map(n => [n.target, n.failureSummary]) })), view).toEqual([]);
    };
    const plot = page.locator('app-chart-host .chart-host');
    const palette = async (name: string) => {
      await page.keyboard.press('Control+Shift+K');
      const input = page.getByRole('combobox', { name: 'Search chart commands' });
      await expect(input).toBeFocused();
      await expect(page.locator('app-chart-palette').getByRole('button', { name: 'Keyboard shortcuts' }))
        .toHaveCount(enabled ? 1 : 0);
      await expect(page.getByRole('dialog', {name:'Command palette'})).toHaveCount(0);
      await input.fill(name);
      const command = page.getByRole('option', { name, exact: true });
      await expect(command).toHaveCount(enabled ? 1 : 0);
      return command;
    };
    const more = row.locator('.more');
    for (const selector of ['app-snap-indicator', '[data-testid=rail-tool-search]', '[data-testid=undo-history-button]'])
      await expect(page.locator(selector)).toHaveCount(enabled ? 1 : 0);
    if (enabled) {
      await more.focus();
      await page.keyboard.press('Enter');
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      await expect(row.locator('.val')).toHaveCount(6);
      await scan('expanded script legend');
      await page.keyboard.press('Space');
      await expect(row.locator('.val')).toHaveCount(3);
      await plot.focus();
      const history = await palette('Undo history');
      await history.click();
      const dialog = page.getByRole('dialog', { name: 'Undo history' });
      await expect(dialog).toBeInViewport({ ratio: 1 });
      await scan('history');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await plot.focus();
      await palette('Search drawing tools');
      await page.keyboard.press('Enter');
      const search = page.getByTestId('tool-search-input');
      await expect(search).toBeFocused();
      await search.fill('Trend Line');
      await expect(page.getByTestId('tool-search-trend-line')).toBeVisible();
      await scan('drawing search');
      await search.press('Enter');
      await expect(search).toHaveCount(0);
    } else {
      await expect(more).toHaveCount(0);
      for (const name of ['Search drawing tools', 'Undo history']) {
        await page.locator('app-chart-analysis-page button:visible').first().focus();
        await palette(name);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', {name:'Chart commands'})).toHaveCount(0);
      }
      await probe.evaluate(({ chartPage }) => {
        (chartPage as unknown as ChartAnalysisPageComponent).tool.set('trend-line');
      });
    }
    const start = await probe.evaluate(async ({ chartPage, host, settle }) => {
      await settle();
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      const bar = chart.bars().at(-28)!;
      const pane = host.chart.panes()[0].getHTMLElement()!.getBoundingClientRect();
      const x = host.chart.timeScale().timeToCoordinate((bar.time / 1000) as UTCTimestamp)!;
      const y = host.price.priceToCoordinate(bar.high)!;
      return { x: pane.x + host.chart.priceScale('left').width() + x, y: pane.y + y, high: bar.high,
        tool: chart.tool(), magnet: chart.magnet() };
    });
    expect(start.tool).toBe('trend-line');
    if (!start.magnet) await page.keyboard.down('Control');
    await page.mouse.move(start.x, start.y - 3);
    const label = page.getByTestId('snap-label');
    if (enabled) {
      await expect(label).toHaveText('High ' + start.high.toFixed(5));
      const ring = await page.locator('.si-ring').boundingBox();
      expect(Math.abs(ring!.x + ring!.width / 2 - start.x)).toBeLessThan(1);
      expect(Math.abs(ring!.y + ring!.height / 2 - start.y)).toBeLessThan(1);
    } else await expect(label).toHaveCount(0);
    await page.mouse.click(start.x, start.y - 3);
    if (!start.magnet) await page.keyboard.up('Control');
    await page.keyboard.down('Shift');
    await page.mouse.move(start.x + 68, start.y - 60);
    if (enabled) await expect(label).toHaveText('45°');
    else await expect(label).toHaveCount(0);
    await page.keyboard.up('Shift');
    await page.keyboard.press('Escape');
    await expect(label).toHaveCount(0);
    if (enabled) {
      await page.getByTestId('rail-tool-search').click();
      await expect(page.getByTestId('tool-search-trend-line')).toBeVisible();
      await page.keyboard.press('Escape');
    }
    expect(await content()).toEqual(before);
    await guard();
    // This fixture has no signal overlay. A shortcut escaping into the shell's
    // global entity search would issue a signal lookup even before the drawing.
    expect(mock.requests.filter(r => r.includes('trade-signal/list'))).toEqual([]);
    expect(mock.errors).toEqual([]);
    await probe.dispose();
  });
}

test('readability C13 retains resized study panes and order through zoom, resize, theme, symbol and reload', async ({
  page, baseURL,
}) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true, switchSymbols: true,
    state: {
      ...DENSE_LAYOUT, scripts: [],
      indicators: [
        { uid: 'momentum', defId: 'macd', params: {}, visible: true },
        { uid: 'strength', defId: 'rsi', params: { length: 14 }, visible: true },
      ],
    },
  });
  await page.route('**/market-data/candle/list', route => {
    const { filter } = route.request().postDataJSON();
    if (filter.symbol !== 'GBPUSD' || filter.timeframe !== 'H1') return route.fallback();
    const data = DENSE_CANDLES.map(bar => ({ ...bar, symbol: 'GBPUSD' })).reverse();
    return route.fulfill({ json: { status: true, responseCode: '00',
      data: { data, pager: { totalItemCount: data.length, pageNo: 1, itemCountPerPage: 500 } } } });
  });
  const sharedViews: unknown[] = [];
  page.on('request', request => {
    if (request.method() === 'PUT' && request.url().endsWith('/chart/layouts/81'))
      sharedViews.push(request.postDataJSON().state.view);
  });
  await page.goto('/chart-analysis');
  const plot = page.locator('app-chart-host .chart-host');
  await expect(plot).toBeVisible({ timeout: 20000 });
  let probe = await instrumentChart(page);
  const measure = () => probe.evaluate(async ({ host, chartPage, settle }) => {
    await settle();
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    const panes = host.chart.panes();
    return {
      heights: panes.map(p => p.getHeight()),
      symbol: (chartPage as unknown as { barsFor(): { symbol: string } | null }).barsFor()?.symbol,
      count: chart.bars().length,
      studies: chart.active().map(a => a.uid),
      drawn: panes.slice(1).map(p =>
        (host as unknown as { studyAtPane(index: number): string | null }).studyAtPane(p.paneIndex())),
    };
  });
  const order = ['momentum', 'strength'];
  const ready = async (symbol: string) => {
    await expect.poll(measure, { timeout: 12000 }).toMatchObject({
      symbol, count: 400, studies: order, drawn: order,
    });
  };
  await ready('EURUSD');
  await page.waitForTimeout(1600);
  // Drag the two separators using the same coordinates the chart exposes to the operator.
  for (const [index, distance] of [[1, 32], [2, 18]]) {
    const position = await probe.evaluate(({ host }, i) => {
      const rect = host.chart.panes()[i].getHTMLElement()!.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y - 1 };
    }, index);
    await page.mouse.move(position.x, position.y);
    await page.mouse.down();
    await page.mouse.move(position.x, position.y + distance, { steps: 8 });
    await page.mouse.up();
  }
  const baseline = (await measure()).heights;
  expect(baseline[1]).not.toBe(baseline[2]);
  const check = async (step: string, symbol = 'EURUSD', resized = false) => {
    await ready(symbol);
    const { heights } = await measure();
    console.log('C13 panes', step, heights);
    const total = (pixels: number[]) => pixels.reduce((sum, height) => sum + height, 0);
    const scale = resized ? total(heights) / total(baseline) : 1;
    if (resized) expect(scale).toBeLessThan(1);
    heights.forEach((pixels, i) =>
      expect.soft(Math.abs(pixels - baseline[i] * scale), step + ' pane ' + i).toBeLessThanOrEqual(1));
  };
  console.log('C13 resized by hand', baseline);
  await probe.evaluate(({ host }) => host.chart.timeScale().applyOptions({ barSpacing: 14 }));
  await check('zoom');
  await page.setViewportSize({ width: 1280, height: 720 });
  await check('shrink', 'EURUSD', true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await check('grow');
  await probe.evaluate(({ chartPage }) => chartPage.theme.setTheme('dark'));
  await check('dark');
  for (const symbol of ['GBPUSD', 'EURUSD']) {
    await probe.evaluate(({ chartPage }, name) => {
      (chartPage as unknown as ChartAnalysisPageComponent).selectSymbol(name);
    }, symbol);
    await ready(symbol);
    await page.waitForTimeout(1500);
    // The account strip wraps differently by symbol. Check the proportions first,
    // then compare the absolute heights with exactly the original space available.
    const switched = await measure();
    const delta = switched.heights.reduce((a,b) => a + b, 0) - baseline.reduce((a,b) => a + b, 0);
    if (delta) {
      const ratio = switched.heights.reduce((a,b) => a + b, 0) / baseline.reduce((a,b) => a + b, 0);
      switched.heights.forEach((pixels, i) =>
        expect(Math.abs(pixels - baseline[i] * ratio)).toBeLessThanOrEqual(1));
      await page.setViewportSize({ width: 1440, height: page.viewportSize()!.height - delta });
    }
    await check('switch ' + symbol, symbol);
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await expect.poll(() => probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).captureState().view?.paneHeights,
  )).toEqual(baseline.map(h => Math.round(h)));
  await expect.poll(() => sharedViews.length).toBeGreaterThan(0);
  for (const view of sharedViews) expect(view).not.toHaveProperty('paneHeights');
  await probe.dispose();
  await page.reload();
  await expect(plot).toBeVisible({ timeout: 20000 });
  probe = await instrumentChart(page);
  await ready('EURUSD');
  await page.waitForTimeout(1800);
  await check('reload');
  await probe.dispose();
  expect(mock.errors).toEqual([]);
});

test('readability C11 toolbar buttons give Escape to their open menu, then to the selection', async ({
  page, baseURL,
}) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true, state: { ...DENSE_LAYOUT, scripts: [] },
  });
  await page.route('**/chart-drawings/list', route => route.fulfill({ json: { status: true, responseCode: '00', data: [{
    clientId: 'line-0', symbol: 'EURUSD', resolution: '60', kind: 'trend-line',
    pointsJson: JSON.stringify([330, 380].map(j => ({ time: Date.parse(DENSE_CANDLES[j].timestamp), price: 1.1526 }))),
    styleJson: JSON.stringify({ color: '#2962FF', width: 2, dash: 'solid', fill: null, text: 'Level' }),
    locked: false, hidden: false, zIndex: 0, updatedAt: DENSE_CANDLES[380].timestamp,
    createdAt: DENSE_CANDLES[330].timestamp,
  }] } }));
  // Copy, paste and undo save the drawing: answered here, nothing leaves the mocks.
  await page.route('**/chart-drawings/batch', route => {
    const { ops } = route.request().postDataJSON() as { ops: { clientId: string }[] };
    return route.fulfill({ json: { status: true, responseCode: '00',
      data: ops.map(op => ({ clientId: op.clientId, code: '00' })) } });
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/chart-analysis');
  await expect(page.getByRole('button', { name: 'Drawings on this chart (1)' })).toBeEnabled({ timeout: 20000 });
  const probe = await instrumentChart(page);
  const drawings = () => probe.evaluate(({ chartPage }) => {
    const store = (chartPage as unknown as ChartAnalysisPageComponent).drawings;
    return { raw: store.symbolDrawings(), id: store.selectedId() };
  });
  const select = () => probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).drawings.selectedId.set('line-0'));
  const before = (await drawings()).raw;
  expect(before).toHaveLength(1);
  const toolbar = page.locator('app-chart-analysis-page header.toolbar');
  const popup = toolbar.locator('.menu, .tb-menu, .layout-menu');
  const triggers = ['Symbol EURUSD', 'Interval 1h', 'Indicator templates', 'Chart overlays, 3 on', 'Alert',
    'Undo history', 'Select layout'].map(name => [name, toolbar.getByRole('button', { name, exact: true })] as const);
  const escapes = async (name: string, trigger: Locator) => {
    await select();
    await trigger.click();
    await expect(popup.first(), name).toBeVisible();
    // The menu takes focus a moment after it opens. Go back to its button once it has.
    await expect.poll(() => trigger.evaluate(el => document.activeElement !== el), { message: name }).toBe(true);
    await trigger.focus();
    await page.keyboard.press('Delete');
    await page.keyboard.press('Escape');
    await expect(popup, name).toHaveCount(0);
    await expect(trigger, name).toBeFocused();
    expect(await drawings(), name).toEqual({ raw: before, id: 'line-0' });
    await page.keyboard.press('Escape');
    expect((await drawings()).id, name).toBeNull();
  };
  for (const [name, trigger] of triggers) await escapes(name, trigger);
  // Its menu holds a button with the same name.
  await escapes('Candles', toolbar.getByTestId('style-button'));
  await escapes('Saved layouts', toolbar.locator('.tb-layout-name'));
  // More only exists where the toolbar is narrow.
  await page.setViewportSize({ width: 800, height: 900 });
  await escapes('More', toolbar.getByRole('button', { name: 'More', exact: true }));
  await page.setViewportSize({ width: 1920, height: 1080 });
  // A plain button: Delete leaves the drawing, copy and paste add one, undo takes it back.
  const count = async () => (await drawings()).raw.length;
  await select();
  await toolbar.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.keyboard.press('Delete');
  expect(await count()).toBe(1);
  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(count).toBe(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(count).toBe(1);
  await probe.dispose();
  expect(mock.errors).toEqual([]);
});

test('readability C13 grouping and selecting on the canvas never edits the drawings', async ({
  page, baseURL,
}) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true, state: { ...DENSE_LAYOUT, scripts: [] },
  });
  const rows = [1.15175, 1.1526, 1.1532].map((price, i) => ({
    clientId: 'line-' + i, symbol: 'EURUSD', resolution: '60', kind: 'trend-line',
    pointsJson: JSON.stringify([330, 380].map(j => ({ time: Date.parse(DENSE_CANDLES[j].timestamp), price }))),
    styleJson: JSON.stringify({ color: '#2962FF', width: 2, dash: 'solid', fill: null, text: 'Level ' + i }),
    locked: false, hidden: false, zIndex: i, updatedAt: DENSE_CANDLES[380].timestamp,
    createdAt: DENSE_CANDLES[330].timestamp,
  }));
  await page.route('**/chart-drawings/list', route =>
    route.fulfill({ json: { status: true, responseCode: '00', data: rows } }));
  await page.goto('/chart-analysis');
  const tree = page.locator('app-drawing-object-tree');
  const showTree = page.getByRole('button', { name: 'Drawings on this chart (3)' });
  await expect(showTree).toBeEnabled({ timeout: 20000 });
  let probe = await instrumentChart(page);
  const drawings = () => probe.evaluate(({ chartPage }) => {
    const store = (chartPage as unknown as ChartAnalysisPageComponent).drawings;
    return { raw: store.symbolDrawings(), ids: [...store.selectedIds()], primary: store.selectedId() };
  });
  const before = await drawings();
  const guard = await watchDisplayRequests(page);
  await showTree.click();
  const labels = tree.locator('.ot-row');
  await labels.first().click();
  await labels.last().click({ modifiers: ['Shift'] });
  await tree.getByTestId('ot-group-selected').click();
  await expect(tree.locator('.ot-gcount')).toHaveText('3');
  const report = await new AxeBuilder({ page }).analyze();
  expect.soft(report.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''))
    .map(v => ({ id: v.id, nodes: v.nodes.map(n => [n.target, n.failureSummary]) }))).toEqual([]);
  await tree.getByRole('button', { name: 'Close', exact: true }).click();
  // The Close button is gone with its tree. Focus goes to the button that opens the tree, so the chart's keys still
  // work: Delete leaves the selected drawings alone there, Escape clears the selection.
  await expect(tree).toHaveCount(0);
  await expect(showTree).toBeFocused();
  await page.keyboard.press('Delete');
  expect(await drawings()).toMatchObject({ raw: before.raw, ids: ['line-2', 'line-1', 'line-0'] });
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await drawings()).ids).toEqual([]);
  const point = await probe.evaluate(({ host, chartPage }) => {
    const bar = (chartPage as unknown as ChartAnalysisPageComponent).bars()[352];
    const rect = host.chart.panes()[0].getHTMLElement()!.getBoundingClientRect();
    return {
      x: rect.x + host.chart.priceScale('left').width() +
        host.chart.timeScale().timeToCoordinate((bar.time / 1000) as UTCTimestamp)!,
      y: rect.y + host.price.priceToCoordinate(1.15175)!,
    };
  });
  await page.mouse.click(point.x, point.y);
  expect(await drawings()).toEqual({
    raw: before.raw, ids: ['line-1', 'line-2', 'line-0'], primary: 'line-0',
  });
  await page.getByTestId('dt-quick').click();
  await expect(page.getByRole('menu', { name: 'Quick options' })).toBeVisible();
  await page.keyboard.press('Escape');
  await guard();
  await probe.dispose();
  // One server drawing is gone. Prune that ID only, leaving the group on this browser.
  rows.pop();
  await page.reload();
  await page.getByRole('button', { name: 'Drawings on this chart (2)' }).click({ timeout: 20000 });
  await expect(tree.locator('.ot-gcount')).toHaveText('2');
  probe = await instrumentChart(page);
  expect(await probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).drawings.groups?.forSymbol('EURUSD')[0].ids,
  )).toEqual(['line-0', 'line-1']);
  expect(mock.requests.filter(key => key.includes('chart-drawings/batch'))).toEqual([]);
  expect(mock.errors).toEqual([]);
  await probe.dispose();
});

async function modesAxe(page: import('@playwright/test').Page, surface: string) {
  const report = await new AxeBuilder({ page }).analyze();
  expect.soft(report.violations.filter(v => ['serious', 'critical'].includes(v.impact ?? ''))
    .map(v => ({ id: v.id, nodes: v.nodes.map(n => [n.target, n.failureSummary]) })), surface).toEqual([]);
}

for (const enabled of [false, true]) {
  test(`readability MODES linked Technical to Trading to Strategy, previews and refresh, flag ${enabled}`, async ({
    page, baseURL,
  }) => {
    const source = '//@version=6\nindicator("Review notes")\nplot(close)';
    const state = {
      ...DENSE_LAYOUT, link: 1, split: { layout: '2h' },
      dock: { editorOpen: true, editorText: source, preference: 'editor' as const },
      charts: [{ symbol: 'EURUSD', resolution: '60', link: 1 }],
    };
    const mock = await chartDenseEngine(page, baseURL!, {
      enabled, syntheticFeed: true, acknowledgeLayout: true, state,
    });
    await page.route('**/chart-drawings/list', route => route.fulfill({
      json: { status: true, responseCode: '00', data: [{
        clientId: 'mode-line', symbol: 'EURUSD', resolution: '60', kind: 'trend-line',
        pointsJson: JSON.stringify([321, 372].map(j => ({ time: Date.parse(DENSE_CANDLES[j].timestamp), price: 1.15203 }))),
        styleJson: '{}', locked: false, hidden: false, zIndex: 1,
        updatedAt: DENSE_CANDLES[372].timestamp, createdAt: DENSE_CANDLES[321].timestamp,
      }] },
    }));
    const reads = () => mock.requests.filter(r => r === 'GET chart/layouts/81').length;
    await page.goto('/chart-analysis');
    await expect(page.locator('app-chart-host')).toHaveCount(2, { timeout: 20000 });
    await expect.poll(() => mock.requests.filter(r => r === 'POST scripting/run').length).toBeGreaterThanOrEqual(2);
    const probe = await instrumentChart(page);
    const unchanged = () => probe.evaluate(async ({ host, chartPage, settle }) => {
      await settle();
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      return JSON.stringify([chart.bars(), host.scriptResults().map(s => s.result), chart.drawings.symbolDrawings(),
        chart.mainLink(), chart.chartSync(), chart.comparePanels().map(p => [p.symbol, p.link])]);
    });
    const guard = await watchDisplayRequests(page);
    const before = await unchanged();
    await page.locator('.tb-layout-name').click();
    const row = page.getByTestId('layout-list').getByRole('button').first();
    await row.hover();
    if (!enabled) {
      await row.focus();
      for (const id of ['mode-picker', 'layout-focus', 'layout-immersive', 'layout-preview', 'layout-restore-previous'])
        await expect(page.getByTestId(id)).toHaveCount(0);
      await probe.evaluate(({ chartPage }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        chart.enterFocus();
        chart.selectMode('clean');
        chart.toggleImmersive();
      });
      await expect(page.locator('app-workspace-strip, app-workspace-resizer')).toHaveCount(0);
      expect(reads()).toBe(0);
    } else {
      const card = page.getByTestId('layout-preview');
      await expect(card).toBeVisible();
      await expect(card).toContainText('2 charts');
      await expect(card).toContainText('H1 levels');
      await page.mouse.move(0, 0);
      await expect(card).toBeHidden();
      await row.focus();
      await expect(card).toBeVisible();
      expect(reads()).toBe(1);
      await modesAxe(page, 'layout preview');
      await page.locator('.tb-layout-name').click();
      for (const id of ['technical', 'trading', 'strategy']) {
        await page.getByTestId('mode-picker-trigger').click();
        if (id === 'trading') await modesAxe(page, 'mode picker');
        await page.getByTestId('mode-' + id).click();
        await expect(page.getByTestId('mode-modified')).toHaveCount(0);
        await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
        expect(await unchanged()).toEqual(before);
      }
      await probe.evaluate(({ chartPage }) => chartPage.overlaySettings.setStrategyFilter({ ids: [1208] }));
      await expect(page.getByTestId('strategy-chip')).toContainText('1208');
      await page.getByRole('button', { name: 'Full screen', exact: true }).click();
      await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
      await expect(page.getByTestId('identity-account')).toContainText('Fixture account (Demo)');
      await expect(page.getByTestId('identity-mode')).toContainText('Strategy');
      await modesAxe(page, 'linked Strategy fullscreen');
      const spacing = () => probe.evaluate(async ({ host, settle }) => {
        await settle();
        return (host as unknown as ChartHostComponent).viewState()?.barSpacing;
      });
      const zoom = await spacing();
      expect(zoom).toBeGreaterThan(0);
      await page.getByTestId('dock-side').click();
      await expect(page.locator('.chart-page.dock-side > .bottom-panel[data-mode=side]')).toBeVisible();
      expect(await spacing()).toBe(zoom);
      const identity = await page.locator('app-workspace-strip').boundingBox();
      const plot = await page.locator('.chart-body').boundingBox();
      const editor = await page.locator('.bottom-panel[data-mode=side]').boundingBox();
      expect(plot!.y).toBeGreaterThanOrEqual(identity!.y + identity!.height);
      expect(editor!.y).toBe(plot!.y);
      expect(editor!.x).toBeGreaterThanOrEqual(plot!.x + plot!.width);
      await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
      await expect(page.getByTestId('exposure-strip')).toBeInViewport();
      await page.getByTestId('dock-side').click();
      await expect(page.locator('.bottom-panel[data-mode=docked]')).toBeVisible();
      expect(await spacing()).toBe(zoom);
    }
    expect(await unchanged()).toEqual(before);
    await guard();
    await probe.dispose();
    if (enabled) {
      await page.reload();
      await expect(page.getByTestId('mode-picker-trigger')).toContainText('Strategy', { timeout: 20000 });
      await expect(page.getByTestId('strategy-chip')).toContainText('1208');
      await expect(page.locator('app-chart-host')).toHaveCount(2);
      const reopened = await instrumentChart(page);
      await expect.poll(() => reopened.evaluate(({ chartPage }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        return [chart.sidePane(), chart.mainLink(), chart.comparePanels()[0]?.link, chart.modeDifferences().length];
      })).toEqual(['datawindow', 1, 1, 0]);
      await expect.poll(() => reopened.evaluate(({ chartPage }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        return [chart.captureState().dock?.editorText, chart.drawings.symbolDrawings().map(d => d.id),
          chart.overlaySettings.paperStrategyIds(), chart.chartSync().time];
      })).toEqual([source, ['mode-line'], [1208], true]);
      await reopened.dispose();
      expect(mock.requests.filter(r => r.startsWith('PUT chart/preferences/'))).toEqual([]);
    }
    expect(mock.errors).toEqual([]);
  });
}

test('readability MODES a confirmed layout reset and restore each survive reload', async ({ page, baseURL }) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true,
    state: { ...DENSE_LAYOUT, v: 3, style: 'line', link: 2, sync: { time: false }, scripts: [] },
  });
  const style = page.getByTestId('style-button');
  const picker = page.locator('.layout-picker .tb-layout-name');
  const status = page.getByTestId('layout-status');
  const dialog = page.getByRole('dialog', { name: /^(Reset layout|Restore the previous version)/ });
  const readLayout = () => page.locator('app-chart-analysis-page').evaluate(el => {
    const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
    const chart = ng.getComponent(el) as ChartAnalysisPageComponent;
    return { version: chart.workspace.active().version, link: chart.mainLink(), time: chart.chartSync().time };
  });
  await page.goto('/chart-analysis');
  await expect(style).toHaveAccessibleName('Line', { timeout: 20000 });
  const guard = await watchDisplayRequests(page);
  await picker.click();
  await page.getByTestId('layout-reset').click();
  await dialog.getByRole('button', { name: 'Keep it' }).click();
  await expect(style).toHaveAccessibleName('Line');
  await guard();

  // Only a confirmed layout command may save. Check the acknowledged revision
  // and the actual mock state after a fresh page load in both directions.
  for (const [command, confirm, label, expected] of [
    ['layout-reset', 'Reset this layout', 'Candles', 'candles'],
    ['layout-restore-previous', 'Restore', 'Line', 'line'],
  ] as const) {
    await expect(status).toHaveText('Saved');
    const { version: base } = await readLayout();
    const start = mock.requests.length;
    await picker.click();
    await page.getByTestId(command).click();
    const saved = page.waitForResponse(r =>
      r.request().method() === 'PUT' && r.url().endsWith('/chart/layouts/81'));
    await dialog.getByRole('button', { name: confirm, exact: true }).click();
    await expect(style).toHaveAccessibleName(label);
    const response = await saved;
    expect(response.ok()).toBe(true);
    const body = response.request().postDataJSON();
    expect(body).toMatchObject({ expectedVersion: base, state: { v: 3, symbol: 'EURUSD', style: expected } });
    if (expected === 'line') expect(body.state).toMatchObject({ link: 2, sync: { time: false } });
    else expect(body.state).not.toHaveProperty('link');
    await expect(status).toHaveText('Saved');
    expect((await readLayout()).version).toBe(base + 1);
    expect(mock.requests.slice(start).filter(r => /^(PUT|PATCH|DELETE) /.test(r))).toEqual(['PUT chart/layouts/81']);
    const [loaded] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'GET' && r.url().endsWith('/chart/layouts/active')),
      page.reload(),
    ]);
    expect((await loaded.json()).data).toMatchObject({ id: 81, version: base + 1, state: body.state });
    await expect(style).toHaveAccessibleName(label, { timeout: 20000 });
    await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
    await expect(status).toHaveText('Saved');
    expect(await readLayout()).toEqual({
      version: base + 1, link: expected === 'line' ? 2 : 0, time: expected !== 'line',
    });
  }
  expect(mock.errors).toEqual([]);
});

for (const input of ['mouse', 'keyboard'] as const) {
  test(`readability MODES older copies restore and delete by ${input}`, async ({ page, baseURL }) => {
    test.setTimeout(90000);
    const keyboard = input === 'keyboard';
    if (keyboard) await page.setViewportSize({ width: 390, height: 844 });
    const mock = await chartDenseEngine(page, baseURL!, {
      enabled: true, syntheticFeed: true, acknowledgeLayout: true,
      state: { ...DENSE_LAYOUT, v: 3, style: 'line', scripts: [] },
    });
    const picker = page.locator('.layout-picker .tb-layout-name');
    const menu = page.getByRole('group', { name: 'Saved layouts' });
    const style = page.getByTestId('style-button');
    const status = page.getByTestId('layout-status');
    const exposure = page.getByTestId('exposure-strip');
    const open = async () => {
      await expect(picker).toBeInViewport();
      if (keyboard) await picker.press('Enter');
      else await picker.click();
      await expect(menu).toBeVisible();
      await expect(menu.getByTestId('layout-focus')).toBeFocused();
      const bounds = (await menu.boundingBox())!;
      const viewport = page.viewportSize()!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
      expect(await menu.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    };
    // Reach the actual control by Tab, including the copy's adjacent delete
    // button. Never jump past hidden buttons or the safe confirmation default.
    const choose = async (target: Locator) => {
      await expect(target).toHaveCount(1);
      if (!keyboard) return target.click();
      for (let i = 0; i < 20 && !(await target.evaluate(el => el === document.activeElement)); i++)
        await page.keyboard.press('Tab');
      await expect(target).toBeFocused();
      await expect(target).toBeInViewport();
      await page.keyboard.press('Enter');
    };
    const confirmWrite = async (title: RegExp, confirm: string, label: string, savedStyle: string) => {
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog.getByRole('button', { name: /^(Keep it|Cancel)$/ })).toBeFocused();
      const start = mock.requests.length;
      const saved = page.waitForResponse(r =>
        r.request().method() === 'PUT' && r.url().endsWith('/chart/layouts/81'));
      await choose(dialog.getByRole('button', { name: confirm, exact: true }));
      const response = await saved;
      expect(response.ok()).toBe(true);
      const body = response.request().postDataJSON();
      expect(body.state).toMatchObject({ symbol: 'EURUSD', style: savedStyle });
      await expect(style).toHaveAccessibleName(label);
      await expect(status).toHaveText('Saved');
      expect(mock.requests.slice(start).filter(r => /^(PUT|PATCH|DELETE) /.test(r))).toEqual(['PUT chart/layouts/81']);
      return body.expectedVersion as number;
    };
    const reset = async (label: string) => {
      await expect(style).toHaveAccessibleName(label, { timeout: 20000 });
      const opening = await watchDisplayRequests(page);
      await expect(status).toHaveText('Saved');
      await open();
      await choose(menu.getByTestId('layout-reset'));
      await opening();
      return confirmWrite(/^Reset layout/, 'Reset this layout', 'Candles', 'candles');
    };
    // Keep two distinct pre-reset copies through real menu commands. No
    // direct storage writes, and no assumption about the startup revision.
    await page.goto('/chart-analysis');
    const first = await reset('Line');
    mock.reviseLayout({ style: 'area' });
    await page.reload();
    const second = await reset('Area');
    expect(second).toBeGreaterThan(first);
    const target = menu.getByRole('button', { name: new RegExp('^Restore Before reset · v' + first + '[.]') });
    const remove = menu.getByRole('button', { name: new RegExp('^Delete recovery copy Before reset · v' + first + '[.]') });
    const other = menu.getByRole('button', { name: new RegExp('^Restore Before reset · v' + second + '[.]') });
    const guard = await watchDisplayRequests(page);
    await open();
    await expect(target).toBeVisible();
    await modesAxe(page, 'older copies ' + input);
    await choose(target);
    const restore = page.getByRole('dialog', { name: /^Restore this copy/ });
    await expect(restore).toContainText('engine version ' + first + ')');
    await guard();
    await confirmWrite(/^Restore this copy/, 'Restore', 'Line', 'line');
    const localOnly = await watchDisplayRequests(page);
    const deletion = page.getByRole('dialog', { name: 'Delete this recovery copy?' });
    for (const accept of [false, true]) {
      await open();
      await expect(other).toBeVisible();
      await choose(remove);
      await expect(deletion).toContainText('engine version ' + first + ')');
      await expect(deletion.getByRole('button', { name: 'Keep it' })).toBeFocused();
      if (!accept) await modesAxe(page, 'delete recovery copy ' + input);
      await choose(deletion.getByRole('button', { name: accept ? 'Delete' : 'Keep it', exact: true }));
      await expect(deletion).toHaveCount(0);
    }
    await open();
    await expect(target).toHaveCount(0);
    await expect(remove).toHaveCount(0);
    await expect(other).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toBeFocused();
    await expect(style).toHaveAccessibleName('Line');
    await expect(exposure).toContainText('EXT 1 on EURUSD');
    await expect(exposure).toBeInViewport();
    await localOnly();
    await page.reload();
    await expect(style).toHaveAccessibleName('Line', { timeout: 20000 });
    await open();
    await expect(target).toHaveCount(0);
    await expect(other).toBeVisible();
    expect(mock.errors).toEqual([]);
  });
}

test('readability MODES Focus holds the layout and returns to the series, drawings, range, panes and scroll', async ({
  page, baseURL,
}) => {
  // The tools rail fits without scrolling on tall screens.
  await page.setViewportSize({ width: 1440, height: 650 });
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true,
    state: { ...DENSE_LAYOUT, link: 2, split: { layout: '2h' },
      charts: [{ symbol: 'EURUSD', resolution: '60', link: 2 }] },
  });
  await page.route('**/chart-drawings/list', route =>
    route.fulfill({ json: { status: true, responseCode: '00', data: [{
      clientId: 'focus-line', symbol: 'EURUSD', resolution: '60', kind: 'trend-line',
      pointsJson: JSON.stringify([330, 380].map(j => ({ time: Date.parse(DENSE_CANDLES[j].timestamp), price: 1.15175 }))),
      styleJson: '{}', locked: false, hidden: false, zIndex: 1,
      updatedAt: DENSE_CANDLES[380].timestamp, createdAt: DENSE_CANDLES[330].timestamp,
    }] } }));
  await page.route('**/market-data/candle/list', route => {
    const { filter } = route.request().postDataJSON();
    if (filter.symbol !== 'GBPUSD' || filter.timeframe !== 'H1') return route.fallback();
    const data = DENSE_CANDLES.map(bar => ({ ...bar, symbol: 'GBPUSD' })).reverse();
    return route.fulfill({ json: { status: true, responseCode: '00',
      data: { data, pager: { totalItemCount: data.length, pageNo: 1, itemCountPerPage: 500 } } } });
  });
  await page.goto('/chart-analysis');
  await expect(page.locator('app-chart-host')).toHaveCount(2, { timeout: 20000 });
  const probe = await instrumentChart(page);
  await expect.poll(() => probe.evaluate(({ chartPage }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    return [chart.drawings.symbolDrawings().length, chart.scriptRuns().length, chart.comparePanels()[0]?.bars.length];
  })).toEqual([1, 2, 400]);
  const guard = await watchDisplayRequests(page);
  const position = () => probe.evaluate(async ({ chartPage, host, settle }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    await settle();
    const view = (host as unknown as ChartHostComponent).viewState()!;
    return {
      symbol: chart.symbol(), resolution: chart.resolution(), bars: chart.bars().length,
      panes: chart.comparePanels().map(p => [p.id, p.link]), selected: chart.drawings.selectedId(),
      scroll: document.querySelector('.draw-rail')!.scrollTop,
      active: chart.linked.activePane(), mode: chart.activeMode()?.id, side: chart.sidePane(),
      spacing: view.barSpacing, offset: view.rightOffset, scripts: host.scriptResults().map(s => s.result),
    };
  });
  await probe.evaluate(({ chartPage }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    chart.selectMode('technical');
    chart.drawings.selectedId.set('focus-line');
    chart.linked.activate(chart.comparePanels()[0].id);
    document.querySelector('.draw-rail')!.scrollTop = 120;
  });
  const before = await position();
  expect(before.scroll).toBeGreaterThan(0);
  const writes = () => mock.requests.filter(r => /^(PUT|PATCH|DELETE|POST) chart\/(layouts|preferences)/.test(r));
  const previous = writes();
  await page.getByTestId('mode-picker-trigger').click();
  await page.getByTestId('mode-focus').click();
  await expect(page.getByTestId('identity-focus')).toContainText('saving paused');
  await expect(page.locator('.layout-picker .tb-layout-name')).toBeDisabled();
  await expect(page.getByTestId('save-layout-links')).toHaveCount(0);
  await expect(page.locator('app-chart-host')).toHaveCount(1);
  await page.getByTestId('mode-picker-trigger').click();
  await expect(page.getByTestId('mode-save-new')).toHaveCount(0);
  await page.getByTestId('mode-trading').click();
  await probe.evaluate(({ chartPage }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    chart.zoomChart(1.4);
    chart.drawings.selectedId.set(null);
    document.querySelector('.draw-rail')!.scrollTop = 0;
  });
  await modesAxe(page, 'temporary focus');
  await guard();
  // The existing symbol picker fetches bars and runs scripts. Check both new display actions separately.
  await probe.evaluate(({ chartPage }) => (chartPage as unknown as ChartAnalysisPageComponent).selectSymbol('GBPUSD'));
  await expect.poll(() => probe.evaluate(({ chartPage }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    return [chart.symbol(), chart.loading(), chart.bars().length];
  })).toEqual(['GBPUSD', false, 400]);
  const returning = await watchDisplayRequests(page);
  expect(writes()).toEqual(previous);
  await page.getByTestId('focus-return').click();
  await expect(page.getByTestId('identity-focus')).toHaveCount(0);
  await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
  await expect.poll(position).toEqual(before);
  await returning();
  expect(writes()).toEqual(previous);
  await probe.dispose();
  expect(mock.errors).toEqual([]);
});

test('readability MODES immersive drawer, keyboard rails, dock and fullscreen preserve the Pine draft', async ({
  page, baseURL,
}) => {
  const draft = '//@version=6\nindicator("Unsent")\nplot(hl2)';
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true,
    state: { ...DENSE_LAYOUT, panel: { watchlistOpen: true, sidePane: 'none' },
      dock: { editorOpen: true, editorText: draft, preference: 'editor' } },
  });
  await page.goto('/chart-analysis');
  const body = page.locator('.chart-body');
  await expect(page.locator('.bottom-panel')).toBeVisible({ timeout: 20000 });
  const probe = await instrumentChart(page);
  const editor = () => probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).captureState().dock?.editorText);
  await expect.poll(editor).toBe(draft);
  const guard = await watchDisplayRequests(page);
  const initial = await body.boundingBox();
  const sidebar = page.locator('app-layout .layout > app-sidebar .sidebar');
  await expect(sidebar).toBeVisible();
  const enter = async () => {
    await page.locator('.tb-layout-name').click();
    await page.getByTestId('layout-immersive').click();
    await expect(page.getByTestId('identity-account')).toContainText('All real');
    await expect(page.getByTestId('identity-mode')).toContainText('No mode');
    await expect(sidebar).toBeHidden();
  };
  await enter();
  await expect.poll(async () => (await body.boundingBox())!.width).toBeGreaterThan(initial!.width);
  const admin = page.getByRole('button', { name: 'Administration', exact: true });
  await admin.click();
  const drawer = page.getByRole('dialog', { name: 'Administration' });
  await expect(drawer.locator('a[href]').first()).toBeVisible();
  await modesAxe(page, 'administration drawer');
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(admin).toBeFocused();
  const sizes = () => probe.evaluate(({ chartPage }) => (chartPage as unknown as ChartAnalysisPageComponent).shell.sizes());
  const old = await sizes();
  for (const name of ['Drawing tools width', 'Watchlist width', 'Bottom dock height'])
    await page.getByRole('separator', { name }).press(name === 'Drawing tools width' ? 'ArrowRight' :
      name === 'Watchlist width' ? 'ArrowLeft' : 'ArrowDown');
  const resized = await sizes();
  expect(resized).toEqual({ leftRail: old.leftRail + 8, rightRail: old.rightRail + 8, dock: old.dock - 8 });
  const headings = page.getByRole('toolbar', { name: 'Sort the watchlist by column' });
  await expect(headings).toHaveRole('toolbar');
  expect((await headings.boundingBox())!.height).toBe(26);
  const sorts = headings.getByRole('button');
  expect(await sorts.count()).toBeGreaterThanOrEqual(2);
  await sorts.first().focus();
  await page.keyboard.press('Tab');
  await expect(sorts.nth(1)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(sorts.first()).toBeFocused();
  await modesAxe(page, 'immersive rails');
  await page.getByRole('button', { name: 'Full screen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  expect(await editor()).toBe(draft);
  await page.getByTestId('immersive-return').click();
  await expect(sidebar).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect.poll(editor).toBe(draft);
  await expect.poll(async () => (await body.boundingBox())!.width).toBe(initial!.width);
  await enter();
  await expect.poll(sizes).toEqual(resized);
  await page.getByTestId('immersive-return').click();
  await guard();
  await probe.dispose();
  expect(mock.errors).toEqual([]);
});

for (const enabled of [true, false]) {
  test(`readability PINE plot, source, history and repaint, flag ${enabled ? 'on' : 'off'}`, async ({
    page, baseURL,
  }, info) => {
    test.setTimeout(90000);
    const mock = await chartDenseEngine(page, baseURL!, {
      enabled, syntheticFeed: true, acknowledgeLayout: true,
      state: { ...DENSE_LAYOUT, scripts: DENSE_LAYOUT.scripts!.slice(0, 1) },
    });
    const run = denseRun(false);
    const source = DENSE_LAYOUT.scripts![0].pineSource!;
    const history: string[] = [];
    const version = {
      id: 73, versionNumber: 1, revision: 'old-revision', name: 'H1 levels',
      action: 'Created', createdAt: '2026-11-02T08:00:00Z', isCurrent: false,
    };
    await page.route('**/scripting/run', route => route.fulfill({ json: {
      status: true, responseCode: '00', data: {
        ...run, compile: { ...run.compile, plots: [{ function: 'plot', title: 'High', line: 3, column: 1 }] },
      },
    } }));
    await page.route('**/scripting/indicators/101', route => route.fulfill({ json: {
      status: true, responseCode: '00', data: {
        id: 101, latestVersion: 2, revision: 'revision-2', pineSource: source,
      },
    } }));
    await page.route('**/scripting/indicators/101/versions**', route => {
      const url = new URL(route.request().url());
      history.push(route.request().method() + ' ' + url.pathname.split('/101/')[1]);
      return route.fulfill({ json: {status:true, responseCode:'00', data: url.pathname.endsWith('/73')
        ? {...version, pineSource: source.replace('plot(high)', 'plot(low)')} : [version]} });
    });
    await page.goto('/chart-analysis');
    const row = page.getByTestId('script-status-line').filter({hasText: 'H1 levels'});
    await expect(row.locator('.val')).toHaveCount(1, {timeout: 20000});
    await expect(row.locator('button.val')).toHaveCount(enabled ? 1 : 0);
    const probe = await instrumentChart(page);
    const verify = await watchDisplayRequests(page);
    const snapshot = () => probe.evaluate(({host}) =>
      JSON.stringify([host.price.data(), host.scriptResults().map(s => s.result)]));
    const before = await snapshot();
    const diag = page.getByTestId('pine-diagnostics');
    const scan = async (label: string) => {
      const report = await new AxeBuilder({ page }).analyze();
      expect.soft(report.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')
        .map(v => ({ id: v.id, nodes: v.nodes.map(n => [n.target, n.failureSummary]) })), label).toEqual([]);
    };
    const at = await probe.evaluate(async ({host, settle}) => {
      await settle();
      const bounds = document.querySelector('app-chart-host .chart-host')!.getBoundingClientRect();
      const scale = host.chart.timeScale();
      const bars = host.scriptResults()[0].result.run!.bars;
      const marks = (host as unknown as { readable(): { hit(x: number, y: number): unknown } | null }).readable();
      for (const b of bars) {
        const x = scale.timeToCoordinate(b.t / 1000 as UTCTimestamp);
        const y = host.price.priceToCoordinate(b.h);
        if (x != null && y != null && x > scale.width() * 0.45 && x < scale.width() * 0.65 && y > 125 && y < bounds.height - 80 &&
            // Not under a trade label: a click there opens the label's details.
            !marks?.hit(bounds.x + host.chart.priceScale('left').width() + x, bounds.y + y))
          return {x: bounds.x + host.chart.priceScale('left').width() + x, y: bounds.y + y};
      }
      return null;
    });
    expect(at).toBeTruthy();
    await page.mouse.click(at!.x, at!.y);
    const logs = page.getByRole('button', {name: 'Close Pine Logs'});
    if (enabled) {
      await expect(diag.locator('mark')).toHaveText('plot(high)');
      await expect(diag.getByLabel('Output series')).toHaveValue('plot:0');
      await expect(diag.locator('pre')).toBeFocused();
      await expect(diag.locator('pre')).toHaveText(source);
      await scan('run source');
      await diag.getByRole('button', {name: 'Show series'}).click();
      await expect(diag.getByRole('button', {name:/Show series High/})).toBeFocused();
      await expect(diag.locator('app-pine-source-identity')).toContainText('sha256:' + createHash('sha256').update(source).digest('hex').slice(0,12));
      await expect(diag.locator('app-pine-source-identity')).toContainText('v2 · rev revision-2');
      await scan('series');
      await diag.getByRole('button', {name:'Line 3'}).click();
      await expect(diag.locator('mark')).toHaveText('plot(high)');
      await logs.click();
      await expect(diag).toHaveCount(0);
      await row.locator('button.val').focus();
      await page.keyboard.press('Enter');
      await expect(diag.locator('mark')).toHaveText('plot(high)');
      expect(history).toEqual([]);
      await diag.getByRole('button', {name:'Compare revisions'}).click();
      const compare = diag.getByRole('region', {name:'Compare revisions'});
      await expect(compare).toContainText('plot(low)');
      await expect(compare).toContainText('plot(high)');
      await expect(compare.getByLabel('Before')).toHaveValue('73');
      await scan('comparison');
      await page.screenshot({path: info.outputPath('compare.png'), scale:'css'});
      await compare.getByLabel('After').selectOption('73');
      await expect(compare).toContainText('Same source');
      expect(history).toEqual(['GET versions', 'GET versions/73']);
      await page.getByRole('tab', {name:'Pine Logs',exact:true}).last().click();
      await expect(page.getByRole('region', {name:'Pine logs', exact:true})).toBeVisible();
      await scan('empty logs');
    } else {
      await expect(logs).toHaveCount(0);
      await page.getByTestId('script-logs').click();
      await expect(logs).toBeVisible();
      await expect(diag).toHaveCount(0);
      expect(history).toEqual([]);
    }
    await logs.click();
    // Feed the existing detector a closed-bar revision; keep the landed result intact.
    const ms = await probe.evaluate(({chartPage}) => {
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      const r = chart.scriptRuns()[0];
      const result = structuredClone(r.result);
      const o = result.run!.outputs!;
      const i = o.bars.times.length - 25;
      o.plots[0].values[i] = 1.23456;
      chart.engine.truthful(r.item.key, result, false, 'frame');
      return o.bars.times[i];
    });
    const chip = page.getByTestId('script-repaint');
    await expect(chip).toContainText('Repaints');
    expect(await chip.evaluate(el => el.tagName)).toBe(enabled ? 'BUTTON' : 'SPAN');
    if (enabled) {
      await chip.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('mark-announcement')).toContainText('Highlighted candle · ' + new Date(ms).toISOString());
      await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
      await expect(page.getByTestId('exposure-strip')).toContainText('ACCT 1 position');
    }
    await verify();
    expect(await snapshot()).toBe(before);
    expect(mock.errors).toEqual([]);
    await probe.dispose();
  });
}

test('readability PINE own pane inspection keeps a draft, marks the series and reports missing locations', async ({
  page, baseURL,
}) => {
  await page.setViewportSize({width: 1600, height: 1150});
  const draft = '//@version=6\nindicator("Keep draft")\nplot(low)';
  const source = '//@version=6\nindicator("H1 levels")\nplot(high)';
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true,
    state: { ...DENSE_LAYOUT, scripts: [{...DENSE_LAYOUT.scripts![0], pineSource:source, key:'editor:local'}],
      dock: { editorOpen: true, editorText: draft, preference: 'editor' } },
  });
  const run = denseRun(false);
  run.compile.declaration.overlay = false;
  await page.route('**/scripting/run', route =>
    route.fulfill({ json: { status: true, responseCode: '00', data: run } }));
  await page.goto('/chart-analysis');
  const row = page.locator('app-chart-host .script-status button.val');
  await expect(row).toBeVisible({timeout: 20000});
  const probe = await instrumentChart(page);
  const editor = () => probe.evaluate(({chartPage}) =>
    (chartPage as unknown as ChartAnalysisPageComponent).captureState().dock?.editorText);
  await expect.poll(editor).toBe(draft);
  const verify = await watchDisplayRequests(page);
  const paint = await page.evaluateHandle(() => {
    let count = 0;
    const ctx = CanvasRenderingContext2D.prototype;
    const original = ctx.arc;
    ctx.arc = function (x, y, radius, start, end, reverse) {
      if (radius === 6 && start === 0 && end === 2 * Math.PI) count++;
      original.call(this, x, y, radius, start, end, reverse);
    };
    return { count: () => count, restore: () => { ctx.arc = original; } };
  });
  await row.focus();
  await page.keyboard.press('Space');
  const diag = page.getByTestId('pine-diagnostics');
  await expect(diag).toContainText('compile call sites');
  await expect(diag.locator('pre')).toHaveText(source);
  await expect(diag.getByRole('button', {name:'Compare revisions'})).toHaveCount(0);
  await expect.poll(() => paint.evaluate(r => r.count())).toBeGreaterThan(0);
  await paint.evaluate(r => r.restore());
  await paint.dispose();
  expect(await editor()).toBe(draft);
  await page.getByRole('button', {name:'Close Pine Logs'}).click();
  await expect(page.locator('app-script-editor-panel')).toBeVisible();
  await expect(row).toBeFocused();
  await expect.poll(editor).toBe(draft);
  await verify();
  expect(mock.errors).toEqual([]);
  await probe.dispose();
});

// C14. Exercise the actual Lightweight Charts API and renderer in both flag states.
for (const enabled of [false, true]) {
  test(`readability LINK gaps, independent prices, focus and read-only drawings, flag ${enabled}`, async ({
    page, baseURL,
  }, info) => {
    const mock = await chartDenseEngine(page, baseURL!, {
      enabled, syntheticFeed: true, acknowledgeLayout: true,
      state: {
        ...DENSE_LAYOUT, link: 1, split: { layout: '2h' }, scripts: [],
        sync: { time: true, crosshair: true, ...(enabled ? {} : { drawings: true }) },
        charts: [{ symbol: 'EURUSD', resolution: '60', link: 1 }],
      },
    });
    const line = {
      clientId: 'link-line', symbol: 'EURUSD', resolution: '60', kind: 'trend-line',
      pointsJson: JSON.stringify([351, 380].map(j => ({ time: Date.parse(DENSE_CANDLES[j].timestamp), price: 1.15203 }))),
      styleJson: '{}', locked: false, hidden: false, zIndex: 1,
      updatedAt: DENSE_CANDLES[380].timestamp, createdAt: DENSE_CANDLES[351].timestamp,
    };
    await page.route('**/chart-drawings/list', route => route.fulfill({
      json: { status: true, responseCode: '00', data: [
        line, { ...line, clientId: 'invisible', hidden: true },
        { ...line, clientId: 'other-interval', visibleOn: '15' },
      ] },
    }));
    await page.goto('/chart-analysis');
    await expect(page.locator('app-chart-host')).toHaveCount(2, { timeout: 20000 });
    const probe = await instrumentChart(page);
    await expect.poll(() => probe.evaluate(({ chartPage }) => {
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      return [chart.bars().length, chart.comparePanels()[0]?.bars.length, chart.drawings.symbolDrawings().length];
    })).toEqual([400, 400, 3]);
    const snapshot = () => probe.evaluate(({ chartPage, host }) => {
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      return JSON.stringify([chart.bars(), chart.comparePanels()[0].bars, chart.drawings.symbolDrawings(),
        host.scriptResults(), host.price.priceScale().options().mode]);
    });
    const rendered = () => page.locator('.compare app-chart-host').evaluate(el => {
      const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
      const panel = ng.getComponent(el) as {
        controller: { shown: { id: string }[]; primitive: { drawings: { id: string }[]; selectedId: string | null } };
      };
      return {
        painted: panel.controller.primitive.drawings.map(d => d.id),
        editable: panel.controller.shown.map(d => d.id),
        selected: panel.controller.primitive.selectedId,
      };
    });
    const main = page.locator('.primary .chart-host');
    const panel = page.locator('.compare .chart-host');
    const menu = page.getByRole('button', { name: 'Select layout', exact: true });
    const toggle = page.getByRole('checkbox', { name: 'Sync drawings' });
    let pagingHistory = false;
    const guard = await watchDisplayRequests(page, () => pagingHistory);
    const before = await snapshot();
    const movement = await probe.evaluate(({ chartPage }) => {
      const chart = chartPage as unknown as ChartAnalysisPageComponent;
      const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
      const api = (ng.getComponent(document.querySelector('.compare app-chart-host')!) as {
        chart: { setCrosshairPosition(price: number, time: number, series: unknown): void; clearCrosshairPosition(): void };
      }).chart;
      const moves: (number[] | null)[] = [];
      const set = api.setCrosshairPosition.bind(api);
      const clear = api.clearCrosshairPosition.bind(api);
      api.setCrosshairPosition = (price, time, series) => { moves.push([price, time]); set(price, time, series); };
      api.clearCrosshairPosition = () => { moves.push(null); clear(); };
      const last = chart.comparePanels()[0].bars.at(-1)!;
      chart.linked.onChartCrosshair('main', last.time + 3599999);
      chart.linked.onChartCrosshair('main', last.time + 3600000);
      api.setCrosshairPosition = set;
      api.clearCrosshairPosition = clear;
      return { moves, match: [last.close, last.time / 1000] };
    });
    expect(movement.moves).toEqual([movement.match, enabled ? null : movement.match]);
    if (!enabled) {
      await expect(page.locator('app-linked-pane-status')).toHaveCount(0);
      await expect(panel).not.toHaveAttribute('tabindex');
      await expect(main).not.toHaveAttribute('aria-keyshortcuts');
      expect(await rendered()).toEqual({ painted: ['link-line'], editable: ['link-line'], selected: null });
      await menu.click();
      await expect(toggle).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.locator('.layout-picker .tb-layout-name').click();
      await expect(page.getByTestId('save-layout-links')).toHaveCount(0);
      await expect(page.locator('.layout-picker .tb-layout-name')).not.toHaveAttribute('aria-expanded');
      await expect(page.getByRole('group', { name: 'Saved layouts' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      expect(await probe.evaluate(({ chartPage }) =>
        (chartPage as unknown as ChartAnalysisPageComponent).chartSync())).not.toHaveProperty('drawings');
    } else {
      await expect(page.locator('.compare').getByTestId('panel-crosshair-gap')).toContainText('latest bar opened');
      await probe.evaluate(async ({ chartPage, settle }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        const panel = chart.comparePanels()[0];
        chart.linked.onChartCrosshair('main', null);
        chart.linked.onChartCrosshair(panel.id, panel.bars[0].time - 1);
        await settle();
      });
      await expect(page.locator('.primary').getByTestId('panel-crosshair-gap')).toContainText('loaded history starts');
      const historyReads = () => mock.requests.filter(r => r === 'POST market-data/candle/list').length;
      const beforeScroll = historyReads();
      pagingHistory = true;
      await probe.evaluate(async ({ chartPage, settle }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        const panel = chart.comparePanels()[0];
        chart.linked.onChartRange('main', { fromMs: panel.bars[0].time - 3600000, toMs: panel.bars[80].time });
        await settle();
      });
      await expect.poll(historyReads).toBeGreaterThan(beforeScroll);
      await expect(page.locator('.compare').getByTestId('panel-range-gap')).toContainText('covers part');
      pagingHistory = false;
      await probe.evaluate(async ({ chartPage, settle }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        const panel = chart.comparePanels()[0];
        chart.linked.onChartCrosshair(panel.id, null);
        chart.linked.onChartRange('main', { fromMs: panel.bars[340].time, toMs: panel.bars[399].time });
        await settle();
      });
      await expect(page.locator('[data-testid$="-gap"]')).toHaveCount(0);
      await expect(page.getByTestId('main-link-chip')).toContainText('Chart 1 · Link 1 · active');
      await main.focus();
      await page.keyboard.press('F6');
      await expect(panel).toBeFocused();
      await expect(page.getByTestId('panel-link-chip')).toContainText('Chart 2 · Link 1 · active');
      const keys = 'Digits, M, / and Alt shortcuts control the main chart.';
      await expect(panel).toHaveAccessibleName(new RegExp(keys.replaceAll('.', '\\.')));
      await expect(page.getByTestId('panel-main-keys')).toBeVisible();
      await expect(page.getByTestId('panel-main-keys')).toHaveText(keys);
      await page.keyboard.press('Shift+F6');
      await expect(main).toBeFocused();
      await expect(page.getByTestId('panel-main-keys')).toHaveCount(0);
      await expect(page.getByTestId('main-link-chip')).toContainText('active');
      expect(await rendered()).toEqual({ painted: ['link-line'], editable: ['link-line'], selected: null });
      await menu.click();
      await expect(toggle).not.toBeChecked();
      await toggle.check();
      await expect(page.getByTestId('panel-drawings')).toContainText('1 synchronised drawing (read only)');
      await expect(page.getByTestId('panel-drawings')).toContainText('hidden on this interval');
      await modesAxe(page, 'Linked charts with the layout menu open');
      await page.keyboard.press('Escape');
      await probe.evaluate(async ({ chartPage, settle }) => {
        (chartPage as unknown as ChartAnalysisPageComponent).drawings.selectedId.set('link-line');
        await settle();
      });
      await panel.focus();
      await page.keyboard.press('Delete');
      await page.keyboard.press('ArrowRight');
      const copies = { painted: ['link-line'], editable: [], selected: null };
      // Not shared, or not linked: the pane's own drawings, editable, as without the flag.
      const own = { painted: ['link-line'], editable: ['link-line'], selected: 'link-line' };
      expect(await rendered()).toEqual(copies);
      await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
      await expect(page.getByTestId('exposure-strip')).toBeInViewport();
      const links = page.getByRole('combobox', { name: 'Link group' });
      await links.selectOption({ label: 'Link 2' });
      await expect.poll(rendered).toEqual(own);
      // This pane now has editable drawings. Its status row must scroll without
      // moving the selection underneath or sending a drawing update.
      const details = page.locator('.compare').getByRole('group', { name: 'Linked chart details' });
      await details.focus();
      await expect(details).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Delete');
      await expect.poll(rendered).toEqual(own);
      expect(await snapshot()).toBe(before);
      await page.keyboard.press('F6');
      await expect(main).toBeFocused();
      await links.selectOption({ label: 'Link 1' });
      await expect.poll(rendered).toEqual(copies);
      await menu.click();
      await toggle.uncheck();
      await expect.poll(rendered).toEqual(own);
      const syncTime = page.getByRole('button', { name: /^Sync time range(?:\s*✓)?$/ });
      await syncTime.focus();
      await expect(syncTime).toBeFocused();
      await page.keyboard.press('Delete');
      await expect.poll(rendered).toEqual(own);
      await toggle.check();
      await page.keyboard.press('Escape');
      await expect.poll(rendered).toEqual(copies);
      await modesAxe(page, 'Linked charts and drawing status');
      await page.screenshot({ path: info.outputPath('linked.png'), scale: 'css' });
      await probe.evaluate(async ({ chartPage, settle }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        chart.replay.intrabar.set(false);
        chart.replay.start(365);
        await settle();
      });
      await expect.poll(rendered).toEqual({ painted: [], editable: [], selected: null });
      await expect(page.getByTestId('panel-drawings')).toContainText('No drawings to synchronise');
      await probe.evaluate(async ({ chartPage, settle }) => {
        const chart = chartPage as unknown as ChartAnalysisPageComponent;
        chart.replay.exit();
        await settle();
      });
      await expect.poll(rendered).toEqual(copies);
    }
    expect(await snapshot()).toBe(before);
    const requests = await guard();
    // The linked range began before this pane's first bar: it asked for older ones.
    if (enabled) expect(requests.filter(r => r.endsWith('/market-data/candle/list'))).not.toEqual([]);
    await probe.dispose();
    if (enabled) {
      await page.reload();
      await expect(page.getByTestId('panel-drawings')).toContainText('1 synchronised drawing (read only)', { timeout: 20000 });
      await expect.poll(rendered).toEqual({ painted: ['link-line'], editable: [], selected: null });
    }
    expect(mock.errors).toEqual([]);
  });
}

test('readability LINK a quiet Renko hour clears the legend and explains the missing brick', async ({ page, baseURL }) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true,
    state: {
      ...DENSE_LAYOUT, scripts: [], link: 1, sync: { time: false, crosshair: true }, timezone: 'UTC', split: { layout: '2h' },
      charts: [{ symbol: 'EURUSD', resolution: '60', link: 1, view: { style: 'renko' } }],
    },
  });
  await page.goto('/chart-analysis');
  const panel = page.locator('.compare app-chart-host');
  await expect(panel).toHaveCount(1, { timeout: 20000 });
  const probe = await instrumentChart(page);
  const firstBrick = () => panel.evaluate(el => {
    const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
    const target = ng.getComponent(el) as { plottedUtc: { time: number; close: number }[] };
    return target.plottedUtc[0];
  });
  await expect.poll(firstBrick).toBeTruthy();
  const guard = await watchDisplayRequests(page);
  const brick = await firstBrick();
  const first = await probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).comparePanels()[0].bars[0].time);
  expect(first).toBeLessThan(brick.time);
  const read = (time: number) => probe.evaluate(async ({ chartPage, host, settle }, instant) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    (host as unknown as ChartHostComponent).crosshairSync.emit(instant);
    await settle();
    const legend = chart.panelLegends()[chart.comparePanels()[0].id];
    return [legend?.time, legend?.close];
  }, time);
  expect(await read(first)).toEqual([null, null]);
  await expect(page.getByTestId('panel-crosshair-gap')).toContainText('loaded history starts');
  expect(await read(brick.time)).toEqual([brick.time, brick.close]);
  await expect(page.getByTestId('panel-crosshair-gap')).toHaveCount(0);
  await guard();
  expect(mock.errors).toEqual([]);
  await probe.dispose();
});

test('readability LINK saves groups and sync with the explicit layout command only', async ({ page, baseURL }) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true,
    state: {
      ...DENSE_LAYOUT, scripts: [], link: 1, split: { layout: '2h' },
      charts: [{ symbol: 'EURUSD', resolution: '60', link: 1 }],
    },
  });
  await page.goto('/chart-analysis');
  await expect(page.locator('app-chart-host')).toHaveCount(2, { timeout: 20000 });
  const guard = await watchDisplayRequests(page);
  const version = await page.locator('app-chart-analysis-page').evaluate(el => {
    const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
    return (ng.getComponent(el) as ChartAnalysisPageComponent).workspace.active().version;
  });
  await page.getByRole('combobox', {name:'Link group'}).selectOption({label:'Link 2'});
  await page.getByRole('button', {name:'Select layout', exact:true}).click();
  await page.getByRole('combobox', {name:'Main chart link'}).selectOption('2');
  await page.getByRole('checkbox', {name:'Sync drawings'}).check();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('layout-status')).toHaveText('Links unsaved');
  const picker = page.locator('.layout-picker .tb-layout-name');
  await picker.focus();
  await page.keyboard.press('Enter');
  const save = page.getByRole('button', {name:'Save layout with links'});
  await expect(picker).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('group', {name: 'Saved layouts'})).toBeVisible();
  await expect(save).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('layout-focus')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(save).toHaveCount(0);
  await expect(picker).toBeFocused();
  await expect(picker).toHaveAttribute('aria-expanded', 'false');
  await picker.click();
  await expect(save).toBeVisible();
  await expect(save).toBeFocused();
  await guard();
  // Explicit layout management begins after the display-only request and ticket checks.
  const before = mock.requests.length;
  const response = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/chart/layouts/81'));
  await save.click();
  const saved = await response;
  expect(saved.ok()).toBe(true);
  expect(saved.request().postDataJSON()).toMatchObject({
    expectedVersion: version, state: {link: 2, sync: {drawings: true}, charts: [{link: 2}]},
  });
  await expect(page.getByTestId('layout-status')).toHaveText('Saved');
  await expect(picker).toBeFocused();
  await page.locator('.layout-picker .tb-layout-name').click();
  await expect(save).toHaveCount(0);
  expect(mock.requests.slice(before).filter(r => r.startsWith('PUT '))).toEqual(['PUT chart/layouts/81']);
  expect(mock.errors).toEqual([]);
});

test('readability LINK a late script list respects the conflict choice made during reload', async ({ page, baseURL }) => {
  const state = {
    ...DENSE_LAYOUT, v: 3, scripts: [], link: 1, split: { layout: '2h' as const },
    charts: [{ symbol: 'EURUSD', resolution: '60', link: 1 }],
  };
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true, state,
  });
  const menu = page.getByRole('button', { name: 'Select layout', exact: true });
  const group = page.getByRole('combobox', { name: 'Main chart link' });
  const status = page.getByTestId('layout-status');
  await page.goto('/chart-analysis');
  await expect(page.locator('app-chart-host')).toHaveCount(2, { timeout: 20000 });
  const guard = await watchDisplayRequests(page);
  await menu.click();
  await group.selectOption('2');
  await page.keyboard.press('Escape');
  await expect(status).toHaveText('Links unsaved');
  await guard();

  const revision = mock.reviseLayout({ link: 3 });
  const start = mock.requests.length;
  const release: (() => void)[] = [];
  await page.route('**/scripting/indicators', async route => {
    await new Promise<void>(done => release.push(done));
    return route.fallback();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const conflict = page.getByTestId('layout-conflict');
  await expect(conflict).toBeVisible({ timeout: 20000 });
  await expect.poll(() => release.length).toBe(1);
  await expect(conflict).toContainText('Chart 1 · Link 2');
  await expect(conflict).toContainText('Chart 1 · Link 3');
  await expect(page.getByTestId('layout-conflict-both')).toBeFocused();
  await page.getByTestId('layout-conflict-theirs').click();
  await expect(conflict).toHaveCount(0);
  await expect(status).toHaveText('Saved');
  const reply = page.waitForResponse(r => r.url().endsWith('/scripting/indicators'));
  release[0]();
  expect((await reply).ok()).toBe(true);
  await expect(page.locator('app-chart-host')).toHaveCount(2, { timeout: 20000 });
  const reopened = await watchDisplayRequests(page);
  await menu.click();
  await expect(group).toHaveValue('3');
  await page.keyboard.press('Escape');
  await expect(status).toHaveText('Saved');
  await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
  await reopened();
  const probe = await instrumentChart(page);
  expect(await probe.evaluate(({ chartPage }) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    return [chart.workspace.active().version, chart.mainLink(), chart.workspace.linksPending()];
  })).toEqual([revision, 3, false]);
  expect(mock.requests.slice(start).filter(r => /^(PUT|POST|PATCH|DELETE) chart\/layouts/.test(r))).toEqual([]);
  await probe.dispose();
  expect(mock.errors).toEqual([]);
});

test('readability LINK mixed intervals leave the missing quarter empty at phone width', async ({
  page, baseURL,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const missing = Date.parse(DENSE_CANDLES[394].timestamp);
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, acknowledgeLayout: true, syntheticFeed: true, missingQuarter: missing,
    state: {
      ...DENSE_LAYOUT, scripts: [], link: 1, split: { layout: '2h' },
      charts: [{ symbol: 'EURUSD', resolution: '15', link: 1 }],
    },
  });
  await page.goto('/chart-analysis');
  await expect(page.locator('app-chart-host')).toHaveCount(2, { timeout: 20000 });
  const probe = await instrumentChart(page);
  await expect.poll(() => probe.evaluate(({ chartPage }) =>
    (chartPage as unknown as ChartAnalysisPageComponent).comparePanels()[0].bars.length)).toBeGreaterThan(300);
  const guard = await watchDisplayRequests(page);
  const sample = await probe.evaluate(async ({ chartPage, host, settle }, time) => {
    const chart = chartPage as unknown as ChartAnalysisPageComponent;
    const panel = chart.comparePanels()[0];
    const main = host as unknown as ChartHostComponent;
    const next = panel.bars.findIndex(b => b.time > time);
    const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
    const target = ng.getComponent(document.querySelector('.compare app-chart-host')!) as {
      crosshairTime: number | null;
    };
    main.crosshairSync.emit(time - 1);
    await settle();
    const previous = target.crosshairTime;
    const previousLegend = chart.panelLegends()[panel.id]?.time;
    main.crosshairSync.emit(time);
    await settle();
    return {
      previous, previousLegend, gap: target.crosshairTime, gapClose: chart.panelLegends()[panel.id]?.close,
      bounds: [panel.bars[next - 1].time, panel.bars[next].time],
    };
  }, missing);
  expect(sample.bounds).toEqual([missing - 900000, missing + 900000]);
  expect(sample.previous).toBe((missing - 900000) / 1000);
  expect(sample.previousLegend).toBe(missing - 900000);
  expect(sample.gap).toBeNull();
  expect(sample.gapClose).toBeNull();
  await expect(page.getByTestId('panel-crosshair-gap')).toContainText('market closed or no data');
  await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
  await expect(page.getByTestId('exposure-strip')).toBeInViewport();
  await page.screenshot({ path: info.outputPath('linked-phone.png'), scale: 'css' });
  for (const status of await page.locator('app-linked-pane-status').all()) {
    await expect(status).toBeInViewport({ ratio: 1 });
    expect(await status.evaluate(el => {
      const pane = el.closest('.chart-area')!;
      const canvas = pane.querySelector('.chart-host')!.getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      return canvas.bottom <= bounds.top && bounds.bottom <= pane.getBoundingClientRect().bottom &&
        el.querySelector('.words')!.getBoundingClientRect().width > 0;
    })).toBe(true);
  }
  await probe.evaluate(({ host }, time) => (host as unknown as ChartHostComponent).crosshairSync.emit(time), missing + 900000);
  await expect(page.getByTestId('panel-crosshair-gap')).toHaveCount(0);
  await guard();
  expect(mock.errors).toEqual([]);
  await probe.dispose();
});

test('readability watchlist grid with symbols retains the sort buttons and row tab order', async ({
  page, baseURL,
}, info) => {
  const mock = await chartDenseEngine(page, baseURL!, {
    enabled: true, syntheticFeed: true, acknowledgeLayout: true,
    state: { ...DENSE_LAYOUT, scripts: [], panel: { watchlistOpen: true, sidePane: 'none' } },
  });
  await page.route('**/chart-watchlist', route => {
    if (route.request().method() !== 'GET') return route.abort();
    return route.fulfill({ json: { status: true, responseCode: '00', data: [{
      id: 1, name: 'FX', isActive: true, sortOrder: 0,
      settings: { columns: ['last', 'changePct'], sort: { key: 'symbol', dir: 1 } },
      sections: [{ id: 'fx', name: 'Currencies', collapsed: false,
        items: ['GBPUSD', 'EURUSD'].map(symbol => ({ symbol, flag: null })) }],
    }] } });
  });
  await page.goto('/chart-analysis');
  const grid = page.locator('.wl-rows[role=grid]');
  await expect(grid.locator('.wl-row')).toHaveCount(2, { timeout: 20000 });
  const guard = await watchDisplayRequests(page);
  await modesAxe(page, 'Populated watchlist');
  const header = page.getByRole('toolbar', { name: 'Sort the watchlist by column' });
  const buttons = header.getByRole('button');
  await expect(buttons).toHaveCount(3);
  await expect(buttons.first()).toContainText('Symbol ▲');
  expect((await header.boundingBox())!.height).toBe(26);
  const rows = grid.locator('.wl-row');
  await expect(rows.first()).toHaveAttribute('data-symbol', 'EURUSD');
  for (const row of await rows.all()) {
    await expect(row.locator(':scope > [role=gridcell]')).toHaveCount(5);
    await expect(row.getByRole('gridcell')).toHaveCount(5);
    expect((await row.boundingBox())!.height).toBe(30);
  }
  const section = grid.locator('.wl-section[role=gridcell]');
  await expect(section).toHaveAttribute('aria-colspan', '5');
  await buttons.first().focus();
  for (const next of [
    buttons.nth(1), buttons.nth(2), section.getByRole('button', { name: 'Toggle Currencies' }),
    section.getByTitle('Rename section'), section.getByTitle('Remove section (keeps its symbols)'),
    rows.first(), rows.first().getByTitle('Flag symbol'), rows.first().getByTitle('Remove from watchlist'),
    rows.last(),
  ]) {
    await page.keyboard.press('Tab');
    await expect(next).toBeFocused();
  }
  await page.screenshot({ path: info.outputPath('watchlist.png'), scale: 'css' });
  await guard();
  expect(mock.errors).toEqual([]);
});
