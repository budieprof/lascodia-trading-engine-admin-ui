import { expect, test, type Page } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';
import {
  DENSE_NOW,
  DENSE_SYMBOL,
} from '../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';

/**
 * The choice boxes of the price ladder and the order ticket show what is really used (account, idle time, zoom,
 * execution). A browser shows a select's first option when its value is set before the options exist.
 *
 * NETWORK GUARD. `localhost:5081` may be a tunnel to the LIVE engine. `chartDenseEngine` aborts everything that is not
 * a local static GET and mocks the engine origin; Chromium also runs behind a dead proxy (`playwright.chart.config.ts`).
 * No order is sent here: an order write fails the test.
 */

const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine/';
const ORDER_WRITES = /trade-signal\/(manual|venue-ticket)|order\/(oco|\d+)/;
const account = (id: number, accountName: string) => ({
  id,
  accountName,
  accountId: String(id),
  currency: 'USD',
  accountType: 'Demo',
  balance: 10000,
  equity: 10000,
  isActive: true,
  isPaper: false,
});
const FIRST = account(70, 'First desk');
const SECOND = account(71, 'Second desk');

const preview = (id: number) => ({
  canSubmit: true,
  refusedReason: null,
  mode: 'Live',
  account: { id, accountId: String(id), accountType: 'Demo', currency: 'USD' },
  symbol: DENSE_SYMBOL,
  direction: 'Buy',
  digits: 5,
  entry: 1.14862,
  entryAtMarket: true,
  rewardRisk: 2,
  // The ladder needs the ATR for its default stop, before it asks for the order.
  atr: { value: 0.002 },
  lots: 0.3,
  lotsAfterRiskCheck: 0.3,
  riskMoney: 96,
  gates: [],
  notes: [],
});

/** Every live account the mocked engine has, the account of the last order check, and order writes seen. */
async function openChart(page: Page, baseURL: string, accounts: (typeof FIRST)[]) {
  const seen = { accounts, checked: null as number | null, writes: [] as string[] };
  await chartDenseEngine(page, baseURL, { enabled: true });
  page.on('request', (r) => {
    if (r.method() !== 'GET' && ORDER_WRITES.test(r.url())) seen.writes.push(r.url());
  });
  await page.route(ENGINE + '**', (route) => {
    const req = route.request();
    const key = req.method() + ' ' + req.url().replace(ENGINE, '').split('?')[0];
    const ok = (data: unknown) =>
      route.fulfill({ json: { status: true, responseCode: '00', message: 'Successful', data } });
    switch (key) {
      case 'POST trading-account/list':
        return ok({
          data: seen.accounts,
          pager: {
            totalItemCount: seen.accounts.length,
            itemCountPerPage: 500,
            currentPage: 1,
          },
        });
      case 'GET ea/instances':
        return ok(
          seen.accounts.map((a) => ({ id: a.id, tradingAccountId: a.id, status: 'Active' })),
        );
      case `GET market-data/order-book/latest/${DENSE_SYMBOL}`:
        return ok({
          id: 1,
          symbol: DENSE_SYMBOL,
          bidPrice: 1.1486,
          askPrice: 1.14862,
          bidVolume: 1e6,
          askVolume: 1e6,
          spreadPoints: 2,
          levelsJson: null,
          instanceId: 'mock',
          capturedAt: new Date(DENSE_NOW).toISOString(),
        });
      case 'POST trade-signal/preview':
        seen.checked = Number((req.postDataJSON() as Record<string, unknown>)['tradingAccountId']);
        return ok(preview(seen.checked));
    }
    return route.fallback();
  });
  await page.goto('/chart-analysis');
  await expect(page.locator('app-chart-host .chart-host[tabindex="0"]').first()).toBeVisible({
    timeout: 30_000,
  });
  return seen;
}

/** What a person reads in the box (also printed, so a run on other code tells what it shows). */
async function shown(page: Page, box: string) {
  const text = await page
    .getByTestId(box)
    .evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.textContent?.trim() ?? '');
  console.log(`BOX ${box}: "${text}"`);
  return text;
}

test.describe('readability trading boxes', () => {
  test.use({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  test.setTimeout(150_000);

  test('the ladder: account, idle time and zoom, as opened and opened again', async ({
    page,
    baseURL,
  }) => {
    const seen = await openChart(page, baseURL!, [SECOND]);
    const open = async (idle: number) => {
      // The browser remembers an open ladder: after a reload it is there, and a click would close it.
      const button = page.getByTestId('ladder-button');
      await expect(button).toBeVisible();
      if (!(await button.evaluate((b) => b.classList.contains('active')))) await button.click();
      await page.getByTestId('ladder-live').check({ timeout: 30_000 });
      // A click on a price asks for the order; the dialog and the engine's check name the account really used.
      await expect(page.getByTestId('ladder-buy-mkt')).toBeEnabled();
      seen.checked = null;
      await page.getByTestId('ladder-buy-mkt').click();
      await expect(page.getByTestId('ladder-order-account')).toContainText('Second desk');
      await expect.poll(() => seen.checked).toBe(71);
      await page.keyboard.press('Escape');
      await expect.soft(page.getByTestId('ladder-arm')).toBeVisible();
      expect.soft(await shown(page, 'ladder-account')).toContain('Second desk');
      expect.soft(await shown(page, 'ladder-arm-idle')).toBe(`idle ${idle} min`);
      // One row is one point.
      await expect(page.getByTestId('bid-114855')).toBeVisible();
      await expect(page.getByTestId('bid-114854')).toBeVisible();
      expect.soft(await shown(page, 'ladder-zoom')).toBe('1');
    };
    await open(5);
    await page.getByTestId('ladder-zoom').selectOption('10');
    await expect(page.getByTestId('bid-11485')).toBeVisible();
    expect.soft(await shown(page, 'ladder-zoom')).toBe('10');
    await page.getByTestId('ladder-arm-idle').selectOption('10');
    // Opened again after a reload: the idle time is kept, the zoom starts at 1.
    await page.reload();
    await open(10);
    expect(seen.writes).toEqual([]);
  });

  test('the ticket: account and execution, opened again and when the account leaves', async ({
    page,
    baseURL,
  }) => {
    const seen = await openChart(page, baseURL!, [FIRST, SECOND]);
    await page.getByTestId('open-ticket').click();
    expect.soft(await shown(page, 'ticket-account')).toBe('Choose an account');
    await page.getByTestId('ticket-account').selectOption('71');
    await page.getByTestId('ticket-live').check();
    expect.soft(await shown(page, 'ticket-algo')).toBe('Direct');
    await page.getByTestId('ticket-algo').selectOption('TWAP');
    // Closed and opened again: the ticket keeps its account and execution.
    await page.getByTestId('open-ticket').click();
    await expect(page.getByTestId('order-ticket')).toHaveCount(0);
    seen.checked = null;
    await page.getByTestId('open-ticket').click();
    await expect.poll(() => seen.checked).toBe(71);
    // The window and slices belong to TWAP: it is what the ticket uses.
    await expect(page.getByTestId('ticket-algo-minutes')).toBeVisible();
    expect.soft(await shown(page, 'ticket-account')).toContain('Second desk');
    expect.soft(await shown(page, 'ticket-algo')).toBe('TWAP');
    // The account's EA stops (the list is read every 30 s): the box never names another account.
    seen.accounts = [FIRST];
    await expect(page.locator('[data-testid="ticket-account"] option[value="70"]')).toHaveCount(1);
    await expect
      .poll(() => page.getByTestId('ticket-account').locator('option').allTextContents(), {
        timeout: 60_000,
      })
      .not.toContainEqual(expect.stringContaining('Second desk'));
    expect.soft(await shown(page, 'ticket-account')).toBe('Account #71 (not in scope now)');
    await expect(page.getByTestId('ticket-submit')).toBeDisabled();
    expect(seen.writes).toEqual([]);
  });
});
