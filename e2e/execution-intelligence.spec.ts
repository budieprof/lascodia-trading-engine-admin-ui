import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { EI_AREA, eiSent, mockExecutionEngine } from './support/execution-intelligence-engine';
import { ok } from '../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import { eiStatus } from '../src/app/features/strategy-intelligence/execution/testing/execution-fixtures';

/**
 * SMX SX-5 Execution Intelligence end to end against a mocked engine: status (and the smx.admin pass, typed ANALYSE),
 * chains (list and per-order detail: every stage with its clock, an unknown stage labelled unknown, costs re-added exactly,
 * a rejection kept hypothetical), the strategy decomposition (spread + delay + slippage + commission adding up exactly,
 * rejection / partial-fill rates apart and hypothetical) with the health input, divergences with their materiality
 * evidence, routes to the RI question, the cost replay (a dry run that writes nothing), permission gating, axe and 200 %
 * zoom. Under load each navigation waits for `commit` and then the page's main landmark.
 */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${EI_AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('status: switches, backlog and limitations; smx.admin runs the pass after typing ANALYSE', async ({
  page,
}) => {
  const engine = await mockExecutionEngine(page);
  await open(page, '');
  await expect(page.getByTestId('ei-st-backlog')).toContainText('1 parked');
  await expect(page.getByTestId('ei-st-limitations')).toContainText('market depth');
  await expect(page.getByTestId('ei-st-bar-fills')).toContainText('≥ 40 · your organisation');
  await page.getByTestId('ei-st-analyse-start').click();
  const dialog = page.getByRole('dialog');
  const run = dialog.getByRole('button', { name: 'Run the pass' });
  await expect(run).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('ANALYSE');
  await run.click();
  await expect(page.getByTestId('ei-st-result')).toContainText('3 written of 20 examined');
  expect(eiSent(engine, 'POST', '/admin/analyse')).toHaveLength(1);
});

test('while the module is off "Run the pass" is disabled with the reason; nothing is sent', async ({
  page,
}) => {
  const engine = await mockExecutionEngine(page, {
    extra: (c) =>
      c.method === 'GET' && c.path === '/status'
        ? { json: ok(eiStatus({ enabled: false, source: 'default' })) }
        : undefined,
  });
  await open(page, '');
  await expect(page.getByTestId('ei-st-analyse-start')).toBeDisabled();
  await expect(page.getByTestId('ei-st-analyse-off')).toContainText(
    'off for the organisation (default)',
  );
  expect(eiSent(engine, 'POST', '/admin/analyse')).toHaveLength(0);
});

test('without smx.admin there is no pass control', async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['smx.admin']);
  await mockExecutionEngine(page);
  await open(page, '');
  await expect(page.getByTestId('ei-st-counts')).toBeVisible();
  await expect(page.getByTestId('ei-st-analyse')).toHaveCount(0);
});

test('chains: list → one order; every stage with its clock, the unknown acknowledgement unknown, costs exact', async ({
  page,
}) => {
  const engine = await mockExecutionEngine(page);
  await open(page, '/chains');
  await expect(page.getByTestId('ei-ch-row-9002')).toContainText('no fill');
  // paper / live filter
  await page.getByTestId('ei-ch-venue').selectOption('live');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect
    .poll(() => eiSent(engine, 'GET', '/chains/list').some((c) => c.query.get('venue') === 'live'))
    .toBe(true);
  await page.getByTestId('ei-ch-row-9001').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/strategy-intelligence\/execution\/chains\/9001/);
  await expect(page.getByTestId('ei-cd-stage-quote')).toContainText(
    'broker tick time, received by the engine',
  );
  await expect(page.getByTestId('ei-cd-stage-acknowledgement')).toContainText('unknown');
  await expect(page.getByTestId('ei-cd-sum')).toContainText('the total, exactly');
  await open(page, '/chains/9002');
  await expect(page.getByTestId('ei-cd-hypothetical')).toContainText(
    'never charged as an execution cost',
  );
});

test('strategy decomposition: exact sum, materiality bars, hypothetical rates, the health input', async ({
  page,
}) => {
  const engine = await mockExecutionEngine(page);
  await open(page, '/strategy');
  await page.getByTestId('ei-st-strategy').fill('42');
  await page.getByTestId('ei-st-symbol').fill('eurusd');
  await page.getByTestId('ei-st-load').click();
  await expect(page.getByTestId('ei-dec-reconciliation')).toContainText('add up exactly');
  await expect(page.getByTestId('ei-dec-mat-sessions')).toContainText('≥ 5 (platform setting)');
  await expect(page.getByTestId('ei-dec-mat-fills')).toContainText('≥ 40 (your organisation)');
  // #42: the headline is derived from the same rows — 34 comparable fills against ≥ 40 is not material
  await expect(page.getByTestId('ei-dec-material')).toContainText('not material on these bars');
  await expect(page.getByTestId('ei-dec-verdict-source')).toContainText(
    'comparable fills 34 against ≥ 40',
  );
  await expect(page.getByTestId('ei-dec-verdict-disagrees')).toBeVisible();
  await expect(page.getByTestId('ei-dec-rate-Rejection')).toContainText('hypothetical');
  await expect(page.getByTestId('ei-st-health-61')).toContainText('execution deterioration');
  expect(eiSent(engine, 'GET', '/strategies/42/decomposition')[0].query.get('symbol')).toBe(
    'EURUSD',
  );
});

test('a routable divergence whose route names hidden research reads hidden, not "not routed" (F-4)', async ({
  page,
}) => {
  await mockExecutionEngine(page);
  await open(page, '/divergences');
  await expect(page.getByTestId('ei-dv-route-62')).toContainText(
    'hidden from you or does not exist',
  );
  await expect(page.getByTestId('ei-dv-route-61')).toContainText('route #11');
  await open(page, '/divergences/62');
  await expect(page.getByTestId('ei-dd-route-hidden')).toContainText(
    'hidden from you or does not exist',
  );
  await expect(page.getByTestId('ei-route-question')).toHaveCount(0);
});

test('divergence → its route → the RI question', async ({ page }) => {
  await mockExecutionEngine(page);
  await open(page, '/divergences');
  await page.getByTestId('ei-dv-row-61').getByRole('link').first().click();
  await expect(page.getByTestId('ei-dec-mat-excess')).toContainText('66.7 %');
  await expect(page.getByTestId('ei-dec-mat-excess')).toContainText('plan default');
  // every piece of evidence links: the order chains, then a chain revision as the analysis read it
  await expect(
    page.getByTestId('ei-dd-chain-orders').getByRole('link', { name: 'order #9001' }),
  ).toBeVisible();
  await page
    .getByTestId('ei-dd-chain-revisions')
    .getByRole('link', { name: 'revision #501' })
    .click();
  await expect(page).toHaveURL(/\/chains\/by-id\/501\?asOf=/);
  await expect(page.getByRole('heading', { name: /Chain revision #501/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('ei-route-question').getByRole('link')).toHaveAttribute(
    'href',
    '/research-studio/intelligence/questions/141',
  );
  await open(page, '/routes');
  await expect(page.getByTestId('ei-rt-row-11')).toContainText('Question #141');
});

test('cost replay: a dry run that writes nothing, decomposed exactly', async ({ page }) => {
  const engine = await mockExecutionEngine(page);
  await open(page, '/replay');
  await expect(page.getByTestId('ei-rp-dry-run')).toContainText('writes nothing');
  await page.getByTestId('ei-rp-strategy').fill('42');
  await page.getByTestId('ei-rp-symbol').fill('EURUSD');
  await page.getByTestId('ei-rp-earlier').fill('880');
  await page.getByTestId('ei-rp-run').click();
  await expect(page.getByTestId('ei-rp-check')).toContainText('decomposed exactly');
  expect(eiSent(engine, 'POST', '/replays/cost-assumptions')[0].body).toMatchObject({
    strategyId: 42,
    symbol: 'EURUSD',
    earlierBacktestRunId: 880,
    updatedBacktestRunId: null,
  });
});

test('without smx.read the area is refused', async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['smx.read']);
  await mockExecutionEngine(page);
  await open(page, '');
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
});

const VIEWS = [
  '',
  '/chains',
  '/chains/9001',
  '/chains/9002',
  '/strategy?strategyId=42&symbol=EURUSD',
  '/divergences',
  '/divergences/61',
  '/routes',
  '/replay',
];

test('every SX-5 view: no WCAG 2.1 AA violations; times labelled UTC', async ({ page }) => {
  test.setTimeout(240_000);
  await mockExecutionEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
    const unlabelled = await page.evaluate(() => {
      const main = document.querySelector('main')?.innerText ?? '';
      return (main.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?! UTC)/g) ?? []).slice(0, 3);
    });
    expect(unlabelled, `${v}: times without UTC`).toEqual([]);
  }
});

test('every SX-5 view at 200% zoom: no horizontal scroll; tabs reachable by keyboard with a focus ring', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockExecutionEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '');
  for (const t of ['chains', 'divergences']) {
    const tab = page.getByTestId(`ei-tab-${t}`);
    await tab.focus();
    const ring = await tab.evaluate((el) => {
      const s = getComputedStyle(el);
      return (
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
      );
    });
    expect(ring, `${t} focus ring`).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/strategy-intelligence/execution/${t}$`));
  }
  await context.close();
});
