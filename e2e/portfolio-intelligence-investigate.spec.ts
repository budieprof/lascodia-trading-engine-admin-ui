import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { revealTab } from './support/area-tabs';
import { signIn } from './support/console-session';
import { AREA, sent } from './support/pi-engine';
import { mockInvestigateEngine } from './support/pi-investigate-engine';

/**
 * Portfolio Intelligence PI-4 "Investigate" end to end against a mocked engine: observations (evidence, fingerprint, the
 * optional confirmed commission and the engine's outcome), commissions (outcome kinds, the bounded question, the RI links,
 * the returned verdict with `applied: false`, the RI-10 pending note), proposals (held by a blocking objection, never
 * applied), the benchmark (denominators, the plan-default bar, a confirmed admin run), a permission-refused role, the
 * "not available yet" state, axe, keyboard and 200% zoom. Navigation waits for `commit`, then the main landmark.
 */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('observations: evidence and fingerprint; commissioning is confirmed and shows the engine outcome', async ({
  page,
}) => {
  const engine = await mockInvestigateEngine(page);
  await open(page, '/observations');
  const fp = 'fp-0a1b2c3d4e5f60718293';
  await expect(page.getByTestId(`pi-obs-${fp}`)).toContainText('6 of 9 proposed entries');
  // The full record and the override sit in the side panel / drawer of the selected row.
  await page.getByTestId(`pi-obs-${fp}`).click();
  await expect(page.getByTestId(`pi-obs-fp-${fp}`)).toContainText(fp);
  await expect(page.getByTestId(`pi-obs-rivals-${fp}`)).toContainText('minimum lot rounding');
  await page.getByTestId(`pi-obs-commission-${fp}`).click();
  expect(sent(engine, 'POST', '/commissions')).toHaveLength(0);
  await page.getByRole('button', { name: 'Commission', exact: true }).click();
  await expect(page.getByTestId('pi-obs-notice')).toContainText('Replay');
  await expect(page.getByTestId('pi-obs-notice-link')).toContainText('#501');
  expect(sent(engine, 'POST', '/commissions')[0].body).toEqual({
    tradingAccountId: 7,
    portfolioBacktestRunId: null,
    observationFingerprint: fp,
  });
});

test('commissions: outcome kinds; the bounded question; links to the investigation and the returned comparison (applied: false); RI-10 pending', async ({
  page,
}) => {
  await mockInvestigateEngine(page);
  await open(page, '/commissions');
  await expect(page.getByTestId('pi-cms-row-501')).toContainText('replayed 2×');
  await expect(page.getByTestId('pi-cms-row-502')).toContainText('Answered from memory');
  await expect(page.getByTestId('pi-cms-row-503')).toContainText('Loop refused');
  await page.getByTestId('pi-cms-row-501').getByRole('link', { name: '#501' }).click();
  await expect(page.getByTestId('pi-cm-question')).toContainText('strategy 1300');
  await expect(page.getByTestId('pi-cm-alt-keep')).toContainText('Keep');
  await expect(page.getByTestId('pi-cm-alt-reduce')).toContainText('Reduce-only control');
  await expect(page.getByTestId('pi-cm-stopping-rule')).toContainText('at most 3 iteration(s)');
  await expect(page.getByTestId('pi-cm-fc-value')).toContainText('0.42');
  // The answer comes first: the returned verdict sits above the plan.
  await expect(page.getByTestId('pi-cm-answer')).toContainText('Applied: no');
  await expect(page.getByTestId('pi-cm-investigation-link')).toHaveAttribute(
    'href',
    /investigations\/801/,
  );
  await expect(page.getByTestId('pi-cm-comparison-link')).toHaveAttribute(
    'href',
    /comparisons\/95/,
  );
  await expect(page.getByTestId('pi-cm-applied')).toContainText('applied: false');
  await expect(page.getByTestId('pi-cm-ri10')).toContainText('RI-10');
  // The decision fixed in advance comes with the commission (portfolio.read; engine 87d57c2fd).
  await expect(page.getByTestId('pi-cm-prereg-state')).toContainText('Available');
  await expect(page.getByTestId('pi-cm-decision-rule')).toContainText(
    'incrementalNetPctOfEquity >= 0.5',
  );
});

test('proposals: held at Keep by a blocking objection; nothing is ever shown as applied', async ({
  page,
}) => {
  await mockInvestigateEngine(page);
  await open(page, '/proposals');
  await expect(page.getByTestId('pi-props-row-602')).toContainText('Awaiting critique');
  await page.getByTestId('pi-props-row-601').getByRole('link').first().click();
  await expect(page.getByTestId('pi-prop-status')).toContainText('Held');
  await expect(page.getByTestId('pi-prop-objection-77')).toContainText('cost ×2');
  await expect(page.getByTestId('pi-prop-not-applied')).toContainText('nothing is applied');
});

test('benchmark: denominators, RI-10 cases blocked, the plan-default bar; an admin run is confirmed with the typed word', async ({
  page,
}) => {
  const engine = await mockInvestigateEngine(page);
  await open(page, '/benchmark');
  await expect(page.getByTestId('pi-bm-suite')).toContainText('104 / 104');
  await expect(page.getByTestId('pi-bm-ri10')).toContainText('scored: no');
  await expect(page.locator('main')).toContainText('plan default');
  await page.getByTestId('pi-bm-new').click();
  await page.getByTestId('pi-bm-mode').selectOption('realModel');
  await page.getByTestId('pi-bm-mandate').fill('44');
  await page.getByTestId('pi-bm-start').click();
  const confirm = page.getByRole('button', { name: 'Start run', exact: true });
  await expect(confirm).toBeDisabled();
  await page.getByTestId('typed-confirm').fill('RUN');
  await confirm.click();
  await expect(page.getByTestId('pi-bm-notice')).toContainText('Benchmark run queued.');
  expect(sent(engine, 'POST', '/benchmark/runs')[0].body).toMatchObject({
    mode: 'realModel',
    mandateId: 44,
    label: null,
  });
  // Contract §13: the confirmation's idempotency key (a double submit queues one run).
  expect(
    (sent(engine, 'POST', '/benchmark/runs')[0].body as { idempotencyKey?: string }).idempotencyKey,
  ).toMatch(/^console:pi:benchmark-run:/);
  await open(page, '/benchmark/runs/31');
  await expect(page.getByTestId('pi-bmr-family-commission-from-memory')).toContainText('4 / 5');
  await expect(page.getByTestId('pi-bmr-passrate')).toContainText('92.3 %');
  // Per-case results: the failed cases; inputs only for a retired case; a sealed case's expectation not shown.
  await expect(page.getByTestId('pi-bmc-case-commission-from-memory/one-fact-2')).toContainText(
    'failed',
  );
  await expect(page.getByTestId('pi-bmc-case-joint-losses/sound')).toHaveCount(0);
  await page.getByTestId('pi-bmc-case-commission-from-memory/one-fact-2').click();
  await expect(page.getByTestId('pi-bmc-inputs-commission-from-memory/one-fact-2')).toBeVisible();
  await expect(page.getByTestId('pi-bmc-inputs-renamed-duplicate/base')).toHaveCount(0);
  await expect(page.getByTestId('pi-bmc-expected-renamed-duplicate/base')).toContainText(
    'not shown to this viewer',
  );
  expect(sent(engine, 'GET', '/benchmark/runs/31/results')[0].query.get('passed')).toBe('false');
});

test('permission-refused role: portfolio.read only — no commission, no benchmark run; nothing written', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['portfolio.manage', 'portfolio.admin']);
  const engine = await mockInvestigateEngine(page);
  await open(page, '/observations');
  await page.getByTestId('pi-obs-fp-0a1b2c3d4e5f60718293').click();
  await expect(page.getByTestId('pi-obs-fp-fp-0a1b2c3d4e5f60718293')).toBeVisible();
  await expect(page.getByTestId('pi-obs-commission-fp-0a1b2c3d4e5f60718293')).toHaveCount(0);
  await open(page, '/benchmark');
  await expect(page.getByTestId('pi-bm-suite')).toBeVisible();
  await expect(page.getByTestId('pi-bm-new')).toHaveCount(0);
  expect(engine.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['portfolio.read', 'portfolio.manage', 'portfolio.admin']);
  const none = await mockInvestigateEngine(page);
  await page.goto(`${AREA}/commissions`, { waitUntil: 'commit' });
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  expect(none.calls.filter((c) => c.path.startsWith('/commissions'))).toHaveLength(0);
});

test('an engine without PI-4: "not available yet", never an error', async ({ page }) => {
  await mockInvestigateEngine(page, { investigateServed: false });
  await open(page, '/observations');
  await expect(page.getByTestId('pi-obs-unavailable')).toContainText('Not available yet');
  await open(page, '/commissions');
  await expect(page.getByTestId('pi-cms-unavailable')).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

const VIEWS = [
  '/observations',
  '/commissions',
  '/commissions/501',
  '/proposals',
  '/proposals/601',
  '/benchmark',
  '/benchmark/runs/31',
];

test('every PI-4 view: no WCAG 2.1 AA violations; times labelled UTC', async ({ page }) => {
  test.setTimeout(180_000);
  await mockInvestigateEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
    const unlabelled = await page.evaluate(() =>
      (
        (document.querySelector('main')?.innerText ?? '').match(
          /\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?! UTC)/g,
        ) ?? []
      ).slice(0, 3),
    );
    expect(unlabelled, `${v}: times without UTC`).toEqual([]);
  }
});

test('every PI-4 view at 200% zoom: no horizontal scroll; the new tabs are reachable by keyboard', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockInvestigateEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '/observations');
  for (const t of ['commissions', 'proposals', 'benchmark', 'observations']) {
    // At 720 px the kit's tab row moves what does not fit into More (rk-tab-nav): open it first.
    await revealTab(page, `pi-tab-${t}`);
    const tab = page.getByTestId(`pi-tab-${t}`);
    await tab.focus();
    await expect(tab).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/portfolio-intelligence/${t}$`));
  }
  await context.close();
});
