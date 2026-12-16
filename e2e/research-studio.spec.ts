import { type Page, type Request, type Route, expect, test } from '@playwright/test';

import { signIn } from './support/console-session';

/**
 * Research Studio console (W7) end to end, against a mocked engine: every `/research-studio/*` call is answered
 * here (route interception), nothing reaches a real engine. Covers the visual ⇄ source editor over one document
 * (T02), undo, save conflicts between two editors, draft recovery, preview sequencing and cancellation, the bar
 * inspector, metric populations, the preflight → run path with its plan digest, the audit history, the entry point
 * from Symbolic Features, keyboard-only operation and 200% zoom.
 */

const ENGINE = 'http://localhost:5081/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T, message = 'Successful') => ({
  status: true,
  data,
  message,
  responseCode: '00',
});

const STUDY_JSON = `{
  // hand-written: this comment must survive visual edits
  "schemaVersion": 1,
  "name": "Compression beyond momentum",
  "dataset": { "symbol": "EURUSD", "timeframe": "H1", "fromUtc": "2017-01-01T00:00:00Z", "toExclusiveUtc": "2025-01-01T00:00:00Z", "warmupBars": 250 },
  "features": { "sets": { "control": ["momentum"], "candidate": ["momentum", "compression"] } },
  "target": { "type": "longBarrierFirst", "profitAtr": 2.00, "stopAtr": 1, "horizonBars": 24 },
  "learners": [ { "id": "linear", "type": "BaggedLogistic" }, { "id": "trees", "type": "Gbm", "rounds": 150 } ],
  "validation": { "holdoutFromUtc": "2024-01-01T00:00:00Z" },
  "evaluation": { "decisionThreshold": 0.6, "maxTrials": 4 },
  "experimentalCalendar": { "session": "london" }
}`;
const SOURCE =
  '//@version=6\nindicator("features")\nplot(ta.mom(close, 10), "momentum")\nplot(ta.atr(14) / close, "compression")';

const FOLDS = [0, 1, 2].map((k) => ({
  index: k,
  fitStartUtc: `${2017 + k}-01-01T00:00:00Z`,
  calibrationStartUtc: `${2019 + k}-07-01T00:00:00Z`,
  testStartUtc: `${2020 + k}-01-01T00:00:00Z`,
  testEndUtc: `${2020 + k}-07-01T00:00:00Z`,
}));
const STAGES = {
  dataset: 'd',
  features: 'f',
  target: 't',
  validation: 'v',
  learners: 'l',
  evaluation: 'e',
};
const PLAN = {
  folds: FOLDS,
  candidates: 4,
  outerFits: 12,
  baselineFits: 3,
  calibrationFits: 12,
  developmentCutoffUtc: '2024-01-01T00:00:00Z',
  loadFromUtc: '2016-12-01T00:00:00Z',
  stages: STAGES,
};

function preview(sequence: number, draftVersion: number, n = 120) {
  const t0 = Date.parse('2020-03-02T00:00:00Z');
  const times = Array.from({ length: n }, (_, i) => new Date(t0 + i * 3_600_000).toISOString());
  const close = times.map((_, i) => 1.1 + Math.sin(i / 6) * 0.004);
  return ok({
    draftVersion,
    sequence,
    valid: true,
    diagnostics: [],
    dataset: {
      symbol: 'EURUSD',
      timeframe: 'H1',
      warmupBarsLoaded: 250,
      decisionBars: n,
      firstBarUtc: times[0],
      lastBarUtc: times[n - 1],
      developmentCutoffUtc: '2024-01-01T00:00:00Z',
      gaps: 0,
      weekendGaps: 0,
      contentHash: 'abc',
    },
    times,
    open: close.map((c) => c - 0.0002),
    high: close.map((c) => c + 0.0012),
    low: close.map((c) => c - 0.0011),
    close,
    features: {
      momentum: close.map((c, i) => (i < 3 ? null : c - 1.1)),
      compression: close.map(() => 0.001),
    },
    outcomes: times.map((_, i) =>
      i < 14 ? 'NoAtr' : i > n - 25 ? 'Censored' : i % 3 === 0 ? 'Profit' : 'Stop',
    ),
    netR: times.map((_, i) => (i < 14 || i > n - 25 ? null : i % 3 === 0 ? 2 : -1)),
    coverage: [
      {
        output: 'momentum',
        present: n - 3,
        missing: 3,
        mean: 0,
        std: 0.003,
        min: -0.004,
        max: 0.004,
      },
    ],
    labels: {
      outcomes: { Profit: 30, Stop: 52, NoAtr: 14, Censored: 24 },
      labelled: 82,
      eventRate: 0.366,
      meanNetR: 0.1,
    },
    truncated: false,
    note: 'Development data only.',
  });
}

const TRIAL = {
  id: 501,
  researchStudyRunId: 41,
  revisionNumber: 2,
  key: 'candidate/trees',
  featureSet: 'candidate',
  learnerId: 'trees',
  learnerType: 'Gbm',
  trialKey: 'tk1',
  reused: false,
  pooledBrier: 0.21,
  pooledBrierSkill: 0.03,
  testRows: 4,
  createdAtUtc: '2026-12-15T10:00:00Z',
  metrics: {
    columns: ['momentum', 'compression'],
    folds: FOLDS.map((w) => ({
      window: w,
      fitRows: 100,
      calibrationRows: 40,
      testRows: 4,
      exclusions: {
        fitPurged: 24,
        calibrationPurged: 24,
        calibrationEmbargoed: 24,
        testEmbargoed: 24,
        unlabelled: 3,
      },
      latestFitResolutionUtc: null,
      latestCalibrationResolutionUtc: null,
      trainingEventRate: 0.36,
      calibrator: { a: 1, b: 0, identity: false, reason: null },
      rawMetrics: {
        n: 4,
        positives: 2,
        baseRate: 0.5,
        brier: 0.21,
        logLoss: 0.6,
        auc: 0.6,
        baselineBrier: 0.25,
        brierSkill: 0.16,
      },
      calibratedMetrics: {
        n: 4,
        positives: 2,
        baseRate: 0.5,
        brier: 0.21,
        logLoss: 0.6,
        auc: 0.6,
        baselineBrier: 0.25,
        brierSkill: 0.16,
      },
      fitKey: 'fk',
    })),
    pooled: {
      n: 12,
      positives: 6,
      baseRate: 0.5,
      brier: 0.21,
      logLoss: 0.6,
      auc: 0.6,
      baselineBrier: 0.25,
      brierSkill: 0.16,
    },
    calibration: [{ lower: 0, upper: 0.5, n: 6, meanPredicted: 0.3, observedRate: 0.33 }],
    replay: {
      threshold: 0.6,
      model: {
        policy: 'model',
        opportunities: 12,
        trades: 5,
        wins: 3,
        netR: 2,
        netRPerTrade: 0.4,
        netRPerOpportunity: 0.17,
        maxDrawdownR: 1,
        acceptanceRate: 5 / 12,
      },
      takeAll: {
        policy: 'takeAll',
        opportunities: 12,
        trades: 12,
        wins: 6,
        netR: 1,
        netRPerTrade: 0.08,
        netRPerOpportunity: 0.08,
        maxDrawdownR: 3,
        acceptanceRate: 1,
      },
      idle: {
        policy: 'idle',
        opportunities: 12,
        trades: 0,
        wins: 0,
        netR: 0,
        netRPerTrade: 0,
        netRPerOpportunity: 0,
        maxDrawdownR: 0,
        acceptanceRate: 0,
      },
      randomMatched: { draws: 100, meanNetR: 0.4, p05NetR: -2, p95NetR: 2, shareAtLeastModel: 0.2 },
      gainVsTakeAll: 1,
      gainVsRandomMean: 1.6,
      gainVsIdle: 2,
      changedDecisionIndexes: [],
    },
  },
};

const RUN = {
  id: 41,
  researchStudyId: 7,
  researchStudyRevisionId: 902,
  revisionNumber: 2,
  kind: 'Development',
  researchHoldoutEvaluationId: null,
  status: 'Completed',
  stage: 'done',
  progressDone: 12,
  progressTotal: 12,
  progressMessage: null,
  queuedBy: 'e2e',
  queuedAtUtc: '2026-12-15T09:00:00Z',
  startedAtUtc: '2026-12-15T09:00:05Z',
  completedAtUtc: '2026-12-15T09:10:00Z',
  cancelRequestedAtUtc: null,
  attempt: 1,
  errorCode: null,
  errorMessage: null,
  fitsExecuted: 12,
  fitsReused: 0,
  summary: null,
  trials: [TRIAL],
};

interface Engine {
  draftVersion: number;
  savedDraft: { studyJson: string; featureSource: string; name: string };
  /** Answer the next save with a stale-token refusal (another editor saved version `n`). */
  staleOnce: number | null;
  calls: { method: string; path: string; body: unknown }[];
  previewDelayMs: (seq: number) => number;
  /**
   * W11: answers for the W3–W10 routes a test needs (checked before the W7 routes). Return undefined to fall through.
   * `status`/`headers` let a test send e.g. the retryable `-429` with `Retry-After`.
   */
  extra?: (r: { path: string; method: string; body: unknown; url: URL }) =>
    | {
        json?: unknown;
        status?: number;
        headers?: Record<string, string>;
        body?: string;
        contentType?: string;
      }
    | undefined;
  /** Overrides of `GET studies/7` (W8 access / visibility / quarantine). */
  studyPatch?: Record<string, unknown>;
}

async function mockStudio(page: Page, init: Partial<Engine> = {}): Promise<Engine> {
  const engine: Engine = {
    draftVersion: 3,
    savedDraft: {
      studyJson: STUDY_JSON,
      featureSource: SOURCE,
      name: 'Compression beyond momentum',
    },
    staleOnce: null,
    calls: [],
    previewDelayMs: () => 0,
    ...init,
  };
  await page.route(`${ENGINE}/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1/lascodia-trading-engine/research-studio', '');
    const body = req.postDataJSON?.() ?? null;
    engine.calls.push({ method: req.method(), path, body });
    const json = (data: unknown) => route.fulfill({ json: data });
    const extra = engine.extra?.({ path, method: req.method(), body, url });
    if (extra)
      return route.fulfill({
        status: extra.status ?? 200,
        headers: extra.headers,
        ...(extra.body !== undefined
          ? { body: extra.body, contentType: extra.contentType ?? 'application/octet-stream' }
          : { json: extra.json }),
      });

    if (path === '/capabilities')
      return json(
        ok({
          schemaVersion: 1,
          learners: [
            {
              type: 'Logistic',
              description: 'L2 logistic',
              parameters: [
                { name: 'l2', type: 'number', default: 1, min: 0, max: 1e6, description: 'L2' },
              ],
            },
            {
              type: 'BaggedLogistic',
              description: 'Bagged',
              parameters: [
                { name: 'l2', type: 'number', default: 1, min: 0, max: 1e6, description: 'L2' },
                {
                  name: 'bags',
                  type: 'integer',
                  default: 10,
                  min: 2,
                  max: 100,
                  description: 'Bags',
                },
              ],
            },
            {
              type: 'Gbm',
              description: 'Trees',
              parameters: [
                {
                  name: 'rounds',
                  type: 'integer',
                  default: 150,
                  min: 1,
                  max: 2000,
                  description: 'Rounds',
                },
                {
                  name: 'maxDepth',
                  type: 'integer',
                  default: 4,
                  min: 1,
                  max: 8,
                  description: 'Depth',
                },
              ],
            },
          ],
          timeframes: ['M15', 'H1', 'H4', 'D1'],
          targetTypes: ['longBarrierFirst', 'shortBarrierFirst'],
          templateStudyJson: STUDY_JSON,
          templateFeatureSource: SOURCE,
          maxPreviewBars: 5000,
          maxRunBars: 200000,
          maxActiveRunsPerTenant: 2,
          runWorkerEnabled: true,
          notes: ['Runs are private.'],
        }),
      );
    if (path === '/studies/list')
      return json(
        ok({
          pager: {
            totalItemCount: 1,
            currentPage: 1,
            itemCountPerPage: 20,
            pageNo: 1,
            pageSize: 20,
            filter: null,
          },
          data: [
            {
              id: 7,
              name: 'Compression beyond momentum',
              description: null,
              symbol: 'EURUSD',
              timeframe: 'H1',
              latestRevisionNumber: 2,
              isArchived: false,
              createdBy: 'e2e',
              createdAtUtc: '2026-12-01T00:00:00Z',
              updatedAtUtc: '2026-12-15T00:00:00Z',
              runCount: 1,
              trialCount: 1,
              lastRunStatus: 'Completed',
              lastRunQueuedAtUtc: null,
            },
          ],
        }),
      );
    if (path === '/census')
      return json(
        ok({
          studioTrials: 1,
          studioSearchVariants: 0,
          importedTrials: 0,
          families: 0,
          ledgers: [],
          note: 'n',
        }),
      );
    if (path === '/notebooks') return json(ok([]));
    if (path === '/studies' && req.method() === 'POST') return json(ok(99, 'Study created'));
    if (path === '/studies/7' && req.method() === 'GET')
      return json(
        ok({
          id: 7,
          name: engine.savedDraft.name,
          description: 'Does compression add information?',
          draftStudyJson: engine.savedDraft.studyJson,
          draftFeatureSource: engine.savedDraft.featureSource,
          draftVersion: engine.draftVersion,
          latestRevisionNumber: 2,
          forkedFromStudyId: null,
          forkedFromRevisionId: null,
          isArchived: false,
          createdBy: 'e2e',
          createdAtUtc: '2026-12-01T00:00:00Z',
          updatedAtUtc: '2026-12-15T00:00:00Z',
          revisions: [
            {
              id: 902,
              revisionNumber: 2,
              parentRevisionId: 901,
              contentHash: 'aaaaaaaaaaaa',
              note: 'horizon 24',
              createdBy: 'e2e',
              createdAtUtc: '2026-12-15T08:00:00Z',
            },
            {
              id: 901,
              revisionNumber: 1,
              parentRevisionId: null,
              contentHash: 'bbbbbbbbbbbb',
              note: null,
              createdBy: 'e2e',
              createdAtUtc: '2026-12-10T08:00:00Z',
            },
          ],
          trialCount: 1,
          ...engine.studyPatch,
        }),
      );
    if (path === '/studies/7/draft' && req.method() === 'PUT') {
      const b = body as {
        draftVersion: number;
        studyJson: string;
        featureSource: string;
        name: string;
      };
      if (engine.staleOnce != null) {
        engine.draftVersion = engine.staleOnce;
        engine.savedDraft = {
          ...engine.savedDraft,
          featureSource: `${SOURCE}\n// saved in the other tab`,
        };
        engine.staleOnce = null;
        return json({
          status: false,
          data: engine.draftVersion,
          message: `The draft changed since you opened it (you have version ${b.draftVersion}, the saved draft is version ${engine.draftVersion}). Reload to compare; nothing was overwritten.`,
          responseCode: '-11',
        });
      }
      if (b.draftVersion !== engine.draftVersion)
        return json({
          status: false,
          data: engine.draftVersion,
          message: 'The draft changed since you opened it.',
          responseCode: '-11',
        });
      engine.draftVersion++;
      engine.savedDraft = { studyJson: b.studyJson, featureSource: b.featureSource, name: b.name };
      return json(ok(engine.draftVersion, 'Draft saved'));
    }
    if (path === '/studies/7/validate')
      return json(
        ok({
          valid: true,
          diagnostics: [],
          featureOutputs: ['momentum', 'compression'],
          plan: PLAN,
          invalidation: { changedStages: [], recompute: [], requiresFits: false },
          compareToRevisionNumber: 2,
          reusableCandidates: [],
        }),
      );
    if (path === '/studies/7/preview') {
      const b = body as { sequence: number; draftVersion: number };
      const delay = engine.previewDelayMs(b.sequence);
      if (delay) await new Promise((r) => setTimeout(r, delay));
      return json(preview(b.sequence, b.draftVersion)).catch(() => undefined);
    }
    if (path === '/studies/7/runs' && req.method() === 'GET') return json(ok([RUN]));
    if (path === '/studies/7/runs' && req.method() === 'POST')
      return json(ok(42, 'Run queued: 4 candidates × 3 folds'));
    if (path === '/studies/7/trials') return json(ok([TRIAL]));
    if (path === '/studies/7/holdouts') return json(ok([]));
    if (path === '/studies/7/releases') return json(ok([]));
    if (path === '/runs/41' || path === '/runs/42')
      return json(ok({ ...RUN, id: Number(path.split('/')[2]) }));
    if (path.startsWith('/runs/41/events') || path.startsWith('/runs/42/events'))
      return json(
        ok({
          events: [
            {
              id: 10,
              studyId: 7,
              kind: 'run.started',
              subjectType: 'run',
              subjectId: 41,
              actor: 'worker',
              atUtc: '2026-12-15T09:00:05Z',
              summary: 'Run 41 started (attempt 1)',
              details: { attempt: 1 },
            },
          ],
          nextAfter: 10,
          more: false,
        }),
      );
    if (path === '/trials/501/predictions')
      return json(
        ok({
          trialId: 501,
          key: TRIAL.key,
          total: 2,
          rows: [
            {
              decisionIndex: 30,
              decisionTimeUtc: new Date(
                Date.parse('2020-03-02T00:00:00Z') + 31 * 3_600_000,
              ).toISOString(),
              fold: 0,
              raw: 0.7,
              calibrated: 0.71,
              label: 1,
              netR: 2,
              resolveIndex: 33,
              outcome: 'Profit',
            },
            {
              decisionIndex: 31,
              decisionTimeUtc: new Date(
                Date.parse('2020-03-02T00:00:00Z') + 32 * 3_600_000,
              ).toISOString(),
              fold: 0,
              raw: 0.2,
              calibrated: 0.22,
              label: 0,
              netR: -1,
              resolveIndex: 33,
              outcome: 'Stop',
            },
          ],
        }),
      );
    if (path === '/revisions/902' || path === '/revisions/901')
      return json(
        ok({
          id: Number(path.split('/')[2]),
          researchStudyId: 7,
          revisionNumber: path.endsWith('902') ? 2 : 1,
          parentRevisionId: null,
          studyJson: STUDY_JSON.replace('"horizonBars": 24', '"horizonBars": 12'),
          featureSource: SOURCE,
          contentHash: 'aaaa',
          stages: STAGES,
          note: null,
          createdBy: 'e2e',
          createdAtUtc: '2026-12-15T08:00:00Z',
        }),
      );
    if (path === '/studies/7/revisions' && req.method() === 'POST')
      return json(ok(903, 'Revision 3 frozen'));
    if (path === '/studies/7/revisions/903/preflight')
      return json(
        ok(
          {
            revisionId: 903,
            revisionNumber: 3,
            plan: PLAN,
            data: [
              {
                symbol: 'EURUSD',
                timeframe: 'H1',
                barsAvailable: 40000,
                firstBarUtc: '2016-12-01T00:00:00Z',
                lastBarUtc: '2023-12-29T23:00:00Z',
                enough: true,
              },
            ],
            holdoutReserved: false,
            holdoutSpent: false,
            activeRunsInOrganisation: 0,
            maxActiveRuns: 2,
            estimatedSecondsPerFit: 2,
            estimatedSeconds: 24,
            refusals: [],
            planDigest: `${Date.now() * 10_000 + 621_355_968_000_000_000 + 9_000_000_000}.deadbeefcafe`,
            expiresAtUtc: new Date(Date.now() + 15 * 60_000).toISOString(),
          },
          'Ready to run',
        ),
      );
    if (path.startsWith('/studies/7/events'))
      return json(
        ok({
          events: [
            {
              id: 1,
              studyId: 7,
              kind: 'study.created',
              subjectType: 'study',
              subjectId: 7,
              actor: 'Ana (u1)',
              atUtc: '2026-12-01T00:00:00Z',
              summary: 'Study created',
              details: null,
            },
            {
              id: 2,
              studyId: 7,
              kind: 'revision.frozen',
              subjectType: 'study',
              subjectId: 7,
              actor: 'Ana (u1)',
              atUtc: '2026-12-15T08:00:00Z',
              summary: 'Revision 2 frozen',
              details: { note: 'horizon 24' },
            },
            {
              id: 3,
              studyId: 7,
              kind: 'run.completed',
              subjectType: 'run',
              subjectId: 41,
              actor: 'worker',
              atUtc: '2026-12-15T09:10:00Z',
              summary: 'Run 41 completed',
              details: null,
            },
          ].filter((e) => e.id > Number(url.searchParams.get('after') ?? 0)),
          nextAfter: 3,
          more: false,
        }),
      );
    return route.fulfill({
      status: 404,
      json: { status: false, message: `unmocked ${req.method()} ${path}` },
    });
  });
  return engine;
}

async function openStudy(page: Page, tab?: string): Promise<void> {
  await page.goto(`/research-studio/7${tab ? `?tab=${tab}` : ''}`);
  await expect(page.getByRole('tablist', { name: 'Study workspace' })).toBeVisible({
    timeout: 20_000,
  });
}

test.beforeEach(async ({ page, baseURL }) => {
  const local = new URL(baseURL!);
  if (!['localhost', '127.0.0.1'].includes(local.hostname)) throw new Error('Local UI required');
  await signIn(page);
  page.on('dialog', (d) => void d.accept());
});

test('visual editor writes the shared document: comments and unknown nodes survive, undo restores (T02)', async ({
  page,
}) => {
  await mockStudio(page);
  await openStudy(page, 'study');
  await page.getByRole('radio', { name: 'Visual' }).click();
  const horizon = page.getByLabel('Horizon (bars)', { exact: true });
  await expect(horizon).toHaveValue('24');
  await horizon.fill('48');
  await horizon.press('Tab');
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  // The unknown node is listed as source-only, verbatim.
  await expect(page.getByText('"experimentalCalendar": { "session": "london" }')).toBeVisible();
  // Source view: the edit is there, every other byte is not touched.
  await page.getByRole('radio', { name: 'Source' }).click();
  const doc = page.locator('#study-json');
  await expect(doc).toHaveValue(/"horizonBars": 48/);
  await expect(doc).toHaveValue(/\/\/ hand-written: this comment must survive visual edits/);
  await expect(doc).toHaveValue(/"profitAtr": 2\.00/);
  await expect(doc).toHaveValue(/"experimentalCalendar": \{ "session": "london" \}/);
  // Back to visual: the plan reads the edited value.
  await page.getByRole('radio', { name: 'Visual' }).click();
  await expect(page.getByLabel('Horizon (bars)', { exact: true })).toHaveValue('48');
  // Undo (button) returns to the saved draft.
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(page.getByLabel('Horizon (bars)', { exact: true })).toHaveValue('24');
  await expect(page.getByText('Draft v3 saved')).toBeVisible();
});

test('a stale save shows both versions and the chosen one is saved against the version just compared', async ({
  page,
}) => {
  const engine = await mockStudio(page, { staleOnce: 5 });
  await openStudy(page, 'study');
  await page.getByRole('radio', { name: 'Visual' }).click();
  await page.getByLabel('Seed', { exact: true }).fill('7');
  await page.getByLabel('Seed', { exact: true }).press('Tab');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Two versions of this draft' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Nothing was overwritten');
  await expect(panel).toContainText('merge cleanly');
  await panel.getByRole('button', { name: 'Use the merge (both edits)' }).click();
  await expect(page.getByText('Draft v6 saved')).toBeVisible();
  const puts = engine.calls.filter((c) => c.method === 'PUT');
  const last = puts[puts.length - 1].body as {
    draftVersion: number;
    studyJson: string;
    featureSource: string;
  };
  expect(last.draftVersion).toBe(5);
  expect(last.studyJson).toContain('"seed": 7');
  expect(last.featureSource).toContain('// saved in the other tab');
});

test('unsaved edits are recovered after a reload, without any stale preview', async ({ page }) => {
  await mockStudio(page);
  await openStudy(page, 'study');
  await page.getByRole('radio', { name: 'Visual' }).click();
  await page.getByLabel('Warm-up bars', { exact: true }).fill('300');
  await page.getByLabel('Warm-up bars', { exact: true }).press('Tab');
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.waitForTimeout(700); // the recovery copy is written after a short debounce
  await page.reload();
  const offer = page.getByRole('alert', { name: 'Unsaved edits found' });
  await expect(offer).toBeVisible({ timeout: 20_000 });
  await offer.getByRole('button', { name: 'Restore' }).click();
  await page.getByRole('tab', { name: 'Study' }).click();
  await page.getByRole('radio', { name: 'Visual' }).click();
  await expect(page.getByLabel('Warm-up bars', { exact: true })).toHaveValue('300');
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('tab', { name: 'Features' }).click();
  await expect(page.getByText('No preview yet')).toBeVisible();
});

test('previews carry draft version and sequence; an obsolete preview is aborted and never shown', async ({
  page,
}) => {
  let previews = 0;
  // The first preview request answers slowly (it will be obsolete); later ones at once.
  const engine = await mockStudio(page, { previewDelayMs: () => (++previews === 1 ? 4000 : 0) });
  const aborted: Request[] = [];
  page.on('requestfailed', (r) => {
    if (r.url().endsWith('/preview')) aborted.push(r);
  });
  await openStudy(page, 'features');
  await page.getByRole('button', { name: 'Preview features & target' }).click();
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
  await expect(cancel).toBeVisible();
  await cancel.dispatchEvent('click');
  await page.getByRole('button', { name: /Preview features & target|Refresh preview/ }).click();
  await expect(page.getByRole('status').filter({ hasText: /^\s*Current/ })).toBeVisible({
    timeout: 10_000,
  });
  const bodies = engine.calls
    .filter((c) => c.path.endsWith('/preview'))
    .map((c) => c.body as { sequence: number; draftVersion: number });
  expect(bodies).toHaveLength(2);
  expect(bodies[1].sequence).toBeGreaterThan(bodies[0].sequence);
  expect(bodies.every((b) => b.draftVersion === 3)).toBe(true);
  expect(aborted.length).toBeGreaterThanOrEqual(1);
});

test('bar inspector: a bar from the table, keyboard stepping, prediction vs negative prediction, feature definition link', async ({
  page,
}) => {
  await mockStudio(page);
  await openStudy(page, 'results');
  await expect(page.getByRole('button', { name: 'candidate/trees', exact: true })).toBeVisible();
  // Prediction → its bar (linked tabs).
  await page.getByRole('button', { name: 'Inspect bar' }).first().click();
  const insp = page.getByRole('region', { name: /^Bar / });
  await expect(insp).toBeVisible({ timeout: 10_000 });
  await expect(insp).toContainText('Scored');
  await expect(insp).toContainText('take');
  await insp.getByRole('button', { name: 'Next bar' }).click();
  await expect(insp).toContainText('Negative prediction');
  await expect(insp).toContainText('not missing data');
  // W11c: input availability comes only from the engine trace; this engine answers none, so the inspector says the
  // trace is unavailable and never reconstructs it in the browser.
  await expect(insp.getByTestId('rs-insp-trace-source')).toBeVisible();
  await expect(insp).not.toContainText(/reconstructed/i);
  // Keyboard on the chart.
  const chart = page.getByRole('group', { name: 'Target chart: price, outcomes and features' });
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(insp).toContainText('Abstained — no label');
  // Feature → definition.
  await insp.getByRole('button', { name: 'Definition' }).first().click();
  await expect(page.locator('.cm-content')).toBeFocused();
});

test('a metric opens its population; Escape closes the dialog and returns focus', async ({
  page,
}) => {
  await mockStudio(page);
  await openStudy(page, 'results');
  const brier = page.getByRole('button', {
    name: 'Brier of candidate/trees: explain',
    exact: true,
  });
  await brier.focus();
  await page.keyboard.press('Enter');
  const dlg = page.getByRole('dialog', { name: /Brier score/ });
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('Test rows');
  await expect(dlg).toContainText('Embargoed at the start of the test window');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(brier).toBeFocused();
});

test('freeze with a note → preflight → run sends the plan digest', async ({ page }) => {
  const engine = await mockStudio(page);
  await openStudy(page, 'features');
  await page.getByRole('button', { name: 'Freeze & run…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Freeze and run' });
  await dlg.getByLabel(/Revision note/).fill('horizon 24, compression v2');
  await dlg.getByRole('button', { name: 'Freeze and check the plan' }).click();
  await expect(dlg).toContainText('12 fits');
  await expect(dlg.getByRole('cell', { name: 'yes' })).toBeVisible();
  await dlg.getByRole('button', { name: 'Run revision 3' }).click();
  await expect(page.getByText('Run queued: 4 candidates × 3 folds')).toBeVisible();
  const freeze = engine.calls.find((c) => c.path === '/studies/7/revisions');
  expect((freeze?.body as { note: string }).note).toBe('horizon 24, compression v2');
  const submit = engine.calls.find((c) => c.path === '/studies/7/runs' && c.method === 'POST');
  expect((submit?.body as { planDigest: string }).planDigest).toMatch(/\.deadbeefcafe$/);
});

test('activity: the audit history by cursor, polling while live updates are unavailable', async ({
  page,
}) => {
  const engine = await mockStudio(page);
  await openStudy(page, 'activity');
  await expect(page.getByText('Run 41 completed')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /Polling|Offline/ })).toBeVisible();
  await page.getByRole('button', { name: 'Open run #41' }).click();
  await expect(page.getByRole('tab', { name: 'Runs & results' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(engine.calls.some((c) => c.path.startsWith('/studies/7/events'))).toBe(true);
});

test('revision diff: a named revision against the draft, settings and text', async ({ page }) => {
  await mockStudio(page);
  await openStudy(page, 'history');
  await expect(page.getByRole('cell', { name: 'horizon 24' })).toBeVisible();
  await page.getByRole('button', { name: 'Diff with draft' }).first().click();
  await expect(page.getByRole('cell', { name: 'target.horizonBars' })).toBeVisible();
  await expect(page.getByText(/Document: \+1 \/ −1/)).toBeVisible();
});

test('entry from Symbolic Features prefills a new study with its market', async ({ page }) => {
  const engine = await mockStudio(page);
  await page.goto(
    '/research-studio?new=1&from=symbolic-features&symbol=GBPUSD&timeframe=H4&feature=12&formula=SMA(10)%20-%20Close',
  );
  await expect(page.getByText(/Prefilled from Symbolic Features \(feature #12\)/)).toBeVisible({
    timeout: 20_000,
  });
  // W11: with a feature id the engine copies the feature (copy-as-draft); this engine refuses (404), so the console
  // says so and the next Create falls back to the W7 prefill (formula as a comment, flagged unverified).
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText(/mined feature #12/i).first()).toBeVisible();
  expect(engine.calls.some((c) => c.path === '/mined-features/12/copy-as-draft')).toBe(true);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect
    .poll(() => engine.calls.some((c) => c.path === '/studies' && c.method === 'POST'))
    .toBe(true);
  const create = engine.calls.find((c) => c.path === '/studies' && c.method === 'POST')?.body as {
    studyJson: string;
    featureSource: string;
    name: string;
  };
  expect(create.name).toMatch(/Mined feature #12 — GBPUSD H4/);
  expect(create.studyJson).toContain('"symbol": "GBPUSD"');
  expect(create.studyJson).toContain('"timeframe": "H4"');
  expect(create.featureSource).toContain('SMA(10) - Close');
});

test('keyboard-only tabs and shortcuts work at 200% zoom without horizontal overflow', async ({
  page,
}) => {
  await mockStudio(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openStudy(page);
  await page.evaluate(() => {
    document.documentElement.style.zoom = '200%';
  });
  const first = page.getByRole('tab', { name: 'Features' });
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Study', exact: true })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Study', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Notebooks' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Alt+3');
  await expect(page.getByRole('tab', { name: 'Runs & results' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.locator('body').focus();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  const overflow = await page
    .getByRole('tablist', { name: 'Study workspace' })
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

// ── W11: the console for the engine waves W3–W10 (every call mocked here) ─────────────────────────────

const fail = (message: string, responseCode = '-11', data: unknown = null) => ({
  status: false,
  data,
  message,
  responseCode,
});

const DATA_SOURCES = {
  instruments: [
    {
      symbol: 'EURUSD',
      assetClass: 'FxMajor',
      priceBasis: 'bid',
      source: 'mt5:ea',
      settlementCurrency: 'USD',
      calendar: 'fx-24x5',
      timeZone: 'UTC',
      pipSize: 0.0001,
      status: 'Active',
      coverage: { H1: { firstUtc: '2015-01-01T00:00:00Z', lastUtc: '2026-12-15T00:00:00Z' } },
    },
  ],
  sideInputKinds: ['economic', 'orderBook', 'tickFlow', 'cryptoDerivatives'],
  economicCountries: ['US', 'EU'],
  externalDependencies: ['Exchange depth (L2/L3 order books) for futures needs a depth vendor.'],
};

const SCENARIO_REPLAY = {
  id: 1,
  runId: 41,
  scenarioId: 'wide',
  scenario: { id: 'wide', spreadPips: 3 },
  result: {
    scenario: { id: 'wide', spreadPips: 3 },
    costs: [],
    trials: [
      {
        trialKey: 'tk1',
        key: 'candidate/trees',
        rows: 12,
        repriced: 12,
        dropped: 0,
        replay: TRIAL.metrics.replay,
        baseNetR: 2,
        scenarioNetR: 0.4,
      },
    ],
    note: 'Stored scores, no refit.',
  },
  dataHash: 'abc',
  createdBy: 'e2e',
  createdAtUtc: '2026-12-15T10:00:00Z',
};

const BINDING = {
  id: 61,
  alias: 'eurusd-trend',
  pineAlias: 'binding:eurusd-trend',
  strategyId: null,
  scope: 'org',
  symbol: 'EURUSD',
  timeframe: 'H1',
  targetKey: 'longBarrierFirst/24#abc',
  outputs: {},
  usage: 'Required',
  decisionThreshold: 0.6,
  description: null,
  isArchived: false,
  version: 3,
  createdBy: 'e2e',
  createdAtUtc: '2026-12-15T10:00:00Z',
  activePaper: null,
  activeLive: null,
  revisions: [],
  replicas: [],
};

const LIVE_REVISION = {
  id: 9,
  revisionNumber: 1,
  phase: 'Live',
  kind: 'Qualification',
  status: 'Active',
  releaseId: 80,
  trialId: 501,
  bundleHash: 'b'.repeat(64),
  runtimeContract: 'bundle:v2;pine:1;learners:studio-learners/3',
  effectiveFromUtc: '2026-12-10T00:00:00Z',
  effectiveToUtc: null,
  predecessorRevisionId: null,
  qualification: null,
  replicaSummary: null,
  reason: 'first live',
  createdBy: 'e2e',
  createdAtUtc: '2026-12-09T00:00:00Z',
  stageDeadlineUtc: null,
  resolvedAtUtc: '2026-12-10T00:00:00Z',
  replicas: [],
};
const BINDING_LIVE = { ...BINDING, activeLive: LIVE_REVISION, revisions: [LIVE_REVISION] };

test('W3 data & costs: sources with external dependencies, cost-scenario replay with results', async ({
  page,
}) => {
  let replayed = false;
  const engine = await mockStudio(page, {
    extra: ({ path, method }) => {
      if (path === '/data-sources') return { json: ok(DATA_SOURCES) };
      if (path === '/target-catalog')
        return {
          json: ok({
            taskTypes: ['binary'],
            families: [],
            binaryLearners: [],
            valueLearners: [],
            expressionIdentifiers: {},
            expressionFutureOperators: {},
            expressionFunctions: {},
            sideInputKinds: DATA_SOURCES.sideInputKinds,
            sideInputFields: { economic: ['CPI'] },
            financingModes: ['engineSwap', 'explicit', 'perpFunding'],
            featureTypes: ['float'],
            notes: [],
          }),
        };
      if (path === '/runs/41/cost-scenarios' && method === 'GET')
        return { json: ok(replayed ? [SCENARIO_REPLAY] : []) };
      if (path === '/runs/41/cost-scenarios' && method === 'POST') {
        replayed = true;
        return { json: ok([SCENARIO_REPLAY]) };
      }
      if (path === '/runs/41/dataset')
        return { json: ok({ runId: 41, snapshots: [], sideInputs: [] }) };
      return undefined;
    },
  });
  await openStudy(page, 'data');
  const sources = page.getByTestId('rs-data-sources');
  await expect(sources).toContainText('EURUSD');
  await expect(page.getByTestId('rs-ds-external').first()).toBeVisible();
  const cs = page.getByTestId('rs-cost-scenarios');
  await cs.getByTestId('rs-cs-run').selectOption({ index: 1 });
  await cs.getByTestId('rs-cs-adhoc-id').fill('wide');
  await cs.getByTestId('rs-cs-adhoc-spread').fill('3');
  await cs.getByTestId('rs-cs-replay').click();
  await expect(cs.getByTestId('rs-cs-results')).toContainText('candidate/trees');
  const post = engine.calls.find(
    (c) => c.path === '/runs/41/cost-scenarios' && c.method === 'POST',
  );
  expect(
    (post?.body as { scenarios: { id: string; spreadPips: number }[] }).scenarios,
  ).toContainEqual(expect.objectContaining({ id: 'wide', spreadPips: 3 }));
});

test('W4 target editor: catalogue, engine preview, target-only save against the draft version', async ({
  page,
}) => {
  const engine = await mockStudio(page, {
    extra: ({ path, method }) => {
      if (path === '/target-catalog')
        return {
          json: ok({
            taskTypes: ['binary', 'regression', 'ranking'],
            families: [
              {
                type: 'longBarrierFirst',
                family: 'barrier',
                taskTypes: ['binary'],
                description: 'ATR barriers',
                parameters: ['atrPeriod', 'profitAtr', 'stopAtr', 'horizonBars'],
                defaultClassMap: { '1': 'profit first' },
              },
              {
                type: 'longForwardReturnValue',
                family: 'forwardReturn',
                taskTypes: ['regression'],
                description: 'Net forward return',
                parameters: ['horizonBars'],
                defaultClassMap: null,
              },
            ],
            binaryLearners: [],
            valueLearners: [],
            expressionIdentifiers: { close: 'decision close' },
            expressionFutureOperators: { fwd_close: 'close k bars later (arity 1)' },
            expressionFunctions: { abs: 1 },
            sideInputKinds: [],
            sideInputFields: {},
            financingModes: [],
            featureTypes: [],
            notes: ['Class 1 of a binary target is always the declared event.'],
          }),
        };
      if (path === '/studies/7/target-preview')
        return {
          json: ok({
            valid: true,
            diagnostics: [],
            symbol: 'EURUSD',
            taskType: 'binary',
            classMap: { '1': 'profit first' },
            labels: { outcomes: { Profit: 1 }, labelled: 1, eventRate: 1, meanNetR: 2 },
            rows: [
              {
                decisionIndex: 30,
                anchorUtc: '2020-03-03T07:00:00Z',
                earliestEntryUtc: '2020-03-03T08:00:00Z',
                entryPrice: 1.1012,
                profitBarrier: 1.1052,
                stopBarrier: 1.0992,
                eventLevel: null,
                expiryUtc: '2020-03-04T08:00:00Z',
                path: [],
                outcome: 'Profit',
                label: 1,
                className: 'profit first',
                value: null,
                netR: 2,
                reason: 'profit barrier touched first',
                finalObservationUtc: '2020-03-03T11:00:00Z',
                costs: { entrySpread: 0.0001, slippage: 0, commission: 0, financing: 0 },
              },
            ],
            separation: null,
            costs: null,
            truncated: false,
            note: 'Development data only.',
          }),
        };
      if (path === '/studies/7/draft/target' && method === 'PUT')
        return { json: ok(4, 'Target saved') };
      return undefined;
    },
  });
  await openStudy(page, 'featureStudio');
  const te = page.getByTestId('rs-target-editor');
  await expect(te).toBeVisible({ timeout: 20_000 });
  await te.getByTestId('rs-te-horizon').fill('48');
  await te.getByTestId('rs-te-horizon').blur();
  await te.getByTestId('rs-te-preview').click();
  await expect(te.getByTestId('rs-te-rows')).toContainText('Profit');
  const traced = engine.calls.find((c) => c.path === '/studies/7/target-preview')?.body as {
    studyJson: string;
  };
  expect(traced.studyJson).toMatch(/"horizonBars":\s*48/);
  await te.getByTestId('rs-te-save-only').click();
  await expect
    .poll(() => engine.calls.find((c) => c.path === '/studies/7/draft/target')?.body)
    .toMatchObject({
      draftVersion: 3,
      target: expect.objectContaining({ horizonBars: 48 }),
    });
});

test('W5 models: adapter catalogue vs the live worker pool; expanding validation writes the document', async ({
  page,
}) => {
  await mockStudio(page, {
    extra: ({ path }) => {
      if (path !== '/capabilities') return undefined;
      return {
        json: ok({
          schemaVersion: 1,
          learners: [
            { type: 'Gbm', description: 'Trees', parameters: [] },
            { type: 'BaggedLogistic', description: 'Bagged', parameters: [] },
          ],
          adapters: [
            {
              architecture: 'Gbm',
              origin: 'studio',
              estimatorName: 'GbmModel',
              version: '3',
              description: 'Trees',
              taskTypes: ['binary'],
              inputShape: 'tabular',
              maxWidth: 256,
              requiresSequence: false,
              maxLookback: null,
              parameters: [],
              resources: {
                device: 'cpu',
                timeComplexity: 'O(n log n)',
                memoryComplexity: 'O(n)',
                recommendedMaxFitRows: 200000,
                deterministic: true,
              },
              seedSupport: true,
              serialization: 'json',
              liveScoring: true,
              available: true,
              unavailableReason: null,
            },
            {
              architecture: 'PlatformTcn',
              origin: 'platform',
              estimatorName: 'Tcn',
              version: '1',
              description: 'Temporal conv',
              taskTypes: ['binary'],
              inputShape: 'sequence',
              maxWidth: 64,
              requiresSequence: true,
              maxLookback: 64,
              parameters: [],
              resources: {
                device: 'cpu',
                timeComplexity: '-',
                memoryComplexity: '-',
                recommendedMaxFitRows: 0,
                deterministic: false,
              },
              seedSupport: false,
              serialization: 'binary',
              liveScoring: false,
              available: false,
              unavailableReason: 'Needs the platform outer split.',
            },
          ],
          workerPool: {
            liveWorkers: 2,
            newestReportUtc: new Date().toISOString(),
            staleAfterSeconds: 900,
            adapters: [
              {
                architecture: 'Gbm',
                available: true,
                workersAvailable: 2,
                workersReporting: 2,
                catalogVersions: ['studio-learners/3'],
                unavailableReason: null,
              },
            ],
            notes: [],
          },
          taskTypes: ['binary', 'regression', 'ranking'],
          validationTypes: ['rolling', 'expanding'],
          searchModes: ['grid', 'random', 'halving', 'tpe'],
          timeframes: ['H1'],
          targetTypes: ['longBarrierFirst'],
          templateStudyJson: STUDY_JSON,
          templateFeatureSource: SOURCE,
          maxPreviewBars: 5000,
          maxRunBars: 200000,
          maxActiveRunsPerTenant: 2,
          runWorkerEnabled: true,
          notes: [],
        }),
      };
    },
  });
  await openStudy(page, 'models');
  await expect(page.getByTestId('rs-models-catalogue')).toContainText(
    'Needs the platform outer split.',
  );
  await expect(page.getByTestId('rs-worker-pool')).toContainText('2');
  await expect(page.getByTestId('rs-adapter-Gbm')).toBeVisible();
  await expect(page.getByTestId('rs-adapter-PlatformTcn')).toContainText(
    /unavailable|Needs the platform/i,
  );
  await page.getByTestId('rs-val-expanding').check();
  await page.getByRole('tab', { name: 'Study', exact: true }).click();
  await page.getByRole('radio', { name: 'Source' }).click();
  await expect(page.locator('#study-json')).toHaveValue(/"type": "expanding"/);
  await expect(page.locator('#study-json')).toHaveValue(/hand-written: this comment must survive/);
});

test('W5 run insights: reproduce with one idempotency key, first divergence, significance', async ({
  page,
}) => {
  const engine = await mockStudio(page, {
    extra: ({ path, method }) => {
      if (path === '/runs/41/reproduce' && method === 'POST')
        return { json: ok(77, 'Reproduction queued') };
      if (path === '/runs/41/reproductions')
        return {
          json: ok([
            {
              id: 5,
              sourceRunId: 41,
              reproductionRunId: 77,
              status: 'Diverged',
              firstDivergenceStage: 'predictions',
              sourceWorkerId: 'w1',
              replayWorkerId: 'w2',
              sameWorkerProcess: false,
              createdAtUtc: '2026-12-15T11:00:00Z',
              report: {
                status: 'Diverged',
                tolerances: { probability: 1e-9, metric: 1e-9, requireIdenticalModels: false },
                sourceRuntime: 'pine:1',
                replayRuntime: 'pine:1',
                trialsCompared: 1,
                foldsCompared: 3,
                rowsCompared: 12,
                rowsMatched: 11,
                decisionsCompared: 12,
                decisionsMatched: 12,
                maxRawDifference: 0.002,
                maxCalibratedDifference: 0.002,
                maxMetricDifference: 0,
                modelDigestMismatches: 0,
                firstDivergence: {
                  stage: 'predictions',
                  trialKey: 'tk1',
                  fold: 1,
                  symbol: null,
                  decisionTimeUtc: '2021-02-01T10:00:00Z',
                  expected: '0.71',
                  actual: '0.712',
                  detail: 'calibrated probability differs beyond 1e-9',
                },
                notes: [],
              },
            },
          ]),
        };
      if (path === '/runs/41/significance')
        return {
          json: ok({
            trialsN: 40,
            trialsNSource: 'census',
            comparisonFamily: 1,
            alpha: 0.05,
            trials: [
              {
                key: 'candidate/trees',
                trades: 5,
                sharpePerTrade: 0.4,
                skewness: 0,
                kurtosis: 3,
                trialsN: 40,
                sharpeVariance: 0.1,
                expectedMaxSharpe: 0.9,
                probabilisticSharpe: 0.7,
                deflatedSharpe: 0.12,
              },
            ],
            comparisons: [],
            method: 'Bailey & López de Prado',
          }),
        };
      return undefined;
    },
  });
  await openStudy(page, 'results');
  await page
    .getByRole('button', { name: /candidate\/trees/ })
    .first()
    .click();
  const insights = page.getByTestId('rs-run-insights');
  await insights.getByTestId('rs-insight-reproduce').click();
  await insights.getByTestId('rs-reproduce').click();
  await expect(insights.getByTestId('rs-first-divergence')).toContainText('predictions');
  const repro = engine.calls.filter((c) => c.path === '/runs/41/reproduce');
  expect((repro[0]?.body as { idempotencyKey: string }).idempotencyKey).toBeTruthy();
  await insights.getByTestId('rs-insight-significance').click();
  await expect(insights.getByTestId('rs-significance-now')).toContainText('40');
});

test('W6 bindings: create, a refused qualification shows its gates, rollback through a reason', async ({
  page,
}) => {
  let created = false;
  const engine = await mockStudio(page, {
    extra: ({ path, method }) => {
      if (path === '/bindings' && method === 'GET') return { json: ok(created ? [BINDING] : []) };
      if (path === '/bindings' && method === 'POST') {
        created = true;
        return { json: ok(61, 'Binding created') };
      }
      if (path === '/bindings/61' && method === 'GET') return { json: ok(BINDING_LIVE) };
      if (path === '/bindings/61/inspector')
        return {
          json: ok({
            bindingId: 61,
            pineAlias: BINDING.pineAlias,
            usage: 'Required',
            usageMeaning: 'New entries are refused without a score.',
            outputs: {},
            outputMeanings: { probability: 'calibrated p' },
            confidenceDefinition: 'Predicted-class probability: max(p, 1 − p).',
            estimator: 'Gbm',
            calibration: 'Platt',
            decisionThreshold: 0.6,
            calibrationWindowEce: 0.02,
            calibrationWindowBrier: 0.2,
            calibrationRows: 400,
            liveResolved: 0,
            liveEce: null,
            coverage: {},
            effectiveLive: null,
            effectivePaper: null,
            availabilityRule: 'readable from the close',
          }),
        };
      if (path === '/bindings/61/decisions') return { json: ok([]) };
      if (path === '/bindings/61/qualify')
        return {
          json: fail('Shadow gate: 3 shadow decisions; 50 needed.', '-11', {
            revisionId: null,
            status: 'Refused',
            phase: 'Paper',
            qualification: {
              phase: 'Paper',
              releaseId: 88,
              refusals: ['Shadow gate: 3 shadow decisions; 50 needed.'],
              shadow: {
                releaseId: 88,
                fromUtc: null,
                toUtc: '2026-12-15T00:00:00Z',
                decisions: 3,
                scored: 3,
                coverage: 1,
                late: 0,
                lateFraction: 0,
                inferenceP50Ms: 1,
                inferenceP95Ms: 2,
                psi: 0.01,
                psiReference: 'calibration window',
                resolved: 0,
                meanPredicted: 0.5,
                observedRate: null,
                calibrationDrift: null,
                brier: null,
                champion: {
                  kind: 'none',
                  revisionId: null,
                  releaseId: null,
                  matched: 0,
                  candidateOnly: 3,
                  championOnly: 0,
                  disagreement: null,
                  meanAbsoluteDelta: null,
                  matchedResolved: 0,
                  candidateBrier: null,
                  championBrier: null,
                  beatsChampion: null,
                },
                platform: null,
                verdict: 'Fail',
                problems: ['3 shadow decisions; 50 needed'],
              },
              strategies: [],
            },
            expectedReplicas: [],
          }),
        };
      if (path === '/bindings/61/rollback')
        return {
          json: ok({
            rolledBackRevisionId: 9,
            restoredRevisionId: null,
            restoredReleaseId: null,
            message: 'Nothing is effective now: required aliases abstain.',
            replicas: [],
          }),
        };
      return undefined;
    },
  });
  await page.goto('/research-studio/bindings');
  await page.getByTestId('rs-binding-new').click({ timeout: 20_000 });
  await page.getByTestId('rs-binding-alias').fill('eurusd-trend');
  await page.getByTestId('rs-binding-trial').fill('501');
  await page.getByTestId('rs-binding-usage-Required').check();
  await page.getByTestId('rs-binding-create').click();
  await expect(page.getByTestId('rs-binding-detail')).toBeVisible();
  expect(
    engine.calls.find((c) => c.path === '/bindings' && c.method === 'POST')?.body,
  ).toMatchObject({
    alias: 'eurusd-trend',
    trialId: 501,
    usage: 'Required',
  });
  await expect(page.getByTestId('rs-binding-confidence')).toContainText('max(p, 1 − p)');
  await page.getByTestId('rs-qualify-open').click();
  await page.getByTestId('rs-qualify-release').fill('88');
  await page.getByTestId('rs-reason').fill('Shadow week complete');
  await page.getByTestId('rs-reason-confirm').click();
  await expect(page.getByTestId('rs-qualify-result-refused')).toBeVisible();
  await expect(page.getByTestId('rs-qualification-gates')).toContainText(/Shadow/i);
  await page.getByTestId('rs-rollback-live').click();
  await page.getByTestId('rs-reason').fill('Incident 42: bad feed');
  await page.getByTestId('rs-reason-confirm').click();
  await expect.poll(() => engine.calls.some((c) => c.path === '/bindings/61/rollback')).toBe(true);
  expect(engine.calls.find((c) => c.path === '/bindings/61/rollback')?.body).toMatchObject({
    phase: 'Live',
    reason: 'Incident 42: bad feed',
  });
});

test('W6 deploy: freezing a trial as a candidate shows the unmet requirements', async ({
  page,
}) => {
  await mockStudio(page, {
    extra: ({ path, method }) => {
      if (path === '/bindings' && method === 'GET') return { json: ok([]) };
      if (path === '/candidates' && method === 'POST')
        return {
          json: ok({
            releaseId: 88,
            trialId: 501,
            studyId: 7,
            revisionNumber: 2,
            candidateKey: 'candidate/trees',
            symbol: 'EURUSD',
            timeframe: 'H1',
            status: 'Building',
            bundleHash: null,
            digests: null,
            runtimeContract: null,
            featureContract: null,
            model: null,
            evaluationScope: null,
            costs: null,
            accountAssumptions: 'one position at a time',
            observedBounds: null,
            strategySources: [],
            parity: null,
            protocol: null,
            knownLimitations: [],
            unmetRequirements: ['The holdout is unspent: no final evaluation yet.'],
          }),
        };
      return undefined;
    },
  });
  await openStudy(page, 'deploy');
  await page.getByTestId('rs-candidate-freeze-501').click({ timeout: 20_000 });
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Freeze candidate/ })
    .click();
  await expect(page.getByTestId('rs-candidate-unmet')).toContainText('The holdout is unspent');
});

test('W8 sharing: the owner shares with rights and revokes through a reason; a proposal card is accepted', async ({
  page,
}) => {
  let shares: unknown[] = [];
  const engine = await mockStudio(page, {
    studyPatch: {
      visibility: 'Private',
      ownerAdminUserId: 1,
      access: {
        level: 'Full',
        rights: ['Source', 'Predictions', 'Weights', 'LicensedInputs'],
        wholeStudy: true,
        revisionIds: [],
        runIds: [],
        canWrite: true,
        canManage: true,
      },
    },
    extra: ({ path, method }) => {
      if (path === '/data-policy')
        return {
          json: ok({
            policy: {
              allowResearchUse: true,
              allowSharing: true,
              allowRowLevelExport: true,
              allowWeightsExport: false,
              allowInputExport: true,
              allowAssistantProposals: true,
              allowScheduledExperiments: true,
              allowNotebooks: true,
              version: 2,
              consentWithdrawnAtUtc: null,
              updatedBy: 'e2e',
              updatedAtUtc: null,
              reason: null,
            },
            datasetRights: [],
            openQuarantines: 0,
          }),
        };
      if (path === '/studies/7/shares' && method === 'GET') return { json: ok(shares) };
      if (path === '/studies/7/shares' && method === 'POST') {
        shares = [
          {
            id: 15,
            studyId: 7,
            scope: 'Study',
            subjectId: null,
            principalType: 'User',
            principalId: 2,
            principalName: 'Bo',
            rights: ['Source'],
            note: null,
            grantedBy: 'e2e',
            grantedAtUtc: '2026-12-15T12:00:00Z',
            expiresAtUtc: null,
            revokedAtUtc: null,
            revokedBy: null,
            revokeReason: null,
            version: 1,
          },
        ];
        return { json: ok(15, 'Shared') };
      }
      if (path === '/shares/15/revoke') return { json: ok(true, 'Revoked') };
      if (path.startsWith('/quarantines')) return { json: ok([]) };
      if (path === '/studies/7/schedules') return { json: ok([]) };
      if (path === '/studies/7/proposals')
        return {
          json: ok([
            {
              id: 31,
              studyId: 7,
              baseRevisionId: 902,
              origin: 'Assistant',
              initiatedBy: 'assistant',
              onBehalfOfAdminUserId: 1,
              scheduleId: null,
              generatorName: 'assistant',
              generatorVersion: '1',
              reason: 'Try horizon 48',
              sourceDiff: '',
              analysis: null,
              trialBudget: 4,
              computeBudgetSeconds: 600,
              queueRun: true,
              plannedTrials: 4,
              plannedFits: 12,
              estimatedSeconds: 120,
              status: 'Proposed',
              revisionId: null,
              runId: null,
              actualSeconds: null,
              decidedBy: null,
              decidedAtUtc: null,
              decisionNote: null,
              createdAtUtc: '2026-12-15T10:00:00Z',
              expiresAtUtc: '2099-01-01T00:00:00Z',
              version: 1,
              proposedStudyJson: null,
              proposedFeatureSource: null,
            },
          ]),
        };
      if (path === '/studies/7/share-candidates')
        return {
          json: ok({
            canShare: true,
            refusal: null,
            grantableRights: ['Source', 'Predictions', 'LicensedInputs'],
            withheldRights: ['Weights'],
            candidates: [
              {
                principalType: 'User',
                principalId: 2,
                name: 'Bo Lind',
                username: 'bo',
                members: null,
                alreadyShared: false,
                currentRights: [],
              },
            ],
          }),
        };
      if (path === '/proposals/31/accept')
        return {
          json: ok({
            proposalId: 31,
            outcome: 'RunQueued',
            revisionId: 903,
            revisionNumber: 3,
            revisionExisted: false,
            runId: 42,
            runRefusal: null,
            runRefusalCode: null,
            proposalVersion: 2,
          }),
        };
      return undefined;
    },
  });
  await openStudy(page, 'sharing');
  const form = page.getByTestId('rs-share-form');
  await expect(form).toBeVisible({ timeout: 20_000 });
  await expect(form.getByTestId('rs-share-right-Weights')).toBeDisabled();
  // W11c: recipients come from the engine's share candidates (active members holding studio.read, never the owner).
  await form.getByTestId('rs-share-cand-2').locator('input').check();
  await form.getByTestId('rs-share-right-Source').check();
  await form.getByTestId('rs-share-submit').click();
  await expect(page.getByTestId('rs-share-15')).toBeVisible();
  expect(
    engine.calls.find((c) => c.path === '/studies/7/shares' && c.method === 'POST')?.body,
  ).toMatchObject({
    scope: 'Study',
    rights: ['Source'],
  });
  await page.getByTestId('rs-share-revoke-15').click();
  await page.getByTestId('rs-reason').fill('Project finished');
  await page.getByTestId('rs-reason-confirm').click();
  await expect
    .poll(() => engine.calls.find((c) => c.path === '/shares/15/revoke')?.body)
    .toMatchObject({
      reason: 'Project finished',
    });
  await page.getByTestId('rs-proposal-accept-31').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Accept/ })
    .click();
  await expect
    .poll(() => engine.calls.find((c) => c.path === '/proposals/31/accept')?.body)
    .toMatchObject({
      expectedVersion: 1,
    });
  // The typed acceptance names the queued run: Runs & results opens it, no re-read of the proposal needed.
  await expect(page.getByRole('tab', { name: 'Runs & results' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(
    engine.calls.find((c) => c.path === '/studies/7/shares' && c.method === 'POST')?.body,
  ).toMatchObject({ principalType: 'User', principalId: 2 });
});

test('W8 recipients are read-only; export names withheld parts; the PDF report keeps its SHA-256', async ({
  page,
}) => {
  const engine = await mockStudio(page, {
    studyPatch: {
      visibility: 'Private',
      ownerAdminUserId: 9,
      access: {
        level: 'Shared',
        rights: ['Source'],
        wholeStudy: true,
        revisionIds: [],
        runIds: [],
        canWrite: false,
        canManage: false,
      },
    },
    extra: ({ path }) => {
      if (path === '/runs/41/export')
        return {
          json: ok({
            format: 'lascodia-research-studio-run/v2',
            exportedAtUtc: '2026-12-15T12:00:00Z',
            studyId: 7,
            studyName: 'x',
            revision: {},
            run: RUN,
            trials: [],
            notes: [],
            manifest: { manifestSha256: 'feedface' },
            includedParts: ['Summary', 'Source'],
            withheld: [
              { part: 'Predictions', reason: 'Your share does not include row-level predictions.' },
            ],
            dependencies: [],
            foldTable: [],
            negativeResults: [],
            evidenceGaps: [],
            replayCommands: [],
            inputs: null,
          }),
        };
      if (path === '/runs/41/report')
        return {
          body: '%PDF-1.4\n%%EOF',
          contentType: 'application/pdf',
          headers: {
            'X-Content-SHA256': 'abc123',
            'Content-Disposition': 'attachment; filename="research-run-41.pdf"',
            'Access-Control-Expose-Headers':
              'X-Content-SHA256, Content-Disposition, X-Manifest-SHA256',
          },
        };
      return undefined;
    },
  });
  await openStudy(page, 'results');
  await expect(page.getByTestId('rs-shared-readonly')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Freeze & run…' })).toHaveCount(0);
  await page.getByTestId('rs-run-export-41').locator('summary').click();
  await page.getByTestId('rs-export-part-Source').check();
  await page.getByTestId('rs-export-part-Predictions').check();
  await page.getByTestId('rs-export-json').click();
  await expect(page.getByTestId('rs-export-withheld')).toContainText('row-level predictions');
  expect(engine.calls.find((c) => c.path === '/runs/41/export')).toBeTruthy();
  const download = page.waitForEvent('download');
  await page.getByTestId('rs-report-pdf').click();
  expect((await download).suggestedFilename()).toBe('research-run-41.pdf');
  await expect(page.getByTestId('rs-report-sha')).toContainText('abc123');
});

test('W8 governance: consent policy saved with a reason; a quarantine is reviewed', async ({
  page,
}) => {
  const engine = await mockStudio(page, {
    extra: ({ path, method }) => {
      if (path === '/data-policy' && method === 'GET')
        return {
          json: ok({
            policy: {
              allowResearchUse: true,
              allowSharing: true,
              allowRowLevelExport: true,
              allowWeightsExport: true,
              allowInputExport: true,
              allowAssistantProposals: true,
              allowScheduledExperiments: true,
              allowNotebooks: true,
              version: 2,
              consentWithdrawnAtUtc: null,
              updatedBy: null,
              updatedAtUtc: null,
              reason: null,
            },
            datasetRights: [],
            openQuarantines: 1,
          }),
        };
      if (path === '/data-policy' && method === 'PUT') return { json: ok(3, 'Policy saved') };
      if (path === '/quarantines')
        return {
          json: ok([
            {
              id: 4,
              subjectType: 'DatasetSnapshot',
              subjectId: 12,
              studyId: 7,
              cause: 'BadData',
              source: 'ops',
              reason: 'feed outage',
              state: 'Open',
              openedBy: 'ops',
              openedAtUtc: '2026-12-15T09:00:00Z',
              reviewedBy: null,
              reviewedAtUtc: null,
              reviewNote: null,
              version: 1,
            },
          ]),
        };
      if (path === '/quarantines/4/review') return { json: ok(true, 'Reviewed') };
      return undefined;
    },
  });
  await page.goto('/research-studio/governance');
  const policy = page.getByTestId('rs-gov-policy');
  await expect(policy).toBeVisible({ timeout: 20_000 });
  await policy.getByTestId('rs-gov-flag-allowNotebooks').uncheck();
  await policy.getByTestId('rs-gov-policy-save').click();
  await page.getByTestId('rs-reason').fill('Notebooks paused for audit');
  await page.getByTestId('rs-reason-confirm').click();
  await expect
    .poll(() => engine.calls.find((c) => c.path === '/data-policy' && c.method === 'PUT')?.body)
    .toMatchObject({
      allowNotebooks: false,
      expectedVersion: 2,
      reason: 'Notebooks paused for audit',
    });
  await page.getByTestId('rs-quarantine-confirm-4').click();
  const dlg = page.getByRole('dialog');
  await dlg.getByTestId('rs-reason').fill('Confirmed bad data');
  await dlg.getByTestId('rs-reason-confirm').click();
  await expect
    .poll(() => engine.calls.find((c) => c.path === '/quarantines/4/review')?.body)
    .toMatchObject({
      decision: 'confirm',
      expectedVersion: 1,
    });
});

test('W10 retryable admission: -429 shows the request id and Retry-After; the retry reuses the idempotency key', async ({
  page,
}) => {
  let attempts = 0;
  const engine = await mockStudio(page, {
    extra: ({ path, method }) => {
      if (path !== '/studies/7/runs' || method !== 'POST') return undefined;
      attempts++;
      if (attempts === 1)
        return {
          json: fail(
            'Studio admissions are paused by an operator; your request is recorded as #5512.',
            '-429',
            5512,
          ),
          headers: { 'Retry-After': '1', 'Access-Control-Expose-Headers': 'Retry-After' },
        };
      return { json: ok(42, 'Run queued') };
    },
  });
  await openStudy(page, 'features');
  await page.getByRole('button', { name: 'Freeze & run…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Freeze and run' });
  await dlg.getByRole('button', { name: 'Freeze and check the plan' }).click();
  await dlg.getByTestId('rs-preflight-submit').click();
  await expect(dlg.getByTestId('rs-admission-deferred')).toBeVisible();
  await expect(dlg.getByTestId('rs-admission-request-id')).toContainText('5512');
  await expect(dlg.getByTestId('rs-admission-retry')).toBeEnabled({ timeout: 5_000 });
  await dlg.getByTestId('rs-admission-retry').click();
  await expect.poll(() => attempts).toBe(2);
  const keys = engine.calls
    .filter((c) => c.path === '/studies/7/runs' && c.method === 'POST')
    .map((c) => (c.body as { idempotencyKey: string }).idempotencyKey);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});

const OPS_STATE = {
  admissionsPaused: false,
  batchPaused: false,
  notebookAdmissionDisabled: false,
  disabledCapabilities: [] as string[],
  reason: null,
  changedBy: null,
  changedAtUtc: null,
  version: 4,
};

test('W10 operations: kill switch and a capability, each with a reason and the edit token', async ({
  page,
}) => {
  let state = { ...OPS_STATE };
  const engine = await mockStudio(page, {
    extra: ({ path, method, body }) => {
      if (path === '/ops' && method === 'GET')
        return {
          json: ok({
            state,
            capabilities: [
              'authoring',
              'previews',
              'runs',
              'evaluation',
              'exports',
              'releases',
              'bindings',
              'notebooks',
            ],
            computeBudgetSlots: 8,
            reservedTrainingSlots: 2,
            runningPlatformTraining: 1,
            studioSlotLimitNow: 5,
            queuedRuns: 3,
            runningRuns: 2,
            oldestQueuedSeconds: 140,
            activeNotebooks: 1,
            activeQuarantines: 0,
          }),
        };
      if (path === '/ops/admissions' && method === 'PUT') {
        const b = body as { admissionsPaused: boolean; batchPaused: boolean };
        state = { ...state, ...b, version: state.version + 1 };
        return { json: ok(state) };
      }
      if (path === '/ops/capabilities' && method === 'PUT') {
        state = { ...state, disabledCapabilities: ['exports'], version: state.version + 1 };
        return { json: ok(state) };
      }
      return undefined;
    },
  });
  await page.goto('/research-studio/ops');
  await expect(page.getByTestId('rs-ops-state')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('rs-ops-toggle-admissions').click();
  await page.getByTestId('rs-reason').fill('Database maintenance window');
  await page.getByTestId('rs-reason-confirm').click();
  await expect
    .poll(() => engine.calls.find((c) => c.path === '/ops/admissions')?.body)
    .toMatchObject({
      admissionsPaused: true,
      expectedVersion: 4,
      reason: 'Database maintenance window',
    });
  await page.getByTestId('rs-ops-cap-toggle-exports').click();
  await page.getByTestId('rs-reason').fill('Incompatible export release');
  await page.getByTestId('rs-reason-confirm').click();
  await expect
    .poll(() => engine.calls.find((c) => c.path === '/ops/capabilities')?.body)
    .toMatchObject({
      capability: 'exports',
      disabled: true,
      expectedVersion: 5,
    });
});

test('W10 usability: a moderator starts a session, marks a task and reads the report', async ({
  page,
}) => {
  const engine = await mockStudio(page, {
    extra: ({ path, method }) => {
      if (path === '/usability/sessions' && method === 'GET')
        return {
          json: ok({
            pager: {
              totalItemCount: 1,
              currentPage: 1,
              itemCountPerPage: 20,
              pageNo: 1,
              pageSize: 20,
              filter: null,
            },
            data: [
              {
                sessionId: 69,
                protocol: 't16/v1',
                participant: 'p-06',
                assistiveTechnology: null,
                startedBy: 'mod',
                startedAtUtc: '2026-12-14T10:00:00Z',
                endedAtUtc: '2026-12-14T11:00:00Z',
                status: 'ended',
                marks: 12,
                mistakes: 1,
                tasksMarkedCompleted: 6,
              },
            ],
          }),
        };
      if (path === '/usability/sessions' && method === 'POST')
        return { json: ok(70, 'Session started') };
      if (path === '/usability/sessions/70/marks') return { json: ok(1, 'Marked') };
      if (path === '/usability/sessions/70/report')
        return {
          json: ok({
            sessionId: 70,
            protocol: 't16/v1',
            participant: 'p-07',
            assistiveTechnology: null,
            startedAtUtc: '2026-12-15T10:00:00Z',
            endedAtUtc: null,
            tasks: [
              {
                task: 'create-study',
                title: 'Create a study from the starter template',
                targetMinutes: 5,
                status: 'completed',
                startedAtUtc: '2026-12-15T10:00:00Z',
                completedAtUtc: '2026-12-15T10:03:00Z',
                elapsedSeconds: 180,
                withinTarget: true,
                completedBy: 'p-07',
                mistakes: 0,
                assists: 0,
                notes: [],
              },
            ],
            completed: 1,
            mistakes: 0,
            accessibilityFeedback: [],
            totalSeconds: 180,
          }),
        };
      return undefined;
    },
  });
  await page.goto('/research-studio/usability');
  // W11c: past sessions come from the engine (nothing is remembered in the browser).
  await expect(page.getByTestId('rs-us-session-69')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('rs-us-participant').fill('p-07');
  await page.getByTestId('rs-us-start').click();
  await expect(page.getByTestId('rs-us-marking')).toBeVisible();
  await page.getByTestId('rs-us-mark-started').first().click();
  await expect
    .poll(() => engine.calls.find((c) => c.path === '/usability/sessions/70/marks')?.body)
    .toMatchObject({
      mark: 'started',
    });
  await expect(page.getByTestId('rs-us-report')).toContainText(
    'Create a study from the starter template',
  );
});

test('W11c bar inspector: ATR, resolution bar and per-input availability come from the engine trace', async ({
  page,
}) => {
  const decision = new Date(Date.parse('2020-03-02T00:00:00Z') + 31 * 3_600_000).toISOString();
  const engine = await mockStudio(page, {
    extra: ({ path }) => {
      if (path !== '/studies/7/target-preview') return undefined;
      return {
        json: ok({
          valid: true,
          diagnostics: [],
          symbol: 'EURUSD',
          taskType: 'binary',
          classMap: null,
          labels: null,
          rows: [
            {
              decisionIndex: 30,
              anchorUtc: decision,
              earliestEntryUtc: new Date(Date.parse(decision) + 3_600_000).toISOString(),
              entryPrice: 1.1012,
              profitBarrier: 1.1052,
              stopBarrier: 1.0992,
              eventLevel: null,
              expiryUtc: null,
              path: [],
              outcome: 'Profit',
              label: 1,
              className: null,
              value: null,
              netR: 2,
              reason: 'profit barrier touched first',
              finalObservationUtc: new Date(Date.parse(decision) + 4 * 3_600_000).toISOString(),
              costs: null,
              atr: 0.002,
              resolveIndex: 33,
              resolveBarOpenUtc: new Date(Date.parse(decision) + 3 * 3_600_000).toISOString(),
              inputs: [
                {
                  input: 'momentum',
                  kind: 'feature',
                  feed: 'mt5:ea',
                  eventTimeUtc: decision,
                  availableAtUtc: decision,
                  ageMinutes: 0,
                  state: 'value',
                  value: 0.001,
                },
              ],
            },
          ],
          separation: null,
          costs: null,
          truncated: false,
          note: 'n',
          timing: null,
          inspectionId: 5,
          draftVersion: 3,
        }),
      };
    },
  });
  await openStudy(page, 'results');
  await page.getByRole('button', { name: 'Inspect bar' }).first().click();
  const insp = page.getByRole('region', { name: /^Bar / });
  await expect(insp).toBeVisible({ timeout: 10_000 });
  await expect(insp.getByTestId('rs-insp-trace-source')).toContainText(/Engine trace/i, {
    timeout: 10_000,
  });
  await expect(insp.getByTestId('rs-insp-atr')).toContainText('0.002');
  await expect(insp.getByTestId('rs-insp-inputs')).toContainText('momentum');
  await expect(insp).not.toContainText(/reconstructed/i);
  const trace = engine.calls.find((c) => c.path === '/studies/7/target-preview')?.body as {
    take: number;
    draftVersion: number;
  };
  expect(trace).toMatchObject({ take: 1, draftVersion: 3 });
});

const INSPECTION_SUMMARY = {
  id: 5,
  studyId: 7,
  kind: 'TargetPreview',
  draftVersion: 3,
  symbol: 'EURUSD',
  inputDigest: 'in',
  dataDigest: 'data',
  summary: '1 decision traced',
  rowCount: 1,
  serverMilliseconds: 120,
  sizeBytes: 900,
  resultDigest: 'ab'.repeat(32),
  createdBy: 'e2e',
  createdAtUtc: '2026-12-15T10:00:00Z',
  expiresAtUtc: '2027-01-14T10:00:00Z',
};

test('W11c feature studio: past inspections are read back from the engine', async ({ page }) => {
  const engine = await mockStudio(page, {
    extra: ({ path }) => {
      if (path === '/studies/7/inspections')
        return {
          json: ok({
            pager: {
              totalItemCount: 1,
              currentPage: 1,
              itemCountPerPage: 10,
              pageNo: 1,
              pageSize: 10,
              filter: null,
            },
            data: [INSPECTION_SUMMARY],
          }),
        };
      if (path === '/inspections/5')
        return {
          json: ok({
            inspection: INSPECTION_SUMMARY,
            featureDiagnostics: null,
            targetPreview: {
              valid: true,
              diagnostics: [],
              symbol: 'EURUSD',
              taskType: 'binary',
              classMap: null,
              labels: null,
              rows: [],
              separation: null,
              costs: null,
              truncated: false,
              note: 'stored',
              timing: null,
              inspectionId: 5,
              draftVersion: 3,
            },
          }),
        };
      return undefined;
    },
  });
  await openStudy(page, 'featureStudio');
  await page.getByTestId('rs-fs-inspections').click({ timeout: 20_000 });
  await expect(page.getByTestId('rs-ins-table')).toBeVisible();
  await page.getByTestId('rs-ins-open-5').click();
  await expect(page.getByTestId('rs-ins-detail')).toBeVisible();
  expect(engine.calls.some((c) => c.path === '/inspections/5')).toBe(true);
});

/**
 * A SignalR hub for one spec (JSON protocol over WebSockets, as the console connects in BFF mode: a single-use
 * `?ticket=`, negotiation skipped — `core/realtime/hub-auth.ts`). Answers the handshake, completes any invocation the
 * console makes (standing subscriptions), and lets the spec push server events.
 */
const RS = '\u001e';
async function mockTradingHub(page: Page): Promise<{
  connected: Promise<void>;
  push: (target: string, payload: unknown) => void;
}> {
  // The fixture answers every other /bff/* call with 204 (no ticket → the console never connects).
  await page.route('http://localhost:5081/bff/ws-ticket', (route) =>
    route.fulfill({ json: { ticket: 'e2e-ticket', expiresInSeconds: 30 } }),
  );
  let socket: { send: (m: string) => void } | null = null;
  let ready: () => void = () => undefined;
  const connected = new Promise<void>((r) => (ready = r));
  await page.routeWebSocket(/^wss?:\/\/localhost:5081\/api\/hubs\/trading/, (ws) => {
    ws.onMessage((raw) => {
      for (const frame of String(raw).split(RS).filter(Boolean)) {
        const msg = JSON.parse(frame) as {
          protocol?: string;
          type?: number;
          invocationId?: string;
        };
        if (msg.protocol) {
          ws.send(`{}${RS}`);
          socket = ws;
          ready();
        } else if (msg.type === 1 && msg.invocationId) {
          ws.send(
            `${JSON.stringify({ type: 3, invocationId: msg.invocationId, result: null })}${RS}`,
          );
        }
      }
    });
  });
  return {
    connected,
    push: (target, payload) => {
      if (!socket) throw new Error('the console has not connected to the hub');
      socket.send(`${JSON.stringify({ type: 1, target, arguments: [payload] })}${RS}`);
    },
  };
}

test('W11c realtime: a binding revision push re-reads that binding (no polling); a push for another binding does not', async ({
  page,
}) => {
  const STAGED = {
    ...LIVE_REVISION,
    id: 10,
    revisionNumber: 2,
    phase: 'Paper',
    status: 'Staged',
    releaseId: 88,
    effectiveFromUtc: null,
    effectiveToUtc: null,
    resolvedAtUtc: null,
    stageDeadlineUtc: '2099-01-01T00:00:00Z',
  };
  let switched = false;
  const engine = await mockStudio(page, {
    extra: ({ path, method }) => {
      if (path === '/bindings' && method === 'GET') return { json: ok([BINDING]) };
      if (path === '/bindings/61' && method === 'GET') {
        const rev = switched
          ? {
              ...STAGED,
              status: 'Active',
              effectiveFromUtc: '2026-12-16T10:00:00Z',
              resolvedAtUtc: '2026-12-16T10:00:00Z',
            }
          : STAGED;
        return {
          json: ok({ ...BINDING, activePaper: switched ? rev : null, revisions: [rev] }),
        };
      }
      if (path === '/bindings/61/inspector')
        return {
          json: ok({
            bindingId: 61,
            pineAlias: BINDING.pineAlias,
            usage: 'Required',
            usageMeaning: 'm',
            outputs: {},
            outputMeanings: {},
            confidenceDefinition: 'max(p, 1 − p)',
            estimator: 'Gbm',
            calibration: 'Platt',
            decisionThreshold: 0.6,
            calibrationWindowEce: null,
            calibrationWindowBrier: null,
            calibrationRows: null,
            liveResolved: 0,
            liveEce: null,
            coverage: {},
            effectiveLive: null,
            effectivePaper: null,
            availabilityRule: 'r',
          }),
        };
      if (path === '/bindings/61/decisions') return { json: ok([]) };
      return undefined;
    },
  });
  const hub = await mockTradingHub(page);
  await page.goto('/research-studio/bindings?binding=61');
  await expect(page.getByTestId('rs-binding-staged')).toBeVisible({ timeout: 20_000 });
  await hub.connected;
  await expect(page.getByTestId('rs-binding-watch')).toContainText(/^Live/);
  const reads = () =>
    engine.calls.filter((c) => c.path === '/bindings/61' && c.method === 'GET').length;
  // Settle: the reconnect catch-up has happened; with the hub live the safety read is 60 s away.
  await page.waitForTimeout(500);
  const before = reads();

  // Another binding's switch concerns neither this view's binding nor its staged banner.
  hub.push('researchStudioBindingRevision', {
    bindingId: 99,
    revisionId: 77,
    state: 'switched',
    summary: 'binding:other switched',
  });
  await page.waitForTimeout(700);
  expect(reads()).toBe(before);

  // This binding's revision switched (every replica loaded it): one catch-up read, and the view shows it Active.
  switched = true;
  hub.push('researchStudioBindingRevision', {
    bindingId: 61,
    revisionId: 10,
    state: 'switched',
    summary: 'binding:eurusd-trend Paper revision 2 active',
  });
  await expect.poll(reads).toBe(before + 1);
  await expect(page.getByTestId('rs-binding-staged')).toHaveCount(0);
  await expect(page.getByTestId('rs-binding-revisions-Paper')).toContainText('Active');

  // A replica report for this binding is a tickle too.
  hub.push('researchStudioReplicaReport', {
    bindingId: 61,
    revisionId: 10,
    state: 'Loaded',
    summary: 'process money-path loaded',
  });
  await expect.poll(reads).toBe(before + 2);
});

test('study graph: keyboard to a learner, Enter opens its form; adding a learner keeps the hand-written comment', async ({
  page,
}) => {
  await mockStudio(page);
  await openStudy(page, 'study');
  await page.getByRole('radio', { name: 'Visual' }).click();
  await page.getByTestId('rs-graph-toggle').click();
  const graph = page.getByTestId('rs-study-graph');
  await expect(graph).toBeVisible();
  await expect(graph.getByTestId('rs-graph-node-learner-linear')).toBeVisible();
  // The source-only node of the worked document is drawn and kept.
  await expect(graph.locator('[data-kind="sourceOnly"]')).toHaveCount(1);
  // Keyboard: from the first node to a learner, then Enter opens the learner's form in the visual editor.
  await graph.getByTestId('rs-graph-node-learner-linear').focus();
  await page.keyboard.press('ArrowDown');
  await expect(graph.getByTestId('rs-graph-node-learner-trees')).toBeFocused();
  await page.keyboard.press('Enter');
  const form = page.getByRole('group', { name: 'Learner trees' });
  await expect(form).toBeVisible();
  await expect(form.locator(':focus')).toHaveCount(1);
  // An edit from the graph is one byte-preserving document edit.
  await graph.getByTestId('rs-graph-add-learner').click();
  await page.getByRole('radio', { name: 'Source' }).click();
  const json = page.locator('#study-json');
  await expect(json).toHaveValue(/hand-written: this comment must survive visual edits/);
  await expect(json).toHaveValue(/"experimentalCalendar": \{ "session": "london" \}/);
  await expect(json).toHaveValue(/"id": "logistic"|"id": "baggedlogistic"|"id": "gbm"/);
});

function trialExamplesPage(partition: string, decisionTimeUtc: string) {
  return {
    trialId: 501,
    runId: 41,
    studyId: 7,
    revisionId: 902,
    trialKey: 'tk1',
    featureSet: 'candidate',
    learnerId: 'trees',
    learnerType: 'Gbm',
    runKind: 'Development',
    fold: 0,
    folds: [0, 1, 2],
    partition,
    excluded: false,
    window: {
      fitStartUtc: '2017-01-01T00:00:00Z',
      calibrationStartUtc: '2019-07-01T00:00:00Z',
      testStartUtc: '2020-01-01T00:00:00Z',
      testEndUtc: '2020-07-01T00:00:00Z',
    },
    columns: [
      {
        index: 0,
        name: 'momentum',
        id: 'f.momentum',
        type: 'float',
        unit: 'price',
        min: null,
        max: null,
        origin: 'pine',
        dependsOn: [],
        datasets: ['EURUSD H1'],
        withheld: false,
        withheldReason: null,
      },
      {
        index: 1,
        name: 'compression',
        id: 'f.compression',
        type: 'float',
        unit: 'none',
        min: null,
        max: null,
        origin: 'pine',
        dependsOn: [],
        datasets: ['CME 6E'],
        withheld: true,
        withheldReason: 'licensed input: CME 6E (rule #4)',
      },
    ],
    withheldColumns: [{ name: 'compression', reason: 'licensed input: CME 6E (rule #4)' }],
    target: {
      taskType: 'binary',
      fitTarget: 'label',
      targetType: 'longBarrierFirst',
      horizonBars: 24,
      labelsShuffled: false,
      classMap: null,
    },
    sampleWeighting: 'unweighted',
    lookback: null,
    preprocessing: null,
    partitionRows: 2,
    exclusions: {
      stored: {
        fitPurged: 24,
        calibrationPurged: 0,
        calibrationEmbargoed: 0,
        testEmbargoed: 24,
        unlabelled: 3,
      },
      recomputed: {
        fitPurged: 24,
        calibrationPurged: 0,
        calibrationEmbargoed: 0,
        testEmbargoed: 24,
        unlabelled: 3,
      },
      cohortSplitRows: 0,
    },
    verification: {
      method: 'digests+fitKey+storedPredictions',
      partitionRowsDigest: 'abcdef0123456789',
      foldRowDigestsMatched: true,
      foldsChecked: 3,
      dataSnapshotsMatched: true,
      runtimeMatched: true,
      fitKey: 'fold-zero-fit-key',
      fitKeyNote: null,
      testRowsChecked: 2,
      storedPredictionsMatched: true,
      rebuiltAtUtc: '2026-12-16T10:00:00Z',
      fromCache: true,
    },
    pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 2 },
    rows: [
      {
        rowId: 30,
        decisionTimeUtc,
        symbol: 'EURUSD',
        values: [0.0021, null],
        label: 0,
        targetValue: null,
        fitTarget: 0,
        netR: -1,
        outcome: 'Stop',
        resolveTimeUtc: null,
        sampleWeight: null,
        exclusionReason: null,
      },
      {
        rowId: 32,
        decisionTimeUtc,
        symbol: 'EURUSD',
        values: [null, null],
        label: 1,
        targetValue: null,
        fitTarget: 1,
        netR: 2,
        outcome: 'Profit',
        resolveTimeUtc: null,
        sampleWeight: null,
        exclusionReason: null,
      },
    ],
  };
}

test('a model opens its split plan, evaluation, training examples and predictions', async ({
  page,
}) => {
  const t0 = Date.parse('2020-03-02T00:00:00Z');
  const examplesCalls: URL[] = [];
  await mockStudio(page, {
    extra: ({ path, url }) => {
      if (path === '/trials/501/examples') {
        examplesCalls.push(url);
        const partition = url.searchParams.get('partition') ?? 'fit';
        return {
          json: ok(trialExamplesPage(partition, new Date(t0 + 31 * 3_600_000).toISOString())),
        };
      }
      return path === '/trials/501/predictions'
        ? {
            json: ok({
              trialId: 501,
              key: 'candidate/trees',
              total: 2,
              rows: [
                // A false positive at the 0.6 threshold (the error) and a correct negative.
                {
                  decisionIndex: 30,
                  decisionTimeUtc: new Date(t0 + 31 * 3_600_000).toISOString(),
                  fold: 0,
                  raw: 0.7,
                  calibrated: 0.71,
                  label: 0,
                  netR: -1,
                  resolveIndex: 33,
                  outcome: 'Stop',
                },
                {
                  decisionIndex: 31,
                  decisionTimeUtc: new Date(t0 + 32 * 3_600_000).toISOString(),
                  fold: 0,
                  raw: 0.2,
                  calibrated: 0.22,
                  label: 0,
                  netR: -1,
                  resolveIndex: 33,
                  outcome: 'Stop',
                },
              ],
            }),
          }
        : undefined;
    },
  });
  await openStudy(page, 'history');
  await page.getByRole('button', { name: 'Open', exact: true }).first().click();
  await expect(page.getByRole('tab', { name: 'Runs & results' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const links = page.getByTestId('rs-model-links');
  await expect(links).toContainText('candidate/trees');
  await links.getByTestId('rs-model-split').click();
  await expect(page.locator('#rs-trial-split')).toBeFocused();
  await expect(page.locator('#rs-trial-split')).toContainText('split plan and calibration');
  await links.getByTestId('rs-model-eval').click();
  await expect(page.locator('#rs-trial-eval')).toBeFocused();
  await links.getByTestId('rs-model-examples').click();
  const examples = page.getByTestId('rs-trial-examples');
  await expect(examples).toBeFocused();
  // W11d: the engine's rebuilt, verified rows of fold 0's fit partition.
  await expect(examples.getByTestId('rs-ex-rows').locator('tbody tr')).toHaveCount(2);
  await expect(examples.getByTestId('rs-ex-verification')).toContainText('Verified');
  await expect(examples.getByTestId('rs-ex-col-1')).toContainText('withheld');
  await expect(examples.getByTestId('rs-ex-withheld')).toContainText('licensed input');
  await expect(examples).toContainText('fit purged 24');
  expect(examplesCalls[0].searchParams.get('partition')).toBe('fit');
  // The test partition's row #30 opens its out-of-sample prediction and bar.
  await examples.getByTestId('rs-ex-partition').selectOption('test');
  await expect.poll(() => examplesCalls.at(-1)?.searchParams.get('partition')).toBe('test');
  await examples.getByTestId('rs-ex-row-30').click();
  await expect(page.getByRole('region', { name: /^Bar / })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('tab', { name: 'Runs & results' }).click();
  await links.getByTestId('rs-model-preds').click();
  await expect(page.locator('#rs-trial-preds')).toBeFocused();
  // Selecting an error opens its prediction and bar.
  await page
    .getByRole('group', { name: 'Filter predictions' })
    .getByLabel('Show')
    .selectOption('errors');
  await expect(page.getByRole('button', { name: 'Inspect bar' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Inspect bar' }).click();
  await expect(page.getByRole('region', { name: /^Bar / })).toBeVisible({ timeout: 10_000 });
});

test('while a run executes the previous result stays as the baseline; a draft change offers compare, cancel and run-new', async ({
  page,
}) => {
  const running = {
    ...RUN,
    id: 43,
    researchStudyRevisionId: 902,
    revisionNumber: 2,
    status: 'Running',
    stage: 'fitting',
    state: 'fitting',
    progressDone: 3,
    progressTotal: 12,
    startedAtUtc: '2026-12-15T11:00:00Z',
    completedAtUtc: null,
    summary: null,
    trials: [],
  };
  const engine = await mockStudio(page, {
    extra: ({ path, method, body }) => {
      if (path === '/studies/7/runs' && method === 'GET') return { json: ok([running, RUN]) };
      if (path === '/runs/43') return { json: ok(running) };
      if (path === '/runs/43/cancel') return { json: ok(true, 'Cancel requested') };
      if (path.startsWith('/runs/43/events'))
        return { json: ok({ events: [], nextAfter: 0, more: false }) };
      // The engine hashes stages: a horizon change moves the target stage (and everything after it).
      if (
        path === '/studies/7/validate' &&
        /"horizonBars":\s*36/.test((body as { studyJson: string }).studyJson)
      )
        return {
          json: ok({
            valid: true,
            diagnostics: [],
            featureOutputs: ['momentum', 'compression'],
            plan: { ...PLAN, stages: { ...STAGES, target: 't36' } },
            invalidation: {
              changedStages: ['target'],
              recompute: ['target', 'learners', 'evaluation'],
              requiresFits: true,
            },
            compareToRevisionNumber: 2,
            reusableCandidates: [],
          }),
        };
      return undefined;
    },
  });
  await openStudy(page, 'results');
  // The comparison panel keeps the completed run #41 visible while #43 executes.
  const cmp = page.getByRole('region', { name: /Baseline run #41 .* vs run #43/ });
  await expect(cmp).toBeVisible({ timeout: 20_000 });
  await expect(cmp).toContainText('The baseline stays here while the new run executes');
  // Edit the draft: the running revision (horizon 12 in revision 902) differs from the draft (24 → 36).
  await page.getByRole('tab', { name: 'Study', exact: true }).click();
  await page.getByRole('radio', { name: 'Visual' }).click();
  const horizon = page.getByLabel('Horizon (bars)', { exact: true });
  await horizon.fill('36');
  await horizon.blur();
  const banner = page.getByRole('status', { name: 'Draft changed while a run executes' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('target');
  await expect(banner).toContainText('new fits needed');
  await expect(banner.getByRole('button', { name: 'Compare' })).toBeVisible();
  await expect(banner.getByRole('button', { name: /Run the new revision/ })).toBeVisible();
  await banner.getByRole('button', { name: 'Cancel run #43' }).click();
  await expect.poll(() => engine.calls.some((c) => c.path === '/runs/43/cancel')).toBe(true);
});

test('entry from a backtest report prefills its market and window', async ({ page }) => {
  const engine = await mockStudio(page);
  await page.goto(
    '/research-studio?new=1&from=trial-report&backtest=812&symbol=GBPUSD&timeframe=H4&fromUtc=2024-01-01T00:00:00Z&toUtc=2025-01-01T00:00:00Z',
  );
  await expect(page.getByText(/Prefilled from backtest report #812/)).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole('button', { name: 'Create' }).click();
  await expect
    .poll(() => engine.calls.some((c) => c.path === '/studies' && c.method === 'POST'))
    .toBe(true);
  const create = engine.calls.find((c) => c.path === '/studies' && c.method === 'POST')?.body as {
    studyJson: string;
    description: string;
  };
  expect(create.studyJson).toContain('"symbol": "GBPUSD"');
  expect(create.studyJson).toContain('"fromUtc": "2024-01-01T00:00:00Z"');
  expect(create.description).toContain('backtest #812');
});

test('training examples of an unspent holdout are sealed, in the engine’s words', async ({
  page,
}) => {
  await mockStudio(page, {
    extra: ({ path }) =>
      path === '/trials/501/examples'
        ? {
            json: {
              status: false,
              data: null,
              message:
                'holdout.sealed: these rows reach the unspent holdout [2024-01-01, 2025-01-01) declared by study #7',
              responseCode: '-11',
            },
          }
        : undefined,
  });
  await openStudy(page, 'history');
  await page.getByRole('button', { name: 'Open', exact: true }).first().click();
  await page.getByTestId('rs-model-links').getByTestId('rs-model-examples').click();
  const sealed = page.getByTestId('rs-ex-refusal-holdoutSealed');
  await expect(sealed).toBeVisible({ timeout: 10_000 });
  await expect(sealed).toContainText('unspent holdout [2024-01-01, 2025-01-01)');
  await expect(page.getByTestId('rs-ex-rows')).toHaveCount(0);
});
