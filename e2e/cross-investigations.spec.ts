import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { CI_AREA, ciSent, mockInvestigationEngine } from './support/cross-investigations-engine';
import { mockDossierEngine } from './support/strategy-dossier-engine';
import { revealTab } from './support/area-tabs';

/**
 * SMX SX-6 cross-capability investigations end to end against a mocked engine: the list with its filters, one
 * investigation (cause, required evidence present / missing, actions within authority and their effects, the next budget,
 * the justification of a changed conclusion, the Critic's check), the stitched timeline per investigation and per strategy
 * (Studio, memory, Designer, Critic, portfolio, risk, execution, market — hidden items read as missing), the smx.manage
 * question typed INVESTIGATE with the engine's refusals, the links from the strategy dossier; axe, keyboard and 200 % zoom.
 * Under load each navigation waits for `commit` and then the page's main landmark.
 */
async function go(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}
const open = (page: Page, path: string) => go(page, `${CI_AREA}${path}`);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('list → one investigation: cause, evidence, actions within authority, budget, justification, Critic, timeline', async ({
  page,
}) => {
  const engine = await mockInvestigationEngine(page);
  await open(page, '');
  await expect(page.getByTestId('ci-l-row-71')).toContainText('Only execution costs changed');
  await expect(page.getByTestId('ci-l-row-72')).toContainText('incomplete');
  await page.getByTestId('ci-l-cause').selectOption('ExecutionCostOnly');
  await page.getByTestId('ci-l-apply').click();
  await expect
    .poll(() =>
      ciSent(engine, 'GET', '/investigations/list').some(
        (c) => c.query.get('cause') === 'ExecutionCostOnly',
      ),
    )
    .toBe(true);
  // The filter is in the URL (shareable, survives a reload).
  await expect(page).toHaveURL(/[?&]cause=ExecutionCostOnly/);
  await expect(page.getByTestId('ci-l-pager')).toBeVisible();
  await expect(page.getByTestId('ci-l-kpis')).toBeVisible();
  // UX gaps 2026-12-23: the figures are the engine's totals (the cause chips counted before the cause filter), and the
  // strategy is named.
  await expect(page.getByTestId('ci-l-kpi-applied')).toContainText('1 of 1');
  await expect(page.getByTestId('ci-l-strategy-71')).toHaveText('EURUSD H1 compression');
  const link = page.getByTestId('ci-l-link-71');
  await expect(link).toHaveAccessibleName('#71');
  await link.click();
  await expect(page).toHaveURL(/\/strategy-intelligence\/investigations\/71$/);
  await expect(page.getByTestId('ci-d-cause')).toHaveText('Only execution costs changed');
  await expect(page.getByTestId('ci-tab-list')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('ci-d-ev-execution-divergence')).toContainText(/present/i);
  await expect(page.getByTestId('ci-d-action-0')).toContainText(/applied/i);
  await expect(page.getByTestId('ci-d-action-0')).toContainText('RI investigation #301');
  await expect(page.getByTestId('ci-d-budget-selected')).toContainText('cost-assumption-update');
  await expect(page.getByTestId('ci-d-justified')).toContainText(/change justified/i);
  await expect(page.getByTestId('ci-d-verdict')).toContainText(/agrees/i);
  await expect(page.getByTestId('ci-d-check-execution-material')).toContainText('Fills 34 fills');
  await expect(page.getByTestId('ci-d-check-execution-material')).toContainText('Excess 66.7 %');
  await expect(page.getByTestId('ci-d-asked-from')).toHaveAttribute(
    'href',
    '/research-studio/intelligence/investigations/640',
  );
  await expect(page.getByTestId('ci-d-check-execution-material')).not.toContainText('34.000');
  await expect(page.getByTestId('ci-tl-withheld')).toContainText(
    'hidden from you or does not exist',
  );
  await page.getByTestId('ci-tl-area-execution').click();
  await expect(page.getByTestId('ci-tl-entries').locator('[data-ref]')).toHaveCount(1);
});

test('an incomplete case takes no action; a hidden investigation reads hidden or missing', async ({
  page,
}) => {
  await mockInvestigationEngine(page);
  await open(page, '/72');
  await expect(page.getByTestId('ci-d-incomplete')).toContainText('no downstream action');
  await expect(page.getByTestId('ci-d-ev-mechanism-failures')).toContainText(/missing/i);
  await expect(page.getByTestId('ci-d-verdict')).toContainText(/blocked/i);
  await open(page, '/99');
  await expect(
    page.getByText('This investigation is hidden from you or does not exist.'),
  ).toBeVisible();
  await open(page, '/strategies/1208');
  await expect(page.getByText('This strategy is hidden from you or does not exist.')).toBeVisible();
});

test('as-of lives in the URL: it survives opening another strategy and rides on every row link', async ({
  page,
}) => {
  const engine = await mockInvestigationEngine(page);
  const asOf = '2026-12-15T09:00:00.000Z';
  await open(page, `/strategies/1209?asOf=${encodeURIComponent(asOf)}`);
  await expect(page.getByTestId('ci-st-asof')).toHaveValue('2026-12-15T09:00');
  await expect
    .poll(() => ciSent(engine, 'GET', '/strategies/1209/timeline').map((c) => c.query.get('asOf')))
    .toContain(asOf);
  // Open another strategy: the route remounts, the as-of must come with it (release fix 2026-12-22).
  await page.getByTestId('ci-st-strategy').fill('1210');
  await page.getByTestId('ci-st-open').click();
  await expect(page).toHaveURL(/\/strategies\/1210\?asOf=/);
  await expect
    .poll(() => ciSent(engine, 'GET', '/strategies/1210/timeline').map((c) => c.query.get('asOf')))
    .toContain(asOf);
  await expect(page.getByTestId('ci-st-asof')).toHaveValue('2026-12-15T09:00');
  // The list reads it from the URL and carries it on the row links.
  await open(page, `?asOf=${encodeURIComponent(asOf)}`);
  await expect(page.getByTestId('ci-l-asof-notice')).toContainText('Viewing as known at');
  const href = await page.getByTestId('ci-l-link-71').getAttribute('href');
  expect(new URL(href!, 'http://x').searchParams.get('asOf')).toBe(asOf);
  await expect
    .poll(() =>
      ciSent(engine, 'GET', '/investigations/list').some((c) => c.query.get('asOf') === asOf),
    )
    .toBe(true);
});

test('the strategy timeline keeps its as-of: on every row link, and when another strategy is opened', async ({
  page,
}) => {
  const engine = await mockInvestigationEngine(page);
  const AT = '2026-12-15T09:00:00.000Z';
  await open(page, `/strategies/1209?asOf=${encodeURIComponent(AT)}`);
  await expect(page.getByTestId('ci-tl-entries')).toBeVisible();
  await expect
    .poll(() =>
      ciSent(engine, 'GET', '/strategies/1209/timeline').some((c) => c.query.get('asOf') === AT),
    )
    .toBe(true);
  await expect(page.getByTestId('ci-st-asof')).toHaveValue('2026-12-15T09:00');
  // every link in the view carries the as-of
  const links = page.getByTestId('ci-tl-entries').locator('a[href]');
  expect(await links.count()).toBeGreaterThan(0);
  for (const href of await links.evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? '')))
    expect(href, href).toContain(`asOf=${AT}`);
  await expect(page.getByTestId('ci-st-dossier')).toHaveAttribute('href', /asOf=/);
  await expect(page.getByTestId('ci-st-investigations')).toHaveAttribute('href', /asOf=/);
  // opening another strategy keeps the as-of (in the URL and in the request)
  await page.getByTestId('ci-st-strategy').fill('1208');
  await page.getByTestId('ci-st-open').click();
  await expect(page).toHaveURL(/\/investigations\/strategies\/1208\?asOf=/);
  await expect
    .poll(() =>
      ciSent(engine, 'GET', '/strategies/1208/timeline').some((c) => c.query.get('asOf') === AT),
    )
    .toBe(true);
});

test('smx.manage asks a question typed INVESTIGATE; the stored decision answers the same inputs; refusals in the engine words', async ({
  page,
}) => {
  const engine = await mockInvestigationEngine(page);
  await open(page, '/ask?strategyId=1209');
  await page.getByTestId('ci-a-question').fill('Why has it weakened since November?');
  await page.getByTestId('ci-a-review').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('never touches an order');
  const ask = dialog.getByRole('button', { name: 'Ask' });
  await expect(ask).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('INVESTIGATE');
  await ask.click();
  await expect(page.getByTestId('ci-a-context')).toContainText('investigations');
  await expect(page.getByTestId('ci-a-notice')).toContainText(
    'Only execution costs changed: Actions applied within authority',
  );
  await expect(page.getByTestId('ci-a-engine-message')).toContainText(
    'ExecutionCostOnly: ActionsApplied',
  );
  await expect(page.getByTestId('ci-a-open')).toHaveAttribute(
    'href',
    '/strategy-intelligence/investigations/73',
  );
  const body = ciSent(engine, 'POST', '/investigations')[0].body as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(['idempotencyKey', 'question', 'strategyId']);

  await page.getByTestId('ci-a-question').fill('Why has it weakened, again, since November?');
  await page.getByTestId('ci-a-review').click();
  await dialog.getByTestId('typed-confirm').fill('INVESTIGATE');
  await dialog.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByTestId('ci-a-notice')).toContainText('the stored decision answers');
  await expect(page.getByTestId('ci-a-notice')).toContainText('Stored decision');

  await page.getByTestId('ci-a-strategy').fill('1208');
  await page.getByTestId('ci-a-question').fill('Why has the twin weakened since November?');
  await page.getByTestId('ci-a-review').click();
  await dialog.getByTestId('typed-confirm').fill('INVESTIGATE');
  await dialog.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByTestId('ci-a-notice')).toContainText('hidden from you or does not exist');
});

test('without smx.manage there is no Ask tab and the ask route is refused', async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['smx.manage']);
  await mockInvestigationEngine(page);
  await open(page, '');
  await expect(page.getByTestId('ci-tab-ask')).toHaveCount(0);
  await page.goto(`${CI_AREA}/ask`);
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
});

test('the strategy dossier links to its investigations, the stitched timeline and the question', async ({
  page,
}) => {
  await mockDossierEngine(page);
  await mockInvestigationEngine(page);
  await go(page, '/strategy-intelligence/dossier/strategies/42');
  await expect(page.getByTestId('sd-d-investigations')).toHaveAttribute(
    'href',
    '/strategy-intelligence/investigations?strategyId=42',
  );
  await expect(page.getByTestId('sd-d-stitched')).toHaveAttribute(
    'href',
    '/strategy-intelligence/investigations/strategies/42',
  );
  await expect(page.getByTestId('sd-d-ask')).toHaveAttribute(
    'href',
    '/strategy-intelligence/investigations/ask?strategyId=42',
  );
  await expect(page.getByTestId('sd-d-timeline-stitched')).toBeVisible();
  // follow-ups 2026-12-23: the rail links into SX-2 (regime history with the dossier's symbol + timeframe, declines, comparisons)
  await expect(page.getByTestId('sd-d-market-records')).toHaveAttribute(
    'href',
    /\/strategy-intelligence\/market\/records\?strategyId=42&symbol=EURUSD&timeframe=H1/,
  );
  await expect(page.getByTestId('sd-d-market-declines')).toHaveAttribute(
    'href',
    '/strategy-intelligence/market/declines?strategyId=42',
  );
  await expect(page.getByTestId('sd-d-market-comparisons')).toHaveAttribute(
    'href',
    '/strategy-intelligence/market/comparisons?strategyId=42',
  );
});

const VIEWS = ['', '/71', '/72', '/strategies/1209', '/ask?strategyId=1209'];

test('every SX-6 view: no WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(180_000);
  await mockInvestigationEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});

test('every SX-6 view at 200% zoom: no horizontal scroll; tabs and area filters work by keyboard with a focus ring', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockInvestigationEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '');
  await revealTab(page, 'ci-tab-timeline');
  const tab = page.getByTestId('ci-tab-timeline');
  await tab.focus();
  const ring = await tab.evaluate((el) => {
    const s = getComputedStyle(el);
    return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
  });
  expect(ring, 'timeline tab focus ring').toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/strategy-intelligence\/investigations\/strategies$/);
  await open(page, '/strategies/1209');
  const area = page.getByTestId('ci-tl-area-market');
  await area.focus();
  await page.keyboard.press('Enter');
  await expect(area).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('ci-tl-entries').locator('[data-ref]')).toHaveCount(1);
  await context.close();
});

test('back-links: the list filters by the RI investigation or PI comparison a record is tied to', async ({
  page,
}) => {
  const engine = await mockInvestigationEngine(page);
  await open(page, '?researchInvestigationId=640');
  await expect(page.getByTestId('ci-l-row-71')).toBeVisible();
  await expect(page.getByTestId('ci-l-row-72')).toHaveCount(0);
  await expect
    .poll(() =>
      ciSent(engine, 'GET', '/investigations/list').at(-1)?.query.get('researchInvestigationId'),
    )
    .toBe('640');
  await open(page, '?portfolioComparisonId=9');
  await expect(page.getByTestId('ci-l-row-71')).toBeVisible();
  await expect
    .poll(() =>
      ciSent(engine, 'GET', '/investigations/list').at(-1)?.query.get('portfolioComparisonId'),
    )
    .toBe('9');
});
