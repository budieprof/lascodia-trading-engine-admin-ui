import { defineConfig } from '@playwright/test';
import config from './playwright.config';

// The configured engine origin may be a live tunnel even on a developer laptop.
// Permit only the isolated static server. Mock routes handle both HTTP and WS.
const address = '127.0.0.1:4372';
const baseURL = 'http://' + address;
export default defineConfig({
  ...config,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  testMatch: [
    'chart-dense.spec.ts',
    'chart-matrix.spec.ts',
    'chart-sustained.spec.ts',
    'order-safety.spec.ts',
    'chart-exit-replay.spec.ts',
    'chart-live-order-editing.spec.ts',
    'ladder-live-edit-safety.spec.ts',
    'ladder-new-order-holds.spec.ts',
    'chart-link-trade-guard.spec.ts',
    'trading-boxes.spec.ts',
    'chart-rows-stay.spec.ts',
    'a11y.spec.ts',
    'chart-dense.visual.spec.ts',
    'chart-lab-*.spec.ts',
  ],
  grep: /R0|dense chart|readability|chart-lab/,
  use: { ...config.use, baseURL, serviceWorkers: 'block' },
  projects: config.projects?.flatMap((project) => {
    const launch = (name: string | undefined, args: string[], grep?: RegExp) => ({
      ...project,
      name,
      ...(grep ? { grep } : {}),
      use: {
        ...project.use,
        launchOptions: {
          ...project.use?.launchOptions,
          args: [
            ...(project.use?.launchOptions?.args ?? []),
            ...args,
            '--proxy-server=http://127.0.0.1:9',
            '--proxy-bypass-list=<-loopback>;' + address,
          ],
        },
      },
    });
    if (process.platform !== 'linux' || !process.env['CHART_VISUAL'])
      return [launch(project.name, [])];
    // Finish the compositor's work before capturing the Linux chart. Otherwise the same SVG toolbar can retain
    // partial paint edges.
    const settled = '--run-all-compositor-stages-before-draw';
    return [
      // A late repaint (Undo becoming enabled) redraws only part of a tile, and now and then leaves the edges of the
      // icons beside it a level or two off. Whole tiles are drawn at once.
      launch(
        project.name + '-flag-on',
        [settled, '--disable-partial-raster'],
        /Linux baseline \S+-on\b/,
      ),
      // Its picture was recorded with partial raster and differs from whole tiles by five pixels.
      launch(project.name + '-flag-off', [settled], /Linux baseline \S+-off\b/),
    ];
  }),
  webServer: {
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240_000,
    command: process.env['CHART_VISUAL']
      ? 'node e2e/support/chart-static.cjs'
      : 'node_modules/.bin/ng serve --host 127.0.0.1 --port 4372 --no-hmr --no-live-reload',
  },
});
