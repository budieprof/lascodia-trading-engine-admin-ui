import { type Page, expect, test } from '@playwright/test';

import { riStatus } from '../src/app/features/research-studio/intelligence/testing/ri-fixtures';
import { settled } from './support/a11y';
import { ALL_PERMISSIONS, signInAs, type SessionIdentity } from './support/console-session';
import { mockEngine as mockPi } from './support/pi-engine';
import { mockEngine as mockRi, ok } from './support/ri-engine';

/**
 * Security review 2026-12-22: one browser tab, two people. Alice (every key) signs out or is replaced by Bob (an
 * analyst: reads only) in the same browser. Bob must never see or use Alice's permission-gated controls or the data
 * her pages loaded. A full page load proves it: a marker set on Alice's page must be gone before Bob's view renders.
 */

const ALICE: SessionIdentity = {
  permissions: ALL_PERMISSIONS,
  staff: true,
  user: { id: 1, username: 'alice', displayName: 'Alice Admin' },
  sessionId: 's-alice',
};
const BOB: SessionIdentity = {
  permissions: ['studio.read', 'intel.read', 'portfolio.read', 'dashboard.read'],
  staff: false,
  user: { id: 2, username: 'bob', displayName: 'Bob Analyst' },
  sessionId: 's-bob',
};
const ADMIN = '/research-studio/intelligence/admin';
const NO_ACCESS = 'You do not have access to this page';

async function mark(page: Page): Promise<void> {
  await page.evaluate(() => ((window as unknown as Record<string, unknown>)['__alicePage'] = true));
}
const marked = (page: Page) =>
  page.evaluate(() => (window as unknown as Record<string, unknown>)['__alicePage'] === true);

async function asAliceOnAdmin(page: Page, who: { current: SessionIdentity }) {
  await signInAs(page, () => who.current);
  const ri = await mockRi(page, {
    extra: (c) => {
      if (c.method === 'GET' && c.path === '/admin/status') return { json: ok(riStatus()) };
      // the cookie now belongs to someone else: the CSRF token Alice's tab holds is stale
      if (c.method === 'POST' && c.path === '/admin/pause' && who.current !== ALICE)
        return {
          status: 403,
          json: { status: false, data: null, message: 'CSRF', responseCode: '-403-csrf' },
        };
      return undefined;
    },
  });
  await mockPi(page);
  await page.goto(ADMIN, { waitUntil: 'commit' });
  await settled(page);
  await expect(page.getByTestId('ri-admin-state')).toBeVisible();
  await expect(page.getByRole('banner')).toContainText('Alice');
  await mark(page);
  return ri;
}

test('sign out as Alice, sign in as Bob in the same tab: nothing of Alice’s session survives', async ({
  page,
}) => {
  const who = { current: ALICE };
  await asAliceOnAdmin(page, who);
  // The sign-out is a full navigation (BFF: to the engine's end-session page; here the mock answers "/"). Wait for that
  // page to load: a goto while it is still committing is aborted by it.
  const signedOut = page.waitForURL((url) => url.pathname === '/');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signedOut;
  expect(await marked(page)).toBe(false);
  who.current = BOB; // Bob signs in (Keycloak brings him back with a fresh page load)
  await page.goto(ADMIN, { waitUntil: 'commit' });
  await settled(page);
  await expect(page.getByRole('banner')).toContainText('Bob');
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  await expect(page.getByTestId('ri-admin-state')).toHaveCount(0);
  await expect(page.getByTestId('ri-tab-admin')).toHaveCount(0);
  await expect(page.getByTestId('ri-tab-sealing')).toHaveCount(0);
});

test('Bob signs in elsewhere while Alice’s tab is open: the first re-read of the session reloads her tab for Bob', async ({
  page,
}) => {
  const who = { current: ALICE };
  const ri = await asAliceOnAdmin(page, who);
  who.current = BOB;
  // Alice's tab tries a kill switch: the engine refuses the stale CSRF token, the console re-reads the session
  await page.getByTestId('ri-admin-tenant-toggle').click();
  const d = page.getByTestId('rs-reason-dialog');
  await d.getByTestId('rs-reason').fill('Incident drill');
  await d.getByTestId('typed-confirm').fill('PAUSE');
  await d.getByTestId('rs-reason-confirm').click();
  await expect.poll(() => marked(page).catch(() => false)).toBe(false);
  await settled(page);
  await expect(page.getByRole('banner')).toContainText('Bob');
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  await expect(page.getByTestId('ri-admin-state')).toHaveCount(0);
  // the refused write was never replayed as Bob
  expect(ri.calls.filter((c) => c.method === 'POST' && c.path === '/admin/pause')).toHaveLength(1);
});

test('another tab signed in as Bob: Alice’s open tab reloads at once (same organisation)', async ({
  context,
}) => {
  const who = { current: ALICE };
  const alice = await context.newPage();
  await asAliceOnAdmin(alice, who);
  who.current = BOB;
  const bob = await context.newPage();
  await signInAs(bob, () => who.current);
  await mockRi(bob);
  await bob.goto('/research-studio/intelligence', { waitUntil: 'commit' });
  await settled(bob);
  await expect(bob.getByRole('banner')).toContainText('Bob');
  await expect.poll(() => marked(alice).catch(() => false), { timeout: 10_000 }).toBe(false);
  await settled(alice);
  await expect(alice.getByRole('banner')).toContainText('Bob');
  await expect(alice.getByTestId('ri-admin-state')).toHaveCount(0);
});

test('a refusal does not outlive a grant: reloading the refused page re-checks it', async ({
  page,
}) => {
  const who = {
    current: { ...BOB, permissions: ['studio.read', 'intel.read'] } as SessionIdentity,
  };
  await signInAs(page, () => who.current);
  await mockPi(page);
  await page.goto('/portfolio-intelligence/accounts/7/timeline', { waitUntil: 'commit' });
  await settled(page);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  who.current = { ...BOB, permissions: ['studio.read', 'intel.read', 'portfolio.read'] };
  await page.reload();
  await settled(page);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toHaveCount(0);
  await expect(page.getByTestId('pi-tab-accounts')).toBeVisible();
  // …and a grant taken away is refused again on the next reload
  who.current = { ...BOB, permissions: ['studio.read', 'intel.read'] };
  await page.reload();
  await settled(page);
  await expect(page.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
});
