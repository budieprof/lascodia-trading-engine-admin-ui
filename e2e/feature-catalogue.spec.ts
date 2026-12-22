import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { FC_AREA, fcSent, mockFeatureEngine } from './support/feature-catalogue-engine';
import { ok, paged } from '../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import { fcStatus } from '../src/app/features/strategy-intelligence/features/testing/feature-fixtures';

/**
 * SMX SX-3 feature catalogue end to end against a mocked engine: status with coverage gaps, the catalogue (filters, every
 * version), an entry's five facts (timing class with its reasons, lineage, search accounting, equivalents REPORTED never
 * merged, versions, evaluations, operational history), evaluations with their windows and the "forecast only" outcome, the
 * optional writes (declare and queue an evaluation — a diagnostic refused in the engine's words — `smx.manage`; rebuild
 * `smx.admin` with a typed word), a private study's feature hidden like a missing one, permission gating, axe (WCAG 2.1 AA),
 * keyboard and 200% zoom. Under load each navigation waits for `commit` and then the page's main landmark.
 */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${FC_AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('status: switches, coverage gaps with their missing keys, counts linked to the filtered catalogue', async ({
  page,
}) => {
  const engine = await mockFeatureEngine(page);
  await open(page, '');
  await expect(page.getByTestId('fc-cov-Symbolic')).toContainText('2 not catalogued');
  await expect(page.getByTestId('fc-cov-Symbolic')).toContainText('symbolic:901');
  await expect(page.getByTestId('fc-limits')).toContainText('search trials unknown');
  await page.getByTestId('fc-counts').getByRole('link', { name: '4' }).click();
  await expect(page).toHaveURL(/\/strategy-intelligence\/features\/entries\?timing=Diagnostic$/);
  await expect
    .poll(() => fcSent(engine, 'GET', '/entries/list').at(-1)?.query.get('timing'))
    .toBe('Diagnostic');
  await expect(page.getByTestId('fc-ent-row-44')).toContainText('Diagnostic');
  // the list's 0 is also what the engine sends for a feature never scanned: never shown as "0 equivalents"
  await expect(page.getByTestId('fc-ent-eq-44')).toContainText('none found or not scanned');
});

test('unknown is unknown: an empty equivalences page is not "novel" when no scan ran; a kind missing from coverage is unknown', async ({
  page,
}) => {
  const noScan = (c: { method: string; path: string }) => {
    if (c.method !== 'GET') return undefined;
    if (c.path === '/status')
      return {
        json: ok(
          fcStatus({
            lastScanAtUtc: null,
            coverage: { vector: { enumerated: 120, catalogued: 120, missing: [], complete: true } },
          }),
        ),
      };
    if (c.path === '/equivalences/list') return { json: ok(paged([])) };
    return undefined;
  };
  await mockFeatureEngine(page, { extra: noScan });
  await open(page, '/equivalences');
  await expect(page.getByTestId('rs-panel-empty')).toContainText('no equivalence scan has run yet');
  await expect(page.getByTestId('rs-panel-empty')).not.toContainText('novel on the populations');
  await open(page, '');
  await expect(page.getByTestId('fc-cov-Vector')).toContainText('120');
  await expect(page.getByTestId('fc-cov-Symbolic')).toContainText('unknown');
  await expect(page.getByTestId('fc-cov-Studio')).toContainText('neither complete nor missing');
});

test('catalogue filters go to the engine; an entry shows its five facts, equivalents (never merged), versions and history', async ({
  page,
}) => {
  const engine = await mockFeatureEngine(page);
  await open(page, '/entries');
  await expect(page.getByTestId('fc-ent-row-42')).toContainText('unknown'); // vector search trials: unknown, never 0
  await page.getByTestId('fc-ent-kind').selectOption('Studio');
  await page.getByTestId('fc-ent-all').check();
  await page.getByTestId('fc-ent-asof').fill('2026-12-01T00:00');
  await page.getByTestId('fc-ent-apply').click();
  await expect
    .poll(() => {
      const q = fcSent(engine, 'GET', '/entries/list').at(-1)?.query;
      return q ? `${q.get('kind')}|${q.get('currentOnly')}|${q.get('asOf')}` : '';
    })
    .toBe('Studio|false|2026-12-01T00:00:00.000Z');
  await page.getByTestId('fc-ent-row-41').getByRole('link').click();
  await expect(page.getByTestId('fc-e-timing')).toHaveText('Predictor');
  await expect(page.getByTestId('fc-e-reasons')).toContainText('known 0 min before the decision');
  await expect(page.getByTestId('fc-e-lineage')).toContainText(
    'fitted on authorised training rows',
  );
  await expect(page.getByTestId('fc-e-trials')).toContainText('18');
  await expect(page.getByTestId('fc-e-equivalents')).toContainText('a renamed copy');
  await expect(page.getByTestId('fc-e-equivalents')).toContainText('not a merge');
  await expect(page.getByTestId('fc-e-operational')).toContainText('releaseParityChecks');
  await page.getByTestId('fc-e-versions').getByRole('link', { name: 'v1' }).click();
  await expect(page.getByTestId('fc-e-superseded')).toContainText('superseded');
});

test('a private study’s feature (and a missing id) reads not found', async ({ page }) => {
  await mockFeatureEngine(page);
  await open(page, '/entries/45');
  await expect(page.getByTestId('rs-panel-notFound')).toBeVisible();
  await open(page, '/evaluations/99');
  await expect(page.getByTestId('rs-panel-notFound')).toBeVisible();
});

test('evaluations: forecast only is its own outcome with every window; a refusal keeps the engine’s reason', async ({
  page,
}) => {
  await mockFeatureEngine(page);
  await open(page, '/evaluations');
  await expect(page.getByTestId('fc-evs-row-81')).toContainText('forecast only');
  await expect(page.getByTestId('fc-evs-row-82')).toContainText('DIAGNOSTIC');
  await page.getByTestId('fc-evs-row-81').getByRole('link', { name: '#81' }).click();
  await expect(page.getByTestId('fc-ev-verdict')).toContainText('Forecast only');
  await expect(page.getByTestId('fc-ev-claim')).toContainText('unresolved');
  await expect(page.getByTestId('fc-ev-win-2')).toContainText('—');
  await open(page, '/evaluations/82');
  await expect(page.getByTestId('fc-ev-refusal')).toContainText('never evaluated as a predictor');
});

test('smx.manage: queue an evaluation on a picked revision, once per intent; a diagnostic is not offered', async ({
  page,
}) => {
  const engine = await mockFeatureEngine(page);
  await open(page, '/entries/41');
  // the picker lists frozen revisions; a search narrows it
  await page.getByTestId('fc-e-eval-rev-search').fill('gbpusd');
  await page.getByTestId('fc-e-eval-rev-search').press('Enter');
  await expect
    .poll(() => fcSent(engine, 'GET', '/revisions').some((c) => c.query.get('search') === 'gbpusd'))
    .toBe(true);
  await page.getByTestId('fc-e-eval-rev-search').fill('');
  await page.getByTestId('fc-e-eval-rev-search').press('Enter');
  await page.getByTestId('fc-e-eval-rev').selectOption('3');
  await expect(page.getByTestId('fc-e-eval-rev-detail')).toContainText('core, volatility');
  await page.getByTestId('fc-e-eval-windows').fill('5');
  await page.getByTestId('fc-e-eval-start').click();
  // a double click on the confirmation queues (and charges) once
  await page.getByRole('dialog').getByRole('button', { name: 'Queue evaluation' }).dblclick();
  await expect(page.getByTestId('fc-e-eval-notice')).toContainText(
    'Evaluation Queued (evaluation #83)',
  );
  const posts = fcSent(engine, 'POST', '/evaluations');
  expect(posts).toHaveLength(1);
  expect(posts[0].body).toEqual({
    candidateEntryId: 41,
    researchStudyRevisionId: 3,
    baseline: null,
    symbol: null,
    windows: 5,
    idempotencyKey: expect.stringMatching(/^fc-eval:/),
  });
  // a diagnostic: the engine refuses it, so the console does not offer it
  await open(page, '/entries/44');
  await expect(page.getByTestId('fc-e-diagnostic-note')).toContainText(
    'No evaluation can be queued',
  );
  await expect(page.getByTestId('fc-e-eval-form')).toHaveCount(0);
  expect(fcSent(engine, 'POST', '/evaluations')).toHaveLength(1);
});

test('smx.manage: declare — the timing preview, then the class the engine decided', async ({
  page,
}) => {
  const engine = await mockFeatureEngine(page);
  await open(page, '/declare');
  await page.getByTestId('fc-dec-name').fill('Fill slippage');
  await page.getByTestId('fc-dec-meaning').fill('Slippage at the fill explains cost.');
  await page.getByTestId('fc-dec-anchor-0').selectOption('fill');
  await expect(page.getByTestId('fc-dec-preview')).toContainText('Diagnostic');
  await page.getByTestId('fc-dec-review').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Declare' }).click();
  await expect(page.getByTestId('fc-dec-notice')).toContainText('Diagnostic (never a predictor)');
  const body = fcSent(engine, 'POST', '/declare')[0].body as { declaration: { name: string } };
  expect(body.declaration.name).toBe('Fill slippage');
  await page.getByTestId('fc-dec-notice').getByRole('link', { name: 'Open the entry' }).click();
  await expect(page).toHaveURL(/\/strategy-intelligence\/features\/entries\/44$/);
});

test('smx.admin: a rebuild needs the typed word; without the keys there is no rebuild, declare or evaluation form', async ({
  page,
}) => {
  const engine = await mockFeatureEngine(page);
  await open(page, '');
  await page.getByTestId('fc-rebuild').click();
  const dialog = page.getByRole('dialog');
  const go = dialog.getByRole('button', { name: 'Request rebuild' });
  await expect(go).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('REBUILD');
  await go.click();
  await expect(page.getByTestId('fc-rebuild-notice')).toContainText('next pass');
  expect(fcSent(engine, 'POST', '/rebuild')).toHaveLength(1);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['smx.admin', 'smx.manage']);
  await mockFeatureEngine(page);
  await open(page, '');
  await expect(page.getByTestId('fc-cov-Vector')).toBeVisible();
  await expect(page.getByTestId('fc-rebuild')).toHaveCount(0);
  await expect(page.getByTestId('fc-tab-declare')).toHaveCount(0);
  await open(page, '/entries/41');
  await expect(page.getByTestId('fc-e-meaning')).toBeVisible();
  await expect(page.getByTestId('fc-e-eval-form')).toHaveCount(0);
  await open(page, '/declare');
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
});

const VIEWS = [
  '',
  '/entries',
  '/entries/41',
  '/entries/44',
  '/equivalences',
  '/evaluations',
  '/evaluations/81',
  '/evaluations/82',
  '/declare',
];

test('every SX-3 view: no WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(180_000);
  await mockFeatureEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});

test('every SX-3 view at 200% zoom: no horizontal scroll; the tabs work by keyboard with a focus ring', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockFeatureEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '');
  for (const t of ['entries', 'evaluations']) {
    const tab = page.getByTestId(`fc-tab-${t}`);
    await tab.focus();
    const ring = await tab.evaluate((el) => {
      const s = getComputedStyle(el);
      return (
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
      );
    });
    expect(ring, `${t} focus ring`).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/strategy-intelligence/features/${t}$`));
  }
  await context.close();
});
