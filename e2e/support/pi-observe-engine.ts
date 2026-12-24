import type { Page } from '@playwright/test';

import {
  piAccountAuthority,
  piAccountAuthorityEvaluation,
  piAllocation,
  piApplication,
  piAttempt,
  piAuthority,
  piAuthorityEvaluation,
  piCeiling,
  piDecision,
  piFailureBehaviours,
  piFollowUp,
  piProposalRefusal,
  piRefusedApplication,
  piScore,
  piScorecard,
} from '../../src/app/features/portfolio-intelligence/testing/pi-observe-fixtures';
import { listPage } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import { type Call, type Engine, type Reply, mockEngine } from './pi-engine';

const ok = <T>(data: T, message = 'Successful') => ({
  status: true,
  data,
  message,
  responseCode: '00',
});
const refused = (message: string, responseCode: string) => ({
  status: false,
  data: null,
  message,
  responseCode,
});
const paged = <T>(data: T[]) => ({
  pager: {
    totalItemCount: data.length,
    filter: null,
    currentPage: 1,
    itemCountPerPage: 20,
    pageNo: 1,
    pageSize: 20,
  },
  data,
});

/**
 * The PI-5 Observe / PI-6 Govern routes of the mocked engine (on top of the shared PI mock): decision 41 is shadowing, 42 is
 * scored; application 81 is applied to account 7, 83 was refused by its source comparison (feat/ri 2da30212e); any other id
 * answers `-14` as for another organisation.
 */
export function observeAnswer(c: Call): Reply | undefined {
  const { method, path } = c;
  if (method === 'GET') {
    if (path === '/decisions/list')
      return {
        json: ok(
          listPage(
            [
              piDecision(),
              piDecision({ id: 42, status: 'Scored', appliedAtUtc: '2026-12-22T09:00:00Z' }),
            ],
            {
              // contract §8: counted over the whole filtered list
              byStatus: { Registered: 0, Shadowing: 1, AwaitingScore: 0, Scored: 1, Unscorable: 0, Halted: 0 },
              byDisposition: { Keep: 0, Defer: 0, Shadow: 2, Restrict: 0, Apply: 0 },
              flags: { proposedChange: 2, applied: 1 },
            },
          ),
        ),
      };
    let m = /^\/decisions\/(\d+)$/.exec(path);
    if (m)
      return m[1] === '41'
        ? { json: ok(piDecision()) }
        : m[1] === '42'
          ? {
              json: ok(
                piDecision({ id: 42, status: 'Scored', score: piScore({ decisionId: 42 }) }),
              ),
            }
          : { json: refused('Decision not found', '-14') };
    m = /^\/decisions\/(\d+)\/follow-ups$/.exec(path);
    if (m) return { json: ok(m[1] === '41' ? [piFollowUp()] : []) };
    if (path === '/scorecard') return { json: ok(piScorecard()) };
    if (path === '/accounts/7/scorecard') return { json: ok(piScorecard({ tradingAccountId: 7 })) };
    if (path === '/authority') return { json: ok(piAuthority()) };
    if (path === '/authority/evaluations') return { json: ok(paged([piAuthorityEvaluation()])) };
    if (path === '/applications/list')
      return {
        json: ok(
          listPage([piApplication(), piRefusedApplication()], {
            // contract §9: counted over the whole filtered list
            byStatus: { Proposed: 0, Applied: 1, Refused: 1, Expired: 0, Superseded: 0, Revoked: 0, Reverted: 0 },
            byKind: { Apply: 2, Revert: 0 },
            byFailureKind: { None: 1, NotEligible: 1 },
            flags: { increasesExposure: 0 },
          }),
        ),
      };
    m = /^\/applications\/(\d+)$/.exec(path);
    if (m)
      return m[1] === '81'
        ? { json: ok(piApplication()) }
        : m[1] === '83'
          ? { json: ok(piRefusedApplication()) }
          : { json: refused('Application not found', '-14') };
    if (path === '/applications/81/attempts') return { json: ok([piAttempt()]) };
    if (path === '/applications/83/attempts')
      return { json: ok(piRefusedApplication().attemptLog) };
    if (path === '/accounts/7/allocation') return { json: ok(piAllocation()) };
    if (path === '/accounts/7/authority') return { json: ok(piAccountAuthority()) };
    if (path === '/accounts/7/authority/evaluations')
      return { json: ok(paged([piAccountAuthorityEvaluation()])) };
    if (path === '/govern/failure-behaviours') return { json: ok(piFailureBehaviours()) };
    // feat/ri 16180fd31: propose-time refusals (no application row) and the ceiling in force
    if (path === '/applications/refusals') {
      const decisionId = c.query.get('decisionId');
      const rows = [
        piProposalRefusal(),
        piProposalRefusal({
          id: 4402,
          decisionId: 41,
          comparisonStatus: 'Deferred',
          proposalVerdict: null,
        }),
      ];
      return {
        json: ok(
          paged(decisionId ? rows.filter((r) => String(r.decisionId) === decisionId) : rows),
        ),
      };
    }
    if (path === '/admin/level') return { json: ok(piCeiling()) };
  }
  if (method === 'POST' && path === '/decisions/41/halt')
    return { json: ok(true, 'Decision halted.') };
  if (method === 'POST' && path === '/applications/81/revoke')
    return { json: ok(true, 'Already applied: its revert is queued (safe reversion).') };
  if (method === 'POST' && path === '/accounts/7/allocation/revert')
    return {
      json: ok(
        82,
        'Revert queued: the research-role worker applies it through the allocation service at its next cycle.',
      ),
    };
  if (method === 'PUT' && path === '/admin/level')
    return { json: ok('P1', 'The organisation ceiling is now P1.') };
  return undefined;
}

export async function mockObserveEngine(page: Page, init: Partial<Engine> = {}): Promise<Engine> {
  const own = init.extra;
  return mockEngine(page, { ...init, extra: (c) => own?.(c) ?? observeAnswer(c) });
}
