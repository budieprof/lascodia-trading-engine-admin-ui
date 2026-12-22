import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { mockSdEngine, sdSent, sdSettingsOn } from './support/sd-engine';

/**
 * Strategy discovery end to end against a mocked engine (plan §5.19, vision §3 "What it should feel like to use"):
 * module-off as the primary state, commissioning (an ambiguous request stops before it is sent; a refusal shows the
 * engine's reason), the brief, watching the search (pause through the confirmation, failed branches searchable), the
 * family tree, the builder (lock → new revision; why an incompatible block is unavailable), the result (recommended
 * action first; copy where downloads are blocked), the forecast, permission gating, axe and 200 % zoom.
 */
const AREA = '/research-studio';

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('start: module off leads; every switch listed; the history budget and compute allowance', async ({
  page,
}) => {
  await mockSdEngine(page);
  await open(page, '/discover');
  await expect(page.getByTestId('sd-module-off')).toContainText('switched off');
  await expect(page.getByTestId('sd-shell-off')).toBeVisible();
  await expect(page.getByTestId('sd-switch-capture')).toContainText('Off');
  await expect(page.getByTestId('sd-allowance-today')).toContainText('4 h 00 min');
  await expect(page.getByTestId('sd-history-EURUSD·H1')).toContainText('5 of 6');
  await expect(page.getByTestId('sd-commission-blocked')).toContainText('switched off');
});

test('commission: an ambiguous request stops before it is sent; a refused one shows the engine reason', async ({
  page,
}) => {
  const engine = await mockSdEngine(page, { settings: sdSettingsOn() });
  await open(page, '/discover');
  await page.getByTestId('sd-start-open-Improve').click();
  await page.getByTestId('sd-c-question').fill('41');
  await expect(page.getByTestId('sd-c-problems')).toContainText('strategy to improve');
  await expect(page.getByTestId('sd-c-submit')).toBeDisabled();
  await page.getByTestId('sd-c-design').fill('12');
  await page.getByTestId('sd-c-mandate').fill('5');
  await page.getByTestId('sd-c-parent').fill('1209');
  await page
    .getByTestId('sd-c-space')
    .fill(JSON.stringify({ schema: 'sd-space/1', symbol: 'EURUSD', chartTimeframe: 'H1' }));
  await page.getByTestId('sd-c-submit').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Commission' }).click();
  await expect(page.getByTestId('sd-c-refused')).toContainText('Already answered by finding #9.');
  expect(sdSent(engine, 'POST', '/campaigns')).toHaveLength(1);
});

test('brief → search → families: explanations, allowance, pause confirmed, failed branches searchable', async ({
  page,
}) => {
  const engine = await mockSdEngine(page, { settings: sdSettingsOn() });
  await open(page, '/campaigns/7');
  await expect(page.getByTestId('sd-campaign-capture')).toContainText(
    'Confirmation needs exposure capture',
  );
  await expect(page.getByTestId('sd-brief-mechanism')).toContainText('Liquidity builds');
  await expect(page.getByTestId('sd-brief-rivals')).toContainText('Costs explain');
  await expect(page.getByTestId('sd-brief-test')).toContainText('before costs');
  await expect(page.getByTestId('sd-brief-history')).toContainText('5 of 6 months');

  await page.getByTestId('sd-ctab-search').click();
  await expect(page.getByTestId('sd-attempt-102')).toContainText('SD2001');
  await page.getByTestId('sd-a-outcome').selectOption('rejected');
  await page.getByTestId('sd-a-apply').click();
  await expect
    .poll(() => sdSent(engine, 'GET', '/campaigns/7/attempts').at(-1)?.query.get('outcome'))
    .toBe('rejected');
  await page.getByTestId('sd-act-pause').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByTestId('sd-act-notice')).toContainText('Paused');
  expect(sdSent(engine, 'POST', '/campaigns/7/pause')).toHaveLength(1);

  await page.getByTestId('sd-ctab-families').click();
  await expect(page.getByTestId('sd-family-3')).toContainText('Rejected');
  await page.getByTestId('sd-family-2').getByRole('button').click();
  await expect(page.getByTestId('sd-fd-closest')).toContainText('EURUSD London Breakout');
  await expect(page.getByTestId('sd-trades-identity')).toContainText('Fills differ');
});

test('builder: lock a block → a new revision after the confirmation; an incompatible block says why', async ({
  page,
}) => {
  const engine = await mockSdEngine(page, { settings: sdSettingsOn() });
  await open(page, '/builder/31');
  await expect(page.getByTestId('sd-source')).toContainText('//@version=6');
  await page.getByTestId('sd-slot-exit.target').getByText('Other exit blocks').click();
  await expect(page.getByTestId('sd-why-exit.target-exit.trailing@1')).toContainText(
    'bar-count time limit',
  );
  await page.getByTestId('sd-lock-exit.target-Dependency').click();
  await expect(page.getByTestId('sd-builder-dirty')).toContainText('1 unsaved change');
  await page.getByTestId('sd-builder-save').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save as new revision' }).click();
  await expect(page.getByTestId('sd-builder-built')).toContainText('design #32');
  expect(sdSent(engine, 'POST', '/designs/31/revisions')).toHaveLength(1);
});

test('result and forecast: recommended action first; copy the source + manifest; leaving things alone compared', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockSdEngine(page, { settings: sdSettingsOn() });
  await open(page, '/campaigns/7/result');
  await expect(page.getByTestId('sd-result-recommended')).toContainText('Hand off');
  await expect(page.getByTestId('sd-result-counter')).toContainText('2024');
  await page.getByTestId('sd-export-copy').click();
  await expect(page.getByTestId('sd-export-status')).toContainText(
    'replay manifest are on the clipboard',
  );
  await open(page, '/campaigns/7/forecast');
  await expect(page.getByTestId('sd-forecast-unchanged')).toContainText(
    'Keep the portfolio without the candidate',
  );
  await expect(page.getByTestId('sd-forecast-verdict')).toContainText('Within the forecast');
});

test('without sd.read the pages are refused; without sd.campaign there are no live controls', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['sd.campaign']);
  await mockSdEngine(page, { settings: sdSettingsOn() });
  await open(page, '/campaigns/7/search');
  await expect(page.getByTestId('sd-act-pause')).toBeDisabled();
  await expect(page.getByTestId('sd-act-why')).toContainText('sd.campaign');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['sd.read']);
  await mockSdEngine(page);
  await page.goto(`${AREA}/discover`, { waitUntil: 'commit' });
  await expect(page.getByTestId('sd-start')).toHaveCount(0);
});

const VIEWS = [
  '/discover',
  '/campaigns',
  '/campaigns/7',
  '/campaigns/7/search',
  '/campaigns/7/families',
  '/campaigns/7/result',
  '/campaigns/7/forecast',
  '/builder/31',
  '/builder/31/compare/30',
];

test('axe: WCAG 2.1 AA on every view', async ({ page }) => {
  test.setTimeout(240_000);
  await mockSdEngine(page, { settings: sdSettingsOn() });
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
  await mockSdEngine(page, { settings: sdSettingsOn() });
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await context.close();
});
