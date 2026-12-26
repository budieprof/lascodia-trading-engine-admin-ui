import { expect, test, type Page } from '@playwright/test';
import { observeChartLabels } from '../tools/visual-review/chart-dense-measure';
import { paintedLabels, type PaintedLabel } from './support/chart-readability';
import { chartDenseEngine } from './support/chart-dense-engine';
import {
  DENSE_EXTERNAL,
  DENSE_NOW,
  DENSE_POSITION,
  DENSE_SYMBOL,
} from '../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';

/**
 * P1-E live order editing (switch `chart-live-order-editing`) on the readable dense chart.
 *
 * NETWORK GUARD. `localhost:5081` may be a tunnel to the LIVE engine. `chartDenseEngine` aborts every request that is
 * not a local static GET and answers the engine origin from mocks; this file adds its own answers for the trading
 * routes and records every non-GET. Chromium also runs behind a dead proxy (`playwright.chart.config.ts`). A write that
 * is not one of the mocked modify routes fails the test.
 */

const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine/';
const BID = 1.1486;
const MOCKED_WRITES = new Set([
  `POST position/${DENSE_POSITION.id}/change-preview`,
  `POST position/${DENSE_POSITION.id}/modify-sl-tp`,
]);
/**
 * The read-POSTs of plan NFR-CH01, and the chart scripts' re-run (`scripting/run`, mocked by the dense engine), which the
 * pushed quote triggers on the forming bar: the only other non-GETs allowed while editing.
 */
const READ_POSTS = /^POST ((position|order|strategy|trading-account)\/list|scripting\/run)$/;

async function openTradingChart(
  page: Page,
  baseURL: string,
  liveEditing: boolean,
  real = false,
) {
  const mock = await chartDenseEngine(page, baseURL, { enabled: true });
  const nonGets: string[] = [];
  const writes: { key: string; body: unknown }[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET') nonGets.push(r.method() + ' ' + r.url());
  });
  // Registered after the dense engine, so these win for the paths they answer and fall back otherwise.
  await page.route('**/config.json', (route) =>
    route.fulfill({
      json: {
        apiBaseUrl: 'http://localhost:5081',
        featureFlags: {
          bffAuth: true,
          'chart-readability': { enabled: true },
          'chart-live-order-editing': real
            ? { enabled: liveEditing, accounts: [], realAccounts: [71] }
            : { enabled: liveEditing, accounts: [71] },
        },
      },
    }),
  );
  await page.route(ENGINE + '**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api\/v1\/lascodia-trading-engine\//, '');
    const key = req.method() + ' ' + path;
    const ok = (data: unknown) => route.fulfill({ json: { status: true, responseCode: '00', data } });
    // A mocked REAL account (owner decision 2026-12-26): the account list says Real for the fixture account 71.
    if (real && key === 'POST trading-account/list')
      return ok({
        data: [
          {
            id: 71,
            accountName: 'Fixture account',
            accountId: '71',
            currency: 'USD',
            accountType: 'Real',
            brokerServer: 'Mock',
            balance: 10000,
            equity: 10003.3,
            isActive: true,
            isPaper: false,
            lastSyncedAt: new Date(DENSE_NOW).toISOString(),
            externalExposure: DENSE_EXTERNAL,
          },
        ],
        pager: { totalItemCount: 1, itemCountPerPage: 500, currentPage: 1 },
        totalRecords: 1,
        currentPage: 1,
        totalPages: 1,
        itemCountPerPage: 500,
      });
    if (key === 'POST currency-pair/list')
      return ok({
        data: [
          {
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
          },
        ],
        pager: { totalItemCount: 1, itemCountPerPage: 500, currentPage: 1 },
      });
    if (MOCKED_WRITES.has(key)) {
      writes.push({ key, body: req.postDataJSON() });
      if (key.endsWith('change-preview')) {
        const body = req.postDataJSON() as { stopLoss?: number };
        return ok({
          positionId: DENSE_POSITION.id,
          tradingAccountId: 71,
          accountId: '71',
          accountName: 'Fixture account',
          accountType: real ? 'Real' : 'Demo',
          currency: 'USD',
          symbol: DENSE_SYMBOL,
          isLong: true,
          openLots: DENSE_POSITION.openLots,
          entry: DENSE_POSITION.averageEntryPrice,
          initialStop: DENSE_POSITION.stopLoss,
          currentStop: DENSE_POSITION.stopLoss,
          currentTarget: DENSE_POSITION.takeProfit,
          triggerPrice: BID,
          pipSize: 0.0001,
          pipValuePerLot: 10,
          atr: null,
          newStop: body.stopLoss ?? null,
          stopDistancePips: 10,
          stopDistanceAtr: 1,
          pnlAtNewStop: -20,
          rAtNewStop: -0.4,
          newTarget: null,
          pnlAtNewTarget: null,
          rAtNewTarget: null,
          closeLots: null,
          closePnl: null,
          gates: [],
          canApply: true,
          refusedReason: null,
        });
      }
      // The mocked broker refuses: the chart must show it and keep nothing optimistic.
      return route.fulfill({
        json: { status: false, responseCode: '-11', message: 'Mock refusal: no EA', data: null },
      });
    }
    return route.fallback();
  });
  // The trading hub: handshake, then the quote on every message and every second (the page subscribes to the symbol
  // after it loads), so the side checks have a market. The socket has no upstream connection.
  const sockets: { send(m: string): void }[] = [];
  const quote =
    JSON.stringify({
      type: 1,
      target: 'priceUpdated',
      arguments: [
        { symbol: DENSE_SYMBOL, bid: BID, ask: BID + 0.00012, timeUtc: DENSE_NOW, serverUtc: DENSE_NOW },
      ],
    }) + '\x1e';
  const timer = setInterval(() => sockets.forEach((ws) => ws.send(quote)), 1000);
  page.on('close', () => clearInterval(timer));
  await page.routeWebSocket(/^ws:\/\/localhost:5081\/api\/hubs\/trading/, (ws) => {
    ws.onMessage((message) => {
      for (const frame of String(message).split('\x1e').filter(Boolean)) {
        const parsed = JSON.parse(frame) as { protocol?: string; invocationId?: string };
        if (parsed.protocol) {
          ws.send('{}\x1e');
          sockets.push(ws);
        } else if (parsed.invocationId) {
          ws.send(JSON.stringify({ type: 3, invocationId: parsed.invocationId }) + '\x1e');
        }
        if (sockets.includes(ws)) ws.send(quote);
      }
    });
    ws.onClose(() => sockets.splice(sockets.indexOf(ws), 1));
  });
  await page.addInitScript(observeChartLabels);
  await page.goto('/chart-analysis');
  const plot = page.locator('app-chart-host .chart-host[tabindex="0"]').first();
  await expect(plot).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('exposure-strip')).toContainText('ACCT 1 position', { timeout: 20_000 });
  await expect.poll(() => sockets.length, { timeout: 20_000 }).toBeGreaterThan(0);
  // Every account level on screen.
  await page.getByTestId('chart-fit').selectOption('orders');
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame);
  });
  // Let start-up reads and the initial view save settle, then guard everything the editing does.
  await page.waitForTimeout(2300);
  const from = nonGets.length;
  const assertNoOtherWrites = async () => {
    // Include the view debounce and the delayed workspace write.
    await page.waitForTimeout(2300);
    const stray = nonGets.slice(from).filter((r) => {
      const [method, url] = r.split(' ');
      if (!url.startsWith(ENGINE)) return true;
      const key = method + ' ' + url.slice(ENGINE.length).split('?')[0];
      return !READ_POSTS.test(key) && !MOCKED_WRITES.has(key);
    });
    expect(stray, 'only the list read-POSTs and the mocked modify routes may be sent').toEqual([]);
  };
  return { mock, writes, assertNoOtherWrites };
}

/** The painted label of the account position's stop (the trade layer draws it; the trading layer grabs it). */
async function stopLabel(page: Page): Promise<PaintedLabel> {
  const labels = await paintedLabels(page);
  const sl = labels.find((l) => l.visible && /\bSL\b/.test(l.text) && !l.text.startsWith('EXT'));
  expect(sl, JSON.stringify(labels.filter((l) => l.visible).map((l) => l.text))).toBeDefined();
  return sl!;
}

/** Drags from the stop's label row straight down by `dy` pixels (the line spans the pane; x is left of the labels). */
async function dragStop(page: Page, dy: number) {
  const sl = await stopLabel(page);
  const box = (await page.locator('app-chart-host .chart-host[tabindex="0"]').first().boundingBox())!;
  const x = box.x + box.width * 0.4;
  await page.mouse.move(x, sl.clientY);
  await page.mouse.down();
  await page.mouse.move(x, sl.clientY + dy, { steps: 10 });
  await page.mouse.up();
}

test.describe('readability live order editing', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });

  test('switch off: the stop drag keeps the existing confirm dialog and nothing new', async ({ page, baseURL }) => {
    const { writes, mock, assertNoOtherWrites } = await openTradingChart(page, baseURL!, false);
    await dragStop(page, 12);
    const dialog = page.getByTestId('trade-action-dialog');
    await expect(dialog).toHaveAttribute('open', '');
    await expect(dialog).toContainText('Move the stop loss');
    await expect(page.getByTestId('live-edit')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).not.toHaveAttribute('open', '');
    expect(writes.map((w) => w.key)).toEqual([`POST position/${DENSE_POSITION.id}/change-preview`]);
    await expect(page.getByTestId('live-edit-records')).toHaveCount(0);
    await assertNoOtherWrites();
    expect(mock.errors).toEqual([]);
  });

  test('switch on: confirm shows old and new values, sends only to modify-sl-tp, and a refusal stays visible', async ({
    page,
    baseURL,
  }) => {
    const { writes, mock, assertNoOtherWrites } = await openTradingChart(page, baseURL!, true);
    await dragStop(page, 12);
    const dialog = page.getByTestId('trade-action-dialog');
    await expect(dialog).toHaveAttribute('open', '');
    const edit = page.getByTestId('live-edit');
    await expect(edit.getByTestId('live-edit-old')).toHaveText(String(DENSE_POSITION.stopLoss.toFixed(5)));
    const proposed = Number(await edit.getByTestId('live-edit-new').textContent());
    expect(proposed).toBeLessThan(DENSE_POSITION.stopLoss);
    // On the tick: five decimals exactly.
    expect(Number(proposed.toFixed(5))).toBe(proposed);
    await expect(edit.getByTestId('live-edit-checked')).toBeVisible();
    await expect(edit.getByTestId('live-edit-risk')).toContainText('-20.00 USD');
    // Nothing sent but the preview yet.
    expect(writes.map((w) => w.key)).toEqual([`POST position/${DENSE_POSITION.id}/change-preview`]);
    expect(writes[0].body).toEqual({ stopLoss: proposed });

    await page.getByTestId('trade-action-apply').click();
    await expect(page.getByTestId('trade-action-error')).toContainText('Mock refusal: no EA');
    await expect(page.getByTestId('live-edit-records')).toContainText('Refused');
    await expect(page.getByTestId('trade-action-apply')).toBeDisabled();
    expect(writes.map((w) => w.key)).toEqual([
      `POST position/${DENSE_POSITION.id}/change-preview`,
      `POST position/${DENSE_POSITION.id}/modify-sl-tp`,
    ]);
    expect(writes[1].body).toMatchObject({ stopLoss: proposed, takeProfit: null, brokerRouteOnly: true });
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // A stop dragged through the bid is listed as a failed check; the engine is not asked.
    await dragStop(page, -400);
    await expect(dialog).toHaveAttribute('open', '');
    await expect(page.getByTestId('live-edit-problems')).toContainText('below the bid');
    await expect(page.getByTestId('trade-action-apply')).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(writes).toHaveLength(2);
    await assertNoOtherWrites();
    expect(mock.errors).toEqual([]);
  });

  test('switch on, listed REAL account: the dialog marks it and the button reads Apply to real account', async ({
    page,
    baseURL,
  }) => {
    const { writes, mock, assertNoOtherWrites } = await openTradingChart(page, baseURL!, true, true);
    await dragStop(page, 12);
    const dialog = page.getByTestId('trade-action-dialog');
    await expect(dialog).toHaveAttribute('open', '');
    await expect(page.getByTestId('live-edit-account')).toContainText('Real');
    await expect(page.getByTestId('real-account-marker')).toHaveText('REAL ACCOUNT');
    await expect(page.getByTestId('live-edit-checked')).toBeVisible();
    const apply = page.getByTestId('trade-action-apply');
    await expect(apply).toHaveText('Apply to real account');
    await apply.click();
    // The mocked broker refuses: shown, nothing optimistic kept.
    await expect(page.getByTestId('trade-action-error')).toContainText('Mock refusal: no EA');
    expect(writes.map((w) => w.key)).toEqual([
      `POST position/${DENSE_POSITION.id}/change-preview`,
      `POST position/${DENSE_POSITION.id}/modify-sl-tp`,
    ]);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await assertNoOtherWrites();
    expect(mock.errors).toEqual([]);
  });
});
