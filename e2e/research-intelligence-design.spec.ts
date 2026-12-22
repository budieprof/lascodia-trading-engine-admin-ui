import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { signIn, signInAs } from './support/console-session';
import { AREA as PI_AREA, mockEngine as mockPi, sent as sentPi } from './support/pi-engine';
import { AREA, mockEngine, ok, sent } from './support/ri-engine';
import { piRuleSet } from '../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import { revealTab } from './support/area-tabs';

/**
 * I3 follow-ups (engine ri-pi-api-recheck §7, feat/ri 40d239e87) end to end against mocked engines: the RI-9 design and
 * Critic views (design records, blind pass-1 before the pass-2 challenge, critique resolutions, the engine's objection
 * register scoped to what the viewer sees (b7b089312), the investigation inspector — alternatives, spend, unresolved objections, next decision — and the intel.admin
 * benchmark run), the account rule-set editor (portfolio.manage), the RI area on intel.read alone, and 400 field errors.
 * axe (WCAG 2.1 AA), keyboard with a visible focus ring and 200% zoom across every new view. Under load each navigation
 * waits for `commit` and then the page's main landmark.
 */

async function go(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}
const open = (page: Page, path: string) => go(page, `${AREA}${path}`);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('design & critique: every RI-9 record listed, linked and filterable by investigation', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/design');
  await expect(page.getByTestId('ri-des-design-3')).toContainText('Compression vs momentum');
  await expect(page.getByTestId('ri-des-pass-51')).toContainText('Blind (pass 1)');
  await expect(page.getByTestId('ri-des-pass-52')).toContainText('Challenge (pass 2)');
  await expect(page.getByTestId('ri-des-resolution-61')).toContainText('recommendation withheld');
  await expect(page.getByTestId('ri-des-suite-design')).toContainText('24 case(s)');
  // A resolution links both of its passes.
  await expect(
    page.getByTestId('ri-des-resolution-61').locator('a[href$="/critic-passes/51"]'),
  ).toBeVisible();
  await page.getByTestId('ri-des-investigation').fill('21');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect
    .poll(() =>
      sent(engine, 'GET', '/designs/list').some((c) => c.query.get('investigationId') === '21'),
    )
    .toBe(true);
  expect(
    sent(engine, 'GET', '/critic-resolutions/list').some(
      (c) => c.query.get('investigationId') === '21',
    ),
  ).toBe(true);
  await page.getByTestId('ri-des-design-3').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/research-studio\/intelligence\/designs\/3$/);
  await expect(page.getByTestId('ri-dd-rivals')).toContainText('Volatility regime');
  await expect(page.getByTestId('ri-dd-outcomes')).toContainText('Adopt compression');
  await expect(page.getByTestId('ri-dd-checks')).toContainText('distinct-actions');
});

test('the investigation is inspectable: next decision, the engine’s register, alternatives, spend, blind before challenge', async ({
  page,
}) => {
  await mockEngine(page);
  await open(page, '/investigations/21');
  await expect(page.getByTestId('ri-insp-next')).toContainText('Design #3 is frozen');
  await expect(page.getByTestId('ri-insp-next')).toContainText('withheld');
  const register = page.getByTestId('ri-insp-register');
  await expect(register).toContainText('Objections visible to you');
  await expect(page.getByTestId('ri-insp-register-verdict')).toContainText(
    'visible to you withhold the action',
  );
  await expect(page.getByTestId('ri-insp-register-ref-designPlan:3:2')).toContainText('Pending');
  await expect(register.getByRole('link', { name: 'Critique resolution #61' })).toHaveAttribute(
    'href',
    '/research-studio/intelligence/critic-resolutions/61',
  );
  await expect(register).not.toContainText('unblocked');
  await expect(page.getByTestId('ri-insp-rivals')).toContainText('Session timing');
  await expect(page.getByTestId('ri-insp-design-estimate')).toContainText('600 s compute');
  const ids = await page
    .getByTestId('ri-insp-iteration-1')
    .locator('article')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  expect(ids).toEqual(['ri-pass-51', 'ri-pass-52']);
});

test('a failed register lookup reads unresolved and blocking, never clear', async ({ page }) => {
  await mockEngine(page, {
    extra: (c) =>
      c.method === 'GET' && c.path === '/investigations/21/objections'
        ? {
            json: ok({
              investigationId: 21,
              questionId: 41,
              findingIds: [101],
              blocking: true,
              unresolved: true,
              evaluatedAtUtc: '2026-12-22T08:00:00Z',
              entries: [
                {
                  kind: 'Unresolved',
                  source: 'lookup',
                  sourceId: 0,
                  investigationId: null,
                  findingId: null,
                  blocking: true,
                  state: 'Unresolved',
                  summary:
                    'the objection lookup failed (TimeoutException): unresolved, the action is withheld',
                  claim: null,
                  settlingEvidence: null,
                  cheapestCheck: null,
                  referenceState: null,
                  raisedAtUtc: '2026-12-22T08:00:00Z',
                },
              ],
            }),
          }
        : undefined,
  });
  await open(page, '/investigations/21');
  await expect(page.getByTestId('ri-insp-register-verdict')).toContainText('lookup failed');
  const row = page.getByTestId('ri-insp-register-lookup:0:0');
  await expect(row).toContainText('Unresolved');
  await expect(row).toContainText('blocking');
});

test('a challenge pass page shows the blind reconstruction first; a resolution runs its checks before its objections', async ({
  page,
}) => {
  await mockEngine(page);
  await open(page, '/critic-passes/52');
  // the blind pass is read after the challenge: read the order once both are on screen
  const passes = page.locator('article[data-testid^="ri-pass-"]');
  await expect(passes).toHaveCount(2, { timeout: 15_000 });
  const ids = await passes.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  expect(ids).toEqual(['ri-pass-51', 'ri-pass-52']);
  await expect(page.getByTestId('ri-pass-hidden-51')).toContainText('recommendation');
  await open(page, '/critic-resolutions/61');
  // A state chip: glyph + word (+ the tone word for screen readers) — the word is what counts.
  await expect(page.getByTestId('ri-cr-disposition')).toContainText('Withheld');
  await expect(page.getByTestId('ri-cr-summary')).toContainText('blocks the recommendation');
  const checks = page.getByTestId('ri-cr-checks');
  const objections = page.getByTestId('ri-cr-objections');
  await expect(checks).toContainText('interval-min-effect');
  const order = await page.evaluate(() => {
    const a = document.querySelector('[data-testid="ri-cr-checks"]')!;
    const b = document.querySelector('[data-testid="ri-cr-objections"]')!;
    return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  expect(order).toBeTruthy();
  await expect(objections).toContainText('Unresolved');
});

test('intel.admin queues a design benchmark run with the typed word; without intel.admin there is no form', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/design');
  await page.getByTestId('ri-des-run-suite').selectOption('critic');
  await page.getByTestId('ri-des-run-start').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('no model budget is spent');
  const queue = dialog.getByRole('button', { name: 'Queue run' });
  await expect(queue).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('RUN');
  await queue.click();
  await expect(page.getByTestId('ri-des-run-notice')).toContainText('Run #901');
  expect(sent(engine, 'POST', '/design-benchmark/runs')[0].body).toEqual({
    suite: 'critic',
    mode: 'offline',
    label: null,
    mandateId: null,
  });

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['intel.admin']);
  await mockEngine(page);
  await open(page, '/design');
  await expect(page.getByTestId('ri-des-designs')).toBeVisible();
  await expect(page.getByTestId('ri-des-run-form')).toHaveCount(0);
  await expect(page.getByTestId('ri-des-run-needs')).toContainText('intel.admin');
});

test('a custom intel.read-only role reaches every RI view (the engine’s key) and still no other Studio page', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signInAs(page, { permissions: ['intel.read'], staff: false });
  await mockEngine(page);
  for (const v of ['', '/design', '/investigations/21', '/findings']) {
    await open(page, v);
    await expect(
      page.getByRole('heading', { name: 'You do not have access to this page' }),
    ).toHaveCount(0);
  }
  await expect(page.getByTestId('ri-tab-design')).toBeAttached();
  await go(page, '/research-studio/bindings');
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  await open(page, '/admin');
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
});

test('account rules: portfolio.manage writes the next version (validated, diffed, reason + RULES); a 400 shows its field errors', async ({
  page,
}) => {
  let rejectOnce = true;
  const engine = await mockPi(page, {
    extra: (c) => {
      if (c.method === 'PUT' && c.path === '/accounts/7/rules') {
        if (rejectOnce) {
          rejectOnce = false;
          return {
            status: 400,
            json: {
              title: 'One or more validation errors occurred.',
              status: 400,
              errors: { '$.rules.maxDailyLossPct': ['The JSON value could not be converted.'] },
            },
          };
        }
        return { json: ok(piRuleSet({ id: 22, version: 2, source: 'Person' })) };
      }
      return undefined;
    },
  });
  await go(page, `${PI_AREA}/accounts/7/objective`);
  await page.getByTestId('pi-rules-edit').click();
  await page.getByTestId('pi-rules-f-daily-pct').fill('150');
  await expect(page.getByTestId('pi-rules-form')).toContainText(
    'Max daily loss % must be in [0, 100].',
  );
  await expect(page.getByTestId('pi-rules-review')).toBeDisabled();
  await page.getByTestId('pi-rules-f-daily-pct').fill('4');
  await page.getByTestId('pi-rules-review').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await expect(dialog.getByTestId('pi-rules-diff')).toContainText('maxDailyLossPct');
  await dialog.getByTestId('rs-reason').fill('Prop firm changed the daily loss');
  await dialog.getByTestId('typed-confirm').fill('RULES');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(dialog.getByTestId('rs-reason-error')).toContainText(
    'rules.maxDailyLossPct: The JSON value could not be converted.',
  );
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('pi-objective-notice')).toContainText(
    'Rule-set version 2 is in force.',
  );
  const puts = sentPi(engine, 'PUT', '/accounts/7/rules');
  expect(puts).toHaveLength(2);
  expect(puts[1].body).toMatchObject({
    reason: 'Prop firm changed the daily loss',
    rules: { maxDailyLossPct: 4 },
  });

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['portfolio.manage']);
  await mockPi(page);
  await go(page, `${PI_AREA}/accounts/7/objective`);
  await expect(page.getByTestId('pi-rules-current')).toBeVisible();
  await expect(page.getByTestId('pi-rules-edit')).toHaveCount(0);
});

const VIEWS = [
  '/design',
  '/designs/3',
  '/critic-passes/52',
  '/critic-resolutions/61',
  '/investigations/21',
];

test('every RI-9 view: no WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(180_000);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
  await mockPi(page);
  await go(page, `${PI_AREA}/accounts/7/objective`);
  await page.getByTestId('pi-rules-edit').click();
  const violations = await axeViolations(page);
  expect(violations, `rules editor: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
});

test('every RI-9 view at 200% zoom: no horizontal scroll; the tab and the run form work by keyboard with a focus ring', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    expect(await pageOverflow(page), `${v} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '/findings');
  await revealTab(page, 'ri-tab-design');
  const tab = page.getByTestId('ri-tab-design');
  await tab.focus();
  const ring = await tab.evaluate((el) => {
    const s = getComputedStyle(el);
    return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
  });
  expect(ring, 'design tab focus ring').toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/research-studio\/intelligence\/design$/);
  await page.getByTestId('ri-des-run-start').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await context.close();
});
