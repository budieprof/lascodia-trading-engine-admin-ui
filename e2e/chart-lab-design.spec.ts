import { expect, test, type Page } from '@playwright/test';

import { envelope, openLabChart, writesOf } from './support/chart-lab';

/**
 * P2-E: "Record a design for this question" from the chart's Laboratory tab. Mocks only; the one write is the mocked
 * `POST research-intelligence/designs`.
 *
 * Mounted by the lead inside P2-B's Open-investigation form (`[questionId]`, `[selection]` from ChartLabState). The
 * selection and question #7 are seeded into the panel's state, as the actions spec does (P2-A's capture has its own spec).
 */
async function seedSelection(page: Page) {
  await page.waitForFunction(() => !!document.querySelector('app-chart-lab-client'));
  await page.evaluate(() => {
    const ng = (
      window as unknown as {
        ng: {
          getComponent: (el: Element) => { state: Record<string, { set: (v: unknown) => void }> };
        };
      }
    ).ng;
    const cmp = ng.getComponent(document.querySelector('app-chart-lab-client')!);
    cmp.state['selection'].set({
      schema: 'chart-selection/1',
      symbol: 'EURUSD',
      timeframe: 'H1',
      // Relative to the page's fixed clock: the data cutoff may not be in the future.
      fromMs: Date.now() - 20 * 86_400_000,
      toMs: Date.now() - 86_400_000,
      priceLow: null,
      priceHigh: null,
      clockCutoffMs: Date.now(),
      strategyIds: [1208],
      note: null,
      capturedAtMs: Date.now(),
      digest: '0123456789abcdef',
    });
    cmp.state['questionId'].set(7);
  });
}

const DESIGN = {
  summary: {
    id: 31,
    status: 'Frozen',
    statusReason: null,
    designHash: 'abc123',
    questionId: 7,
  },
  checks: [
    { key: 'authorship', passed: true, detail: 'authored by a person: Test User' },
    { key: 'agent-review', passed: false, detail: 'not performed' },
  ],
};

async function labRoutes(page: Page) {
  await page.route('**/api/v1/lascodia-trading-engine/research-intelligence/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'POST' && url.pathname.endsWith('/research-intelligence/designs'))
      return envelope(route, DESIGN, { message: 'Design #31 is frozen: it cannot be edited.' });
    if (req.method() === 'GET' && url.pathname.endsWith('/research-intelligence/questions/list'))
      return envelope(route, {
        pager: { currentPage: 1, itemCountPerPage: 20, totalItemCount: 1 },
        data: [{ id: 7, title: 'Does the London open fade?', status: 'Open' }],
      });
    if (req.method() === 'GET')
      return envelope(route, null, { status: false, responseCode: '-14' });
    return route.abort();
  });
  await page.route('**/api/v1/lascodia-trading-engine/alpha-lab/**', (route) =>
    route.request().method() === 'GET'
      ? envelope(route, {
          pager: { currentPage: 1, itemCountPerPage: 1, totalItemCount: 0 },
          data: [],
        })
      : route.abort(),
  );
}

test.describe('chart-lab design record', () => {
  test('chart-lab records a design from the Laboratory tab (one mocked POST)', async ({
    page,
    baseURL,
  }) => {
    const { nonGets } = await openLabChart(page, baseURL!, { labRoutes });
    await page.getByTestId('chart-lab-toggle').click();
    await page.getByTestId('chart-lab-tab-lab').click();
    await seedSelection(page);
    await page.getByTestId('chart-lab-design-record-open').click();
    await expect(page.getByTestId('chart-lab-design-scope')).toContainText('EURUSD');

    const fill = (id: string, v: string) => page.getByTestId('chart-lab-design-' + id).fill(v);
    await fill('title', 'London open fade');
    await fill('mechanism', 'Overnight inventory is unwound in the first hour of London.');
    await fill('decision-action', 'Add a London-open fade to the playbook');
    await fill('decision-default', 'No London-open rule');
    await fill('precedent-reason', 'No prior test of this window');
    await fill('rival-0-explanation', 'Spread widening at the open');
    await fill('rival-0-prediction', 'no reversal after costs');
    await fill('observation', 'Reversal size after the first hour');
    await fill('falsifier', 'No reversal beyond the spread');
    await fill('mechanism-prediction', 'a reversal larger than the spread');
    await fill('cheapest-control', 'Same window on a non-London session');
    for (const k of ['pointInTime', 'data', 'controls', 'executionModel', 'effectiveSample']) {
      await page.getByTestId('chart-lab-design-feasibility-' + k).selectOption('yes');
      await fill('feasibility-' + k + '-note', 'stored candles');
    }
    await fill('compute-seconds', '120');
    await fill('cheaper-first', 'Checked the stored attribution first');
    await fill('primary-comparison', 'Fade vs no rule');
    await fill('useful-effect', '0.2 R');
    await fill('uncertainty', 'block bootstrap');
    await fill('search-allowance', 'at most 20 attempts');
    await fill('stopping-rule', 'stop after the allowance');
    await fill('outcome-0-if', 'beats by 0.2 R');
    await fill('outcome-0-action', 'adopt the fade');
    await fill('outcome-1-if', 'otherwise');
    await fill('outcome-1-action', 'keep the default');

    await page.getByTestId('chart-lab-design-record-submit').click();
    expect(writesOf(nonGets)).toEqual([]);
    await page.getByTestId('chart-lab-design-record-confirm').click();
    await expect(page.getByTestId('chart-lab-design-record-status')).toContainText(
      'Frozen: usable for an investigation',
    );
    await expect(page.getByTestId('chart-lab-design-record-checks')).toContainText(
      'no Designer, related-work search or Critic took part',
    );
    expect(writesOf(nonGets)).toEqual(['POST research-intelligence/designs']);
  });

  test('chart-lab design record: with the flag off there is no toggle and no lab or RI request', async ({
    page,
    baseURL,
  }) => {
    const lab: string[] = [];
    page.on('request', (r) => {
      if (/\/(alpha-lab|research-intelligence)\//.test(r.url())) lab.push(r.url());
    });
    const { nonGets } = await openLabChart(page, baseURL!, { flag: false, labRoutes });
    await expect(page.getByTestId('chart-lab-toggle')).toHaveCount(0);
    expect(lab).toEqual([]);
    expect(writesOf(nonGets)).toEqual([]);
  });
});
