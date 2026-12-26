import { expect, test, type Request } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';
import { instrumentChart } from './support/chart-matrix';

// HEAP track attribution control, never the CH-0 gate itself. It is the
// rotating flag-on case of chart-sustained.spec.ts with the same feed, layout
// schedule, checks, sample times, forced GC and heap reading. The difference:
// the layout switches and their checks run inside the page from one driver
// installed before the window, so Playwright makes no evaluate or poll call
// between samples. Only the quote feed (one socket frame per second through
// Playwright's WebSocket route) and the three samples cross CDP in the window.
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });

interface Driver {
  run(duration: number, cycles: number, sampleEvery: number): Promise<void>;
  switchLayout(alternate: boolean): Promise<void>;
  state: { done: number; failures: unknown[]; mismatches: unknown[]; timings: number[] };
}

for (const sustained of [false, true]) {
  test(
    'heap quiet harness rotating scripts flag on' + (sustained ? ' for 30 minutes' : ' smoke'),
    async ({ page, baseURL }) => {
      test.skip(sustained && process.env['CHART_SUSTAINED'] !== '1', 'Run explicitly under the laptop lock');
      // CHART_HEAP_MINUTES (multiple of 10, default 30) extends the run for
      // the plateau check. Samples stay at every 10 minutes, so the first
      // three are taken exactly as in the 30-minute run.
      const minutes = sustained ? Number(process.env['CHART_HEAP_MINUTES'] ?? 30) : 0.3;
      const duration = minutes * 60000;
      const cycles = sustained ? minutes : 3;
      const sampleEvery = sustained ? 10 : 1;
      test.setTimeout(duration + 120000);
      const pending = new Set<Request>();
      page.on('request', (r) => pending.add(r));
      page.on('requestfinished', (r) => pending.delete(r));
      page.on('requestfailed', (r) => pending.delete(r));
      const mock = await chartDenseEngine(page, baseURL!, { enabled: true, syntheticFeed: true });
      // Local control routes for the page-side driver. Registered last, so
      // they take precedence over the mock's catch-all. GET only, same origin.
      await page.route((url) => url.pathname === '/__heap/next', (route) => {
        const url = new URL(route.request().url());
        const id = mock.nextLayout(
          url.searchParams.get('alt') === '1',
          Number(url.searchParams.get('first')),
          url.searchParams.get('res') as '15' | '60',
        );
        return route.fulfill({ json: { id } });
      });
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
      const samples: number[] = [];
      let started = 0;
      let ticks = 0;
      await page.route((url) => url.pathname === '/__heap/sample', async (route) => {
        // The page waits on this response, so nothing in it runs meanwhile.
        const report = JSON.parse(new URL(route.request().url()).searchParams.get('report')!);
        const gcAt = new Date().toISOString();
        const { heap, usage, pending: open } = await collect();
        samples.push(heap);
        console.log(
          JSON.stringify({
            elapsedMs: Math.round(performance.now() - started),
            enabled: true,
            quiet: true,
            gcAt,
            ticks,
            heap,
            usage,
            pending: open.filter((p) => !p.endsWith('/__heap/sample')),
            dom: await cdp.send('Memory.getDOMCounters'),
            ...report,
          }),
        );
        return route.fulfill({ json: {} });
      });
      let finished!: () => void;
      const done = new Promise<void>((resolve) => (finished = resolve));
      await page.route((url) => url.pathname === '/__heap/done', (route) => {
        finished();
        return route.fulfill({ json: {} });
      });
      await page.goto('/chart-analysis');
      await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD', {
        timeout: 20000,
      });
      await expect.poll(() => mock.requests).toContain('GET paper-trading/executions/chart');
      const probe = await instrumentChart(page);
      const verifyQuote = async (bid: number) => {
        await expect.poll(() => mock.pushQuote(bid)).toBe(true);
        await expect
          .poll(() => probe.evaluate(({ chartPage }) => chartPage.liveQuote()?.bid))
          .toBe(bid);
      };
      await verifyQuote(1.14857);
      await page.waitForTimeout(2500);
      // One install. The driver repeats the sustained spec's switchLayout
      // checks for the rotating enabled case and its subscription comparison.
      await probe.evaluate(({ chartPage, host }) => {
        const subs = () =>
          JSON.stringify({
            observers: chartPage.realtime.messages.observers.length,
            symbols: [...chartPage.subscribedSymbols].sort(),
            rooms: [...chartPage.realtime.standing.keys()].sort(),
            jobs: [...chartPage.scheduler.jobs.keys()].sort(),
          });
        const baseline = subs();
        const state = {
          next: 103,
          done: 0,
          failures: [] as unknown[],
          mismatches: [] as unknown[],
          timings: [] as number[],
        };
        const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const view = () => ({
          id: chartPage.workspace.active().id,
          resolution: chartPage.resolution(),
          bars: chartPage.barsFor()?.resolution,
          runs: chartPage
            .scriptRuns()
            .map((r) => r.item.key + '/' + r.resolution)
            .sort(),
          forming: [...chartPage.engine.formingByKey.keys()].sort(),
          layers: host.scriptLayers.list().length,
          fit: host.displayData()?.fit,
          records: host.displayData()?.records.size,
        });
        const switchLayout = async (alternate: boolean) => {
          const resolution = alternate ? '15' : '60';
          const first = state.next;
          state.next += 2;
          const t0 = performance.now();
          const answer = await fetch(
            '/__heap/next?alt=' + (alternate ? 1 : 0) + '&first=' + first + '&res=' + resolution,
          );
          const { id } = (await answer.json()) as { id: number };
          await chartPage.workspace.refreshIfNewer();
          const keys = ['mine:' + first, 'mine:' + (first + 1)];
          const want = JSON.stringify({
            id,
            resolution,
            bars: resolution,
            runs: keys.map((key) => key + '/' + resolution),
            forming: keys,
            layers: 2,
            fit: alternate ? 'orders' : 'candles',
            records: 120,
          });
          let ok = false;
          for (let i = 0; i < 300 && !ok; i++) {
            ok = JSON.stringify(view()) === want;
            if (!ok) await sleep(100);
          }
          if (ok) state.done++;
          else state.failures.push({ first, want, got: view() });
          state.timings.push(Math.round(performance.now() - t0));
        };
        const resources = () => ({
          panes: host.chart.panes().length,
          scripts: host.scriptLayers.list().length,
          forming: chartPage.engine.formingByKey.size,
          repaints: chartPage.engine.scriptRepaints().size,
          warm: chartPage.engine.warmSessions.all().length,
          resyncs: chartPage.engine.resyncing.size,
          observers: chartPage.realtime.messages.observers.length,
        });
        const run = async (duration: number, cycles: number, sampleEvery: number) => {
          const started = performance.now();
          const until = (ms: number) => sleep(Math.max(0, started + ms - performance.now()));
          const period = duration / cycles;
          for (let i = 0; i < cycles; i++) {
            await switchLayout(true);
            await until((i + 0.5) * period);
            await switchLayout(false);
            await until((i + 1) * period);
            if (subs() !== baseline) state.mismatches.push({ cycle: i + 1, got: subs() });
            if ((i + 1) % sampleEvery === 0) {
              const report = {
                cycles: i + 1,
                lastKey: state.next - 1,
                switches: state.done,
                failures: state.failures.length,
                mismatches: state.mismatches.length,
                resources: resources(),
              };
              await fetch('/__heap/sample?report=' + encodeURIComponent(JSON.stringify(report)));
            }
          }
          await fetch('/__heap/done');
        };
        (window as unknown as { __heapDriver: unknown }).__heapDriver = {
          run,
          switchLayout,
          state,
          baseline,
        };
      });
      const driver = await page.evaluateHandle(
        () => (window as unknown as { __heapDriver: Driver }).__heapDriver,
      );
      // Warm-up switches, as in the sustained spec, then the warm-up reading.
      await driver.evaluate((d) => d.switchLayout(true));
      await driver.evaluate((d) => d.switchLayout(false));
      console.log(JSON.stringify({ warmup: await collect() }));
      const pollFailures = new Set<string>();
      page.on('response', (response) => {
        if (response.status() >= 400)
          pollFailures.add(response.status() + ' ' + new URL(response.url()).pathname);
      });
      started = performance.now();
      const feed = setInterval(() => mock.pushQuote(1.14856 + ((++ticks % 7) - 3) * 0.00001), 1000);
      try {
        // Not awaited inside the page call: the window has no open evaluate.
        await driver.evaluate((d, args) => void d.run(args.duration, args.cycles, args.sampleEvery), {
          duration,
          cycles,
          sampleEvery,
        });
        await done;
      } finally {
        clearInterval(feed);
      }
      const elapsed = performance.now() - started;
      const state = await driver.evaluate((d) => d.state);
      console.log(JSON.stringify({ quietDriver: state, ticks, elapsed }));
      await verifyQuote(1.14863);
      expect(elapsed).toBeGreaterThanOrEqual(duration);
      expect(state.failures).toEqual([]);
      expect(state.mismatches).toEqual([]);
      expect(state.done).toBe(2 + 2 * cycles);
      expect(mock.errors).toEqual([]);
      expect(samples).toHaveLength(cycles / sampleEvery);
      // The CH-0 bar on the 10, 20 and 30 minute samples; later samples are
      // reported for the plateau check only.
      if (sustained)
        expect(
          samples[0] < samples[1] && samples[1] < samples[2],
          'Monotonic retained heap growth',
        ).toBe(false);
      expect([...pollFailures], 'Mock poll failures during heap observation').toEqual([]);
    },
  );
}
