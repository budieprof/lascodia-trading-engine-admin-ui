import { defineConfig } from '@playwright/test';
import config from './playwright.config';

// HEAP track (CH-0.sustained). Same isolation as playwright.chart.config.ts on
// a private port. Only the static test build on 127.0.0.1:4390 is reachable;
// chartDenseEngine answers every engine route and socket in Playwright.
// CHART_HEAP_GCTRACE=1 adds V8 tracing flags for attribution only. They print
// GC space statistics and tier-up events and do not change the gate.
const address = '127.0.0.1:4390';
const baseURL = 'http://' + address;
// CHART_HEAP_V8LOG=<absolute path without spaces> adds V8's code-creation log
// so --trace-opt SharedFunctionInfo addresses map to function source
// positions. Diagnostic only, like the trace flags.
const v8log = process.env['CHART_HEAP_V8LOG'];
const jsFlags = [
  ...(process.env['CHART_HEAP_GCTRACE'] === '1'
    ? ['--trace-gc --trace-gc-verbose --trace-gc-ignore-scavenger --trace-opt --trace-deopt']
    : []),
  // Space statistics only: no per-compile lines (for multi-hour soaks).
  ...(process.env['CHART_HEAP_GCTRACE'] === 'spaces'
    ? ['--trace-gc --trace-gc-verbose --trace-gc-ignore-scavenger']
    : []),
  ...(v8log ? ['--log-code --no-logfile-per-isolate --logfile=' + v8log] : []),
];
const trace = jsFlags.length ? ['--js-flags=' + jsFlags.join(' ')] : [];
export default defineConfig({
  ...config,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  testMatch: ['chart-sustained.spec.ts', 'chart-heap-*.spec.ts'],
  grep: /readability|heap quiet/,
  use: { ...config.use, baseURL, serviceWorkers: 'block' },
  projects: config.projects?.map((project) => ({
    ...project,
    use: {
      ...project.use,
      launchOptions: {
        ...project.use?.launchOptions,
        args: [
          ...(project.use?.launchOptions?.args ?? []),
          '--proxy-server=http://127.0.0.1:9',
          '--proxy-bypass-list=<-loopback>;' + address,
          ...trace,
        ],
      },
    },
  })),
  webServer: {
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240_000,
    command: 'node e2e/support/chart-heap-static.cjs',
  },
});
