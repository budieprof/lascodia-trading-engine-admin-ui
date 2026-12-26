import { expect, test, type Page, type Route } from '@playwright/test';

import { ENGINE, envelope, openLabChart, writesOf } from './support/chart-lab';

/**
 * P2-B · the chart's Laboratory tab, end to end on the mocked dense chart (exit B-6): trials already spent on the
 * selection's window, open an investigation, explain the window. Every `alpha-lab/**` and `research-intelligence/**`
 * call is MOCKED here; `openLabChart` aborts everything else that is not local. The only writes allowed are the two
 * mocked laboratory commands.
 */

const FROM = '2026-11-02T00:00:00.000Z';
const TO = '2026-11-09T00:00:00.000Z';

const summary = (id: number, status: string) => ({
  id,
  questionId: 41,
  questionTitle: 'Tokyo close drift',
  kind: 'FailureAttribution',
  subjectKind: 'Strategy',
  subjectId: 1208,
  trigger: 'Manual',
  status,
  outcome: null,
  trialCount: 0,
  computeSeconds: 0,
  llmTokens: 0,
  elapsedSeconds: 0,
  mandateId: 5,
  remainingTrials: 136,
  remainingComputeSeconds: 5400,
  remainingLlmTokens: 0,
  budgetState: 'Available',
  closestPriorFindingId: null,
  closestPriorSummary: null,
  closestPriorState: 'Fresh',
  createdAtUtc: '2026-12-26T10:00:00Z',
  updatedAtUtc: '2026-12-26T10:00:00Z',
  completedAtUtc: null,
  version: 1,
});

const paged = (data: unknown[], total = data.length) => ({
  pager: {
    totalItemCount: total,
    currentPage: 1,
    itemCountPerPage: 25,
    pageNo: 1,
    pageSize: 25,
    filter: null,
  },
  data,
});

const attribution = {
  id: 70,
  investigationId: 88,
  subjectKind: 'Strategy',
  subjectId: 1208,
  strategyId: 1208,
  symbol: 'EURUSD',
  timeframe: 'H1',
  windowFromUtc: FROM,
  windowToUtc: TO,
  familyKey: 'direction:next-bar',
  status: 'Completed',
  interventionSetVersion: 'lab-interventions/1',
  opportunityCount: 12,
  referenceRisk: 1,
  trialCount: 8,
  computeSeconds: 3.2,
  createdAtUtc: '2026-12-26T10:01:00Z',
  completedAtUtc: '2026-12-26T10:01:03Z',
  hiddenSections: [],
};

interface MockOptions {
  /** `mandates/list` answers no active mandate (production today). */
  noMandate?: boolean;
  /** `POST attributions` answers the stored attribution re-found by its request key (E11 `existing: true`). */
  existing?: boolean;
}

function labRoutesWith(o: MockOptions = {}) {
  return (page: Page) => labRoutesOf(page, o);
}

const labRoutes = labRoutesWith();

async function labRoutesOf(page: Page, o: MockOptions) {
  const lab = async (route: Route) => {
    const req = route.request();
    const path = req.url().replace(ENGINE, '');
    const key = `${req.method()} ${path.split('?')[0]}`;
    switch (key) {
      case 'GET alpha-lab/investigations':
        return envelope(
          route,
          paged(path.includes('questionId=41') ? [summary(21, 'Completed')] : []),
        );
      case 'GET alpha-lab/investigations/88':
        return envelope(route, {
          ...summary(88, 'Queued'),
          designRecordId: 12,
          attributionIds: [],
          calibrationRunIds: [],
        });
      case 'GET alpha-lab/investigations/88/trials':
        return envelope(route, paged([]));
      case 'POST alpha-lab/investigations':
        return envelope(
          route,
          { investigationId: 88, status: 'Queued', reason: null, existing: false },
          { message: 'Opened' },
        );
      case 'POST alpha-lab/attributions':
        return envelope(route, { ...attribution, existing: o.existing === true });
      case 'GET alpha-lab/attributions/70':
        return envelope(route, attribution);
      default:
        return route.fulfill({ status: 404, body: '' });
    }
  };
  const ri = async (route: Route) => {
    const req = route.request();
    const path = req.url().replace(ENGINE, '').split('?')[0];
    if (req.method() !== 'GET') return route.abort();
    switch (path) {
      case 'research-intelligence/questions/list':
        return envelope(route, paged([{ id: 41, title: 'Tokyo close drift' }]));
      case 'research-intelligence/mandates/list':
        return envelope(
          route,
          paged(
            o.noMandate
              ? []
              : [
                  {
                    id: 5,
                    title: 'Tokyo close',
                    questionId: 41,
                    status: 'Active',
                    budget: {
                      computeSeconds: 7200,
                      llmTokens: 0,
                      trials: 200,
                      exposureBuckets: 10,
                    },
                    spent: { computeSeconds: 1800, llmTokens: 0, trials: 64, exposureBuckets: 1 },
                    reserved: { computeSeconds: 0, llmTokens: 0, trials: 0, exposureBuckets: 0 },
                  },
                ],
          ),
        );
      case 'research-intelligence/designs/list':
        return envelope(
          route,
          paged([{ id: 12, questionId: 41, title: 'Tokyo design', status: 'Frozen' }]),
        );
      case 'research-intelligence/freshness':
        return envelope(route, {
          symbol: 'EURUSD',
          timeframe: 'H1',
          state: 'DevelopmentUsed',
          maxEffectiveTrialCount: 37,
          confirmationAllowed: true,
          enforced: false,
          buckets: [
            {
              periodStart: '2026-11-01T00:00:00Z',
              timeframe: 'H1',
              family: 'direction:next-bar',
              state: 'DevelopmentUsed',
              trialCount: 30,
              inheritedTrialCount: 7,
              effectiveTrialCount: 37,
              exposureCount: 2,
              confirmationSpent: false,
              lowerBound: true,
              stored: true,
            },
          ],
        });
      default:
        return route.fulfill({ status: 404, body: '' });
    }
  };
  await page.route(ENGINE + 'alpha-lab/**', lab);
  await page.route(ENGINE + 'research-intelligence/**', ri);
}

/** The selection P2-A would capture, put into the panel's shared state (dev build: Angular's debug API). */
async function seedSelection(page: Page) {
  await page.waitForFunction(() => !!document.querySelector('app-chart-lab-client'));
  await page.evaluate(
    ({ from, to }) => {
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
        fromMs: Date.parse(from),
        toMs: Date.parse(to),
        priceLow: null,
        priceHigh: null,
        clockCutoffMs: Date.parse('2026-12-26T00:00:00Z'),
        strategyIds: [1208],
        note: null,
        capturedAtMs: Date.parse('2026-12-26T00:00:00Z'),
        digest: '0123456789abcdef',
      });
      cmp.state['questionId'].set(41);
    },
    { from: FROM, to: TO },
  );
}

test.describe('chart-lab: Laboratory tab actions (P2-B)', () => {
  test('chart-lab: opens an investigation and explains the window, the mocked POSTs being the only writes', async ({
    page,
    baseURL,
  }) => {
    const posted: Record<string, unknown> = {};
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().startsWith(ENGINE + 'alpha-lab/'))
        posted[r.url().replace(ENGINE, '')] = r.postDataJSON();
    });
    const { nonGets } = await openLabChart(page, baseURL!, { labRoutes });
    await seedSelection(page);
    await page.getByTestId('chart-lab-toggle').click();
    await page.getByTestId('chart-lab-tab-lab').click();

    await expect(page.getByTestId('chart-lab-freshness-headline')).toHaveText(
      '37 effective trials on the most-used bucket (lower bound) · Development used',
    );
    await expect(page.getByTestId('chart-lab-find-similar')).toBeDisabled();
    await expect(page.getByTestId('chart-lab-find-similar-state')).toHaveText(
      "Not available yet: waits for the laboratory's scanner (AL-2)",
    );

    // P2-E's design-record form is mounted in the Open form (e2e/chart-lab-design.spec.ts drives it).
    await expect(page.locator('app-chart-lab-design-record')).toHaveCount(1);

    // Open an investigation: mandate, design, confirm.
    await page.getByTestId('chart-lab-open-mandate').selectOption('5');
    await page.getByTestId('chart-lab-open-design').selectOption('12');
    await page.getByTestId('chart-lab-open-run').click();
    await expect(page.getByTestId('confirm-dialog-body')).toContainText('development data');
    expect(Object.keys(posted)).toEqual([]);
    await page.getByTestId('chart-lab-open-confirm').click();
    await expect(page.getByTestId('chart-lab-open-outcome')).toHaveText(
      'Queued: investigation #88 waits for a laboratory slot.',
    );
    expect(posted['alpha-lab/investigations']).toEqual({
      questionId: 41,
      mandateId: 5,
      designRecordId: 12,
      kind: 'FailureAttribution',
      subjectKind: 'Strategy',
      subjectId: 1208,
      windowFromUtc: FROM,
      windowToUtc: TO,
      requestKey: 'chart:0123456789abcdef:Strategy:1208',
    });
    await expect(page.getByTestId('chart-lab-explain-under')).toContainText(
      'Under investigation #88',
    );
    await expect(page.getByTestId('chart-lab-open-in-lab')).toHaveAttribute(
      'href',
      '/research-studio/lab/investigations/88',
    );

    // Explain the window under it.
    await page.getByTestId('chart-lab-explain-run').click();
    await expect(page.getByTestId('confirm-dialog-body')).toContainText('2ⁿ recorded coalitions');
    await page.getByTestId('chart-lab-explain-confirm').click();
    await expect(page.getByTestId('chart-lab-tab-results')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(posted['alpha-lab/attributions']).toEqual({
      subjectKind: 'Strategy',
      subjectId: 1208,
      fromUtc: FROM,
      toUtc: TO,
      investigationId: 88,
      requestKey: 'chart:0123456789abcdef:Strategy:1208:1793577600000-1794182400000:i88',
    });

    expect(writesOf(nonGets)).toEqual([
      'POST alpha-lab/investigations',
      'POST alpha-lab/attributions',
    ]);
  });

  test('chart-lab: no active mandate is worded and linked; a re-found attribution reads "Already recorded"', async ({
    page,
    baseURL,
  }) => {
    const { nonGets } = await openLabChart(page, baseURL!, {
      labRoutes: labRoutesWith({ noMandate: true, existing: true }),
    });
    await seedSelection(page);
    await page.getByTestId('chart-lab-toggle').click();
    await page.getByTestId('chart-lab-tab-lab').click();
    await expect(page.getByTestId('chart-lab-open-mandate-state')).toHaveText(
      'No active mandate: a mandate is issued in Research Intelligence (intel.mandate).',
    );
    await expect(page.getByTestId('chart-lab-open-mandate-link')).toHaveAttribute(
      'href',
      '/research-studio/intelligence/programmes',
    );
    await expect(page.getByTestId('chart-lab-open-run')).toBeDisabled();

    await page.getByTestId('chart-lab-explain-run').click();
    await expect(page.getByTestId('confirm-dialog-body')).toContainText(
      'This window can never be a confirmation window',
    );
    await page.getByTestId('chart-lab-explain-confirm').click();
    await expect(page.getByTestId('chart-lab-tab-results')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByTestId('chart-lab-tab-lab').click();
    await expect(page.getByTestId('chart-lab-explain-outcome')).toContainText(
      'Already recorded: attribution #70',
    );
    expect(writesOf(nonGets)).toEqual(['POST alpha-lab/attributions']);
  });

  test('chart-lab: with the flag off there is no toggle and no laboratory or RI request', async ({
    page,
    baseURL,
  }) => {
    const labRequests: string[] = [];
    page.on('request', (r) => {
      const u = r.url();
      if (u.startsWith(ENGINE + 'alpha-lab/') || u.startsWith(ENGINE + 'research-intelligence/'))
        labRequests.push(u);
    });
    const { nonGets } = await openLabChart(page, baseURL!, { flag: false, labRoutes });
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('chart-lab-toggle')).toHaveCount(0);
    expect(labRequests).toEqual([]);
    expect(writesOf(nonGets)).toEqual([]);
  });
});
