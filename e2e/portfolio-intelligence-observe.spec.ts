import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { revealTab } from './support/area-tabs';
import { signIn } from './support/console-session';
import { AREA, sent } from './support/pi-engine';
import { mockObserveEngine } from './support/pi-observe-engine';
import { piDecision } from '../src/app/features/portfolio-intelligence/testing/pi-observe-fixtures';
import { ok } from '../src/app/features/portfolio-intelligence/testing/pi-fixtures';

/**
 * PI-5 Observe end to end against the mocked engine: decisions (frozen state, alternatives with the constraint that ruled
 * them out, the prediction, actual vs hypothetical follow-ups, the score with its four parts and "would doing nothing have
 * been better"), the org and account scorecards with denominators, the P2 authority with its evaluation history, and the
 * halt (portfolio.manage, typed HALT). axe, keyboard and 200% zoom. Under load each navigation waits for `commit`, then
 * the main landmark.
 */

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('decisions → one decision: frozen state, every alternative and what ruled it out, actual apart from hypothetical', async ({
  page,
}) => {
  await mockObserveEngine(page);
  await open(page, '/decisions');
  await expect(page.getByTestId('pi-dec-row-41')).toContainText('Keep');
  // Whether and when each decision reached the live account, in words.
  await expect(page.getByTestId('pi-dec-live-41')).toContainText('Not applied (observe only)');
  await expect(page.getByTestId('pi-dec-live-42')).toContainText('Applied to the live account');
  await expect(page.getByTestId('pi-dec-live-42')).toContainText('2026-12-22 09:00 UTC');
  // Contract §8: the KPIs are the engine's totals over the filtered list; each row names its currency.
  await expect(page.getByTestId('pi-dec-k-applied')).toContainText('1');
  await expect(page.getByTestId('pi-decisions')).toContainText('of 2 in the filtered list');
  await expect(page.getByTestId('pi-dec-currency-41')).toContainText('amounts in USD');
  await page.getByTestId('pi-dec-row-41').getByRole('link', { name: '#41' }).click();
  await expect(page).toHaveURL(/\/decisions\/41$/);
  await expect(page.getByTestId('pi-d-observe-only')).toBeVisible();
  await expect(page.getByTestId('pi-d-state')).toContainText('a1b2c3d4');
  await expect(page.getByTestId('pi-d-option-1')).toContainText('changeAllowance.maxLevel');
  await expect(page.getByTestId('pi-d-fu-actual-1')).toContainText('+85.00 USD');
  await expect(page.getByTestId('pi-d-fu-hypothetical-1')).toContainText('replayed, never filled');
  await expect(page.getByTestId('pi-d-fu-hypothetical-1')).toContainText(
    'Reduce EURUSD momentum to 0.6',
  );
  // Recorded vs Hypothetical fill labels (fork B's fillLabel / fillCountsText)
  await expect(page.getByTestId('pi-d-fu-actual-fills-1')).toContainText(
    '4 recorded · 0 hypothetical',
  );
  // the engine's per-path counts; an old row reads "not recorded" (never derived)
  await expect(page.getByTestId('pi-d-fu-path-fills-1-1')).toContainText(
    '2 recorded · 1 hypothetical',
  );
  await expect(page.getByTestId('pi-d-fu-path-fills-1-0')).toContainText(
    'fill origin not recorded',
  );
});

test('a scored decision: retrieval, numbers, interpretation and action separately, and "would doing nothing have been better"', async ({
  page,
}) => {
  await mockObserveEngine(page);
  await open(page, '/decisions/42');
  await expect(page.getByTestId('pi-d-outcome')).toContainText('Keeping was right');
  for (const k of ['retrieval', 'numbers', 'interpretation', 'action'])
    await expect(page.getByTestId(`pi-d-score-${k}`)).toBeVisible();
  await expect(page.getByTestId('pi-d-nothing')).toContainText(
    'doing nothing would have been better',
  );
});

test('portfolio.manage halts with a reason and HALT; without it there is no halt', async ({
  page,
}) => {
  const engine = await mockObserveEngine(page);
  await open(page, '/decisions/41');
  await page.getByTestId('pi-d-halt').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await expect(dialog).toContainText('stays in every scorecard denominator');
  await expect(dialog).toContainText('a queued application of it is revoked');
  await dialog.getByTestId('rs-reason').fill('Evidence went stale upstream');
  await expect(dialog.getByTestId('rs-reason-confirm')).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('HALT');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('pi-d-notice')).toContainText('Decision halted.');
  expect(sent(engine, 'POST', '/decisions/41/halt')[0].body).toEqual({
    reason: 'Evidence went stale upstream',
    expectedVersion: 3,
  });

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['portfolio.manage']);
  await mockObserveEngine(page);
  await open(page, '/decisions/41');
  await expect(page.getByTestId('pi-d-summary')).toBeVisible();
  await expect(page.getByTestId('pi-d-halt')).toHaveCount(0);
});

test('scorecards with denominators: the organisation and the account, by objective and by market environment', async ({
  page,
}) => {
  await mockObserveEngine(page);
  await open(page, '/scorecard');
  await expect(page.getByTestId('pi-sc-population')).toContainText('startStateUnreconstructable');
  await expect(page.getByTestId('pi-sc-m-netMean')).toContainText('(n = 5)');
  await expect(page.getByTestId('pi-sc-m-missed')).toContainText('none of 0');
  await expect(page.getByTestId('pi-sc-environment')).toContainText('trend-high-vol');
  await open(page, '/accounts/7/scorecard');
  await expect(page.getByTestId('pi-sc-objective')).toContainText('preserve drawdown buffer');
});

test('authority: the verdict now, the criteria with their bars and the P2 evaluation history', async ({
  page,
}) => {
  await mockObserveEngine(page);
  await open(page, '/authority');
  await expect(page.getByTestId('pi-au-current')).toContainText('P2 not earned');
  await expect(page.getByTestId('pi-au-c-p2.scored')).toContainText('≥ 10');
  await expect(page.getByTestId('pi-au-eval-5')).toContainText('P1');
  // the level ladder: earned now, the ceiling in force and the platform maximum, marked in words
  await expect(page.getByTestId('pi-au-rung-P1')).toContainText('Earned now');
  await expect(page.getByTestId('pi-au-rung-P2')).toContainText('Platform maximum');
  // a history row opens its evaluation (criteria and reasons in words, never bare keys)
  await page.getByTestId('pi-au-eval-5').click();
  await expect(page.getByTestId('pi-au-eval-detail')).toContainText('6 of 10 proposals scored');
});

test("decisions of one comparison: the comparison page links its decisions, sent as comparisonId (contract §8)", async ({
  page,
}) => {
  const engine = await mockObserveEngine(page);
  await open(page, '/decisions?comparisonId=91');
  await expect(page.getByTestId('pi-dec-row-41')).toBeVisible();
  const q = sent(engine, 'GET', '/decisions/list').at(-1)!.query;
  expect(q.get('comparisonId')).toBe('91');
  await expect(page.getByTestId('pi-dec-comparison')).toHaveValue('91');
});

test('a plain 404 (an engine without PI-5) is "not available yet", never an error', async ({
  page,
}) => {
  await mockObserveEngine(page, {
    extra: (c) => (c.path.startsWith('/decisions') ? { notServed: true } : undefined),
  });
  await open(page, '/decisions');
  await expect(page.getByTestId('pi-dec-unavailable')).toBeVisible();
});

test('decisions: filters live in the URL, the live decision is unmistakable, the decision leads with its prediction', async ({
  page,
}) => {
  const engine = await mockObserveEngine(page);
  await open(page, '/decisions?status=Scored&proposed=true');
  await expect(page.getByTestId('pi-dec-status')).toHaveValue('Scored');
  await expect(page.getByTestId('pi-dec-proposed')).toHaveValue('true');
  await expect(page.getByTestId('pi-dec-row-42')).toBeVisible();
  const list = sent(engine, 'GET', '/decisions/list');
  expect(list.at(-1)!.query.get('status')).toBe('Scored');
  expect(list.at(-1)!.query.get('proposed')).toBe('true');
  // The applied decision: a live chip in its cell, its row tinted, the time in UTC.
  await expect(page.getByTestId('pi-dec-live-42').locator('.live-chip')).toContainText(
    'Applied to the live account',
  );
  await expect(page.getByTestId('pi-dec-range')).toContainText('Showing 1–2 of 2 decisions');
  // Filtering writes the URL (Back keeps it, a link shares it).
  await page.getByTestId('pi-dec-disposition').selectOption('Keep');
  await page.getByTestId('pi-dec-apply').click();
  await expect(page).toHaveURL(/disposition=Keep/);
  await expect(page).toHaveURL(/status=Scored/);
  // One decision: the KPI strip leads with the registered expected effect in the account currency.
  await open(page, '/decisions/41');
  await expect(page.getByTestId('pi-d-k-expected')).toContainText('+40.00');
  await expect(page.locator('rk-kpi-strip').first()).toContainText('USD');
  await expect(page.getByTestId('pi-d-related')).toContainText('Account #7');
});

const VIEWS = [
  '/decisions',
  '/decisions/41',
  '/decisions/42',
  '/scorecard',
  '/authority',
  '/accounts/7/scorecard',
];

test('every PI-5 view: no WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(180_000);
  await mockObserveEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});

test('every PI-5 view at 200% zoom: no horizontal scroll; the tabs work by keyboard with a focus ring', async ({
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
  await open(page, '/policies');
  for (const t of ['decisions', 'scorecard', 'authority']) {
    // At 720 px the kit's tab row moves what does not fit into More (rk-tab-nav): open it first.
    await revealTab(page, `pi-tab-${t}`);
    const tab = page.getByTestId(`pi-tab-${t}`);
    await tab.focus();
    const ring = await tab.evaluate((el) => {
      const s = getComputedStyle(el);
      return (
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
      );
    });
    expect(ring, `${t} focus ring`).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/portfolio-intelligence/${t}$`));
  }
  await context.close();
});

test('a link withheld for visibility says "hidden from you" (engine 5381633de); a link that never existed says "none"', async ({
  page,
}) => {
  await mockObserveEngine(page, {
    extra: (c) =>
      c.method === 'GET' && c.path === '/decisions/41'
        ? {
            json: ok(
              piDecision({
                proposalId: null,
                proposalLink: 'withheld',
                commissionId: null,
                commissionLink: 'none',
              }),
            ),
          }
        : undefined,
  });
  await open(page, '/decisions/41');
  await expect(page.getByTestId('pi-d-proposal-hidden')).toHaveText('proposal: hidden from you');
  await expect(page.getByTestId('pi-d-commission-none')).toHaveText('commission: none');
});
