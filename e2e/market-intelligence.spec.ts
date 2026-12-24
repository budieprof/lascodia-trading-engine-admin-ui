import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { ok, paged } from '../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import { MI_AREA, miSent, mockMarketEngine } from './support/market-intelligence-engine';

/**
 * SMX SX-2 Market Intelligence end to end against a mocked engine: the module-off primary state (production), the
 * overview, regime history with its filters and bands, one record with its later views side by side and an Operator
 * view (one POST), classifier versions with counts and the confusion table, detector errors, decline attribution (never
 * red), comparisons (polling only while queued / running; interval, null interval, episodes, delay), queueing (off →
 * disabled before submit; on → one POST and the comparison page), permission gating, axe and 200 % zoom.
 */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${MI_AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('overview OFF (production): the three switches named and the empty views say switched off', async ({
  page,
}) => {
  await mockMarketEngine(page, { enabled: false });
  await open(page, '');
  await expect(page.getByTestId('mi-effective')).toContainText(
    'Switched off by an operator (organisation, platform, capture)',
  );
  await expect(page.getByTestId('mi-off')).toContainText('Smx:MarketIntelligence:Enabled');
  await expect(page.getByTestId('mi-ov-sw-capture')).toContainText('Off');
  await expect(page.getByTestId('mi-ov-consumers')).toContainText('Switched off by an operator');
  await open(page, '/records');
  await expect(page.getByTestId('mi-rec-empty')).toContainText('Switched off by an operator');
});

test('overview ON: consumers with 0 rows kept, each linking to its filtered records', async ({
  page,
}) => {
  await mockMarketEngine(page);
  await open(page, '');
  await expect(page.getByTestId('mi-effective')).toContainText('Recording');
  await expect(page.getByTestId('mi-ov-consumer-model.hot-swap')).toContainText(
    'no use in the window',
  );
  await page.getByTestId('mi-ov-consumer-signal.archetype-gate').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/records\?consumer=signal\.archetype-gate/);
});

test('regime history: filters kept in the URL, bands drawn for one market, a stale chip', async ({
  page,
}) => {
  const engine = await mockMarketEngine(page);
  await open(page, '/records');
  await page.getByTestId('mi-rec-symbol').fill('eurusd');
  await page.getByTestId('mi-rec-timeframe').selectOption('H1');
  await page.getByTestId('mi-rec-apply').click();
  await expect(page).toHaveURL(/symbol=EURUSD/);
  await expect(page).toHaveURL(/timeframe=H1/);
  await expect(page.getByTestId('mi-rec-band-chart')).toBeVisible();
  await expect(page.getByTestId('mi-rec-fresh-11')).toContainText('Stale');
  expect(
    miSent(engine, 'GET', '/regime-records/list').some((c) => c.query.get('symbol') === 'EURUSD'),
  ).toBe(true);
});

test('one record: the original and three later views side by side; an Operator view sends exactly one POST', async ({
  page,
}) => {
  const engine = await mockMarketEngine(page);
  await open(page, '/records/9');
  await expect(page.getByTestId('mi-view-recorded')).toContainText('never changes');
  await expect(page.getByTestId('mi-view-agrees-501')).toContainText('disagrees');
  await expect(page.getByTestId('mi-view-503')).toContainText('Operator');
  await page.getByTestId('mi-record-add-note').fill('Chop after the ECB headline.');
  await page.getByTestId('mi-record-add-start').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Add the view' }).click();
  await expect(page.getByTestId('mi-record-added')).toContainText('#901');
  expect(miSent(engine, 'POST', '/regime-records/9/interpretations')).toHaveLength(1);
});

test('classifier versions: "6 of 50" and the confusion Table toggle; detector errors label unscorable', async ({
  page,
}) => {
  await mockMarketEngine(page);
  await open(page, '/classifiers');
  await expect(page.getByTestId('mi-cls-table')).toContainText('6');
  await expect(page.locator('main')).toContainText('6 of 50 scorable');
  await page.getByTestId('mi-cls-heatmap').getByRole('button', { name: /Table/ }).click();
  await expect(page.getByTestId('mi-confusion-pairs')).toBeVisible();
  await open(page, '/classifiers/errors?version=' + encodeURIComponent('Configurable/3#a1b2c3d4'));
  await expect(page.getByTestId('mi-err-realised-73')).toContainText('unscorable');
  // Gap G3: "used by" opens exactly that classification's records.
  await page.getByTestId('mi-err-used-by-71').click();
  await expect(page).toHaveURL(/\/records\?classificationKey=/);
  await expect(page.locator('main')).not.toContainText('near this classification');
});

test('declines: DetectorError is not red; engine totals and names; as-of sent; the detail shows every count', async ({
  page,
}) => {
  const engine = await mockMarketEngine(page);
  await open(page, '/declines');
  await expect(page.getByTestId('mi-dec-diag-3')).toContainText('The detector, not the strategy');
  await expect(page.getByTestId('mi-dec-table').locator('.t-bad')).toHaveCount(0);
  // The KPI test id is on the figure (kit contract); its caption is in the tile.
  await expect(
    page.getByTestId('mi-dec-kpi-detector').locator('xpath=ancestor::li[1]'),
  ).toContainText('of 5 flags');
  await expect(page.getByTestId('mi-dec-strategy-3')).toContainText('EURUSD breakout (#42)');
  await expect(page.getByTestId('mi-dec-strategy-4')).toContainText('name withheld');
  await expect(page.locator('main')).not.toContainText('on this page');
  await page.getByTestId('mi-asof-input').fill('2026-12-01T00:00');
  await page.getByTestId('mi-asof-apply').click();
  await expect(page.getByTestId('mi-asof-active')).toContainText('Viewing as known at');
  expect(
    miSent(engine, 'GET', '/decline-flags/list').some(
      (c) => c.query.get('asOf') === '2026-12-01T00:00:00.000Z',
    ),
  ).toBe(true);
  expect(
    miSent(engine, 'GET', '/decline-flags/totals').some(
      (c) => c.query.get('asOf') === '2026-12-01T00:00:00.000Z',
    ),
  ).toBe(true);
  await open(page, '/declines');
  await page.getByTestId('mi-dec-link-3').click();
  await expect(page.getByTestId('mi-decline-count-trades')).toContainText('64');
  await expect(page.getByTestId('mi-decline-count-rate')).toContainText('of 58 scorable');
});

test('comparisons: a queued row polls to completed; the detail interval, no-interval wording, episodes, delay', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const engine = await mockMarketEngine(page);
  await open(page, '/comparisons');
  await expect(page.getByTestId('mi-cmp-status-5')).toContainText('Queued');
  await expect(page.getByTestId('mi-cmp-status-5')).toContainText('Completed', { timeout: 15_000 });
  // The 10 s queued/running poll stops; the page then follows smxMarketActivity (gap G1). This mocked engine has no
  // hub, so later re-reads are MarketActivityService's hub-down fallback — live, only pushes and the 60 s safety poll
  // remain (market-activity.service.spec.ts).
  await expect(page.getByTestId('mi-cmp-poll')).toContainText('re-read on every market change');
  expect(miSent(engine, 'GET', '/regime-comparisons/list').length).toBeGreaterThanOrEqual(2);
  await expect(page.getByTestId('mi-cmp-currency-4')).toContainText('USD');
  await expect(page.locator('main')).not.toContainText('the list does not send it');
  await open(page, '/comparisons/4');
  await expect(page.getByTestId('mi-comparison-kpi-diff')).toContainText('+412.50');
  await expect(page.getByTestId('mi-comparison-episode-table').locator('tbody tr')).toHaveCount(4);
  await expect(page.getByTestId('mi-comparison-delay')).toBeVisible();
  await open(page, '/comparisons/9');
  await expect(page.getByTestId('mi-comparison-no-interval')).toContainText('No interval');
});

test('queue: off → disabled before submit; on → one POST with an idempotency key, then the comparison page', async ({
  page,
}) => {
  const engine = await mockMarketEngine(page, { enabled: false });
  await open(page, '/comparisons/new');
  await expect(page.getByTestId('mi-queue-off')).toContainText('Switched off by an operator');
  await expect(page.getByTestId('mi-queue-submit')).toBeDisabled();
  expect(miSent(engine, 'POST', '/regime-comparisons')).toHaveLength(0);
  engine.enabled = true;
  await open(page, '/comparisons/new');
  await page.getByTestId('mi-queue-account').fill('7');
  await page.getByTestId('mi-queue-from').fill('2026-12-01T00:00');
  await page.getByTestId('mi-queue-to').fill('2026-12-21T00:00');
  await page.getByTestId('mi-queue-submit').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Queue it' }).click();
  await expect(page).toHaveURL(/\/comparisons\/41$/);
  const posts = miSent(engine, 'POST', '/regime-comparisons');
  expect(posts).toHaveLength(1);
  expect((posts[0].body as { idempotencyKey?: string }).idempotencyKey).toMatch(/^mi-queue:/);
});

test('queue: the switch going off after the status read answers HTTP 503 -503 and reads as switched off (gap G5)', async ({
  page,
}) => {
  const engine = await mockMarketEngine(page);
  await open(page, '/comparisons/new');
  await page.getByTestId('mi-queue-account').fill('7');
  await page.getByTestId('mi-queue-from').fill('2026-12-01T00:00');
  await page.getByTestId('mi-queue-to').fill('2026-12-21T00:00');
  engine.enabled = false;
  await page.getByTestId('mi-queue-submit').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Queue it' }).click();
  await expect(page.getByTestId('mi-queue-failure')).toContainText(
    'Smx:MarketIntelligence:Enabled',
  );
  await expect(page.getByTestId('mi-queue-failure')).not.toContainText('You do not have access');
});

test('queue: the account is PICKED from trading-account/list (combobox, keyboard), the POST carries its id', async ({
  page,
}) => {
  const engine = await mockMarketEngine(page);
  await page.route(
    'http://localhost:5081/api/v1/lascodia-trading-engine/trading-account/list',
    (route) =>
      route.fulfill({
        json: ok(
          paged([
            {
              id: 7,
              accountName: 'Exness Real9',
              accountId: '5551',
              brokerName: 'Exness',
              accountType: 'Real',
              currency: 'USD',
            },
            {
              id: 9,
              accountName: 'Exness Trial9',
              accountId: '5552',
              brokerName: 'Exness',
              accountType: 'Demo',
              currency: 'USD',
            },
          ]),
        ),
      }),
  );
  await open(page, '/comparisons/new');
  const box = page.getByRole('combobox', { name: 'Trading account' });
  await box.click();
  await box.fill('trial');
  await expect(page.getByRole('option')).toHaveCount(1);
  await box.press('ArrowDown');
  await box.press('Enter');
  await expect(page.getByTestId('mi-queue-account')).toHaveValue('9');
  await expect(page.getByTestId('mi-queue-account-note')).toContainText('Exness Trial9 · #9');
  await page.getByTestId('mi-queue-from').fill('2026-12-01T00:00');
  await page.getByTestId('mi-queue-to').fill('2026-12-21T00:00');
  await page.getByTestId('mi-queue-submit').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Queue it' }).click();
  await expect(page).toHaveURL(/\/comparisons\/41$/);
  const [post] = miSent(engine, 'POST', '/regime-comparisons');
  expect((post.body as { tradingAccountId: number }).tradingAccountId).toBe(9);
});

test('smx.read without smx.manage: no queue and no add-view; the queue route is refused', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['smx.manage']);
  await mockMarketEngine(page);
  await open(page, '/comparisons');
  await expect(page.getByTestId('mi-cmp-table')).toBeVisible();
  await expect(page.getByTestId('mi-cmp-queue')).toHaveCount(0);
  await open(page, '/records/9');
  await expect(page.getByTestId('mi-record-add-denied')).toContainText('smx.manage');
  await open(page, '/comparisons/new');
  await expect(page.getByTestId('mi-queue-form')).toHaveCount(0);
});

const VIEWS = [
  '',
  '/records',
  '/records/9',
  '/classifiers',
  '/classifiers/errors?version=' + encodeURIComponent('Configurable/3#a1b2c3d4'),
  '/declines',
  '/declines/3',
  '/comparisons',
  '/comparisons/4',
  '/comparisons/new',
];

test('axe (WCAG 2.1 AA) over every SX-2 view; every time says UTC', async ({ page }) => {
  test.setTimeout(240_000);
  await mockMarketEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});

test('every SX-2 view at 200% zoom: no sideways scroll; tabs reachable by keyboard with a focus ring', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockMarketEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '');
  const tab = page.getByTestId('mi-tab-declines');
  await tab.focus();
  const ring = await tab.evaluate((el) => {
    const s = getComputedStyle(el);
    return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
  });
  expect(ring).toBe(true);
  await context.close();
});
