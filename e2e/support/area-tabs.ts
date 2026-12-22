import { type Page, expect } from '@playwright/test';

/**
 * Area tab rows are one compact line since the research kit v2 (`rk-tab-nav`): tabs that do not fit sit in a "More"
 * menu (still in the DOM, hidden until it opens). Reveals a tab the way a keyboard user does — focus More, press Enter —
 * so the focus ring heuristics match a real person's. A tab already in the row is left alone.
 */
export async function revealTab(page: Page, testId: string): Promise<void> {
  const tab = page.getByTestId(testId);
  await expect(tab).toBeAttached();
  if (await tab.isVisible()) return;
  const prefix = testId.slice(0, testId.indexOf('-tab-') + '-tab-'.length);
  const more = page.getByTestId(`${prefix}more`);
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(tab).toBeVisible();
}
