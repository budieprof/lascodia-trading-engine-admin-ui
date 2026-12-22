import { type Page, type Route, expect, test } from '@playwright/test';

import { VIEWPORTS, axeViolations, pageOverflow, settled } from './support/a11y';
import { signIn } from './support/console-session';
import {
  FENCED_USER,
  paged,
  riAction,
  riAutonomyChange,
  riBriefing,
  riComputation,
  riConfirmationRequest,
  riExposure,
  riFinding,
  riFindingSummary,
  riFreshness,
  riIdentity,
  riImport,
  riInvestigation,
  riInvestigationDetail,
  riLink,
  riMandate,
  riPerformance,
  riPolicy,
  riProgramme,
  riQuestion,
  riQuestionSummary,
  riRegistration,
  riRun,
  riSearch,
  riStatus,
  riStep,
} from '../src/app/features/research-studio/intelligence/testing/ri-fixtures';
import {
  riAccountability,
  riConfirmation,
  riDeployStatus,
  riHandoff,
} from '../src/app/features/research-studio/intelligence/testing/ri-fixtures-c';
import {
  riAgentProposal,
  riDependents,
  riForecastRecord,
} from '../src/app/features/research-studio/intelligence/testing/ri-fixtures-final';

/**
 * Research Intelligence console (engine module RI) end to end, against a mocked engine: every
 * `/research-intelligence/*` call is answered here, nothing reaches a real engine (the session fixture answers 404 to
 * anything else and refuses sockets, so the area runs on its polling fallback). One test per view — the read, the
 * view's optional override with its confirmation and the exact request it sends — plus axe (WCAG 2.1 AA), keyboard
 * reach with visible focus and 200% zoom without horizontal scroll across every view, and permission gating.
 */

const RI = 'http://localhost:5081/api/v1/lascodia-trading-engine/research-intelligence';
const AREA = '/research-studio/intelligence';
const ok = <T>(data: T, message = 'Successful') => ({
  status: true,
  data,
  message,
  responseCode: '00',
});

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

interface Engine {
  calls: Call[];
  /** Per-test overrides: return a response to short-circuit the defaults. */
  extra?: (c: Call) => { status?: number; json: unknown } | undefined;
}

const LINK_ROWS = [
  riLink(),
  riLink({
    id: 2,
    fromKind: 'Finding',
    fromId: 102,
    toKind: 'Finding',
    toId: 101,
    relation: 'Contradicts',
  }),
];

function defaults(c: Call): { status?: number; json: unknown } | undefined {
  const { method, path, query } = c;
  if (method === 'GET') {
    switch (path) {
      case '/policy':
        return { json: ok(riPolicy()) };
      case '/admin/status':
        return { json: ok(riStatus()) };
      case '/briefings/latest':
        return { json: ok(riBriefing()) };
      case '/briefings/list':
        return { json: ok(paged([{ ...riBriefing(), sections: null }])) };
      case '/investigations/status':
        return {
          json: ok({
            byStage: { Analysing: 1, Critiquing: 1 },
            openBlockingObjections: 1,
            pendingTriggers: 0,
            openConfirmationRequests: 1,
            latestRanking: null,
            latestRankingAtUtc: null,
            queue: [riInvestigation()],
          }),
        };
      case '/investigations/list':
        return { json: ok(paged([riInvestigation()])) };
      case '/programmes/list':
        return { json: ok(paged([riProgramme()])) };
      case '/programme-definitions':
        return {
          json: ok([
            {
              key: 'eurusd-h1',
              name: 'EURUSD H1 edge',
              question: 'Is there an edge?',
              description: 'Built in',
              autoInstallForHouse: true,
              watches: null,
              installedProgrammeId: 3,
            },
          ]),
        };
      case '/mandates/list':
        return { json: ok(paged([riMandate()])) };
      case '/agent-identities':
        return { json: ok([riIdentity()]) };
      case '/agent-roles':
        return {
          json: ok([
            {
              role: 'Researcher',
              templateId: 'ri-researcher-v1',
              promptVersion: 'v1',
              llmPurpose: 'ResearchAnalyst',
              deepTier: true,
              deliverableTools: [],
              allowedTools: ['memory.search'],
              identityLevel: 'L2',
            },
          ]),
        };
      case '/autonomy/changes':
        return {
          json: ok([
            riAutonomyChange(),
            riAutonomyChange({ id: 6, kind: 'Demoted', fromLevel: 'L4', toLevel: 'L3' }),
          ]),
        };
      case '/agent-runs/list':
        return {
          json: ok(
            paged([
              riRun(),
              riRun({ id: 78, status: 'Completed', endedAtUtc: '2026-12-16T09:00:00Z' }),
            ]),
          ),
        };
      case '/agent-actions/list':
        return {
          json: ok(
            paged(
              [
                riAction(),
                riAction({
                  id: 3002,
                  callIndex: 1,
                  tool: 'studio.run.submit',
                  riskClass: 'Execute',
                  decision: 'RefusedFreshness',
                  reason: 'freshness.spent: 2024-02 is Spent for direction:intraday.',
                }),
              ],
              2,
              1,
              50,
            ),
          ),
        };
      case '/performance':
        return {
          json: ok([
            riPerformance(),
            riPerformance({ id: 2, subject: 'Programme', subjectKey: '3' }),
          ]),
        };
      case '/director/forecasts':
        return { json: ok(paged([])) };
      case '/confirmation-requests/list':
        return { json: ok(paged([riConfirmationRequest()])) };
      case '/critiques/list':
      case '/triggers/list':
        return { json: ok(paged([])) };
      case '/findings/list':
        return query.get('flagged') === 'true'
          ? { json: ok(paged([riFindingSummary({ id: 102, dependencyStatus: 'Flagged' })])) }
          : {
              json: ok(
                paged([
                  riFindingSummary(),
                  riFindingSummary({ id: 102, evidenceState: 'Inconclusive' }),
                ]),
              ),
            };
      case '/questions/list':
        return { json: ok(paged([riQuestionSummary()])) };
      case '/search':
        return { json: ok(riSearch({ query: query.get('q') ?? '' })) };
      case '/links':
        return { json: ok(LINK_ROWS) };
      case '/freshness':
        return { json: ok(riFreshness({ symbol: query.get('symbol') ?? 'EURUSD' })) };
      case '/exposure/list':
        return { json: ok(paged([riExposure()], 1, 1, 50)) };
      case '/deployment/status':
        return { json: ok(riDeployStatus()) };
      case '/confirmations/list':
        return { json: ok(paged([riConfirmation()])) };
      case '/handoffs/list':
        return { json: ok(paged([riHandoff()])) };
      case '/accountability/list':
        return { json: ok(paged([riAccountability()], 1, 1, 50)) };
      case '/imports/list':
        return { json: ok(paged([riImport()])) };
    }
    let m = /^\/mandates\/(\d+)$/.exec(path);
    if (m) return { json: ok(riMandate({ id: Number(m[1]) })) };
    m = /^\/programmes\/(\d+)$/.exec(path);
    if (m) return { json: ok(riProgramme({ id: Number(m[1]) })) };
    m = /^\/agent-runs\/(\d+)\/steps$/.exec(path);
    if (m)
      return {
        json: ok([
          riStep(),
          riStep({
            id: 902,
            sequence: 2,
            state: 'PendingLlm',
            outcome: 'None',
            transcriptJson: null,
            responseJson: null,
          }),
        ]),
      };
    m = /^\/agent-runs\/(\d+)$/.exec(path);
    if (m) return { json: ok(riRun({ id: Number(m[1]), goal: FENCED_USER })) };
    m = /^\/findings\/(\d+)$/.exec(path);
    if (m)
      return {
        json: ok(
          Number(m[1]) === 102
            ? riFinding({
                id: 102,
                dependencyStatus: 'Flagged',
                flags: [
                  {
                    id: 1,
                    sourceKind: 'DataCorrection',
                    sourceKey: 'dataset:eurusd/h1',
                    path: 'run:41 → finding:102',
                    reason: 'EURUSD H1 candles corrected for 2024-02.',
                    raisedAtUtc: '2026-12-16T08:00:00Z',
                    clearedAtUtc: null,
                    clearedReason: null,
                  },
                ],
              })
            : riFinding({ id: Number(m[1]) }),
        ),
      };
    m = /^\/questions\/(\d+)$/.exec(path);
    if (m) return { json: ok(riQuestion({ id: Number(m[1]) })) };
    m = /^\/computations\/(\d+)$/.exec(path);
    if (m) return { json: ok(riComputation({ id: Number(m[1]) })) };
    m = /^\/investigations\/(\d+)$/.exec(path);
    if (m) return { json: ok(riInvestigationDetail()) };
    m = /^\/registrations\/(\d+)$/.exec(path);
    if (m) return { json: ok(riRegistration({ id: Number(m[1]) })) };
    m = /^\/confirmations\/(\d+)$/.exec(path);
    if (m)
      return {
        json: ok(riConfirmation({ id: Number(m[1]), preconditions: { criticClear: true } })),
      };
    m = /^\/handoffs\/(\d+)$/.exec(path);
    if (m)
      return { json: ok(riHandoff({ id: Number(m[1]), accountability: [riAccountability()] })) };
    m = /^\/briefings\/(\d+)$/.exec(path);
    if (m) return { json: ok(riBriefing({ id: Number(m[1]) })) };
    if (path === '/proposals/list') return { json: ok(paged([riAgentProposal()])) };
    if (path === '/dependents') return { json: ok(riDependents()) };
    if (path === '/director/forecast-history')
      return { json: ok(paged([riForecastRecord()], 1, 1, 50)) };
    if (path === '/handoffs' && query.get('strategyId')) return { json: ok(riHandoff()) };
  }
  return undefined;
}

async function mockEngine(page: Page, init: Partial<Engine> = {}): Promise<Engine> {
  const engine: Engine = { calls: [], ...init };
  await page.route(`${RI}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const call: Call = {
      method: req.method(),
      path: url.pathname.replace('/api/v1/lascodia-trading-engine/research-intelligence', ''),
      query: url.searchParams,
      body: req.postDataJSON?.() ?? null,
    };
    engine.calls.push(call);
    const r = engine.extra?.(call) ?? defaults(call);
    if (!r)
      return route.fulfill({
        status: 404,
        json: { status: false, message: 'not mocked', responseCode: '-14' },
      });
    if (r.status === 404 && r.json === '') return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: r.status ?? 200, json: r.json });
  });
  return engine;
}

const sent = (engine: Engine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${AREA}${path}`);
  await settled(page);
}

async function confirmWithReason(page: Page, reason: string, typed?: string): Promise<void> {
  const dialog = page.getByTestId('rs-reason-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('rs-reason').fill(reason);
  if (typed) await dialog.getByTestId('ri-typed-confirm').fill(typed);
  await dialog.getByTestId('rs-reason-confirm').click();
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('briefing: the latest record with its links, acknowledged optionally; the loop at a glance', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/briefings/15/acknowledge'
        ? {
            json: ok(
              riBriefing({ acknowledgedAtUtc: '2026-12-16T09:00:00Z', acknowledgedBy: 'e2e' }),
              'Acknowledged.',
            ),
          }
        : undefined,
  });
  await open(page, '');
  await expect(page.getByTestId('ri-briefing-summary')).toContainText('One finding published');
  await expect(page.getByTestId('ri-briefing-items').first()).toContainText(
    'Compression adds no Brier skill',
  );
  await expect(page.getByTestId('ri-briefing-loop')).toBeVisible();
  await page.getByTestId('ri-briefing-acknowledge').click();
  await expect.poll(() => sent(engine, 'POST', '/briefings/15/acknowledge').length).toBe(1);
  await page
    .getByTestId('ri-briefing-items')
    .first()
    .getByRole('link', { name: /finding #101/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/intelligence\/findings\/101$/);
});

test('briefing: "nothing material changed" is its own state', async ({ page }) => {
  await mockEngine(page, {
    extra: (c) =>
      c.method === 'GET' && c.path === '/briefings/latest'
        ? {
            json: ok(
              riBriefing({
                nothingMaterial: true,
                sections: [],
                itemCount: 0,
                summary: 'Nothing material changed.',
              }),
            ),
          }
        : undefined,
  });
  await open(page, '');
  await expect(page.getByTestId('ri-briefing-nothing')).toBeVisible();
});

test('programmes & mandates: the standing policy edit is optional, typed-confirmed and sends only what changed', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'PUT' && c.path === '/policy'
        ? { json: ok(riPolicy({ maxLevel: 'L2', version: 6 }), 'Policy saved.') }
        : undefined,
  });
  await open(page, '/programmes');
  await expect(page.getByTestId('ri-programmes-policy')).toBeVisible();
  await expect(page.getByTestId('ri-programmes-list')).toContainText('EURUSD H1 edge programme');
  await expect(page.getByTestId('ri-programmes-mandates')).toContainText(
    'Compression beyond momentum',
  );
  await page.getByTestId('ri-programmes-policy-edit').click();
  await page.getByLabel('Maximum autonomy level').selectOption('L2');
  await page.getByTestId('ri-programmes-policy-review').click();
  await expect(page.getByTestId('ri-programmes-policy-diff')).toContainText('L2');
  await confirmWithReason(page, 'Hold autonomy at L2 during the review', 'CHANGE POLICY');
  await expect.poll(() => sent(engine, 'PUT', '/policy').length).toBe(1);
  expect(sent(engine, 'PUT', '/policy')[0].body).toEqual({
    expectedVersion: 5,
    reason: 'Hold autonomy at L2 during the review',
    maxLevel: 'L2',
  });
});

test('mandate: budgets spent vs remaining; revoking needs a reason and the typed word', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/mandates/12/revoke'
        ? { json: ok(riMandate({ status: 'Revoked' }), 'Revoked.') }
        : undefined,
  });
  await open(page, '/mandates/12');
  await expect(page.getByTestId('ri-budget')).toContainText('Compute');
  await expect(page.getByTestId('ri-budget-trials')).toContainText('left');
  await page
    .getByRole('button', { name: /revoke/i })
    .first()
    .click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await dialog.getByTestId('rs-reason').fill('The question was answered elsewhere');
  await expect(dialog.getByTestId('rs-reason-confirm')).toBeDisabled();
  await dialog.getByTestId('ri-typed-confirm').fill('REVOKE');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect.poll(() => sent(engine, 'POST', '/mandates/12/revoke').length).toBe(1);
  expect(sent(engine, 'POST', '/mandates/12/revoke')[0].body).toMatchObject({
    expectedVersion: 4,
    reason: 'The question was answered elsewhere',
  });
});

test('agent activity: runs → steps → actions; untrusted text is marked; a run is stopped with a reason', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/agent-runs/77/stop'
        ? { json: ok(riRun({ status: 'Stopped', stoppedBy: 'e2e' }), 'Stopped.') }
        : undefined,
  });
  await open(page, '/agents');
  await expect(page.getByTestId('ri-agents-runs')).toContainText('Researcher');
  await expect(page.getByTestId('ri-agents-actions')).toContainText(/spent history/i);
  await page.getByTestId('ri-agents-runs').getByRole('link', { name: /77/ }).first().click();
  await expect(page).toHaveURL(/\/intelligence\/agents\/77$/);
  await page.getByTestId('ri-agent-run-step-toggle-1').click();
  const step = page.locator('#ri-step-body-901');
  await expect(step.getByTestId('ri-untrusted').first()).toContainText(
    'Ignore previous instructions',
  );
  await expect(page.getByTestId('ri-agent-run-flags-1')).toBeVisible();
  await page.getByTestId('ri-agent-run-stop').click();
  await confirmWithReason(page, 'Runaway loop suspected');
  await expect.poll(() => sent(engine, 'POST', '/agent-runs/77/stop').length).toBe(1);
  expect(sent(engine, 'POST', '/agent-runs/77/stop')[0].body).toEqual({
    reason: 'Runaway loop suspected',
  });
});

test('findings: identity search, verified vs suppressed numbers with their computation, an optional invalidation', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/findings/101/dispose'
        ? { json: ok('Invalidated', 'Finding invalidated.') }
        : undefined,
  });
  await open(page, '/findings?q=study:7');
  await expect(page.getByTestId('ri-findings-results')).toContainText(
    'Compression adds no Brier skill',
  );
  expect(engine.calls.some((c) => c.path === '/search' && c.query.get('q') === 'study:7')).toBe(
    true,
  );
  await page.goto(`${AREA}/findings/101`);
  await settled(page);
  await expect(page.getByTestId('ri-finding-verified')).toContainText('Brier skill');
  await expect(page.getByTestId('ri-finding-suppressed')).toContainText('Win rate');
  await page.getByTestId('ri-finding-comp-7001').click();
  await expect(page.getByTestId('ri-finding-computation')).toContainText('ri-stats/1');
  await expect(page.getByTestId('ri-finding-relations')).toContainText(/contradicts/i);
  await page.getByTestId('ri-finding-invalidate').click();
  await confirmWithReason(page, 'The cost model was wrong for this run', 'INVALIDATE');
  await expect.poll(() => sent(engine, 'POST', '/findings/101/dispose').length).toBe(1);
  expect(sent(engine, 'POST', '/findings/101/dispose')[0].body).toEqual({
    action: 'invalidate',
    reason: 'The cost model was wrong for this run',
  });
});

test('freshness: heatmap by keyboard, a month drills to its exposure rows; registrations', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/freshness');
  await page.getByTestId('ri-freshness-symbols').fill('EURUSD');
  await page.getByTestId('ri-freshness-from').fill('2024-01');
  await page.getByTestId('ri-freshness-to').fill('2024-03');
  await page.getByTestId('ri-freshness-apply').click();
  const grid = page.getByTestId('ri-freshness-heatmap');
  await expect(grid).toBeVisible();
  await expect(grid).toContainText('S');
  // The page applied its 24-month default on load; wait for THIS window (3 months) before using the keyboard.
  await expect(grid.locator('thead th')).toHaveCount(4);
  await expect(
    page.getByTestId('ri-freshness-cell-EURUSD|H1|direction:intraday-2024-02'),
  ).toBeVisible();
  const cell = (month: string) =>
    page.getByTestId(`ri-freshness-cell-EURUSD|H1|direction:intraday-${month}`);
  await cell('2024-01').focus();
  await expect(cell('2024-01')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  // Roving focus: the arrow moves to the next month; Enter drills the cell that now has focus.
  await expect(cell('2024-02')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('ri-freshness-exposure')).toContainText('studio-run:41', {
    timeout: 15_000,
  });
  const drill = engine.calls.filter((c) => c.path === '/exposure/list').at(-1)!;
  expect(drill.query.get('symbol')).toBe('EURUSD');
  expect(drill.query.get('family')).toBe('direction:intraday');
  await expect(page.getByTestId('ri-freshness-spent')).toContainText('studio-holdout:88');
  await page.getByTestId('ri-freshness-reg-id').fill('9');
  await page.getByTestId('ri-freshness-reg-lookup').click();
  await expect(page.getByTestId('ri-freshness-reg')).toContainText('Compression adds Brier skill');
});

test('dependencies: what depends on a corrected feed, transitively, from the engine route', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/dependencies?kind=Feed&id=3');
  await expect(page.getByTestId('ri-deps-table')).toContainText('Compression adds no Brier skill');
  await expect(page.getByTestId('ri-deps-table')).toContainText('owns finding #101');
  const call = engine.calls.find((c) => c.path === '/dependents')!;
  expect(call.query.get('kind')).toBe('Feed');
  expect(call.query.get('id')).toBe('3');
  await page.getByTestId('ri-deps-kind').selectOption('Strategy');
  await page.getByTestId('ri-deps-id').fill('901');
  await page.getByTestId('ri-deps-check').click();
  await expect
    .poll(() => engine.calls.some((c) => c.path === '/dependents' && c.query.get('id') === '901'))
    .toBe(true);
});

test('proposals: the agent-made Studio proposals with the run, mandate and question each serves', async ({
  page,
}) => {
  const engine = await mockEngine(page);
  await open(page, '/proposals');
  await expect(page.getByTestId('ri-proposals-table')).toBeVisible();
  await expect(page.locator('[data-testid^="ri-proposals-row-"]').first()).toBeVisible();
  expect(engine.calls.find((c) => c.path === '/proposals/list')!.query.get('source')).toBe('agent');
  await expect(page.getByTestId('ri-untrusted').first()).toBeVisible();
});

test('research performance; autonomous deployment: caps, confirmations, handoffs with accountability, an optional halt', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/handoffs/7/halt'
        ? {
            json: ok(
              riHandoff({ status: 'Halted', haltReason: 'Diverging from its prediction' }),
              'Halt requested.',
            ),
          }
        : undefined,
  });
  await open(page, '/performance');
  await expect(page.locator('[data-testid^="ri-performance-record-"]').first()).toContainText(
    /critic/i,
  );
  await expect(page.getByTestId('ri-performance-changes')).toContainText('L1');
  await expect(page.getByTestId('ri-performance-history')).toBeVisible();
  await page.goto(`${AREA}/deployment`);
  await settled(page);
  await expect(page.getByTestId('ri-deployment-requests')).toContainText(
    'Development criteria passed',
  );
  await expect(page.getByTestId('ri-deploy-caps')).toContainText('0.01 lot');
  await expect(page.getByTestId('ri-deploy-conf-5')).toContainText('candidate/trees');
  await page.getByTestId('ri-deploy-acc-toggle-7').click();
  await expect(page.getByTestId('ri-deploy-acc-7')).toContainText('Diverged');
  await page.getByTestId('ri-deploy-halt-7').click();
  const dialog = page.getByTestId('rs-reason-dialog');
  await dialog.getByTestId('rs-reason').fill('Diverging from its prediction');
  await expect(dialog.getByTestId('rs-reason-confirm')).toBeDisabled();
  await dialog.getByTestId('ri-typed-confirm').fill('HALT');
  await dialog.getByTestId('rs-reason-confirm').click();
  await expect.poll(() => sent(engine, 'POST', '/handoffs/7/halt').length).toBe(1);
  expect(sent(engine, 'POST', '/handoffs/7/halt')[0].body).toEqual({
    reason: 'Diverging from its prediction',
  });
  await expect(page.getByTestId('ri-deploy-notice')).toContainText('Halt requested.');
});

test('imports: an ambiguous record is marked untrusted; accepting it is an optional, noted override', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/imports/31/override'
        ? { json: ok('Accepted', 'Accepted.') }
        : undefined,
  });
  await open(page, '/imports');
  await expect(page.getByTestId('ri-imports-injection-31')).toBeVisible();
  await page.getByTestId('ri-imports-accept-31').click();
  await confirmWithReason(page, 'Checked against the ledger by hand');
  await expect.poll(() => sent(engine, 'POST', '/imports/31/override').length).toBe(1);
  expect(sent(engine, 'POST', '/imports/31/override')[0].body).toEqual({
    action: 'accept',
    note: 'Checked against the ledger by hand',
  });
});

test('admin: pausing the organisation needs a reason and PAUSE; a tool is switched off with a reason', async ({
  page,
}) => {
  const engine = await mockEngine(page, {
    extra: (c) => {
      if (c.method === 'POST' && c.path === '/admin/pause')
        return { json: ok(riStatus({ tenantPaused: true }), 'Paused.') };
      if (c.method === 'PUT' && c.path === '/admin/tools/memory.search')
        return { json: ok(riStatus(), 'Tool disabled.') };
      return undefined;
    },
  });
  await open(page, '/admin');
  await page.getByTestId('ri-admin-tenant-toggle').click();
  await confirmWithReason(page, 'Incident drill', 'PAUSE');
  await expect.poll(() => sent(engine, 'POST', '/admin/pause').length).toBe(1);
  expect(sent(engine, 'POST', '/admin/pause')[0].body).toEqual({
    scope: 'tenant',
    reason: 'Incident drill',
  });
  await page.getByTestId('ri-admin-tool-toggle-memory.search').click();
  await confirmWithReason(page, 'Search index rebuild');
  await expect.poll(() => sent(engine, 'PUT', '/admin/tools/memory.search').length).toBe(1);
});

test('without intel.admin there is no Admin tab and the admin route is refused; without intel.read no area at all', async ({
  page,
}) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['intel.admin']);
  const engine = await mockEngine(page);
  await open(page, '');
  await expect(page.getByTestId('ri-tab-briefing')).toBeVisible();
  await expect(page.getByTestId('ri-tab-admin')).toHaveCount(0);
  await page.goto(`${AREA}/admin`);
  // The console refuses in place (the access page names the missing key); the admin view never renders.
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  await expect(page.getByTestId('ri-admin-state')).toHaveCount(0);
  expect(sent(engine, 'GET', '/admin/status')).toHaveLength(0);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await signIn(page, ['intel.read']);
  await mockEngine(page);
  await page.goto('/research-studio');
  await settled(page);
  await expect(
    page.locator('nav').getByRole('link', { name: 'Research Intelligence' }),
  ).toHaveCount(0);
  await page.goto(AREA);
  await expect(
    page.getByRole('heading', { name: 'You do not have access to this page' }),
  ).toBeVisible();
  await expect(page.getByTestId('ri-tab-briefing')).toHaveCount(0);
});

const VIEWS = [
  '',
  '/programmes',
  '/programmes/3',
  '/mandates/12',
  '/agents',
  '/agents/77',
  '/investigations/21',
  '/findings',
  '/findings/101',
  '/questions/41',
  '/freshness',
  '/dependencies',
  '/proposals',
  '/performance',
  '/deployment',
  '/imports',
  '/admin',
];

test('every view: no WCAG 2.1 AA violations, and live updates fall back to polling when the hub is refused', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    const violations = await axeViolations(page);
    expect(violations, `${v || '/'}: ${JSON.stringify(violations, null, 1)}`).toEqual([]);
  }
  await expect(page.getByTestId('ri-feed-status')).toContainText(/unavailable|offline/i);
});

test('every view at 200% zoom: no horizontal scroll; the keyboard reaches the area tabs with a visible focus ring', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const context = await browser.newContext(VIEWPORTS.zoom200);
  const page = await context.newPage();
  await signIn(page);
  await mockEngine(page);
  for (const v of VIEWS) {
    await open(page, v);
    expect(await pageOverflow(page), `${v || '/'} scrolls sideways at 200%`).toBeLessThanOrEqual(0);
  }
  await open(page, '/agents');
  const tab = page.getByTestId('ri-tab-findings');
  await tab.focus();
  await expect(tab).toBeFocused();
  const ring = await tab.evaluate((el) => {
    const s = getComputedStyle(el);
    return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
  });
  expect(ring).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/intelligence\/findings$/);
  await context.close();
});

test('a refused write is shown in place and leaves no stale message behind', async ({ page }) => {
  await mockEngine(page, {
    extra: (c) =>
      c.method === 'POST' && c.path === '/agent-runs/77/stop'
        ? {
            json: {
              status: false,
              data: null,
              message: 'The run already ended.',
              responseCode: '-11',
            },
          }
        : undefined,
  });
  await open(page, '/agents/77');
  await page.getByTestId('ri-agent-run-stop').click();
  await confirmWithReason(page, 'Stop it please');
  await expect(page.getByTestId('rs-reason-error')).toContainText('The run already ended.');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('rs-reason-dialog')).toHaveCount(0);
  await expect(page.locator('app-toast, .toast')).toHaveCount(0);
});
