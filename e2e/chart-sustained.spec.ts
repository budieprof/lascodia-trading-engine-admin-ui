import { closeSync, openSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, test, type CDPSession, type Request } from '@playwright/test';
import { emptyControl } from './support/chart-empty-control';
import { chartDenseEngine } from './support/chart-dense-engine';
import { instrumentChart, type Probe } from './support/chart-matrix';

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });

// Diagnostics on the mock only. Keep the large snapshots out of reports and
// source control. Capture after measuring, never instead of the heap check.
async function snapshot(cdp: CDPSession, file: string) {
  // Each CDP chunk becomes a gzip member immediately. Avoid buffering the
  // whole snapshot in the worker while Chromium is also holding the graph.
  const output = openSync(file + '.gz', 'wx', 0o600);
  const chunk = (event: { chunk: string }) => {
    writeFileSync(output, gzipSync(event.chunk, { level: 1 }));
  };
  cdp.on('HeapProfiler.addHeapSnapshotChunk', chunk);
  try {
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  } finally {
    cdp.off('HeapProfiler.addHeapSnapshotChunk', chunk);
    closeSync(output);
  }
}

const chartResources = (probe: Probe) =>
  probe.evaluate(({ host, chartPage }) => {
    const panes = host.chart.panes();
    const series = panes.flatMap((pane) => pane.getSeries());
    return {
      panes: panes.length,
      series: series.length,
      lines: series.reduce((count, item) => count + item.priceLines().length, 0),
      scripts: host.scriptLayers.list().length,
      forming: chartPage.engine.formingByKey.size,
      repaints: chartPage.engine.scriptRepaints().size,
      warm: chartPage.engine.warmSessions.all().length,
      resyncs: chartPage.engine.resyncing.size,
      observers: chartPage.realtime.messages.observers.length,
    };
  });

// Switching only fit and density reuses the same two script IDs. Exercise
// the separate case of loading layouts with unrelated scripts as well.
for (const enabled of [false, true]) {
  test(
    'readability releases retired script keys with the flag ' + (enabled ? 'on' : 'off'),
    async ({ page, baseURL }, info) => {
      const mock = await chartDenseEngine(page, baseURL!, { enabled, syntheticFeed: true });
      await page.goto('/chart-analysis');
      await expect(page.locator('app-chart-host canvas').first()).toBeVisible({ timeout: 20000 });
      const probe = await instrumentChart(page);
      const cdp = await page.context().newCDPSession(page);
      const readKeys = () =>
        probe.evaluate(({ chartPage }) =>
          chartPage
            .scriptRuns()
            .map((run) => run.item.key)
            .sort(),
        );
      await expect.poll(() => mock.requests).toContain('GET paper-trading/executions/chart');
      // Allow initial script restoration and the legacy viewport save to finish.
      await page.waitForTimeout(2500);
      const samples = [];
      for (let cycle = 0; cycle <= 10; cycle++) {
        const first = 101 + cycle * 2;
        if (cycle) {
          if (!enabled) await probe.evaluate(({ chartPage }) => chartPage.workspace.flush());
          const id = mock.nextLayout(cycle % 2 === 1, first);
          await probe.evaluate(({ chartPage }) => chartPage.workspace.refreshIfNewer());
          await expect
            .poll(() => probe.evaluate(({ chartPage }) => chartPage.workspace.active().id))
            .toBe(id);
        }
        await expect.poll(readKeys).toEqual(['mine:' + first, 'mine:' + (first + 1)]);
        await probe.evaluate(({ settle }) => settle());
        const resources = await chartResources(probe);
        samples.push(resources);
        if (cycle % 5 === 0 && process.env['CHART_HEAP_DIAGNOSTICS'] === '1') {
          await cdp.send('HeapProfiler.collectGarbage');
          await snapshot(cdp, info.outputPath('keys-' + cycle + '.heapsnapshot'));
        }
      }
      console.log(JSON.stringify({ enabled, layouts: samples }));
      expect(mock.errors).toEqual([]);
      expect(samples[0]).toMatchObject({ scripts: 2, forming: 2, warm: 0, resyncs: 0 });
      for (const sample of samples) expect(sample).toEqual(samples[0]);
      expect(
        await probe.evaluate(({ chartPage }) => [...chartPage.engine.formingByKey.keys()].sort()),
      ).toEqual(await readKeys());
    },
  );
}

for (const mode of [
  'smoke',
  'sustained',
  'control',
  'rotate-on',
  'rotate-off',
  'rotate-smoke-on',
  'rotate-smoke-off',
] as const) {
  const rotating = mode.startsWith('rotate-');
  const sustained = !mode.includes('smoke');
  const enabled = mode !== 'control' && !mode.endsWith('-off');
  test(
    rotating
      ? 'readability rotating scripts flag ' +
          (enabled ? 'on' : 'off') +
          (sustained ? ' for 30 minutes' : ' smoke')
      : !enabled
        ? 'readability flag-off control feed for 30 minutes'
        : sustained
          ? 'readability sustained synthetic feed for 30 minutes'
          : 'readability synthetic feed and layout smoke',
    async ({ page, baseURL }, info) => {
      test.skip(
        sustained && process.env['CHART_SUSTAINED'] !== '1',
        'Run explicitly under the laptop lock',
      );
      test.skip(
        rotating && sustained && process.env['CHART_ROTATING'] !== '1',
        'Run rotation separately',
      );
      test.skip(
        sustained && !enabled && process.env['CHART_CONTROL'] !== '1',
        'Optional flag-off comparison',
      );
      const diagnostics = sustained && process.env['CHART_HEAP_DIAGNOSTICS'] === '1';
      const pending = new Set<Request>();
      page.on('request', (r) => pending.add(r));
      page.on('requestfinished', (r) => pending.delete(r));
      page.on('requestfailed', (r) => pending.delete(r));
      const duration = sustained ? 30 * 60000 : 18000;
      test.setTimeout(duration + 90000);
      const mock = await chartDenseEngine(page, baseURL!, { enabled, syntheticFeed: true });
      await page.goto('/chart-analysis');
      if (enabled) {
        await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD', {
          timeout: 20000,
        });
      } else {
        await expect(page.locator('app-chart-host canvas').first()).toBeVisible({ timeout: 20000 });
        await expect(page.getByTestId('exposure-strip')).toHaveCount(0);
      }
      await expect.poll(() => mock.requests).toContain('GET paper-trading/executions/chart');
      const probe = await instrumentChart(page);
      const subscriptions = () =>
        probe.evaluate(({ chartPage }) => ({
          observers: chartPage.realtime.messages.observers.length,
          symbols: [...chartPage.subscribedSymbols].sort(),
          rooms: [...chartPage.realtime.standing.keys()].sort(),
          jobs: [...chartPage.scheduler.jobs.keys()].sort(),
        }));
      const cdp = await page.context().newCDPSession(page);
      const collect = async () => {
        await cdp.send('HeapProfiler.collectGarbage');
        const usage = await cdp.send('Runtime.getHeapUsage');
        return {
          heap: usage.usedSize,
          usage,
          pending: [...pending].map((r) => r.method() + ' ' + new URL(r.url()).pathname),
        };
      };
      let nextKey = 103;
      const switchLayout = async (alternate: boolean) => {
        // A normal legacy viewport save can still be pending during the
        // back-to-back warmup. Finish it before changing the mock active ID.
        if (!enabled) await probe.evaluate(({ chartPage }) => chartPage.workspace.flush());
        const resolution = alternate ? '15' : '60';
        const first = nextKey;
        const id = rotating
          ? mock.nextLayout(alternate, first, resolution)
          : mock.nextLayout(alternate);
        await probe.evaluate(({ chartPage }) => chartPage.workspace.refreshIfNewer());
        await expect
          .poll(() => probe.evaluate(({ chartPage }) => chartPage.workspace.active().id))
          .toBe(id);
        if (rotating) {
          nextKey += 2;
          const keys = ['mine:' + first, 'mine:' + (first + 1)];
          await expect
            .poll(() =>
              probe.evaluate(({ chartPage, host }) => ({
                resolution: chartPage.resolution(),
                bars: chartPage.barsFor()?.resolution,
                runs: chartPage
                  .scriptRuns()
                  .map((r) => r.item.key + '/' + r.resolution)
                  .sort(),
                forming: [...chartPage.engine.formingByKey.keys()].sort(),
                layers: host.scriptLayers.list().length,
              })),
            )
            .toEqual({
              resolution,
              bars: resolution,
              runs: keys.map((key) => key + '/' + resolution),
              forming: keys,
              layers: 2,
            });
        }
        if (!enabled) {
          expect(await probe.evaluate(({ host }) => host.displayData())).toBeNull();
          await expect.poll(() => probe.evaluate(({ host }) => host.markers().length)).toBe(120);
          return;
        }
        await expect
          .poll(() => probe.evaluate(({ host }) => host.displayData()?.fit))
          .toBe(alternate ? 'orders' : 'candles');
        await expect
          .poll(() => probe.evaluate(({ host }) => host.displayData()?.records.size))
          .toBe(120);
      };
      const verifyQuote = async (bid: number) => {
        await expect.poll(() => mock.pushQuote(bid)).toBe(true);
        await expect
          .poll(() => probe.evaluate(({ chartPage }) => chartPage.liveQuote()?.bid))
          .toBe(bid);
      };
      await verifyQuote(1.14857);
      await page.waitForTimeout(2500);
      const baseline = await subscriptions();
      expect(baseline.observers).toBeGreaterThan(0);
      expect(baseline.symbols).toContain('EURUSD');
      await switchLayout(true);
      await switchLayout(false);
      const warmup = await collect();
      if (diagnostics) {
        console.log(JSON.stringify({ warmup, enabled, resources: await chartResources(probe) }));
      }
      const pollFailures = new Set<string>();
      page.on('response', (response) => {
        if (response.status() >= 400)
          pollFailures.add(response.status() + ' ' + new URL(response.url()).pathname);
      });
      const started = performance.now();
      // Only timing and API kind, never request contents. The empty-route
      // profiler control replays this cadence with local GETs.
      const traffic: [number, string][] = [];
      if (rotating)
        page.on('request', (r) => {
          const kind = r.resourceType();
          if (kind === 'xhr' || kind === 'fetch')
            traffic.push([Math.round(performance.now() - started), kind]);
        });
      const samples: number[] = [];
      let ticks = 0;
      const feed = setInterval(() => mock.pushQuote(1.14856 + ((++ticks % 7) - 3) * 0.00001), 1000);
      const until = async (ms: number) =>
        page.waitForTimeout(Math.max(0, started + ms - performance.now()));
      try {
        const cycles = sustained ? 30 : 3;
        const period = duration / cycles;
        for (let i = 0; i < cycles; i++) {
          await switchLayout(true);
          await until((i + 0.5) * period);
          await switchLayout(false);
          await until((i + 1) * period);
          expect(await subscriptions()).toEqual(baseline);
          if ((i + 1) % (cycles / 3) === 0) {
            // Wall time only, to align optional V8 trace output. Log-only.
            const gcAt = new Date().toISOString();
            const { heap, usage, pending } = await collect();
            samples.push(heap);
            console.log(
              JSON.stringify({
                elapsedMs: Math.round(performance.now() - started),
                enabled,
                cycles: i + 1,
                gcAt,
                ...(rotating ? { lastKey: nextKey - 1, requests: traffic.length } : {}),
                ticks,
                heap,
                usage,
                pending,
                resources: await chartResources(probe),
                dom: await cdp.send('Memory.getDOMCounters'),
                baseline,
                pollFailures: [...pollFailures],
              }),
            );
            if (diagnostics)
              await snapshot(cdp, info.outputPath('heap-' + samples.length + '.heapsnapshot'));
          }
        }
      } finally {
        clearInterval(feed);
        if (rotating)
          writeFileSync(info.outputPath('traffic.json'), JSON.stringify({ duration, traffic }));
      }
      await verifyQuote(1.14863);
      const elapsed = performance.now() - started;
      expect(elapsed).toBeGreaterThanOrEqual(duration);
      expect(await subscriptions()).toEqual(baseline);
      expect(mock.errors).toEqual([]);
      await info.attach('feed.json', {
        body: JSON.stringify({
          elapsed,
          baseline,
          ticks,
          samples,
          pollFailures: [...pollFailures],
        }),
        contentType: 'application/json',
      });
      if (sustained)
        expect(
          samples[0] < samples[1] && samples[1] < samples[2],
          'Monotonic retained heap growth',
        ).toBe(false);
      expect([...pollFailures], 'Mock poll failures during heap observation').toEqual([]);
    },
  );
}

// A separate attribution experiment. Its measurements never adjust chart samples.
for (const sustained of [false, true]) {
  test(
    'readability empty profiler control ' + (sustained ? 'for 30 minutes' : 'smoke'),
    async ({ page, baseURL }, info) => {
      const file = process.env['CHART_EMPTY_TRACE'];
      test.skip(
        !file || (sustained && process.env['CHART_SUSTAINED'] !== '1'),
        'Needs a rotating-run traffic.json',
      );
      const duration = sustained ? 30 * 60000 : 18000;
      test.setTimeout(duration + 90000);
      const { mock, driver, switchLayout, requests, quote } = await emptyControl(
        page,
        baseURL!,
        file!,
        duration,
      );
      const cdp = await page.context().newCDPSession(page);
      const collect = async () => {
        await cdp.send('HeapProfiler.collectGarbage');
        return cdp.send('Runtime.getHeapUsage');
      };
      await quote(1.14857);
      await page.waitForTimeout(2500);
      await switchLayout(true);
      await switchLayout(false);
      console.log(JSON.stringify({ warmup: await collect() }));
      const started = performance.now();
      await driver.evaluate((d) => d.start());
      const samples: number[] = [];
      let ticks = 0;
      const feed = setInterval(() => mock.pushQuote(1.14856 + ((++ticks % 7) - 3) * 0.00001), 1000);
      const until = async (ms: number) =>
        page.waitForTimeout(Math.max(0, started + ms - performance.now()));
      try {
        const cycles = sustained ? 30 : 3;
        const period = duration / cycles;
        for (let i = 0; i < cycles; i++) {
          await switchLayout(true);
          await until((i + 0.5) * period);
          await switchLayout(false);
          await until((i + 1) * period);
          if ((i + 1) % (cycles / 3) === 0) {
            const gcAt = new Date().toISOString();
            const usage = await collect();
            samples.push(usage.usedSize);
            console.log(
              JSON.stringify({
                elapsedMs: Math.round(performance.now() - started),
                cycles: i + 1,
                gcAt,
                ticks,
                heap: usage.usedSize,
                usage,
                dom: await cdp.send('Memory.getDOMCounters'),
                requests: requests(),
                replay: await driver.evaluate((d) => d.status()),
              }),
            );
            if (sustained)
              await snapshot(cdp, info.outputPath('heap-' + samples.length + '.heapsnapshot'));
          }
        }
      } finally {
        clearInterval(feed);
      }
      await quote(1.14863);
      expect(performance.now() - started).toBeGreaterThanOrEqual(duration);
      expect(mock.errors).toEqual([]);
      const status = await driver.evaluate((d) => d.status());
      await expect.poll(requests).toBe(status.total);
      expect(status.errors).toBe(0);
      if (sustained)
        expect(
          samples[0] < samples[1] && samples[1] < samples[2],
          'Monotonic retained heap growth on empty route',
        ).toBe(false);
    },
  );
}
