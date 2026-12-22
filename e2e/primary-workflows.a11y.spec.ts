import { expect, test, type Page } from '@playwright/test';

import { permissionsForLegacyRoles } from '../src/app/core/auth/legacy-role-permissions';
import {
  canSee,
  landingFor,
  rulesFor,
  satisfies,
  type AccessSubject,
} from '../src/app/core/auth/route-access';
import {
  VIEWPORTS,
  axeViolations,
  focusStop,
  pageOverflow,
  settled,
  tabbableInMain,
  type ViewportName,
} from './support/a11y';
import { signIn, signInAs, signedOut, type SessionIdentity } from './support/console-session';

/**
 * Roadmap UI5: the primary operator workflows by keyboard, at 200 % zoom, on a narrow viewport and for
 * each restricted role — everything that can be automated. No screen reader is driven here; that check
 * (speech output, reader + browser versions) still needs a person.
 *
 * - axe-core, WCAG 2.1 A + AA, colour contrast included, on every workflow in three viewports
 *   (`support/a11y.ts` explains the 200 % method: 640×400 CSS px at DPR 2);
 * - reflow: the document never scrolls sideways;
 * - keyboard: the skip link moves focus to the content without leaving the page, Tab reaches every
 *   control in the content, each stop shows a focus indicator, and Tab leaves the content (no trap);
 * - focus recovery: dialogs and the narrow-screen navigation drawer take focus, keep Tab inside when
 *   modal, close on Escape and give focus back to their trigger;
 * - roles: the ladder roles (Viewer, Trader, Analyst, Operator — the console's mirror of the engine's
 *   DefaultRoles) and the import-only Pine role, without platform staff: a page the role may not open
 *   is absent from the navigation, and its URL shows the "no access" page (review 2026-12-16) with the
 *   requested URL kept, the permission it needs named, no page content rendered, no read beyond what the
 *   shell itself makes, and no axe violation; every in-app link offered can be opened;
 *   write actions the role lacks are absent, not disabled; the shell asks the engine for nothing the
 *   role may not read.
 *
 * The engine is answered locally (`support/console-session.ts`), so no run reaches a real engine.
 */

const API = 'http://localhost:5081/api/v1/lascodia-trading-engine';
const STRATEGY_ID = 4242;

interface Workflow {
  readonly name: string;
  readonly path: string;
}

const WORKFLOWS: readonly Workflow[] = [
  { name: 'Dashboard', path: '/dashboard' },
  { name: 'Strategies', path: '/strategies' },
  { name: 'Strategy detail', path: `/strategies/${STRATEGY_ID}` },
  { name: 'Pine import', path: '/strategy-import' },
  { name: 'Backtests', path: '/backtests' },
  { name: 'Orders', path: '/orders' },
  { name: 'Positions', path: '/positions' },
  { name: 'Risk', path: '/risk' },
  { name: 'Kill switches', path: '/kill-switches' },
  { name: 'Alerts', path: '/alerts' },
  { name: 'Trading accounts', path: '/trading-accounts' },
  { name: 'Engine settings', path: '/engine-config' },
  { name: 'API tokens', path: '/account/tokens' },
];

/** One paused, draft Pine strategy — enough for the list row, the detail page and its actions. */
const STRATEGY = {
  id: STRATEGY_ID,
  name: 'Local draft',
  description: 'E2E fixture',
  symbol: 'EURUSD',
  timeframe: 'H1',
  executionPolicy: 'Direct',
  status: 'Paused',
  lifecycleStage: 'Draft',
  strategyType: 'RuleBased',
  scriptSource: '//@version=6\nstrategy("Local")\nplot(close)',
  createdAt: '2026-12-01T00:00:00Z',
};

/** Read fixtures on top of the session: everything else answers 404 (the page's own empty state). */
async function fixtures(page: Page): Promise<void> {
  await page.route(`${API}/**`, (route) => {
    const path = new URL(route.request().url()).pathname.split('lascodia-trading-engine')[1];
    const ok = (data: unknown) => route.fulfill({ json: { status: true, data } });
    if (path === '/strategy/list')
      return ok({ data: [STRATEGY], pager: { totalItemCount: 1, itemCountPerPage: 25 } });
    if (path === `/strategy/${STRATEGY_ID}` && route.request().method() === 'GET')
      return ok(STRATEGY);
    return route.fallback();
  });
}

const ROLES: Record<string, SessionIdentity> = {
  Viewer: { permissions: permissionsForLegacyRoles(['Viewer'], 1), staff: false },
  Trader: { permissions: permissionsForLegacyRoles(['Trader'], 1), staff: false },
  Analyst: { permissions: permissionsForLegacyRoles(['Analyst'], 1), staff: false },
  Operator: { permissions: permissionsForLegacyRoles(['Operator'], 1), staff: false },
  // The restricted operator of the A08/A09 pre-screen: may read and import strategies, nothing else.
  'Pine importer': { permissions: ['strategies.read', 'strategies.import'], staff: false },
};

function subject(who: SessionIdentity): AccessSubject {
  return {
    hasPermission: (k) => who.permissions.includes(k),
    bff: true,
    platformStaff: who.staff,
  };
}

/** Calls the console shell makes on every page, and the key each needs on the engine (A08 F2). */
const SHELL_READS: ReadonlyArray<{ path: RegExp; key: string }> = [
  { path: /\/health\/status$/, key: 'access.viewer' },
  { path: /\/paper-trading\/status$/, key: 'access.viewer' },
  { path: /\/instruments$/, key: 'marketdata.read' },
  { path: /\/currency-pair\/list$/, key: 'marketdata.read' },
  { path: /\/risk-profile\/list$/, key: 'risk.read' },
  { path: /\/admin\/notifications\/feed$/, key: 'access.operator' },
];

const NO_ACCESS = 'You do not have access to this page';

/** Engine API paths a page load asks for (the BFF session excluded). */
function apiReads(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    if (r.url().startsWith(API)) seen.push(new URL(r.url()).pathname);
  });
  return seen;
}

/**
 * A page the person may not open (review 2026-12-16): the "no access" page, the requested URL kept in the address bar,
 * the key the refusing rule needs named, NOTHING of the page rendered and no engine read beyond the ones the console
 * shell makes for the refusal page opened on its own — and the refusal page itself is axe-clean.
 */
/** The console shell's reads per role, measured once per worker on the bare refusal page (the shell + nothing). */
const shellReads = new Map<string, readonly string[]>();

async function expectRefused(
  page: Page,
  path: string,
  me: AccessSubject,
  readsDuringRefusal: readonly string[],
  role: string,
): Promise<void> {
  const refusal = page.getByTestId('no-access-page');
  await expect(refusal.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(path);
  await expect(refusal.getByTestId('no-access-from')).toHaveText(path);
  // The keys named are the refusing rule's (any one opens the page) and the person holds none of them.
  const keys = (await refusal.getByTestId('no-access-key').locator('code').allTextContents()).map(
    (k) => k.trim(),
  );
  expect(keys.length, `${path}: a needed permission is named`).toBeGreaterThan(0);
  expect(
    keys.filter((k) => me.hasPermission(k)),
    `${path}: keys the person already holds`,
  ).toEqual([]);
  const tableRule = rulesFor(path).find((r) => !satisfies(r, me));
  if (tableRule) expect([...keys].sort()).toEqual([...tableRule.anyOf].sort());
  // the main content is the refusal and nothing else: one page heading, no page component under it
  await expect(page.locator('main h1')).toHaveCount(1);
  await expect(page.locator('main').getByTestId('no-access-page')).toHaveCount(1);
  expect(await axeViolations(page)).toEqual([]);

  // No protected read: every engine call of the refused load is one the console shell also makes when the refusal page
  // is opened directly (the shell and the refusal, no page behind it) — measured once per role and worker.
  const refusedReads = [...readsDuringRefusal]; // snapshot before any baseline load adds to it
  let shell = shellReads.get(role);
  if (!shell) {
    const seen = apiReads(page);
    await page.goto(
      `/no-access?from=${encodeURIComponent(path)}&need=${encodeURIComponent(keys.join(','))}&reason=permission`,
      { waitUntil: 'commit' },
    );
    await settled(page);
    await expect(refusal.getByRole('heading', { name: NO_ACCESS })).toBeVisible();
    shell = [...seen];
    shellReads.set(role, shell);
  }
  const extra = [...new Set(refusedReads)].filter((r) => !shell.includes(r));
  expect(extra, `${path}: reads beyond the shell's`).toEqual([]);
}

/** Navigates and waits on the page's own condition (`settled`: the main landmark, then the network) — not on the
 * browser's `load` event, which the dev server's many module requests make slow under load. */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'commit' });
  await settled(page);
}

// ── axe + reflow, per viewport ──────────────────────────────────────────────────────────────────
for (const name of Object.keys(VIEWPORTS) as ViewportName[]) {
  test.describe(`axe at ${name}`, () => {
    test.use(VIEWPORTS[name]);

    test('Sign-in page', async ({ page }) => {
      await signedOut(page);
      await page.goto('/login');
      await page.waitForLoadState('networkidle');
      expect(await axeViolations(page)).toEqual([]);
      expect(await pageOverflow(page)).toBeLessThanOrEqual(1);
    });

    for (const wf of WORKFLOWS) {
      test(wf.name, async ({ page }) => {
        await signIn(page);
        await fixtures(page);
        await open(page, wf.path);
        expect(new URL(page.url()).pathname).toBe(wf.path);
        expect(await axeViolations(page)).toEqual([]);
        expect(await pageOverflow(page)).toBeLessThanOrEqual(1);
      });
    }
  });
}

// ── keyboard: skip link, every control reached with a visible indicator, no trap ────────────────
for (const name of ['desktop', 'zoom200'] as const) {
  test.describe(`keyboard at ${name}`, () => {
    test.use(VIEWPORTS[name]);

    for (const wf of WORKFLOWS) {
      test(wf.name, async ({ page }) => {
        await signIn(page);
        await fixtures(page);
        await open(page, wf.path);

        // The skip link is the first stop and moves focus to the content WITHOUT navigating.
        await page.keyboard.press('Tab');
        await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('main#main-content')).toBeFocused();
        expect(new URL(page.url()).pathname).toBe(wf.path);

        const expected = await tabbableInMain(page);
        const reached: string[] = [];
        const noIndicator: string[] = [];
        let left = false;
        // Generous budget: ag-Grid adds its own stops (one per header cell and per row cell).
        for (let i = 0; i < expected.length + 80; i++) {
          await page.keyboard.press('Tab');
          const stop = await focusStop(page);
          if (!stop || !stop.inMain) {
            left = true;
            break;
          }
          reached.push(stop.key);
          if (!stop.indicator) noIndicator.push(stop.key);
        }
        expect(left, `Tab never left the content: ${reached.slice(-5).join(' → ')}`).toBe(true);
        expect(
          expected.filter((k) => !reached.includes(k)),
          'controls Tab never reached',
        ).toEqual([]);
        expect(noIndicator, 'stops without a visible focus indicator').toEqual([]);
      });
    }
  });
}

// ── focus recovery: dialogs, palette, navigation drawer, editor ─────────────────────────────────
test.describe('focus recovery', () => {
  test.use(VIEWPORTS.zoom200);

  test('Import Pine dialog takes focus, keeps Tab inside, closes on Escape, returns focus', async ({
    page,
  }) => {
    await signIn(page);
    await fixtures(page);
    await open(page, '/strategies');
    const trigger = page.getByRole('button', { name: 'Import Pine…' });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Import a Pine script' });
    await expect(dialog).toBeVisible();
    await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    // The symbol is required for assistive technology too, and the blocked Import says why in text.
    await expect(dialog.getByRole('combobox', { name: /Symbol/ })).toHaveAttribute(
      'aria-required',
      'true',
    );
    await expect(dialog.getByRole('button', { name: 'Import' })).toHaveAccessibleDescription(/.+/);
    for (let i = 0; i < 25; i++) {
      // The editor keeps Tab for indenting; Escape releases it, so step over it the documented way.
      const inEditor = await page.evaluate(() => !!document.activeElement?.closest('.cm-editor'));
      if (inEditor) await page.keyboard.press('Escape');
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    // Escape from a field closes the dialog (the dialog's own keydown handler used to swallow it).
    await dialog.getByRole('textbox', { name: /Name/ }).focus();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('Pine editor says how to leave it, and Esc then Tab leaves it', async ({ page }) => {
    await signIn(page);
    await fixtures(page);
    await open(page, '/strategies');
    await page.getByRole('button', { name: 'Import Pine…' }).click();
    const editor = page.getByRole('dialog').getByRole('textbox', { name: /Paste the script/ });
    await editor.focus();
    await expect(editor).toHaveAccessibleDescription(/Esc, then Tab/);
    await expect(
      page.getByText('Tab indents. Press Esc, then Tab, to leave the editor.'),
    ).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(editor).toBeFocused(); // Tab indents
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await expect(editor).not.toBeFocused();
    await expect(page.getByRole('dialog')).toBeVisible(); // Escape in the editor did not close it
  });

  test('Delete confirmation on a strategy returns focus to Delete', async ({ page }) => {
    await signIn(page);
    await fixtures(page);
    await open(page, `/strategies/${STRATEGY_ID}`);
    const del = page.getByRole('button', { name: 'Delete', exact: true });
    await del.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Delete Strategy' });
    await expect(dialog).toBeVisible();
    // The safe button has focus: Enter never confirms a destructive action by default.
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(del).toBeFocused();
  });

  test('command palette returns focus to the search button', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.desktop.viewport);
    await signIn(page);
    await open(page, '/dashboard');
    const search = page.locator('app-header .search-trigger');
    await search.focus();
    await page.keyboard.press('Enter');
    const palette = page.getByRole('dialog');
    await expect(palette).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
    await expect(search).toBeFocused();
  });

  test('narrow navigation drawer: hidden links take no focus; open, Escape, focus returns', async ({
    page,
  }) => {
    await page.setViewportSize(VIEWPORTS.narrow.viewport);
    await signIn(page);
    await open(page, '/dashboard');
    // Not a role locator: those skip hidden elements, and the closed drawer is hidden on purpose.
    const nav = page.locator('app-sidebar aside.sidebar');
    // Closed: the drawer is off screen and out of the Tab order (it used to hold the first 11 stops).
    await expect(nav).toBeHidden();
    await page.keyboard.press('Tab'); // skip link
    await page.keyboard.press('Tab');
    expect(await nav.evaluate((n) => n.contains(document.activeElement))).toBe(false);

    const menu = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(nav).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(() =>
        page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          return a?.closest('aside.sidebar') ? 'in drawer' : `${a?.tagName}.${a?.className}`;
        }),
      )
      .toBe('in drawer');
    await page.keyboard.press('Escape');
    await expect(nav).toBeHidden();
    await expect(menu).toBeFocused();
  });
});

// ── chart values as text ───────────────────────────────────────────────────────────────────────
test('a chart carries its plotted values as text', async ({ page }) => {
  await signIn(page);
  await page.route(`${API}/strategy-ensemble/allocations*`, (route) =>
    route.fulfill({
      json: {
        status: true,
        data: [
          {
            id: 1,
            strategyId: 1,
            strategyName: 'Alpha',
            weight: 0.6,
            rollingSharpRatio: 1.2,
            lastRebalancedAt: '2026-12-01T00:00:00Z',
          },
          {
            id: 2,
            strategyId: 2,
            strategyName: 'Beta',
            weight: 0.4,
            rollingSharpRatio: 0.8,
            lastRebalancedAt: '2026-12-01T00:00:00Z',
          },
        ],
      },
    }),
  );
  await open(page, '/strategy-ensemble');
  const charts = page.locator('app-chart-card [role="img"][aria-describedby]');
  await expect(charts.first()).toBeVisible();
  await expect(charts.first()).toHaveAccessibleDescription(/\d/);
});

// ── restricted roles ───────────────────────────────────────────────────────────────────────────
for (const [role, who] of Object.entries(ROLES)) {
  test.describe(`role ${role}`, () => {
    test.use(VIEWPORTS.desktop);

    test('navigation offers only pages the role can open; the shell asks for nothing it lacks', async ({
      page,
    }) => {
      const requested: string[] = [];
      page.on('request', (r) => {
        if (r.url().startsWith(API)) requested.push(new URL(r.url()).pathname);
      });
      await signInAs(page, who);
      await fixtures(page);
      const me = subject(who);
      const home = landingFor(me);
      await open(page, home);

      const nav = page.getByRole('complementary', { name: 'Primary navigation' });
      const links = await page
        .locator('aside a[href], main a[href]')
        .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
      const internal = links.filter((h) => h.startsWith('/'));
      expect(internal.length).toBeGreaterThan(0);
      expect(
        internal.filter((h) => !canSee(h, me)),
        'links the role cannot open',
      ).toEqual([]);

      for (const wf of WORKFLOWS) {
        const allowed = canSee(wf.path, me);
        const inNav = await nav.locator(`a[href="${wf.path}"]`).count();
        if (!allowed) expect(inNav, `${wf.path} offered in the navigation`).toBe(0);
      }

      const denied = SHELL_READS.filter(
        (s) => !who.permissions.includes(s.key) && requested.some((p) => s.path.test(p)),
      );
      expect(
        denied.map((s) => `${s.path} needs ${s.key}`),
        'refused shell reads',
      ).toEqual([]);
    });

    for (const wf of WORKFLOWS) {
      test(wf.name, async ({ page }) => {
        await signInAs(page, who);
        await fixtures(page);
        const me = subject(who);
        const reads = apiReads(page);
        await open(page, wf.path);
        if (!canSee(wf.path, me)) {
          if (wf.path === '/dashboard') {
            // The default landing is not a page the person asked for: they go to their own home, silently.
            await expect.poll(() => new URL(page.url()).pathname).toBe(landingFor(me));
            await expect(page.getByTestId('no-access-page')).toHaveCount(0);
            return;
          }
          // Refused by the route guard: the "no access" page, the URL kept, nothing of the page.
          await expectRefused(page, wf.path, me, reads, role);
          return;
        }
        expect(new URL(page.url()).pathname).toBe(wf.path);
        expect(await axeViolations(page)).toEqual([]);

        // Strategy writes are access.operator: absent (not disabled) without it.
        const operator = who.permissions.includes('access.operator');
        const writes =
          wf.path === '/strategies'
            ? ['+ Create Strategy', 'From Template', `Clone #${STRATEGY_ID}`]
            : wf.path === `/strategies/${STRATEGY_ID}`
              ? ['Activate', 'Edit', 'Clone…', 'Delete', 'Submit for approval']
              : [];
        for (const label of writes) {
          await expect(
            page.locator('main').getByRole('button', { name: label, exact: true }),
            `${label} for ${role}`,
          ).toHaveCount(operator ? 1 : 0);
        }
        if (wf.path === '/strategies') {
          const importer = who.permissions.includes('strategies.import');
          await expect(page.getByRole('button', { name: 'Import Pine…' })).toHaveCount(
            importer ? 1 : 0,
          );
        }
      });
    }

    test('the strategy editor route is guarded', async ({ page }) => {
      await signInAs(page, who);
      await fixtures(page);
      const reads = apiReads(page);
      const editor = `/strategies/${STRATEGY_ID}/edit`;
      await open(page, editor);
      const operator = who.permissions.includes('access.operator');
      if (operator) {
        expect(new URL(page.url()).pathname).toBe(editor);
        await expect(page.getByTestId('no-access-page')).toHaveCount(0);
      } else await expectRefused(page, editor, subject(who), reads, role);
    });
  });
}
