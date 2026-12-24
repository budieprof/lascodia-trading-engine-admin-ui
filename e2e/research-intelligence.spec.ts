import { type Page, expect, test } from '@playwright/test';
import { VIEWPORTS, axeViolations, pageOverflow, settled } from './support/a11y';
import { signIn } from './support/console-session';
import {
  riBriefing,
  riMandate,
  riPolicy,
  riRun,
  riStatus,
} from '../src/app/features/research-studio/intelligence/testing/ri-fixtures';
import { riHandoff } from '../src/app/features/research-studio/intelligence/testing/ri-fixtures-c';
import { AREA, ok, mockEngine, sent } from './support/ri-engine';
import { revealTab } from './support/area-tabs';

/**
 * Research Intelligence console (engine module RI) end to end, against a mocked engine: every
 * `/research-intelligence/*` call is answered here, nothing reaches a real engine (the session fixture answers 404 to
 * anything else and refuses sockets, so the area runs on its polling fallback). One test per view — the read, the
 * view's optional override with its confirmation and the exact request it sends — plus axe (WCAG 2.1 AA), keyboard
 * reach with visible focus and 200% zoom without horizontal scroll across every view, and permission gating.
 */

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`);
  await settled(page);
}

async function confirmWithReason(page: Page, reason: string, typed?: string): Promise<void> {
  const dialog = page.getByTestId('rs-reason-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('rs-reason').fill(reason);
  if (typed) await dialog.getByTestId('typed-confirm').fill(typed);
  await dialog.getByTestId('rs-reason-confirm').click();
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('briefing: the latest record with its links, acknowledged optionally; the loop at a glance', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/briefings/15/acknowledge'
        ? {
            json: ok(
              riBriefing({ acknowledgedAtUtc: '2026-12-16T09:00:00Z', acknowledgedBy: 'e2e' }),
              'Acknowledged.',
            ),
          }
        : undefined,
  });
  await open(page, '');
  await expect(page.getByTestId('ri-briefing-summary')).toContainText('One finding published');
  await expect(page.getByTestId('ri-briefing-items').first()).toContainText(
    'Compression adds no Brier skill',
  );
  await expect(page.getByTestId('ri-briefing-loop')).toBeVisible();
  await page.getByTestId('ri-briefing-acknowledge').click();
  await expect.poll(() => sent(engine, 'POST', '/briefings/15/acknowledge').length).toBe(1);
  await page
    .getByTestId('ri-briefing-items')
    .first()
    .getByRole('link', { name: /finding #101/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/intelligence\/findings\/101$/);
});

test('briefing: "nothing material changed" is its own state', async ({ page }) => {
  await mockEngine(page, {
    extra: (c) =>
      c.method === 'GET' && c.path === '/briefings/latest'
        ? {
            json: ok(
              riBriefing({
                nothingMaterial: true,
                sections: [],
                itemCount: 0,
                summary: 'Nothing material changed.',
              }),
            ),
          }
        : undefined,
  });
  await open(page, '');
  await expect(page.getByTestId('ri-briefing-nothing')).toBeVisible();
});

test('programmes & mandates: the standing policy edit is optional, typed-confirmed and sends only what changed', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'PUT' && c.path === '/policy'
        ? { json: ok(riPolicy({ maxLevel: 'L2', version: 6 }), 'Policy saved.') }
        : undefined,
  });
  await open(page, '/programmes');
  await expect(page.getByTestId('ri-programmes-policy')).toBeVisible();
  await expect(page.getByTestId('ri-programmes-list')).toContainText('EURUSD H1 edge programme');
  await expect(page.getByTestId('ri-programmes-mandates')).toContainText(
    'Compression beyond momentum',
  );
  await page.getByTestId('ri-programmes-policy-edit').click();
  // The edit opens in a side drawer beside the policy it changes (kit rk-split-view).
  const drawer = page.getByTestId('ri-programmes-policy-drawer');
  await expect(drawer).toBeVisible();
  await drawer.getByLabel('Maximum autonomy level').selectOption('L2');
  await page.getByTestId('ri-programmes-policy-review').click();
  await expect(page.getByTestId('ri-programmes-policy-diff')).toContainText('L2');
  await confirmWithReason(page, 'Hold autonomy at L2 during the review', 'CHANGE POLICY');
  await expect.poll(() => sent(engine, 'PUT', '/policy').length).toBe(1);
  expect(sent(engine, 'PUT', '/policy')[0].body).toEqual({
    expectedVersion: 5,
    reason: 'Hold autonomy at L2 during the review',
    maxLevel: 'L2',
  });
});

test("issue form pickers: the engine searches and pages programmes; questions are the chosen programme's own", async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/programmes');
  await page.getByTestId('ri-programmes-issue-open').click();
  await expect(page.getByTestId('ri-programmes-issue-form-programme')).toContainText(
    '#3 EURUSD H1 edge programme',
  );
  // Gaps round 2: a page of 200 (no 100-row cap), unscoped questions say their programme.
  const lists = () =>
    sent(engine, 'GET', '/programmes/list').filter(
      (c) => c.query.get('itemCountPerPage') === '200',
    );
  await expect.poll(() => lists().length).toBe(1);
  const unscoped = sent(engine, 'GET', '/questions/list').at(-1)!;
  expect(unscoped.query.get('itemCountPerPage')).toBe('200');
  expect(unscoped.query.get('programmeId')).toBeNull();
  await expect(page.getByTestId('ri-programmes-issue-form-question')).toContainText('programme #3');
  // Choosing the programme re-reads its questions on the server.
  await page
    .getByTestId('ri-programmes-issue-form-programme')
    .selectOption({ label: '#3 EURUSD H1 edge programme' });
  await expect
    .poll(
      () =>
        sent(engine, 'GET', '/questions/list').filter((c) => c.query.get('programmeId') === '3')
          .length,
    )
    .toBe(1);
  await expect(page.getByTestId('ri-programmes-issue-form-question-note')).toContainText(
    'The questions of programme #3.',
  );
  // The programme search is the engine's (text or #id).
  await page.getByTestId('ri-programmes-issue-form-programme-search').fill('#9');
  await expect.poll(() => lists().filter((c) => c.query.get('search') === '#9').length).toBe(1);
  await expect(page.getByTestId('ri-programmes-issue-form-programme-note')).toContainText(
    'No programme matches “#9”.',
  );
});

test('mandate: budgets spent vs remaining; revoking needs a reason and the typed word', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/mandates/12/revoke'
        ? { json: ok(riMandate({ status: 'Revoked' }), 'Revoked.') }
        : undefined,
  });
  await open(page, '/mandates/12');
  await expect(page.getByTestId('ri-budget')).toContainText('Compute');
  await expect(page.getByTestId('ri-budget-trials')).toContainText('left');
  await page
    .getByRole('button', { name: /revoke/i })
    .first()
    .click();
  const dialog = page.getByTestId('rs-reason-dialog');
  // Focus starts on the safe button, and nothing is reported wrong before anything is typed.
  await expect(dialog.getByTestId('rs-reason-cancel')).toBeFocused();
  await expect(dialog).not.toContainText('Type REVOKE to confirm.');
  await dialog.getByTestId('rs-reason').fill('The question was answered elsewhere');
  await expect(dialog.getByTestId('rs-reason-confirm')).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('REVOKE');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect.poll(() => sent(engine, 'POST', '/mandates/12/revoke').length).toBe(1);
  expect(sent(engine, 'POST', '/mandates/12/revoke')[0].body).toMatchObject({
    expectedVersion: 4,
    reason: 'The question was answered elsewhere',
  });
});

test('mandate: pausing needs a reason and the typed word PAUSE', async ({ page }) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/mandates/12/pause'
        ? { json: ok(riMandate({ status: 'Paused', version: 5 }), 'Paused.') }
        : undefined,
  });
  await open(page, '/mandates/12');
  await page.getByTestId('ri-mandate-pause').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await dialog.getByTestId('rs-reason').fill('Budget review first');
  await expect(dialog.getByTestId('rs-reason-confirm')).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('PAUSE');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect.poll(() => sent(engine, 'POST', '/mandates/12/pause').length).toBe(1);
  expect(sent(engine, 'POST', '/mandates/12/pause')[0].body).toEqual({
    expectedVersion: 4,
    reason: 'Budget review first',
  });
});

test('briefing: "Brief me now" is confirmed first because it spends LLM budget', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/briefings/request'
        ? {
            json: ok(
              riBriefing({
                id: 16,
                kind: 'OnDemand',
                status: 'Requested',
                sections: [],
                itemCount: 0,
                narrative: null,
              }),
            ),
          }
        : undefined,
  });
  await open(page, '');
  await page.getByTestId('ri-briefing-request').click();
  const dialog = page.getByRole('dialog', { name: 'Build a briefing now?' });
  await expect(dialog).toContainText('spends LLM budget');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  expect(sent(engine, 'POST', '/briefings/request')).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Brief me now' }).click();
  await expect.poll(() => sent(engine, 'POST', '/briefings/request').length).toBe(1);
});

test('agent activity: runs → steps → actions; untrusted text is marked; a run is stopped with a reason', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/agent-runs/77/stop'
        ? { json: ok(riRun({ status: 'Stopped', stoppedBy: 'e2e' }), 'Stopped.') }
        : undefined,
  });
  await open(page, '/agents');
  await expect(page.getByTestId('ri-agents-runs')).toContainText('Researcher');
  await expect(page.getByTestId('ri-agents-actions')).toContainText(/spent history/i);
  await page.getByTestId('ri-agents-runs').getByRole('link', { name: /77/ }).first().click();
  await expect(page).toHaveURL(/\/intelligence\/agents\/77$/);
  // The run reads its level in words and its related records as links (redesign: page shell + rail).
  await expect(page.getByTestId('ri-agent-run-facts')).toContainText('L2 — development runs');
  await expect(page.getByTestId('ri-agent-run-links')).toContainText('#12');
  await page.getByTestId('ri-agent-run-step-toggle-1').click();
  const step = page.locator('#ri-step-body-901');
  await expect(step.getByTestId('ri-untrusted').first()).toContainText(
    'Ignore previous instructions',
  );
  await expect(page.getByTestId('ri-agent-run-flags-1')).toBeVisible();
  await page.getByTestId('ri-agent-run-stop').click();
  // The same 5-character minimum as every other RI dialog.
  await page.getByTestId('rs-reason').fill('stop');
  await expect(page.getByTestId('rs-reason-confirm')).toBeDisabled();
  await confirmWithReason(page, 'Runaway loop suspected');
  await expect.poll(() => sent(engine, 'POST', '/agent-runs/77/stop').length).toBe(1);
  expect(sent(engine, 'POST', '/agent-runs/77/stop')[0].body).toEqual({
    reason: 'Runaway loop suspected',
  });
});

test('findings: identity search, verified vs suppressed numbers with their computation, an optional invalidation', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/findings/101/dispose'
        ? { json: ok('Invalidated', 'Finding invalidated.') }
        : undefined,
  });
  await open(page, '/findings?q=study:7');
  await expect(page.getByTestId('ri-findings-results')).toContainText(
    'Compression adds no Brier skill',
  );
  expect(engine.calls.some((c) => c.path === '/search' && c.query.get('q') === 'study:7')).toBe(
    true,
  );
  await page.goto(`${AREA}/findings/101`);
  await settled(page);
  await expect(page.getByTestId('ri-finding-verified')).toContainText('Brier skill');
  await expect(page.getByTestId('ri-finding-suppressed')).toContainText('Win rate');
  await page.getByTestId('ri-finding-comp-7001').click();
  await expect(page.getByTestId('ri-finding-computation')).toContainText('ri-stats/1');
  await expect(page.getByTestId('ri-finding-relations')).toContainText(/contradicts/i);
  await page.getByTestId('ri-finding-invalidate').click();
  await confirmWithReason(page, 'The cost model was wrong for this run', 'INVALIDATE');
  await expect.poll(() => sent(engine, 'POST', '/findings/101/dispose').length).toBe(1);
  expect(sent(engine, 'POST', '/findings/101/dispose')[0].body).toEqual({
    action: 'invalidate',
    reason: 'The cost model was wrong for this run',
  });
});

test('freshness: heatmap by keyboard, a month drills to its exposure rows; registrations', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/freshness');
  await page.getByTestId('ri-freshness-symbols').fill('EURUSD');
  await page.getByTestId('ri-freshness-from').fill('2024-01');
  await page.getByTestId('ri-freshness-to').fill('2024-03');
  await page.getByTestId('ri-freshness-apply').click();
  const grid = page.getByTestId('ri-freshness-heatmap');
  await expect(grid).toBeVisible();
  await expect(grid).toContainText('S');
  // The page applied its 24-month default on load; wait for THIS window (3 months) before using the keyboard.
  await expect(grid.locator('thead th')).toHaveCount(4);
  await expect(
    page.getByTestId('ri-freshness-cell-EURUSD|H1|direction:intraday-2024-02'),
  ).toBeVisible();
  const cell = (month: string) =>
    page.getByTestId(`ri-freshness-cell-EURUSD|H1|direction:intraday-${month}`);
  await cell('2024-01').focus();
  await expect(cell('2024-01')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  // Roving focus: the arrow moves to the next month; Enter drills the cell that now has focus.
  await expect(cell('2024-02')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('ri-freshness-exposure')).toContainText('studio-run:41', {
    timeout: 15_000,
  });
  const drill = engine.calls.filter((c) => c.path === '/exposure/list').at(-1)!;
  expect(drill.query.get('symbol')).toBe('EURUSD');
  expect(drill.query.get('family')).toBe('direction:intraday');
  await expect(page.getByTestId('ri-freshness-spent')).toContainText('studio-holdout:88');
  await page.getByTestId('ri-freshness-reg-id').fill('9');
  await page.getByTestId('ri-freshness-reg-lookup').click();
  await expect(page.getByTestId('ri-freshness-reg')).toContainText('Compression adds Brier skill');
});

test('dependencies: what depends on a corrected feed, transitively, from the engine route', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/dependencies?kind=Feed&id=3');
  await expect(page.getByTestId('ri-deps-table')).toContainText('Compression adds no Brier skill');
  await expect(page.getByTestId('ri-deps-table')).toContainText('owns finding #101');
  const call = engine.calls.find((c) => c.path === '/dependents')!;
  expect(call.query.get('kind')).toBe('Feed');
  expect(call.query.get('id')).toBe('3');
  await page.getByTestId('ri-deps-kind').selectOption('Strategy');
  await page.getByTestId('ri-deps-id').fill('901');
  await page.getByTestId('ri-deps-check').click();
  await expect
    .poll(() => engine.calls.some((c) => c.path === '/dependents' && c.query.get('id') === '901'))
    .toBe(true);
});

test('proposals: the agent-made Studio proposals with the run, mandate and question each serves', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/proposals');
  await expect(page.getByTestId('ri-proposals-table')).toBeVisible();
  await expect(page.locator('[data-testid^="ri-proposals-row-"]').first()).toBeVisible();
  expect(engine.calls.find((c) => c.path === '/proposals/list')!.query.get('source')).toBe('agent');
  await expect(page.getByTestId('ri-untrusted').first()).toBeVisible();
});

test('research performance; autonomous deployment: caps, confirmations, handoffs with accountability, an optional halt', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/handoffs/7/halt'
        ? {
            json: ok(
              riHandoff({ status: 'Halted', haltReason: 'Diverging from its prediction' }),
              'Halt requested.',
            ),
          }
        : undefined,
  });
  await open(page, '/performance');
  await expect(page.locator('[data-testid^="ri-performance-record-"]').first()).toContainText(
    /critic/i,
  );
  await expect(page.getByTestId('ri-performance-changes')).toContainText('L1');
  await expect(page.getByTestId('ri-performance-history')).toBeVisible();
  await page.goto(`${AREA}/deployment`);
  await settled(page);
  await expect(page.getByTestId('ri-deployment-requests')).toContainText(
    'Development criteria passed',
  );
  await expect(page.getByTestId('ri-deploy-caps')).toContainText('0.01 lot');
  await expect(page.getByTestId('ri-deploy-conf-5')).toContainText('candidate/trees');
  await page.getByTestId('ri-deploy-acc-toggle-7').click();
  await expect(page.getByTestId('ri-deploy-acc-7')).toContainText('Diverged');
  // The handoff's provenance links its registration in Freshness and its binding in Studio.
  await expect(
    page.getByTestId('ri-deploy-handoff-detail').locator('a[href*="freshness?registration="]'),
  ).toHaveCount(1);
  await page.getByTestId('ri-deploy-halt-7').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await dialog.getByTestId('rs-reason').fill('Diverging from its prediction');
  await expect(dialog.getByTestId('rs-reason-confirm')).toBeDisabled();
  await dialog.getByTestId('typed-confirm').fill('HALT');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect.poll(() => sent(engine, 'POST', '/handoffs/7/halt').length).toBe(1);
  expect(sent(engine, 'POST', '/handoffs/7/halt')[0].body).toEqual({
    reason: 'Diverging from its prediction',
  });
  await expect(page.getByTestId('ri-deploy-notice')).toContainText('Halt requested.');
});

test('imports: an ambiguous record is marked untrusted; accepting it is an optional, noted override', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/imports/31/override'
        ? { json: ok('Accepted', 'Accepted.') }
        : undefined,
  });
  await open(page, '/imports');
  await expect(page.getByTestId('ri-imports-injection-31')).toBeVisible();
  await page.getByTestId('ri-imports-accept-31').click();
  await confirmWithReason(page, 'Checked against the ledger by hand');
  await expect.poll(() => sent(engine, 'POST', '/imports/31/override').length).toBe(1);
  expect(sent(engine, 'POST', '/imports/31/override')[0].body).toEqual({
    action: 'accept',
    note: 'Checked against the ledger by hand',
  });
});

test('admin: pausing the organisation needs a reason and PAUSE; a tool is switched off with a reason', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) => {
      if (c.method === 'POST' && c.path === '/admin/pause')
        return { json: ok(riStatus({ tenantPaused: true }), 'Paused.') };
      if (c.method === 'PUT' && c.path === '/admin/tools/memory.search')
        return { json: ok(riStatus(), 'Tool disabled.') };
      return undefined;
    },
  });
  await open(page, '/admin');
  // The effective state leads the page; nothing is required of the observer.
  await expect(page.getByTestId('ri-admin-effective')).toContainText('Running');
  await page.getByTestId('ri-admin-tenant-toggle').click();
  // Focus starts on Cancel and no problem is printed before the word is typed.
  await expect(page.getByTestId('rs-reason-cancel')).toBeFocused();
  // (the typed field's own label reads "Type PAUSE to confirm"; a PROBLEM is a `.problem` line of the dialog)
  await expect(page.getByTestId('rs-reason-dialog').locator('.problem')).toHaveCount(0);
  await confirmWithReason(page, 'Incident drill', 'PAUSE');
  await expect.poll(() => sent(engine, 'POST', '/admin/pause').length).toBe(1);
  expect(sent(engine, 'POST', '/admin/pause')[0].body).toEqual({
    scope: 'tenant',
    reason: 'Incident drill',
  });
  await page.getByTestId('ri-admin-tool-toggle-memory.search').click();
  await confirmWithReason(page, 'Search index rebuild');
  await expect.poll(() => sent(engine, 'PUT', '/admin/tools/memory.search').length).toBe(1);
});

test('without intel.admin there is no Admin tab and the admin route is refused; without intel.read no area at all', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['intel.admin']);
  const engine = await mockEngine(page);
  await open(page, '');
  await expect(page.getByTestId('ri-tab-briefing')).toBeVisible();
  await expect(page.getByTestId('ri-tab-admin')).toHaveCount(0);
  await page.goto(`${AREA}/admin`);
  // The console refuses in place (the access page names the missing key); the admin view never renders.
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  await expect(page.getByTestId('ri-admin-state')).toHaveCount(0);
  expect(sent(engine, 'GET', '/admin/status')).toHaveLength(0);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['intel.read']);
  await mockEngine(page);
  await page.goto('/research-studio');
  await settled(page);
  await expect(
    page.locator('nav').getByRole('link', { name: 'Research Intelligence' }),
  ).toHaveCount(0);
  await page.goto(AREA);
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  await expect(page.getByTestId('ri-tab-briefing')).toHaveCount(0);
});

const VIEWS = [
  '',
  '/programmes',
  '/programmes/3',
  '/mandates/12',
  '/agents',
  '/agents/77',
  '/investigations/21',
  '/findings',
  '/findings/101',
  '/questions/41',
  '/freshness',
  '/dependencies',
  '/proposals',
  '/performance',
  '/deployment',
  '/imports',
  '/admin',
  '/descriptors',
  '/descriptors/31',
  '/related?q=compression%20EURUSD',
  '/related?q=lunar%20phases',
  '/benchmark',
  '/benchmark/runs/4',
  '/sealing',
];

test('every view: no WCAG 2.1 AA violations, and live updates fall back to polling when the hub is refused', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    const violations = await axeViolations(page);
    expect(violations, `${v || '/'}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
  await expect(page.getByTestId('ri-feed-status')).toContainText(/unavailable|offline/i);
});

test('every view at 200% zoom: no horizontal scroll; the keyboard reaches the area tabs with a visible focus ring', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    expect(await pageOverflow(page), `${v || '/'} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '/agents');
  await revealTab(page, 'ri-tab-findings');
  const tab = page.getByTestId('ri-tab-findings');
  await tab.focus();
  await expect(tab).toBeFocused();
  const ring = await tab.evaluate((el) => {
    const s = getComputedStyle(el);
    return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
  });
  expect(ring).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/intelligence\/findings$/);
  await context.close();
});

test('a refused write is shown in place and leaves no stale message behind', async ({ page }) => {
  await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/agent-runs/77/stop'
        ? {
            json: {
              status: false,
              data: null,
              message: 'The run already ended.',
              responseCode: '-11',
            },
          }
        : undefined,
  });
  await open(page, '/agents/77');
  await page.getByTestId('ri-agent-run-stop').click();
  await confirmWithReason(page, 'Stop it please');
  await expect(page.getByTestId('rs-reason-error')).toContainText('The run already ended.');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('rs-reason-dialog')).toHaveCount(0);
  await expect(page.locator('app-toast, .toast')).toHaveCount(0);
});

// ─────────────────────────────── RI-8: descriptors, related work, benchmark, sealing (I3) ───────────────────────────────

test('descriptors: list with the Ambiguous flag → one descriptor’s seven dimensions with provenance per fact and unknowns', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/descriptors');
  await expect(page.getByTestId('ri-descriptors-row-31')).toContainText(
    'local symmetric gradient boosting',
  );
  await expect(page.getByTestId('ri-descriptors-row-32')).toContainText('extractions disagreed');
  await expect(
    page.getByTestId('ri-descriptors-row-33').getByTestId('ri-sealed-badge'),
  ).toBeVisible();
  await page.getByTestId('ri-descriptors-status').selectOption('Ambiguous');
  await expect
    .poll(() =>
      engine.calls.some(
        (c) => c.path === '/descriptors/list' && c.query.get('status') === 'Ambiguous',
      ),
    )
    .toBe(true);
  await page.getByTestId('ri-descriptors-status').selectOption('');
  await page.getByTestId('ri-descriptors-row-31').getByRole('link', { name: '#31' }).click();
  await expect(page).toHaveURL(/\/intelligence\/descriptors\/31$/);
  await expect(page.getByTestId('ri-fact-decision.statement')).toContainText('extracted');
  await expect(
    page.getByTestId('ri-fact-decision.statement').getByTestId('ri-untrusted').first(),
  ).toContainText('enter long when the squeeze resolves up');
  await expect(
    page.getByTestId('ri-fact-population.session').getByTestId('ri-fact-unknown'),
  ).toBeVisible();
  await expect(page.getByTestId('ri-descriptor-plan')).toContainText('Amended');
  await page.getByTestId('ri-descriptor-related').click();
  await expect(page).toHaveURL(/\/intelligence\/related\?subjectKind=descriptor&subjectId=31/);
  await expect(page.getByTestId('ri-related-answer')).toBeVisible();
  expect(engine.calls.some((c) => c.path === '/related' && c.query.get('subjectId') === '31')).toBe(
    true,
  );
});

test('related work: channels, classification, what matches / differs / is reusable; "No relevant precedent" is its own answer', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/related');
  await page.getByTestId('ri-related-q').fill('Does compression predict EURUSD H1 entries?');
  await page.getByTestId('ri-related-submit').click();
  const first = page.getByTestId('ri-related-item-ledger:TRIALS.md#T33');
  await expect(first.getByTestId('ri-related-class')).toHaveText(/Likely duplicate/);
  await expect(first.getByTestId('ri-related-reusable')).toContainText(
    'local symmetric gradient boosting',
  );
  await expect(first.getByTestId('ri-related-impl')).toContainText('not what ran');
  await expect(page.getByTestId('ri-related-contradictions')).toContainText('Adopted vs Rejected');
  await expect(page).toHaveURL(/q=Does/);
  await page.getByTestId('ri-related-q').fill('Do lunar phases move EURUSD?');
  await page.getByTestId('ri-related-submit').click();
  await expect(page.getByTestId('ri-related-none')).toContainText('No relevant precedent');
  expect(sent(engine, 'GET', '/related').length).toBeGreaterThanOrEqual(2);
});

test('benchmark: suites, runs with denominators, a run’s scored cases; starting an offline run is confirmed and sends the command', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/benchmark/runs'
        ? { json: ok(9, 'Benchmark run queued.') }
        : undefined,
  });
  await open(page, '/benchmark');
  await expect(page.getByTestId('ri-bench-sealed')).toContainText('322 sealed');
  await expect(page.getByTestId('ri-bench-run-4')).toContainText('261/289');
  await expect(page.getByTestId('ri-bench-evals')).toContainText('designer.differentiate.01');
  await page.getByTestId('ri-bench-label').fill('nightly');
  await page.getByTestId('ri-bench-start-open').click();
  await page.getByRole('button', { name: 'Start run' }).click();
  await expect.poll(() => sent(engine, 'POST', '/benchmark/runs').length).toBe(1);
  expect(sent(engine, 'POST', '/benchmark/runs')[0].body).toEqual({
    mode: 'offline',
    retrieval: 'relatedWork',
    label: 'nightly',
    mandateId: null,
  });
  await expect(page.getByTestId('ri-benchmark-notice')).toContainText('#9 queued');
  await page.getByTestId('ri-bench-run-4').getByRole('link', { name: '#4' }).click();
  await expect(page.getByTestId('ri-brun-metrics')).toContainText('86/94');
  await expect(page.getByTestId('ri-brun-detail-901')).toBeVisible();
});

test('sealing (intel.admin): sealing a record needs a reason and SEAL; benchmark cases stay sealed', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/sealing/seal'
        ? { json: ok(3, '3 record(s) sealed for evaluation.') }
        : undefined,
  });
  await open(page, '/sealing');
  await expect(page.getByTestId('ri-sealing-row-benchmarkCase-3')).toContainText('always sealed');
  await page.getByTestId('ri-sealing-new-kind').selectOption('question');
  await page.getByTestId('ri-sealing-new-id').fill('41');
  await page.getByTestId('ri-sealing-new-open').click();
  await expect(page.getByTestId('rs-reason-dialog')).toContainText(
    'decision records and descriptors are sealed with it',
  );
  await confirmWithReason(page, 'Held out for the decision benchmark', 'SEAL');
  await expect.poll(() => sent(engine, 'POST', '/sealing/seal').length).toBe(1);
  expect(sent(engine, 'POST', '/sealing/seal')[0].body).toEqual({
    kind: 'question',
    id: 41,
    reason: 'Held out for the decision benchmark',
  });
  await expect(page.getByTestId('ri-sealing-notice')).toContainText('3 record(s) sealed');
});

const SEALED_WORDS = [
  'SEALED-DESCRIPTOR-TITLE',
  'SEALED-QUESTION-TITLE',
  'SEALED-FINDING',
  'SEALED-CASE-QUESTION',
];

test('LEAK CHECK: without intel.admin no sealed record reaches any view — lists, totals, related work, links, deep links, benchmark details, realtime', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['intel.admin']);
  const engine = await mockEngine(page, { admin: false });
  const leaks: string[] = [];
  const check = async (where: string) => {
    const text = (await page.locator('main, body').first().innerText()).toUpperCase();
    for (const w of SEALED_WORDS) if (text.includes(w)) leaks.push(`${where}: ${w}`);
    const hrefs = await page
      .locator('a[href]')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    for (const h of hrefs)
      if (/\/(questions\/77|findings\/105|descriptors\/33)\b/.test(h))
        leaks.push(`${where}: link ${h}`);
    if (await page.getByTestId('ri-sealed-badge').count()) leaks.push(`${where}: sealed badge`);
  };
  for (const v of [
    '/descriptors',
    '/findings?q=T19',
    '/related?q=compression%20EURUSD',
    '/benchmark/runs/4',
    '',
  ]) {
    await open(page, v);
    await check(v || '/');
  }
  // Totals come from the engine's own (scrubbed) pager: nothing is counted that is not shown.
  await open(page, '/descriptors');
  await expect(page.getByTestId('ri-descriptors-total')).toContainText('2 descriptors');
  await expect(page.getByTestId('ri-brun-admin-only')).toHaveCount(0);
  await open(page, '/benchmark/runs/4');
  await expect(page.getByTestId('ri-brun-admin-only').first()).toBeVisible();
  // Deep links to sealed ids read exactly like a missing id.
  for (const v of ['/descriptors/33', '/questions/77']) {
    await open(page, v);
    await expect(page.getByTestId('rs-panel-notFound')).toBeVisible();
    await check(v);
  }
  // No Sealing tab and the route is refused.
  await expect(page.getByTestId('ri-tab-sealing')).toHaveCount(0);
  await page.goto(`${AREA}/sealing`);
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  expect(sent(engine, 'GET', '/sealing/list')).toHaveLength(0);
  expect(leaks).toEqual([]);
});

test('LEAK CHECK (control): with intel.admin the same sealed records are listed and marked', async ({
  page,
}) => {
  await mockEngine(page, { admin: true });
  await open(page, '/descriptors');
  await expect(
    page.getByTestId('ri-descriptors-row-33').getByTestId('ri-sealed-badge'),
  ).toBeVisible();
  await expect(page.getByTestId('ri-descriptors-total')).toContainText('3 descriptors');
  await open(page, '/questions/77');
  // The question's own sealed notice (its sealed findings carry their own row badges too).
  await expect(page.getByTestId('ri-sealed-badge').and(page.getByRole('note'))).toBeVisible();
  await open(page, '/related?q=compression%20EURUSD');
  await expect(
    page.getByTestId('ri-related-item-question:77').getByTestId('ri-sealed-badge'),
  ).toBeVisible();
});

test('optional ledger and memory writes close the route gaps: register a trial plan, declare exposure, record a question', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) => {
      if (c.method === 'POST' && c.path === '/registrations')
        return { json: ok(14, 'Registered.') };
      if (c.method === 'POST' && c.path === '/exposure')
        return { json: ok(88, 'Declared UNREGISTERED: no open registration covers the window.') };
      if (c.method === 'POST' && c.path === '/questions')
        return { json: ok(52, 'Question recorded.') };
      return undefined;
    },
  });
  await open(page, '/freshness');
  await page.getByTestId('ri-ledger-hypothesis').fill('Compression predicts direction');
  await page.getByTestId('ri-ledger-from').fill('2024-01-01');
  await page.getByTestId('ri-ledger-to').fill('2024-02-01');
  await page.getByTestId('ri-ledger-register-open').click();
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await expect.poll(() => sent(engine, 'POST', '/registrations').length).toBe(1);
  await expect(page.getByTestId('ri-ledger-result')).toContainText('Registration #14');
  await expect.poll(() => engine.calls.some((c) => c.path === '/registrations/14')).toBe(true);
  await page.getByTestId('ri-ledger-producer').fill('notebook:alice/eurusd');
  await page.getByTestId('ri-ledger-exp-from').fill('2024-01-01');
  await page.getByTestId('ri-ledger-exp-to').fill('2024-01-31');
  await page.getByTestId('ri-ledger-exposure-open').click();
  // Declaring spends freshness for good: the typed word DECLARE is required (Cancel holds focus).
  await expect(page.getByRole('button', { name: 'Declare', exact: true })).toBeDisabled();
  await page.getByTestId('typed-confirm').fill('DECLARE');
  await page.getByRole('button', { name: 'Declare', exact: true }).click();
  await expect(page.getByTestId('ri-ledger-result')).toContainText('UNREGISTERED');
  await open(page, '/findings');
  // Recording a question is optional: it lives in a drawer opened from the page header.
  await page.getByTestId('ri-findings-record-open').click();
  await page.getByTestId('ri-qform-title').fill('Does compression add skill beyond momentum?');
  await page.getByTestId('ri-qform-decision').fill('Keep compression features or not');
  await page.getByTestId('ri-qform-open').click();
  await page.getByRole('button', { name: 'Record question' }).click();
  await expect(page.getByTestId('ri-qform-result')).toContainText('Question recorded.');
  expect(sent(engine, 'POST', '/questions')[0].body).toMatchObject({
    title: 'Does compression add skill beyond momentum?',
    priority: 0,
  });
});
