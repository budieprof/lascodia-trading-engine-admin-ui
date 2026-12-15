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
  await expect(page.getByText(/^Current/)).toBeVisible({ timeout: 10_000 });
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
  await expect(insp.getByRole('columnheader', { name: 'Available (UTC)' })).toBeVisible();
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
  const brier = page.getByRole('button', { name: 'Brier of candidate/trees: explain', exact: true });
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
  await page.getByRole('button', { name: 'Create' }).click();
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
  await expect(page.getByRole('tab', { name: 'Activity' })).toHaveAttribute(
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
