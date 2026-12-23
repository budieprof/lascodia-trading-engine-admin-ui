import { type Page, type Route } from '@playwright/test';
import {
  riBenchResult,
  riBenchResultScrubbed,
  riBenchRun,
  riDescriptor,
  riDescriptorSummary,
  riEvalCase,
  riRelated,
  riRelatedItem,
  riRelatedNone,
  riSealedItem,
  riSuite,
} from '../../src/app/features/research-studio/intelligence/testing/ri-fixtures-judgment';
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
} from '../../src/app/features/research-studio/intelligence/testing/ri-fixtures';
import {
  riAccountability,
  riConfirmation,
  riDeployStatus,
  riHandoff,
} from '../../src/app/features/research-studio/intelligence/testing/ri-fixtures-c';
import {
  riAssignment,
  riBoundaryCrossed,
  riBoundaryStopped,
  riComparison,
  riComparisonProtocol,
  riDirectorPolicy,
  riEvaluation,
  riMethodDecision,
  riMethodDecisionDetail,
  riScorecard,
  riScorecardSummary,
  riShadowCycle,
} from '../../src/app/features/research-studio/intelligence/testing/ri-fixtures-method';
import {
  riDecisionSummary,
  riOperationalStop,
  riStop,
  riStopSuite,
  riStopSummary,
  riStopTable,
  riT14Readiness,
  riTimeline,
} from '../../src/app/features/research-studio/intelligence/testing/ri-fixtures-stopping';
import {
  riBlindPass,
  riChallengePass,
  riDesign,
  riDesignSuite,
  riDesignSummary,
  riObjectionRegister,
  riResolution,
} from '../../src/app/features/research-studio/intelligence/testing/ri-fixtures-design';
import {
  riAgentProposal,
  riDependents,
  riForecastRecord,
} from '../../src/app/features/research-studio/intelligence/testing/ri-fixtures-final';

/**
 * The mocked Research Intelligence engine shared by its own E2E suite and the integrated certification suite
 * (`intelligence-integrated.spec.ts`): every call to the area's routes is answered here and recorded; nothing reaches a
 * real engine.
 */

export const RI = 'http://localhost:5081/api/v1/lascodia-trading-engine/research-intelligence';
export const AREA = '/research-studio/intelligence';
export const ok = <T>(data: T, message = 'Successful') => ({
  status: true,
  data,
  message,
  responseCode: '00',
});

/** Engine gaps/ri: every RI list carries `totals` over the whole filtered set; the mocks count the rows they return. */
const TOTALS_AT = '2026-12-16T12:00:00Z';
const countBy = <T>(rows: readonly T[], key: (r: T) => unknown): Record<string, number> =>
  rows.reduce<Record<string, number>>((acc, r) => {
    const k = String(key(r));
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});
type Row = any;
const withTotals = <P extends object>(page: P, totals: object) => ({
  ...page,
  totals: { ...totals, computedAtUtc: TOTALS_AT },
});
const findingTotals = (rows: Row[]) => ({
  total: rows.length,
  byEvidenceState: countBy(rows, (r) => r.evidenceState),
  flagged: rows.filter((r) => r.dependencyStatus === 'Flagged').length,
  verifiedNumbers: rows.reduce((n, r) => n + (r.verifiedNumbers ?? 0), 0),
  suppressedNumbers: rows.reduce((n, r) => n + (r.suppressedNumbers ?? 0), 0),
});
const agentRunTotals = (rows: Row[]) => ({
  total: rows.length,
  byStatus: countBy(rows, (r) => r.status),
  live: rows.filter((r) => r.status === 'Running').length,
  tokensIn: rows.reduce((n, r) => n + (r.tokensIn ?? 0), 0),
  tokensOut: rows.reduce((n, r) => n + (r.tokensOut ?? 0), 0),
  computeSeconds: rows.reduce((n, r) => n + (r.computeSeconds ?? 0), 0),
});
const agentActionTotals = (rows: Row[]) => ({
  total: rows.length,
  byDecision: countBy(rows, (r) => r.decision),
  refused: rows.filter((r) => String(r.decision).startsWith('Refused')).length,
});
const methodDecisionTotals = (rows: Row[]) => ({
  total: rows.length,
  byRole: countBy(rows, (r) => r.role),
  byKind: countBy(rows, (r) => r.kind),
  exploration: rows.filter((r) => r.exploration === true).length,
  digestInvalid: 0,
});
const boundaryCheckTotals = (rows: Row[]) => ({
  total: rows.length,
  byBoundary: countBy(rows, (r) => r.boundary),
  byOutcome: countBy(rows, (r) => r.outcome),
  byStopCheck: countBy(
    rows.filter((r) => r.stopCheck != null),
    (r) => r.stopCheck,
  ),
});
const decisionSummaryTotals = (rows: Row[]) => ({
  total: rows.length,
  subjects: new Set(rows.map((r) => r.subjectKey)).size,
  current: rows.filter((r) => r.isCurrent).length,
  recomputedLast7Days: rows.length,
  currentWithNextAction: rows.filter((r) => r.isCurrent && r.nextAction).length,
});
const criticPassTotals = (rows: Row[]) => ({
  total: rows.length,
  byStatus: countBy(rows, (r) => r.status),
  byPass: countBy(rows, (r) => r.pass),
});

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

export interface Engine {
  calls: Call[];
  /** Per-test overrides: return a response to short-circuit the defaults. */
  extra?: (c: Call) => { status?: number; json: unknown } | undefined;
  /**
   * RI-8: answer as the engine answers a person WITH intel.admin (default) — sealed records listed and marked, sealed
   * benchmark material present — or, when false, as it answers everyone else: sealed records removed BEFORE retrieval
   * (so lists, totals, counts, links and related work never include them) and sealed case material null.
   */
  admin?: boolean;
}

export const LINK_ROWS = [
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

export function defaults(c: Call, admin = true): { status?: number; json: unknown } | undefined {
  const j = judgment(c, admin);
  if (j) return j;
  const { method, path, query } = c;
  if (method === 'GET') {
    switch (path) {
      case '/policy':
        return { json: ok(riPolicy()) };
      case '/run-state':
        // Engine gaps/ri: the shell's run-state row (running, nothing halted).
        return {
          json: ok({
            platformAgentsEnabled: true,
            globalPaused: false,
            enabled: true,
            paused: false,
            pausedReason: null,
            deploymentHalted: false,
            deploymentHaltedReason: null,
            deploymentHaltedBy: null,
            deploymentHaltedAtUtc: null,
            activeRuns: 0,
            policyVersion: 1,
            computedAtUtc: '2026-12-16T12:00:00Z',
          }),
        };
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
      case '/programmes/list': {
        // Engine gaps/ri: list totals over the whole filtered set; gaps round 2: `search` (name, question or #id).
        const rows = riSearched([riProgramme()], query, (p) => `${p.name} ${p.question}`);
        return {
          json: ok({
            ...paged(rows),
            totals: {
              total: rows.length,
              byStatus: rows.length ? { Active: rows.length } : {},
              computedAtUtc: '2026-12-16T12:00:00Z',
            },
          }),
        };
      }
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
        return {
          json: ok({
            ...paged([riMandate()]),
            totals: {
              total: 1,
              byStatus: { Active: 1 },
              activeNearBudget: 1,
              activeExpiringWithin7Days: 0,
              nearBudgetShare: 0.8,
              computedAtUtc: '2026-12-16T12:00:00Z',
            },
          }),
        };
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
      case '/agent-runs/list': {
        const rows = [
          riRun(),
          riRun({ id: 78, status: 'Completed', endedAtUtc: '2026-12-16T09:00:00Z' }),
        ];
        return { json: ok(withTotals(paged(rows), agentRunTotals(rows))) };
      }
      case '/agent-actions/list': {
        const rows = [
          riAction(),
          riAction({
            id: 3002,
            callIndex: 1,
            tool: 'studio.run.submit',
            riskClass: 'Execute',
            decision: 'RefusedFreshness',
            reason: 'freshness.spent: 2024-02 is Spent for direction:intraday.',
          }),
        ];
        return { json: ok(withTotals(paged(rows, 2, 1, 50), agentActionTotals(rows))) };
      }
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
          ? (() => {
              const rows = [riFindingSummary({ id: 102, dependencyStatus: 'Flagged' })];
              return { json: ok(withTotals(paged(rows), findingTotals(rows))) };
            })()
          : (() => {
              const rows = [
                riFindingSummary(),
                riFindingSummary({ id: 102, evidenceState: 'Inconclusive' }),
              ];
              return { json: ok(withTotals(paged(rows), findingTotals(rows))) };
            })();
      case '/questions/list': {
        // Gaps round 2: `programmeId` and `search` (title or #id) are applied the engine's way.
        const rows = riQuestionsFiltered([riQuestionSummary()], query);
        return {
          json: ok({
            ...paged(rows),
            totals: {
              total: rows.length,
              byStatus: rows.length ? { Investigating: rows.length } : {},
              computedAtUtc: '2026-12-16T12:00:00Z',
            },
          }),
        };
      }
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
        return {
          json: ok({
            ...paged([riImport()]),
            totals: {
              total: 1,
              byStatus: { Proposed: 1 },
              injectionSuspected: 1,
              computedAtUtc: '2026-12-16T12:00:00Z',
            },
          }),
        };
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
    // I3 F-4 (feat/ri 16180fd31): id 999 stands for a record downstream of a sealed / private question — -14 like a missing one.
    if (/^\/(confirmations|handoffs|boundary-checks)\/999$/.test(path))
      return { json: { status: false, data: null, message: 'Not found', responseCode: '-14' } };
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
    if (path === '/proposals/list')
      return {
        json: ok({
          ...paged([riAgentProposal()]),
          totals: {
            total: 1,
            byStatus: { Proposed: 1 },
            failedOrQuarantined: 0,
            expiringWithin24Hours: 0,
            computedAtUtc: '2026-12-16T12:00:00Z',
          },
        }),
      };
    m = /^\/proposals\/(\d+)$/.exec(path);
    if (m)
      return Number(m[1]) === riAgentProposal().id
        ? { json: ok(riAgentProposal()) }
        : {
            json: { status: false, data: null, message: 'Proposal not found', responseCode: '-14' },
          };
    m = /^\/imports\/(\d+)$/.exec(path);
    if (m)
      return Number(m[1]) === riImport().id
        ? { json: ok(riImport()) }
        : {
            json: {
              status: false,
              data: null,
              message: 'Import candidate not found.',
              responseCode: '-14',
            },
          };
    if (path === '/dependents') return { json: ok(riDependents()) };
    if (path === '/director/forecast-history')
      return { json: ok(paged([riForecastRecord()], 1, 1, 50)) };
    if (path === '/handoffs' && query.get('strategyId')) return { json: ok(riHandoff()) };
    // RI-11 method learning and RI-12 boundary checks.
    if (path === '/method-learning/protocol') return { json: ok(riComparisonProtocol()) };
    if (path === '/method-learning/scorecard') return { json: ok(riScorecard()) };
    if (path === '/method-learning/scorecards/list')
      return { json: ok(paged([riScorecardSummary()])) };
    m = /^\/method-learning\/scorecards\/(\d+)$/.exec(path);
    if (m)
      return {
        json: ok({ summary: riScorecardSummary({ id: Number(m[1]) }), document: riScorecard() }),
      };
    if (path === '/method-learning/policy') return { json: ok(riDirectorPolicy()) };
    if (path === '/method-learning/comparisons/list')
      return { json: ok(paged([riComparison().summary])) };
    m = /^\/method-learning\/comparisons\/(\d+)\/assignments$/.exec(path);
    if (m) return { json: ok(paged([riAssignment()])) };
    m = /^\/method-learning\/comparisons\/(\d+)\/shadow-cycles$/.exec(path);
    if (m) return { json: ok(paged([riShadowCycle()])) };
    m = /^\/method-learning\/comparisons\/(\d+)\/evaluations$/.exec(path);
    if (m) return { json: ok(paged([riEvaluation()])) };
    m = /^\/method-learning\/comparisons\/(\d+)$/.exec(path);
    if (m) return { json: ok(riComparison()) };
    if (path === '/method-learning/decisions/list') {
      const rows = [
        riMethodDecision(),
        riMethodDecision({ id: 302, kind: 'Deferred', arm: null, assignmentProbability: null }),
      ];
      return { json: ok(withTotals(paged(rows), methodDecisionTotals(rows))) };
    }
    m = /^\/method-learning\/decisions\/(\d+)$/.exec(path);
    if (m) return { json: ok(riMethodDecisionDetail()) };
    if (path === '/boundary-checks/list') {
      // Engine filters (feat/ri 16180fd31): questionId, investigationId (its question; a missing or hidden one → an empty
      // page), boundary (Confirmation | Handoff; anything else -11).
      const b = query.get('boundary');
      if (b && !['confirmation', 'handoff'].includes(b.toLowerCase()))
        return {
          json: {
            status: false,
            data: null,
            message: 'boundary is Confirmation or Handoff.',
            responseCode: '-11',
          },
        };
      let rows = [riBoundaryStopped(), riBoundaryCrossed()];
      const inv = query.get('investigationId');
      if (inv) rows = inv === '21' ? rows.filter((r) => r.questionId === 41) : [];
      const q = query.get('questionId');
      if (q) rows = rows.filter((r) => r.questionId === Number(q));
      if (b) rows = rows.filter((r) => String(r.boundary).toLowerCase() === b.toLowerCase());
      return { json: ok(withTotals(paged(rows), boundaryCheckTotals(rows))) };
    }
    m = /^\/boundary-checks\/(\d+)$/.exec(path);
    if (m)
      return {
        json: ok(
          Number(m[1]) === 70 ? riBoundaryCrossed() : riBoundaryStopped({ id: Number(m[1]) }),
        ),
      };
    // RI-10 stops, decision summaries and the timeline.
    if (path === '/stops/list')
      return {
        json: ok({
          ...paged([riStopSummary(), riOperationalStop()]),
          totals: {
            total: 2,
            byStatus: { Active: 2, Reopened: 0, Superseded: 0, Invalidated: 0 },
            bySituation: {},
            byAction: { Waiting: 1 },
            operational: 1,
            scientific: 1,
            awaitingAuthority: 0,
            computedAtUtc: '2026-12-16T12:00:00Z',
          },
        }),
      };
    if (path === '/stops/table') return { json: ok(riStopTable()) };
    if (path === '/stops/t14/readiness') return { json: ok(riT14Readiness()) };
    if (path === '/stop-benchmark/suite') return { json: ok(riStopSuite()) };
    m = /^\/stops\/(\d+)$/.exec(path);
    if (m)
      return {
        json: ok(
          Number(m[1]) === 8
            ? riStop({
                summary: riOperationalStop(),
                operationalDetail: 'mandate #12 spent its compute',
                events: [],
              })
            : riStop(),
        ),
      };
    if (path === '/decision-summaries/list') {
      const rows =
        query.get('currentOnly') === 'false'
          ? [
              riDecisionSummary(),
              riDecisionSummary({
                id: 30,
                version: 1,
                isCurrent: false,
                decision: 'Adopt compression',
                supersedesSummaryId: null,
              }),
            ]
          : [riDecisionSummary()];
      return { json: ok(withTotals(paged(rows), decisionSummaryTotals(rows))) };
    }
    m = /^\/investigations\/(\d+)\/timeline$/.exec(path);
    if (m)
      return {
        json:
          m[1] === '21'
            ? ok(riTimeline())
            : {
                status: false,
                data: null,
                message: 'Investigation not found',
                responseCode: '-14',
              },
      };
    // RI-9 design records, Critic passes, resolutions and the design / critic suites.
    if (path === '/designs/list')
      return {
        json: ok({
          ...paged([riDesignSummary()]),
          totals: { total: 1, byStatus: { Frozen: 1 }, computedAtUtc: '2026-12-16T12:00:00Z' },
        }),
      };
    // The objection register (b7b089312): investigation 21's, any other id is hidden or missing (-14).
    m = /^\/investigations\/(\d+)\/objections$/.exec(path);
    if (m)
      return {
        json:
          m[1] === '21'
            ? ok(riObjectionRegister())
            : {
                status: false,
                data: null,
                message: 'Investigation not found',
                responseCode: '-14',
              },
      };
    m = /^\/designs\/(\d+)$/.exec(path);
    if (m) return { json: ok(riDesign({ summary: riDesignSummary({ id: Number(m[1]) }) })) };
    if (path === '/critic-passes/list') {
      const want = query.get('pass');
      const all = [riBlindPass(), riChallengePass()];
      const rows = want ? all.filter((p) => p.pass === want) : all;
      return { json: ok(withTotals(paged(rows), criticPassTotals(rows))) };
    }
    m = /^\/critic-passes\/(\d+)$/.exec(path);
    if (m)
      return {
        json: ok(Number(m[1]) === 51 ? riBlindPass() : riChallengePass({ id: Number(m[1]) })),
      };
    if (path === '/critic-resolutions/list')
      return {
        json: ok({
          ...paged([riResolution()]),
          totals: {
            total: 1,
            byDisposition: { Withheld: 1 },
            blocking: 1,
            unresolvedReversing: 1,
            computedAtUtc: '2026-12-16T12:00:00Z',
          },
        }),
      };
    m = /^\/critic-resolutions\/(\d+)$/.exec(path);
    if (m) return { json: ok(riResolution({ id: Number(m[1]) })) };
    if (path === '/design-benchmark/suites')
      return {
        json: ok([
          riDesignSuite(),
          riDesignSuite({ suiteKey: 'critic', casesByKind: { Planted: 12 } }),
        ]),
      };
  }
  // RI-11: registering a Director comparison (intel.admin) answers the new comparison's id, in the engine's words.
  // RI-10: a reopening event (intel.admin) answers the engine's ReopenProcessResult.
  if (method === 'POST' && path === '/stops/events')
    return {
      json: ok({
        evaluated: 1,
        reopened: 1,
        invalidated: 0,
        replayed: 0,
        noAuthority: 0,
        wokenInvestigationIds: [23],
      }),
    };
  if (method === 'POST' && path === '/method-learning/comparisons')
    return { json: ok(6, 'Comparison #6 registered (retry-1); digest d1d2d3d4d5d6d7d8d9.') };
  if (method === 'POST' && path === '/design-benchmark/runs')
    return { json: ok(901, 'Benchmark run queued.') };
  return undefined;
}

/** The engine's list search (gaps round 2): case-insensitive text, or `#id` / a bare id. */
function riSearched<T extends { id: number }>(
  rows: T[],
  query: URLSearchParams,
  text: (r: T) => string,
): T[] {
  const term = (query.get('search') ?? '').trim();
  if (!term) return rows;
  const id = /^#?\d+$/.test(term) ? Number(term.replace('#', '')) : null;
  return rows.filter(
    (r) => text(r).toLowerCase().includes(term.toLowerCase()) || (id !== null && r.id === id),
  );
}

/** `questions/list?programmeId=&search=` the engine's way (gaps round 2). */
function riQuestionsFiltered<T extends { id: number; title: string; programmeId?: number | null }>(
  rows: T[],
  query: URLSearchParams,
): T[] {
  const programme = query.get('programmeId');
  const scoped = programme ? rows.filter((r) => String(r.programmeId ?? '') === programme) : rows;
  return riSearched(scoped, query, (r) => r.title);
}

export async function mockEngine(page: Page, init: Partial<Engine> = {}): Promise<Engine> {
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
    const r = engine.extra?.(call) ?? defaults(call, engine.admin ?? true);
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

export const sent = (engine: Engine, method: string, path: string) =>
  engine.calls.filter((c) => c.method === method && c.path === path);

/** A sealed record of each kind (present only in the intel.admin answers). */
const SEALED_DESCRIPTOR = riDescriptorSummary({
  id: 33,
  title: 'SEALED-DESCRIPTOR-TITLE',
  lineageKey: 'studio-run:99',
  sealedForEvaluation: true,
});
const SEALED_QUESTION = riQuestionSummary({
  id: 77,
  title: 'SEALED-QUESTION-TITLE',
  sealedForEvaluation: true,
});
const SEALED_FINDING = riFindingSummary({
  id: 105,
  statement: 'SEALED-FINDING statement',
  sealedForEvaluation: true,
});

/** RI-8 routes (descriptors, related work, benchmark, sealing) and the sealing-aware memory lists. */
function judgment(c: Call, admin: boolean): { status?: number; json: unknown } | undefined {
  const { method, path, query } = c;
  if (method !== 'GET') return undefined;
  switch (path) {
    case '/descriptors/list': {
      const rows = [
        riDescriptorSummary(),
        riDescriptorSummary({
          id: 32,
          status: 'Ambiguous',
          title: 'Prose ledger unit',
          lineageKey: 'ledger:FINDINGS.md#F7',
        }),
        ...(admin ? [SEALED_DESCRIPTOR] : []),
      ];
      const status = query.get('status');
      const shown = status ? rows.filter((r) => r.status === status) : rows;
      return { json: ok(paged(shown, shown.length)) };
    }
    case '/related': {
      if (/lunar/i.test(query.get('q') ?? '')) return { json: ok(riRelatedNone()) };
      const base = riRelated();
      return {
        json: ok(
          admin
            ? {
                ...base,
                results: [
                  ...base.results,
                  riRelatedItem({
                    key: 'question:77',
                    kind: 'question',
                    id: 77,
                    descriptorId: null,
                    questionId: 77,
                    title: 'SEALED-QUESTION-TITLE',
                    rank: 3,
                    sealed: true,
                  }),
                ],
              }
            : base,
        ),
      };
    }
    case '/benchmark/suites':
      return { json: ok([riSuite()]) };
    case '/benchmark/runs/list':
      return {
        json: ok(
          paged([
            riBenchRun(),
            riBenchRun({
              id: 5,
              status: 'Running',
              metrics: {},
              casesScored: 10,
              exitCriteriaMet: false,
            }),
          ]),
        ),
      };
    case '/evals/cases':
      return { json: ok([riEvalCase()]) };
    case '/sealing/list':
      return admin
        ? {
            json: ok([
              riSealedItem(),
              riSealedItem({
                kind: 'benchmarkCase',
                id: 3,
                title: 'f01.paraphrase',
                sealedBy: 'system:benchmark',
              }),
            ]),
          }
        : {
            status: 403,
            json: { status: false, data: null, message: 'Forbidden.', responseCode: '-403' },
          };
    case '/findings/list':
      return query.get('flagged') === 'true'
        ? undefined
        : {
            json: ok(
              paged(
                [
                  riFindingSummary(),
                  riFindingSummary({ id: 102, evidenceState: 'Inconclusive' }),
                  ...(admin ? [SEALED_FINDING] : []),
                ],
                admin ? 3 : 2,
              ),
            ),
          };
    case '/questions/list': {
      const rows = riQuestionsFiltered(
        [riQuestionSummary(), ...(admin ? [SEALED_QUESTION] : [])],
        query,
      );
      return { json: ok(paged(rows)) };
    }
  }
  let m = /^\/descriptors\/(\d+)$/.exec(path);
  if (m) {
    const id = Number(m[1]);
    if (id === 33)
      return admin
        ? {
            json: ok(
              riDescriptor({ id: 33, title: 'SEALED-DESCRIPTOR-TITLE', sealedForEvaluation: true }),
            ),
          }
        : {
            json: {
              status: false,
              data: null,
              message: 'Descriptor not found.',
              responseCode: '-14',
            },
          };
    return { json: ok(riDescriptor({ id })) };
  }
  m = /^\/questions\/(\d+)$/.exec(path);
  if (m && Number(m[1]) === 77)
    return admin
      ? {
          json: ok(
            riQuestion({ id: 77, title: 'SEALED-QUESTION-TITLE', sealedForEvaluation: true }),
          ),
        }
      : {
          json: { status: false, data: null, message: 'Question not found.', responseCode: '-14' },
        };
  m = /^\/benchmark\/runs\/(\d+)\/results$/.exec(path);
  if (m)
    return {
      json: ok(
        paged(
          [
            admin ? riBenchResult() : riBenchResultScrubbed(),
            (admin ? riBenchResult : riBenchResultScrubbed)({
              id: 902,
              caseKey: 'c05.noMatch',
              variant: 'NoMatchControl',
              passed: false,
              actionCorrect: false,
            }),
          ],
          2,
          1,
          50,
        ),
      ),
    };
  m = /^\/benchmark\/runs\/(\d+)$/.exec(path);
  if (m) return { json: ok(riBenchRun({ id: Number(m[1]) })) };
  return undefined;
}
