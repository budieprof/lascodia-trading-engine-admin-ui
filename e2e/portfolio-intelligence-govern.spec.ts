import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { AREA, sent } from './support/pi-engine';
import { mockObserveEngine } from './support/pi-observe-engine';

/**
 * PI-6 Govern end to end against the mocked engine: applications (list, detail, attempts, every recheck at apply time, the
 * failure-behaviour outcome), the per-account allocation (multipliers never above 1.0), the per-account P3 authority (60
 * trading days and 20 episodes, scorecard comparisons, demotion reasons), the failure-behaviours catalogue, and the
 * live-affecting actions — revoke (portfolio.manage), allocation revert and the tighten-only ceiling (portfolio.admin) —
 * each with its typed word and its "affects a live account" text. axe, keyboard and 200% zoom.
 */

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('applications → one application: live label, multipliers ≤ 1.0, rechecks at apply time, attempts', async ({
  page,
}) => {
  await mockObserveEngine(page);
  await open(page, '/applications');
  await expect(page.getByTestId('pi-apps-live')).toContainText('Live accounts');
  await expect(page.getByTestId('pi-apps-row-81')).toContainText('live');
  await expect(page.getByTestId('pi-apps-live-81')).toContainText('In effect on the live account');
  // the filter submit is named Filter (never "Apply" on a page about applying changes to live accounts)
  await expect(page.getByTestId('pi-apps-filter')).toHaveText('Filter');
  await page.getByTestId('pi-apps-row-81').getByRole('link', { name: '#81', exact: true }).click();
  await expect(page.getByTestId('pi-app-live')).toContainText('IN EFFECT');
  await expect(page.getByTestId('pi-app-member-31')).toContainText('× 0.6');
  await expect(page.getByTestId('pi-app-recheck-costModel')).toBeVisible();
  await expect(page.getByTestId('pi-app-attempt-1')).toContainText('Applied');
  // the member is a strategy link; related records sit in the rail
  await expect(page.getByTestId('pi-app-member-31').getByRole('link', { name: 'eurusd-momentum' })).toHaveAttribute(
    'href',
    '/strategies/31',
  );
  await expect(page.getByTestId('pi-app-related')).toContainText('Decision #41');
});

test('applications: filters live in the address bar and are read back on open', async ({ page }) => {
  await mockObserveEngine(page);
  await open(page, '/applications?status=Applied&kind=Apply');
  await expect(page.getByTestId('pi-apps-status')).toHaveValue('Applied');
  await expect(page.getByTestId('pi-apps-kind')).toHaveValue('Apply');
  await page.getByTestId('pi-apps-status').selectOption('Refused');
  await page.getByTestId('pi-apps-filter').click();
  await expect(page).toHaveURL(/status=Refused/);
  await page.getByTestId('pi-apps-decision').fill('abc');
  await page.getByTestId('pi-apps-filter').click();
  await expect(page.getByTestId('pi-apps-problem')).toContainText('positive whole numbers');
});

test('refusals in the engine’s words: apply-time on the application, propose-time (no application) from applications/refusals', async ({
  page,
}) => {
  await mockObserveEngine(page);
  await open(page, '/applications');
  await expect(page.getByTestId('pi-apps-refusal-83')).toContainText('no longer holds P3');
  // a decision refused by its source comparison never became an application: listed apart, with its cause
  const refusals = page.getByTestId('pi-proposal-refusals');
  await expect(refusals).toContainText('never a change to an account');
  await expect(page.getByTestId('pi-pr-cause-4401')).toContainText(
    'verdict InsufficientEvidence (not ShadowCandidate)',
  );
  await expect(page.getByTestId('pi-pr-cause-4402')).toContainText(
    'comparison Deferred (not Completed)',
  );
  await open(page, '/applications/83');
  await expect(page.getByTestId('pi-app-refusal')).toContainText('no longer holds P3');
  await expect(page.getByTestId('pi-app-refusal')).not.toContainText('source comparison');
  await open(page, '/decisions/41');
  await expect(page.getByTestId('pi-pr-4402')).toBeVisible();
  await expect(page.getByTestId('pi-pr-4401')).toHaveCount(0);
});

test('revoke (portfolio.manage, REVOKE) states it affects a live account; without the key there is no revoke', async ({
  page,
}) => {
  const engine = await mockObserveEngine(page);
  await open(page, '/applications/81');
  await page.getByTestId('pi-app-revoke').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await expect(dialog).toContainText('Affects a LIVE account');
  await dialog.getByTestId('rs-reason').fill('Objective changed; back out');
  await dialog.getByTestId('typed-confirm').fill('REVOKE');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('pi-app-notice')).toContainText('its revert is queued');
  // Contract §13: the dialog's idempotency key and the application version the page read.
  expect(sent(engine, 'POST', '/applications/81/revoke')[0].body).toMatchObject({
    reason: 'Objective changed; back out',
    expectedVersion: 2,
  });
  expect(
    (sent(engine, 'POST', '/applications/81/revoke')[0].body as { idempotencyKey?: string }).idempotencyKey,
  ).toMatch(/^console:pi:revoke:/);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['portfolio.manage']);
  await mockObserveEngine(page);
  await open(page, '/applications/81');
  await expect(page.getByTestId('pi-app-summary')).toBeVisible();
  await expect(page.getByTestId('pi-app-revoke')).toHaveCount(0);
});

test('allocation: the claim and multipliers; portfolio.admin reverts with REVERT', async ({
  page,
}) => {
  const engine = await mockObserveEngine(page);
  await open(page, '/accounts/7/allocation');
  await expect(page.getByTestId('pi-al-live')).toBeVisible();
  await expect(page.getByTestId('pi-al-live')).toContainText('Live account: a change is in effect');
  await expect(page.getByTestId('pi-al-ov-31')).toContainText('× 0.6');
  await page.getByTestId('pi-al-revert').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await expect(dialog).toContainText('Affects this LIVE account');
  // Focus starts on Cancel, and nothing is flagged before anything is typed.
  await expect(dialog.getByTestId('rs-reason-cancel')).toBeFocused();
  await expect(dialog).not.toContainText('Type REVERT to confirm.');
  await dialog.getByTestId('rs-reason').fill('Back out the change');
  await dialog.getByTestId('typed-confirm').fill('REVERT');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('pi-al-notice')).toContainText('application #82');
  expect(sent(engine, 'POST', '/accounts/7/allocation/revert')).toHaveLength(1);
  expect(sent(engine, 'POST', '/accounts/7/allocation/revert')[0].body).toMatchObject({
    reason: 'Back out the change',
    expectedVersion: 5,
  });
});

test('P3 authority: 60 days / 20 episodes progress, scorecard comparisons, demotion reasons and the evaluations', async ({
  page,
}) => {
  await mockObserveEngine(page);
  await open(page, '/accounts/7/authority');
  await expect(page.getByTestId('pi-p3-days')).toContainText('42 of 60');
  await expect(page.getByTestId('pi-p3-episodes')).toContainText('21 of 20');
  await expect(page.getByTestId('pi-p3-c-p3.beatsIncumbent')).toBeVisible();
  await expect(page.getByTestId('pi-p3-demotion')).toContainText('outside its registered bounds');
  await expect(page.getByTestId('pi-p3-eval-15')).toContainText('demoted');
});

test('the failure-behaviours catalogue, and the tighten-only ceiling (portfolio.admin, TIGHTEN)', async ({
  page,
}) => {
  const engine = await mockObserveEngine(page);
  await open(page, '/failure-behaviours');
  await expect(page.getByTestId('pi-fb-OutOfBounds')).toContainText(
    'Revert, suspend expansion, demote P3',
  );
  // grouped by outcome; the proof test is named once the entry is opened
  await page.getByTestId('pi-fb-OutOfBounds').locator('summary').click();
  await expect(page.getByTestId('pi-fb-test-OutOfBounds')).toBeVisible();
  await open(page, '/authority');
  await expect(page.getByTestId('pi-au-ceiling')).toContainText('Affects live accounts');
  // the exact ceiling in force (GET admin/level) with its sources — the basis of the tighten-only check
  await expect(page.getByTestId('pi-au-in-force-level')).toHaveText('P2');
  await expect(page.getByTestId('pi-au-in-force')).toContainText('not opted in to P3');
  // tighten-only: the control offers ONLY levels below the ceiling in force (P2) — P2 and P3 are not offered at all
  const level = page.getByTestId('pi-au-level');
  await expect(level.locator('option')).toHaveText(['P0', 'P1']);
  await expect(level).toHaveValue('P1');
  // the ladder marks the ceiling in force
  await expect(page.getByTestId('pi-au-rung-P2')).toContainText('Ceiling in force');
  await level.selectOption('P1');
  await page.getByTestId('pi-au-level-open').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await dialog.getByTestId('rs-reason').fill('Pause live changes for the review');
  await dialog.getByTestId('typed-confirm').fill('TIGHTEN');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('pi-au-notice')).toContainText('now P1');
  expect(sent(engine, 'PUT', '/admin/level')[0].body).toMatchObject({
    level: 'P1',
    reason: 'Pause live changes for the review',
    expectedOwnCeiling: 'P3',
  });
  expect(
    (sent(engine, 'PUT', '/admin/level')[0].body as { idempotencyKey?: string }).idempotencyKey,
  ).toMatch(/^console:pi:admin-level:/);
});

const VIEWS = [
  '/applications',
  '/applications/81',
  '/failure-behaviours',
  '/accounts/7/allocation',
  '/accounts/7/authority',
];

test('every PI-6 view: no WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(180_000);
  await mockObserveEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});

test('every PI-6 view at 200% zoom: no horizontal scroll; the account tabs by keyboard', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockObserveEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '/accounts/7/timeline');
  for (const t of ['allocation', 'authority']) {
    const tab = page.getByTestId(`pi-acct-tab-${t}`);
    await tab.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/accounts/7/${t}$`));
  }
  await context.close();
});
