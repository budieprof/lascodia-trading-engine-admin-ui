import { type Page, type Route, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow, settled } from './support/a11y';
import { signIn } from './support/console-session';
import {
  ok,
  paged,
  piAttribution,
  piComparison,
  piCostModel,
  piDivergence,
  piObjective,
  piOpportunities,
  piOpportunity,
  piReconciliation,
  piRules,
  piStatistic,
  piStatus,
  piTimeline,
} from '../src/app/features/portfolio-intelligence/testing/pi-fixtures';

/**
 * Portfolio Intelligence console (engine module PI) end to end, against a mocked engine: every
 * `/portfolio-intelligence/*` call (and the two trading-account reads the area uses) is answered here; nothing reaches a
 * real engine (the session fixture answers 404 to anything else and refuses sockets, so the area runs on its polling
 * fallback). One test per view — the read, the view's optional action with its confirmation and the exact request it
 * sends — the "not available yet" state of the PI-2 routes turning into the real view on its own, then axe (WCAG 2.1
 * AA), keyboard reach with a visible focus ring, 200% zoom without horizontal scroll, UTC labels and permission gating.
 */

const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine';
const PI = `${ENGINE}/portfolio-intelligence`;
const AREA = '/portfolio-intelligence';

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
interface Reply {
  status?: number;
  json?: unknown;
  /** A plain 404 with no envelope: the route does not exist in this engine build. */
  notServed?: boolean;
}
interface Engine {
  calls: Call[];
  /** PI-2 comparison routes served? (false = plain 404, the engine has no PI-2 yet). */
  compareServed: boolean;
  extra?: (c: Call) => Reply | undefined;
}

function defaults(c: Call, e: Engine): Reply | undefined {
  const { method, path } = c;
  if (path.startsWith('/comparisons') && !e.compareServed) return { notServed: true };
  if (method === 'GET') {
    switch (path) {
      case '/accounts/7/objective':
        return { json: ok(piObjective()) };
      case '/accounts/7/objective/history':
        return {
          json: ok([
            piObjective(),
            piObjective({ id: 10, version: 1, effectiveFromUtc: '2026-12-10T00:00:00Z' }),
          ]),
        };
      case '/accounts/7/rules':
        return { json: ok(piRules()) };
      case '/accounts/7/timeline':
        return { json: ok(piTimeline()) };
      case '/accounts/7/opportunities': {
        const stage = c.query.get('stage');
        const many = Array.from({ length: 75 }, (_, i) =>
          piOpportunity({ id: 1000 + i, opportunityId: `sig:${2000 + i}:acct:7` }),
        );
        const all = [...piOpportunities().records, ...many];
        return {
          json: ok(
            piOpportunities({ records: stage ? all.filter((r) => r.stage === stage) : all }),
          ),
        };
      }
      case '/accounts/7/cost-model':
        return { json: ok(piCostModel()) };
      case '/accounts/7/reconciliation':
        return {
          json: ok(
            c.query.get('fresh')
              ? piReconciliation({ stored: false, id: null })
              : piReconciliation(),
          ),
        };
      case '/statistics/301':
        return { json: ok(piStatistic()) };
      case '/statistics/302':
        return {
          json: ok(
            piStatistic({ id: 302, name: 'optimizer daily R', clock: 'UtcDay', units: 'R' }),
          ),
        };
      case '/admin/status':
        return { json: ok(piStatus()) };
      case '/comparisons/list':
        return { json: ok(paged([piComparison()])) };
      case '/comparisons/91':
        return { json: ok(piComparison()) };
      case '/comparisons/91/divergences':
        return {
          json: ok(
            paged([piDivergence({ alternativeId: Number(c.query.get('alternativeId') ?? 403) })]),
          ),
        };
      case '/comparisons/91/attribution':
        return { json: ok([piAttribution()]) };
    }
  }
  if (method === 'PUT' && path === '/accounts/7/objective')
    return { json: ok(piObjective({ version: 3, source: 'Person' })) };
  if (method === 'POST' && path === '/comparisons') return { json: ok(92, 'Comparison queued.') };
  return undefined;
}

async function mockEngine(page: Page, init: Partial<Engine> = {}): Promise<Engine> {
  const engine: Engine = { calls: [], compareServed: true, ...init };
  await page.route(`${PI}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const call: Call = {
      method: req.method(),
      path: url.pathname.replace('/api/v1/lascodia-trading-engine/portfolio-intelligence', ''),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    engine.calls.push(call);
    const r = engine.extra?.(call) ?? defaults(call, engine);
    if (!r)
      return route.fulfill({
        status: 404,
        json: { status: false, message: 'not mocked', responseCode: '-14' },
      });
    if (r.notServed) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  await page.route(`${ENGINE}/trading-account/**`, async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/trading-account/list'))
      return route.fulfill({
        json: ok(
          paged([
            {
              id: 7,
              accountName: 'Exness Real9',
              accountType: 'Demo',
              currency: 'USD',
              brokerName: 'Exness',
            },
          ]),
        ),
      });
    if (url.pathname.endsWith('/trading-account/7'))
      return route.fulfill({
        json: ok({ id: 7, accountName: 'Exness Real9', accountType: 'Demo', currency: 'USD' }),
      });
    return route.fulfill({
      status: 404,
      json: { status: false, message: 'not mocked', responseCode: '-14' },
    });
  });
  return engine;
}

const sent = (engine: Engine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`);
  await settled(page);
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('accounts: the organisation’s accounts with their views, open by id, newest comparisons', async ({
  page,
}) => {
  await mockEngine(page);
  await open(page, '');
  await expect(page.getByTestId('pi-home-account-7')).toContainText('Exness Real9');
  await expect(page.getByTestId('pi-home-comparisons')).toContainText('#91');
  await page.getByTestId('pi-home-open-id').fill('301');
  await page.getByLabel('What').selectOption('statistics');
  await page.getByTestId('pi-home-open-go').click();
  await expect(page).toHaveURL(/\/portfolio-intelligence\/statistics\/301$/);
});

test('timeline: one declared clock, labelled; equity, underwater, exposure, margin, costs, refusals, allocation, members', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/accounts/7/timeline');
  await expect(page.getByTestId('pi-account-title')).toContainText('Exness Real9 · Account #7');
  await expect(page.getByTestId('pi-timeline-clock')).toContainText(
    'New York trading day (17:00 America/New_York roll',
  );
  await expect(page.getByTestId('pi-timeline-clock')).toContainText('UTC');
  await expect(page.locator('app-chart-card')).toHaveCount(7);
  await expect(page.getByTestId('pi-timeline-reasons')).toContainText('capacity.max_open');
  await expect(page.getByTestId('pi-timeline-members')).toContainText('Strategy #1208');
  await expect(page.getByTestId('pi-timeline-gaps')).toHaveText('1');
  const q = sent(engine, 'GET', '/accounts/7/timeline')[0].query;
  expect(q.get('from')).toMatch(/T00:00:00Z$/);
  expect(q.get('to')).toMatch(/T23:59:59Z$/);
  await page.getByTestId('pi-timeline-preset-90').click();
  await expect.poll(() => sent(engine, 'GET', '/accounts/7/timeline').length).toBe(2);
});

test('objective: the optional edit is validated, diffed and needs a reason AND the typed word', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/accounts/7/objective');
  await expect(page.getByTestId('pi-objective-version')).toContainText('v2');
  await expect(page.getByTestId('pi-rules-undeclared')).toContainText('trailingLoss');
  await page.getByTestId('pi-objective-edit').click();
  await page.getByTestId('pi-objective-f-horizon').fill('0');
  await expect(page.getByTestId('pi-objective-problem')).toContainText(
    'horizonTradingDays must be in [1, 2520]',
  );
  await page.getByTestId('pi-objective-f-horizon').fill('120');
  await page.getByTestId('pi-objective-review').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await expect(dialog.getByTestId('pi-objective-diff')).toContainText(
    'evaluation.horizonTradingDays: 60 → 120',
  );
  await dialog.getByTestId('rs-reason').fill('A longer horizon for this account');
  await expect(dialog.getByTestId('rs-reason-confirm')).toBeDisabled();
  await dialog.getByTestId('pi-typed-confirm').fill('CHANGE');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('pi-objective-notice')).toContainText('version 3');
  const put = sent(engine, 'PUT', '/accounts/7/objective');
  expect(put).toHaveLength(1);
  expect(put[0].body).toMatchObject({
    reason: 'A longer horizon for this account',
    expectedVersion: 2,
    document: { evaluation: { horizonTradingDays: 120 } },
  });
});

test('opportunity stream: coverage, stage filter sent to the engine, client filters and paging', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/accounts/7/opportunities');
  await expect(page.getByTestId('pi-op-gaps')).toContainText('before capture started');
  await expect(page.getByTestId('pi-op-page')).toContainText('1–50 of 78');
  await page.getByTestId('pi-op-next').click();
  await expect(page.getByTestId('pi-op-page')).toContainText('51–78 of 78');
  await page.getByTestId('pi-op-reason').fill('tier1');
  await expect(page.getByTestId('pi-op-page')).toContainText('1–1 of 1');
  await page.getByTestId('pi-op-stage').selectOption('Rejected');
  await page.getByTestId('pi-op-apply').click();
  await expect
    .poll(() => sent(engine, 'GET', '/accounts/7/opportunities').at(-1)?.query.get('stage'))
    .toBe('Rejected');
  await expect(page.getByTestId('pi-op-table')).toContainText('Spread above the limit');
});

test('cost model: a member whose evidence is on another key is labelled', async ({ page }) => {
  await mockEngine(page);
  await open(page, '/accounts/7/cost-model');
  await expect(page.getByTestId('pi-cm-mismatches')).toContainText('1 member(s)');
  await expect(page.getByTestId('pi-cm-row-1300-GBPUSD')).toContainText(
    'cannot back a P3 decision',
  );
});

test('reconciliation: status, unexplained differences, labelled trades, missing periods; compute now is read-only', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/accounts/7/reconciliation');
  await expect(page.getByTestId('pi-rec-status')).toHaveText('Unreconciled');
  await expect(page.getByTestId('pi-rec-differences')).toContainText(
    'balance change -500.00 vs ledger -450.00',
  );
  await expect(page.getByTestId('pi-rec-labels')).toContainText('external position');
  await expect(page.getByTestId('pi-rec-missing-list')).toContainText('before capture started');
  await page.getByTestId('pi-rec-compute').click();
  await expect(page.getByTestId('pi-rec-origin')).toContainText('Computed now, not stored');
  expect(sent(engine, 'GET', '/accounts/7/reconciliation').at(-1)?.query.get('fresh')).toBe('true');
  expect(engine.calls.every((c) => c.method === 'GET')).toBe(true);
});

test('statistic: provenance, and a refused comparison shows every mismatch', async ({ page }) => {
  await mockEngine(page);
  await open(page, '/statistics/301');
  await expect(page.getByTestId('pi-stat-denominator')).toContainText('n = 20');
  await expect(page.getByTestId('pi-stat-clock')).toContainText('New York trading day');
  await expect(page.getByTestId('pi-stat-missing')).toContainText('Excluded');
  await page.getByTestId('pi-stat-other').fill('302');
  await page.getByTestId('pi-stat-compare').click();
  await expect(page.getByTestId('pi-stat-refusal')).toContainText('cannot be compared');
  await expect(page.getByTestId('pi-stat-refusal')).toContainText('clock:');
});

test('comparison: alternatives side by side, first divergence, attribution', async ({ page }) => {
  const engine = await mockEngine(page);
  await open(page, '/comparisons/91');
  await expect(page.getByTestId('pi-cmp-decision')).toContainText('Decision: Keep');
  await expect(page.getByTestId('pi-alt-delta-AddSubstitute')).toContainText('-800.00');
  await expect(page.getByTestId('pi-alt-row-ReduceLeaveUnused')).toBeVisible();
  await expect(page.getByTestId('pi-alt-row-Defer')).toContainText('Ruled out');
  await expect(page.getByTestId('pi-alt-refused')).toContainText('Refused:');
  await page.getByTestId('pi-cmp-view-divergence').click();
  await expect(page.getByTestId('pi-div-binding')).toContainText('slots: 5 of 5');
  await expect(page.getByTestId('pi-div-competing')).toContainText('bt:m3:t4:L');
  await expect(page.getByTestId('pi-div-chain')).toContainText('the slot s1 held in Keep was free');
  expect(
    sent(engine, 'GET', '/comparisons/91/divergences').some(
      (c) => c.query.get('firstOnly') === 'true',
    ),
  ).toBe(true);
  await page.getByTestId('pi-cmp-view-attribution').click();
  await expect(page.getByTestId('pi-attr-row-s3')).toContainText('± 650.00');
  await expect(page).toHaveURL(/view=attribution/);
});

test('"What did this strategy add?": not available yet until PI-2 serves, then the real view on its own; queue is confirmed', async ({
  page,
}) => {
  await page.clock.install();
  const engine = await mockEngine(page, { compareServed: false });
  await open(page, '/accounts/7/comparisons');
  await expect(page.getByTestId('pi-what-added-unavailable')).toContainText('Not available yet');
  await expect(page.getByTestId('pi-what-added-open')).toHaveCount(0);
  // The engine is deployed with PI-2: the entry re-probes on its own and becomes the real view.
  engine.compareServed = true;
  await page.clock.fastForward(61_000);
  await expect(page.getByTestId('pi-what-added-list')).toContainText('#91');
  await page.getByTestId('pi-what-added-open').click();
  await page.getByTestId('pi-what-added-subject-1300').check();
  await page.getByTestId('pi-what-added-queue').click();
  expect(sent(engine, 'POST', '/comparisons')).toHaveLength(0);
  await page.getByRole('button', { name: 'Queue comparison', exact: true }).click();
  await expect(page.getByTestId('pi-what-added-notice')).toContainText('Comparison queued.');
  const post = sent(engine, 'POST', '/comparisons');
  expect(post).toHaveLength(1);
  expect(post[0].body).toMatchObject({
    kind: 'WhatDidThisAdd',
    entryPoint: 'Account',
    tradingAccountId: 7,
    subjectStrategyIds: [1300],
  });
});

test('admin: until the engine has the kill switch it says "not available yet" and offers no control', async ({
  page,
}) => {
  await mockEngine(page);
  await open(page, '/admin');
  await expect(page.getByTestId('pi-admin-capture')).toContainText('breaker closed');
  await expect(page.getByTestId('pi-admin-backlog')).toContainText('2 pending');
  await expect(page.getByTestId('pi-admin-pause-unavailable')).toContainText('Not available yet');
  await expect(page.getByRole('button', { name: /pause|resume/i })).toHaveCount(0);
});

test('admin: pausing needs a reason and PAUSE; platform-wide is offered in House; the state follows', async ({
  page,
}) => {
  let paused = false;
  const engine = await mockEngine(page, {
    extra: (c) => {
      if (c.method === 'GET' && c.path === '/admin/status')
        return {
          json: ok(
            piStatus({
              paused,
              pausedReason: paused ? 'Bad reconciliation' : null,
              globalPaused: false,
            }),
          ),
        };
      if (c.method === 'POST' && c.path === '/admin/pause') {
        paused = true;
        return {
          json: ok(
            piStatus({ paused: true, pausedReason: 'Bad reconciliation', globalPaused: false }),
            'Paused.',
          ),
        };
      }
      return undefined;
    },
  });
  await open(page, '/admin');
  // The e2e session acts in House: both switches are offered.
  await expect(page.getByTestId('pi-admin-global-toggle')).toBeVisible();
  await page.getByTestId('pi-admin-tenant-toggle').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await dialog.getByTestId('rs-reason').fill('Bad reconciliation');
  await expect(dialog.getByTestId('rs-reason-confirm')).toBeDisabled();
  await dialog.getByTestId('pi-typed-confirm').fill('PAUSE');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('pi-admin-notice')).toContainText('Paused.');
  await expect(page.getByTestId('pi-admin-tenant-paused')).toContainText('PAUSED');
  await expect(page.getByTestId('pi-admin-tenant-toggle')).toContainText(
    'Resume this organisation',
  );
  const post = sent(engine, 'POST', '/admin/pause');
  expect(post).toHaveLength(1);
  expect(post[0].body).toEqual({ scope: 'tenant', reason: 'Bad reconciliation' });
  expect(await axeViolations(page)).toEqual([]);
});

test('without portfolio.admin no Admin tab and the route is refused; without portfolio.read no area at all', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['portfolio.admin']);
  const engine = await mockEngine(page);
  await open(page, '');
  await expect(page.getByTestId('pi-tab-accounts')).toBeVisible();
  await expect(page.getByTestId('pi-tab-admin')).toHaveCount(0);
  await page.goto(`${AREA}/admin`);
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  expect(sent(engine, 'GET', '/admin/status')).toHaveLength(0);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['portfolio.read']);
  await mockEngine(page);
  await page.goto('/dashboard');
  await settled(page);
  await expect(
    page.locator('nav').getByRole('link', { name: 'Portfolio Intelligence' }),
  ).toHaveCount(0);
  await page.goto(AREA);
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  await expect(page.getByTestId('pi-tab-accounts')).toHaveCount(0);
});

const VIEWS = [
  '',
  '/accounts/7/timeline',
  '/accounts/7/objective',
  '/accounts/7/opportunities',
  '/accounts/7/cost-model',
  '/accounts/7/reconciliation',
  '/accounts/7/comparisons',
  '/statistics/301',
  '/comparisons/91',
  '/comparisons/91?view=divergence',
  '/comparisons/91?view=attribution',
  '/admin',
];

test('every view: no WCAG 2.1 AA violations; every time on screen is labelled UTC', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    const violations = await axeViolations(page);
    expect(violations, `${v || '/'}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
    // A time of day on screen always carries its zone.
    const unlabelled = await page.evaluate(() => {
      const main = document.querySelector('main')?.innerText ?? '';
      return (main.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?! UTC)/g) ?? []).slice(0, 3);
    });
    expect(unlabelled, `${v}: times without UTC`).toEqual([]);
  }
  // The comparisons-not-served state is accessible too.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page);
  await mockEngine(page, { compareServed: false });
  await open(page, '/comparisons/91');
  await expect(page.getByTestId('pi-cmp-unavailable')).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test('every view at 200% zoom: no horizontal scroll; the keyboard reaches every account view with a visible focus ring', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    expect(await pageOverflow(page), `${v || '/'} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '/accounts/7/timeline');
  for (const t of [
    'objective',
    'opportunities',
    'cost-model',
    'reconciliation',
    'comparisons',
    'timeline',
  ]) {
    const tab = page.getByTestId(`pi-acct-tab-${t}`);
    await tab.focus();
    await expect(tab).toBeFocused();
    const ring = await tab.evaluate((el) => {
      const s = getComputedStyle(el);
      return (
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'
      );
    });
    expect(ring, `${t} focus ring`).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/accounts/7/${t}$`));
  }
  await context.close();
});

test('the comparison view switch and the objective dialog work from the keyboard; Escape closes the dialog', async ({
  page,
}) => {
  await mockEngine(page);
  await open(page, '/comparisons/91');
  await page.getByTestId('pi-cmp-view-divergence').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pi-cmp-view-divergence')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pi-div-first')).toBeVisible();
  await open(page, '/accounts/7/objective');
  await page.getByTestId('pi-objective-edit').click();
  await page.getByTestId('pi-objective-f-mwc').fill('1');
  await page.getByTestId('pi-objective-review').click();
  await expect(page.getByTestId('rs-reason-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('rs-reason-dialog')).toHaveCount(0);
});
