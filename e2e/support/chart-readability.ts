import { expect, type Locator, type Page } from '@playwright/test';
import { DENSE_SHARED_IDS } from '../../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';
import { observeChartLabels } from '../../tools/visual-review/chart-dense-measure';
import { chartDenseEngine } from './chart-dense-engine';

export interface PaintedLabel {
  text: string;
  clientX: number;
  clientY: number;
  visible: boolean;
}

export const paintedLabels = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { readChartLabels(): PaintedLabel[] }).readChartLabels(),
  );

export async function openReadableChart(
  page: Page,
  baseURL: string,
  stale = false,
  strategySearch?: 'current' | 'legacy',
) {
  const mock = await chartDenseEngine(page, baseURL, { enabled: true, stale, strategySearch });
  await page.addInitScript(observeChartLabels);
  await page.goto('/chart-analysis');
  const plot = page.locator('app-chart-host .chart-host[tabindex="0"]').first();
  await expect(plot).toBeVisible({ timeout: 20_000 });
  const strip = page.getByTestId('exposure-strip');
  await expect(strip).toContainText('ACCT 1 position · 0.3 lots long');
  await expect(strip).toContainText('1 pending');
  await expect(strip).toContainText('EXT 1 on EURUSD · 0.15 lots short');
  await expect(strip).toContainText('1 external on other symbols');
  await expect(strip).toContainText('External protection not reported');
  await expect(strip).toContainText(
    stale ? 'External snapshot 74 s old · stale' : 'External snapshot 5 s old',
  );
  await expect.poll(() => mock.requests).toContain('GET paper-trading/executions/chart');
  await expect
    .poll(() => mock.requests.filter((r) => r === 'POST scripting/run').length)
    .toBeGreaterThanOrEqual(2);
  await expect.poll(() => mock.requests).toContain('POST strategy/list');
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
  });
  expect(mock.errors).toEqual([]);
  return { ...mock, plot, strip, dialog: page.getByRole('dialog', { name: 'Chart mark details' }) };
}

/** Record even blocked requests. Only a deliberate scroll into unloaded history may page older candles. A theme switch
 * runs each of the two scripts again, because they may draw in the chart's colours; switches close together share a run. */
export async function watchDisplayRequests(
  page: Page,
  pagingHistory?: () => boolean,
  themeSwitches = 0,
) {
  // Allow layout restoration, startup script runs and the initial view save to settle.
  await page.waitForTimeout(2300);
  // The trading component keeps an empty, closed <dialog> mounted. Fail on
  // even a transient ticket, populated action form, or opening that dialog.
  const monitor = await page.evaluateHandle(() => {
    const ticket =
      'app-order-ticket, app-venue-order-ticket, [data-testid="ticket-resolving"], [data-testid="trade-action-dialog"] form';
    const dialog = '[data-testid="trade-action-dialog"]';
    let opened = !!document.querySelector(ticket + ', ' + dialog + '[open]');
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (
          record.type === 'attributes' &&
          record.target instanceof Element &&
          record.target.matches(dialog)
        )
          opened = true;
        for (const node of Array.from(record.addedNodes))
          if (node instanceof Element && (node.matches(ticket) || node.querySelector(ticket)))
            opened = true;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['open'] });
    return () => {
      observer.disconnect();
      return opened;
    };
  });
  const nonGets: string[] = [];
  const forbidden: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'GET') return;
    const request = r.method() + ' ' + r.url();
    nonGets.push(request);
    if (/^POST http:\/\/localhost:5081\/api\/v1\/lascodia-trading-engine\/(?:position|order|strategy|trading-account)\/list$/.test(request)) return;
    if (pagingHistory?.() &&
      /^POST http:\/\/localhost:5081\/api\/v1\/lascodia-trading-engine\/(?:market-data\/candle\/list|scripting\/chart-bars)$/.test(request)) return;
    forbidden.push(request);
  });
  return async () => {
    // Include both the view debounce and the delayed workspace write.
    await page.waitForTimeout(2300);
    const opened = await monitor.evaluate((stop) => stop());
    await monitor.dispose();
    expect(opened, 'Trading action or ticket opened during display interaction').toBe(false);
    const isRun = (request: string) => request.endsWith('/scripting/run');
    const runs = forbidden.filter(isRun).length;
    expect(forbidden.filter((request) => !themeSwitches || !isRun(request))).toEqual([]);
    if (themeSwitches) expect(runs).toBeGreaterThanOrEqual(2);
    expect(runs).toBeLessThanOrEqual(2 * themeSwitches);
    return nonGets;
  };
}

// Isolation dismisses the nested picker on the next Angular render. Escape
// belongs to the overlays dialog only once focus has returned to its opener.
export async function closeOverlaysAfterIsolation(page: Page) {
  await expect(page.getByTestId('strategy-picker')).toHaveCount(0);
  await expect(page.getByTestId('strategy-filter')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Chart overlays' })).toHaveCount(0);
}

// How many marks share a group follows the font and the left edge of the view: the exit of an older trade can join the
// 14 entries. So the group is known by its members, never by their number.
const SHARED_ENTRIES = DENSE_SHARED_IDS.map((id) => `paper:paper:${id}:entry`);

/** The painted label of the group with the 14 shared entries. */
export const sharedClusterLabel = (labels: PaintedLabel[]) =>
  labels.find((l) => l.visible && /^14▲(?: |$)/.test(l.text));

/** Every shared trade has its own row, and the list holds as many rows as its heading says. Returns that number. */
export async function expectSharedTrades(dialog: Locator, ids: readonly number[] = DENSE_SHARED_IDS) {
  const read = () =>
    dialog.evaluate((el) => ({
      heading: Number.parseInt(el.querySelector('header strong')?.textContent ?? ''),
      rows: [...el.querySelectorAll('article')].map((row) =>
        Number(/Focus #(\d+)/.exec(row.textContent ?? '')?.[1]),
      ),
    }));
  await expect
    .poll(async () => {
      const { heading, rows } = await read();
      return {
        wrong: ids.filter((id) => rows.filter((row) => row === id).length !== 1),
        unlisted: heading - rows.length,
      };
    })
    .toEqual({ wrong: [], unlisted: 0 });
  return (await read()).rows.length;
}

/** Steps to the group with the 14 shared entries and returns how many marks it announces. */
export async function stepToSharedCluster(page: Page) {
  const announcement = page.getByTestId('mark-announcement');
  const seen: string[] = [];
  for (let step = 0; step < 128; step++) {
    await page.keyboard.press('Alt+BracketLeft');
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const text = (await announcement.textContent()) ?? '';
    const ids = await page.evaluate(() => {
      const ng = (window as unknown as { ng: { getComponent(el: Element): unknown } }).ng;
      const host = ng.getComponent(document.querySelector('app-chart-host')!) as {
        readable(): { inspection(): { ids: string[] } | null } | null;
      };
      return host.readable()?.inspection()?.ids ?? [];
    });
    if (SHARED_ENTRIES.every((id) => ids.includes(id))) {
      expect(text).toMatch(new RegExp(`^${ids.length} marks ·`));
      return ids.length;
    }
    if (seen.length && seen[0] === text && text) break;
    seen.push(text);
  }
  throw new Error('Shared cluster missing from keyboard navigation: ' + seen.join(', '));
}
