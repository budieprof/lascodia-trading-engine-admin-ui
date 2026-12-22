import type { Page, Route } from '@playwright/test';

/**
 * A mocked Research Studio engine for the studies-list screenshots: the exact engine DTO shapes
 * (`ResearchStudySummary`, `ResearchTrialCensus`, `SharedWithMe`, notebooks), a realistic organisation's worth of rows.
 * Only GETs and the read-POST `studies/list` are answered; any other write is refused here (never forwarded).
 */
const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ status: true, data, message: 'Successful', responseCode: '00' });

const PEOPLE = ['Ada Okafor', 'Tomas Reyes', 'Mei Lin', 'Grace Hopper', 'Ola Ade'];
const MARKETS: [string, string][] = [
  ['EURUSD', 'H1'],
  ['GBPUSD', 'H4'],
  ['XAUUSD', 'M15'],
  ['USDJPY', 'H1'],
  ['EURUSD', 'M30'],
  ['AUDUSD', 'D1'],
];
const NAMES = [
  'Compression beyond momentum',
  'London open breakout — volatility filter',
  'Gold mean reversion after CPI',
  'Carry with momentum confirmation',
  'Session-overlap liquidity sweep',
  'Weekly range expansion',
  'Asian range fade',
  'Order-flow imbalance (DOM)',
  'Regime switch: ADX vs Hurst',
  'News-drift continuation',
  'Calendar anomaly: month-end USD',
  'Spread-aware scalping target',
];

function counts(i: number) {
  const development = 2 + (i % 5);
  const finalEvaluation = i % 4 === 0 ? 1 : 0;
  const reproduction = i % 3 === 0 ? 1 : 0;
  const queued = i === 1 ? 1 : 0;
  const running = i === 2 || i === 5 ? 1 : 0;
  const failed = i % 4 === 3 ? 1 : 0;
  const total = development + finalEvaluation + reproduction;
  const completed = total - queued - running - failed;
  return {
    development,
    finalEvaluation,
    reproduction,
    queued,
    running,
    completed,
    failed,
    cancelled: 0,
  };
}

export function studies() {
  return NAMES.map((name, i) => {
    const c = counts(i);
    const runCount =
      c.development + c.finalEvaluation + c.reproduction;
    const [symbol, timeframe] = MARKETS[i % MARKETS.length];
    const last = c.running ? 'Running' : c.queued ? 'Queued' : c.failed ? 'Failed' : 'Completed';
    return {
      id: 7 + i,
      name,
      description: i % 3 === 0 ? 'Does this feature add information beyond momentum?' : null,
      symbol,
      timeframe,
      latestRevisionNumber: 1 + ((i * 3) % 7),
      isArchived: i === 10,
      createdBy: PEOPLE[i % PEOPLE.length],
      createdAtUtc: `2026-1${i % 2}-0${1 + (i % 9)}T09:00:00Z`,
      updatedAtUtc: `2026-12-${String(21 - i).padStart(2, '0')}T${String(8 + i).padStart(2, '0')}:15:00Z`,
      runCount,
      runCounts: c,
      trialCount: runCount * 4 + i,
      lastRunStatus: last,
      lastRunQueuedAtUtc: `2026-12-${String(21 - i).padStart(2, '0')}T07:00:00Z`,
      visibility: i % 4 === 1 ? 'Private' : 'Organisation',
      ownerAdminUserId: 1 + (i % 5),
      ownerDisplayName: PEOPLE[i % PEOPLE.length],
      quarantineId: i === 6 ? 3 : null,
      quarantineReason: i === 6 ? 'Licensed DOM data used beyond its research grant' : null,
      openQuarantineCount: i === 6 ? 1 : i === 8 ? 2 : 0,
      quarantineStatus: i === 6 ? 'Quarantined' : i === 8 ? 'PartiallyQuarantined' : 'Clear',
    };
  });
}

export const CENSUS = {
  studioTrials: 412,
  studioSearchVariants: 1280,
  importedTrials: 3150,
  families: 23,
  note: 'Every candidate ever run counts toward N: a multiple-testing claim must be judged against all 3,562 trials, not the ones that worked.',
  ledgers: [
    {
      id: 1,
      name: 'EURUSD H1 sweep 2026-11',
      description: 'Pre-Studio grid search exported from the notebook',
      format: 'trials-csv/1',
      rowCount: 2400,
      contentHash: 'sha256:9f2c…a1',
      importedBy: 'Mei Lin',
      importedAtUtc: '2026-11-28T14:02:00Z',
      families: [
        { family: 'momentum', trials: 1200, bestTStat: 2.41 },
        { family: 'compression', trials: 800, bestTStat: 1.93 },
        { family: 'carry', trials: 300, bestTStat: null },
        { family: 'calendar', trials: 100, bestTStat: 0.88 },
      ],
    },
    {
      id: 2,
      name: 'Gold CPI drift',
      description: null,
      format: 'trials-csv/1',
      rowCount: 750,
      contentHash: 'sha256:11ab…07',
      importedBy: 'Tomas Reyes',
      importedAtUtc: '2026-12-09T10:40:00Z',
      families: [{ family: 'news-drift', trials: 750, bestTStat: 3.02 }],
    },
  ],
};

export const SHARED = [
  {
    studyId: 31,
    studyName: 'Cross-asset risk-off signal',
    scope: 'Study',
    subjectId: null,
    rights: ['results', 'predictions'],
    grantedBy: 'Grace Hopper',
    grantedAtUtc: '2026-12-02T10:00:00Z',
    expiresAtUtc: '2027-01-31T00:00:00Z',
  },
  {
    studyId: 44,
    studyName: 'JPY carry unwind',
    scope: 'Run',
    subjectId: 912,
    rights: [],
    grantedBy: 'Ola Ade',
    grantedAtUtc: '2026-12-11T16:20:00Z',
    expiresAtUtc: null,
  },
];

export async function mockStudioList(page: Page): Promise<void> {
  const rows = studies();
  await page.route(`${ENGINE}/**`, async (route: Route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(
      '/api/v1/lascodia-trading-engine/research-studio',
      '',
    );
    const json = (d: unknown) => route.fulfill({ json: d });
    if (path === '/studies/list') {
      const body = (req.postDataJSON?.() ?? {}) as { filter?: { includeArchived?: boolean } };
      const data = body.filter?.includeArchived ? rows : rows.filter((r) => !r.isArchived);
      return json(
        ok({
          pager: {
            totalItemCount: data.length,
            currentPage: 1,
            itemCountPerPage: 20,
            pageNo: 1,
            pageSize: 20,
            filter: null,
          },
          data,
        }),
      );
    }
    if (req.method() !== 'GET')
      return route.fulfill({ status: 403, json: { status: false, message: 'blocked in ux-shots' } });
    if (path === '/census') return json(ok(CENSUS));
    if (path === '/shared-with-me') return json(ok(SHARED));
    if (path === '/notebooks')
      return json(
        ok([
          {
            id: 5,
            researchStudyId: 7,
            status: 'Running',
            requestedBy: 'E2E Operator',
            image: 'lascodia/research-notebook:2026.12',
            cpuLimit: 2,
            memoryMb: 4096,
            requestedAtUtc: '2026-12-22T12:00:00Z',
            expiresAtUtc: '2026-12-22T20:00:00Z',
            startedAtUtc: '2026-12-22T12:01:10Z',
            endedAtUtc: null,
            stopReason: null,
            url: null,
          },
        ]),
      );
    if (path === '/notebooks/quota')
      return json(
        ok({
          activeSessions: 1,
          maxSessions: 3,
          maxActiveSessions: 3,
          sessions: [
            {
              id: 5,
              status: 'Running',
              expiresAtUtc: '2026-12-22T20:00:00Z',
              mine: true,
              ownerDisplayName: 'E2E Operator',
              studyId: 7,
            },
          ],
          full: false,
          fullReason: null,
          cpuMinutesThisMonth: 412,
          cpuMinutesPerMonth: 6000,
          storageBytes: 734_003_200,
          storageLimitBytes: 5_368_709_120,
          notebooksAllowedByPolicy: true,
        }),
      );
    return route.fulfill({
      status: 404,
      json: { status: false, data: null, message: 'not mocked', responseCode: '-14' },
    });
  });
}
