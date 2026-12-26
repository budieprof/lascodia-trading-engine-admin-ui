import { expect, test, type Page } from '@playwright/test';

import { DENSE_CANDLES } from '../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';
import { envelope, openLabChart, writesOf } from './support/chart-lab';

/**
 * P2-C (C-6): a mocked attribution's first-loss mark is painted on the chart and "Show on chart" returns the chart to
 * the attribution's own viewport. Mocks only; every non-GET is asserted (the Results tab writes nothing).
 */
const at = (i: number) => DENSE_CANDLES[i].timestamp;
// A window far back in the loaded history, so it is off-screen until the chart is sent there.
const FROM = at(30);
const TO = at(70);
const LOSS = at(50);

const ATTRIBUTION = {
  id: 41,
  investigationId: null,
  subjectKind: 'Strategy',
  subjectId: 9,
  symbol: 'EURUSD',
  timeframe: 'H1',
  windowFromUtc: FROM,
  windowToUtc: TO,
  status: 'Completed',
  lossStage: 'CostSurvival',
  idealisedValue: 4.2,
  realisticValue: -1.3,
  shares: { method: 'exact-shapley', shares: [{ player: 'spread', value: -3.1 }], total: -3.1 },
  interactionResidual: 0.01,
  efficiencyError: 0.0001,
  firstLoss: {
    schema: 'lab-first-loss/1',
    stage: 'CostSurvival',
    rule: 'it loses after costs in the replay',
    responsibleStep: 'spread',
    firstFillDivergenceUtc: LOSS,
    firstDivergenceLabel: 'entry filled worse',
    chain: [],
    residual: 0,
    residualExplained: true,
    unmatchedLabels: [],
    trace:
      "fills reconstructed from each coalition's engine trades (entry and exit per trade); the signal trace is not compared",
  },
  hiddenSections: ['sdComparison'],
  links: { sdComparison: { hidden: true, hiddenReason: 'needs sd.read', content: null } },
  trialCount: 2,
};

async function labRoutes(page: Page) {
  await page.route('**/api/v1/lascodia-trading-engine/alpha-lab/**', (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'GET' && url.pathname.endsWith('/alpha-lab/attributions/41'))
      return envelope(route, ATTRIBUTION);
    return route.abort();
  });
}

/** Pixels of the first-loss colour (#d9480f) on the chart's canvases. */
function lossPixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    let n = 0;
    for (const c of Array.from(document.querySelectorAll('app-chart-host canvas'))) {
      const canvas = c as HTMLCanvasElement;
      const ctx = canvas.getContext('2d');
      if (!ctx || !canvas.width || !canvas.height) continue;
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < d.length; i += 4)
        if (
          Math.abs(d[i] - 217) < 24 &&
          Math.abs(d[i + 1] - 72) < 24 &&
          Math.abs(d[i + 2] - 15) < 24 &&
          d[i + 3] > 200
        )
          n++;
    }
    return n;
  });
}

test.describe('chart-lab results on the chart (P2-C)', () => {
  test('chart-lab: a mocked attribution draws its first-loss mark and returns to its viewport', async ({
    page,
    baseURL,
  }) => {
    const lab: string[] = [];
    page.on('request', (r) => {
      if (/alpha-lab|research-intelligence/.test(r.url())) lab.push(r.method() + ' ' + r.url());
    });
    const { nonGets, plot } = await openLabChart(page, baseURL!, { labRoutes });
    await page.goto('/chart-analysis?labAttribution=41');
    await expect(plot).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('chart-lab-toggle').click();
    await page.getByTestId('chart-lab-tab-results').click();

    await expect(page.getByTestId('chart-lab-results-stage')).toHaveText('CostSurvival');
    await expect(page.getByTestId('chart-lab-results-fl-time')).toHaveText(
      LOSS.slice(0, 16).replace('T', ' ') + ' UTC',
    );
    await expect(page.getByTestId('chart-lab-results-trace')).toContainText(
      'the signal trace is not compared',
    );
    await expect(page.getByTestId('chart-lab-results-hidden')).toContainText('hidden: needs sd.read');
    await expect(page.getByTestId('chart-lab-results-matches')).toContainText(
      "Not available yet: waits for the laboratory's scanner (AL-2)",
    );

    const before = await lossPixels(page);
    await page.getByTestId('chart-lab-results-goto-attribution').click();
    await expect.poll(() => lossPixels(page), { timeout: 10_000 }).toBeGreaterThan(before + 20);

    expect(lab.every((r) => r.startsWith('GET '))).toBe(true);
    expect(lab.some((r) => r.includes('/alpha-lab/attributions/41'))).toBe(true);
    expect(writesOf(nonGets)).toEqual([]);
  });

  test('chart-lab: with the flag off there is no toggle and no laboratory request', async ({
    page,
    baseURL,
  }) => {
    const lab: string[] = [];
    page.on('request', (r) => {
      if (/alpha-lab|research-intelligence/.test(r.url())) lab.push(r.url());
    });
    const { nonGets, plot } = await openLabChart(page, baseURL!, { flag: false, labRoutes });
    await page.goto('/chart-analysis?labAttribution=41');
    await expect(plot).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('chart-lab-toggle')).toHaveCount(0);
    expect(lab).toEqual([]);
    expect(writesOf(nonGets)).toEqual([]);
  });
});
