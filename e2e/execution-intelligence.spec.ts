import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { EI_AREA, eiSent, mockExecutionEngine } from './support/execution-intelligence-engine';
import { ok } from '../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  eiDivergence,
  eiDivergenceDetail,
  eiPersistence,
  eiStatus,
} from '../src/app/features/strategy-intelligence/execution/testing/execution-fixtures';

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

test('without smx.admin the pass control is shown disabled with the key it needs', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['smx.admin']);
  const engine = await mockExecutionEngine(page);
  await open(page, '');
  await expect(page.getByTestId('ei-st-counts')).toBeVisible();
  await expect(page.getByTestId('ei-st-analyse-start')).toBeDisabled();
  await expect(page.getByTestId('ei-st-analyse-why')).toContainText('smx.admin');
  expect(eiSent(engine, 'POST', '/admin/analyse')).toHaveLength(0);
});

test('switched off: the pass is disabled naming the switch, before any typing', async ({
  page,
}) => {
  const engine = await mockExecutionEngine(page, {
    extra: (c) =>
      c.method === 'GET' && c.path === '/status'
        ? { json: ok(eiStatus({ enabled: false })) }
        : undefined,
  });
  await open(page, '');
  await expect(page.getByTestId('ei-st-analyse-start')).toBeDisabled();
  await expect(page.getByTestId('ei-st-analyse-why')).toContainText('Switched off by an operator');
  await expect(page.getByTestId('ei-effective')).toContainText('Switched off by an operator');
  expect(eiSent(engine, 'POST', '/admin/analyse')).toHaveLength(0);
});

test('chains: list → one order; every stage with its clock, the unknown acknowledgement unknown, costs exact', async ({
  page,
}) => {
  const engine = await mockExecutionEngine(page);
  await open(page, '/chains');
  await expect(page.getByTestId('ei-ch-row-9002')).toContainText('no fill');
  // paper / live: one segmented control (Paper | Live | Both), applied on click
  await page.getByTestId('ei-ch-venue').getByRole('button', { name: 'Live' }).click();
  await expect
    .poll(() => eiSent(engine, 'GET', '/chains/list').some((c) => c.query.get('venue') === 'live'))
    .toBe(true);
  await expect(page).toHaveURL(/venue=live/);
  await page.getByTestId('ei-ch-link-9001').click();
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
  await page.getByTestId('ei-sg-strategy').fill('42');
  await page.getByTestId('ei-sg-symbol').fill('eurusd');
  await page.getByTestId('ei-sg-load').click();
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
  await expect(page.getByTestId('ei-sg-health-61')).toContainText('execution deterioration');
  // the headline is reconciled with the evidence (release fix): which bar decided, and the engine floor
  await expect(page.getByTestId('ei-dec-check-persistent')).toContainText(
    'not explained by the recorded bars',
  );
  await expect(page.getByTestId('ei-dec-mat-fills')).toContainText('engine floor');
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
  // gaps round 2: its chains span two classifications, accounts and signals — the SX-2 link falls back to the window and says so
  await expect(page.getByTestId('ei-dv-market-records')).toHaveAttribute(
    'href',
    /\/market\/records\?strategyId=42&symbol=EURUSD&from=.+&to=.+&asOf=/,
  );
  await expect(page.getByTestId('ei-dv-market-records-note')).toContainText(
    "Approximate — the strategy's labels over the analysed window: no single regime classification (its chains span 2 classifications)",
  );
  await expect(page.getByTestId('ei-dv-market-comparisons-note')).toContainText(
    'its chains span 2 trading accounts',
  );
});

test('divergence → its route → the RI question', async ({ page }) => {
  await mockExecutionEngine(page);
  await open(page, '/divergences');
  await page.getByTestId('ei-dv-link-61').click();
  await expect(page.getByTestId('ei-dec-mat-excess')).toContainText('66.7 %');
  await expect(page.getByTestId('ei-dec-mat-excess')).toContainText('plan default');
  // gaps round 2: the chains share one account, signal and regime classification, so the SX-2 link is exact
  await expect(page.getByTestId('ei-dv-market-records')).toHaveAttribute(
    'href',
    /\/strategy-intelligence\/market\/records\?strategyId=42&tradingAccountId=7&tradeSignalId=3101&classificationKey=EURUSD%7CH1%7C7781&asOf=/,
  );
  await expect(page.getByTestId('ei-dv-market-records-note')).toHaveCount(0);
  await expect(page.getByTestId('ei-dv-market-comparisons')).toHaveAttribute(
    'href',
    /\/market\/comparisons\?tradingAccountId=7&strategyId=42/,
  );
  await expect(page.getByTestId('ei-dv-market-declines')).toHaveAttribute(
    'href',
    /\/market\/declines\?strategyId=42/,
  );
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
  // a route deep link (?id=) opens that route
  await open(page, '/routes?id=11');
  await expect(page.getByTestId('ei-rt-detail')).toContainText('Route #11');
});

test("UX gaps: venue and totals are the engine's; a route opens by id; backlog age, pip size and the deciding bar", async ({
  page,
}) => {
  const engine = await mockExecutionEngine(page, {
    extra: (c) =>
      c.method === 'GET' && c.path === '/divergences/63'
        ? {
            json: ok(
              eiDivergenceDetail({
                divergence: eiDivergence({
                  id: 63,
                  persistent: false,
                  pipSize: 0.0001,
                  persistence: eiPersistence(),
                }),
              }),
            ),
          }
        : undefined,
  });
  // Status: the backlog age is the engine's, measured to its own read time.
  await open(page, '');
  await expect(page.getByTestId('ei-st-backlog')).toContainText('oldest waiting 3 min 00 s');
  // Divergences: the class chips and the summary are the engine's totals over every page; the venue goes to the engine.
  await open(page, '/divergences');
  await expect(page.getByTestId('ei-dv-totals')).toContainText('7 analyses match');
  await expect(page.getByTestId('ei-dv-class')).toContainText('Economic change · 2');
  await page.getByTestId('ei-dv-venue').getByRole('button', { name: 'Paper' }).click();
  await expect
    .poll(() =>
      eiSent(engine, 'GET', '/divergences/list').some((c) => c.query.get('venue') === 'paper'),
    )
    .toBe(true);
  await expect(page.getByText('on this page')).toHaveCount(0);
  // Routes: the state chips are the engine's totals; a route not on the page opens by id; a hidden one reads hidden, no Retry.
  await open(page, '/routes');
  await expect(page.getByTestId('ei-rt-totals')).toContainText('3 routes visible to you');
  await expect(page.getByTestId('ei-rt-state')).toContainText('Routed · 2');
  await open(page, '/routes?id=12');
  await expect(page.getByTestId('ei-rt-detail')).toContainText('Route #12');
  expect(eiSent(engine, 'GET', '/routes/12')).toHaveLength(1);
  await open(page, '/routes?id=13');
  await expect(page.getByTestId('ei-rt-detail-state')).toContainText(
    'Hidden from you or does not exist',
  );
  await expect(page.getByTestId('ei-rt-detail').getByRole('button', { name: 'Retry' })).toHaveCount(
    0,
  );
  // Divergence detail: which bar decided "persistent" and the analysis's pip size, as the engine sent them.
  await open(page, '/divergences/63');
  await expect(page.getByTestId('ei-dec-check-persistent')).toContainText(
    'Not persistent: decided by the fills bar',
  );
  await expect(page.getByTestId('ei-dec-check-persistent')).toContainText(
    'comparable fills 34 < 40',
  );
  await expect(page.getByTestId('ei-dec-pip')).toContainText('Pip size 0.0001');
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
  '/chains/by-id/501?asOf=2026-12-21T09:00:00Z',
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
  // the replay RESULT (two tables + the bridge), not only the empty form
  await open(page, '/replay?strategyId=42&symbol=EURUSD');
  await page.getByTestId('ei-rp-run').click();
  await expect(page.getByTestId('ei-rp-check')).toContainText('decomposed exactly');
  expect(await pageOverflow(page), 'replay result scrolls sideways at 200%').toBeLessThanOrEqual(0);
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
