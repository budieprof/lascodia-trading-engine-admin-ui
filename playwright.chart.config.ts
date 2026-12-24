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
    'a11y.spec.ts',
    'chart-dense.visual.spec.ts',
  ],
  grep: /R0|dense chart|readability/,
  use: { ...config.use, baseURL, serviceWorkers: 'block' },
  projects: config.projects?.map((project) => ({
    ...project,
    use: {
      ...project.use,
      launchOptions: {
        ...project.use?.launchOptions,
        args: [
          ...(project.use?.launchOptions?.args ?? []),
          // Full tiles keep the toolbar's antialiased SVG strokes independent
          // of which regions the compositor invalidated during chart startup.
          ...(process.platform === 'linux' && process.env['CHART_VISUAL']
            ? ['--disable-partial-raster']
            : []),
          '--proxy-server=http://127.0.0.1:9',
          '--proxy-bypass-list=<-loopback>;' + address,
        ],
      },
    },
  })),
  webServer: {
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240_000,
    command: process.env['CHART_VISUAL']
      ? 'node e2e/support/chart-static.cjs'
      : 'node_modules/.bin/ng serve --host 127.0.0.1 --port 4372 --no-hmr --no-live-reload',
  },
});
