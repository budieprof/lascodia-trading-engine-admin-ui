/**
 * Portfolio Intelligence before/after screenshots (research kit §13 steps 1 and 13): every PI route and main dialog,
 * against the e2e suites' MOCKED engines, light + dark at 1440 px, light at 720 px, plus a measured-only 200 % mode.
 * The "before" set (HEAD d60ac4bc) was taken with the same list from the session scratchpad; this copy lives in the repo
 * so the combined gate can shoot "after". It matches `ux-shots.spec.ts$`, so the ux-shots config runs it:
 *
 *   UX_OUT=/path/to/after UX_ONLY='^(0|1|2|3|4)' /tmp/lascodia-heavy.sh \
 *     npx playwright test -c tools/visual-review/ux-shots/playwright.config.ts pi.ux-shots.spec.ts
 *
 * Safety: service workers blocked; the session fixture answers every engine call in the browser (nothing reaches :5081);
 * a guard ABORTS every non-GET except four read-POSTs the e2e mocks answer from fixtures (account list, policy
 * validate / visual, hub ticket) and any non-local origin. Nothing here clicks a confirm button. Writes `shots/` and
 * `harness/metrics/` (page height, sideways overflow at 200 %, inner scrollers) under UX_OUT.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';

import { signIn } from '../../../e2e/support/console-session';
import { mockEngine } from '../../../e2e/support/pi-engine';
import { mockAuthorEngine } from '../../../e2e/support/pi-author-engine';
import { mockInvestigateEngine } from '../../../e2e/support/pi-investigate-engine';
import { observeAnswer } from '../../../e2e/support/pi-observe-engine';
import { ok, piStatus } from '../../../src/app/features/portfolio-intelligence/testing/pi-fixtures';

const OUT = process.env['UX_OUT'] ?? 'tools/visual-review/ux-shots/out/pi';
const SHOTS = join(OUT, 'shots');
const METRICS = join(OUT, 'harness', 'metrics');
mkdirSync(SHOTS, { recursive: true });
mkdirSync(METRICS, { recursive: true });

type Mock = 'base' | 'full' | 'inv';
type Extra = (c: { method: string; path: string; query: URLSearchParams }) => unknown;
interface Shot {
  name: string;
  path: string;
  mock: Mock;
  extra?: Extra;
  init?: Record<string, unknown>;
  denied?: string[];
  /** Opens a dialog / panel; the shot is then the viewport (dialogs are fixed). */
  open?: (p: Page) => Promise<void>;
}

const A = '/portfolio-intelligence';
const notServed = (re: RegExp): Extra => (c) => (re.test(c.path) ? { notServed: true } : undefined);
const tid = (p: Page, id: string) => p.getByTestId(id);

const SHOTS_LIST: Shot[] = [
  // --- organisation level -------------------------------------------------------------------------------------------
  { name: '01-home', path: '', mock: 'full' },
  { name: '01b-home-compare-unavailable', path: '', mock: 'base', init: { compareServed: false } },
  { name: '02-admin', path: '/admin', mock: 'base' },
  {
    name: '02b-admin-switch',
    path: '/admin',
    mock: 'base',
    extra: (c) =>
      c.method === 'GET' && c.path === '/admin/status'
        ? { json: ok(piStatus({ paused: false, globalPaused: false })) }
        : undefined,
  },
  {
    name: '02c-admin-pause-dialog',
    path: '/admin',
    mock: 'base',
    extra: (c) =>
      c.method === 'GET' && c.path === '/admin/status'
        ? { json: ok(piStatus({ paused: false, globalPaused: false })) }
        : undefined,
    open: async (p) => tid(p, 'pi-admin-tenant-toggle').click(),
  },
  { name: '02d-admin-no-permission', path: '/admin', mock: 'base', denied: ['portfolio.admin'] },
  { name: '03-policies', path: '/policies', mock: 'full' },
  { name: '04-policy-41', path: '/policies/41', mock: 'full' },
  { name: '04b-policy-41-v1', path: '/policies/41?version=1', mock: 'full' },
  { name: '04c-policy-new', path: '/policies/new?accountId=7', mock: 'full' },
  { name: '04d-policy-freeze-dialog', path: '/policies/41', mock: 'full', open: async (p) => tid(p, 'pi-pol-freeze').click() },
  { name: '04e-policy-retire-dialog', path: '/policies/41', mock: 'full', open: async (p) => tid(p, 'pi-pol-retire').click() },
  { name: '04f-policy-compare-dialog', path: '/policies/41', mock: 'full', open: async (p) => tid(p, 'pi-pol-compare').click() },
  { name: '04g-policy-reader', path: '/policies/41', mock: 'full', denied: ['portfolio.manage', 'portfolio.admin'] },
  { name: '05-stress-lab', path: '/stress-runs', mock: 'full' },
  {
    name: '05b-stress-start-dialog',
    path: '/stress-runs',
    mock: 'full',
    open: async (p) => {
      await tid(p, 'pi-stress-new').click();
      await tid(p, 'pi-stress-comparison').fill('91');
      await tid(p, 'pi-stress-review').click();
    },
  },
  { name: '06-stress-run-61-completed', path: '/stress-runs/61', mock: 'full' },
  { name: '06b-stress-run-62-refused', path: '/stress-runs/62', mock: 'full' },
  { name: '06c-stress-run-64-older', path: '/stress-runs/64', mock: 'full' },
  { name: '06d-stress-run-65-freshness-refused', path: '/stress-runs/65', mock: 'full' },
  { name: '06e-stress-run-66-resimulated', path: '/stress-runs/66', mock: 'full' },
  { name: '06f-stress-run-67-capacity-bound', path: '/stress-runs/67', mock: 'full' },
  { name: '06g-stress-run-68-no-bar-source', path: '/stress-runs/68', mock: 'full' },
  { name: '07-observations', path: '/observations', mock: 'inv' },
  {
    name: '07b-observation-commission-dialog',
    path: '/observations',
    mock: 'inv',
    open: async (p) => {
      await tid(p, 'pi-obs-fp-0a1b2c3d4e5f60718293').click();
      await tid(p, 'pi-obs-commission-fp-0a1b2c3d4e5f60718293').click();
    },
  },
  { name: '07c-observations-unavailable', path: '/observations', mock: 'inv', init: { investigateServed: false } },
  { name: '08-commissions', path: '/commissions', mock: 'inv' },
  { name: '09-commission-501', path: '/commissions/501', mock: 'inv' },
  { name: '09b-commission-999-hidden', path: '/commissions/999', mock: 'inv' },
  { name: '10-proposals', path: '/proposals', mock: 'inv' },
  { name: '11-proposal-601', path: '/proposals/601', mock: 'inv' },
  { name: '12-benchmark', path: '/benchmark', mock: 'inv' },
  { name: '12b-benchmark-run-dialog', path: '/benchmark', mock: 'inv', open: async (p) => {
    await tid(p, 'pi-bm-new').click();
    await tid(p, 'pi-bm-start').click();
  } },
  { name: '13-benchmark-run-31', path: '/benchmark/runs/31', mock: 'inv' },
  { name: '14-decisions', path: '/decisions', mock: 'full' },
  { name: '15-decision-41', path: '/decisions/41', mock: 'full' },
  { name: '15b-decision-42-scored', path: '/decisions/42', mock: 'full' },
  { name: '15c-decision-halt-dialog', path: '/decisions/41', mock: 'full', open: async (p) => tid(p, 'pi-d-halt').click() },
  { name: '15d-decision-99-hidden', path: '/decisions/99', mock: 'full' },
  { name: '16-scorecard', path: '/scorecard', mock: 'full' },
  { name: '16b-scorecard-unavailable', path: '/scorecard', mock: 'full', extra: notServed(/^\/scorecard/) },
  { name: '17-authority', path: '/authority', mock: 'full' },
  {
    name: '17b-authority-tighten-dialog',
    path: '/authority',
    mock: 'full',
    open: async (p) => {
      await tid(p, 'pi-au-level').selectOption({ label: 'P1' }).catch(() => tid(p, 'pi-au-level').selectOption('P1'));
      await tid(p, 'pi-au-level-open').click();
    },
  },
  { name: '18-applications', path: '/applications', mock: 'full' },
  { name: '19-application-81-applied', path: '/applications/81', mock: 'full' },
  { name: '19b-application-83-refused', path: '/applications/83', mock: 'full' },
  { name: '19c-application-revoke-dialog', path: '/applications/81', mock: 'full', open: async (p) => tid(p, 'pi-app-revoke').click() },
  { name: '20-failure-behaviours', path: '/failure-behaviours', mock: 'full' },
  { name: '21-statistic-301', path: '/statistics/301', mock: 'full' },
  {
    name: '21b-statistic-compare-refused',
    path: '/statistics/301',
    mock: 'full',
    open: async (p) => {
      await tid(p, 'pi-stat-other').fill('302');
      await tid(p, 'pi-stat-compare').click();
    },
  },
  { name: '22-comparison-91-alternatives', path: '/comparisons/91', mock: 'full' },
  { name: '22b-comparison-91-divergence', path: '/comparisons/91?view=divergence', mock: 'full' },
  { name: '22c-comparison-91-attribution', path: '/comparisons/91?view=attribution', mock: 'full' },
  { name: '22d-comparison-91-reproduce-dialog', path: '/comparisons/91', mock: 'full', open: async (p) => tid(p, 'pi-cmp-reproduce').click() },
  { name: '23-comparison-95-p2-deferred', path: '/comparisons/95', mock: 'full' },
  { name: '23b-comparison-95-divergence', path: '/comparisons/95?view=divergence', mock: 'full' },
  { name: '23c-comparison-95-evidence', path: '/comparisons/95', mock: 'full', open: async (p) => tid(p, 'pi-cmp-view-evidence').click() },
  { name: '23d-comparison-unavailable', path: '/comparisons/91', mock: 'base', init: { compareServed: false } },
  { name: '24-not-found', path: '/nope', mock: 'full' },
  // --- account 7 ------------------------------------------------------------------------------------------------------
  { name: '30-acct-timeline', path: '/accounts/7/timeline', mock: 'full' },
  { name: '31-acct-objective', path: '/accounts/7/objective', mock: 'full' },
  {
    name: '31b-acct-objective-edit-dialog',
    path: '/accounts/7/objective',
    mock: 'full',
    open: async (p) => {
      await tid(p, 'pi-objective-edit').click();
      await tid(p, 'pi-objective-f-horizon').fill('120');
      await tid(p, 'pi-objective-review').click();
    },
  },
  {
    name: '31c-acct-objective-edit-form',
    path: '/accounts/7/objective',
    mock: 'full',
    open: async (p) => {
      await tid(p, 'pi-objective-edit').click();
      await tid(p, 'pi-objective-f-horizon').fill('0');
    },
  },
  {
    name: '31d-acct-rules-dialog',
    path: '/accounts/7/objective',
    mock: 'full',
    open: async (p) => {
      await tid(p, 'pi-rules-edit').click();
      await tid(p, 'pi-rules-f-daily-pct').fill('2.5');
      await tid(p, 'pi-rules-review').click();
    },
  },
  { name: '32-acct-opportunities', path: '/accounts/7/opportunities', mock: 'full' },
  { name: '33-acct-cost-model', path: '/accounts/7/cost-model', mock: 'full' },
  { name: '34-acct-reconciliation', path: '/accounts/7/reconciliation', mock: 'full' },
  { name: '35-acct-comparisons', path: '/accounts/7/comparisons', mock: 'full' },
  {
    name: '35b-acct-what-added-queue-dialog',
    path: '/accounts/7/comparisons',
    mock: 'full',
    open: async (p) => {
      await tid(p, 'pi-what-added-open').click();
      await tid(p, 'pi-what-added-subject-1300').check();
      await tid(p, 'pi-what-added-queue').click();
    },
  },
  { name: '35c-acct-comparisons-unavailable', path: '/accounts/7/comparisons', mock: 'base', init: { compareServed: false } },
  { name: '36-acct-dependencies', path: '/accounts/7/dependencies', mock: 'full' },
  { name: '37-acct-capacity', path: '/accounts/7/capacity', mock: 'full' },
  { name: '37b-acct-8-capacity-older', path: '/accounts/8/capacity', mock: 'full' },
  { name: '38-acct-scorecard', path: '/accounts/7/scorecard', mock: 'full' },
  { name: '39-acct-allocation', path: '/accounts/7/allocation', mock: 'full' },
  { name: '39b-acct-allocation-revert-dialog', path: '/accounts/7/allocation', mock: 'full', open: async (p) => tid(p, 'pi-al-revert').click() },
  { name: '39c-acct-allocation-reader', path: '/accounts/7/allocation', mock: 'full', denied: ['portfolio.manage', 'portfolio.admin'] },
  { name: '40-acct-authority', path: '/accounts/7/authority', mock: 'full' },
  { name: '41-acct-unknown-tab', path: '/accounts/7/nope', mock: 'full' },
];

interface Mode {
  key: string;
  theme: 'light' | 'dark';
  width: number;
  height: number;
  dpr: number;
  shoot: boolean;
}
const MODES: Mode[] = [
  { key: 'light-1440', theme: 'light', width: 1440, height: 900, dpr: 1, shoot: true },
  { key: 'dark-1440', theme: 'dark', width: 1440, height: 900, dpr: 1, shoot: true },
  { key: 'light-720', theme: 'light', width: 720, height: 900, dpr: 1, shoot: true },
  // Opt-in (integration gate): the 200 % proxy in the dark theme too.
  ...(process.env['UX_DARK_720']
    ? [{ key: 'dark-720', theme: 'dark' as const, width: 720, height: 900, dpr: 1, shoot: true }]
    : []),
  // 200% zoom of a 1280×800 window (as e2e/support/a11y.ts): measured only, not shot.
  { key: 'zoom200', theme: 'light', width: 640, height: 400, dpr: 2, shoot: false },
];

const only = process.env['UX_ONLY'] ? new RegExp(process.env['UX_ONLY']) : null;

for (const mode of MODES) {
  test.describe(mode.key, () => {
    test.use({
      viewport: { width: mode.width, height: mode.height },
      deviceScaleFactor: mode.dpr,
      colorScheme: mode.theme,
      serviceWorkers: 'block',
    });
    for (const s of SHOTS_LIST) {
      if (only && !only.test(s.name)) continue;
      if (!mode.shoot && s.open) continue;
      test(s.name, async ({ page }) => {
        const blocked: string[] = [];
        const mockedReadPosts: string[] = [];
        const consoleErrors: string[] = [];
        page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 300)));
        await page.addInitScript((theme) => {
          try {
            localStorage.setItem('lascodia.theme', theme);
          } catch {
            /* ignore */
          }
        }, mode.theme);

        await signIn(page, s.denied ?? []);
        const userExtra = s.extra;
        if (s.mock === 'base') await mockEngine(page, { ...s.init, extra: userExtra });
        if (s.mock === 'full')
          await mockAuthorEngine(page, {
            ...s.init,
            extra: (c: Parameters<Extra>[0]) => (userExtra?.(c) as never) ?? observeAnswer(c),
          });
        if (s.mock === 'inv')
          await mockInvestigateEngine(page, {
            ...s.init,
            extra: (c: Parameters<Extra>[0]) => (userExtra?.(c) as never) ?? observeAnswer(c),
          });

        // Registered LAST = consulted FIRST. Nothing non-GET ever reaches a network:
        //  - the READ-POSTs below are answered IN THE BROWSER by the e2e mocks (fixtures; the request is never sent);
        //  - every other non-GET (any write) is aborted;
        //  - anything leaving localhost is aborted (fonts).
        const READ_POSTS = [
          /\/trading-account\/list$/, // account list (paged read)
          /\/portfolio-intelligence\/policies\/validate$/, // stateless validation, saves nothing
          /\/portfolio-intelligence\/policies\/visual$/, // stateless visual splice, saves nothing
          /^\/bff\/ws-ticket$/, // hub ticket: the session fixture answers 204, sockets are refused anyway
        ];
        await page.route('**/*', (route) => {
          const r = route.request();
          const u = new URL(r.url());
          const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
          if (!local) {
            blocked.push(`${r.method()} ${u.host}${u.pathname}`);
            return route.abort();
          }
          if (r.method() !== 'GET') {
            if (u.port === '5081' && READ_POSTS.some((re) => re.test(u.pathname))) {
              mockedReadPosts.push(`${r.method()} ${u.pathname}`);
              return route.fallback(); // → e2e mock / session fixture fulfils it in the browser
            }
            blocked.push(`${r.method()} ${u.host}${u.pathname}`);
            return route.abort();
          }
          return route.fallback();
        });

        await page.goto(`${A}${s.path}`);
        await expect(page.locator('main#main-content')).toBeVisible({ timeout: 45_000 });
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(900);

        let openError: string | null = null;
        if (s.open) {
          try {
            await s.open(page);
            await page.waitForTimeout(700);
          } catch (e) {
            openError = String(e).slice(0, 300);
          }
        }

        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const scrollers: string[] = [];
          document.querySelectorAll<HTMLElement>('main *').forEach((el) => {
            if (el.scrollWidth > el.clientWidth + 2) {
              const cs = getComputedStyle(el);
              if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') {
                const id = el.getAttribute('data-testid') ?? el.tagName.toLowerCase() + '.' + [...el.classList].slice(0, 2).join('.');
                scrollers.push(`${id} (${el.scrollWidth}/${el.clientWidth})`);
              }
            }
          });
          const main = document.querySelector('main#main-content') as HTMLElement | null;
          return {
            pageOverflowX: doc.scrollWidth - doc.clientWidth,
            pageHeight: doc.scrollHeight,
            mainTextChars: main?.innerText.length ?? 0,
            tables: document.querySelectorAll('main table').length,
            charts: document.querySelectorAll('main app-chart-card, main canvas').length,
            buttons: document.querySelectorAll('main button').length,
            nativeSelects: document.querySelectorAll('main select').length,
            innerScrollers: scrollers.slice(0, 12),
            dialogOpen: !!document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]'),
          };
        });
        const clipped = await page.evaluate(() => {
          // Clipped text: an element that hides its own overflow while its text is wider (or taller) than its box. ag-grid
          // cells are left out (the grid truncates with a tooltip and the full value in the DOM, kit §6) and so is .sr-only.
          const out: string[] = [];
          document.querySelectorAll<HTMLElement>('main *').forEach((el) => {
            if (el.closest('.ag-cell, .ag-header-cell, .sr-only, [aria-hidden="true"]')) return;
            const cs = getComputedStyle(el);
            const hides = (v: string) => v === 'hidden' || v === 'clip';
            const wide = hides(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
            const tall = hides(cs.overflowY) && el.scrollHeight > el.clientHeight + 2 && cs.webkitLineClamp === 'none';
            if (!(wide || tall) || !el.clientWidth) return;
            const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim());
            if (!own) return;
            const id = el.getAttribute('data-testid') ?? el.tagName.toLowerCase() + '.' + [...el.classList].slice(0, 2).join('.');
            out.push(`${id} "${(el.textContent ?? '').trim().slice(0, 40)}"`);
          });
          return out;
        });
        if (metrics.pageOverflowX > 1 && mode.shoot)
          console.log(`[overflow] ${s.name}--${mode.key}: ${metrics.pageOverflowX}px sideways`);
        if (clipped.length && mode.shoot)
          console.log(`[clipped] ${s.name}--${mode.key}: ${clipped.length} — ${clipped.slice(0, 6).join(' | ')}`);
        writeFileSync(
          join(METRICS, `${s.name}--${mode.key}.json`),
          JSON.stringify({ ...metrics, url: page.url(), openError, blocked, mockedReadPosts, consoleErrors: consoleErrors.slice(0, 10) }, null, 2),
        );

        if (mode.shoot) {
          await page.screenshot({
            path: join(SHOTS, `${s.name}--${mode.key}.png`),
            fullPage: !s.open,
            animations: 'disabled',
            caret: 'hide',
          });
        }
      });
    }
  });
}
