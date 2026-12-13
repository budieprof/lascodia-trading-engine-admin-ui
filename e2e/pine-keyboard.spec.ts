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
          scriptSource: '//@version=6\nstrategy("Local")\nplot(close)',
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
  expect(await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});
