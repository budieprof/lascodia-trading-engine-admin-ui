import { defineConfig, devices } from '@playwright/test';

/**
 * Research UI rework screenshot driver (docs/design/research-ui-kit.md). Renders pages of the Research Studio, Research
 * Intelligence, Portfolio Intelligence and SMX areas against the e2e MOCKED engines (nothing reaches a real engine —
 * see `ux-shots.spec.ts`), in both themes at 1440 px and at 720 px (the 200 % zoom proxy).
 *
 *   npx ng serve --port 4210 &                       # a dev server of this worktree
 *   UX_OUT=/path/to/before /tmp/lascodia-heavy.sh \
 *     npx playwright test -c tools/visual-review/ux-shots/playwright.config.ts
 *
 * `UX_ONLY=pilot` limits it to the three pilots; `UX_ONLY=<name>` to one shot.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /ux-shots\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: 'list',
  use: {
    baseURL: process.env['UX_BASE'] ?? 'http://localhost:4210',
    trace: 'off',
    screenshot: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { args: ['--font-render-hinting=none', '--disable-lcd-text'] },
      },
    },
  ],
});
