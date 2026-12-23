import type { Page } from '@playwright/test';

import { listPage, ok, paged } from '../../src/app/features/portfolio-intelligence/testing/pi-fixtures';
import {
  piBenchmarkRun,
  piBenchmarkSuite,
  piCaseResult,
  piSealedCaseResult,
  piCommission,
  piCommissionListRow,
  piCommissionOutcome,
  piObservation,
  piProposal,
} from '../../src/app/features/portfolio-intelligence/testing/pi-investigate-fixtures';
import { type Call, type Engine, type Reply, mockEngine } from './pi-engine';

/**
 * The PI-4 "Investigate" half of the mocked Portfolio Intelligence engine (observations, commissions, proposals and the
 * judgment benchmark). `investigateServed: false` answers every PI-4 route with a plain 404 (an engine without PI-4).
 * Unknown routes fall through to the PI-1/PI-2 defaults of `pi-engine.ts`.
 */
export async function mockInvestigateEngine(
  page: Page,
  init: Partial<Engine> & { investigateServed?: boolean } = {},
): Promise<Engine> {
  const served = init.investigateServed ?? true;
  const userExtra = init.extra;
  return mockEngine(page, {
    ...init,
    extra: (c: Call): Reply | undefined => userExtra?.(c) ?? answer(c, served),
  });
}

const PI4 = /^\/(observations|commissions|proposals|benchmark)(\/|$)/;

function answer(c: Call, served: boolean): Reply | undefined {
  const { method, path } = c;
  if (PI4.test(path) && !served) return { notServed: true };
  const body = c.body as Record<string, unknown> | null;
  if (method === 'GET' && path === '/observations')
    return {
      json: ok([
        piObservation(),
        piObservation({
          fingerprint: 'fp-shared-risk',
          kind: 'SharedExposureConcentration',
          summary: 'Three strategies lose together on EUR releases',
          commissionId: 501,
          commissionStatus: 'Settled',
        }),
      ]),
    };
  if (method === 'POST' && path === '/commissions') {
    if (body?.['observationFingerprint'] === 'fp-unknown')
      return {
        json: {
          status: false,
          data: null,
          message: 'Unknown observation fingerprint.',
          responseCode: '-14',
        },
      };
    return {
      json: ok(
        piCommissionOutcome({
          action: 'Replay',
          status: 'Settled',
          created: false,
          reason: 'the same observation: replay counted on commission #501',
        }),
      ),
    };
  }
  if (method === 'GET' && path === '/commissions/list')
    return {
      json: ok(
        listPage([
          piCommissionListRow(),
          piCommissionListRow({
            id: 502,
            status: 'AnsweredFromMemory',
            replayCount: 0,
            investigationId: null,
            returnComparisonId: null,
            question: 'Is EUR exposure concentrated?',
          }),
          piCommissionListRow({
            id: 503,
            status: 'RefusedLoop',
            replayCount: 0,
            investigationId: null,
            returnComparisonId: null,
            question: 'Again: does 1300 deserve more?',
          }),
        ], {
          // contract §12: counted over the whole filtered list (here, the three rows above)
          byStatus: { Commissioned: 1, Returning: 0, AnsweredFromMemory: 1, RefusedDuplicate: 0, RefusedLoop: 1, Settled: 0, Stopped: 0, Declined: 0 },
          byKind: { LittleCapital: 3 },
        }),
      ),
    };
  if (method === 'GET' && path === '/commissions/501') return { json: ok(piCommission()) };
  if (method === 'GET' && path === '/proposals/list')
    return {
      json: ok(
        listPage([
          piProposal(),
          piProposal({
            id: 602,
            status: 'AwaitingCritique',
            critiqueJson: null,
            effectiveDisposition: 'Keep',
          }),
        ], { byStatus: { AwaitingCritique: 1, Cleared: 0, Held: 1, Lapsed: 0 } }),
      ),
    };
  if (method === 'GET' && path === '/proposals/601') return { json: ok(piProposal()) };
  if (method === 'GET' && path === '/benchmark/suite') return { json: ok(piBenchmarkSuite()) };
  if (method === 'GET' && path === '/benchmark/runs')
    return { json: ok(paged([piBenchmarkRun()])) };
  if (method === 'GET' && path === '/benchmark/runs/31') return { json: ok(piBenchmarkRun()) };
  if (method === 'GET' && path === '/benchmark/runs/31/results') {
    const all = [
      piCaseResult(),
      piSealedCaseResult(),
      piCaseResult({ id: 9003, caseKey: 'joint-losses/sound', passed: true, failures: [] }),
    ];
    const passed = c.query.get('passed');
    return {
      json: ok(paged(passed === null ? all : all.filter((r) => String(r.passed) === passed))),
    };
  }
  if (method === 'POST' && path === '/benchmark/runs')
    return { json: ok(32, 'Benchmark run queued.') };
  return undefined;
}
