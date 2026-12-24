import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
import { expect, test, type CDPSession } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';
import { instrumentChart } from './support/chart-matrix';

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });

// Diagnostics on the mock only. Keep the large snapshots out of reports and
// source control. Capture after measuring, never instead of the heap check.
async function snapshot(cdp: CDPSession, file: string) {
  const output = createWriteStream(file);
  const chunk = (event: { chunk: string }) => {
    output.write(event.chunk);
  };
  cdp.on('HeapProfiler.addHeapSnapshotChunk', chunk);
  try {
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  } finally {
    cdp.off('HeapProfiler.addHeapSnapshotChunk', chunk);
    output.end();
    await finished(output);
  }
}

for (const mode of ['smoke', 'sustained', 'control'] as const) {
  const sustained = mode !== 'smoke';
  const enabled = mode !== 'control';
  test(
    !enabled
      ? 'readability flag-off control feed for 30 minutes'
      : sustained
        ? 'readability sustained synthetic feed for 30 minutes'
        : 'readability synthetic feed and layout smoke',
    async ({ page, baseURL }, info) => {
      test.skip(
        sustained && process.env['CHART_SUSTAINED'] !== '1',
        'Run explicitly under the laptop lock',
      );
      test.skip(!enabled && process.env['CHART_CONTROL'] !== '1', 'Optional flag-off comparison');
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
        const { usedSize } = await cdp.send('Runtime.getHeapUsage');
        return usedSize;
      };
      const switchLayout = async (alternate: boolean) => {
        // A normal legacy viewport save can still be pending during the
        // back-to-back warmup. Finish it before changing the mock active ID.
        if (!enabled) await probe.evaluate(({ chartPage }) => chartPage.workspace.flush());
        const id = mock.nextLayout(alternate);
        await probe.evaluate(({ chartPage }) => chartPage.workspace.refreshIfNewer());
        await expect
          .poll(() => probe.evaluate(({ chartPage }) => chartPage.workspace.active().id))
          .toBe(id);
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
      await collect();
      const pollFailures = new Set<string>();
      page.on('response', (response) => {
        if (response.status() >= 400)
          pollFailures.add(response.status() + ' ' + new URL(response.url()).pathname);
      });
      const started = performance.now();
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
            const heap = await collect();
            samples.push(heap);
            console.log(
              JSON.stringify({
                elapsedMs: Math.round(performance.now() - started),
                enabled,
                cycles: i + 1,
                ticks,
                heap,
                dom: await cdp.send('Memory.getDOMCounters'),
                baseline,
                pollFailures: [...pollFailures],
              }),
            );
            if (sustained && process.env['CHART_HEAP_DIAGNOSTICS'] === '1')
              await snapshot(cdp, info.outputPath('heap-' + samples.length + '.heapsnapshot'));
          }
        }
      } finally {
        clearInterval(feed);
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
