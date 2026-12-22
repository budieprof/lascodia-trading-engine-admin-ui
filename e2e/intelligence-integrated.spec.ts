import { type Page, expect, test } from '@playwright/test';

import { axeViolations, settled } from './support/a11y';
import { signIn } from './support/console-session';
import { mockEngine as mockPi } from './support/pi-engine';
import { mockEngine as mockRi } from './support/ri-engine';

/**
 * Roadmap I1/I3 combined certification, in the browser: Research Intelligence and Portfolio Intelligence served by ONE
 * console build, against both mocked engines at once (nothing reaches a real engine; the session fixture refuses the hub
 * socket, so both areas run on their polling fallback). Permission sets, event streams and deep links are checked across
 * the two panes; each area's own suite (`research-intelligence.spec.ts`, `portfolio-intelligence.spec.ts`) and the
 * Research Studio suite run in the same Playwright invocation.
 */

const RI = '/research-studio/intelligence';
const PI = '/portfolio-intelligence';
const NO_ACCESS = 'You do not have access to this page';
const INTEL = ['intel.read', 'intel.review', 'intel.mandate', 'intel.admin', 'intel.register'];
const PORTFOLIO = ['portfolio.read', 'portfolio.manage', 'portfolio.admin'];

async function both(page: Page, admin = true) {
  return { ri: await mockRi(page, { admin }), pi: await mockPi(page) };
}

/** Navigates and waits on the page's own condition (`settled`), not on the dev server's slow `load` event. */
async function go(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'commit' });
  await settled(page);
}

const navLink = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name, exact: true });

test('permission sets, one tab, four sign-ins: every key → RI only → PI only → readers of both', async ({
  page,
}) => {
  // By design ~16 full page loads in one test (four identities on ONE page — the sequence that exposed the stale
  // refusal): slow, not flaky, so it is marked slow rather than waiting on anything but the page's own conditions.
  test.slow();
  // One page on purpose: each re-sign-in reloads the same URLs the previous identity was refused or allowed on. Before
  // the security review of 2026-12-22 a refusal's history entry re-opened the refusal on reload (Angular restored
  // `ɵrouterUrl`), so this sequence failed; the refusal page now forgets it and every load re-checks.
  const as = async (denied: readonly string[], admin = true) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await signIn(page, denied);
    return both(page, admin);
  };

  // every key
  await as([]);
  await go(page, RI);
  await expect(navLink(page, 'Research Intelligence')).toBeVisible();
  await expect(navLink(page, 'Portfolio Intelligence')).toBeVisible();
  // One compact tab row since the research kit v2: Admin and Sealing may sit in its More menu (attached, offered).
  await expect(page.getByTestId('ri-tab-admin')).toBeAttached();
  await expect(page.getByTestId('ri-tab-sealing')).toBeAttached();
  await go(page, PI);
  await expect(page.getByTestId('pi-tab-admin')).toBeAttached();

  // Research Intelligence only (no portfolio.* key)
  const riOnly = await as(PORTFOLIO);
  await go(page, `${RI}/descriptors`);
  await expect(page.getByTestId('ri-descriptors-table')).toBeVisible();
  await expect(navLink(page, 'Portfolio Intelligence')).toHaveCount(0);
  await go(page, `${PI}/accounts/7/timeline`);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  expect(riOnly.pi.calls).toHaveLength(0);

  // Portfolio Intelligence only (no intel.* key) — the SAME refused URL now opens
  const piOnly = await as(INTEL);
  await go(page, `${PI}/accounts/7/timeline`);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toHaveCount(0);
  await expect(page.getByTestId('pi-tab-admin')).toBeAttached();
  await expect(navLink(page, 'Research Intelligence')).toHaveCount(0);
  await go(page, `${RI}/benchmark`);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  expect(piOnly.ri.calls).toHaveLength(0);

  // Readers of both (the Analyst bundle): both panes, neither admin tab, no sealing, no admin routes.
  const readers = await as(
    [
      'intel.review',
      'intel.mandate',
      'intel.admin',
      'intel.register',
      'portfolio.manage',
      'portfolio.admin',
    ],
    false,
  );
  await go(page, `${RI}/benchmark`);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toHaveCount(0);
  await go(page, RI);
  await expect(page.getByTestId('ri-tab-briefing')).toBeVisible();
  await expect(page.getByTestId('ri-tab-admin')).toHaveCount(0);
  await expect(page.getByTestId('ri-tab-sealing')).toHaveCount(0);
  await go(page, `${RI}/sealing`);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  await go(page, PI);
  await expect(page.getByTestId('pi-tab-admin')).toHaveCount(0);
  await go(page, `${PI}/admin`);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  expect(
    readers.ri.calls.filter((c) => c.path.startsWith('/sealing') || c.path.startsWith('/admin')),
  ).toHaveLength(0);
  expect(readers.pi.calls.filter((c) => c.path.startsWith('/admin'))).toHaveLength(0);
});

test('event streams: with the hub refused both panes say so and keep up by polling their OWN routes', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  const { ri, pi } = await both(page);
  await go(page, `${RI}/benchmark`);
  await expect(page.getByTestId('ri-feed-status')).toContainText(/unavailable|offline|polling/i);
  const riRuns = () => ri.calls.filter((c) => c.path === '/benchmark/runs/list').length;
  const before = riRuns();
  await expect.poll(riRuns, { timeout: 25_000 }).toBeGreaterThan(before);
  expect(pi.calls).toHaveLength(0);

  await go(page, `${PI}/accounts/7/timeline`);
  await expect(page.getByTestId('pi-feed')).toBeVisible();
  const piTimeline = () => pi.calls.filter((c) => c.path === '/accounts/7/timeline').length;
  const piBefore = piTimeline();
  const riAfterLeaving = ri.calls.length;
  await expect.poll(piTimeline, { timeout: 25_000 }).toBeGreaterThan(piBefore);
  // Leaving the RI area stopped its feed: no RI poll while the PI pane is open.
  expect(ri.calls.length).toBe(riAfterLeaving);
});

test('deep links: RI-8 and PI views open directly, link across, and survive back/forward in one session', async ({
  page,
}) => {
  // By design six full deep-link loads plus history moves in one session: slow, not flaky (every wait is on a condition).
  test.slow();
  await signIn(page);
  const { ri, pi } = await both(page);
  await go(page, `${RI}/descriptors/31`);
  await expect(page.getByTestId('ri-descriptor-main')).toBeVisible();
  await go(page, `${RI}/related?subjectKind=descriptor&subjectId=31`);
  await expect(page.getByTestId('ri-related-answer')).toBeVisible();
  expect(
    ri.calls.some((c) => c.path === '/related' && c.query.get('subjectKind') === 'descriptor'),
  ).toBe(true);
  await page
    .getByTestId('ri-related-item-ledger:TRIALS.md#T33')
    .getByRole('link', { name: 'descriptor #31' })
    .click();
  await expect(page).toHaveURL(new RegExp(`${RI}/descriptors/31$`));
  await go(page, `${RI}/benchmark/runs/4`);
  await expect(page.getByTestId('ri-brun-metrics')).toBeVisible();
  await go(page, `${PI}/comparisons/91`);
  await expect(page).toHaveURL(new RegExp(`${PI}/comparisons/91`));
  expect(pi.calls.some((c) => c.path === '/comparisons/91')).toBe(true);
  await go(page, `${PI}/accounts/7/timeline`);
  await navLink(page, 'Research Intelligence').click();
  await expect(page).toHaveURL(new RegExp(`${RI}$`));
  await expect(page.getByTestId('ri-tab-briefing')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${PI}/accounts/7/timeline`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${PI}/comparisons/91`));
  await page.goForward();
  await page.goForward();
  await expect(page.getByTestId('ri-tab-briefing')).toBeVisible();
  // the freshness deep link from a registration-sourced descriptor
  await go(page, `${RI}/freshness?registration=9`);
  await expect(page.getByTestId('ri-freshness-reg')).toBeVisible();
});

test('both panes together: no WCAG 2.1 AA violations on the new RI-8 views next to PI views', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  await both(page);
  for (const v of [
    `${RI}/descriptors`,
    `${RI}/related?q=compression`,
    `${RI}/sealing`,
    `${PI}`,
    `${PI}/admin`,
  ]) {
    await go(page, v);
    const violations = await axeViolations(page);
    expect(violations, `${v}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
});
