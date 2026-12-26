import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';
import {
  DENSE_NOW,
  DENSE_SYMBOL,
} from '../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';

/**
 * Moving and cancelling from the price ladder (switch `ladder-live-edit-safety`).
 *
 * NETWORK GUARD. `localhost:5081` may be a tunnel to the LIVE engine. `chartDenseEngine` aborts everything that is not
 * a local static GET and mocks the engine origin; Chromium also runs behind a dead proxy (`playwright.chart.config.ts`).
 * Every non-GET is recorded, and one that is not a read-POST or a mocked order route fails the test.
 */

const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine/';
const BID = 1.1486;
const ASK = 1.14862;
const ORDER = {
  id: 601,
  tradingAccountId: 71,
  symbol: DENSE_SYMBOL,
  side: 'Buy',
  executionType: 'Limit',
  status: 'Submitted',
  lots: 0.2,
  price: 1.1485,
  stopLoss: 1.1455,
  takeProfit: 1.1545,
  tradeSignalId: null,
  createdAt: new Date(DENSE_NOW).toISOString(),
};
const PREVIEW = 'POST order/601/move-preview';
const MOVE = 'POST order/601/move-entry';
const CANCEL = 'POST order/601/cancel';
const READ_POSTS =
  /^POST ((position|order|strategy|trading-account|currency-pair)\/list|scripting\/run)$/;

interface Options {
  on: boolean;
  type: 'Demo' | 'Real';
  listed: boolean;
  quote?: boolean;
  onWrite?: 'ok' | 'drop';
}

async function openLadder(page: Page, baseURL: string, o: Options) {
  await chartDenseEngine(page, baseURL, { enabled: true });
  const writes: { key: string; body: unknown }[] = [];
  const stray: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'GET') return;
    const key = r.method() + ' ' + r.url().replace(ENGINE, '').split('?')[0];
    // The socket ticket is the market-data hub reconnecting (its socket is closed by the mock).
    if (READ_POSTS.test(key) || key === 'POST http://localhost:5081/bff/ws-ticket') return;
    if ([PREVIEW, MOVE, CANCEL].includes(key)) writes.push({ key, body: r.postDataJSON() });
    else stray.push(key);
  });
  await page.route('**/config.json', (route) =>
    route.fulfill({
      json: {
        apiBaseUrl: 'http://localhost:5081',
        featureFlags: {
          bffAuth: true,
          'chart-readability': { enabled: true },
          'ladder-live-edit-safety': { enabled: o.on },
          'chart-live-order-editing': {
            enabled: true,
            accounts: o.listed && o.type === 'Demo' ? [71] : [72],
            realAccounts: o.listed && o.type === 'Real' ? [71] : [73],
          },
        },
      },
    }),
  );
  await page.route(ENGINE + '**', (route) => {
    const req = route.request();
    const key = req.method() + ' ' + req.url().replace(ENGINE, '').split('?')[0];
    const ok = (data: unknown) =>
      route.fulfill({ json: { status: true, responseCode: '00', message: 'Successful', data } });
    const page1 = (row: unknown) =>
      ok({ data: [row], pager: { totalItemCount: 1, itemCountPerPage: 500, currentPage: 1 } });
    switch (key) {
      case 'POST trading-account/list':
        return page1({
          id: 71,
          accountName: 'Fixture account',
          accountId: '71',
          currency: 'USD',
          accountType: o.type,
          balance: 10000,
          equity: 10000,
          isActive: true,
          isPaper: false,
        });
      case 'POST currency-pair/list':
        return page1({
          id: 1,
          symbol: DENSE_SYMBOL,
          baseCurrency: 'EUR',
          quoteCurrency: 'USD',
          decimalPlaces: 5,
          contractSize: 100000,
          minLotSize: 0.01,
          maxLotSize: 100,
          lotStep: 0.01,
          isActive: true,
          assetClass: 'FxMajor',
        });
      case `GET market-data/order-book/latest/${DENSE_SYMBOL}`:
        return ok({
          id: 1,
          symbol: DENSE_SYMBOL,
          bidPrice: BID,
          askPrice: ASK,
          bidVolume: 1e6,
          askVolume: 1e6,
          spreadPoints: 2,
          levelsJson: null,
          instanceId: 'mock',
          capturedAt: new Date(DENSE_NOW).toISOString(),
        });
      case 'GET chart-panels/account-strip':
        return ok({
          tradingAccountIds: [71],
          ordersOnSymbol: [ORDER],
          signalsOnSymbol: [],
          positionsOnSymbol: [],
          paperTradesOnSymbol: [],
        });
      case 'GET position/command-status':
        return ok({ acknowledged: false, succeeded: null, result: null });
      case PREVIEW: {
        const b = req.postDataJSON() as { price: number; stopLoss: number; takeProfit: number };
        return ok({
          orderId: 601,
          accountType: o.type,
          currency: 'USD',
          lots: 0.2,
          currentPrice: ORDER.price,
          currentStop: ORDER.stopLoss,
          currentTarget: ORDER.takeProfit,
          newPrice: b.price,
          newStop: b.stopLoss,
          newTarget: b.takeProfit,
          pipSize: 0.0001,
          pipValuePerLot: 10,
          riskAtStop: 60,
          rewardAtTarget: 120,
          stopDistancePips: 30,
          stopDistanceAtr: 1.5,
          gates: [],
          canApply: true,
          refusedReason: null,
        });
      }
      case MOVE:
      case CANCEL:
        return o.onWrite === 'drop' ? route.abort('connectionreset') : ok('Cancelling');
    }
    return route.fallback();
  });
  const quote =
    JSON.stringify({
      type: 1,
      target: 'priceUpdated',
      arguments: [
        { symbol: DENSE_SYMBOL, bid: BID, ask: ASK, timeUtc: DENSE_NOW, serverUtc: DENSE_NOW },
      ],
    }) + '\x1e';
  await page.routeWebSocket(/^ws:\/\/localhost:5081\/api\/hubs\/trading/, (ws) => {
    let timer: ReturnType<typeof setInterval> | undefined;
    ws.onMessage((message) => {
      for (const frame of String(message).split('\x1e').filter(Boolean)) {
        const m = JSON.parse(frame) as { protocol?: string; invocationId?: string };
        if (m.protocol) {
          ws.send('{}\x1e');
          if (o.quote !== false) timer = setInterval(() => ws.send(quote), 1000);
        } else if (m.invocationId)
          ws.send(JSON.stringify({ type: 3, invocationId: m.invocationId }) + '\x1e');
      }
    });
    ws.onClose(() => clearInterval(timer));
  });
  await page.goto('/chart-analysis');
  await page.getByTestId('ladder-button').click();
  const chip = page.locator('app-ladder-panel .chip');
  await expect(chip).toHaveCount(1, { timeout: 30_000 });
  // Two pushed quotes.
  await page.waitForTimeout(2300);
  stray.length = 0;
  return { writes, stray, chip, keys: () => writes.map((w) => w.key) };
}

/** Drags the order's chip five rows down (1.14850 → 1.14845). */
async function dragChip(page: Page) {
  const chip = page.locator('app-ladder-panel .chip');
  await chip.scrollIntoViewIfNeeded();
  const from = (await chip.boundingBox())!;
  const to = (await page.locator('app-ladder-panel [data-index="114845"]').boundingBox())!;
  await page.mouse.move(from.x + 4, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
}

test.describe('readability ladder live edit safety', () => {
  test.use({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });

  test('switch off: a move and a cancel work as before on an unlisted real account', async ({
    page,
    baseURL,
  }) => {
    const l = await openLadder(page, baseURL!, { on: false, type: 'Real', listed: false });
    await dragChip(page);
    await expect(page.getByTestId('ladder-dialog')).toContainText('(stop and target move with it)');
    await expect(page.getByTestId('ladder-edit')).toHaveCount(0);
    await expect(page.getByTestId('ladder-confirm')).toHaveText(/Move the order/);
    await page.getByTestId('ladder-confirm').click();
    await expect(page.getByTestId('ladder-dialog')).toHaveCount(0);
    await l.chip.locator('.x').click();
    await expect(page.getByTestId('ladder-cancel-account')).toHaveCount(0);
    await page.getByTestId('ladder-confirm').click();
    await expect(page.getByTestId('ladder-dialog')).toHaveCount(0);
    expect(l.keys()).toEqual([PREVIEW, MOVE, CANCEL]);
    await expect(page.getByTestId('ladder-records')).toHaveCount(0);
    expect(l.stray).toEqual([]);
  });

  test('switch on, listed real account: old and new values, the marker, one send on a double click', async ({
    page,
    baseURL,
  }, testInfo) => {
    const l = await openLadder(page, baseURL!, { on: true, type: 'Real', listed: true });
    await dragChip(page);
    await expect(page.getByTestId('ladder-edit-entry')).toContainText('1.14850');
    await expect(page.getByTestId('ladder-edit-entry')).toContainText('1.14845');
    await expect(page.getByTestId('ladder-real-marker')).toHaveText('REAL ACCOUNT');
    await expect(page.getByTestId('ladder-edit-checked')).toBeVisible();
    const apply = page.getByTestId('ladder-confirm');
    await expect(apply).toHaveText(/Apply to real account/);
    await page.screenshot({ path: testInfo.outputPath('move-real.png') });
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="ladder-edit"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations.map((v) => [v.id, v.nodes.map((n) => n.failureSummary)])).toEqual([]);
    expect(l.keys()).toEqual([PREVIEW]);
    await apply.evaluate((b: HTMLButtonElement) => {
      b.click();
      b.click();
    });
    await expect(page.getByTestId('ladder-records')).toContainText('waiting for the EA');
    expect(l.keys()).toEqual([PREVIEW, MOVE]);
    expect(l.writes[1].body).toMatchObject({
      price: 1.14845,
      stopLoss: 1.14545,
      takeProfit: 1.15445,
    });
    await dragChip(page);
    await expect(page.getByTestId('ladder-hint')).toContainText('still waiting');
    expect(l.keys()).toEqual([PREVIEW, MOVE]);
    expect(l.stray).toEqual([]);
  });

  test('switch on, unlisted real account without a quote: no move, but the cancel goes and an unanswered one says unknown', async ({
    page,
    baseURL,
  }, testInfo) => {
    const l = await openLadder(page, baseURL!, {
      on: true,
      type: 'Real',
      listed: false,
      quote: false,
      onWrite: 'drop',
    });
    await dragChip(page);
    await expect(page.getByTestId('ladder-edit-problems')).toContainText('not enabled');
    await expect(page.getByTestId('ladder-edit-problems')).toContainText('no live quote');
    await expect(page.getByTestId('ladder-confirm')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('ladder-dialog')).toHaveCount(0);
    expect(l.keys()).toEqual([]);
    await l.chip.locator('.x').click();
    await expect(page.getByTestId('ladder-cancel-account')).toContainText('(#71) · Real');
    await expect(page.getByTestId('ladder-real-marker')).toBeVisible();
    await page.getByTestId('ladder-confirm').click();
    await expect(page.getByTestId('ladder-records')).toContainText('Outcome unknown');
    // Pinned: the operator must not have to scroll the panel to learn it.
    await expect(page.getByTestId('ladder-records')).toBeInViewport({ ratio: 0.99 });
    await page.screenshot({ path: testInfo.outputPath('cancel-unknown.png') });
    expect(l.keys()).toEqual([CANCEL]);
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="ladder-records"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(axe.violations.map((v) => [v.id, v.nodes.map((n) => n.failureSummary)])).toEqual([]);
    expect(l.stray).toEqual([]);
  });
});
