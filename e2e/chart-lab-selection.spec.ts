import { expect, test, type Page } from '@playwright/test';

import { envelope, openLabChart, writesOf } from './support/chart-lab';

/**
 * P2-A (A-5) · capture a chart selection, record it as an RI question (mocked POST is the only write) and reopen it
 * read-only from `?labQuestion=`.
 *
 * NETWORK GUARD. `localhost:5081` may be a tunnel to the LIVE engine: `openLabChart` aborts every unmocked request,
 * Chromium runs behind a dead proxy, and the test asserts the only write is the mocked `POST research-intelligence/questions`.
 */

const QUESTION_ID = 900;

/**
 * The dense chart's own read-POSTs (and the hub ticket) that the shared `READ_POSTS` does not list yet (request to the
 * P2 lead: add them to `e2e/support/chart-lab.ts`). Anything else that is not a GET is a write and must be expected.
 */
const CHART_READ_POSTS = [
  'POST http://localhost:5081/bff/ws-ticket',
  'POST currency-pair/list',
  'POST chart-drawings/list',
  'POST scripting/chart-bars',
  'POST market-data/candle/list',
  'POST economic-event/list',
];
const labWrites = (nonGets: readonly string[]) =>
  writesOf(nonGets).filter((r) => !CHART_READ_POSTS.includes(r.split('?')[0]));

type Engine = 'old' | 'new';

async function riRoutes(
  page: Page,
  engine: Engine,
  recorded: { body: Record<string, unknown> | null },
) {
  // E7 probe: the new engine refuses the bad digest (-11); the old one ignores the parameter (00).
  await page.route(
    '**/api/v1/lascodia-trading-engine/research-intelligence/questions/list?*',
    (route) => {
      if (route.request().method() !== 'GET') return route.abort();
      if (!route.request().url().includes('selectionDigest=zz')) return route.abort();
      return engine === 'new'
        ? envelope(route, null, {
            status: false,
            responseCode: '-11',
            message: 'selectionDigest is 16 lower-case hexadecimal characters.',
          })
        : envelope(route, { pager: {}, data: [] });
    },
  );
  await page.route('**/api/v1/lascodia-trading-engine/research-intelligence/questions', (route) => {
    if (route.request().method() !== 'POST') return route.abort();
    recorded.body = route.request().postDataJSON() as Record<string, unknown>;
    return envelope(route, QUESTION_ID, { message: 'Question recorded.' });
  });
  await page.route(
    `**/api/v1/lascodia-trading-engine/research-intelligence/questions/${QUESTION_ID}`,
    (route) => {
      if (route.request().method() !== 'GET' || !recorded.body) return route.abort();
      return envelope(route, {
        id: QUESTION_ID,
        title: recorded.body['title'],
        decision: recorded.body['decision'],
        identityKeys: (recorded.body['identityKeys'] as string[]).join(','),
        competingExplanations: [],
        decisions: [],
        planLifecycle: [],
        chartSelection: engine === 'new' ? (recorded.body['chartSelection'] ?? null) : null,
      });
    },
  );
}

for (const engine of ['old', 'new'] as const) {
  test(`chart-lab selection (${engine} engine): captures, records the question and reopens it read-only`, async ({
    page,
    baseURL,
  }) => {
    const recorded: { body: Record<string, unknown> | null } = { body: null };
    const { nonGets } = await openLabChart(page, baseURL!, {
      labRoutes: (p) => riRoutes(p, engine, recorded),
    });

    await page.getByTestId('chart-lab-toggle').click();
    await page.getByTestId('chart-lab-tab-selection').click();
    await page.getByTestId('chart-lab-selection-visible').click();
    await expect(page.getByTestId('chart-lab-selection-dev')).toContainText(
      'it can never be a confirmation window',
    );
    await expect(page.getByTestId('chart-lab-selection-window')).toContainText('UTC');
    const digest = (await page.getByTestId('chart-lab-selection-digest').textContent())!.trim();
    expect(digest).toMatch(/^[0-9a-f]{16}$/);

    await page.getByTestId('chart-lab-selection-record-open').click();
    await expect(page.getByTestId('chart-lab-selection-q-path')).toContainText(
      engine === 'new'
        ? 'Selection saved as a structured field.'
        : "Selection kept in the question's text (older engine).",
    );
    await expect(page.getByTestId('chart-lab-selection-q-history')).toContainText(
      'records the window as development history you have seen',
    );
    await page.getByTestId('chart-lab-selection-q-decision').fill('Keep the breakout rule?');
    if (engine === 'old')
      await expect(page.getByTestId('chart-lab-selection-q-preview')).toContainText(
        'chart-selection/1 {"schema"',
      );
    else
      await expect(page.getByTestId('chart-lab-selection-q-preview')).toHaveText(
        'Keep the breakout rule?',
      );
    await page.getByTestId('chart-lab-selection-record').click();
    expect(recorded.body).toBeNull();
    await page.getByTestId('chart-lab-selection-record-confirm').click();
    await expect(page.getByTestId('chart-lab-selection-q-outcome')).toContainText(
      `Recorded as research question #${QUESTION_ID}.`,
    );
    expect(recorded.body!['identityKeys']).toEqual([expect.stringMatching(/^symbol:[A-Z]+$/)]);
    if (engine === 'old') {
      expect(recorded.body!['decision']).toMatch(
        /^Keep the breakout rule\?\n\nchart-selection\/1 \{/,
      );
      expect(recorded.body).not.toHaveProperty('chartSelection');
    } else {
      expect(recorded.body!['decision']).toBe('Keep the breakout rule?');
      expect(recorded.body!['chartSelection']).toMatchObject({
        schema: 'chart-selection/1',
        digest,
      });
      await expect(page.getByTestId('chart-lab-selection-q-stored')).toBeVisible();
    }
    expect(labWrites(nonGets)).toEqual(['POST research-intelligence/questions']);

    // Reopen read-only from the question.
    await page.goto(`/chart-analysis?labQuestion=${QUESTION_ID}`);
    await page.getByTestId('chart-lab-toggle').click();
    await expect(page.getByTestId('chart-lab-selection-readonly')).toContainText(
      `the selection recorded in question #${QUESTION_ID}`,
    );
    await expect(page.getByTestId('chart-lab-selection-readonly')).toContainText(
      engine === 'new' ? 'Stored on the question by the engine.' : 'Kept in the question',
    );
    await expect(page.getByTestId('chart-lab-selection-digest')).toHaveText(digest);
    await expect(page.getByTestId('chart-lab-selection-visible')).toHaveCount(0);
    expect(labWrites(nonGets)).toEqual(['POST research-intelligence/questions']);
  });
}

test('chart-lab selection: flag off shows no toggle and asks the lab and RI nothing', async ({
  page,
  baseURL,
}) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (/\/(alpha-lab|research-intelligence)\//.test(r.url())) asked.push(r.url());
  });
  const { nonGets } = await openLabChart(page, baseURL!, { flag: false });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('chart-lab-toggle')).toHaveCount(0);
  expect(asked).toEqual([]);
  expect(labWrites(nonGets)).toEqual([]);
});
