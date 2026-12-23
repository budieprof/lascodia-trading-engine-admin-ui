import { type Page, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow } from './support/a11y';
import { revealTab } from './support/area-tabs';
import { signIn } from './support/console-session';
import { AREA, mockEngine, ok, sent } from './support/ri-engine';
import { riBriefing } from '../src/app/features/research-studio/intelligence/testing/ri-fixtures';
import { riStop } from '../src/app/features/research-studio/intelligence/testing/ri-fixtures-stopping';

/**
 * RI-10 scoped stopping, reopening, decision summaries and the timeline (engine feat/ri b7b089312) end to end against the
 * mocked engine: the scientific conclusion apart from the operational reason ("not assessed"), the reopen trigger, the
 * event log and reopen history, versioned decision summaries, the investigation timeline (amendment before execution,
 * objection before resolution, correction beside the finding), the briefing's Decisions with "what would change this
 * decision", and the intel.admin reopening event. axe, 200% zoom and keyboard. Under load each navigation waits for
 * `commit`, then the main landmark.
 */

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`, { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('stops: the scientific conclusion apart from the operational reason; an operational stop is not assessed', async ({
  page,
}) => {
  await mockEngine(page);
  await open(page, '/stops');
  await expect(page.getByTestId('ri-stop-conclusion-7')).toContainText('rejected for scope');
  await expect(page.getByTestId('ri-stop-conclusion-8')).toContainText('not assessed');
  await expect(page.getByTestId('ri-stop-operational-8')).toContainText('budget expired');
  await expect(page.getByTestId('ri-stops-t14')).toContainText('missing');
  await page.getByTestId('ri-stop-row-7').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/stops\/7$/);
  await expect(page.getByTestId('ri-stop-narrowest')).toContainText('registered scope');
  await expect(page.getByTestId('ri-stop-trigger')).toContainText('ri-reopen/1');
  await expect(page.getByTestId('ri-stop-evidence')).toContainText('c0ffee00');
  await expect(page.getByTestId('ri-stop-last-event')).toContainText('design:4');
  await expect(page.getByTestId('ri-stop-event-90')).toContainText('not matching');
  await open(page, '/stops/8');
  await expect(page.getByTestId('ri-stop-scientific')).toContainText('not a rejection');
  await expect(page.getByTestId('ri-stop-operational')).toContainText(
    'mandate #12 spent its compute',
  );
});

test('the timeline keeps the engine order with the correction beside its finding; the current decision links its versions', async ({
  page,
}) => {
  await mockEngine(page);
  await open(page, '/investigations/21');
  // the timeline loads after the investigation: read its order once every entry is on screen
  const entries = page.getByTestId('ri-tl-entries').locator(':scope > li');
  await expect(entries.first()).toBeVisible({ timeout: 15_000 });
  await expect(entries).toHaveCount(8);
  const refs = await entries.evaluateAll((els) => els.map((e) => e.getAttribute('data-ref')));
  expect(refs.indexOf('design:4')).toBeLessThan(refs.indexOf('action:5'));
  expect(refs.indexOf('critique:8')).toBeLessThan(refs.indexOf('critique:8:resolution'));
  await expect(page.locator('[data-ref="finding:101"]').getByRole('note')).toContainText(
    'invalidated',
  );
  await page.getByTestId('ri-tl-summary').getByRole('link', { name: 'all versions' }).click();
  // the router writes the subject key as is (':' is legal in a path segment)
  await expect(page).toHaveURL(/\/decisions\/investigation:21$/);
  await expect(page.getByTestId('ri-dec-version-30')).toContainText('superseded');
  await expect(page.getByTestId('ri-dec-version-31')).toContainText('A distinct mechanism');
});

test('the briefing’s Decisions section shows "what would change this decision" and links the decision', async ({
  page,
}) => {
  const b = riBriefing();
  const briefing = {
    ...b,
    sections: [
      ...(b.sections ?? []),
      {
        title: 'Decisions',
        items: [
          {
            key: 'decision:investigation:21',
            fingerprint: 'decision:investigation:21:v2',
            text: 'Keep the default unchanged — Why: the adoption rule failed. What would change this decision: a new registration',
            links: ['investigation:21', 'decision:investigation:21'],
          },
        ],
      },
    ],
  };
  await mockEngine(page, {
    extra: (c) =>
      c.method === 'GET' && c.path === '/briefings/latest' ? { json: ok(briefing) } : undefined,
  });
  await open(page, '');
  await expect(page.getByTestId('ri-briefing-would-change')).toContainText('a new registration');
  // The reference renders as a link chip: kind ("Decision") + subject key.
  await page.getByRole('link', { name: /Decision\s+investigation:21/ }).click();
  // the router writes the subject key as is (':' is legal in a path segment)
  await expect(page).toHaveURL(/\/decisions\/investigation:21$/);
});

test('intel.admin posts a reopening event with a reason and the typed REOPEN; without intel.admin there is no form', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/stops');
  await page.getByTestId('ri-stops-event-open').click();
  await page.getByTestId('ri-ev-key').fill('costs-2026-12');
  await page.getByTestId('ri-ev-subject').fill('assumption:costs');
  await page.getByTestId('ri-ev-touches').fill('question:41');
  await page.getByTestId('ri-ev-review').click();
  const dialog = page.getByRole('dialog', { name: 'Post this reopening event?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Post event' })).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('REOPEN');
  // engine gaps/ri: the reason is required (5–1000) and stored with the event
  await expect(dialog.getByRole('button', { name: 'Post event' })).toBeDisabled();
  await dialog.getByTestId('ri-ev-reason').fill('the cost assumption was revised');
  await dialog.getByRole('button', { name: 'Post event' }).click();
  await expect(page.getByTestId('ri-ev-notice')).toContainText('1 reopened');
  const body = sent(engine, 'POST', '/stops/events')[0].body as Record<string, unknown>;
  expect(body).toMatchObject({
    key: 'costs-2026-12',
    kind: 'AssumptionChanged',
    touches: ['question:41'],
    reason: 'the cost assumption was revised',
  });

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['intel.admin']);
  await mockEngine(page);
  await open(page, '/stops');
  await expect(page.getByTestId('ri-stops-table')).toBeVisible();
  await expect(page.getByTestId('ri-stops-event-form')).toHaveCount(0);
});

const VIEWS = [
  '/stops',
  '/stops/7',
  '/stops/8',
  '/decisions',
  '/decisions/investigation%3A21',
  '/investigations/21',
];

test('every RI-10 view: no WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(180_000);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    await page.waitForLoadState('networkidle');
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});

test('every RI-10 view at 200% zoom: no horizontal scroll; the tabs work by keyboard with a focus ring', async ({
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
  for (const t of ['stops', 'decisions']) {
    // At 720 px the kit's tab row moves what does not fit into More (rk-tab-nav): open it first.
    await revealTab(page, `ri-tab-${t}`);
    const tab = page.getByTestId(`ri-tab-${t}`);
    await tab.focus();
    const ring = await tab.evaluate((el) => {
      const s = getComputedStyle(el);
      return (
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
      );
    });
    expect(ring, `${t} focus ring`).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/research-studio/intelligence/${t}$`));
  }
  await context.close();
});

test('a woken investigation hidden from you reads "hidden from you", never "not reopened" (engine 5381633de)', async ({
  page,
}) => {
  const stop = riStop();
  await mockEngine(page, {
    extra: (c) =>
      c.method === 'GET' && c.path === '/stops/7'
        ? {
            json: ok(
              riStop({
                summary: {
                  ...stop.summary,
                  status: 'Reopened',
                  reopenedByEventKey: 'api:reg-1300',
                  reopenedInvestigationId: null,
                  reopenedInvestigationLink: 'withheld',
                },
                events: [
                  {
                    ...stop.events[0],
                    decision: 'Reopened',
                    wokenInvestigationId: null,
                    wokenInvestigationLink: 'withheld',
                  },
                ],
              }),
            ),
          }
        : undefined,
  });
  await open(page, '/stops/7');
  await expect(page.getByTestId('ri-stop-reopened-withheld')).toContainText(
    'an investigation hidden from you',
  );
  await expect(page.getByTestId('ri-stop-woke-withheld-90')).toContainText(
    'woke an investigation hidden from you',
  );
});
