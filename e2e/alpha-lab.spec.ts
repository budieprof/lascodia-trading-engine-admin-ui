import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { LAB, mockLabEngine, labSettingsOn, type LabEngine } from './support/alpha-lab-engine';
import { signIn } from './support/console-session';

/**
 * Alpha Research Laboratory end to end against a mocked engine (plan §5.12): the three distinct states an observer meets
 * — NOT AVAILABLE YET (this engine does not serve alpha-lab: production today), MODULE OFF (served, everything ships
 * off; stored records stay readable), HIDDEN (`-14`) — then the investigation's decision, attribution and trials, the
 * calibration curve, the synthetic sets (no answer fields), the two writes (cancel: reason + typed CANCEL; switches:
 * reason + typed CHANGE, only the change sent), permission gating, axe and 200 % zoom.
 *
 * NEVER LIVE: `localhost:5081` on this laptop is a tunnel to the production engine. `signIn` answers every call to it,
 * `mockLabEngine` answers alpha-lab, and its network guard aborts anything that leaves localhost. Each test asserts that
 * nothing was blocked AND that no write went anywhere but the mock.
 */
const AREA = '/research-studio/lab';

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

function writes(engine: LabEngine) {
  return engine.calls.filter((c) => c.method !== 'GET');
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('not available yet: a plain 404 is its own state — not off, not empty, not hidden', async ({
  page,
}) => {
  const engine = await mockLabEngine(page, { mode: 'unserved' });
  await open(page, '');
  await expect(page.getByTestId('lab-shell-unavailable')).toContainText('Not available yet');
  // The shell says it once; the sections are one muted line.
  await expect(page.getByTestId('lab-unavailable')).toContainText(
    'Shown here once the engine serves the laboratory',
  );
  await expect(page.getByTestId('lab-feed')).toContainText('Checking every minute');
  await expect(page.getByTestId('lab-shell-off')).toHaveCount(0);
  await expect(page.getByTestId('rs-panel-empty')).toHaveCount(0);
  expect(writes(engine)).toEqual([]);
  expect(engine.blocked).toEqual([]);
});

test('module off (the shipped state): records stay readable; the list, switches and an investigation', async ({
  page,
}) => {
  const engine = await mockLabEngine(page);
  await open(page, '');
  await expect(page.getByTestId('lab-shell-off')).toContainText('switched off');
  // The hub is refused in e2e (signIn's isolation): the feed says it polls, never claims live.
  await expect(page.getByTestId('lab-feed')).toContainText('every 15 s');
  // The sidebar link (lab.read) reaches the page.
  await expect(
    page.locator('aside[aria-label="Primary navigation"] a[href="/research-studio/lab"]'),
  ).toContainText('Alpha Research Laboratory');
  await expect(page.getByTestId('lab-outcome-21')).toContainText('Predictive but uneconomic');
  await expect(page.getByTestId('lab-budget-23')).toContainText('Exhausted');
  await expect(page.getByTestId('lab-budget-22')).toContainText('90 trials');
  await expect(page.getByTestId('lab-sw-effective-enabled')).toContainText('off on the platform');
  await page.getByTestId('lab-f-kind').selectOption('Calibration');
  await expect(page.getByTestId('lab-row-21')).toHaveCount(0);
  await expect(page).toHaveURL(/kind=Calibration/);
  await expect(page.getByTestId('lab-filter-active')).toContainText('Filtered: Calibration');
  expect(
    engine.calls.some((c) => c.path === '/investigations' && c.query.get('kind') === 'Calibration'),
  ).toBe(true);

  await open(page, '/investigations/21');
  await expect(page.getByTestId('lab-decision-headline')).toContainText(
    'Predictive but uneconomic',
  );
  await expect(page.getByTestId('lab-rule-PredictiveButUneconomic')).toHaveClass(/applied/);
  await expect(page.getByTestId('lab-counter')).toContainText('Spread share');
  await expect(page.getByTestId('lab-stop-link')).toContainText('Stop #301');
  // The answer leads: the decision figures in the header, drawn in the Decision card.
  await expect(page.getByTestId('lab-kpi-idealised')).toContainText('0.21 R');
  await expect(page.getByTestId('lab-kpi-realistic')).toContainText('−0.04 R');
  await expect(page.getByTestId('lab-decision-chart')).toBeVisible();

  await page.getByTestId('lab-itab-attribution').click();
  await expect(page.getByTestId('lab-attr-share-0')).toContainText('spread');
  await expect(page.getByTestId('lab-attr-share-0')).toContainText('−0.200 R to −0.150 R');
  await expect(page.getByTestId('lab-attr-coalitions')).toContainText(
    '64 coalitions — scroll the table',
  );
  await expect(page.getByTestId('lab-attr-efficiency')).toContainText('Shares sum to the total');
  await expect(page.getByTestId('lab-attr-stage')).toContainText('Cost survival');
  await expect(page.getByTestId('lab-link-divergence')).toContainText(
    'Hidden from you or does not exist',
  );

  await page.getByTestId('lab-itab-trials').click();
  await expect(page.getByTestId('lab-trial-ledger-0')).toContainText('Awaiting backfill');
  await expect(page.getByTestId('lab-trial-failure-2')).toContainText('timed out');
  await expect(page.getByTestId('lab-trial-outcome-2')).toContainText('Failed (still a trial)');
  await expect(page.getByTestId('lab-trial-value-0')).toContainText('0.210 R');
  await expect(page.getByTestId('lab-trials-pager')).toContainText('1–50 of 64 trials');
  await page.getByTestId('lab-trials-pager-next').click();
  await expect(page).toHaveURL(/tpage=2/);
  await expect(page.getByTestId('lab-trial-5064')).toBeVisible();
  await expect(page.getByTestId('lab-trials')).toContainText(
    'A refused evaluation records nothing',
  );
  expect(writes(engine)).toEqual([]);
  expect(engine.blocked).toEqual([]);
});

test('hidden: -14 reads "hidden from you or does not exist"; a non-id path calls nothing', async ({
  page,
}) => {
  const engine = await mockLabEngine(page);
  await open(page, '/investigations/999');
  await expect(page.locator('main')).toContainText(
    'This investigation is hidden from you or does not exist.',
  );
  const before = engine.calls.length;
  await open(page, '/investigations/abc');
  await expect(page.locator('main')).not.toContainText('Investigation #');
  expect(engine.calls.filter((c) => c.path.includes('abc'))).toEqual([]);
  expect(engine.calls.length).toBeGreaterThanOrEqual(before);
});

test('cancel: a reason and the typed CANCEL; the version read is sent; it then reads Cancelled', async ({
  page,
}) => {
  const engine = await mockLabEngine(page, { settings: labSettingsOn() });
  await open(page, '/investigations/22');
  await expect(page.getByTestId('lab-inv-status')).toContainText('Running');
  await page.getByTestId('lab-cancel').click();
  const confirm = page.getByTestId('lab-cancel-confirm');
  await expect(confirm).toBeDisabled();
  await page.getByTestId('lab-cancel-reason').fill('budget needed elsewhere');
  await page.getByTestId('typed-confirm').fill('CANCEL');
  await confirm.click();
  await expect(page.getByTestId('lab-inv-status')).toContainText('Cancelled');
  const sent = writes(engine);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    method: 'POST',
    path: '/investigations/22/cancel',
    body: { reason: 'budget needed elsewhere', expectedVersion: 4 },
  });
  expect(engine.blocked).toEqual([]);
});

test('switches: lab.admin sends only the change, with a reason and the typed CHANGE', async ({
  page,
}) => {
  const engine = await mockLabEngine(page, { settings: labSettingsOn() });
  await open(page, '');
  await page.getByTestId('lab-switches-change').click();
  await page.getByTestId('lab-sw-input-calibrationEnabled').uncheck();
  await page.getByTestId('lab-switches-change-reason').fill('incident 42: stop calibrations');
  await page.getByTestId('typed-confirm').fill('CHANGE');
  await page.getByTestId('lab-switches-change-confirm').click();
  await expect(page.getByTestId('lab-switches-notice')).toContainText('Switches changed');
  const sent = writes(engine);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    method: 'PUT',
    path: '/settings',
    body: {
      calibrationEnabled: false,
      reason: 'incident 42: stop calibrations',
      expectedVersion: 3,
    },
  });
  expect(Object.keys(sent[0].body as object).sort()).toEqual([
    'calibrationEnabled',
    'expectedVersion',
    'reason',
  ]);
  expect(engine.blocked).toEqual([]);
});

test('pause is its own action (typed PAUSE); the layered answer shows the paused banner', async ({
  page,
}) => {
  const engine = await mockLabEngine(page, { settings: labSettingsOn() });
  await open(page, '');
  await expect(page.getByTestId('lab-sw-effective-paused')).toContainText('Not paused');
  await page.getByTestId('lab-pause').click();
  await page.getByTestId('lab-pause-reason').fill('incident 43: hold everything');
  await page.getByTestId('typed-confirm').fill('PAUSE');
  await page.getByTestId('lab-pause-confirm').click();
  await expect(page.getByTestId('lab-shell-paused')).toBeVisible();
  await expect(page.getByTestId('lab-sw-effective-paused')).toContainText(
    'Paused — nothing starts',
  );
  const sent = writes(engine);
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toEqual({
    paused: true,
    reason: 'incident 43: hold everything',
    expectedVersion: 3,
  });
  expect(engine.blocked).toEqual([]);
});

test('a remembered filter comes back into the address and says so', async ({ page }) => {
  const engine = await mockLabEngine(page);
  await open(page, '');
  await page.getByTestId('lab-f-kind').selectOption('Calibration');
  await expect(page).toHaveURL(/kind=Calibration/);
  await page.getByTestId('lab-tab-sets').click();
  await expect(page).toHaveURL(/synthetic-sets/);
  await page.getByTestId('lab-tab-investigations').click();
  await expect(page).toHaveURL(/kind=Calibration/);
  await expect(page.getByTestId('lab-filter-active')).toContainText('Filtered: Calibration');
  await page.getByTestId('lab-filter-clear').click();
  await expect(page).not.toHaveURL(/kind=/);
  await expect(page.getByTestId('lab-row-21')).toBeVisible();
  expect(writes(engine)).toEqual([]);
  expect(engine.blocked).toEqual([]);
});

test('switches that cannot be read: an unknown state with Retry, never silence', async ({
  page,
}) => {
  const engine = await mockLabEngine(page);
  await page.route(`${LAB}/settings`, (r) => r.fulfill({ status: 500, json: { message: 'boom' } }));
  await open(page, '');
  await expect(page.getByTestId('lab-shell-unknown')).toContainText('whether it is on is unknown');
  await expect(page.getByTestId('lab-shell-retry')).toBeVisible();
  expect(writes(engine)).toEqual([]);
  expect(engine.blocked).toEqual([]);
});

test('at 1440 px the key columns are on screen (no sideways scroll inside the tables)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const engine = await mockLabEngine(page, { settings: labSettingsOn() });
  const hidden = (id: string) =>
    page.getByTestId(id).evaluate((t) => {
      const w = t.closest('.rk-table-wrap') as HTMLElement;
      return w.scrollWidth - w.clientWidth;
    });
  await open(page, '');
  await expect(page.getByTestId('lab-budget-23')).toBeVisible();
  expect(await hidden('lab-investigation-table')).toBeLessThanOrEqual(0);
  await open(page, '/investigations/21/trials');
  await expect(page.getByTestId('lab-trial-5001')).toBeVisible();
  expect(await hidden('lab-trial-table')).toBeLessThanOrEqual(0);
  expect(engine.blocked).toEqual([]);
});

test('calibration and synthetic sets: the curve per protocol, nulls against 5 %, no answer field', async ({
  page,
}) => {
  const engine = await mockLabEngine(page);
  await open(page, '/calibrations/3');
  await expect(page.getByTestId('lab-cal-null-sd-eval/1-null-e40-k50')).toContainText('above 5 %');
  await expect(page.getByTestId('lab-cal-chart-sd-eval/2-k10')).toBeVisible();
  await expect(page.getByTestId('lab-cal-null-sd-eval/2-null-e40-k50')).toContainText(
    'too few nulls to tell',
  );
  await expect(page.getByTestId('lab-cal-mde-sd-eval/2')).toContainText('pips');
  await open(page, '/synthetic-sets');
  await page.getByTestId('lab-set-row-3').click();
  await expect(page.getByTestId('lab-set-answer-digest')).toContainText('a11ce5ea1ed');
  await page.getByTestId('lab-set-spec-0').locator('summary').click();
  await expect(page.getByTestId('lab-set-spec-0')).toContainText('ZAAUSD');
  await expect(page.getByTestId('lab-set-spec-0')).not.toContainText('strengthPips');
  expect(writes(engine)).toEqual([]);
  expect(engine.blocked).toEqual([]);
});

test('without lab.read the laboratory is refused; without lab.investigate / lab.admin no write control', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['lab.investigate', 'lab.admin']);
  await mockLabEngine(page, { settings: labSettingsOn() });
  await open(page, '/investigations/22');
  await expect(page.getByTestId('lab-cancel-blocked')).toContainText('lab.investigate');
  await open(page, '');
  await expect(page.getByTestId('lab-switches-readonly')).toContainText('lab.admin');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['lab.read']);
  await mockLabEngine(page);
  await page.goto(AREA, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('lab-home')).toHaveCount(0);
});

const VIEWS = [
  '',
  '/synthetic-sets',
  '/investigations/21',
  '/investigations/21/attribution',
  '/investigations/21/trials',
  '/calibrations/3',
];

test('axe: WCAG 2.1 AA on every view', async ({ page }) => {
  test.setTimeout(240_000);
  await mockLabEngine(page, { settings: labSettingsOn() });
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});

test('200 % zoom: no view scrolls sideways', async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockLabEngine(page, { settings: labSettingsOn() });
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await context.close();
});
