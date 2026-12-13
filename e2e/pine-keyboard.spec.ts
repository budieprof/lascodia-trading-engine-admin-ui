import { expect, test } from '@playwright/test';
import { signIn } from './support/console-session';

test('A09 keyboard-only settings survive 200 percent zoom on a local Pine draft', async ({
  page,
  baseURL,
}) => {
  const local = new URL(baseURL!);
  if (!['localhost', '127.0.0.1'].includes(local.hostname)) throw new Error('Local UI required');
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === local.origin ? route.continue() : route.abort(),
  );
  await signIn(page);
  await page.route('http://localhost:5081/**/strategy/4242*', (route) =>
    route.fulfill({
      json: {
        status: true,
        data: {
          id: 4242,
          name: 'Local draft',
          symbol: 'EURUSD',
          timeframe: 'H1',
          executionPolicy: 'Direct',
          status: 'Paused',
          strategyType: 'RuleBased',
          scriptSource: '//@version=6\nstrategy("Local")\nplot(typoo)',
        },
      },
    }),
  );
  await page.route('http://localhost:5081/**/scripting/compile*', (route) =>
    route.fulfill({
      json: {
        status: true,
        data: {
          success: false,
          diagnostics: [
            {
              severity: 'error',
              line: 3,
              column: 6,
              endLine: 3,
              endColumn: 11,
              code: 'PS0001',
              message: 'Unknown series.',
            },
          ],
        },
      },
    }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/strategies/4242/edit');
  const tabs = page.getByRole('tablist', { name: 'Script settings' });
  await expect(tabs).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => {
    document.documentElement.style.zoom = '200%';
  });
  const first = tabs.getByRole('tab').first();
  const last = tabs.getByRole('tab').last();
  await first.focus();
  await page.keyboard.press('End');
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Tab');
  const panel = page.locator('app-script-authoring [role=tabpanel]');
  await expect(panel).toBeFocused();
  await expect(panel).toHaveAccessibleName(/Properties/);
  await page.keyboard.press('Shift+Tab');
  await expect(last).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(first).toBeFocused();
  const problems = page.locator('app-script-authoring app-problems-panel');
  await expect(problems.getByRole('status')).toContainText(/1 error.*line 3, column 6/i);
  const problem = problems.getByRole('button', {
    name: /error.*line 3, column 6.*unknown series/i,
  });
  await problems.getByRole('button', { name: /Problems/ }).focus();
  await page.keyboard.press('Tab');
  await expect(problem).toBeFocused();
  await page.keyboard.press('Enter');
  const editor = page.locator('app-script-authoring .cm-content');
  await expect(editor).toBeFocused();
  await page.keyboard.type('Z');
  await expect(editor.locator('.cm-line').nth(2)).toHaveText('plot(Ztypoo)');
  expect(await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});
