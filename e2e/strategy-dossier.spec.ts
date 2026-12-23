import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn } from './support/console-session';
import { SD_AREA, mockDossierEngine, sdSent } from './support/strategy-dossier-engine';

/**
 * SMX SX-4 strategy dossier end to end against a mocked engine: status, the per-strategy dossier (admission versions,
 * retirement reviews — the mandatory response first, the diagnosis among five situations or insufficient evidence, negative
 * knowledge, reopen triggers linked to RI-10 stops), the lists with their filters, rehabilitation detail with its
 * eligibility checks, and the smx.manage proposal — a NEW paused draft, never a reactivation, typed PROPOSE — with a
 * refusal shown with its checks; permission gating, axe, keyboard and 200 % zoom. Under load each navigation waits for
 * `commit` and then the page's main landmark.
 */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${SD_AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('status: coverage, awaiting reviews and every situation', async ({ page }) => {
  const engine = await mockDossierEngine(page);
  await open(page, '');
  await expect(page.getByTestId('sd-st-covered')).toContainText('11 of 12');
  await expect(page.getByTestId('sd-st-sit-InsufficientEvidence')).toContainText('1');
  await expect(page.getByTestId('sd-st-sit-FeedCorrection')).toContainText('0');
  // Each count opens the list it counts: the retirements list reads `state` from the URL.
  await page.getByTestId('sd-st-go-awaiting').click();
  await expect(page).toHaveURL(/retirements\?state=AwaitingMandatoryResponse/);
  await expect
    .poll(() =>
      sdSent(engine, 'GET', '/retirements/list').some(
        (c) => c.query.get('state') === 'AwaitingMandatoryResponse',
      ),
    )
    .toBe(true);
});

test('dossier: admission versions, reviews with negative knowledge and RI-10 stop links, as of an instant', async ({
  page,
}) => {
  const engine = await mockDossierEngine(page);
  await open(page, '/strategies');
  await page.getByTestId('sd-d-strategy').fill('42');
  await page.getByTestId('sd-d-asof').fill('2026-12-20T12:00');
  await page.getByTestId('sd-d-open').click();
  await expect(page).toHaveURL(/\/strategy-intelligence\/dossier\/strategies\/42\?asOf=/);
  await expect(page.getByTestId('sd-adm-backfilled')).toBeVisible();
  // unknown is unknown, never 0: the backfilled envelope records no evidence-trade count
  await expect(page.getByTestId('sd-adm-evidence-300')).toContainText('evidence trades unknown');
  await expect(page.getByTestId('sd-adm-evidence-301')).toContainText('240 evidence trades');
  // UX gaps 2026-12-23: the engine's reason, its discovery link and the candidate's name on the timeline.
  await expect(page.getByTestId('sd-adm-evidence-300')).toContainText('no evidence trial');
  await expect(page.getByTestId('sd-d-discovery-discovery-admission')).toHaveAttribute(
    'href',
    '/strategy-intelligence/discovery/admissions/905',
  );
  await expect(page.getByTestId('sd-d-tl-strategy-rehabilitation-71')).toContainText('EURUSD H1 compression · London');
  await expect(page.getByTestId('sd-ret-negative-501')).toContainText('does not precede expansion');
  await expect(page.getByTestId('sd-ret-awaiting-502')).toBeVisible();
  await expect(page.getByTestId('sd-ret-stop-7')).toHaveAttribute(
    'href',
    '/research-studio/intelligence/stops/7',
  );
  expect(
    sdSent(engine, 'GET', '/dossier/42').some((c) =>
      c.query.get('asOf')?.startsWith('2026-12-20T12:00'),
    ),
  ).toBe(true);
  await open(page, '/strategies/9');
  await expect(page.getByTestId('rs-panel-notFound')).toBeVisible();
});

test('lists: admissions (backfilled filter), retirements (situation filter), rehabilitations → detail with eligibility', async ({
  page,
}) => {
  const engine = await mockDossierEngine(page);
  await open(page, '/admissions');
  await page.getByTestId('sd-a-backfilled').selectOption('true');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect
    .poll(() =>
      sdSent(engine, 'GET', '/strategy-admissions/list').some(
        (c) => c.query.get('backfilled') === 'true',
      ),
    )
    .toBe(true);
  await expect(page.getByTestId('sd-a-row-300')).toBeVisible();
  await open(page, '/retirements');
  await page.getByTestId('sd-r-situation').selectOption('MechanismFailed');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('sd-r-row-501')).toContainText('Mechanism failed');
  await open(page, '/rehabilitations');
  // Rows now carry several links (review, strategy, draft): click the row's own record link by its id.
  await page.getByTestId('sd-h-link-72').click();
  await expect(page.getByTestId('sd-rh-new-draft')).toContainText('No candidate was created');
  await expect(page.getByTestId('sd-elig-changes-what-trades')).toContainText('Failed');
});

test('rehabilitation filters (CG-X8) from the dossier and a review; a withheld record reads hidden or missing (CG-X6)', async ({
  page,
}) => {
  const engine = await mockDossierEngine(page);
  await open(page, '/strategies/42');
  await page.getByTestId('sd-d-rehabs-created').click();
  await expect(page).toHaveURL(/rehabilitations\?candidateStrategyId=42/);
  await expect
    .poll(() =>
      sdSent(engine, 'GET', '/rehabilitations/list').some(
        (c) => c.query.get('candidateStrategyId') === '42',
      ),
    )
    .toBe(true);
  await open(page, '/strategies/42');
  await page.getByTestId('sd-ret-rehabs-501').click();
  await expect(page.getByTestId('sd-h-row-71')).toBeVisible();
  await expect(page.getByTestId('sd-h-row-72')).toBeVisible();
  expect(
    sdSent(engine, 'GET', '/rehabilitations/list').some(
      (c) => c.query.get('retirementId') === '501',
    ),
  ).toBe(true);
  await page.getByTestId('sd-h-candidate').fill('77');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('sd-h-row-71')).toBeVisible();
  await expect(page.getByTestId('sd-h-row-72')).toHaveCount(0);
  await open(page, '/rehabilitations/99');
  await expect(page.getByTestId('rs-panel-notFound')).toContainText(
    'hidden from you or does not exist',
  );
  await open(page, '/strategies/9');
  await expect(page.getByTestId('rs-panel-notFound')).toContainText(
    'hidden from you or does not exist',
  );
});

test('smx.manage proposes a rehabilitation: a NEW paused draft, typed PROPOSE; a reactivation is refused with its checks', async ({
  page,
}) => {
  const engine = await mockDossierEngine(page);
  await open(page, '/retirements/501');
  await page.getByTestId('sd-ret-propose-501').click();
  await expect(page).toHaveURL(/rehabilitations\/propose\?retirementId=501/);
  await expect(page.getByTestId('sd-p-new-draft')).toContainText('never reactivates');
  await page
    .getByTestId('sd-p-premise')
    .fill('Gate the compression entry on the London session only, where it held.');
  await page.getByTestId('sd-p-change-Scope').check();
  await page.getByTestId('sd-p-review-btn').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('NEW strategy (Draft, Paused)');
  const go = dialog.getByRole('button', { name: 'Propose' });
  await expect(go).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('PROPOSE');
  await go.click();
  await expect(page.getByTestId('sd-p-notice')).toContainText('Draft, Paused');
  expect(sdSent(engine, 'POST', '/rehabilitations')[0].body).toMatchObject({
    retirementRecordId: 501,
    premiseChanges: ['Scope'],
  });

  await page
    .getByTestId('sd-p-premise')
    .fill('An identical configuration, just switched back on again please.');
  await page.getByTestId('sd-p-change-Scope').check();
  await page.getByTestId('sd-p-review-btn').click();
  await page.getByRole('dialog').getByTestId('typed-confirm').fill('PROPOSE');
  await page.getByRole('dialog').getByRole('button', { name: 'Propose' }).click();
  await expect(page.getByTestId('sd-p-notice')).toContainText('reactivation');
  await expect(page.getByTestId('sd-elig-changes-what-trades')).toContainText('Failed');
});

test('without smx.manage there is no proposal action and the propose route is refused', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['smx.manage']);
  await mockDossierEngine(page);
  await open(page, '/retirements/501');
  await expect(page.getByTestId('sd-retirement-501')).toBeVisible();
  await expect(page.getByTestId('sd-ret-propose-501')).toHaveCount(0);
  // Never silently vanished: shown disabled, naming the key.
  await expect(page.getByTestId('sd-ret-propose-off-501')).toContainText('smx.manage');
  await open(page, '/rehabilitations');
  await expect(page.getByTestId('sd-h-propose')).toHaveCount(0);
  await expect(page.getByTestId('sd-h-propose-off')).toContainText('smx.manage');
  await page.goto(`${SD_AREA}/rehabilitations/propose`);
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
});

const VIEWS = [
  '',
  '/strategies/42',
  '/admissions',
  '/admissions/301',
  '/retirements',
  '/retirements/501',
  '/rehabilitations',
  '/rehabilitations/71',
  '/rehabilitations/propose?retirementId=501',
  '/strategies/42?asOf=2026-12-20T12:00:00.000Z',
  '/admissions/300',
  '/retirements/502',
  '/rehabilitations/72',
];

test('every dossier view: no WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(180_000);
  await mockDossierEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});

test('every dossier view at 200% zoom: no horizontal scroll; the tabs work by keyboard with a focus ring', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockDossierEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '');
  for (const t of ['retirements', 'rehabilitations']) {
    const tab = page.getByTestId(`sd-tab-${t}`);
    await tab.focus();
    const ring = await tab.evaluate((el) => {
      const s = getComputedStyle(el);
      return (
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
      );
    });
    expect(ring, `${t} focus ring`).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/strategy-intelligence/dossier/${t}$`));
  }
  await context.close();
});
