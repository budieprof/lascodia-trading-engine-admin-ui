import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { revealTab } from './support/area-tabs';
import { signIn } from './support/console-session';
import { DQ_AREA, dqSent, mockDiscoveryEngine } from './support/discovery-engine';
import { mockEngine as mockRi } from './support/ri-engine';
import { riPolicy } from '../src/app/features/research-studio/intelligence/testing/ri-fixtures';
import { ok } from '../src/app/features/portfolio-intelligence/testing/pi-fixtures';

/**
 * SMX SX-1 discovery queues end to end against a mocked engine: status and budgets (headroom per queue and policy
 * version, `asOf`), admissions (a refused revisit with every basis failed and its evidence), charges with their ledger
 * key, outcomes with negative results kept, reopens, the revisit dry run, monthly reports (zero admissions = a valid
 * outcome, versions by month, the month to date, an admin regeneration confirmed), the split edited on the RI programmes
 * page (sum = 1, sent together), permission gating, axe and 200% zoom.
 */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${DQ_AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('status & budgets: allotment, charges, reservations and headroom per queue; budget rows as of an instant', async ({
  page,
}) => {
  const engine = await mockDiscoveryEngine(page);
  await open(page, '');
  await expect(page.getByTestId('dq-mode')).toContainText('Enforce');
  await expect(page.getByTestId('dq-queue-Revisit')).toContainText('exhausted');
  // the feed is a health chip, never an error; the split is edited on RI programmes
  await expect(page.getByTestId('dq-feed')).toBeVisible();
  await expect(page.getByTestId('dq-rel-programmes')).toBeVisible();
  await expect(page.getByTestId('dq-budget-12')).toContainText('v6');
  await page.getByTestId('dq-bud-period').fill('2026-12');
  await page.getByTestId('dq-bud-asof').fill('2026-11-15T00:00');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect
    .poll(() => dqSent(engine, 'GET', '/budgets').at(-1)?.query.get('asOf'))
    .toBe('2026-11-15T00:00:00.000Z');
  // the filter is in the URL
  await expect(page).toHaveURL(/period=2026-12/);
});

test('admissions: a refused revisit — every basis failed with its evidence, nothing spent; charges, outcomes, reopens', async ({
  page,
}) => {
  await mockDiscoveryEngine(page);
  await open(page, '/admissions');
  await expect(page.getByTestId('dq-adm-row-22')).toContainText('Admitted');
  await page.getByTestId('dq-adm-link-21').click();
  await expect(page.getByTestId('dq-ad-basis-newData')).toContainText('Failed');
  await expect(page.getByTestId('dq-ad-basis-materialControl')).toContainText('0.71');
  await expect(page.getByTestId('dq-ad-refusal')).toContainText('unchanged revisit');
  await page.goto(`${DQ_AREA}/admissions/22?asOf=2026-12-01T00:00:00.000Z`, {
    waitUntil: 'commit',
  });
  await expect(page.getByTestId('dq-ad-asofutc')).toContainText('as it stood at');
  await expect(page.getByTestId('dq-ad-reservation')).toContainText('None');
  await open(page, '/charges');
  await expect(page.getByTestId('dq-ch-row-31')).toContainText('exposure:9001');
  await expect(page.getByTestId('dq-ch-row-32')).toContainText('Refused attempt');
  await page.getByTestId('dq-ch-link-31').click();
  await expect(page.getByTestId('dq-cd-source')).toContainText('exposure:9001');
  await page.goto(`${DQ_AREA}/charges/31?asOf=2026-11-01T00:00:00.000Z`, { waitUntil: 'commit' });
  await expect(page.locator('main')).toContainText('Hidden from you or does not exist');
  await open(page, '/outcomes');
  await expect(page.getByTestId('dq-out-row-41')).toContainText('Ruled out');
  await expect(page.getByTestId('dq-out-row-42')).toContainText('Inconclusive');
  await open(page, '/reopens');
  await expect(page.getByTestId('dq-ro-row-51')).toContainText('Reopened');
  await expect(page.getByTestId('dq-ro-row-52')).toContainText('Not material');
  await expect(page.getByTestId('dq-ro-pager')).toContainText('Page 1 of 1');
});

test('admissions and outcomes: engine totals over the filtered set, the investigation filter and the programme', async ({
  page,
}) => {
  const engine = await mockDiscoveryEngine(page);
  await open(page, '/admissions');
  // Totals come from the engine (both rows), not from the page; every name present with zeros kept.
  await expect(page.getByTestId('dq-adm-totals-Admitted')).toContainText('Admitted 1');
  await expect(page.getByTestId('dq-adm-totals-Refused')).toContainText('Refused 1');
  await expect(page.getByTestId('dq-adm-totals-Challenge')).toContainText('Challenge 0');
  // A totals chip lists exactly those rows (the filter in the URL, the engine asked with it).
  await page.getByTestId('dq-adm-totals-Admitted').click();
  await expect(page).toHaveURL(/decision=Admitted/);
  await expect
    .poll(() => dqSent(engine, 'GET', '/admissions/list').at(-1)?.query.get('decision'))
    .toBe('Admitted');
  // The investigation filter is in the URL and reaches the engine.
  await page.goto(`${DQ_AREA}/admissions?investigationId=802`, { waitUntil: 'commit' });
  await expect(page.getByTestId('dq-adm-row-22')).toBeVisible();
  await expect(page.getByTestId('dq-adm-row-21')).toHaveCount(0);
  await expect
    .poll(() => dqSent(engine, 'GET', '/admissions/list').at(-1)?.query.get('investigationId'))
    .toBe('802');
  // An admitted row links its investigation's outcome; the detail names the mandate's programme.
  await page.getByTestId('dq-adm-outcome-link-22').click();
  await expect(page).toHaveURL(/outcomes\?.*investigationId=802/);
  await expect
    .poll(() => dqSent(engine, 'GET', '/outcomes/list').at(-1)?.query.get('investigationId'))
    .toBe('802');
  await expect(page.getByTestId('dq-out-totals-RuledOut')).toBeVisible();
  await page.goto(`${DQ_AREA}/admissions/22`, { waitUntil: 'commit' });
  await expect(page.getByTestId('dq-programme-link')).toContainText('programme #7');
});

test('revisit check: a dry run — each basis verified or failed, nothing written', async ({
  page,
}) => {
  const engine = await mockDiscoveryEngine(page);
  await open(page, '/revisit-check');
  await page.getByTestId('dq-rv-prior').fill('801');
  await page.getByTestId('dq-rv-check').click();
  await expect(page.getByTestId('dq-rv-verdict')).toContainText('Would be admitted');
  await expect(page.getByTestId('dq-rv-basis-newData')).toContainText('Verified');
  await expect(page.getByTestId('dq-rv-basis-correctedAssumption')).toContainText('Failed');
  // the check is in the URL, so Outcomes / Reopens / an admission can link a pre-filled check
  await expect(page).toHaveURL(/prior=801/);
  expect(engine.calls.every((c) => c.method === 'GET')).toBe(true);
});

test('monthly reports: zero admissions is a valid outcome; versions by month; month to date; admin regeneration is confirmed', async ({
  page,
}) => {
  const engine = await mockDiscoveryEngine(page);
  await open(page, '/reports');
  await expect(page.getByTestId('dq-rep-version-61')).toContainText(
    'Zero admissions — a valid outcome',
  );
  // newest version per month by default; "every version" asks the engine for the rest (latestOnly=false)
  await expect(page.getByTestId('dq-rep-version-61')).toContainText('2026-11');
  await expect(page.getByTestId('dq-rep-version-60')).toHaveCount(0);
  await page.getByTestId('dq-rep-all').check();
  await page.getByTestId('dq-rep-apply').click();
  await expect(page.getByTestId('dq-rep-version-60')).toContainText('version 1');
  await page.getByTestId('dq-rep-version-link-61').click();
  await expect(page.getByTestId('dq-rep-admissions')).toContainText('a valid outcome');
  await expect(page.getByTestId('dq-rep-ruled-out')).toContainText('cost ×2');
  await open(page, '/reports/current');
  await expect(page.getByTestId('dq-rep-meta')).toContainText('NOT stored');
  await open(page, '/reports');
  // the list's Month filter is NOT the regeneration target: Regenerate has its own finished-month field
  // (in the redesign it lives in the dialog — dq-rep-gen-month — and offers finished months only)
  await page.getByTestId('dq-rep-month').fill('2026-10');
  await page.getByTestId('dq-rep-generate').click();
  await page.getByTestId('dq-rep-gen-month').selectOption('2026-11');
  expect(dqSent(engine, 'POST', '/reports/generate')).toHaveLength(0);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Regenerate the report for November 2026 (2026-11)?');
  // the dialog's own month picker lists every finished month, 2026-10 among them: the TITLE and the consequences
  // name only the month to be rewritten, never the list filter's
  await expect(dialog.getByRole('heading')).not.toContainText('2026-10');
  await expect(dialog.locator('dl.cons')).not.toContainText('2026-10');
  await expect(dialog.getByTestId('dq-rep-gen-month')).toHaveValue('2026-11');
  await dialog.getByRole('button', { name: 'Regenerate', exact: true }).click();
  await expect(page.getByTestId('dq-rep-notice')).toContainText('version 3');
  expect(dqSent(engine, 'POST', '/reports/generate')[0].body).toEqual({ month: '2026-11' });
});

test('the split on the RI programmes page: the three shares must sum to 1 and are sent together', async ({
  page,
}) => {
  const sentPuts: unknown[] = [];
  await mockRi(page, {
    extra: (c) => {
      if (c.method === 'GET' && c.path === '/policy')
        return {
          json: ok({
            ...riPolicy(),
            discoveryExploreShare: 0.2,
            discoveryChallengeShare: 0.5,
            discoveryRevisitShare: 0.3,
          }),
        };
      if (c.method === 'PUT' && c.path === '/policy') {
        sentPuts.push(c.body);
        return {
          json: ok(
            {
              ...riPolicy(),
              discoveryExploreShare: 0.3,
              discoveryChallengeShare: 0.4,
              discoveryRevisitShare: 0.3,
            },
            'Policy changed.',
          ),
        };
      }
      return undefined;
    },
  });
  await page.goto('/research-studio/intelligence/programmes', { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('ri-dq-current')).toContainText('Explore 20.0 %');
  await page.getByTestId('ri-dq-edit').click();
  await page.getByTestId('ri-dq-explore').fill('0.3');
  await expect(page.getByTestId('ri-dq-problem')).toContainText('sum to 1');
  await expect(page.getByTestId('ri-dq-review')).toBeDisabled();
  await page.getByTestId('ri-dq-challenge').fill('0.4');
  await page.getByTestId('ri-dq-review').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await dialog.getByTestId('rs-reason').fill('Explore more this quarter');
  await dialog.getByTestId('typed-confirm').fill('CHANGE POLICY');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('ri-dq-notice')).toContainText('Policy changed.');
  expect(sentPuts[0]).toMatchObject({
    discoveryExploreShare: 0.3,
    discoveryChallengeShare: 0.4,
    discoveryRevisitShare: 0.3,
    reason: 'Explore more this quarter',
  });
});

test('permissions: smx.read only — no regeneration; without smx.read no area and no sidebar entry', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['smx.admin', 'smx.manage']);
  const engine = await mockDiscoveryEngine(page);
  await open(page, '/reports');
  await expect(page.getByTestId('dq-rep-version-61')).toBeVisible();
  // shown, disabled, with the reason naming the key — never silently gone
  await expect(page.getByTestId('dq-rep-generate')).toBeDisabled();
  await expect(page.getByTestId('dq-rep-generate-reason')).toContainText('smx.admin');
  expect(engine.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['smx.read', 'smx.manage', 'smx.admin']);
  const none = await mockDiscoveryEngine(page);
  await page.goto('/dashboard', { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('nav').getByRole('link', { name: 'Discovery queues' })).toHaveCount(0);
  await page.goto(DQ_AREA, { waitUntil: 'commit' });
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  expect(none.calls).toHaveLength(0);
});

const VIEWS = [
  '',
  '/admissions',
  '/admissions/21',
  '/charges',
  '/charges/31',
  '/outcomes',
  '/reopens',
  '/revisit-check',
  '/reports',
  '/reports/61',
  '/reports/month/2026-11',
  '/reports/current',
];

test('every discovery view: no WCAG 2.1 AA violations; times labelled UTC', async ({ page }) => {
  test.setTimeout(180_000);
  await mockDiscoveryEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v || '/'}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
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

test('every discovery view at 200% zoom: no horizontal scroll; the tabs are reachable by keyboard', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockDiscoveryEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v || '/'} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '');
  for (const t of ['admissions', 'charges', 'outcomes', 'reopens', 'revisit-check', 'reports']) {
    // At 720 px the kit's tab row moves what does not fit into More (rk-tab-nav): open it first.
    await revealTab(page, `dq-tab-${t}`);
    const tab = page.getByTestId(`dq-tab-${t}`);
    await tab.focus();
    await expect(tab).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/strategy-intelligence/discovery/${t}$`));
  }
  await context.close();
});
