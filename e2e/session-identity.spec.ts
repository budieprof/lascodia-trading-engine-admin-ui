import { type Page, type Route, expect, test } from '@playwright/test';

import { settled } from './support/a11y';
import { ALL_PERMISSIONS, signInAs, type SessionIdentity } from './support/console-session';

/**
 * Security review 2026-12-22: one browser tab, two people. Alice (every key, platform staff) signs out or is replaced by
 * Bob (no platform key) in the same browser. Bob must never see or use Alice's permission-gated controls or the data her
 * pages loaded. A full page load proves it: a marker set on Alice's page must be gone before Bob's view renders.
 *
 * The page: Research Studio operations (`/research-studio/ops`, `platform.research.manage`) — its kill switch and
 * capability toggles are the gated controls. The Studio engine routes are mocked here; nothing reaches a real engine.
 */

const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine';
const OPS = '/research-studio/ops';
const NO_ACCESS = 'You do not have access to this page';

const ALICE: SessionIdentity = {
  permissions: ALL_PERMISSIONS,
  staff: true,
  user: { id: 1, username: 'alice', displayName: 'Alice Admin' },
  sessionId: 's-alice',
};
const BOB: SessionIdentity = {
  permissions: ['studio.read', 'dashboard.read'],
  staff: false,
  user: { id: 2, username: 'bob', displayName: 'Bob Analyst' },
  sessionId: 's-bob',
};

const ok = <T>(data: T) => ({ status: true, data, message: 'Successful', responseCode: '00' });

const OPS_STATE = {
  admissionsPaused: false,
  batchPaused: false,
  notebookAdmissionDisabled: false,
  disabledCapabilities: [] as string[],
  reason: null,
  changedBy: null,
  changedAtUtc: null,
  version: 4,
};

interface Studio {
  writes: { method: string; path: string }[];
}

/**
 * The Research Studio routes the operations page reads. While `who.current` is not Alice, a write answers the stale-CSRF
 * refusal Alice's tab would get once the shared cookie belongs to Bob.
 */
async function mockStudio(page: Page, who: { current: SessionIdentity }): Promise<Studio> {
  const studio: Studio = { writes: [] };
  await page.route(`${ENGINE}/research-studio/**`, async (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(
      '/api/v1/lascodia-trading-engine/research-studio',
      '',
    );
    if (req.method() !== 'GET') {
      studio.writes.push({ method: req.method(), path });
      if (who.current !== ALICE)
        return route.fulfill({
          status: 403,
          json: { status: false, data: null, message: 'CSRF', responseCode: '-403-csrf' },
        });
      return route.fulfill({ json: ok({ ...OPS_STATE, admissionsPaused: true, version: 5 }) });
    }
    if (path === '/ops')
      return route.fulfill({
        json: ok({
          state: OPS_STATE,
          capabilities: [
            'authoring',
            'previews',
            'runs',
            'evaluation',
            'exports',
            'releases',
            'bindings',
            'notebooks',
          ],
          computeBudgetSlots: 8,
          reservedTrainingSlots: 2,
          runningPlatformTraining: 1,
          studioSlotLimitNow: 5,
          queuedRuns: 3,
          runningRuns: 2,
          oldestQueuedSeconds: 140,
          activeNotebooks: 1,
          activeQuarantines: 0,
        }),
      });
    return route.fulfill({
      status: 404,
      json: { status: false, data: null, message: 'not mocked', responseCode: '-14' },
    });
  });
  return studio;
}

async function mark(page: Page): Promise<void> {
  await page.evaluate(() => ((window as unknown as Record<string, unknown>)['__alicePage'] = true));
}
const marked = (page: Page) =>
  page.evaluate(() => (window as unknown as Record<string, unknown>)['__alicePage'] === true);

async function asAliceOnOps(page: Page, who: { current: SessionIdentity }): Promise<Studio> {
  await signInAs(page, () => who.current);
  const studio = await mockStudio(page, who);
  await page.goto(OPS);
  await settled(page);
  await expect(page.getByTestId('rs-ops-state')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('rs-ops-toggle-admissions')).toBeVisible();
  await expect(page.getByRole('banner')).toContainText('Alice');
  await mark(page);
  return studio;
}

test('sign out as Alice, sign in as Bob in the same tab: nothing of Alice’s session survives', async ({
  page,
}) => {
  test.setTimeout(90_000); // sign-in, sign-out and a fresh load
  const who = { current: ALICE };
  await asAliceOnOps(page, who);
  await page.getByRole('button', { name: 'Sign out' }).click();
  // the sign-out is a full navigation (BFF: to the engine's end-session page; here the mock answers "/")
  await expect.poll(() => marked(page).catch(() => false)).toBe(false);
  who.current = BOB; // Bob signs in (Keycloak brings him back with a fresh page load)
  await page.goto(OPS);
  await settled(page);
  await expect(page.getByRole('banner')).toContainText('Bob');
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  await expect(page.getByTestId('rs-ops-state')).toHaveCount(0);
  await expect(page.getByTestId('rs-ops-toggle-admissions')).toHaveCount(0);
});

test('Bob signs in elsewhere while Alice’s tab is open: the first re-read of the session reloads her tab for Bob', async ({
  page,
}) => {
  test.setTimeout(90_000); // sign-in and a forced reload
  const who = { current: ALICE };
  const studio = await asAliceOnOps(page, who);
  who.current = BOB;
  // Alice's tab uses the kill switch: the engine refuses the stale CSRF token, the console re-reads the session
  await page.getByTestId('rs-ops-toggle-admissions').click();
  await page.getByTestId('rs-reason').fill('Database maintenance window');
  await page.getByTestId('rs-reason-confirm').click();
  await expect.poll(() => marked(page).catch(() => false), { timeout: 15_000 }).toBe(false);
  await settled(page);
  await expect(page.getByRole('banner')).toContainText('Bob');
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  await expect(page.getByTestId('rs-ops-state')).toHaveCount(0);
  await expect(page.getByTestId('rs-ops-toggle-admissions')).toHaveCount(0);
  // the refused write was never replayed as Bob
  expect(studio.writes).toHaveLength(1);
});

test('another tab signed in as Bob: Alice’s open tab reloads at once (same organisation)', async ({
  context,
}) => {
  test.setTimeout(90_000); // two sign-ins and a forced reload
  const who = { current: ALICE };
  const alice = await context.newPage();
  await asAliceOnOps(alice, who);
  who.current = BOB;
  const bob = await context.newPage();
  await signInAs(bob, () => who.current);
  await mockStudio(bob, who);
  await bob.goto('/research-studio');
  await settled(bob);
  await expect(bob.getByRole('banner')).toContainText('Bob');
  await expect.poll(() => marked(alice).catch(() => false), { timeout: 15_000 }).toBe(false);
  await settled(alice);
  await expect(alice.getByRole('banner')).toContainText('Bob');
  await expect(alice.getByTestId('rs-ops-state')).toHaveCount(0);
  await expect(alice.getByTestId('rs-ops-toggle-admissions')).toHaveCount(0);
});

test('a refusal does not outlive a grant: reloading the refused page re-checks it', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const who = { current: BOB };
  await signInAs(page, () => who.current);
  await mockStudio(page, who);
  await page.goto(OPS);
  await settled(page);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  // granted: Bob now holds the operations key
  who.current = { ...BOB, permissions: [...BOB.permissions, 'platform.research.manage'] };
  await page.reload();
  await settled(page);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toHaveCount(0);
  await expect(page.getByTestId('rs-ops-state')).toBeVisible({ timeout: 20_000 });
  // …and a grant taken away is refused again on the next reload
  who.current = BOB;
  await page.reload();
  await settled(page);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
});
