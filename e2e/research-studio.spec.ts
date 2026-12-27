import AxeBuilder from '@axe-core/playwright';
import { type Page, type Request, type Route, expect, test } from '@playwright/test';

import { signIn } from './support/console-session';
import {
  s1DraftSavedEvent,
  s1Impact,
  s1Inputs,
} from '../src/app/features/research-studio/testing/s1-fixtures';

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

/** Review fix (finding 3): the engine's answer for one run decision (`GET trials/{id}/decisions/{decisionIndex}`). */
function trialDecision(decisionIndex: number, over: Record<string, unknown> = {}) {
  const t0 = Date.parse('2020-03-02T00:00:00Z');
  const open = t0 + decisionIndex * 3_600_000;
  const bars = Array.from({ length: 12 }, (_, i) => {
    const c = 1.1 + Math.sin(i / 3) * 0.002;
    return {
      openUtc: new Date(open + (i - 4) * 3_600_000).toISOString(),
      open: c - 0.0002,
      high: c + 0.0012,
      low: c - 0.0011,
      close: c,
    };
  });
  const decision = new Date(open + 3_600_000).toISOString();
  return {
    trialId: 501,
    trialKey: 'candidate/trees',
    runId: 41,
    runKind: 'Development',
    studyId: 7,
    revisionId: 901,
    revisionNumber: 1,
    symbol: 'EURUSD',
    timeframe: 'H1',
    decisionIndex,
    decisionTimeUtc: decision,
    barOpenUtc: new Date(open).toISOString(),
    bars,
    decisionBarPosition: 4,
    barsNote: null,
    barsWithheldReason: null,
    features: [
      {
        name: 'momentum',
        value: 0.0021,
        withheld: false,
        withheldReason: null,
        sets: ['candidate', 'control'],
      },
      {
        name: 'compression',
        value: 0.704139,
        withheld: false,
        withheldReason: null,
        sets: ['candidate'],
      },
    ],
    trace: {
      decisionIndex,
      anchorUtc: decision,
      earliestEntryUtc: bars[5].openUtc,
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
      finalObservationUtc: bars[8].openUtc,
      costs: null,
      atr: 0.002,
      resolveIndex: 3,
      resolveBarOpenUtc: bars[7].openUtc,
      inputs: [
        {
          input: 'compression',
          kind: 'feature',
          feed: 'pine',
          eventTimeUtc: new Date(open).toISOString(),
          availableAtUtc: decision,
          ageMinutes: 0,
          state: 'value',
          value: 0.704139,
        },
      ],
    },
    traceMatchesRunLabel: true,
    traceNote: null,
    folds: [
      { fold: 0, role: 'test', exclusionReason: null },
      { fold: 1, role: 'fit', exclusionReason: null },
      { fold: 2, role: 'excluded', exclusionReason: 'fitPurged' },
    ],
    prediction: {
      fold: 0,
      raw: 0.7,
      calibrated: 0.71,
      threshold: 0.6,
      decision: 'take',
      label: 1,
      outcome: 'Profit',
      netR: 2,
      target: null,
    },
    predictionReason: null,
    verification: {
      method: 'digests+storedPrediction',
      foldRowDigestsMatched: true,
      dataSnapshotsMatched: true,
      runtimeMatched: true,
      runtimeChanged: false,
      runRuntime: null,
      currentRuntime: null,
      predictionRescored: true,
      fromCache: false,
      rebuiltAtUtc: '2026-12-16T10:00:00Z',
    },
    ...over,
  };
}

function preview(sequence: number, draftVersion: number, n = 120) {
  const t0 = Date.parse('2020-03-02T00:00:00Z');
  const times = Array.from({ length: n }, (_, i) => new Date(t0 + i * 3_600_000).toISOString());
  const close = times.map((_, i) => 1.1 + Math.sin(i / 6) * 0.004);
  return ok({
    computedAtUtc: '2026-12-16T18:00:00Z',
    draftVersion,
    sequence,
    historyFromUtc: new Date(t0 - 250 * 3_600_000).toISOString(),
    dataFromUtc: new Date(t0 - 300 * 3_600_000).toISOString(),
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
          computedAtUtc: '2026-12-16T18:00:00Z',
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
    {
      const m = /^\/trials\/501\/decisions\/(\d+)$/.exec(path);
      if (m) return json(ok(trialDecision(Number(m[1]))));
    }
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

/**
 * Build › Target (owner decision 2026-12-23): the target is edited on its own tab — stage the horizon there and apply it
 * to the draft (one undoable edit of the shared document), exactly what the Study tab's form did on change.
 */
async function applyHorizonOnTargetTab(page: Page, value: string, from?: string): Promise<void> {
  await page.getByRole('tab', { name: 'Target', exact: true }).click();
  const te = page.getByTestId('rs-target-editor');
  const horizon = te.getByLabel('Horizon (bars)', { exact: true });
  if (from !== undefined) await expect(horizon).toHaveValue(from);
  await horizon.fill(value);
  await te.getByTestId('rs-te-apply').click();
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
  // Build › Target (2026-12-23): the target is edited on its own tab, over the same document.
  await applyHorizonOnTargetTab(page, '48', '24');
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('tab', { name: 'Study', exact: true }).click();
  await page.getByRole('radio', { name: 'Visual' }).click();
  // The unknown node is listed as source-only, verbatim.
  await expect(page.getByText('"experimentalCalendar": { "session": "london" }')).toBeVisible();
  // Source view: the edit is there, every other byte is not touched.
  await page.getByRole('radio', { name: 'Source' }).click();
  const doc = page.locator('#study-json');
  await expect(doc).toHaveValue(/"horizonBars": 48/);
  await expect(doc).toHaveValue(/\/\/ hand-written: this comment must survive visual edits/);
  await expect(doc).toHaveValue(/"profitAtr": 2\.00/);
  await expect(doc).toHaveValue(/"experimentalCalendar": \{ "session": "london" \}/);
  // Back to visual: the Study tab's target summary reads the edited value (written, not inherited).
  await page.getByRole('radio', { name: 'Visual' }).click();
  const summary = page.getByTestId('rs-ve-target-horizonBars');
  await expect(summary).toContainText('48');
  await expect(summary).toContainText('explicit');
  // Undo (button) returns to the saved draft — in the summary and on the Target tab.
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(summary).toContainText('24');
  await expect(page.getByText('Draft v3 saved')).toBeVisible();
  await page.getByRole('tab', { name: 'Target', exact: true }).click();
  await expect(
    page.getByTestId('rs-target-editor').getByLabel('Horizon (bars)', { exact: true }),
  ).toHaveValue('24');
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
  // UX redesign: each conflict choice saves, so it asks first (both sides are kept as copies).
  await page.getByRole('dialog').getByRole('button', { name: 'Save the merge' }).click();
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
  // The DRAFT inspector: a bar of the draft preview, chosen from the chart's table (predictions are loaded, so the
  // inspector shows the selected trial's prediction of that bar).
  await page.getByRole('tab', { name: 'Features', exact: true }).click();
  await page.getByRole('button', { name: /Preview features & target|Refresh preview/ }).click();
  await page.getByText(/Bars as a table/).click();
  await page
    .getByRole('row', { name: /3 Mar 2020, 06:00/ })
    .getByRole('button', { name: 'Inspect' })
    .click();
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
  const brier = page.getByRole('button', { name: /— Brier of candidate\/trees: explain$/ });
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
  // Follow-up 2026-12-23: the history is the kit timeline; "Open run #41" is a link to the run.
  await expect(page.getByTestId('rs-act-timeline')).toBeVisible();
  await page.getByRole('link', { name: 'Open run #41' }).click();
  await expect(page.getByRole('tab', { name: 'Runs & results' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(engine.calls.some((c) => c.path.startsWith('/studies/7/events'))).toBe(true);
});

test('revision diff: a named revision against the draft, settings and text', async ({ page }) => {
  await mockStudio(page);
  await openStudy(page, 'history');
  // Follow-up 2026-12-23: the revisions on the kit timeline; the actions act on the revision picked below it.
  await expect(page.getByTestId('rs-rev-timeline')).toContainText('horizon 24');
  await page.getByTestId('rs-rev-actions').getByRole('button', { name: 'Diff with draft' }).click();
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
  // Review 2026-12-16: in a narrow editor the tabs are ONE row that scrolls inside itself (the focused tab scrolls
  // into view; "All tabs" lists every one) — the PAGE never scrolls sideways.
  // Measured on the editor itself: under CSS zoom the document's scroll metrics mix zoomed and unzoomed pixels
  // (the true 720 px viewport check is "review fixes (editor shell)" › "at 200 % zoom").
  const overflow = await page
    .locator('app-study-editor-page')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const selected = page.getByRole('tab', { name: 'Runs & results' });
  await expect(selected).toBeInViewport();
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
  // Engine 2026-12-16: the list is searched and paged by the engine (`pager`; null only for `?symbol=`).
  pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 1 },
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
  // UX redesign: the replay is a recorded, audited trial — it asks first.
  await page
    .getByRole('dialog', { name: 'Replay cost scenarios' })
    .getByRole('button', { name: 'Replay and record' })
    .click();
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
  // Build › Target (2026-12-23): the target editor is its own tab; the old Feature studio link still lands there.
  await page.goto('/research-studio/7?tab=featureStudio&section=target');
  await expect(page.getByRole('tab', { name: 'Target', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
    { timeout: 20_000 },
  );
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
  // UX redesign: saving the target alone changes the saved draft — it asks first.
  await page
    .getByRole('dialog', { name: 'Save the target only' })
    .getByRole('button', { name: 'Save the target', exact: true })
    .click();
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
  // Follow-up 2026-12-23: insights are the model's own sub-tab.
  await page.getByTestId('rs-model-insights').click();
  const insights = page.getByTestId('rs-run-insights');
  await insights.getByTestId('rs-insight-reproduce').click();
  await insights.getByTestId('rs-reproduce').click();
  // UX redesign: reproducing queues a worker run — it asks first.
  await page
    .getByRole('dialog', { name: 'Reproduce this run' })
    .getByRole('button', { name: 'Reproduce this run' })
    .click();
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
  // Review fix: the scope is chosen explicitly (no silent organisation-wide default).
  await page.getByTestId('rs-binding-scope').selectOption('org');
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
  // Rolling back LIVE also takes the typed word.
  await page.getByTestId('typed-confirm').fill('ROLLBACK');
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
  // UX redesign: a share (or a re-share that narrows rights) asks first.
  await page.getByRole('dialog').getByRole('button', { name: 'Share', exact: true }).click();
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
      // Engine 2026-12-23: counts over every quarantine (the KPI no longer counts a page).
      if (path === '/quarantines/summary')
        return {
          json: ok({
            open: 1,
            openBySubject: { DatasetSnapshot: 1 },
            openByCause: { BadData: 1 },
            confirmed: 0,
            cleared: 0,
            studiesQuarantined: 0,
            studiesPartiallyQuarantined: 1,
            studiesVisible: 12,
            wholeOrganisation: true,
            computedAtUtc: '2026-12-16T09:00:00Z',
          }),
        };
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
  await dlg.getByTestId('typed-confirm').fill('CONFIRM');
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
      // Engine 2026-12-23: the snapshots to quarantine from.
      if (path === '/ops/snapshots')
        return {
          json: ok({
            pager: { currentPage: 1, itemCountPerPage: 10, totalItemCount: 0 },
            data: [],
          }),
        };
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
            computedAtUtc: '2026-12-16T09:00:00Z',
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
  await page.getByTestId('typed-confirm').fill('PAUSE');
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
            // Engine 2026-12-23: each mark with the server's recorded time (id 1 = what the marks POST returned).
            marks: [
              {
                id: 1,
                task: 'create-study',
                mark: 'started',
                note: null,
                recordedAtUtc: '2026-12-15T10:00:00Z',
                recordedBy: 'moderator',
              },
            ],
          }),
        };
      return undefined;
    },
  });
  await page.goto('/research-studio/usability');
  // W11c: past sessions come from the engine (nothing is remembered in the browser).
  await expect(page.getByTestId('rs-us-session-69')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('rs-us-start-open').click();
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
  await expect(page.getByRole('button', { name: 'candidate/trees', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Features', exact: true }).click();
  await page.getByRole('button', { name: /Preview features & target|Refresh preview/ }).click();
  await page.getByText(/Bars as a table/).click();
  await page
    .getByRole('row', { name: /3 Mar 2020, 06:00/ })
    .getByRole('button', { name: 'Inspect' })
    .click();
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
    historyFromUtc: string;
  };
  // Review fix (finding 8): the trace runs the feature program from the preview's own first bar, so its feature values
  // equal the chart's.
  expect(trace).toMatchObject({
    take: 1,
    draftVersion: 3,
    historyFromUtc: new Date(Date.parse('2020-03-02T00:00:00Z') - 250 * 3_600_000).toISOString(),
    dataFromUtc: new Date(Date.parse('2020-03-02T00:00:00Z') - 300 * 3_600_000).toISOString(),
  });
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
  // The history leads with the timeline; its Table view keeps the per-phase revision tables.
  await page.getByTestId('rs-binding-history-table').click();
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
      runtimeChanged: false,
      runRuntime: null,
      currentRuntime: null,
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
  // Follow-up 2026-12-23: the model's parts are sub-tabs (ARIA tabs), one shown at a time.
  await expect(links.getByRole('tablist', { name: 'Model candidate/trees' })).toBeVisible();
  await expect(links.getByTestId('rs-model-split')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#rs-trial-split')).toBeVisible();
  await expect(page.locator('#rs-trial-split')).toContainText('split plan and calibration');
  await links.getByTestId('rs-model-eval').click();
  await expect(links.getByTestId('rs-model-eval')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#rs-trial-eval')).toBeVisible();
  await expect(page.locator('#rs-trial-split')).toBeHidden();
  await expect(page).toHaveURL(/trialView=replay/);
  await links.getByTestId('rs-model-examples').click();
  const examples = page.getByTestId('rs-trial-examples');
  await expect(examples).toBeVisible();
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
  // Review fix (finding 3): the run decision as the run saw it, in place (no draft preview).
  await expect(page.getByTestId('rs-run-decision')).toContainText('row #30', { timeout: 10_000 });
  await links.getByTestId('rs-model-preds').click();
  await expect(page.locator('#rs-trial-preds')).toBeVisible();
  // The decision inspector stays below the sub-tabs when another one opens.
  await expect(page.getByTestId('rs-run-decision')).toContainText('row #30');
  // Selecting an error opens its prediction and bar.
  await page
    .getByRole('group', { name: 'Filter predictions' })
    .getByLabel('Show')
    .selectOption('errors');
  await expect(page.getByRole('button', { name: 'Inspect bar' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Inspect bar' }).click();
  await expect(page.getByTestId('rs-run-decision')).toContainText(/row #3[01]\)/, {
    timeout: 10_000,
  });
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
  await applyHorizonOnTargetTab(page, '36', '24');
  const banner = page.getByRole('status', { name: 'Draft changed while a run executes' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('target');
  await expect(banner).toContainText('new fits needed');
  await expect(banner.getByRole('button', { name: 'Compare' })).toBeVisible();
  await expect(banner.getByRole('button', { name: /Run the new revision/ })).toBeVisible();
  await banner.getByRole('button', { name: 'Cancel run #43' }).click();
  // Cancelling asks first (review 2026-12-16): nothing is sent until the question is confirmed.
  const ask = page.getByRole('dialog', { name: 'Cancel run #43?' });
  await expect(ask).toContainText('Trials that already finished are kept');
  expect(engine.calls.some((c) => c.path === '/runs/43/cancel')).toBe(false);
  await ask.getByRole('button', { name: 'Cancel run #43' }).click();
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

// ── Production usability review 2026-12-16: the editor shell (fork, run again, permission page, layout) ──────────

test.describe('review fixes (editor shell)', () => {
  const FORK_ID = 8;

  /** Answers the fork and the forked study #8 (its editor loads exactly like #7's). */
  function forkEngine(state: { name: string; forkBodies: unknown[]; drafts: string[] }) {
    return ({ path, method, body }: { path: string; method: string; body: unknown }) => {
      if (path === '/studies/7/fork' && method === 'POST') {
        state.forkBodies.push(body);
        state.name =
          (body as { name?: string | null }).name || 'Compression beyond momentum (fork)';
        return { json: ok(FORK_ID, 'Study forked') };
      }
      if (path === `/studies/${FORK_ID}` && method === 'GET')
        return {
          json: ok({
            id: FORK_ID,
            name: state.name,
            description: 'Forked to try wider stops',
            draftStudyJson: STUDY_JSON,
            draftFeatureSource: SOURCE,
            draftVersion: 1,
            latestRevisionNumber: 0,
            forkedFromStudyId: 7,
            forkedFromRevisionId: null,
            isArchived: false,
            createdBy: 'e2e',
            createdAtUtc: '2026-12-16T00:00:00Z',
            updatedAtUtc: '2026-12-16T00:00:00Z',
            revisions: [],
            trialCount: 0,
          }),
        };
      if (path === `/studies/${FORK_ID}/validate`)
        return {
          json: ok({
            valid: true,
            diagnostics: [],
            featureOutputs: ['momentum', 'compression'],
            plan: PLAN,
            invalidation: null,
            compareToRevisionNumber: null,
            reusableCandidates: [],
          }),
        };
      if (new RegExp(`^/studies/${FORK_ID}/(runs|trials|holdouts|releases)$`).test(path))
        return { json: ok([]) };
      if (path.startsWith(`/studies/${FORK_ID}/events`))
        return { json: ok({ events: [], nextAfter: 0, more: false }) };
      if (path.endsWith('/draft') && method === 'PUT') {
        state.drafts.push(path);
        if (path === `/studies/${FORK_ID}/draft`) return { json: ok(2, 'Draft saved') };
      }
      return undefined;
    };
  }

  test('fork asks first with an editable name; the URL AND the editor show the new study at once', async ({
    page,
  }) => {
    const state = { name: '', forkBodies: [] as unknown[], drafts: [] as string[] };
    const engine = await mockStudio(page, { extra: forkEngine(state) });
    await openStudy(page, 'history');
    await expect(
      page.getByTestId('rs-editor-header').getByRole('heading', { level: 1 }),
    ).toHaveText('Compression beyond momentum');

    await page.getByTestId('rs-fork-draft').click();
    const dlg = page.getByRole('dialog', { name: 'Fork the saved draft?' });
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('saved draft of study #7 (draft v3');
    await expect(dlg).toContainText('Not copied: revisions, runs, trials, releases');
    await expect(dlg.getByTestId('rs-fork-unsaved')).toHaveCount(0);
    // Nothing was sent by opening the question; the safe button has the focus.
    expect(engine.calls.some((c) => c.path === '/studies/7/fork')).toBe(false);
    await expect(dlg.getByRole('button', { name: 'Cancel' })).toBeFocused();
    const name = dlg.getByTestId('rs-fork-name');
    await expect(name).toHaveValue('Compression beyond momentum (fork)');
    await name.fill('Compression — wider stops');
    await dlg.getByRole('button', { name: 'Fork and open' }).click();

    await expect
      .poll(() => state.forkBodies)
      .toEqual([{ revisionId: null, name: 'Compression — wider stops' }]);
    await expect(page).toHaveURL(new RegExp(`/research-studio/${FORK_ID}(\\?|$)`));
    // No reload: the editor already shows (and validates) the fork.
    await expect(
      page.getByTestId('rs-editor-header').getByRole('heading', { level: 1 }),
    ).toHaveText('Compression — wider stops');
    await expect(page.getByTestId('rs-study-desc')).toContainText('Forked to try wider stops');
    await expect
      .poll(() => engine.calls.some((c) => c.path === `/studies/${FORK_ID}/validate`))
      .toBe(true);

    // An edit now lands on the fork, never on the source study.
    await applyHorizonOnTargetTab(page, '48');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => state.drafts).toEqual([`/studies/${FORK_ID}/draft`]);
  });

  test('forking a revision says which revision is copied; unsaved draft edits are named and can be saved first', async ({
    page,
  }) => {
    const state = { name: '', forkBodies: [] as unknown[], drafts: [] as string[] };
    await mockStudio(page, { extra: forkEngine(state) });
    await openStudy(page, 'study');
    await applyHorizonOnTargetTab(page, '36', '24');
    await expect(page.getByText('Unsaved changes')).toBeVisible();
    await page.getByRole('tab', { name: 'History', exact: true }).click();

    await page.getByRole('button', { name: 'Fork revision 2…' }).click();
    const rev = page.getByRole('dialog', { name: 'Fork revision 2?' });
    await expect(rev).toContainText('frozen revision 2 “horizon 24” of study #7');
    await expect(rev.getByTestId('rs-fork-unsaved')).toHaveCount(0);
    await rev.getByRole('button', { name: 'Cancel' }).click();
    await expect(rev).toBeHidden();

    await page.getByTestId('rs-fork-draft').click();
    const dlg = page.getByRole('dialog', { name: 'Fork the saved draft?' });
    await expect(dlg.getByTestId('rs-fork-unsaved')).toContainText('NOT part of the fork');
    await expect(
      dlg.getByRole('button', { name: 'Fork the saved draft (without my edits)' }),
    ).toBeVisible();
    await dlg.getByTestId('rs-fork-save-first').click();
    // Saved on #7 first, then forked, then the fork opens (nothing unsaved is left behind to ask about).
    await expect.poll(() => state.drafts[0]).toBe('/studies/7/draft');
    await expect.poll(() => state.forkBodies.length).toBe(1);
    await expect(page).toHaveURL(new RegExp(`/research-studio/${FORK_ID}(\\?|$)`));
    await expect(
      page.getByTestId('rs-editor-header').getByRole('heading', { level: 1 }),
    ).toHaveText('Compression beyond momentum (fork)');
  });

  test('Run again resubmits a cancelled run’s revision through preflight with a new idempotency key', async ({
    page,
  }) => {
    const cancelled = {
      ...RUN,
      id: 44,
      status: 'Cancelled',
      stage: 'cancelled',
      progressDone: 5,
      completedAtUtc: '2026-12-15T09:04:00Z',
      trials: [],
    };
    const engine = await mockStudio(page, {
      extra: ({ path, method }) => {
        if (path === '/studies/7/runs' && method === 'GET') return { json: ok([cancelled]) };
        if (path === '/runs/44') return { json: ok(cancelled) };
        if (path.startsWith('/runs/44/events'))
          return { json: ok({ events: [], nextAfter: 0, more: false }) };
        if (path === '/studies/7/revisions/902/preflight')
          return {
            json: ok({
              revisionId: 902,
              revisionNumber: 2,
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
              planDigest: 'digest-902.cafe',
              expiresAtUtc: new Date(Date.now() + 15 * 60_000).toISOString(),
            }),
          };
        return undefined;
      },
    });
    await openStudy(page, 'results');
    const ended = page.getByTestId('rs-run-ended');
    await expect(ended).toContainText('Cancelled', { timeout: 20_000 });

    const submits = () =>
      engine.calls.filter((c) => c.path === '/studies/7/runs' && c.method === 'POST');
    for (let attempt = 1; attempt <= 2; attempt++) {
      await ended.getByTestId('rs-run-again').click();
      const dlg = page.getByRole('dialog', { name: 'Run again — revision 2' });
      await expect(dlg).toBeVisible();
      await expect(dlg.getByTestId('rs-rerun-note')).toContainText('Run #44 was cancelled');
      // No new freeze: the run's own revision is checked again and shown before anything is sent.
      await expect(dlg.getByText('Revision note')).toHaveCount(0);
      await expect(dlg).toContainText('Revision 2 · plan digest');
      expect(submits()).toHaveLength(attempt - 1);
      await dlg.getByTestId('rs-preflight-submit').click();
      await expect.poll(() => submits().length).toBe(attempt);
      await expect(dlg).toBeHidden();
    }
    const [first, second] = submits().map(
      (c) => c.body as { revisionId: number; idempotencyKey: string; planDigest: string },
    );
    expect(first).toMatchObject({ revisionId: 902, planDigest: 'digest-902.cafe' });
    expect(second).toMatchObject({ revisionId: 902, planDigest: 'digest-902.cafe' });
    expect(first.idempotencyKey).toMatch(/^rs-/);
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(engine.calls.some((c) => c.path === '/studies/7/revisions')).toBe(false);
  });

  test('a page the person may not open names the permission it needs instead of bouncing to My Profile', async ({
    page,
  }) => {
    await signIn(page, ['platform.research.manage']);
    await mockStudio(page);
    await page.goto('/research-studio/ops');
    const panel = page.getByTestId('no-access-page');
    await expect(panel).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByRole('heading', { name: 'You do not have access to this page' }),
    ).toBeVisible();
    await expect(panel.getByTestId('no-access-key')).toContainText('platform.research.manage');
    await expect(panel.getByTestId('no-access-from')).toHaveText('/research-studio/ops');
    // The address bar keeps the page asked for (a reload after a grant opens it); the console shell stays.
    await expect(page).toHaveURL(/\/research-studio\/ops$/);
    await expect(page).not.toHaveURL(/account\/profile/);
    await expect(page.getByRole('navigation').first()).toBeVisible();
    await panel.getByTestId('no-access-home').click();
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('at 200 % zoom (720 px) no tab scrolls the page sideways and the header leaves room for content', async ({
    page,
  }) => {
    // Re-review B4: this test passed while production's Notebooks tab was 939 px wide — its tabs were measured on the
    // mock's short revision notes and with the notebook endpoints unanswered (compact error states, 150 ms after the
    // click). Production-shaped content now: long revision notes and a populated Notebooks tab, measured once loaded.
    await mockStudio(page, {
      studyPatch: LONG_NOTE_REVISIONS,
      extra: ({ path }) => populatedNotebooks(path),
    });
    await page.setViewportSize({ width: 720, height: 450 });
    await openStudy(page);
    const tablist = page.getByRole('tablist', { name: 'Study workspace' });
    const box = await tablist.boundingBox();
    expect(box!.y + box!.height).toBeLessThan(450);
    const names = await tablist.getByRole('tab').allInnerTexts();
    expect(names).toHaveLength(15);
    for (const name of names) {
      await tablist.getByRole('tab', { name: name.trim(), exact: true }).click();
      if (name.trim() === 'Notebooks') {
        await expect(page.getByTestId('rs-mi-revision').locator('option')).toHaveCount(3);
        await expect(page.getByTestId('rs-nb-session-12')).toBeVisible();
      }
      await page.waitForTimeout(300);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways, `${name.trim()} scrolls the page sideways`).toBeLessThanOrEqual(1);
      const spill = await page
        .locator('app-study-editor-page')
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(spill, `${name.trim()} spills out of the editor`).toBeLessThanOrEqual(1);
    }
  });

  test('every tab is reachable from the keyboard: Alt+G lists all 15, and the help names them', async ({
    page,
  }) => {
    await mockStudio(page);
    await openStudy(page);
    await page.locator('body').focus();
    await page.keyboard.press('Alt+g');
    const menu = page.getByRole('menu', { name: 'Go to tab' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitemradio')).toHaveCount(15);
    await page.keyboard.press('1');
    await page.keyboard.press('2');
    await expect(menu.getByRole('menuitemradio', { name: /Deploy/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: 'Deploy' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(menu).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Deploy' })).toBeFocused();
    await page.keyboard.press('?');
    const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(help.getByTestId('rs-keys-tabs').getByRole('row')).toHaveCount(16);
    await expect(help).toContainText('14. Notebooks');
    // Build › Target was appended LAST, so 1–14 keep their tabs; Alt+G then 1, 5 opens it.
    await expect(help).toContainText('15. Target');
    await expect(help).toContainText('Go to any of the 15 tabs');
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
    await page.keyboard.press('Alt+g');
    await page.keyboard.press('1');
    await page.keyboard.press('5');
    await expect(menu.getByRole('menuitemradio', { name: /Target/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: 'Target', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});

test.describe('review fixes (engine contracts)', () => {
  // --- group A: decision inspector / preview history (items 2, 3) ---
  // @@GROUP-A@@

  // --- group B: data sources, side inputs, run dataset, corrections (items 1, 8, 9, 11) ---
  // @@GROUP-B@@
  /** 1,234 instruments; EURUSD is far past the first page (the old console's 1,000-row client filter missed it). */
  function sourcesEngine(calls: URL[]) {
    const all = [
      ...Array.from({ length: 1233 }, (_, i) => `AAA${String(i).padStart(4, '0')}`),
      'EURUSD',
    ];
    const norm = (x: string) => x.replace(/[^a-z0-9]/gi, '').toUpperCase();
    return (url: URL) => {
      calls.push(url);
      const term = norm(url.searchParams.get('search') ?? '');
      const page = Number(url.searchParams.get('currentPage') ?? 1);
      const per = Number(url.searchParams.get('itemCountPerPage') ?? 50);
      const hits = all.filter((x) => norm(x).includes(term));
      return ok({
        ...DATA_SOURCES,
        instruments: hits
          .slice((page - 1) * per, page * per)
          .map((symbol) => ({ ...DATA_SOURCES.instruments[0], symbol, coverage: null })),
        pager: {
          currentPage: page,
          itemCountPerPage: per,
          totalItemCount: hits.length,
          filter: term || null,
        },
      });
    };
  }
  const CATALOG = {
    taskTypes: ['binary'],
    families: [],
    binaryLearners: [],
    valueLearners: [],
    expressionIdentifiers: {},
    expressionFutureOperators: {},
    expressionFunctions: {},
    sideInputKinds: DATA_SOURCES.sideInputKinds,
    sideInputFields: { economic: ['CPI', 'NFP'] },
    sideInputFieldDescriptions: {
      economic: {
        CPI: 'Consumer Price Index (year on year, %)',
        NFP: 'Non Farm Payrolls (monthly change, thousands)',
      },
    },
    economicCountryNames: { US: 'United States (USD)', EU: 'Euro area (EUR)' },
    financingModes: ['engineSwap'],
    featureTypes: ['float'],
    notes: [],
  };

  test('data sources: the engine searches every instrument (EURUSD beyond the first page) and pages', async ({
    page,
  }) => {
    const calls: URL[] = [];
    const answer = sourcesEngine(calls);
    await mockStudio(page, {
      extra: ({ path, url }) => {
        if (path === '/data-sources') return { json: answer(url) };
        if (path === '/target-catalog') return { json: ok(CATALOG) };
        if (path === '/runs/41/dataset')
          return { json: ok({ runId: 41, snapshots: [], sideInputs: [] }) };
        if (path === '/runs/41/cost-scenarios') return { json: ok([]) };
        return undefined;
      },
    });
    await openStudy(page, 'data');
    // Follow-up 2026-12-23: the shared server-paged grid (25 a page by default), paged and searched by the engine.
    const ds = page.getByTestId('rs-data-sources');
    await expect(ds.getByTestId('rs-ds-count')).toContainText('1–25 of 1,234 instrument(s)');
    expect(calls[0].searchParams.get('itemCountPerPage')).toBe('25');
    await ds.getByRole('button', { name: 'Next page' }).click();
    await expect(ds.getByTestId('rs-ds-count')).toContainText('26–50 of 1,234');
    await expect(ds.getByTestId('rs-ds-table')).toContainText('AAA0025');
    // Typed with a separator: the engine ignores it; one debounced request, back on page 1.
    const before = calls.length;
    const search = ds.getByRole('searchbox', { name: 'Search within table' });
    await search.pressSequentially('EUR/USD', { delay: 20 });
    await expect(ds.getByTestId('rs-ds-table')).toContainText('EURUSD');
    await expect(ds.getByTestId('rs-ds-count')).toContainText('1–1 of 1 instrument(s)');
    await expect(ds.getByTestId('rs-ds-count')).toContainText('matching “EUR/USD”');
    const searched = calls.slice(before).filter((u) => u.searchParams.get('search'));
    expect(searched.length).toBeLessThanOrEqual(2);
    expect(searched.at(-1)!.searchParams.get('search')).toBe('EUR/USD');
    expect(searched.at(-1)!.searchParams.get('currentPage')).toBe('1');
    await search.fill('NOSUCH');
    await expect(ds.locator('.empty-title')).toHaveText('No instrument matches “NOSUCH”');
  });

  test('data sources (gaps round 2): the engine sorts by the sortable columns; the sort is kept in the URL', async ({
    page,
  }) => {
    const calls: URL[] = [];
    const answer = sourcesEngine(calls);
    await mockStudio(page, {
      extra: ({ path, url }) => {
        if (path === '/data-sources') return { json: answer(url) };
        if (path === '/target-catalog') return { json: ok(CATALOG) };
        if (path === '/runs/41/dataset')
          return { json: ok({ runId: 41, snapshots: [], sideInputs: [] }) };
        if (path === '/runs/41/cost-scenarios') return { json: ok([]) };
        return undefined;
      },
    });
    await openStudy(page, 'data');
    const ds = page.getByTestId('rs-data-sources');
    const table = ds.getByTestId('rs-ds-table');
    await expect(ds.getByTestId('rs-ds-count')).toContainText('1–25 of 1,234 instrument(s)');
    // No sort asked: the engine's search ranking (no sort key sent).
    expect(calls[0].searchParams.get('sortBy')).toBeNull();
    // Only the engine's keys are sortable columns.
    // (The sortable columns come first; the next one, stored history, is not an engine key.)
    await expect(table.locator('.ag-header-cell[col-id="history"]')).not.toHaveClass(
      /ag-header-cell-sortable/,
    );
    await expect(table.locator('.ag-header-cell[col-id="lastUpdate"]')).toHaveClass(
      /ag-header-cell-sortable/,
    );
    await table.locator('.ag-header-cell[col-id="lastUpdate"] .ag-header-cell-label').click();
    await expect.poll(() => calls.at(-1)!.searchParams.get('sortBy')).toBe('lastUpdate');
    expect(calls.at(-1)!.searchParams.get('sortDirection')).toBe('asc');
    expect(calls.at(-1)!.searchParams.get('sortTimeframe')).toBe('H1');
    await expect(ds.getByTestId('rs-ds-sorted')).toContainText('last candle on H1, oldest first');
    await expect(page).toHaveURL(/dsSort=lastUpdate/);
    await expect(page).toHaveURL(/dsDir=asc/);
    // Another timeframe: the engine sorts on it, the header and the URL say it.
    await ds.getByLabel('Span and last candle on').selectOption('D1');
    await expect.poll(() => calls.at(-1)!.searchParams.get('sortTimeframe')).toBe('D1');
    await expect(table.locator('.ag-header-cell[col-id="lastUpdate"]')).toContainText(
      'Last candle on D1',
    );
    await expect(page).toHaveURL(/dsTf=D1/);
    // Reloaded from the URL: the first request is already sorted.
    const before = calls.length;
    await page.reload();
    await expect(ds.getByTestId('rs-ds-count')).toContainText('of 1,234 instrument(s)', {
      timeout: 20_000,
    });
    const first = calls.slice(before)[0];
    expect(first.searchParams.get('sortBy')).toBe('lastUpdate');
    expect(first.searchParams.get('sortDirection')).toBe('asc');
    expect(first.searchParams.get('sortTimeframe')).toBe('D1');
    // Leaving the Data tab removes the sort from the URL.
    await page.getByRole('tab', { name: 'Study', exact: true }).click();
    await expect(page).not.toHaveURL(/dsSort=/);
  });

  test('inputs editor: context-series symbols are suggested by an engine search; economic fields and countries are described', async ({
    page,
  }) => {
    const calls: URL[] = [];
    const answer = sourcesEngine(calls);
    await mockStudio(page, {
      extra: ({ path, url }) => {
        if (path === '/data-sources') return { json: answer(url) };
        if (path === '/target-catalog') return { json: ok(CATALOG) };
        if (path === '/runs/41/dataset')
          return { json: ok({ runId: 41, snapshots: [], sideInputs: [] }) };
        if (path === '/runs/41/cost-scenarios') return { json: ok([]) };
        return undefined;
      },
    });
    await openStudy(page, 'data');
    const ed = page.getByTestId('rs-inputs-editor');
    await ed.getByTestId('rs-in-add-context').click();
    const sym = ed.locator('input[list="rs-in-symbols"]').first();
    await sym.pressSequentially('eurus', { delay: 20 });
    await expect(ed.getByTestId('rs-in-symbols').locator('option')).toHaveCount(1);
    await expect(ed.getByTestId('rs-in-symbols').locator('option')).toHaveAttribute(
      'value',
      'EURUSD',
    );
    await expect(ed.getByTestId('rs-in-symbols-status')).toContainText(
      '1 instrument(s) match “eurus”',
    );
    expect(calls.some((u) => u.searchParams.get('search') === 'eurus')).toBe(true);

    // Economic side input: every field is described, the chosen one below the select; countries by name.
    await ed
      .locator('select')
      .filter({ has: page.locator('option[value="tickFlow"]') })
      .last()
      .selectOption('economic');
    await ed.getByTestId('rs-in-add-side').click();
    const field = ed.getByTestId('rs-in-field-0');
    await expect(
      field.locator('option', { hasText: 'NFP — Non Farm Payrolls (monthly change, thousands)' }),
    ).toHaveCount(1);
    await field.selectOption('NFP');
    await expect(ed.getByTestId('rs-in-field-desc-0')).toContainText(
      'NFP — Non Farm Payrolls (monthly change, thousands)',
    );
    await expect(ed.locator('option', { hasText: 'US — United States (USD)' })).toHaveCount(1);
  });

  test('what a run read: a fresh run shows per-session FEED coverage; corrections are engine-detected and a manager quarantines', async ({
    page,
  }) => {
    const FEED = {
      feed: 'mt5:ea',
      symbol: 'EURUSD',
      timeframe: 'H1',
      calendar: 'fx-24x5',
      warmupBars: 250,
      present: 9800,
      closedSlots: 120,
      missingSlots: 12,
      staleBars: 1,
      presentWhileClosed: 0,
      recordedSpreadBars: 9800,
      sessions: [
        { session: 'Asia', expected: 3300, present: 3290, missing: 10, stale: 0 },
        { session: 'London', expected: 3300, present: 3298, missing: 2, stale: 1 },
      ],
      longestMissing: [],
      publication: 'bar close',
    };
    const SNAP = {
      id: 77,
      symbol: 'EURUSD',
      timeframe: 'H1',
      source: 'engine.Candle(closed)',
      priceBasis: 'bid',
      feed: 'mt5/ea',
      assetClass: 'FxMajor',
      settlementCurrency: 'USD',
      calendar: 'fx-24x5',
      timeZone: 'UTC',
      calendarDigest: null,
      firstBarUtc: '2020-01-01T00:00:00Z',
      lastBarUtc: '2023-12-29T23:00:00Z',
      developmentCutoffUtc: '2024-01-01T00:00:00Z',
      warmupBars: 250,
      decisionBars: 9800,
      gaps: 12,
      weekendGaps: 200,
      contentHash: 'contenthash0123456789',
      sourceHash: null,
      inputsDigest: 'digest',
      identity: null,
      coverage: FEED,
      inputsCoverage: {
        sideInputs: [],
        context: [],
        contextCoverage: [],
        featureValues: [],
        contextExcludedRows: 3,
        costUnavailableRows: 0,
        providerReads: 0,
      },
      costs: null,
      corrections: { previousRunId: 40, changedMonths: ['2021-03'], firstChangedMonth: '2021-03' },
      instrumentEvents: null,
      loadedAtUtc: '2026-12-16T09:00:00Z',
    };
    const quarantines: unknown[] = [];
    await mockStudio(page, {
      extra: ({ path, method, body }) => {
        if (path === '/data-sources') return { json: ok(DATA_SOURCES) };
        if (path === '/target-catalog') return { json: ok(CATALOG) };
        if (path === '/runs/41/dataset')
          return { json: ok({ runId: 41, snapshots: [SNAP], sideInputs: [] }) };
        if (path === '/runs/41/cost-scenarios') return { json: ok([]) };
        if (path === '/ops/quarantines' && method === 'POST') {
          quarantines.push(body);
          return {
            json: ok(
              {
                quarantineId: 12,
                snapshotId: 77,
                contentHash: SNAP.contentHash,
                symbol: 'EURUSD',
                timeframe: 'H1',
                cause: 'BadData',
                reason: 'x',
                affected: {
                  runIds: [41],
                  trialIds: [5],
                  releaseIds: [],
                  activeBindingRevisionIds: [],
                  spentHoldoutIds: [],
                  studyIds: [7],
                },
              },
              'Dataset snapshot quarantined',
            ),
          };
        }
        return undefined;
      },
    });
    await openStudy(page, 'data');
    const rd = page.getByTestId('rs-run-dataset');
    await expect(rd.getByTestId('rs-feed-coverage').first()).toContainText('EURUSD H1');
    await expect(rd.getByRole('table', { name: /By session/ })).toContainText('London');
    await expect(rd.getByTestId('rs-rd-inputs')).toContainText(
      '3 row(s) excluded for stale context',
    );
    await expect(rd.getByTestId('rs-rd-no-sessions')).toHaveCount(0);
    await expect(rd).not.toContainText('predates per-session');
    await expect(rd.getByTestId('rs-rd-corrections')).toContainText(
      'Correction detected by the engine',
    );
    await expect(rd.getByTestId('rs-rd-declare')).toContainText('detected by the engine only');
    await expect(
      rd.getByTestId('rs-rd-declare').getByRole('link', { name: 'Research governance' }),
    ).toHaveAttribute('href', '/research-studio/governance');
    await rd.getByTestId('rs-rd-quarantine-77').click();
    const dlg = page.getByTestId('rs-reason-dialog');
    await expect(dlg).toBeVisible();
    await dlg.getByTestId('rs-rd-q-cause').selectOption('badData');
    await dlg.getByTestId('rs-reason').fill('Broker re-sent March 2021 with wrong highs');
    await dlg.getByTestId('rs-reason-confirm').click();
    await expect(page.getByTestId('rs-rd-notice')).toContainText('Quarantine #12');
    expect(quarantines).toEqual([
      { snapshotId: 77, cause: 'badData', reason: 'Broker re-sent March 2021 with wrong highs' },
    ]);
  });

  // --- group C: reproductions, memory, runs counts, cost scenarios, usability (items 5, 6, 10, 14, 15) ---
  // @@GROUP-C@@
  const reproductionReport = (sourceRunId: number, reproductionRunId: number, role: string) => ({
    id: 5,
    sourceRunId,
    reproductionRunId,
    status: 'Matched',
    firstDivergenceStage: null,
    sourceWorkerId: 'w1',
    replayWorkerId: 'w2',
    sameWorkerProcess: false,
    createdAtUtc: '2026-12-16T11:00:00Z',
    role,
    reproductionRunState: 'Completed',
    errorMessage: null,
    report: {
      status: 'Matched',
      tolerances: { probability: 1e-9, metric: 1e-9, requireIdenticalModels: false },
      sourceRuntime: 'pine:1',
      replayRuntime: 'pine:1',
      trialsCompared: 1,
      foldsCompared: 3,
      rowsCompared: 12,
      rowsMatched: 12,
      decisionsCompared: 12,
      decisionsMatched: 12,
      maxRawDifference: 0,
      maxCalibratedDifference: 0,
      maxMetricDifference: 0,
      modelDigestMismatches: 0,
      firstDivergence: null,
      notes: [],
    },
  });
  const reproductionPush = (status: string) => ({
    id: '6f1b3c1e-0000-4000-8000-000000000001',
    tenantId: 1,
    eventId: 91,
    dedupeKey: 'reproduction.completed:77',
    kind: 'reproduction.completed',
    studyId: 7,
    reproductionRunId: 77,
    sourceRunId: 41,
    status,
    firstDivergenceStage: null,
    rowsCompared: 12,
    rowsMatched: 12,
    atUtc: '2026-12-16T11:05:00Z',
    summary: `Reproduction run 77 of run 41: ${status}`,
  });

  test('reproduction (#11): the verdict appears live on the SOURCE run from a researchStudioReproduction push — no reload', async ({
    page,
  }) => {
    let published = false;
    const engine = await mockStudio(page, {
      extra: ({ path, method }) => {
        if (path === '/runs/41/reproduce' && method === 'POST')
          return { json: ok(77, 'Reproduction queued') };
        if (path === '/runs/41/reproductions')
          return { json: ok(published ? [reproductionReport(41, 77, 'source')] : []) };
        return undefined;
      },
    });
    const hub = await mockTradingHub(page);
    await openStudy(page, 'results');
    await hub.connected;
    await page
      .getByRole('button', { name: /candidate\/trees/ })
      .first()
      .click();
    // Follow-up 2026-12-23: insights are the model's own sub-tab.
    await page.getByTestId('rs-model-insights').click();
    const insights = page.getByTestId('rs-run-insights');
    await insights.getByTestId('rs-insight-reproduce').click();
    await insights.getByTestId('rs-reproduce').click();
    await page
      .getByRole('dialog', { name: 'Reproduce this run' })
      .getByRole('button', { name: 'Reproduce this run' })
      .click();
    // Queued, no report yet: a pending card and the live note — never "not reproduced yet".
    await expect(insights.getByTestId('rs-reproduction-queued')).toContainText('#77');
    await expect(insights.getByTestId('rs-reproduction-watch')).toContainText('Live');
    const reads = () => engine.calls.filter((c) => c.path === '/runs/41/reproductions').length;
    await page.waitForTimeout(300);
    const before = reads();
    // The worker published the report: the push tickles ONE catch-up read and the verdict shows.
    published = true;
    hub.push('researchStudioReproduction', reproductionPush('Matched'));
    await expect(insights.getByTestId('rs-reproduction-verdict')).toHaveText('Matched');
    expect(reads()).toBe(before + 1);
    await expect(insights.getByTestId('rs-reproduction-queued')).toHaveCount(0);
    await expect(insights.getByTestId('rs-reproduction-watch')).toHaveCount(0);
    await expect(insights.getByText('12 of 12 matched').first()).toBeVisible();
  });

  test('reproduction (#11): the REPRODUCTION run shows its parity section — Pending, then the verdict live', async ({
    page,
  }) => {
    let published = false;
    const REPRO = {
      ...RUN,
      id: 77,
      kind: 'Reproduction',
      status: 'Running',
      stage: 'fitting',
      progressDone: 4,
      trials: [],
      summary: null,
    };
    await mockStudio(page, {
      extra: ({ path, method }) => {
        if (path === '/studies/7/runs' && method === 'GET')
          return {
            json: ok([published ? { ...REPRO, status: 'Completed', stage: 'done' } : REPRO, RUN]),
          };
        if (path === '/runs/77')
          return { json: ok(published ? { ...REPRO, status: 'Completed' } : REPRO) };
        if (path.startsWith('/runs/77/events'))
          return { json: ok({ events: [], nextAfter: 0, more: false }) };
        if (path === '/runs/77/reproductions')
          return {
            json: ok(
              published
                ? [reproductionReport(41, 77, 'reproduction')]
                : [
                    {
                      id: 0,
                      sourceRunId: 41,
                      reproductionRunId: 77,
                      status: 'Pending',
                      firstDivergenceStage: null,
                      sourceWorkerId: null,
                      replayWorkerId: null,
                      sameWorkerProcess: false,
                      createdAtUtc: '2026-12-16T11:00:00Z',
                      report: null,
                      role: 'reproduction',
                      reproductionRunState: 'Running',
                      errorMessage: null,
                    },
                  ],
            ),
          };
        return undefined;
      },
    });
    const hub = await mockTradingHub(page);
    await openStudy(page, 'results');
    await hub.connected;
    await page.getByRole('button', { name: /#77 · rev 2/ }).click();
    await expect(page.getByTestId('rs-run-kind-reproduction')).toBeVisible();
    const parity = page.getByTestId('rs-reproduction-parity');
    await expect(parity.getByTestId('rs-reproduction-verdict')).toHaveText('Pending — run running');
    await expect(parity.getByTestId('rs-reproduction-pending')).toContainText('source run #41');
    await expect(parity.getByRole('button', { name: 'Open source run #41' })).toBeVisible();
    // A reproduction run is never offered "Reproduce this run".
    await expect(parity.getByTestId('rs-reproduce')).toHaveCount(0);
    published = true;
    hub.push('researchStudioReproduction', reproductionPush('Matched'));
    await expect(parity.getByTestId('rs-reproduction-verdict')).toHaveText('Matched');
    await expect(parity.getByText('12 of 12 matched').first()).toBeVisible();
  });

  test('memory admission (#12): run details and the measured-cost table show memory next to time, with the basis', async ({
    page,
  }) => {
    const MEASURED = {
      ...RUN,
      state: 'completed',
      admission: {
        outerFits: 12,
        candidates: 4,
        folds: 3,
        estimatedBars: 60000,
        featureColumns: 2,
        estimatedSeconds: 120,
        estimatedMemoryMb: 1100,
        basis: 'p90 of 4 completed runs',
        secondsPerFitObserved: 9.5,
        samplesObserved: 4,
        queuedAhead: 0,
        estimatedAtUtc: '2026-12-15T09:00:00Z',
        memoryBasis: 'p90 of 4 completed runs',
        memoryBaselineMb: 800,
        memoryMbPerMillionCells: 300,
        memoryCells: 1_000_000,
        memorySamplesObserved: 4,
      },
      resourceUsage: {
        outcome: 'completed',
        attempt: 1,
        worker: 'w1',
        slot: 1,
        slotLimit: 2,
        runningTrainingAtClaim: 0,
        queueWaitSeconds: 1,
        wallSeconds: 60,
        cpuSeconds: 55,
        allocatedMb: 400,
        peakWorkingSetMb: 1320,
        fitsExecuted: 12,
        fitsReused: 0,
        estimatedSeconds: 120,
        actualOverEstimate: 0.5,
        estimatedMemoryMb: 1100,
        cancellationMilliseconds: null,
        traceId: 'trace-1',
        finishedAtUtc: '2026-12-15T09:10:00Z',
        workingSetAtStartMb: 790,
        memoryActualOverEstimate: 1.2,
      },
    };
    await mockStudio(page, {
      extra: ({ path, method }) => {
        if (path === '/studies/7/runs' && method === 'GET') return { json: ok([MEASURED]) };
        if (path === '/runs/41') return { json: ok(MEASURED) };
        return undefined;
      },
    });
    await openStudy(page, 'results');
    await page
      .getByRole('button', { name: /candidate\/trees/ })
      .first()
      .click();
    // Follow-up 2026-12-23: insights are the model's own sub-tab.
    await page.getByTestId('rs-model-insights').click();
    const insights = page.getByTestId('rs-run-insights');
    await insights.getByTestId('rs-insight-resources').click();
    const used = insights.getByTestId('rs-run-resources');
    await expect(used.getByRole('row', { name: /Actual ÷ estimate \(memory\)/ })).toContainText(
      '1.20×',
    );
    await expect(used.getByRole('row', { name: /Actual ÷ estimate \(time\)/ })).toContainText(
      '0.50×',
    );
    await expect(used.getByRole('row', { name: /Working set at start/ })).toContainText('790 MB');
    await expect(
      insights.getByTestId('rs-run-admission').getByRole('row', { name: /Memory basis/ }),
    ).toContainText('p90 of 4 completed runs (history: measured peaks)');
    await expect(insights.getByTestId('rs-run-state')).toContainText(
      'Peak memory was 1.20× its memory estimate',
    );
    // Models tab: the measured-cost table carries estimated memory, peak and memory's actual ÷ estimate.
    await page.getByRole('tab', { name: 'Models' }).click();
    const measured = page.getByTestId('rs-models-measured');
    await expect(
      measured.getByRole('columnheader', { name: 'Actual ÷ estimate (memory)' }),
    ).toBeVisible();
    const row = measured.getByRole('row', { name: /#41/ });
    await expect(row).toContainText('1100 MB');
    await expect(row).toContainText('1.20×');
    await expect(row.getByTestId('rs-measured-memory-basis')).toContainText(
      'p90 of 4 completed runs',
    );
  });

  test('studies list (#10): Runs shows the breakdown accessibly and re-reads live when runs are queued', async ({
    page,
  }) => {
    let runs = 6;
    const study = () => ({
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
      runCount: runs,
      runCounts: {
        development: runs - 2,
        finalEvaluation: 1,
        reproduction: 1,
        queued: runs - 6,
        running: 0,
        completed: 6,
        failed: 0,
        cancelled: 0,
      },
      trialCount: 1,
      lastRunStatus: runs > 6 ? 'Queued' : 'Completed',
      lastRunQueuedAtUtc: null,
    });
    const engine = await mockStudio(page, {
      extra: ({ path }) =>
        path === '/studies/list'
          ? {
              json: ok({
                pager: {
                  totalItemCount: 1,
                  currentPage: 1,
                  itemCountPerPage: 20,
                  pageNo: 1,
                  pageSize: 20,
                  filter: null,
                },
                data: [study()],
              }),
            }
          : undefined,
    });
    const hub = await mockTradingHub(page);
    await page.goto('/research-studio');
    const cell = page.getByTestId('rs-run-count').first();
    await expect(cell).toHaveText('6', { timeout: 20_000 });
    await expect(cell).toHaveAttribute(
      'aria-label',
      '6 runs: 4 development, 1 final evaluation, 1 reproduction · 6 completed',
    );
    await hub.connected;
    await page.waitForTimeout(500);
    const reads = () => engine.calls.filter((c) => c.path === '/studies/list').length;
    const before = reads();
    // Two runs queued from another tab: the activity pushes are one debounced re-read, the count follows.
    runs = 8;
    hub.push('researchStudioActivity', {
      tenantId: 1,
      studyId: 7,
      eventId: 120,
      kind: 'run.queued',
      subjectType: 'run',
      subjectId: 80,
      summary: 'Run 80 queued',
      atUtc: '2026-12-16T12:00:00Z',
    });
    hub.push('researchStudioActivity', {
      tenantId: 1,
      studyId: 7,
      eventId: 121,
      kind: 'run.queued',
      subjectType: 'run',
      subjectId: 81,
      summary: 'Run 81 queued',
      atUtc: '2026-12-16T12:00:01Z',
    });
    await expect(cell).toHaveText('8');
    await expect(cell).toHaveAttribute('aria-label', /2 queued/);
    expect(reads()).toBe(before + 1);
  });

  test("cost scenarios (#14): the engine's threshold, trades and no-trades reason are shown, not derived ones", async ({
    page,
  }) => {
    const replay = {
      ...SCENARIO_REPLAY,
      threshold: 0.65,
      thresholdKind: 'decisionThreshold',
      trades: 0,
      opportunities: 12,
      noTradesReason:
        'No stored out-of-sample score reached the threshold 0.65 on 12 repriced decisions: the scenario took no trades.',
      result: {
        ...SCENARIO_REPLAY.result,
        trials: [
          {
            ...SCENARIO_REPLAY.result.trials[0],
            baseNetR: 0,
            scenarioNetR: 0,
            threshold: 0.65,
            trades: 0,
            opportunities: 12,
            takeAllTrades: 9,
          },
        ],
      },
    };
    let replayed = false;
    await mockStudio(page, {
      extra: ({ path, method }) => {
        if (path === '/data-sources') return { json: ok(DATA_SOURCES) };
        if (path === '/runs/41/cost-scenarios' && method === 'GET')
          return { json: ok(replayed ? [replay] : []) };
        if (path === '/runs/41/cost-scenarios' && method === 'POST') {
          replayed = true;
          return { json: ok([replay]) };
        }
        if (path === '/runs/41/dataset')
          return { json: ok({ runId: 41, snapshots: [], sideInputs: [] }) };
        return undefined;
      },
    });
    await openStudy(page, 'data');
    const cs = page.getByTestId('rs-cost-scenarios');
    await cs.getByTestId('rs-cs-run').selectOption({ index: 1 });
    await cs.getByTestId('rs-cs-adhoc-id').fill('wide');
    await cs.getByTestId('rs-cs-adhoc-spread').fill('3');
    await cs.getByTestId('rs-cs-replay').click();
    await page
      .getByRole('dialog', { name: 'Replay cost scenarios' })
      .getByRole('button', { name: 'Replay and record' })
      .click();
    const results = cs.getByTestId('rs-cs-results');
    await expect(results).toContainText('0 of 12');
    const why = cs.getByTestId('rs-cs-why-candidate/trees');
    await expect(why).toContainText(
      'No stored out-of-sample score reached the threshold 0.65 on 12 repriced decisions',
    );
    await expect(why).toContainText('Taking every opportunity would have traded 9 times.');
    await expect(why).toContainText('Lower evaluation.decisionThreshold');
    await expect(cs.getByTestId('rs-cs-summary-1')).toContainText(
      '0 trade(s) of 12 repriced decision(s) at decisionThreshold 0.65.',
    );
  });

  test('usability (#15): an abandoned task is timed to its abandonment mark, as the engine reports it', async ({
    page,
  }) => {
    await mockStudio(page, {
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
                  marks: 4,
                  mistakes: 0,
                  tasksMarkedCompleted: 0,
                },
              ],
            }),
          };
        if (path === '/usability/sessions/69/report')
          return {
            json: ok({
              sessionId: 69,
              protocol: 't16/v1',
              participant: 'p-06',
              assistiveTechnology: null,
              startedAtUtc: '2026-12-14T10:00:00Z',
              endedAtUtc: '2026-12-14T11:00:00Z',
              tasks: [
                {
                  task: 'create-study',
                  title: 'Create a study from the starter template',
                  targetMinutes: 5,
                  status: 'abandoned',
                  startedAtUtc: '2026-12-14T10:00:00Z',
                  completedAtUtc: null,
                  elapsedSeconds: 312,
                  withinTarget: false,
                  completedBy: null,
                  mistakes: 0,
                  assists: 1,
                  notes: [],
                  abandonedAtUtc: '2026-12-14T10:05:12Z',
                  elapsedUntil: 'abandoned',
                },
                {
                  task: 'explain-abstention',
                  title: 'Explain an abstention',
                  targetMinutes: 8,
                  status: 'open',
                  startedAtUtc: '2026-12-14T10:05:12Z',
                  completedAtUtc: null,
                  elapsedSeconds: 600,
                  withinTarget: false,
                  completedBy: null,
                  mistakes: 0,
                  assists: 0,
                  notes: [],
                  abandonedAtUtc: null,
                  elapsedUntil: 'sessionEnded',
                },
              ],
              completed: 0,
              mistakes: 0,
              accessibilityFeedback: [],
              totalSeconds: 3600,
            }),
          };
        return undefined;
      },
    });
    await page.goto('/research-studio/usability');
    await page.getByRole('button', { name: 'Open session 69' }).click({ timeout: 20_000 });
    const abandoned = page.getByTestId('rs-us-task-create-study');
    await expect(abandoned).toContainText('5:12 until abandoned at 10:05:12 UTC');
    await expect(abandoned).not.toContainText('not timed');
    await expect(abandoned).toContainText('n/a (abandoned)');
    await expect(page.getByTestId('rs-us-task-explain-abstention')).toContainText(
      '10:00 until the session ended (never completed)',
    );
  });

  // --- group D: mined features, owners, examples, qualify, release gates (items 4, 7, 12, 13, 16) ---
  // @@GROUP-D@@

  test('D: copying a mined cross-asset feature adds its context series (step 3) and a second copy is refused', async ({
    page,
  }) => {
    const MINED = {
      id: 732,
      name: 'usdchf-lead',
      symbol: 'EURUSD',
      timeframe: 'H1',
      status: 'Promoted',
      expressionJson: '{}',
      expressionHash: 'h',
      expressionDigest: 'd',
      nodeCount: 7,
      depth: 3,
      lookback: 20,
      trainingIc: 0.05,
      validationIc: 0.03,
      liveIc: null,
      forwardReturnHorizonBars: 24,
      minedAt: '2026-11-01T00:00:00Z',
      promotedAt: null,
      retiredAt: null,
      translatable: false,
      translationNote: 'cross-asset leaves (USDCHF)',
      evaluatorVersion: 'symbolic/3',
    };
    const copies: unknown[] = [];
    const engine = await mockStudio(page, {
      extra: ({ path, method, body }) => {
        if (path === '/mined-features' && method === 'GET') return { json: ok([MINED]) };
        if (path === '/mined-features/732/copy-as-draft' && method === 'POST') {
          copies.push(body);
          if (copies.length > 1)
            return {
              json: fail(
                "Mined feature 'usdchf_lead' cannot be copied into a valid draft: feature usdchf_lead is already declared.",
              ),
            };
          // The engine's text-preserving steps: 1 = metadata, 2 = native element, 3 = the context series.
          const before = engine.savedDraft.studyJson;
          const s1 = {
            step: 1,
            offset: before.indexOf('} },') + 1,
            text: ', "metadata": { "usdchf_lead": { "source": "symbolic" } }',
          };
          const t1 = before.slice(0, s1.offset) + s1.text + before.slice(s1.offset);
          const s2 = {
            step: 2,
            offset: t1.indexOf(', "metadata"'),
            text: ', "native": [ { "name": "usdchf_lead" } ]',
          };
          const t2 = t1.slice(0, s2.offset) + s2.text + t1.slice(s2.offset);
          const s3 = {
            step: 3,
            offset: t2.indexOf('"warmupBars": 250') + '"warmupBars": 250'.length,
            text: ', "contextSeries": [ { "id": "usdchf", "symbol": "USDCHF", "timeframe": "H1" } ]',
          };
          const after = t2.slice(0, s3.offset) + s3.text + t2.slice(s3.offset);
          engine.savedDraft = { ...engine.savedDraft, studyJson: after };
          engine.draftVersion = 4;
          return {
            json: ok({
              studyId: 7,
              draftVersion: 4,
              outputName: 'usdchf_lead',
              translation: 'native',
              reason: 'cross-asset leaves',
              verifiedBars: 0,
              maxRelativeError: null,
              provenance: { source: 'symbolic', sourceId: 732 },
              draftStudyJson: after,
              draftFeatureSource: engine.savedDraft.featureSource,
              textPreserving: true,
              // wire order is not step order
              insertions: [s3, s1, s2],
              contextSeriesAdded: [{ id: 'usdchf', symbol: 'USDCHF', timeframe: 'H1' }],
              contextSeriesAlreadyDeclared: [],
            }),
          };
        }
        return undefined;
      },
    });
    await openStudy(page, 'featureStudio');
    await page
      .getByTestId('rs-feature-studio')
      .getByRole('button', { name: 'Mined features' })
      .click();
    const mf = page.getByTestId('rs-mined-features');
    await mf.getByTestId('rs-mf-load').click();
    await mf.getByTestId('rs-mf-copy-732').click();
    await page
      .getByRole('dialog', { name: 'Copy mined feature #732 into this study' })
      .getByRole('button', { name: 'Copy into the saved draft' })
      .click();
    const result = mf.getByTestId('rs-mf-result');
    await expect(result).toContainText('3 insertion(s) in 3 step(s)');
    await expect(result).toContainText(
      'Added context series USDCHF H1 (id “usdchf”) to dataset.contextSeries so the feature can read it.',
    );
    // the replay matched the engine's text: nothing "adopted"
    await expect(result).not.toContainText('adopted');
    // the page adopted the saved draft (with the context series), comments kept
    await page.getByRole('tab', { name: 'Study' }).click();
    await page.getByRole('radio', { name: 'Source' }).click();
    const doc = page.locator('#study-json');
    await expect(doc).toHaveValue(/"contextSeries": \[ \{ "id": "usdchf", "symbol": "USDCHF"/);
    await expect(doc).toHaveValue(/\/\/ hand-written: this comment must survive visual edits/);
    // copying it again is refused by the engine — shown, nothing changed
    await page.getByRole('tab', { name: 'Feature studio' }).click();
    await page
      .getByTestId('rs-feature-studio')
      .getByRole('button', { name: 'Mined features' })
      .click();
    // The tab was left, so the panel is new: the catalogue is read again.
    await mf.getByTestId('rs-mf-load').click();
    await mf.getByTestId('rs-mf-copy-732').click();
    await page
      .getByRole('dialog', { name: 'Copy mined feature #732 into this study' })
      .getByRole('button', { name: 'Copy into the saved draft' })
      .click();
    const refusal = mf.getByTestId('rs-mf-refusal');
    await expect(refusal).toContainText('already declared');
    await expect(refusal).toContainText('Nothing was changed.');
    await expect(mf.getByTestId('rs-mf-result')).toHaveCount(0);
    expect(copies).toHaveLength(2);
    expect(copies[1]).toMatchObject({ studyId: 7, draftVersion: 4 });
  });

  test('D: release moves are gated by the engine’s structured transitionGates, reason beside the button', async ({
    page,
  }) => {
    const release = {
      id: 55,
      researchStudyId: 7,
      trialId: 501,
      revisionNumber: 2,
      candidateKey: 'candidate/linear',
      symbol: 'EURUSD',
      timeframe: 'H1',
      status: 'Shadow',
      statusReason: null,
      trainingCutoffUtc: '2024-01-01T00:00:00Z',
      bundleHash: 'abc',
      parity: null,
      protocol: null,
      predecessorReleaseId: null,
      history: [],
      createdBy: 'e2e',
      createdAtUtc: '2026-12-10T00:00:00Z',
      shadowStartedAtUtc: '2026-12-11T00:00:00Z',
      paperStartedAtUtc: null,
      releasedAtUtc: null,
      endedAtUtc: null,
      version: 3,
      scores: null,
      pineUsage: 'lascodia.ml.score("x")',
      // a sentence that, parsed, would allow the move: the structured gate must win
      nextStepRequirements: ['Paper: at least 1 shadow decisions with ≥ 1% scored.'],
      transitionGates: [
        {
          target: 'Paper',
          met: false,
          requirements: [
            {
              key: 'shadowDecisions',
              label: 'Shadow decisions recorded',
              actual: 12,
              required: 48,
              unit: 'decisions',
              met: false,
            },
            {
              key: 'shadowCoverage',
              label: 'Shadow decisions scored',
              actual: 0.97,
              required: 0.95,
              unit: 'ratio',
              met: true,
            },
          ],
        },
      ],
    };
    await mockStudio(page, {
      extra: ({ path }) => {
        if (path === '/studies/7/releases') return { json: ok([release]) };
        if (path === '/releases/55/scores') return { json: ok([]) };
        return undefined;
      },
    });
    await openStudy(page, 'releases');
    const move = page.getByTestId('rs-rel-action-Paper');
    await expect(move).toBeDisabled();
    const gate = page.getByTestId('rs-rel-gate-Paper');
    await expect(gate).toContainText('Move to paper — Not yet: 36 more shadow decisions needed.');
    await expect(gate).toContainText('Shadow decisions recorded: 12 of 48 decisions');
    await expect(gate).toContainText('Shadow decisions scored: 97.0% of ≥ 95% ✓');
    await expect(move).toHaveAttribute('aria-describedby', 'rs-rel-gate-55-Paper');
  });
});

test.describe('review fixes (run decisions, finding 3)', () => {
  test('a prediction opens the run decision as the run saw it — any decision, its own bars, values, folds and prediction', async ({
    page,
  }) => {
    const engine = await mockStudio(page);
    await openStudy(page, 'results');
    await expect(page.getByRole('button', { name: 'candidate/trees', exact: true })).toBeVisible();
    await page.getByTestId('rs-model-preds').click(); // predictions are a sub-tab (follow-up 2026-12-23)
    await page.getByRole('button', { name: 'Inspect bar' }).first().click();
    const rd = page.getByTestId('rs-run-decision');
    await expect(rd).toContainText('row #30', { timeout: 10_000 });
    // Never the draft preview: no preview request, no page banner.
    expect(engine.calls.some((c) => c.path === '/studies/7/preview')).toBe(false);
    await expect(page.getByText('not inside the preview window')).toHaveCount(0);
    await expect(rd.getByTestId('rs-rd-title')).toContainText('development run #41 · revision 1');
    await expect(rd.getByTestId('rs-rd-verification')).toContainText('Proven');
    await expect(rd.getByTestId('rs-rd-prediction')).toContainText('Scored');
    await expect(rd.getByTestId('rs-rd-prediction')).toContainText('Fold 1');
    // The model's values ARE the trace's inputs (one source: compression 0.704139 in both).
    await expect(rd.getByTestId('rs-rd-features')).toContainText('0.704139');
    await expect(rd.getByTestId('rs-rd-inputs')).toContainText('0.704139');
    await expect(rd.getByTestId('rs-rd-folds')).toContainText('purged from the fit rows');
    await expect(rd.getByTestId('rs-rd-target')).toContainText('at the close of the bar opening');
  });

  test('a holdout decision of a final evaluation opens; a sealed one is refused IN the inspector, and the next opens cleanly', async ({
    page,
  }) => {
    await mockStudio(page, {
      extra: ({ path }) => {
        if (path === '/trials/501/decisions/30')
          return {
            json: ok(
              trialDecision(30, { runKind: 'FinalEvaluation', runId: 44, revisionNumber: 2 }),
            ),
          };
        if (path === '/trials/501/decisions/31')
          return {
            json: fail(
              'holdout.sealed: these rows reach the unspent holdout [2024-01-01, 2025-01-01) declared by study #7 revision 2 of the same study family; holdout rows are never served before its final evaluation.',
              '-11',
            ),
          };
        return undefined;
      },
    });
    await openStudy(page, 'results');
    await expect(page.getByRole('button', { name: 'candidate/trees', exact: true })).toBeVisible();
    await page.getByTestId('rs-model-preds').click(); // predictions are a sub-tab (follow-up 2026-12-23)
    const inspect = page.getByRole('button', { name: 'Inspect bar' });
    await inspect.nth(1).click();
    const rd = page.getByTestId('rs-run-decision');
    await expect(rd.getByTestId('rs-rd-refusal-holdoutSealed')).toContainText('unspent holdout', {
      timeout: 10_000,
    });
    await inspect.nth(0).click();
    await expect(rd.getByTestId('rs-rd-title')).toContainText('final evaluation #44 · revision 2');
    await expect(rd).toContainText('Final evaluation (holdout, spent)');
    // The earlier refusal is gone (never a stale error).
    await expect(rd.getByTestId('rs-rd-refusal-holdoutSealed')).toHaveCount(0);
    await rd.getByRole('button', { name: 'Close the decision inspector' }).click();
    await expect(rd).toHaveCount(0);
  });
});

test.describe('review fixes (axe at 200% zoom)', () => {
  async function axe(page: Page, label: string) {
    const results = await new AxeBuilder({ page })
      .include('main')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      // Token colours are judged by the design review, as in e2e/a11y.spec.ts.
      .disableRules(['color-contrast'])
      .analyze();
    expect
      .soft(results.violations, `${label}: ${JSON.stringify(results.violations, null, 2)}`)
      .toEqual([]);
  }

  /** axe reports a table that scrolls by itself only when the font makes it too wide; this holds with every font. */
  async function tablesInRegions(page: Page, label: string) {
    const outside = await page
      .locator('main table.tbl')
      .evaluateAll((tables) =>
        tables
          .filter(
            (t) =>
              getComputedStyle(t).overflowX !== 'visible' ||
              t.parentElement?.matches(
                '.rk-table-wrap[tabindex="0"][role="region"][aria-label]',
              ) !== true,
          )
          .map((t) => t.textContent?.trim().slice(0, 60)),
      );
    expect.soft(outside, `${label}: tables outside a focusable scroll region`).toEqual([]);
  }

  test('the studies list, every editor tab and the run decision inspector have no WCAG 2.1 AA violations at 720 px', async ({
    page,
  }) => {
    await mockStudio(page);
    await page.setViewportSize({ width: 720, height: 450 });
    await openStudy(page);
    const tablist = page.getByRole('tablist', { name: 'Study workspace' });
    const names = (await tablist.getByRole('tab').allInnerTexts()).map((n) => n.trim());
    expect(names).toHaveLength(15);
    for (const name of names) {
      await tablist.getByRole('tab', { name, exact: true }).click();
      await page.waitForTimeout(200);
      await axe(page, `tab ${name}`);
      await tablesInRegions(page, `tab ${name}`);
    }
    await tablist.getByRole('tab', { name: 'Runs & results', exact: true }).click();
    await page.getByTestId('rs-model-preds').click(); // predictions are a sub-tab (follow-up 2026-12-23)
    await page.getByRole('button', { name: 'Inspect bar' }).first().click();
    await expect(page.getByTestId('rs-run-decision')).toContainText('row #30', { timeout: 10_000 });
    await axe(page, 'run decision inspector');
    await tablesInRegions(page, 'run decision inspector');
    await page.goto('/research-studio');
    await expect(page.getByRole('heading', { name: 'Research Studio' }).first()).toBeVisible();
    await page.waitForTimeout(500);
    await axe(page, 'studies list');
  });
  test('re-review B4: the populated Notebooks tab (quota, sessions, long revision notes) has no violations at 720 px', async ({
    page,
  }) => {
    await mockStudio(page, {
      studyPatch: LONG_NOTE_REVISIONS,
      extra: ({ path }) => populatedNotebooks(path),
    });
    await page.setViewportSize({ width: 720, height: 450 });
    await openStudy(page, 'notebooks');
    await expect(page.getByTestId('rs-mi-revision').locator('option')).toHaveCount(3);
    await expect(page.getByTestId('rs-nb-session-12')).toBeVisible();
    await axe(page, 'populated Notebooks tab');
    // The quota confirmation before a session starts (re-review B3) too.
    await page.getByRole('button', { name: 'Open in notebook…' }).click();
    await expect(page.getByTestId('rs-nb-quota-sessions')).toBeVisible();
    const results = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .disableRules(['color-contrast'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});

// ── Production RE-review 2026-12-16 (B1–B6; engine contracts mocked as the engine agent ships them) ───────────────

/** The family's holdout reservation as `GET studies/{id}/holdouts` sends it (re-review B2 contract). */
function holdoutReservation(over: Record<string, unknown> = {}) {
  return {
    id: 3,
    studyId: 12,
    researchStudyId: 12,
    isThisStudy: false,
    revisionId: 1203,
    revisionNumber: 3,
    lineageRootId: 7,
    symbol: 'EURUSD',
    timeframe: 'H1',
    holdoutFromUtc: '2024-01-01T00:00:00Z',
    holdoutToExclusiveUtc: '2025-01-01T00:00:00Z',
    candidate: 'candidate/linear',
    candidateKey: 'candidate/linear',
    controlKey: 'control/linear',
    protocolHash: 'p',
    status: 'Completed',
    spent: true,
    inProgress: false,
    createdBy: 'Ada (u2)',
    createdAtUtc: '2026-12-16T11:00:00Z',
    reservedBy: 'Ada (u2)',
    reservedAtUtc: '2026-12-16T11:00:00Z',
    completedAtUtc: '2026-12-16T11:18:00Z',
    consumedAtUtc: '2026-12-16T11:18:00Z',
    errorMessage: null,
    runId: 88,
    result: null,
    ...over,
  };
}

/** `GET notebooks/quota` (re-review B3 contract: sessions[], full, fullReason beside the W9 fields). */
function notebookQuota(over: Record<string, unknown> = {}) {
  return {
    activeSessions: 1,
    maxSessions: 1,
    maxActiveSessions: 1,
    sessions: [
      {
        id: 12,
        status: 'Running',
        expiresAtUtc: '2026-12-16T19:30:00Z',
        mine: false,
        ownerDisplayName: null,
        studyId: null,
      },
    ],
    full: true,
    fullReason: 'All 1 notebook session(s) of the organisation are in use.',
    cpuMinutesThisMonth: 186,
    cpuMinutesPerMonth: 12000,
    storageBytes: 136 * 1024,
    storageLimitBytes: 512 * 1024 * 1024,
    notebooksAllowedByPolicy: true,
    computedAtUtc: '2026-12-16T18:00:00Z',
    ...over,
  };
}

const LONG_NOTE =
  'Claude review — volatility compression beyond momentum on EURUSD H1, horizon 24, ATR barriers 2/1, small compute for the usability review';

/** A Notebooks tab with content (the production one): quota, sessions, imports, the trainer contract, long notes. */
function populatedNotebooks(path: string) {
  if (path === '/notebooks/quota')
    return {
      json: ok(
        notebookQuota({ full: false, fullReason: null, maxSessions: 2, maxActiveSessions: 2 }),
      ),
    };
  if (path === '/notebooks')
    return {
      json: ok([
        {
          id: 12,
          researchStudyId: 7,
          status: 'Running',
          requestedBy: 'e2e',
          image: 'lascodia/studio-notebook@sha256:0123456789abcdef0123456789abcdef',
          cpuLimit: 2,
          memoryMb: 4096,
          requestedAtUtc: '2026-12-16T17:30:00Z',
          expiresAtUtc: '2026-12-16T19:30:00Z',
          startedAtUtc: '2026-12-16T17:31:00Z',
          endedAtUtc: null,
          stopReason: null,
          url: 'https://notebooks.example/sessions/12',
        },
      ]),
    };
  if (path === '/studies/7/model-imports') return { json: ok([]) };
  if (path === '/custom-trainers/contract')
    return {
      json: ok({
        version: '1.0',
        inputs: 'fit rows',
        outputs: 'model',
        methods: ['fit'],
        artifactFormats: ['onnx', 'treeEnsembleJson'],
        formatSchemas: {},
        limits: { maxBytes: 10_000_000 },
        protocol: [],
        rules: [],
      }),
    };
  return undefined;
}

const LONG_NOTE_REVISIONS = {
  revisions: [
    {
      id: 902,
      revisionNumber: 2,
      parentRevisionId: 901,
      contentHash: 'aaaaaaaaaaaa',
      note: LONG_NOTE,
      createdBy: 'e2e',
      createdAtUtc: '2026-12-15T08:00:00Z',
    },
    {
      id: 901,
      revisionNumber: 1,
      parentRevisionId: null,
      contentHash: 'bbbbbbbbbbbb',
      note: `${LONG_NOTE} (first draft)`,
      createdBy: 'e2e',
      createdAtUtc: '2026-12-10T08:00:00Z',
    },
  ],
};

test.describe('re-review fixes', () => {
  test('B1: a run decision and training examples served on a newer runtime say proven identical; a refusal names the failed proof', async ({
    page,
  }) => {
    const t0 = Date.parse('2020-03-02T00:00:00Z');
    const runtimes = {
      runtimeMatched: false,
      runtimeChanged: true,
      runRuntime: 'rt:1.0.0+1a82020c/710d9be1bd04|studio-learners/3',
      currentRuntime: 'rt:1.0.0+5ee8844a/3eddec9be670|studio-learners/3',
    };
    await mockStudio(page, {
      extra: ({ path, url }) => {
        if (path === '/trials/501/decisions/30') {
          const d = trialDecision(30);
          return { json: ok({ ...d, verification: { ...d.verification, ...runtimes } }) };
        }
        if (path === '/trials/501/decisions/31')
          return {
            json: fail(
              'examples.unverified: foldRowDigests: fold 1’s rebuilt rows do not match the row digests the run stored.',
            ),
          };
        if (path === '/trials/501/examples') {
          if (url.searchParams.get('partition') === 'test')
            return {
              json: fail(
                'examples.unverified: storedPredictions: fold 1’s stored model does not re-score row #30 to its stored score.',
              ),
            };
          const p = trialExamplesPage('fit', new Date(t0 + 31 * 3_600_000).toISOString());
          return { json: ok({ ...p, verification: { ...p.verification, ...runtimes } }) };
        }
        return undefined;
      },
    });
    await openStudy(page, 'results');
    await expect(page.getByRole('button', { name: 'candidate/trees', exact: true })).toBeVisible();
    await page.getByTestId('rs-model-preds').click(); // predictions are a sub-tab (follow-up 2026-12-23)
    const inspect = page.getByRole('button', { name: 'Inspect bar' });
    await inspect.nth(0).click();
    const rd = page.getByTestId('rs-run-decision');
    await expect(rd.getByTestId('rs-rd-verification')).toContainText(
      'Served on a newer engine runtime — proven identical',
      { timeout: 10_000 },
    );
    await expect(rd.getByTestId('rs-rd-runtime-change')).toContainText('rt:1.0.0+1a82020c');
    await expect(rd.getByTestId('rs-rd-runtime-change')).toContainText('rt:1.0.0+5ee8844a');
    await expect(rd.locator('[data-testid^="rs-rd-refusal-"]')).toHaveCount(0);
    await inspect.nth(1).click();
    await expect(rd.getByTestId('rs-rd-failed-proof')).toContainText('Fold row digests', {
      timeout: 10_000,
    });
    await expect(rd.getByTestId('rs-rd-refusal-unverified')).toContainText(
      'do not match the row digests the run stored',
    );
    await expect(rd.getByTestId('rs-rd-refusal-unverified')).not.toContainText('foldRowDigests:');

    await page.getByTestId('rs-model-links').getByTestId('rs-model-examples').click();
    const ex = page.getByTestId('rs-trial-examples');
    await expect(ex.getByTestId('rs-ex-verification')).toContainText(
      'Served on a newer engine runtime — proven identical',
      { timeout: 10_000 },
    );
    await ex.getByTestId('rs-ex-verification').locator('summary').click();
    await expect(ex.getByTestId('rs-ex-runtime-change')).toContainText('rt:1.0.0+1a82020c');
    await expect(ex.getByTestId('rs-ex-rows').locator('tbody tr')).toHaveCount(2);
    await ex.getByTestId('rs-ex-partition').selectOption('test');
    await expect(ex.getByTestId('rs-ex-failed-proof')).toContainText('Stored predictions', {
      timeout: 10_000,
    });
    await expect(ex.getByTestId('rs-ex-refusal-unverified')).toContainText(
      'does not re-score row #30',
    );
  });

  test('B2: a spent family holdout is shown with its reservation and final run — no evaluate action at all', async ({
    page,
  }) => {
    const engine = await mockStudio(page, {
      extra: ({ path }) =>
        path === '/studies/7/holdouts' ? { json: ok([holdoutReservation()]) } : undefined,
    });
    await openStudy(page, 'final');
    const spent = page.getByTestId('rs-final-spent');
    await expect(spent).toContainText('This holdout is already spent for the study family', {
      timeout: 10_000,
    });
    const rec = spent.getByTestId('rs-final-reservation');
    await expect(rec).toContainText('#3 · EURUSD H1 1 Jan 2024 – 1 Jan 2025');
    await expect(rec).toContainText('Completed');
    await expect(rec).toContainText('candidate/linear');
    await expect(rec).toContainText('revision 3 of study #12 (another study of this family)');
    await expect(rec).toContainText('by Ada (u2) on 16 Dec 2026, 11:00 UTC');
    await expect(page.getByRole('button', { name: /Evaluate on the holdout/ })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Confirm spending the holdout' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Spend holdout/ })).toHaveCount(0);
    expect(engine.calls.some((c) => c.method === 'POST' && c.path === '/studies/7/holdouts')).toBe(
      false,
    );
    // The final run of another study of the family opens in that study.
    await spent.getByTestId('rs-final-open-run').click();
    await expect(page).toHaveURL(/\/research-studio\/12\?tab=results&run=88$/);
  });

  test('B2: a reservation being spent (Running) is in progress — no evaluate action; an unspent window keeps the confirm path', async ({
    page,
  }) => {
    let holdouts: unknown[] = [
      holdoutReservation({
        id: 4,
        studyId: 7,
        researchStudyId: 7,
        isThisStudy: true,
        revisionId: 902,
        revisionNumber: 2,
        status: 'Running',
        spent: false,
        inProgress: true,
        completedAtUtc: null,
        runId: null,
      }),
    ];
    await mockStudio(page, {
      extra: ({ path }) => (path === '/studies/7/holdouts' ? { json: ok(holdouts) } : undefined),
    });
    await openStudy(page, 'final');
    const busy = page.getByTestId('rs-final-in-progress');
    await expect(busy).toContainText('being spent now', { timeout: 10_000 });
    await expect(busy).toContainText('revision 2 of this study');
    await expect(busy).toContainText('The final run has not been queued yet.');
    await expect(page.getByRole('button', { name: /Evaluate on the holdout/ })).toHaveCount(0);
    // Another market's reservation does not spend this window: the two-step confirm is offered.
    holdouts = [holdoutReservation({ symbol: 'GBPUSD' })];
    await page.getByRole('tab', { name: 'Releases', exact: true }).click();
    await page.getByRole('tab', { name: 'Final evaluation', exact: true }).click();
    await expect(page.getByTestId('rs-final-window')).toContainText('not yet spent', {
      timeout: 10_000,
    });
    await page.getByRole('button', { name: 'Evaluate on the holdout…' }).click();
    // UX redesign: the irreversible spend is a dialog that needs the typed word SPEND (focus on Cancel, nothing sent yet).
    const spend = page.getByRole('dialog', { name: 'Spend the holdout?' });
    await expect(spend).toBeVisible();
    await expect(spend.getByRole('button', { name: 'Cancel' })).toBeFocused();
    const confirmSpend = spend.getByRole('button', { name: /Spend holdout and evaluate/ });
    await expect(confirmSpend).toBeDisabled();
    await spend.getByTestId('typed-confirm').fill('SPEND');
    await expect(confirmSpend).toBeEnabled();
  });

  test('B2: unreadable reservations never offer the irreversible action', async ({ page }) => {
    await mockStudio(page, {
      extra: ({ path }) =>
        path === '/studies/7/holdouts'
          ? { json: { status: false, message: 'boom' }, status: 500 }
          : undefined,
    });
    await openStudy(page, 'final');
    await expect(page.getByTestId('rs-final-error')).toContainText(
      'not known whether this window is already spent',
      { timeout: 10_000 },
    );
    await expect(page.getByRole('button', { name: /Evaluate on the holdout/ })).toHaveCount(0);
  });

  test('B3: "Open in notebook" shows the organisation quota before confirming and disables confirm when full or unreadable', async ({
    page,
  }) => {
    let quota: { status?: number; json: unknown } = { json: ok(notebookQuota()) };
    const engine = await mockStudio(page, {
      extra: ({ path }) => (path === '/notebooks/quota' ? quota : undefined),
    });
    await openStudy(page);
    await page.getByRole('button', { name: 'Open in notebook…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Start a notebook session?' });
    const gate = dialog.getByTestId('rs-nb-quota-gate');
    await expect(gate.getByTestId('rs-nb-quota-sessions')).toContainText(
      '1 of 1 session in use — by another member (name not visible)',
    );
    await expect(gate.getByTestId('rs-nb-quota-frees')).toContainText('16 Dec 2026, 19:30 UTC');
    await expect(gate.getByTestId('rs-nb-quota-usage')).toContainText('186 of 12000');
    await expect(gate.getByTestId('rs-nb-quota-usage')).toContainText('136 KB of 512 MB');
    await expect(gate.getByTestId('rs-nb-quota-blocked')).toContainText('are in use');
    const confirm = dialog.getByRole('button', { name: 'Start the session' });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Unreadable: disabled, with a retry that reads again.
    quota = { status: 500, json: { status: false, message: 'boom' } };
    await page.getByRole('button', { name: 'Open in notebook…' }).click();
    await expect(dialog.getByTestId('rs-nb-quota-error')).toContainText(
      'The quota could not be read; retry.',
    );
    await expect(confirm).toBeDisabled();
    quota = {
      json: ok(
        notebookQuota({
          full: false,
          fullReason: null,
          activeSessions: 1,
          maxSessions: 2,
          maxActiveSessions: 2,
          sessions: [{ ...notebookQuota().sessions[0], mine: true, studyId: 7 }],
        }),
      ),
    };
    await dialog.getByTestId('rs-nb-quota-error').getByRole('button', { name: 'Retry' }).click();
    await expect(dialog.getByTestId('rs-nb-quota-sessions')).toContainText(
      '1 of 2 sessions in use — yours',
    );
    await expect(confirm).toBeEnabled();
    expect(engine.calls.some((c) => c.method === 'POST' && c.path === '/notebooks')).toBe(false);
  });

  test('B3: the studies page "Start notebook" asks with the quota too', async ({ page }) => {
    await mockStudio(page, {
      extra: ({ path }) =>
        path === '/notebooks/quota'
          ? {
              json: ok(
                notebookQuota({
                  sessions: [{ ...notebookQuota().sessions[0], ownerDisplayName: 'Ada Lovelace' }],
                }),
              ),
            }
          : undefined,
    });
    await page.goto('/research-studio');
    await page.getByTestId('rs-nb-start').click();
    const dialog = page.getByRole('dialog', { name: 'Start a notebook session?' });
    await expect(dialog.getByTestId('rs-nb-quota-sessions')).toContainText(
      '1 of 1 session in use — by Ada Lovelace',
    );
    await expect(dialog.getByRole('button', { name: 'Start the session' })).toBeDisabled();
  });

  test('B4: the populated Notebooks tab (long revision notes) does not scroll sideways at 200 % zoom', async ({
    page,
  }) => {
    await mockStudio(page, {
      studyPatch: LONG_NOTE_REVISIONS,
      extra: ({ path }) => populatedNotebooks(path),
    });
    await page.setViewportSize({ width: 720, height: 450 });
    await openStudy(page, 'notebooks');
    // The content this check is about must be there (the old test measured error states before it loaded).
    await expect(page.getByTestId('rs-mi-revision').locator('option')).toHaveCount(3);
    await expect(page.getByTestId('rs-nb-session-12')).toBeVisible();
    await expect(page.getByTestId('rs-nb-meter-sessions')).toBeVisible();
    await page.getByTestId('rs-mi-revision').scrollIntoViewIfNeeded();
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways, 'the Notebooks tab scrolls the page sideways').toBeLessThanOrEqual(1);
    const widest = await page.evaluate(() =>
      Math.max(
        ...[...document.querySelectorAll('main select, main .row, main label')].map(
          (e) => e.getBoundingClientRect().right,
        ),
      ),
    );
    expect(widest).toBeLessThanOrEqual(721);
  });

  test('B5: data sources keep the engine order and show each row’s own stored history', async ({
    page,
  }) => {
    const row = DATA_SOURCES.instruments[0];
    await mockStudio(page, {
      extra: ({ path }) =>
        path === '/data-sources'
          ? {
              json: ok({
                ...DATA_SOURCES,
                pager: { currentPage: 1, itemCountPerPage: 50, totalItemCount: 3 },
                instruments: [
                  row,
                  {
                    ...row,
                    symbol: 'EURUSDm',
                    source: 'mt5:trial9',
                    coverage: {
                      M1: { firstUtc: '2024-06-01T00:00:00Z', lastUtc: '2026-12-16T09:00:00Z' },
                      H1: { firstUtc: null, lastUtc: null },
                    },
                  },
                  {
                    ...row,
                    symbol: 'AEURUSD',
                    coverage: {
                      M1: { firstUtc: null, lastUtc: null },
                      H1: { firstUtc: null, lastUtc: null },
                    },
                  },
                ],
              }),
            }
          : undefined,
    });
    await openStudy(page, 'data');
    // The grid (follow-up 2026-12-23): rows in the engine's order, each row's history in its own cell.
    const table = page.getByTestId('rs-ds-table');
    const cell = (i: number, col: string) =>
      table.locator(`.ag-center-cols-container [row-index="${i}"] [col-id="${col}"]`);
    await expect(cell(0, 'symbol')).toContainText('EURUSD', { timeout: 10_000 });
    await expect(cell(1, 'symbol')).toHaveText('EURUSDm');
    await expect(cell(2, 'symbol')).toHaveText('AEURUSD');
    await expect(cell(0, 'history')).toContainText('H1: Jan 2015 → 15 Dec 2026');
    await expect(cell(1, 'history')).toContainText('M1: Jun 2024 → 16 Dec 2026');
    await expect(cell(1, 'history')).not.toContainText('H1');
    await expect(cell(2, 'history')).toHaveText('none stored');
    await expect(table).not.toContainText("on the study's own symbol");
  });

  test('B6: a non-numeric or non-positive study id is not found — and calls nothing', async ({
    page,
  }) => {
    const engine = await mockStudio(page);
    for (const bad of ['operations', '0', '-3', 'NaN']) {
      await page.goto(`/research-studio/${bad}`);
      const nf = page.getByTestId('rs-not-found');
      await expect(nf).toBeVisible({ timeout: 20_000 });
      await expect(nf.getByTestId('rs-not-found-path')).toHaveText(`/research-studio/${bad}`);
      await expect(page.getByRole('tablist', { name: 'Study workspace' })).toHaveCount(0);
    }
    await page.goto('/research-studio/operations');
    await expect(page.getByTestId('rs-not-found-suggestion')).toContainText('Studio operations');
    expect(engine.calls.filter((c) => /NaN|^\/studies\/[^7]/.test(c.path))).toEqual([]);
    expect(engine.calls.some((c) => c.path.startsWith('/studies/'))).toBe(false);
    // A real id still opens the editor.
    await openStudy(page);
  });
});

// ── Roadmap S1–S4: the proposed 10/10 Studio journey, through the console (engine ResearchStudioTenOfTenJourneyPostgresTests) ──

test.describe('the 10/10 Studio journey (roadmap S1–S4)', () => {
  const SUMMARY = (() => {
    const p = preview(1, 3).data as { dataset: unknown; labels: unknown };
    return {
      dataset: p.dataset,
      features: [],
      usableRowsCommon: 900,
      usableRowsPerSet: { candidate: 900, control: 900 },
      labels: p.labels,
      foldWindows: FOLDS,
      comparisons: [
        {
          learnerId: 'trees',
          controlSet: 'control',
          candidateSet: 'candidate',
          brierDelta: {
            folds: 3,
            foldsImproved: 3,
            meanFoldDelta: -0.004,
            pooledDelta: -0.004,
            ciLow: -0.007,
            ciHigh: -0.001,
            blockBars: 24,
            resamples: 2000,
          },
        },
      ],
      stages: STAGES,
      fitsExecuted: 12,
      fitsReused: 0,
      warnings: [],
    };
  })();

  async function go(page: Page, url: string): Promise<void> {
    await page.goto(url, { waitUntil: 'commit' });
    await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
  }

  test('create → diagnose a missing feed → target ×2 and its impact → unseen comparison → an abstention explained → a recovered draft', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    let stalePreviews = false;
    const engine = await mockStudio(page, {
      extra: ({ path, method, body }) => {
        // 1. create: the new study is study 7 (the rest of the mock serves it)
        if (path === '/studies' && method === 'POST') return { json: ok(7, 'Study created') };
        // 2. the preview names the missing week of the synthetic feed (and, after the reload, is flagged stale)
        if (path === '/studies/7/preview') {
          const b = body as { sequence: number; draftVersion: number };
          const p = preview(b.sequence, b.draftVersion) as { data: Record<string, unknown> };
          return {
            json: {
              ...p,
              data: {
                ...p.data,
                inputs: s1Inputs(),
                ...(stalePreviews
                  ? { stale: true, currentDraftVersion: b.draftVersion + 2 }
                  : { stale: false, currentDraftVersion: b.draftVersion }),
              },
            },
          };
        }
        // 3. the impact of the change: revision 3 against the current draft
        if (path === '/studies/7/impact') return { json: ok(s1Impact()) };
        if (path.startsWith('/studies/7/events'))
          return { json: ok({ events: [s1DraftSavedEvent()], nextAfter: null, more: false }) };
        // 4. the unseen (out-of-sample) comparison with its interval
        if (path === '/runs/41') return { json: ok({ ...RUN, summary: SUMMARY }) };
        return undefined;
      },
    });

    // 1 — create
    // as a person starts: the studies list → "New study" (from the template) → Create
    await go(page, '/research-studio');
    await page.getByRole('button', { name: 'New study' }).click();
    const form = page.getByRole('region', { name: 'New study' });
    await form.getByRole('textbox', { name: 'Name' }).fill('Compression beyond momentum');
    await form.getByRole('button', { name: 'Create' }).click();
    await expect
      .poll(() => engine.calls.some((c) => c.path === '/studies' && c.method === 'POST'))
      .toBe(true);
    await expect(page).toHaveURL(/\/research-studio\/7/, { timeout: 20_000 });

    // 2 — diagnose a missing feed in the preview
    await openStudy(page, 'features');
    await page.getByRole('button', { name: /Preview features & target|Refresh preview/ }).click();
    const readings = page.getByTestId('rs-preview-inputs');
    await expect(readings.getByTestId('rs-pi-verdict')).toContainText(
      'missing 120 open-market slot(s)',
    );
    await expect(readings.getByTestId('rs-pi-missing-synthetic:demo')).toContainText('2 Mar 2026');
    await expect(readings.getByTestId('rs-pi-context')).toContainText('dxy');

    // 3 — change the target (horizon ×2) on Build › Target, save, and read what the change affects
    await applyHorizonOnTargetTab(page, '48', '24');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect
      .poll(() => engine.calls.some((c) => c.path === '/studies/7/draft' && c.method === 'PUT'))
      .toBe(true);
    await page.getByRole('tab', { name: 'History' }).click();
    const impact = page.getByTestId('rs-impact');
    await expect(impact.getByTestId('rs-impact-invalidation')).toContainText('target');
    await expect(impact.getByTestId('rs-impact-invalidation')).toContainText('fits needed');
    await expect(impact.getByTestId('rs-impact-trial-501')).toContainText('refit');
    await expect(impact.getByTestId('rs-impact-binding-4')).toContainText('untouched');
    // revision against revision as well as against the draft
    await impact.getByTestId('rs-impact-to').selectOption({ index: 1 });
    await impact.getByTestId('rs-impact-run').click();
    await expect
      .poll(() => engine.calls.some((c) => c.path === '/studies/7/impact' && c.method === 'GET'))
      .toBe(true);
    // the save named its impact in the activity history
    await page.getByRole('tab', { name: 'Activity' }).click();
    // The activity timeline entry carries the impact line (follow-up 2026-12-23).
    await expect(page.getByTestId('rs-act-ev-900')).toContainText('target changed');
    await expect(page.getByTestId('rs-act-ev-900')).toContainText('bindings touched: 0');

    // 4 — compare unseen results: the paired out-of-sample comparison with its interval
    await page.getByRole('tab', { name: 'Runs & results' }).click();
    await expect(
      page.getByText('Does the candidate add information? (paired Brier on identical rows)'),
    ).toBeVisible();
    // the paired comparison's own table (identified by its 95 % CI column): Δ Brier with its interval
    const paired = page
      .locator('table')
      .filter({ has: page.getByRole('columnheader', { name: '95% CI' }) });
    await expect(
      paired.getByRole('cell', { name: /^\[\s*[−-]0\.00700,\s*[−-]0\.00100\s*\]$/ }),
    ).toBeVisible();

    // 5 — explain an abstention in the bar inspector
    await page.getByRole('tab', { name: 'Features', exact: true }).click();
    await page.getByRole('button', { name: /Preview features & target|Refresh preview/ }).click();
    await page.getByText(/Bars as a table/).click();
    await page
      .getByRole('row', { name: /3 Mar 2020, 06:00/ })
      .getByRole('button', { name: 'Inspect' })
      .click();
    const insp = page.getByRole('region', { name: /^Bar / });
    await expect(insp).toBeVisible({ timeout: 10_000 });
    const chart = page.getByRole('group', { name: 'Target chart: price, outcomes and features' });
    await chart.focus();
    await page.keyboard.press('Home');
    await expect(insp).toContainText('Abstained — no label');

    // 6 — recover a draft; a stale preview is discarded, never shown
    await page.getByRole('tab', { name: 'Study', exact: true }).click();
    await page.getByRole('radio', { name: 'Visual' }).click();
    await page.getByLabel('Warm-up bars', { exact: true }).fill('300');
    await page.getByLabel('Warm-up bars', { exact: true }).press('Tab');
    await page.waitForTimeout(700); // the recovery copy is written after a short debounce
    stalePreviews = true;
    await page.reload();
    const offer = page.getByRole('alert', { name: 'Unsaved edits found' });
    await expect(offer).toBeVisible({ timeout: 20_000 });
    await offer.getByRole('button', { name: 'Restore' }).click();
    await page.getByRole('tab', { name: 'Features' }).click();
    await expect(page.getByText('No preview yet')).toBeVisible();
    await page.getByRole('button', { name: /Preview features & target|Refresh preview/ }).click();
    await expect(page.getByTestId('rs-preview-stale-discarded')).toContainText('was discarded');
    await expect(page.getByTestId('rs-preview-inputs')).toHaveCount(0);
  });

  test('S4 accessibility prep: the journey’s panels by keyboard at 200% zoom, without horizontal overflow, axe clean', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await mockStudio(page, {
      extra: ({ path, body }) => {
        if (path === '/studies/7/preview') {
          const b = body as { sequence: number; draftVersion: number };
          const p = preview(b.sequence, b.draftVersion) as { data: Record<string, unknown> };
          return { json: { ...p, data: { ...p.data, inputs: s1Inputs() } } };
        }
        if (path === '/studies/7/impact') return { json: ok(s1Impact()) };
        return undefined;
      },
    });
    // 200 % zoom measured the way the editor-shell review does it: a true 720 px viewport (CSS `zoom` mixes zoomed and
    // unzoomed pixels in the scroll metrics — see CLAUDE.md, "keyboard-only tabs … at 200% zoom").
    await page.setViewportSize({ width: 720, height: 450 });
    await openStudy(page, 'features');
    // keyboard: the preview button, then the readings' details by Enter
    const run = page.getByRole('button', { name: /Preview features & target|Refresh preview/ });
    await run.focus();
    await page.keyboard.press('Enter');
    // UX redesign: the readings sit in a collapsed "Data readings" section — open it by keyboard first
    const readings = page.getByTestId('rs-preview-inputs').locator(':scope > summary');
    await readings.focus();
    await expect(readings).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('rs-preview-inputs')).toHaveAttribute('open', '');
    // the readings' own summary (the feed coverage inside nests its own details)
    const details = page.getByTestId('rs-pi-details').locator(':scope > summary');
    await details.focus();
    await expect(details).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('rs-pi-details')).toHaveAttribute('open', '');
    // the impact panel by keyboard: tab to History, pick, run
    await page.getByRole('tab', { name: 'Features' }).focus();
    await page.keyboard.press('Alt+5');
    const tab = page.getByRole('tab', { name: 'History' });
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
    const pick = page.getByTestId('rs-impact-to');
    await pick.focus();
    await expect(pick).toBeFocused();
    await page.getByTestId('rs-impact-run').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('rs-impact-binding-4')).toContainText('untouched');
    // the PAGE never scrolls sideways at 200 % (tables and long notes scroll inside their own panels)
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1280, height: 900 });
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .include('app-rs-change-impact')
      .analyze();
    expect(axe.violations, JSON.stringify(axe.violations.map((v) => v.id))).toEqual([]);
  });
});

// ── Console UX review 2026-12-22 §0: danger buttons had red text on their red fill (rs-ops.scss) — the kill switch could not
//    be read. The REAL cascade decides this (CSS variables, component vs global rules), so it is checked in the browser. ──

/** WCAG contrast of two computed `rgb(...)` colours. */
function contrastOf(fg: string, bg: string): number {
  const rgb = (c: string) => (c.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
  const lum = (c: number[]) => {
    const [r, g, b] = c.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [lum(rgb(fg)), lum(rgb(bg))].sort((p, q) => q - p);
  return (a + 0.05) / (b + 0.05);
}

test('danger buttons (kill switch, Disable…) have a readable label in both themes', async ({
  page,
}) => {
  await mockStudio(page, {
    extra: ({ path, method }) =>
      path === '/ops' && method === 'GET'
        ? {
            json: ok({
              state: OPS_STATE,
              capabilities: ['authoring', 'previews', 'runs', 'exports'],
              computeBudgetSlots: 8,
              reservedTrainingSlots: 2,
              runningPlatformTraining: 1,
              studioSlotLimitNow: 5,
              queuedRuns: 3,
              runningRuns: 2,
              oldestQueuedSeconds: 140,
              activeNotebooks: 1,
              activeQuarantines: 0,
              computedAtUtc: '2026-12-16T09:00:00Z',
            }),
          }
        : undefined,
  });
  await page.goto('/research-studio/ops', { waitUntil: 'commit' });
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
  const danger = page.locator('main button.btn-danger');
  await expect(danger.first()).toBeVisible({ timeout: 20_000 });
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    // .btn transitions background-color: measure the settled colours, not a frame mid-transition
    await page.evaluate(() =>
      Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
    );
    const colours = await danger.evaluateAll((els) =>
      els.map((el) => {
        const s = getComputedStyle(el);
        return {
          label: el.textContent?.trim() ?? '',
          fg: s.color,
          bg: s.backgroundColor,
          disabled: (el as HTMLButtonElement).disabled,
        };
      }),
    );
    expect(colours.length, `${theme}: danger buttons found`).toBeGreaterThan(0);
    for (const c of colours) {
      expect(c.fg, `${theme} "${c.label}": text colour must differ from its fill`).not.toBe(c.bg);
      // WCAG 1.4.3 exempts inactive (disabled) controls; every ENABLED danger button meets AA
      if (!c.disabled)
        expect(
          contrastOf(c.fg, c.bg),
          `${theme} "${c.label}": WCAG AA (4.5:1)`,
        ).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      colours.some((c) => !c.disabled),
      `${theme}: an enabled danger button was measured`,
    ).toBe(true);
  }
});

test.describe('release review: one write gate and failure ≠ empty', () => {
  const SHARED_ACCESS = {
    level: 'Shared',
    rights: ['Source'],
    wholeStudy: true,
    revisionIds: [],
    runIds: [],
    canWrite: false,
    canManage: false,
  };
  const STATES: { name: string; patch: Record<string, unknown>; reason: RegExp }[] = [
    // the signed-in E2E operator (user 1) owns this private study, so the share form is what the archive withdraws
    {
      name: 'archived',
      patch: { isArchived: true, ownerAdminUserId: 1, visibility: 'Private' },
      reason: /The study is archived/,
    },
    {
      name: 'shared read-only',
      patch: { ownerAdminUserId: 9, access: SHARED_ACCESS },
      reason: /shared with you read-only/,
    },
    {
      name: 'quarantined',
      patch: { quarantineId: 12, quarantineReason: 'bad data' },
      reason: /quarantined for review/,
    },
  ];

  test('an open study offers the release and notebook affordances (control)', async ({ page }) => {
    await mockStudio(page);
    await openStudy(page, 'results');
    await expect(page.getByTestId('rs-open-notebook')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Release this trial…' }).first()).toBeVisible();
    await page.getByRole('tab', { name: 'Deploy' }).click();
    await expect(page.getByTestId('rs-deploy-readonly')).toHaveCount(0);
  });

  for (const st of STATES) {
    test(`${st.name}: every tab's write affordance is withdrawn and the refusal names the study's state`, async ({
      page,
    }) => {
      await mockStudio(page, { studyPatch: st.patch });
      await openStudy(page, 'results');
      // header + Runs & results
      await expect(page.getByTestId('rs-open-notebook')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Freeze & run/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Release this trial…' })).toHaveCount(0);
      // Deploy
      await page.getByRole('tab', { name: 'Deploy' }).click();
      await expect(page.getByTestId('rs-deploy-readonly')).toContainText(st.reason);
      await expect(page.locator('[data-testid^="rs-candidate-freeze-"]')).toHaveCount(0);
      await expect(page.getByText('needs the studio.release permission')).toHaveCount(0);
      // Notebooks
      await page.getByRole('tab', { name: 'Notebooks' }).click();
      await expect(page.getByTestId('rs-nb-readonly')).toContainText(st.reason);
      // Sharing & experiments: no visibility change, no share form for the owner
      await page.getByRole('tab', { name: 'Sharing & experiments' }).click();
      await expect(page.getByTestId('rs-visibility-change')).toHaveCount(0);
      await expect(page.locator('app-rs-share-form')).toHaveCount(0);
      if (st.name === 'archived')
        await expect(page.getByTestId('rs-share-blocked')).toContainText(st.reason);
    });
  }

  test('releases: a failed list is an error with Retry, never "Loading…" forever; Retry recovers', async ({
    page,
  }) => {
    let fail = true;
    await mockStudio(page, {
      extra: ({ path }) =>
        path === '/studies/7/releases' && fail
          ? {
              status: 500,
              json: { status: false, message: 'release store down', responseCode: '-1' },
            }
          : undefined,
    });
    await openStudy(page, 'releases');
    const state = page.getByTestId('rs-releases-state');
    await expect(state.getByRole('alert')).toContainText('release store down');
    await expect(page.getByText('Loading…', { exact: true })).toHaveCount(0);
    fail = false;
    await state.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText('No release of this study yet.')).toBeVisible();
  });

  test('runs, the run detail, the trial ledger and holdouts: a failure is its own state, never "No runs yet"', async ({
    page,
  }) => {
    await mockStudio(page, {
      extra: ({ path }) => {
        if (path === '/studies/7/runs')
          return {
            json: { status: false, message: 'runs unreadable', responseCode: '-1', data: null },
          };
        if (path === '/studies/7/trials')
          return { status: 403, json: { status: false, message: 'no', responseCode: '-403' } };
        if (path === '/studies/7/holdouts')
          return { json: { status: false, message: 'holdouts unreadable', responseCode: '-1' } };
        return undefined;
      },
    });
    await openStudy(page, 'results');
    await expect(page.getByTestId('rs-runs-state').getByRole('alert')).toContainText(
      'runs unreadable',
    );
    await expect(page.getByText(/No runs yet/)).toHaveCount(0);
    await page.getByRole('tab', { name: 'History' }).click();
    await expect(
      page.getByTestId('rs-ledger-state').getByTestId('rs-panel-forbidden'),
    ).toBeVisible();
    await expect(page.locator('#rs-ledger-title')).not.toContainText('0 trials');
    await page.getByRole('tab', { name: 'Final evaluation' }).click();
    await expect(page.getByTestId('rs-holdouts-state').getByRole('alert')).toContainText(
      'holdouts unreadable',
    );
    await expect(page.getByText('No holdout has been spent by this study family.')).toHaveCount(0);
  });

  test('the run detail: a failed read is its own state with Retry, never "Select a run"', async ({
    page,
  }) => {
    let fail = true;
    await mockStudio(page, {
      extra: ({ path }) =>
        path === '/runs/41' && fail
          ? { json: { status: false, message: 'Run not found', responseCode: '-14' } }
          : undefined,
    });
    await openStudy(page, 'results');
    const state = page.getByTestId('rs-run-state');
    await expect(state.getByTestId('rs-panel-notFound')).toContainText('Run not found');
    await expect(page.getByText('Select a run.')).toHaveCount(0);
    fail = false;
    await state.getByRole('button', { name: 'Retry' }).click();
    await expect(page.locator('#rs-run-title')).toContainText('Run #41');
  });

  test('release scores: a failed read is an error with Retry, not "No scores recorded"', async ({
    page,
  }) => {
    const RELEASE = {
      id: 88,
      researchStudyId: 7,
      trialId: 501,
      revisionNumber: 2,
      candidateKey: 'candidate/trees',
      symbol: 'EURUSD',
      timeframe: 'H1',
      status: 'Shadow',
      statusReason: null,
      trainingCutoffUtc: '2024-01-01T00:00:00Z',
      bundleHash: 'abc',
      parity: null,
      protocol: null,
      predecessorReleaseId: null,
      history: [],
      createdBy: 'e2e',
      createdAtUtc: '2026-12-15T10:00:00Z',
      shadowStartedAtUtc: '2026-12-15T11:00:00Z',
      paperStartedAtUtc: null,
      releasedAtUtc: null,
      endedAtUtc: null,
      version: 1,
      scores: null,
      pineUsage: 'lascodia.ml.release(88)',
      nextStepRequirements: [],
    };
    await mockStudio(page, {
      extra: ({ path }) => {
        if (path === '/studies/7/releases') return { json: ok([RELEASE]) };
        if (path === '/releases/88/scores')
          return { json: { status: false, message: 'score store down', responseCode: '-1' } };
        return undefined;
      },
    });
    await openStudy(page, 'releases');
    await expect(page.getByTestId('rs-release-scores-state').getByRole('alert')).toContainText(
      'score store down',
    );
    await expect(page.getByText('No scores recorded.')).toHaveCount(0);
  });
});

test.describe('study-editor follow-ups (2026-12-23)', () => {
  /** Gaps round 2: the engine's comparison of two runs on their common rows (`GET studies/7/runs/compare`). */
  const RUN_COMPARISON = (a: number, b: number, over: Record<string, unknown> = {}) => ({
    studyId: 7,
    a: {
      runId: a,
      revisionNumber: a === 40 ? 1 : 2,
      kind: 'Development',
      status: 'Completed',
      completedAtUtc: null,
      candidates: 1,
    },
    b: {
      runId: b,
      revisionNumber: b === 40 ? 1 : 2,
      kind: 'Development',
      status: 'Completed',
      completedAtUtc: null,
      candidates: 1,
    },
    metric: 'brier',
    sameData: true,
    data: [
      {
        kind: 'candles',
        key: 'EURUSD H1',
        hashA: 'a'.repeat(64),
        hashB: 'a'.repeat(64),
        same: true,
      },
    ],
    onlyInA: [],
    onlyInB: [],
    candidates: [
      {
        key: 'candidate/trees',
        featureSet: 'candidate',
        learnerId: 'trees',
        metric: 'brier',
        commonRows: 1800,
        rowsOnlyInA: 0,
        rowsOnlyInB: 0,
        meanA: 0.2412,
        meanB: 0.2389,
        meanDifference: a === 40 ? -0.0023 : 0.0023,
        intervalLow: a === 40 ? -0.0041 : 0.0006,
        intervalHigh: a === 40 ? -0.0006 : 0.0041,
        pValue: 0.004,
        holmAdjustedP: 0.004,
        significantAfterAdjustment: true,
        note: null,
      },
    ],
    comparisonFamily: 1,
    alpha: 0.05,
    bootstrapResamples: 2000,
    bootstrapBlock: 24,
    seed: 1208,
    method: 'engine words',
    ...over,
  });

  test('Compare: two finished runs compared by the engine on their common rows, the pair kept in the URL', async ({
    page,
  }) => {
    const OLDER = { ...RUN, id: 40, revisionNumber: 1, researchStudyRevisionId: 901 };
    const compares: URL[] = [];
    await mockStudio(page, {
      extra: ({ path, method, url }) => {
        if (path === '/studies/7/runs' && method === 'GET') return { json: ok([RUN, OLDER]) };
        if (path === '/runs/40') return { json: ok(OLDER) };
        if (path === '/studies/7/runs/compare') {
          compares.push(url);
          const a = Number(url.searchParams.get('a'));
          const b = Number(url.searchParams.get('b'));
          return { json: ok(RUN_COMPARISON(a, b)) };
        }
        return undefined;
      },
    });
    await openStudy(page, 'compare');
    const pair = page.getByTestId('rs-run-pair');
    await expect(pair.getByTestId('rs-rp-side-a')).toContainText('run #40');
    await expect(pair.getByTestId('rs-rp-side-b')).toContainText('run #41');
    await expect(page).toHaveURL(/runA=40/);
    await expect(page).toHaveURL(/runB=41/);
    // The context table (what each run read) keeps its id; the pooled skill row is gone — the engine compares.
    await expect(pair.getByTestId('rs-rp-table')).toContainText('R1');
    await expect(pair.getByTestId('rs-rp-table')).not.toContainText('Best Brier skill vs baseline');
    const cands = pair.getByRole('region', { name: 'Candidates of run A and run B table' });
    await expect(cands).toContainText('candidate/trees');
    await expect(cands).toContainText('−0.00230');
    await expect(cands).toContainText('−0.00410 to −0.00060');
    await expect(cands).toContainText('Brier term A (squared probability error, 0–1)');
    await expect(cands).toContainText('lower loss (better), significant after Holm');
    await expect(pair.getByTestId('rs-rp-method')).toContainText('seed 1208');
    await expect(pair.getByTestId('rs-rp-data')).toContainText('same');
    expect(compares[0].searchParams.get('a')).toBe('40');
    expect(compares[0].searchParams.get('b')).toBe('41');
    await pair.getByTestId('rs-rp-swap').click();
    await expect(pair.getByTestId('rs-rp-side-a')).toContainText('run #41');
    await expect(page).toHaveURL(/runA=41/);
    // The swapped pair is the engine's to compare again (B − A flips).
    await expect.poll(() => compares.at(-1)!.searchParams.get('a')).toBe('41');
    await expect(cands).toContainText('+0.00230');
  });

  test('Compare (gaps round 2): runs that read different data are refused, the reason said in words', async ({
    page,
  }) => {
    const OLDER = { ...RUN, id: 40, revisionNumber: 1, researchStudyRevisionId: 901 };
    await mockStudio(page, {
      extra: ({ path, method }) => {
        if (path === '/studies/7/runs' && method === 'GET') return { json: ok([RUN, OLDER]) };
        if (path === '/runs/40') return { json: ok(OLDER) };
        if (path === '/studies/7/runs/compare')
          return {
            json: {
              status: false,
              responseCode: '-11',
              message:
                'No paired comparison: they read different data: candles EURUSD H1 (aaaaaaaaaaaa vs bbbbbbbbbbbb).',
              data: RUN_COMPARISON(40, 41, {
                sameData: false,
                candidates: [],
                data: [
                  {
                    kind: 'candles',
                    key: 'EURUSD H1',
                    hashA: 'a'.repeat(64),
                    hashB: 'b'.repeat(64),
                    same: false,
                  },
                ],
              }),
            },
          };
        return undefined;
      },
    });
    await page.goto('/research-studio/7?tab=compare&runA=40&runB=41');
    const pair = page.getByTestId('rs-run-pair');
    const refused = pair.getByTestId('rs-rp-refused');
    await expect(refused).toBeVisible({ timeout: 20_000 });
    await expect(refused).toHaveAttribute('role', 'alert');
    await expect(refused).toContainText('No paired comparison: the runs read different data');
    await expect(refused).toContainText('Run A and run B read different EURUSD H1 candles');
    await expect(pair.getByTestId('rs-rp-data')).toContainText('differs');
    await expect(pair.getByTestId('rs-rp-candidates')).toHaveCount(0);
    // The per-run context stays for reading each run on its own.
    await expect(pair.getByTestId('rs-rp-side-a')).toContainText('run #40');
  });

  test('Notebooks tab: start asks with the quota; stop asks first and posts only on confirm', async ({
    page,
  }) => {
    const engine = await mockStudio(page, {
      extra: ({ path, method }) =>
        path === '/notebooks/12/stop' && method === 'POST'
          ? { json: ok(true) }
          : populatedNotebooks(path),
    });
    await openStudy(page, 'notebooks');
    await expect(page.getByTestId('rs-nb-session-12')).toBeVisible();
    await page.getByTestId('rs-nb-tab-start').click();
    const start = page.getByRole('dialog', { name: 'Start a notebook session?' });
    await expect(start.getByTestId('rs-nb-quota-gate')).toBeVisible();
    await start.getByRole('button', { name: 'Cancel' }).click();
    expect(engine.calls.some((c) => c.method === 'POST' && c.path === '/notebooks')).toBe(false);

    await page.getByRole('button', { name: 'Stop session #12…' }).click();
    const stop = page.getByRole('dialog', { name: 'Stop notebook session #12?' });
    await expect(stop.getByRole('button', { name: 'Keep it running' })).toBeFocused();
    expect(engine.calls.some((c) => c.path === '/notebooks/12/stop')).toBe(false);
    await stop.getByRole('button', { name: 'Stop session #12' }).click();
    await expect
      .poll(() => engine.calls.some((c) => c.method === 'POST' && c.path === '/notebooks/12/stop'))
      .toBe(true);
    await expect(stop).toHaveCount(0);
  });

  test('Deploy: every candidate of the study with its digests and observed bounds', async ({
    page,
  }) => {
    const RELEASE = {
      id: 88,
      researchStudyId: 7,
      trialId: 501,
      revisionNumber: 2,
      candidateKey: 'candidate/trees',
      symbol: 'EURUSD',
      timeframe: 'H1',
      status: 'Shadow',
      statusReason: null,
      trainingCutoffUtc: '2024-01-01T00:00:00Z',
      bundleHash: 'f'.repeat(64),
      parity: null,
      protocol: null,
      predecessorReleaseId: null,
      history: [],
      createdBy: 'e2e',
      createdAtUtc: '2026-12-15T10:00:00Z',
      shadowStartedAtUtc: '2026-12-15T11:00:00Z',
      paperStartedAtUtc: null,
      releasedAtUtc: null,
      endedAtUtc: null,
      version: 1,
      scores: null,
      pineUsage: 'lascodia.ml.release(88)',
      nextStepRequirements: [],
    };
    const engine = await mockStudio(page, {
      extra: ({ path }) => {
        if (path === '/studies/7/releases') return { json: ok([RELEASE]) };
        if (path === '/candidates/88')
          return {
            json: ok({
              releaseId: 88,
              trialId: 501,
              studyId: 7,
              revisionNumber: 2,
              candidateKey: 'candidate/trees',
              symbol: 'EURUSD',
              timeframe: 'H1',
              status: 'Shadow',
              bundleHash: 'f'.repeat(64),
              digests: {
                featureManifest: 'a'.repeat(64),
                model: 'b'.repeat(64),
                calibrator: 'c'.repeat(64),
              },
              runtimeContract: 'bundle:v2',
              featureContract: null,
              model: null,
              evaluationScope: null,
              costs: null,
              accountAssumptions: 'one position at a time',
              observedBounds: {
                momentum: { min: -0.5, max: 0.75, mean: 0.01 },
                rsi: { min: 5, max: 95, mean: 50 },
              },
              observedBoundUnits: { momentum: 'pips', rsi: 'unknown' },
              strategySources: [],
              parity: null,
              protocol: null,
              knownLimitations: [],
              unmetRequirements: [],
            }),
          };
        return undefined;
      },
    });
    await openStudy(page, 'deploy');
    const list = page.getByTestId('rs-deploy-candidates');
    await expect(list).toContainText('release #88');
    await list.getByRole('button', { name: 'Digests and bounds of release #88' }).click();
    await expect(page.getByTestId('rs-candidate-digest-model')).toHaveText('b'.repeat(64));
    await expect(page.getByTestId('rs-candidate-bounds')).toContainText('momentum');
    // Gaps round 2: the engine's observed units — "unknown" said as such, never guessed.
    const bounds = page.getByTestId('rs-candidate-bounds');
    await expect(bounds.getByRole('row', { name: /momentum/ })).toContainText('pips');
    await expect(bounds.getByRole('row', { name: /rsi/ })).toContainText('unknown');
    // Nothing is written: the only POST is the editor's read-only draft check that runs on every open.
    expect(
      engine.calls
        .filter((c) => c.method === 'POST' && c.path !== '/studies/7/validate')
        .map((c) => c.path),
    ).toEqual([]);
  });

  test('History: a ?revision= deep link opens the Table view with that revision chosen in the action row', async ({
    page,
  }) => {
    await mockStudio(page);
    await page.goto('/research-studio/7?tab=history&revision=901');
    await expect(page.getByRole('region', { name: 'Revisions table' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      page.getByTestId('rs-rev-view').getByRole('button', { name: 'Table' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('rs-rev-view').getByRole('button', { name: 'Timeline' }).click();
    await expect(page.getByTestId('rs-rev-pick').locator('option:checked')).toHaveText(
      /Revision 1/,
    );
    await expect(
      page.getByTestId('rs-rev-actions').getByRole('button', { name: 'Fork revision 1…' }),
    ).toBeVisible();
  });

  test('Target: the Study tab shows a summary with the way to the tab; the tab shows explicit and fixed values and range checks', async ({
    page,
  }) => {
    await mockStudio(page);
    await openStudy(page, 'study');
    await page.getByRole('radio', { name: 'Visual' }).click();
    const summary = page.getByTestId('rs-ve-target-summary');
    await expect(summary).toContainText('Horizon (bars)');
    await expect(summary.locator('input, select, textarea')).toHaveCount(0);
    await summary.getByTestId('rs-ve-target-edit').click();
    await expect(page.getByRole('tab', { name: 'Target', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const te = page.getByTestId('rs-target-editor');
    await expect(te.getByTestId('rs-te-meta-horizonBars')).toContainText('explicit');
    await expect(te.getByTestId('rs-te-locked-entry')).toHaveValue('nextOpen');
    // Out of the schema's range: said at the field, nothing can be applied.
    await te.getByLabel('Horizon (bars)', { exact: true }).fill('0');
    await expect(te.getByTestId('rs-te-range-horizonBars')).toContainText('at least 1');
    await expect(te.getByTestId('rs-te-apply')).toBeDisabled();
  });

  test('History: revisions on the timeline link their runs; Table keeps the columns', async ({
    page,
  }) => {
    await mockStudio(page);
    await openStudy(page, 'history');
    const tl = page.getByTestId('rs-rev-timeline');
    await expect(tl.getByTestId('rs-rev-tl-draft')).toContainText('Draft v3');
    await expect(tl.getByTestId('rs-rev-tl-2')).toContainText('Revision 2 — horizon 24');
    await tl.getByTestId('rs-rev-tl-run-41').click();
    await expect(page.getByRole('tab', { name: 'Runs & results' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByRole('tab', { name: 'History', exact: true }).click();
    await page.getByTestId('rs-rev-view').getByRole('button', { name: 'Table' }).click();
    await expect(page.getByRole('region', { name: 'Revisions table' })).toBeVisible();
  });
});
