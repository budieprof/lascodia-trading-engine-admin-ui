import { type Locator, type Page, expect, test } from '@playwright/test';

import { signIn } from './support/console-session';
import { AREA, type Engine, mockEngine, sent } from './support/ri-engine';

/**
 * Tracker U2: the shared `app-confirm-dialog` never scrolled, so a tall confirmation (a long body, a reason field, a
 * typed word) pushed its Confirm button below the bottom of a short screen. The tall confirmation here is RI's "Post
 * this reopening event?" (body, reason, typed REOPEN) carrying a long engine refusal, on a 1280×720 screen, and the
 * same dialog at 200% zoom (640×400). The body must scroll while the title and both buttons stay on screen, and the
 * appModalA11y behaviour must hold: focus starts on Cancel, Tab stays inside, Escape closes, focus returns.
 *
 * Mocked engine only. `localhost:5081` on the dev laptop is an SSH tunnel to the LIVE engine: every engine call is
 * answered by the mocks, and a guard (the lowest-priority route) aborts any request that leaves the dev server.
 */

const REFUSAL =
  'The engine refused the event: ' +
  Array.from(
    { length: 14 },
    (_, i) =>
      `stop #${700 + i} depends on assumption:costs but its registered scope was sealed before the key was issued`,
  ).join('; ') +
  '.';

/** Aborts every request that is not for the dev server itself; returns what it stopped. */
async function guardNetwork(page: Page, baseURL: string): Promise<string[]> {
  const local = new URL(baseURL).origin;
  const stopped: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(`${local}/`) || url === local) return route.fallback();
    stopped.push(url);
    return route.abort('blockedbyclient');
  });
  return stopped;
}

async function openReopenConfirm(page: Page): Promise<Locator> {
  await page.goto(`${AREA}/stops`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('ri-stops-event-open').click();
  await page.getByTestId('ri-ev-key').fill('costs-2026-12');
  await page.getByTestId('ri-ev-subject').fill('assumption:costs');
  await page.getByTestId('ri-ev-touches').fill('question:41');
  await page.getByTestId('ri-ev-review').click();
  const dialog = page.getByRole('dialog', { name: 'Post this reopening event?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  return dialog;
}

/** The dialog lies inside the viewport, its title and both buttons fully on screen. */
async function expectFramed(page: Page, dialog: Locator): Promise<void> {
  const viewport = page.viewportSize()!;
  const box = (await dialog.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  await expect(dialog.getByRole('heading', { name: 'Post this reopening event?' })).toBeInViewport({
    ratio: 1,
  });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Post event' })).toBeInViewport({ ratio: 1 });
}

async function bodyOverflows(dialog: Locator): Promise<boolean> {
  return dialog
    .getByTestId('confirm-dialog-body')
    .evaluate((el) => el.scrollHeight > el.clientHeight + 1);
}

/** Everything engine-bound was answered by a mock: the guard never saw the engine origin. */
function expectNoEngineLeak(stopped: string[]): void {
  expect(stopped.filter((u) => u.startsWith('http://localhost:5081'))).toEqual([]);
}

test.describe('confirm dialog on a 720 px screen', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('a tall confirmation scrolls its body; Confirm stays visible and clickable', async ({
    page,
    baseURL,
  }) => {
    const stopped = await guardNetwork(page, baseURL!);
    await signIn(page);
    let posts = 0;
    const engine: Engine = await mockEngine(page, {
      // The first post is refused with a long reason (the dialog stays open and grows); the second goes through.
      extra: (c) =>
        c.method === 'POST' && c.path === '/stops/events' && posts++ === 0
          ? { json: { status: false, data: null, message: REFUSAL, responseCode: '-14' } }
          : undefined,
    });
    const dialog = await openReopenConfirm(page);
    await dialog.getByTestId('ri-ev-reason').fill('the cost assumption was revised');
    await dialog.getByTestId('typed-confirm').fill('REOPEN');
    await dialog.getByRole('button', { name: 'Post event' }).click();
    await expect(dialog.getByTestId('ri-ev-error')).toContainText('stop #713');

    // The confirmation is now taller than the screen: the body scrolls, the frame does not.
    expect(await bodyOverflows(dialog)).toBe(true);
    await expectFramed(page, dialog);
    const body = dialog.getByTestId('confirm-dialog-body');
    await expect(body).toHaveAttribute('tabindex', '0');
    await body.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await expect(dialog.getByTestId('ri-ev-error')).toBeInViewport();
    await expectFramed(page, dialog);

    // Tab never leaves the dialog.
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }

    const confirm = dialog.getByRole('button', { name: 'Post event' });
    await expect(confirm).toBeEnabled();
    await confirm.click(); // a real click: Playwright fails it if anything covers the button
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('ri-ev-notice')).toContainText('1 reopened');
    expect(sent(engine, 'POST', '/stops/events')).toHaveLength(2);
    expectNoEngineLeak(stopped);
  });

  test('Escape closes the tall confirmation and focus returns to its trigger', async ({
    page,
    baseURL,
  }) => {
    const stopped = await guardNetwork(page, baseURL!);
    await signIn(page);
    const engine = await mockEngine(page);
    const dialog = await openReopenConfirm(page);
    await expectFramed(page, dialog);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('ri-ev-review')).toBeFocused();
    expect(sent(engine, 'POST', '/stops/events')).toHaveLength(0);
    expectNoEngineLeak(stopped);
  });
});

test.describe('confirm dialog at 200% zoom', () => {
  test.use({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 });

  test('the body scrolls and Confirm is reachable without scrolling the page', async ({
    page,
    baseURL,
  }) => {
    const stopped = await guardNetwork(page, baseURL!);
    await signIn(page);
    const engine = await mockEngine(page);
    const dialog = await openReopenConfirm(page);
    expect(await bodyOverflows(dialog)).toBe(true);
    await expectFramed(page, dialog);
    // The fields further down are reached by scrolling the body.
    await dialog.getByTestId('ri-ev-reason').fill('the cost assumption was revised');
    await dialog.getByTestId('typed-confirm').fill('REOPEN');
    await expectFramed(page, dialog);
    await dialog.getByRole('button', { name: 'Post event' }).click();
    await expect(page.getByTestId('ri-ev-notice')).toContainText('1 reopened');
    expect(sent(engine, 'POST', '/stops/events')).toHaveLength(1);
    expectNoEngineLeak(stopped);
  });
});
