import { expect, test, type Page, type Route } from '@playwright/test';
import { openReadableChart, paintedLabels } from './support/chart-readability';

/**
 * C19 · compare alternative exits, end to end on the mocked dense chart: a paper mark → the P0 mark inspector → "Open
 * trade inspector" → the "Alternative exit" tab → a replay against a MOCKED `alpha-lab/exit-replays`.
 *
 * NETWORK GUARD. `localhost:5081` may be a tunnel to the LIVE engine. The dense engine aborts every request that is not
 * a local static GET and answers the engine origin from mocks (Chromium also runs behind a dead proxy). After the chart
 * has settled, every non-GET is recorded and the only one allowed is the mocked `POST alpha-lab/exit-replays`.
 */

const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine/';

const outcome = (over: Record<string, unknown> = {}) => ({
  source: 'replayed',
  entryUtc: '2026-11-20T10:00:00Z',
  entryPrice: 1.1,
  exitUtc: '2026-11-20T14:00:00Z',
  exitPrice: 1.104,
  exitReason: 'Target',
  exitComment: null,
  lots: 0.01,
  netPnl: 4,
  grossPnl: 4.1,
  commission: -0.1,
  swap: 0,
  r: 1.1,
  initialStop: 1.097,
  finalStop: 1.097,
  takeProfit: 1.104,
  bars: 4,
  censored: false,
  ...over,
});

const replayDto = (existing: boolean) => ({
  id: 55,
  investigationId: null,
  subjectKind: 'PaperExecution',
  subjectId: 7001,
  strategyId: 1208,
  tradingAccountId: null,
  symbol: 'EURUSD',
  timeframe: 'H1',
  status: 'Completed',
  failure: null,
  trialId: 9001,
  rule: { stop: null, exits: [{ catalogueKey: 'exit.fixed-target@1', parameters: {} }], keepTarget: false },
  ruleHash: 'abcdef0123456789abcdef',
  windowFromUtc: '2026-11-20T10:00:00Z',
  windowToUtc: '2026-11-22T10:00:00Z',
  computeSeconds: 1.2,
  createdAtUtc: '2026-12-01T10:00:00Z',
  existing,
  result: {
    schema: 'lab-exit-replay-result/1',
    subject: {
      kind: 'PaperExecution',
      id: 7001,
      strategyId: 1208,
      tradingAccountId: null,
      symbol: 'EURUSD',
      timeframe: 'H1',
      direction: 'Buy',
      lots: 0.01,
      initialStop: 1.097,
      takeProfit: 1.104,
      riskDistance: 0.003,
    },
    original: outcome({ source: 'recorded', netPnl: 3.9 }),
    control: outcome({ netPnl: 4 }),
    proposed: outcome({ netPnl: 6.5, r: 1.6, exitReason: 'Fixed target' }),
    delta: { exitShiftMinutes: 90, netPnl: 2.6, r: 0.5, netPnlVersusControl: 2.5, rVersusControl: 0.5 },
    laterTrades: [
      {
        subjectKind: 'PaperExecution',
        id: 7002,
        direction: 'Buy',
        entryUtc: '2026-11-20T15:00:00Z',
        exitUtc: '2026-11-20T18:00:00Z',
        netPnl: -1.2,
        change: 'NotEntered',
        reason: 'still in the trade',
      },
    ],
    freedInterval: null,
    legFailures: [],
    limitations: ['Spread taken from the recorded bar, not ticks.'],
    engineNotes: [],
    costModelKey: 'fx-default',
    proposedSourceHash: 'p',
    controlSourceHash: 'c',
    reversedAtUtc: null,
  },
});

type Answer = (route: Route) => Promise<void>;
const json = (status: number, body: unknown): Answer => (route) => route.fulfill({ status, json: body });

async function openAlternativeExit(page: Page, baseURL: string) {
  const { dialog, errors } = await openReadableChart(page, baseURL);
  // The mocked exit-replays route, answered in order; registered after the dense engine so it wins for this path only.
  const posts: unknown[] = [];
  const gets: string[] = [];
  const queue: Answer[] = [];
  await page.route(ENGINE + 'alpha-lab/exit-replays**', async (route) => {
    const req = route.request();
    if (req.method() === 'POST') posts.push(req.postDataJSON());
    else gets.push(new URL(req.url()).pathname);
    const next = queue.shift();
    if (!next) return route.fulfill({ status: 500, json: { status: false, message: 'no answer queued' } });
    return next(route);
  });
  // Settle, then guard: from here the only non-GET allowed is the mocked exit-replays POST.
  await page.waitForTimeout(2300);
  const nonGets: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET') nonGets.push(r.method() + ' ' + r.url());
  });
  const labels = await paintedLabels(page);
  const cluster = labels.find((l) => l.visible && l.text === '14▲');
  expect(cluster, JSON.stringify(labels.map((l) => l.text))).toBeDefined();
  await page.mouse.click(cluster!.clientX, cluster!.clientY);
  await expect(dialog.getByRole('article')).toHaveCount(14);
  await dialog.getByRole('button', { name: 'Focus #7001' }).click();
  await expect(dialog.getByRole('article')).toHaveCount(1);
  await expect(dialog).toContainText('#7001');
  await dialog.getByRole('button', { name: 'Open trade inspector' }).click();
  const inspector = page.getByTestId('trade-inspector-dock');
  await expect(inspector).toBeVisible();
  await inspector.getByRole('tab', { name: 'Alternative exit' }).click();
  const panel = inspector.getByTestId('exit-replay');
  await expect(panel).toBeVisible();
  // The proposal: one fixed-target exit, the trade's own take-profit dropped.
  await panel.getByTestId('exit-replay-add-exit').click();
  await panel.getByTestId('exit-replay-keep-target').uncheck();
  await expect(panel.getByTestId('exit-replay-problems')).toHaveCount(0);
  const run = async () => {
    await panel.getByTestId('exit-replay-run').click();
    await expect(panel.getByTestId('exit-replay-confirm')).toContainText('recorded as a trial');
    await panel.getByTestId('exit-replay-run-confirmed').click();
  };
  const assertGuard = () =>
    expect(
      nonGets.filter((r) => r !== 'POST ' + ENGINE + 'alpha-lab/exit-replays'),
      'only the mocked exit-replays POST may be sent',
    ).toEqual([]);
  return { panel, run, queue, posts, gets, assertGuard, errors };
}

test.describe('readability exit replay (C19)', () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });

  test('a completed replay, a stored one (existing), then -503, -403 and an engine without the route', async ({
    page,
    baseURL,
  }) => {
    const { panel, run, queue, posts, gets, assertGuard, errors } = await openAlternativeExit(page, baseURL!);

    // Completed.
    queue.push(json(200, { status: true, responseCode: '00', data: replayDto(false) }));
    await run();
    const result = panel.getByTestId('exit-replay-result');
    await expect(result).toContainText('Replay #55 · Completed');
    await expect(panel.getByTestId('exit-replay-basis')).toContainText(
      'compared with the control — the simulator’s own replay of the original rule — not with the recorded trade',
    );
    await expect(panel.getByTestId('exit-replay-delta')).toContainText('+2.50');
    await expect(panel.getByTestId('exit-replay-table')).toContainText('Control (original rule, replayed)');
    await expect(panel.getByTestId('exit-replay-later')).toContainText('Would not have been entered');
    await expect(panel.getByTestId('exit-replay-limitations')).toContainText('Spread taken from the recorded bar');
    expect(posts).toEqual([
      {
        paperExecutionId: 7001,
        proposedRule: {
          stop: null,
          exits: [{ catalogueKey: 'exit.fixed-target@1', parameters: {} }],
          keepTarget: false,
        },
      },
    ]);

    // The stored replay, opened by id (GET): existing.
    queue.push(json(200, { status: true, responseCode: '00', data: replayDto(true) }));
    await panel.getByTestId('exit-replay-lookup').fill('55');
    await panel.getByTestId('exit-replay-lookup').blur();
    await panel.getByTestId('exit-replay-open').click();
    await expect(panel.getByTestId('exit-replay-existing')).toBeVisible();
    expect(gets).toEqual(['/api/v1/lascodia-trading-engine/alpha-lab/exit-replays/55']);

    // Switched off.
    queue.push(json(503, { status: false, responseCode: '-503', message: 'off', data: null }));
    await run();
    await expect(panel.getByTestId('exit-replay-refusal')).toHaveText('Exit replays are switched off.');

    // Missing permission.
    queue.push(json(403, { status: false, responseCode: '-403', message: 'Forbidden', data: null }));
    await run();
    await expect(panel.getByTestId('exit-replay-refusal')).toContainText('You need lab.investigate');

    // An engine without the route: a plain 404 with no envelope.
    queue.push((route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }));
    await run();
    await expect(panel.getByTestId('exit-replay-refusal')).toHaveText(
      'Exit replays aren’t available on this engine yet.',
    );

    expect(posts).toHaveLength(4);
    await page.waitForTimeout(2300);
    assertGuard();
    expect(errors).toEqual([]);
  });
});
