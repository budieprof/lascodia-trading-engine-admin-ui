import { expect, test } from '@playwright/test';

import { signInAs } from './support/console-session';

/**
 * Gaps round 2 (engine de9288c8e): the EA area opens on the read-only key `ea.read` (Operator, RiskManager;
 * `access.operator` implies it). Every EA write keeps `access.operator`, so an `ea.read`-only person sees the
 * fleet and its panels with a read-only line where the controls were. The engine is answered locally (404 for
 * every call, `support/console-session.ts`), so only the page chrome and the fleet bar are checked here; the
 * panels' read-only states are covered by their component specs.
 */
test.describe('EA instances for an ea.read-only person', () => {
  test('opens the page and the sidebar entry, with the fleet actions read-only', async ({
    page,
  }) => {
    await signInAs(page, { permissions: ['access.viewer', 'ea.read'], staff: false });
    await page.goto('/ea-instances');

    const nav = page.getByRole('complementary', { name: 'Primary navigation' });
    await expect(nav).toBeVisible({ timeout: 30_000 });
    await expect(nav.getByRole('link', { name: 'EA Instances' })).toBeVisible();
    await expect(page).toHaveURL(/\/ea-instances$/);

    const bar = page.locator('app-fleet-actions-bar');
    await expect(bar.getByTestId('ea-readonly-fleet-actions')).toContainText('access.operator');
    await expect(bar.locator('button.action')).toHaveCount(0);
    await expect(bar.getByText('Fleet actions')).toHaveCount(0);
  });

  test('keeps the fleet actions for an operator', async ({ page }) => {
    await signInAs(page, {
      permissions: ['access.viewer', 'ea.read', 'access.operator'],
      staff: false,
    });
    await page.goto('/ea-instances');
    const bar = page.locator('app-fleet-actions-bar');
    await expect(bar.getByText('Fleet actions')).toBeVisible({ timeout: 30_000 });
    await expect(bar.getByTestId('ea-readonly-fleet-actions')).toHaveCount(0);
  });
});
