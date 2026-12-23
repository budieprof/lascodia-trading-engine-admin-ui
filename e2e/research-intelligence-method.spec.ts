import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { revealTab } from './support/area-tabs';
import { signIn } from './support/console-session';
import { AREA, mockEngine, sent } from './support/ri-engine';

/**
 * RI-11 method learning and RI-12 decision boundary (engine feat/ri 548e89e6d) end to end against the mocked engine: the
 * protocol with its EXTERNAL exit status, the three-forecast scorecard (Brier vs base rate, calibration bands, coverage,
 * breakdowns by family / market / method), the decision population with follow-ups and their Missing reasons, the Director
 * comparison (digest, arms, assignments with probabilities, shadow cycles, evaluations), the policy and its reversions, the
 * intel.admin registration (reason + REGISTER), and the boundary checks with the six rechecks — linked from the inspector.
 * axe (WCAG 2.1 AA), 200 % zoom and keyboard. Each navigation waits for `commit`, then the main landmark.
 */

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('method learning: external exit status, the three-forecast scorecard, comparisons and the policy with its reversions', async ({
  page,
}) => {
  await mockEngine(page);
  await open(page, '/method');
  await expect(page.getByTestId('ri-ml-exit')).toContainText('starts with the first House run');
  await expect(page.getByTestId('ri-sc-coverage-DecisionChange')).toContainText('20 scored of 24');
  await expect(page.getByTestId('ri-sc-missing-DecisionChange')).toContainText(
    'never counted as 0',
  );
  // Calibration: the reliability chart first, the band table behind its Table toggle.
  const reliability = page.getByTestId('ri-sc-reliability-DecisionChange');
  await expect(reliability).toBeVisible();
  await reliability.getByRole('button', { name: /^Table/ }).click();
  await expect(page.getByTestId('ri-sc-bands-DecisionChange')).toBeVisible();
  await expect(page.getByTestId('ri-sc-group-family:compression')).toBeVisible();
  await expect(page.getByTestId('ri-sc-group-EURUSD')).toBeVisible();
  await expect(page.getByTestId('ri-sc-group-paired-comparison')).toBeVisible();
  await expect(page.getByTestId('ri-ml-version-1')).toContainText('falling coverage');
  await page.getByTestId('ri-ml-comparison-5').getByRole('link').click();
  await expect(page).toHaveURL(/\/method\/comparisons\/5$/);
  await expect(page.getByTestId('ri-mc-verified')).toContainText('reproduces its digest');
  await expect(page.getByTestId('ri-mc-assignment-61')).toContainText('draw 0.5123');
  await expect(page.getByTestId('ri-mc-cycle-81')).toBeVisible();
  await expect(page.getByTestId('ri-mc-eval-91')).toContainText('held');
});

test('the decision population: follow-ups with their Missing reasons; a Missing score is named, never 0', async ({
  page,
}) => {
  await mockEngine(page);
  await open(page, '/method/decisions');
  await expect(page.getByTestId('ri-mld-row-301')).toContainText('Challenger');
  await page.getByTestId('ri-mld-row-301').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/method\/decisions\/301$/);
  await expect(page.getByTestId('ri-mdd-score-Durability')).toContainText('missing');
  await expect(page.getByTestId('ri-mdd-missing')).toContainText('RI-10 stop #8');
  await expect(page.getByTestId('ri-mdd-pending')).toContainText('horizon not reached');
});

test('intel.admin registers a comparison with a reason and REGISTER; without intel.admin there is no form', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/method');
  await page.getByTestId('ri-ml-key').fill('retry-1');
  await page.getByTestId('ri-ml-register').click();
  const dialog = page.getByRole('dialog', { name: 'Register a Director comparison?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Register', exact: true })).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('REGISTER');
  await dialog.getByTestId('ri-ml-reason').fill('fresh evidence after the reversion');
  await dialog.getByRole('button', { name: 'Register', exact: true }).click();
  await expect(page.getByTestId('ri-ml-notice')).toContainText('Comparison #6 registered');
  expect(sent(engine, 'POST', '/method-learning/comparisons')[0].body).toEqual({
    key: 'retry-1',
    freshEvidenceAfterUtc: null,
    reason: 'fresh evidence after the reversion',
  });

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['intel.admin']);
  await mockEngine(page);
  await open(page, '/method');
  await expect(page.getByTestId('ri-ml-protocol')).toBeVisible();
  await expect(page.getByTestId('ri-ml-register-form')).toHaveCount(0);
});

test('decision boundary: Stopped names the premise that failed; the inspector links this question’s checks', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/boundary-checks');
  await expect(page.getByTestId('ri-bc-row-71')).toContainText('Stopped at objections');
  await page.getByTestId('ri-bc-row-71').getByRole('link').first().click();
  await expect(page.getByTestId('ri-bcd-check-objections')).toContainText(
    'this premise stopped the step',
  );
  await expect(page.getByTestId('ri-bcd-check-budget')).toContainText('not reached');
  await open(page, '/investigations/21');
  await expect(page.getByTestId('ri-insp-boundary-71')).toContainText('Stopped');
  // the engine filters by the investigation (feat/ri 16180fd31), never the newest page in the browser
  expect(
    sent(engine, 'GET', '/boundary-checks/list').some(
      (c) => c.query.get('investigationId') === '21',
    ),
  ).toBe(true);
  await page.getByTestId('ri-insp-boundary-71').getByRole('link').click();
  await expect(page).toHaveURL(/\/boundary-checks\/71$/);
  // a check hidden from you (its question, confirmation, handoff or strategy) reads like a missing one
  await open(page, '/boundary-checks/999');
  await expect(page.getByTestId('rs-panel-notFound')).toContainText(
    'This boundary check is hidden from you or does not exist.',
  );
});

const VIEWS = [
  '/method',
  '/method/decisions',
  '/method/decisions/301',
  '/method/comparisons/5',
  '/method/scorecards/9',
  '/boundary-checks',
  '/boundary-checks/71',
];

test('every RI-11 / RI-12 view: no WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(180_000);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});

test('every RI-11 / RI-12 view at 200% zoom: no horizontal scroll; the tabs work by keyboard with a focus ring', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '/findings');
  for (const t of ['method', 'boundary-checks']) {
    // At 720 px the kit's tab row moves what does not fit into More (rk-tab-nav): open it first.
    await revealTab(page, `ri-tab-${t}`);
    const tab = page.getByTestId(`ri-tab-${t}`);
    await tab.focus();
    const ring = await tab.evaluate((el) => {
      const s = getComputedStyle(el);
      return (
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
      );
    });
    expect(ring, `${t} focus ring`).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/research-studio/intelligence/${t}$`));
  }
  await context.close();
});
