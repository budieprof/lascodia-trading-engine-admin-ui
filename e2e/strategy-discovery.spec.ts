import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { mockSdEngine, sdSent, sdSettingsOn } from './support/sd-engine';

/**
 * Strategy discovery end to end against a mocked engine (plan §5.19, vision §3 "What it should feel like to use"):
 * module-off as the primary state, commissioning (an ambiguous request stops before it is sent; a refusal shows the
 * engine's reason), the brief, watching the search (pause through the confirmation, failed branches searchable), the
 * family tree, the builder (lock → new revision; why an incompatible block is unavailable; an evaluation on a chosen
 * window), compare on a window, the result (recommended action first; copy where downloads are blocked), the forecast,
 * permission gating, axe and 200 % zoom. The mock answers with the engine's wire shapes (`support/sd-engine.ts`).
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
  await expect(page.getByTestId('sd-switch-effective-builderEnabled')).toContainText(
    'off on the platform',
  );
  await expect(page.getByTestId('sd-allowance-today')).toContainText('4 h 00 min');
  await page.getByTestId('sd-h-symbol').fill('EURUSD');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByTestId('sd-history-EURUSD·H1')).toContainText('5 of 6');
  await expect(page.getByTestId('sd-commission-blocked')).toContainText('not effective');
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
  await page.getByTestId('sd-c-space').fill(
    JSON.stringify({
      schema: 'sd-space/1',
      symbol: 'EURUSD',
      chartTimeframe: 'H1',
      side: 'Both',
      locks: [],
      allowed: { Exit: ['exit.time@1'] },
      methods: ['BaselineParent', 'Evolutionary'],
      caps: {
        maxAttempts: 240,
        maxPerFamily: 60,
        maxFamilies: 4,
        maxChallenges: 8,
        maxFinalists: 1,
        maxComputeSeconds: 14400,
        maxElapsedHours: 12,
        controlShare: 0.15,
        unrelatedShare: 0.1,
      },
      folds: { scheme: 'time-ordered', count: 5, embargoPct: 10 },
      seedSchedule: { algorithm: 'splitmix64', root: 'sha256(designSpaceHash)' },
    }),
  );
  await expect(page.getByTestId('sd-c-problems')).toHaveCount(0);
  await page.getByTestId('sd-c-submit').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  // Until the market-condition labels cover older history, the person must accept what a campaign can and cannot find.
  await expect(dialog.getByRole('button', { name: 'Commission' })).toBeDisabled();
  await dialog.getByTestId('sd-c-label-accept').check();
  await dialog.getByRole('button', { name: 'Commission' }).click();
  await expect(page.getByTestId('sd-c-refused')).toContainText('Already answered by finding #9.');
  const sent = sdSent(engine, 'POST', '/campaigns');
  expect(sent).toHaveLength(1);
  // The design space and the selection rule go as JSON objects.
  expect((sent[0].body as { designSpace: { schema: string } }).designSpace.schema).toBe(
    'sd-space/1',
  );
  expect((sent[0].body as { selectionRule: { schema: string } }).selectionRule.schema).toBe(
    'sd-select/1',
  );
  // "Fill a portfolio need" goes through Portfolio Intelligence, not this form.
  await expect(page.getByTestId('sd-start-pi-note')).toContainText('Portfolio Intelligence');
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
  expect(sdSent(engine, 'GET', '/designs/31/compare/30')).toHaveLength(0);
  await page.getByTestId('sd-fd-compare').click();
  await expect(page.getByTestId('sd-trades-identity')).toContainText('Fills differ');
  expect(sdSent(engine, 'GET', '/families/2').length).toBeGreaterThan(0);
  const cmp = sdSent(engine, 'GET', '/designs/31/compare/30').at(-1)!;
  expect(cmp.query.get('fromUtc')).toBe('2024-01-01T00:00:00Z');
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
  // The lock verdicts come back on the build response.
  await expect(page.getByTestId('sd-builder-verdicts')).toContainText('entry.trigger');
});

test('builder: a development evaluation runs on the chosen window; compare needs one too', async ({
  page,
}) => {
  const engine = await mockSdEngine(page, { settings: sdSettingsOn() });
  await open(page, '/builder/31');
  await page.getByTestId('sd-eval-from').fill('2024-01-01');
  await page.getByTestId('sd-eval-to').fill('2025-12-31');
  await page.getByTestId('sd-builder-evaluate').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Run a development evaluation' })
    .click();
  await expect(page.getByTestId('sd-builder-exec')).toContainText('2 fills');
  expect(sdSent(engine, 'POST', '/designs/31/evaluate')[0].body).toEqual({
    fromUtc: '2024-01-01T00:00:00.000Z',
    toUtc: '2025-12-31T00:00:00.000Z',
  });

  await open(page, '/builder/31/compare/30');
  await expect(page.getByTestId('sd-compare-trades')).toContainText('Choose a development window');
  expect(sdSent(engine, 'GET', '/designs/31/compare/30')).toHaveLength(0);
  await page.getByTestId('sd-cmp-from').fill('2024-01-01');
  await page.getByTestId('sd-cmp-to').fill('2025-12-31');
  await page.getByTestId('sd-cmp-run').click();
  await expect(page.getByTestId('sd-trades-identity')).toContainText('Fills differ');
});

test('result and forecast: recommended action first; download then copy with the manifest digest; no forecast yet', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockSdEngine(page, { settings: sdSettingsOn() });
  await open(page, '/campaigns/7/result');
  await expect(page.getByTestId('sd-result-recommended')).toContainText('Hand off');
  await expect(page.getByTestId('sd-result-counter')).toContainText('2024');
  await expect(page.getByTestId('sd-result-effect')).toContainText('probability');
  await expect(page.getByTestId('sd-result-confirmation')).toContainText('Confirmed');
  await page.getByTestId('sd-export-copy').click();
  await expect(page.getByTestId('sd-export-status')).toContainText('hashes are on the clipboard');
  await open(page, '/campaigns/7/forecast');
  // The engine sends no forecast until PI-5 Observe is wired: an empty state, never a guess.
  await expect(page.getByTestId('rs-panel-empty')).toContainText('registered at handoff');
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
  '/builder/31/compare/30?from=2024-01-01&to=2025-12-31',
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
