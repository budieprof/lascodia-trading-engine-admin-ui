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
  await expect(page.getByTestId('fc-queued-link')).toHaveAttribute(
    'href',
    '/strategy-intelligence/features/evaluations?status=Queued',
  );
  await page.getByTestId('fc-counts').getByRole('link', { name: '4', exact: true }).click();
  await expect(page).toHaveURL(/\/strategy-intelligence\/features\/entries\?timing=Diagnostic$/);
  await expect
    .poll(() => fcSent(engine, 'GET', '/entries/list').at(-1)?.query.get('timing'))
    .toBe('Diagnostic');
  await expect(page.getByTestId('fc-ent-row-44')).toContainText('Diagnostic');
  // the engine's equivalentsState decides (UX gaps 2026-12-23): entry 44 was never scanned — "not scanned", never "0"
  await expect(page.getByTestId('fc-ent-eq-44')).toContainText('not scanned');
  await expect(page.getByTestId('fc-ent-eq-44')).not.toHaveText('0');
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
  // worded the redesign's way: never scanned, so no claim of novelty
  await expect(page.getByTestId('rs-panel-empty')).toContainText('Never scanned');
  await expect(page.getByTestId('rs-panel-empty')).toContainText('The equivalence scan has not run yet');
  await expect(page.getByTestId('rs-panel-empty')).toContainText('not a claim of novelty');
  await expect(page.getByTestId('rs-panel-empty')).not.toContainText('novel on the populations');
  await open(page, '');
  await expect(page.getByTestId('fc-cov-Vector')).toContainText('120');
  await expect(page.getByTestId('fc-cov-Symbolic')).toContainText('unknown');
  // neither complete nor missing: the last build did not report the kind
  await expect(page.getByTestId('fc-cov-Studio')).toContainText('the last build did not report this kind');
  await expect(page.getByTestId('fc-cov-Studio')).not.toContainText('complete');
  await expect(page.getByTestId('fc-cov-Studio')).not.toContainText('not catalogued');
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
  // filters are written to the URL (read back by other areas' deep links)
  await expect(page).toHaveURL(/kind=Studio/);
  await expect(page).toHaveURL(/all=true/);
  await page.getByTestId('fc-ent-link-41').click();
  await expect(page.getByTestId('fc-e-timing')).toContainText('Predictor');
  await expect(page.getByTestId('fc-e-reasons')).toContainText('known 0 min before the decision');
  await expect(page.getByTestId('fc-e-lineage')).toContainText(
    'fitted on authorised training rows',
  );
  await expect(page.getByTestId('fc-e-trials')).toContainText('18');
  await expect(page.getByTestId('fc-e-equivalents')).toContainText('renamed copy');
  await expect(page.getByTestId('fc-e-equivalents')).toContainText('not a merge');
  await expect(page.getByTestId('fc-e-operational')).toContainText('Release parity checks');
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
  await expect(page.getByTestId('fc-evs-row-81')).toContainText('Forecast only');
  await expect(page.getByTestId('fc-evs-row-82')).toContainText('DIAGNOSTIC');
  // the status chips are the engine's totals over the filter, and the revision link opens that revision in Studio
  await expect(page.getByTestId('fc-evs-tally-Completed')).toContainText('1');
  await expect(page.getByTestId('fc-evs-tally-Refused')).toContainText('1');
  await expect(page.getByTestId('fc-evs-revision-81')).toHaveAttribute('href', '/research-studio/7?tab=history&revision=3');
  await page.getByTestId('fc-evs-link-81').click();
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
  // the queue form opens from the header action; the picker lists frozen revisions; a search narrows it
  await page.getByTestId('fc-e-eval-open').click();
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
  // the confirm restates the pick and the charge
  await expect(page.getByRole('dialog')).toContainText('EURUSD H1 compression · r4');
  await expect(page.getByRole('dialog')).toContainText(
    'Charges 2 trials to the research ledger, never loads the holdout',
  );
  // a double click on the confirmation queues (and charges) once
  await page.getByRole('dialog').getByRole('button', { name: 'Queue evaluation' }).dblclick();
  await expect(page.getByTestId('fc-e-eval-notice')).toContainText(
    'Evaluation Queued (evaluation #83)',
  );
  // one idempotency key per queueing intent (a body field)
  const posts = fcSent(engine, 'POST', '/evaluations');
  expect(posts).toHaveLength(1);
  expect(posts[0].body).toEqual({
    candidateEntryId: 41,
    researchStudyRevisionId: 3,
    baseline: null,
    symbol: null,
    windows: 5,
    idempotencyKey: expect.stringMatching(/^console:feature-eval:e41:/),
  });
  // a diagnostic: the engine refuses it, so the action is not offered — disabled with the reason, the predictor variant named
  await open(page, '/entries/44');
  await expect(page.getByTestId('fc-e-diagnostic-note')).toBeVisible();
  await expect(page.getByTestId('fc-e-diagnostic-note')).toContainText(
    'No evaluation can be queued',
  );
  await expect(page.getByTestId('fc-e-eval-open')).toBeDisabled();
  await expect(page.getByTestId('fc-e-eval-reason')).toContainText('never evaluated as a predictor');
  await expect(page.getByTestId('fc-e-eval-form')).toHaveCount(0);
  expect(fcSent(engine, 'POST', '/evaluations')).toHaveLength(1);
  // the engine's typed refusal (e.g. a predictor reclassified by a rebuild) is shown in its words
  engine.extra = (c) =>
    c.method === 'POST' && c.path === '/evaluations'
      ? {
          json: {
            status: false,
            data: 82,
            responseCode: '-11',
            message:
              'features.diagnosticCandidate: the candidate depends on observations after the decision; evaluate its predictor variant',
          },
        }
      : undefined;
  await open(page, '/entries/41');
  await page.getByTestId('fc-e-eval-open').click();
  await page.getByTestId('fc-e-eval-rev').selectOption('3');
  await page.getByTestId('fc-e-eval-start').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Queue evaluation' }).click();
  const notice = page.getByTestId('fc-e-eval-notice');
  await expect(notice).toContainText('Refused (features.diagnosticCandidate)');
  await expect(notice).toHaveClass(/notice--info/);
  await expect(notice.getByRole('link', { name: 'evaluation #82' })).toHaveAttribute(
    'href',
    '/strategy-intelligence/features/evaluations/82',
  );
  expect(fcSent(engine, 'POST', '/evaluations')).toHaveLength(2);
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
  await page.getByRole('dialog').getByRole('button', { name: 'Declare', exact: true }).click();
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
  // admin / manage controls the person lacks are shown disabled with the key, never silently missing
  await expect(page.getByTestId('fc-rebuild')).toBeDisabled();
  await expect(page.getByTestId('fc-rebuild-reason')).toContainText('smx.admin');
  await expect(page.getByTestId('fc-tab-declare')).toHaveCount(0);
  await open(page, '/entries/41');
  await expect(page.getByTestId('fc-e-meaning')).toBeVisible();
  await expect(page.getByTestId('fc-e-eval-open')).toBeDisabled();
  await expect(page.getByTestId('fc-e-eval-reason')).toContainText('smx.manage');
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
