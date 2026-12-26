import { expect, test } from '@playwright/test';

import { signIn } from './support/console-session';

/**
 * A select shows the value in use, in a real browser (jsdom's own option handling is not proof). Before
 * `appSelectValue` this box opened on M1 while Apply sent H1. The engine is mocked: `signIn` answers every call to
 * localhost:5081 (a tunnel to the LIVE engine on the dev laptop) and refuses its sockets.
 */
const API = 'http://localhost:5081/api/v1/lascodia-trading-engine';

test('Apply Template sends the timeframe the box shows', async ({ page }) => {
  await signIn(page);
  await page.route(`${API}/strategy/templates`, (route) =>
    route.fulfill({
      json: {
        status: true,
        responseCode: '00',
        message: 'Successful',
        data: [
          { id: 5, name: 'First', strategyType: 'CompositeML' },
          { id: 7, name: 'Second', strategyType: 'CompositeML' },
        ],
      },
    }),
  );
  const sent: { timeframe: string; templateId: number }[] = [];
  await page.route(`${API}/strategy/templates/apply`, (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        status: true,
        responseCode: '00',
        message: 'Successful',
        data: { createdCount: 1, skippedCount: 0 },
      },
    });
  });

  await page.goto('/strategies', { waitUntil: 'commit' });
  const open = page.getByRole('button', { name: 'From Template' });
  const dialog = page.getByRole('dialog', { name: 'Apply Template' });
  // Required fields carry their "*" in the accessible name.
  const template = dialog.getByRole('combobox', { name: 'Template *', exact: true });
  const symbols = dialog.getByRole('textbox', { name: 'Symbols *', exact: true });
  const timeframe = dialog.getByRole('combobox', { name: 'Timeframe', exact: true });
  const apply = async () => {
    await template.selectOption('7');
    await symbols.fill('EURUSD');
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(dialog).toBeHidden();
  };

  await open.click({ timeout: 30_000 });
  await expect(timeframe).toHaveValue('H1');
  await apply();
  expect(sent.at(-1)).toMatchObject({ templateId: 7, timeframe: 'H1' });

  // Closing resets the form. M1 was the value nobody could pick: the box already showed it.
  await open.click();
  await expect(timeframe).toHaveValue('H1');
  await timeframe.selectOption('M1');
  await expect(timeframe).toHaveValue('M1');
  await apply();
  expect(sent.at(-1)).toMatchObject({ templateId: 7, timeframe: 'M1' });
});
