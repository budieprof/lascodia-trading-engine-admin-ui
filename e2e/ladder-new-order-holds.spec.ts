import { expect, test, type Page } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';
import {
  DENSE_NOW,
  DENSE_SYMBOL,
} from '../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';

/**
 * New orders from the price ladder without a clear answer (switch `ladder-live-edit-safety`): the hold in a real
 * browser's storage and locks, across a reload and two tabs, and what is said when a pair fails.
 *
 * NETWORK GUARD. `localhost:5081` may be a tunnel to the LIVE engine. `chartDenseEngine` aborts everything that is not
 * a local static GET and mocks the engine origin; Chromium also runs behind a dead proxy (`playwright.chart.config.ts`).
 * Orders are answered (or left hanging) here, and a write that is not one of them fails the test.
 */

const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine/';
const BID = 1.1486;
const ASK = 1.14862;
const SINGLE = 'POST trade-signal/manual';
const PAIR = 'POST order/oco';
const READ_POSTS =
  /^POST ((position|order|strategy|trading-account|currency-pair|chart-drawings|economic-event|market-data\/candle)\/list|scripting\/(run|chart-bars)|md\/history|trade-signal\/preview|http:\/\/localhost:5081\/bff\/ws-ticket)$/;
const MINUTE = 60_000;

const preview = (over: object = {}) => ({
  canSubmit: true,
  refusedReason: null,
  mode: 'Live',
  account: { id: 71, accountId: '71', accountType: 'Demo', currency: 'USD' },
  symbol: DENSE_SYMBOL,
  direction: 'Buy',
  digits: 5,
  entry: ASK,
  entryAtMarket: false,
  rewardRisk: 2,
  atr: { value: 0.002 },
  lots: 0.3,
  lotsAfterRiskCheck: 0.3,
  riskMoney: 96,
  gates: [],
  notes: [],
  ...over,
});
const order = (id: number, side: string, price: number, createdAt: number) => ({
  id,
  tradingAccountId: 71,
  symbol: DENSE_SYMBOL,
  side,
  executionType: 'Limit',
  status: 'Submitted',
  lots: 0.3,
  price,
  stopLoss: null,
  takeProfit: null,
  tradeSignalId: null,
  createdAt: new Date(createdAt).toISOString(),
});

/** The mocked engine every tab talks to. */
class Engine {
  now = DENSE_NOW;
  orders: object[] = [];
  /** Every order or pair that left a browser tab. */
  readonly sent: string[] = [];
  readonly stray: string[] = [];
  /** What happens to an order: it hangs until `reply` is called, the connection drops, or it is answered. */
  answer: 'hang' | 'drop' | (() => object) = 'hang';
  reply: (json: object) => Promise<void> = () => Promise.reject(new Error('no order is waiting'));

  async jump(page: Page, ms: number) {
    this.now += ms;
    // The clock belongs to the browser context, so to every tab. Timers keep running.
    // The ladder starts no order on old prices, so wait until every tab has read the book at the new time.
    const read = page
      .context()
      .pages()
      .map((tab) => tab.waitForResponse((r) => r.url().includes('/order-book/latest/')));
    await page.clock.setFixedTime(new Date(this.now));
    await Promise.all(read);
  }

  async tab(page: Page, baseURL: string) {
    await chartDenseEngine(page, baseURL, { enabled: true });
    page.on('request', (r) => {
      if (r.method() === 'GET') return;
      const key = r.method() + ' ' + r.url().replace(ENGINE, '').split('?')[0];
      if (key === SINGLE || key === PAIR) this.sent.push(key);
      else if (!READ_POSTS.test(key)) this.stray.push(key);
    });
    await page.route('**/config.json', (route) =>
      route.fulfill({
        json: {
          apiBaseUrl: 'http://localhost:5081',
          featureFlags: {
            bffAuth: true,
            'chart-readability': { enabled: true },
            'ladder-live-edit-safety': { enabled: true },
            'chart-link-trade-guard': { enabled: true },
            'chart-live-order-editing': { enabled: true, accounts: [71], realAccounts: [] },
          },
        },
      }),
    );
    await page.route(ENGINE + '**', (route) => {
      const req = route.request();
      const key = req.method() + ' ' + req.url().replace(ENGINE, '').split('?')[0];
      const ok = (data: unknown) =>
        route.fulfill({ json: { status: true, responseCode: '00', message: 'Successful', data } });
      switch (key) {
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
            capturedAt: new Date(this.now).toISOString(),
          });
        case 'GET chart-panels/account-strip':
          return ok({
            tradingAccountIds: [71],
            ordersOnSymbol: this.orders,
            signalsOnSymbol: [],
            positionsOnSymbol: [],
            paperTradesOnSymbol: [],
          });
        case 'POST trade-signal/preview':
          return ok(preview());
        case SINGLE:
        case PAIR:
          if (this.answer === 'drop') return route.abort('connectionreset');
          if (this.answer !== 'hang') return route.fulfill({ json: this.answer() });
          this.reply = (json) => route.fulfill({ json });
          return;
      }
      // Also `GET order/oco`: the list of pairs cannot be read.
      return route.fallback();
    });
    await this.openLadder(page);
  }

  async openLadder(page: Page) {
    await page.goto('/chart-analysis');
    // The browser remembers an open ladder: after a reload or in a second tab it is there, and a click would close it.
    const button = page.getByTestId('ladder-button');
    await expect(button).toBeVisible({ timeout: 30_000 });
    if (!(await button.evaluate((b) => b.classList.contains('active')))) await button.click();
    await page.getByTestId('ladder-live').check({ timeout: 30_000 });
    await expect(page.getByTestId('ladder-account')).toHaveValue('71');
    await expect(page.getByTestId('ladder-arm-idle')).toHaveValue('5');
    await expect(page.getByTestId('ladder-buy-mkt')).toBeEnabled();
    await expect(page.getByTestId('bid-114855')).toBeVisible();
    this.stray.length = 0;
  }
}

const dialog = (page: Page) => page.getByTestId('ladder-dialog');
const confirm = (page: Page) => page.getByTestId('ladder-confirm').click();
async function askBuy(page: Page) {
  await page.getByTestId('ladder-buy-mkt').click();
  await expect(page.getByTestId('ladder-confirm')).toBeEnabled();
}
async function sendPair(page: Page) {
  await page.getByTestId('ladder-oco').click();
  await page.getByTestId('bid-114855').click();
  await page.getByTestId('ask-114867').click();
  await expect(page.getByTestId('ladder-confirm')).toBeEnabled();
  await confirm(page);
}
/** A new order may be started again: its dialog opens. It is not sent. */
async function mayOrder(page: Page) {
  await askBuy(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
}
async function heldBack(page: Page, text: string) {
  await page.getByTestId('ladder-buy-mkt').click();
  await expect(page.getByTestId('ladder-hint')).toContainText(text);
  await expect(dialog(page)).toHaveCount(0);
}

test.describe('readability ladder new-order holds', () => {
  test.use({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  let engine: Engine;
  test.beforeEach(() => {
    engine = new Engine();
  });
  test.afterEach(() => expect(engine.stray).toEqual([]));

  test('a reload while an order is unanswered: still held, and shown', async ({
    page,
    baseURL,
  }) => {
    await engine.tab(page, baseURL!);
    await askBuy(page);
    await confirm(page);
    await expect.poll(() => engine.sent).toEqual([SINGLE]);
    await engine.openLadder(page);
    await heldBack(page, 'The last Buy order has not been answered yet');
    await engine.jump(page, 25_000);
    await expect(page.getByTestId('ladder-records')).toContainText('Buy order on EURUSD (Live)');
    await expect(page.getByTestId('ladder-records')).toContainText('Outcome unknown');
    expect(engine.sent).toEqual([SINGLE]);
  });

  test('an order sent in tab A holds tab B: a dialog already open there, and a new click', async ({
    page: a,
    context,
    baseURL,
  }) => {
    const b = await context.newPage();
    await engine.tab(a, baseURL!);
    await engine.tab(b, baseURL!);
    await askBuy(b);
    await askBuy(a);
    await confirm(a);
    await expect.poll(() => engine.sent).toEqual([SINGLE]);
    await confirm(b);
    await expect(b.getByTestId('ladder-dialog-error')).toContainText(
      'The last Buy order has not been answered yet',
    );
    await b.keyboard.press('Escape');
    await heldBack(b, 'The last Buy order has not been answered yet');
    expect(engine.sent).toEqual([SINGLE]);
  });

  for (const where of ['the tab that sent it', 'the other tab'] as const)
    test(`"I have checked MT5, clear this" in ${where} releases both tabs`, async ({
      page: a,
      context,
      baseURL,
    }, testInfo) => {
      const b = await context.newPage();
      await engine.tab(a, baseURL!);
      await engine.tab(b, baseURL!);
      engine.answer = 'drop';
      await sendPair(a);
      await expect.poll(() => engine.sent).toEqual([PAIR]);
      // A newer order and an unreadable pair list: the ladder cannot tell by itself.
      engine.orders = [order(900, 'Buy', 1.148, engine.now + MINUTE)];
      await engine.jump(a, 3 * MINUTE);
      await heldBack(b, 'The last OCO pair has not been answered yet');
      await expect(b.getByTestId('ladder-hold')).toHaveCount(0);
      await engine.jump(a, 2 * MINUTE);
      for (const tab of [a, b]) {
        await expect(tab.getByTestId('ladder-hold')).toContainText('OCO pair on EURUSD (Live)');
        await heldBack(tab, 'The last OCO pair was never answered');
      }
      const here = where === 'the other tab' ? b : a;
      await here.getByTestId('ladder-hold-clear').click();
      // One press releases nothing.
      await heldBack(here, 'The last OCO pair was never answered');
      await here.screenshot({ path: testInfo.outputPath('clear.png') });
      await here.getByTestId('ladder-hold-confirm').click();
      await expect(here.getByTestId('ladder-records')).toContainText('Cleared by hand at');
      for (const tab of [a, b]) {
        await expect(tab.getByTestId('ladder-hold')).toHaveCount(0);
        await mayOrder(tab);
      }
      const there = here === a ? b : a;
      await expect(there.getByTestId('ladder-records')).toContainText(/cleared.* in another tab/i);
      expect(engine.sent).toEqual([PAIR]);
    });

  test('cleared in tab B while tab A is still sending: A keeps its hold until its answer', async ({
    page: a,
    context,
    baseURL,
  }) => {
    const b = await context.newPage();
    // The sending dialog gives up after 20 s of real time. That limit has its own unit test; here it is 2 s, because the
    // full wait used up almost the whole time limit of this test.
    // The test clock brings its own setTimeout, so it has to be there first: this one goes on top of it.
    await a.clock.setFixedTime(new Date(engine.now));
    await a.addInitScript((limit) => {
      const timer = window.setTimeout.bind(window);
      window.setTimeout = ((run: TimerHandler, ms?: number, ...args: unknown[]) =>
        timer(run, ms === limit ? 2_000 : ms, ...args)) as typeof window.setTimeout;
    }, 20_000);
    await engine.tab(a, baseURL!);
    await engine.tab(b, baseURL!);
    await sendPair(a);
    await expect.poll(() => engine.sent).toEqual([PAIR]);
    engine.orders = [order(900, 'Buy', 1.148, engine.now + MINUTE)];
    // The dialog closes; the request stays open.
    await expect(dialog(a)).toHaveCount(0);
    await engine.jump(a, 5 * MINUTE);
    await b.getByTestId('ladder-hold-clear').click();
    await b.getByTestId('ladder-hold-confirm').click();
    await mayOrder(b);
    // Longer than A takes to look at what other tabs did.
    await a.waitForTimeout(4_000);
    await expect(a.getByTestId('ladder-hold')).toContainText('OCO pair on EURUSD (Live)');
    await heldBack(a, 'The last OCO pair was never answered');
    await engine.reply({
      status: true,
      responseCode: '00',
      message: 'OCO 12 created',
      data: { group: null, refusedLeg: null, previews: [], message: 'OCO 12 created' },
    });
    await expect(a.getByTestId('ladder-hold')).toHaveCount(0);
    await expect(a.getByTestId('ladder-records')).toContainText('answered late');
    await mayOrder(a);
    expect(engine.sent).toEqual([PAIR]);
  });

  test('a hold nobody clears ends by itself after an hour, not before', async ({
    page,
    baseURL,
  }) => {
    await engine.tab(page, baseURL!);
    await sendPair(page);
    await expect.poll(() => engine.sent).toEqual([PAIR]);
    engine.orders = [order(900, 'Buy', 1.148, engine.now + MINUTE)];
    await engine.openLadder(page);
    await engine.jump(page, 59 * MINUTE);
    await expect(page.getByTestId('ladder-hold')).toBeVisible();
    // Several reads of the orders, which do not end it.
    await page.waitForTimeout(12_000);
    await heldBack(page, 'The last OCO pair was never answered');
    await engine.jump(page, MINUTE);
    await expect(page.getByTestId('ladder-hold')).toHaveCount(0);
    await expect(page.getByTestId('ladder-records')).toContainText('No answer within an hour');
    await mayOrder(page);
    expect(engine.sent).toEqual([PAIR]);
  });

  test.describe('the engine answers that the pair failed', () => {
    const failed = (previews: object[], message: string) => ({
      status: false,
      responseCode: '-11',
      message,
      data: { group: null, refusedLeg: 2, previews, message },
    });
    const LEG_2 = 'Leg 2 was refused: the stop is too close. Leg 1 was withdrawn again.';

    test('leg 1 is still working: said and listed, never "withdrawn"', async ({
      page,
      baseURL,
    }, testInfo) => {
      await engine.tab(page, baseURL!);
      engine.answer = () => {
        engine.orders = [order(777, 'Buy', 1.14855, engine.now)];
        return failed([preview(), preview()], LEG_2);
      };
      await sendPair(page);
      const records = page.getByTestId('ladder-records');
      await expect(records).toContainText('the stop is too close');
      await expect(records).toContainText('One of its two orders may still be working');
      await expect(page.getByTestId('ladder-record-orders')).toContainText('Buy at 1.14855');
      await expect(page.getByTestId('ladder-record-orders')).toContainText('777');
      await expect(dialog(page)).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText('withdrawn');
      await expect(records).toBeInViewport({ ratio: 0.99 });
      await page.screenshot({ path: testInfo.outputPath('pair-failed.png') });
      expect(engine.sent).toEqual([PAIR]);
    });

    test('leg 1 really is gone: the list says that none is working', async ({ page, baseURL }) => {
      await engine.tab(page, baseURL!);
      engine.answer = () => failed([preview(), preview()], LEG_2);
      await sendPair(page);
      await expect(page.getByTestId('ladder-record-orders')).toContainText('none in the last read');
      await expect(page.locator('body')).not.toContainText('withdrawn');
    });

    test('refused by a check before anything was sent: a plain refusal in the dialog', async ({
      page,
      baseURL,
    }) => {
      await engine.tab(page, baseURL!);
      engine.answer = () =>
        failed([preview(), preview({ canSubmit: false })], 'Leg 2 would be refused: spread');
      await sendPair(page);
      await expect(page.getByTestId('ladder-dialog-error')).toContainText('would be refused');
      await expect(page.getByTestId('ladder-records')).toHaveCount(0);
    });
  });
});
