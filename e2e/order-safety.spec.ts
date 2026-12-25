import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  closeOverlaysAfterIsolation,
  openReadableChart,
  paintedLabels,
  watchDisplayRequests,
} from './support/chart-readability';
import { signIn } from './support/console-session';

const base = 'http://localhost:5081/api/v1/lascodia-trading-engine';
const timestamp = '2026-12-01T11:45:00Z';
const accounts = [27, 28].map((id) => ({
  id,
  accountName: 'Desk ' + id,
  accountType: id === 27 ? 'Demo' : 'Real',
  isActive: true,
  isPaper: false,
  currency: 'USD',
}));

async function setup(page: Page, denied: string[] = []) {
  await signIn(page, denied);
  const writes: string[] = [];
  const reads: number[] = [];
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => (release = resolve));
  await page.route(base + '/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split('lascodia-trading-engine')[1];
    const ok = (data: unknown) => route.fulfill({ json: { status: true, data } });
    if (path === '/trading-account/list')
      return ok({ data: accounts, pager: { totalItemCount: 2, itemCountPerPage: 100 } });
    if (path === '/ea/instances')
      return ok(accounts.map((a) => ({ tradingAccountId: a.id, status: 'Active' })));
    if (path === '/position/list') return ok({ data: [] });
    if (/^\/order\/\d+/.test(path) && request.method() !== 'GET') {
      writes.push(path);
      await delayed;
      return ok(true);
    }
    const match = /^\/order\/(\d+)$/.exec(path);
    if (!match) return route.fallback();
    const id = Number(match[1]);
    reads.push(id);
    const filled = id === 903;
    return ok({
      id,
      tradingAccountId: id === 902 ? 28 : 27,
      symbol: 'EURUSD',
      orderType: 'Buy',
      executionType: 'Market',
      quantity: 4,
      price: 1.1,
      stopLoss: 1.09,
      takeProfit: 1.12,
      status: filled ? 'PartialFill' : 'Pending',
      brokerOrderId: '123456',
      filledQuantity: filled ? 2 : null,
      filledPrice: filled ? 1.1 : null,
      isPaper: false,
      createdAt: timestamp,
      filledAt: filled ? timestamp : null,
      dealReviewOpenedAtUtc: filled ? timestamp : null,
      dealReviewReason: filled ? 'Broker price conflict' : null,
      entryDeals: filled
        ? Array.from({ length: 200 }, (_, i) => ({
            ticket: String(9007199254740993n + BigInt(i)),
            lots: 0.01,
            price: 1.1,
            commission: -0.01,
            filledAtUtc: timestamp,
          }))
        : [],
    });
  });
  return { writes, reads, release };
}

function cancel(page: Page) {
  return page
    .locator('app-order-detail-page .title-actions')
    .getByRole('button', { name: 'Cancel', exact: true });
}

test('confirm the account with a keyboard, dismiss and return focus', async ({ page }) => {
  const { writes } = await setup(page);
  await page.goto('/orders/901');
  await expect(cancel(page)).toBeEnabled();
  await cancel(page).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Cancel Order' });
  await expect(dialog).toContainText('House · Desk 27 (#27) · Demo · EURUSD · 4 lots');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(cancel(page)).toBeFocused();
  expect(writes).toEqual([]);
});

test('order target and keyboard dismissal stay usable at 200% CSS zoom', async ({ page }) => {
  const { writes } = await setup(page);
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto('/orders/901');
  await expect(cancel(page)).toBeEnabled();
  await page.evaluate(() => {
    document.documentElement.style.zoom = '2';
  });
  const target = page.getByTestId('order-target');
  await expect(target).toContainText('Desk 27 (#27)');
  await expect(target).toBeVisible();
  await cancel(page).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Cancel Order' });
  await expect(dialog).toContainText('House · Desk 27 (#27) · Demo · EURUSD · 4 lots');
  await expect(dialog.getByRole('button', { name: 'Cancel Order' })).toBeInViewport();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(cancel(page)).toBeFocused();
  expect(writes).toEqual([]);
});

test('a late cancellation cannot reload the previous order', async ({ page }) => {
  const { reads, writes, release } = await setup(page);
  await page.goto('/orders/901');
  await cancel(page).click();
  const submit = page.getByRole('dialog').getByRole('button', { name: 'Cancel Order' });
  await submit.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect.poll(() => writes.length).toBe(1);
  await page.evaluate(() => {
    history.pushState({}, '', '/orders/902');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByTestId('order-target')).toContainText('Desk 28 (#28) · Real (live)');
  release();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: 'Order #902' })).toBeVisible();
  expect(writes).toEqual(['/order/901/cancel']);
  expect(reads).toEqual([901, 902]);
});

test('losing order permission during refresh stops a stale cancellation', async ({ page }) => {
  const denied: string[] = [];
  await setup(page, denied);
  let attempts = 0;
  await page.route(base + '/order/901/cancel', async (route) => {
    ++attempts;
    denied.push('orders.cancel', 'orders.modify');
    return route.fulfill({
      status: 403,
      json: { status: false, responseCode: '-403-csrf', message: 'Refresh required' },
    });
  });
  await page.goto('/orders/901');
  await cancel(page).click();
  const dialog = page.getByRole('dialog', { name: 'Cancel Order' });
  await dialog.getByRole('button', { name: 'Cancel Order' }).click();
  await expect(dialog).toBeHidden();
  await expect(cancel(page)).toBeDisabled();
  await expect(page.getByTestId('order-target')).toContainText('Desk 27 (#27)');
  expect(attempts).toBe(1);
});

test('read-only session cannot write', async ({ page }) => {
  const { writes } = await setup(page, ['orders.cancel', 'orders.modify']);
  await page.goto('/orders/901');
  const actions = page.locator('app-order-detail-page .title-actions button');
  await expect(page.getByTestId('order-target')).toContainText('Desk 27 (#27)');
  await expect(actions).toHaveCount(3);
  await expect(actions.first()).toBeVisible();
  for (const action of await actions.all()) await expect(action).toBeDisabled();
  expect(writes).toEqual([]);
});

test('disputed ledger preserves distinct tickets and timestamps at narrow width', async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/orders/903');
  const ledger = page.getByRole('region', { name: 'MT5 entry deals' });
  await expect(page.locator('app-order-detail-page .paper-badge')).toHaveText('Demo');
  await expect(ledger.locator('.detail-value')).toHaveCount(200);
  await expect(ledger).toContainText(
    '#9007199254740993 · 0.01 lots at 1.1 · 2026-12-01 11:45:00 UTC',
  );
  await expect(ledger).toContainText('#9007199254741192');
  await expect(page.getByText('Broker reconciliation pending')).toBeVisible();
  await expect(page.getByText(/Order data may be stale/)).toBeVisible();
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
        .map((a) => a.finished),
    ),
  );
  expect(await ledger.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  const report = await new AxeBuilder({ page }).include('app-order-detail-page').analyze();
  expect(
    report.violations.map((v) => [v.id, v.nodes.map((n) => n.target), v.nodes[0].failureSummary]),
  ).toEqual([]);
});

test('switching the selected account drops an open edit before submit', async ({ page }) => {
  const { writes } = await setup(page);
  await page.goto('/orders/901');
  const edit = page.getByRole('button', { name: 'Modify SL/TP' });
  await edit.click();
  const stop = page.getByLabel('Stop Loss', { exact: true });
  await stop.fill('1.081');
  await page.getByRole('button', { name: /^Account scope:/ }).click();
  await page.getByRole('option', { name: /Desk 28/ }).click();
  await expect(stop).toBeHidden();
  await expect(edit).toBeDisabled();
  await expect(cancel(page)).toBeDisabled();
  expect(writes).toEqual([]);
});

test('reconnect refreshes a corrected partial fill without changing the selection', async ({
  page,
}) => {
  await setup(page);
  let corrected = false;
  let finishRead!: () => void;
  const pending = new Promise<void>((resolve) => (finishRead = resolve));
  let active: WebSocketRoute | null = null;
  let reconnect!: () => void;
  const resume = new Promise<void>((resolve) => (reconnect = resolve));
  await page.route('http://localhost:5081/bff/ws-ticket', (r) =>
    r.fulfill({ json: { ticket: 'test' } }),
  );
  await page.routeWebSocket(/\/api\/hubs\/trading/, (ws) => {
    ws.onMessage(async (message) => {
      if (String(message).includes('"protocol"')) {
        if (corrected) await resume;
        active = ws;
        ws.send('{}\x1e');
      }
    });
  });
  await page.route(base + '/order/903', async (route) => {
    if (!corrected) return route.fallback();
    await pending;
    return route.fulfill({
      json: {
        status: true,
        data: {
          id: 903,
          tradingAccountId: 27,
          symbol: 'EURUSD',
          orderType: 'Buy',
          executionType: 'Market',
          quantity: 4,
          status: 'Filled',
          brokerOrderId: '123456',
          isPaper: false,
          createdAt: timestamp,
          filledAt: timestamp,
          filledQuantity: 4,
          filledPrice: 1.103,
          stopLoss: 1.091,
        },
      },
    });
  });
  await page.goto('/orders/903');
  const detail = page.locator('app-order-detail-page');
  const stale = detail.getByText(/Order data may be stale/);
  await expect(detail.getByText('Broker reconciliation pending')).toBeVisible();
  await expect.poll(() => !!active).toBe(true);
  await expect(stale).toBeHidden();
  corrected = true;
  await active!.close({ code: 1011, reason: 'mock network failure' });
  await expect(stale).toBeVisible();
  reconnect();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(stale).toContainText('Refreshing broker data.', { timeout: 10000 });
  await expect(detail.getByText('Broker reconciliation pending')).toBeVisible();
  finishRead();
  await expect(detail.getByText('Broker reconciliation pending')).toBeHidden({ timeout: 10000 });
  await expect(stale).toBeHidden();
  for (const [label, value] of [
    ['Filled Quantity', '4.00'],
    ['Filled Price', '1.10300'],
    ['Stop Loss', '1.09100'],
  ]) {
    await expect(
      detail
        .locator('.detail-item')
        .filter({ has: page.getByText(label, { exact: true }) })
        .first(),
    ).toContainText(value);
  }
  await expect(detail.getByRole('heading', { name: 'Order #903' })).toBeVisible();
});

test('a late recommendation refresh cannot reopen filing while the watch remains active', async ({
  page,
}) => {
  await signIn(page);
  const writes: string[] = [];
  await page.clock.install({ time: new Date('2026-12-10T00:00:00Z') });
  const fromUtc = '2026-12-01T00:00:00Z';
  const manualDeadlineUtc = '2026-12-03T00:00:00Z';
  const watch = {
    kind: 'monitor',
    fromUtc,
    atUtc: '2026-12-04T00:00:00Z',
    refId: 12,
    title: 'Watch #12 stops',
    detail: 'Monitor can still file',
  };
  let reads = 0;
  await page.route(base + '/trade-recommendation/87/**', async (route) => {
    if (route.request().method() !== 'GET') {
      writes.push(route.request().url());
      return route.fulfill({ json: { status: false } });
    }
    reads++;
    return route.fulfill({
      json: {
        status: true,
        data: {
          card: {
            id: 87,
            symbol: 'EURUSD',
            timeframe: 'H1',
            direction: 'Buy',
            orderType: 'BuyLimit',
            status: 'Proposed',
            outcome: 'Proposed',
            source: 'ChatRecommend',
            watchingMonitorId: 12,
            createdAt: fromUtc,
            entryPrice: 1.1,
            stopLoss: 1.09,
            takeProfit: 1.12,
          },
          monitors: [],
          timeline: [],
          ocoLegs: [],
          siblings: [],
          expiry: {
            state: 'counting',
            manualDeadlineUtc,
            watchDeadlines: [watch],
            evaluatedAtUtc: '2026-12-02T23:59:55Z',
            binding: {
              kind: 'card',
              atUtc: manualDeadlineUtc,
              fromUtc,
              title: 'Filing window closes',
              refId: null,
              detail: 'Manual filing',
            },
            others: [watch],
          },
        },
      },
    });
  });
  await page.goto('/trade-recommendations/87');
  const file = page.getByRole('button', { name: 'File now', exact: true });
  await file.click();
  const dialog = page.getByRole('dialog', { name: 'File this card now' });
  await expect(dialog).toBeVisible();
  await page.clock.fastForward(6000);
  await expect(dialog).toBeHidden();
  await expect(file).toHaveCount(0);
  await expect(page.locator('app-rec-expiry')).toContainText('Manual filing closed');
  await page.clock.fastForward(2 * 60 * 60 * 1000);
  await expect.poll(() => reads).toBeGreaterThan(1);
  await expect(page.locator('app-rec-expiry')).toContainText('Watch #12 stops');
  await expect(file).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('measure readiness and acknowledgement across repeated 200-deal history loads', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const { release, writes } = await setup(page);
  release();
  const readyMs: number[] = [];
  const ackMs: number[] = [];
  const detail = page.locator('app-order-detail-page');
  const navigate = async (id: number) =>
    page.evaluate((target: number) => {
      history.pushState({}, '', '/orders/' + target);
      dispatchEvent(new PopStateEvent('popstate'));
    }, id);
  await page.goto('/orders/901');
  await expect(cancel(page)).toBeEnabled();
  for (let i = 0; i < 20; ++i) {
    const start = performance.now();
    await navigate(903);
    const ledger = detail.getByRole('region', { name: 'MT5 entry deals' });
    await expect(ledger.locator('.detail-value')).toHaveCount(200);
    const rows = await ledger.locator('.detail-value').allTextContents();
    expect(new Set(rows.map((r) => r.trim().split(' ')[0])).size).toBe(200);
    readyMs.push(performance.now() - start);
    await navigate(901);
    await cancel(page).click();
    const dialog = page.getByRole('dialog', { name: 'Cancel Order' });
    await expect(dialog).toContainText('#901');
    const sent = performance.now();
    await dialog.getByRole('button', { name: 'Cancel Order' }).click();
    await expect(dialog).toBeHidden();
    await expect(cancel(page)).toBeEnabled();
    ackMs.push(performance.now() - sent);
  }
  expect(writes).toEqual(Array(20).fill('/order/901/cancel'));
  const samples = { readyMs, ackMs };
  const p95 = (values: number[]) =>
    [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
  const p95Ms = { ready: p95(readyMs), acknowledgement: p95(ackMs) };
  await info.attach('order-timings', {
    body: JSON.stringify({ samples, p95Ms }),
    contentType: 'application/json',
  });
  for (const [value, key] of [
    [p95Ms.ready, 'ORDER_READY_P95_MS'],
    [p95Ms.acknowledgement, 'ORDER_ACK_P95_MS'],
  ] as const) {
    if (process.env[key] !== undefined) {
      const budget = Number(process.env[key]);
      expect(Number.isFinite(budget) && budget > 0).toBe(true);
      expect(value).toBeLessThanOrEqual(budget);
    }
  }
});

test('measure stale order duration over repeated isolated hub outages', async ({ page }, info) => {
  test.setTimeout(120_000);
  const { reads, writes } = await setup(page);
  let socket: WebSocketRoute | undefined;
  let allowHandshake = Promise.resolve();
  await page.route('http://localhost:5081/bff/ws-ticket', (r) =>
    r.fulfill({ json: { ticket: 'test' } }),
  );
  await page.routeWebSocket(/\/api\/hubs\/trading/, (ws) => {
    ws.onMessage(async (message) => {
      if (!String(message).includes('"protocol"')) return;
      await allowHandshake;
      socket = ws;
      ws.send('{}\x1e');
    });
  });
  await page.goto('/orders/903');
  const detail = page.locator('app-order-detail-page');
  const stale = detail.getByText(/Order data may be stale/);
  const rows = detail.getByRole('region', { name: 'MT5 entry deals' }).locator('.detail-value');
  await expect(rows).toHaveCount(200);
  await expect.poll(() => !!socket).toBe(true);
  await expect(stale).toBeHidden();
  const staleMs: number[] = [];
  for (let cycle = 0; cycle < 20; ++cycle) {
    let release!: () => void;
    allowHandshake = new Promise<void>((resolve) => (release = resolve));
    const previous = socket!;
    const count = reads.length;
    const start = performance.now();
    await previous.close({ code: 1011, reason: 'isolated connection drop' });
    await expect(stale).toBeVisible();
    release();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(stale).toBeHidden({ timeout: 10000 });
    staleMs.push(performance.now() - start);
    expect(socket).not.toBe(previous);
    expect(reads.slice(count)).toContain(903);
    await expect(rows).toHaveCount(200);
    await expect(detail.getByRole('heading', { name: 'Order #903' })).toBeVisible();
  }
  expect(writes).toEqual([]);
  const p95Ms = [...staleMs].sort((a, b) => a - b)[18];
  await info.attach('stale-order-timings', {
    body: JSON.stringify({ staleMs, p95Ms }),
    contentType: 'application/json',
  });
  if (process.env['ORDER_STALE_P95_MS'] !== undefined) {
    const budget = Number(process.env['ORDER_STALE_P95_MS']);
    expect(Number.isFinite(budget) && budget > 0).toBe(true);
    expect(p95Ms).toBeLessThanOrEqual(budget);
  }
});

test.describe('chart readability order safety', () => {
  test.use({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    hasTouch: true,
    serviceWorkers: 'block',
  });

  for (const engine of ['current', 'legacy'] as const) {
    test(
      'picker sends only the scoped strategy/list read on the ' + engine + ' engine',
      async ({ page, baseURL }) => {
        const { strip, requests, errors } = await openReadableChart(page, baseURL!, false, engine);
        const assertRequests = await watchDisplayRequests(page);
        const bodies: unknown[] = [];
        page.on('request', (r) => {
          if (r.method() === 'POST' && r.url() === base + '/strategy/list')
            bodies.push(r.postDataJSON());
        });
        await page.getByTestId('overlays-button').click();
        await page.getByTestId('strategy-filter').click();
        const picker = page.getByTestId('strategy-picker');
        const search = picker.getByRole('searchbox');
        await expect(picker).not.toContainText('ORBIT');
        await search.fill('#1208');
        await expect.poll(() => requests).toContain('GET strategy/1208');
        await expect(picker).toContainText('paper trades');
        await search.fill('orbit');
        await picker.getByRole('button', { name: 'Only this strategy #8001' }).click();
        await closeOverlaysAfterIsolation(page);
        await expect(strip.getByTestId('strategy-chip')).toContainText('Strategy #8001 ORBIT');
        await expect(strip).toContainText('ACCT 1 position');
        await expect(strip).toContainText('EXT 1 on EURUSD');
        await strip.getByRole('button', { name: 'Show all' }).click();
        await expect(strip.getByTestId('strategy-chip')).toHaveCount(0);
        const terms = engine === 'current' ? ['orbit'] : ['orbit', 'ORBIT'];
        expect(await assertRequests()).toEqual(terms.map(() => 'POST ' + base + '/strategy/list'));
        expect(bodies).toEqual(
          terms.map((search) => ({
            currentPage: 1,
            itemCountPerPage: 100,
            filter: { search, symbol: 'EURUSD' },
            sortBy: 'name',
            sortDirection: 'asc',
          })),
        );
        expect(errors).toEqual([]);
      },
    );
  }

  test('external entry stays inert under drag, long press and double click', async ({
    page,
    baseURL,
  }) => {
    const { dialog, errors } = await openReadableChart(page, baseURL!);
    const assertRequests = await watchDisplayRequests(page);
    const labels = await paintedLabels(page);
    const entry = labels.find((l) => l.visible && l.text === 'external entry line');
    expect(entry, JSON.stringify(labels)).toBeDefined();
    const { clientX: x, clientY: y } = entry!;
    const ticket = page.locator(
      'app-chart-trading .ticket-dock, [data-testid="trade-action-dialog"][open], [data-testid="trade-action-dialog"] form',
    );
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 25, y + 60, { steps: 12 });
    await page.mouse.up();
    await expect(ticket).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(800);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await session.detach();
    await expect(dialog).toContainText('External · not engine-managed');
    await expect(dialog).toContainText('Not reported');
    await dialog.getByRole('article').dblclick();
    await expect(dialog.getByRole('button')).toHaveText(['Close', 'Copy ID']);
    await expect(ticket).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close' }).click();
    const tag = labels.find((l) => l.visible && l.text.startsWith('EXT #9002'));
    expect(tag).toBeDefined();
    await page.mouse.click(tag!.clientX, tag!.clientY);
    await expect(dialog).toContainText('External · not engine-managed');
    await page.keyboard.press('Escape');
    const edge = labels.find((l) => l.visible && l.text.startsWith('▲ ACCT TP'));
    expect(edge).toBeDefined();
    await page.mouse.click(edge!.clientX, edge!.clientY);
    await expect(page.getByTestId('chart-fit')).toHaveValue('orders');
    await expect(ticket).toHaveCount(0);
    await assertRequests();
    expect(errors).toEqual([]);
  });

  test('density, fit, fading, picker, chip and cluster actions cannot trade', async ({
    page,
    baseURL,
  }) => {
    const { strip, dialog, errors } = await openReadableChart(page, baseURL!);
    const assertRequests = await watchDisplayRequests(page);
    const labels = await paintedLabels(page);
    const cluster = labels.find((l) => l.visible && l.text === '14▲');
    expect(cluster, JSON.stringify(labels)).toBeDefined();
    await page.mouse.click(cluster!.clientX, cluster!.clientY);
    await expect(dialog.getByRole('article')).toHaveCount(14);
    await dialog.getByRole('button', { name: 'Focus #7001' }).click();
    await expect(dialog.getByRole('article')).toHaveCount(1);
    await expect(dialog).toContainText('#7001');
    await dialog.getByRole('button', { name: 'Copy ID' }).click();
    await dialog.getByRole('button', { name: 'Only this strategy' }).click();
    await expect(strip.getByTestId('strategy-chip')).toContainText('Strategy #1208');
    await strip.getByRole('button', { name: 'Restore previous filter' }).click();
    await expect(strip.getByTestId('strategy-chip')).toHaveCount(0);
    for (const value of ['orders', 'all', 'candles'])
      await page.getByTestId('chart-fit').selectOption(value);
    await page.getByTestId('overlays-button').click();
    await page.getByText('Label density and fading', { exact: true }).click();
    const selectors = page.getByRole('combobox', { name: /label density$/ });
    await expect(selectors).toHaveCount(7);
    for (const selector of await selectors.all()) {
      const label = await selector.getAttribute('aria-label');
      const levels = ['markers', 'compact', 'full', 'auto'];
      if (!/^(Account|External)/.test(label!)) levels.unshift('off');
      await expect(selector.locator('option')).toHaveCount(levels.length);
      for (const value of levels) await selector.selectOption(value);
    }
    const fade = page.getByRole('checkbox', { name: 'Fade historical marks' });
    await fade.uncheck();
    await fade.check();
    await page.getByTestId('strategy-filter').click();
    const picker = page.getByTestId('strategy-picker');
    await picker.getByRole('searchbox').fill('breakout');
    await picker.getByRole('button', { name: 'Only this strategy #1208' }).click();
    await closeOverlaysAfterIsolation(page);
    await strip.getByRole('button', { name: 'Show all' }).click();
    await expect(strip).toContainText('ACCT 1 position');
    await expect(strip).toContainText('EXT 1 on EURUSD');
    await expect(
      page.locator(
        'app-chart-trading .ticket-dock, [data-testid="trade-action-dialog"][open], [data-testid="trade-action-dialog"] form',
      ),
    ).toHaveCount(0);
    await assertRequests();
    expect(errors).toEqual([]);
  });
});
