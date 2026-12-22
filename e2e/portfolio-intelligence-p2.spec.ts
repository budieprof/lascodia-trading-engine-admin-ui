import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { mockAuthorEngine } from './support/pi-author-engine';
import { AREA } from './support/pi-engine';

/**
 * Roadmap P2 "compare from a frozen start" and the PI-3 stress re-simulation (engine feat/ri 2da30212e, the final contract) end to end
 * against the mocked engine: the deferral for want of evidence with the smallest next observation, InsufficientEvidence as its
 * own verdict, the frozen terms, the account bridge per alternative (residual 0), the joint-removal interaction, Recorded vs
 * Hypothetical fills in the alternatives, the divergence inspector, its table and its CSV export, and the stress run's
 * simulation mode and reason per scenario. axe, keyboard and 200% zoom. Each navigation waits for `commit`, then the main
 * landmark.
 */

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('a deferred comparison: insufficient evidence, the next observation, frozen terms, the account bridge and the joint interaction', async ({
  page,
}) => {
  await mockAuthorEngine(page);
  await open(page, '/comparisons/95');
  await expect(page.getByTestId('pi-cmp-deferred-evidence')).toContainText(
    'Deferred for want of evidence',
  );
  await expect(page.getByTestId('pi-cmp-deferred-evidence')).toContainText('1 more needed');
  await expect(page.getByTestId('pi-cmp-insufficient')).toContainText('insufficient evidence');
  await expect(page.getByTestId('pi-alt-fill-rule')).toContainText('Hypothetical');
  await page.getByTestId('pi-cmp-view-evidence').click();
  await expect(page.getByTestId('pi-p2-frozen-digest')).toContainText('f0f0f0f0');
  await expect(page.getByTestId('pi-p2-bridge-3')).toContainText('−800 = +4,800 − 1,300 − 4,300');
  await expect(page.getByTestId('pi-p2-bridge-residual-3')).toContainText('0 — rebuilt');
  await expect(page.getByTestId('pi-p2-joint-joint:S1+S3')).toContainText(
    'never add the single figures',
  );
  await expect(page.getByTestId('pi-p2-suff-3')).toContainText('Smallest useful next observation');
});

test('fills are labelled recorded / hypothetical in the inspector and the table, and the ENGINE export carries them', async ({
  page,
}) => {
  await mockAuthorEngine(page);
  await open(page, '/comparisons/95');
  await page.getByTestId('pi-cmp-view-divergence').click();
  await expect(page.getByTestId('pi-div-first').getByTestId('pi-div-fills')).toContainText(
    'alternative: hypothetical',
  );
  await expect(page.getByTestId('pi-div-fill-1')).toContainText('recorded · hypothetical');
  await expect(page.getByTestId('pi-div-fill-2')).toContainText('recorded · not filled');
  const download = page.waitForEvent('download');
  await page.getByTestId('pi-div-export').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/comparison-95-all\.csv$/);
  // the engine's notes are shown, never hidden
  await expect(page.getByTestId('pi-div-export-note')).toContainText('no decision rows');
  await expect(page.getByTestId('pi-div-export-result')).toContainText('3 row(s) exported');
  const path = await file.path();
  const { readFile } = await import('node:fs/promises');
  const text = await readFile(path!, 'utf8');
  expect(text).toContain('baselineFill,alternativeFill,fillOrigin,fillBasis');
  expect(text).toContain('fills,403,1,Reduce momentum,Proposal');
  expect(text).toContain('hypothetical,"resized: recorded 10 lots, replayed 5"');
});

test('a stress run states its simulation mode and the reason per scenario; stressed fills are hypothetical', async ({
  page,
}) => {
  await mockAuthorEngine(page);
  await open(page, '/stress-runs/66');
  await expect(page.getByTestId('pi-sr-sim-mode')).toContainText('StoredStream');
  await expect(page.getByTestId('pi-sr-sim-reason')).toContainText('nothing to re-simulate');
  await expect(page.getByTestId('pi-sr-scenario-mode-ReducedCapacity')).toContainText(
    'stored-stream fallback',
  );
  await expect(page.getByTestId('pi-sr-scenario-sim-ReducedCapacity')).toContainText(
    'nothing to re-simulate',
  );
  await expect(page.getByTestId('pi-sr-fills-ReducedCapacity-1')).toContainText(
    '0 recorded · 4 hypothetical',
  );
  // a delayed-fill stress with no bar source, then a reduced-capacity run bound by open risk and margin
  await open(page, '/stress-runs/68');
  await expect(page.getByTestId('pi-sr-scenario-mode-ReducedCapacity')).toContainText(
    'no bar source',
  );
  await open(page, '/stress-runs/67');
  await expect(page.getByTestId('pi-sr-scenario-mode-ReducedCapacity')).toContainText(
    're-simulated',
  );
  await expect(page.getByTestId('pi-sr-capacity-ReducedCapacity-1')).toContainText('open risk');
  await expect(page.getByTestId('pi-sr-capacity-ReducedCapacity-2')).toContainText('margin use');
});

test('P2 views: no WCAG 2.1 AA violations; keyboard to the evidence view; no horizontal scroll at 200%', async ({
  browser,
  page,
}) => {
  test.setTimeout(180_000);
  await mockAuthorEngine(page);
  for (const v of ['/comparisons/95', '/stress-runs/66']) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
  await open(page, '/comparisons/95');
  const evidence = page.getByTestId('pi-cmp-view-evidence');
  await evidence.focus();
  await page.keyboard.press('Enter');
  await expect(evidence).toHaveAttribute('aria-selected', 'true');
  // the view is deep-linkable: a reload keeps it (it used to fall back to Alternatives)
  await expect(page).toHaveURL(/view=evidence/);
  await page.reload();
  await expect(page.getByTestId('pi-cmp-view-evidence')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('pi-p2-frozen-digest')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await axeViolations(page)).toEqual([]);

  const context = await browser.newContext(VIEWPORTS.zoom200);
  const zoomed = await context.newPage();
  await signIn(zoomed);
  await mockAuthorEngine(zoomed);
  for (const v of ['/comparisons/95', '/stress-runs/66']) {
    await open(zoomed, v);
    await zoomed.waitForLoadState('networkidle');
    expect(await pageOverflow(zoomed), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await context.close();
});
